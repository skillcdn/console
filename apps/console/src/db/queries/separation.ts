import { sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";

// What a workspace's own session reads of itself at the server it shares with the others of a
// deployment (ADR-0364): who it is signed in as, what that role holds, and where else it could
// go. Read from the catalogue, which every role reads, by the process about to serve the
// workspace: it needs no other database to answer, and it says what the session that will run
// every query of the workspace may reach, whatever a grant was meant to do.

/** What a session is, and what else at its server it reaches. */
export interface SessionReach {
  /** The role it is signed in as, and the database it is in. */
  readonly role: string;
  readonly database: string;
  readonly superuser: boolean;
  readonly createdb: boolean;
  readonly createrole: boolean;
  readonly replication: boolean;
  readonly bypassrls: boolean;
  /** Who owns the database, and lets in whom it likes. */
  readonly owner: string;
  /** Whether the role may give away a right it holds on the database. */
  readonly ownRoleGrants: boolean;
  /** Whether every role of the server may connect to the database: `PUBLIC` holds `CONNECT`. */
  readonly publicConnects: boolean;
  /** The other roles the database's own grants let connect to it, its plugins' roles left out. */
  readonly grantees: readonly string[];
  /** Whether the role may connect to the control database, by whatever gives it. */
  readonly reachesControl: boolean;
  /**
   * The databases among those asked of that let this role in by their own rights: open to every
   * role, or to this one by its name. No fault of this session's, which could do nothing about
   * it: each is a workspace's that is not held apart itself.
   */
  readonly letInAt: readonly string[];
  /**
   * The roles it is a member of, itself or through another, that hold what no workspace's role
   * may: a superuser, a maker of databases or of roles, a replicator, one that passes row
   * security, a role the server predefines, the control database's own, or another workspace's,
   * its plugins' among them. Its own plugins' are none of these, which it holds and may not become.
   */
  readonly reaches: readonly string[];
  /**
   * The roles that may become it (`set role`), hold what it holds (`inherit`) or may give
   * themselves either (`admin`): each is let into its database, and reads it as it does. Without
   * the superusers, whom no right holds, and the control database's role, which made it.
   */
  readonly setBy: readonly string[];
}

/**
 * Reads what the session of `database` reaches. `control` names the control database and its
 * role; `like` is the pattern any workspace's roles are named by, a plugin's among them, and
 * `own` the one the roles of this workspace's plugins are, as PostgreSQL reads one. `others`
 * are the databases of the deployment's workspaces, its own among them or not: one that lets
 * this role in is answered apart, for its own workspace to be refused for. One that takes no
 * connection from anyone lets nobody in, whatever its rights say, as one being made does for a
 * moment.
 */
export async function readSessionReach(
  database: Database,
  control: {
    readonly database: string;
    readonly role: string;
    readonly like: string;
    readonly own: string;
  },
  others: readonly string[] = [],
): Promise<SessionReach> {
  // One value however many names: a deployment may hold thousands.
  const names = JSON.stringify(others);
  const { rows } = await drizzleOf(database).execute<{
    role: string;
    database: string;
    superuser: boolean;
    createdb: boolean;
    createrole: boolean;
    replication: boolean;
    bypassrls: boolean;
    owner: string;
    own_role_grants: boolean;
    public_connects: boolean;
    grantees: string[];
    reaches_control: boolean;
    let_in_at: string[];
    reaches: string[];
    set_by: string[];
  }>(
    sql`select r.rolname::text as role, d.datname::text as database, r.rolsuper as superuser, r.rolcreatedb as createdb, r.rolcreaterole as createrole, r.rolreplication as replication, r.rolbypassrls as bypassrls, pg_get_userbyid(d.datdba)::text as owner, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = r.oid and a.is_grantable) as own_role_grants, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT') as public_connects, array(select distinct g.rolname::text from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a join pg_catalog.pg_roles g on g.oid = a.grantee where a.privilege_type = 'CONNECT' and a.grantee <> d.datdba and a.grantee <> r.oid and g.rolname !~ ${control.own} order by 1) as grantees, exists (select 1 from pg_catalog.pg_database o where o.oid <> d.oid and o.datname = ${control.database} and has_database_privilege(r.oid, o.oid, 'CONNECT')) as reaches_control, array(select o.datname::text from pg_catalog.pg_database o where o.oid <> d.oid and o.datallowconn and o.datname in (select jsonb_array_elements_text(${names}::jsonb)) and exists (select 1 from aclexplode(coalesce(o.datacl, acldefault('d', o.datdba))) a where a.privilege_type = 'CONNECT' and (a.grantee = 0 or a.grantee = r.oid)) order by 1) as let_in_at, array(with recursive above(roleid) as (select m.roleid from pg_catalog.pg_auth_members m where m.member = r.oid union select m.roleid from pg_catalog.pg_auth_members m join above on m.member = above.roleid) select g.rolname::text from above join pg_catalog.pg_roles g on g.oid = above.roleid where g.oid <> r.oid and (g.rolsuper or g.rolcreatedb or g.rolcreaterole or g.rolreplication or g.rolbypassrls or g.rolname = ${control.role} or g.rolname ~ '^pg_' or (g.rolname ~ ${control.like} and g.rolname !~ ${control.own})) order by 1) as reaches, array(select distinct g.rolname::text from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid = m.member where m.roleid = r.oid and (m.set_option or m.inherit_option or m.admin_option) and not g.rolsuper and g.rolname <> ${control.role} order by 1) as set_by from pg_catalog.pg_roles r cross join pg_catalog.pg_database d where r.rolname = current_user and d.datname = current_database()`,
  );
  const [row] = rows;
  if (row === undefined) {
    throw new Error("the database did not say who its session is");
  }
  return {
    role: row.role,
    database: row.database,
    superuser: row.superuser,
    createdb: row.createdb,
    createrole: row.createrole,
    replication: row.replication,
    bypassrls: row.bypassrls,
    owner: row.owner,
    ownRoleGrants: row.own_role_grants,
    publicConnects: row.public_connects,
    grantees: row.grantees,
    reachesControl: row.reaches_control,
    letInAt: row.let_in_at,
    reaches: row.reaches,
    setBy: row.set_by,
  };
}
