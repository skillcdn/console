import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { gatewayOf } from "../testing/gateway.js";
import { drizzleOf } from "./client.js";
import { type EventListener, type EventListenerOptions, startEventListener } from "./listener.js";
import { AGENTS_CHANNEL } from "./queries/agent-runners.js";
import { EVENTS_CHANNEL } from "./queries/events.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./testing.js";

// The connection that listens for what other processes changed: what it hands on, and what
// becomes of it as its connection is lost. Needs PostgreSQL.

let testDatabase: TestDatabase;
beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
});
afterAll(async () => {
  await testDatabase?.drop();
});

const nudge = (channel: string, payload: string) =>
  drizzleOf(testDatabase.database).execute(sql`select pg_notify(${channel}, ${payload})`);
/** The listeners' connections to the test's own database; ended by the server where `end` says so. */
const connections = async (end = false): Promise<number> => {
  const { rows } = await drizzleOf(testDatabase.database).execute(sql`
    select case when ${end} then pg_terminate_backend(pid) end from pg_stat_activity
    where application_name = 'console-listener' and datname = current_database()`);
  return rows.length;
};

/** A listener, listening, and in order what it said: a nudge, that some were missed, an account's. */
async function listening(
  work: (said: string[], listener: EventListener) => Promise<void>,
  options: Partial<EventListenerOptions> = {},
) {
  const said: string[] = [];
  const listener = startEventListener({
    connectionString: testDatabase.connectionString,
    logger: pino({ level: "silent" }),
    reconnectDelayMs: 20,
    onNudge: (payload) => void said.push(`nudge:${payload}`),
    onMissed: () => void said.push("missed"),
    onAgentNudge: (account) => void said.push(`agent:${account ?? "every"}`),
    ...options,
  });
  try {
    // Connected, it has everyone look once: what came before it listened is found by asking.
    await vi.waitFor(() => expect(said).toEqual(["nudge:", "agent:every"]), 20_000);
    said.length = 0;
    await work(said, listener);
  } finally {
    await listener.close();
  }
}

describe("the listener of what other processes changed", () => {
  it("hands on what each channel says", () =>
    listening(async (said) => {
      await nudge(EVENTS_CHANNEL, "plugin:leave");
      await nudge(AGENTS_CHANNEL, "an-account");
      await vi.waitFor(() => expect(said).toEqual(["nudge:plugin:leave", "agent:an-account"]), {
        timeout: 20_000,
      });
    }));

  it("comes back once its connection is lost, says that something may have been missed, and hears again", () =>
    listening(async (said) => {
      for (let time = 0; time < 2; time += 1) {
        expect(await connections(true)).toBe(1);
        await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every"]), 10_000);
        said.length = 0;
        await nudge(EVENTS_CHANNEL, "after");
        await vi.waitFor(() => expect(said).toEqual(["nudge:after"]), { timeout: 20_000 });
        said.length = 0;
      }
    }));

  it("is over once it is closed, with no connection left and none made again", () =>
    listening(async (said, listener) => {
      await listener.close();
      await vi.waitFor(async () => expect(await connections()).toBe(0), { timeout: 20_000 });
      await nudge(EVENTS_CHANNEL, "too late");
      expect(await connections()).toBe(0);
      expect(said).toEqual([]);
    }));

  it("is over as well where it is closed while its connection is being made", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, made, open }) => {
      const said: string[] = [];
      const listener = startEventListener({
        connectionString,
        logger: pino({ level: "silent" }),
        reconnectDelayMs: 20,
        askEveryMs: 20,
        onNudge: (payload) => void said.push(payload),
        onMissed: () => void said.push("missed"),
      });
      await listener.close();
      await vi.waitFor(() => expect([made(), open()]).toEqual([1, 0]), 5_000);
      expect(said).toEqual([]);
    }));

  it("is over as well where it is closed after its connection died and nobody was told", () =>
    gatewayOf(testDatabase.connectionString, ({ connectionString, forget }) =>
      listening(
        async (_said, listener) => {
          // Nothing is under way on it, as nearly always, and it is not asked again before the end.
          forget();
          const left = await Promise.race([
            listener.close().then(() => "closed"),
            sleep(30_000, "still open", { ref: false }),
          ]);
          expect(left).toBe("closed");
        },
        { connectionString, askEveryMs: 3_600_000 },
      ),
    ));

  it("is over at once, whatever the server says, where the time of its process is over", () =>
    gatewayOf(testDatabase.connectionString, async ({ connectionString, forget }) => {
      const over = new AbortController();
      const said: string[] = [];
      const listener = startEventListener({
        connectionString,
        logger: pino({ level: "silent" }),
        onNudge: (payload) => void said.push(payload),
        over: over.signal,
      });
      await vi.waitFor(() => expect(said).toEqual([""]), 20_000);
      forget();
      over.abort();
      // A goodbye alone is waited for longer than this.
      const began = performance.now();
      await listener.close();
      expect(performance.now() - began).toBeLessThan(2_000);
    }));

  it("comes back as well where its connection was dropped without a word", () =>
    gatewayOf(testDatabase.connectionString, ({ connectionString, made, asked, forget }) =>
      listening(
        async (said) => {
          // It waits five seconds for an answer: on a machine full of other tests one second is not
          // enough, and a connection that was there all the while would be made again.
          // Asked now and then whether it is there, one that answers is let be.
          await vi.waitFor(() => expect(asked()).toBeGreaterThan(2), 30_000);
          expect([made(), said]).toEqual([1, []]);
          forget();
          await nudge(EVENTS_CHANNEL, "never heard");
          await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every"]), 30_000);
          expect(made()).toBeGreaterThan(1);
          await nudge(EVENTS_CHANNEL, "after");
          await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every", "nudge:after"]), {
            timeout: 20_000,
          });
        },
        { connectionString, askEveryMs: 50, answerWithinMs: 5000 },
      ),
    ));
});
