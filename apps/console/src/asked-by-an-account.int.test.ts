import {
  agentPath,
  projectPath,
  REST_ROUTES,
  type RestDecision,
  restDecisionSchema,
  restMyDecisionsSchema,
  restRunSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { raiseDecision } from "./db/queries/decisions.js";
import type { Actor } from "./db/queries/events.js";
import { projects } from "./db/schema.js";
import { type As, apiOf, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Whom a question is for that names nobody (ADR-0042): the person who asks it, and for an agent
// account whoever answers for the account, so that it never asks itself and waits. On a database
// of its own; the tests run in order.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "carol", "dana"],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, makeAgent } = apiOf(h);

const now = new Date("2026-11-10T09:00:00.000Z");
/** Administers. */
let alice: string;
/** Whom the account reports to: a plain member. */
let bob: string;
/** Whom Bob reports to: a plain member. */
let carol: string;
/** A member of the project, and nothing to the account. */
let dana: string;
/** The account. */
let mira: string;
/** An agent account that administers, and reports to nobody. */
let ada: string;
const ids = { alice: "", bob: "", carol: "", dana: "", mira: "", ada: "" };

const body = (over: Record<string, unknown> = {}) => ({
  question: "Which of the two?",
  options: [{ label: "The first" }, { label: "The second" }],
  ...over,
});
/** Asks in a project, and says whom it is for. */
const asked = async (as: As, over: Record<string, unknown> = {}, project = "ops") => {
  const at = projectPath(project, "decisions");
  return forWhom(await sendAs(restDecisionSchema, as, "POST", at, body(over), 201));
};
const forWhom = (decision: RestDecision) => decision.deciders.map((one) => one.id);
const patchPerson = async (as: As, id: string, change: unknown) =>
  expect((await send(as, "PATCH", `${REST_ROUTES.people}/${id}`, change)).status).toBe(200);
const join = async (project: string, personId: string) =>
  expect(
    (await send(alice, "POST", projectPath(project, "members"), { personId, role: "member" }))
      .status,
  ).toBe(201);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  carol = await h.signIn("carol");
  dana = await h.signIn("dana");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
  ids.alice = await idOf(alice);
  ids.bob = await idOf(bob);
  ids.carol = await idOf(carol);
  ids.dana = await idOf(dana);
  await patchPerson(alice, ids.bob, { managerId: ids.carol });
  ids.mira = await makeAgent(alice, {
    login: "acme-mira",
    handle: "mira",
    name: "Mira",
    managerId: ids.bob,
  });
  ids.ada = await makeAgent(alice, { login: "acme-nell", handle: "ada", name: "Ada" });
  await patchPerson(alice, ids.ada, { role: "admin" });
  mira = await h.signIn("acme-mira");
  ada = await h.signIn("acme-nell");
});

describe("a question that names nobody (ADR-0042)", () => {
  it("is for the person who asks it", async () => {
    expect(await asked(bob)).toEqual([ids.bob]);
    expect(await asked(alice)).toEqual([ids.alice]);
  });

  it("is for an agent account's manager, who finds it among their own, and holds nobody else off", async () => {
    const task = await sendAs(
      restTaskSchema,
      mira,
      "POST",
      projectPath("ops", "tasks"),
      { title: "The plan", assigneeId: ids.mira },
      201,
    );
    const run = await sendAs(
      restRunSchema,
      mira,
      "POST",
      projectPath("ops", "runs"),
      { taskId: task.id, agent: "claude-code" },
      201,
    );
    const at = projectPath("ops", "decisions");
    const decision = await sendAs(
      restDecisionSchema,
      mira,
      "POST",
      at,
      body({ runId: run.id }),
      201,
    );
    expect(forWhom(decision)).toEqual([ids.bob]);
    const waiting = async (as: As) =>
      (await readAs(restMyDecisionsSchema, as, `${REST_ROUTES.decisions}?open=true`)).items.map(
        (one) => one.decision.id,
      );
    expect(await waiting(bob)).toContain(decision.id);
    expect(await waiting(mira)).not.toContain(decision.id);
    // It says whom it waits for and no more: whoever works in the project may answer.
    const answered = await sendAs(restDecisionSchema, dana, "POST", `${at}/${decision.id}/answer`, {
      option: "1",
    });
    expect(answered.answer?.by.id).toBe(ids.dana);
  });

  it("is for whom the account names, itself among them", async () => {
    expect(await asked(mira, { deciderId: ids.dana })).toEqual([ids.dana]);
    expect(await asked(mira, { deciderIds: [ids.mira] })).toEqual([ids.mira]);
  });

  it("is for nobody who answers the account's costs and is no supervisor of it", async () => {
    const path = agentPath("mira", "settings");
    const settings = (costs: unknown) => send(bob, "PATCH", path, { settings: { costs } });
    expect((await settings([ids.dana])).status).toBe(200);
    expect(await asked(mira)).toEqual([ids.bob]);
    expect(await asked(mira, { cost: "40 dollars a month" })).toEqual([ids.bob, ids.dana]);
    expect((await settings(null)).status).toBe(200);
  });

  it("is for every supervisor who works in the project where the manager does not", async () => {
    await join("vault", ids.mira);
    const administrators = [ids.alice, ids.ada].sort();
    expect((await asked(mira, {}, "vault")).sort()).toEqual(administrators);
    // Whom they named for its costs works here, and is asked nothing else where the manager is not.
    await join("vault", ids.dana);
    const costs = (named: unknown) =>
      send(alice, "PATCH", agentPath("mira", "settings"), { settings: { costs: named } });
    expect((await costs([ids.dana])).status).toBe(200);
    expect((await asked(mira, {}, "vault")).sort()).toEqual(administrators);
    expect((await costs(null)).status).toBe(200);
    await join("vault", ids.carol);
    expect((await asked(mira, {}, "vault")).sort()).toEqual([...administrators, ids.carol].sort());
    await join("vault", ids.bob);
    expect(await asked(mira, {}, "vault")).toEqual([ids.bob]);
    await patchPerson(alice, ids.bob, { status: "deactivated" });
    expect((await asked(mira, {}, "vault")).sort()).toEqual([...administrators, ids.carol].sort());
    await patchPerson(alice, ids.bob, { status: "active" });
  });

  it("reaches the manager outside the project where a plugin asks it for the account", async () => {
    await h.project(alice, { key: "leave", name: "Leave", visibility: "private" });
    const [scope] = await drizzleOf(h.database)
      .select({ workspaceId: projects.workspaceId, projectId: projects.id })
      .from(projects)
      .where(eq(projects.key, "leave"));
    if (scope === undefined) {
      throw new Error("no project");
    }
    const raised = async (actor: Omit<Actor, "id"> = {}) => {
      const { deciders } = await raiseDecision(h.database, {
        scope,
        actor: { id: ids.mira, ...actor },
        decision: { question: "A day off?", options: ["Yes", "No"] },
        now,
      });
      return deciders.map((one) => one.id).sort();
    };
    expect(await raised({ plugin: "leave" })).toEqual([ids.bob]);
    expect(await raised()).toEqual([ids.alice, ids.ada].sort());
    // What a plugin asks of its own accord is no question of whoever enabled it: they answer it.
    expect(await raised({ plugin: "leave", itself: true })).toEqual([ids.mira]);
  });

  it("is an administering account's own only where nobody else answers for it", async () => {
    expect(await asked(ada)).toEqual([ids.alice]);
    await patchPerson(ada, ids.alice, { status: "deactivated" });
    expect(await asked(ada)).toEqual([ids.ada]);
    await patchPerson(ada, ids.alice, { status: "active" });
    alice = await h.signIn("alice");
    await patchPerson(alice, ids.ada, { managerId: ids.dana });
    expect(await asked(ada)).toEqual([ids.dana]);
  });
});
