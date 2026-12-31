import { sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../db/client.js";

// Test support: every column of every table the console has, read off the database's catalog, and
// a search of them all. A table or a column added later is searched too, without a line here.
// Not compiled.

interface Table {
  readonly schema: string;
  readonly table: string;
  readonly columns: { readonly column: string; readonly type: string }[];
}

/** A month's table of the transcript under its parent's name: `events_2031_04` is `events`. */
const parentOf = (name: string): string => name.replace(/_[0-9]{4}_[0-9]{2}$/, "");

/** The console's own tables, of the board's schema and the transcript's, each with its columns. */
async function tablesOf(database: Database): Promise<readonly Table[]> {
  const found = await drizzleOf(database).execute<{
    schema: string;
    table: string;
    column: string;
    type: string;
  }>(sql`
    select n.nspname as schema, c.relname as "table", a.attname as "column",
           format_type(a.atttypid, a.atttypmod) as type
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'transcript') and c.relkind = 'r'
      and a.attnum > 0 and not a.attisdropped
    order by 1, 2, a.attnum`);
  const tables = new Map<string, Table>();
  for (const { schema, table, column, type } of found.rows) {
    const key = `${schema}.${table}`;
    const one = tables.get(key) ?? { schema, table, columns: [] };
    one.columns.push({ column, type });
    tables.set(key, one);
  }
  return [...tables.values()];
}

/** How many rows name the id, by the column that names it: `public.comments.author_id`. */
export async function rowsNaming(database: Database, id: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const { schema, table, columns } of await tablesOf(database)) {
    const ids = columns.filter(({ type }) => type === "uuid");
    if (ids.length === 0) {
      continue;
    }
    const counted = await drizzleOf(database).execute<Record<string, number>>(
      sql`select ${sql.join(
        ids.map(
          ({ column }, at) =>
            sql`(count(*) filter (where ${sql.identifier(column)} = ${id}::uuid))::int as ${sql.identifier(`c${at}`)}`,
        ),
        sql`, `,
      )} from ${sql.identifier(schema)}.${sql.identifier(table)}`,
    );
    ids.forEach(({ column }, at) => {
      const rows = counted.rows[0]?.[`c${at}`] ?? 0;
      if (rows > 0) {
        const key = `${schema}.${parentOf(table)}.${column}`;
        counts.set(key, (counts.get(key) ?? 0) + rows);
      }
    });
  }
  return counts;
}

/**
 * The columns that hold any of the words, whatever their case, as `public.tasks.agent: <word>`:
 * text, JSON and lists alike, read as text. Of an object in JSON the key that holds it is named
 * too, `public.events.data.excerpt: <word>`, so that what may stay under one key is let through
 * under no other.
 */
export async function columnsSaying(
  database: Database,
  words: readonly string[],
): Promise<string[]> {
  const found = new Set<string>();
  for (const { schema, table, columns } of await tablesOf(database)) {
    const cells = columns
      .filter(({ type }) => type !== "bytea" && type !== "tsvector")
      .flatMap(({ column }, at) =>
        words.map((word, nth) => ({ column, word, as: `c${at}_${nth}` })),
      );
    if (cells.length === 0) {
      continue;
    }
    const said = await drizzleOf(database).execute<Record<string, boolean>>(
      sql`select ${sql.join(
        cells.map(
          ({ column, word, as }) =>
            sql`coalesce(bool_or(position(lower(${word}) in lower(${sql.identifier(column)}::text)) > 0), false) as ${sql.identifier(as)}`,
        ),
        sql`, `,
      )} from ${sql.identifier(schema)}.${sql.identifier(table)}`,
    );
    for (const { column, word, as } of cells) {
      if (said.rows[0]?.[as] !== true) {
        continue;
      }
      const whole = `${schema}.${parentOf(table)}.${column}`;
      const isJson = columns.some((one) => one.column === column && one.type === "jsonb");
      const under = isJson
        ? await drizzleOf(database).execute<{ key: string | null }>(sql`
            select distinct each.key as key
            from ${sql.identifier(schema)}.${sql.identifier(table)} as t
            left join lateral jsonb_each_text(
              case when jsonb_typeof(t.${sql.identifier(column)}) = 'object'
                then t.${sql.identifier(column)} else '{}'::jsonb end
            ) as each(key, value) on true
            where position(lower(${word}) in lower(coalesce(each.key || ' ' || each.value, t.${sql.identifier(column)}::text))) > 0`)
        : { rows: [{ key: null }] };
      for (const { key } of under.rows) {
        found.add(`${whole}${key === null ? "" : `.${key}`}: ${word}`);
      }
    }
  }
  return [...found];
}

/** How many rows say the word, whatever its case, by the column that says it. */
export async function occurrences(database: Database, word: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const { schema, table, columns } of await tablesOf(database)) {
    const cells = columns.filter(({ type }) => type !== "bytea" && type !== "tsvector");
    const counted = await drizzleOf(database).execute<Record<string, number>>(
      sql`select ${sql.join(
        cells.map(
          ({ column }, at) =>
            sql`(count(*) filter (where position(lower(${word}) in lower(${sql.identifier(column)}::text)) > 0))::int as ${sql.identifier(`c${at}`)}`,
        ),
        sql`, `,
      )} from ${sql.identifier(schema)}.${sql.identifier(table)}`,
    );
    cells.forEach(({ column }, at) => {
      const rows = counted.rows[0]?.[`c${at}`] ?? 0;
      if (rows > 0) {
        const key = `${schema}.${parentOf(table)}.${column}`;
        counts.set(key, (counts.get(key) ?? 0) + rows);
      }
    });
  }
  return counts;
}

/** Every row of every table, whole, by the table it is in: what two moments are told apart by. */
export async function everyRow(database: Database): Promise<Map<string, readonly string[]>> {
  const rows = new Map<string, readonly string[]>();
  for (const { schema, table } of await tablesOf(database)) {
    const all = await drizzleOf(database).execute<{ row: string }>(
      sql`select to_jsonb(t)::text as row from ${sql.identifier(schema)}.${sql.identifier(table)} as t`,
    );
    const key = `${schema}.${parentOf(table)}`;
    rows.set(key, [...(rows.get(key) ?? []), ...all.rows.map(({ row }) => row)].sort());
  }
  return rows;
}
