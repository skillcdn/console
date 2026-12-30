import { getEventListeners } from "node:events";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { gatewayOf } from "../testing/gateway.js";
import {
  answeredWithin,
  createDatabase,
  type Database,
  drizzleOf,
  openClient,
  type Transaction,
  tookTooLong,
} from "./client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

// The pool against a real server: what it says of itself, and a session the server ends under a
// transaction that waits on other work.

let testDatabase: TestDatabase;

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("a connection beside the pools", () => {
  it("fails the next question where the server ended it while nothing was asked, and no more than that", async () => {
    const beside = await openClient({
      connectionString: testDatabase.connectionString,
      ca: undefined,
      applicationName: "console-beside",
      statementMs: 15_000,
    });
    try {
      const { rows } = await beside.query<{ pid: number }>("select pg_backend_pid() as pid");
      const gone = new Promise<void>((resolve) => beside.on("end", () => resolve()));
      // The driver says so with an event, which ends the process where nobody hears it.
      await drizzleOf(testDatabase.database).execute(
        sql`select pg_terminate_backend(${rows[0]?.pid ?? 0})`,
      );
      await gone;
      await expect(beside.query("select 1")).rejects.toThrow("not queryable");
    } finally {
      await beside.end().catch(() => {});
    }
  });

  it("ends at the server too where the time of its process is over, whatever it stands on there", async () => {
    const over = new AbortController();
    const [holder, beside] = await Promise.all(
      [undefined, over.signal].map((signal) =>
        openClient({
          connectionString: testDatabase.connectionString,
          ca: undefined,
          applicationName: "console-beside",
          statementMs: 0,
          over: signal,
        }),
      ),
    );
    if (holder === undefined || beside === undefined) {
      throw new Error("two connections were asked for");
    }
    const there = async (): Promise<string | undefined> =>
      (
        await holder.query<{ on: string | null }>(
          "select wait_event_type as on from pg_stat_activity where pid = $1",
          [pid],
        )
      ).rows.map((row) => row.on ?? "nothing")[0];
    const { rows } = await beside.query<{ pid: number }>("select pg_backend_pid() as pid");
    const pid = rows[0]?.pid;
    try {
      await holder.query("select pg_advisory_lock(7301)");
      // Neither a bound of its own nor the lock let go ends this one.
      const refused = expect(beside.query("select pg_advisory_lock(7301)")).rejects.toThrow();
      await vi.waitFor(async () => expect(await there()).toBe("Lock"), { timeout: 30_000 });
      over.abort();
      await refused;
      await beside.end();
      await vi.waitFor(async () => expect(await there()).toBeUndefined(), { timeout: 30_000 });
    } finally {
      await holder.end();
    }
  });

  it("is not over, where its time is, before the server had a moment to be told", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, silence }) => {
      const over = new AbortController();
      const beside = await openClient({
        connectionString,
        ca: undefined,
        applicationName: "console-beside",
        statementMs: 0,
        over: over.signal,
      });
      const { rows } = await beside.query<{ pid: number }>("select pg_backend_pid() as pid");
      const asked = expect(beside.query("select pg_sleep(600)")).rejects.toThrow();
      // The server cannot be told: what is waited for is the time it is given.
      silence();
      const from = performance.now();
      over.abort();
      await asked;
      await beside.end();
      expect(performance.now() - from).toBeGreaterThan(290);
      await drizzleOf(testDatabase.database).execute(
        sql`select pg_terminate_backend(${rows[0]?.pid ?? 0})`,
      );
    }));

  it("leaves nothing with the time of its process once it is gone, a pool's neither", async () => {
    const over = new AbortController();
    const listening = () => getEventListeners(over.signal, "abort").length;
    const { connectionString } = testDatabase;
    const beside = await openClient({
      connectionString,
      ca: undefined,
      applicationName: "console-beside",
      statementMs: 0,
      over: over.signal,
    });
    expect(listening()).toBeGreaterThan(0);
    await beside.end();
    await vi.waitFor(() => expect(listening()).toBe(0), { timeout: 30_000 });

    const name = "console-come-and-gone";
    const database = createDatabase({ connectionString, applicationName: name, over: over.signal });
    const pool = listening();
    await reached(database);
    expect(listening()).toBe(pool + 1);
    await drizzleOf(testDatabase.database).execute(
      sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${name}`,
    );
    await vi.waitFor(() => expect(listening()).toBe(pool), { timeout: 30_000 });
    await database.close();
    expect(listening()).toBe(0);
  });
});

describe("the pool", () => {
  it("says how many connections it opens at most, ten unless told", async () => {
    expect(testDatabase.database.maxConnections).toBe(4);
    const pool = createDatabase({ connectionString: testDatabase.connectionString });
    try {
      expect(pool.maxConnections).toBe(10);
    } finally {
      await pool.close();
    }
  });

  it("runs its sessions without JIT compilation (ADR-0277)", async () => {
    const database = createDatabase({ connectionString: testDatabase.connectionString });
    try {
      const shown = await drizzleOf(database).execute<{ jit: string }>(sql`show jit`);
      expect(shown.rows).toEqual([{ jit: "off" }]);
    } finally {
      await database.close();
    }
  });

  it("fails the transaction whose session the server ended while it waited, and goes on", async () => {
    const database = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 2,
      idleInTransactionMs: 200,
    });
    try {
      // Idle in the transaction past its bound: the server ends the session under it. Without a
      // listener on the checked-out client, that ended the process.
      await expect(
        drizzleOf(database).transaction(async (tx) => {
          await tx.execute(sql`select 1`);
          await sleep(1_000);
        }),
        // What the database said, and not the pool of a client given back twice: it went back as
        // its session ended, long before whoever held it was done.
      ).rejects.toThrow("Failed query");
      expect(await database.ping()).toBe(true);
    } finally {
      await database.close();
    }
  });

  it("has the server say that a statement ran past its bound, and goes on with the transaction", async () => {
    const database = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 1,
      statementTimeoutMs: 1_000,
      connectTimeoutMs: 60_000,
    });
    try {
      await drizzleOf(database).transaction(async (tx) => {
        // Ended by the server, `query_canceled`, before the process gives up waiting for it.
        await expect(
          tx.transaction((inner) => inner.execute(sql`select pg_sleep(60)`)),
        ).rejects.toMatchObject({ cause: { code: "57014" } });
        // Refused, it was answered: only a connection that answers nothing is let go.
        expect((await tx.execute(sql`select 1 as one`)).rows).toEqual([{ one: 1 }]);
      });
    } finally {
      await database.close();
    }
  });

  it("tells a question that failed for time alone from any other", async () => {
    const database = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 1,
      statementTimeoutMs: 1_000,
      connectTimeoutMs: 300,
    });
    const asked = async (what: SQL): Promise<unknown> =>
      await drizzleOf(database)
        .execute(what)
        .then(
          () => "answered",
          (error: unknown) => error,
        );
    try {
      expect(await asked(sql`select 1`)).toBe("answered");
      // The one connection is at a statement that runs past its bound; the next question waits for
      // it longer than it may.
      const [long, behind] = await Promise.all([
        asked(sql`select pg_sleep(60)`),
        asked(sql`select 1`),
      ]);
      expect([tookTooLong(long), tookTooLong(behind)]).toEqual([true, true]);
      for (const other of [
        await asked(sql`select 1 / 0`),
        await asked(sql`select nothing`),
        new Error("canceling statement"),
        undefined,
      ]) {
        expect(tookTooLong(other)).toBe(false);
      }
    } finally {
      await database.close();
    }
  });
});

// A process told to stop waits for what is under way, and not for longer than it may.
describe("a pool whose holder may wait no longer", () => {
  const LOCKED = 7_531;
  /** The sessions of the pool under test, and how many of them wait for the lock. */
  const sessions = async (name: string): Promise<{ all: number; waiting: number }> => {
    const { rows } = await drizzleOf(testDatabase.database).execute<{
      all: number;
      waiting: number;
    }>(
      sql`select count(*)::int as all, count(*) filter (where wait_event_type = 'Lock')::int as waiting from pg_stat_activity where application_name = ${name}`,
    );
    return rows[0] ?? { all: -1, waiting: -1 };
  };

  it("cuts off what is asked on it, at the server too, undoes a transaction and takes nothing more", async () => {
    const over = new AbortController();
    const name = "console-cut-off";
    const database = createDatabase({
      connectionString: testDatabase.connectionString,
      applicationName: name,
      maxConnections: 3,
      over: over.signal,
    });
    const db = drizzleOf(database);
    // Holds the lock, idle in its transaction, for as long as a busy machine takes over the rest.
    const holder = createDatabase({
      connectionString: testDatabase.connectionString,
      idleInTransactionMs: 120_000,
    });
    await drizzleOf(holder).execute(sql`create table cut_off (id int)`);
    await drizzleOf(holder).transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${LOCKED})`);
      // Each waits without a bound of its own: nothing but its end at the server ends it.
      const waits = (first: (own: Transaction) => Promise<unknown>): Promise<void> =>
        db.transaction(async (own) => {
          await own.execute(sql`set local lock_timeout = 0`);
          await own.execute(sql`set local statement_timeout = 0`);
          await first(own);
          await own.execute(sql`select pg_advisory_xact_lock(${LOCKED})`);
        });
      const failed = Promise.allSettled([
        waits(() => Promise.resolve()),
        waits((own) => own.execute(sql`insert into cut_off values (1)`)),
      ]);
      await vi.waitFor(async () => expect(await sessions(name)).toMatchObject({ waiting: 2 }), {
        timeout: 30_000,
      });
      const closing = database.close();
      over.abort();
      expect((await failed).map((one) => one.status)).toEqual(["rejected", "rejected"]);
      await closing;
      await vi.waitFor(async () => expect(await sessions(name)).toEqual({ all: 0, waiting: 0 }), {
        timeout: 30_000,
      });
    });
    const { rows } = await drizzleOf(holder).execute(sql`select id from cut_off`);
    expect(rows).toEqual([]);
    await holder.close();
    expect(await database.ping()).toBe(false);
  });
});

/**
 * Waits until the pool reaches its server. Asked again where it does not: a connection is waited
 * for five seconds, which one of a machine with other work may take, and a pool that lost its
 * place for good never answers.
 */
const reached = (database: Database): Promise<void> =>
  vi.waitFor(async () => expect(await database.ping()).toBe(true), { timeout: 60_000 });

// A server that failed over, or a gateway that forgot the connection: neither side is told, and
// what was asked is answered by nobody.
describe("a connection that dies without a word", () => {
  it("fails the question asked on it, and the next is asked on another", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, forget }) => {
      const database = createDatabase({
        connectionString,
        maxConnections: 1,
        statementTimeoutMs: 500,
      });
      try {
        await reached(database);
        forget();
        // Within the server's bound on a statement and a little more: unbounded, it ends with
        // the test's own time.
        await expect(drizzleOf(database).execute(sql`select 1`)).rejects.toThrow();
        await reached(database);
        expect(made()).toBeGreaterThan(1);
      } finally {
        await database.close();
      }
    }));

  it("gives its place to whoever waits for it", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, forget }) => {
      const database = createDatabase({
        connectionString,
        maxConnections: 1,
        statementTimeoutMs: 500,
        connectTimeoutMs: 60_000,
      });
      try {
        await reached(database);
        forget();
        const [first, second] = await Promise.allSettled([
          drizzleOf(database).execute(sql`select 1`),
          // Asked while the first is waited for, it waits for the one place there is.
          drizzleOf(database).execute(sql`select 2`),
        ]);
        expect([first.status, second.status]).toEqual(["rejected", "fulfilled"]);
        expect(made()).toBeGreaterThan(1);
      } finally {
        await database.close();
      }
    }));

  it("fails the transaction on it at once, and is handed to nobody after", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, forget }) => {
      const database = createDatabase({
        connectionString,
        maxConnections: 1,
        statementTimeoutMs: 500,
      });
      try {
        await reached(database);
        let failed = Number.NaN;
        await expect(
          drizzleOf(database).transaction(async (tx) => {
            await tx.execute(sql`select 1`);
            forget();
            await tx.execute(sql`select 2`).catch((error: unknown) => {
              failed = performance.now();
              throw error;
            });
          }),
        ).rejects.toThrow();
        // One wait and not two: the transaction's own `rollback` is asked on the same connection,
        // and would wait behind the same silence for as long again, five seconds and more.
        expect(performance.now() - failed).toBeLessThan(4_000);
        await reached(database);
        await drizzleOf(database).transaction(async (tx) => {
          await tx.execute(sql`select 3`);
        });
        expect(made()).toBeGreaterThan(1);
      } finally {
        await database.close();
      }
    }));

  it("keeps no place in the pool where a transaction could not so much as begin on it", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, forget }) => {
      const database = createDatabase({
        connectionString,
        maxConnections: 1,
        statementTimeoutMs: 500,
      });
      await reached(database);
      forget();
      await expect(
        drizzleOf(database).transaction(async (tx) => {
          await tx.execute(sql`select 1`);
        }),
      ).rejects.toThrow("Failed query: begin");
      // Its one place is free for another connection, and the pool closes, waiting for nobody.
      await reached(database);
      expect(made()).toBeGreaterThan(1);
      const left = await Promise.race([
        database.close().then(() => "closed"),
        sleep(20_000, "still open", { ref: false }),
      ]);
      expect(left).toBe("closed");
    }));

  it("is hung up on where the time of its process is over, whatever is asked on it, and none is made again", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, forget }) => {
      const over = new AbortController();
      const database = createDatabase({ connectionString, maxConnections: 2, over: over.signal });
      expect(await database.ping()).toBe(true);
      forget();
      // Unbounded but by the pool's own, twenty seconds: longer than whoever ends has.
      const asked = drizzleOf(database).execute(sql`select 1`);
      const refused = expect(asked).rejects.toThrow();
      const began = performance.now();
      over.abort();
      await refused;
      await database.close();
      expect(performance.now() - began).toBeLessThan(5_000);
      expect(await database.ping()).toBe(false);
      // One beside the pool's, at most: it has the server end the session that was hung up on.
      expect(made()).toBeLessThanOrEqual(2);
      const before = made();
      // A pool opened after it makes none either.
      const late = createDatabase({ connectionString, over: over.signal });
      expect(await late.ping()).toBe(false);
      await late.close();
      expect(made()).toBe(before);
    }));

  it("is hung up on where its goodbye is not answered, and keeps no process", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, forget }) => {
      const { Client } = answeredWithin(500);
      const client = new Client({ connectionString });
      await client.connect();
      forget();
      // Ends with the socket, which a client of the driver's own keeps for as long as the
      // system goes on asking whether anybody is there.
      const left = await Promise.race([
        client.end().then(() => "hung up"),
        sleep(20_000, "still there", { ref: false }),
      ]);
      expect(left).toBe("hung up");
    }));
});
