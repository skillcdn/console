import { type Config, ConfigError } from "../config/config.js";
import { createDatabase, SERVING_CONNECT_MS } from "../db/client.js";
import { getSchemaStatus } from "../db/migrate.js";
import { endRole, sayRole } from "../db/queries/hosting.js";
import type { HostedPlace } from "../hosting/account.js";
import { createHostedAccounts } from "../hosting/accounts.js";
import { inProcessFetch } from "../hosting/fetch.js";
import {
  createHostedHost,
  type HostedOverrides,
  type HostedWork,
  LOOK_EVERY_MS,
  whileHeld,
} from "../hosting/host.js";
import { holdSignIns } from "../hosting/linking.js";
import type { Logger } from "../logger.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { buildApiUnit, workspaceResolver } from "./api.js";

/** The one workspace of a console, as a process that may hold several would name it. */
const PLACE = "console";
/** For how long the role's word that it is there holds, over one database: a few looks. */
const HOLDS_MS = 90_000;

/**
 * The `runner` role (ADR-0380): runs the agent accounts whose settings say that they run at the
 * console, each with the runner a machine runs, all in this process and with nothing listening.
 * What a runner asks of the console it asks of the console's API in the process, signed in by a
 * session made for that run (ADR-0390); what its product does it does at the product's provider,
 * and the product's command, which hands it a message, is started here for as long as a call
 * lasts. One process works at a time, by a lock of the database, and another waits. Resolves
 * when the process has shut down, within its grace (`withinGrace`).
 */
export async function runRunner(
  config: Config,
  logger: Logger,
  stopped: Promise<Signalled> = shutdownSignal(),
  overrides: HostedOverrides = {},
): Promise<void> {
  if (config.auth === undefined) {
    throw new ConfigError([
      "PUBLIC_URL, AUTH_SECRET: the runner role runs accounts that sign in, and needs signing in configured, as the api role has it",
    ]);
  }
  await withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, async (stop) => {
    const running = whileHeld({
      lock: {
        connectionString: config.database.url,
        ca: config.database.ca,
        ...overrides.lock,
      },
      logger,
      stopped: stop.told,
      over: stop.over,
      begin: () => startRunner(config, logger, overrides, stop.over),
      settleMs: overrides.settleMs,
      startAgainMs: overrides.startAgainMs,
    });
    // The wait holds the process, as it does for a worker whose database is away at its start.
    await Promise.all([running, untilStopped(stop.told)]);
  });
}

/**
 * The accounts of the one workspace of a console, looked after until it is closed; what is still
 * under way over its database is cut off when the time to end is `over` (`stop.ts`).
 */
export async function startRunner(
  config: Config,
  logger: Logger,
  overrides: HostedOverrides = {},
  over?: Stop["over"],
): Promise<HostedWork & { cut(): void }> {
  const { auth } = config;
  if (auth === undefined) {
    throw new Error("the runner role needs signing in configured");
  }
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: 4,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-runner`,
    over,
  });
  const host = await createHostedHost(config, logger, overrides);
  let unit: Awaited<ReturnType<typeof buildApiUnit>>;
  try {
    const schema = await getSchemaStatus(database);
    if (!schema.current) {
      throw new Error(
        `the database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
      );
    }
    // The console's own API with nobody in front of it: no page, no provider to sign in through,
    // no worker's job, no plugin, whose hosts are the other roles', and no line in the access log
    // for what a runner says every half minute.
    unit = await buildApiUnit(
      {
        ...config,
        http: { ...config.http, accessLog: false },
        web: { root: undefined },
        plugins: { ...config.plugins, dir: undefined },
        worker: { ...config.worker, inProcess: false },
      },
      logger,
      { signInElsewhere: true, renames: false, over },
    );
  } catch (error) {
    host.products.close();
    await host.sends.close();
    await database.close();
    throw error;
  }
  const signIns = holdSignIns({
    workspace: PLACE,
    database,
    config: { auth },
    host,
    logger,
    linked: () => look(),
    lookEveryMs: overrides.linkLookEveryMs,
  });
  const place: HostedPlace = {
    key: PLACE,
    database,
    origin: auth.publicUrl,
    fetch: inProcessFetch(async (request) => unit.fetch(request)),
    signIns,
    secrets: signIns.secrets,
    logger,
  };
  const accounts = createHostedAccounts({ place, host, signedIn: signIns.linked });
  // The contract gives this role no name to call it by (`WORKSPACE_NAME`).
  const workspace = workspaceResolver(database, host.clock, config.workspace.name, false);
  let under: Promise<void> | undefined;
  const look = (): void => {
    under ??= (async () => {
      const now = host.clock.now();
      await sayRole(database, {
        workspaceId: (await workspace()).id,
        instance: host.instance,
        version: APP_VERSION,
        now,
        until: new Date(now.getTime() + HOLDS_MS),
      });
      await host.sends.recover(PLACE, signIns.keeper);
      await host.sends.forget((workspace) => workspace === PLACE);
      await signIns.lookAfter();
      await accounts.look({ all: true, room: true });
    })()
      .catch((error: unknown) => {
        logger.error({ err: error }, "the accounts at the console could not be looked at");
      })
      .finally(() => {
        under = undefined;
      });
  };
  look();
  const timer = setInterval(look, overrides.lookEveryMs ?? LOOK_EVERY_MS);
  logger.info("runner running: the accounts at the console");
  return {
    cut: () => host.sends.cut(),
    async close() {
      clearInterval(timer);
      await under;
      await signIns.close();
      await accounts.close(false);
      host.products.close();
      await host.sends.close();
      await endRole(database, host.instance, host.clock.now()).catch(() => undefined);
      unit.drain();
      await unit.close();
      await database.close();
    },
  };
}
