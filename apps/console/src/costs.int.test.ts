import {
  agentPath,
  ERASED_AGENT,
  MAX_NOTIFICATIONS_PAGE,
  MAX_SIGNALS_PAGE_LIMIT,
  projectPath,
  REST_ROUTES,
  type RestDecision,
  restAgentSettingsSchema,
  restDecisionSchema,
  restDecisionsSchema,
  restErrorSchema,
  restEventsSchema,
  restMyDecisionsSchema,
  restNotificationsSchema,
  restReachedDecisionSchema,
  restSignalsSchema,
  restTaskSchema,
  restWorkSchema,
} from "@skillcdn/console/api";
import { and, asc, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf, type Transaction } from "./db/client.js";
import { grantAdministrator, revokeAdministrator } from "./db/queries/admins.js";
import { answerDecision } from "./db/queries/decisions.js";
import { makeNotification } from "./db/queries/notifications.js";
import { savePerson } from "./db/queries/people.js";
import { whereAnswerersMove } from "./db/queries/who-answers.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { decisions, events, people, projects } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { PluginBoard } from "./plugins/board.js";
import { heardWhile } from "./testing/accounts-told.js";
import { type As, apiOf, bearer, boardOf, errorOf, wakesOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { callersOf } from "./testing/plugin-callers.js";

// Who answers what an agent account may not do on its own word (ADR-0374): what costs money, or
// what cannot be undone. Its supervisors and whom they named, held by the console wherever an
// answer comes from. On a database of its own; the tests run in order.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [
    createFixtureProvider("gh", { changed: { eli: { login: "kim" }, gus: { login: "lee" } } }),
  ],
  admins: ["alice"],
  listed: ["alice", "bob", "kim", "lee"],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, makeAgent, tokenOf } = apiOf(h);

const now = new Date("2026-11-10T09:00:00.000Z");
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
/** An agent account that administers, and stands in no line of Mira's. */
let ada: string;
const ids: Record<"alice" | "bob" | "kim" | "lee" | "mira" | "rho" | "ada", string> = {
  alice: "",
  bob: "",
  kim: "",
  lee: "",
  mira: "",
  rho: "",
  ada: "",
};

const DECISIONS = projectPath("ops", "decisions");
const at = (decision: Pick<RestDecision, "id">) => projectPath("ops", "decisions", decision.id);
const alone = (decision: Pick<RestDecision, "id">) => `${REST_ROUTES.decisions}/${decision.id}`;
const COST = "40 dollars a month, for one seat";
const body = (over: Record<string, unknown> = {}) => ({
  question: "Buy a seat?",
  options: [{ label: "Yes" }, { label: "No" }],
  ...over,
});
const ask = (as: As = mira, over: Record<string, unknown> = {}) =>
  sendAs(restDecisionSchema, as, "POST", DECISIONS, body({ cost: COST, ...over }), 201);
const answer = (as: As, decision: Pick<RestDecision, "id">, over: Record<string, unknown> = {}) =>
  send(as, "POST", `${at(decision)}/answer`, { option: "1", ...over });
const taken = async (as: As, decision: Pick<RestDecision, "id">, over = {}) =>
  await sendAs(restDecisionSchema, as, "POST", `${at(decision)}/answer`, { option: "1", ...over });
const named = (decision: RestDecision) => decision.deciders.map((one) => one.id);
const costs = (as: As, value: unknown, handle = "mira") =>
  send(as, "PATCH", agentPath(handle, "settings"), { settings: { costs: value } });
/** Puts a member in a project that is for those listed, or takes them off, as somebody who may. */
const membersOf = (key: string) => projectPath(key, "members");
const join = async (key: string, personId: string, as: As = alice) =>
  expect((await send(as, "POST", membersOf(key), { personId, role: "member" })).status).toBe(201);
const leave = async (key: string, personId: string, as: As = alice) =>
  expect((await send(as, "DELETE", `${membersOf(key)}/${personId}`)).ok).toBe(true);
/** The workspace the tests are in, and the project the most of them ask in. */
const place = async () => {
  const [row] = await drizzleOf(h.database)
    .select({ workspaceId: projects.workspaceId, projectId: projects.id })
    .from(projects)
    .where(eq(projects.key, "ops"));
  if (row === undefined) {
    throw new Error("no project");
  }
  return row;
};
const patchPerson = async (as: As, id: string, change: unknown) =>
  expect((await send(as, "PATCH", `${REST_ROUTES.people}/${id}`, change)).status).toBe(200);
/** What the next pass says to Mira, and nothing of what she was told before. */
const texts = async () =>
  (
    await readAs(
      restSignalsSchema,
      alice,
      `${agentPath("mira", "signals")}?limit=${MAX_SIGNALS_PAGE_LIMIT}`,
    )
  ).items
    .map((signal) => signal.text)
    .reverse();
const told = async () => {
  const before = (await texts()).length;
  await wakes.sweep();
  return (await texts()).slice(before);
};

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  kim = await h.signIn("eli");
  lee = await h.signIn("gus");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  ids.alice = await idOf(alice);
  ids.bob = await idOf(bob);
  ids.kim = await idOf(kim);
  ids.lee = await idOf(lee);
  await patchPerson(alice, ids.kim, { managerId: ids.lee });
  const made = (login: string, handle: string, managerId: string | undefined) =>
    makeAgent(alice, {
      login,
      handle,
      name: handle[0]?.toUpperCase() + handle.slice(1),
      ...(managerId === undefined ? {} : { managerId }),
    });
  ids.mira = await made("carol", "mira", ids.kim);
  ids.rho = await made("dana", "rho", ids.mira);
  ids.ada = await made("acme-nell", "ada", undefined);
  await patchPerson(alice, ids.ada, { role: "admin" });
  mira = await h.signIn("carol");
  rho = await h.signIn("dana");
  ada = await h.signIn("acme-nell");
  wakes = wakesOf(h, { now: () => now });
  await wakes.sweep();
});

afterAll(async () => {
  await wakes?.close();
});

describe("what an agent account asks for a cost (ADR-0374)", () => {
  it("is for its manager where it names nobody, says what it costs, and holds the rest off", async () => {
    const asked = await ask();
    expect(named(asked)).toEqual([ids.kim]);
    // To the account that asked, which may not answer itself.
    expect(asked.cost).toEqual({ for: COST, mayAnswer: false });
    // A colleague, whoever reports to the account, and the account itself, at both addresses:
    // refused with whom it waits for, and nothing is kept.
    for (const as of [bob, rho, mira]) {
      for (const address of [at(asked), alone(asked)]) {
        const refused = await send(as, "POST", `${address}/answer`, { option: "1" });
        expect(refused.status, address).toBe(403);
        const { error } = restErrorSchema.parse(await refused.json());
        expect(error.code).toBe("decision.for_supervisors");
        expect(error.decision?.deciders.map((one) => one.id)).toEqual([ids.kim]);
      }
    }
    expect((await readAs(restDecisionSchema, bob, at(asked))).answer).toBeNull();
    // What they know of it they say beside it, on its task, as on any.
    const task = await sendAs(
      restTaskSchema,
      kim,
      "POST",
      projectPath("ops", "tasks"),
      { title: "A seat" },
      201,
    );
    const about = await ask(mira, { taskId: task.id });
    expect(about.taskNumber).toBe(task.number);
    const comment = await send(bob, "POST", `${projectPath("ops", "tasks", task.id)}/comments`, {
      body: "We have one to spare.",
    });
    expect(comment.status).toBe(201);
  });

  it("is answered by every supervisor of the account: its manager, whoever is above them, an administrator out of the line", async () => {
    for (const [as, id] of [
      [kim, ids.kim],
      [lee, ids.lee],
      [alice, ids.alice],
      [ada, ids.ada],
    ] as const) {
      const asked = await ask();
      expect((await readAs(restDecisionSchema, as, at(asked))).cost?.mayAnswer).toBe(true);
      const answered = await taken(as, asked);
      expect(answered.answer?.by.id).toBe(id);
      // Answered, it says what it cost and holds nobody off any more.
      expect(answered.cost).toEqual({ for: COST });
    }
  });

  it("says to each who reads it whether they answer it, on every list and at its own address", async () => {
    const asked = await ask(mira, { deciderIds: [ids.kim, ids.lee] });
    for (const [as, may] of [
      [kim, true],
      [lee, true],
      [alice, true],
      [bob, false],
      [mira, false],
    ] as const) {
      const { items } = await readAs(restDecisionsSchema, as, `${DECISIONS}?open=true`);
      expect(items.find((one) => one.id === asked.id)?.cost?.mayAnswer).toBe(may);
      const reached = await readAs(restReachedDecisionSchema, as, alone(asked));
      expect(reached.mayAnswer).toBe(may);
      expect(reached.decision.cost?.mayAnswer).toBe(may);
    }
    const plate = await readAs(restWorkSchema, kim, REST_ROUTES.work);
    expect(plate.decisions.find(({ decision }) => decision.id === asked.id)?.decision.cost).toEqual(
      { for: COST, mayAnswer: true },
    );
    const raised = await readAs(
      restMyDecisionsSchema,
      mira,
      `${REST_ROUTES.decisions}?raised=true&open=true`,
    );
    expect(raised.items.find(({ decision }) => decision.id === asked.id)?.decision.cost).toEqual({
      for: COST,
      mayAnswer: false,
    });
    await taken(kim, asked);
  });

  it("is addressed to nobody who may not answer it, as it is asked and after", async () => {
    const wrong = await send(mira, "POST", DECISIONS, body({ cost: COST, deciderIds: [ids.bob] }));
    expect([wrong.status, await errorOf(wrong)]).toEqual([403, "decision.for_supervisors"]);
    const asked = await ask(mira, { deciderIds: [ids.lee] });
    expect(named(asked)).toEqual([ids.lee]);
    const pass = (as: As, ...deciderIds: string[]) =>
      send(as, "PUT", `${at(asked)}/deciders`, { deciderIds });
    // A colleague passes on nothing of it, not even to a supervisor; the account and a
    // supervisor do, and to a supervisor alone.
    for (const [as, to] of [
      [bob, ids.kim],
      [mira, ids.bob],
      [mira, ids.mira],
      [kim, ids.bob],
    ] as const) {
      const refused = await pass(as, to);
      expect([refused.status, await errorOf(refused)]).toEqual([403, "decision.for_supervisors"]);
    }
    expect((await pass(mira, ids.kim)).status).toBe(200);
    expect((await pass(kim, ids.alice, ids.lee)).status).toBe(200);
    expect(named(await readAs(restDecisionSchema, mira, at(asked)))).toEqual([ids.alice, ids.lee]);
    await taken(lee, asked);
  });

  it("is worded by the account that asked and by who answers it, and by nobody else", async () => {
    const asked = await ask(mira, { body: "One seat." });
    const write = (as: As, patch: unknown) => send(as, "PATCH", at(asked), patch);
    for (const as of [bob, rho]) {
      const refused = await write(as, { body: "Ten seats, a year ahead." });
      expect([refused.status, await errorOf(refused)]).toEqual([403, "decision.for_supervisors"]);
    }
    // The same text is no change, and what followed is anybody's to write, as of any decision.
    expect((await write(bob, { body: "One seat." })).status).toBe(200);
    expect((await write(bob, { outcome: "The shop answered." })).status).toBe(200);
    expect(await readAs(restDecisionSchema, kim, at(asked))).toMatchObject({ body: "One seat." });
    expect((await write(mira, { body: "One seat, for the tester." })).status).toBe(200);
    expect((await write(kim, { body: "One seat, until June." })).status).toBe(200);
    // A question of no cost is anybody's to mend.
    const plain = await sendAs(restDecisionSchema, mira, "POST", DECISIONS, body(), 201);
    expect((await send(bob, "PATCH", at(plain), { body: "Mended." })).status).toBe(200);
    await taken(kim, asked);
  });

  it("is asked of the supervisors who may work in its project, where its manager may not", async () => {
    await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
    await join("vault", ids.mira);
    const asked = await sendAs(
      restDecisionSchema,
      mira,
      "POST",
      projectPath("vault", "decisions"),
      body({ cost: COST }),
      201,
    );
    expect(named(asked).sort()).toEqual([ids.ada, ids.alice].sort());
    // Its manager is asked nothing there, and what they say to the account counts all the same.
    const written = await sendAs(
      restDecisionSchema,
      mira,
      "POST",
      `${projectPath("vault", "decisions", asked.id)}/answer`,
      { option: "1", by: ids.kim },
    );
    expect(written.answer?.by.id).toBe(ids.kim);
    // They are told so, though nothing else of that project reaches them.
    await wakes.sweep();
    const { items } = await readAs(restNotificationsSchema, kim, REST_ROUTES.notifications);
    expect(items[0]).toMatchObject({ kind: "agent", event: { decisionId: asked.id } });
    // They read it where that leads, and nothing else of the project; nobody else out of it does.
    const read = await readAs(restReachedDecisionSchema, kim, alone(asked));
    expect([read.decision.id, read.mayAnswer]).toEqual([asked.id, false]);
    expect((await send(kim, "GET", projectPath("vault", "decisions", asked.id))).status).toBe(404);
    expect((await send(lee, "GET", alone(asked))).status).toBe(404);

    // What followed is written for the project, and is read by whoever reads the decision there.
    await sendAs(restDecisionSchema, alice, "PATCH", projectPath("vault", "decisions", asked.id), {
      outcome: "Bought, and the shop's own door code came with it.",
    });
    const followed = async (as: As) => {
      const { decision } = await readAs(restReachedDecisionSchema, as, alone(asked));
      return [decision.outcome, decision.outcomeBy?.id, decision.outcomeAt === null];
    };
    const inside = ["Bought, and the shop's own door code came with it.", ids.alice, false];
    expect(await followed(kim)).toEqual([null, undefined, true]);
    for (const as of [alice, mira]) {
      expect(await followed(as)).toEqual(inside);
    }
    // A plugin that acts for one of them is told no more than they are.
    const workspace = await ensureWorkspace(h.database, { name: "Acme", now });
    const board = new PluginBoard({
      database: h.database,
      workspace: async () => workspace,
      clock: { now: () => now },
    });
    const { person } = callersOf((login) => ids[login as keyof typeof ids]);
    const byPlugin = async (login: "kim" | "alice") => {
      const context = {
        key: "chat",
        manifest: { roles: { member: {} }, defaultRole: "member" },
        install: { projects: ["vault"], boardProjectId: undefined, enabledBy: ids.alice },
        collections: [],
        caller: person(login),
        consent: ["board:read"],
      };
      const read = await board.call(context as never, "console.decisions", "get", [asked.id]);
      const decision = restDecisionSchema.parse(read);
      return [decision.outcome, decision.outcomeBy?.id, decision.outcomeAt === null];
    };
    expect(await byPlugin("kim")).toEqual([null, undefined, true]);
    expect(await byPlugin("alice")).toEqual(inside);
    // The way in lasts while they answer for the account, and is no other than that.
    await patchPerson(alice, ids.mira, { managerId: ids.bob });
    expect((await send(kim, "GET", alone(asked))).status).toBe(404);
    expect((await costs(bob, [ids.kim])).status).toBe(200);
    expect(await followed(kim)).toEqual([null, undefined, true]);
    expect((await costs(bob, null)).status).toBe(200);
    expect((await send(kim, "GET", alone(asked))).status).toBe(404);
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
    await join("vault", ids.kim);
    expect(await followed(kim)).toEqual(inside);
    await leave("vault", ids.kim);
    expect(await followed(kim)).toEqual([null, undefined, true]);
  });

  it("is a person's own to say where their agent asks, and changes nothing of what a person asks", async () => {
    const token = bearer(await tokenOf(kim, "Claude Code"));
    const refused = await send(token, "POST", DECISIONS, body({ cost: COST }));
    expect(refused.status).toBe(400);
    const { error } = restErrorSchema.parse(await refused.json());
    expect(error.code).toBe("request.invalid");
    expect(error.message).toContain("ask it without");
    const plain = await sendAs(restDecisionSchema, token, "POST", DECISIONS, body(), 201);
    expect(plain).not.toHaveProperty("cost");
    expect((await answer(bob, plain)).status).toBe(200);
    // Nor of who may answer what an account asks without it, though that is for its manager too.
    const other = await sendAs(restDecisionSchema, mira, "POST", DECISIONS, body(), 201);
    expect(named(other)).toEqual([ids.kim]);
    expect((await taken(bob, other)).answer?.by.id).toBe(ids.bob);
  });

  it("is answered by a supervisor's own agent in their name", async () => {
    const asked = await ask();
    const answered = await taken(bearer(await tokenOf(kim, "Codex")), asked);
    expect(answered.answer).toMatchObject({ by: { id: ids.kim }, agent: "Codex" });
  });

  it("is held where a plugin answers for a member too", async () => {
    const asked = await ask();
    const scope = await place();
    const byPlugin = (id: string) =>
      answerDecision(h.database, {
        scope,
        actor: { id, plugin: "chat", via: "chat" },
        decisionId: asked.id,
        option: "1",
        own: undefined,
        note: undefined,
        now,
      });
    await expect(byPlugin(ids.bob)).rejects.toMatchObject({ code: "decision.for_supervisors" });
    expect((await byPlugin(ids.kim)).answer?.by.id).toBe(ids.kim);
  });
});

describe("an answer the account was given elsewhere (ADR-0374)", () => {
  it("is written down as whose it was, by the account that asked, where they may answer", async () => {
    await told();
    const asked = await ask();
    // Whoever may not answer on the board may not at the messenger either.
    const colleague = await answer(mira, asked, { by: ids.bob });
    expect([colleague.status, await errorOf(colleague)]).toEqual([403, "decision.for_supervisors"]);
    const itself = await answer(mira, asked, { by: ids.mira });
    expect([itself.status, await errorOf(itself)]).toEqual([403, "decision.for_supervisors"]);
    // Kim left this one to Bob, whom nobody named: his word is Kim's here, and the note says so.
    const note = "Said at the messenger: as @bob says, who said yes.";
    const answered = await taken(mira, asked, { by: ids.kim, note });
    // Kim's answer, through the account, and a supervisor's to it.
    expect(answered.answer).toMatchObject({
      by: { id: ids.kim },
      agent: "Mira",
      supervisor: true,
      note,
    });
    // The doing is the account's, which is told nothing of its own act; the feed says whose it was.
    expect(await told()).toEqual([]);
    const { items } = await readAs(
      restEventsSchema,
      alice,
      `${projectPath("ops", "events")}?latest=true&limit=1`,
    );
    expect(items[0]).toMatchObject({
      kind: "decision.answered",
      actor: { id: ids.mira },
      data: { option: "Yes", login: "kim", personId: ids.kim },
    });
    // It was for this question alone: the next is Bob's to answer no more than this one was.
    expect((await answer(bob, await ask())).status).toBe(403);
  });

  it("is told to whose it was, wherever they are and whatever they turned off, and to nobody else it was for", async () => {
    const bell = async (as: As) => {
      await wakes.sweep();
      const { items } = await readAs(
        restNotificationsSchema,
        as,
        `${REST_ROUTES.notifications}?limit=${MAX_NOTIFICATIONS_PAGE}`,
      );
      return items.flatMap(({ kind, event, project }) =>
        event.kind === "decision.answered" ? [{ kind, id: event.decisionId, project }] : [],
      );
    };
    const settings = `${REST_ROUTES.notifications}/settings`;
    expect((await send(kim, "PUT", settings, { projectsOff: ["ops"] })).status).toBe(200);
    expect((await costs(kim, [ids.bob])).status).toBe(200);
    const asked = await ask();
    expect(named(asked)).toEqual([ids.kim, ids.bob]);
    await taken(mira, asked, { by: ids.kim });
    const news = { kind: "agent", id: asked.id, project: null };
    expect((await bell(kim))[0]).toEqual(news);
    expect((await bell(bob)).some(({ id }) => id === asked.id)).toBe(false);
    // One they gave themselves is no news to them.
    const own = await ask();
    await taken(kim, own);
    expect((await bell(kim))[0]).toEqual(news);
    expect((await send(kim, "PUT", settings, { projectsOff: [] })).status).toBe(200);
    expect((await costs(kim, null)).status).toBe(200);

    // An agent account that supervises another is told in words, which wait for its next turn.
    await told();
    const below = await ask(rho);
    await told();
    await taken(rho, below, { by: ids.mira });
    expect(await told()).toEqual([
      `@rho wrote down an answer of yours to what it asked for a cost. If you gave none, tell @rho and whoever is above you. Read it: console decision ${below.id}`,
    ]);
    // It asks nothing of her, so it begins no turn.
    const { items } = await readAs(
      restSignalsSchema,
      alice,
      `${agentPath("mira", "signals")}?limit=${MAX_SIGNALS_PAGE_LIMIT}`,
    );
    expect(items.find(({ text }) => text.includes(below.id))).toMatchObject({ waits: true });
  });

  it("is written by nobody else, and of no other question", async () => {
    const asked = await ask();
    const plain = await sendAs(restDecisionSchema, mira, "POST", DECISIONS, body(), 201);
    for (const [as, decision, by] of [
      [bob, asked, ids.kim],
      [rho, asked, ids.kim],
      // Not a supervisor of the account either, who answers it as themselves.
      [lee, asked, ids.kim],
      [mira, plain, ids.kim],
    ] as const) {
      const refused = await answer(as, decision, { by });
      expect([refused.status, await errorOf(refused)]).toEqual([
        403,
        "decision.not_yours_to_relay",
      ]);
    }
    await taken(kim, asked);
  });
});

describe("whom the supervisors of an account name for its costs (ADR-0374)", () => {
  it("is a supervisor's to say, of members who are in, and never the account itself", async () => {
    for (const [as, value, status, code] of [
      [mira, "itself", 403, "agent.setting_supervised"],
      [mira, [ids.bob], 403, "agent.setting_supervised"],
      [bob, [ids.bob], 403, "auth.forbidden"],
      [kim, [ids.mira], 400, "request.invalid"],
      // Nor whoever reports to it, whom it tells what to do.
      [kim, [ids.rho], 400, "request.invalid"],
      [kim, ["00000000-0000-7000-8000-000000000000"], 400, "request.invalid"],
      [kim, ["bob"], 400, "request.invalid"],
    ] as const) {
      const refused = await costs(as, value);
      expect([refused.status, await errorOf(refused)], JSON.stringify(value)).toEqual([
        status,
        code,
      ]);
    }
    expect((await costs(kim, [ids.bob])).status).toBe(200);
    // The account reads it, as it reads what bounds its costs.
    expect(
      (await readAs(restAgentSettingsSchema, mira, agentPath("me", "settings"))).settings.costs,
    ).toEqual([ids.bob]);
  });

  it("takes a member by their id in any case, and keeps it as the console writes it", async () => {
    expect((await costs(kim, [ids.lee.toUpperCase()])).status).toBe(200);
    expect(
      (await readAs(restAgentSettingsSchema, kim, agentPath("mira", "settings"))).settings.costs,
    ).toEqual([ids.lee]);
    const asked = await ask(mira, { deciderIds: [ids.kim.toUpperCase()] });
    expect(named(asked)).toEqual([ids.kim]);
    const anew = await sendAs(restDecisionSchema, mira, "PUT", `${at(asked)}/deciders`, {
      deciderIds: [ids.lee.toUpperCase()],
    });
    expect(named(anew)).toEqual([ids.lee]);
    const answered = await taken(mira, asked, { by: ids.kim.toUpperCase() });
    expect(answered.answer?.by.id).toBe(ids.kim);
    expect((await costs(kim, [ids.bob])).status).toBe(200);
  });

  it("counts for the account as a supervisor's answer does, and for its costs alone", async () => {
    await told();
    const asked = await ask();
    // The manager first, then whom they named: each finds it among their own.
    expect(named(asked)).toEqual([ids.kim, ids.bob]);
    const answered = await taken(bob, asked);
    expect(answered.answer?.by.id).toBe(ids.bob);
    const [said] = await told();
    // The answer counts, and whoever gave it is no supervisor of hers in anything else they say.
    expect(said?.split("\n")[0]).toBe(
      "# The answer to a decision you raised, in the words of @bob, no supervisor of yours, but this was theirs to answer:",
    );
    // To each account that reads it, whether they supervise that account, and not whose it was.
    for (const as of [mira, rho, ada]) {
      expect((await readAs(restDecisionSchema, as, at(asked))).answer?.supervisor).toBe(false);
    }
    // Their word of what is no cost is what it was.
    const plain = await sendAs(restDecisionSchema, mira, "POST", DECISIONS, body(), 201);
    await taken(bob, plain);
    expect((await told())[0]?.split("\n")[0]).toBe(
      "# The answer to a decision you raised, in the words of @bob, no supervisor of yours:",
    );
    // Whoever was named for one account answers for no other.
    const other = await ask(rho);
    expect((await answer(bob, other)).status).toBe(403);
    await taken(kim, other);
  });

  it("holds as it stands when the answer is given: one let go, or named no longer, answers nothing", async () => {
    const asked = await ask();
    await patchPerson(alice, ids.bob, { status: "deactivated" });
    expect(named(await ask())).toEqual([ids.kim]);
    // One named before who has left is no reason to refuse who is named beside them, and is
    // named by nobody anew.
    expect((await costs(kim, [ids.bob, ids.lee])).status).toBe(200);
    expect((await costs(kim, [ids.lee])).status).toBe(200);
    const gone = await costs(kim, [ids.lee, ids.bob]);
    expect([gone.status, await errorOf(gone)]).toEqual([400, "request.invalid"]);
    await patchPerson(alice, ids.bob, { status: "active" });
    bob = await h.signIn("bob");
    expect((await costs(kim, null)).status).toBe(200);
    expect((await answer(bob, asked)).status).toBe(403);
    await taken(kim, asked);
  });

  it("counts nobody who comes to report to the account, and an administrator as ever", async () => {
    expect((await costs(kim, [ids.bob])).status).toBe(200);
    const asked = await ask();
    expect(named(asked)).toEqual([ids.kim, ids.bob]);
    // Below her by one more, who reports to her.
    await patchPerson(alice, ids.bob, { managerId: ids.rho });
    const left = await readAs(restDecisionSchema, bob, at(asked));
    expect([named(left), left.cost?.mayAnswer]).toEqual([[ids.kim], false]);
    expect((await answer(bob, asked)).status).toBe(403);
    // Named before, they stay so while who is beside them is said, and count for nothing.
    expect((await costs(kim, [ids.bob, ids.lee])).status).toBe(200);
    expect(named(await ask())).toEqual([ids.kim, ids.lee]);
    await patchPerson(alice, ids.alice, { managerId: ids.mira });
    expect((await readAs(restDecisionSchema, alice, at(asked))).cost?.mayAnswer).toBe(true);
    await taken(alice, asked);
    await patchPerson(alice, ids.alice, { managerId: null });
    expect((await costs(kim, null)).status).toBe(200);
    // Nor is one named anew who reports to it through somebody else.
    const below = await costs(kim, [ids.bob]);
    expect([below.status, await errorOf(below)]).toEqual([400, "request.invalid"]);
    await patchPerson(alice, ids.bob, { managerId: null });
  });

  it("leaves what cannot be undone to its supervisors where the account decides its costs itself", async () => {
    expect((await costs(alice, "itself")).status).toBe(200);
    const asked = await ask(mira, { cost: "The old table is dropped, with no copy." });
    expect(named(asked)).toEqual([ids.kim]);
    expect((await answer(mira, asked)).status).toBe(403);
    expect((await answer(bob, asked)).status).toBe(403);
    await taken(kim, asked);
    expect((await costs(alice, null)).status).toBe(200);
  });
});

describe("what waits as who answers it changes (ADR-0374)", () => {
  /** Whom a question is for now, whoever comes first. */
  const forWhom = async (asked: Pick<RestDecision, "id">, project = "ops", as: As = alice) =>
    named(await readAs(restDecisionSchema, as, projectPath(project, "decisions", asked.id))).sort();
  const thereAt = (asked: Pick<RestDecision, "id">) => projectPath("vault", "decisions", asked.id);
  /** How many transactions of this database wait for another to be over. */
  const atALock = async () => {
    const { rows } = await drizzleOf(h.database).execute<{ waiting: number }>(
      sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return rows[0]?.waiting ?? 0;
  };
  /** What the feed says of whom it went to, the last first: by whom, for whom, and who was asked anew. */
  const wentTo = async (asked: Pick<RestDecision, "id">, project = "ops") =>
    (
      await readAs(
        restEventsSchema,
        alice,
        `${projectPath(project, "events")}?latest=true&limit=50`,
      )
    ).items
      .filter((event) => event.kind === "decision.addressed" && event.decisionId === asked.id)
      .map((event) => ({
        by: event.actor?.id,
        question: event.data.question,
        for: event.data.deciderIds,
        logins: event.data.deciders,
        anew: event.data.decidersAdded,
      }));
  /** The questions on somebody's plate and among their decisions, and how many each counts. */
  const plateOf = async (as: As) => {
    const plate = await readAs(restWorkSchema, as, REST_ROUTES.work);
    const mine = await readAs(restMyDecisionsSchema, as, `${REST_ROUTES.decisions}?open=true`);
    const onPlate = plate.decisions.map(({ decision }) => decision.id);
    expect(mine.items.map(({ decision }) => decision.id).sort()).toEqual([...onPlate].sort());
    expect(mine.total).toBe(onPlate.length);
    return onPlate;
  };
  /** What somebody was told of a question under the bell. */
  const bellOf = async (as: As, asked: Pick<RestDecision, "id">) => {
    await wakes.sweep();
    const { items } = await readAs(
      restNotificationsSchema,
      as,
      `${REST_ROUTES.notifications}?limit=${MAX_NOTIFICATIONS_PAGE}`,
    );
    return items.flatMap(({ kind, event }) =>
      event.decisionId === asked.id ? [`${kind} ${event.kind}`] : [],
    );
  };

  it("goes with the account to its next manager, who is told, and leaves the one before", async () => {
    const asked = await ask();
    expect(await plateOf(kim)).toContain(asked.id);
    expect(await bellOf(kim, asked)).toHaveLength(1);
    const { heard } = await heardWhile(h.testDatabase.connectionString, () =>
      patchPerson(alice, ids.mira, { managerId: ids.bob }),
    );
    // The windows of whom it leaves, whom it goes to and who asked are told.
    expect(heard).toEqual(
      expect.arrayContaining([ids.kim, ids.bob, ids.mira].map((id) => `${id} me`)),
    );
    expect(await forWhom(asked)).toEqual([ids.bob]);
    expect(await plateOf(kim)).not.toContain(asked.id);
    expect(await plateOf(bob)).toContain(asked.id);
    // Told as at the asking, and by nobody's doing: the change was of the account.
    const told = await bellOf(bob, asked);
    expect(told.length).toBeGreaterThan(0);
    expect(new Set(told.map((one) => one.split(" ")[1]))).toEqual(new Set(["decision.addressed"]));
    // What the one before was told of it is under their bell no longer.
    expect(await bellOf(kim, asked)).toEqual([]);
    expect(await wentTo(asked)).toEqual([
      {
        by: undefined,
        question: "Buy a seat?",
        for: [ids.bob],
        logins: ["bob"],
        anew: [ids.bob],
      },
    ]);
    expect((await answer(kim, asked)).status).toBe(403);
    // And back, with a second question of hers.
    const second = await ask();
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
    for (const one of [asked, second]) {
      expect(await forWhom(one)).toEqual([ids.kim]);
      await taken(kim, one);
    }
    // One answered is a record, and stays as it was asked.
    await patchPerson(alice, ids.mira, { managerId: ids.bob });
    expect(await forWhom(asked)).toEqual([ids.kim]);
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
  });

  it("only loses the one who goes where another can still answer, and tells nobody", async () => {
    expect((await costs(kim, [ids.bob])).status).toBe(200);
    const both = await ask();
    const his = await ask(mira, { deciderIds: [ids.bob] });
    const before = await bellOf(kim, both);
    expect((await costs(kim, [ids.lee])).status).toBe(200);
    // Whoever was named since is not asked: Kim still answers.
    expect(await forWhom(both)).toEqual([ids.kim]);
    expect(await wentTo(both)).toEqual([
      { by: undefined, question: "Buy a seat?", for: [ids.kim], logins: ["kim"], anew: undefined },
    ]);
    expect(await bellOf(kim, both)).toEqual(before);
    // One that was his alone goes to those it would be asked of now.
    expect(await forWhom(his)).toEqual([ids.kim, ids.lee].sort());
    expect((await bellOf(lee, his)).length).toBeGreaterThan(0);
    expect(await plateOf(bob)).not.toContain(both.id);
    // Named no longer, Lee answers it all the same, who is above her manager.
    expect((await costs(kim, null)).status).toBe(200);
    expect(await forWhom(his)).toEqual([ids.kim, ids.lee].sort());
    expect(await wentTo(his)).toHaveLength(1);
    await taken(kim, both);
    await taken(kim, his);
  });

  it("goes to every supervisor there is once its manager left, and never waits for good", async () => {
    const asked = await ask();
    const inTheirPlace = [ids.lee, ids.alice, ids.ada].sort();
    // Put away with its project it is nobody's to answer, and stays as it is until it is back.
    expect((await send(alice, "POST", `${projectPath("ops")}/archive`)).ok).toBe(true);
    await patchPerson(alice, ids.kim, { status: "deactivated" });
    expect(await forWhom(asked)).toEqual([ids.kim]);
    expect((await send(alice, "POST", `${projectPath("ops")}/restore`)).ok).toBe(true);
    expect(await forWhom(asked)).toEqual(inTheirPlace);
    expect((await bellOf(lee, asked)).length).toBeGreaterThan(0);
    // One asked now is for the same.
    expect(named(await ask()).sort()).toEqual(inTheirPlace);
    const refused = await answer(bob, asked);
    expect(refused.status).toBe(403);
    const { error } = restErrorSchema.parse(await refused.json());
    expect(error.decision?.deciders.map((one) => one.id).sort()).toEqual(inTheirPlace);
    await patchPerson(alice, ids.kim, { status: "active" });
    kim = await h.signIn("eli");
    // Back in, the manager answers, and it is for those it went to.
    expect(await forWhom(asked)).toEqual(inTheirPlace);
    await taken(kim, asked);
    // In use, it goes as they are let go.
    const next = await ask();
    await patchPerson(alice, ids.kim, { status: "deactivated" });
    expect(await forWhom(next)).toEqual(inTheirPlace);
    await patchPerson(alice, ids.kim, { status: "active" });
    kim = await h.signIn("eli");
    await taken(lee, next);
  });

  it("goes on from an administrator who is one no longer, and from one the operator takes it from", async () => {
    const asked = await ask(mira, { deciderIds: [ids.ada] });
    await patchPerson(alice, ids.ada, { role: "member" });
    expect(await forWhom(asked)).toEqual([ids.kim]);
    await patchPerson(alice, ids.ada, { role: "admin" });
    const [row] = await drizzleOf(h.database)
      .select({ workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.key, "ops"));
    const operator = { workspaceId: row?.workspaceId ?? "", host: "gh" as const, now };
    await grantAdministrator(h.database, { ...operator, login: "bob" });
    const second = await ask(mira, { deciderIds: [ids.bob] });
    await revokeAdministrator(h.database, { ...operator, login: "bob" });
    expect(await forWhom(second)).toEqual([ids.kim]);
    await taken(kim, asked);
    await taken(kim, second);
  });

  it("goes on from who may work in its project no longer, and is changed by nobody who joins", async () => {
    const askThere = (over: Record<string, unknown> = {}) =>
      sendAs(
        restDecisionSchema,
        mira,
        "POST",
        projectPath("vault", "decisions"),
        body({ cost: COST, ...over }),
        201,
      );
    const forWhomThere = (asked: Pick<RestDecision, "id">) => forWhom(asked, "vault");
    const administrators = [ids.alice, ids.ada].sort();
    const asked = await askThere();
    expect(await forWhomThere(asked)).toEqual(administrators);
    await join("vault", ids.kim);
    await join("vault", ids.lee);
    expect(await forWhomThere(asked)).toEqual(administrators);
    expect(await wentTo(asked, "vault")).toEqual([]);
    const theirs = await askThere();
    expect(named(theirs)).toEqual([ids.kim]);
    const both = await askThere({ deciderIds: [ids.kim, ids.lee] });
    await leave("vault", ids.kim);
    expect(await forWhomThere(theirs)).toEqual([ids.lee, ...administrators].sort());
    expect(await forWhomThere(both)).toEqual([ids.lee]);
    expect(await wentTo(both, "vault")).toHaveLength(1);
    expect((await bellOf(lee, theirs)).length).toBeGreaterThan(0);
    // Open to the workspace it is everyone's to work in, and closed again those listed alone.
    const visibility = async (value: string) =>
      expect((await send(alice, "PATCH", projectPath("vault"), { visibility: value })).status).toBe(
        200,
      );
    await visibility("workspace");
    const open = await askThere();
    expect(named(open)).toEqual([ids.kim]);
    await visibility("private");
    expect(await forWhomThere(open)).toEqual([ids.lee, ...administrators].sort());
    for (const one of [asked, theirs, both, open]) {
      await sendAs(
        restDecisionSchema,
        alice,
        "POST",
        `${projectPath("vault", "decisions", one.id)}/answer`,
        { option: "1" },
      );
    }
  });

  it("goes on from who was above the account through a member who is erased", async () => {
    const max = await makeAgent(alice, {
      login: "acme-ivo",
      handle: "max",
      name: "Max",
      managerId: ids.lee,
    });
    await patchPerson(alice, ids.mira, { managerId: max });
    const asked = await ask(mira, { deciderIds: [ids.lee] });
    await patchPerson(alice, max, { status: "deactivated" });
    // Whoever is above the one who left is above the account still.
    expect(await forWhom(asked)).toEqual([ids.lee]);
    expect(
      (await send(alice, "POST", `${REST_ROUTES.people}/${max}/erase`, { now: true })).ok,
    ).toBe(true);
    expect((await answer(lee, asked)).status).toBe(403);
    expect(await forWhom(asked)).toEqual([ids.alice, ids.ada].sort());
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
    await taken(alice, asked);
  });

  it("wakes an agent account it goes to as the asking would have", async () => {
    await patchPerson(alice, ids.rho, { managerId: ids.bob });
    const asked = await ask(rho);
    await told();
    await patchPerson(alice, ids.rho, { managerId: ids.mira });
    const [anew, ...rest] = await told();
    expect([anew === undefined, rest]).toEqual([false, []]);
    const second = await ask(rho);
    expect(named(second)).toEqual([ids.mira]);
    expect((await told()).map((text) => text.replace(second.id, asked.id))).toEqual([anew]);
    await taken(mira, asked);
    await taken(mira, second);
  });

  it("holds a question that is asked, and an answer, while who answers changes until that is done", async () => {
    const before = await ask();
    const { workspaceId } = await place();
    let asking: Promise<RestDecision> | undefined;
    let answering: Promise<Response> | undefined;
    await whereAnswerersMove(h.database, { workspaceId, now }, async (tx) => {
      await tx.update(people).set({ managerId: ids.bob }).where(eq(people.id, ids.mira));
      let done = 0;
      const counted = () => {
        done += 1;
      };
      asking = ask().finally(counted);
      answering = Promise.resolve(answer(kim, before)).finally(counted);
      // The one stands at the workspace's row and the other at its question's, which this
      // change holds, and neither is done meanwhile.
      await vi.waitFor(async () => {
        expect([done, await atALock()]).toEqual([0, 2]);
      });
    });
    const asked = await asking;
    expect(asked === undefined ? undefined : named(asked)).toEqual([ids.bob]);
    // Kim answered while they still did, and it is asked who answers as the answer is written.
    expect((await answering)?.status).toBe(403);
    expect(await forWhom(before)).toEqual([ids.bob]);
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
  });

  it("neither waits for the telling of a question nor has it wait, so that both are done", async () => {
    const asked = await ask();
    const { workspaceId, projectId } = await place();
    const [raised] = await drizzleOf(h.database)
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.decisionId, asked.id), eq(events.kind, "decision.raised")));
    /** Tells somebody of the question as the worker does, whose row points at the project and then at the question. */
    const tell = (worker: Transaction, personId: string) =>
      makeNotification(worker, {
        workspaceId,
        personId,
        eventId: raised?.id ?? 0,
        kind: "decision",
        followed: false,
        woken: false,
        projectId,
        taskId: undefined,
        decisionId: asked.id,
        aboutId: undefined,
        createdAt: now,
      });
    // Begun while a change holds the questions, and the project after them, as a removal does.
    let telling: Promise<boolean> | undefined;
    await whereAnswerersMove(h.database, { workspaceId, now }, async (tx) => {
      let done = false;
      telling = drizzleOf(h.database)
        .transaction((worker) => tell(worker, ids.kim))
        .finally(() => {
          done = true;
        });
      await vi.waitFor(async () => {
        expect(done || (await atALock()) > 0).toBe(true);
      });
      await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, projectId))
        .for("update");
    });
    expect(await telling).toBe(true);
    // Under way already, and not over before the change is.
    await drizzleOf(h.database).transaction(async (worker) => {
      expect(await tell(worker, ids.lee)).toBe(true);
      await whereAnswerersMove(h.database, { workspaceId, now }, async (tx) => {
        // What a wait here ends by, which is nobody's to end.
        await tx.execute(sql`set local lock_timeout = '2s'`);
        await tx.update(people).set({ managerId: ids.bob }).where(eq(people.id, ids.mira));
      });
    });
    expect(await forWhom(asked)).toEqual([ids.bob]);
    await patchPerson(alice, ids.mira, { managerId: ids.kim });
    await taken(kim, asked);
  });

  it("goes on however many wait, and beside the answers that come in meanwhile", async () => {
    const one = await ask();
    // More than one statement writes the events of, which writes five hundred.
    const copies = 600;
    await drizzleOf(h.database).execute(sql`
      insert into decisions
      select (jsonb_populate_record(d, jsonb_build_object('id', gen_random_uuid()))).*
      from decisions d, generate_series(1, ${copies}::int) where d.id = ${one.id}`);
    const waiting = (id: string) =>
      drizzleOf(h.database)
        .select({ id: decisions.id })
        .from(decisions)
        .where(
          and(
            eq(decisions.raisedById, ids.mira),
            isNotNull(decisions.cost),
            isNull(decisions.answeredAt),
            sql`${decisions.deciderIds} = array[${id}::uuid]`,
          ),
        );
    const waitingFor = async (id: string) => (await waiting(id)).length;
    const many = await waitingFor(ids.kim);
    expect(many).toBeGreaterThan(copies);
    // All of them in the change itself, which leaves nothing to be done after it.
    const { workspaceId } = await place();
    const written: { inserts: number } = { inserts: 0 };
    const addressed = eq(events.kind, "decision.addressed");
    const [before] = await drizzleOf(h.database)
      .select({ count: count() })
      .from(events)
      .where(addressed);
    await whereAnswerersMove(h.database, { workspaceId, now }, async (tx) => {
      await tx.update(people).set({ managerId: ids.bob }).where(eq(people.id, ids.mira));
      const insert = tx.insert.bind(tx);
      tx.insert = (table) => {
        written.inserts += 1;
        return insert(table);
      };
    });
    expect([await waitingFor(ids.kim), await waitingFor(ids.bob)]).toEqual([0, many]);
    // Not a statement each: whoever answers one of them meanwhile waits for all of it.
    expect(written.inserts).toBeLessThan(10);
    // Each is said once, the oldest first.
    const said = await drizzleOf(h.database)
      .select({ id: events.decisionId })
      .from(events)
      .where(addressed)
      .orderBy(asc(events.id))
      .offset(before?.count ?? 0);
    const oldestFirst = await drizzleOf(h.database)
      .select({ id: decisions.id })
      .from(decisions)
      .where(
        sql`${decisions.deciderIds} = array[${ids.bob}::uuid] and ${decisions.answeredAt} is null and ${decisions.cost} is not null and ${decisions.raisedById} = ${ids.mira}`,
      )
      .orderBy(asc(decisions.createdAt), asc(decisions.id));
    expect(said).toEqual(oldestFirst);
    // Answers and changes at once: each question is answered or goes on, and nothing fails.
    const some = (await waiting(ids.bob)).slice(0, 12);
    const done = await Promise.all([
      ...some.map(async (decision) => (await answer(alice, decision)).status),
      patchPerson(alice, ids.mira, { managerId: ids.kim }).then(() => 200),
    ]);
    expect(new Set(done)).toEqual(new Set([200]));
    expect([await waitingFor(ids.bob), await waitingFor(ids.kim)]).toEqual([0, many - some.length]);
    // A pass reads a thousand events: what comes after these is told by the next one again.
    await wakes.sweep();
    await wakes.sweep();
  });

  it("is the account's own where it administers alone and nobody is above it, and not while anybody is", async () => {
    // Ada administers alone, and Alice, who is above it, has left.
    const left = await ask(ada);
    await patchPerson(ada, ids.alice, { status: "deactivated" });
    const own = await ask(ada);
    expect(named(own)).toEqual([ids.ada]);
    expect(own.cost?.mayAnswer).toBe(true);
    // One she was asked before is its own by now too.
    expect((await taken(ada, left)).answer?.by.id).toBe(ids.ada);
    // Whoever is above it decides once they are in again, though they administer nothing.
    await patchPerson(ada, ids.alice, { status: "active", role: "member" });
    alice = await h.signIn("alice");
    expect(named(await readAs(restDecisionSchema, alice, at(own)))).toEqual([ids.alice]);
    expect((await answer(ada, own)).status).toBe(403);
    await taken(alice, own);
    const asked = await ask(ada);
    expect(named(asked)).toEqual([ids.alice]);
    expect((await answer(ada, asked)).status).toBe(403);
    await taken(alice, asked);
    await patchPerson(ada, ids.alice, { role: "admin" });
  });

  it("goes to whoever comes to answer it where nobody it is for can: who joins, is let in again, or is made an administrator", async () => {
    // Ada administers alone, under Alice, who made the project, and Alice is under Lee.
    await leave("vault", ids.lee);
    await patchPerson(alice, ids.alice, { managerId: ids.lee });
    await patchPerson(ada, ids.alice, { role: "member" });
    const there = await sendAs(
      restDecisionSchema,
      ada,
      "POST",
      projectPath("vault", "decisions"),
      body({ cost: COST }),
      201,
    );
    expect(named(there)).toEqual([ids.alice]);
    await leave("vault", ids.alice, ada);
    await join("vault", ids.lee, ada);
    expect(named(await readAs(restDecisionSchema, lee, thereAt(there)))).toEqual([ids.lee]);
    expect((await bellOf(lee, there)).length).toBeGreaterThan(0);
    await sendAs(restDecisionSchema, lee, "POST", `${thereAt(there)}/answer`, { option: "1" });
    await leave("vault", ids.lee, ada);

    // Nobody is above it who is in, until a sign-in lets one in again or grants the role.
    await patchPerson(ada, ids.alice, { managerId: null });
    await patchPerson(ada, ids.alice, { status: "deactivated" });
    const signsIn = async (id: string, role?: "admin") => {
      const [row] = await drizzleOf(h.database)
        .select({
          hostAccountId: people.hostAccountId,
          login: people.login,
          name: people.name,
          avatarUrl: people.avatarUrl,
        })
        .from(people)
        .where(eq(people.id, id));
      const saved = await savePerson(h.database, {
        workspaceId: (await place()).workspaceId,
        host: "gh",
        account: {
          hostAccountId: row?.hostAccountId ?? "",
          login: row?.login ?? "",
          name: row?.name ?? undefined,
          avatarUrl: row?.avatarUrl ?? undefined,
        },
        role,
        source: "listed",
        now,
      });
      expect(saved).toMatchObject({ person: { id, status: "active" } });
    };
    const own = await ask(ada);
    expect(named(own)).toEqual([ids.ada]);
    await signsIn(ids.lee, "admin");
    expect(await forWhom(own, "ops", ada)).toEqual([ids.lee]);
    await patchPerson(ada, ids.lee, { role: "member" });
    expect(await forWhom(own, "ops", ada)).toEqual([ids.ada]);
    await signsIn(ids.alice);
    expect(await forWhom(own, "ops", ada)).toEqual([ids.alice]);
    alice = await h.signIn("alice");
    await taken(alice, own);
    await patchPerson(ada, ids.alice, { role: "admin" });
  });
});

describe("whoever asked, once erased (ADR-0352)", () => {
  it("leaves no name of its own beside the answer it wrote down, and is named for nobody's costs", async () => {
    const asked = await ask(rho);
    await taken(rho, asked, { by: ids.kim });
    await patchPerson(alice, ids.rho, { managerId: ids.kim });
    expect((await costs(kim, [ids.rho, ids.bob])).status).toBe(200);
    expect((await costs(alice, [ids.rho], "ada")).status).toBe(200);
    const settingsOf = (handle: string) =>
      readAs(restAgentSettingsSchema, alice, agentPath(handle, "settings"));
    const before = await settingsOf("mira");
    await patchPerson(alice, ids.rho, { status: "deactivated" });
    expect(
      (await send(alice, "POST", `${REST_ROUTES.people}/${ids.rho}/erase`, { now: true })).ok,
    ).toBe(true);
    const { answer: given } = await readAs(restDecisionSchema, kim, at(asked));
    expect(given).toMatchObject({ by: { id: ids.kim }, agent: ERASED_AGENT });
    const after = await settingsOf("mira");
    expect(after.settings).toEqual({ ...before.settings, costs: [ids.bob] });
    expect(after.revision).toBe(before.revision + 1);
    expect((await settingsOf("ada")).settings).not.toHaveProperty("costs");
  });
});
