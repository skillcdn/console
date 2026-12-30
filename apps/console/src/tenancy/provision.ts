import { randomBytes } from "node:crypto";
import { hostOfLogin } from "@skillcdn/console/api";
import { PLUGIN_SQL_CONNECTIONS } from "@skillcdn/console/plugin";
import { systemClock } from "../adapters/system-clock.js";
import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS, createDatabase } from "../db/client.js";
import { isLastFailure, type OperatorAct, recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  ClusterRefusal,
  type ControlServer,
  closeControlDatabase,
  type DatabaseRights,
  type Given,
  isPluginRoleOf,
  isWorkspaceNameTaken,
  type Lent,
  MIN_SERVER_VERSION,
  makeWorkspaceDatabase,
  makeWorkspaceRole,
  plainly,
  type RoleRights,
  readControlServer,
  readDatabases,
  readLetIn,
  readPluginRoles,
  readRoles,
  WORKSPACE_DATABASE_NAME,
} from "../db/control/cluster.js";
import { type AtADoor, readDoors } from "../db/control/doors.js";
import { isMadeByInvitation } from "../db/control/invitations.js";
import {
  holdMakingLock,
  lockedOut,
  MAKING_LOCK_WAIT_MS,
  type MakingLock,
  type TakeMakingLock,
} from "../db/control/making.js";
import { readSchemaTarget } from "../db/control/meta.js";
import {
  findWorkspaceRow,
  type InvitationUsed,
  insertWorkspaceRow,
  listWorkspaceRows,
  markWorkspaceMade,
  newWorkspaceId,
  noteMaking,
  reviseUnmadeWorkspace,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { migrateDatabase, shippedMigrations } from "../db/migrate.js";
import { listAdministratorAlone } from "../db/queries/admins.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import type { NotBegun } from "../operator/ports.js";
import { scramVerifier } from "../plugins/sql.js";
import type { Clock } from "../ports/clock.js";
import type { Stop } from "../stop.js";
import { APP_NAME } from "../version.js";
import { halfMade } from "./half-made.js";
import { frontDoorHostOf } from "./host.js";
import {
  drawWorkspaceKeys,
  openDatabasePassword,
  ownerDatabaseUrl,
  type Random,
  workspaceDatabaseUrl,
} from "./keys.js";

// The making of a workspace (ADR-0364): a role and a database of its own at the control
// database's server, carrying one name drawn at random, the database the control database's
// role's and closed to every role of the server but the workspace's, the board's schema in it,
// and its first administrator listed. Nothing is taken for done because its statement passed:
// PostgreSQL only warns of a grant or a revoke it could not make, so every right is read back
// from the catalogue, and a workspace stays `making`, and is served to nobody, until all of it
// holds. A run that stopped anywhere is finished by running it again: every step brings a thing
// to what it must be, whoever ran it last. A workspace is made by the build whose schema the
// deployment's rollout brings every workspace to (ADR-0369), and by no other: one made at another
// version would be one no rollout looks at again.

/** What a workspace is asked to be made with; each already read at the edge (`tenancy/admin.ts`). */
export interface NewWorkspace {
  /** What an operator calls it by. */
  readonly slug: string;
  /** What its board is called. */
  readonly name: string;
  /** The host its requests come to, as `workspaceHostOf` writes one. */
  readonly host: string;
  /** Its first administrator: a login at the git host, or an address at Google. */
  readonly administrator: string;
  /**
   * The half-made workspace it goes on with, by its id, and no other; `null` for a new one alone,
   * which goes on with none. Left out, as the words at the server leave it, it goes on with
   * whichever is half made under that short name.
   */
  readonly goesOnWith?: string | null | undefined;
  /**
   * The invitation that makes it (ADR-0368), with the set of limits the operator named for it.
   * It makes one workspace, and goes on with that one alone: a workspace somebody else left half
   * made under the same name is not its own to finish.
   */
  readonly invitation?: (InvitationUsed & { readonly limitSet: string | null }) | undefined;
}

/** Where the making stood when it stopped. */
export type ProvisionStep =
  | "server"
  | "control"
  | "version"
  | "row"
  | "role"
  | "database"
  | "schema"
  | "administrator"
  | "separation";

export type Provisioned =
  | {
      readonly outcome: "made";
      readonly workspace: WorkspaceRow;
      /** Whether a run before this one had left it half made. */
      readonly resumed: boolean;
      /** Its administrator is let in, and made one, at the first sign-in: nobody is in a workspace that is being made. */
      readonly administrator: "listed";
      /** The logins a run before had listed as its administrator, and this one took away. */
      readonly unlisted: readonly string[];
    }
  /** Nothing was made or changed: what was asked cannot be, or the server is not one to make it at. */
  | {
      readonly outcome: "refused";
      readonly step: ProvisionStep;
      readonly said: string;
      readonly why?: NotBegun | undefined;
    }
  /** It stopped at a step, and the workspace is `making`: the same words, run again, go on from there. */
  | {
      readonly outcome: "failed";
      readonly step: ProvisionStep;
      readonly said: string;
      readonly workspaceId: string;
    };

export interface ProvisionOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly now: Date;
  /** What says when each step began, beside `now`, which is the whole making's. */
  readonly clock?: Clock | undefined;
  /** Random bytes, for the name and the secrets; a test's own where it must know the name. */
  readonly random?: Random | undefined;
  /** How long it waits for another making at the deployment to end, before it says so. */
  readonly lockWaitMs?: number | undefined;
  /** How it comes by the making's lock, where a process has several that may ask for it. */
  readonly takeLock?: TakeMakingLock | undefined;
  /** The migrations this build ships, oldest first: its journal's, or what a test has stand for another build's. */
  readonly ships?: readonly string[] | undefined;
  /**
   * Told once the workspace has a row, before anything of it is made at the server: whoever
   * asked is answered then, and reads how the making goes from the row (ADR-0367).
   */
  readonly onBegun?: ((workspace: WorkspaceRow) => void) | undefined;
  /**
   * Aborted where the time of the process it is made in is over (`stop.ts`), as `control` is
   * told: every session of the making ends then, at the server too, and the workspace is half made.
   */
  readonly over?: Stop["over"] | undefined;
}

/** The step a making stopped at, with what to say of it. */
class Stopped extends Error {
  readonly step: ProvisionStep;

  constructor(step: ProvisionStep, said: string) {
    super(said);
    this.step = step;
  }
}

/** A name of the catalogue as a statement an operator is handed writes it, with nothing in it that a terminal acts on. */
export const quoted = (name: string): string =>
  `"${name.replaceAll('"', '""').replace(/[^\x20-\x7e]/g, "?")}"`;

/** How many names of the server a line says before it says how many more there are. */
const NAMES_SAID = 5;

/**
 * What is said where the control database's role is a superuser of its server, or may become one,
 * or nothing where it is none. What every process of the console signs in with would then be the
 * whole server's, its files and its programs among them, and nothing a workspace's role is
 * refused would be refused to whoever took it: it is refused, by the rollout before it writes
 * anything and by the making, and the check names it.
 */
export function superuserRefusal(server: ControlServer): string | undefined {
  if (server.superuser) {
    return `the control database's role is a superuser, and what every process of the console holds would be the whole server's: have it sign in as a role that may make roles and databases and no more, which a superuser makes: create role <name> login createrole createdb password '<password>'; alter database ${quoted(server.database)} owner to <name>`;
  }
  return server.superusers.length > 0
    ? `the control database's role may become a superuser (${saidNames(server.superusers)}), and what every process of the console holds would be the whole server's: have a superuser take back one membership of each way there: ${revoked(server.ways)}`
    : undefined;
}

/** What is said of a server whose roles cannot be held apart, or nothing where they can. */
export function versionRefusal(server: Pick<ControlServer, "version">): string | undefined {
  return server.version < MIN_SERVER_VERSION
    ? "the server is older than PostgreSQL 16, and the console's schema needs 18: before 16 a role that may make roles, as the control database's must, may give itself any role of the server"
    : undefined;
}

/**
 * Why nothing is made at this server by this role, or nothing where a workspace may be: the
 * server is one the separation holds at, and the control database's role holds what makes a
 * workspace, the right to make roles and databases, and no more.
 */
export function serverRefusal(server: ControlServer): string | undefined {
  const old = versionRefusal(server);
  if (old !== undefined) {
    return old;
  }
  const almighty = superuserRefusal(server);
  if (almighty !== undefined) {
    return almighty;
  }
  if (!(server.createdb && server.createrole)) {
    return `the control database's role may not make ${server.createrole ? "databases" : server.createdb ? "roles" : "roles and databases"}: have a superuser run: alter role ${quoted(server.user)} createdb createrole`;
  }
  return undefined;
}

/**
 * Names of the catalogue as a line for an operator's terminal says them: a role's name is
 * whatever whoever made it wrote, so each is quoted, with nothing in it that a terminal acts on.
 */
export function saidNames(names: readonly string[]): string {
  const said = names
    .slice(0, NAMES_SAID)
    .map((name) => JSON.stringify(name.replace(/[^\x20-\x7e]/g, "?")));
  return names.length > NAMES_SAID
    ? `${said.join(", ")} and ${names.length - NAMES_SAID} more`
    : said.join(", ");
}

/** Something that does not hold: a line that says it, and the statements that mend it where any do. */
export interface Amiss {
  readonly said: string;
  readonly mend?: string | undefined;
  /** Who runs them, where it is not whoever the server lets: the control database's role first, or a superuser. */
  readonly by?: string | undefined;
  /** What is run after them, connected to the workspace's own database and not to another. */
  readonly inside?: { readonly database: string; readonly mend: string } | undefined;
}

/**
 * Statements of which a half would leave something: one transaction, so that a paste that is cut
 * off, or a session that ends before the last of them, leaves nothing done.
 */
const atOnce = (...statements: readonly string[]): string =>
  ["begin", ...statements, "commit"].join("; ");

/** What does not hold as an operator reads it: what it is, and what to run at the server, by whom and where. */
export const amissLine = ({ said, mend, by, inside }: Amiss): string => {
  const as = by === undefined ? "" : `, as ${by},`;
  const at = inside === undefined ? "" : `connected to ${quoted(inside.database)}, with: `;
  return [
    said,
    mend === undefined ? undefined : `mend it${as} with: ${mend}`,
    inside === undefined
      ? undefined
      : mend === undefined
        ? `mend it${as || ","} ${at}${inside.mend}`
        : `then, ${at}${inside.mend}`,
  ]
    .filter((part) => part !== undefined)
    .join("; ");
};

/**
 * The statements that take memberships back, as many as a line says. Each names who gave it, or
 * the server takes back what whoever runs it gave, warns that there is none, and is done.
 */
export const revoked = (given: readonly Given[], how = ""): string =>
  given
    .slice(0, NAMES_SAID)
    .map(
      ({ role, member, by }) =>
        `revoke ${quoted(role)} from ${quoted(member)} granted by ${quoted(by)}${how}`,
    )
    .join("; ");

/**
 * That `members` act as the role, which the line calls `called`, or could give themselves that.
 * What one of them passed on goes with it: whoever has it from there acts as the role too.
 */
export const membersAmiss = (
  role: Pick<RoleRights, "name" | "given">,
  called: string,
  members: readonly string[],
): Amiss => ({
  said: `other roles may act as ${called}: ${saidNames(members)}`,
  mend: revoked(
    role.given.filter((one) => one.role === role.name && members.includes(one.member)),
    " cascade",
  ),
});

/**
 * What must hold of a workspace's role, or what does not. It makes no role and is a member of
 * its plugins' and of none else: another it is a member of is one it made itself while it could,
 * or one somebody gave it, and either is named. No other role acts as it, or could give itself
 * that: whoever does opens its database, and reads it, as it does. How many connections it may
 * hold is compared where a number is given: the making, which has just set it, gives one; the
 * check gives none, since a limit keeps nothing apart and the setting it comes from reaches a
 * workspace when it is made.
 */
export function roleAmiss(role: RoleRights | undefined, connections: number | undefined): Amiss[] {
  if (role === undefined) {
    return [{ said: "its role is not there" }];
  }
  const { name } = role;
  const its = (what: string, change: string): Amiss => ({
    said: `its role ${what}`,
    mend: `alter role ${quoted(name)} ${change}`,
  });
  const actedAsBy = [...role.setBy, ...role.administeredBy];
  const memberOf = role.memberOf.filter((above) => !isPluginRoleOf(name, above));
  return [
    role.canLogin ? undefined : its("may not sign in", "login"),
    role.superuser ? its("is a superuser", "nosuperuser") : undefined,
    role.createdb ? its("may make databases", "nocreatedb") : undefined,
    role.createrole ? its("may make roles", "nocreaterole") : undefined,
    role.replication ? its("may replicate", "noreplication") : undefined,
    role.bypassrls ? its("passes row security", "nobypassrls") : undefined,
    connections === undefined || role.connectionLimit === connections
      ? undefined
      : its(
          `is held to ${role.connectionLimit} connections, not ${connections}`,
          `connection limit ${connections}`,
        ),
    memberOf.length === 0
      ? undefined
      : {
          said: `its role is a member of ${saidNames(memberOf)}${
            role.reaches.length === 0
              ? ""
              : `, and so reaches what no workspace's may: ${saidNames(role.reaches)}`
          }`,
          mend: revoked(
            role.given.filter((one) => one.member === name && memberOf.includes(one.role)),
            " cascade",
          ),
        },
    actedAsBy.length === 0 ? undefined : membersAmiss(role, "its role", actedAsBy),
  ].filter((one) => one !== undefined);
}

/**
 * That the control database's role holds what a workspace's role holds, which it is to administer
 * and no more (`readLent`). The mends that lend it that take it back as they end; one that was run
 * a statement at a time, and not to its end, leaves it. `called` is the workspace's role as the
 * line calls it. Where one membership gives both, the right to administer the role stays.
 * Or that a workspace's role may become its plugin's: a process that ended while it gave that one
 * what came with the database leaves this, and what the role holds of the plugin's stays.
 */
export const lentAmiss = (lent: Lent, called: string): Amiss => {
  const from = `from ${quoted(lent.member)} granted by ${quoted(lent.by)}`;
  if (isPluginRoleOf(lent.member, lent.role)) {
    return {
      said: `the role ${quoted(lent.member)} may become ${called} ${quoted(lent.role)}: it holds what that role holds, and is lent the rest only for as long as it takes to give that role what came with the database`,
      mend: `revoke set option for ${quoted(lent.role)} ${from}`,
    };
  }
  const options = [lent.inherit ? "inherit" : undefined, lent.set ? "set" : undefined];
  return {
    said: `the control database's role holds what ${called} ${quoted(lent.role)} holds, or may become it: it administers that role, and is lent the rest only for as long as a mend runs`,
    mend: lent.admin
      ? options
          .filter((option) => option !== undefined)
          .map((option) => `revoke ${option} option for ${quoted(lent.role)} ${from}`)
          .join("; ")
      : `revoke ${quoted(lent.role)} ${from}`,
  };
};

/** What lets a workspace's role make its tables in its own database, run there. */
const schemaGiven = (name: string): NonNullable<Amiss["inside"]> => ({
  database: name,
  mend: `grant usage, create on schema public to ${quoted(name)}`,
});

/** That a workspace's role may not make its tables in its own database, where every migration fails then. */
export const schemaAmiss = (name: string): Amiss => ({
  said: "its role may make nothing in the schema public of its database, and no migration goes through there",
  by: "the control database's role",
  inside: schemaGiven(name),
});

/** What the registry says of a workspace, as whoever says whose a role or a database is needs it. */
type Named = Pick<WorkspaceRow, "slug" | "databaseName">;

/** Whose a role is, a workspace's own or one made for a part of it: its name begins with the database's. */
export const workspaceOfRole = <Row extends Named>(
  role: string | undefined,
  rows: readonly Row[],
): Row | undefined => rows.find((row) => role?.startsWith(row.databaseName));

/** Who stands at a door, as a line that names no workspace before it calls them. */
export function whoStands({ role, id, pids, endedBy }: AtADoor, rows: readonly Named[]): string {
  if (role === undefined) {
    return pids.length === 0
      ? "somebody at the server, in a transaction prepared to be ended later,"
      : `somebody at the server, a role that is gone (${id}),`;
  }
  const named = `the role ${quoted(role)}`;
  const whose = workspaceOfRole(role, rows);
  if (whose !== undefined) {
    return `${named} of ${whose.slug}`;
  }
  return endedBy === "administrator" && WORKSPACE_DATABASE_NAME.test(role.slice(0, 19))
    ? `${named} of a workspace that is gone`
    : `somebody at the server, ${named},`;
}

/** Databases as a line says them: a role's own as its own, and each workspace's with its short name. */
function doorsNamed(door: AtADoor, rows: readonly Named[]): string {
  const said = door.databases.slice(0, NAMES_SAID).map((name) => {
    if (door.role?.startsWith(name) && WORKSPACE_DATABASE_NAME.test(name)) {
      return "its own database";
    }
    const whose = rows.find((row) => row.databaseName === name);
    return `${quoted(name)}${whose === undefined ? "" : ` (${whose.slug})`}`;
  });
  const more = door.databases.length - said.length;
  return `${said.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/**
 * That somebody stands at the doors of some databases (`readDoors`), `who` as the line calls
 * them, and what ends it. The control database's role may end a session of a role whose rights it
 * holds, and lends itself those of one it administers for as long as that takes: that is less than
 * the server's own role for it, `pg_signal_backend`, which only a superuser gives and which ends
 * every session of the server that is no superuser's. A role it neither holds nor administers is
 * somebody's at the server, another deployment's it may be, whose rights it cannot lend itself.
 * The sessions are found by the role's number, whatever it is called.
 */
export const doorAmiss = (door: AtADoor, who: string, rows: readonly Named[]): Amiss => {
  const { role, id, databases, pids, endedBy } = door;
  const ended = `select pg_terminate_backend(pid) from pg_stat_activity where usesysid = ${id} and pid in (${pids.join(", ")})`;
  return {
    said: `${who} holds or waits for a lock on ${doorsNamed(door, rows)}, and whoever connects there may wait for as long as it does${
      databases.includes("template0") ? ", and so may whoever makes a workspace" : ""
    }`,
    by: endedBy === "superuser" ? "a superuser" : "the control database's role",
    mend:
      pids.length === 0
        ? "rollback prepared '<gid>', connected to the database it was prepared in: select gid, owner, database from pg_prepared_xacts says both"
        : endedBy === "administrator" && role !== undefined
          ? atOnce(
              `grant ${quoted(role)} to current_user with inherit true, set false`,
              ended,
              `revoke ${quoted(role)} from current_user`,
            )
          : ended,
  };
};

/**
 * What a step says that waited in vain: for a lock (`55P03`), for as long as a statement may take
 * (`57014`), or for a connection, where nothing was answered and there is no code.
 */
const WAITED = /\b(?:55P03|57014|timeout)\b|did not take a connection/;

/**
 * That a workspace's role was not let in to its database, in the server's own words: that the
 * password is wrong only where the server says so, and that nothing was answered where it was not.
 */
export function notLetIn(error: unknown): string {
  const words = wordsOf(error);
  if (/^28P01\b/.test(words)) {
    return `its role is not let in to its database with what the control database keeps: ${words}`;
  }
  return WAITED.test(words)
    ? `its database did not let its role in within ${CONNECT_MS / 1000} s, and nobody is seen to stand at its door: ${words}`
    : `its role is not let in to its database: ${words}`;
}

/**
 * The words of whatever stopped a step (`wordsOf`), and where it waited in vain, who stands at the
 * doors it goes through: `databases`, those of the workspace it is of, beside those `readDoors`
 * always looks at, the one every workspace's is copied from among them. The server says of a lock
 * only that it was not got, and of a connection nothing; and whoever stands there is why the next
 * run stops too.
 */
export async function wordsAtTheDoor(
  control: ControlDatabase,
  databases: readonly string[],
  error: unknown,
): Promise<string> {
  const words = wordsOf(error);
  if (error instanceof Stopped || !WAITED.test(words)) {
    return words;
  }
  try {
    const doors = await readDoors(control, databases);
    const rows = doors.length === 0 ? [] : await listWorkspaceRows(control);
    return [
      words,
      ...doors.map((door) => amissLine(doorAmiss(door, whoStands(door, rows), rows))),
    ].join("; ");
  } catch {
    // A server that answers nothing now does not say who keeps it from answering.
    return words;
  }
}

/**
 * What must hold of the role of one of a workspace's plugins (ADR-0372), or what does not: it
 * holds no power, is a member of nothing, is held to a number of connections, and nobody acts as
 * it but the workspace's own role, which holds what it holds. Where it may connect is read of the
 * databases (`strayConnects`), and one that may not sign in is one that was shut.
 */
function pluginRoleAmiss(role: RoleRights, workspace: string): Amiss[] {
  const { name } = role;
  const called = `its plugin's role ${saidNames([name])}`;
  const its = (what: string, change: string): Amiss => ({
    said: `${called} ${what}`,
    mend: `alter role ${quoted(name)} ${change}`,
  });
  const actedAsBy = [...role.setBy, ...role.administeredBy].filter((one) => one !== workspace);
  return [
    role.superuser ? its("is a superuser", "nosuperuser") : undefined,
    role.createdb ? its("may make databases", "nocreatedb") : undefined,
    role.createrole ? its("may make roles", "nocreaterole") : undefined,
    role.replication ? its("may replicate", "noreplication") : undefined,
    role.bypassrls ? its("passes row security", "nobypassrls") : undefined,
    role.connectionLimit === -1
      ? its("is held to no limit of connections", `connection limit ${PLUGIN_SQL_CONNECTIONS}`)
      : undefined,
    role.memberOf.length === 0
      ? undefined
      : {
          said: `${called} is a member of ${saidNames(role.memberOf)}`,
          mend: revoked(
            role.given.filter((one) => one.member === name),
            " cascade",
          ),
        },
    actedAsBy.length === 0 ? undefined : membersAmiss(role, called, actedAsBy),
  ].filter((one) => one !== undefined);
}

/**
 * What must hold of a workspace's database, or what does not: it is `owner`'s, the control
 * database's role, since whoever owns a database lets in whom they like, and the workspace's own
 * role holds nothing on it that it could give away. One still being made may not be there yet,
 * and takes no connection until `PUBLIC` holds nothing on it: of that one, only what a making
 * never leaves is amiss.
 */
export function databaseAmiss(
  database: DatabaseRights | undefined,
  owner: string,
  making = false,
): Amiss[] {
  if (database === undefined) {
    return making ? [] : [{ said: "its database is not there" }];
  }
  const name = quoted(database.name);
  // Handed on, a database's list of rights calls the new owner by what the old one held: where
  // that was the workspace's role, it is let in again. And its schema `public` is whoever's the
  // database is, so that the role is given that too, as a making gives it.
  const handedOn = [
    `alter database ${name} owner to ${quoted(owner)}`,
    `grant connect, create, temporary on database ${name} to ${name}`,
  ];
  return [
    database.owner === owner
      ? undefined
      : database.owner === database.name
        ? {
            said: "its database belongs to its own role, which may let anyone in",
            // To hand a database on takes a role that is its owner and may become the next one.
            // The control database's role is to be the next, and lends itself what the owner
            // holds, which it may since it made that role: no superuser is needed.
            by: "the control database's role",
            mend: atOnce(
              `grant ${name} to current_user with inherit true, set true`,
              ...handedOn,
              `revoke ${name} from current_user`,
            ),
            inside: schemaGiven(database.name),
          }
        : {
            said: `its database belongs to the role ${saidNames([database.owner])}, not to the control database's`,
            by: "a superuser",
            mend: atOnce(...handedOn),
            inside: schemaGiven(database.name),
          },
    database.owner !== database.name && database.ownRoleGrants
      ? {
          said: "its database may be opened to others by its own role",
          mend: `revoke grant option for all on database ${name} from ${name} cascade`,
        }
      : undefined,
    database.publicConnects && (database.allowsConnections || !making)
      ? {
          said: "its database is open to every role of the server",
          mend: `revoke all on database ${name} from public`,
        }
      : undefined,
    database.allowsConnections || making
      ? undefined
      : {
          said: "its database takes no connection",
          mend: `alter database ${name} allow_connections true`,
        },
    database.template
      ? { said: "its database is a template", mend: `alter database ${name} is_template false` }
      : undefined,
  ].filter((one) => one !== undefined);
}

/**
 * What a workspace's role and database must be at the server, read from the catalogue, or what
 * is not: for the making, and for the check an operator runs over all of them.
 */
export async function workspaceAmiss(
  control: ControlDatabase,
  server: Pick<ControlServer, "user">,
  name: string,
  connections?: number,
): Promise<Amiss[]> {
  return [
    ...roleAmiss((await readRoles(control, [name])).get(name), connections),
    ...databaseAmiss((await readDatabases(control)).get(name), server.user),
    ...(await readPluginRoles(control, name)).flatMap((role) => pluginRoleAmiss(role, name)),
  ];
}

/** A role let in at a database where it must not be. */
export interface Stray {
  readonly role: string;
  readonly database: string;
  /** What takes it out again; nothing where it comes in through a role it is a member of. */
  readonly mend?: string | undefined;
}

/** A stray as something that does not hold: `who` it is, and at `where`, as the line calls them. */
export const strayAmiss = (stray: Stray, who: string, where: string): Amiss => ({
  said: `${who} may connect to ${where}${
    stray.mend === undefined ? ", through a role it is a member of" : ""
  }`,
  mend: stray.mend,
});

/**
 * Who may connect where they must not: at a workspace's database, anyone but its own role, its
 * plugins' and the one that asks, which owns it; at the control database, anyone but the role
 * that asks and its owner, where that is no workspace's. Read from what each database keeps of
 * who is let in (`readLetIn`), so that a role the registry does not name, or one that holds what
 * a workspace's role holds, is found as another workspace's role is. Each pair is a breach of the
 * separation, and of the database's own: a workspace whose database lets another in is the one
 * that is not held apart, never the one let in. `PUBLIC` is no pair: `workspaceAmiss` and
 * `controlClosed` say it.
 */
export async function strayConnects(
  control: ControlDatabase,
  server: { readonly database: string; readonly user: string },
  names: readonly string[],
): Promise<Stray[]> {
  const strays: Stray[] = [];
  for (const one of await readLetIn(control, [server.database, ...names])) {
    for (const role of one.roles) {
      const allowed =
        one.database === server.database
          ? role === server.user || (role === one.owner && !WORKSPACE_DATABASE_NAME.test(role))
          : role === server.user || role === one.database || isPluginRoleOf(one.database, role);
      if (!allowed) {
        const database = quoted(one.database);
        strays.push({
          role,
          database: one.database,
          mend:
            role === one.owner
              ? `alter database ${database} owner to ${quoted(server.user)}`
              : one.granted.includes(role)
                ? `revoke connect on database ${database} from ${quoted(role)}`
                : undefined,
        });
      }
    }
  }
  return strays;
}

/** That every role of the server may open the registry, and what its database's owner runs. */
export const controlOpen = (server: Pick<ControlServer, "database" | "user">): Amiss => ({
  said: "the control database is open to every role of the server",
  mend: `grant connect on database ${quoted(server.database)} to ${quoted(server.user)}; revoke connect on database ${quoted(server.database)} from public`,
});

/**
 * Closes the control database to every role of the server but its own, where it is not closed,
 * and answers what its owner runs where this role could not: a workspace's role, as every role,
 * could otherwise open the registry of all of them.
 */
export async function controlClosed(
  control: ControlDatabase,
): Promise<{ readonly closed: true } | { readonly closed: false; readonly said: string }> {
  const server = await readControlServer(control);
  const open = async (): Promise<boolean> =>
    (await readDatabases(control)).get(server.database)?.publicConnects !== false;
  if (await open()) {
    await closeControlDatabase(control);
    if (await open()) {
      const { said, mend } = controlOpen(server);
      return {
        closed: false,
        said: `${said}, and its own role may not close it: have its owner run: ${mend}`,
      };
    }
  }
  return { closed: true };
}

/**
 * The words of whatever stopped a step: the database's own, the bucket's, or the error's; never
 * a statement, a credential or a row's content. They may name a host and a port, as a connection
 * that was refused says them, or a database or a role. So they are for the operator alone: the answer to
 * their word, their record, and the log of the role they run. Whatever a database raised is among
 * them, and is said on one line a terminal does nothing of (`plainly`).
 */
export function wordsOf(error: unknown): string {
  if (error instanceof Stopped || error instanceof ClusterRefusal) {
    return error.message;
  }
  // An error of the driver's carries the server's code and words, or, where no server answered in
  // time, words alone. The ORM's quotes its statement, and is passed over for what caused it.
  let words: string | undefined;
  for (let at: unknown = error, depth = 0; depth < 4 && at instanceof Error; depth += 1) {
    if (!("query" in at)) {
      if ("code" in at && typeof at.code === "string") {
        return plainly(`${at.code}, ${at.message.slice(0, 300)}`);
      }
      words ??= plainly(at.message.slice(0, 300));
    }
    at = at.cause;
  }
  return words ?? "a statement failed";
}

/**
 * Makes a workspace, or goes on making one a run before left `making`. Answers what came of it,
 * and writes it to the operator's record. One making runs at a time in a deployment: a second
 * waits for the first to end, and then finds what it left; one that waited in vain is answered
 * so and recorded nowhere, and neither is what is refused of a making an invitation asks for,
 * which whoever has the link may ask for as often as they like.
 */
export async function provisionWorkspace(
  options: ProvisionOptions,
  asked: NewWorkspace,
): Promise<Provisioned> {
  const { config } = options;
  const waitMs = options.lockWaitMs ?? MAKING_LOCK_WAIT_MS;
  const { ca } = config.database;
  const take: TakeMakingLock =
    options.takeLock ??
    ((ms) => holdMakingLock(config.control.url, { ca, waitMs: ms, over: options.over }));
  const lock = await take(waitMs);
  if ("holder" in lock) {
    // Nothing was looked at yet, let alone begun: the record is of what was done, or refused.
    return { outcome: "refused", step: "control", said: lockedOut(lock, waitMs), why: "busy" };
  }
  try {
    return await makeWorkspace(options, asked, lock);
  } finally {
    await lock.release();
  }
}

/**
 * Why no workspace is made or taken in at the deployment, at the host asked for, or nothing:
 * read before anything is written.
 */
export async function deploymentAmiss(
  options: Pick<ProvisionOptions, "config" | "control" | "ships">,
  server: ControlServer,
  host: string,
): Promise<
  { readonly step: "server" | "control" | "version" | "row"; readonly said: string } | undefined
> {
  const { config, control } = options;
  // The server first: nothing is made at one the separation does not hold at.
  const unfit = serverRefusal(server);
  if (unfit !== undefined) {
    return { step: "server", said: unfit };
  }
  const closed = await controlClosed(control);
  if (!closed.closed) {
    return { step: "control", said: closed.said };
  }
  // The version every workspace is being brought to is this build's, or nothing is made: said
  // before anything is written, and read once more, under a lock, as the workspace is said made.
  const ships = options.ships ?? shippedMigrations();
  const building = ships.at(-1) ?? "none";
  const target = await readSchemaTarget(control);
  if (target !== building) {
    return {
      step: "version",
      said:
        target === undefined
          ? "no rollout has run over this deployment yet: run migrate with this image first"
          : ships.includes(target)
            ? `this image's schema (${building}) is not the one the deployment's workspaces are being brought to (${target}): run migrate with this image first, or make the workspace with the image migrate last ran with`
            : // A later build's, which this one's `migrate` would take nothing back from.
              `the deployment's workspaces are at a later image's schema (${target}) than this image's (${building}): make the workspace with the image migrate last ran with`,
    };
  }
  // The deployment's own host is its front door's: a workspace there would never be reached, or
  // would be where every workspace's people land. Refused for a new one and for one a run before
  // left half made alike, before its row is read: an active workspace's host is changed by no word.
  if (host === frontDoorHostOf(config.auth.publicUrl)) {
    return {
      step: "row",
      said: `${host} is the deployment's own host (PUBLIC_URL), where its front door answers: a workspace answers at a host of its own`,
    };
  }
  return undefined;
}

/** What does not hold of what keeps a workspace apart, read as its last step: what the steps before could have undone is seen here. */
export async function separationAmiss(
  control: ControlDatabase,
  server: ControlServer,
  name: string,
  connections: number,
): Promise<Amiss[]> {
  // Its own database and the control database, and no other's: one that lets this role in is
  // that workspace's breach, which the check names, and would else stop every making.
  const strays = (await strayConnects(control, server, [name])).filter(
    (one) => one.role === name || one.database === name,
  );
  return [
    ...(await workspaceAmiss(control, server, name, connections)),
    ...strays.map((one) =>
      one.database === name
        ? strayAmiss(one, `the role ${saidNames([one.role])}`, "its database")
        : strayAmiss(one, "its role", "the control database"),
    ),
  ];
}

/** How many names are drawn before it is said that each was taken, which chance never brings about. */
const NAMES_DRAWN = 8;

/**
 * Draws the name of a workspace's database and of its role: never made of what was asked, since
 * a name at the server says nothing of whose it is, and never one that a role there carries: one
 * that stayed of a workspace that is gone may hold what somebody gave it in another's database,
 * which the next of its name would hold too.
 */
export async function drawWorkspaceName(control: ControlDatabase, random: Random): Promise<string> {
  for (let drawn = 0; drawn < NAMES_DRAWN; drawn += 1) {
    const name = `cw_${random(8).toString("hex")}`;
    if (!(await isWorkspaceNameTaken(control, name))) {
      return name;
    }
  }
  throw new Error("every name drawn for the workspace is another role's at the server");
}

/** The making itself, under the lock of `provisionWorkspace`. */
async function makeWorkspace(
  options: ProvisionOptions,
  asked: NewWorkspace,
  lock: MakingLock,
): Promise<Provisioned> {
  const { config, control, now, over } = options;
  const random = options.random ?? randomBytes;
  const clock = options.clock ?? systemClock;
  const actOf = (
    outcome: "done" | "refused" | "failed",
    workspaceId: string | undefined,
    detail: Record<string, unknown>,
  ): OperatorAct => ({
    act: "workspace new",
    workspaceId,
    outcome,
    detail: {
      slug: asked.slug,
      host: asked.host,
      ...(asked.invitation === undefined ? {} : { invited: true }),
      ...detail,
    },
    now,
  });
  const refused = async (
    step: ProvisionStep,
    said: string,
    why?: NotBegun,
  ): Promise<Provisioned> => {
    if (asked.invitation === undefined) {
      await recordOperatorAct(control, actOf("refused", undefined, { step }));
    }
    return { outcome: "refused", step, said, why };
  };
  const calledAlready = `a workspace is called ${asked.slug} already`;

  const server = await readControlServer(control);
  const amiss = await deploymentAmiss(options, server, asked.host);
  if (amiss !== undefined) {
    return refused(amiss.step, amiss.said);
  }

  // Its row: found half made, or written now, before anything is made at the server, so that
  // what a run leaves behind always has a row that says whose it is.
  let row = await findWorkspaceRow(control, { slug: asked.slug });
  if (typeof asked.goesOnWith === "string" && row?.id !== asked.goesOnWith) {
    return refused(
      "row",
      row === undefined
        ? `${asked.slug}, which was half made, is there no more`
        : `${asked.slug} is another workspace than the one that was half made`,
      "changed",
    );
  }
  if (asked.goesOnWith === null && row !== undefined) {
    return refused("row", calledAlready, "slug_taken");
  }
  const resumed = row !== undefined;
  let password: string | undefined;
  if (row === undefined) {
    const keys = drawWorkspaceKeys(config, random);
    const id = await newWorkspaceId(control);
    const inserted = await insertWorkspaceRow(
      control,
      {
        id,
        slug: asked.slug,
        name: asked.name,
        host: asked.host,
        databaseName: await drawWorkspaceName(control, random),
        databasePasswordSealed: keys.databasePasswordSealed,
        secretSealed: keys.secretSealed,
        blobPrefix: `w/${id}/`,
        limitSet: asked.invitation?.limitSet,
        now,
      },
      asked.invitation,
    );
    if (inserted !== "inserted") {
      return refused(
        "row",
        inserted === "slug_taken"
          ? calledAlready
          : inserted === "host_taken"
            ? `${asked.host} is another workspace's host`
            : "the invitation it was asked with makes no workspace any more",
        inserted === "invitation_spent" ? undefined : inserted,
      );
    }
    password = keys.databasePassword;
    row = await findWorkspaceRow(control, { id });
  } else if (
    asked.invitation !== undefined &&
    !(await isMadeByInvitation(control, asked.invitation.id, row.id))
  ) {
    return refused("row", calledAlready, "slug_taken");
  } else if (row.state !== "making") {
    return refused(
      "row",
      `${calledAlready}, and it is ${row.state}`,
      asked.goesOnWith === undefined ? "slug_taken" : "changed",
    );
  } else if (row.adoptedFrom !== null) {
    return refused("row", halfMade(row));
  } else if (row.name !== asked.name || row.host !== asked.host) {
    const revised = await reviseUnmadeWorkspace(control, row.id, {
      name: asked.name,
      host: asked.host,
    });
    if (revised !== "revised") {
      return refused(
        "row",
        revised === "host_taken" ? `${asked.host} is another workspace's host` : calledAlready,
        revised === "host_taken" ? "host_taken" : "changed",
      );
    }
    row = await findWorkspaceRow(control, { id: row.id });
  }
  if (row === undefined) {
    throw new Error("the workspace's row is gone while it was being made");
  }
  const workspace = row;
  const name = workspace.databaseName;
  /** The logins a run before listed as its administrator, taken away by this one. */
  let unlisted: readonly string[] = [];
  await lock.isAt(workspace.id);
  options.onBegun?.(workspace);

  try {
    password ??= openDatabasePassword(config, workspace);
    if (password === undefined) {
      throw new Stopped(
        "row",
        "what the control database keeps of its role's password does not open under the deployment's secret",
      );
    }
    const opened = password;
    const stop = (step: ProvisionStep, amiss: readonly Amiss[]): void => {
      if (amiss.length > 0) {
        throw new Stopped(step, amiss.map(amissLine).join("; "));
      }
    };
    const at = async <T>(step: ProvisionStep, run: () => Promise<T>): Promise<T> => {
      try {
        // Written for whoever watches it being made (ADR-0367).
        await noteMaking(control, workspace.id, { step }, clock.now());
        return await run();
      } catch (error) {
        throw error instanceof Stopped
          ? error
          : new Stopped(step, await wordsAtTheDoor(control, [name], error));
      }
    };

    await at("role", async () => {
      await makeWorkspaceRole(control, {
        name,
        verifier: scramVerifier(opened),
        connections: config.control.connectionLimit,
      });
      const role = (await readRoles(control, [name])).get(name);
      stop("role", roleAmiss(role, config.control.connectionLimit));
    });
    // As the workspace's own role, which is how every process will reach it: that it signs in
    // with what the registry keeps, and may make its own schema, is proved by doing it.
    const url = workspaceDatabaseUrl(config.control.url, name, opened);
    await at("database", async () => {
      await makeWorkspaceDatabase(control, name, {
        url: ownerDatabaseUrl(config.control.url, name),
        ownUrl: url,
        ca: config.database.ca,
        over,
      });
      stop("database", await workspaceAmiss(control, server, name, config.control.connectionLimit));
    });
    const { latest } = await at("schema", () =>
      migrateDatabase(url, { ca: config.database.ca, over }),
    );
    await at("administrator", async () => {
      // A run whose machine slept through the migrations has lost its lock, and another may have
      // made the workspace since, for somebody else: whom that one let in is not for this one to
      // take away.
      if (!(await lock.held())) {
        throw new Stopped(
          "administrator",
          "its connection to the control database was lost, and another run may be making it",
        );
      }
      const database = createDatabase({
        connectionString: url,
        ca: config.database.ca,
        maxConnections: 1,
        applicationName: `${APP_NAME}-admin`,
        over,
      });
      try {
        const board = await ensureWorkspace(database, { name: workspace.name, now, rename: true });
        // The login asked for now, and no other: a run before may have listed another, and
        // nobody it was not meant for is let in by a making that went on.
        const listed = await listAdministratorAlone(database, {
          workspaceId: board.id,
          host: hostOfLogin(asked.administrator),
          login: asked.administrator,
          now,
        });
        if (listed.outcome === "peopled") {
          throw new Stopped(
            "administrator",
            "somebody is in it already, though it was never served: who administers it is not changed by a making",
          );
        }
        unlisted = listed.unlisted;
      } finally {
        await database.close();
      }
    });
    await at("separation", async () => {
      stop(
        "separation",
        await separationAmiss(control, server, name, config.control.connectionLimit),
      );
    });
    // Said made on its row and in the record at once: neither is ever without the other.
    const marked = await markWorkspaceMade(
      control,
      workspace.id,
      { schemaVersion: latest, now },
      actOf("done", workspace.id, {
        resumed,
        administrator: "listed",
        unlisted: unlisted.length,
      }),
    );
    if (marked === "off_target") {
      throw new Stopped(
        "version",
        "a rollout to another version began while it was being made: the image that rolls out finishes it",
      );
    }
    if (marked === "not_making") {
      throw new Stopped("row", "another run made it, or took it away, meanwhile");
    }
    const made = await findWorkspaceRow(control, { id: workspace.id });
    return {
      outcome: "made",
      workspace: made ?? workspace,
      resumed,
      administrator: "listed",
      unlisted,
    };
  } catch (error) {
    // What is said is what is so: a workspace that is made is said made, whatever failed after
    // its row said it, and never half made.
    const standing = await findWorkspaceRow(control, { id: workspace.id }).catch(() => undefined);
    if (standing?.state === "active") {
      if (error instanceof Stopped) {
        // Made by another run, for whomever that one was asked to let in.
        return refused("row", `another run made ${asked.slug} meanwhile, and it is active`);
      }
      return { outcome: "made", workspace: standing, resumed, administrator: "listed", unlisted };
    }
    const step = error instanceof Stopped ? error.step : "row";
    const said = wordsOf(error);
    // Whoever was invited may go on with it as often as they like: one end is written once.
    const isTold =
      asked.invitation !== undefined && (await isLastFailure(control, workspace.id, step, said));
    if (!isTold) {
      await recordOperatorAct(control, actOf("failed", workspace.id, { step, resumed, said }));
    }
    await noteMaking(control, workspace.id, { stopped: true }, clock.now());
    return { outcome: "failed", step, said, workspaceId: workspace.id };
  }
}
