import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { type Database, drizzleOf, sslOf } from "./client.js";
import { buildIndexes, type IndexesBuilt } from "./indexes.js";

// Generated SQL ships next to the compiled code: <app>/migrations beside <app>/dist, and the
// same inside the image (the package's `files`).
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../migrations", import.meta.url));
const MIGRATIONS_SCHEMA = "drizzle";
const MIGRATIONS_TABLE = "__drizzle_migrations";
/** Arbitrary constant: serializes migration runs that start at the same time, the plugins' with the console's own. */
const MIGRATION_LOCK_KEY = 5_434_002;
/** How long a run waits for the migrations' lock another run holds, a plugin's as the console's own: the connection's lock timeout. */
export const MIGRATION_LOCK_WAIT_MS = 10_000;
const MIGRATION_LOCK_RETRY_MS = 100;

/** Another run held the migrations' lock past the wait; the message says which session holds it. */
export class MigrationLockHeldError extends Error {}

interface Journal {
  readonly entries: readonly { readonly tag: string; readonly when: number }[];
}

function latestMigration(): { tag: string; when: number } | undefined {
  const journal: Journal = JSON.parse(
    readFileSync(`${MIGRATIONS_FOLDER}/meta/_journal.json`, "utf8"),
  );
  return journal.entries.at(-1);
}

/**
 * Applies pending migrations on a dedicated connection, under an advisory lock, without the
 * statement timeout that ordinary queries run with, then builds the indexes made beside a running
 * console (`buildIndexes`, ADR-0285) under the same lock. Safe to run concurrently and repeatedly.
 */
export async function migrateDatabase(
  connectionString: string,
  options: { readonly ca?: string | undefined } = {},
): Promise<{ latest: string; indexes: IndexesBuilt }> {
  const client = new Client({
    connectionString,
    ssl: sslOf(options.ca),
    application_name: "console-migrate",
    lock_timeout: MIGRATION_LOCK_WAIT_MS,
  });
  await client.connect();
  let indexes: IndexesBuilt;
  try {
    await takeMigrationLock(client);
    await migrate(drizzle({ client }), {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
    indexes = await buildIndexes(client);
  } finally {
    // Closing the session releases the advisory lock, whatever happened above.
    await client.end();
  }
  return { latest: latestMigration()?.tag ?? "none", indexes };
}

/**
 * Takes the migrations' lock, asking again while another run holds it, and never by a statement
 * that waits for it: a statement under way holds a snapshot, and an index built concurrently
 * waits for every snapshot older than its own, so that the run building one would wait for this
 * one while this one waited for it, until the database ended the build as a deadlock (ADR-0285).
 * The lock is the session's, held until `client` ends. A plugin's migrations run under it too
 * (`plugins/sql.ts`) and give up as the console's own do: a process starts the plugins before it
 * listens, and one that waited without an end answered nobody and said nothing.
 */
export async function takeMigrationLock(
  client: Client,
  /** How long to wait, shorter only in a test that sees a run give up, and since when, for one that goes on from another's wait. */
  waitMs: number = MIGRATION_LOCK_WAIT_MS,
  since: number = Date.now(),
): Promise<void> {
  for (;;) {
    const { rows } = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock($1) as locked",
      [MIGRATION_LOCK_KEY],
    );
    if (rows[0]?.locked === true) {
      return;
    }
    if (Date.now() - since >= waitMs) {
      throw new MigrationLockHeldError(
        `another run of the migrations held their lock for more than ${waitMs / 1000} s: ${await lockHolder(client)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, MIGRATION_LOCK_RETRY_MS));
  }
}

/** Who holds the migrations' lock, for whoever reads why a run gave up: what to wait for, or to end. */
async function lockHolder(client: Client): Promise<string> {
  // A lock of one number lies in the catalog as its two halves, the higher one zero here.
  const { rows } = await client.query<{ pid: number; name: string; since: Date | null }>(
    "select a.pid, a.application_name as name, a.backend_start as since from pg_locks l join pg_stat_activity a on a.pid = l.pid where l.locktype = 'advisory' and l.granted and l.classid = 0 and l.objid = $1 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())",
    [MIGRATION_LOCK_KEY],
  );
  const [holder] = rows;
  return holder === undefined
    ? "it ended just now, so try again"
    : `${holder.name}, process ${holder.pid} at the database${holder.since === null ? "" : `, there since ${holder.since.toISOString()}`}; try again once it has ended`;
}

export interface SchemaStatus {
  /** True when every migration this build ships has been applied. A newer schema is fine. */
  readonly current: boolean;
  readonly expected: string;
}

/** Compares what the database has applied with what this build ships. Used for readiness. */
export async function getSchemaStatus(database: Database): Promise<SchemaStatus> {
  const latest = latestMigration();
  if (latest === undefined) {
    return { current: true, expected: "none" };
  }
  try {
    const result = await drizzleOf(database).execute<{ applied: string | null }>(
      sql`select max(created_at) as applied from ${sql.identifier(MIGRATIONS_SCHEMA)}.${sql.identifier(MIGRATIONS_TABLE)}`,
    );
    const applied = Number(result.rows[0]?.applied ?? 0);
    return { current: applied >= latest.when, expected: latest.tag };
  } catch {
    // Unreachable database, or migrations never ran: either way the schema is not current.
    return { current: false, expected: latest.tag };
  }
}
