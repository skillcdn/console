import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUILT_INDEXES, buildIndexes } from "./indexes.js";
import { migrateDatabase } from "./migrate.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

// The indexes `migrate` builds beside a running console, after the migrations (ADR-0285): built
// concurrently, so that a write of the board is never held for as long as a build takes; built
// again where a build that ended halfway left one that is not valid; left alone once there.

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL;
/** The one the tests take away and spoil. */
const NAME = "events_task_order_idx";
const NAMES = [NAME, "runs_project_start_idx"];

let testDatabase: TestDatabase;
const opened: Client[] = [];

async function connect(): Promise<Client> {
  const client = new Client({ connectionString: testDatabase.connectionString });
  await client.connect();
  opened.push(client);
  return client;
}

/** The index as the catalog has it: its own number, which a build anew changes, and whether it is valid. */
async function indexOf(
  client: Client,
  name = NAME,
): Promise<{ oid: number; valid: boolean } | undefined> {
  const { rows } = await client.query<{ oid: number; valid: boolean }>(
    "select indexrelid::int as oid, indisvalid as valid from pg_index where indexrelid = to_regclass($1)",
    [`public.${name}`],
  );
  return rows[0];
}

/** Polls until `check` holds, for at most five seconds. */
async function until(check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(ADMIN_URL, { empty: true });
  await migrateDatabase(testDatabase.connectionString);
});

afterAll(async () => {
  await Promise.all(opened.map((client) => client.end().catch(() => {})));
  await testDatabase?.drop();
});

describe("the indexes built beside a running console", () => {
  it("are named once each, and built and taken away concurrently", () => {
    expect(BUILT_INDEXES.map((index) => index.name)).toEqual(NAMES);
    for (const index of BUILT_INDEXES) {
      expect(index.create).toMatch(/^create index concurrently \w+ on public\.\w+ /);
      expect(index.create).toContain(` ${index.name} `);
      expect(index.drop).toBe(`drop index concurrently if exists public.${index.name}`);
    }
  });

  it("are there and valid once the migrations ran, and left alone the next time", async () => {
    const client = await connect();
    const all = async () => await Promise.all(NAMES.map((name) => indexOf(client, name)));
    const first = await all();
    expect(first.map((index) => index?.valid)).toEqual([true, true]);
    const again = await migrateDatabase(testDatabase.connectionString);
    expect(again.indexes).toEqual({ built: [], failed: [] });
    expect(await all()).toEqual(first);
  });

  it("are built again where a build that ended halfway left one that is not valid", async () => {
    const client = await connect();
    const before = await indexOf(client);
    // What a build that ended halfway leaves: the index in the catalog, marked not valid. The
    // tests run as a superuser, who may mark it so.
    await client.query(
      "update pg_index set indisvalid = false where indexrelid = to_regclass($1)",
      [`public.${NAME}`],
    );
    expect(await indexOf(client)).toMatchObject({ valid: false });
    const run = await migrateDatabase(testDatabase.connectionString);
    expect(run.indexes).toEqual({ built: [NAME], failed: [] });
    const after = await indexOf(client);
    expect(after).toMatchObject({ valid: true });
    expect(after?.oid).not.toBe(before?.oid);
  });

  it("say one they could not build, which the next run builds", async () => {
    const client = await connect();
    await client.query(`drop index ${NAME}`);
    // Something else holding the table against a build: an index built in a transaction of its own.
    const holder = await connect();
    await holder.query("begin");
    await holder.query("lock table events in share mode");
    const builder = await connect();
    expect(await buildIndexes(builder, "200ms")).toEqual({
      built: [],
      failed: [{ name: NAME, reason: "canceling statement due to lock timeout" }],
    });
    await holder.query("commit");
    expect(await indexOf(client)).toBeUndefined();
    const run = await migrateDatabase(testDatabase.connectionString);
    expect(run.indexes).toEqual({ built: [NAME], failed: [] });
    expect(await indexOf(client)).toMatchObject({ valid: true });
  });

  it("are built outside any transaction: a writer under way is waited for, and a new one is never held", async () => {
    const client = await connect();
    await client.query(`drop index ${NAME}`);
    // A writer of the board under way, holding the lock its insert would take, and not ended yet.
    const writer = await connect();
    await writer.query("begin");
    await writer.query("lock table events in row exclusive mode");
    const run = migrateDatabase(testDatabase.connectionString);
    // The build waits for the writer under way: its session waits for that transaction, and no lock of the table.
    await until(async () => {
      const { rows } = await client.query<{ waiting: string | null }>(
        "select wait_event as waiting from pg_stat_activity where datname = current_database() and state = 'active' and query like 'create index concurrently%'",
      );
      return rows[0]?.waiting === "virtualxid";
    });
    // A writer that comes now is given its lock at once: a build in a transaction of its own,
    // which holds the table shared, would keep it waiting until the build ended.
    const next = await connect();
    await next.query("begin");
    await next.query("lock table events in row exclusive mode nowait");
    await next.query("commit");
    expect(await indexOf(client)).not.toMatchObject({ valid: true });
    await writer.query("commit");
    expect((await run).indexes).toEqual({ built: [NAME], failed: [] });
    expect(await indexOf(client)).toMatchObject({ valid: true });
  });

  it("are built once where two runs of the migrations begin at the same time", async () => {
    const client = await connect();
    await client.query(`drop index ${NAME}`);
    // The run that waits for the other's lock asks for it again and again, and holds no statement
    // open while it waits: the build of the run that holds it would wait for that statement, which
    // waits for the build, and the database would end the build as a deadlock.
    const runs = await Promise.all([
      migrateDatabase(testDatabase.connectionString),
      migrateDatabase(testDatabase.connectionString),
    ]);
    expect(runs.map((run) => run.indexes.failed)).toEqual([[], []]);
    expect(runs.flatMap((run) => run.indexes.built)).toEqual([NAME]);
    expect(await indexOf(client)).toMatchObject({ valid: true });
  });
});
