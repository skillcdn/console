import { type AddressInfo, connect, createServer, type Socket } from "node:net";
import process from "node:process";
import { sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

/**
 * A gateway in front of the database, as one stands on a cloud: it passes on what is said, until
 * it forgets the connections there are, of which neither side is told.
 */
async function gatewayOf(work: (gateway: Gateway) => Promise<void>) {
  const { hostname, port } = new URL(testDatabase.connectionString);
  const sockets = new Set<Socket>();
  let forgotten = new Set<Socket>();
  let made = 0;
  let asked = 0;
  const server = createServer((from) => {
    made += 1;
    const to = connect(Number(port || 5432), hostname);
    for (const [one, another] of [
      [from, to],
      [to, from],
    ] as const) {
      sockets.add(one);
      one.on("data", (said) => {
        if (!forgotten.has(one)) {
          asked += one === from && said.includes("select 1") ? 1 : 0;
          another.write(said);
        }
      });
      one.on("close", () => another.destroy());
      one.on("error", () => another.destroy());
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = new URL(testDatabase.connectionString);
  address.hostname = "127.0.0.1";
  address.port = String((server.address() as AddressInfo).port);
  try {
    await work({
      connectionString: address.href,
      made: () => made,
      asked: () => asked,
      forget: () => {
        forgotten = new Set(sockets);
      },
      open: () => [...sockets].filter((socket) => !socket.destroyed).length,
    });
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  }
}
interface Gateway {
  readonly connectionString: string;
  /** How many connections were made through it. */
  made(): number;
  /** How often a connection was asked whether it is there. */
  asked(): number;
  forget(): void;
  /** How many ends of a connection are open. */
  open(): number;
}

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
    await vi.waitFor(() => expect(said).toEqual(["nudge:", "agent:every"]), 10_000);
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
      await vi.waitFor(() => expect(said).toEqual(["nudge:plugin:leave", "agent:an-account"]));
    }));

  it("comes back once its connection is lost, says that something may have been missed, and hears again", () =>
    listening(async (said) => {
      for (let time = 0; time < 2; time += 1) {
        expect(await connections(true)).toBe(1);
        await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every"]), 10_000);
        said.length = 0;
        await nudge(EVENTS_CHANNEL, "after");
        await vi.waitFor(() => expect(said).toEqual(["nudge:after"]));
        said.length = 0;
      }
    }));

  it("is over once it is closed, with no connection left and none made again", () =>
    listening(async (said, listener) => {
      await listener.close();
      await vi.waitFor(async () => expect(await connections()).toBe(0));
      await nudge(EVENTS_CHANNEL, "too late");
      expect(await connections()).toBe(0);
      expect(said).toEqual([]);
    }));

  it("is over as well where it is closed while its connection is being made", () =>
    gatewayOf(async ({ connectionString, made, open }) => {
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

  it("comes back as well where its connection was dropped without a word", () =>
    gatewayOf(({ connectionString, made, asked, forget }) =>
      listening(
        async (said) => {
          // Asked now and then whether it is there, one that answers is let be.
          await vi.waitFor(() => expect(asked()).toBeGreaterThan(2), 10_000);
          expect([made(), said]).toEqual([1, []]);
          forget();
          await nudge(EVENTS_CHANNEL, "never heard");
          await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every"]), 10_000);
          expect(made()).toBeGreaterThan(1);
          await nudge(EVENTS_CHANNEL, "after");
          await vi.waitFor(() => expect(said).toEqual(["missed", "agent:every", "nudge:after"]));
        },
        { connectionString, askEveryMs: 50, answerWithinMs: 1000 },
      ),
    ));
});
