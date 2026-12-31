import process from "node:process";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config/config.js";
import { drizzleOf } from "../db/client.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { createHostedHost, whileHeld } from "./host.js";

// What a process of the runner role does with its lock (ADR-0380): it works while it has it and
// at no other time, whatever becomes of the lock, of the start of its work and of the process
// beside it. Needs PostgreSQL.

let testDatabase: TestDatabase;
beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
});
afterAll(async () => {
  await testDatabase?.drop();
});

const within = { timeout: 60_000, interval: 20 };
const endLocks = () =>
  drizzleOf(testDatabase.database).execute(sql`
    select pg_terminate_backend(pid) from pg_stat_activity
    where application_name = 'console-runner-lock' and datname = current_database()`);

/** A process of the role, by what it did with its lock, in order; `fails` begins of it fail first. */
function process_(name: string, log: string[], fails = 0) {
  let stop = (_signal: string): void => undefined;
  const stopped = new Promise<string>((resolve) => {
    stop = resolve;
  });
  let failing = fails;
  const over = whileHeld({
    lock: {
      connectionString: testDatabase.connectionString,
      askAgainMs: 20,
      lookEveryMs: 50,
    },
    logger: pino({ level: "silent" }),
    stopped,
    settleMs: 100,
    startAgainMs: 50,
    begin: async () => {
      if (failing > 0) {
        failing -= 1;
        log.push(`${name} fails`);
        throw new Error("no database yet");
      }
      log.push(`${name} begins`);
      return {
        cut: () => void log.push(`${name} cuts`),
        close: async () => {
          await new Promise((resolve) => setTimeout(resolve, 30));
          log.push(`${name} closed`);
        },
      };
    },
  });
  return {
    over,
    stop: async () => {
      stop("SIGTERM");
      await over;
    },
  };
}

describe("what every account at the console is run with", () => {
  it("reaches no address of the console's own network where an account names one, with no word of a test", async () => {
    const { elsewhere } = await createHostedHost(
      loadConfig({ DATABASE_URL: testDatabase.connectionString }, () => {
        throw new Error("no file is read");
      }),
      pino({ level: "silent" }),
    );
    for (const url of ["https://127.0.0.1:9/api/v1/me", "https://10.0.0.1/"]) {
      await expect(elsewhere(url)).rejects.toThrow("the host is at no public address");
    }
    await expect(elsewhere("http://one.example/")).rejects.toThrow("none that is asked from here");
  });
});

describe("a process of the role that runs accounts at the console", () => {
  it("works alone: the next begins once the one before has let go of everything", async () => {
    const log: string[] = [];
    const one = process_("one", log);
    await vi.waitFor(() => expect(log).toEqual(["one begins"]), within);
    const two = process_("two", log);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(log).toEqual(["one begins"]);
    await one.stop();
    await vi.waitFor(() => expect(log).toEqual(["one begins", "one closed", "two begins"]), within);
    await two.stop();
    expect(log.at(-1)).toBe("two closed");
  });

  it("cuts what is under way as it loses the lock, closes, and begins again once it has it", async () => {
    const log: string[] = [];
    const one = process_("one", log);
    await vi.waitFor(() => expect(log).toEqual(["one begins"]), within);
    await endLocks();
    await vi.waitFor(
      () => expect(log).toEqual(["one begins", "one cuts", "one closed", "one begins"]),
      within,
    );
    await one.stop();
  });

  it("begins again where its work could not be begun, and gives the lock up between", async () => {
    const log: string[] = [];
    const one = process_("one", log, 2);
    await vi.waitFor(() => expect(log).toEqual(["one fails", "one fails", "one begins"]), within);
    await one.stop();
    expect(log.at(-1)).toBe("one closed");
  });

  it("ends while it waits for the lock, or to settle, with nothing begun", async () => {
    const log: string[] = [];
    const one = process_("one", log);
    await vi.waitFor(() => expect(log).toEqual(["one begins"]), within);
    const two = process_("two", log);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await two.stop();
    await one.stop();
    expect(log).toEqual(["one begins", "one closed"]);
  });
});
