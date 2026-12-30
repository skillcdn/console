import { sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { NAMING_POLICIES, type NamingPolicy, workersOf } from "../policies.js";

/** Statements whoever copies a workspace's database runs in it, in their order. */
export interface AroundACopy {
  /** Before it: without them the copy is not made, or is not restored. */
  readonly before: readonly string[];
  /** On what was restored of it, which is then as it was. */
  readonly after: readonly string[];
  /** The tables `after` puts back under it, as a statement names them. */
  readonly forced: readonly string[];
}

/**
 * What in a workspace's database a copy of it stops at, by the statement that mends each. A
 * plugin's schema may keep its rows under row security, and nothing else there does. A policy
 * that names a role is written into the copy with that name, and is refused where no such role
 * is: the ones a plugin works by are named for every role instead, which is nobody else in a
 * database of its own, and one that is for others alone would be for nobody and goes. A table
 * whose row security holds for its owner too is refused to whoever copies it as that. The
 * statements are the role's that copies, which holds what the workspace's holds.
 *
 * The catalogue says nothing of a table that was taken out of that for a copy before and not put
 * back: `wasForced` is asked of each that is not held to it now, and one it knows is put back
 * after this copy as after that one.
 */
export async function aroundACopy(
  database: Database,
  wasForced: (table: string) => boolean,
): Promise<AroundACopy> {
  const db = drizzleOf(database);
  const { rows: policies } = await db.execute<NamingPolicy & Record<string, unknown>>(
    sql.raw(NAMING_POLICIES),
  );
  const { rows: tables } = await db.execute<{ name: string; forced: boolean }>(
    sql`select format('%I.%I', n.nspname, c.relname) as name, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and c.relrowsecurity and c.oid >= 16384 order by 1`,
  );
  const forced = tables
    .filter((table) => table.forced || wasForced(table.name))
    .map((table) => table.name);
  const { rows: self } = await db.execute<{ role: string }>(sql`select current_user::text as role`);
  const own = self.map((one) => one.role);
  return {
    before: [
      ...policies.map((one) =>
        workersOf(one, own).length > 0
          ? `alter policy ${one.policy} to public;`
          : `drop policy ${one.policy};`,
      ),
      ...tables
        .filter((table) => table.forced)
        .map(({ name }) => `alter table ${name} no force row level security;`),
    ],
    after: forced.map((name) => `alter table ${name} force row level security;`),
    forced,
  };
}
