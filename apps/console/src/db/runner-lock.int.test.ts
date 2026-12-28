import process from "node:process";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { gatewayOf } from "../testing/gateway.js";
import { drizzleOf } from "./client.js";
import { type RunnerLock, type RunnerLockOptions, takeRunnerLock } from "./runner-lock.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

// The lock one process of the runner role has at a time (ADR-0380): one that waits has it as the
// holder ends, however it ends, and a holder whose connection is gone hears of it. Needs
// PostgreSQL.

let testDatabase: TestDatabase;
beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
});
afterAll(async () => {
  await testDatabase?.drop();
});

const within = { timeout: 60_000, interval: 20 };
const NEVER = new Promise<never>(() => undefined);
const take = (options: Partial<RunnerLockOptions> = {}): Promise<RunnerLock | undefined> =>
  takeRunnerLock({
    connectionString: testDatabase.connectionString,
    logger: pino({ level: "silent" }),
    stopped: NEVER,
    askAgainMs: 20,
    lookEveryMs: 50,
    ...options,
  });
/** The sessions at the lock, the holder's and those of who waits; ended by the server where `end` says so. */
const sessions = async (end = false): Promise<number> => {
  const { rows } = await drizzleOf(testDatabase.database).execute(sql`
    select case when ${end} then pg_terminate_backend(pid) end from pg_stat_activity
    where application_name = 'console-runner-lock' and datname = current_database()`);
  return rows.length;
};
const held = async (lock: Promise<RunnerLock | undefined>): Promise<RunnerLock> => {
  const one = await lock;
  if (one === undefined) {
    throw new Error("the lock was not taken");
  }
  return one;
};

describe("the lock of the role that runs accounts at the console", () => {
  it("is one process's: another waits, and has it once the first gives it up", async () => {
    const first = await held(take());
    expect(first.waited).toBe(false);
    let second: RunnerLock | undefined;
    const said: string[] = [];
    const logger = pino({ level: "info" }, { write: (line: string) => void said.push(line) });
    const waiting = take({ logger }).then((lock) => {
      second = lock;
    });
    await vi.waitFor(() => expect(said.join("")).toContain("this one waits for it"), within);
    expect(await sessions()).toBe(2);
    // Asked many times over, it is not given while it is held.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(second).toBeUndefined();
    await first.release();
    await first.lost;
    await waiting;
    expect(second?.waited).toBe(true);
    await second?.release();
    await vi.waitFor(async () => expect(await sessions()).toBe(0), within);
  });

  it("goes to the next as the connection of its holder ends, and the holder hears that it is lost", async () => {
    const first = await held(take());
    expect(await sessions(true)).toBe(1);
    await first.lost;
    const second = await held(take());
    await second.release();
  });

  it("is lost as well where the connection says nothing any more", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, asked, forget }) => {
      const lock = await held(take({ connectionString, answerWithinMs: 500 }));
      let lost = false;
      void lock.lost.then(() => {
        lost = true;
      });
      await vi.waitFor(() => expect(asked()).toBeGreaterThan(2), within);
      expect(lost).toBe(false);
      forget();
      await vi.waitFor(() => expect(lost).toBe(true), within);
    }));

  it("is waited for no longer once the process is asked to stop, with nothing left at the database", async () => {
    const first = await held(take());
    let stop = (): void => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const waiting = take({ stopped });
    await vi.waitFor(async () => expect(await sessions()).toBe(2), within);
    stop();
    expect(await waiting).toBeUndefined();
    await first.release();
    await vi.waitFor(async () => expect(await sessions()).toBe(0), within);
    // Nor where it was to begin with a database that is away.
    const said: string[] = [];
    const away = take({
      connectionString: "postgres://nobody:nothing@127.0.0.1:1/none",
      stopped: new Promise((resolve) => setTimeout(resolve, 300)),
      logger: pino({ level: "warn" }, { write: (line: string) => void said.push(line) }),
    });
    expect(await away).toBeUndefined();
    expect(said.join("")).toContain("the lock of the runner role could not be asked for");
  });
});
