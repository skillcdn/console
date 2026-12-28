import { PluginRefusal } from "@skillcdn/console/plugin";
import type { ControlDatabase } from "../db/control/client.js";
import { type ClusterRefusal, refusalFrom } from "../db/control/cluster.js";
import {
  dropPluginRole,
  holdPluginRole,
  lendPluginRole,
  letPluginRoleIn,
  makePluginRole,
  type PluginRoleOf,
  pluginRoleName,
  takePluginRoleOut,
} from "../db/control/plugin-roles.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import { metAnotherSaid, type PluginRoles, RoleChangedAtOnce } from "../plugins/sql-roles.js";

// The roles of one workspace's plugins (ADR-0372), as its unit is handed them: the control
// database's role makes them, and the unit, which never holds that database's handle, may ask
// for a role of its own workspace's and for no other's, since the workspace is no argument of it.

/** What a workspace is told of a role the deployment's database did not make: the code, and never a host or a name of the server's. */
function told(refusal: ClusterRefusal, logger: Logger): Error {
  logger.error({ why: refusal.message }, "a plugin's role could not be brought to what it must be");
  const said = new PluginRefusal(
    "plugin.unavailable",
    refusal.sqlState === undefined
      ? "the deployment's database, which makes a plugin's role, did not answer; it is tried again as the plugin is next brought up"
      : `the deployment's database refused what makes a plugin's role (${refusal.sqlState}): whoever runs the deployment reads why in its log`,
  );
  return metAnotherSaid(refusal.sqlState, refusal.message) ? new RoleChangedAtOnce(said) : said;
}

/**
 * Who makes the roles of a workspace's plugins, or nobody: a workspace whose database is kept at
 * another server has roles there that are its operator's, and its plugins have no schema.
 */
export function pluginRolesOf(
  control: ControlDatabase,
  row: Pick<WorkspaceRow, "databaseName" | "databaseUrlSealed">,
  logger: Logger,
): PluginRoles | undefined {
  if (row.databaseUrlSealed !== null) {
    return undefined;
  }
  const database = row.databaseName;
  const of = (key: string): PluginRoleOf => ({ database, key });
  const asked = async (step: () => Promise<void>): Promise<void> => {
    try {
      await step();
    } catch (error) {
      throw told(refusalFrom("the plugin's role", error), logger);
    }
  };
  return {
    nameOf: (key) => pluginRoleName(database, key),
    // The role that made the workspace makes its plugins' roles: it was held to that as it did,
    // and what is wrong with it since is said where a role is asked for.
    available: () => Promise.resolve(true),
    make: (key, shape) => asked(() => makePluginRole(control, { ...of(key), ...shape })),
    hold: (key) => asked(() => holdPluginRole(control, of(key))),
    lend: (key) => asked(() => lendPluginRole(control, of(key))),
    leave: async (key, above) => {
      try {
        await takePluginRoleOut(control, of(key), above);
      } catch (error) {
        const refusal = refusalFrom("the plugin's role", error);
        // Not this role's to take back: what is left is read after it, and refused.
        if (refusal.sqlState !== "42501") {
          throw told(refusal, logger);
        }
      }
    },
    admit: (key) => asked(() => letPluginRoleIn(control, of(key), true)),
    shut: (key) => asked(() => letPluginRoleIn(control, of(key), false)),
    drop: (key) => asked(() => dropPluginRole(control, of(key))),
  };
}
