import type { WorkspacesConfig } from "../config/config.js";
import type { ControlDatabase } from "../db/control/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import {
  openPluginCatalogue,
  type PluginCatalogue,
  type SharedPlugins,
} from "../plugins/catalogue.js";
import { pluginRolesOf } from "./plugin-roles.js";

// The plugins of a deployment that holds several workspaces (ADR-0372). What a plugin's code is
// the operator decides: the packages of `PLUGINS_DIR`, read once for the process. What is on is
// each workspace's: its unit takes stock of its own installs, and is handed here the reading, the
// places for hosts that every workspace shares, and who makes the roles of its own plugins.

/** The plugins as a process hands them to the workspaces it serves or keeps. */
export interface WorkspacesPlugins {
  readonly catalogue: PluginCatalogue;
  /** What the unit or the jobs of one workspace are handed. */
  of(row: WorkspaceRow): SharedPlugins;
  /** Ends what reads the plugins still. The hosts of a workspace end with its unit, before this. */
  close(): Promise<void>;
}

export interface WorkspacesPluginsOptions {
  readonly control: ControlDatabase;
  readonly logger: Logger;
  /**
   * Whether every plugin's role and schema are brought to what they must be, as a rollout does,
   * and a call waits for a place for as long as an upgrade may take. Left out, a role that is fit
   * is let be, so that no unit asks the control database anything as it is built.
   */
  readonly rollout?: boolean | undefined;
  /** The compiled host; another where the process runs from its sources, as its tests do. */
  readonly hostEntry?: string | undefined;
  /** How long a host gets to start (`PluginHostOptions.startMs`): a test's. */
  readonly startMs?: number | undefined;
  /** How long a module that did not load is not asked for again (`PluginCatalogueOptions.failedForMs`): a test's. */
  readonly failedForMs?: number | undefined;
  /** What the plugins' outbound requests go by; the system's resolver and https unless a test says otherwise. */
  readonly outbound?: SharedPlugins["outbound"];
  /** How often the jobs of a workspace in use are looked at (`SharedPlugins.scheduleEveryMs`): a test's. */
  readonly scheduleEveryMs?: number | undefined;
}

/** How long an upgrade waits for a place, behind the upgrades of the other workspaces. */
const ROLLOUT_PLACE_WAIT_MS = 10 * 60_000;

/** Reads the plugins the image carries, for a process over several workspaces; nothing where the deployment names none. */
export async function openWorkspacesPlugins(
  config: WorkspacesConfig,
  options: WorkspacesPluginsOptions,
): Promise<WorkspacesPlugins | undefined> {
  if (config.plugins.dir === undefined) {
    return undefined;
  }
  const { control, logger } = options;
  const rollout = options.rollout === true;
  const catalogue = await openPluginCatalogue({
    plugins: config.plugins,
    hostsAtMost: config.control.pluginHostsAtMost,
    logger,
    entry: options.hostEntry,
    startMs: options.startMs,
    failedForMs: options.failedForMs,
  });
  return {
    catalogue,
    of: (row) => ({
      catalogue,
      holder: row.id,
      roles: pluginRolesOf(control, row, logger.child({ workspace: row.id })),
      keepsFit: !rollout,
      // A rollout brings one that is suspended or closed along: its plugins' upgrades are the deployment's.
      suspended: !rollout && row.state !== "active",
      placeWaitMs: rollout ? ROLLOUT_PLACE_WAIT_MS : undefined,
      outbound: options.outbound,
      scheduleEveryMs: options.scheduleEveryMs,
    }),
    close: () => catalogue.close(),
  };
}
