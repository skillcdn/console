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
  /** Whether the role owns the database. */
  readonly owns: boolean;
  /** Whether every role of the server may connect to the database: `PUBLIC` holds `CONNECT`. */
  readonly publicConnects: boolean;
  /** The other roles the database's own grants let connect to it. */
  readonly grantees: readonly string[];
  /** The other databases among those asked of that the role may connect to, by whatever gives it. */
  readonly connects: readonly string[];
  /**
   * The roles it is a member of, itself or through another, that hold what no workspace's role
   * may: a superuser, a maker of databases or of roles, a replicator, one that passes row
   * security, a role the server predefines, or one of those asked of.
   */
  readonly reaches: readonly string[];
  /**
   * The roles that may become it (`set role`) or hold what it holds (`inherit`): either is let
   * into its database, and reads it as its owner does.
   */
  readonly setBy: readonly string[];
}

/**
 * Reads what the session of `database` reaches. `others` names what it must not: databases by
 * their names, one role by its name, and every role whose name matches `like`, a pattern as
 * PostgreSQL reads one. The session's own database and role are never among them.
 */
export async function readSessionReach(
  database: Database,
  others: {
    readonly databases: readonly string[];
    readonly role: string;
    readonly like: string;
  },
): Promise<SessionReach> {
  // One value however many names: a deployment may hold thousands.
  const databases = JSON.stringify(others.databases);
  const { rows } = await drizzleOf(database).execute<{
    role: string;
    database: string;
    superuser: boolean;
    createdb: boolean;
    createrole: boolean;
    replication: boolean;
    bypassrls: boolean;
    owns: boolean;
    public_connects: boolean;
    grantees: string[];
    connects: string[];
    reaches: string[];
    set_by: string[];
  }>(
    sql`select r.rolname::text as role, d.datname::text as database, r.rolsuper as superuser, r.rolcreatedb as createdb, r.rolcreaterole as createrole, r.rolreplication as replication, r.rolbypassrls as bypassrls, d.datdba = r.oid as owns, exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT') as public_connects, array(select distinct g.rolname::text from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a join pg_catalog.pg_roles g on g.oid = a.grantee where a.privilege_type = 'CONNECT' and a.grantee <> d.datdba and a.grantee <> r.oid order by 1) as grantees, array(select o.datname::text from pg_catalog.pg_database o where o.oid <> d.oid and o.datname in (select jsonb_array_elements_text(${databases}::jsonb)) and has_database_privilege(r.oid, o.oid, 'CONNECT') order by 1) as connects, array(with recursive above(roleid) as (select m.roleid from pg_catalog.pg_auth_members m where m.member = r.oid union select m.roleid from pg_catalog.pg_auth_members m join above on m.member = above.roleid) select g.rolname::text from above join pg_catalog.pg_roles g on g.oid = above.roleid where g.oid <> r.oid and (g.rolsuper or g.rolcreatedb or g.rolcreaterole or g.rolreplication or g.rolbypassrls or g.rolname = ${others.role} or g.rolname ~ '^pg_' or g.rolname ~ ${others.like}) order by 1) as reaches, array(select distinct g.rolname::text from pg_catalog.pg_auth_members m join pg_catalog.pg_roles g on g.oid = m.member where m.roleid = r.oid and (m.set_option or m.inherit_option) order by 1) as set_by from pg_catalog.pg_roles r cross join pg_catalog.pg_database d where r.rolname = current_user and d.datname = current_database()`,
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
    owns: row.owns,
    publicConnects: row.public_connects,
    grantees: row.grantees,
    connects: row.connects,
    reaches: row.reaches,
    setBy: row.set_by,
  };
}
