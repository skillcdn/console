import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { sslOf } from "../client.js";
import {
  type LockWait,
  latestMigration,
  MIGRATION_LOCK_WAIT_MS,
  type SchemaStatus,
  takeMigrationLock,
} from "../migrate.js";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";

// The migrations of the control database (ADR-0363): a set of its own, in a folder of its own
// beside the board's, shipped the same way (`<app>/drizzle-control`, the package's `files`).
const CONTROL_MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../../drizzle-control", import.meta.url),
);
const MIGRATIONS_SCHEMA = "drizzle";
/**
 * Not the board's table of the same schema: a control address that names a board's database by
 * mistake then finds nothing applied, and fails on the first table, which is there. Nothing of
 * the board's is changed; what the mistake leaves there is this table, empty, as a board's
 * address that names the control database leaves the board's own table of migrations in it.
 */
const MIGRATIONS_TABLE = "__drizzle_control_migrations";
/** Arbitrary constant, and not the board's: serializes the runs of this set alone. */
const CONTROL_MIGRATION_LOCK_KEY = 5_434_003;

/** The last migration of the control database this build ships, or nothing where it ships none. */
export const latestControlMigration = (): ReturnType<typeof latestMigration> =>
  latestMigration(CONTROL_MIGRATIONS_FOLDER);

/**
 * Applies the control database's pending migrations on a connection of its own, under an
 * advisory lock of this set's, without the statement timeout that ordinary queries run with.
 * Safe to run concurrently and repeatedly. Answers the last migration this build ships.
 */
export async function migrateControlDatabase(
  connectionString: string,
  options: { readonly ca?: string | undefined; readonly lock?: LockWait | undefined } = {},
): Promise<{ latest: string }> {
  const client = new Client({
    connectionString,
    ssl: sslOf(options.ca),
    application_name: "console-migrate",
    lock_timeout: MIGRATION_LOCK_WAIT_MS,
  });
  await client.connect();
  try {
    await takeMigrationLock(client, { ...options.lock, key: CONTROL_MIGRATION_LOCK_KEY });
    await migrate(drizzle({ client }), {
      migrationsFolder: CONTROL_MIGRATIONS_FOLDER,
      migrationsSchema: MIGRATIONS_SCHEMA,
      migrationsTable: MIGRATIONS_TABLE,
    });
  } finally {
    // Closing the session releases the advisory lock, whatever happened above.
    await client.end();
  }
  return { latest: latestControlMigration()?.tag ?? "none" };
}

/** Compares what the control database has applied with what this build ships, as a board's is compared. */
export async function getControlSchemaStatus(control: ControlDatabase): Promise<SchemaStatus> {
  const latest = latestControlMigration();
  if (latest === undefined) {
    return { current: true, expected: "none" };
  }
  try {
    const result = await controlDrizzleOf(control).execute<{ applied: string | null }>(
      sql`select max(created_at) as applied from ${sql.identifier(MIGRATIONS_SCHEMA)}.${sql.identifier(MIGRATIONS_TABLE)}`,
    );
    const applied = Number(result.rows[0]?.applied ?? 0);
    return { current: applied >= latest.when, expected: latest.tag };
  } catch {
    // Unreachable, or its migrations never ran: either way the schema is not current.
    return { current: false, expected: latest.tag };
  }
}
