import {
  agentPath,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restDecisionSchema,
  restErrorSchema,
  restEventsSchema,
  restMeSchema,
  restNotificationsSchema,
  restRunSchema,
  restSignalsSchema,
  restTaskSchema,
  restVerdictSchema,
  restWorkSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { plateOf } from "./db/queries/board-wakes.js";
import { findPerson } from "./db/queries/people.js";
import { agentRunners, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// A decision about a task, asked with no run (ADR-0255): whoever judges a task that is up for
// review asks a person about it, the task stays up for review with the decision on it, and the
// answer wakes whoever asked. On a database of its own, with the worker's pass run by hand.

let testDatabase: TestDatabase;
let h: Harness;
let wakes: BoardWakes;
let workspaceId: string;
let alice: string;
let bob: string;
let eli: string;
let mira: string;
let noor: string;
let bobId: string;
let eliId: string;
let miraId: string;
const now = new Date("2026-12-14T09:00:00.000Z");

const JSON_HEADERS = { "content-type": "application/json" };
const get = (cookie: string, path: string) => h.request(path, { headers: { cookie } });
const send = (cookie: string, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { cookie, origin: SIGN_IN_URL, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const OPS = projectPath("ops");
const LAB = projectPath("lab");
const at = (id: string) => projectPath("ops", "tasks", id);
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const task = async (cookie: string, body: unknown, project = OPS) =>
  restTaskSchema.parse(await (await send(cookie, "POST", `${project}/tasks`, body)).json());
const read = async (id: string) => restTaskSchema.parse(await (await get(alice, at(id))).json());
const OPTIONS = [{ label: "Pass it as it is" }, { label: "Send it back" }];
const ask = (cookie: string, body: Record<string, unknown>, project = OPS) =>
  send(cookie, "POST", `${project}/decisions`, { options: OPTIONS, ...body });
const asked = async (cookie: string, body: Record<string, unknown>) => {
  const response = await ask(cookie, body);
  expect(response.status, await response.clone().text()).toBe(201);
  return restDecisionSchema.parse(await response.json());
};
const decisionOf = async (id: string) =>
  restDecisionSchema.parse(await (await get(alice, `${OPS}/decisions/${id}`)).json());
const answer = (cookie: string, id: string, option: string) =>
  send(cookie, "POST", `${OPS}/decisions/${id}/answer`, { option });
/** A run on a task by an account, finished: what puts the task up for review. */
const ran = async (cookie: string, id: string) => {
  const RUNS = projectPath("ops", "runs");
  const run = restRunSchema.parse(await (await send(cookie, "POST", RUNS, { taskId: id })).json());
  expect(
    (await send(cookie, "POST", `${RUNS}/${run.id}/end`, { status: "finished", summary: "Done." }))
      .status,
  ).toBe(200);
};
/** The last signal of each account that a test has read. */
const seen = new Map<string, number>();
/** What an account was sent since the test last asked, the oldest first, after a pass of the worker. */
const passed = async (handle: string) => {
  await wakes.sweep();
  const all = restSignalsSchema.parse(
    await (await get(alice, `${agentPath(handle, "signals")}?limit=200`)).json(),
  ).items;
  const before = seen.get(handle) ?? 0;
  seen.set(handle, all[0]?.number ?? before);
  return all
    .filter((signal) => signal.number > before)
    .reverse()
    .map((signal) => ({ key: signal.key, waits: signal.waits === true, text: signal.text }));
};
/** What a person was told of a task, after the worker's next pass: why, and of which event. */
const toldOf = async (cookie: string, number: number) => {
  await wakes.sweep();
  return restNotificationsSchema
    .parse(await (await get(cookie, `${REST_ROUTES.notifications}?limit=200`)).json())
    .items.filter((one) => one.event.data.number === number)
    .map((one) => [one.kind, one.event.kind])
    .reverse();
};
const reviewsOf = async (cookie: string) =>
  restWorkSchema.parse(await (await get(cookie, REST_ROUTES.work)).json()).reviews ?? [];
const plate = async (personId: string) => {
  const account = await findPerson(testDatabase.database, workspaceId, personId);
  if (account === undefined) {
    throw new Error("the member is not there");
  }
  return plateOf(testDatabase.database, workspaceId, account);
};
/** A task that Noor worked and finished, up for Mira's verdict: an agent account judges another's work. */
const upForMira = async (title: string) => {
  const made = await task(alice, { title, reviewerId: miraId });
  await ran(noor, made.id);
  const up = await read(made.id);
  expect(up.state).toBe("in_review");
  await passed("mira");
  await passed("noor");
  return up;
};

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
  const idOf = async (cookie: string) =>
    restMeSchema.parse(await (await get(cookie, REST_ROUTES.me)).json()).person?.id ?? "";
  bobId = await idOf(bob);
  eliId = await idOf(eli);
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "lab", name: "Lab", visibility: "private" });
  const made = async (login: string, handle: string) =>
    restAgentSchema.parse(
      await (
        await send(alice, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name: handle })
      ).json(),
    ).person.id;
  miraId = await made("carol", "mira");
  const noorId = await made("dana", "noor");
  mira = await h.signIn("carol");
  noor = await h.signIn("dana");
  // Both accounts' runners read a wake of the board's in parts.
  for (const personId of [miraId, noorId]) {
    await drizzleOf(testDatabase.database)
      .insert(agentRunners)
      .values({ personId, runner: "0.7.0" })
      .onConflictDoUpdate({ target: agentRunners.personId, set: { runner: "0.7.0" } });
  }
  const [workspace] = await drizzleOf(testDatabase.database).select().from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
  wakes = new BoardWakes({
    database: testDatabase.database,
    workspaceId: async () => workspaceId,
    clock: { now: () => now },
    logger: pino({ level: "silent" }),
  });
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
  await testDatabase?.drop();
});

describe("who asks a person about a task with no run (ADR-0255)", () => {
  it("is whoever may give its verdict: its judge, an agent account as a person, and any member who may work in the project", async () => {
    const up = await upForMira("Ask about the release notes");
    // Its judge, an agent account that holds no run on it, asks two people: no run is named.
    const decision = await asked(mira, {
      question: "The notes leave the migration out. Pass them so?",
      taskId: up.id,
      deciderIds: [bobId, eliId],
    });
    expect(decision).toMatchObject({ taskId: up.id, taskNumber: up.number, run: null });
    expect(decision.raisedBy.id).toBe(miraId);
    expect(decision.deciders?.map((one) => one.login)).toEqual(["bob", "eli"]);
    // The task stays up for review, with the decision on it, and no run waits.
    expect(await read(up.id)).toMatchObject({ state: "in_review", openDecisions: 1, openRuns: 0 });
    // The feed says it of the task, by the account and through no agent of a run.
    const raised = restEventsSchema
      .parse(await (await get(alice, `${OPS}/events?task=${up.id}&after=0`)).json())
      .items.filter((event) => event.kind === "decision.raised");
    expect(raised).toHaveLength(1);
    expect(raised[0]?.actor?.id).toBe(miraId);
    expect(raised[0]?.data).toMatchObject({ number: up.number });
    expect(raised[0]?.data.agent).toBeUndefined();
    // Whoever may give its verdict may ask (ADR-0215, point 4): a member who neither owns nor
    // judges it, its owner, and whoever worked on it, whose run is over.
    for (const cookie of [eli, alice, noor]) {
      const other = await asked(cookie, { question: "And the title?", taskId: up.id });
      expect(other.run).toBeNull();
    }
    expect((await read(up.id)).openDecisions).toBe(4);
  });

  it("is nobody who may not work in the task's project, and no task of another project is asked about", async () => {
    const up = await upForMira("Ask within the project");
    const hidden = await task(alice, { title: "Hidden", state: "in_review" }, LAB);
    // The private project is not Bob's to see: it has no decision of his.
    const outside = await ask(bob, { question: "Which?", taskId: hidden.id }, LAB);
    expect(outside.status).toBe(404);
    expect(await errorOf(outside)).toBe("project.not_found");
    // Nor Mira's, an agent account as a person.
    expect((await ask(mira, { question: "Which?", taskId: hidden.id }, LAB)).status).toBe(404);
    // A task is asked about in its own project.
    const elsewhere = await ask(bob, { question: "Which?", taskId: hidden.id });
    expect(elsewhere.status).toBe(400);
    expect(await errorOf(elsewhere)).toBe("decision.invalid_task");
    // Whom it is for may work in the project too.
    const stranger = await ask(
      alice,
      { question: "Which?", taskId: hidden.id, deciderId: bobId },
      LAB,
    );
    expect(stranger.status).toBe(400);
    expect(await errorOf(stranger)).toBe("decision.invalid_decider");
    // Nobody signed in, and a session's request from another origin, ask nothing.
    const anonymous = await h.request(`${OPS}/decisions`, {
      method: "POST",
      headers: { origin: SIGN_IN_URL, ...JSON_HEADERS },
      body: JSON.stringify({ question: "Which?", options: OPTIONS, taskId: up.id }),
    });
    expect(anonymous.status).toBe(401);
    const foreign = await h.request(`${OPS}/decisions`, {
      method: "POST",
      headers: { cookie: alice, origin: "https://elsewhere.example", ...JSON_HEADERS },
      body: JSON.stringify({ question: "Which?", options: OPTIONS, taskId: up.id }),
    });
    expect(foreign.status).toBe(403);
    expect((await read(up.id)).openDecisions).toBe(0);
  });
});

describe("what a review that waits on a decision is told and shown (ADR-0255)", () => {
  it("tells whom the decision is for, and wakes whoever asked with the answer", async () => {
    const up = await upForMira("Wake the judge with the answer");
    const decision = await asked(mira, {
      question: "Is the fallback enough?",
      taskId: up.id,
      deciderId: bobId,
    });
    // The person it is for is told of it, who chose nothing; the account that asked is not.
    expect(await toldOf(bob, up.number)).toEqual([["decision", "decision.raised"]]);
    expect(await passed("mira")).toEqual([]);
    expect((await answer(bob, decision.id, "2")).status).toBe(200);
    // The answer wakes the account, as the answer to a run's decision does, with the option.
    expect(await passed("mira")).toEqual([
      {
        key: `decision:${decision.id}`,
        waits: false,
        // Its runner reads a wake in parts: the question and the answer are carried apart,
        // as their writers' words (ADR-0260).
        text: [
          "# The question of a decision you raised, in its writer's words:",
          "> Is the fallback enough?",
          "# The answer to it, in its writer's words:",
          "> Send it back",
          `# That decision is answered. Read it: console decision ${decision.id}`,
        ].join("\n"),
      },
    ]);
    // The task waited where it was, and is its judge's to give a verdict on still.
    expect(await read(up.id)).toMatchObject({ state: "in_review", openDecisions: 0 });
    expect((await reviewsOf(mira)).map((one) => one.task.id)).toContain(up.id);
  });

  it("leaves the task on its judge's plate, marked as waiting, and in the count of its briefing", async () => {
    const before = await plate(miraId);
    const up = await upForMira("Mark the plate");
    const plain = await upForMira("Leave the plate plain");
    await asked(mira, { question: "Which of the two?", taskId: up.id, deciderId: eliId });
    const listed = await reviewsOf(mira);
    expect(listed.find((one) => one.task.id === up.id)?.task.openDecisions).toBe(1);
    expect(listed.find((one) => one.task.id === plain.id)?.task.openDecisions).toBe(0);
    // The briefing counts it among what is up for the account's verdict, which it is still:
    // the plate the briefing names says which of them waits.
    expect((await plate(miraId)).reviews).toBe(before.reviews + 2);
  });

  it("holds a verdict to no answer: it is given while the decision waits, and the answer says that one does", async () => {
    const up = await upForMira("Judge around the question");
    const decision = await asked(mira, {
      question: "Wait for the figures?",
      taskId: up.id,
      deciderId: bobId,
    });
    // Another member stands in and passes it: nothing refuses, and the task says a decision waits.
    const given = await send(eli, "POST", `${at(up.id)}/verdict`, { verdict: "pass" });
    expect(given.status).toBe(200);
    expect(restVerdictSchema.parse(await given.json()).task).toMatchObject({
      state: "done",
      openDecisions: 1,
    });
    expect((await decisionOf(decision.id)).answer).toBeNull();
    // It is answered all the same, and whoever asked is told.
    await passed("mira");
    expect((await answer(bob, decision.id, "1")).status).toBe(200);
    expect((await passed("mira")).map((signal) => signal.key)).toEqual([`decision:${decision.id}`]);
  });
});
