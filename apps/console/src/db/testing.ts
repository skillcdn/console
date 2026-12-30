import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { createDatabase, type Database } from "./client.js";
import { migrateDatabase } from "./migrate.js";

// Support for integration tests: a database of their own per test file. Not compiled into dist.

/** Where the tests' own server of `deploy/compose.dev.yaml` listens, held in memory. Tests use it unless TEST_DATABASE_URL says otherwise. */
export const DEV_DATABASE_URL = "postgres://console:console-dev-only@127.0.0.1:5434/console";

export interface TestDatabase {
  readonly database: Database;
  readonly connectionString: string;
  /**
   * Closes the pool and drops the database; leaves the database where it was made to be kept,
   * unless it is discarded: one that holds half of what was to be made in it is no start for
   * the next run.
   */
  drop(options?: { readonly discard?: boolean | undefined }): Promise<void>;
}

export interface TestDatabaseOptions {
  /** A name to use as it is, made when it is not there: for a preview that starts from where it left off. */
  readonly name?: string | undefined;
  /** Whether `drop` leaves the database, for the next run to start from. */
  readonly keep?: boolean | undefined;
  /** Whether it is made with nothing in it, for a test of the migrations themselves. */
  readonly empty?: boolean | undefined;
}

const MIGRATIONS = fileURLToPath(new URL("../../migrations", import.meta.url));
/** Serializes the making of a template, and the copies with the dropping of the old ones. */
const TEMPLATE_LOCK_KEY = 5_434_099;
const TEMPLATE_PREFIX = "console_template_";
/** How many templates a server keeps: a checkout beside this one has its own, and an older one goes. */
const TEMPLATES_KEPT = 5;

/**
 * The name of the database the others are copied from: another set of migrations, or another way
 * of running them, is another template, so that none is ever out of date.
 */
function templateName(): string {
  const files = [
    ...readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql"))
      .sort()
      .map((file) => `${MIGRATIONS}/${file}`),
    `${MIGRATIONS}/meta/_journal.json`,
    ...["./migrate.ts", "./indexes.ts", "./transcript-marks.ts"].map((file) =>
      fileURLToPath(new URL(file, import.meta.url)),
    ),
  ];
  const sum = createHash("sha256");
  for (const file of files) {
    sum.update(readFileSync(file));
  }
  return `${TEMPLATE_PREFIX}${sum.digest("hex").slice(0, 12)}`;
}

const atDatabase = (adminUrl: string, name: string): string => {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.href;
};

/** How long one try at dropping a database may take, which a server that is not held up needs a part of. */
const DROP_WITHIN_MS = 20_000;

/**
 * Drops a database with whoever is connected to it. The server first waits until every session it
 * has took note, in whatever database, and one in the middle of its sign-in takes none until that
 * ends or a minute is over: a connection some test left half made holds up every other test's
 * end. So a try that takes long is given up and made again, which a drop cut short allows, and
 * where none goes through the error says who was in the way.
 */
export async function dropDatabase(admin: Client, name: string): Promise<void> {
  const { rows } = await admin.query<{ bound: string }>(
    "select current_setting('statement_timeout') as bound",
  );
  try {
    for (let tries = 1; ; tries += 1) {
      await admin.query("select set_config('statement_timeout', $1, false)", [
        String(DROP_WITHIN_MS),
      ]);
      try {
        await admin.query(`drop database if exists ${admin.escapeIdentifier(name)} with (force)`);
        return;
      } catch (error) {
        if ((error as { code?: unknown }).code !== QUERY_CANCELED) {
          throw error;
        }
        if (tries === 4) {
          const others = (await admin.query(WHO_IS_THERE)).rows;
          throw new Error(`the database ${name} could not be dropped: ${JSON.stringify(others)}`, {
            cause: error,
          });
        }
      }
    }
  } finally {
    await admin.query("select set_config('statement_timeout', $1, false)", [rows[0]?.bound ?? "0"]);
  }
}
const QUERY_CANCELED = "57014";
const WHO_IS_THERE = `select pid, backend_type, datname, usename, application_name, state, wait_event_type,
    wait_event, (clock_timestamp() - backend_start)::text as age, left(query, 80) as query
  from pg_stat_activity
  where pid <> pg_backend_pid() and state is distinct from 'idle'
  order by backend_start`;

const isThere = async (admin: Client, name: string): Promise<boolean> =>
  (await admin.query("select 1 from pg_database where datname = $1", [name])).rowCount === 1;

/**
 * Copies `name` from the migrated template, which the first file to ask makes, once for each set
 * of migrations. The locks are the session's, and end with `admin`: a copy is made under a shared
 * one, so that no other checkout drops the template meanwhile.
 */
async function copyTemplate(admin: Client, adminUrl: string, name: string): Promise<void> {
  // Identifiers cannot be bound as parameters; escaping is the supported way to pass one.
  const quoted = (identifier: string) => admin.escapeIdentifier(identifier);
  const template = templateName();
  await admin.query("select pg_advisory_lock_shared($1)", [TEMPLATE_LOCK_KEY]);
  if (!(await isThere(admin, template))) {
    await admin.query("select pg_advisory_unlock_shared($1)", [TEMPLATE_LOCK_KEY]);
    await admin.query("select pg_advisory_lock($1)", [TEMPLATE_LOCK_KEY]);
    if (!(await isThere(admin, template))) {
      // Named a template only once it is whole: a run ended halfway leaves none that is not.
      const making = `console_test_${randomBytes(6).toString("hex")}`;
      await admin.query(`create database ${quoted(making)}`);
      await migrateDatabase(atDatabase(adminUrl, making));
      await admin.query(`alter database ${quoted(making)} rename to ${quoted(template)}`);
      const { rows } = await admin.query<{ datname: string }>(
        "select datname from pg_database where starts_with(datname, $1) order by oid desc offset $2",
        [TEMPLATE_PREFIX, TEMPLATES_KEPT],
      );
      for (const { datname } of rows) {
        await admin.query(`drop database if exists ${quoted(datname)}`);
      }
    }
  }
  // Never `strategy file_copy`, which has the server write all it holds to its disk, twice.
  await admin.query(`create database ${quoted(name)} template ${quoted(template)}`);
}

/**
 * Creates a database of its own for one test file, migrated with the real migrations, so files
 * run in parallel without seeing each other: copied from one that was migrated once. `adminUrl`
 * needs the right to create databases. A database named is used as it is, made when it is not
 * there and migrated up to date.
 */
export async function createTestDatabase(
  adminUrl: string,
  options: TestDatabaseOptions = {},
): Promise<TestDatabase> {
  const name = options.name ?? `console_test_${randomBytes(6).toString("hex")}`;
  const connectionString = atDatabase(adminUrl, name);
  const admin = new Client({ connectionString: adminUrl });
  try {
    await admin.connect();
  } catch (error) {
    throw new Error(
      "integration tests need PostgreSQL: run `docker compose -f deploy/compose.dev.yaml up -d`, or point TEST_DATABASE_URL at a server",
      { cause: error },
    );
  }
  try {
    if (options.empty === true) {
      await admin.query(`create database ${admin.escapeIdentifier(name)}`);
    } else if (await isThere(admin, name)) {
      await migrateDatabase(connectionString);
    } else {
      await copyTemplate(admin, adminUrl, name);
    }
  } finally {
    await admin.end();
  }
  // Four connections serve a whole test file, on a machine that runs many of them at once: whoever
  // waits for one longer than the console's own five seconds is a slow machine, and no fault.
  const database = createDatabase({
    connectionString,
    maxConnections: 4,
    connectTimeoutMs: 60_000,
  });

  return {
    database,
    connectionString,
    drop: async ({ discard = false } = {}) => {
      await database.close();
      if (options.keep === true && !discard) {
        return;
      }
      const cleanup = new Client({ connectionString: adminUrl });
      await cleanup.connect();
      try {
        await dropDatabase(cleanup, name);
      } finally {
        await cleanup.end();
      }
    },
  };
}
