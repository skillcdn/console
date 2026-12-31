import { systemClock } from "../adapters/system-clock.js";
import { createSecrets } from "../auth/secrets.js";
import { type Config, WORKER_POOL_MAX } from "../config/config.js";
import { createDatabase, type Database, SERVING_CONNECT_MS } from "../db/client.js";
import { anyErasureLeft } from "../db/queries/erasure.js";
import { anyPluginEnabled } from "../db/queries/plugins.js";
import type { NameElsewhere } from "../db/queries/workspaces.js";
import { Archivist } from "../jobs/archivist.js";
import { BoardWakes } from "../jobs/board-wakes.js";
import { BoundsWatch } from "../jobs/bounds-watch.js";
import { DIRECTORY_SYNC_INTERVAL_MS } from "../jobs/directory-sync.js";
import { ERASER_INTERVAL_MS, Eraser } from "../jobs/eraser.js";
import { IdentityReport, type MemberAccount } from "../jobs/identity-report.js";
import { Janitor } from "../jobs/janitor.js";
import { RunCloser } from "../jobs/run-closer.js";
import { RunnerWatch } from "../jobs/runner-watch.js";
import { TranscriptArchivist } from "../jobs/transcript-archivist.js";
import type { Logger } from "../logger.js";
import type { SharedPlugins } from "../plugins/catalogue.js";
import type { Plugins } from "../plugins/registry.js";
import type { BlobStore } from "../ports/blob-store.js";
import { PREVIEW_WORKER, Previews } from "../previews/previews.js";
import type { PreviewThread } from "../previews/thread.js";
import { quotasOf } from "../quotas.js";
import { organizationPackOf } from "../skills.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import {
  blobStoreOf,
  ORGANIZATION_SYNC_INTERVAL_MS,
  organizationOf,
  passPluginStreams,
  pluginsOf,
  startPluginStreams,
  workspaceResolver,
} from "./api.js";
import { memberReadingsOf, workspaceDirectoryOf } from "./member-readings.js";

/** How often what time has ended is removed. */
const JANITOR_INTERVAL_MS = 15 * 60_000;
/** How often what was done or dropped long enough ago is put away (ADR-0029). */
const ARCHIVE_INTERVAL_MS = 60 * 60_000;
/**
 * How long the plugins' hooks and jobs under way get to finish as a process that holds several
 * workspaces ends its work for one, before their hosts are ended: what is cut off runs again.
 */
export const PLUGINS_FINISH_WITHIN_MS = 10_000;
/** How often a run not heard from for long enough is ended (ADR-0041). */
const RUN_CLOSE_INTERVAL_MS = 15 * 60_000;

/**
 * The `worker` role: what the console does by the clock and from the feed, which no request
 * waits for. There is no job queue: each job below sweeps once at the start and then by its
 * own timer, and keeps what it must remember in the database. They are the sweep of what time
 * has ended, the erasures that are under way (ADR-0352), the watch on the agent accounts' runners and the board's wakes (ADR-0085), the
 * putting away of closed work, of the transcript's months that are past (ADR-0230), and the
 * ending of runs not heard from where the deployment keeps them on, the reading of the organization at the git host where one is named
 * (ADR-0022) and of the Workspace's directory at Google where a domain is named (ADR-0242), and the plugins' hooks and jobs in a host of this process's own. Any number may
 * run; each is interruptible: a pass that a signal cuts short is the next one's work. Resolves
 * when the process has shut down, within its grace (`withinGrace`).
 */
export function runWorker(
  config: Config,
  logger: Logger,
  stopped: Promise<Signalled> = shutdownSignal(),
): Promise<void> {
  return withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, (stop) =>
    workUntil(stop, config, logger),
  );
}

async function workUntil(stop: Stop, config: Config, logger: Logger): Promise<void> {
  // What the entry point listened for before this module was loaded (stop.ts): a signal that
  // comes while the modules load is kept, and one that comes while the first sweeps run ends
  // them at the one in hand. The wait holds the process, which the jobs' timers do not: a worker
  // whose database is away at its start stays, and each job tries again at its next pass.
  const unit = await buildWorkerUnit(config, logger, { asked: stop.asked, over: stop.over });
  const signal = await untilStopped(stop.told);
  logger.info({ signal }, "shutting down");
  await unit.close();
  logger.info("shutdown complete");
}

/**
 * The worker's jobs over one database (ADR-0360), swept once and running by their timers: what
 * the `worker` role is for the one workspace of a deployment, held by the value and by nothing in
 * a module's scope, so that a process may run several, each over a database of its own.
 */
export interface WorkerUnit {
  /**
   * Resolves when the first pass of every job is over. All but one are when the unit is built;
   * the erasures (ADR-0352) take their time, bounded, beside the others: whoever builds a unit
   * for one pass waits for them here.
   */
  passed(): Promise<void>;
  /**
   * Stops every job at once, the sweep each is in finished first, an erasure's with the step in
   * hand, then the plugins and their host, a thread of previews of its own, and the pool last.
   */
  close(): Promise<void>;
}

/** What a process that works for several workspaces made once, and hands the jobs of each. */
export interface WorkerUnitShared {
  /** The thread previews are drawn in, its maker's to close. Left out, the unit has one of its own. */
  readonly previewThread?: PreviewThread | undefined;
  /** Told which accounts are in the workspace, whole, at every pass; left out, nobody asks. */
  readonly tellAccounts?: ((accounts: readonly MemberAccount[]) => Promise<void>) | undefined;
  /** The workspace's name where a deployment of several keeps it. Left out, its configuration says it. */
  readonly nameElsewhere?: Pick<NameElsewhere, "standing"> | undefined;
  /** Aborted as the process is told to stop: a first pass begins no other sweep then (`stop.ts`). */
  readonly asked?: Stop["asked"] | undefined;
  /** When what still runs over the unit's pool is cut off, where its process is told to stop (`stop.ts`). */
  readonly over?: Stop["over"] | undefined;
  /**
   * What the process read of the plugins once, with what is this workspace's of them (ADR-0372).
   * Left out, the unit reads the directory its configuration names, as a console's one worker does.
   */
  readonly plugins?: SharedPlugins | undefined;
  /**
   * Whether the unit runs no plugin's hook or job, whatever its configuration names: a quiet
   * workspace's are passed over apart from its other jobs (`passPlugins`).
   */
  readonly withoutPlugins?: boolean | undefined;
}

/**
 * Builds the jobs of one database and runs the first pass of each (ADR-0360). `shared` is what
 * the process made once: the thread previews are drawn in, where several units draw with one,
 * which is then its maker's to close, and what it read of the plugins; where the deployment
 * holds several workspaces, who is told which accounts are in this one (ADR-0368); and, where the
 * process is told to stop, when: a first pass learns of it between two sweeps (`asked`), and what
 * is under way when the grace is over is cut off (`over`). One that cannot be built leaves
 * nothing open.
 */
export async function buildWorkerUnit(
  config: Config,
  logger: Logger,
  shared: WorkerUnitShared = {},
): Promise<WorkerUnit> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: WORKER_POOL_MAX,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-worker`,
    over: shared.over,
  });
  // The plugins' previews of pictures, drawn in a thread of this process (ADR-0287).
  const previews = new Previews({
    ...(shared.previewThread === undefined
      ? { worker: PREVIEW_WORKER }
      : { thread: shared.previewThread }),
    logger,
  });
  try {
    return await startWorkerUnit(config, logger, shared, database, previews);
  } catch (error) {
    await previews.close();
    await database.close();
    throw error;
  }
}

/** The jobs over a pool that is open: every step in the order the role always took them. */
async function startWorkerUnit(
  config: Config,
  logger: Logger,
  shared: WorkerUnitShared,
  database: Database,
  previews: Previews,
): Promise<WorkerUnit> {
  const workspace = workspaceResolver(
    database,
    systemClock,
    config.workspace.name,
    shared.nameElsewhere?.standing,
  );
  // Made when something first needs it, so that a store that is not there yet holds no start
  // back, and asked for again where it could not be made.
  let store: Promise<BlobStore> | undefined;
  const blobs = (): Promise<BlobStore> => {
    store ??= blobStoreOf(config, database, logger, `${APP_NAME}/${APP_VERSION}`).catch(
      (error: unknown) => {
        store = undefined;
        throw error;
      },
    );
    return store;
  };
  const janitor = new Janitor({
    database,
    clock: systemClock,
    logger,
    sessionHistoryDays: config.worker.sessionHistoryDays,
  });
  const eraser = new Eraser({ database, clock: systemClock, logger, blobs });
  const archivist =
    config.worker.archiveAfterDays > 0
      ? new Archivist({
          database,
          clock: systemClock,
          logger,
          afterDays: config.worker.archiveAfterDays,
        })
      : undefined;
  const runCloser =
    config.worker.endRunsAfterHours > 0
      ? new RunCloser({
          database,
          clock: systemClock,
          logger,
          afterHours: config.worker.endRunsAfterHours,
        })
      : undefined;
  const transcriptArchivist =
    config.worker.transcriptAwayAfterDays > 0
      ? new TranscriptArchivist({
          database,
          clock: systemClock,
          logger,
          afterDays: config.worker.transcriptAwayAfterDays,
        })
      : undefined;
  const organization = organizationOf(config, `${APP_NAME}/${APP_VERSION}`);
  const readings = memberReadingsOf({
    database,
    workspaceId: async () => (await workspace()).id,
    organization,
    directory: workspaceDirectoryOf(config, `${APP_NAME}/${APP_VERSION}`),
    domain: config.auth?.google?.domain,
    secrets:
      config.auth === undefined
        ? undefined
        : createSecrets(config.auth.secret, config.auth.previousSecret),
    clock: systemClock,
    logger,
  });
  const sync = readings.organization;
  const directorySync = readings.directory;
  // The plugins' hooks and jobs run here, in a host of this process's own, unless the api role
  // carries the worker's work itself (WORKER_IN_PROCESS).
  const plugins =
    config.plugins.dir !== undefined &&
    // One handed what its process read runs them whoever carries the work: the api role's units
    // over several workspaces run no job themselves.
    (shared.plugins !== undefined || !config.worker.inProcess) &&
    shared.withoutPlugins !== true
      ? await pluginsOf(config, database, await blobs(), logger, {
          previews,
          shared: shared.plugins,
          over: shared.over,
        })
      : undefined;
  const streams =
    plugins === undefined
      ? undefined
      : startPluginStreams(plugins, database, logger, shared.plugins?.scheduleEveryMs);
  try {
    const found = await workspace();
    logger.info({ workspace: found.id, organization: organization?.name }, "worker running");
  } catch (error) {
    // The database may not be there yet when the container starts; the sweep retries anyway.
    logger.warn({ err: error }, "the workspace could not be found at start");
  }
  // Beside the others and awaited by none of them: an erasure may have much to go through.
  eraser.start(ERASER_INTERVAL_MS);
  const erased = eraser.sweep();
  // The others one after another: a sweep, then the job's own timer. Told to stop between two,
  // the pass is over: what is left of it is the next one's.
  const begin = async (sweep: () => Promise<void>, start: () => void): Promise<void> => {
    if (shared.asked?.aborted !== true) {
      await sweep();
      start();
    }
  };
  await begin(
    () => janitor.sweep(),
    () => janitor.start(JANITOR_INTERVAL_MS),
  );
  // The runners of the agent accounts not heard from for a while are noted (ADR-0085).
  const runnerWatch = new RunnerWatch({ database, clock: systemClock, logger });
  await begin(
    () => runnerWatch.sweep(),
    () => runnerWatch.start(),
  );
  // The board wakes the agent accounts by its rules, from where the feed was read to (ADR-0085).
  const boardWakes = new BoardWakes({
    database,
    workspaceId: async () => (await workspace()).id,
    clock: systemClock,
    logger,
    organizationPack: organizationPackOf(config.skills),
  });
  await begin(
    () => boardWakes.sweep(),
    () => boardWakes.start(),
  );
  // What the workspace holds against what it may (ADR-0365): its administrators are told once
  // when it comes near a bound. Before the board's wakes are read again by their timer.
  const boundsWatch = new BoundsWatch({
    database,
    workspaceId: async () => (await workspace()).id,
    quotas: quotasOf(config.quotas, config.limits.own, systemClock),
    clock: systemClock,
    logger,
  });
  await begin(
    () => boundsWatch.sweep(),
    () => boundsWatch.start(),
  );
  if (archivist !== undefined) {
    await begin(
      () => archivist.sweep(),
      () => archivist.start(ARCHIVE_INTERVAL_MS),
    );
  }
  if (transcriptArchivist !== undefined) {
    await begin(
      () => transcriptArchivist.sweep(),
      () => transcriptArchivist.start(ARCHIVE_INTERVAL_MS),
    );
  }
  if (runCloser !== undefined) {
    await begin(
      () => runCloser.sweep(),
      () => runCloser.start(RUN_CLOSE_INTERVAL_MS),
    );
  }
  if (sync !== undefined) {
    await begin(
      () => sync.sync(),
      () => sync.start(ORGANIZATION_SYNC_INTERVAL_MS),
    );
  }
  if (directorySync !== undefined) {
    await begin(
      () => directorySync.sync(),
      () => directorySync.start(DIRECTORY_SYNC_INTERVAL_MS),
    );
  }
  // Last, after whatever above let somebody in or out: which accounts are in, for the front door
  // that lists somebody's workspaces for them (ADR-0368).
  const identityReport =
    shared.tellAccounts === undefined
      ? undefined
      : new IdentityReport({
          database,
          workspaceId: async () => (await workspace()).id,
          tell: shared.tellAccounts,
          logger,
        });
  if (identityReport !== undefined) {
    await begin(
      () => identityReport.sweep(),
      () => identityReport.start(),
    );
  }

  return {
    passed: () => erased,
    async close() {
      // All at once: none begins a sweep by its timer while another's is waited for.
      await Promise.all([
        eraser.close(),
        janitor.close(),
        runnerWatch.close(),
        boardWakes.close(),
        boundsWatch.close(),
        archivist?.close(),
        transcriptArchivist?.close(),
        runCloser?.close(),
        sync?.close(),
        directorySync?.close(),
        endPlugins(plugins, streams?.close(), shared.plugins !== undefined),
        identityReport?.close(),
      ]);
      await previews.close();
      await database.close();
    },
  };
}

/**
 * Ends the plugins once their pass under way is over. Where the process goes on for other
 * workspaces the pass is not waited for past its time: a workspace that is suspended or taken
 * away has a plugin at work in it for no longer, and what is cut off is no failure of the
 * plugin's and runs again (`hadNoTurn`).
 */
async function endPlugins(
  plugins: Plugins | undefined,
  passed: Promise<void> | undefined,
  bounded: boolean,
): Promise<void> {
  const timer = bounded
    ? setTimeout(() => void plugins?.stop(), PLUGINS_FINISH_WITHIN_MS)
    : undefined;
  await passed;
  clearTimeout(timer);
  await plugins?.stop();
}

/**
 * One pass of what goes on in a workspace that is suspended or closed, and of nothing else
 * (ADR-0369): the erasures that are under way (ADR-0352), since a member who is erased is erased,
 * however the workspace stands, and which accounts are in it, where the front door is told
 * (ADR-0368), since one it was told of may be a member erased just before. None is begun: whoever
 * waits to be erased waits until the workspace is served (ADR-0407). Over a pool that is closed
 * after it. `ending` ends the wait for an erasure, with the step in hand. Answers whether
 * something of one that began is left to do.
 */
export async function passErasures(
  config: Config,
  logger: Logger,
  shared: Pick<WorkerUnitShared, "tellAccounts" | "over"> & { readonly ending: AbortSignal },
): Promise<boolean> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: WORKER_POOL_MAX,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-worker`,
    over: shared.over,
  });
  const eraser = new Eraser({
    database,
    clock: systemClock,
    logger,
    blobs: () => blobStoreOf(config, database, logger, `${APP_NAME}/${APP_VERSION}`),
    begins: false,
  });
  const end = (): void => void eraser.close();
  try {
    if (shared.tellAccounts !== undefined) {
      // Read as it stands: a suspended workspace is given no other name either.
      const workspace = workspaceResolver(database, systemClock, config.workspace.name, false);
      await new IdentityReport({
        database,
        workspaceId: async () => (await workspace()).id,
        tell: shared.tellAccounts,
        logger,
      }).sweep();
    }
    shared.ending.addEventListener("abort", end, { once: true });
    if (!shared.ending.aborted) {
      await eraser.sweep();
    }
    return await anyErasureLeft(database);
  } finally {
    shared.ending.removeEventListener("abort", end);
    await eraser.close();
    await database.close();
  }
}

/**
 * One pass of the plugins of a workspace that is quiet (ADR-0372): the hooks its feed holds for
 * them, the jobs that are due, their records' retention and, where `tellsNotices`, their
 * notices, over a pool that is closed after it. A workspace with no plugin enabled costs one
 * question. `ending` cuts the pass off, as a unit's end does.
 */
export async function passPlugins(
  config: Config,
  logger: Logger,
  shared: {
    readonly previewThread: PreviewThread;
    readonly over?: Stop["over"] | undefined;
    readonly plugins: SharedPlugins;
    readonly tellsNotices: boolean;
    readonly ending: AbortSignal;
  },
): Promise<void> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: WORKER_POOL_MAX,
    applicationName: `${APP_NAME}-worker`,
    connectTimeoutMs: SERVING_CONNECT_MS,
    over: shared.over,
  });
  const previews = new Previews({ thread: shared.previewThread, logger });
  try {
    if (!(await anyPluginEnabled(database)) || shared.ending.aborted) {
      return;
    }
    const blobs = await blobStoreOf(config, database, logger, `${APP_NAME}/${APP_VERSION}`);
    const plugins = await pluginsOf(config, database, blobs, logger, {
      previews,
      shared: shared.plugins,
      over: shared.over,
    });
    const pass = passPluginStreams(plugins, database, logger, shared.tellsNotices);
    const cut = (): void => void endPlugins(plugins, pass, true);
    shared.ending.addEventListener("abort", cut, { once: true });
    if (shared.ending.aborted) {
      cut();
    }
    try {
      await pass;
    } finally {
      shared.ending.removeEventListener("abort", cut);
      await plugins.stop();
    }
  } finally {
    await previews.close();
    await database.close();
  }
}
