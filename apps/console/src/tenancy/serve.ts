import { setTimeout as sleep } from "node:timers/promises";
import { loadWebRoot, type WebRoot, WebRootError } from "@skillcdn/console/web";
import { systemClock } from "../adapters/system-clock.js";
import { offeredBy } from "../auth/offered.js";
import { createSecrets } from "../auth/secrets.js";
import { ConfigError, type WorkspacesConfig } from "../config/config.js";
import { SERVING_CONNECT_MS } from "../db/client.js";
import { createControlDatabase } from "../db/control/client.js";
import { noteIdentity } from "../db/control/identities.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import { noteWorkspaceActive, workspaceNameOf } from "../db/control/workspaces.js";
import { latestMigration } from "../db/migrate.js";
import { startServer } from "../http/server.js";
import type { Logger } from "../logger.js";
import { operatorRoutes } from "../operator/routes.js";
import { OperatorSessions } from "../operator/sessions.js";
import { PREVIEW_WORKER } from "../previews/previews.js";
import { PreviewThread } from "../previews/thread.js";
import { checkSkillsDirectory, webRootOf } from "../roles/api.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME } from "../version.js";
import { createFigures } from "./figures.js";
import { createFront } from "./front.js";
import { createFrontDoor, type FrontDoorOptions } from "./front-door.js";
import { frontRoutes } from "./front-routes.js";
import { frontDoorHostOf } from "./host.js";
import { createMakings } from "./makings.js";
import { operatesThrough } from "./operating.js";
import { operatorPorts } from "./operator-ports.js";
import {
  openWorkspacesPlugins,
  type WorkspacesPlugins,
  type WorkspacesPluginsOptions,
} from "./plugins.js";
import { openRegistry, type RegistryOptions, type WorkspaceRegistry } from "./registry.js";
import { createUnits, type UnitsOptions, WorkspaceUnserved } from "./units.js";
import { Visitors } from "./visitors.js";
import {
  startWorkspacesWorker,
  type WorkspacesWorker,
  type WorkspacesWorkerOptions,
} from "./worker.js";

// The `api` role of a deployment that holds several workspaces (ADR-0360, ADR-0361): one HTTP
// server for all of them, routed by host, over the registry in memory and a unit for each
// workspace someone asks something of.

/** How long until the control database is asked again, while the registry could not be read at the start. */
const OPEN_AGAIN_AFTER_MS = 2_000;
/** How often at most it is said that it could not. */
const OPEN_SAID_EVERY_MS = 30_000;

export interface WorkspacesApiOptions {
  /** The identity providers the front door asks, in place of the ones the configuration names. For tests. */
  readonly providers?: FrontDoorOptions["providers"];
  /** Resolves with what ends the process: what the entry point heard of a stop signal, or a test's own word. Listened for here where left out. */
  readonly until?: Promise<Signalled> | undefined;
  /** Told the port once the server listens. For tests. */
  readonly onListening?: ((port: number) => void) | undefined;
  /** The registry's and the units' own times, which a test shortens. */
  readonly registry?:
    | Pick<RegistryOptions, "refreshEveryMs" | "reconnectDelayMs" | "askEveryMs" | "answerWithinMs">
    | undefined;
  readonly units?:
    | Pick<UnitsOptions, "clock" | "sweepEveryMs" | "failedForMs" | "build">
    | undefined;
  /** The times of the worker's work, where this process carries it (`WORKER_IN_PROCESS`), which a test shortens. */
  readonly worker?:
    | Pick<
        WorkspacesWorkerOptions,
        "clock" | "build" | "awakeForMs" | "lookEveryMs" | "quietPassEveryMs" | "tryAgainAfterMs"
      >
    | undefined;
  readonly openAgainAfterMs?: number | undefined;
  /** The compiled plugin host, how long one gets to start and a module that did not load is let be, the way out of the plugins' requests and how often their jobs are looked at, for tests. */
  readonly plugins?:
    | Pick<
        WorkspacesPluginsOptions,
        "hostEntry" | "startMs" | "failedForMs" | "outbound" | "scheduleEveryMs"
      >
    | undefined;
}

/**
 * The front door's own pages (ADR-0367), of the same build the workspaces' pages come from. A
 * build that holds none, a console of an organization's own written before there were any,
 * serves its workspaces as it did: the front door then signs people in and shows no page.
 */
async function frontPagesOf(
  config: WorkspacesConfig,
  logger: Logger,
): Promise<WebRoot | undefined> {
  if (config.web.root === undefined) {
    return undefined;
  }
  try {
    return await loadWebRoot(config.web.root, "front.html");
  } catch (error) {
    if (!(error instanceof WebRootError)) {
      throw error;
    }
    logger.warn(
      "WEB_ROOT holds no front.html: the deployment's own origin signs people in, and shows no page",
    );
    return undefined;
  }
}

/**
 * The host of the deployment's own origin, where its front door is. An address in numbers names
 * no origin a workspace's could stand beside, and is a setting to fix.
 */
export function frontHostOf(config: WorkspacesConfig): string {
  const host = frontDoorHostOf(config.auth.publicUrl);
  if (host === undefined) {
    throw new ConfigError([
      "PUBLIC_URL: with CONTROL_DATABASE_URL it is the deployment's own origin, beside which each workspace has one: a name, never an address in numbers",
    ]);
  }
  return host;
}

/**
 * The composition root of the `api` role where the deployment names a control database: reads
 * what the process holds once, opens the registry, serves every workspace by its host, and owns
 * shutdown. It listens before the control database has answered, so that a platform's probes
 * are answered while it waits; it is ready once the registry is read. Resolves when the process
 * has shut down, within its grace (`withinGrace`).
 */
export function runWorkspacesApi(
  config: WorkspacesConfig,
  logger: Logger,
  options: WorkspacesApiOptions = {},
): Promise<void> {
  // What the entry point listened for before this module was loaded (stop.ts), as a console's
  // api is handed it: a signal that comes while the role still starts ends it once it has
  // started.
  const stopped = options.until ?? shutdownSignal();
  return withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, (stop) =>
    serveUntil(stop, config, logger, options),
  );
}

async function serveUntil(
  stop: Stop,
  config: WorkspacesConfig,
  logger: Logger,
  options: WorkspacesApiOptions,
): Promise<void> {
  const host = frontHostOf(config);
  const web = await webRootOf(config, logger);
  await checkSkillsDirectory(config, logger);
  if (config.auth.previousSecret !== undefined) {
    // A rotation under way (ADR-0127): said at every start, as a console says it.
    logger.warn(
      "a previous secret is read beside the current one: run migrate reseal, then take AUTH_SECRET_PREVIOUS out",
    );
  }
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-api`,
    over: stop.over,
  });
  // The plugins the image carries, read once for every unit and for the jobs (ADR-0372).
  let plugins: WorkspacesPlugins | undefined;
  try {
    plugins = await openWorkspacesPlugins(config, { control, logger, ...options.plugins });
  } catch (error) {
    stop.failed(error);
    await control.close();
    throw error;
  }
  // Their modules are read while the registry is: a workspace asked for meanwhile waits for them.
  void plugins?.catalogue.warm();
  // One thread of previews for every unit (ADR-0287), started by the first picture drawn, which
  // takes the workspaces in turn; the previews themselves are each unit's own.
  const previewThread = new PreviewThread({ worker: PREVIEW_WORKER, logger });
  let registry: WorkspaceRegistry | undefined;
  /** The worker's work, where this process carries it: over the same registry, from when that is read. */
  let worker: WorkspacesWorker | undefined;
  // What the deployment's operators read and do at its own pages (ADR-0367): they hold the
  // control database, and of a workspace what is handed to them in numbers.
  const makings = createMakings({
    config,
    control,
    logger,
    clock: systemClock,
    over: stop.over,
  });
  const operators = new OperatorSessions({
    control,
    clock: systemClock,
    secure: config.auth.publicUrl.startsWith("https://"),
  });
  const ports = operatorPorts({
    logger,
    config,
    control,
    clock: systemClock,
    figures: createFigures({ config, logger, clock: systemClock, over: stop.over }),
    makings,
    over: stop.over,
  });
  // Whoever is signed in to nothing there (ADR-0368): the workspaces of their account, and the one
  // an invitation makes for them, with the same making. Who they are is sealed in their own
  // browser under the current secret alone, and by the one before nobody is taken for anybody.
  const visitors = new Visitors({
    secrets: createSecrets(config.auth.secret),
    clock: systemClock,
    secure: config.auth.publicUrl.startsWith("https://"),
  });
  const pages = await frontPagesOf(config, logger);
  // Where people sign in (ADR-0362): the deployment's own origin runs the provider's flow for
  // every workspace, and each unit is handed the reading of its own tickets and of no other's.
  // It knows the workspaces the registry has in memory, so none until that is read.
  const door = createFrontDoor({
    config,
    registry: { byId: (id) => registry?.byId(id) },
    // A ticket's row is written by the unit of the workspace it is for, over that workspace's
    // own pool, built where none is: the request that brings the ticket would build it a moment
    // later. A sign-in is let in and counted as any request of the workspace is, so that the
    // units close behind one that is still at the provider when the process is told to stop.
    enter: async (workspace) => {
      const row = registry?.byId(workspace);
      if (row === undefined) {
        throw new Error("the registry holds no such workspace");
      }
      return units.enter(row);
    },
    logger,
    operators: {
      sessions: operators,
      mount: (app, prefix) => {
        app.route(
          prefix,
          operatorRoutes({
            config,
            control,
            sessions: operators,
            ports,
            clock: systemClock,
            building: latestMigration()?.tag,
            offered: options.providers?.map(({ key }) => key) ?? offeredBy(config.auth),
          }),
        );
      },
    },
    visitors: {
      visitors,
      mount: (app, prefix) => {
        app.route(
          prefix,
          frontRoutes({ config, control, visitors, makings, clock: systemClock, logger }),
        );
      },
    },
    web: pages,
    providers: options.providers,
  });
  const units = createUnits({
    config,
    logger,
    shared: { web, previewThread, over: stop.over },
    plugins: plugins?.of,
    nameElsewhere: (row) => workspaceNameOf(control, row, systemClock.now),
    operates: operatesThrough(control, logger, systemClock),
    signIn: (workspace) => ({
      ...door.signInFor(workspace),
      // Written beside the sign-in, which waits for nothing of it: what is missed is written by
      // the worker's next pass over the workspace.
      arrived: (account) => {
        noteIdentity(control, workspace, account).catch((error: unknown) => {
          logger.warn(
            { err: error, workspace },
            "that an account signs in to a workspace was not written down",
          );
        });
      },
    }),
    noteActive: (id, now) => noteWorkspaceActive(control, id, now),
    databases: () => registry?.all().map((one) => one.databaseName) ?? [],
    ...options.units,
  });

  /** What a readiness probe is told until the registry is read. */
  let waitingFor = "control_unreachable";
  const stopping = new AbortController();
  const openAgainAfterMs = options.openAgainAfterMs ?? OPEN_AGAIN_AFTER_MS;

  /** Reads the registry, again and again until the control database gives it or the process ends. */
  const open = async (): Promise<void> => {
    let saidAt: number | undefined;
    const say = (words: string, said: Record<string, unknown>): void => {
      const now = systemClock.now().getTime();
      if (saidAt === undefined || now - saidAt >= OPEN_SAID_EVERY_MS) {
        saidAt = now;
        logger.warn(said, words);
      }
    };
    while (!stopping.signal.aborted) {
      const schema = await getControlSchemaStatus(control);
      if (!schema.current) {
        waitingFor = (await control.ping()) ? "control_schema_behind" : "control_unreachable";
        say(
          "the control database does not answer, or is behind this build's schema: no workspace is served until migrate has run over it",
          { expected: schema.expected },
        );
      } else {
        try {
          const opened = await openRegistry({
            control,
            connectionString: config.control.url,
            ca: config.database.ca,
            logger,
            over: stop.over,
            ...options.registry,
          });
          if (stopping.signal.aborted) {
            await opened.close();
            return;
          }
          opened.onChange((changes) => units.changed(changes));
          registry = opened;
          logger.info({ workspaces: opened.all().length }, "the registry of workspaces is read");
          return;
        } catch (error) {
          waitingFor = "control_unreachable";
          say("the registry of workspaces could not be read: no workspace is served until it is", {
            err: error,
          });
        }
      }
      await sleep(openAgainAfterMs, undefined, { signal: stopping.signal }).catch(() => undefined);
    }
  };
  const opening = open().then(async () => {
    if (registry === undefined || !config.worker.inProcess) {
      return;
    }
    // Units of its own, beside those that serve: a workspace nobody asks anything of here has
    // its jobs done too, and one that is used at another process wakes them through the control
    // database, as it wakes a `worker`'s.
    worker = await startWorkspacesWorker({
      config,
      logger,
      registry,
      control,
      previewThread,
      plugins,
      over: stop.over,
      ...options.worker,
    });
  });

  const front = createFront({
    host,
    workspaceOf: async (named) => {
      if (registry === undefined) {
        throw new WorkspaceUnserved("unread", Math.max(1, Math.ceil(openAgainAfterMs / 1000)));
      }
      return registry.byHost(named);
    },
    units,
    ready: async () =>
      registry === undefined ? { ready: false, status: waitingFor } : { ready: true },
    // Handed the connection too: the front door's own log says where a request came from.
    frontDoor: (request, env) => door.fetch(request, env as never),
    pages,
    workspacesUrl: door.workspacesPage,
  });

  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      fetch: front.fetch,
      host: config.http.host,
      port: config.http.port,
      keepAliveMs: config.http.keepAliveMs,
      requestTimeoutMs: config.http.requestTimeoutMs,
      logger,
    });
  } catch (error) {
    // The port could not be taken: nothing stays open behind a process that did not start.
    stop.failed(error);
    stopping.abort();
    await opening;
    await worker?.close();
    await registry?.close();
    await units.close();
    await plugins?.close();
    await previewThread.close();
    await control.close();
    throw error;
  }
  logger.info(
    {
      host: config.http.host,
      port: server.port,
      front: host,
      worker: config.worker.inProcess,
    },
    "api listening for the workspaces of the deployment",
  );
  options.onListening?.(server.port);

  const signal = await untilStopped(stop.told);
  logger.info({ signal }, "shutting down");
  // Readiness fails from here on, no request is let into a unit, and every unit lets its streams
  // go; the server stops accepting, and requests in flight finish. Then the units close, each
  // its pool last, and after them what the process held for all of them.
  stopping.abort();
  front.drain();
  units.drain();
  // The jobs end beside the requests, and not after them: a pass under way ends with the sweep it
  // is in, and none is begun while the last requests are answered.
  const jobsEnded = opening.then(() => worker?.close());
  await server.close(stop.over);
  await units.close();
  // A workspace that is being made is given what is left of the grace, and is finished by
  // asking again where that is not enough.
  await makings.close();
  await jobsEnded;
  await registry?.close();
  await plugins?.close();
  await previewThread.close();
  await control.close();
  logger.info("shutdown complete");
}
