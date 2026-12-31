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
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { answerDecision } from "./db/queries/decisions.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { projects } from "./db/schema.js";
import type { BoardWakes } from "./jobs/board-wakes.js";
import { PluginBoard } from "./plugins/board.js";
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
    // Nor of what an account asks without it, as every question of before stands.
    const old = await sendAs(restDecisionSchema, mira, "POST", DECISIONS, body(), 201);
    expect(named(old)).toEqual([ids.mira]);
    expect((await taken(bob, old)).answer?.by.id).toBe(ids.bob);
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
    const answered = await taken(mira, asked, { by: ids.kim, note: "Said at the messenger." });
    // Kim's answer, through the account, and a supervisor's to it.
    expect(answered.answer).toMatchObject({
      by: { id: ids.kim },
      agent: "Mira",
      supervisor: true,
      note: "Said at the messenger.",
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
    expect(left.cost?.mayAnswer).toBe(false);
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
    expect((await send(alice, "POST", `${REST_ROUTES.people}/${ids.rho}/erase`)).ok).toBe(true);
    const { answer: given } = await readAs(restDecisionSchema, kim, at(asked));
    expect(given).toMatchObject({ by: { id: ids.kim }, agent: ERASED_AGENT });
    const after = await settingsOf("mira");
    expect(after.settings).toEqual({ ...before.settings, costs: [ids.bob] });
    expect(after.revision).toBe(before.revision + 1);
    expect((await settingsOf("ada")).settings).not.toHaveProperty("costs");
  });
});
