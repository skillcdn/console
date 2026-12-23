import { projectPath, REST_ROUTES, restEventsSchema } from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database, drizzleOf } from "./db/client.js";
import {
  highestCommitted,
  holdEventOrder,
  settledEnd,
  settledEndOrRefused,
} from "./db/queries/event-order.js";
import {
  emitPluginEvent,
  emittedBeyond,
  listPluginEventsOf,
  newestPluginEventOf,
} from "./db/queries/plugin-board.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { apiOf, boardOf, tail, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness } from "./testing/harness.js";

// What is told where several processes serve one board, and where the database under them is put
// back from a copy: each process knows the feed's settled end (ADR-0125) as far as it saw it.

const OPTIONS = { providers: [createFixtureProvider()], admins: ["alice"] };
const h = boardOf(process.env.TEST_DATABASE_URL, {
  ...OPTIONS,
  live: true,
  feed: { gatherMs: 20, restMs: 50, heartbeatMs: 150, pollMs: 60_000 },
});
/** Another process of the deployment: a pool of its own, with what it knows of the feed. */
let elsewhere: Database;
let other: Harness;
let alice: string;
let workspaceId: string;
const WEB = projectPath("web");
const { createTask, latestEventIn } = workIn(h, WEB);

/** What a process answers of the project's events. */
const eventsAfter = (process: Pick<Harness, "request" | "signIn">, query: string) =>
  apiOf(process).readAs(restEventsSchema, alice, `${WEB}/events?${query}`);

/** A change somewhere else that holds the order of a feed until it is called: its writer is under way. */
async function underWay(stream: "console" | "plugin"): Promise<() => Promise<void>> {
  let holds: () => void = () => {};
  let end: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    holds = resolve;
  });
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  const done = drizzleOf(h.database).transaction(async (tx) => {
    await holdEventOrder(tx, stream);
    holds();
    await ended;
  });
  await held;
  return async () => {
    end();
    await done;
  };
}

beforeAll(async () => {
  elsewhere = createDatabase({
    connectionString: h.testDatabase.connectionString,
    maxConnections: 4,
  });
  other = createHarness({ ...h.testDatabase, database: elsewhere }, OPTIONS);
  alice = await h.signIn("alice");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  workspaceId = (await ensureWorkspace(h.database, { name: "Acme", now: new Date() })).id;
});

afterAll(async () => {
  await other?.close();
  await elsewhere?.close();
});

describe("a board that several processes serve", () => {
  it("is said to be behind where one of them cannot tell yet what another told of", async () => {
    await createTask(alice, { title: "Before" });
    const before = await latestEventIn(alice);
    expect(await eventsAfter(other, `after=${before}&tasks=true`)).toEqual({
      items: [],
      more: false,
      tasks: [],
    });
    const { id } = await createTask(alice, { title: "Told by the first" });
    // The first process saw it settle, and tells its windows; then a change of another project.
    expect(await latestEventIn(alice)).toBeGreaterThan(before);
    const end = await underWay("console");
    try {
      const behind = await eventsAfter(other, `after=${before}&tasks=true`);
      expect(behind).toEqual({ items: [], more: false, tasks: [], behind: true });
      expect(await eventsAfter(other, "latest=true")).toMatchObject({ behind: true });
      // Of a thing nothing more happened to, there is nothing to ask again for.
      expect(await eventsAfter(other, `latest=true&goal=${id}`)).not.toHaveProperty("behind");
      expect(await eventsAfter(h, `after=${before}`)).not.toHaveProperty("behind");
    } finally {
      await end();
    }
    const now = await eventsAfter(other, `after=${before}&tasks=true`);
    expect(now.tasks?.map((task) => task.title)).toEqual(["Told by the first"]);
    expect(now).not.toHaveProperty("behind");
  });

  it("says so of a plugin's own events too", async () => {
    const emit = (key: string) =>
      emitPluginEvent(h.database, {
        workspaceId,
        key,
        kind: "ping",
        data: null,
        now: new Date(),
      });
    /** What the second process answers a frame of the plugin that read up to `after`. */
    const read = async (key: string, after: number) => {
      const through = await settledEndOrRefused(elsewhere, "plugin");
      const page = { after, limit: 50 };
      return {
        ids: (await listPluginEventsOf(elsewhere, workspaceId, key, page, through)).items.map(
          (event) => event.id,
        ),
        newest: await newestPluginEventOf(elsewhere, workspaceId, key, through),
        behind: await emittedBeyond(elsewhere, workspaceId, key, through),
      };
    };
    const first = await emit("hello");
    expect(await read("hello", 0)).toEqual({ ids: [first], newest: first, behind: false });
    const second = await emit("hello");
    const end = await underWay("plugin");
    try {
      expect(await read("hello", first)).toEqual({ ids: [], newest: first, behind: true });
      expect(await read("another", 0)).toMatchObject({ behind: false });
    } finally {
      await end();
    }
    expect(await read("hello", first)).toEqual({ ids: [second], newest: second, behind: false });
  });
});

describe("a database put back from a copy under a process that runs", () => {
  it("is read and told of from where it stands then", async () => {
    await createTask(alice, { title: "In the copy" });
    const copied = await highestCommitted(h.database, "console");
    await createTask(alice, { title: "After the copy was made" });
    await createTask(alice, { title: "After it too" });
    const told = tail(await apiOf(h).get(alice, REST_ROUTES.changes));
    try {
      const beats = (text: string) => text.split("event: beat").length;
      const before = await told.until((text) => beats(text) > 1);
      const handle = drizzleOf(h.database);
      await handle.execute(sql`delete from events where id > ${copied}`);
      await handle.execute(
        sql`select setval(pg_get_serial_sequence('events', 'id')::regclass, ${copied})`,
      );
      expect(await settledEnd(h.database, "console")).toBe(copied);
      const since = await told.until((text) => beats(text) > beats(before) + 2);
      await createTask(alice, { title: "Since then" });
      expect((await eventsAfter(h, `after=${copied}`)).items.map((event) => event.id)).toEqual([
        copied + 1,
      ]);
      await told.until((text) => text.slice(since.length).includes("project:web"));
    } finally {
      await told.cancel();
    }
  });
});
