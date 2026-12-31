import { systemClock } from "../adapters/system-clock.js";
import type { FrontDoorSignIn } from "../auth/ticket-login.js";
import type { Config, WorkspacesConfig } from "../config/config.js";
import type { Database } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import type { SharedPlugins } from "../plugins/catalogue.js";
import type { Clock } from "../ports/clock.js";
import { type ApiUnit, type ApiUnitShared, buildApiUnit } from "../roles/api.js";
import { APP_NAME } from "../version.js";
import type { RegistryChange } from "./registry.js";
import { atMost } from "./several.js";
import { workspaceConfigOf } from "./unit-config.js";
import { neighboursOf, unservedAt, unservedOver } from "./unserved.js";

// The workspaces a process serves (ADR-0360): a unit each, built the first time someone asks
// something of the workspace and closed once nobody has for a while, so that a process holds the
// pools of those in use and of no other. This is the one place that holds them: a request is
// handed the unit of the workspace its host named, counted while it lasts, and never another's.
//
// It keeps so many at most (`WORKSPACES_AWAKE_AT_MOST`), those being built and being closed among
// them: the number a deployment's connections are counted by, and at no moment passed. A
// workspace past that is given the place of the one unused the longest. Where every one is in
// use it waits its turn for a few seconds, and is then refused, rather than cut another's
// requests: with every workspace taking another's place none is served. What only streams hold is
// in use as well until it has stood a while, since a page whose stream ends opens it again. A
// request whose connection stands still for a while is in use no longer: whoever asks for an answer
// and does not read it would else keep the place for as long as they like.
//
// A workspace whose streams were cut for another is back at once, and stays. For a while it lets
// the others go first and takes no place that was used within the last minute: agents that call
// now and then, with no page open, pass a few places on among themselves between two calls, and
// would lose them all to the pages that come back. Nor is a page cut because two of them called at
// the same moment: while a place is held by no stream, it is waited for a little first.

/** How much of pictures from elsewhere a unit keeps in memory, and how much of previews, one of many in its process. */
const UNIT_PICTURE_CACHE_BYTES = 8 * 1024 * 1024;
/** How long a workspace that could not be built is refused before it is tried again. */
const FAILED_FOR_MS = 10_000;
/** How often what nobody uses is looked for. */
const SWEEP_EVERY_MS = 15_000;
/** How often at most a workspace is written down as asked something of. */
const NOTE_EVERY_MS = 60_000;
/** How long a workspace waits for a place where the process keeps as many as it may. */
const PLACE_WAITED_MS = 5_000;
/** Which part of that wait goes by before streams are cut for it, while a place that no stream holds may come free: a second. */
const STREAMS_SPARED_PART = 1 / 5;
/** How long a unit stands before it may be closed for another workspace while streams alone hold it. */
const STREAMS_STAND_MS = 60_000;
/** How long a workspace whose streams were cut for another lets the others go first. */
const CUT_GIVES_WAY_MS = 3 * 60_000;
/** How lately used a unit is whose closing for another says that the process keeps too few. */
const LATELY_MS = 60_000;
/** How often at most it is said that more workspaces are in use at once than the process keeps. */
const CROWDED_SAID_EVERY_MS = 60_000;
/** How many workspaces that could not be built are looked at at once before one is given a place. */
const LOOKED_AT_A_TIME = 4;

/**
 * Why a workspace is not served for now. For the log and for how long to wait: an answer says
 * none of it.
 */
export type UnservedReason =
  /** What the control database keeps sealed of it does not open under the deployment's secret. */
  | "keys"
  /** Its database did not answer. */
  | "unreachable"
  /** Its role or its database is not held apart from the others' (ADR-0364). */
  | "separation"
  /** Its database is behind this build's schema. */
  | "schema"
  /** Its unit could not be built for another reason. */
  | "failed"
  /** The process keeps as many units as it may, and none came free for this one in time. */
  | "crowded"
  /** Its unit was taken away while the request waited for it. */
  | "retired"
  /** The process is shutting down. */
  | "draining"
  /** The process has not read the registry of workspaces yet, and cannot say whose a host is. */
  | "unread";

/** What says nothing of the workspace itself, and is not held against its next request. */
const PASSING: ReadonlySet<UnservedReason> = new Set(["crowded", "retired", "draining", "unread"]);

/** A workspace that is not served for now, and after how many seconds it is worth asking again. */
export class WorkspaceUnserved extends Error {
  readonly code = "workspace.unavailable";
  readonly reason: UnservedReason;
  readonly retryAfterSeconds: number;

  constructor(reason: UnservedReason, retryAfterSeconds: number) {
    super(`the workspace is not served for now: ${reason}`);
    this.name = "WorkspaceUnserved";
    this.reason = reason;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A request let into a workspace's unit. */
export interface Entered {
  readonly unit: ApiUnit;
  /** Called where the request listens: its answer is a stream, open for as long as a page is, or it waits for somebody. */
  streams(): void;
  /**
   * Called where nothing has gone over the request's connection for a while, either way: its
   * unit may be closed for another workspace from here on, with the grace every request has.
   */
  still(): void;
  /** Called once the request has ended: its answer sent whole, or its connection gone. More than once is once. */
  leave(): void;
}

export interface UnitsOptions {
  readonly config: WorkspacesConfig;
  readonly logger: Logger;
  readonly clock?: Clock | undefined;
  /** What is every unit's: the UI's build, the thread of previews and when the grace is over, each once for the process, and whether its role is given a name to call a workspace by. */
  readonly shared?: Pick<ApiUnitShared, "web" | "previewThread" | "over" | "renames"> | undefined;
  /**
   * What the unit of one workspace is handed for its plugins (ADR-0372): what the process read of
   * them once, and what is that workspace's own. Asked each time a unit is built. Left out, no
   * plugin runs in a unit.
   */
  readonly plugins?: ((row: WorkspaceRow) => SharedPlugins) | undefined;
  /**
   * What the unit of one workspace, named by its id, signs people in with: the front door and
   * the reading of that workspace's own tickets (ADR-0362). Asked each time a unit is built.
   * Left out, nobody signs in to a unit through a browser, and it is reached with a token alone.
   */
  readonly signIn?: ((workspace: string) => FrontDoorSignIn) | undefined;
  /**
   * What the unit of one workspace changes that workspace's name with, in the control database:
   * no other's, since the workspace is no argument of it.
   */
  readonly nameElsewhere?: ((row: WorkspaceRow) => ApiUnitShared["nameElsewhere"]) | undefined;
  /**
   * Whether an account operates the deployment, which every unit asks alike. Left out, nobody
   * does: a unit is one workspace of several, and never takes its administrators for operators.
   */
  readonly operates?: ApiUnitShared["operates"];
  /** Builds a unit; `buildApiUnit` where left out. */
  readonly build?: typeof buildApiUnit | undefined;
  /**
   * Writes down that a workspace was asked something of, so that whoever works for the
   * workspaces hears of it. Called at most once a minute a workspace; one that rejects is logged.
   */
  readonly noteActive?: ((id: string, now: Date) => Promise<void>) | undefined;
  /**
   * The databases of the deployment's workspaces by their names, as the registry keeps them,
   * asked each time a unit is built: one that is open is named in the log, and its workspace's
   * unit let go of, whose next is refused for it.
   */
  readonly databases?: (() => readonly string[]) | undefined;
  /** How often what nobody uses is looked for; `0` for never, where a test calls `sweep` itself. */
  readonly sweepEveryMs?: number | undefined;
  readonly failedForMs?: number | undefined;
  readonly placeWaitedMs?: number | undefined;
  /** Asks a workspace that could not be built whether it can be now, on a connection of its own. */
  readonly look?: typeof unservedAt | undefined;
}

export interface Units {
  /**
   * Lets a request into the unit of the workspace its host named, building it where none is
   * built: one build however many ask at once, and never more units open at once than the
   * process keeps. Rejects with {@link WorkspaceUnserved}.
   */
  enter(row: WorkspaceRow): Promise<Entered>;
  /** What the registry found changed: a unit built with what no longer holds is taken away. */
  changed(changes: readonly RegistryChange[]): void;
  /** Closes the units nobody asked anything of for long enough; resolves once they are closed. */
  sweep(): Promise<void>;
  /** The workspaces whose unit is built or being built, by id; not those that wait for a place. */
  awake(): readonly string[];
  /** Begins the end: no request is let in from here on, and every unit lets its streams go. */
  drain(): void;
  /** Closes every unit, each its pool last; resolves once nothing is open. Called after `drain`. */
  close(): Promise<void>;
}

/**
 * The configuration of one workspace's unit as this process serves it (ADR-0360): what a role
 * reads of the workspace (`workspaceConfigOf`), its own database, name, origin, secret and place
 * among the files, with how many connections this process keeps for it. No provider is asked
 * who anyone is there and no worker's job runs in it, and a plugin only `withPlugins`: a unit
 * that was handed none never reads the directory by itself. Nothing where what its row keeps
 * sealed does not open.
 */
export function unitConfigOf(
  config: WorkspacesConfig,
  row: Parameters<typeof workspaceConfigOf>[1],
  withPlugins = false,
): Config | undefined {
  const own = workspaceConfigOf(config, row);
  if (own === undefined) {
    return undefined;
  }
  return {
    ...own,
    database: { ...own.database, poolMax: config.control.poolMax },
    auth:
      own.auth === undefined ? undefined : { ...own.auth, github: undefined, google: undefined },
    worker: { ...own.worker, inProcess: false },
    plugins: withPlugins ? own.plugins : { ...own.plugins, dir: undefined },
  };
}

/** What the log says of each thing that stops a workspace from being served. */
const UNSERVED_SAID = {
  unreachable: "a workspace is not served: its database did not answer",
  separation:
    "a workspace is not served: it is not held apart from the others (admin workspace check reads the same)",
  schema: "a workspace is not served: its database is behind this build's schema",
} as const;

/**
 * Whether a unit built with `before` is still the unit of the workspace as it stands. Its state
 * is part of that: a workspace that is suspended, or served again, has its unit built again, so
 * that what was open in it before, a runner's stream of signals among it, is let go.
 */
function sameUnit(before: WorkspaceRow, after: WorkspaceRow): boolean {
  return (
    before.id === after.id &&
    before.state === after.state &&
    before.name === after.name &&
    before.host === after.host &&
    before.databaseName === after.databaseName &&
    before.databasePasswordSealed === after.databasePasswordSealed &&
    before.databaseUrlSealed === after.databaseUrlSealed &&
    before.secretSealed === after.secretSealed &&
    before.secretPreviousSealed === after.secretPreviousSealed &&
    before.blobPrefix === after.blobPrefix &&
    // What it is held to (ADR-0365): read from the row as the unit is built.
    before.limitSet === after.limitSet &&
    JSON.stringify(before.limits) === JSON.stringify(after.limits) &&
    before.limitsUntil?.getTime() === after.limitsUntil?.getTime()
  );
}

/** Whether a workspace in this state has a unit at all. */
const served = (row: WorkspaceRow): boolean => row.state === "active" || row.state === "suspended";

/** A unit's place among as many as the process keeps: asked for, held, and given back at its end. */
interface Place {
  /** The workspace it is for, by its id. */
  readonly workspace: string;
  state: "asked" | "held" | "over";
  /** Whether it was waited for long enough for streams to be cut for it. */
  waited: boolean;
  /** Ends the wait for it: with the place, or with why there is none. Nothing where none waits. */
  turn: ((none?: UnservedReason) => void) | undefined;
}

interface Entry {
  readonly row: WorkspaceRow;
  readonly place: Place;
  readonly built: Promise<ApiUnit>;
  /** The unit, once it is built. */
  unit: ApiUnit | undefined;
  /** Whether it was told to let its streams go. */
  drained: boolean;
  /** The requests that are its, those that wait for it among them. */
  inFlight: number;
  /** How many of them listen: answered by a stream, or waiting for somebody. */
  streams: number;
  /** How many of them have it in use, so that it is closed for no other: no stream, and none that stands still. */
  uses: number;
  /** When it was built. */
  builtAt: number;
  lastUsed: number;
  /** Called when nothing is in flight any more, by whoever waits to close it. */
  quiet: (() => void) | undefined;
  /** Its end, once it was taken out of the map. */
  retired: Promise<void> | undefined;
}

/** Opens the place a process keeps its workspaces' units in. Nothing is built until one is asked for. */
export function createUnits(options: UnitsOptions): Units {
  const { config, logger } = options;
  const clock = options.clock ?? systemClock;
  const build = options.build ?? buildApiUnit;
  const failedForMs = options.failedForMs ?? FAILED_FOR_MS;
  const placeWaitedMs = options.placeWaitedMs ?? PLACE_WAITED_MS;
  const look = options.look ?? unservedAt;
  const looking = atMost(LOOKED_AT_A_TIME);
  const { awakeAtMost } = config.control;
  /** The unit of each workspace that has one, is having it built, or waits for a place for it. */
  const entries = new Map<string, Entry>();
  /** How many units are open: being built, built, or being closed. */
  let open = 0;
  /** The places waited for, the one asked for first at the head. */
  const line: Place[] = [];
  /** The workspaces whose unit was closed for another while streams held it, and when. */
  const cut = new Map<string, number>();
  /** The units taken out of the map and not yet closed. */
  const closing = new Set<Promise<void>>();
  /** The workspaces that could not be built, why, and until when that is believed; kept until one is. */
  const failures = new Map<string, { readonly reason: UnservedReason; readonly until: number }>();
  /** When each workspace was last written down as asked something of. */
  const noted = new Map<string, number>();
  let draining = false;
  let crowdedSaidAt: number | undefined;
  let noteFailedSaidAt: number | undefined;

  const now = (): number => clock.now().getTime();

  const neighbours = neighboursOf({
    names: options.databases ?? (() => []),
    logger,
    now,
    found: (database) => {
      for (const entry of entries.values()) {
        if (entry.row.databaseName === database) {
          void retire(entry, "open");
        }
      }
    },
  });

  const refuse = (stopped: Awaited<ReturnType<typeof unservedOver>>, log: Logger): void => {
    if (stopped !== undefined) {
      // A workspace that is not held apart is a fault to mend; one away or behind, a state that passes.
      log[stopped.reason === "separation" ? "error" : "warn"](
        stopped.said,
        UNSERVED_SAID[stopped.reason],
      );
      throw new WorkspaceUnserved(stopped.reason, Math.ceil(failedForMs / 1000));
    }
  };

  /** What the unit's maker reads over its own pool before anything is wired on it. */
  const admit = (row: WorkspaceRow, log: Logger) => async (database: Database) =>
    refuse(await unservedOver(config, row, database, neighbours), log);

  const configured = (row: WorkspaceRow, log: Logger): Config => {
    const own = unitConfigOf(config, row, options.plugins !== undefined);
    if (own === undefined) {
      log.error(
        "a workspace is not served: what the control database keeps sealed of it does not open under the deployment's secret",
      );
      throw new WorkspaceUnserved("keys", Math.ceil(failedForMs / 1000));
    }
    return own;
  };

  /**
   * Whether a workspace that could not be built can be now, asked before it is given a place
   * another would have to make: one that stays away takes nothing from those that are served.
   * With many of them away, one whose turn comes no sooner than a place would is not asked.
   */
  const lookAt = (row: WorkspaceRow, asked: number): Promise<void> =>
    looking(async () => {
      if (now() - asked >= placeWaitedMs) {
        throw new WorkspaceUnserved("crowded", Math.ceil(placeWaitedMs / 1000));
      }
      const log = logger.child({ workspace: row.id });
      const own = configured(row, log);
      const asking = { applicationName: `${APP_NAME}-api`, neighbours, over: options.shared?.over };
      refuse(await look(config, row, own, asking), log);
    });

  const construct = async (row: WorkspaceRow): Promise<ApiUnit> => {
    const log = logger.child({ workspace: row.id });
    const own = configured(row, log);
    try {
      const unit = await build(own, log, {
        ...options.shared,
        // No provider is asked in a unit, with a front door or without one: left to what the
        // configuration names, a unit with none would be a board that is nobody's.
        signInElsewhere: true,
        frontDoor: options.signIn?.(row.id),
        // A unit is built for its workspace's state, and again when that changes: a suspended
        // one signs in whoever it has written down, and writes nothing else.
        suspended: row.state === "suspended",
        nameElsewhere: options.nameElsewhere?.(row),
        operates: options.operates ?? (() => Promise.resolve(false)),
        pictureCacheBytes: UNIT_PICTURE_CACHE_BYTES,
        previewCacheBytes: UNIT_PICTURE_CACHE_BYTES,
        plugins: options.plugins?.(row),
        before: admit(row, log),
      });
      log.info("a workspace's unit is built");
      return unit;
    } catch (error) {
      if (error instanceof WorkspaceUnserved) {
        throw error;
      }
      log.error({ err: error }, "a workspace is not served: its unit could not be built");
      throw new WorkspaceUnserved("failed", Math.ceil(failedForMs / 1000));
    }
  };

  /** Tells a unit that is built to let its streams go, once. */
  const drainOf = (entry: Entry): void => {
    if (entry.unit !== undefined && !entry.drained) {
      entry.drained = true;
      entry.unit.drain();
    }
  };

  /** Waits until nothing is in flight in the unit, or the grace has passed. */
  const quiet = (entry: Entry): Promise<void> => {
    if (entry.inFlight === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        entry.quiet = undefined;
        resolve();
      }, config.http.shutdownGraceMs);
      entry.quiet = () => {
        clearTimeout(timer);
        entry.quiet = undefined;
        resolve();
      };
    });
  };

  /**
   * Takes a unit out of the map, so that no new request finds it, and closes it once those in
   * flight have ended or the grace has passed; its place is held until then. Whoever asks for
   * the workspace next has a new one built.
   */
  const retire = (entry: Entry, why: string): Promise<void> => {
    if (entries.get(entry.row.id) === entry) {
      entries.delete(entry.row.id);
    }
    if (entry.retired !== undefined) {
      return entry.retired;
    }
    forgo(entry.place, "retired");
    const end = (async () => {
      let unit: ApiUnit;
      try {
        unit = await entry.built;
      } catch {
        // Never built: nothing is open.
        return;
      }
      drainOf(entry);
      await quiet(entry);
      try {
        await unit.close();
        logger.info({ workspace: entry.row.id, why }, "a workspace's unit is closed");
      } catch (error) {
        logger.error({ err: error, workspace: entry.row.id }, "a workspace's unit did not close");
      }
    })().finally(() => {
      closing.delete(end);
      giveBack(entry.place);
    });
    closing.add(end);
    entry.retired = end;
    return end;
  };

  /** Says that the process keeps too few, once in a while, with how many there are. */
  const sayCrowded = (at: number): void => {
    if (crowdedSaidAt === undefined || at - crowdedSaidAt >= CROWDED_SAID_EVERY_MS) {
      crowdedSaidAt = at;
      logger.warn(
        { awakeAtMost, open, waiting: line.length },
        "more workspaces are in use at once than this process keeps (WORKSPACES_AWAKE_AT_MOST): one is closed for another, or waits for a place and may be refused",
      );
    }
  };

  /** Whether whoever waits for this place lets the others go first: its streams were cut lately. */
  const givesWay = (place: Place, at: number): boolean =>
    at - (cut.get(place.workspace) ?? Number.NEGATIVE_INFINITY) < CUT_GIVES_WAY_MS;

  /**
   * The unit to close for another workspace: the longest unused of those nobody uses, or of those
   * that streams alone have held for a while. One used lately is none for whoever gives way, and
   * one that streams hold none for whoever only just came, while another place is held by none.
   */
  const toClose = (at: number, place: Place): Entry | undefined => {
    const last = givesWay(place, at);
    // A unit that is being closed has its place still, and streams no more.
    const streamed = [...entries.values()].filter((entry) => entry.streams > 0).length;
    const spared = !place.waited && streamed < open;
    let out: Entry | undefined;
    for (const entry of entries.values()) {
      const held = entry.streams > 0;
      if (
        entry.unit === undefined ||
        entry.uses > 0 ||
        (held && (spared || at - entry.builtAt < STREAMS_STAND_MS)) ||
        (!held && last && at - entry.lastUsed < LATELY_MS)
      ) {
        continue;
      }
      const outHeld = out !== undefined && out.streams > 0;
      if (
        out === undefined ||
        (outHeld && !held) ||
        (outHeld === held && entry.lastUsed < out.lastUsed)
      ) {
        out = entry;
      }
    }
    return out;
  };

  /**
   * Hands the places that are free to those that wait, in the order they came, those that give
   * way last, and has a unit closed for each that waits still, where one may be. Run whenever one
   * of these may have changed: a place asked for or given back, a request that ended.
   */
  const settle = (): void => {
    const at = now();
    while (open < awakeAtMost && line.length > 0) {
      (line.find((place) => !givesWay(place, at)) ?? line[0])?.turn?.();
    }
    if (line.length === 0) {
      return;
    }
    let staying = 0;
    for (const entry of entries.values()) {
      staying += entry.place.state === "held" ? 1 : 0;
    }
    const inTurn = [false, true].flatMap((last) =>
      line.filter((place) => givesWay(place, at) === last),
    );
    // Those on their way out make room already.
    for (const place of inTurn.slice(open - staying)) {
      const out = toClose(at, place);
      if (out === undefined || at - out.lastUsed < LATELY_MS) {
        sayCrowded(at);
      }
      if (out === undefined) {
        return;
      }
      if (out.streams > 0) {
        cut.set(out.row.id, at);
      }
      void retire(out, "room");
    }
  };

  /** Waits until a place is this one's, for a bounded while. */
  const placed = (place: Place): Promise<void> =>
    new Promise((resolve, reject) => {
      if (place.state === "over") {
        reject(new WorkspaceUnserved("retired", 1));
        return;
      }
      const end = setTimeout(() => forgo(place, "crowded"), placeWaitedMs);
      const sparing = setTimeout(() => {
        place.waited = true;
        settle();
      }, placeWaitedMs * STREAMS_SPARED_PART);
      place.turn = (none) => {
        clearTimeout(end);
        clearTimeout(sparing);
        place.turn = undefined;
        line.splice(line.indexOf(place), 1);
        if (none === undefined) {
          place.state = "held";
          open += 1;
          resolve();
        } else {
          reject(
            new WorkspaceUnserved(none, none === "crowded" ? Math.ceil(placeWaitedMs / 1000) : 1),
          );
        }
      };
      line.push(place);
      settle();
    });

  /** Ends the wait for a place that is not held yet, and has it never be. */
  const forgo = (place: Place, why: UnservedReason): void => {
    if (place.state === "asked") {
      place.state = "over";
      place.turn?.(why);
    }
  };

  /** Gives a place back, once nothing is open in it. */
  const giveBack = (place: Place): void => {
    if (place.state === "held") {
      place.state = "over";
      open -= 1;
      settle();
    }
  };

  const begin = (row: WorkspaceRow): Entry => {
    const place: Place = {
      workspace: row.id,
      state: "asked",
      waited: false,
      turn: undefined,
    };
    // A place that is free is taken at once, not a turn of the loop later: whoever is told that
    // the workspace changed, or that the process ends, then finds a unit being built, and closes it.
    const held =
      failures.has(row.id) && open >= awakeAtMost
        ? lookAt(row, now()).then(() => placed(place))
        : placed(place);
    const entry: Entry = {
      row,
      place,
      built: held.then(() => construct(row)),
      unit: undefined,
      drained: false,
      inFlight: 0,
      streams: 0,
      uses: 0,
      builtAt: 0,
      lastUsed: now(),
      quiet: undefined,
      retired: undefined,
    };
    entries.set(row.id, entry);
    entry.built.then(
      (unit) => {
        failures.delete(row.id);
        entry.unit = unit;
        entry.builtAt = now();
        if (draining) {
          drainOf(entry);
        }
      },
      (error: unknown) => {
        // Not kept: whoever asks once the failure is no longer believed has it built again.
        if (entries.get(row.id) === entry) {
          entries.delete(row.id);
        }
        const reason = error instanceof WorkspaceUnserved ? error.reason : "failed";
        if (!PASSING.has(reason)) {
          failures.set(row.id, { reason, until: now() + failedForMs });
        }
        forgo(place, reason);
        giveBack(place);
      },
    );
    return entry;
  };

  const note = (row: WorkspaceRow, at: number): void => {
    if (options.noteActive === undefined || row.state !== "active") {
      return;
    }
    const last = noted.get(row.id);
    if (last !== undefined && at - last < NOTE_EVERY_MS) {
      return;
    }
    noted.set(row.id, at);
    options.noteActive(row.id, new Date(at)).catch((error: unknown) => {
      const said = now();
      if (noteFailedSaidAt === undefined || said - noteFailedSaidAt >= NOTE_EVERY_MS) {
        noteFailedSaidAt = said;
        logger.warn(
          { err: error },
          "the control database was not told that a workspace is in use: its work may begin later",
        );
      }
    });
  };

  const sweep = async (): Promise<void> => {
    const at = now();
    const ends: Promise<void>[] = [];
    for (const entry of entries.values()) {
      if (entry.inFlight === 0 && at - entry.lastUsed >= config.control.idleMs) {
        ends.push(retire(entry, "idle"));
      }
    }
    for (const [id, last] of noted) {
      if (at - last >= NOTE_EVERY_MS) {
        noted.delete(id);
      }
    }
    for (const [id, last] of cut) {
      if (at - last >= CUT_GIVES_WAY_MS) {
        cut.delete(id);
      }
    }
    await Promise.all(ends);
  };

  const sweepEveryMs = options.sweepEveryMs ?? SWEEP_EVERY_MS;
  const timer =
    sweepEveryMs > 0
      ? setInterval(() => {
          void sweep();
        }, sweepEveryMs)
      : undefined;
  timer?.unref();

  return {
    async enter(row) {
      if (draining) {
        throw new WorkspaceUnserved("draining", 1);
      }
      if (!served(row)) {
        // Whoever routes answers a workspace being made or taken away as no workspace at all.
        throw new WorkspaceUnserved("retired", 1);
      }
      const at = now();
      let entry = entries.get(row.id);
      if (entry !== undefined && !sameUnit(entry.row, row)) {
        // The registry has moved on, and the change is heard here before it was told.
        void retire(entry, "changed");
        failures.delete(row.id);
        entry = undefined;
      }
      if (entry === undefined) {
        const failed = failures.get(row.id);
        if (failed !== undefined && failed.until > at) {
          throw new WorkspaceUnserved(failed.reason, Math.ceil((failed.until - at) / 1000));
        }
        entry = begin(row);
      }
      const held = entry;
      held.inFlight += 1;
      held.uses += 1;
      held.lastUsed = at;
      /** What the request is to the unit; one that stood still stays so, and one that has left. */
      let is: "using" | "streaming" | "still" | "gone" = "using";
      const streams = (): void => {
        if (is === "using") {
          is = "streaming";
          held.uses -= 1;
          held.streams += 1;
          settle();
        }
      };
      const still = (): void => {
        if (is === "using") {
          is = "still";
          held.uses -= 1;
          settle();
        }
      };
      const leave = (): void => {
        if (is === "gone") {
          return;
        }
        held.inFlight -= 1;
        held.uses -= is === "using" ? 1 : 0;
        held.streams -= is === "streaming" ? 1 : 0;
        is = "gone";
        held.lastUsed = now();
        if (held.inFlight === 0) {
          held.quiet?.();
        }
        settle();
      };
      let unit: ApiUnit;
      try {
        unit = await held.built;
      } catch (error) {
        leave();
        throw error;
      }
      if (held.retired !== undefined) {
        // Taken away while this request waited for it: refused, never answered by a unit that
        // is on its way out, and never by another's.
        leave();
        throw new WorkspaceUnserved("retired", 1);
      }
      note(row, at);
      return { unit, streams, still, leave };
    },
    changed(changes) {
      for (const change of changes) {
        // Whatever changed, what was believed of a failure is asked again.
        failures.delete(change.id);
        const entry = entries.get(change.id);
        if (entry === undefined) {
          continue;
        }
        if (change.after === undefined) {
          void retire(entry, "gone");
        } else if (!served(change.after)) {
          void retire(entry, change.after.state);
        } else if (!sameUnit(entry.row, change.after)) {
          void retire(
            entry,
            entry.row.state === change.after.state ? "changed" : change.after.state,
          );
        }
      }
    },
    sweep,
    awake: () =>
      [...entries.values()].filter((one) => one.place.state === "held").map((one) => one.row.id),
    drain() {
      draining = true;
      if (timer !== undefined) {
        clearInterval(timer);
      }
      // One still being built is told as soon as it is, and one that waits for a place gets none.
      for (const entry of entries.values()) {
        forgo(entry.place, "draining");
        drainOf(entry);
      }
    },
    async close() {
      draining = true;
      if (timer !== undefined) {
        clearInterval(timer);
      }
      for (const entry of [...entries.values()]) {
        void retire(entry, "shutdown");
      }
      // One that closes may not be the last: whatever was taken away until now is waited for.
      while (closing.size > 0) {
        await Promise.all([...closing]);
      }
    },
  };
}
