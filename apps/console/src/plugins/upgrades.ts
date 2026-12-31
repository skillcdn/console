// What the migrate role does for the plugins (docs/specs/plugins/host-and-lifecycle.md,
// "Lifecycle"): before the api and worker roles start on a new image, every enabled plugin whose
// records are behind its manifest's `dataVersion` runs its `upgrades` in order, in a host of its
// own; each step brings the install one version on and leaves its event. A step that fails stops
// that plugin's upgrades, with a `plugin.failed` event; the others go on. An upgrade has `ctx` as a
// job has it: what it asks goes through the handler the host was started with.
import { join } from "node:path";
import { PLUGIN_LIFECYCLE_MS, type PluginDescription } from "@skillcdn/console/plugin";
import type { Database } from "../db/client.js";
import { listInstalls, recordPluginFailure, upgradeInstall } from "../db/queries/plugins.js";
import { readWorkspaceSettings, type WorkspaceRecord } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { Discovery } from "./discovery.js";
import type { PluginHost } from "./host.js";
import { MigrationsWaitRefusal, type PluginSqlService } from "./sql.js";

export interface UpgradeOptions {
  readonly database: Database;
  readonly workspace: WorkspaceRecord;
  readonly host: PluginHost;
  readonly discovery: Discovery;
  readonly memoryMb: number;
  readonly clock: Clock;
  readonly logger: Logger;
  /** The schemas plugins have of their own; their migrations are applied before the upgrades. None where left out. */
  readonly sql?: PluginSqlService | undefined;
  /** Told what a plugin's module declares once it is loaded for its upgrades: its collections, which `ctx.records` reads by. */
  readonly onLoaded?: ((key: string, description: PluginDescription) => void) | undefined;
}

/** What the upgrades came to: how many steps ran, and the plugins whose upgrades did not go through. */
export interface UpgradeOutcome {
  readonly steps: number;
  readonly failed: readonly string[];
}

/**
 * Runs the pending upgrades of every enabled plugin; answers how many steps ran, and which
 * plugins failed. Throws where only the migrations' lock was in the way: the run is to be made again.
 */
export async function runPluginUpgrades(options: UpgradeOptions): Promise<UpgradeOutcome> {
  const { database, workspace, host, discovery, logger, clock } = options;
  const failures: string[] = [];
  const installs = await listInstalls(database, workspace.id);
  // The language the upgrades run in: the workspace's (ADR-0081), else the first the console speaks.
  const language = (await readWorkspaceSettings(database, workspace.id)).language ?? "en";
  let steps = 0;
  for (const install of installs) {
    if (install.state !== "enabled") {
      continue;
    }
    const plugin = discovery.plugins.find((candidate) => candidate.key === install.key);
    if (plugin === undefined) {
      // Said here and by nobody else before the roles start: this image does not take it, a
      // version made for another console say, and the workspace goes on without it.
      const unread = discovery.failed.find((candidate) => candidate.key === install.key);
      logger.warn(
        {
          plugin: install.key,
          version: unread?.version,
          problems: unread?.problems.map(({ words }) => words) ?? [
            "its package is not in this image",
          ],
        },
        "an enabled plugin will not run after this",
      );
      continue;
    }
    if (install.consent.includes("storage:sql") && options.sql !== undefined) {
      try {
        await options.sql.provision(plugin.key);
        if (plugin.manifest.migrations !== undefined) {
          const applied = await options.sql.applyMigrations(
            plugin.key,
            join(plugin.dir, plugin.manifest.migrations),
          );
          if (applied > 0) {
            logger.info({ plugin: plugin.key, applied }, "the plugin's migrations were applied");
          }
        }
      } catch (error) {
        // Nothing is wrong with the plugin, and its upgrades wait for its schema: the api and the
        // worker try its migrations again and never the upgrades, which are this role's alone.
        if (error instanceof MigrationsWaitRefusal) {
          throw new Error(
            `the migrations of the plugin ${plugin.key} were not applied, nor its records upgraded: ${error.message}; run migrate again, which goes on from where this run stopped`,
            { cause: error },
          );
        }
        const problem = `the plugin's schema or migrations failed: ${error instanceof Error ? error.message : String(error)}`;
        logger.error({ plugin: plugin.key }, problem);
        await recordPluginFailure(database, {
          workspaceId: workspace.id,
          key: plugin.key,
          projectId: install.boardProjectId,
          problem,
          now: clock.now(),
        });
        failures.push(plugin.key);
        continue;
      }
    }
    const target = plugin.manifest.dataVersion;
    if (install.dataVersion >= target && install.version === plugin.version) {
      continue;
    }
    if (install.dataVersion > target) {
      const problem = `the records are at data version ${install.dataVersion}, newer than the code's ${target}`;
      logger.error({ plugin: plugin.key }, problem);
      await recordPluginFailure(database, {
        workspaceId: workspace.id,
        key: plugin.key,
        projectId: install.boardProjectId,
        problem,
        now: clock.now(),
      });
      failures.push(plugin.key);
      continue;
    }
    const loaded = await host.load({
      key: plugin.key,
      server: join(plugin.dir, plugin.manifest.server),
      version: plugin.version,
      memoryMb: options.memoryMb,
    });
    if (!loaded.ok) {
      const problem = `the server module did not load for its upgrades: ${loaded.error}`;
      logger.error({ plugin: plugin.key, problems: loaded.problems }, problem);
      await recordPluginFailure(database, {
        workspaceId: workspace.id,
        key: plugin.key,
        projectId: install.boardProjectId,
        problem,
        now: clock.now(),
      });
      failures.push(plugin.key);
      continue;
    }
    options.onLoaded?.(plugin.key, loaded.description);
    let version = install.dataVersion;
    let failed = false;
    for (const upgrade of loaded.description.upgrades) {
      if (upgrade.to <= version) {
        continue;
      }
      const result = await host.call(plugin.key, {
        kind: "upgrade",
        name: String(upgrade.to),
        payload: null,
        info: {
          key: plugin.key,
          version: plugin.version,
          dataVersion: version,
          settings: install.settings,
          capabilities: [...install.consent],
          // An upgrade runs before the registry: what other plugins granted is read at the next call.
          grants: [],
          board: null,
          projects: install.projects === "all" ? "all" : [...install.projects],
        },
        caller: { kind: "console", roles: Object.keys(plugin.manifest.roles), project: null },
        language,
        timeoutMs: PLUGIN_LIFECYCLE_MS,
      });
      if (!result.ok) {
        const problem = `the upgrade to ${upgrade.to} failed: ${result.error.code}: ${result.error.message}`;
        logger.error({ plugin: plugin.key }, problem);
        await recordPluginFailure(database, {
          workspaceId: workspace.id,
          key: plugin.key,
          projectId: install.boardProjectId,
          problem,
          now: clock.now(),
        });
        failed = true;
        failures.push(plugin.key);
        break;
      }
      version = upgrade.to;
      steps += 1;
      await upgradeInstall(database, {
        workspaceId: workspace.id,
        key: plugin.key,
        version: plugin.version,
        dataVersion: version,
        now: clock.now(),
      });
      logger.info({ plugin: plugin.key, dataVersion: version }, "plugin upgraded");
    }
    if (!failed && install.version !== plugin.version && version === install.dataVersion) {
      // A new version of the code with the same data version: the install says which code runs.
      await upgradeInstall(database, {
        workspaceId: workspace.id,
        key: plugin.key,
        version: plugin.version,
        dataVersion: version,
        now: clock.now(),
      });
    }
    host.unload(plugin.key);
  }
  return { steps, failed: failures };
}
