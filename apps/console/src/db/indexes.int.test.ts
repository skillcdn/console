import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUILT_INDEXES, BUILT_PARTITIONED_INDEXES, buildIndexes } from "./indexes.js";
import { migrateDatabase } from "./migrate.js";
import { ensureMonths } from "./queries/transcript.js";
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

describe("the index of a table that is partitioned, built a partition at a time", () => {
  const MARKS = "events_marks_idx";
  const own = (month: string) => `events_${month}_${MARKS}`;
  /** The index of the table and each partition's own, by whose it is, with whether it is valid. */
  const marks = async (client: Client): Promise<Record<string, boolean>> => {
    const { rows } = await client.query<{ on: string; valid: boolean }>(
      `select indrelid::regclass::text as on, indisvalid as valid from pg_index
       where indexrelid = to_regclass($1) or indexrelid in (select inhrelid from pg_inherits where inhparent = to_regclass($1))`,
      [`transcript.${MARKS}`],
    );
    return Object.fromEntries(rows.map((row) => [row.on, row.valid]));
  };
  const EACH = {
    "transcript.events": true,
    "transcript.events_2031_01": true,
    "transcript.events_2031_02": true,
  };

  it("is there before any month is, and a month made since has its own", async () => {
    expect(BUILT_PARTITIONED_INDEXES.map((index) => index.name)).toEqual([MARKS]);
    const client = await connect();
    expect(await marks(client)).toEqual({ "transcript.events": true });
    await ensureMonths(testDatabase.database, ["2031-01", "2031-02"]);
    expect(await marks(client)).toEqual(EACH);
  });

  it("is built beside the writers of every month there is", async () => {
    const client = await connect();
    await client.query(`drop index transcript.${MARKS}`);
    const writer = await connect();
    await writer.query("begin");
    await writer.query("lock table transcript.events_2031_01 in row exclusive mode");
    const run = migrateDatabase(testDatabase.connectionString);
    await until(async () => {
      const { rows } = await client.query<{ waiting: string | null }>(
        "select wait_event as waiting from pg_stat_activity where datname = current_database() and state = 'active' and query like 'create index concurrently%'",
      );
      return rows[0]?.waiting === "virtualxid";
    });
    const next = await connect();
    await next.query("begin");
    await next.query("lock table transcript.events in row exclusive mode nowait");
    await next.query("commit");
    await writer.query("commit");
    expect((await run).indexes).toEqual({ built: [MARKS], failed: [] });
    expect(await marks(client)).toEqual(EACH);
    const again = await migrateDatabase(testDatabase.connectionString);
    expect(again.indexes).toEqual({ built: [], failed: [] });
  });

  it("goes on from where a build ended halfway, and from one that could not have a month", async () => {
    const client = await connect();
    await client.query(`drop index transcript.${MARKS}`);
    const holder = await connect();
    await holder.query("begin");
    await holder.query("lock table transcript.events_2031_01 in share mode");
    const builder = await connect();
    expect(await buildIndexes(builder, "200ms")).toEqual({
      built: [],
      failed: [{ name: MARKS, reason: "canceling statement due to lock timeout" }],
    });
    await holder.query("commit");
    expect(await marks(client)).toEqual({
      "transcript.events": false,
      "transcript.events_2031_02": true,
    });
    // And what a build leaves whose session ended within it: the month's own, marked not valid.
    await client.query(`create index ${own("2031_01")} on transcript.events_2031_01 (n)`);
    await client.query(
      "update pg_index set indisvalid = false where indexrelid = to_regclass($1)",
      [`transcript.${own("2031_01")}`],
    );
    const run = await migrateDatabase(testDatabase.connectionString);
    expect(run.indexes).toEqual({ built: [MARKS], failed: [] });
    expect(await marks(client)).toEqual(EACH);
    const { rows } = await client.query<{ shape: string }>(
      "select pg_get_indexdef(to_regclass($1)) as shape",
      [`transcript.${own("2031_01")}`],
    );
    expect(rows[0]?.shape).toContain("month, session_id, ");
  });

  it("holds nobody who reads a month for longer than an entry waits, and tries again", async () => {
    // What a build leaves that ended before it made a month's own a part of the table's.
    const client = await connect();
    const shape = BUILT_PARTITIONED_INDEXES[0]?.shape;
    await client.query(`drop index transcript.${MARKS}`);
    await client.query(`create index ${MARKS} on only transcript.events ${shape}`);
    await client.query(`create index ${own("2031_01")} on transcript.events_2031_01 ${shape}`);
    const month = "select count(*) from transcript.events_2031_01";
    const reader = await connect();
    await reader.query("begin");
    await reader.query(month);
    const run = buildIndexes(await connect());
    await until(async () => {
      const { rows } = await client.query<{ waits: boolean }>(
        "select exists (select 1 from pg_locks where relation = to_regclass($1) and not granted) as waits",
        [`transcript.${own("2031_01")}`],
      );
      return rows[0]?.waits === true;
    });
    // One that comes meanwhile stands behind it, for as long as the entry waits and no longer.
    const next = await connect();
    await next.query("set statement_timeout = '15s'");
    await next.query(month);
    await reader.query("commit");
    expect(await run).toEqual({ built: [MARKS], failed: [] });
    expect(await marks(client)).toEqual(EACH);
  }, 60_000);

  it("is given to a month that was put away before there was one, as it is brought back", async () => {
    const client = await connect();
    await client.query("alter table transcript.events detach partition transcript.events_2031_01");
    await client.query(`drop index transcript.${own("2031_01")}`);
    expect(await marks(client)).toEqual({
      "transcript.events": true,
      "transcript.events_2031_02": true,
    });
    await client.query(
      "alter table transcript.events attach partition transcript.events_2031_01 for values in ('2031-01')",
    );
    expect(await marks(client)).toEqual(EACH);
  });
});
