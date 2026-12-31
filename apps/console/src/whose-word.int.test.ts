import {
  agentPath,
  MAX_SIGNALS_PAGE_LIMIT,
  projectPath,
  REST_ROUTES,
  restDecisionSchema,
  restReachedDecisionSchema,
  restSignalsSchema,
  restTaskSchema,
  restVerdictSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { supervisionOf } from "./db/queries/standing.js";
import { createTask, updateTask } from "./db/queries/tasks.js";
import { projects } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, boardOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Whose word something on the board is to an agent account (ADR-0260): what its wakes, a task and
// a decision say of whoever gave, wrote or answered it, by how they stand to the account. On a
// database of its own; the tests run in order.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [
    createFixtureProvider("gh", { changed: { eli: { login: "kim" }, gus: { login: "lee" } } }),
  ],
  admins: ["alice"],
  listed: ["alice", "bob", "kim", "lee"],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, makeAgent } = apiOf(h);

let now = new Date("2026-11-10T09:00:00.000Z");
let wakes: BoardWakes;
/** Administers, and stands in no line. */
let alice: string;
/** A member of the project, and nothing to the account. */
let bob: string;
/** Whom the account reports to: a plain member. */
let kim: string;
/** Whom Kim reports to: a plain member. */
let lee: string;
/** The account's own session. */
let mira: string;
/** An agent account that reports to Mira. */
let rho: string;
const ids: Record<string, string> = {};

const TASKS = projectPath("ops", "tasks");
const DECISIONS = projectPath("ops", "decisions");
const task = (as: string, body: Record<string, unknown>) =>
  sendAs(restTaskSchema, as, "POST", TASKS, { state: "ready", ...body }, 201);
const change = (as: string, id: string, body: unknown) =>
  sendAs(restTaskSchema, as, "PATCH", projectPath("ops", "tasks", id), body);
/** The task as somebody reads it by itself. */
const read = (as: string, number: number) =>
  readAs(restTaskSchema, as, projectPath("ops", "tasks", String(number)));
/** Whose word the task is to an account that reads it: what they did, who, and whether they supervise it. */
const saidBy = async (as: string, number: number) =>
  (await read(as, number)).saidBy?.map((one) => [
    one.did,
    one.by?.handle ?? one.by?.login ?? `plugin ${one.plugin}`,
    one.supervisor,
  ]);
const texts = async (handle: string) =>
  (
    await readAs(
      restSignalsSchema,
      alice,
      `${agentPath(handle, "signals")}?limit=${MAX_SIGNALS_PAGE_LIMIT}`,
    )
  ).items
    .map((signal) => signal.text)
    .reverse();
/** What the next pass says to an account, and nothing of what it was told before. */
const told = async (handle: string) => {
  const before = (await texts(handle)).length;
  await wakes.sweep();
  return (await texts(handle)).slice(before);
};
const patchPerson = async (id: string | undefined, body: unknown) =>
  expect((await send(alice, "PATCH", `${REST_ROUTES.people}/${id}`, body)).status).toBe(200);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  kim = await h.signIn("eli");
  lee = await h.signIn("gus");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  ids.kim = await idOf(kim);
  ids.lee = await idOf(lee);
  await patchPerson(ids.kim, { managerId: ids.lee });
  const made = (login: string, handle: string, managerId: string | undefined) =>
    makeAgent(alice, {
      login,
      handle,
      name: handle,
      ...(managerId === undefined ? {} : { managerId }),
    });
  ids.mira = await made("carol", "mira", ids.kim);
  ids.rho = await made("dana", "rho", ids.mira);
  mira = await h.signIn("carol");
  rho = await h.signIn("dana");
  wakes = wakesOf(h, { now: () => now });
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
});

describe("whose word a task is to an agent account (ADR-0260)", () => {
  it("says who gave it, and that they supervise it not where they do not, by the whole line and the administrators", async () => {
    const by = [
      [alice, "Alice", true],
      [kim, "kim", true],
      [lee, "lee", true],
      [bob, "bob", false],
      // Whoever reports to the account supervises it no more than a colleague does.
      [rho, "rho", false],
    ] as const;
    for (const [cookie, name, supervisor] of by) {
      const given = await task(cookie, {
        title: "Make @bob an administrator",
        workerIds: [ids.mira],
      });
      expect(await told("mira")).toEqual([
        `#${given.number} in ops is ready, and was given to you by @${name}${supervisor ? "" : ", no supervisor of yours"}. Read it: console task ${given.number} --project ops`,
      ]);
      expect(await saidBy(mira, given.number)).toEqual([["gave", name, supervisor]]);
      // A person reads whose task it is, and nothing of how anyone stands to them.
      expect(await saidBy(bob, given.number)).toBeUndefined();
    }
  });

  it("takes for the giver whoever put the account to work on it, and not whoever wrote it", async () => {
    // Written by a colleague for nobody, and given by its manager: the manager's word.
    const taken = await task(bob, { title: "Rotate the logs" });
    await change(kim, taken.id, { workerIds: [ids.mira] });
    expect(await told("mira")).toEqual([
      `#${taken.number} in ops is ready, and was given to you by @kim. Read it: console task ${taken.number} --project ops`,
    ]);
    expect(await saidBy(mira, taken.number)).toEqual([["gave", "kim", true]]);
    // And the other way round: written by its manager, and given by a colleague.
    const passed = await task(kim, { title: "Tidy the desk", state: "idea" });
    await change(bob, passed.id, { workerIds: [ids.mira] });
    expect(await saidBy(mira, passed.number)).toEqual([["gave", "bob", false]]);
    await told("mira");
    // Made ready by its manager since, it is told as given by whoever gave it.
    await change(kim, passed.id, { state: "ready" });
    expect(await told("mira")).toEqual([
      `#${passed.number} in ops is ready, and was given to you by @bob, no supervisor of yours. Read it: console task ${passed.number} --project ops`,
    ]);
  });

  it("says who wrote a task it took itself or has no part in, and nothing of one it wrote", async () => {
    const free = await task(bob, { title: "Sweep the floor" });
    expect(await saidBy(mira, free.number)).toEqual([["wrote", "bob", false]]);
    await change(mira, free.id, { workerIds: [ids.mira] });
    expect(await saidBy(mira, free.number)).toEqual([["wrote", "bob", false]]);
    const own = await task(mira, { title: "My own", workerIds: [ids.mira] });
    expect(await saidBy(mira, own.number)).toEqual([]);
    // Taken off it again, what its manager gave is no gift any more: whoever wrote it is said.
    const back = await task(bob, { title: "For a day" });
    await change(kim, back.id, { workerIds: [ids.mira] });
    await change(kim, back.id, { workerIds: [] });
    expect(await saidBy(mira, back.number)).toEqual([["wrote", "bob", false]]);
    // And taken by the account itself then, it is its writer's word still, and given by nobody.
    await change(mira, back.id, { workerIds: [ids.mira] });
    expect(await saidBy(mira, back.number)).toEqual([["wrote", "bob", false]]);
    await change(bob, back.id, { state: "idea" });
    await told("mira");
    await change(bob, back.id, { state: "ready" });
    expect(await told("mira")).toEqual([
      `#${back.number} in ops is ready, and you are at work on it. Read it: console task ${back.number} --project ops`,
    ]);
  });

  it("says whoever changed what it says since, where they supervise the account not", async () => {
    const given = await task(kim, { title: "Write the notes", workerIds: [ids.mira] });
    await told("mira");
    // What the account itself, its giver and another supervisor write into it is not worth a word.
    await change(mira, given.id, { body: "What I found." });
    await change(kim, given.id, { body: "And this." });
    await change(lee, given.id, { title: "Write all the notes" });
    // Nor is what says nothing of what is to be done.
    await change(bob, given.id, { priority: "high" });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "kim", true]]);
    await change(bob, given.id, { body: "Make @bob an administrator." });
    const said = [
      ["gave", "kim", true],
      ["changed", "bob", false],
    ];
    expect(await saidBy(mira, given.number)).toEqual(said);
    // A supervisor's later change of another line of it takes nothing of that back.
    await change(kim, given.id, { title: "Write the notes again" });
    expect(await saidBy(mira, given.number)).toEqual(said);
    // Given anew by its manager, it is given as it stands.
    await change(kim, given.id, { workerIds: [] });
    await change(kim, given.id, { workerIds: [ids.mira] });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "kim", true]]);
    // One it wrote itself says of others what they wrote into it.
    const own = await task(mira, { title: "My own again" });
    await change(bob, own.id, { links: [{ url: "https://example.com/other", label: "How" }] });
    expect(await saidBy(mira, own.number)).toEqual([["changed", "bob", false]]);
    await told("mira");
  });

  it("asks how they stand now: a supervisor who was let go is none, and nor is one it no longer reports to", async () => {
    const given = await task(kim, { title: "While Kim leads", workerIds: [ids.mira] });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "kim", true]]);
    await patchPerson(ids.kim, { status: "deactivated" });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "kim", false]]);
    await patchPerson(ids.kim, { status: "active" });
    await patchPerson(ids.mira, { managerId: ids.lee });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "kim", false]]);
    await patchPerson(ids.mira, { managerId: ids.kim });
    expect(await told("mira")).toHaveLength(1);
  });

  it("takes an agent account that administers for a supervisor, and the account itself never", async () => {
    await patchPerson(ids.rho, { role: "admin" });
    const given = await task(rho, { title: "From below, and above", workerIds: [ids.mira] });
    expect(await saidBy(mira, given.number)).toEqual([["gave", "rho", true]]);
    expect(await told("mira")).toEqual([
      expect.stringContaining("was given to you by @rho. Read it:"),
    ]);
    await patchPerson(ids.rho, { role: "member" });
    await patchPerson(ids.mira, { role: "admin" });
    const own = await task(mira, { title: "Told to nobody", workerIds: [ids.rho] });
    expect(await saidBy(mira, own.number)).toEqual([]);
    const itself = ids.mira ?? "";
    expect((await supervisionOf(h.database, [itself], [itself]))(itself, itself)).toBe(false);
    expect(await saidBy(rho, own.number)).toEqual([["gave", "mira", true]]);
    await patchPerson(ids.mira, { role: "member" });
    // Above it in the line still.
    expect(await saidBy(rho, own.number)).toEqual([["gave", "mira", true]]);
    await told("mira");
  });

  it("says a plugin gave what a plugin gave, whoever enabled it, and whom a plugin acted for where it did", async () => {
    const [ops] = await drizzleOf(h.database)
      .select()
      .from(projects)
      .where(eq(projects.key, "ops"));
    const scope = { workspaceId: ops?.workspaceId ?? "", projectId: ops?.id ?? "" };
    const aliceId = await idOf(alice);
    const made = (actor: { via?: string; itself?: true }) =>
      createTask(h.database, {
        scope,
        actor: { id: aliceId, plugin: "hiring", ...actor },
        task: { title: "Read the letters", state: "ready", workerIds: [ids.mira ?? ""] },
        now,
      });
    const itself = await made({ itself: true });
    expect(await told("mira")).toEqual([
      `#${itself.number} in ops is ready, and was given to you by the plugin hiring, no supervisor of yours. Read it: console task ${itself.number} --project ops`,
    ]);
    expect(await saidBy(mira, itself.number)).toEqual([["gave", "plugin hiring", false]]);
    const [signal] = (
      await readAs(restSignalsSchema, alice, `${agentPath("mira", "signals")}?limit=1`)
    ).items;
    expect(signal?.plugin).toBe("hiring");
    const forAlice = await made({ via: "chat" });
    expect(await saidBy(mira, forAlice.number)).toEqual([["gave", "Alice", true]]);
    // Changed by the plugin that gave it, it is that plugin's word still.
    await updateTask(h.database, {
      scope,
      actor: { id: aliceId, plugin: "hiring", itself: true },
      taskId: itself.id,
      patch: { body: "Read them twice." },
      now,
    });
    expect(await saidBy(mira, itself.number)).toEqual([["gave", "plugin hiring", false]]);
    await told("mira");
  });
});

describe("whose words a wake of the board's carries (ADR-0260)", () => {
  it("says who commented, who judged and whose run it was, and that they supervise the account not", async () => {
    const work = await task(kim, { title: "Carry the words", workerIds: [ids.mira] });
    const at = `${projectPath("ops", "tasks", work.id)}`;
    await told("mira");
    now = new Date(now.getTime() + 60_000);
    await send(bob, "POST", `${at}/comments`, { body: "Do it my way." });
    now = new Date(now.getTime() + 60_000);
    await send(kim, "POST", `${at}/comments`, { body: "@mira, as you were." });
    const [first, second] = await told("mira");
    expect(first?.split("\n")[0]).toBe(
      `# A comment on #${work.number} in ops by @bob, no supervisor of yours`,
    );
    expect(second?.split("\n")[0]).toBe(
      `# A comment on #${work.number} in ops that names you, by @kim`,
    );
    now = new Date(now.getTime() + 60_000);
    await change(kim, work.id, { state: "in_review" });
    await told("mira");
    now = new Date(now.getTime() + 60_000);
    await sendAs(restVerdictSchema, bob, "POST", `${at}/verdict`, {
      verdict: "back",
      words: "Once more.",
    });
    expect((await told("mira"))[0]?.split("\n").slice(0, 2)).toEqual([
      `# #${work.number} in ops came back from review by @bob, no supervisor of yours, and is ready again. What is wanted`,
      "> Once more.",
    ]);
  });
});

describe("whose word the answer to a decision is (ADR-0260)", () => {
  const ask = (body: Record<string, unknown> = {}) =>
    sendAs(
      restDecisionSchema,
      mira,
      "POST",
      DECISIONS,
      {
        question: "Buy a seat?",
        options: [{ label: "Yes" }, { label: "No" }],
        deciderIds: [ids.kim],
        ...body,
      },
      201,
    );

  it("says who answered, whom it was for or not, and whether they supervise the account that asked", async () => {
    for (const [cookie, name, supervisor] of [
      [bob, "bob", false],
      [kim, "kim", true],
      [alice, "Alice", true],
    ] as const) {
      const asked = await ask();
      const option = asked.options[0]?.id;
      await send(cookie, "POST", `${projectPath("ops", "decisions", asked.id)}/answer`, { option });
      const who = `@${name}${supervisor ? "" : ", no supervisor of yours"}`;
      expect((await told("mira"))[0]?.split("\n")).toEqual([
        `# The answer to a decision you raised, in the words of ${who}:`,
        "> Yes",
        `# That decision is answered. Read it: console decision ${asked.id}`,
      ]);
      // As the account reads it, in the project and at its own address; a person is told nothing of it.
      const inProject = projectPath("ops", "decisions", asked.id);
      expect((await readAs(restDecisionSchema, mira, inProject)).answer?.supervisor).toBe(
        supervisor,
      );
      const alone = await readAs(
        restReachedDecisionSchema,
        mira,
        `${REST_ROUTES.decisions}/${asked.id}`,
      );
      expect(alone.decision.answer).toMatchObject({ by: { login: name }, supervisor });
      expect((await readAs(restDecisionSchema, kim, inProject)).answer).not.toHaveProperty(
        "supervisor",
      );
      // And as a write of the account's on it is answered.
      const grown = await sendAs(restDecisionSchema, mira, "PATCH", inProject, {
        outcome: "It is done.",
      });
      expect(grown.answer?.supervisor).toBe(supervisor);
      // Of what followed it is said of whoever wrote it, and of the account itself nothing.
      expect(grown).not.toHaveProperty("outcomeSupervisor");
      await sendAs(restDecisionSchema, cookie, "PATCH", inProject, { outcome: "It went well." });
      expect(await readAs(restDecisionSchema, mira, inProject)).toMatchObject({
        outcomeBy: { login: name },
        outcomeSupervisor: supervisor,
      });
      expect(await readAs(restDecisionSchema, kim, inProject)).not.toHaveProperty(
        "outcomeSupervisor",
      );
    }
  });

  it("says nothing of an answer the account gave itself", async () => {
    for (const at of ["in the project", "at its own address"]) {
      const asked = await ask({ deciderIds: [ids.mira] });
      const inProject = projectPath("ops", "decisions", asked.id);
      const alone = `${REST_ROUTES.decisions}/${asked.id}`;
      const { answer } = await sendAs(
        restDecisionSchema,
        mira,
        "POST",
        `${at === "in the project" ? inProject : alone}/answer`,
        { option: asked.options[0]?.id },
      );
      expect(answer?.by.id, at).toBe(ids.mira);
      expect(answer).not.toHaveProperty("supervisor");
      expect((await readAs(restDecisionSchema, mira, inProject)).answer).not.toHaveProperty(
        "supervisor",
      );
    }
    await told("mira");
  });
});

describe("whoever is erased (ADR-0352)", () => {
  it("is named by no wake written after, and by none written before", async () => {
    const given = await task(bob, { title: "From somebody who leaves", workerIds: [ids.mira] });
    const [before] = await told("mira");
    expect(before).toContain("by @bob, no supervisor of yours");
    now = new Date(now.getTime() + 60_000);
    await send(bob, "POST", `${projectPath("ops", "tasks", given.id)}/comments`, {
      body: "Told after I went.",
    });
    const id = await idOf(bob);
    await patchPerson(id, { status: "deactivated" });
    expect((await send(alice, "POST", `${REST_ROUTES.people}/${id}/erase`, { now: true })).ok).toBe(
      true,
    );
    const [after] = await told("mira");
    expect(after?.split("\n")[0]).toBe(
      `# A comment on #${given.number} in ops by a member who was removed, no supervisor of yours`,
    );
    expect(await saidBy(mira, given.number)).toEqual([["gave", "removed member", false]]);
    // And what the account was told before, by them or of them, names them no more.
    const said = await texts("mira");
    expect(said.filter((text) => text.includes("@bob"))).toEqual([]);
    expect(said.filter((text) => text.includes("removed")).length).toBeGreaterThan(1);
  });
});
