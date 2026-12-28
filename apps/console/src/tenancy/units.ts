import { systemClock } from "../adapters/system-clock.js";
import type { FrontDoorSignIn } from "../auth/ticket-login.js";
import type { Config, WorkspacesConfig } from "../config/config.js";
import type { Database } from "../db/client.js";
import { WORKSPACE_DATABASE_NAME } from "../db/control/cluster.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { readSessionReach, type SessionReach } from "../db/queries/separation.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { type ApiUnit, type ApiUnitShared, buildApiUnit } from "../roles/api.js";
import type { RegistryChange } from "./registry.js";
import { workspaceConfigOf } from "./unit-config.js";

// The workspaces a process serves (ADR-0360): a unit each, built the first time someone asks
// something of the workspace and closed once nobody has for a while, so that a process holds the
// pools of those in use and of no other. This is the one place that holds them: a request is
// handed the unit of the workspace its host named, counted while it lasts, and never another's.

/** How much of pictures from elsewhere a unit keeps in memory, one of many in its process. */
const UNIT_PICTURE_CACHE_BYTES = 8 * 1024 * 1024;
/** How long a workspace that could not be built is refused before it is tried again. */
const FAILED_FOR_MS = 10_000;
/** How often what nobody uses is looked for. */
const SWEEP_EVERY_MS = 15_000;
/** How often at most a workspace is written down as asked something of. */
const NOTE_EVERY_MS = 60_000;
/** How often at most it is said that more workspaces are asked for at once than the process keeps. */
const CROWDED_SAID_EVERY_MS = 60_000;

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
  /** Its unit was taken away while the request waited for it. */
  | "retired"
  /** The process is shutting down. */
  | "draining"
  /** The process has not read the registry of workspaces yet, and cannot say whose a host is. */
  | "unread";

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
  /** Called once the request has ended: its answer sent whole, or its connection gone. More than once is once. */
  leave(): void;
}

export interface UnitsOptions {
  readonly config: WorkspacesConfig;
  readonly logger: Logger;
  readonly clock?: Clock | undefined;
  /** What the process made once for every unit: the UI's build, the thread of previews. */
  readonly shared?: Pick<ApiUnitShared, "web" | "previews"> | undefined;
  /**
   * What the unit of one workspace, named by its id, signs people in with: the front door and
   * the reading of that workspace's own tickets (ADR-0362). Asked each time a unit is built.
   * Left out, nobody signs in to a unit through a browser, and it is reached with a token alone.
   */
  readonly signIn?: ((workspace: string) => FrontDoorSignIn) | undefined;
  /** Builds a unit; `buildApiUnit` where left out. */
  readonly build?: typeof buildApiUnit | undefined;
  /**
   * Writes down that a workspace was asked something of, so that whoever works for the
   * workspaces hears of it. Called at most once a minute a workspace; one that rejects is logged.
   */
  readonly noteActive?: ((id: string, now: Date) => Promise<void>) | undefined;
  /**
   * The databases of the deployment's workspaces by their names, as the registry keeps them:
   * what the session of a unit must not reach, but its own. Asked each time a unit is built.
   */
  readonly databases?: (() => readonly string[]) | undefined;
  /** How often what nobody uses is looked for; `0` for never, where a test calls `sweep` itself. */
  readonly sweepEveryMs?: number | undefined;
  readonly failedForMs?: number | undefined;
}

export interface Units {
  /**
   * Lets a request into the unit of the workspace its host named, building it where none is
   * built: one build however many ask at once. Rejects with {@link WorkspaceUnserved}.
   */
  enter(row: WorkspaceRow): Promise<Entered>;
  /** What the registry found changed: a unit built with what no longer holds is taken away. */
  changed(changes: readonly RegistryChange[]): void;
  /** Closes the units nobody asked anything of for long enough; resolves once they are closed. */
  sweep(): Promise<void>;
  /** The workspaces whose unit is built or being built, by id. */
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
 * who anyone is there, no worker's job runs in it, and no plugin. Nothing where what its row
 * keeps sealed does not open.
 */
export function unitConfigOf(
  config: WorkspacesConfig,
  row: Parameters<typeof workspaceConfigOf>[1],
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
    plugins: { ...own.plugins, dir: undefined },
  };
}

/**
 * What does not hold of a session that is to serve a workspace (ADR-0364), in words for the log:
 * it must be the workspace's own role in the workspace's own database, hold nothing a
 * workspace's role may not, and reach no database and no role but its own.
 */
export function reachAmiss(reach: SessionReach, name: string): string[] {
  return [
    reach.role === name ? undefined : "its session is not its own role's",
    reach.database === name ? undefined : "its session is not in its own database",
    reach.superuser ? "its role is a superuser" : undefined,
    reach.createdb ? "its role may make databases" : undefined,
    reach.createrole ? "its role may make roles" : undefined,
    reach.replication ? "its role may replicate" : undefined,
    reach.bypassrls ? "its role passes row security" : undefined,
    reach.owns ? undefined : "its database is another role's",
    reach.publicConnects ? "its database is open to every role of the server" : undefined,
    reach.grantees.length === 0
      ? undefined
      : `${reach.grantees.length} other roles are let into its database`,
    reach.connects.length === 0
      ? undefined
      : `its role may connect to ${reach.connects.length} databases that are not its own`,
    reach.reaches.length === 0
      ? undefined
      : `its role is a member of ${reach.reaches.length} roles that hold more than it may`,
    reach.setBy.length === 0 ? undefined : `${reach.setBy.length} other roles may act as its role`,
  ].filter((one) => one !== undefined);
}

/**
 * What stops a workspace from being served or worked for, read over the pool about to do it,
 * and what to say of it in the log; nothing where nothing does. A workspace whose database is
 * at the control database's server is read for what its session reaches (ADR-0364): the control
 * database and `others`, the databases of the deployment's workspaces by their names, as the
 * operator's check asks of the same. One kept at another server, whose roles are its
 * operator's, is asked only whether it answers. Either must be at this build's schema.
 */
export async function unservedOver(
  config: WorkspacesConfig,
  row: Pick<WorkspaceRow, "databaseName" | "databaseUrlSealed">,
  database: Database,
  others: readonly string[] = [],
): Promise<
  | undefined
  | {
      readonly reason: "unreachable" | "separation" | "schema";
      readonly said: Record<string, unknown>;
    }
> {
  if (row.databaseUrlSealed === null) {
    const control = new URL(config.control.url);
    let reach: SessionReach;
    try {
      reach = await readSessionReach(database, {
        databases: [decodeURIComponent(control.pathname.slice(1)), ...others],
        role: decodeURIComponent(control.username),
        like: WORKSPACE_DATABASE_NAME.source,
      });
    } catch (error) {
      return { reason: "unreachable", said: { err: error } };
    }
    const amiss = reachAmiss(reach, row.databaseName);
    if (amiss.length > 0) {
      return { reason: "separation", said: { amiss } };
    }
  } else if (!(await database.ping())) {
    return { reason: "unreachable", said: {} };
  }
  const schema = await getSchemaStatus(database);
  return schema.current ? undefined : { reason: "schema", said: { expected: schema.expected } };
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
    before.blobPrefix === after.blobPrefix
  );
}

/** Whether a workspace in this state has a unit at all. */
const served = (row: WorkspaceRow): boolean => row.state === "active" || row.state === "suspended";

interface Entry {
  readonly row: WorkspaceRow;
  readonly built: Promise<ApiUnit>;
  /** The unit, once it is built. */
  unit: ApiUnit | undefined;
  /** Whether it was told to let its streams go. */
  drained: boolean;
  inFlight: number;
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
  const entries = new Map<string, Entry>();
  /** The units taken out of the map and not yet closed. */
  const closing = new Set<Promise<void>>();
  /** The workspaces that could not be built, why, and until when that is believed. */
  const failures = new Map<string, { readonly reason: UnservedReason; readonly until: number }>();
  /** When each workspace was last written down as asked something of. */
  const noted = new Map<string, number>();
  let draining = false;
  let crowdedSaidAt: number | undefined;
  let noteFailedSaidAt: number | undefined;

  const now = (): number => clock.now().getTime();

  /** What the unit's maker reads over its own pool before anything is wired on it. */
  const admit = (row: WorkspaceRow, log: Logger) => async (database: Database) => {
    const stopped = await unservedOver(config, row, database, options.databases?.() ?? []);
    if (stopped !== undefined) {
      // A workspace that is not held apart is a fault to mend; one away or behind, a state that passes.
      log[stopped.reason === "separation" ? "error" : "warn"](
        stopped.said,
        UNSERVED_SAID[stopped.reason],
      );
      throw new WorkspaceUnserved(stopped.reason, Math.ceil(failedForMs / 1000));
    }
  };

  const construct = async (row: WorkspaceRow): Promise<ApiUnit> => {
    const log = logger.child({ workspace: row.id });
    const own = unitConfigOf(config, row);
    if (own === undefined) {
      log.error(
        "a workspace is not served: what the control database keeps sealed of it does not open under the deployment's secret",
      );
      throw new WorkspaceUnserved("keys", Math.ceil(failedForMs / 1000));
    }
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
        pictureCacheBytes: UNIT_PICTURE_CACHE_BYTES,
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
   * flight have ended or the grace has passed. Whoever asks for the workspace next has a new one
   * built.
   */
  const retire = (entry: Entry, why: string): Promise<void> => {
    if (entries.get(entry.row.id) === entry) {
      entries.delete(entry.row.id);
    }
    if (entry.retired !== undefined) {
      return entry.retired;
    }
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
    });
    closing.add(end);
    entry.retired = end;
    return end;
  };

  /** Makes room for one more where the process keeps as many as it may: the longest unused goes. */
  const makeRoom = (): void => {
    while (entries.size >= config.control.awakeAtMost) {
      let oldest: Entry | undefined;
      let oldestIdle: Entry | undefined;
      for (const entry of entries.values()) {
        if (oldest === undefined || entry.lastUsed < oldest.lastUsed) {
          oldest = entry;
        }
        if (
          entry.inFlight === 0 &&
          (oldestIdle === undefined || entry.lastUsed < oldestIdle.lastUsed)
        ) {
          oldestIdle = entry;
        }
      }
      const out = oldestIdle ?? oldest;
      if (out === undefined) {
        return;
      }
      if (oldestIdle === undefined) {
        const at = now();
        if (crowdedSaidAt === undefined || at - crowdedSaidAt >= CROWDED_SAID_EVERY_MS) {
          crowdedSaidAt = at;
          logger.warn(
            { awakeAtMost: config.control.awakeAtMost },
            "more workspaces are asked something of at once than this process keeps (WORKSPACES_AWAKE_AT_MOST): one in use is closed for another",
          );
        }
      }
      void retire(out, "room");
    }
  };

  const begin = (row: WorkspaceRow): Entry => {
    makeRoom();
    const entry: Entry = {
      row,
      built: construct(row),
      unit: undefined,
      drained: false,
      inFlight: 0,
      lastUsed: now(),
      quiet: undefined,
      retired: undefined,
    };
    entries.set(row.id, entry);
    entry.built.then(
      (unit) => {
        entry.unit = unit;
        if (draining) {
          drainOf(entry);
        }
      },
      (error: unknown) => {
        // Not kept: whoever asks once the failure is no longer believed has it built again.
        if (entries.get(row.id) === entry) {
          entries.delete(row.id);
        }
        failures.set(row.id, {
          reason: error instanceof WorkspaceUnserved ? error.reason : "failed",
          until: now() + failedForMs,
        });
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
    for (const [id, until] of failures) {
      if (until.until <= at) {
        failures.delete(id);
      }
    }
    for (const [id, last] of noted) {
      if (at - last >= NOTE_EVERY_MS) {
        noted.delete(id);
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
        failures.delete(row.id);
        entry = begin(row);
      }
      const held = entry;
      held.inFlight += 1;
      held.lastUsed = at;
      let left = false;
      const leave = (): void => {
        if (left) {
          return;
        }
        left = true;
        held.inFlight -= 1;
        held.lastUsed = now();
        if (held.inFlight === 0) {
          held.quiet?.();
        }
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
      return { unit, leave };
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
    awake: () => [...entries.keys()],
    drain() {
      draining = true;
      if (timer !== undefined) {
        clearInterval(timer);
      }
      // One still being built is told as soon as it is.
      for (const entry of entries.values()) {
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
