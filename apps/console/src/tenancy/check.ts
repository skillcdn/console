import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  MIN_SERVER_VERSION,
  readControlServer,
  readDatabases,
  readRoles,
} from "../db/control/cluster.js";
import { listWorkspaceRows } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { APP_NAME } from "../version.js";
import { frontDoorHostOf } from "./host.js";
import { openWorkspaceKeys } from "./keys.js";
import { databaseAmiss, saidNames, strayConnects, workspaceAmiss } from "./provision.js";

// The check an operator runs over a deployment's workspaces (ADR-0364): what the separation
// rests on, read back from the catalogue for every workspace the registry names, and what else
// whoever keeps the deployment wants to know of them. It reads; it changes nothing.

/** How many names a line lists before it says how many more there are. */
const NAMES_AT_MOST = 20;

export interface WorkspacesChecked {
  /** Whether everything the separation rests on holds. */
  readonly holds: boolean;
  /** What does not, a line each. */
  readonly amiss: readonly string[];
  /** What holds and is worth knowing: a workspace half made, one behind, a database open that is nobody's. */
  readonly notes: readonly string[];
  /** How many workspaces the registry names. */
  readonly workspaces: number;
  /** How many of them are behind this build's schema, or half made. */
  readonly behind: number;
}

const listed = (names: readonly string[]): string =>
  names.length <= NAMES_AT_MOST
    ? names.join(", ")
    : `${names.slice(0, NAMES_AT_MOST).join(", ")} and ${names.length - NAMES_AT_MOST} more`;

/**
 * Reads back, for every workspace the registry names, what its role and its database are at the
 * server and who else may connect to it; whether its role signs in with what the registry keeps;
 * and how far its schema is. Says too which other databases of the server every role may connect
 * to: the maintenance database and a template are made so. The console keeps nothing there, and
 * makes no database from one; what a role leaves there every other role may find.
 */
export async function checkWorkspaces(
  config: WorkspacesConfig,
  control: ControlDatabase,
): Promise<WorkspacesChecked> {
  const amiss: string[] = [];
  const notes: string[] = [];
  const server = await readControlServer(control);
  if (server.version < MIN_SERVER_VERSION) {
    amiss.push(
      "the server is older than PostgreSQL 16, and the console's schema needs 18: before 16 a role that may make roles, as the control database's must, may give itself any role of the server",
    );
  }
  if (server.superuser) {
    amiss.push(
      "the control database's role is a superuser: what every process of the console holds is the whole server's",
    );
  }
  const rows = await listWorkspaceRows(control);
  const databases = await readDatabases(control);
  if (databases.get(server.database)?.publicConnects !== false) {
    amiss.push("the control database is open to every role of the server");
  }
  const names = rows.map((row) => row.databaseName);
  const frontDoor = frontDoorHostOf(config.auth.publicUrl);
  const roles = await readRoles(control, names);
  let behind = 0;
  for (const row of rows) {
    if (row.host === frontDoor) {
      // No making leaves this: the deployment's own address was moved to a workspace's host.
      amiss.push(
        `${row.slug}: its host is the deployment's own (PUBLIC_URL), where its front door answers`,
      );
    }
    if (row.state === "making") {
      behind += 1;
      notes.push(
        `${row.slug} is half made, and served to nobody: admin workspace new with its name finishes it`,
      );
      // What a making never leaves, whatever step it stopped at.
      const left = databaseAmiss(databases.get(row.databaseName), row.databaseName, true);
      if (left !== undefined) {
        amiss.push(`${row.slug}: ${left}`);
      }
      continue;
    }
    if (row.databaseUrlSealed !== null) {
      // Kept at another server, whose catalogue this role does not read.
      notes.push(`${row.slug} keeps its database elsewhere: its rights are not read from here`);
    } else {
      for (const one of await workspaceAmiss(control, row.databaseName)) {
        amiss.push(`${row.slug}: ${one}`);
      }
      // No part of what keeps one workspace from another, and so a thing to know: the setting
      // reaches a workspace when it is made, and may have been changed since.
      const held = roles.get(row.databaseName)?.connectionLimit;
      if (held !== undefined && held !== config.control.connectionLimit) {
        notes.push(
          `${row.slug}'s role is held to ${held === -1 ? "no limit of connections" : `${held} connections`}, where WORKSPACE_CONNECTION_LIMIT says ${config.control.connectionLimit}: the setting reaches a workspace when it is made`,
        );
      }
    }
    if (row.state === "deleting") {
      continue;
    }
    const keys = openWorkspaceKeys(config, row);
    if (keys === undefined) {
      amiss.push(
        `${row.slug}: what the control database keeps sealed of it does not open under the deployment's secret`,
      );
      continue;
    }
    const database = createDatabase({
      connectionString: keys.databaseUrl,
      ca: config.database.ca,
      maxConnections: 1,
      applicationName: `${APP_NAME}-admin`,
    });
    try {
      if (!(await database.ping())) {
        amiss.push(
          `${row.slug}: its role does not reach its database with what the control database keeps`,
        );
      } else {
        const board = await getSchemaStatus(database);
        if (!board.current) {
          behind += 1;
          notes.push(`${row.slug} is behind this build's schema (${board.expected})`);
        }
      }
    } finally {
      await database.close();
    }
  }
  const slugOf = new Map(rows.map((row) => [row.databaseName, row.slug]));
  for (const pair of await strayConnects(control, server, names)) {
    const whose = slugOf.get(pair.role);
    const where =
      pair.database === server.database ? undefined : (slugOf.get(pair.database) ?? pair.database);
    if (whose !== undefined) {
      amiss.push(
        where === undefined
          ? `${whose}: its role may connect to the control database`
          : `${whose}: its role may connect to the database of ${where}`,
      );
    } else {
      // A role the registry does not name: whatever made it, it is let in where nobody but the
      // database's own role is.
      amiss.push(
        where === undefined
          ? `the role ${saidNames([pair.role])} may connect to the control database`
          : `${where}: the role ${saidNames([pair.role])} may connect to its database`,
      );
    }
  }
  const others = [...databases.values()]
    .filter(
      (database) =>
        database.publicConnects &&
        database.allowsConnections &&
        database.name !== server.database &&
        !slugOf.has(database.name),
    )
    .map((database) => database.name);
  if (others.length > 0) {
    notes.push(
      `every role of the server, a workspace's among them, may connect to ${listed(others)}: the console keeps nothing there and makes no database from one, and what a role leaves there the others may find; its owner closes one with revoke connect on database <name> from public`,
    );
  }
  return { holds: amiss.length === 0, amiss, notes, workspaces: rows.length, behind };
}
