import { sql } from "drizzle-orm";
import type { Client } from "pg";
import { answeredWithin, sslOf } from "../client.js";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";
import { made, WORKSPACE_DATABASE_NAME } from "./cluster.js";

// The taking over of a single console's database at the server (ADR-0370): everything in it
// becomes the workspace's role's, the database itself the control database's role's, and nothing
// of what anybody was granted there is left. What is done inside the database is done by the
// session of whoever owned it, which the operator hands over for that one run: the control
// database's role opens none there, since what was left in it, a function, an operator, could be
// made to run with that role's rights. That one session looks names up in the catalogue alone,
// and so do the statements it writes for itself, which name what they touch in full. A statement
// that changes an owner or a right takes no parameters: the names in one are the catalogue's,
// written by the server's own quoting, or the driver's, and never anything a person typed.

/** How long one statement in the database may take, and how long one waits for a lock there. */
const STATEMENT_MS = 60_000;
const LOCK_MS = 10_000;
/** How long the server may take to let that session in: an operator waits for it, and no request does. */
const CONNECT_MS = 15_000;

/** The database a server keeps for whoever has none to name: nobody's console is taken out of it. */
const MAINTENANCE_DATABASE = "postgres";

/** What is read of the database an address names, before anything of it is changed. */
export interface FormerDatabase {
  readonly name: string;
  readonly owner: string;
  /** The role the address signs in as, and what it may do. */
  readonly user: string;
  readonly superuser: boolean;
  /** Whether that role holds what the database's owner holds. */
  readonly owns: boolean;
  /** Whether it is one the server keeps for itself, a template or the maintenance database. */
  readonly servers: boolean;
  /** How many other sessions are open in it: a console still running, or somebody's hand. */
  readonly sessions: number;
  /** Whether it holds a board and the record of its migrations. */
  readonly board: boolean;
  /** What is in it that no console and no plugin puts there, and that would not be taken over: a kind and a name each. */
  readonly foreign: readonly string[];
  /** The roles that own something in it and that the address's role does not hold. */
  readonly withheld: readonly string[];
  /** The roles beside its owner that own something in it: a plugin's, as a rule. */
  readonly others: readonly string[];
}

/** The one session in the database that is taken over, as the role its address names. */
export interface FormerSession {
  /** What this session calls itself, for the control database's role to find it at its own server. */
  readonly tag: string;
  read(): Promise<FormerDatabase>;
  /** When the last migration applied to the board there was made; nothing where none was. */
  migratedTo(): Promise<number | undefined>;
  /**
   * Makes everything in the database the role's, and takes what anybody else was granted on any
   * of it, in one transaction: all of it or nothing. Answers what is not so after it; empty where
   * all of it is.
   */
  handOver(role: string): Promise<readonly string[]>;
  /** Makes the control database's role the owner of the database: by a superuser, or by a role that administers that one. */
  giveDatabase(database: string, to: string, by: "superuser" | "administrator"): Promise<void>;
  end(): Promise<void>;
}

/**
 * Everything in the database that has an owner, made in it and not with the server: its kind as a
 * statement names one, its name in full as a statement writes it, and what it was granted. A
 * sequence that is a column's goes with its table, and cannot be handed over by itself.
 */
const OBJECTS = `
  select 1 as step, 'schema' as kind, pg_catalog.format('%I', n.nspname) as name, n.nspowner as owner, n.nspacl as acl, true as alone
    from pg_catalog.pg_namespace n
   where n.nspname = 'public' or (n.oid >= 16384 and n.nspname !~ '^pg_')
  union all
  select 2, case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end,
         pg_catalog.format('%I.%I', n.nspname, c.relname), c.relowner, c.relacl,
         not exists (select 1 from pg_catalog.pg_depend d
                      where d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.objid = c.oid
                        and d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass and d.refobjsubid > 0 and d.deptype in ('a', 'i'))
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where c.oid >= 16384 and c.relkind in ('r', 'p', 'v', 'm', 'S') and n.nspname !~ '^pg_'
  union all
  select 3, 'routine', p.oid::pg_catalog.regprocedure::pg_catalog.text, p.proowner, p.proacl, true
    from pg_catalog.pg_proc p
   where p.oid >= 16384
  union all
  select 4, case t.typtype when 'd' then 'domain' else 'type' end,
         pg_catalog.format('%I.%I', n.nspname, t.typname), t.typowner, t.typacl, true
    from pg_catalog.pg_type t join pg_catalog.pg_namespace n on n.oid = t.typnamespace
         left join pg_catalog.pg_class r on r.oid = t.typrelid
   where t.oid >= 16384 and n.nspname !~ '^pg_' and t.typtype <> 'm' and (t.typrelid = 0 or r.relkind = 'c')
     and not exists (select 1 from pg_catalog.pg_type e where e.typarray = t.oid)
  union all
  select 5, 'large object', l.oid::pg_catalog.text, l.lomowner, l.lomacl, true
    from pg_catalog.pg_largeobject_metadata l`;

/** What was granted on a column alone, which the table's own list of rights does not say. */
const COLUMNS = `
  select 'table' as kind, pg_catalog.format('%I.%I', n.nspname, c.relname) as name, a.attacl as acl
    from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where a.attacl is not null and c.oid >= 16384 and n.nspname !~ '^pg_'`;

/** Every grant on any of it to another than `$1`, once a kind, a name and a role; no role's name for `PUBLIC`. */
const GRANTS = `
  select distinct g.kind, g.name, r.rolname::pg_catalog.text as grantee
    from (select o.kind, o.name, o.acl from (${OBJECTS}) o union all select k.kind, k.name, k.acl from (${COLUMNS}) k) g
         cross join lateral pg_catalog.aclexplode(g.acl) x
         left join pg_catalog.pg_roles r on r.oid = x.grantee
   where x.grantee = 0 or r.rolname is distinct from $1`;

/** Every right a role gives beforehand on what it will make there, to another than itself. */
const DEFAULTS = `
  select distinct pg_catalog.pg_get_userbyid(d.defaclrole)::pg_catalog.text as role, n.nspname::pg_catalog.text as schema,
         case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'routines' when 'T' then 'types' when 'n' then 'schemas' else 'large objects' end as kind,
         r.rolname::pg_catalog.text as grantee
    from pg_catalog.pg_default_acl d
         left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
         cross join lateral pg_catalog.aclexplode(d.defaclacl) x
         left join pg_catalog.pg_roles r on r.oid = x.grantee
   where x.grantee <> d.defaclrole
     -- What PUBLIC holds on a routine and a type unless told otherwise is no right anybody gave.
     and not (x.grantee = 0 and d.defaclnamespace = 0 and d.defaclobjtype in ('f', 'T'))`;

/**
 * What no console and no plugin leaves in its database, and what is not taken over: it would stay
 * another role's, run on its own, or reach out of the database. A view, a rule, row security and
 * a routine are a plugin's to have in its own schema. Beside the console's tables they would
 * stand between the console and what it reads, or be found by a statement in place of the
 * catalogue's own; and a console's table that calls a routine (an index over what one answers, a
 * default, a trigger) has it run by whoever only reads the table, the operator's superuser here.
 * The console has one routine of its own, and no table of its calls it.
 */
const FOREIGN = `
  select 'extension' as kind, e.extname::pg_catalog.text as name from pg_catalog.pg_extension e where e.extname <> 'plpgsql'
  union all select 'event trigger', e.evtname::pg_catalog.text from pg_catalog.pg_event_trigger e
  union all select 'foreign data wrapper', f.fdwname::pg_catalog.text from pg_catalog.pg_foreign_data_wrapper f
  union all select 'foreign server', f.srvname::pg_catalog.text from pg_catalog.pg_foreign_server f
  union all select 'foreign table', c.relname::pg_catalog.text from pg_catalog.pg_class c where c.relkind = 'f'
  union all select 'publication', p.pubname::pg_catalog.text from pg_catalog.pg_publication p
  union all select 'subscription', s.subname::pg_catalog.text from pg_catalog.pg_subscription s join pg_catalog.pg_database d on d.oid = s.subdbid where d.datname = pg_catalog.current_database()
  union all select 'language', l.lanname::pg_catalog.text from pg_catalog.pg_language l where l.oid >= 16384
  union all select 'operator', o.oprname::pg_catalog.text from pg_catalog.pg_operator o where o.oid >= 16384
  union all select 'operator class', o.opcname::pg_catalog.text from pg_catalog.pg_opclass o where o.oid >= 16384
  union all select 'operator family', o.opfname::pg_catalog.text from pg_catalog.pg_opfamily o where o.oid >= 16384
  union all select 'cast', pg_catalog.format('%s to %s', c.castsource::pg_catalog.regtype, c.casttarget::pg_catalog.regtype) from pg_catalog.pg_cast c where c.oid >= 16384
  union all select 'transform', t.trftype::pg_catalog.regtype::pg_catalog.text from pg_catalog.pg_transform t where t.oid >= 16384
  union all select 'access method', a.amname::pg_catalog.text from pg_catalog.pg_am a where a.oid >= 16384
  union all select 'collation', c.collname::pg_catalog.text from pg_catalog.pg_collation c where c.oid >= 16384
  union all select 'conversion', c.conname::pg_catalog.text from pg_catalog.pg_conversion c where c.oid >= 16384
  union all select 'statistics object', s.stxname::pg_catalog.text from pg_catalog.pg_statistic_ext s
  union all select 'text search configuration', t.cfgname::pg_catalog.text from pg_catalog.pg_ts_config t where t.oid >= 16384
  union all select 'text search dictionary', t.dictname::pg_catalog.text from pg_catalog.pg_ts_dict t where t.oid >= 16384
  union all select 'text search parser', t.prsname::pg_catalog.text from pg_catalog.pg_ts_parser t where t.oid >= 16384
  union all select 'text search template', t.tmplname::pg_catalog.text from pg_catalog.pg_ts_template t where t.oid >= 16384
  union all select 'view', c.relname::pg_catalog.text from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
             where c.oid >= 16384 and c.relkind in ('v', 'm') and n.nspname !~ '^(pg|plugin)_'
  union all select 'rule', r.rulename::pg_catalog.text from pg_catalog.pg_rewrite r join pg_catalog.pg_class c on c.oid = r.ev_class join pg_catalog.pg_namespace n on n.oid = c.relnamespace
             where r.oid >= 16384 and r.rulename <> '_RETURN' and n.nspname !~ '^(pg|plugin)_'
  union all select 'row security on the table', c.relname::pg_catalog.text from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
             where c.oid >= 16384 and c.relrowsecurity and n.nspname !~ '^(pg|plugin)_'
  union all select 'routine', p.proname::pg_catalog.text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
             where p.oid >= 16384 and n.nspname !~ '^(pg|plugin)_' and p.oid::pg_catalog.regprocedure::pg_catalog.text <> 'feed_order.writers_ended(text)'
  union all select 'routine called by the table', c.relname::pg_catalog.text from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
             where c.oid >= 16384 and c.relkind in ('r', 'p') and n.nspname !~ '^(pg|plugin)_' and exists (
               select 1 from pg_catalog.pg_depend d
                where d.refclassid = 'pg_catalog.pg_proc'::pg_catalog.regclass and d.refobjid >= 16384 and (
                  (d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass and (d.objid = c.oid or d.objid in (select i.indexrelid from pg_catalog.pg_index i where i.indrelid = c.oid)))
                  or (d.classid = 'pg_catalog.pg_attrdef'::pg_catalog.regclass and d.objid in (select a.oid from pg_catalog.pg_attrdef a where a.adrelid = c.oid))
                  or (d.classid = 'pg_catalog.pg_constraint'::pg_catalog.regclass and d.objid in (select k.oid from pg_catalog.pg_constraint k where k.conrelid = c.oid))
                  or (d.classid = 'pg_catalog.pg_trigger'::pg_catalog.regclass and d.objid in (select t.oid from pg_catalog.pg_trigger t where t.tgrelid = c.oid))))`;

/** Whether a table is there, read by whoever may connect: asking for it by its name is refused to a role that may not use its schema. */
const TABLE_NAMED = (schema: "public" | "drizzle", table: string): string =>
  `select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = '${schema}' and c.relname = '${table}' and c.relkind = 'r'`;

/** A role as a statement that grants or revokes names it. */
const roleIn = (session: Client, role: string | null): string =>
  role === null ? "public" : session.escapeIdentifier(role);

/**
 * Opens the one session in the database that is taken over. What it is refused with is said as
 * the server's own code and words, and nothing of the address.
 */
export async function openFormer(
  address: string,
  options: { readonly ca?: string | undefined; readonly tag: string },
): Promise<FormerSession> {
  // The session is known at the server by its tag, whatever the address would have it called.
  const url = new URL(address);
  url.searchParams.delete("application_name");
  const { Client: Session, ...bounds } = answeredWithin(STATEMENT_MS);
  const session = new Session({
    connectionString: url.href,
    ssl: sslOf(options.ca),
    application_name: options.tag,
    connectionTimeoutMillis: CONNECT_MS,
    ...bounds,
    lock_timeout: LOCK_MS,
  });
  session.on("error", () => {});
  await made("the database of the console could not be reached", async () => {
    await session.connect();
    // Before any other statement: nothing in the database is looked up by a name of its own.
    await session.query("set search_path to pg_catalog");
  });

  const names = async (statement: string, values: readonly unknown[] = []): Promise<string[]> =>
    (await session.query<{ name: string }>(statement, [...values])).rows.map((row) => row.name);

  const read = async (): Promise<FormerDatabase> => {
    const { rows } = await session.query<{
      name: string;
      owner: string;
      user: string;
      superuser: boolean;
      owns: boolean;
      template: boolean;
      sessions: number;
      board: boolean;
      migrations: boolean;
    }>(
      `select d.datname::pg_catalog.text as name, pg_catalog.pg_get_userbyid(d.datdba)::pg_catalog.text as owner,
              current_user::pg_catalog.text as user, r.rolsuper as superuser,
              pg_catalog.pg_has_role(current_user, d.datdba, 'USAGE') as owns, d.datistemplate as template,
              (select pg_catalog.count(*)::int from pg_catalog.pg_stat_activity a
                where a.datid = d.oid and a.usesysid is not null and a.pid <> pg_catalog.pg_backend_pid()) as sessions,
              exists (${TABLE_NAMED("public", "workspaces")}) as board,
              exists (${TABLE_NAMED("drizzle", "__drizzle_migrations")}) as migrations
         from pg_catalog.pg_database d join pg_catalog.pg_roles r on r.rolname = current_user
        where d.datname = pg_catalog.current_database()`,
    );
    const [found] = rows;
    if (found === undefined) {
      throw new Error("the database did not say what it is");
    }
    const { name, owner, user, superuser, owns, sessions } = found;
    return {
      name,
      owner,
      user,
      superuser,
      owns,
      servers: found.template || name === MAINTENANCE_DATABASE,
      sessions,
      board: found.board && found.migrations,
      foreign: await names(
        `select f.kind || ' ' || pg_catalog.quote_ident(f.name) as name from (${FOREIGN}) f order by 1`,
      ),
      withheld: await names(
        `select distinct pg_catalog.pg_get_userbyid(o.owner)::pg_catalog.text as name
           from (select x.owner from (${OBJECTS}) x union all select d.defaclrole from pg_catalog.pg_default_acl d) o
          where not pg_catalog.pg_has_role(current_user, o.owner, 'USAGE') order by 1`,
      ),
      others: await names(
        `select distinct pg_catalog.pg_get_userbyid(o.owner)::pg_catalog.text as name
           from (${OBJECTS}) o, pg_catalog.pg_database d
          where d.datname = pg_catalog.current_database() and o.owner <> d.datdba
            and pg_catalog.pg_get_userbyid(o.owner) <> 'pg_database_owner' order by 1`,
      ),
    };
  };

  const handOver = async (role: string): Promise<readonly string[]> => {
    if (!WORKSPACE_DATABASE_NAME.test(role)) {
      throw new TypeError("not the name of a workspace's role");
    }
    const to = session.escapeIdentifier(role);
    return made("what is in the database could not be handed to the workspace's role", async () => {
      await session.query("begin");
      try {
        // The schemas first: a role is given a thing only in a schema it may make things in.
        const { rows: owned } = await session.query<{ kind: string; name: string }>(
          `select o.kind, o.name from (${OBJECTS}) o
            where o.alone and pg_catalog.pg_get_userbyid(o.owner) <> $1 order by o.step, o.name`,
          [role],
        );
        for (const one of owned) {
          await session.query(`alter ${one.kind} ${one.name} owner to ${to}`);
        }
        const { rows: grants } = await session.query<{
          kind: string;
          name: string;
          grantee: string | null;
        }>(GRANTS, [role]);
        for (const one of grants) {
          // A view's rights are a table's in this statement, which knows no other word for them.
          const kind = one.kind.endsWith("view") ? "table" : one.kind;
          const of = kind === "domain" ? "type" : kind;
          await session.query(
            `revoke all on ${of} ${one.name} from ${roleIn(session, one.grantee)} cascade`,
          );
        }
        const { rows: defaults } = await session.query<{
          role: string;
          schema: string | null;
          kind: string;
          grantee: string | null;
        }>(DEFAULTS);
        for (const one of defaults) {
          await session.query(
            `alter default privileges for role ${session.escapeIdentifier(one.role)}${
              one.schema === null ? "" : ` in schema ${session.escapeIdentifier(one.schema)}`
            } revoke all on ${one.kind} from ${roleIn(session, one.grantee)}`,
          );
        }
        const amiss = await names(
          `select o.kind || ' ' || o.name || ' is still another role''s' as name from (${OBJECTS}) o where pg_catalog.pg_get_userbyid(o.owner) <> $1
           union all select g.kind || ' ' || g.name || ' is still granted to ' || coalesce(pg_catalog.quote_ident(g.grantee), 'every role') from (${GRANTS}) g
           union all select 'what ' || pg_catalog.quote_ident(p.role) || ' makes there is still granted beforehand' from (${DEFAULTS}) p`,
          [role],
        );
        await session.query(amiss.length === 0 ? "commit" : "rollback");
        return amiss;
      } catch (error) {
        await session.query("rollback").catch(() => {});
        throw error;
      }
    });
  };

  return {
    tag: options.tag,
    read: () => made("the database of the console could not be read", read),
    migratedTo: () =>
      made("the record of the console's migrations could not be read", async () => {
        const { rows } = await session.query<{ at: string | null }>(
          "select pg_catalog.max(created_at)::pg_catalog.text as at from drizzle.__drizzle_migrations",
        );
        const at = rows[0]?.at ?? null;
        return at === null ? undefined : Number(at);
      }),
    handOver,
    giveDatabase: (database, to, by) =>
      made("the database could not be handed to the control database's role", async () => {
        const next = session.escapeIdentifier(to);
        const change = `alter database ${session.escapeIdentifier(database)} owner to ${next}`;
        await session.query("begin");
        try {
          if (by === "administrator") {
            // For this transaction alone: whoever hands a database over must be able to become
            // the role it is handed to.
            await session.query(`grant ${next} to current_user with set true, inherit false`);
          }
          await session.query(change);
          if (by === "administrator") {
            await session.query(`revoke ${next} from current_user granted by current_user`);
          }
          await session.query("commit");
        } catch (error) {
          await session.query("rollback").catch(() => {});
          throw error;
        }
      }),
    end: () => session.end().catch(() => {}),
  };
}

/** Whose hand can make the control database's role the owner of the console's database. */
export type OwnerHand =
  /** The address's own role, a superuser. */
  | "superuser"
  /** The control database's role, which holds what the owner holds, or may give itself that. */
  | "control"
  /** The address's own role, which administers the control database's. */
  | "administrator";

/**
 * Whose hand can hand the console's database over, or nothing where nobody's here can: then the
 * server's first user lends the control database's role what the owner holds, by the statement
 * the caller says.
 */
export async function ownerHandOf(
  control: ControlDatabase,
  former: Pick<FormerDatabase, "owner" | "user" | "superuser">,
): Promise<OwnerHand | undefined> {
  if (former.superuser) {
    return "superuser";
  }
  const { rows } = await controlDrizzleOf(control).execute<{
    holds: boolean;
    administers: boolean;
    administered: boolean;
  }>(
    sql`select pg_has_role(current_user, ${former.owner}::name, 'USAGE') as holds, pg_has_role(current_user, ${former.owner}::name, 'MEMBER WITH ADMIN OPTION') as administers, (pg_has_role(${former.user}::name, current_user, 'MEMBER WITH ADMIN OPTION') and (select r.rolcreatedb from pg_roles r where r.rolname = ${former.user})) as administered`,
  );
  const [hands] = rows;
  if (hands?.holds === true || hands?.administers === true) {
    return "control";
  }
  return hands?.administered === true ? "administrator" : undefined;
}

/** Whether the session that calls itself `tag` is at the control database's own server, in the database named. */
export async function atOwnServer(
  control: ControlDatabase,
  session: { readonly tag: string; readonly database: string },
): Promise<boolean> {
  const { rows } = await controlDrizzleOf(control).execute<{ here: boolean }>(
    sql`select exists (select 1 from pg_stat_activity where application_name = ${session.tag} and datname = ${session.database}) as here`,
  );
  return rows[0]?.here === true;
}

/** The workspace's role as a statement names it; nothing else is written here as one. */
const workspaceRole = (name: string) => {
  if (!WORKSPACE_DATABASE_NAME.test(name)) {
    throw new TypeError("not the name of a workspace's database");
  }
  return sql.identifier(name);
};

/**
 * Lends the workspace's role to the role that hands the console's objects over: whoever hands
 * something to a role must be able to become it, and to take what was granted on it, must hold
 * what it holds.
 */
export async function lendWorkspaceRole(
  control: ControlDatabase,
  name: string,
  to: string,
): Promise<void> {
  await made("the workspace's role could not be lent to the console's", () =>
    controlDrizzleOf(control).execute(
      sql`grant ${workspaceRole(name)} to ${sql.identifier(to)} with set true, inherit true`,
    ),
  );
}

/** Takes the workspace's role back from whoever it was lent to; safe to run where it was not. */
export async function takeWorkspaceRoleBack(control: ControlDatabase, name: string): Promise<void> {
  const db = controlDrizzleOf(control);
  const role = workspaceRole(name);
  const { rows } = await db.execute<{ member: string }>(
    sql`select distinct r.rolname::text as member from pg_auth_members m join pg_roles r on r.oid = m.member where m.roleid = (select oid from pg_roles where rolname = ${name}) and m.grantor = (select oid from pg_roles where rolname = current_user) and r.rolname <> current_user`,
  );
  for (const { member } of rows) {
    await made("the workspace's role could not be taken back from the console's", () =>
      db.execute(sql`revoke ${role} from ${sql.identifier(member)}`),
    );
  }
}

/**
 * Makes the control database's role the owner of the console's database by its own hand, holding
 * what the owner holds for that one transaction where it does not already.
 */
export async function takeDatabase(
  control: ControlDatabase,
  former: Pick<FormerDatabase, "name" | "owner">,
): Promise<void> {
  const owner = sql.identifier(former.owner);
  await made("the database could not be taken over by the control database's role", () =>
    controlDrizzleOf(control).transaction(async (tx) => {
      const { rows } = await tx.execute<{ holds: boolean }>(
        sql`select pg_has_role(current_user, ${former.owner}::name, 'USAGE') as holds`,
      );
      const lent = rows[0]?.holds !== true;
      if (lent) {
        await tx.execute(sql`grant ${owner} to current_user with inherit true, set false`);
      }
      await tx.execute(sql`alter database ${sql.identifier(former.name)} owner to current_user`);
      if (lent) {
        await tx.execute(sql`revoke ${owner} from current_user granted by current_user`);
      }
    }),
  );
}

/**
 * Brings the rights on a database that was taken over to what a workspace's are, whoever held
 * what there: nobody's but its owner's, the control database's role, and the workspace's role's,
 * which may connect, make schemas and temporary tables, and give none of it away. What was set
 * for its sessions is set no more, and it is held to no number of connections of its own. Answers
 * what somebody else has to undo; empty where nothing is left.
 */
export async function settleDatabase(
  control: ControlDatabase,
  at: { readonly database: string; readonly role: string },
): Promise<readonly string[]> {
  const db = controlDrizzleOf(control);
  const database = sql.identifier(at.database);
  const role = workspaceRole(at.role);
  const others = async (): Promise<(string | null)[]> =>
    (
      await db.execute<{ grantee: string | null }>(
        sql`select distinct r.rolname::text as grantee from pg_database d cross join lateral aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a left join pg_roles r on r.oid = a.grantee where d.datname = ${at.database} and a.grantee <> d.datdba and r.rolname is distinct from ${at.role} order by 1`,
      )
    ).rows.map((row) => row.grantee);
  const settings = async (): Promise<string[]> =>
    (
      await db.execute<{ setting: string }>(
        sql`select split_part(unnest(s.setconfig), '=', 1) as setting from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase where d.datname = ${at.database} and s.setrole = 0 order by 1`,
      )
    ).rows.map((row) => row.setting);
  await made("the rights on the database could not be brought to a workspace's", async () => {
    const held = await others();
    await db.transaction(async (tx) => {
      for (const grantee of held) {
        await tx.execute(
          grantee === null
            ? sql`revoke all on database ${database} from public cascade`
            : sql`revoke all on database ${database} from ${sql.identifier(grantee)} cascade`,
        );
      }
      await tx.execute(sql`revoke all on database ${database} from ${role} cascade`);
      await tx.execute(sql`grant connect, create, temporary on database ${database} to ${role}`);
    });
    if ((await settings()).length > 0) {
      await db.execute(sql`alter database ${database} reset all`);
    }
    await db.execute(sql`alter database ${database} with connection limit -1`);
  });
  return [
    ...(await others()).map(
      (grantee) =>
        `${grantee === null ? "every role" : JSON.stringify(grantee)} still holds a right on its database`,
    ),
    ...(await settings()).map(
      (setting) =>
        `${JSON.stringify(setting)} is still set for the sessions of its database: a superuser resets it`,
    ),
  ];
}

/** Gives the database that was taken over the name of its role: refused while a session is open in it. */
export async function renameDatabase(
  control: ControlDatabase,
  from: string,
  to: string,
): Promise<void> {
  await made("the database could not be given its name", () =>
    controlDrizzleOf(control).execute(
      sql`alter database ${sql.identifier(from)} rename to ${workspaceRole(to)}`,
    ),
  );
}

/** The roles whose rights the control database's role holds, lent to it by whoever made them; no workspace's among them. */
export async function lentToControl(control: ControlDatabase): Promise<readonly string[]> {
  const { rows } = await controlDrizzleOf(control).execute<{ role: string }>(
    sql`select distinct r.rolname::text as role from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = (select oid from pg_roles where rolname = current_user) and m.inherit_option and r.rolname !~ ${WORKSPACE_DATABASE_NAME.source} order by 1`,
  );
  return rows.map((row) => row.role);
}

/** How many things at the server, in whatever database, are the role's: none where nothing was handed to it. */
export async function ownedBy(control: ControlDatabase, name: string): Promise<number> {
  const { rows } = await controlDrizzleOf(control).execute<{ owned: number }>(
    sql`select count(*)::int as owned from pg_shdepend s where s.refclassid = 'pg_authid'::regclass and s.deptype = 'o' and s.refobjid = (select oid from pg_roles where rolname = ${name})`,
  );
  return rows[0]?.owned ?? 0;
}
