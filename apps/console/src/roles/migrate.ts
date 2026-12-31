import type { Config } from "../config/config.js";
import { CONNECT_MS, createDatabase } from "../db/client.js";
import { MIGRATE_ROLE_LOCK_WAIT_MS, migrateDatabase } from "../db/migrate.js";
import { enabledPlugins } from "../db/queries/plugins.js";
import type { Logger } from "../logger.js";
import type { SharedPlugins } from "../plugins/catalogue.js";
import { sayWillNotRun, type UpgradeOutcome } from "../plugins/upgrades.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { blobStoreOf, buildPlugins } from "./api.js";

/**
 * Applies pending migrations and builds the indexes made beside a running console (ADR-0285),
 * then the upgrades of the plugins' records where the image carries plugins
 * (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"), then exits. Run once, before a new
 * version rolls out.
 */
export async function runMigrate(
  config: Config,
  logger: Logger,
  /** The compiled plugin host; another where the role runs from its sources, as its tests do. */
  hostEntry?: string,
  /** How long it waits, each time it asks, while another run holds the migrations' lock. */
  lockWaitMs: number = MIGRATE_ROLE_LOCK_WAIT_MS,
): Promise<void> {
  const { latest, indexes } = await migrateDatabase(config.database.url, {
    ca: config.database.ca,
    lock: {
      waitMs: lockWaitMs,
      onWait: (holder) => logger.info({ holder }, "waiting for the migrations' lock"),
    },
  });
  logger.info({ latest }, "migrations applied");
  // One line whoever rolls a version out reads: which indexes this run built, and any it could
  // not, which the roles do without until the next run builds them; an error where there is one.
  const built = { built: indexes.built, failed: indexes.failed.length };
  if (indexes.failed.length === 0) {
    logger.info(built, "indexes built");
  } else {
    logger.error({ ...built, left: indexes.failed }, "indexes built");
  }
  if (config.plugins.dir === undefined) {
    await nameLeftOut(config, logger);
  } else {
    await upgradePlugins(config, logger, hostEntry, lockWaitMs);
  }
}

/** Names the plugins that are on where the deployment has no directory of plugins, and so carries none. */
export async function nameLeftOut(config: Config, logger: Logger): Promise<void> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: 1,
    applicationName: `${APP_NAME}-migrate`,
  });
  try {
    for (const key of await enabledPlugins(database)) {
      sayWillNotRun(logger, key);
    }
  } finally {
    await database.close();
  }
}

/**
 * The plugins' upgrades, in a host of this role's own, which ends with it. The plugins are wired
 * as the api role wires them, so that an upgrade reaches through `ctx` what a job reaches, its
 * records first; none of them is started, and nothing but the upgrades runs.
 */
export async function upgradePlugins(
  config: Config,
  logger: Logger,
  hostEntry: string | undefined,
  lockWaitMs: number,
  /** What a rollout over several workspaces read once for all of them (ADR-0372). */
  shared?: SharedPlugins,
): Promise<UpgradeOutcome> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: 2,
    applicationName: `${APP_NAME}-migrate`,
  });
  try {
    const blobs = await blobStoreOf(config, database, logger, `${APP_NAME}/${APP_VERSION}`);
    // The role is given no name for the board (deploy/README.md): it finds the workspace and
    // leaves its name alone.
    const { plugins, host, image } = await buildPlugins(config, database, blobs, logger, {
      hostEntry,
      renames: false,
      lockWaitMs,
      connectTimeoutMs: CONNECT_MS,
      shared,
    });
    await host.start();
    try {
      const { steps, failed } = await plugins.upgrade();
      // One line whoever rolls a version out reads: how many steps ran, and how many plugins
      // are left behind their code, by name. The console's own migrations went through either
      // way, and the roles start on them.
      const said = {
        steps,
        failed: failed.length,
        plugins: image.discovery.plugins.map((plugin) => plugin.key),
      };
      if (failed.length === 0) {
        logger.info(said, "plugin upgrades applied");
      } else {
        logger.error({ ...said, behind: failed }, "plugin upgrades applied");
      }
      return { steps, failed };
    } finally {
      await plugins.stop();
    }
  } finally {
    await database.close();
  }
}
