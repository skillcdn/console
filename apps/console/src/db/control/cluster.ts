import { setTimeout as after } from "node:timers/promises";
import { type Name, type SQL, sql } from "drizzle-orm";
import {
  createDatabase,
  type Database,
  type DatabaseOptions,
  drizzleOf,
  openClient,
} from "../client.js";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";

// What the control database's role reads and makes of the server it is on (ADR-0364): a role and
// a database a workspace, the database its own and the role a guest in it, and what each role
// may reach, read from the catalogue. Every statement
// that makes or closes something here brings it to what it must be, whoever ran it last; whether
// it took is never read from the statement, which only warns of a grant or a revoke it could not
// make, but from the catalogue after it, by whoever called.

/**
 * The name a workspace's database and its role carry: drawn at random, so that it says nothing of
 * whose it is. The one shape that is ever written into a statement as a name: nothing a person
 * typed becomes one.
 */
export const WORKSPACE_DATABASE_NAME = /^cw_[0-9a-f]{16}$/;

/**
 * What every role of a workspace is called: its own by the workspace's name, and a plugin's
 * (ADR-0372) by that name with `_p_` and the plugin's key after it, `-` as `_`. So whatever is
 * made for a workspace says so, and goes with it.
 */
const WORKSPACE_ROLE_NAME = /^cw_[0-9a-f]{16}(?:_p_[a-z0-9_]{1,40})?$/;

/** The pattern, as PostgreSQL and the language both read one, of the roles of a workspace's plugins. */
export const pluginRolePattern = (database: string): string => `^${database}_p_[a-z0-9_]{1,40}$`;

/**
 * Whether a role is one of a workspace's plugins', by its name. No role of the server but the
 * control database's and a superuser can make one called so: what makes roles administers the
 * ones it made, and a workspace's own role makes none.
 */
export const isPluginRoleOf = (database: string, role: string): boolean =>
  WORKSPACE_DATABASE_NAME.test(database) && new RegExp(pluginRolePattern(database)).test(role);

/** What PostgreSQL keeps of a password (`scramVerifier`), the one shape written into a statement as a literal. */
export const VERIFIER =
  /^SCRAM-SHA-256\$\d{1,7}:[A-Za-z0-9+/=]{1,64}\$[A-Za-z0-9+/=]{1,64}:[A-Za-z0-9+/=]{1,64}$/;

/**
 * The oldest server workspaces are made at. From 16 on, a role that may make roles administers
 * those it made and no other, and acts as one only where that is granted apart (`SET`): the
 * control database's role, which is no superuser, can so make the workspaces' roles and act as
 * none of them, and the catalogue says each of those rights apart for the check to read. Before
 * 16 such a role could give itself any role of the server.
 */
export const MIN_SERVER_VERSION = 160_000;

function named(name: string): Name {
  if (!WORKSPACE_DATABASE_NAME.test(name)) {
    throw new TypeError("not the name of a workspace's database");
  }
  return sql.identifier(name);
}

/** The name of a role of a workspace's, its own or a plugin's, or of its database, as a statement writes one. */
export function roleNamed(name: string): Name {
  if (!WORKSPACE_ROLE_NAME.test(name)) {
    throw new TypeError("not the name of a workspace's role");
  }
  return sql.identifier(name);
}

/**
 * What the server refused a statement of this file with: its own code and words, and nothing of
 * the statement. The ORM's error quotes the statement whole, in its message and in its stack,
 * and one of them carries what the server keeps of a password; whatever is thrown here goes on
 * to a log and to an operator's terminal. Nothing of what was thrown is kept as its cause.
 */
export class ClusterRefusal extends Error {
  /** The server's own code, `42501` where the role lacks a right, where it gave one. */
  readonly sqlState: string | undefined;

  constructor(doing: string, sqlState: string | undefined, words: string | undefined) {
    // Words with no code are the driver's own, of a server it did not hear from in time.
    const answered = `the database answered ${sqlState ?? "without a code"}`;
    super(
      `${doing}: ${words === undefined ? answered : sqlState === undefined ? words : `${answered}, ${words}`}`,
    );
    this.name = "ClusterRefusal";
    this.sqlState = sqlState;
  }
}

/**
 * Words somebody else chose, as a line of an operator's terminal and of their record says them: on
 * one line, with nothing in them that a terminal acts on. What a server answers with may be what a
 * routine in one of its databases raised, and a name of its catalogue is whatever whoever made the
 * thing wrote; a server that speaks another language than English is read as it speaks.
 */
export const plainly = (words: string): string =>
  words.trim().replace(/\s+/g, " ").replace(/\p{C}/gu, "?");

/**
 * The refusal to say of whatever a statement of this file threw: the code and the words of the
 * driver's error beneath the ORM's, cut short, with `hidden` (what the server keeps of a
 * password, where the statement carried it) taken out of them should the server quote it.
 */
export function refusalFrom(doing: string, error: unknown, hidden?: string): ClusterRefusal {
  if (error instanceof ClusterRefusal) {
    return error;
  }
  let driver: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    const cause =
      typeof driver === "object" && driver !== null && "cause" in driver ? driver.cause : undefined;
    if (typeof cause !== "object" || cause === null) {
      break;
    }
    driver = cause;
  }
  // The ORM's error with nothing beneath it says nothing: its message is the statement.
  const told = driver === error && error instanceof Error && "query" in error ? undefined : driver;
  const field = (key: string): string | undefined => {
    const value =
      typeof told === "object" && told !== null
        ? (told as Readonly<Record<string, unknown>>)[key]
        : undefined;
    if (typeof value !== "string" || value.length === 0) {
      return undefined;
    }
    return plainly(
      (hidden === undefined ? value : value.replaceAll(hidden, "[password]")).slice(0, 300),
    );
  };
  return new ClusterRefusal(doing, field("code"), field("message"));
}

/** Runs a statement that makes or closes something, and says a refusal without the statement. */
export async function made<T>(doing: string, run: () => Promise<T>, hidden?: string): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw refusalFrom(doing, error, hidden);
  }
}

/** A list of names as one array of text, for a statement that asks about several; of none, too. */
export const namesOf = (names: readonly string[]): SQL =>
  sql`array[${sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  )}]::text[]`;

/**
 * A membership as the catalogue keeps it: `member` in `role`, given by `by`. A role may be given
 * twice, by two roles, and each takes back its own; a superuser takes back either, where the
 * statement says whose, and without that only warns and takes nothing.
 */
export interface Given {
  readonly role: string;
  readonly member: string;
  readonly by: string;
}

/** The server, and who the control database's role is on it. */
export interface ControlServer {
  /** The server's version as one number, `180007` for 18.7. */
  readonly version: number;
  /** The control database's own name, and the role signed in to it. */
  readonly database: string;
  readonly user: string;
  readonly superuser: boolean;
  readonly createdb: boolean;
  readonly createrole: boolean;
  readonly replication: boolean;
  readonly bypassrls: boolean;
  /**
   * The superusers it is a member of, itself or through another role: by any of what a
   * membership gives, administering it among them, it may make itself one of them.
   */
  readonly superusers: readonly string[];
  /**
   * The memberships that lead from it to one of those, its own first: a way there is closed by
   * taking back any one of it. Without its own in a workspace's role, which it administers since
   * it made it, and has to.
   */
  readonly ways: readonly Given[];
  /** The roles the server predefines that it is a member of, itself or through another. */
  readonly predefined: readonly string[];
}

export async function readControlServer(control: ControlDatabase): Promise<ControlServer> {
  const db = controlDrizzleOf(control);
  const { rows } = await db.execute<{
    version: number;
    database: string;
    user: string;
    superuser: boolean;
    createdb: boolean;
    createrole: boolean;
    replication: boolean;
    bypassrls: boolean;
  }>(
    sql`select current_setting('server_version_num')::int as version, current_database() as database, current_user as user, r.rolsuper as superuser, r.rolcreatedb as createdb, r.rolcreaterole as createrole, r.rolreplication as replication, r.rolbypassrls as bypassrls from pg_roles r where r.rolname = current_user`,
  );
  const [server] = rows;
  if (server === undefined) {
    throw new Error("the control database did not say who its role is");
  }
  if (server.version < MIN_SERVER_VERSION) {
    // Refused for its version, whoever its role is: what a membership gives is not kept apart
    // in its catalogue, and asking for it would fail before that could be said.
    return { ...server, superusers: [], ways: [], predefined: [] };
  }
  const { rows: held } = await db.execute<{
    superusers: string[];
    ways: Given[];
    predefined: string[];
  }>(
    sql`with recursive given as (select m.roleid, m.member, m.grantor from pg_auth_members m where m.admin_option or m.inherit_option or m.set_option), above(roleid) as (select g.roleid from given g join pg_roles r on r.oid = g.member where r.rolname = current_user union select g.roleid from given g join above on g.member = above.roleid), below(roleid) as (select r.oid from pg_roles r where r.rolsuper union select g.member from given g join below on g.roleid = below.roleid), held as (select r.rolname::text as name, r.rolsuper from above join pg_roles r on r.oid = above.roleid) select array(select name from held where rolsuper order by 1) as superusers, array(select name from held where name ~ '^pg_' order by 1) as predefined, (select coalesce(json_agg(json_build_object('role', r.rolname, 'member', m.rolname, 'by', pg_get_userbyid(g.grantor)) order by m.rolname <> current_user, m.rolname, r.rolname, g.grantor), '[]') from given g join pg_roles r on r.oid = g.roleid join pg_roles m on m.oid = g.member where g.roleid in (select roleid from below) and (m.rolname = current_user or g.member in (select roleid from above)) and not m.rolsuper and not (m.rolname = current_user and r.rolname ~ ${WORKSPACE_ROLE_NAME.source})) as ways`,
  );
  return { ...server, superusers: [], ways: [], predefined: [], ...held[0] };
}

/**
 * How many more connections the server takes from roles that are no superuser's, everything on it
 * counted. A reading and no reservation: what a making asks first, so that a workspace is not
 * begun at a server that has no room to serve it.
 */
export async function readFreeConnections(control: ControlDatabase): Promise<number> {
  const { rows } = await controlDrizzleOf(control).execute<{ free: number }>(
    sql`select (current_setting('max_connections')::int - current_setting('superuser_reserved_connections')::int - current_setting('reserved_connections')::int - coalesce(sum(numbackends), 0))::int as free from pg_stat_database`,
  );
  return Math.max(0, rows[0]?.free ?? 0);
}

/** A role as the catalogue has it. */
export interface RoleRights {
  readonly name: string;
  readonly superuser: boolean;
  readonly createdb: boolean;
  readonly createrole: boolean;
  readonly replication: boolean;
  readonly bypassrls: boolean;
  readonly canLogin: boolean;
  /** `-1` for no limit. */
  readonly connectionLimit: number;
  /**
   * The roles it is a member of, whatever the membership lets it do. A workspace's role is a
   * member of its plugins' and of no other: one it made itself, while it could, is among them,
   * since whoever makes a role administers it.
   */
  readonly memberOf: readonly string[];
  /**
   * Those it is a member of, itself or through another, that hold what no workspace's role may:
   * a superuser, a maker of databases, a replicator, one that passes row security, a role the
   * server predefines, the control database's own, or another workspace's, its plugins' among them.
   */
  readonly reaches: readonly string[];
  /**
   * The roles that act as it, by becoming it (`set role`) or by inheriting what it holds.
   * Without the superusers, whom no right holds, and without the role that asks.
   */
  readonly setBy: readonly string[];
  /** The others that administer it, and may so give themselves either with one statement. */
  readonly administeredBy: readonly string[];
  /** Every membership in it and of it, with who gave each. */
  readonly given: readonly Given[];
}

/** The roles named that are there, as the catalogue has them. */
export async function readRoles(
  control: ControlDatabase,
  names: readonly string[],
): Promise<Map<string, RoleRights>> {
  const { rows } = await controlDrizzleOf(control).execute<{
    name: string;
    superuser: boolean;
    createdb: boolean;
    createrole: boolean;
    replication: boolean;
    bypassrls: boolean;
    can_login: boolean;
    connection_limit: number;
    member_of: string[];
    reaches: string[];
    set_by: string[];
    administered_by: string[];
    given: Given[];
  }>(
    sql`select r.rolname as name, r.rolsuper as superuser, r.rolcreatedb as createdb, r.rolcreaterole as createrole, r.rolreplication as replication, r.rolbypassrls as bypassrls, r.rolcanlogin as can_login, r.rolconnlimit as connection_limit, array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.roleid where m.member = r.oid order by 1) as member_of, array(with recursive above(roleid) as (select m.roleid from pg_auth_members m where m.member = r.oid union select m.roleid from pg_auth_members m join above on m.member = above.roleid) select g.rolname::text from above join pg_roles g on g.oid = above.roleid where g.oid <> r.oid and (g.rolsuper or g.rolcreatedb or g.rolreplication or g.rolbypassrls or g.rolname = current_user or g.rolname ~ '^pg_' or (g.rolname ~ '^cw_[0-9a-f]{16}(_p_|$)' and not starts_with(g.rolname, r.rolname || '_p_'))) order by 1) as reaches, array(select distinct g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.member where m.roleid = r.oid and g.rolname <> current_user and not g.rolsuper and (m.set_option or m.inherit_option) order by 1) as set_by, array(select distinct g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.member where m.roleid = r.oid and g.rolname <> current_user and not g.rolsuper and m.admin_option order by 1) as administered_by, (select coalesce(json_agg(json_build_object('role', g.rolname, 'member', m.rolname, 'by', pg_get_userbyid(a.grantor)) order by g.rolname, m.rolname, a.grantor), '[]') from pg_auth_members a join pg_roles g on g.oid = a.roleid join pg_roles m on m.oid = a.member where r.oid in (a.roleid, a.member)) as given from pg_roles r where r.rolname = any(${namesOf(names)})`,
  );
  return new Map(
    rows.map((row) => [
      row.name,
      {
        name: row.name,
        superuser: row.superuser,
        createdb: row.createdb,
        createrole: row.createrole,
        replication: row.replication,
        bypassrls: row.bypassrls,
        canLogin: row.can_login,
        connectionLimit: row.connection_limit,
        memberOf: row.member_of,
        reaches: row.reaches,
        setBy: row.set_by,
        administeredBy: row.administered_by.filter((name) => !row.set_by.includes(name)),
        given: row.given,
      },
    ]),
  );
}

/** The roles there are of a workspace's plugins, as the catalogue has them, by name. */
export async function readPluginRoles(
  control: ControlDatabase,
  database: string,
): Promise<RoleRights[]> {
  const names = await readWorkspaceRoles(control, database);
  const roles = await readRoles(
    control,
    names.filter((name) => name !== database),
  );
  return [...roles.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What is held of a workspace's role for as long as something takes and no longer, by one
 * membership. The role that asks made it and administers it, and neither inherits what it holds
 * nor becomes it; a workspace's own role holds what its plugin's holds, and does not become it.
 */
export interface Lent {
  /** The workspace's own role, or one of its plugins'. */
  readonly role: string;
  /** The role that asks, or, of a plugin's role, its workspace's. */
  readonly member: string;
  readonly by: string;
  /** Whether the same membership lets it administer the role, which it goes on needing. */
  readonly admin: boolean;
  readonly inherit: boolean;
  readonly set: boolean;
}

/**
 * The memberships by which the role that asks holds what a workspace's role holds, or may become
 * it, and those by which one of the workspaces named may become its plugin's (`lendPluginRole`):
 * another deployment's at the same server is that one's to read and to take back. None stands for
 * longer than a statement of the console's or an operator's needs it: one that was cut off before
 * its end leaves one.
 */
export async function readLent(
  control: ControlDatabase,
  names: readonly string[],
): Promise<Lent[]> {
  const { rows } = await controlDrizzleOf(control).execute<{ [Key in keyof Lent]: Lent[Key] }>(
    sql`select r.rolname::text as role, m.rolname::text as member, pg_get_userbyid(a.grantor)::text as by, a.admin_option as admin, a.inherit_option as inherit, a.set_option as set from pg_auth_members a join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member where r.rolname ~ ${WORKSPACE_ROLE_NAME.source} and ((m.rolname = current_user and (a.inherit_option or a.set_option)) or (m.rolname = split_part(r.rolname, '_p_', 1) and m.rolname = any(${namesOf(names)}) and a.set_option)) order by 1, 2, 3`,
  );
  return rows;
}

/** A database as the catalogue has it. */
export interface DatabaseRights {
  readonly name: string;
  readonly owner: string;
  /** Whether anyone may connect at all: a database being made is closed to everyone until `PUBLIC` is. */
  readonly allowsConnections: boolean;
  readonly template: boolean;
  /** Whether every role of the server may connect, which is how a database is made: `PUBLIC` holds `CONNECT`. */
  readonly publicConnects: boolean;
  /**
   * Whether the role of the database's own name, a workspace's, may give away a right it holds
   * on it: with one held so, or as the owner, it could let in whom it likes.
   */
  readonly ownRoleGrants: boolean;
  /**
   * Whether a drop of it was cut short: the server lets nobody in and changes nothing of it any
   * more, and only drops it again.
   */
  readonly halfDropped: boolean;
}

/** Every database of the server, as the catalogue has it: any role reads their names, and what `PUBLIC` holds on each. */
export async function readDatabases(
  control: ControlDatabase,
): Promise<Map<string, DatabaseRights>> {
  const { rows } = await controlDrizzleOf(control).execute<{
    name: string;
    owner: string;
    allows_connections: boolean;
    template: boolean;
    public_connects: boolean;
    own_role_grants: boolean;
    half_dropped: boolean;
  }>(
    sql`select d.datname as name, pg_get_userbyid(d.datdba) as owner, d.datallowconn as allows_connections, d.datistemplate as template, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT') as public_connects, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a join pg_roles r on r.oid = a.grantee where r.rolname = d.datname and a.is_grantable) as own_role_grants, d.datconnlimit = -2 as half_dropped from pg_database d order by 1`,
  );
  return new Map(
    rows.map((row) => [
      row.name,
      {
        name: row.name,
        owner: row.owner,
        allowsConnections: row.allows_connections,
        template: row.template,
        publicConnects: row.public_connects,
        ownRoleGrants: row.own_role_grants,
        halfDropped: row.half_dropped,
      },
    ]),
  );
}

/** Who is let in at a database, as the database itself keeps it. */
export interface LetIn {
  readonly database: string;
  readonly owner: string;
  /**
   * Every role that may connect by something given to it, whoever it is: the roles `CONNECT`
   * was granted to, the owner, and every role that inherits what one of those holds. Without
   * the superusers, whom no right holds, and without `PUBLIC`, which `DatabaseRights` says.
   */
  readonly roles: readonly string[];
  /** Those among them that `CONNECT` was granted to, by name: what one statement takes back. */
  readonly granted: readonly string[];
}

/**
 * Who is let in at each of the databases named, read from the database's own list of rights and
 * from who inherits what a role on it holds, and never asked of the roles somebody thought of:
 * a role the registry does not name is let in as any other is. A database that is not there is
 * not in the answer.
 */
export async function readLetIn(
  control: ControlDatabase,
  databases: readonly string[],
): Promise<LetIn[]> {
  if (databases.length === 0) {
    return [];
  }
  const { rows } = await controlDrizzleOf(control).execute<{
    database: string;
    owner: string;
    roles: string[];
    granted: string[];
  }>(
    sql`with recursive named as (select d.oid, d.datname, d.datdba, coalesce(d.datacl, acldefault('d', d.datdba)) as acl from pg_database d where d.datname = any(${namesOf(databases)})), holds(db, role) as (select n.oid, a.grantee from named n cross join lateral aclexplode(n.acl) a where a.privilege_type = 'CONNECT' and a.grantee <> 0 union select n.oid, n.datdba from named n union select h.db, m.member from holds h join pg_auth_members m on m.roleid = h.role where m.inherit_option) select n.datname::text as database, pg_get_userbyid(n.datdba)::text as owner, array(select distinct r.rolname::text from holds h join pg_roles r on r.oid = h.role where h.db = n.oid and not r.rolsuper order by 1) as roles, array(select distinct r.rolname::text from aclexplode(n.acl) a join pg_roles r on r.oid = a.grantee where a.privilege_type = 'CONNECT' order by 1) as granted from named n order by 1`,
  );
  return rows;
}

/**
 * Takes `CONNECT` on the control database from `PUBLIC`, which only its owner can: a workspace's
 * role, as every role of the server, could otherwise open it. Whether it took is read from
 * `readDatabases`.
 */
export async function closeControlDatabase(control: ControlDatabase): Promise<void> {
  const db = controlDrizzleOf(control);
  const { database } = await readControlServer(control);
  await made("the control database could not be closed to every role", () =>
    db.execute(sql`revoke connect on database ${sql.identifier(database)} from public`),
  );
}

/**
 * Runs the statement that makes a role of a workspace's, or changes it. A server may be set to
 * give whoever makes a role what that role holds: not for this one, which the control database's
 * role is to administer and no more.
 */
export const roleStatement = (control: ControlDatabase, statement: SQL): Promise<void> =>
  controlDrizzleOf(control).transaction(async (tx) => {
    await tx.execute(sql`set local createrole_self_grant to ''`);
    await tx.execute(statement);
  });

/**
 * Makes a workspace's role, or brings the one there to its password, its limit and what it may
 * not: one that signs in, makes neither databases nor roles, and is held to `connections`
 * sessions at once. A role it could make would sign in under no limit of its own, and be one
 * grant away from another workspace's database (ADR-0364). `verifier` is what the server keeps
 * of the password, never the password: a server that logs its statements writes this one down
 * whole.
 */
export async function makeWorkspaceRole(
  control: ControlDatabase,
  role: { readonly name: string; readonly verifier: string; readonly connections: number },
): Promise<void> {
  if (!VERIFIER.test(role.verifier)) {
    throw new TypeError("not a password as the server keeps one");
  }
  if (!Number.isInteger(role.connections) || role.connections < 1) {
    throw new TypeError("not a number of connections");
  }
  const limit = sql.raw(String(role.connections));
  const password = sql.raw(`'${role.verifier}'`);
  const there = (await readRoles(control, [role.name])).has(role.name);
  // A role that is no superuser may not name the powers it does not hold on a role that is
  // there, even to take them away: it names the two it holds, and the rest is read back.
  await made(
    there ? "the workspace's role could not be changed" : "the workspace's role could not be made",
    () =>
      roleStatement(
        control,
        there
          ? sql`alter role ${named(role.name)} with login nocreatedb nocreaterole connection limit ${limit} password ${password}`
          : sql`create role ${named(role.name)} with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit ${limit} password ${password}`,
      ),
    role.verifier,
  );
}

/**
 * Makes a workspace's database, or brings the one there to what it must be: the control
 * database's role's own, holding nothing for `PUBLIC`, with the workspace's role let in and no
 * right of its to give away. A role that owned its database could let in whom it likes, and what
 * one workspace let in would be the others' to answer for (ADR-0364). One of the name that
 * another role owns is left as it is: `readDatabases` says so.
 *
 * It is copied from `template0`, which takes no connection, and never from `template1`, which
 * every role of the server may open: a session held there keeps a database from being copied
 * from it, and whatever a role left there would be in every database made after. It is made
 * closed to everyone and opened once `PUBLIC` holds nothing on it, which is read back and never
 * taken from the revoke, so that no role of the server ever finds it open: one that could not be
 * closed so takes no connection from anyone, and `readDatabases` says why. Its own role is let
 * in last, once the schema `public` is ready for it.
 *
 * `url` is the control database's role's own address at the workspace's database, and `ownUrl`
 * the workspace's role's, which is asked what it may do there where it was let in before; what is
 * opened there ends where the time of its process is `over`, as `control` does.
 */
export async function makeWorkspaceDatabase(
  control: ControlDatabase,
  name: string,
  at: { readonly url: string; readonly ownUrl: string } & Pick<DatabaseOptions, "ca" | "over">,
): Promise<void> {
  const db = controlDrizzleOf(control);
  const database = named(name);
  const { user } = await readControlServer(control);
  const there = (await readDatabases(control)).get(name);
  if (there === undefined) {
    await made("the workspace's database could not be made", () =>
      db.execute(sql`create database ${database} template template0 allow_connections false`),
    );
  } else if (there.owner !== user) {
    return;
  }
  const closed = await made("the workspace's database could not be closed to every role", () =>
    db.transaction(async (tx) => {
      // Everything `PUBLIC` holds on it, not `CONNECT` alone: a role let in later then holds
      // what it was given, and nothing by being a role of the server. What a role that may pass a
      // right on gave to every role is not taken back by this, and nothing says so.
      await tx.execute(sql`revoke all on database ${database} from public`);
      const { rows } = await tx.execute<{ held: boolean }>(
        sql`select exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0) as held from pg_database d where d.datname = ${name}`,
      );
      const none = rows[0]?.held === false;
      await tx.execute(
        sql`alter database ${database} allow_connections ${sql.raw(none ? "true" : "false")}`,
      );
      return none;
    }),
  );
  if (!closed) {
    return;
  }
  // One whose role was let in has its schema too, unless the database was another role's before
  // and was handed over since: so the role is asked, and no session is opened there where it has.
  const [letIn] = await readLetIn(control, [name]);
  if (letIn?.roles.includes(name) !== true || !(await hasItsSchema(at))) {
    await openPublicSchema(name, at);
  }
  await made("the workspace's role could not be let into its database", () =>
    db.transaction(async (tx) => {
      // Taken whole and given again: a right it could give away, and whatever it gave, goes.
      await tx.execute(sql`revoke all on database ${database} from ${database} cascade`);
      await tx.execute(
        sql`grant connect, create, temporary on database ${database} to ${database}`,
      );
    }),
  );
}

/**
 * Whether the role signed in to a workspace's database may make its tables there, in the schema
 * `public`: asked as that role, so that nobody else opens its database to know.
 */
export async function mayUsePublicSchema(database: Database): Promise<boolean> {
  const { rows } = await drizzleOf(database).execute<{ may: boolean }>(
    sql`select coalesce(pg_catalog.has_schema_privilege(pg_catalog.to_regnamespace('public'), 'usage') and pg_catalog.has_schema_privilege(pg_catalog.to_regnamespace('public'), 'create'), false) as may`,
  );
  return rows[0]?.may === true;
}

async function hasItsSchema(
  at: { readonly ownUrl: string } & Pick<DatabaseOptions, "ca" | "over">,
): Promise<boolean> {
  const database = createDatabase({
    connectionString: at.ownUrl,
    ca: at.ca,
    maxConnections: 1,
    applicationName: "console-admin",
    over: at.over,
  });
  try {
    return await made("the workspace's role could not be asked for its schema", () =>
      mayUsePublicSchema(database),
    );
  } finally {
    await database.close();
  }
}

/**
 * Lets a workspace's role make its tables in the schema `public` of its database, and takes from
 * `PUBLIC` what every database is made with, that any role let in may use that schema: a role of
 * the workspace's plugins could name a table there, and so lock it (ADR-0133). Only the
 * database's owner can do either: the one session the control database's role ever opens in a workspace's
 * database. What a workspace's role leaves in its database is the workspace's, and a session of
 * a stronger role there could be made to run it, so this one is opened before that role was let
 * in, over a copy of `template0` where nothing of anybody's is, and looks names up in the
 * catalogue alone. Nothing later opens another: whatever is done in a workspace's database is
 * done as the workspace's own role. A making that goes on opens one after that only where the
 * role was let in and may not use its schema: nobody was served from that database yet, and what
 * is in it a making left there.
 */
async function openPublicSchema(
  name: string,
  at: { readonly url: string } & Pick<DatabaseOptions, "ca" | "over">,
): Promise<void> {
  const role = `"${named(name).value}"`;
  await made("the workspace's role could not be given its schema", async () => {
    const session = await openClient({
      connectionString: at.url,
      ca: at.ca,
      applicationName: "console-admin",
      statementMs: 15_000,
      over: at.over,
    });
    try {
      await session.query("set search_path to pg_catalog");
      await session.query("revoke all on schema public from public");
      await session.query(`grant usage, create on schema public to ${role}`);
      const { rows } = await session.query<{ held: boolean; open: boolean }>(
        "select pg_catalog.has_schema_privilege($1, 'public', 'usage') and pg_catalog.has_schema_privilege($1, 'public', 'create') as held, pg_catalog.has_schema_privilege('public', 'public', 'usage') as open",
        [name],
      );
      if (rows[0]?.held !== true || rows[0].open) {
        throw new Error("the rights on the schema public did not take");
      }
    } finally {
      await session.end().catch(() => {});
    }
  });
}

/** The roles there are of the workspace of a name, those made for a part of it first and its own last. */
export async function readWorkspaceRoles(
  control: ControlDatabase,
  name: string,
): Promise<string[]> {
  named(name);
  const { rows } = await controlDrizzleOf(control).execute<{ name: string }>(
    sql`select rolname::text as name from pg_roles where rolname = ${name} or rolname ~ ${pluginRolePattern(name)} order by rolname = ${name}, 1`,
  );
  return rows.map((row) => row.name);
}

/**
 * Whether a role at the server carries the name already, or is called after it: one that stayed
 * of a workspace that is gone among them (`dropWorkspaceRoles`), whose name no other is given.
 */
export async function isWorkspaceNameTaken(
  control: ControlDatabase,
  name: string,
): Promise<boolean> {
  named(name);
  const { rows } = await controlDrizzleOf(control).execute<{ taken: boolean }>(
    sql`select exists (select 1 from pg_roles where left(rolname::text, 19) = ${name}) as taken`,
  );
  return rows[0]?.taken !== false;
}

/**
 * The control database's role takes what the workspace's roles hold: only so may it end their
 * sessions, whoever owns the database, and drop a database that is the workspace's role's own.
 * It goes with the roles, which are dropped after the database.
 */
async function holdWorkspaceRoles(
  control: ControlDatabase,
  roles: readonly string[],
): Promise<void> {
  for (const role of roles) {
    await made("the control database's role could not act for the workspace's", () =>
      controlDrizzleOf(control).execute(
        sql`grant ${roleNamed(role)} to current_user with set true, inherit true`,
      ),
    );
  }
}

/**
 * The database of a workspace's name, where it is there. One that is neither the control
 * database's role's nor the workspace's own is nobody's the console made, and is left as it is.
 */
async function ownDatabase(
  control: ControlDatabase,
  name: string,
): Promise<DatabaseRights | undefined> {
  const there = (await readDatabases(control)).get(name);
  const { user } = await readControlServer(control);
  if (there !== undefined && there.owner !== name && there.owner !== user) {
    throw new ClusterRefusal("the workspace's database is another role's", undefined, undefined);
  }
  return there;
}

/** How long the sessions of a role that is shut may take to end, once the server was told. */
const SESSIONS_END_MS = 5_000;

/**
 * Ends every session of a role, in whatever database of the server it stands: one that is left
 * holds what it had, the lock on another workspace's database among it.
 * The control database's role lends itself what the role holds, which it takes to end them and
 * which the shutting takes back. One that was signing in is looked for again, and one that does
 * not end in time is left to the drop of the role, which then says so.
 */
async function endSessionsOf(control: ControlDatabase, name: string): Promise<void> {
  const db = controlDrizzleOf(control);
  const deadline = Date.now() + SESSIONS_END_MS;
  await db.execute(sql`grant ${roleNamed(name)} to current_user with inherit true`);
  for (;;) {
    const { rows } = await db.execute(
      sql`select pg_terminate_backend(a.pid) from pg_stat_activity a join pg_roles r on r.oid = a.usesysid where r.rolname = ${name}`,
    );
    if (rows.length === 0 || Date.now() > deadline) {
      return;
    }
    await after(50);
  }
}

/**
 * What ends a transaction prepared to be ended later. No session has it, and its name is a word
 * of whoever prepared it, which is asked for and not said.
 */
export const ENDS_PREPARED =
  "rollback prepared '<gid>', connected to the database it was prepared in: select gid, owner, database from pg_prepared_xacts says both";

/** Who keeps a role from being shut: its own sessions, a transaction it prepared, or somebody else. */
export const holdingRole = (
  sessions: readonly { readonly pid: number; readonly database: string | null }[],
  prepared: boolean,
): string =>
  sessions.length > 0
    ? `its own sessions come back as often as they are ended, by process and database: ${sessions
        .map(
          ({ pid, database }) =>
            `${pid} in ${database === null ? "no database" : `"${plainly(database)}"`}`,
        )
        .join(", ")}`
    : prepared
      ? `a transaction it prepared to be ended later holds it; mend it, as a superuser, with: ${ENDS_PREPARED}`
      : "somebody at the server holds it by a change of it that has not ended";

/** How often the sessions of a role are ended that keep it from being shut, before it is said who comes back. */
const SHUT_ROUNDS = 3;

/**
 * Has a role sign in no more, and ends what sessions it has. Every role may change its own
 * password, and one that does in a transaction it leaves open keeps everybody else from changing
 * the role: its sessions end first, and once more for whoever signed in before the role was shut.
 * Where one came back and holds it again the shutting waits in vain, and both are done anew. In
 * the end it is said who holds it, which nothing else says: it is held at no database's door.
 */
async function signInNoMore(control: ControlDatabase, name: string): Promise<void> {
  const db = controlDrizzleOf(control);
  const role = roleNamed(name);
  for (let round = 1; ; round += 1) {
    await endSessionsOf(control, name);
    try {
      await db.execute(sql`alter role ${role} with nologin connection limit 0 password null`);
      break;
    } catch (error) {
      const { rows } = await db.execute<{ pid: number; database: string | null }>(
        sql`select a.pid, a.datname::text as database from pg_stat_activity a join pg_roles r on r.oid = a.usesysid where r.rolname = ${name} order by 1`,
      );
      const waited = refusedWith(refusalFrom("", error), "55P03");
      if (waited && rows.length > 0 && round < SHUT_ROUNDS) {
        continue;
      }
      // What it lent itself to end them does not stay lent.
      await db.execute(sql`revoke ${role} from current_user`).catch(() => {});
      const { rows: prepared } = await db.execute(
        sql`select 1 from pg_prepared_xacts where owner = ${name} limit 1`,
      );
      throw refusalFrom(
        `the workspace's role could not be shut${waited ? ` (${holdingRole(rows, prepared.length > 0)})` : ""}`,
        error,
      );
    }
  }
  await endSessionsOf(control, name);
}

/**
 * Shuts a workspace's role for good: it signs in no more, has no password, and no session
 * anywhere at the server, holds nothing on a database but its own, which goes, and nobody the
 * control database's role lent it to acts as it, that one itself among them. Nothing of the
 * workspace then rests on whether it can be dropped. Safe to run again.
 */
async function shutWorkspaceRole(control: ControlDatabase, name: string): Promise<void> {
  const db = controlDrizzleOf(control);
  const role = roleNamed(name);
  await made("the workspace's role could not be shut", async () => {
    await signInNoMore(control, name);
    const { rows: members } = await db.execute<{ member: string }>(
      sql`select distinct r.rolname::text as member from pg_auth_members m join pg_roles r on r.oid = m.member where m.roleid = (select oid from pg_roles where rolname = ${name}) and m.grantor = (select oid from pg_roles where rolname = current_user)`,
    );
    for (const { member } of members) {
      await db.execute(sql`revoke ${role} from ${sql.identifier(member)} cascade`);
    }
    // At another owner's database a revoke would change nothing, and only warn of it.
    const { rows: databases } = await db.execute<{ database: string }>(
      sql`select d.datname::text as database from pg_database d where d.datdba = (select oid from pg_roles where rolname = current_user) and d.datconnlimit <> -2 and d.datname <> left(${name}::text, 19) and exists (select 1 from aclexplode(d.datacl) a where a.grantee = (select oid from pg_roles where rolname = ${name}))`,
    );
    for (const { database } of databases) {
      await db.execute(
        sql`revoke all on database ${sql.identifier(database)} from ${role} cascade`,
      );
    }
  });
}

/**
 * Shuts a workspace out of the server before it is taken away: none of its roles signs in from
 * here on or has a session left, and its database takes no connection. Safe to run again, and
 * where some of it is gone already.
 */
export async function shutWorkspaceDatabase(control: ControlDatabase, name: string): Promise<void> {
  const db = controlDrizzleOf(control);
  const roles = await readWorkspaceRoles(control, name);
  for (const role of roles) {
    await shutWorkspaceRole(control, role);
  }
  const database = await ownDatabase(control, name);
  // One whose drop was cut short is shut for good, and the server refuses to change it.
  if (database !== undefined && !database.halfDropped) {
    await holdWorkspaceRoles(control, roles);
    await made("the workspace's database could not be shut", () =>
      db.execute(sql`alter database ${named(name)} allow_connections false`),
    );
  }
}

/** How long somebody in a database that is dropped may take to leave it, whom the drop may not end. */
const OTHERS_LEAVE_MS = 5_000;

const refusedWith = (error: unknown, sqlState: string): boolean =>
  error instanceof ClusterRefusal && error.sqlState === sqlState;

/**
 * Drops a workspace's database, ending every session that is open in it. A forced drop is
 * refused whole where one of them is not the control database's role's to end, and to the server
 * its own worker that clears dead rows there is one of those: it comes when it likes, and first
 * where a lock on the database kept it waiting. A plain drop ends such a worker by itself and
 * gives everybody else five seconds to leave, so that one follows. Where a session stays that is
 * not this role's to end, a superuser's, it throws the forced one's `42501`. Safe to run again
 * after one that was cut short.
 */
export async function dropWorkspaceDatabase(control: ControlDatabase, name: string): Promise<void> {
  if ((await ownDatabase(control, name)) === undefined) {
    return;
  }
  await holdWorkspaceRoles(control, await readWorkspaceRoles(control, name));
  const drop = (how: SQL): Promise<unknown> =>
    made("the workspace's database could not be dropped", () =>
      controlDrizzleOf(control).execute(sql`drop database ${named(name)}${how}`),
    );
  const deadline = Date.now() + OTHERS_LEAVE_MS;
  for (;;) {
    try {
      await drop(sql` with (force)`);
      return;
    } catch (error) {
      if (!refusedWith(error, "42501") || Date.now() > deadline) {
        throw error;
      }
    }
    try {
      await drop(sql``);
      return;
    } catch (error) {
      if (!refusedWith(error, "55006")) {
        throw error;
      }
    }
  }
}

/** A role that stays at the server when its workspace is gone, and what names it there. */
export interface HeldRole {
  readonly name: string;
  /** The databases where something names it, and how much in each. */
  readonly databases: readonly { readonly name: string; readonly things: number }[];
  /** What names it at the server itself, as the server calls it: a database of another owner. */
  readonly shared: readonly string[];
}

/** What came of dropping some roles: how many went, and those that something still names. */
export interface RolesDropped {
  readonly dropped: number;
  readonly held: readonly HeldRole[];
}

/**
 * What the server refuses a drop with while something names the role: a right on a table, given
 * by whoever owns that table and in whatever database, or a transaction that gives one and has
 * not ended. Every role of the server may name any other so, another workspace's among them.
 */
const NAMED_STILL: readonly (string | undefined)[] = ["2BP01", "55P03"];

async function dropRoles(
  control: ControlDatabase,
  roles: readonly string[],
): Promise<RolesDropped> {
  const held: string[] = [];
  for (const role of roles) {
    await shutWorkspaceRole(control, role);
    try {
      await made("the workspace's role could not be dropped", () =>
        controlDrizzleOf(control).execute(sql`drop role ${roleNamed(role)}`),
      );
    } catch (error) {
      if (!(error instanceof ClusterRefusal && NAMED_STILL.includes(error.sqlState))) {
        throw error;
      }
      held.push(role);
    }
  }
  return { dropped: roles.length - held.length, held: await readHolders(control, held) };
}

/**
 * Drops every role of a workspace, once its database is gone. One that something at the server
 * still names cannot be: it stays, shut for good, and is answered with what names it, since that
 * is another's to end and may never be. `dropLeftRoles` tries it again.
 */
export const dropWorkspaceRoles = async (
  control: ControlDatabase,
  name: string,
): Promise<RolesDropped> => dropRoles(control, await readWorkspaceRoles(control, name));

/** What names each of the roles, as the server keeps it for every database it has. */
async function readHolders(
  control: ControlDatabase,
  roles: readonly string[],
): Promise<HeldRole[]> {
  if (roles.length === 0) {
    return [];
  }
  const { rows } = await controlDrizzleOf(control).execute<{
    role: string;
    database: string | null;
    shared: string | null;
    things: number;
  }>(
    sql`select r.rolname::text as role, d.datname::text as database, case when s.dbid = 0 then pg_describe_object(s.classid, s.objid, s.objsubid) end as shared, count(*)::int as things from pg_roles r left join pg_shdepend s on s.refclassid = 'pg_authid'::regclass and s.refobjid = r.oid left join pg_database d on d.oid = s.dbid where r.rolname = any(${namesOf(roles)}) group by 1, 2, 3 order by 1, 2, 3`,
  );
  return roles.map((name) => {
    const of = rows.filter((row) => row.role === name);
    return {
      name,
      databases: of.flatMap(({ database, things }) =>
        database === null ? [] : [{ name: database, things }],
      ),
      shared: of.flatMap(({ shared }) => (shared === null ? [] : [shared])),
    };
  });
}

/** The roles, by the names of their workspaces' databases, that stayed of workspaces that are gone: shut, with no database, and none that `kept` names. */
async function leftRoles(control: ControlDatabase, kept: readonly string[]): Promise<string[]> {
  const { rows } = await controlDrizzleOf(control).execute<{ name: string; database: string }>(
    sql`select r.rolname::text as name, left(r.rolname::text, 19) as database from pg_roles r where r.rolname ~ ${WORKSPACE_ROLE_NAME.source} and not r.rolcanlogin and r.rolconnlimit = 0 and pg_has_role(r.oid, 'MEMBER WITH ADMIN OPTION') and not exists (select 1 from pg_database d where d.datname = left(r.rolname::text, 19)) order by 1`,
  );
  const known = new Set(kept);
  return rows.filter((row) => !known.has(row.database)).map((row) => row.name);
}

/**
 * The roles that stayed at the server of workspaces that are gone, and what names each still;
 * `kept` are the names of the workspaces there are, one being taken away among them. Those of
 * another deployment at the same server, which this one's role does not administer, are its own.
 */
export const readLeftRoles = async (
  control: ControlDatabase,
  kept: readonly string[],
): Promise<HeldRole[]> => readHolders(control, await leftRoles(control, kept));

/** Tries again to drop every role that stayed of a workspace that is gone (`readLeftRoles`). */
export const dropLeftRoles = async (
  control: ControlDatabase,
  kept: readonly string[],
): Promise<RolesDropped> => dropRoles(control, await leftRoles(control, kept));
