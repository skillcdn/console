import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS, createDatabase } from "../db/client.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  type ControlServer,
  mayUsePublicSchema,
  readAtOthersDoors,
  readControlServer,
  readDatabases,
  readLeftRoles,
  readRoles,
} from "../db/control/cluster.js";
import { listWorkspaceRows, type WorkspaceRow } from "../db/control/workspaces.js";
import { getSchemaStatus } from "../db/migrate.js";
import { APP_NAME } from "../version.js";
import { halfMade } from "./half-made.js";
import { frontDoorHostOf } from "./host.js";
import { openWorkspaceKeys } from "./keys.js";
import {
  type Amiss,
  amissLine,
  controlOpen,
  databaseAmiss,
  doorAmiss,
  membersAmiss,
  saidNames,
  schemaAmiss,
  strayAmiss,
  strayConnects,
  superuserRefusal,
  versionRefusal,
  workspaceAmiss,
} from "./provision.js";
import { HELD_THEN, heldLine, leftAtServer } from "./removal.js";

// The check an operator runs over a deployment's workspaces (ADR-0364): what the separation
// rests on, read back from the catalogue for every workspace the registry names, and what else
// whoever keeps the deployment wants to know of them. It reads; it changes nothing.

/** How many names a line lists before it says how many more there are. */
const NAMES_AT_MOST = 20;

export interface WorkspacesChecked {
  /** Whether everything the separation rests on holds. */
  readonly holds: boolean;
  /** What does not, a line each: whose it is, its database's name, and the statement that mends it. */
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

/** A workspace as a line of the check names it: its database, and its role, carry the second name. */
const calledOf = (row: Pick<WorkspaceRow, "slug" | "databaseName">): string =>
  `${row.slug} (${row.databaseName})`;

/**
 * What the control database's role holds that the console has no use for, or nothing: said and
 * not refused, since a managed server's first user is a member of the roles that watch a server,
 * and is what an operator there may have.
 */
function heldBeside(server: ControlServer): string | undefined {
  const held = [
    server.bypassrls ? "passes row security" : undefined,
    server.replication ? "may replicate the server" : undefined,
    server.predefined.length > 0 ? `is a member of ${saidNames(server.predefined)}` : undefined,
  ].filter((one) => one !== undefined);
  return held.length === 0
    ? undefined
    : `the control database's role (${server.user}) ${held.join(", ")}: the console needs none of it, and whoever took that role would hold it too`;
}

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
  const rows = await listWorkspaceRows(control);
  const old = versionRefusal(server);
  if (old !== undefined) {
    // Nothing else is read there: its catalogue does not say what the rest asks.
    return { holds: false, amiss: [old], notes, workspaces: rows.length, behind: 0 };
  }
  const almighty = superuserRefusal(server);
  if (almighty !== undefined) {
    amiss.push(almighty);
  }
  const beside = heldBeside(server);
  if (beside !== undefined) {
    notes.push(beside);
  }
  // Whoever acts as the control database's role opens the registry, and every workspace's
  // database with it.
  const own = (await readRoles(control, [server.user])).get(server.user);
  const asControl = own?.setBy ?? [];
  if (own !== undefined && asControl.length > 0) {
    amiss.push(amissLine(membersAmiss(own, "the control database's role", asControl)));
  }
  if (own !== undefined && own.administeredBy.length > 0) {
    notes.push(
      `${saidNames(own.administeredBy)} may give the control database's role (${server.user}) to whom it likes, itself among them: so may a server's first user with a role it made, and nobody else should`,
    );
  }
  const databases = await readDatabases(control);
  if (databases.get(server.database)?.publicConnects !== false) {
    amiss.push(amissLine(controlOpen(server)));
  }
  const names = rows.map((row) => row.databaseName);
  const frontDoor = frontDoorHostOf(config.auth.publicUrl);
  const roles = await readRoles(control, names);
  const amissOf = (row: WorkspaceRow, found: readonly Amiss[]): void => {
    amiss.push(...found.map((one) => `${calledOf(row)}: ${amissLine(one)}`));
  };
  let behind = 0;
  for (const row of rows) {
    if (row.host === frontDoor) {
      // No making leaves this: the deployment's own address was moved to a workspace's host.
      amiss.push(
        `${calledOf(row)}: its host is the deployment's own (PUBLIC_URL), where its front door answers`,
      );
    }
    if (row.state === "making") {
      behind += 1;
      notes.push(halfMade(row, calledOf(row)));
      // What a making never leaves, whatever step it stopped at.
      amissOf(row, databaseAmiss(databases.get(row.databaseName), server.user, true));
      continue;
    }
    if (row.state === "deleting") {
      const left = await leftAtServer(control, row.databaseName);
      const still = databases.get(row.databaseName);
      if (still?.allowsConnections === true) {
        // Not shut yet, which is the first thing done to it: until then it lets in whom it did.
        amissOf(row, databaseAmiss(still, server.user, true));
      }
      notes.push(
        `${row.slug} is being taken away, and served to nobody: ${
          left.length === 0
            ? "what is left is its files and its row"
            : `${left.join(" and ")}, its files and its row are left`
        }: admin workspace delete ${row.slug} --confirm ${row.slug} goes on with it`,
      );
      continue;
    }
    if (row.databaseUrlSealed !== null) {
      // Kept at another server, whose catalogue this role does not read.
      notes.push(`${row.slug} keeps its database elsewhere: its rights are not read from here`);
    } else {
      amissOf(row, await workspaceAmiss(control, server, row.databaseName));
      // No part of what keeps one workspace from another, and so a thing to know: the setting
      // reaches a workspace when it is made, and may have been changed since.
      const held = roles.get(row.databaseName)?.connectionLimit;
      if (held !== undefined && held !== config.control.connectionLimit) {
        notes.push(
          `${calledOf(row)}: its role is held to ${held === -1 ? "no limit of connections" : `${held} connections`}, where WORKSPACE_CONNECTION_LIMIT says ${config.control.connectionLimit}: the setting reaches a workspace when it is made`,
        );
      }
    }
    const keys = openWorkspaceKeys(config, row);
    if (keys === undefined) {
      amiss.push(
        `${calledOf(row)}: what the control database keeps sealed of it does not open under the deployment's secret`,
      );
      continue;
    }
    const database = createDatabase({
      connectionString: keys.databaseUrl,
      ca: config.database.ca,
      maxConnections: 1,
      connectTimeoutMs: CONNECT_MS,
      applicationName: `${APP_NAME}-admin`,
    });
    try {
      if (!(await database.ping())) {
        amiss.push(
          `${calledOf(row)}: its role does not reach its database with what the control database keeps`,
        );
      } else {
        // One whose database is gone since it answered is no reason to say nothing of the others.
        const may = await mayUsePublicSchema(database).catch(() => undefined);
        if (row.databaseUrlSealed === null && may === false) {
          amissOf(row, [schemaAmiss(row.databaseName)]);
        }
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
  const rowOf = new Map(rows.map((row) => [row.databaseName, row]));
  // One being taken away is shut to everyone before anything of it goes, by a role that takes
  // what its own holds to drop it: who holds what at its database is nobody's way in.
  const kept = rows.filter((row) => row.state !== "deleting").map((row) => row.databaseName);
  for (const stray of await strayConnects(control, server, kept)) {
    if (stray.mend === undefined && asControl.includes(stray.role)) {
      // Let in everywhere as the control database's role, which is said once, above.
      continue;
    }
    const whose = rowOf.get(stray.role);
    const who =
      whose === undefined
        ? `the role ${saidNames([stray.role])}`
        : `the role of ${calledOf(whose)}`;
    const where = rowOf.get(stray.database);
    if (where !== undefined) {
      // The breach is the database's that lets it in, whoever is let in: a role the registry
      // does not name, or another workspace's, which can do nothing about it.
      amissOf(where, [strayAmiss(stray, who, "its database")]);
    } else if (whose !== undefined) {
      amissOf(whose, [strayAmiss(stray, "its role", "the control database")]);
    } else {
      amiss.push(amissLine(strayAmiss(stray, who, "the control database")));
    }
  }
  for (const door of await readAtOthersDoors(control, server, names)) {
    // Whose a role is, its own or one made for a part of it, its name begins with.
    const whose = rows.find((row) => door.role.startsWith(row.databaseName));
    if (whose === undefined) {
      amiss.push(amissLine(doorAmiss(door, false)));
    } else {
      amissOf(whose, [doorAmiss(door, true)]);
    }
  }
  // Shut, with nothing behind it: whoever names it can keep it there, and breaks nothing by it.
  const stayed = await readLeftRoles(control, names);
  notes.push(...stayed.slice(0, NAMES_AT_MOST).map((one) => heldLine(one, rows)));
  if (stayed.length > NAMES_AT_MOST) {
    notes.push(`${stayed.length - NAMES_AT_MOST} more roles stay so`);
  }
  if (stayed.length > 0) {
    notes.push(HELD_THEN);
  }
  const others = [...databases.values()]
    .filter(
      (database) =>
        database.publicConnects &&
        database.allowsConnections &&
        database.name !== server.database &&
        !rowOf.has(database.name),
    )
    .map((database) => database.name);
  if (others.length > 0) {
    notes.push(
      `every role of the server, a workspace's among them, may connect to ${listed(others)}: the console keeps nothing there and makes no database from one, and what a role leaves there the others may find; its owner closes one with revoke connect on database <name> from public`,
    );
  }
  return { holds: amiss.length === 0, amiss, notes, workspaces: rows.length, behind };
}
