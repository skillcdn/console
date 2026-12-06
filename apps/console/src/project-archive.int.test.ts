import {
  agentPath,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restDecisionSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restMyDecisionsSchema,
  restNotificationsSchema,
  restPersonWorkSchema,
  restProjectSchema,
  restProjectsSchema,
  restRunSchema,
  restSignalsSchema,
  restTaskSchema,
  restTasksSchema,
  restTokenCreatedSchema,
  restWorkSchema,
} from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { plateOf } from "./db/queries/board-wakes.js";
import { recordEvent } from "./db/queries/events.js";
import { findPerson } from "./db/queries/people.js";
import {
  disableInstall,
  enableInstall,
  recordPluginFailure,
  upgradeInstall,
} from "./db/queries/plugins.js";
import { endUnheardRuns } from "./db/queries/runs.js";
import { createTask } from "./db/queries/tasks.js";
import { projects, tasks, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { ProjectArchivedError } from "./errors.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// A project is archived, never deleted (ADR-0193): who may, what leaves with it (the listings,
// every plate, briefings, notifications, what wakes an agent account), what stays (its record,
// read by its key, and its key), what a write answers whichever way it comes, and that it comes
// back as it was left. On a database of its own, with the worker's pass run by hand.

let testDatabase: TestDatabase;
let h: Harness;
let wakes: BoardWakes;
let workspaceId: string;
let alice: string;
let bob: string;
let eli: string;
let mira: string;
let bobId: string;
let eliId: string;
let miraId: string;
let oldId: string;
/** What the tests work on in the project `old`: a task of eli's, one of the agent account's, and a decision for eli. */
let elisTask: string;
let mirasTask: string;
let decision: string;
let now = new Date("2026-11-10T09:00:00.000Z");
const later = (minutes: number) => {
  now = new Date(now.getTime() + minutes * 60_000);
};

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const get = (cookie: string, path: string) => h.request(path, { headers: { cookie } });
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...fromPages(cookie), ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const OLD = projectPath("old");
const archive = (cookie: string, key = "old") =>
  send(cookie, "POST", `${projectPath(key)}/archive`);
const restore = (cookie: string, key = "old") =>
  send(cookie, "POST", `${projectPath(key)}/restore`);
const keysOf = async (cookie: string, query = "") =>
  restProjectsSchema
    .parse(await (await get(cookie, `${REST_ROUTES.projects}${query}`)).json())
    .items.map((project) => project.key);
const meOf = async (cookie: string) =>
  restMeSchema.parse(await (await get(cookie, REST_ROUTES.me)).json());
const feedOf = async (cookie: string) =>
  restEventsSchema.parse(await (await get(cookie, `${OLD}/events?after=0`)).json()).items;
/** The archivings and restorings the project's feed holds, in order. */
const archivings = async () =>
  (await feedOf(alice))
    .filter((event) => event.data.archived !== undefined)
    .map((event) => ({
      kind: event.kind,
      fields: event.data.fields,
      archived: event.data.archived,
      by: event.actor?.login ?? null,
      agent: event.agent,
    }));
/** A member's notifications after the worker's next pass. */
const toldOf = async (cookie: string) => {
  await wakes.sweep();
  return restNotificationsSchema.parse(await (await get(cookie, REST_ROUTES.notifications)).json());
};
const signalsOf = async (handle: string) =>
  restSignalsSchema
    .parse(await (await get(alice, agentPath(handle, "signals"))).json())
    .items.map((signal) => signal.text);

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob", "eli"],
    clock: { now: () => now },
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  eli = await h.signIn("eli");
  bobId = (await meOf(bob)).person?.id ?? "";
  eliId = (await meOf(eli)).person?.id ?? "";
  miraId = restAgentSchema.parse(
    await (
      await send(alice, "POST", REST_ROUTES.agents, {
        host: "gh",
        login: "carol",
        handle: "mira",
        name: "Mira",
      })
    ).json(),
  ).person.id;
  mira = await h.signIn("carol");
  const [workspace] = await drizzleOf(testDatabase.database).select().from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
  wakes = new BoardWakes({
    database: testDatabase.database,
    workspaceId: async () => workspaceId,
    clock: { now: () => now },
    logger: pino({ level: "silent" }),
  });

  // `old`: private, bob its owner, who is no administrator; eli and the agent account in it.
  // `hidden`: private and alice's alone. `live`: open to the workspace, and in use throughout.
  oldId = (await h.project(bob, { key: "old", name: "Old work" })).id;
  await h.project(alice, { key: "hidden", name: "Hidden" });
  await h.project(alice, { key: "live", name: "Live work", visibility: "workspace" });
  for (const personId of [eliId, miraId]) {
    expect((await send(bob, "POST", `${OLD}/members`, { personId })).status).toBe(201);
  }
  // A person is told of what they chose; an agent account of its work by what it is.
  await send(eli, "PUT", `${REST_ROUTES.notifications}/settings`, {
    kinds: { assigned: true, decision: true },
  });
  const write = async (body: unknown) =>
    restTaskSchema.parse(await (await send(bob, "POST", `${OLD}/tasks`, body)).json()).id;
  elisTask = await write({ title: "Eli's", state: "ready", workerIds: [eliId] });
  mirasTask = await write({ title: "Mira's", state: "ready", workerIds: [miraId] });
  decision = restDecisionSchema.parse(
    await (
      await send(bob, "POST", `${OLD}/decisions`, {
        question: "Ship it?",
        options: [{ label: "Yes" }, { label: "No" }],
        deciderId: eliId,
      })
    ).json(),
  ).id;
  expect(
    (await send(bob, "PUT", `${OLD}/docs/notes`, { title: "Notes", body: "What we knew." })).status,
  ).toBe(201);
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
  await testDatabase?.drop();
});

describe("archiving a project (ADR-0193)", () => {
  it("is an administrator's, a person's or an agent account's, themselves or through their agent, and nobody else's", async () => {
    // Its owner, a member of it, an agent account in it: none of them, each by the same refusal.
    for (const cookie of [bob, eli, mira]) {
      for (const act of [archive, restore]) {
        const refused = await act(cookie);
        expect(refused.status).toBe(403);
        expect(await errorOf(refused)).toBe("auth.forbidden");
      }
    }
    // One they may not see is not there, as on every route: nothing is learned of it.
    const unseen = await archive(bob, "hidden");
    expect(unseen.status).toBe(404);
    expect(await errorOf(unseen)).toBe("project.not_found");
    expect(await keysOf(bob)).toEqual(["live", "old"]);

    const done = await archive(alice);
    expect(done.status).toBe(200);
    const archived = restProjectSchema.parse(await done.json());
    expect(archived).toMatchObject({ key: "old", archivedAt: now.toISOString(), role: "owner" });
    // Again: answered as it stands, with the moment it was archived at, and nothing written.
    later(5);
    const again = restProjectSchema.parse(await (await archive(alice)).json());
    expect(again.archivedAt).toBe(archived.archivedAt);

    // Restored through an administrator's agent (ADR-0021), which the feed names.
    const made = await h.request(REST_ROUTES.tokens, {
      method: "POST",
      headers: { ...fromPages(alice), ...JSON_HEADERS },
      body: JSON.stringify({ name: "Alice's agent" }),
    });
    const token = restTokenCreatedSchema.parse(await made.json()).secret;
    const back = await h.request(`${OLD}/restore`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(back.status).toBe(200);
    expect(restProjectSchema.parse(await back.json()).archivedAt).toBeNull();
    expect(restProjectSchema.parse(await (await restore(alice)).json()).archivedAt).toBeNull();

    // An agent account that administers does both (ADR-0180): the role says so, never the kind.
    const promote = (role: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, { role });
    expect((await promote("admin")).status).toBe(200);
    expect((await archive(mira)).status).toBe(200);
    expect((await restore(mira)).status).toBe(200);
    expect((await promote("member")).status).toBe(200);
    expect((await archive(mira)).status).toBe(403);

    // One event for each change, in the project's own feed, and none for what changed nothing.
    expect(await archivings()).toEqual([
      { kind: "project.updated", fields: ["archived"], archived: true, by: "Alice", agent: null },
      {
        kind: "project.updated",
        fields: ["archived"],
        archived: false,
        by: "Alice",
        agent: "Alice's agent",
      },
      { kind: "project.updated", fields: ["archived"], archived: true, by: "carol", agent: null },
      { kind: "project.updated", fields: ["archived"], archived: false, by: "carol", agent: null },
    ]);
  });

  it("leaves the listing, is listed among the archived to whoever could see it, and is read by its key as before", async () => {
    expect((await archive(alice)).status).toBe(200);
    expect((await archive(alice, "hidden")).status).toBe(200);
    for (const cookie of [alice, bob, eli, mira]) {
      expect(await keysOf(cookie)).toEqual(["live"]);
    }
    // The archived ones alone, each to those who could see it while it was in use.
    expect(await keysOf(alice, "?archived=true")).toEqual(["hidden", "old"]);
    expect(await keysOf(bob, "?archived=true")).toEqual(["old"]);
    expect(await keysOf(eli, "?archived=true")).toEqual(["old"]);
    expect(await keysOf(alice, "?archived=false")).toEqual(["live"]);
    expect((await get(alice, `${REST_ROUTES.projects}?archived=maybe`)).status).toBe(400);
    expect((await restore(alice, "hidden")).status).toBe(200);

    // Its record: the project, its tasks, one by its id, its decisions, a page, its feed.
    const project = restProjectSchema.parse(await (await get(eli, OLD)).json());
    expect(project).toMatchObject({ key: "old", role: "member" });
    expect(project.archivedAt).not.toBeNull();
    const listed = restTasksSchema.parse(await (await get(eli, `${OLD}/tasks`)).json());
    expect(listed.items.map((task) => task.title).sort()).toEqual(["Eli's", "Mira's"]);
    for (const path of [
      `${OLD}/tasks/${elisTask}`,
      `${OLD}/decisions`,
      `${OLD}/decisions/${decision}`,
      `${REST_ROUTES.decisions}/${decision}`,
      `${OLD}/docs/notes`,
      `${OLD}/members`,
      `${OLD}/events?after=0`,
    ]) {
      expect((await get(eli, path)).status, path).toBe(200);
    }
    // And to nobody who could not see it before: archiving opens nothing.
    expect((await get(eli, projectPath("hidden"))).status).toBe(404);
  });

  it("takes no write, from its owner or an administrator, on any route", async () => {
    const writes: [string, string, unknown][] = [
      ["POST", `${OLD}/tasks`, { title: "One more" }],
      ["PATCH", `${OLD}/tasks/${elisTask}`, { title: "Renamed" }],
      ["POST", `${OLD}/tasks/${elisTask}/comments`, { body: "A word" }],
      ["POST", `${OLD}/tasks/${elisTask}/archive`, undefined],
      ["PUT", `${OLD}/tasks/${elisTask}/follow`, { on: true }],
      [
        "POST",
        `${OLD}/decisions`,
        { question: "Again?", options: [{ label: "a" }, { label: "b" }] },
      ],
      ["POST", `${OLD}/decisions/${decision}/answer`, { option: "1" }],
      // By its id, from outside the project (ADR-0068): the same refusal.
      ["POST", `${REST_ROUTES.decisions}/${decision}/answer`, { option: "1" }],
      ["PUT", `${OLD}/docs/notes`, { title: "Notes", body: "More." }],
      ["PUT", `${OLD}/docs/new-page`, { title: "New", body: "A page." }],
      ["POST", `${OLD}/docs/notes/archive`, undefined],
      ["PATCH", OLD, { name: "Renamed" }],
      ["POST", `${OLD}/members`, { personId: eliId, role: "owner" }],
      ["DELETE", `${OLD}/members/${eliId}`, undefined],
      ["POST", `${OLD}/goals`, { title: "A goal" }],
      ["POST", `${OLD}/runs`, { taskId: mirasTask }],
    ];
    for (const cookie of [bob, alice, eli]) {
      for (const [method, path, body] of writes) {
        const refused = await send(cookie, method, path, body);
        expect(refused.status, `${method} ${path}`).toBe(409);
        expect(await errorOf(refused), `${method} ${path}`).toBe("project.archived");
      }
    }
    // Nothing of it changed: the task, the decision, the page, the members.
    const task = restTaskSchema.parse(await (await get(bob, `${OLD}/tasks/${elisTask}`)).json());
    expect(task).toMatchObject({ title: "Eli's", archivedAt: null });
    const asked = restDecisionSchema.parse(
      await (await get(bob, `${OLD}/decisions/${decision}`)).json(),
    );
    expect(asked.answer).toBeNull();
    expect(restTasksSchema.parse(await (await get(bob, `${OLD}/tasks`)).json()).items).toHaveLength(
      2,
    );
  });

  it("is refused where the board is told of a change, for a write that comes another way, and lets the console's own keeping pass", async () => {
    const database = testDatabase.database;
    const scope = { workspaceId, projectId: oldId };
    // A write that reaches the queries past every route, as a plugin's does: refused in its
    // transaction, which writes nothing.
    await expect(
      createTask(database, {
        scope,
        actor: { id: bobId },
        task: { title: "Past the routes" },
        now,
      }),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
    await expect(
      createTask(database, {
        scope,
        actor: { id: bobId, plugin: "leave" },
        task: { title: "A plugin's" },
        now,
      }),
    ).rejects.toMatchObject({ code: "project.archived" });
    const held = await drizzleOf(database).select().from(tasks).where(eq(tasks.projectId, oldId));
    expect(held.map((task) => task.title).sort()).toEqual(["Eli's", "Mira's"]);
    // What nobody does, the console's own keeping of the record, passes: an event with no actor.
    const before = (await feedOf(alice)).length;
    await drizzleOf(database).transaction((tx) =>
      recordEvent(tx, {
        workspaceId,
        projectId: oldId,
        kind: "task.archived",
        actor: undefined,
        taskId: elisTask,
        data: { number: 1, title: "Eli's" },
        now,
      }),
    );
    expect(await feedOf(alice)).toHaveLength(before + 1);
    // A plugin acting as itself is somebody: refused as a member is.
    await expect(
      drizzleOf(database).transaction((tx) =>
        recordEvent(tx, {
          workspaceId,
          projectId: oldId,
          kind: "task.archived",
          actor: undefined,
          plugin: "leave",
          taskId: elisTask,
          data: { number: 1, title: "Eli's" },
          now,
        }),
      ),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
  });

  it("keeps its key, which no project and no team is given", async () => {
    const project = await send(alice, "POST", REST_ROUTES.projects, { key: "old", name: "New" });
    expect(project.status).toBe(409);
    expect(await errorOf(project)).toBe("project.key_taken");
    const team = await send(alice, "POST", REST_ROUTES.teams, { key: "old", name: "A team" });
    expect(team.status).toBe(409);
    expect(await errorOf(team)).toBe("team.key_taken");
  });

  it("is on nobody's plate: not in their work, their decisions, another's sight of their work, or a briefing", async () => {
    const work = restWorkSchema.parse(await (await get(eli, REST_ROUTES.work)).json());
    expect(work.tasks).toEqual([]);
    expect(work.closed).toEqual([]);
    expect(work.reviews).toEqual([]);
    expect(work.decisions).toEqual([]);
    const mine = restMyDecisionsSchema.parse(await (await get(eli, REST_ROUTES.decisions)).json());
    expect(mine.items).toEqual([]);
    expect((await meOf(eli)).decisions?.waiting).toBe(0);
    // An administrator's own are left out too: bob raised the decision, alice sees every project.
    const raised = restMyDecisionsSchema.parse(
      await (await get(bob, `${REST_ROUTES.decisions}?raised=true`)).json(),
    );
    expect(raised.items).toEqual([]);
    // Whoever oversees eli finds nothing of it; owning an archived project opens nobody's work.
    const seen = await get(alice, `${REST_ROUTES.people}/${eliId}/work`);
    expect(restPersonWorkSchema.parse(await seen.json()).tasks).toEqual([]);
    expect((await get(bob, `${REST_ROUTES.people}/${eliId}/work`)).status).toBe(403);
    // A briefing is made from the plate: the agent account's names no task of it.
    const account = await findPerson(testDatabase.database, workspaceId, miraId);
    if (account === undefined) {
      throw new Error("the agent account is there");
    }
    expect(await plateOf(testDatabase.database, workspaceId, account)).toEqual({
      tasks: [],
      decisions: 0,
      reviews: 0,
    });
  });

  it("comes back as it was left: listed, on the plates, read in the notifications, and written in", async () => {
    expect((await restore(alice)).status).toBe(200);
    expect(await keysOf(eli)).toEqual(["live", "old"]);
    expect(await keysOf(eli, "?archived=true")).toEqual([]);
    const work = restWorkSchema.parse(await (await get(eli, REST_ROUTES.work)).json());
    expect(work.tasks.map((item) => item.task.title)).toEqual(["Eli's"]);
    expect(work.decisions.map((item) => item.decision.question)).toEqual(["Ship it?"]);
    expect((await meOf(eli)).decisions?.waiting).toBe(1);
    expect((await get(bob, `${REST_ROUTES.people}/${eliId}/work`)).status).toBe(200);
    const account = await findPerson(testDatabase.database, workspaceId, miraId);
    if (account === undefined) {
      throw new Error("the agent account is there");
    }
    expect((await plateOf(testDatabase.database, workspaceId, account)).tasks).toMatchObject([
      { project: "old", title: "Mira's" },
    ]);
    const written = await send(bob, "POST", `${OLD}/tasks`, { title: "After" });
    expect(written.status).toBe(201);
    const answered = await send(eli, "POST", `${REST_ROUTES.decisions}/${decision}/answer`, {
      option: "1",
    });
    expect(answered.status).toBe(200);
  });
});

describe("what an archived project tells (ADR-0193)", () => {
  it("tells nobody of what happened in it, wakes no agent account, and keeps its notifications until it is restored", async () => {
    // What was told while it was in use: eli of the task and the decision, the account of its task.
    const before = await toldOf(eli);
    expect(before.items.length).toBeGreaterThan(0);
    const unread = before.unread;
    expect(unread).toBeGreaterThan(0);
    // A comment on its task wakes the account while the project is in use.
    const quiet = await signalsOf("mira");
    expect(quiet.some((text) => text.includes("--project old"))).toBe(true);
    expect(
      (await send(bob, "POST", `${OLD}/tasks/${mirasTask}/comments`, { body: "A first word." }))
        .status,
    ).toBe(201);
    await wakes.sweep();
    const woken = await signalsOf("mira");
    expect(woken).toHaveLength(quiet.length + 1);

    // A comment for the agent account and a task for eli, written a moment before the project
    // is archived and read by the worker a moment after: by then it tells nobody.
    later(1);
    expect(
      (await send(bob, "POST", `${OLD}/tasks/${mirasTask}/comments`, { body: "Look at this." }))
        .status,
    ).toBe(201);
    expect(
      (
        await send(bob, "POST", `${OLD}/tasks`, {
          title: "Late",
          state: "ready",
          workerIds: [eliId],
        })
      ).status,
    ).toBe(201);
    expect((await archive(alice)).status).toBe(200);
    const during = await toldOf(eli);
    expect(during.items).toEqual([]);
    expect(during.unread).toBe(0);
    expect((await meOf(eli)).notifications?.unread).toBe(0);
    expect(await signalsOf("mira")).toEqual(woken);

    // Restored: what they were told before is theirs to read again, and nothing was made of
    // what happened at the end, which the worker passed while the project was archived.
    expect((await restore(alice)).status).toBe(200);
    const after = await toldOf(eli);
    expect(after.items.map((one) => one.id)).toEqual(before.items.map((one) => one.id));
    expect(after.unread).toBe(unread);
    expect(await signalsOf("mira")).toEqual(woken);
  });

  it("has the console end a run it does not hear from, since nobody can report in it", async () => {
    const made = await h.request(REST_ROUTES.tokens, {
      method: "POST",
      headers: { ...fromPages(bob), ...JSON_HEADERS },
      body: JSON.stringify({ name: "Bob's agent" }),
    });
    const token = restTokenCreatedSchema.parse(await made.json()).secret;
    const asAgent = (method: string, path: string, body?: unknown) =>
      h.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...JSON_HEADERS },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const taken = await asAgent("POST", `${OLD}/runs`, { taskId: mirasTask });
    expect(taken.status).toBe(201);
    const run = restRunSchema.parse(await taken.json());
    expect((await archive(alice)).status).toBe(200);
    // The agent's report is refused as every write is.
    const report = await asAgent("POST", `${OLD}/runs/${run.id}/reports`, { body: "Still here." });
    expect(report.status).toBe(409);
    expect(await errorOf(report)).toBe("project.archived");
    // Hours on, the console ends the run itself, with no actor: the record stays true.
    later(13 * 60);
    const ended = await endUnheardRuns(testDatabase.database, {
      before: new Date(now.getTime() - 12 * 60 * 60_000),
      now,
      summary: "Ended by the console.",
    });
    expect(ended).toBe(1);
    const closed = restRunSchema.parse(await (await get(bob, `${OLD}/runs/${run.id}`)).json());
    expect(closed.status).toBe("abandoned");
    expect((await restore(alice)).status).toBe(200);
  });
});

describe("what an archived project still takes, and what it does not in the moment it is archived (ADR-0193)", () => {
  const kindsOf = async (key: string) =>
    restEventsSchema
      .parse(await (await get(alice, `${projectPath(key)}/events?after=0`)).json())
      .items.map((event) => event.kind);

  it("keeps what is said of a plugin whose board it holds: the plugin is upgraded, said to fail and disabled as before", async () => {
    const database = testDatabase.database;
    const aliceId = (await meOf(alice)).person?.id ?? "";
    const shelf = await h.project(alice, { key: "shelf", name: "Shelf" });
    expect((await archive(alice, "shelf")).status).toBe(200);
    // An install is the workspace's, and its record is kept in the project that is the plugin's
    // board: what is said of the plugin there is no change of the project. Refused, a new image
    // could not bring the plugin's records on, a failing job could not be said to fail, and an
    // administrator could not turn the plugin off.
    await enableInstall(database, {
      workspaceId,
      key: "leave",
      packageName: "console-plugin-leave",
      version: "1.0.0",
      dataVersion: 1,
      consent: [],
      boardProjectId: shelf.id,
      projects: "all",
      settings: {},
      name: "Leave",
      actor: { id: aliceId },
      now,
    });
    await upgradeInstall(database, {
      workspaceId,
      key: "leave",
      version: "1.1.0",
      dataVersion: 2,
      now,
    });
    await recordPluginFailure(database, {
      workspaceId,
      key: "leave",
      projectId: shelf.id,
      problem: "the job sweep failed",
      now,
    });
    const disabled = await disableInstall(database, {
      workspaceId,
      key: "leave",
      actor: { id: aliceId },
      now,
    });
    expect(disabled.state).toBe("disabled");
    expect((await kindsOf("shelf")).filter((kind) => kind.startsWith("plugin."))).toEqual([
      "plugin.enabled",
      "plugin.upgraded",
      "plugin.failed",
      "plugin.disabled",
    ]);
    // What the plugin does on the board is a change of the project, and refused as before.
    await expect(
      createTask(database, {
        scope: { workspaceId, projectId: shelf.id },
        actor: { id: aliceId, plugin: "leave" },
        task: { title: "The plugin's" },
        now,
      }),
    ).rejects.toBeInstanceOf(ProjectArchivedError);
  });

  it("takes no change that was under way when it was archived", async () => {
    const database = testDatabase.database;
    const racing = await h.project(alice, { key: "racing", name: "Racing" });
    const RACING = projectPath("racing");
    const task = restTaskSchema.parse(
      await (await send(alice, "POST", `${RACING}/tasks`, { title: "Before" })).json(),
    );
    // The archiving holds the project's row and has not ended, as it does between its lock and
    // its commit.
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    let held = () => {};
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    const archiving = drizzleOf(database).transaction(async (tx) => {
      await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, racing.id))
        .for("update");
      await tx.update(projects).set({ archivedAt: now }).where(eq(projects.id, racing.id));
      held();
      await ended;
    });
    await holding;
    // A change of what is there already: it writes no row that names the project before it
    // tells the board, so nothing but the telling itself can make it wait for the archiving.
    const change = send(alice, "PATCH", `${RACING}/tasks/${task.id}`, { title: "Meanwhile" });
    await expect
      .poll(
        async () =>
          (
            await drizzleOf(database).execute<{ waiting: number }>(
              sql`select count(*)::int as waiting from pg_stat_activity
                  where datname = current_database() and wait_event_type = 'Lock'`,
            )
          ).rows[0]?.waiting,
        { timeout: 10_000 },
      )
      .toBe(1);
    end();
    await archiving;
    const refused = await change;
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("project.archived");
    const kept = restTaskSchema.parse(
      await (await get(alice, `${RACING}/tasks/${task.id}`)).json(),
    );
    expect(kept.title).toBe("Before");
    expect(await kindsOf("racing")).not.toContain("task.updated");
  });
});
