import type { Config, WorkspacesConfig } from "../config/config.js";
import { createDatabase, type Database, SERVING_CONNECT_MS } from "../db/client.js";
import { pluginRolePattern } from "../db/control/cluster.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { readSessionReach, type SessionReach } from "../db/queries/separation.js";
import type { Logger } from "../logger.js";

// What stops a workspace from being served or worked for, asked of its own database before
// either (ADR-0364, ADR-0369): the `api` asks it as it builds a workspace's unit, and whoever
// runs the jobs before every start and every pass.

/**
 * What does not hold of a session that is to serve a workspace (ADR-0364), in words for the log:
 * it must be the workspace's own role in the workspace's own database, which is `owner`'s, the
 * control database's role, and lets nobody else in but its plugins' roles; and hold nothing a
 * workspace's role may not, the control database among it. What another workspace's database lets
 * in is that one's to be refused for, and never this one's (`Neighbours`).
 */
export function reachAmiss(reach: SessionReach, name: string, owner: string): string[] {
  return [
    reach.role === name ? undefined : "its session is not its own role's",
    reach.database === name ? undefined : "its session is not in its own database",
    reach.superuser ? "its role is a superuser" : undefined,
    reach.createdb ? "its role may make databases" : undefined,
    reach.createrole ? "its role may make roles" : undefined,
    reach.replication ? "its role may replicate" : undefined,
    reach.bypassrls ? "its role passes row security" : undefined,
    reach.owner === owner
      ? undefined
      : reach.owner === name
        ? "its database belongs to its own role, which may let anyone in"
        : "its database belongs to another role than the control database's",
    reach.owner !== name && reach.ownRoleGrants
      ? "its database may be opened to others by its own role"
      : undefined,
    reach.publicConnects ? "its database is open to every role of the server" : undefined,
    reach.grantees.length === 0
      ? undefined
      : `${reach.grantees.length} other roles are let into its database`,
    reach.reachesControl ? "its role may connect to the control database" : undefined,
    reach.reaches.length === 0
      ? undefined
      : `its role is a member of ${reach.reaches.length} roles that hold more than it may`,
    reach.setBy.length === 0 ? undefined : `${reach.setBy.length} other roles may act as its role`,
  ].filter((one) => one !== undefined);
}

/** How often one database is said to be open, as long as it is. */
const OPEN_SAID_EVERY_MS = 10 * 60_000;

/** The databases of a deployment's workspaces, for one that asks which of them let it in. */
export interface Neighbours {
  /** Their names, as the registry keeps them. */
  names(): readonly string[];
  /** Is told those that let in a role that is not their own. */
  open(databases: readonly string[]): void;
}

/**
 * The neighbours of every workspace a process holds. A database that is open is found by the
 * next of the others to be served or worked for, and said by its name, which says nothing of
 * whose it is: at once, and then once a while. `found` hears of it every time.
 */
export function neighboursOf(options: {
  readonly names: () => readonly string[];
  readonly logger: Logger;
  readonly now: () => number;
  readonly found?: ((database: string) => void) | undefined;
}): Neighbours {
  const said = new Map<string, number>();
  return {
    names: options.names,
    open(databases) {
      const at = options.now();
      for (const [name, last] of said) {
        if (at - last >= OPEN_SAID_EVERY_MS) {
          said.delete(name);
        }
      }
      const unsaid = databases.filter((name) => !said.has(name));
      if (unsaid.length > 0) {
        for (const name of unsaid) {
          said.set(name, at);
        }
        options.logger.error(
          { databases: unsaid },
          "a workspace's database lets in a role that is not its own: that workspace is not served until it is closed (admin workspace check says what closes it)",
        );
      }
      for (const name of databases) {
        options.found?.(name);
      }
    },
  };
}

/**
 * The same as {@link unservedOver}, asked on a connection of its own that is closed after: of a
 * workspace this process holds no pool to. Cut off when the process may wait no longer (`over`).
 */
export async function unservedAt(
  config: WorkspacesConfig,
  row: Pick<WorkspaceRow, "databaseName" | "databaseUrlSealed">,
  unit: Pick<Config, "database">,
  asking: {
    readonly applicationName: string;
    readonly neighbours?: Neighbours | undefined;
    readonly over?: AbortSignal | undefined;
  },
): ReturnType<typeof unservedOver> {
  const database = createDatabase({
    connectionString: unit.database.url,
    ca: unit.database.ca,
    maxConnections: 1,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: asking.applicationName,
    over: asking.over,
  });
  try {
    return await unservedOver(config, row, database, asking.neighbours);
  } finally {
    await database.close();
  }
}

/**
 * What stops a workspace from being served or worked for, read over the pool about to do it,
 * and what to say of it in the log; nothing where nothing does. A workspace whose database is
 * at the control database's server is read for who is let in there and for what its session
 * reaches (ADR-0364), as the operator's check reads it, and `neighbours` hears of another's
 * that is open. One kept at another server, whose roles are its operator's, is asked only
 * whether it answers. Either must be at this build's schema.
 */
export async function unservedOver(
  config: WorkspacesConfig,
  row: Pick<WorkspaceRow, "databaseName" | "databaseUrlSealed">,
  database: Database,
  neighbours?: Neighbours,
): Promise<
  | undefined
  | {
      readonly reason: "unreachable" | "separation" | "schema";
      readonly said: Record<string, unknown>;
    }
> {
  if (row.databaseUrlSealed === null) {
    const control = new URL(config.control.url);
    const owner = decodeURIComponent(control.username);
    let reach: SessionReach;
    try {
      reach = await readSessionReach(
        database,
        {
          database: decodeURIComponent(control.pathname.slice(1)),
          role: owner,
          like: "^cw_[0-9a-f]{16}(_p_|$)",
          own: pluginRolePattern(row.databaseName),
        },
        neighbours?.names(),
      );
    } catch (error) {
      return { reason: "unreachable", said: { err: error } };
    }
    if (reach.letInAt.length > 0) {
      neighbours?.open(reach.letInAt);
    }
    const amiss = reachAmiss(reach, row.databaseName, owner);
    if (amiss.length > 0) {
      return { reason: "separation", said: { amiss } };
    }
  } else if (!(await database.ping())) {
    return { reason: "unreachable", said: {} };
  }
  const schema = await getSchemaStatus(database);
  return schema.current ? undefined : { reason: "schema", said: { expected: schema.expected } };
}
