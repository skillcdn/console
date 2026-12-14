import process from "node:process";
import {
  MAX_BODY_DIFF_LENGTH,
  MAX_BODY_DIFF_LINE_LENGTH,
  MAX_BODY_LENGTH,
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restGoalSchema,
  restMeSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// What a change to a task tells (ADR-0257): the event that names the fields says what each was
// and became, and of the body the lines that changed, within a bound. Read through the API, as
// a page, the command and a plugin's hook read it. On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let aliceId: string;
let bobId: string;

const TASKS = projectPath("notices", "tasks");
const send = (method: string, path: string, body: unknown) =>
  h.request(path, {
    method,
    headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const written = async (body: unknown) => {
  const response = await send("POST", TASKS, body);
  expect(response.status, await response.clone().text()).toBe(201);
  return restTaskSchema.parse(await response.json());
};
/** The event a change of a task wrote: the one after everything the task's feed held before it. */
const changed = async (id: string, patch: unknown) => {
  const feed = async () =>
    restEventsSchema.parse(
      await (
        await h.request(`${projectPath("notices", "events")}?task=${id}&after=0`, {
          headers: { cookie: alice },
        })
      ).json(),
    ).items;
  const before = (await feed()).length;
  const response = await send("PATCH", `${TASKS}/${id}`, patch);
  expect(response.status, await response.clone().text()).toBe(200);
  const after = (await feed()).slice(before);
  expect(after.map((event) => event.kind)).toEqual(["task.updated"]);
  return after[0]?.data;
};

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh")],
    admins: ["alice"],
    listed: ["alice", "bob"],
  });
  alice = await h.signIn("alice");
  const idOf = async (cookie: string) =>
    restMeSchema.parse(await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json())
      .person?.id ?? "";
  aliceId = await idOf(alice);
  bobId = await idOf(await h.signIn("bob"));
  await h.project(alice, { key: "notices", name: "Notices", visibility: "workspace" });
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("what a change to a task tells (ADR-0257)", () => {
  it("says what each field was and became: a day, the priority, the category, who works on it and who judges it", async () => {
    const goal = restGoalSchema.parse(
      await (
        await send("POST", projectPath("notices", "goals"), { title: "Say what changed" })
      ).json(),
    );
    const parent = await written({ title: "The larger piece" });
    const task = await written({
      title: "Write the notice",
      workerIds: [aliceId],
      dueOn: "2026-12-20",
    });
    expect(
      await changed(task.id, {
        title: "Write the notice, again",
        priority: "urgent",
        startsOn: "2026-12-18",
        dueOn: "2026-12-24",
        category: "design",
        goalId: goal.id,
        parentId: parent.id,
        reviewerId: bobId,
        workerIds: [bobId],
      }),
    ).toEqual({
      number: task.number,
      title: "Write the notice, again",
      fields: [
        "title",
        "priority",
        "parentId",
        "workers",
        "reviewer",
        "category",
        "goalId",
        "startsOn",
        "dueOn",
      ],
      changes: {
        title: { from: "Write the notice", to: "Write the notice, again" },
        priority: { from: "normal", to: "urgent" },
        startsOn: { from: null, to: "2026-12-18" },
        dueOn: { from: "2026-12-20", to: "2026-12-24" },
        category: { from: null, to: "design" },
        goalId: { from: null, to: goal.id },
        parentId: { from: null, to: parent.id },
        reviewer: { from: null, to: bobId },
        workers: { added: [bobId], removed: [aliceId] },
      },
      workersAdded: [bobId],
    });
    // Taken away: a day, a category and a judge are null after, and a member is removed.
    expect(
      (
        await changed(task.id, {
          category: null,
          dueOn: null,
          goalId: null,
          parentId: null,
          reviewerId: null,
          workerIds: [],
        })
      )?.changes,
    ).toEqual({
      dueOn: { from: "2026-12-24", to: null },
      category: { from: "design", to: null },
      goalId: { from: goal.id, to: null },
      parentId: { from: parent.id, to: null },
      reviewer: { from: bobId, to: null },
      workers: { added: [], removed: [bobId] },
    });
    // The links are named, as before, and have no before and after.
    expect(
      await changed(task.id, { links: [{ url: "https://example.test/notice" }] }),
    ).toMatchObject({ fields: ["links"], changes: {} });
  });

  it("says of the body the lines that changed, and cuts a large change at its bound with a mark", async () => {
    const task = await written({
      title: "Plan the week",
      body: "# Plan\n\nSend it on Monday.\n\nThen tell the team.",
    });
    // One line: the line taken out and the line put in, with a line around them.
    expect(
      (await changed(task.id, { body: "# Plan\n\nSend it on Thursday.\n\nThen tell the team." }))
        ?.changes,
    ).toEqual({
      body: {
        diff: "@@ -2,3 +2,3 @@\n \n-Send it on Monday.\n+Send it on Thursday.\n ",
        added: 1,
        removed: 1,
      },
    });
    // Written anew: cut at the bound at the end of a line, and said to be cut; the lines
    // counted are those of the whole change.
    const steps = Array.from({ length: 300 }, (_, line) => `Step ${line}: do the next thing.`);
    const rewritten = (await changed(task.id, { body: steps.join("\n") }))?.changes?.body;
    expect(rewritten).toMatchObject({ added: 300, removed: 5, cut: true });
    expect(rewritten?.diff.length).toBeLessThanOrEqual(MAX_BODY_DIFF_LENGTH);
    expect(rewritten?.diff.split("\n").at(-1)).toMatch(/^\+Step \d+: do the next thing\.$/);
    // The longest body there is, of one line, for another as long: each line within its bound.
    const one = (await changed(task.id, { body: "a".repeat(MAX_BODY_LENGTH) }))?.changes?.body;
    expect(one).toMatchObject({ added: 1, removed: 300, cut: true });
    const other = (await changed(task.id, { body: "b".repeat(MAX_BODY_LENGTH) }))?.changes?.body;
    expect(other).toEqual({
      diff: `@@ -1,1 +1,1 @@\n-${"a".repeat(MAX_BODY_DIFF_LINE_LENGTH)}…\n+${"b".repeat(MAX_BODY_DIFF_LINE_LENGTH)}…`,
      added: 1,
      removed: 1,
      cut: true,
    });
  });
});
