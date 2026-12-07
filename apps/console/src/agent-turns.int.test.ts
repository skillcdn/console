import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentSessionSchema,
  restAgentTurnsSchema,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restSignalSchema,
  restTranscriptBatchSchema,
  TRANSCRIPT_COMPACTED_WORDS,
} from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// What an agent account's turns cost, read off its transcript without its content (ADR-0233):
// each turn with what woke it and whether that waited, the tools the account and its sub-agents
// called, the size of the conversation it began with and what it read; the conversation through
// a session that went on with it and from a compaction a runner of before said in words alone;
// read by the account's supervisors and the account, and by nobody else. On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;
let mira: string;
/** The secrets of the two accounts' commands, signed in as themselves. */
let command: string;
let noorCommand: string;

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const get = (headers: Record<string, string>, path: string) => h.request(path, { headers });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const TURNS = agentPath("mira", "turns");
const turnsOf = async (headers: Record<string, string>, query = "", path = TURNS) =>
  restAgentTurnsSchema.parse(await (await get(headers, `${path}${query}`)).json());

const begin = async (resumed: boolean) =>
  restAgentSessionSchema.parse(
    await (
      await send(bearer(command), "POST", agentPath("me", "sessions"), {
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        model: "opus",
        effort: null,
        resumed,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
      })
    ).json(),
  ).id;
/** The events of a session as its runner reports them, a second apart from `minute` on. */
const append = async (
  session: string,
  minute: number,
  events: readonly (readonly [string, string, Record<string, unknown>?])[],
) => {
  const answered = await send(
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
  );
  expect(restTranscriptBatchSchema.parse(await answered.json()).last).toBe(events.length);
};
const moment = (minute: number, second: number) =>
  new Date(Date.UTC(2031, 2, 2, 9, minute, second)).toISOString();

/** A command signed in as whoever the cookie carries: the secret of its session. */
async function commandOf(cookie: string): Promise<string> {
  const begun = await send({}, "POST", REST_ROUTES.connect, { agent: "console", as: "self" });
  const connection = restConnectionSchema.parse(await begun.json());
  await send(fromPages(cookie), "POST", connectPath(connection.code, "approve"));
  const claim = restClaimSchema.parse(
    await (await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).json(),
  );
  if (claim.status !== "signed_in") {
    throw new Error("the command was not signed in");
  }
  return claim.secret;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
    admins: ["alice"],
    listed: ["alice", "bob"],
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  // Alice makes both accounts and is whom they report to. Bob sees them and supervises neither.
  for (const [host, login, handle, name] of [
    ["gh", "carol", "mira", "Mira"],
    ["google", "erin@mail.test", "noor", "Noor"],
  ] as const) {
    const made = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host,
      login,
      handle,
      name,
    });
    restAgentSchema.parse(await made.json());
  }
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  noorCommand = await commandOf(await h.signIn("erin"));
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("an agent account's turns (ADR-0233)", () => {
  it("reads each turn off the transcript, and the conversation through the sessions that went on with it", async () => {
    // Two words from Alice, the second to wait for the next that wakes the agent.
    const numbers: number[] = [];
    for (const waits of [false, true]) {
      const sent = await send(fromPages(alice), "POST", agentPath("mira", "signals"), {
        kind: "tell",
        text: "Look at the report.",
        ...(waits ? { waits } : {}),
      });
      numbers.push(restSignalSchema.parse(await sent.json()).number);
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
      ["status", "The turn completed.", { turn: "completed", read: 86_098, context: 43_093 }],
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
    expect(read.items).toEqual([
      {
        session: second,
        n: 1,
        begun: moment(10, 0),
        last: moment(10, 3),
        received: read.items[0]?.received,
        how: "completed",
        woke: [{ number: numbers[1], source: "person", kind: "tell", key: null, waited: true }],
        tools: 0,
        subagentTools: 0,
        // What the first session's turn left: the wake, two calls, two answers and what it said, its thought and its sub-agent's left out.
        size: 19 + 9 + 40 + 16 + 4 + 9,
        read: null,
        context: null,
      },
      {
        session: first,
        n: 2,
        begun: moment(0, 1),
        last: moment(0, 10),
        received: read.items[1]?.received,
        how: "completed",
        woke: [{ number: numbers[0], source: "person", kind: "tell", key: null, waited: false }],
        tools: 2,
        subagentTools: 1,
        size: 0,
        read: 86_098,
        context: 43_093,
      },
    ]);
    expect(read.more).toBe(false);
    expect(read.conversation).toEqual({
      since: moment(10, 1),
      from: "compacted",
      size: 6,
      sessions: 1,
      last: { at: moment(0, 10), read: 86_098, context: 43_093 },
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
      expect((await get({ cookie: alice }, `${TURNS}?${query}`)).status, query).toBe(400);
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
    expect((await get({ cookie: alice }, agentPath("nobody", "turns"))).status).toBe(404);
    // An account with no session yet has no conversation.
    const none = await turnsOf({ cookie: alice }, "", agentPath("noor", "turns"));
    expect(none).toMatchObject({ items: [], more: false, conversation: null });
  });
});
