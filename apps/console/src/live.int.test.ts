import {
  agentPath,
  projectPath,
  REST_ROUTES,
  type RestChanges,
  restAgentSchema,
  restAgentsSchema,
  restChangesSchema,
  restEventsSchema,
  restMeSchema,
  restPersonSchema,
  restTaskSchema,
  restTasksSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, drizzleOf } from "./db/client.js";
import {
  accountsWatchedBy,
  listChangesSince,
  projectsSeenBy,
  tellPlugin,
} from "./db/queries/changes.js";
import { latestEventId, recordEvent } from "./db/queries/events.js";
import { projects, tasks } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// The names of what changed, as a window hears them while it is looked at (ADR-0316): what is
// told, to whom, and when the telling ends.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let bobId: string;
/** Two projects: one everyone of the workspace sees, one its members alone. */
const WEB = projectPath("web");
const VAULT = projectPath("vault");

/** The console's clock, which a test moves on. */
let ahead = 0;
const clock = { now: () => new Date(Date.now() + ahead) };

const OPTIONS = {
  clock,
  providers: [createFixtureProvider()],
  admins: ["alice"],
  listed: ["alice", "bob", "carol", "dana"],
  live: true,
};

const send = (cookie: string, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { cookie, origin: SIGN_IN_URL, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const done = async (answer: Promise<Response>) => {
  const response = await answer;
  expect(response.ok, await response.clone().text()).toBe(true);
  return response;
};
const meOf = async (cookie: string) => {
  const { person } = restMeSchema.parse(
    await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json(),
  );
  if (person === null) {
    throw new Error("the cookie carries nobody's session");
  }
  return person;
};
const writeTask = (path: string, title: string) =>
  done(send(alice, "POST", `${path}/tasks`, { title }));

interface Told {
  readonly event: string;
  readonly data: RestChanges;
}

/** A window's stream of names, read as it comes. */
function windowOf(response: Response) {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error("no body to read");
  }
  const decoder = new TextDecoder();
  const told: Told[] = [];
  let text = "";
  let ended = false;
  const reading = (async () => {
    for (;;) {
      const { done: over, value } = await reader.read();
      if (over) {
        break;
      }
      text += decoder.decode(value, { stream: true });
      const blocks = text.split("\n\n");
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        told.push({
          event: /^event: (.*)$/m.exec(block)?.[1] ?? "",
          data: restChangesSchema.parse(JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "")),
        });
      }
    }
    ended = true;
  })().catch(() => {
    ended = true;
  });
  const wait = async (what: string, is: () => boolean, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    while (!is()) {
      if (Date.now() > deadline) {
        throw new Error(`${what} did not come:\n${JSON.stringify(told)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  const names = () =>
    told.filter((one) => one.event === "changed").flatMap((one) => one.data.names);
  return {
    told,
    /** The names told since it opened, but for those of its greeting. */
    names,
    /** Waits until each of the names was told since it opened. */
    hears: (...wanted: readonly string[]) =>
      wait(wanted.join(", "), () => wanted.every((name) => names().includes(name))),
    /** Waits for two beats from now, before which whatever was to be told has been. */
    async beats() {
      const before = told.filter((one) => one.event === "beat").length;
      await wait("a beat", () => told.filter((one) => one.event === "beat").length >= before + 2);
    },
    ends: () => wait("the end", () => ended),
    get ended() {
      return ended;
    },
    async close() {
      await reader.cancel();
      await reading;
    },
  };
}

/** Opens a stream and waits for its greeting. */
async function open(headers: Record<string, string>, away?: number, harness = h) {
  const query = away === undefined ? "" : `?away=${away}`;
  const response = await harness.request(`${REST_ROUTES.changes}${query}`, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  expect(response.headers.get("x-accel-buffering")).toBe("no");
  const window = windowOf(response);
  await expect.poll(() => window.told[0]?.event).toBe("hello");
  expect(window.told[0]?.data.version).toMatch(/^\d+\.\d+\.\d+/);
  return window;
}

/** A stream that heard whatever the tests before did, and has it behind it. */
async function openQuiet(headers: Record<string, string>, harness = h) {
  const window = await open(headers, undefined, harness);
  await window.beats();
  window.told.length = 0;
  return window;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    ...OPTIONS,
    feed: { gatherMs: 20, restMs: 50, heartbeatMs: 150, pollMs: 60_000 },
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  bobId = (await meOf(bob)).id;
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  await h.project(alice, { key: "vault", name: "The vault", visibility: "private" });
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("the names of what changed", () => {
  it("are told as it changes, with nothing of what it says, and a beat between", async () => {
    const window = await openQuiet({ cookie: bob });
    await writeTask(WEB, "Wake the window");
    await window.hears("project:web");
    await window.beats();
    const changed = window.told.filter((one) => one.event === "changed");
    expect(changed).toEqual([{ event: "changed", data: { names: ["project:web"] } }]);
    expect(window.told.find((one) => one.event === "beat")?.data).toEqual({ names: [] });
    await window.close();
  });

  it("begin with what changed since the window last heard of anything, and a little before", async () => {
    await writeTask(WEB, "Written while the page was read");
    const first = await open({ cookie: bob });
    expect(first.told[0]?.data.names).toContain("project:web");
    await first.close();
    // Half an hour later, a window that was away for a minute and one that was for an hour.
    ahead += 30 * 60_000;
    const short = await open({ cookie: bob }, 60);
    expect(short.told[0]?.data).toMatchObject({ names: [], untold: [] });
    const long = await open({ cookie: bob }, 3_600);
    expect(long.told[0]?.data.names).toEqual(
      expect.arrayContaining(["people", "project:web", "projects"]),
    );
    expect(long.told[0]?.data.all).toBeUndefined();
    await short.close();
    await long.close();
  });

  it("are not looked for one by one where a window was away for more than so many changes", async () => {
    const [task] = await drizzleOf(testDatabase.database).select().from(tasks).limit(1);
    const workspaceId = task?.workspaceId ?? "";
    const through = await latestEventId(testDatabase.database, workspaceId);
    const since = (within: number, from: Date) =>
      listChangesSince(testDatabase.database, workspaceId, from, through, within);
    const whole = await since(1_000, new Date(0));
    expect(whole).toMatchObject({ far: false });
    expect(whole.items.length).toBeGreaterThan(3);
    expect(await since(3, new Date(0))).toMatchObject({ far: true });
    // Far is how much happened since, not how long ago it was.
    expect(await since(3, new Date(clock.now().getTime() + 1))).toEqual({ items: [], far: false });
  });

  it("say what is a member's own to that member alone", async () => {
    const bobs = await open({ cookie: bob });
    const carols = await openQuiet({ cookie: await h.signIn("carol") });
    const made = await done(send(bob, "POST", REST_ROUTES.tokens, { name: "a watcher" }));
    restTokenCreatedSchema.parse(await made.json());
    await bobs.hears("tokens");
    // A decision that waits for Bob.
    await done(
      send(alice, "POST", `${WEB}/decisions`, {
        question: "Which?",
        options: [{ label: "This" }, { label: "That" }],
        deciderId: bobId,
      }),
    );
    await bobs.hears("me", "project:web");
    await carols.beats();
    // To her it is another decision that waits in the project, which the list of them counts.
    expect(carols.names()).toEqual(["project:web", "projects"]);
    await bobs.close();
    await carols.close();
  });

  it("tell of an agent account whoever supervises it, and of a plugin nobody where there is none", async () => {
    const window = await open({ cookie: alice });
    const bobs = await open({ cookie: bob });
    const made = await done(
      send(alice, "POST", REST_ROUTES.agents, {
        host: "gh",
        login: "dana",
        handle: "mira",
        name: "Mira",
      }),
    );
    expect(restAgentSchema.parse(await made.json()).person.handle).toBe("mira");
    await window.hears("agents", "people");
    await done(
      send(alice, "POST", agentPath("mira", "signals"), { kind: "tell", text: "Good morning" }),
    );
    await window.hears("agent:mira");
    await drizzleOf(testDatabase.database).transaction((tx) => tellPlugin(tx, "hello"));
    await window.hears("plugin:hello");
    await bobs.beats();
    expect(bobs.names()).not.toContain("agent:mira");
    expect(bobs.names()).not.toContain("plugin:hello");
    await window.close();
    await bobs.close();
  });

  it("are gathered: a hundred changes at once are told in a few messages", async () => {
    const slower = createHarness(testDatabase, {
      ...OPTIONS,
      feed: { gatherMs: 200, restMs: 1_000, heartbeatMs: 25_000, pollMs: 60_000 },
    });
    try {
      const window = await open({ cookie: alice }, undefined, slower);
      const from = performance.now();
      await Promise.all(
        Array.from({ length: 100 }, (_, index) => writeTask(WEB, `Imported ${index}`)),
      );
      await window.hears("project:web");
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      const seconds = (performance.now() - from) / 1_000;
      const changed = window.told.filter((one) => one.event === "changed");
      expect(changed.length).toBeLessThanOrEqual(Math.ceil(seconds) + 1);
      await window.close();
    } finally {
      await slower.close();
    }
  }, 30_000);

  it("wait for a change numbered before another and committed after it (ADR-0125)", async () => {
    await writeTask(VAULT, "Slow to commit");
    const handle = drizzleOf(testDatabase.database);
    const [task] = await handle.select().from(tasks).where(eq(tasks.title, "Slow to commit"));
    if (task === undefined) {
      throw new Error("the task is not there");
    }
    const window = await openQuiet({ cookie: alice });
    let numbered: () => void = () => {};
    let commit: () => void = () => {};
    const wasNumbered = new Promise<void>((resolve) => {
      numbered = resolve;
    });
    const mayCommit = new Promise<void>((resolve) => {
      commit = resolve;
    });
    const slow = handle.transaction(async (tx) => {
      await recordEvent(tx, {
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        kind: "task.commented",
        actor: undefined,
        taskId: task.id,
        data: { number: task.number, title: task.title, excerpt: "Still to come", files: 0 },
        now: clock.now(),
      });
      numbered();
      await mayCommit;
    });
    try {
      await wasNumbered;
      // Numbered after it and committed before it: told of neither until both are there to read,
      // so that no page takes the feed for read as far as the second and misses the first.
      await writeTask(WEB, "Committed first");
      await window.beats();
      expect(window.names()).toEqual([]);
    } finally {
      commit();
      await slow;
    }
    await window.hears("project:vault", "project:web");
    await window.close();
  });

  it("refuses to say where the feed stands in a process that never saw it settle, so that no page begins from nothing (ADR-0125)", async () => {
    // Another process of the deployment: a pool of its own, which has read no feed yet.
    const database = createDatabase({
      connectionString: testDatabase.connectionString,
      maxConnections: 4,
    });
    const other = createHarness(
      { ...testDatabase, database },
      { providers: [createFixtureProvider()] },
    );
    const handle = drizzleOf(testDatabase.database);
    const [task] = await handle.select().from(tasks).where(eq(tasks.title, "Slow to commit"));
    if (task === undefined) {
      throw new Error("the task is not there");
    }
    let numbered: () => void = () => {};
    let commit: () => void = () => {};
    const wasNumbered = new Promise<void>((resolve) => {
      numbered = resolve;
    });
    const mayCommit = new Promise<void>((resolve) => {
      commit = resolve;
    });
    try {
      const cookie = await other.signIn("alice");
      const read = (query: string) =>
        other.request(`${VAULT}/events?${query}`, { headers: { cookie } });
      const slow = handle.transaction(async (tx) => {
        await recordEvent(tx, {
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          kind: "task.commented",
          actor: undefined,
          taskId: task.id,
          data: { number: task.number, title: task.title, excerpt: "Still under way", files: 0 },
          now: new Date(),
        });
        numbered();
        await mayCommit;
      });
      try {
        await wasNumbered;
        // An empty page would be taken for a feed with nothing in it: the page's stream would go
        // on from the beginning, and be sent the project's whole history. It is told to ask again.
        for (const query of ["latest=true", "after=0"]) {
          const refused = await read(query);
          expect(refused.status, query).toBe(503);
          expect(refused.headers.get("retry-after"), query).toBe("1");
          expect(await refused.json(), query).toMatchObject({ error: { code: "feed.unsettled" } });
        }
        const tasksRefused = await other.request(`${VAULT}/tasks?through=true`, {
          headers: { cookie },
        });
        expect(tasksRefused.status).toBe(503);
        // Nor does a stream begin, which could not say what its window has read already.
        const stream = await other.request(REST_ROUTES.changes, { headers: { cookie } });
        expect(stream.status).toBe(503);
        expect(await stream.json()).toMatchObject({ error: { code: "feed.unsettled" } });
        expect(other.feed.streams).toBe(0);
      } finally {
        commit();
        await slow;
      }
      // Once the writer has ended the feed is read as it stands.
      const shown = await read("latest=true");
      expect(shown.status).toBe(200);
      const { items } = (await shown.json()) as { items: { data: { excerpt?: string } }[] };
      expect(items.at(-1)?.data.excerpt).toBe("Still under way");
    } finally {
      commit();
      await other.close();
      await database.close();
    }
  }, 30_000);
});

describe("whom a name is told", () => {
  it("is not whoever may not see what it stands for, who is told nothing at all", async () => {
    const window = await openQuiet({ cookie: bob });
    await writeTask(VAULT, "Behind the door");
    await window.beats();
    // No message without names either: that something happened is told too.
    expect(window.told.filter((one) => one.event === "changed")).toEqual([]);
    await window.close();
  });

  it("is of many at once what a request of each is answered", async () => {
    const members = await Promise.all(
      ["alice", "bob", "carol", "dana"].map(async (login) => {
        const cookie = await h.signIn(login);
        return { cookie, id: (await meOf(cookie)).id };
      }),
    );
    const ids = members.map((member) => member.id);
    const [web, vault] = await drizzleOf(testDatabase.database)
      .select()
      .from(projects)
      .orderBy(desc(projects.key));
    const mira = members[3]?.id ?? "";
    const seen = await projectsSeenBy(testDatabase.database, ids, [web?.id ?? "", vault?.id ?? ""]);
    const watched = await accountsWatchedBy(testDatabase.database, ids, [mira]);
    for (const { cookie, id } of members) {
      const answered: string[] = [];
      for (const key of ["vault", "web"]) {
        if ((await h.request(projectPath(key), { headers: { cookie } })).ok) {
          answered.push(key);
        }
      }
      expect(seen.flatMap((one) => (one.personId === id ? [one.key] : [])).sort()).toEqual(
        answered,
      );
      const agents = restAgentsSchema.parse(
        await (await h.request(REST_ROUTES.agents, { headers: { cookie } })).json(),
      ).items;
      const supervises = agents.some((one) => one.person.id === mira && one.supervised);
      expect(watched.some((one) => one.personId === id)).toBe(supervises || id === mira);
    }
    expect(seen).toHaveLength(5);
    expect(watched.map((one) => one.handle)).toEqual(["mira", "mira"]);
  });

  it("is looked at again each time: a member taken off a project hears that, and then nothing of it", async () => {
    const window = await open({ cookie: bob });
    await done(send(alice, "POST", `${VAULT}/members`, { personId: bobId }));
    await window.hears("projects", "project:vault");
    await done(send(alice, "DELETE", `${VAULT}/members/${bobId}`));
    await window.beats();
    expect(window.told.at(-1)?.event).toBe("beat");
    const heard = window.names();
    expect(heard.filter((name) => name === "projects").length).toBeGreaterThanOrEqual(2);
    await writeTask(VAULT, "After Bob left");
    await window.beats();
    expect(window.names()).toEqual(heard);
    await window.close();
  });

  it("is an administrator only while they are one", async () => {
    await done(send(alice, "PATCH", `${REST_ROUTES.people}/${bobId}`, { role: "admin" }));
    const window = await open({ cookie: bob });
    await writeTask(VAULT, "For administrators");
    await window.hears("project:vault");
    await done(send(alice, "PATCH", `${REST_ROUTES.people}/${bobId}`, { role: "member" }));
    // What a member sees less of is read again.
    await window.hears("me", "projects", "people", "agents", "plugins");
    await window.beats();
    const heard = window.names();
    await writeTask(VAULT, "For administrators still");
    await window.beats();
    expect(window.names()).toEqual(heard);
    await window.close();
  });

  it("is nobody whose people are narrowed, where it is of people: they are told that they are not", async () => {
    const narrow = (peopleVisibility: string) =>
      done(send(alice, "PATCH", REST_ROUTES.workspace, { peopleVisibility }));
    await narrow("shared_projects");
    try {
      ahead += 60_000;
      const bobs = await open({ cookie: bob });
      const alices = await open({ cookie: alice });
      expect(bobs.told[0]?.data.untold).toEqual(["people", "teams", "agents"]);
      expect(alices.told[0]?.data.untold).toEqual([]);
      await bobs.beats();
      const heard = bobs.names();
      await done(send(alice, "POST", REST_ROUTES.teams, { key: "apart", name: "Apart" }));
      await alices.hears("teams");
      await bobs.beats();
      expect(bobs.names()).toEqual(heard);
      await bobs.close();
      await alices.close();
    } finally {
      await narrow("everyone");
    }
  });
});

describe("a project read by its number (ADR-0317)", () => {
  const read = async (path: string) =>
    await (await done(h.request(path, { headers: { cookie: bob } }))).json();
  const tasksOf = async (query: string) =>
    restTasksSchema.parse(await read(`${WEB}/tasks?${query}`));
  const eventsAfter = async (after: number, query = "") =>
    restEventsSchema.parse(await read(`${WEB}/events?after=${after}&tasks=true${query}`));
  const make = async (title: string) =>
    restTaskSchema.parse(await (await writeTask(WEB, title)).json());

  it("answers the tasks its events are about as they are now, those put away among them, and no other", async () => {
    const titled = await make("To be titled");
    const discussed = await make("To be discussed");
    const gone = await make("To be put away");
    await make("Left as it is");
    const { items, through } = await tasksOf("through=true");
    expect(items.map((task) => task.title)).toContain("Left as it is");
    const none = await eventsAfter(through ?? 0);
    expect(none).toEqual({ items: [], more: false, tasks: [] });
    await done(send(alice, "PATCH", `${WEB}/tasks/${titled.id}`, { title: "Titled" }));
    await done(send(alice, "PATCH", `${WEB}/tasks/${titled.id}`, { title: "Titled again" }));
    await done(send(alice, "POST", `${WEB}/tasks/${discussed.id}/comments`, { body: "Said." }));
    await done(send(alice, "POST", `${WEB}/tasks/${gone.id}/archive`));
    await done(send(alice, "POST", `${WEB}/goals`, { title: "No task's" }));
    const page = await eventsAfter(through ?? 0);
    expect(page.items.map((event) => event.kind)).toEqual([
      "task.updated",
      "task.updated",
      "task.commented",
      "task.archived",
      "goal.created",
    ]);
    expect(page.tasks?.map((task) => [task.title, task.archivedAt !== null])).toEqual([
      ["To be put away", true],
      ["To be discussed", false],
      ["Titled again", false],
    ]);
    // Asked for by nobody else: what an agent account reads of the feed is as it was.
    expect(await read(`${WEB}/events?after=${through}`)).not.toHaveProperty("tasks");
  });

  it("says of the decisions and the goals too which event they are no older than, where it is asked", async () => {
    await done(send(alice, "POST", `${WEB}/goals`, { title: "The last thing that happened" }));
    const { through } = await tasksOf("through=true");
    expect(through).toBeGreaterThan(0);
    for (const list of ["decisions?open=true", "goals?limit=1"]) {
      expect(await read(`${WEB}/${list}&through=true`)).toMatchObject({ through });
      expect(await read(`${WEB}/${list}`)).not.toHaveProperty("through");
    }
  });

  it("answers no tasks where the board is to be read whole: a page behind, or after a number never given", async () => {
    expect(await eventsAfter(0, "&limit=2")).not.toHaveProperty("tasks");
    expect(await eventsAfter(1_000_000_000)).toEqual({ items: [], more: false });
  });

  it("is read whole without passing over a task, whatever is put away between two pages", async () => {
    const all = (await tasksOf("through=true")).items;
    const first = await tasksOf("through=true&limit=3");
    const [newest] = first.items;
    await done(send(alice, "POST", `${WEB}/tasks/${newest?.id}/archive`));
    const second = await tasksOf(`before=${first.items.at(-1)?.number}`);
    expect([...first.items, ...second.items].map((task) => task.number)).toEqual(
      all.map((task) => task.number),
    );
    // What was put away meanwhile is among what happened after the first page's number.
    const after = await eventsAfter(first.through ?? 0);
    expect(after.tasks?.map((task) => task.id)).toEqual([newest?.id]);
  });
});

describe("the stream of names ends", () => {
  it("with the session it was opened with, ended elsewhere", async () => {
    const second = await h.signIn("bob");
    const window = await open({ cookie: second });
    const kept = await open({ cookie: bob });
    await done(send(bob, "DELETE", `${REST_ROUTES.sessions}/others`));
    await window.ends();
    expect(window.told.at(-1)).toEqual({ event: "end", data: { names: [] } });
    await kept.beats();
    expect(kept.ended).toBe(false);
    await kept.close();
  });

  it("with the token it was opened with, taken back", async () => {
    const made = restTokenCreatedSchema.parse(
      await (await done(send(bob, "POST", REST_ROUTES.tokens, { name: "a console" }))).json(),
    );
    const window = await open({ authorization: `Bearer ${made.secret}` });
    await done(send(bob, "DELETE", `${REST_ROUTES.tokens}/${made.token.id}`));
    await window.ends();
    expect(window.told.at(-1)?.event).toBe("end");
  });

  it("with the member, taken out of the workspace", async () => {
    const carol = await h.signIn("carol");
    const { id } = await meOf(carol);
    const window = await open({ cookie: carol });
    const out = await done(
      send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" }),
    );
    expect(restPersonSchema.parse(await out.json()).status).toBe("deactivated");
    await window.ends();
    expect(window.told.at(-1)?.event).toBe("end");
  });

  it("where nudges may have been missed, without a word, so that its window comes back and asks", async () => {
    const window = await open({ cookie: bob });
    h.feed.missed();
    await window.ends();
    expect(window.told.map((one) => one.event)).not.toContain("end");
    await expect.poll(() => h.feed.streams).toBe(0);
  });

  it("when the process does, so that shutdown can finish", async () => {
    const window = await open({ cookie: bob });
    h.feed.close();
    await window.ends();
    expect(window.told.map((one) => one.event)).not.toContain("end");
    await h.feed.idle();
    expect(h.feed.streams).toBe(0);
  });
});
