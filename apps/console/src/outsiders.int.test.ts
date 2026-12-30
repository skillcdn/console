import {
  agentPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentSessionSchema,
  restListensSchema,
  restOutsiderErasedSchema,
  restSignalsSchema,
  restTranscriptEventsSchema,
  TRANSCRIPT_INLINE_BYTES,
  wakeTextOf,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { REMOVED_REASON, REMOVED_WAKE } from "./db/queries/outsiders.js";
import { removedDigest } from "./db/queries/outsiders-removed.js";
import { messengerAccounts, workspaces } from "./db/schema.js";
import { type As, apiOf, bearer, boardOf, errorOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// What the console keeps of someone outside the workspace who wrote to its agent accounts at a
// messenger, removed by an administrator by the account that messenger gives them (ADR-0354):
// who may, what goes, what stays, and that a second
// call finds nothing. The pieces it goes in are of `outsiders-pieces.int.test.ts`. On a
// database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { get, send, readAs, sendAs, commandOf, idOf } = apiOf(h);

/** Whoever asks to be removed, by the id the messenger gives their account. */
const GUEST = "U0GUEST99";
/** Another account outside, whose id begins as theirs does. */
const LONGER = "U0GUEST99X";
/** Another writer outside, who asked for nothing. */
const VENDOR = "U0VENDOR7";
/** A member's account at the messenger, as the console knows it. */
const BOBS = "U0MEMBER5";

const ERASE = `${REST_ROUTES.outsiders}/erase`;
const erase = (as: As, body: unknown = { source: "slack", writer: GUEST }) =>
  send(as, "POST", ERASE, body);
const erased = async (as: As, body?: unknown) =>
  restOutsiderErasedSchema.parse(await (await erase(as, body)).json());
/** What a removal answers that read everything and found nothing. */
const NOTHING = {
  words: 0,
  counts: 0,
  signals: 0,
  events: 0,
  monthsAway: [],
  textsLeft: [],
  more: false,
};

let alice: string;
let bob: string;
let mira: string;
let miraId: string;
let otis: string;
/** The secret of each account's command, signed in as the account itself: its runner's credential. */
let command: string;
let otisCommand: string;
/** The session of Mira's that the tests write to. */
let session: string;

const raw = (statement: string) => drizzleOf(h.database).execute(sql.raw(statement));
const wordsOf = async (secret: string) =>
  (await readAs(restListensSchema, bearer(secret), agentPath("me", "listens"))).writers?.map(
    (one) => `${one.source}:${one.writer} ${one.how}`,
  );
const revisionOf = async (secret: string) =>
  (await readAs(restListensSchema, bearer(secret), agentPath("me", "listens"))).revision;
/** Whom an account's runner is told to let go of. */
const removedOf = async (secret: string) =>
  (await readAs(restListensSchema, bearer(secret), agentPath("me", "listens"))).removed?.map(
    (one) => one.digest,
  );
/** A wake as a wake source on the account's machine raises one. */
const raise = async (secret: string, key: string, text: string) => {
  const raised = await send(bearer(secret), "POST", agentPath("me", "signals"), {
    kind: "wake",
    source: "messenger",
    key,
    text,
  });
  expect(raised.status, key).toBe(201);
};
/** What an account was told after the console's own first message, the oldest first: where it came from, what it is about and its words. */
const toldOf = async (handle: string) =>
  (await readAs(restSignalsSchema, alice, agentPath(handle, "signals"))).items
    .filter((signal) => signal.source !== "console")
    .map((signal) => ({ source: signal.source, key: signal.key, text: signal.text }))
    .reverse();
const eventsOf = async () =>
  (
    await readAs(
      restTranscriptEventsSchema,
      { cookie: alice },
      `${agentPath("mira", "sessions", session, "events")}?limit=100`,
    )
  ).items;
const mostOf = async () =>
  (await readAs(restAgentSchema, { cookie: alice }, agentPath("mira"))).runner?.sources?.map(
    (source) => `${source.name}: ${source.outside?.most.map((one) => one.writer).join(" ")}`,
  );

/** What the wake source handed over of the people outside, as its wake is kept. */
const HANDED = wakeTextOf([
  { says: "2 people outside the console wrote to you at slack" },
  { says: `${GUEST} wrote 2 messages in D0DM1, the latest at 1700000000.000100` },
  { words: "Can you send the quote again?" },
  { says: `${VENDOR} wrote 1 message in D0DM2` },
  { words: "The invoice is attached." },
]);
/** A thread a member wrote in, which the guest answered: read with it, the member's message. */
const THREAD = wakeTextOf([
  { says: "A message in a thread you follow, in C0OPS" },
  { says: "U0MEMBER5 wrote" },
  { words: "Where is the plan?" },
  { says: `<@${GUEST}> wrote` },
  { words: "I have it here." },
]);
/** A wake that names the account with the longer id, and not the guest. */
const OTHERS = wakeTextOf([{ says: `${LONGER} wrote in D0DM3` }, { words: "Hello." }]);
/** The same id at another wake source. */
const ELSEWHERE = wakeTextOf([{ says: `${GUEST} wrote in 1234` }, { words: "Hello from there." }]);
/** A text too long for the database, which names the guest past the beginning it keeps. */
const LONG = `${"The thread, read back. ".repeat(1 + TRANSCRIPT_INLINE_BYTES / 20)}${GUEST} wrote: I have it here.`;
/** As long, and it names nobody. */
const LONG_OF_NOBODY = "A file, read back. ".repeat(1 + TRANSCRIPT_INLINE_BYTES / 16);

const since = "2026-11-20T08:32:00.000Z";
const outside = (most: string[]) => ({
  day: since,
  messages: 100,
  wakes: 2,
  left: 0,
  waiting: 0,
  most: most.map((writer, index) => ({ writer, messages: 9 - index })),
});
const beat = (secret: string, sources: unknown[]) =>
  send(bearer(secret), "PUT", agentPath("me", "runner"), {
    state: "running",
    reason: "started",
    delivered: 0,
    session: null,
    machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    runner: "0.9.0",
    product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources,
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  // Alice makes the accounts and is whom they report to. Bob is a member and supervises neither.
  for (const [login, handle, name] of [
    ["carol", "mira", "Mira"],
    ["acme-otis", "otis", "Otis"],
  ]) {
    await send(alice, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name });
  }
  mira = await h.signIn("carol");
  miraId = await idOf(mira);
  otis = await h.signIn("acme-otis");
  command = await commandOf(mira);
  otisCommand = await commandOf(otis);

  // Each account's word of the writers, the guest among them.
  await send(bearer(command), "POST", agentPath("me", "listens"), {
    writers: [
      { source: "slack", writer: GUEST, how: "now" },
      { source: "slack", writer: VENDOR, how: "gathered" },
      { source: "slack", writer: LONGER, how: "off" },
      { source: "discord", writer: GUEST, how: "off" },
    ],
  });
  await send(bearer(otisCommand), "POST", agentPath("me", "listens"), {
    writers: [{ source: "slack", writer: GUEST, how: "off" }],
  });
  // Who wrote most in the day, as Mira's runner last said.
  const said = await beat(command, [
    { name: "slack", state: "connected", since, outside: outside([GUEST, VENDOR]) },
    { name: "discord", state: "connected", since, outside: outside([GUEST]) },
  ]);
  expect(said.status).toBe(200);
  // What Mira was told: by her wake sources, by a member, and by herself.
  await raise(command, "slack:outside", HANDED);
  await raise(command, "slack:C0OPS:1700000001.000100", THREAD);
  await raise(command, "slack:D0DM3:1700000002.000200", OTHERS);
  await raise(command, "discord:1234:5678", ELSEWHERE);
  await send(alice, "POST", agentPath("mira", "signals"), {
    kind: "tell",
    text: `Answer ${GUEST} today.`,
  });
  await send(bearer(command), "POST", agentPath("me", "wakes"), {
    text: `Ask ${GUEST} for the file tomorrow.`,
  });
  // And Otis, by his.
  await raise(otisCommand, "slack:outside", HANDED);

  // What the console keeps for Otis's runner, which it ran itself for a while and which rests.
  const kept = {
    slack: [
      [`out:w:${GUEST}`, "1 2 3"],
      ["D0DM1", "1700000000.000100"],
      [`out:p:D0DM1:${GUEST}`, "1700000000.000100"],
      ["out:last", `${GUEST} ${VENDOR}`],
      [`out:w:${LONGER}`, "4 5 6"],
    ],
    discord: [[`out:w:${GUEST}`, "1 2 3"]],
  };
  await raw(
    `insert into agent_hosted (person_id, kept, resting_at) values ('${await idOf(otis)}', '${JSON.stringify(kept)}', now())`,
  );

  // A session of Mira's, as her runner reports it.
  session = (
    await sendAs(restAgentSessionSchema, bearer(command), "POST", agentPath("me", "sessions"), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed: false,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    })
  ).id;
  const at = new Date().toISOString();
  const handed = (source: string, key: string | null) => ({
    signal: null,
    kind: source === "person" ? "tell" : "wake",
    source,
    key,
  });
  const events = [
    ["wake", HANDED, handed("messenger", "slack:outside")],
    ["tool_result", `${GUEST} wrote: Can you send the quote again?`, {}],
    ["assistant", "I sent the quote.", {}],
    ["tool_call", "Answering in the conversation.", { tool: "say", to: GUEST }],
    ["person", `Answer ${GUEST} today.`, handed("person", null)],
    ["wake", `A task is ready: ask ${GUEST} for the file.`, handed("board", "web#1")],
    ["wake", ELSEWHERE, handed("messenger", "discord:1234:5678")],
    ["assistant", `${LONGER} is another account.`, {}],
    ["tool_result", LONG, {}],
    ["tool_result", LONG_OF_NOBODY, {}],
  ].map(([kind, text, data], index) => ({ n: index + 1, kind, at, text, data }));
  const appended = await send(
    bearer(command),
    "POST",
    agentPath("me", "sessions", session, "events"),
    { events },
  );
  expect(appended.status, await appended.clone().text()).toBeLessThan(300);
});

describe("removing what someone outside the workspace wrote (ADR-0354)", () => {
  it("is an administrator's, from the console's own pages or by a token, and nobody else's", async () => {
    expect((await erase("")).status).toBe(401);
    const member = await erase(bob);
    expect(member.status).toBe(403);
    expect(await errorOf(member)).toBe("auth.forbidden");
    // An agent account that administers nothing, signed in as itself or by its command.
    expect((await erase(mira)).status).toBe(403);
    expect((await erase(bearer(command))).status).toBe(403);
    // A session's cookie from another page than the console's.
    const elsewhere = await erase({ cookie: alice });
    expect(elsewhere.status).toBe(403);
    expect(await errorOf(elsewhere)).toBe("auth.forbidden_origin");
    // And nothing went.
    expect(await wordsOf(otisCommand)).toEqual([`slack:${GUEST} off`]);
    expect((await toldOf("otis")).map((one) => one.text)).toEqual([HANDED]);
  });

  it("takes an account as a messenger gives one, and a wake source by its name", async () => {
    for (const body of [
      {},
      { source: "slack" },
      { writer: GUEST },
      // A word, or an id too short to be told from one, would be found in what others wrote.
      { source: "slack", writer: "invoice" },
      { source: "slack", writer: "U0A1" },
      { source: "slack", writer: "U0 GUEST99" },
      { source: "slack", writer: "U0GUEST99%" },
      { source: "slack", writer: "(U0GUEST99|.*)" },
      { source: "Slack", writer: GUEST },
      { source: "slack:%", writer: GUEST },
      { source: "slack", writer: `U0${"9".repeat(63)}` },
      // The other halves of a wake's key and of its words: a conversation, a message, a day.
      { source: "slack", writer: "C0OPSABC1" },
      { source: "slack", writer: "D0DM100001" },
      { source: "elsewhere", writer: "invoices" },
      { source: "slack", writer: "1700000001.000100" },
      { source: "slack", writer: "2026-12-28" },
      { source: "slack", writer: "600000000000000042" },
      { source: "discord", writer: GUEST },
      { source: "discord", writer: "2026-12-28" },
      { source: "discord", writer: "1700000001" },
      { source: "elsewhere", writer: "2026-12-28" },
      // A place to go on from that no answer said.
      { source: "slack", writer: GUEST, cursor: "wakes.1" },
      { source: "slack", writer: GUEST, cursor: "words.2026-11" },
      { source: "slack", writer: GUEST, cursor: "" },
    ]) {
      const refused = await erase(alice, body);
      expect(refused.status, JSON.stringify(body)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    // It says what a writer's id is there, and where to read one.
    const { error } = (await (
      await erase(alice, { source: "slack", writer: "C0OPSABC1" })
    ).json()) as { error: { message: string } };
    expect(error.message).toContain(
      "is no writer's id at slack: one is a member's (U0123ABCD) or an app's (B0123ABCD), as a wake says who wrote",
    );
    expect(await wordsOf(otisCommand)).toEqual([`slack:${GUEST} off`]);
    expect((await toldOf("mira")).map((one) => one.text)).toContain(THREAD);
  });

  it("refuses an id that is a conversation's or a thread's, spelled as a writer's is, and touches nothing", async () => {
    // Discord spells every id alike, so a channel's is told by the wakes raised there.
    const [channel, thread] = ["600000000000000042", "600000000000000043"] as const;
    const said = wakeTextOf([{ says: `Two messages in ${channel}` }]);
    await raise(command, `discord:${channel}:${thread}`, said);
    const before = [await revisionOf(command), await revisionOf(otisCommand)];
    for (const writer of [channel, thread]) {
      const refused = await erase(alice, { source: "discord", writer });
      expect(refused.status, writer).toBe(409);
      expect(await errorOf(refused)).toBe("outsider.is_place");
    }
    expect((await toldOf("mira")).at(-1)?.text).toBe(said);
    expect([await revisionOf(command), await revisionOf(otisCommand)]).toEqual(before);
    // Nor by a call that says it is past the looking: a wake raised there is none of theirs.
    const past = await erased(alice, { source: "discord", writer: channel, cursor: "wakes" });
    expect(past).toEqual(NOTHING);
    expect((await toldOf("mira")).at(-1)?.text).toBe(said);
    await raw(`delete from agent_signals where key = 'discord:${channel}:${thread}'`);
  });

  it("refuses a channel's id where its wakes name no channel in their key, by the console's own line, and touches nothing", async () => {
    // Where everything a channel's outsiders write is gathered, no wake is raised in the channel:
    // each is handed over under one key, which names no conversation, and its lines say where.
    const [channel, thread, unread, refusedOne] = [
      "600000000000000042",
      "600000000000000043",
      "600000000000000044",
      "600000000000000045",
    ] as const;
    const [one, other] = ["700000000000000001", "700000000000000002"] as const;
    const said = wakeTextOf([
      { says: "Gathered from Discord: 3 messages of 2 writers said to you since the last time" },
      {
        says: `More was written than was read in the channel ${unread}. Read there: console agent messages discord:${unread}`,
      },
      {
        says: `${one}, 2 messages in the channel ${channel}, the first 3 hours ago and the latest 2 hours ago. Read there: console agent messages discord:${channel}`,
      },
      { words: "Where are the notes?" },
      {
        says: `${other}, 1 message in the channel ${thread}, 2 hours ago. Read there: console agent messages discord:${channel}:${thread} --url https://console.example.com --account mira`,
      },
      { words: "Hello." },
    ]);
    const gathered = wakeTextOf([
      {
        says: `Written in too, and refused to your bot by Discord: 600000000000000046 (forbidden), ${refusedOne} (forbidden)`,
      },
    ]);
    /** All that a removal may take from, as the database holds it. */
    const everything = async () => {
      const rows = [];
      for (const table of [
        "agent_writers",
        "agent_listens",
        "agent_runners",
        "agent_signals",
        "transcript.events",
      ]) {
        rows.push((await raw(`select t::text as row from ${table} t order by 1`)).rows);
      }
      return rows;
    };
    await raise(command, "discord:outside", said);
    await raise(command, "discord:gathered", gathered);
    // Mira leaves the channel out of what she hears, which a removal of its id would take back.
    await send(bearer(command), "POST", agentPath("me", "listens"), {
      listens: [{ source: "discord", place: channel, off: true }],
    });
    try {
      const before = await everything();
      for (const writer of [channel, thread, unread, refusedOne]) {
        const refused = await erase(alice, { source: "discord", writer });
        expect(refused.status, writer).toBe(409);
        expect(await errorOf(refused)).toBe("outsider.is_place");
        // Nor by a call that says it is past the looking: no wake that names it so is taken.
        const past = await erased(alice, { source: "discord", writer, cursor: "wakes" });
        expect(past, writer).toEqual(NOTHING);
      }
      expect(await everything()).toEqual(before);
      // Whoever wrote there is a writer all the same, and is removed.
      expect(await erased(alice, { source: "discord", writer: one })).toEqual({
        ...NOTHING,
        signals: 1,
      });
    } finally {
      await raw("delete from agent_signals where key in ('discord:outside', 'discord:gathered')");
      await raw("delete from agent_listens");
      await raw("update agent_runners set outside_removed = null");
    }
  });

  it("removes a writer who wrote the console's own line with their id in it", async () => {
    const writer = "700000000000000003";
    const forged = [
      `More was written than was read. Read there: console agent messages discord:${writer}`,
      `Written in too, and not read for this wake: ${writer}. Read one: console agent messages discord:<channel>`,
    ].flatMap((line) => [line, `# ${line}`]);
    // Alone, and after a line break of every spelling a wake's text may hold.
    const words = ["", "Hello.\n", "Hello.\r\n", "Hello.\r"].flatMap((before) =>
      forged.map((line) => `${before}${line}`),
    );
    const says = `${writer}, 1 message in the channel 600000000000000042, 2 minutes ago. Read there: console agent messages discord:600000000000000042`;
    try {
      for (const [index, each] of words.entries()) {
        await raise(command, `discord:outside${index}`, wakeTextOf([{ says }, { words: each }]));
      }
      // Whatever else ends a line for somebody is in no wake: the console takes no such text.
      for (const end of ["\u2028", "\u2029", "\u0085", "\v", "\f"]) {
        const refused = await send(bearer(command), "POST", agentPath("me", "signals"), {
          kind: "wake",
          source: "messenger",
          key: "discord:outside",
          text: wakeTextOf([{ says }, { words: `Hello.${end}${forged[1]}` }]),
        });
        expect(refused.status, JSON.stringify(end)).toBe(400);
      }
      const answer = await erased(alice, { source: "discord", writer });
      expect(answer).toEqual({ ...NOTHING, signals: words.length });
    } finally {
      await raw("delete from agent_signals where key like 'discord:outside%'");
      await raw("update agent_runners set outside_removed = null");
    }
  });

  it("refuses an account the console knows a member by: a member is erased as a member", async () => {
    const [workspace] = await drizzleOf(h.database)
      .select({ id: workspaces.id })
      .from(workspaces)
      .limit(1);
    await drizzleOf(h.database)
      .insert(messengerAccounts)
      .values({
        workspaceId: workspace?.id ?? "",
        messenger: "slack",
        team: "T0001",
        account: BOBS,
        personId: await idOf(bob),
        plugin: "messenger",
      });
    const refused = await erase(alice, { source: "slack", writer: BOBS });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("outsider.is_member");
    // The thread that names the member is as it was.
    expect((await toldOf("mira")).map((one) => one.text)).toContain(THREAD);
  });

  it("removes their words, their id and what the agents made of them, and leaves what members wrote", async () => {
    const before = { mira: await revisionOf(command), otis: await revisionOf(otisCommand) };
    expect(await erased(alice)).toEqual({
      words: 2,
      counts: 1,
      signals: 3,
      events: 4,
      monthsAway: [],
      textsLeft: [],
      more: false,
    });

    // Each account's word of them went, and its runner reads the words again; a word of another
    // writer, of one whose id is longer, and of the same id at another source stays.
    expect(await wordsOf(command)).toEqual([
      `discord:${GUEST} off`,
      `slack:${LONGER} off`,
      `slack:${VENDOR} gathered`,
    ]);
    expect(await wordsOf(otisCommand)).toEqual([]);
    expect(await revisionOf(command)).toBe(before.mira + 1);
    expect(await revisionOf(otisCommand)).toBe(before.otis + 1);
    // With them it reads whom it is to let go of, by a digest; nobody else is told of anyone.
    expect(await removedOf(command)).toEqual([removedDigest("slack", GUEST)]);
    expect(await removedOf(otisCommand)).toEqual([removedDigest("slack", GUEST)]);
    expect(await (await get(alice, agentPath("mira", "listens"))).json()).not.toHaveProperty(
      "removed",
    );
    // Their id among who wrote most that day, of that source alone.
    expect(await mostOf()).toEqual([`slack: ${VENDOR}`, `discord: ${GUEST}`]);
    // Her machine counts by the id still, and names it with the next heartbeat: the console
    // keeps what the runner says without them, of that source, and the rest as it was said.
    await beat(command, [
      { name: "slack", state: "connected", since, outside: outside([GUEST, VENDOR, LONGER]) },
      { name: "discord", state: "connected", since, outside: outside([GUEST]) },
    ]);
    expect(await mostOf()).toEqual([`slack: ${VENDOR} ${LONGER}`, `discord: ${GUEST}`]);
    // What stands for them with the runner's row is a digest and a moment, never the id.
    expect(
      (
        await raw(
          `select jsonb_array_length(outside_removed) as n, outside_removed::text like '%${GUEST}%' as named from agent_runners where person_id = '${miraId}'`,
        )
      ).rows,
    ).toEqual([{ n: 1, named: false }]);

    // And of what the console keeps for a runner of its own, whatever stands under their id at
    // that source: in the order it stood, and with nothing else gone.
    expect((await raw("select kept from agent_hosted")).rows).toEqual([
      {
        kept: {
          slack: [
            ["D0DM1", "1700000000.000100"],
            [`out:w:${LONGER}`, "4 5 6"],
          ],
          discord: [[`out:w:${GUEST}`, "1 2 3"]],
        },
      },
    ]);

    // The wakes of that source that named them say one line of the console's, whole: what was
    // gathered beside theirs and the member's message it was read with went from that record
    // too. A wake that names another account, a wake of another source, a member's word to the
    // account and the account's own stay as they were written.
    expect(await toldOf("mira")).toEqual([
      { source: "messenger", key: "slack:outside", text: REMOVED_WAKE },
      { source: "messenger", key: "slack:C0OPS:1700000001.000100", text: REMOVED_WAKE },
      { source: "messenger", key: "slack:D0DM3:1700000002.000200", text: OTHERS },
      { source: "messenger", key: "discord:1234:5678", text: ELSEWHERE },
      { source: "person", key: null, text: `Answer ${GUEST} today.` },
      { source: "person", key: null, text: `Ask ${GUEST} for the file tomorrow.` },
    ]);
    expect(await toldOf("otis")).toEqual([
      { source: "messenger", key: "slack:outside", text: REMOVED_WAKE },
    ]);
    expect(REMOVED_WAKE).not.toContain(GUEST);

    // The transcript: the wake as the agent was handed it, what it read and did that names
    // them, and the long text that names them past its beginning, sealed by the administrator
    // with a reason that names nobody. What the agent said of nobody, a member's word, the
    // board's wake, another source's and what names the longer id stay.
    const aliceId = await idOf(alice);
    const events = await eventsOf();
    expect(events.map((event) => [event.n, event.kind, event.sealed?.reason ?? null])).toEqual([
      [1, "wake", REMOVED_REASON],
      [2, "tool_result", REMOVED_REASON],
      [3, "assistant", null],
      [4, "tool_call", REMOVED_REASON],
      [5, "person", null],
      [6, "wake", null],
      [7, "wake", null],
      [8, "assistant", null],
      [9, "tool_result", REMOVED_REASON],
      [10, "tool_result", null],
    ]);
    for (const event of events.filter((one) => one.sealed !== null)) {
      expect(event).toMatchObject({ text: "", data: {}, files: [], whole: null });
      expect(event.sealed?.by?.id).toBe(aliceId);
    }
    expect(events[4]?.text).toBe(`Answer ${GUEST} today.`);
    expect(events[7]?.text).toBe(`${LONGER} is another account.`);
    // The bytes of the long text went from the store with its seal; the other's are kept.
    expect(
      (await raw("select count(*)::int as n, max(size)::int as size from transcript.blobs")).rows,
    ).toEqual([{ n: 1, size: Buffer.byteLength(LONG_OF_NOBODY) }]);
    // Nothing the console holds of those accounts says the id where it was removed from.
    const left = await raw(
      `select count(*)::int as n from agent_signals where source = 'messenger' and key like 'slack:%' and text ~ '${GUEST}([^A-Z0-9]|$)'`,
    );
    expect(left.rows).toEqual([{ n: 0 }]);
  });

  it("finds nothing when asked again, and has each runner let go again", async () => {
    const standing = async () =>
      (await readAs(restListensSchema, bearer(command), agentPath("me", "listens"))).removed ?? [];
    const before = {
      mira: await revisionOf(command),
      told: await toldOf("mira"),
      events: await eventsOf(),
      stands: await standing(),
    };
    expect(await erased(alice)).toEqual(NOTHING);
    // What they wrote since the first time is let go too: by another moment, and once.
    const [again, ...more] = await standing();
    expect(more).toEqual([]);
    expect(again?.digest).toBe(removedDigest("slack", GUEST));
    expect(Date.parse(again?.until ?? "")).toBeGreaterThan(
      Date.parse(before.stands[0]?.until ?? ""),
    );
    expect(await revisionOf(command)).toBe(before.mira + 1);
    expect(await erased(alice, { source: "slack", writer: "U0NOBODY1" })).toEqual(NOTHING);
    expect(await toldOf("mira")).toEqual(before.told);
    expect(await eventsOf()).toEqual(before.events);
  });

  it("is not for an agent account that administers where it would take from its own record", async () => {
    await send(alice, "PATCH", `${REST_ROUTES.people}/${miraId}`, { role: "admin" });
    // Mira administers now. What was written to her stays for whoever supervises her to read.
    const own = await erase(mira, { source: "slack", writer: LONGER });
    expect(own.status).toBe(403);
    expect(await errorOf(own)).toBe("auth.forbidden");
    expect(await wordsOf(command)).toContain(`slack:${LONGER} off`);
    expect((await toldOf("mira")).map((one) => one.text)).toContain(OTHERS);
    // Of another account's record she removes as any administrator does.
    await raise(
      otisCommand,
      "slack:D0DM4:1700000003.000300",
      wakeTextOf([{ says: `${VENDOR} wrote` }]),
    );
    expect(await erased(mira, { source: "slack", writer: VENDOR })).toEqual({
      words: 1,
      counts: 1,
      signals: 1,
      events: 0,
      monthsAway: [],
      textsLeft: [],
      more: false,
    });
    expect((await get(alice, agentPath("otis", "signals"))).status).toBe(200);
    expect((await toldOf("otis")).map((one) => one.text)).toEqual([REMOVED_WAKE, REMOVED_WAKE]);
    // Whoever was removed first stands removed beside the second, for a runner that was off.
    expect(new Set(await removedOf(otisCommand))).toEqual(
      new Set([
        removedDigest("slack", GUEST),
        removedDigest("slack", "U0NOBODY1"),
        removedDigest("slack", VENDOR),
      ]),
    );
  });

  it("removes a writer whose id an account once said as a place, that word with the rest", async () => {
    // Said in a place's stead, a writer's own id kept them from ever being removed.
    const writer = "600000000000000044";
    const place = { source: "discord", place: writer };
    await send(bearer(command), "POST", agentPath("me", "listens"), {
      listens: [place, { source: "discord", place: "600000000000000045" }],
    });
    const listened = async () =>
      (await readAs(restListensSchema, bearer(command), agentPath("me", "listens"))).items.map(
        (one) => `${one.source}:${one.place}`,
      );
    expect(await listened()).toEqual(["discord:600000000000000044", "discord:600000000000000045"]);
    // Nor does a wake of another source, whose keys spell places their own way, say one is.
    await raise(command, `slack:${writer}:1700000005.000100`, "Hello.");
    await raise(
      command,
      "discord:600000000000000045:600000000000000046",
      wakeTextOf([{ says: `${writer} wrote` }, { words: "Hello." }]),
    );
    const before = await revisionOf(command);
    expect(await erased(alice, { source: "discord", writer })).toEqual({
      ...NOTHING,
      words: 1,
      signals: 1,
    });
    expect(await listened()).toEqual(["discord:600000000000000045"]);
    // Its runner reads anew where it listens.
    expect(await revisionOf(command)).toBe(before + 1);
    expect((await toldOf("mira")).slice(-2).map((one) => one.text)).toEqual([
      "Hello.",
      REMOVED_WAKE,
    ]);
  });

  it("has a runner let go of whoever was removed for two days, and no longer", async () => {
    const digest = removedDigest("discord", "600000000000000044");
    expect(await removedOf(command)).toContain(digest);
    const until = (moment: string) =>
      raw(
        `update agent_runners set outside_removed = jsonb_build_array(jsonb_build_object('digest', '${digest}', 'until', to_char((${moment}) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) where person_id = '${miraId}'`,
      );
    await until("now() + interval '1 minute'");
    expect(await removedOf(command)).toEqual([digest]);
    await until("now() - interval '1 minute'");
    expect(await removedOf(command)).toBeUndefined();
  });
});
