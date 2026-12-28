import type { WorkspacesConfig } from "../config/config.js";
import type { Database } from "../db/client.js";
import { WORKSPACE_DATABASE_NAME } from "../db/control/cluster.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { readSessionReach, type SessionReach } from "../db/queries/separation.js";

// What stops a workspace from being served or worked for, asked of its own database before
// either (ADR-0364, ADR-0369): the `api` asks it as it builds a workspace's unit, and whoever
// runs the jobs before every start and every pass.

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
