import { INVITATION_KEPT_DAYS } from "@skillcdn/console/api";
import { systemClock } from "../adapters/system-clock.js";
import type { Config, WorkspacesConfig } from "../config/config.js";
import { SERVING_CONNECT_MS } from "../db/client.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import { settleIdentities } from "../db/control/identities.js";
import { forgetInvitedOver, sweepInvitations } from "../db/control/invitations.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import {
  WORKSPACE_AWAKE_CHANNEL,
  type WorkspaceRow,
  workspaceNameOf,
} from "../db/control/workspaces.js";
import { startChannelListener } from "../db/listener.js";
import type { Logger } from "../logger.js";
import { NOTICES_AFTER_START_MS } from "../plugins/notices.js";
import type { Clock } from "../ports/clock.js";
import { PREVIEW_WORKER } from "../previews/previews.js";
import { PreviewThread } from "../previews/thread.js";
import {
  buildWorkerUnit,
  passErasures,
  passPlugins,
  type WorkerUnit,
  type WorkerUnitShared,
} from "../roles/worker.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME } from "../version.js";
import { openWorkspacesPlugins, type WorkspacesPlugins } from "./plugins.js";
import { openRegistry, type WorkspaceRegistry } from "./registry.js";
import { atMost, severalAtATime } from "./several.js";
import { workspaceConfigOf } from "./unit-config.js";
import { neighboursOf, unservedAt } from "./unserved.js";

// The worker's work over a deployment that holds several workspaces (ADR-0369), which the
// `worker` role does, or an `api` that carries it (`WORKER_IN_PROCESS`). A workspace's jobs are
// the worker's unit over its database (ADR-0360), the code a single console runs. One that is
// awake, used in the last minutes, keeps its unit: its jobs run by their own timers, as a single
// console's do. One that is quiet holds no pool and no timer: every few minutes each quiet
// workspace gets one pass of every job, a few at a time, and its pool is closed after it. So a
// deployment of many workspaces, most of them idle, holds the connections of the few in use, and
// of no more than a process keeps at once (`WORKSPACES_AWAKE_AT_MOST`): one that wakes past that
// gets the quiet ones' pass until another falls quiet. A workspace that is half made or being
// taken away gets no job, and one that is suspended a pass of two things alone: the erasure of a
// member that began goes on in it, and who belongs to it is told (`passErasures`). One that is closed gets
// that pass until nothing of it is left, and is then not looked at again until it is opened: it
// costs what it takes on a disk (ADR-0370). Each workspace is settled
// in a lane of its own: one whose database is away or whose jobs fail keeps no other waiting.
//
// A plugin's hooks and jobs run with a workspace's own while it is awake. A quiet one's have a pass
// apart from the pass of its other jobs (ADR-0372), a few workspaces at a time: a plugin's job may
// take minutes, and neither the board of another workspace waits for it nor this one's.

/** How long after it was last used a workspace keeps its jobs running. */
export const AWAKE_FOR_MS = 10 * 60_000;
/** How often the workspaces that are quiet get one pass of every job. */
export const QUIET_PASS_EVERY_MS = 5 * 60_000;
/** How many quiet workspaces are passed over at once, and how many sets of jobs are started at once. */
export const WORKSPACES_AT_A_TIME = 4;
/** How many quiet workspaces' plugins are passed over at once, beside the passes of their other jobs. */
export const PLUGIN_PASSES_AT_A_TIME = 4;
/**
 * How long one workspace's plugins may take of a pass before it is cut off: longer than any one
 * job may, so that each gets its turn, whole, in this pass or the next.
 */
const PLUGIN_PASS_WITHIN_MS = 10 * 60_000;
/** How often it looks for a workspace that fell quiet, and for one whose jobs could not be started. */
const LOOK_EVERY_MS = 30_000;
/** How long after its end an invitation is kept, with the account that used it, for the record an operator reads (ADR-0368). */
export const INVITATION_KEPT_MS = INVITATION_KEPT_DAYS * 24 * 60 * 60_000;
/** How long a workspace whose jobs could not be started is left before they are tried again. */
const TRY_AGAIN_AFTER_MS = 60_000;

/** Why a workspace gets no job, in the one line that says it gets none. */
const NO_JOB_SAID = {
  keys: "what the control database keeps sealed of it does not open under the deployment's secret",
  unreachable: "its database did not answer",
  separation: "it is not held apart from the others: admin workspace check reads the same",
  schema: "its database is behind this build's schema, until migrate brings it there",
} as const;
type NoJob = keyof typeof NO_JOB_SAID;
/** The line of a workspace that gets no job, with `why`: said once, until that changes. */
export const NO_JOB = "no job runs for a workspace";
/** The line of a process that runs the jobs of as many workspaces as it keeps, and of how many it passes over instead. */
export const NO_ROOM =
  "more workspaces are in use than this process keeps the jobs of (WORKSPACES_AWAKE_AT_MOST): the others get the quiet ones' pass";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface WorkspacesWorkerOptions {
  readonly config: WorkspacesConfig;
  readonly logger: Logger;
  readonly clock?: Clock | undefined;
  /**
   * The registry a process holds already, which stays its own to close: an `api` that carries
   * the worker's work. Left out, one is opened here over a control database of its own.
   */
  readonly registry?: WorkspaceRegistry | undefined;
  /** The control database's handle beside that registry, its owner's to close as well. */
  readonly control?: ControlDatabase | undefined;
  /** The thread of previews a process has already, its own to close as well; one is made here where left out. */
  readonly previewThread?: PreviewThread | undefined;
  /**
   * The plugins as a process has read them already, its own to close: an `api` that carries the
   * worker's work. Left out where the registry is, they are read here; with a registry handed
   * over and no plugins, none runs.
   */
  readonly plugins?: WorkspacesPlugins | undefined;
  /** Builds a workspace's jobs and runs the first pass of each: the worker's unit, unless a test says otherwise. */
  readonly build?: typeof buildWorkerUnit | undefined;
  /** Goes on with the erasures of a workspace that is suspended or closed: `passErasures`, unless a test says otherwise. */
  readonly passSuspended?: typeof passErasures | undefined;
  readonly awakeForMs?: number | undefined;
  readonly quietPassEveryMs?: number | undefined;
  readonly lookEveryMs?: number | undefined;
  readonly tryAgainAfterMs?: number | undefined;
  /** The listening connections' waits, which a test makes short. */
  readonly reconnectDelayMs?: number | undefined;
  readonly askEveryMs?: number | undefined;
  readonly answerWithinMs?: number | undefined;
  /** When what is still under way over any database is cut off, where the process is told to stop (`stop.ts`). */
  readonly over?: Stop["over"] | undefined;
}

export interface WorkspacesWorker {
  /** The workspaces whose jobs run by their timers now, by id. */
  awake(): readonly string[];
  /**
   * Stops everything, and builds nothing more: a start and a quiet one's pass under way end
   * first, with the sweep each is in, then every workspace's jobs and pool, the thread they draw
   * with where it was made here, the listening connection, and the registry and the control
   * database where they were opened here.
   */
  close(): Promise<void>;
}

/**
 * Whether a set of jobs built from one reading of a workspace's row still fits another: the same
 * database, secrets, name, files and bounds (ADR-0365), at the schema the row said. A rollout
 * that writes another schema has them built again, and so asked again whether the database holds
 * this build's.
 */
export const fits = (built: WorkspaceRow, row: WorkspaceRow): boolean =>
  built.schemaVersion === row.schemaVersion &&
  built.databaseName === row.databaseName &&
  built.databasePasswordSealed === row.databasePasswordSealed &&
  built.databaseUrlSealed === row.databaseUrlSealed &&
  built.secretSealed === row.secretSealed &&
  built.secretPreviousSealed === row.secretPreviousSealed &&
  built.name === row.name &&
  built.host === row.host &&
  built.blobPrefix === row.blobPrefix &&
  built.limitSet === row.limitSet &&
  JSON.stringify(built.limits) === JSON.stringify(row.limits) &&
  built.limitsUntil?.getTime() === row.limitsUntil?.getTime();

/**
 * Starts the worker's work over every workspace of the deployment, and answers once the registry
 * is read: the jobs of the workspaces that are awake start, and the first pass over the quiet
 * ones, behind it. Rejects where the control database cannot be read at the start.
 */
export async function startWorkspacesWorker(
  options: WorkspacesWorkerOptions,
): Promise<WorkspacesWorker> {
  const { config, logger, over } = options;
  const clock = options.clock ?? systemClock;
  const build = options.build ?? buildWorkerUnit;
  const goOnErasing = options.passSuspended ?? passErasures;
  const awakeForMs = options.awakeForMs ?? AWAKE_FOR_MS;
  const tryAgainAfterMs = options.tryAgainAfterMs ?? TRY_AGAIN_AFTER_MS;

  /** The control database, where it was opened here and so is closed here. */
  let control: ControlDatabase | undefined;
  let registry: WorkspaceRegistry;
  let { plugins } = options;
  if (options.registry === undefined) {
    control = createControlDatabase({
      connectionString: config.control.url,
      ca: config.database.ca,
      maxConnections: 2,
      connectTimeoutMs: SERVING_CONNECT_MS,
      applicationName: `${APP_NAME}-worker`,
      over,
    });
    try {
      const schema = await getControlSchemaStatus(control);
      if (!schema.current) {
        throw new Error(
          `the control database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
        );
      }
      plugins ??= await openWorkspacesPlugins(config, { control, logger });
      void plugins?.catalogue.warm();
      registry = await openRegistry({
        control,
        connectionString: config.control.url,
        ca: config.database.ca,
        logger,
        clock,
        reconnectDelayMs: options.reconnectDelayMs,
        askEveryMs: options.askEveryMs,
        answerWithinMs: options.answerWithinMs,
        over,
      });
    } catch (error) {
      if (options.plugins === undefined) {
        await plugins?.close();
      }
      await control.close();
      throw error;
    }
  } else {
    registry = options.registry;
  }
  const kept = control ?? options.control;
  // The thread that draws previews is the process's own, and one for every workspace.
  const previewThread =
    options.previewThread ?? new PreviewThread({ worker: PREVIEW_WORKER, logger });
  const keepAtMost = config.control.awakeAtMost;

  /** The workspaces whose jobs run by their timers, with the row each was built from. */
  const units = new Map<string, { readonly unit: WorkerUnit; readonly row: WorkspaceRow }>();
  /** The workspaces whose jobs are being started, each of which will hold a place among `units`. */
  const beginning = new Set<string>();
  /** Whether this process runs the jobs of as many workspaces as it keeps at once. */
  const full = (): boolean => units.size + beginning.size >= keepAtMost;
  /** When a workspace was last told awake on the channel: the registry's own reading may be older. */
  const heard = new Map<string, number>();
  /** When a workspace's jobs last could not be started. */
  const failed = new Map<string, number>();
  /** The closed workspaces with nothing left to do in them, since nobody can ask anything of one: until its row changes. */
  const atRest = new Set<string>();
  /** What was last said of a workspace that gets no job, so that it is said once and not at every look. */
  const said = new Map<string, string>();
  /** The work under way for each workspace, one step after another. */
  const lanes = new Map<string, Promise<void>>();
  const queued = new Set<string>();
  /**
   * Ends the wait for a workspace's erasures (ADR-0352), by its id, while its one pass runs: for
   * one whose jobs are to run now or that is served no longer, and as the worker stops.
   */
  const hurry = new Map<string, () => void>();
  const starting = atMost(WORKSPACES_AT_A_TIME);
  /** The passes over quiet workspaces' plugins, under way or waiting for their turn, each with what cuts it off. */
  const pluginPasses = new Map<
    string,
    { readonly cut: AbortController; readonly done: Promise<void> }
  >();
  const passingPlugins = atMost(PLUGIN_PASSES_AT_A_TIME);
  const startedAt = clock.now().getTime();
  let closed = false;
  /** Tells the passes under way that this ends, between two sweeps. */
  const ending = new AbortController();

  /** Whether a workspace is served and was used lately: by what its row says, or by what was heard since. */
  const isAwake = (row: WorkspaceRow, now: number): boolean =>
    row.state === "active" &&
    now - Math.max(row.lastActiveAt?.getTime() ?? 0, heard.get(row.id) ?? 0) < awakeForMs;

  /** Says why a workspace gets no job, once for each state of its row it is true of. */
  const sayOnce = (row: WorkspaceRow, why: NoJob, detail: Record<string, unknown> = {}): void => {
    const key = `${why}|${row.schemaVersion}|${row.secretSealed}|${row.databasePasswordSealed}`;
    if (said.get(row.id) !== key) {
      said.set(row.id, key);
      // What a rollout or an answer of its server mends passes; the others are a fault to mend.
      const level = why === "schema" || why === "unreachable" ? "warn" : "error";
      logger[level]({ slug: row.slug, ...detail, why: NO_JOB_SAID[why] }, NO_JOB);
    }
  };

  const neighbours = neighboursOf({
    names: () => registry.all().map((one) => one.databaseName),
    logger,
    now: () => clock.now().getTime(),
  });

  /**
   * What stops a workspace's jobs, asked of its own database before every start and every pass,
   * whatever its row says, on a connection that is closed after: the same as stops it from being
   * served (`unservedAt`). A job is code that writes: it is not run through a session that
   * reaches further than its workspace, nor over a schema the build is ahead of.
   */
  const stoppedBy = (row: WorkspaceRow, unit: Config): ReturnType<typeof unservedAt> =>
    unservedAt(config, row, unit, {
      applicationName: `${APP_NAME}-worker`,
      neighbours,
      over,
    });

  /** Whether jobs may be built from this reading of a workspace's row: nothing was closed, and the workspace stands as it did and the row as it was read. */
  const holds = (row: WorkspaceRow): boolean => {
    const now = registry.byId(row.id);
    return !closed && now !== undefined && now.state === row.state && fits(row, now);
  };

  /**
   * Which accounts are in a workspace, for the list the front door shows somebody of their own
   * workspaces (ADR-0368): the workspace says it, and only here is it known where it goes.
   */
  const accountsOf = (id: string): Pick<WorkerUnitShared, "tellAccounts"> =>
    kept === undefined
      ? {}
      : {
          tellAccounts: async (accounts) => {
            await settleIdentities(kept, id, accounts);
          },
        };

  /**
   * What a workspace's jobs are built from, once its database was asked whether they may run;
   * nothing, and why said, where it gets none; and `passed` where it changed while its database
   * was asked, which may take many seconds: whatever changed it settles the workspace again. What
   * is built from it is built in the same tick: nothing may change between the two.
   */
  const fitFor = async (row: WorkspaceRow): Promise<Config | "passed" | undefined> => {
    const unit = workspaceConfigOf(config, row);
    if (unit === undefined) {
      sayOnce(row, "keys");
      return undefined;
    }
    const stopped = await stoppedBy(row, unit);
    if (!holds(row)) {
      return "passed";
    }
    if (stopped !== undefined) {
      sayOnce(row, stopped.reason, stopped.said);
      return undefined;
    }
    said.delete(row.id);
    return unit;
  };

  /**
   * A workspace's jobs, built and passed once, its plugins' among them but for a quiet one's, or
   * what `fitFor` answers in their place. Rejects where they cannot be built.
   */
  const open = async (
    row: WorkspaceRow,
    quiet: boolean,
  ): Promise<WorkerUnit | "passed" | undefined> => {
    const unit = await fitFor(row);
    if (unit === undefined || unit === "passed") {
      return unit;
    }
    return build(unit, logger.child({ slug: row.slug }), {
      previewThread,
      asked: ending.signal,
      over,
      plugins: quiet ? undefined : plugins?.of(row),
      withoutPlugins: quiet || plugins === undefined,
      nameElsewhere: kept === undefined ? undefined : workspaceNameOf(kept, row, () => clock.now()),
      ...accountsOf(row.id),
    });
  };

  /** The pass a workspace gets that is suspended or closed: its erasures, and which accounts are in it. Rejects where its database fails it. */
  const passSuspended = async (row: WorkspaceRow): Promise<void> => {
    const unit = await fitFor(row);
    if (unit === undefined || unit === "passed") {
      return;
    }
    const cut = new AbortController();
    hurry.set(row.id, () => cut.abort());
    try {
      const left = await goOnErasing(unit, logger.child({ slug: row.slug }), {
        over,
        ending: cut.signal,
        ...accountsOf(row.id),
      });
      if (!left && row.state === "closed" && registry.byId(row.id)?.state === "closed") {
        atRest.add(row.id);
      }
    } finally {
      hurry.delete(row.id);
    }
  };

  /**
   * Has the plugins of a quiet workspace passed over in their turn, unless a pass of theirs is
   * under way or waits for one already. Its database was found fit a moment ago, by the pass of
   * its other jobs. Never rejects.
   */
  const passPluginsOf = (id: string): void => {
    if (plugins === undefined || closed || pluginPasses.has(id)) {
      return;
    }
    const cut = new AbortController();
    const done = passingPlugins(async () => {
      const row = registry.byId(id);
      const unit = row === undefined ? undefined : workspaceConfigOf(config, row);
      if (
        plugins === undefined ||
        row === undefined ||
        unit === undefined ||
        cut.signal.aborted ||
        !passedOver(row)
      ) {
        return;
      }
      const timer = setTimeout(() => cut.abort(), PLUGIN_PASS_WITHIN_MS);
      try {
        await passPlugins(unit, logger.child({ slug: row.slug }), {
          previewThread,
          over,
          plugins: plugins.of(row),
          tellsNotices: clock.now().getTime() - startedAt >= NOTICES_AFTER_START_MS,
          ending: cut.signal,
        });
      } catch (error) {
        logger.error(
          { err: error, slug: row.slug },
          "a quiet workspace's plugins were not passed over",
        );
      } finally {
        clearTimeout(timer);
      }
    }).finally(() => {
      pluginPasses.delete(id);
    });
    pluginPasses.set(id, { cut, done });
  };

  /** Runs a step for a workspace after whatever is under way for it; never rejects. */
  const inLane = (id: string, step: () => Promise<void>): Promise<void> => {
    const next = (lanes.get(id) ?? Promise.resolve()).then(step).catch((error: unknown) => {
      logger.error({ err: error, workspaceId: id }, "a workspace's jobs could not be settled");
    });
    lanes.set(id, next);
    void next.then(() => {
      if (lanes.get(id) === next) {
        lanes.delete(id);
      }
    });
    return next;
  };

  const shut = async (id: string): Promise<void> => {
    const held = units.get(id);
    if (held === undefined) {
      return;
    }
    units.delete(id);
    try {
      await held.unit.close();
    } catch (error) {
      logger.error({ err: error, slug: held.row.slug }, "a workspace's jobs did not stop cleanly");
    }
  };

  /** Brings a workspace's jobs to what its row and the clock say: running where it is awake, and built from the row as it is now. */
  const settle = (id: string): void => {
    if (closed) {
      return;
    }
    // One that is awake and has no room yet keeps its pass, which is all it gets.
    const asked = registry.byId(id);
    if (asked === undefined || !passedOver(asked)) {
      hurry.get(id)?.();
    }
    if (queued.has(id)) {
      return;
    }
    queued.add(id);
    void inLane(id, async () => {
      queued.delete(id);
      if (closed) {
        return;
      }
      const row = registry.byId(id);
      const now = clock.now().getTime();
      const held = units.get(id);
      const wanted = row !== undefined && isAwake(row, now);
      if (held !== undefined && (row === undefined || !wanted || !fits(held.row, row))) {
        await shut(id);
        if (!wanted) {
          logger.info({ slug: held.row.slug, state: row?.state }, "workspace's jobs stopped");
        }
      }
      if (row === undefined || !wanted || units.has(id)) {
        return;
      }
      const failedAt = failed.get(id);
      if (failedAt !== undefined && now - failedAt < tryAgainAfterMs) {
        return;
      }
      try {
        const started = await starting(async () => {
          // Read again as its turn comes: it may have waited behind others' starts, and what
          // was true of it when it was queued, awake and of this row, may not be any more.
          const current = registry.byId(id);
          if (
            closed ||
            current === undefined ||
            !isAwake(current, clock.now().getTime()) ||
            full()
          ) {
            return "passed" as const;
          }
          beginning.add(id);
          const unit = await open(current, false);
          return unit === undefined || unit === "passed" ? unit : { unit, row: current };
        });
        if (started === "passed") {
          return;
        }
        if (started === undefined) {
          failed.set(id, clock.now().getTime());
        } else if (closed) {
          await started.unit.close();
        } else {
          units.set(id, started);
          failed.delete(id);
          logger.info({ slug: started.row.slug }, "workspace awake: its jobs run");
        }
      } catch (error) {
        failed.set(id, clock.now().getTime());
        logger.error({ err: error, slug: row.slug }, "a workspace's jobs could not be started");
      } finally {
        beginning.delete(id);
      }
    });
  };

  /** Whether a workspace is served, and its jobs are not running nor about to: it is quiet, or there is no room for it. */
  const passedOver = (row: WorkspaceRow): boolean =>
    row.state === "active" &&
    !units.has(row.id) &&
    !beginning.has(row.id) &&
    (!isAwake(row, clock.now().getTime()) || full());

  /** Takes from the invitations that are over whom they were for, and away the ones that ended long enough ago; what fails is the next pass's work. */
  const sweepOver = async (): Promise<void> => {
    if (kept === undefined) {
      return;
    }
    try {
      const now = clock.now();
      await forgetInvitedOver(kept, now);
      const before = new Date(now.getTime() - INVITATION_KEPT_MS);
      if ((await sweepInvitations(kept, before)) > 0) {
        logger.info("invitations that ended long ago were removed");
      }
    } catch (error) {
      logger.warn({ err: error }, "the invitations that ended were not removed");
    }
  };

  /**
   * One pass of every job for each workspace whose jobs do not run, a few at a time, each pool
   * closed after its pass; for one that is suspended or closed, of its erasures alone. An erasure under way
   * is gone on with for as long as its job's pass may take, which is bounded, and by the next pass
   * after it.
   */
  let passing: Promise<void> | undefined;
  const passQuiet = (): void => {
    if (closed || passing !== undefined) {
      return;
    }
    const suspended = (row: WorkspaceRow): boolean =>
      row.state === "suspended" || (row.state === "closed" && !atRest.has(row.id));
    const quiet = registry.all().filter((row) => passedOver(row) || suspended(row));
    const now = clock.now().getTime();
    const inUse = quiet.filter((row) => isAwake(row, now)).length;
    if (inUse > 0) {
      logger.warn({ awakeAtMost: keepAtMost, passedOver: inUse }, NO_ROOM);
    }
    const sweeping = sweepOver();
    passing = severalAtATime(quiet, WORKSPACES_AT_A_TIME, ({ id }) =>
      inLane(id, async () => {
        // Read again in its lane: one that woke meanwhile has its jobs running, or soon will.
        const row = registry.byId(id);
        if (closed || row === undefined || !(passedOver(row) || suspended(row))) {
          return;
        }
        try {
          if (suspended(row)) {
            await passSuspended(row);
            return;
          }
          const unit = await open(row, true);
          if (unit !== undefined && unit !== "passed") {
            const hurried = new Promise<void>((resolve) => {
              hurry.set(id, resolve);
              if (closed) {
                resolve();
              }
            });
            await Promise.race([unit.passed(), hurried]);
            hurry.delete(id);
            await unit.close();
            passPluginsOf(id);
          }
        } catch (error) {
          logger.error({ err: error, slug: row.slug }, "a quiet workspace's pass failed");
        }
      }),
    ).then(async () => {
      await sweeping;
      passing = undefined;
    });
  };

  /** Finds the workspaces whose jobs are not what the clock says: one that fell quiet, one that could not be started. */
  const look = (): void => {
    const now = clock.now().getTime();
    for (const [id, at] of heard) {
      if (now - at >= awakeForMs) {
        heard.delete(id);
      }
    }
    for (const row of registry.all()) {
      if (isAwake(row, now) !== units.has(row.id)) {
        settle(row.id);
      }
    }
    for (const id of units.keys()) {
      if (registry.byId(id) === undefined) {
        settle(id);
      }
    }
  };

  const unsubscribe = registry.onChange((changes) => {
    for (const change of changes) {
      failed.delete(change.id);
      atRest.delete(change.id);
      if (change.after?.state !== "active") {
        // Suspended, closed, or on its way out: a plugin at work in it is not waited for.
        pluginPasses.get(change.id)?.cut.abort();
      }
      settle(change.id);
    }
  });
  const listener = startChannelListener({
    connectionString: config.control.url,
    ca: config.database.ca,
    logger,
    what: "awake",
    applicationName: `${APP_NAME}-awake`,
    channels: [WORKSPACE_AWAKE_CHANNEL],
    onNotification: (_channel, payload) => {
      if (UUID.test(payload)) {
        heard.set(payload, clock.now().getTime());
        failed.delete(payload);
        settle(payload);
      }
    },
    // A notification missed while it was not listening is in the registry's own reading, which
    // carries when each workspace was last used.
    onListening: () => {},
    reconnectDelayMs: options.reconnectDelayMs,
    askEveryMs: options.askEveryMs,
    answerWithinMs: options.answerWithinMs,
    over,
  });
  logger.info({ workspaces: registry.all().length }, "worker running over the workspaces");
  look();
  passQuiet();
  const lookTimer = setInterval(look, options.lookEveryMs ?? LOOK_EVERY_MS);
  const passTimer = setInterval(passQuiet, options.quietPassEveryMs ?? QUIET_PASS_EVERY_MS);

  return {
    awake: () => [...units.keys()],
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      ending.abort();
      for (const { cut } of pluginPasses.values()) {
        cut.abort();
      }
      for (const go of hurry.values()) {
        go();
      }
      clearInterval(lookTimer);
      clearInterval(passTimer);
      unsubscribe();
      // What is under way for a workspace first, a start or a quiet one's pass: each is a step
      // of its lane, and a step that begins from here on does nothing. Then the jobs that run,
      // and after them what they were handed: the thread they draw with, and what told of the
      // workspaces, which a step may still read while it ends.
      await Promise.all([...lanes.values()]);
      await passing;
      await Promise.all([
        ...[...units.keys()].map(shut),
        ...[...pluginPasses.values()].map(({ done }) => done),
      ]);
      if (options.previewThread === undefined) {
        await previewThread.close();
      }
      await listener.close();
      if (options.plugins === undefined) {
        await plugins?.close();
      }
      if (control !== undefined) {
        await registry.close();
        await control.close();
      }
    },
  };
}

/**
 * The `worker` role where the deployment names a control database: the work above, until the
 * platform stops the container. Resolves when the process has shut down, within its grace
 * (`withinGrace`).
 */
export function runWorkspacesWorker(
  config: WorkspacesConfig,
  logger: Logger,
  stopped: Promise<Signalled> = shutdownSignal(),
): Promise<void> {
  // `stopped` is what the entry point listened for before this module was loaded, as for the
  // role over one database (stop.ts): a signal that comes while it starts is kept, and the wait
  // holds the process where no database answers yet.
  return withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, async (stop) => {
    const worker = await startWorkspacesWorker({ config, logger, over: stop.over });
    const signal = await untilStopped(stop.told);
    logger.info({ signal }, "shutting down");
    await worker.close();
    logger.info("shutdown complete");
  });
}
