import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gatewayOf } from "../testing/gateway.js";
import { answeredWithin, createDatabase, drizzleOf } from "./client.js";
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
      ).rejects.toThrow();
      expect(await database.ping()).toBe(true);
    } finally {
      await database.close();
    }
  });
});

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
        expect(await database.ping()).toBe(true);
        forget();
        // Within the server's bound on a statement and a little more: unbounded, it ends with
        // the test's own time.
        await expect(drizzleOf(database).execute(sql`select 1`)).rejects.toThrow();
        expect(await database.ping()).toBe(true);
        expect(made()).toBe(2);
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
        await drizzleOf(database).transaction(async (tx) => {
          await tx.execute(sql`select 3`);
        });
        expect(made()).toBe(2);
      } finally {
        await database.close();
      }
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
