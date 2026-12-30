import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Client } from "pg";
import { type Database, type DatabaseOptions, drizzleOf, openClient } from "./client.js";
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
/** How long the `migrate` role waits for it, which nobody waits to be served by: an index built or a plugin's migration applied elsewhere takes minutes. */
export const MIGRATE_ROLE_LOCK_WAIT_MS = 300_000;
const MIGRATION_LOCK_RETRY_MS = 100;

/** Another run held the migrations' lock past the wait; the message says which session holds it. */
export class MigrationLockHeldError extends Error {}

interface Journal {
  readonly entries: readonly { readonly tag: string; readonly when: number }[];
}

const journalOf = (folder: string): Journal =>
  JSON.parse(readFileSync(`${folder}/meta/_journal.json`, "utf8"));

/**
 * The last migration this build ships: of the board's schema, or of the set in another folder,
 * the control database's (ADR-0363).
 */
export function latestMigration(
  folder: string = MIGRATIONS_FOLDER,
): { tag: string; when: number } | undefined {
  return journalOf(folder).entries.at(-1);
}

/** The migrations of the board's schema this build ships, by their tags, in the order they are applied. */
export function shippedMigrations(folder: string = MIGRATIONS_FOLDER): readonly string[] {
  return journalOf(folder).entries.map((entry) => entry.tag);
}

/**
 * The statement that makes a routine of the board's schema, as the last migration that makes it
 * has it, written to take the place of whatever stands under its name. A routine is made by hand
 * in a migration, since the schema's generator knows none, and `name` is spelled as it is there.
 */
export function routineStatement(name: string): string {
  const makes = /^CREATE (?:OR REPLACE )?FUNCTION /;
  const statement = shippedMigrations()
    .flatMap((tag) =>
      readFileSync(`${MIGRATIONS_FOLDER}/${tag}.sql`, "utf8").split("--> statement-breakpoint"),
    )
    .map((text) => text.replace(/^(?:\s|--.*\n)*/, ""))
    .findLast((text) => makes.test(text) && text.replace(makes, "").startsWith(`${name}(`));
  if (statement === undefined) {
    throw new Error(`no migration makes the routine ${name}`);
  }
  return statement.replace(makes, "CREATE OR REPLACE FUNCTION ");
}

/**
 * Reads the newest migration of the board's schema applied to a database, and hands its tag to
 * `note` under the migrations' lock: `null` where none ever was. No run migrates the database
 * between what is read here and what `note` writes of it elsewhere, and a run that migrates it
 * after writes after. Nothing is handed, and `false` answered, where another run holds the lock,
 * whose own it is to write what it brings the database to, and where the newest is a migration
 * this build does not ship, a later build's. Rejects where the database does not answer, or
 * `note` does. For whoever writes down where a database stands; whether it may be worked on is
 * `getSchemaStatus`.
 */
export async function noteAppliedMigration(
  database: Database,
  note: (applied: string | null) => Promise<unknown>,
): Promise<boolean> {
  return drizzleOf(database).transaction(async (tx) => {
    // Asked once and not waited for; the transaction's own, so that it ends with it.
    const lock = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(${MIGRATION_LOCK_KEY}) as locked`,
    );
    if (lock.rows[0]?.locked !== true) {
      return false;
    }
    const applied = await appliedTo(tx);
    if (applied === undefined) {
      return false;
    }
    await note(applied);
    return true;
  });
}

/**
 * The newest migration of the board's schema applied to a database, by its tag: `null` where none
 * ever was, and nothing where it is one this build does not ship, a later build's. Says where the
 * database stands only for as long as whoever asks holds the migrations' lock.
 */
async function appliedTo(
  session: Pick<ReturnType<typeof drizzle>, "execute">,
): Promise<string | null | undefined> {
  const table = `${MIGRATIONS_SCHEMA}.${MIGRATIONS_TABLE}`;
  const there = await session.execute<{ there: boolean }>(
    sql`select to_regclass(${table}) is not null as there`,
  );
  if (there.rows[0]?.there !== true) {
    return null;
  }
  const newest = await session.execute<{ applied: string | null }>(
    sql`select max(created_at) as applied from ${sql.identifier(MIGRATIONS_SCHEMA)}.${sql.identifier(MIGRATIONS_TABLE)}`,
  );
  const when = newest.rows[0]?.applied ?? null;
  if (when === null) {
    return null;
  }
  return journalOf(MIGRATIONS_FOLDER).entries.find((shipped) => shipped.when === Number(when))?.tag;
}

/**
 * Applies pending migrations on a dedicated connection, under an advisory lock, without the
 * statement timeout that ordinary queries run with, then builds the indexes made beside a running
 * console (`buildIndexes`, ADR-0285) under the same lock. Safe to run concurrently and repeatedly.
 * `note` is handed what the database holds in the end, under that lock too, for whoever writes
 * down elsewhere where it stands: nothing where that is a later build's migration, whose run came
 * first while this one waited, and applied what this build has no name for.
 */
export async function migrateDatabase(
  connectionString: string,
  options: {
    readonly ca?: string | undefined;
    readonly lock?: LockWait | undefined;
    readonly note?: ((applied: string | undefined) => Promise<unknown>) | undefined;
  } & Pick<DatabaseOptions, "over"> = {},
): Promise<{ latest: string; indexes: IndexesBuilt }> {
  const client = await openClient({
    connectionString,
    ca: options.ca,
    applicationName: "console-migrate",
    statementMs: 0,
    lock_timeout: MIGRATION_LOCK_WAIT_MS,
    over: options.over,
  });
  let indexes: IndexesBuilt;
  try {
    await takeMigrationLock(client, options.lock);
    await migrate(drizzle({ client }), {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
    indexes = await buildIndexes(client);
    if (options.note !== undefined) {
      await options.note((await appliedTo(drizzle({ client }))) ?? undefined);
    }
  } finally {
    // Closing the session releases the advisory lock, whatever happened above.
    await client.end();
  }
  return { latest: latestMigration()?.tag ?? "none", indexes };
}

/** How a run waits for the migrations' lock while another holds it. */
export interface LockWait {
  /** How long; MIGRATION_LOCK_WAIT_MS where left out. */
  readonly waitMs?: number | undefined;
  /** Since when, for one that goes on from another's wait. */
  readonly since?: number | undefined;
  /** Told once, as a wait begins, which session holds the lock. */
  readonly onWait?: ((holder: string | undefined) => void) | undefined;
  /** Ends the wait at once, with the signal's own reason. */
  readonly signal?: AbortSignal | undefined;
  /**
   * The lock's number, where it is not the board's migrations': the control database's set has
   * one of its own (ADR-0363), so that neither run waits for the other.
   */
  readonly key?: number | undefined;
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
  {
    waitMs = MIGRATION_LOCK_WAIT_MS,
    since = Date.now(),
    onWait,
    signal,
    key = MIGRATION_LOCK_KEY,
  }: LockWait = {},
): Promise<void> {
  for (let waits = false; ; waits = true) {
    signal?.throwIfAborted();
    const { rows } = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock($1) as locked",
      [key],
    );
    if (rows[0]?.locked === true) {
      return;
    }
    if (Date.now() - since >= waitMs) {
      const holder = await lockHolder(client, key);
      throw new MigrationLockHeldError(
        `another run of the migrations held their lock for more than ${waitMs / 1000} s: ${holder === undefined ? "it ended just now, so try again" : `${holder}; try again once it has ended`}`,
      );
    }
    if (!waits) {
      onWait?.(await lockHolder(client, key));
    }
    await sleep(MIGRATION_LOCK_RETRY_MS, undefined, { signal });
  }
}

/**
 * Who holds a lock of this database's, the migrations' or the making's, for whoever reads why a
 * run gave up: what to wait for, or to end.
 */
export async function lockHolder(client: Client, key: number): Promise<string | undefined> {
  // A lock of one number lies in the catalog as its two halves, the higher one zero here.
  const { rows } = await client.query<{ pid: number; name: string; since: Date | null }>(
    "select a.pid, a.application_name as name, a.backend_start as since from pg_locks l join pg_stat_activity a on a.pid = l.pid where l.locktype = 'advisory' and l.granted and l.classid = 0 and l.objid = $1 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())",
    [key],
  );
  const [holder] = rows;
  return holder === undefined
    ? undefined
    : `${holder.name}, process ${holder.pid} at the database${holder.since === null ? "" : `, there since ${holder.since.toISOString()}`}`;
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
