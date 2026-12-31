import { systemClock } from "../adapters/system-clock.js";
import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import { createControlDatabase } from "../db/control/client.js";
import { moveSchemaTarget } from "../db/control/meta.js";
import {
  KEPT_STATES,
  listWorkspaceRows,
  noteWorkspaceMigrated,
  noteWorkspaceSchema,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import {
  MIGRATE_ROLE_LOCK_WAIT_MS,
  migrateDatabase,
  noteAppliedMigration,
  shippedMigrations,
} from "../db/migrate.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { nameLeftOut, upgradePlugins } from "../roles/migrate.js";
import { APP_NAME } from "../version.js";
import { wordsToFinish } from "./half-made.js";
import { openWorkspaceKeys } from "./keys.js";
import {
  openWorkspacesPlugins,
  type WorkspacesPlugins,
  type WorkspacesPluginsOptions,
} from "./plugins.js";
import { wordsAtTheDoor } from "./provision.js";
import { severalAtATime } from "./several.js";
import { workspaceConfigOf } from "./unit-config.js";

// A rollout over the workspaces of a deployment (ADR-0369): what `migrate` does after the control
// database is at this build's schema. It writes the version it brings every workspace to, so that
// no build but this one makes a workspace from then on, and then migrates each workspace's
// database as `migrate` migrates a console's one, a few at a time, its plugins' migrations and the
// upgrades of their records after its own (ADR-0372). One that fails is left behind
// and said; the others are not kept waiting for it, and a run after this one goes on with it.
// The version is only ever moved forward: a build older than the one that last rolled out
// migrates nothing and writes nothing, as `migrate` over a console's database that is ahead. One
// that is overtaken while it runs writes nothing of the workspaces the later build reached first.

/** What an older build's `migrate` says, once, where a later build rolled the deployment out. */
export const ROLLED_OUT_BY_LATER =
  "the deployment's workspaces are at a later image's schema: this image migrates none of them and writes nothing";

/** What it says of one workspace, where a later build's rollout reached that one while this ran. */
export const REACHED_BY_LATER =
  "workspace at a later image's schema: this image migrated nothing of it and writes nothing";

/** How many workspaces are migrated at once. */
export const ROLLOUT_AT_A_TIME = 4;

export interface RolloutOptions {
  /** How long it waits, each time it asks, while another run holds a workspace's migrations' lock. */
  readonly lockWaitMs?: number | undefined;
  readonly clock?: Clock | undefined;
  /** The migrations this build ships, oldest first: its journal's, or what a test has stand for another build's. */
  readonly ships?: readonly string[] | undefined;
  /** The compiled plugin host, and how long one gets to start, for tests. */
  readonly plugins?: Pick<WorkspacesPluginsOptions, "hostEntry" | "startMs"> | undefined;
}

/**
 * Migrates every workspace of the deployment that is made and not being taken away: one that is
 * suspended or closed too, which is served again as it is. One still being made is left to `admin workspace new`,
 * which finishes it at this build's schema, and is said. Safe to run again, and by several at
 * once: each workspace's migrations run under its own database's lock, and a workspace that is
 * at this build's schema already is found so. Answers how many were left behind: none, with
 * nothing migrated and nothing written, where a later build rolled the deployment out.
 */
export async function rollOutWorkspaces(
  config: WorkspacesConfig,
  logger: Logger,
  options: RolloutOptions = {},
): Promise<{ readonly left: number }> {
  const clock = options.clock ?? systemClock;
  const lockWaitMs = options.lockWaitMs ?? MIGRATE_ROLE_LOCK_WAIT_MS;
  const ships = options.ships ?? shippedMigrations();
  const target = ships.at(-1) ?? "none";
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    maxConnections: ROLLOUT_AT_A_TIME,
    applicationName: `${APP_NAME}-migrate`,
  });
  let plugins: WorkspacesPlugins | undefined;
  try {
    // A directory that is not there is a setting at fault, said before anything is written.
    plugins = await openWorkspacesPlugins(config, {
      control,
      logger,
      rollout: true,
      ...options.plugins,
    });
    // Before any workspace is read: one made from here on is made by this build, or not at all,
    // and one made until now is in the list below.
    const stands = await moveSchemaTarget(control, { ships, now: clock.now() });
    if (stands !== target) {
      // No migration of this build's: a later build wrote it, and its workspaces are ahead of
      // this one. Nothing of theirs is this build's to write, their rows least of all.
      logger.warn({ target: stands, latest: target }, ROLLED_OUT_BY_LATER);
      return { left: 0 };
    }
    const rows = await listWorkspaceRows(control);
    const making = rows.filter((row) => row.state === "making");
    const due = rows.filter((row) => KEPT_STATES.some((state) => state === row.state));
    for (const row of making) {
      logger.warn(
        { slug: row.slug, finish: wordsToFinish(row) },
        `workspace half ${row.adoptedFrom === null ? "made" : "taken in"}, and not migrated: \`finish\` says the words that finish it, with this image`,
      );
    }
    const behind: string[] = [];
    let migrated = 0;
    let steps = 0;
    const pluginsBehind: Record<string, readonly string[]> = {};
    /**
     * The upgrades of the plugins a workspace has on, a line of their own beside the workspace's.
     * A plugin that fails is that workspace's, which is served without it, and leaves its other
     * plugins and every other workspace's as they are: the rollout is not held for it, as
     * `migrate` over one console is not. Rejects where they could not be run at all, another
     * run holding the migrations' lock among it: the run is to be made again.
     */
    const upgradePluginsOf = async (row: WorkspaceRow): Promise<void> => {
      const unit = workspaceConfigOf(config, row);
      if (unit === undefined) {
        return;
      }
      const its = logger.child({ slug: row.slug });
      if (plugins === undefined) {
        await nameLeftOut(unit, its);
        return;
      }
      const upgraded = await upgradePlugins(unit, its, undefined, lockWaitMs, plugins.of(row));
      steps += upgraded.steps;
      if (upgraded.failed.length > 0) {
        pluginsBehind[row.slug] = upgraded.failed;
      }
    };
    /**
     * Writes into the row of a workspace left behind the schema its database is found at, where
     * that can be read: `admin workspace list` then says of it what its database says, and not
     * what a run before this one wrote. Read and written under that database's migrations' lock,
     * so that a run migrating it meanwhile is not written over, and nothing is written where one
     * holds the lock. Never throws: it is left behind either way, and said.
     */
    const noteWhereItStands = async (id: string, databaseUrl: string): Promise<void> => {
      const database = createDatabase({
        connectionString: databaseUrl,
        ca: config.database.ca,
        maxConnections: 1,
        applicationName: `${APP_NAME}-migrate`,
      });
      try {
        await noteAppliedMigration(database, (applied) =>
          noteWorkspaceSchema(control, id, applied),
        );
      } catch {
        // Its database did not answer, or the control database: the row stays as it was.
      } finally {
        await database.close();
      }
    };
    await severalAtATime(due, ROLLOUT_AT_A_TIME, async (row) => {
      const keys = openWorkspaceKeys(config, row);
      if (keys === undefined) {
        behind.push(row.slug);
        // The line of every workspace left behind, with why: this one was not tried at all.
        logger.error(
          {
            slug: row.slug,
            why: "what the control database keeps sealed of it does not open under the deployment's secret",
          },
          "workspace left behind",
        );
        return;
      }
      try {
        // What is written of a workspace is what its database says, under the lock of its
        // migrations: a later build's rollout, begun while this one waited for that lock, has
        // brought it further, and what stands in its row then is that build's.
        let later = false;
        let changed = false;
        const { latest, indexes } = await migrateDatabase(keys.databaseUrl, {
          ca: config.database.ca,
          note: async (applied) => {
            later = applied === undefined;
            if (applied !== undefined) {
              changed = await noteWorkspaceMigrated(control, row.id, {
                schemaVersion: applied,
                now: clock.now(),
              });
            }
          },
          lock: {
            waitMs: lockWaitMs,
            onWait: (holder) =>
              logger.info({ slug: row.slug, holder }, "waiting for the migrations' lock"),
          },
        });
        if (later) {
          logger.warn({ slug: row.slug, latest }, REACHED_BY_LATER);
          return;
        }
        migrated += changed ? 1 : 0;
        // One line a workspace, as a console's one database has its own: what it is at, whether
        // this run brought it there, and the indexes it built or could not.
        const said = {
          slug: row.slug,
          latest,
          from: changed ? row.schemaVersion : undefined,
          built: indexes.built,
          failed: indexes.failed.length,
        };
        if (indexes.failed.length === 0) {
          logger.info(said, "workspace migrated");
        } else {
          logger.error({ ...said, left: indexes.failed }, "workspace migrated");
        }
        await upgradePluginsOf(row);
      } catch (error) {
        behind.push(row.slug);
        const why = await wordsAtTheDoor(control, [row.databaseName], error);
        logger.error({ slug: row.slug, why }, "workspace left behind");
        await noteWhereItStands(row.id, keys.databaseUrl);
      }
    });
    behind.sort();
    // The line whoever rolls a version out reads: how many workspaces this run brought to the
    // target, and each one it could not, by name; and how many steps of the plugins' upgrades
    // ran, with the plugins left behind their code, by the workspace they are on in.
    const said = {
      target,
      workspaces: rows.length,
      migrated,
      behind,
      making: making.map((row) => row.slug),
      deleting: rows.filter((row) => row.state === "deleting").length,
      pluginUpgrades: plugins === undefined ? undefined : { steps, behind: pluginsBehind },
    };
    if (behind.length === 0) {
      logger.info(said, "workspaces migrated");
    } else {
      logger.error(said, "workspaces left behind");
    }
    return { left: behind.length };
  } finally {
    await plugins?.close();
    await control.close();
  }
}
