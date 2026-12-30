import {
  agentPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentSessionsSchema,
  restAgentTurnsSchema,
  restOwnWakeRaisedSchema,
  restSignalSchema,
  restTranscriptBatchSchema,
  TRANSCRIPT_COMPACTED_WORDS,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { createDatabase, drizzleOf } from "./db/client.js";
import { people } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type HarnessOptions } from "./testing/harness.js";

// What an agent account's turns cost, read off its transcript without its content (ADR-0233,
// ADR-0265): each turn with what woke it and whether that waited, the tools the account and its
// sub-agents called, and what it read, read from the cache and wrote; the conversation through
// a session that went on with it and from a compaction a runner of before said in words alone;
// read by the account's supervisors and the account, and by nobody else. On a database of its own.

const OPTIONS: HarnessOptions = {
  providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
  admins: ["alice"],
  listed: ["alice", "bob"],
};
const h = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const { get, send, readAs, sendAs, commandOf } = apiOf(h);

let alice: string;
let bob: string;
let mira: string;
/** The secrets of the two accounts' commands, signed in as themselves. */
let command: string;
let noorCommand: string;

const TURNS = agentPath("mira", "turns");
const turnsOf = async (headers: Record<string, string>, query = "", path = TURNS) =>
  await readAs(restAgentTurnsSchema, headers, `${path}${query}`);

const begin = async (resumed: boolean) =>
  (
    await sendAs(restAgentSessionSchema, bearer(command), "POST", agentPath("me", "sessions"), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    })
  ).id;
/** The events of a session as its runner reports them, a second apart from `minute` on. */
const append = async (
  session: string,
  minute: number,
  events: readonly (readonly [string, string, Record<string, unknown>?])[],
) => {
  expect(
    (
      await sendAs(
        restTranscriptBatchSchema,
        bearer(command),
        "POST",
        agentPath("me", "sessions", session, "events"),
        {
          events: events.map(([kind, text, data], index) => ({
            n: index + 1,
            kind,
            at: new Date(Date.UTC(2031, 2, 2, 9, minute, index)).toISOString(),
            text,
            ...(data === undefined ? {} : { data }),
          })),
        },
      )
    ).last,
  ).toBe(events.length);
};
const moment = (minute: number, second: number) =>
  new Date(Date.UTC(2031, 2, 2, 9, minute, second)).toISOString();

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  // Alice makes both accounts and is whom they report to. Bob sees them and supervises neither.
  for (const [host, login, handle, name] of [
    ["gh", "carol", "mira", "Mira"],
    ["google", "erin@mail.test", "noor", "Noor"],
  ] as const) {
    await sendAs(restAgentSchema, alice, "POST", REST_ROUTES.agents, {
      host,
      login,
      handle,
      name,
    });
  }
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  noorCommand = await commandOf(await h.signIn("erin"));
});

describe("an agent account's turns (ADR-0233)", () => {
  it("reads each turn off the transcript, and the conversation through the sessions that went on with it", async () => {
    // Two words from Alice, the second to wait for the next that wakes the agent.
    const numbers: number[] = [];
    for (const waits of [false, true]) {
      numbers.push(
        (
          await sendAs(restSignalSchema, alice, "POST", agentPath("mira", "signals"), {
            kind: "tell",
            text: "Look at the report.",
            ...(waits ? { waits } : {}),
          })
        ).number,
      );
    }
    const handed = (number: number | undefined) => ({
      signal: number ?? null,
      kind: "tell",
      source: "person",
      key: null,
      by: "alice",
      agent: null,
    });
    const first = await begin(false);
    await append(first, 0, [
      ["status", "The session began."],
      ["wake", "Look at the report.", handed(numbers[0])],
      ["tool_call", "README.md", { tool: "Read", id: "c1" }],
      ["tool_result", "x".repeat(40), { id: "c1" }],
      ["thinking", "t".repeat(5_000)],
      ["tool_call", "Explore the repo", { tool: "Agent", id: "c2", starts: "Explore" }],
      ["tool_call", "src/", { tool: "Glob", id: "c3", parent: "c2", subagent: "Explore" }],
      ["tool_result", "y".repeat(3_000), { id: "c3", parent: "c2", subagent: "Explore" }],
      ["tool_result", "done", { id: "c2" }],
      ["assistant", "All read."],
      [
        "status",
        "The turn completed.",
        { turn: "completed", read: 86_098, cached: 63_140, written: 53, context: 43_093 },
      ],
    ]);
    expect(
      (
        await send(bearer(command), "POST", agentPath("me", "sessions", first, "end"), {
          how: "stopped",
        })
      ).status,
    ).toBe(200);
    const second = await begin(true);
    await append(second, 10, [
      ["wake", "Later.", handed(numbers[1])],
      // A runner before 0.6.7 said a compaction in these words alone.
      ["status", TRANSCRIPT_COMPACTED_WORDS],
      ["assistant", "Short."],
      ["status", "The turn completed.", { turn: "completed" }],
      ["wake", "Never taken.", { ...handed(99), unread: true }],
    ]);

    const read = await turnsOf({ cookie: alice });
    // Whether a word waited and whose it was is the signal's own record.
    const word = (number: number | undefined, waited: boolean) => ({
      number,
      source: "person",
      kind: "tell",
      key: null,
      waited,
      sender: { is: "person", name: "Alice" },
    });
    expect(read.items).toEqual([
      {
        session: second,
        n: 1,
        begun: moment(10, 0),
        last: moment(10, 3),
        received: read.items[0]?.received,
        how: "completed",
        woke: [word(numbers[1], true)],
        tools: 0,
        subagentTools: 0,
        read: null,
        cached: null,
        written: null,
        context: null,
      },
      {
        session: first,
        n: 2,
        begun: moment(0, 1),
        last: moment(0, 10),
        received: read.items[1]?.received,
        how: "completed",
        woke: [word(numbers[0], false)],
        tools: 2,
        subagentTools: 1,
        read: 86_098,
        cached: 63_140,
        written: 53,
        context: 43_093,
      },
    ]);
    expect(read.more).toBe(false);
    // The answer as it was sent says nowhere how many bytes the conversation is: it is said in
    // tokens (ADR-0265).
    expect(await (await get(alice, TURNS)).text()).not.toContain('"size"');
    // The turn the product last counted ended before the compaction: what it read stands, and
    // it says nothing of how large what is left is.
    expect(read.conversation).toEqual({
      since: moment(10, 1),
      from: "compacted",
      sessions: 1,
      last: { at: moment(0, 10), read: 86_098, context: null },
    });

    // A page at a time, the newest first; and from a moment on.
    const page = await turnsOf({ cookie: alice }, "?limit=1");
    expect(page.items.map((turn) => turn.session)).toEqual([second]);
    expect(page.more).toBe(true);
    const older = await turnsOf(
      { cookie: alice },
      `?before=${encodeURIComponent(page.items[0]?.received ?? "")}`,
    );
    expect(older.items.map((turn) => turn.session)).toEqual([first]);
    const later = await turnsOf({ cookie: alice }, "?since=2099-01-01T00:00:00.000Z");
    expect(later.items).toEqual([]);
    expect(later.conversation).toEqual(read.conversation);
    for (const query of ["limit=0", "limit=1000", "limit=x", "since=yesterday", "before=x"]) {
      expect((await get(alice, `${TURNS}?${query}`)).status, query).toBe(400);
    }
  });

  it("is read as far back as its reader reads the transcript, by the account's supervisors and the account alone", async () => {
    const DAY = 86_400_000;
    const old = encodeURIComponent("2000-01-01T00:00:00.000Z");
    // An administrator reads thirty days back, the account itself a week (ADR-0230).
    for (const [headers, path, days] of [
      [{ cookie: alice }, TURNS, 30],
      [bearer(command), agentPath("me", "turns"), 7],
      [bearer(command), TURNS, 7],
      [{ cookie: mira }, TURNS, 7],
    ] as const) {
      const read = await turnsOf(headers, `?since=${old}`, path);
      expect(Math.abs(Date.parse(read.since) - (Date.now() - days * DAY)), path).toBeLessThan(
        60_000,
      );
      expect(read.items.length, path).toBe(2);
    }
    for (const headers of [{ cookie: bob }, bearer(noorCommand)]) {
      const refused = await get(headers, TURNS);
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    expect((await get({}, TURNS)).status).toBe(401);
    expect((await get(alice, agentPath("nobody", "turns"))).status).toBe(404);
    // An account with no session yet has no conversation.
    const none = await turnsOf({ cookie: alice }, "", agentPath("noor", "turns"));
    expect(none).toMatchObject({ items: [], more: false, conversation: null });
  });

  it("reads a page from the turns' boundaries around it, and answers as the whole conversation read does", async () => {
    // Noor's conversation, a turn to a batch, so that each was received at a moment of its own.
    const as = bearer(noorCommand);
    const PATH = agentPath("noor", "turns");
    const open = async (resumed: boolean) =>
      (
        await sendAs(restAgentSessionSchema, as, "POST", agentPath("me", "sessions"), {
          product: { driver: "codex", name: "Codex", version: "0.174.0", tried: true },
          model: null,
          effort: null,
          resumed,
          machine: { name: "box", os: "Linux", user: "noor" },
        })
      ).id;
    let n = 0;
    const batch = async (
      session: string,
      events: readonly (readonly [string, string, Record<string, unknown>?])[],
    ) => {
      const answered = await send(as, "POST", agentPath("me", "sessions", session, "events"), {
        events: events.map(([kind, text, data]) => {
          n += 1;
          return {
            n,
            kind,
            at: new Date(Date.UTC(2031, 2, 3, 9, 0, n)).toISOString(),
            text,
            ...(data === undefined ? {} : { data }),
          };
        }),
      });
      expect(answered.status).toBe(200);
    };
    const woken = { signal: null, kind: "tell", source: "person", key: null };
    const done = (read: number) =>
      ["status", "The turn completed.", { turn: "completed", read, context: read / 2 }] as const;
    const one = await open(false);
    // A sub-agent of the first turn goes on in the background of the two after it.
    await batch(one, [
      ["wake", "Look.", woken],
      ["tool_call", "Explore", { tool: "Agent", id: "c1", starts: "Explore" }],
      ["tool_result", "It looks.", { id: "c1", background: true }],
      ["tool_call", "src/", { tool: "Glob", id: "s1", parent: "c1" }],
    ]);
    // Its end comes with the turn after it, as a runner sends what came close together. That one
    // is brought back to what was cut, by a word of its runner's that comes before what waited.
    await batch(one, [
      done(100),
      ["status", "It goes on.", { line: "cut_back", cut: "back", by: "stopped" }],
      ["tool_call", "lib/", { tool: "Glob", id: "s2", parent: "c1" }],
      ["wake", "Two.", woken],
      ["assistant", "Two."],
      done(200),
    ] as const);
    await batch(one, [["assistant", "Half read.", { parent: "c1" }]]);
    await batch(one, [["status", "Compacted.", { compacted: true, before: 1_000 }]]);
    await batch(one, [
      ["wake", "Three.", woken],
      ["tool_call", "test/", { tool: "Glob", id: "s3", parent: "c1" }],
      ["assistant", "Three."],
      ["error", "It broke."],
    ]);
    await batch(one, [
      ["wake", "Four.", woken],
      ["tool_call", "README.md", { tool: "Read", id: "c4" }],
      done(300),
    ] as const);
    await batch(one, [["status", "All read.", { parent: "c1", over: "completed" }]]);
    expect(
      (await send(as, "POST", agentPath("me", "sessions", one, "end"), { how: "stopped" })).status,
    ).toBe(200);
    const two = await open(true);
    n = 0;
    await batch(two, [
      ["wake", "Five.", woken],
      ["tool_call", "Plan", { tool: "Agent", id: "c5" }],
      ["tool_call", "docs/", { tool: "Glob", id: "s5", parent: "c5" }],
      done(400),
    ] as const);
    await batch(two, [
      ["wake", "Six.", woken],
      ["assistant", "Six."],
    ]);

    const whole = await turnsOf({ cookie: alice }, "?limit=200", PATH);
    expect(whole.items.map((turn) => [turn.how, turn.tools, turn.subagentTools])).toEqual([
      ["under_way", 0, 0],
      ["completed", 1, 1],
      ["completed", 1, 0],
      ["failed", 0, 0],
      ["completed", 0, 0],
      ["completed", 1, 3],
    ]);
    // The sub-agent went on past each turn until the next began, and past the fourth until it
    // ended (ADR-0332): by the seconds of the events, which are their numbers.
    const second = (iso: string) => Math.round((Date.parse(iso) - Date.UTC(2031, 2, 3, 9)) / 1_000);
    expect(
      whole.items.map((turn) =>
        turn.subagentsAfter?.map(({ from, to }) => [second(from), second(to)]),
      ),
    ).toEqual([undefined, undefined, [[19, 20]], [[16, 17]], [[10, 13]], [[5, 6]]]);
    expect(whole.conversation).toMatchObject({ from: "compacted", sessions: 2 });
    // The last counted turn ended after the compaction: it says how large the conversation is.
    expect(whole.conversation?.last).toMatchObject({ read: 400, context: 200 });
    // Every page from and before each turn's moment that has a turn between them, a turn or two of
    // it or all: as the whole read filtered, though it reads from the boundary before it and to
    // the turn's end after it.
    const moments = [undefined, ...whole.items.map((turn) => turn.received)];
    // The pages of one `since` are read side by side: the test is of what each page holds, and
    // read one after another they took the whole of the test's time on a machine that was busy.
    // A third of the connections at the most are at pages of turns, so with the four of a test
    // file they would stand in line: these have a few more.
    const roomy = createDatabase({
      connectionString: h.testDatabase.connectionString,
      maxConnections: 12,
      connectTimeoutMs: 60_000,
    });
    const reading = createHarness({ ...h.testDatabase, database: roomy }, OPTIONS);
    onTestFinished(async () => {
      await reading.close();
      await roomy.close();
    });
    const everyPage = async (all: typeof whole, limits: readonly number[]) => {
      for (const since of moments) {
        const later = moments.filter(
          (before) => since === undefined || before === undefined || before > since,
        );
        await Promise.all(
          later.flatMap((before) =>
            limits.map(async (limit) => {
              const query = [
                since === undefined ? "" : `since=${encodeURIComponent(since)}`,
                before === undefined ? "" : `before=${encodeURIComponent(before)}`,
                `limit=${limit}`,
              ]
                .filter((part) => part !== "")
                .join("&");
              const answered = await reading.request(`${PATH}?${query}`, {
                headers: { cookie: alice },
              });
              const read = restAgentTurnsSchema.parse(await answered.json());
              const asked = all.items.filter(
                (turn) =>
                  (since === undefined || turn.received >= since) &&
                  (before === undefined || turn.received < before),
              );
              expect(read.items, query).toEqual(asked.slice(0, limit));
              expect(read.more, query).toBe(asked.length > limit);
              expect(read.conversation, query).toEqual(all.conversation);
            }),
          ),
        );
      }
    };
    await everyPage(whole, [1, 2, 200]);

    // The product compacts in the turn under way, and no turn was counted since: the last
    // counted turn lies before it, wherever a page begins and ends, and says no context
    // (ADR-0270). The turns are the same ones.
    await batch(two, [["status", "Compacted.", { compacted: true, before: 2_000 }]]);
    const after = await turnsOf({ cookie: alice }, "?limit=200", PATH);
    expect(after.items.map((turn) => [turn.session, turn.n])).toEqual(
      whole.items.map((turn) => [turn.session, turn.n]),
    );
    expect(after.conversation).toMatchObject({
      from: "compacted",
      sessions: 1,
      last: { read: 400, context: null },
    });
    await everyPage(after, [1, 200]);
  });

  it("says what nobody said of a turn beside its figures, which a command of before reads on (ADR-0391)", async () => {
    const as = bearer(noorCommand);
    const PATH = agentPath("noor", "turns");
    const sessionOf = async (tools: "reported" | "unsaid" | undefined) =>
      (
        await sendAs(restAgentSessionSchema, as, "POST", agentPath("me", "sessions"), {
          product: {
            driver: tools === "reported" ? "claude-cloud" : "codex-cloud",
            name: "In its product's cloud",
            version: null,
            tried: true,
            ...(tools === undefined ? {} : { tools }),
          },
          model: null,
          effort: null,
          resumed: false,
          machine: { name: "console", os: "hosted", user: "runner" },
        })
      ).id;
    const woken = { signal: null, kind: "tell", source: "person", key: null };
    let second = 0;
    const last = new Map<string, number>();
    /** One batch of a session, received at a moment of its own. */
    const report = async (
      session: string,
      events: readonly (readonly [string, string, Record<string, unknown>?])[],
    ) => {
      const answered = await send(as, "POST", agentPath("me", "sessions", session, "events"), {
        events: events.map(([kind, text, data]) => {
          second += 1;
          const n = (last.get(session) ?? 0) + 1;
          last.set(session, n);
          return {
            n,
            kind,
            at: new Date(Date.UTC(2031, 2, 4, 9, 0, second)).toISOString(),
            text,
            ...(data === undefined ? {} : { data }),
          };
        }),
      });
      expect(answered.status).toBe(200);
    };
    const unsaid = await sessionOf("unsaid");
    await report(unsaid, [
      ["wake", "One.", woken],
      ["assistant", "Done."],
      ["status", "The turn completed.", { turn: "completed" }],
    ]);
    await report(unsaid, [
      ["wake", "Two.", woken],
      ["status", "Nobody heard how it ended.", { line: "turn_unheard" }],
    ]);
    await report(unsaid, [["wake", "Three.", woken]]);
    const reported = await sessionOf("reported");
    await report(reported, [
      ["wake", "Four.", woken],
      ["tool_call", "README.md", { tool: "Read", id: "r1" }],
      ["status", "The turn completed.", { turn: "completed" }],
    ]);
    const read = await turnsOf({ cookie: alice }, "?limit=4", PATH);
    expect(
      read.items.map((turn) => [
        turn.session,
        turn.how,
        turn.tools,
        turn.subagentTools,
        turn.read,
        turn.unknown,
      ]),
    ).toEqual([
      [reported, "completed", 1, 0, null, undefined],
      // The session that began after it took its place, and the turn may go on at its product.
      [unsaid, "ended", 0, 0, null, ["tools", "subagentTools", "end"]],
      [unsaid, "ended", 0, 0, null, ["tools", "subagentTools", "end"]],
      [unsaid, "completed", 0, 0, null, ["tools", "subagentTools"]],
    ]);
    // The word of the session's driver is kept with it, for whoever reads the session.
    const sessions = await readAs(
      restAgentSessionsSchema,
      { cookie: alice },
      agentPath("noor", "sessions"),
    );
    expect(sessions.items.map((one) => one.product.tools).slice(0, 2)).toEqual([
      "reported",
      "unsaid",
    ]);
    // Read one to a page, from inside the session and across the turn nobody heard end, each is
    // as the whole read has it.
    for (const [index, turn] of read.items.entries()) {
      const before = read.items[index - 1]?.received;
      const page = await turnsOf(
        { cookie: alice },
        `?limit=1${before === undefined ? "" : `&before=${encodeURIComponent(before)}`}`,
        PATH,
      );
      expect(page.items).toEqual([turn]);
    }
  });

  it("counts none of the time a machine was off to the turn or the sub-agent that was cut there (ADR-0332)", async () => {
    const as = bearer(noorCommand);
    const PATH = agentPath("noor", "turns");
    const say = async (session: string, n: number, minute: number, kind: string, data = {}) => {
      const events = [{ n, kind, at: moment(minute, 0), text: "x", data }];
      const path = agentPath("me", "sessions", session, "events");
      expect((await send(as, "POST", path, { events })).status).toBe(200);
    };
    /** Woken at 10:00, last heard from at 10:05; the machine is back at 20:05, and its runner says so. */
    const cutAfter = async (...said: readonly (readonly [number, string, object?])[]) => {
      const session = (
        await sendAs(restAgentSessionSchema, as, "POST", agentPath("me", "sessions"), {
          product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
          model: null,
          effort: null,
          resumed: false,
          machine: { name: "box", os: "Linux", user: "noor" },
        })
      ).id;
      for (const [index, [minute, kind, data]] of said.entries()) {
        await say(session, index + 1, minute, kind, data);
      }
      await say(session, said.length + 1, 60 + 605, "status", {
        line: "cut",
        cut: "machine",
        at: moment(65, 0),
        booted: moment(60 + 604, 0),
      });
      const end = agentPath("me", "sessions", session, "end");
      expect((await send(as, "POST", end, { how: "crashed" })).status).toBe(200);
      const { items } = await turnsOf({ cookie: alice }, "?limit=200", PATH);
      const turn = items.find((one) => one.session === session);
      return [turn?.how, turn?.begun, turn?.last, turn?.subagentsAfter];
    };
    const wake = [60, "wake", { signal: null, kind: "tell", source: "person", key: null }] as const;
    const call = { tool: "Agent", id: "c1", starts: "Explore" };
    // A request made again meanwhile, and a word it was handed after: one turn all the same.
    const again = [62, "error", { line: "asking_again", attempt: 2 }] as const;
    const joins = [
      63,
      "wake",
      { signal: null, kind: "tell", source: "person", key: null },
    ] as const;
    // Nor does the line that the agent is brought back to what was cut in the session before.
    const back = [64, "status", { line: "cut_back", cut: "back", by: "machine" }] as const;
    const works = [65, "tool_call", { tool: "Bash", id: "b1" }] as const;
    expect(await cutAfter(wake, again, joins, back, works)).toEqual([
      "ended",
      moment(60, 0),
      moment(65, 0),
      undefined,
    ]);
    // A command that said nothing from the first minute on: it ran until its runner says it was cut.
    expect(await cutAfter(wake, [61, "tool_call", { tool: "Bash", id: "b2" }])).toEqual([
      "ended",
      moment(60, 0),
      moment(65, 0),
      undefined,
    ]);
    expect(
      await cutAfter(
        wake,
        [61, "tool_call", call],
        [62, "tool_result", { id: "c1", background: true }],
        [63, "status", { turn: "completed" }],
        [65, "assistant", { parent: "c1" }],
      ),
    ).toEqual([
      "completed",
      moment(60, 0),
      moment(63, 0),
      [{ from: moment(63, 0), to: moment(65, 0) }],
    ]);
  });

  it("reads a signal's number no signal has as none, and answers the turns", async () => {
    const session = await begin(false);
    await append(session, 50, [
      ["wake", "Look.", { signal: 3_000_000_000, kind: "tell", source: "person", key: null }],
      ["status", "The turn completed.", { turn: "completed" }],
    ]);
    const { items } = await turnsOf({ cookie: alice });
    const turn = items.find((one) => one.session === session);
    expect(turn?.woke).toEqual([
      { number: null, source: "person", kind: "tell", key: null, waited: false },
    ]);
  });

  it("names a word of the runner's own that began a turn among what woke it (ADR-0237)", async () => {
    const own = await begin(true);
    await append(own, 30, [
      [
        "status",
        "The runner woke the agent to keep its product current: Claude Code last started as 2.1.330.",
        { woken: "product", started: "2.1.330" },
      ],
      ["assistant", "Up to date."],
      ["status", "The turn completed.", { turn: "completed" }],
      [
        "status",
        "The runner handed the agent word that its usage limit stopped it.",
        { limit: "back", kept: 0 },
      ],
      ["assistant", "Back."],
      ["status", "The turn completed.", { turn: "completed" }],
      // Back to what was cut (ADR-0321), and by whom it was is no word of what for.
      ["status", "It goes on with what was cut.", { cut: "back", by: "machine" }],
      ["assistant", "Back at it."],
      ["status", "The turn completed.", { turn: "completed" }],
      // Ahead of the end of its product's sign-in (ADR-0261).
      [
        "status",
        "The runner woke the agent to renew its product's sign-in, which ends 2026-12-27T09:28:00.000Z.",
        { woken: "sign_in", until: "2026-12-27T09:28:00.000Z" },
      ],
      ["assistant", "Renewed."],
      ["status", "The turn completed.", { turn: "completed" }],
      // A fact the console does not know begins nothing.
      ["status", "Something else.", { woken: "elsewhere" }],
    ]);
    const read = await turnsOf({ cookie: alice });
    expect(
      read.items.filter((turn) => turn.session === own).map((turn) => [turn.n, turn.woke]),
    ).toEqual([
      [10, [{ number: null, source: "runner", kind: "sign_in", key: null, waited: false }]],
      [7, [{ number: null, source: "runner", kind: "cut", key: null, waited: false }]],
      [4, [{ number: null, source: "runner", kind: "back", key: null, waited: false }]],
      [1, [{ number: null, source: "runner", kind: "product", key: null, waited: false }]],
    ]);
  });

  it("pages past no turn the console received in the same moment as the one before the page's end", async () => {
    // Three turns in one batch, as a runner sends what waited while the console was away or a
    // turn that took less than a second: the console received all three at one moment.
    const own = await begin(false);
    const woken = { signal: null, kind: "tell", source: "person", key: null };
    const done = ["status", "The turn completed.", { turn: "completed" }] as const;
    await append(own, 40, [
      ["wake", "One.", woken],
      ["assistant", "One."],
      done,
      ["wake", "Two.", woken],
      ["assistant", "Two."],
      done,
      ["wake", "Three.", woken],
      ["assistant", "Three."],
      done,
    ]);
    const whole = await turnsOf({ cookie: alice }, "?limit=200");
    const named = (turn: { session: string; n: number }) => `${turn.session}/${turn.n}`;
    const mine = whole.items.filter((turn) => turn.session === own);
    expect(mine.map((turn) => turn.n)).toEqual([7, 4, 1]);
    expect(new Set(mine.map((turn) => turn.received)).size).toBe(1);
    // A page ends between two moments: the turns received with its last one come with it,
    // though that is more than was asked for, and the next page begins before that moment.
    const first = await turnsOf({ cookie: alice }, "?limit=1");
    expect(first.items.map(named)).toEqual(mine.map(named));
    expect(first.more).toBe(true);
    // Read on as the command's "More before" line and the page do, before the last turn's
    // moment: every turn once, whatever the page's size and wherever its end falls.
    for (const limit of [1, 2, 3, 4]) {
      const read: string[] = [];
      let before: string | undefined;
      for (let pages = 0; pages < 50; pages += 1) {
        const page = await turnsOf(
          { cookie: alice },
          `?limit=${limit}${before === undefined ? "" : `&before=${encodeURIComponent(before)}`}`,
        );
        read.push(...page.items.map(named));
        const last = page.items.at(-1);
        if (!page.more || last === undefined) {
          break;
        }
        before = last.received;
      }
      expect(read, `limit ${limit}`).toEqual(whole.items.map(named));
    }
  });

  it("says the context of the last counted turn by where the turn lies, whatever the runner's clock says beside the console's (ADR-0270)", async () => {
    const woken = { signal: null, kind: "tell", source: "person", key: null };
    const MINUTE = 60_000;
    const numbered = new Map<string, number>();
    /** More events of a session, as a runner reports them whose clock is `minutes` off the console's. */
    const report = async (
      session: string,
      minutes: number,
      events: readonly (readonly [string, string, Record<string, unknown>?])[],
    ) => {
      const from = numbered.get(session) ?? 0;
      numbered.set(session, from + events.length);
      const sent = events.map(([kind, text, data], index) => ({
        n: from + index + 1,
        kind,
        at: new Date(Date.now() + minutes * MINUTE + (from + index) * 1_000).toISOString(),
        text,
        ...(data === undefined ? {} : { data }),
      }));
      const answered = await send(
        bearer(command),
        "POST",
        agentPath("me", "sessions", session, "events"),
        { events: sent },
      );
      expect(answered.status).toBe(200);
      return sent;
    };
    const counted = (read: number, context: number) =>
      ["status", "The turn completed.", { turn: "completed", read, context }] as const;
    const end = async (session: string) =>
      expect(
        (
          await send(bearer(command), "POST", agentPath("me", "sessions", session, "end"), {
            how: "stopped",
          })
        ).status,
      ).toBe(200);
    /** The conversation as every way of reading it answers it: whole, the latest turn alone, and with no turn at all. */
    const conversationOf = async () => {
      const whole = await turnsOf({ cookie: alice }, "?limit=200");
      for (const query of ["?limit=1", "?since=2099-01-01T00:00:00.000Z"]) {
        expect((await turnsOf({ cookie: alice }, query)).conversation, query).toEqual(
          whole.conversation,
        );
      }
      return whole.conversation;
    };

    // A runner whose clock is ten minutes ahead of the console's. Its turn ends, and a new
    // conversation begins: by the two clocks the turn ended after the conversation began, and
    // it is the last turn of the conversation before all the same.
    const one = await begin(false);
    const first = await report(one, 10, [
      ["wake", "One.", woken],
      ["assistant", "One."],
      counted(5_000, 2_000),
    ]);
    await end(one);
    const two = await begin(false);
    await report(two, 10, [
      ["wake", "Two.", woken],
      ["assistant", "Two."],
    ]);
    const ahead = await conversationOf();
    expect(ahead).toMatchObject({
      from: "begun",
      sessions: 1,
      last: { at: first[2]?.at, read: 5_000, context: null },
    });
    expect(Date.parse(ahead?.last?.at ?? "")).toBeGreaterThan(Date.parse(ahead?.since ?? ""));
    // The turn of the new conversation ends, counted: its context is the conversation's.
    await report(two, 10, [counted(7_000, 3_000)]);
    expect((await conversationOf())?.last).toMatchObject({ read: 7_000, context: 3_000 });
    await end(two);

    // A runner whose clock is ten minutes behind. The first turn of a new conversation ends,
    // by its runner's clock, before the console says the conversation began, and it is of
    // that conversation all the same.
    const three = await begin(false);
    const third = await report(three, -10, [
      ["wake", "Three.", woken],
      ["assistant", "Three."],
      counted(9_000, 4_000),
    ]);
    const behind = await conversationOf();
    expect(behind).toMatchObject({
      from: "begun",
      sessions: 1,
      last: { at: third[2]?.at, read: 9_000, context: 4_000 },
    });
    expect(Date.parse(behind?.last?.at ?? "")).toBeLessThan(Date.parse(behind?.since ?? ""));

    // A compaction is as it was: the turn that ended before it says nothing of what is left,
    // and the turn it was made in says it once it ends.
    const fourth = await report(three, -10, [
      ["wake", "Four.", woken],
      ["status", "Compacted.", { compacted: true, before: 4_000 }],
    ]);
    expect(await conversationOf()).toMatchObject({
      since: fourth[1]?.at,
      from: "compacted",
      last: { at: third[2]?.at, read: 9_000, context: null },
    });
    await report(three, -10, [counted(11_000, 1_500)]);
    expect((await conversationOf())?.last).toMatchObject({ read: 11_000, context: 1_500 });
  });

  it("says whose a member's word was that began a turn: a person's, another agent account's or its own", async () => {
    // An account mira reports to may send it a word, as a person who supervises it may.
    const nova = await sendAs(restAgentSchema, alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-ivo",
      handle: "nova",
      name: "Nova",
    });
    await drizzleOf(h.database)
      .update(people)
      .set({ managerId: nova.person.id })
      .where(eq(people.handle, "mira"));
    const told = await sendAs(
      restSignalSchema,
      await h.signIn("acme-ivo"),
      "POST",
      agentPath("mira", "signals"),
      { kind: "tell", text: "The copy is ready." },
    );
    const own = await sendAs(
      restOwnWakeRaisedSchema,
      bearer(command),
      "POST",
      agentPath("me", "wakes"),
      { text: "Look at the build again." },
    );
    const session = await begin(true);
    const handed = (signal: number | undefined) => ({
      signal: signal ?? null,
      kind: "tell",
      source: "person",
      key: null,
    });
    await append(session, 30, [
      ["wake", "The copy is ready.", handed(told.number)],
      ["status", "The turn completed.", { turn: "completed" }],
      ["wake", "Look at the build again.", handed(own.signal?.number)],
      ["status", "The turn completed.", { turn: "completed" }],
      // From the board, by a signal the record does not hold.
      ["wake", "A task is ready.", { signal: null, kind: "wake", source: "board", key: "web#1" }],
      ["status", "The turn completed.", { turn: "completed" }],
    ]);
    const read = await turnsOf({ cookie: alice }, "?limit=3");
    expect(
      read.items.map((turn) => turn.woke.map(({ source, sender }) => [source, sender])),
    ).toEqual([
      [["board", undefined]],
      [["person", { is: "own", name: "@mira" }]],
      [["person", { is: "agent", name: "@nova" }]],
    ]);
  });
});

describe("many pages of turns asked for at once", () => {
  /** Holds a table meanwhile: what every page of turns reads first, and nothing the rest of the board does, where none is named. */
  const held = async (
    what: () => Promise<void>,
    table = "transcript.sessions in access exclusive mode",
  ) => {
    const holder = new Client({ connectionString: h.testDatabase.connectionString });
    await holder.connect();
    try {
      await holder.query("begin");
      await holder.query(`lock table ${table}`);
      await what();
      await holder.query("rollback");
    } finally {
      await holder.end();
    }
  };

  it("leave the rest of the board its connections, wait their turn, and are refused beyond so many", async () => {
    // Of the four connections here, one is at pages of turns at the most, and twenty more wait.
    let all: Promise<Response>[] = [];
    await held(async () => {
      all = Array.from({ length: 22 }, () => get(alice, TURNS));
      const refused = await Promise.race(all);
      expect([refused.status, await errorOf(refused.clone())]).toEqual([503, "request.too_slow"]);
      for (let time = 0; time < 5; time += 1) {
        expect((await get(alice, REST_ROUTES.me)).status).toBe(200);
      }
    });
    const answered = (await Promise.all(all)).map((response) => response.status);
    expect(answered.sort()).toEqual([...Array.from({ length: 21 }, () => 200), 503]);
  });

  it("are told where one took too long, which is no fault, with what to ask instead", async () => {
    // The page waits for the lock until its statement is ended as one past its time.
    const hurried = createDatabase({
      connectionString: h.testDatabase.connectionString,
      maxConnections: 2,
      connectTimeoutMs: 60_000,
      statementTimeoutMs: 500,
    });
    const slow = createHarness({ ...h.testDatabase, database: hurried }, OPTIONS);
    try {
      await held(async () => {
        const refused = await slow.request(TURNS, { headers: { cookie: alice } });
        expect(refused.status).toBe(503);
        expect(await refused.json()).toEqual({
          error: {
            code: "request.too_slow",
            message: expect.stringContaining("Ask for less at once"),
          },
        });
        expect(slow.logs.map((line) => line.msg)).toContain("a read took too long");
        expect(slow.logs.map((line) => line.msg)).not.toContain("unhandled request error");
      });
      // Of a write nobody can say as much, a part of which may be done: it stays a fault.
      await held(async () => {
        const failed = await slow.request(REST_ROUTES.me, {
          method: "PATCH",
          headers: { cookie: alice, origin: slow.origin, "content-type": "application/json" },
          body: JSON.stringify({ language: "ko" }),
        });
        expect([failed.status, await errorOf(failed)]).toEqual([500, "internal"]);
      }, "people in share mode");
    } finally {
      await slow.close();
      await hurried.close();
    }
  });
});
