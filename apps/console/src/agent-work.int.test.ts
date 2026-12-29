import {
  agentPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentSignInsSchema,
  restAgentsSchema,
  restOwnWakeRaisedSchema,
  restPersonSchema,
  restRunnerHeartbeatSchema,
  restSignalSchema,
  restTranscriptBatchSchema,
} from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { noteUnheardRunners } from "./db/queries/agent-runners.js";
import { people } from "./db/schema.js";
import { accountsTold } from "./testing/accounts-told.js";
import { apiOf, bearer, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// What an agent account its runner runs is at (ADR-0332): the turn under way and the sub-agents
// at work, kept with its session as its events arrive, answered with the account and told to the
// pages that show it when it changes. On a database of its own, with a clock the test moves.

/** When the test under way began, by its clock: each an hour after the one before. */
let start = Date.parse("2026-12-10T09:00:00.000Z");
let now = new Date(start);
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  clock: { now: () => now },
});
const { send, readAs, sendAs, idOf, commandOf } = apiOf(h);
/** The clock some minutes after the test began. */
const minute = (minutes: number) => new Date(start + minutes * 60_000);
const iso = (minutes: number) => minute(minutes).toISOString();

let alice: string;
let bob: string;
let command: string;
let miraId: string;
let session: string;
let n = 0;

const agentOf = async (cookie = alice) =>
  await readAs(restAgentSchema, { cookie }, agentPath("mira"));
const workOf = async () => (await agentOf()).work;
const heartbeat = async (over: Record<string, unknown> = {}) =>
  await sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", agentPath("me", "runner"), {
    state: "running",
    reason: "started",
    delivered: 0,
    session,
    machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    runner: "0.8.0",
    product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: now.toISOString(),
    signIn: null,
    ...over,
  });
const begin = async (resumed = false) => {
  session = (
    await sendAs(restAgentSessionSchema, bearer(command), "POST", agentPath("me", "sessions"), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    })
  ).id;
  n = 0;
};
/** Events as the runner sends them, received at the clock's moment. */
const says = async (
  ...events: readonly (readonly [string, Record<string, unknown>?])[]
): Promise<void> => {
  await sendAs(
    restTranscriptBatchSchema,
    bearer(command),
    "POST",
    agentPath("me", "sessions", session, "events"),
    {
      events: events.map(([kind, data]) => {
        n += 1;
        // The runner's clock is an hour behind: no moment that is answered is its.
        const at = new Date(now.getTime() - 3_600_000).toISOString();
        return { n, kind, at, text: "x", ...(data === undefined ? {} : { data }) };
      }),
    },
  );
};
const woken = (source: string, signal: number | null = null) =>
  ["wake", { signal, kind: "wake", source, key: null }] as const;
const DONE = ["status", { turn: "completed" }] as const;

/** The accounts whose own pages are told while something is done. */
const toldBy = (does: () => Promise<unknown>) =>
  accountsTold(h.testDatabase.connectionString, does);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await sendAs(restAgentSchema, alice, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
  });
  command = await commandOf(await h.signIn("carol"));
  miraId = (await agentOf()).person.id;
});

describe("what an agent account is at (ADR-0332)", () => {
  beforeEach(() => {
    start += 3_600_000;
    now = minute(0);
  });

  it("is said of one its runner runs, as its events tell it and by the console's clock", async () => {
    expect(await workOf()).toBeUndefined();
    await begin();
    await heartbeat();
    const none = { turn: null, subagents: null, lastAt: null, turnEndedAt: null, endedAt: null };
    expect(await workOf()).toEqual(none);

    now = minute(1);
    await says(["status"], woken("board"), ["assistant"]);
    const turn = { since: iso(1), by: "board" };
    expect(await workOf()).toEqual({ ...none, turn, lastAt: iso(1) });

    // Two sub-agents, one of which the turn waits for.
    now = minute(2);
    await says(
      ["tool_call", { tool: "Agent", id: "c1", starts: "Explore" }],
      ["tool_result", { id: "c1", background: true }],
      ["tool_call", { tool: "Agent", id: "c2", starts: "Explore" }],
    );
    expect(await workOf()).toMatchObject({ turn, subagents: { count: 2, since: iso(2) } });

    now = minute(3);
    await says(DONE);
    expect(await workOf()).toEqual({
      turn: null,
      subagents: { count: 1, since: iso(2) },
      lastAt: iso(3),
      turnEndedAt: iso(3),
      endedAt: null,
    });

    now = minute(9);
    await says(["status", { parent: "c1", over: "completed" }]);
    const free = {
      turn: null,
      subagents: null,
      lastAt: iso(9),
      turnEndedAt: iso(3),
      endedAt: iso(9),
    };
    expect(await workOf()).toEqual(free);

    // The list says the same, to whoever sees how the account stands, and reads no event for it.
    await drizzleOf(h.database).execute(
      sql`delete from transcript.events where session_id = ${session}`,
    );
    for (const cookie of [alice, bob]) {
      const list = await readAs(restAgentsSchema, { cookie }, REST_ROUTES.agents);
      expect(list.items.map((one) => [one.state?.state, one.work])).toEqual([["running", free]]);
    }
  });

  it("says what woke it, the first that did not wait where some of it had", async () => {
    await begin();
    await heartbeat();
    const waited = await sendAs(restSignalSchema, alice, "POST", agentPath("mira", "signals"), {
      kind: "tell",
      text: "When you have a moment.",
      waits: true,
    });
    now = minute(1);
    await says(woken("person", waited.number));
    expect((await workOf())?.turn).toEqual({ since: iso(1), by: "person" });
    now = minute(2);
    await says(woken("messenger"));
    expect((await workOf())?.turn).toEqual({ since: iso(1), by: "messenger" });
    await says(woken("board"));
    expect((await workOf())?.turn).toEqual({ since: iso(1), by: "messenger" });
    await says(DONE);
  });

  it("is not at work for ever where its runner died in the middle of a turn", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    await says(woken("board"));
    now = minute(8);
    expect(await noteUnheardRunners(h.database, { before: minute(6), now })).toBe(1);
    const unheard = await agentOf();
    expect(unheard.state?.state).toBe("unheard");
    expect(unheard.work).toBeUndefined();

    // Back, with no session yet: nothing is under way, and its work ended when last heard of.
    now = minute(10);
    await heartbeat({ session: null });
    const ended = {
      turn: null,
      subagents: null,
      lastAt: iso(1),
      turnEndedAt: iso(1),
      endedAt: iso(1),
    };
    expect(await workOf()).toEqual(ended);
    // Its runner says on the record of the session that was cut that it was, and ends it: the
    // work ended no later for it.
    now = minute(11);
    await says(["status", { line: "cut", cut: "machine", at: iso(1), booted: iso(9) }]);
    expect(await workOf()).toEqual({ ...ended, lastAt: iso(11) });
    await sendAs(
      restAgentSessionSchema,
      bearer(command),
      "POST",
      agentPath("me", "sessions", session, "end"),
      { how: "crashed" },
    );
    expect(await workOf()).toEqual({ ...ended, lastAt: iso(11) });
    // And in the session it begins then: what went before is said of it until it does something.
    await begin(true);
    await heartbeat();
    expect(await workOf()).toEqual({ ...ended, lastAt: null });
  });

  it("is not said by an old word where an image of before took its last events, and by the next again", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    await says(woken("board"));
    // The turn's end, written as an image that keeps none of this writes it.
    n += 1;
    await drizzleOf(h.database).execute(
      sql`update transcript.sessions set events = ${n}, last_event_at = ${iso(3)} where id = ${session}`,
    );
    now = minute(300);
    const agent = await agentOf();
    expect(agent.state?.state).toBe("running");
    expect(agent.work).toBeUndefined();
    const list = await readAs(restAgentsSchema, { cookie: alice }, REST_ROUTES.agents);
    expect(list.items.map((one) => one.work)).toEqual([undefined]);
    // The next that comes is folded on nothing, and told to the pages.
    expect(await toldBy(() => says(["status"]))).toEqual([miraId]);
    expect(await workOf()).toMatchObject({ turn: null, subagents: null, lastAt: iso(300) });
    now = minute(301);
    await says(woken("person"));
    expect((await workOf())?.turn).toEqual({ since: iso(301), by: "person" });
    await says(DONE);
  });

  it("is said by the answer of a change to the account as by any other", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    await says(woken("board"));
    const changed = await sendAs(restAgentSchema, alice, "PATCH", agentPath("mira"), {
      title: "Release engineer",
    });
    expect(changed.work?.turn).toEqual({ since: iso(1), by: "board" });
    await says(DONE);
  });

  it("tells the account's own page of whatever of it somebody changed", async () => {
    const changes = (body: Record<string, unknown>) => async () =>
      void (await sendAs(restAgentSchema, alice, "PATCH", agentPath("mira"), body));
    // The page of an account hears of that account alone: a change told to the lists only
    // leaves a second reader of the page with the values of before until the next beat.
    expect(await toldBy(changes({ title: "Keeps the releases" }))).toEqual([miraId]);
    expect(await toldBy(changes({ name: "Mira Two" }))).toEqual([miraId]);
    expect(await toldBy(changes({ dayStart: "08:30", dayEnd: "17:45" }))).toEqual([miraId]);
    expect(await toldBy(changes({ accounts: { github: "acme-mira" } }))).toEqual([miraId]);
    // What changes nothing is told to nobody.
    expect(await toldBy(changes({ title: "Keeps the releases", dayEnd: "17:45" }))).toEqual([]);
    expect(await toldBy(changes({ accounts: { github: "acme-mira" } }))).toEqual([]);
    await changes({ name: "Mira" })();
    // What a member is besides, whom it reports to among it, is changed where members are.
    const { manager } = await agentOf();
    const bobId = await idOf(bob);
    const asMember = (body: Record<string, unknown>) => async () =>
      void (await sendAs(
        restPersonSchema,
        alice,
        "PATCH",
        `${REST_ROUTES.people}/${miraId}`,
        body,
      ));
    for (const body of [
      { managerId: bobId },
      { managerId: manager?.id },
      { email: "mira@example.com" },
      { role: "admin" },
      { role: "member" },
      { status: "deactivated" },
      { status: "active" },
    ]) {
      expect(await toldBy(asMember(body)), JSON.stringify(body)).toEqual([miraId]);
    }
  });

  it("tells the account's own page of its sign-ins, begun and ended, whoever ends them", async () => {
    let cookie = "";
    expect(
      await toldBy(async () => {
        cookie = await h.signIn("carol");
      }),
    ).toEqual([miraId]);
    const signIns = agentPath("mira", "sign-ins");
    const last = async () =>
      (await readAs(restAgentSignInsSchema, alice, signIns)).items.find(
        (one) => one.kind === "browser",
      )?.id;
    // By a supervisor on the page, and by the account in a browser of its own.
    expect(await toldBy(async () => send(alice, "DELETE", `${signIns}/${await last()}`))).toEqual([
      miraId,
    ]);
    cookie = await h.signIn("carol");
    expect(
      await toldBy(async () => send(cookie, "DELETE", `${REST_ROUTES.sessions}/others`)),
    ).toEqual([miraId]);
    // The command's own was among the others.
    command = await commandOf(cookie);
  });

  it("is at nothing while its work is cut and its runner waits to go on with it (ADR-0321)", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    await says(woken("board"), ["error"]);
    await heartbeat({ reason: "was_cut", until: iso(6) });
    const cut = await agentOf();
    expect(cut.state).toMatchObject({ state: "running", reason: "was_cut" });
    expect(cut.work).toMatchObject({ turn: null, subagents: null });
  });

  it("is told to the pages as its work begins and ends, and not at every event", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    expect(await toldBy(() => says(woken("board")))).toEqual([miraId]);
    const between = async () => {
      for (let batch = 0; batch < 5; batch += 1) {
        await says(["thinking"], ["tool_call", { tool: "Read", id: `r${batch}` }], ["tool_result"]);
      }
    };
    expect(await toldBy(between)).toEqual([]);
    // One more sub-agent is news, and what it does is none.
    const starts = ["tool_call", { tool: "Agent", id: "c1", starts: "Explore" }] as const;
    expect(await toldBy(() => says(starts))).toEqual([miraId]);
    expect(await toldBy(() => says(["tool_call", { id: "s1", parent: "c1" }]))).toEqual([]);
    // Heard of again after a while of nothing: a page may say that it is quiet.
    now = minute(12);
    expect(await toldBy(() => says(["assistant"]))).toEqual([miraId]);
    expect(await toldBy(() => says(DONE))).toEqual([miraId]);
    // A session its runner names no more: what was under way in it is not.
    expect(await toldBy(async () => void (await heartbeat({ session: null })))).toEqual([miraId]);
  });

  it("is read as data: what a runner names a sub-agent by is held to a length and a number", async () => {
    await begin();
    await heartbeat();
    now = minute(1);
    await says(woken("board"));
    for (let batch = 0; batch < 3; batch += 1) {
      const starts = Array.from({ length: 50 }, (_, index) => {
        const id = `${batch}-${index}-${"<b>".repeat(20)}`;
        return ["tool_call", { tool: "Agent", id, starts: "Explore" }] as const;
      });
      await says(...starts);
    }
    expect((await workOf())?.subagents).toEqual({ count: 100, since: iso(1) });
    await says(DONE);
    expect(await workOf()).toMatchObject({ turn: null, subagents: null });
    // A number no signal has, and an id its bound cuts in the middle of a letter.
    await says(woken("board", 3_000_000_000), [
      "tool_call",
      { tool: "Agent", id: `${"x".repeat(199)}\u{1f600}`, starts: "Explore" },
    ]);
    expect(await workOf()).toMatchObject({ turn: { by: "board" }, subagents: { count: 1 } });
    await says(DONE);
    const { status } = await send(alice, "GET", REST_ROUTES.agents);
    expect(status).toBe(200);
  });

  it("says that another agent account's word woke it, and that a wake was its own", async () => {
    // Another agent account, which mira reports to.
    const made = await sendAs(restAgentSchema, alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-ivo",
      handle: "nova",
      name: "Nova",
    });
    const nova = await h.signIn("acme-ivo");
    await drizzleOf(h.database)
      .update(people)
      .set({ managerId: made.person.id })
      .where(eq(people.id, miraId));
    await begin();
    await heartbeat();
    const told = await sendAs(restSignalSchema, nova, "POST", agentPath("mira", "signals"), {
      kind: "tell",
      text: "The copy is ready.",
    });
    const own = await sendAs(
      restOwnWakeRaisedSchema,
      bearer(command),
      "POST",
      agentPath("me", "wakes"),
      { text: "Look at the build again." },
    );
    for (const [at, signal, by] of [
      [1, told.number, "agent"],
      [2, own.signal?.number, "own"],
    ] as const) {
      now = minute(at);
      // As its runner writes both, by the source the signal has.
      await says(["person", { signal: signal ?? null, kind: "tell", source: "person", key: null }]);
      expect((await workOf())?.turn).toEqual({ since: iso(at), by });
      await says(DONE);
    }
  });
});
