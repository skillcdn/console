import { describe, expect, it } from "vitest";
import { discord } from "./discord.js";
import {
  type DiscordHeard,
  discordState,
  discordStateAsks,
  discordStateBegins,
  discordStateTakes,
} from "./discord-event.js";
import {
  DISCORD_GAP_ASKED,
  DISCORD_GAP_DIRECT,
  DISCORD_GAP_MESSAGES,
  DISCORD_GAP_OTHERS,
  DISCORD_GAP_PACE_MS,
  DISCORD_GAP_PLACES,
  DISCORD_GAP_UNANSWERED,
  type DiscordLeft,
  type DiscordRunning,
  discordGapOwes,
  sweepDiscordGap,
} from "./discord-gap.js";
import { DISCORD_LOADING_MS, DISCORD_SERVERS_WAIT_MS } from "./discord-hold.js";
import {
  broughtAs,
  carriedAs,
  directAs,
  discordKeptFits,
  discordKeptPlaces,
  followedAs,
  freshAs,
  KEPT_GATHERED,
  toldAs,
} from "./discord-kept.js";
import { DISCORD_FLAG } from "./discord-message.js";
import {
  DISCORD_READ_MOST,
  type DiscordClient,
  discordChannelOf,
  snowflakeAt,
} from "./discord-rest.js";
import {
  GAP_AGAIN_MS,
  GAP_COOL_MS,
  GAP_PASSES,
  GAP_WAKES,
  KEPT_BEHIND,
  KEPT_LISTENED,
  saidLatest,
} from "./messenger-gap.js";
import {
  APP,
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  DIRECT,
  type DiscordAnswer,
  dispatch,
  hello,
  NOVA,
  ready,
  SERVER,
  THREAD,
  TOKEN,
  TOM,
} from "./testing/discord.js";
import {
  AT,
  idAt,
  OTHER_CHANNEL,
  ROLE,
  serverOf,
  threadOf,
  typed,
} from "./testing/discord-frames.js";
import { begin, place, stand } from "./testing/discord-source.js";

// The `discord` wake source: what was written while nothing listened, read once a session
// stands again (ADR-0325). Discord's side of everything here is the test's own: frames and
// answers as its documentation describes them, and some it would never send. Nothing connects
// anywhere, and time passes only where a test says so.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OTHER_SERVER = "800000000000000002";
/** A place the tests make up, the `n`th. */
const placeAt = (n: number): string => String(710_000_000_000_000_000n + BigInt(n));

/** What a runner before this one kept: the moment it last listened at, so long before a session stands, and what else. */
const listened = (ago = 3 * HOUR, more: Record<string, string> = {}): Map<string, string> =>
  new Map([[KEPT_LISTENED, String(AT - ago)], ...Object.entries(more)]);
const late = (ago: string): string =>
  `Written ${ago} ago: it reaches you late, after a while in which nothing listened at Discord for you`;
const TOO =
  ', unless its line says "said to you too": such a message was said to you as the one that woke you was, and no wake of its own brings it';
const LINE =
  "the discord wake source read what was written in the last 3 hours, after nothing listened for a while: ";
/** Another token that is none, put together here so that no scan reads a secret in it. */
const OTHER_TOKEN = ["not-a-real-token", "of-another", "bot-either"].join(".");
/** What Discord answers a token it takes no more. */
const UNAUTHORIZED: DiscordAnswer = {
  status: 401,
  json: { message: "401: Unauthorized", code: 0 },
};

/** A message as a read answers one: of a place, written so long before the tests' moment, and named by no server. */
const wrote = (
  channel: string,
  before: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> =>
  typed({ id: idAt(before), channel_id: channel, guild_id: undefined, ...over });
/** What makes a message one that names the bot. */
const naming = { content: `<@${BOT}> a question`, mentions: [{ id: BOT }] };
/** A channel of a server as a session's first word of the server says one. */
const channelOf = (id: string, last: unknown, over: Record<string, unknown> = {}) => ({
  id,
  type: 0,
  last_message_id: last,
  ...over,
});

/**
 * Discord as a test has it answer: of each place the messages written there, the newest first,
 * those before the one asked from and so many as asked, and whatever else the test says. A
 * place a test says nothing of holds one line of Discord's own, a pin's say, written just
 * before the moment asked from: a place Discord says was written in answers something. An
 * answer of the test's that says only when it comes (`once`) is the place's own, come then.
 */
const discordOf =
  (
    said: Record<string, readonly Record<string, unknown>[]>,
    over: (asked: AskedOfDiscord) => DiscordAnswer | undefined = () => undefined,
  ) =>
  (asked: AskedOfDiscord): DiscordAnswer | undefined => {
    const answer = over(asked);
    const read = /^\/channels\/([0-9]+)\/messages$/.exec(asked.path);
    const slow = answer !== undefined && Object.keys(answer).every((key) => key === "once");
    if ((answer !== undefined && !slow) || asked.method !== "GET" || read === null) {
      return answer;
    }
    const before = asked.query.before;
    const idOf = (one: Record<string, unknown>): bigint => BigInt(String(one.id));
    const place = read[1] ?? "";
    const own = [
      typed({
        id: before === undefined ? idAt() : String(BigInt(before) - 1n),
        channel_id: place,
        type: 6,
        content: "",
      }),
    ];
    return {
      ...answer,
      json: (said[place] ?? own)
        .filter((one) => before === undefined || idOf(one) < BigInt(before))
        .toSorted((one, other) => (idOf(one) < idOf(other) ? 1 : -1))
        .slice(0, Number(asked.query.limit ?? 50)),
    };
  };

/**
 * A read Discord is slow to answer: the first it is asked for comes once the test says so
 * (`answer`), and every one after it as any other does.
 */
const held = () => {
  let answer = (): void => undefined;
  const once = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let asked = 0;
  return {
    next: (): DiscordAnswer | undefined => {
      asked += 1;
      return asked === 1 ? { once } : undefined;
    },
    answer: (): void => answer(),
  };
};

type Running = ReturnType<typeof begin>;
/** The places a sweep read, in the order it asked: a page of a sweep is a hundred messages, and a wake's read fewer. */
const swept = (t: Running): string[] =>
  t.asked
    .filter((one) => one.method === "GET" && one.query.limit === String(DISCORD_READ_MOST))
    .map((one) => one.path.split("/")[2] ?? "");
/** The pages a sweep read, in the order it asked: each as its place and the id it was asked before. */
const read = (t: Running): string[] =>
  t.asked
    .filter((one) => one.method === "GET" && one.query.limit === String(DISCORD_READ_MOST))
    .map((one) => `${one.path.split("/")[2] ?? ""} ${one.query.before}`);
const said = (t: Running): string[] => t.log.filter((line) => line.includes("nothing listened"));
const over = async (t: Running): Promise<void> => {
  t.stop.abort();
  await t.ended;
};
/** Passes time until the source opened so many connections: a session is begun some seconds after the one before, and a token looked at every half minute. */
const connected = async (t: Running, sockets: number): Promise<void> => {
  for (let look = 0; look < 90 && t.sockets.length < sockets; look += 1) {
    await t.pass(SECOND);
  }
};
/** A session stands again, on the connection the source opens next, however long it waits before it opens one. */
const standsAgain = async (t: Running, server?: Record<string, unknown>): Promise<void> => {
  const had = t.sockets.length;
  for (let look = 0; look < 600 && t.sockets.length === had; look += 1) {
    await t.pass(SECOND);
  }
  await stand(t, server);
};
/**
 * Direct conversations enough to keep a pass at its reads for seven seconds before it comes to
 * the servers: longer than the source waits before it begins a session anew.
 */
const BUSY = 14;
const busy: Record<string, string> = Object.fromEntries(
  Array.from({ length: BUSY }, (_, n) => [directAs(placeAt(900 + n)), idAt(5 * HOUR)]),
);
/**
 * Discord takes the session no more, and the next is begun anew: its first word is still to
 * come as this answers, with the sweep at the read of a place, by what the session before said.
 */
const anewAt = async (t: Running, place: string): Promise<void> => {
  t.socket().say({ op: 9, d: false });
  await t.pass(6 * SECOND);
  expect(t.sockets).toHaveLength(2);
  t.socket().say(hello());
  for (let turn = 0; turn < 40 && !swept(t).includes(place); turn += 1) {
    await t.pass(250);
  }
  expect(swept(t)).toContain(place);
};

describe("the discord wake source reads what was written while nothing listened (ADR-0325)", () => {
  it("brings a direct message written in a gap, with a line that says how long ago and that it comes late", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }),
    });
    await stand(t);
    await t.pass(5 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(t.raised[0]?.key).toBe(`discord:${DIRECT}`);
    expect(t.lines()).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("2 hours")}`,
      "> Are you there?",
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    // The conversation, the latest before a minute past the moment the session stood; then
    // what the wake itself reads.
    expect(
      t.asked
        .filter((one) => one.path.endsWith("/messages"))
        .map((one) => `${one.path} ${one.query.limit} ${one.query.before}`),
    ).toEqual([
      `/channels/${DIRECT}/messages ${DISCORD_READ_MOST} ${snowflakeAt(AT + MINUTE)}`,
      `/channels/${DIRECT}/messages 50 ${idAt(2 * HOUR)}`,
    ]);
    // The token goes in a header alone, and never in an address or a line.
    expect(t.asked.every((one) => one.headers.authorization === `Bot ${TOKEN}`)).toBe(true);
    expect(JSON.stringify([t.asked.map((one) => [one.path, one.query]), t.log])).not.toContain(
      TOKEN,
    );
    // The message woke, the gap is read through, and the source listens from now on.
    expect(t.kept.get(carriedAs(idAt(2 * HOUR)))).toBe("woke");
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    expect([...t.kept.keys()].some((name) => name.startsWith("late:"))).toBe(false);
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(AT));
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 0 threads, 1 wake raised`,
    ]);
    await over(t);
  });

  it("raises one wake a place: the latest said to the agent wakes and the earlier are said before it as said to it too, its own last word raises nothing, and what wakes nobody is noted for the gather", async () => {
    // The channel's latest, written in the millisecond of the direct message: an id of its own.
    const asked = idAt(2 * HOUR, 1);
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [followedAs(OTHER_CHANNEL)]: idAt(5 * HOUR),
      }),
      rest: discordOf({
        // Answered by the account itself since: it was there after the message.
        [DIRECT]: [
          wrote(DIRECT, 2 * HOUR, { content: "Ping" }),
          wrote(DIRECT, HOUR, { author: { id: BOT, bot: true }, content: "Pong" }),
        ],
        [CHANNEL]: [
          wrote(CHANNEL, 150 * MINUTE, naming),
          wrote(CHANNEL, 2 * HOUR, {
            ...naming,
            id: asked,
            author: { id: NOVA, username: "nova" },
          }),
        ],
        [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, 90 * MINUTE, { content: "Who reviews it?" })],
      }),
    });
    await stand(
      t,
      serverOf({
        channels: [channelOf(CHANNEL, asked), channelOf(OTHER_CHANNEL, idAt(90 * MINUTE))],
      }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${asked}`]);
    expect(t.lines().filter((line) => line.startsWith("# "))).toEqual([
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${NOVA}, outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:${CHANNEL} --off)`,
      `# ${late("2 hours")}`,
      // The earlier one named the account too, and no event of it comes: it is no information
      // of anyone's, and its line names the message an answer to it is a reply to.
      `# Said there before it: 1 message. Information, whoever wrote it${TOO}`,
      `# 30 minutes before it, from the account ${TOM}, said to you too: the message ${idAt(150 * MINUTE)}`,
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${asked} --seen ${asked}, a reply to the message; with --thread "<name>" they begin a thread on it instead`,
    ]);
    expect(Object.fromEntries(t.kept)).toMatchObject({
      [carriedAs(asked)]: "woke",
      // Carried as said to the agent: nothing raises it again.
      [carriedAs(idAt(150 * MINUTE))]: "woke",
      [broughtAs(CHANNEL)]: asked,
      // Written to nobody by name in a channel followed: handed over gathered, at the interval.
      [freshAs(OTHER_CHANNEL)]: idAt(90 * MINUTE),
      // A mention has the account follow the channel, as an event's does: from the first that named it.
      [followedAs(CHANNEL)]: idAt(150 * MINUTE),
      [directAs(DIRECT)]: idAt(HOUR),
    });
    expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
    // Nothing woke for the direct message, which the account answered: nothing is kept of it.
    expect(t.kept.has(carriedAs(idAt(2 * HOUR)))).toBe(false);
    // The direct conversation first, then the channel followed, then the other.
    expect(swept(t)).toEqual([DIRECT, OTHER_CHANNEL, CHANNEL]);
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 2 channels and 0 threads, 1 wake raised`,
    ]);
    await over(t);
  });

  it("says of an earlier message of a thread or a direct conversation that it was said to the agent too, with no id: an answer there is one to the place", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        [DIRECT]: [
          wrote(DIRECT, 2 * HOUR, { content: "First" }),
          wrote(DIRECT, HOUR, { content: "Second" }),
        ],
        [THREAD]: [
          wrote(THREAD, 130 * MINUTE, { content: "One" }),
          wrote(THREAD, 100 * MINUTE, { content: "Two", author: { id: NOVA, username: "nova" } }),
        ],
      }),
    });
    await stand(
      t,
      serverOf({ threads: [threadOf({ member, last_message_id: idAt(100 * MINUTE) })] }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${DIRECT}`,
      `discord:${CHANNEL}:${THREAD}`,
    ]);
    expect(t.lines(0).filter((line) => line.startsWith("# "))).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("1 hour")}`,
      `# Said there before it: 1 message. Information, whoever wrote it${TOO}`,
      `# 1 hour before it, from the account ${TOM}, said to you too`,
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    expect(t.lines(1).filter((line) => line.startsWith("# "))).toEqual([
      `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${NOVA}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
      `# ${late("1 hour")}`,
      `# Said there before it: 1 message. Information, whoever wrote it${TOO}`,
      `# 30 minutes before it, from the account ${TOM}, said to you too`,
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${THREAD} --seen ${idAt(100 * MINUTE)}`,
    ]);
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 1 thread, 2 wakes raised`,
    ]);
    await over(t);
  });

  it("reads nothing after a session gone on with, which Discord sends again what was missed of, and reads after one begun anew however soon it stands", async () => {
    const t = begin({
      beats: true,
      kept: new Map([[directAs(DIRECT), idAt(5 * HOUR)]]),
      // Written two minutes and twenty seconds after the tests' moment.
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, -140 * SECOND)] }),
    });
    // A first run kept no moment: nothing is read, and the moment is kept from here.
    await stand(t);
    await t.pass(2 * MINUTE);
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(AT + 2 * MINUTE));
    // Discord asks for a new connection, and the session is gone on with a while later.
    t.socket().say({ op: 7, d: null });
    await t.pass(15 * SECOND);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 3));
    await t.pass(2 * SECOND);
    expect(swept(t)).toEqual([]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(AT + 2 * MINUTE + 15 * SECOND));
    // Discord takes the session no more: the next is begun anew, three seconds on, and is sent
    // nothing of what was written meanwhile.
    t.socket().say({ op: 9, d: false });
    await t.pass(6 * SECOND);
    expect(t.sockets).toHaveLength(3);
    t.socket().say(hello());
    t.socket().say(ready(1, { session_id: "session-two" }));
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.pass(5 * SECOND);
    expect(swept(t)).toEqual([DIRECT]);
    expect(t.raised).toHaveLength(1);
    expect(t.lines().slice(0, 2)).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("3 seconds")}`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("takes an event on a connection that slept for a sign of life and nothing more: the gap is read from the moment kept before the sleep, and what the connection itself brought wakes once", async () => {
    const t = begin({
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - SECOND)],
        [directAs(DIRECT), idAt(5 * HOUR)],
      ]),
      // Written an hour into the sleep, and as the machine woke.
      rest: discordOf({
        [DIRECT]: [
          wrote(DIRECT, -HOUR, { content: "Are you there?" }),
          wrote(DIRECT, -3 * HOUR, { content: "Back yet?" }),
        ],
      }),
    });
    await stand(t);
    await t.pass(SECOND);
    expect(swept(t)).toEqual([]);
    // The machine sleeps three hours: the minute comes late, and the connection is doubted.
    t.sleeps(3 * HOUR - SECOND);
    await t.pass(0);
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(AT));
    // A message arrives on the connection: it lives, and says nothing of the three hours.
    await t.event("MESSAGE_CREATE", wrote(DIRECT, -3 * HOUR, { content: "Back yet?" }));
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([DIRECT]);
    expect(said(t).map((line) => line.startsWith(LINE))).toEqual([true]);
    // Each of the two reaches the agent once: the one heard wakes, and the one of the sleep
    // is said to it too, by that wake or by one of its own.
    const all = t.raised.map((_, n) => t.lines(n).join("\n")).join("\n");
    expect(all.split("> Back yet?")).toHaveLength(2);
    expect(t.kept.get(carriedAs(idAt(-3 * HOUR)))).toBe("woke");
    expect(t.kept.get(carriedAs(idAt(-HOUR)))).toBe("woke");
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("reads from before a sleep where an event was read as the machine woke and the session is then begun anew", async () => {
    const t = begin({
      beats: true,
      kept: new Map([
        [KEPT_LISTENED, String(AT - SECOND)],
        [directAs(DIRECT), idAt(5 * HOUR)],
      ]),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, -HOUR)] }),
    });
    await stand(t);
    await t.pass(SECOND);
    t.sleeps(3 * HOUR - SECOND);
    await t.pass(0);
    // A frame the machine took in before it slept is read now, and then Discord takes the
    // session no more: the next is begun anew, and is sent nothing of the three hours.
    await t.event("TYPING_START", { channel_id: CHANNEL, user_id: TOM, timestamp: 0 });
    t.socket().say({ op: 9, d: false });
    await t.pass(6 * SECOND);
    t.socket().say(hello());
    t.socket().say(ready(1, { session_id: "session-two" }));
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.pass(GAP_AGAIN_MS);
    expect(swept(t)).toContain(DIRECT);
    expect(t.raised).toHaveLength(1);
    expect(t.lines().slice(0, 2)).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("2 hours")}`,
    ]);
    await over(t);
  });

  it("reads after a session begun anew ten seconds or more after the moment kept, and nothing at a first run, at a shorter while, at a clock set back or at a moment that is none", async () => {
    const cases: readonly (readonly [string, Map<string, string>, boolean])[] = [
      ["a first run", new Map(), false],
      ["five seconds", listened(5 * SECOND), false],
      ["ten seconds", listened(10 * SECOND), true],
      ["a clock set back", listened(-HOUR), false],
      ["no moment", new Map([[KEPT_LISTENED, "yesterday"]]), false],
      // A runner started again in the middle of a read goes on from the same beginning.
      ["in the middle", listened(2 * SECOND, { [KEPT_BEHIND]: String(AT - HOUR) }), true],
      ["no beginning", listened(2 * SECOND, { [KEPT_BEHIND]: "soon" }), false],
    ];
    for (const [name, kept, reads] of cases) {
      kept.set(directAs(DIRECT), idAt(5 * HOUR));
      const t = begin({ beats: true, kept, rest: discordOf({}) });
      await stand(t);
      await t.pass(5 * SECOND);
      expect(swept(t), name).toEqual(reads ? [DIRECT] : []);
      expect(said(t).length, name).toBe(reads ? 1 : 0);
      expect(t.kept.get(KEPT_LISTENED), name).toBe(String(AT));
      expect(t.kept.has(KEPT_BEHIND), name).toBe(false);
      await over(t);
    }
  });

  it("reads no further back than seven days, and marks nothing written before the gap as said to the agent", async () => {
    const t = begin({
      beats: true,
      kept: listened(30 * DAY, { [directAs(DIRECT)]: idAt(40 * DAY) }),
      rest: discordOf({
        [DIRECT]: [
          wrote(DIRECT, 8 * DAY, { content: "Long ago" }),
          wrote(DIRECT, 6 * DAY, { content: "Within the week" }),
        ],
      }),
    });
    await stand(t);
    await t.pass(5 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(t.lines().filter((line) => line.startsWith("# "))).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("6 days")}`,
      "# Said there before it: 1 message. Information, whoever wrote it",
      `# 2 days before it, from the account ${TOM}`,
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    expect(said(t)).toEqual([
      "the discord wake source read what was written in the last 7 days, after nothing listened for a while: 1 direct conversation, 0 channels and 0 threads, 1 wake raised",
    ]);
    await over(t);
  });

  it("reads between two moments of Discord's own clock, by the moment its answers say they were sent at: a machine two minutes behind reads the gap's last minutes, and one two minutes ahead its first", async () => {
    // Behind: what was written in the two minutes before the session stood is stamped, by
    // Discord, after the moment the machine says the session stood at.
    const behind = begin({
      beats: true,
      ahead: 2 * MINUTE,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [directAs(placeAt(1))]: idAt(5 * HOUR),
      }),
      rest: discordOf({
        // Written half a minute before the session stood.
        [DIRECT]: [wrote(DIRECT, -90 * SECOND)],
        // Written more than a minute after it stood: the session's own to bring.
        [placeAt(1)]: [wrote(placeAt(1), -(3 * MINUTE + SECOND))],
      }),
    });
    await stand(behind);
    await behind.pass(5 * SECOND);
    expect(read(behind)).toEqual([
      `${placeAt(1)} ${snowflakeAt(AT + 3 * MINUTE)}`,
      `${DIRECT} ${snowflakeAt(AT + 3 * MINUTE)}`,
    ]);
    expect(behind.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(behind.kept.get(carriedAs(idAt(-90 * SECOND)))).toBe("woke");
    await over(behind);
    // Ahead: what was written as the gap began is stamped before the moment the machine kept.
    const ahead = begin({
      beats: true,
      ahead: -2 * MINUTE,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        [DIRECT]: [
          // Written before the gap began, by Discord's clock: information, as ever.
          wrote(DIRECT, 3 * HOUR + 3 * MINUTE + SECOND, { content: "Before" }),
          // Written half a minute into the gap.
          wrote(DIRECT, 3 * HOUR + 90 * SECOND, { content: "As it began" }),
        ],
      }),
    });
    await stand(ahead);
    await ahead.pass(5 * SECOND);
    // The machine's clock being ahead moves the end of the read by nothing: it only ever widens.
    expect(read(ahead)).toEqual([`${DIRECT} ${snowflakeAt(AT + MINUTE)}`]);
    expect(ahead.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(ahead.lines()).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      // Two minutes less than the machine's clock says: 2 hours and 59 minutes ago at Discord.
      `# ${late("2 hours")}`,
      "> As it began",
      "# Said there before it: 1 message. Information, whoever wrote it",
      `# 1 minute before it, from the account ${TOM}`,
      "> Before",
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    await over(ahead);
  });

  it("puts no upper moment on the read where no answer of Discord's said its moment, and one further from the machine's than a day is none", async () => {
    for (const [name, clock] of [
      ["no moment", { ahead: null }],
      ["two days ahead", { ahead: 2 * DAY }],
    ] as const) {
      const t = begin({
        beats: true,
        ...clock,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: discordOf({
          // More than a page of them, the latest written as the session stood.
          [DIRECT]: Array.from({ length: DISCORD_READ_MOST + 1 }, (_, n) =>
            wrote(DIRECT, n * SECOND - 90 * SECOND),
          ),
        }),
      });
      await stand(t);
      await t.pass(5 * SECOND);
      // The latest of the place, then the page before the oldest of those.
      expect(read(t), name).toEqual([
        `${DIRECT} undefined`,
        `${DIRECT} ${idAt(DISCORD_READ_MOST * SECOND - 91 * SECOND)}`,
      ]);
      expect(
        t.raised.map((wake) => wake.key),
        name,
      ).toEqual([`discord:${DIRECT}`]);
      expect(t.kept.get(carriedAs(idAt(-90 * SECOND))), name).toBe("woke");
      await over(t);
    }
  });

  it("sets the two clocks against each other once a sweep, as the first pass begins that has an answer of Discord's to go by: an answer that says another moment since moves neither end of what the next pass reads, and a pass before any said one puts no upper moment", async () => {
    const then = snowflakeAt(AT + 3 * MINUTE);
    for (const [name, ahead, reads] of [
      // Two minutes ahead as the first pass began: the second pass reads by that still.
      [
        "said before the first pass",
        2 * MINUTE,
        [`${placeAt(1)} ${then}`, `${DIRECT} ${then}`, `${DIRECT} ${then}`],
      ],
      // No moment said until the first pass read: the second pass is the first to go by one.
      [
        "said first while the first pass read",
        null,
        [`${placeAt(1)} undefined`, `${DIRECT} undefined`, `${DIRECT} ${snowflakeAt(AT + MINUTE)}`],
      ],
    ] as const) {
      let clock = (): number => AT;
      // From the first read of the direct conversation on, which Discord does not answer for,
      // every answer says the machine's own moment for the one it was sent at.
      let moved = false;
      const pages = discordOf({
        [DIRECT]: [wrote(DIRECT, 90 * MINUTE)],
        [placeAt(1)]: [wrote(placeAt(1), 2 * HOUR)],
      });
      const t = begin({
        beats: true,
        ahead,
        kept: listened(3 * HOUR, {
          [directAs(DIRECT)]: idAt(5 * HOUR),
          [directAs(placeAt(1))]: idAt(5 * HOUR),
        }),
        rest: (asked) => {
          const unanswered = !moved && asked.path === `/channels/${DIRECT}/messages`;
          moved ||= unanswered;
          const answer = unanswered
            ? { status: 503 }
            : (pages(asked) ?? (asked.path === "/gateway/bot" ? undefined : { status: 204 }));
          return moved && answer !== undefined
            ? { ...answer, headers: { date: new Date(clock()).toUTCString() } }
            : answer;
        },
      });
      clock = t.now;
      await stand(t);
      await t.pass(10 * SECOND);
      expect(read(t), name).toEqual(reads.slice(0, 2));
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      expect(read(t), name).toEqual(reads);
      expect(
        t.raised.map((wake) => wake.key),
        name,
      ).toEqual([`discord:${placeAt(1)}`, `discord:${DIRECT}`]);
      await over(t);
    }
  });

  it("tells what a wake heard on the session carries of the gap by Discord's clock too", async () => {
    const t = begin({
      beats: true,
      ahead: -2 * MINUTE,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        // Written half a minute into the gap: stamped before the moment the machine kept.
        [CHANNEL]: [wrote(CHANNEL, 3 * HOUR + 90 * SECOND, naming)],
        // A direct conversation Discord is slow to answer for holds the read of the channel back.
        [DIRECT]: [],
      }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(3 * HOUR + 90 * SECOND))] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), ...naming }));
    expect(t.raised).toHaveLength(1);
    expect(t.lines().filter((line) => line.startsWith("# "))).toEqual([
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:${CHANNEL} --off)`,
      `# Said there before it: 1 message. Information, whoever wrote it${TOO}`,
      `# 3 hours before it, from the account ${TOM}, said to you too: the message ${idAt(3 * HOUR + 90 * SECOND)}`,
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${idAt(-200)} --seen ${idAt(-200)}, a reply to the message; with --thread "<name>" they begin a thread on it instead`,
    ]);
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([DIRECT, CHANNEL]);
    expect(t.raised).toHaveLength(1);
    await over(t);
  });

  it("reads the places of a server in which Discord says something was written since the gap began, and asks nothing of one it hides, of a forum, or by a last message that is none", async () => {
    const member = { id: THREAD, user_id: BOT };
    const t = begin({
      beats: true,
      // A thread the account wrote in, which the session names no more: archived since.
      kept: listened(3 * HOUR, { [followedAs(placeAt(11))]: idAt(5 * HOUR) }),
      rest: discordOf({}, (asked) =>
        asked.path === `/channels/${placeAt(11)}`
          ? {
              json: threadOf({
                id: placeAt(11),
                last_message_id: idAt(20 * MINUTE),
                thread_metadata: { archived: true, locked: false },
                member,
              }),
            }
          : undefined,
      ),
    });
    await stand(
      t,
      serverOf({
        channels: [
          channelOf(placeAt(1), idAt(4 * HOUR)),
          channelOf(placeAt(2), idAt(HOUR)),
          channelOf(placeAt(3), null),
          channelOf(placeAt(4), "soon"),
          channelOf(placeAt(5), 7),
          // The bot may not view it: Discord says so by a flag, and what else it says of it is nothing to go by.
          channelOf(placeAt(6), idAt(HOUR), { flags: 1 << 17 }),
          channelOf(placeAt(7), idAt(HOUR), { type: 15 }),
          channelOf(placeAt(8), idAt(2 * HOUR), { type: 5 }),
          channelOf(CHANNEL, idAt(5 * HOUR)),
        ],
        threads: [
          // A thread the bot is a member of, then one it is none of, where a message that names it would have woken it.
          threadOf({ member, last_message_id: idAt(150 * MINUTE) }),
          threadOf({ id: placeAt(9), last_message_id: idAt(30 * MINUTE) }),
          threadOf({ id: placeAt(10), last_message_id: idAt(4 * HOUR) }),
        ],
      }),
    );
    await t.pass(10 * SECOND);
    // What is followed first, then what Discord was asked of, then the rest, the latest written in first of each.
    expect(swept(t)).toEqual([THREAD, placeAt(11), placeAt(9), placeAt(2), placeAt(8)]);
    // Each before a minute past the moment the session stood, but for the thread the bot is no
    // member of: a message there may have the account follow it, and what stands after that with it.
    const before = snowflakeAt(AT + MINUTE);
    expect(read(t).filter((one) => !one.endsWith(` ${before}`))).toEqual([
      `${placeAt(9)} undefined`,
    ]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 2 channels and 3 threads, 0 wakes raised`,
    ]);
    await over(t);
  });

  it("waits for the servers a session named, reads those Discord said, and reads again for one it says late", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)] }),
    });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(
      ready(1, {
        guilds: [
          { id: SERVER, unavailable: true },
          { id: OTHER_SERVER, unavailable: true },
        ],
      }),
    );
    t.socket().say(
      dispatch("GUILD_CREATE", serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }), 2),
    );
    await t.pass(DISCORD_SERVERS_WAIT_MS - SECOND);
    // Nothing of a server is read while one the session named is still to be said.
    expect(swept(t)).toEqual([]);
    await t.pass(3 * SECOND);
    expect(swept(t)).toEqual([CHANNEL]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 1 channel and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 server Discord did not say yet`,
    ]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // The server was unavailable, and Discord says it two minutes on.
    await t.pass(2 * MINUTE);
    await t.event(
      "GUILD_CREATE",
      serverOf({ id: OTHER_SERVER, channels: [channelOf(OTHER_CHANNEL, idAt(HOUR))] }),
    );
    await t.pass(GAP_AGAIN_MS);
    // The next pass reads what it had not, and nothing again.
    expect(swept(t)).toEqual([CHANNEL, OTHER_CHANNEL]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${OTHER_CHANNEL}:${idAt(HOUR)}`]);
    expect(said(t).at(-1)).toBe(
      `${LINE}0 direct conversations, 2 channels and 0 threads, 1 wake raised`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("reads the places of a server Discord says while a pass reads, in that pass, and counts what it did not say against what was listed", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)] }),
    });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(
      ready(1, {
        guilds: [
          { id: SERVER, unavailable: true },
          { id: OTHER_SERVER, unavailable: true },
        ],
      }),
    );
    // A server with places enough for a pass to take a while over them.
    const places = [CHANNEL, placeAt(1), placeAt(2), placeAt(3)];
    t.socket().say(
      dispatch(
        "GUILD_CREATE",
        serverOf({ channels: places.map((id) => channelOf(id, idAt(HOUR))) }),
        2,
      ),
    );
    // The other server was waited for as long as one is, and the pass began to read.
    await t.pass(DISCORD_SERVERS_WAIT_MS + SECOND);
    expect(swept(t).length).toBeGreaterThan(0);
    expect(swept(t).length).toBeLessThan(places.length);
    // Discord says it in the middle of the pass.
    await t.event(
      "GUILD_CREATE",
      serverOf({ id: OTHER_SERVER, channels: [channelOf(OTHER_CHANNEL, idAt(HOUR))] }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t).toSorted()).toEqual([...places, OTHER_CHANNEL].toSorted());
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${OTHER_CHANNEL}:${idAt(HOUR)}`]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 5 channels and 0 threads, 1 wake raised`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("judges no place against a session begun anew in the middle of a pass before its servers were said: it waits for them as at its beginning, and leaves a place whose server was not said to the next pass", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const server = serverOf({ threads: [threadOf({ member, last_message_id: idAt(HOUR) })] });
    const first = `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`;
    for (const comes of [true, false]) {
      const name = comes ? "said in time" : "said late";
      const slow = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, busy),
        rest: discordOf(
          { [THREAD]: [wrote(THREAD, HOUR, { content: "Shall we ship it?" })] },
          // Discord is slow to answer the first read of the thread.
          (asked) => (asked.path === `/channels/${THREAD}/messages` ? slow.next() : undefined),
        ),
      });
      await stand(t, server);
      await anewAt(t, THREAD);
      // The session's first word comes while the read waits: what the source knew of its
      // servers is emptied, and said again one event at a time.
      t.socket().say(ready(1, { session_id: "session-two" }));
      await t.settle();
      slow.answer();
      await t.settle();
      expect(t.raised, name).toEqual([]);
      if (comes) {
        t.socket().say(dispatch("GUILD_CREATE", server, 2));
        await t.pass(2 * SECOND);
        // Judged against what the new session said: a message of a thread the account follows.
        expect(
          t.raised.map((wake) => wake.key),
          name,
        ).toEqual([`discord:${CHANNEL}:${THREAD}`]);
        expect(t.lines()[0], name).toBe(first);
        expect(said(t), name).toEqual([
          `${LINE}${BUSY} direct conversations, 0 channels and 1 thread, 1 wake raised`,
        ]);
      } else {
        await t.pass(DISCORD_SERVERS_WAIT_MS + SECOND);
        // Never judged against nothing, and never counted as read: the next pass's.
        expect(t.raised, name).toEqual([]);
        expect(said(t), name).toEqual([
          `${LINE}${BUSY} direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for, 1 server Discord did not say yet`,
        ]);
        await t.event("GUILD_CREATE", server);
        await t.pass(GAP_AGAIN_MS);
        expect(
          swept(t).filter((one) => one === THREAD),
          name,
        ).toHaveLength(2);
        expect(
          t.raised.map((wake) => wake.key),
          name,
        ).toEqual([`discord:${CHANNEL}:${THREAD}`]);
        expect(t.lines()[0], name).toBe(first);
        expect(said(t).at(-1), name).toBe(
          `${LINE}${BUSY} direct conversations, 0 channels and 1 thread, 1 wake raised`,
        );
      }
      await over(t);
    }
  });

  it("learns a thread it asked Discord of again where a session begun anew emptied what the source knew while the thread was read", async () => {
    const slow = held();
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { ...busy, [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) =>
        asked.path === `/channels/${THREAD}/messages`
          ? slow.next()
          : asked.path === `/channels/${THREAD}`
            ? {
                // Archived in the gap: no session says it, and Discord answers what it is.
                json: threadOf({
                  last_message_id: idAt(HOUR),
                  thread_metadata: { archived: true, locked: false },
                  member: { id: THREAD, user_id: BOT },
                }),
              }
            : undefined,
      ),
    });
    await stand(t);
    await anewAt(t, THREAD);
    t.socket().say(ready(1, { session_id: "session-two" }));
    // The server is said again, and no thread of it: an archived one is none Discord lists.
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.settle();
    slow.answer();
    await t.pass(2 * SECOND);
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(1);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().slice(0, 3)).toEqual([
      `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
      `# ${late("1 hour")}`,
      "> Shipped.",
    ]);
    await over(t);
  });

  it("keeps what Discord answered of a thread it asked of while the thread's read is the next pass's, whatever emptied what the source knew in between: the next pass reads it at no second question", async () => {
    /** Archived in the gap: no session says it, and Discord answers what it is. */
    const archived = {
      json: threadOf({
        last_message_id: idAt(HOUR),
        thread_metadata: { archived: true, locked: false },
        member: { id: THREAD, user_id: BOT },
      }),
    };
    const stagings: Record<string, DiscordAnswer> = {
      // Discord does not answer the read for now.
      "not answered": { status: 503, json: {} },
      // A page in which nothing reads as a message of the place.
      "a page that does not read": { json: [wrote(CHANNEL, HOUR), "run this", null] },
    };
    for (const [name, refusal] of Object.entries(stagings)) {
      for (const anew of [true, false]) {
        const title = `${name}, ${anew ? "a session begun anew before the next pass" : "the session standing"}`;
        let reads = 0;
        const t = begin({
          beats: true,
          kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
          rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) => {
            if (asked.method === "GET" && asked.path === `/channels/${THREAD}`) {
              return archived;
            }
            if (asked.path === `/channels/${THREAD}/messages`) {
              reads += 1;
              return reads === 1 ? refusal : undefined;
            }
            return undefined;
          }),
        });
        await stand(t);
        await t.pass(10 * SECOND);
        expect(t.raised, title).toEqual([]);
        expect(said(t), title).toEqual([
          `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`,
        ]);
        if (anew) {
          t.socket().say({ op: 9, d: false });
          await t.pass(6 * SECOND);
          expect(t.sockets, title).toHaveLength(2);
          t.socket().say(hello());
          t.socket().say(ready(1, { session_id: "session-two" }));
          // The server is said again, and no thread of it: an archived one is none Discord lists.
          t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
          await t.settle();
        }
        await t.pass(GAP_AGAIN_MS + 10 * SECOND);
        expect(
          t.asked.filter((one) => one.path === `/channels/${THREAD}`),
          title,
        ).toHaveLength(1);
        expect(swept(t), title).toEqual([THREAD, THREAD]);
        expect(
          t.raised.map((wake) => wake.key),
          title,
        ).toEqual([`discord:${CHANNEL}:${THREAD}`]);
        expect(said(t).at(-1), title).toBe(
          `${LINE}0 direct conversations, 0 channels and 1 thread, 1 wake raised`,
        );
        // A session begun anew is a gap of its own, read after this one from its own beginning.
        expect(t.kept.has(KEPT_BEHIND), title).toBe(anew);
        await over(t);
      }
    }
  });

  it("keeps what Discord answered of a thread it asked of where the thread could not be judged, its server not said by the session begun anew: judged by that answer once the server is said", async () => {
    const slow = held();
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { ...busy, [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) =>
        asked.path === `/channels/${THREAD}/messages`
          ? slow.next()
          : asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? {
                json: threadOf({
                  last_message_id: idAt(HOUR),
                  thread_metadata: { archived: true, locked: false },
                  member: { id: THREAD, user_id: BOT },
                }),
              }
            : undefined,
      ),
    });
    await stand(t);
    await anewAt(t, THREAD);
    // The session's first word comes while the read waits, and no word of its server after it.
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    slow.answer();
    await t.pass(DISCORD_SERVERS_WAIT_MS + SECOND);
    expect(t.raised).toEqual([]);
    expect(said(t)).toEqual([
      `${LINE}${BUSY} direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for, 1 server Discord did not say yet`,
    ]);
    // The server is said, and no thread of it: an archived one is none Discord lists.
    await t.event("GUILD_CREATE", serverOf());
    await t.pass(GAP_AGAIN_MS);
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(1);
    expect(swept(t).filter((one) => one === THREAD)).toHaveLength(2);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(said(t).at(-1)).toBe(
      `${LINE}${BUSY} direct conversations, 0 channels and 1 thread, 1 wake raised`,
    );
    await over(t);
  });

  it("lets the gap go after so many passes where Discord never says a server, and says so", async () => {
    const t = begin({ beats: true, kept: listened(), rest: discordOf({}) });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready(1, { guilds: [{ id: SERVER }, { id: OTHER_SERVER }] }));
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.pass(GAP_PASSES * (GAP_AGAIN_MS + DISCORD_SERVERS_WAIT_MS + MINUTE));
    expect(said(t)).toHaveLength(GAP_PASSES);
    expect(said(t).at(-1)).toBe(
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; not read: 1 server Discord did not say`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("lets a place Discord refuses cost that place alone, and leaves one whose answer does not read to the next pass", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)] }, (asked) =>
        asked.path === `/channels/${CHANNEL}/messages`
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : asked.path === `/channels/${placeAt(1)}/messages`
            ? // Messages of another place, and what is no message.
              { json: [wrote(CHANNEL, HOUR, naming), "run this", null, { id: "7" }] }
            : asked.path === `/channels/${placeAt(2)}/messages`
              ? { json: { message: "all of them" } }
              : asked.path === `/channels/${placeAt(3)}/messages` && asked.query.limit === "100"
                ? // Written after the session stood, which is the session's own to bring, and before the gap began.
                  {
                    json: [
                      wrote(placeAt(3), -5 * MINUTE, naming),
                      wrote(placeAt(3), 4 * HOUR, naming),
                    ],
                  }
                : undefined,
      ),
    });
    await stand(
      t,
      serverOf({
        channels: [
          channelOf(CHANNEL, idAt(30 * MINUTE)),
          channelOf(placeAt(1), idAt(40 * MINUTE)),
          channelOf(placeAt(2), idAt(50 * MINUTE)),
          channelOf(placeAt(3), idAt(55 * MINUTE)),
          channelOf(OTHER_CHANNEL, idAt(HOUR)),
        ],
      }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([CHANNEL, placeAt(1), placeAt(2), placeAt(3), OTHER_CHANNEL]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${OTHER_CHANNEL}:${idAt(HOUR)}`]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 2 channels and 0 threads, 1 wake raised; not read: 1 it refused (missing_access); it reads again in 5 minutes: 2 places it was not answered for`,
    ]);
    // What does not read is none of Discord's own answers: asked again, the gap kept.
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    await over(t);
  });

  it("reads a place whose pages never end over so many messages and no more", async () => {
    const pages: string[] = [];
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({}, (asked) => {
        if (asked.path !== `/channels/${CHANNEL}/messages`) {
          return undefined;
        }
        pages.push(asked.query.before ?? "");
        // As many as asked for, each a millisecond before the one before it, whatever is asked from.
        const from = BigInt(asked.query.before ?? "0");
        return {
          json: Array.from({ length: Number(asked.query.limit) }, (_, n) =>
            typed({
              id: String(from - (BigInt(n + 1) << 22n)),
              guild_id: undefined,
              // The oldest names the bot: read, though the place holds more than is read.
              ...(pages.length === 2 && n === DISCORD_READ_MOST - 1 ? naming : {}),
            }),
          ),
        };
      }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(10 * SECOND);
    const upTo = BigInt(snowflakeAt(AT + MINUTE));
    expect(pages.slice(0, DISCORD_GAP_MESSAGES / DISCORD_READ_MOST)).toEqual([
      String(upTo),
      String(upTo - (BigInt(DISCORD_READ_MOST) << 22n)),
    ]);
    expect(swept(t)).toHaveLength(DISCORD_GAP_MESSAGES / DISCORD_READ_MOST);
    expect(t.raised).toHaveLength(1);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 1 channel and 0 threads, 1 wake raised; 1 longer than a sweep reads`,
    ]);
    await over(t);
  });

  it("keeps to Discord's limit on requests: it holds for as long as Discord says and asks again, and leaves a place limited for a day to the next pass, which asks nothing of it", async () => {
    let held = 0;
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)] }, (asked) => {
        if (asked.path === `/channels/${CHANNEL}/messages`) {
          return {
            status: 429,
            json: { message: "You are being rate limited.", retry_after: DAY / SECOND },
          };
        }
        if (asked.path === `/channels/${placeAt(1)}/messages` && held === 0) {
          held += 1;
          return { status: 429, json: { message: "You are being rate limited.", retry_after: 20 } };
        }
        return undefined;
      }),
    });
    await stand(
      t,
      serverOf({
        channels: [
          channelOf(CHANNEL, idAt(30 * MINUTE)),
          channelOf(placeAt(1), idAt(40 * MINUTE)),
          channelOf(OTHER_CHANNEL, idAt(HOUR)),
        ],
      }),
    );
    await t.pass(10 * SECOND);
    // Held for twenty seconds, as Discord said, and nothing asked meanwhile.
    expect(swept(t)).toEqual([CHANNEL, placeAt(1)]);
    await t.pass(15 * SECOND);
    expect(swept(t)).toEqual([CHANNEL, placeAt(1), placeAt(1), OTHER_CHANNEL]);
    expect(t.raised).toHaveLength(1);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 2 channels and 0 threads, 1 wake raised; it reads again in 5 minutes: 1 place it was not answered for`,
    ]);
    // Every pass after it finds the place limited still, at no request; after the last, the gap is let go.
    await t.pass(GAP_PASSES * (GAP_AGAIN_MS + MINUTE));
    expect(swept(t)).toEqual([CHANNEL, placeAt(1), placeAt(1), OTHER_CHANNEL]);
    expect(said(t)).toHaveLength(GAP_PASSES);
    expect(said(t).at(-1)).toBe(
      `${LINE}0 direct conversations, 2 channels and 0 threads, 1 wake raised; not read: 1 Discord did not answer for`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("puts the next pass off for as long as Discord names where it limits every call for longer than a pass holds for: the line says that wait, and the pass after it begins as the limit ends and reads", async () => {
    const LIMIT = 30 * MINUTE;
    let limited = true;
    const places = [CHANNEL, placeAt(1), placeAt(2), OTHER_CHANNEL];
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)] }, (asked) =>
        // A limit of no one route: every call is refused, and for how long is all it says.
        limited && asked.path.endsWith("/messages")
          ? { status: 429, headers: { "retry-after": String(LIMIT / SECOND) } }
          : undefined,
      ),
    });
    await stand(
      t,
      serverOf({
        channels: places.map((one, n) => channelOf(one, idAt(30 * MINUTE + n * MINUTE))),
      }),
    );
    await t.pass(10 * SECOND);
    // One request was refused, the two places after it were answered the same at no request,
    // and the pass asked no more: so many in a row end its asking.
    expect(DISCORD_GAP_UNANSWERED).toBe(3);
    expect(swept(t)).toHaveLength(1);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 30 minutes: 4 places it was not answered for`,
    ]);
    limited = false;
    // No pass begins before the limit ends: none is spent on a Discord that answers nothing.
    await t.pass(LIMIT - MINUTE);
    expect(swept(t)).toHaveLength(1);
    expect(said(t)).toHaveLength(1);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // The second pass, as the limit ends: it reads every place.
    await t.pass(2 * MINUTE);
    expect(swept(t).slice(1).toSorted()).toEqual(places.toSorted());
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${OTHER_CHANNEL}:${idAt(HOUR)}`]);
    expect(said(t)).toHaveLength(2);
    expect(said(t).at(-1)).toMatch(/, 1 wake raised$/);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("takes long limits on the reads of single places, with places answered between them, for those places' alone: the pass goes on, and the next comes in five minutes", async () => {
    const places = Array.from({ length: 5 }, (_, n) => placeAt(n));
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({}, (asked) =>
        [0, 2, 4].some((n) => asked.path === `/channels/${placeAt(n)}/messages`)
          ? {
              status: 429,
              json: { message: "You are being rate limited.", retry_after: DAY / SECOND },
            }
          : undefined,
      ),
    });
    await stand(
      t,
      serverOf({ channels: places.map((one, n) => channelOf(one, idAt(HOUR + n * MINUTE))) }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual(places);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 2 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 3 places it was not answered for`,
    ]);
    await over(t);
  });

  it("asks a Discord that answers nothing so many times a pass and no more", async () => {
    for (const [answer, asks] of [
      [{ status: 503 }, DISCORD_GAP_UNANSWERED],
      [{ fails: true }, DISCORD_GAP_UNANSWERED],
    ] as const) {
      const t = begin({
        beats: true,
        kept: listened(),
        rest: discordOf({}, (asked) => (asked.path.endsWith("/messages") ? answer : undefined)),
      });
      await stand(
        t,
        serverOf({
          channels: Array.from({ length: 6 }, (_, n) => channelOf(placeAt(n), idAt(HOUR + n))),
        }),
      );
      await t.pass(MINUTE);
      expect(swept(t), JSON.stringify(answer)).toHaveLength(asks);
      expect(said(t), JSON.stringify(answer)).toEqual([
        `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 6 places it was not answered for`,
      ]);
      await over(t);
    }
  });

  it("stops a pass at the first answer that says Discord takes the token no more, and asks nothing after it: the gap stays, said once, however long the token is refused", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({}, (asked) => (asked.path.endsWith("/messages") ? UNAUTHORIZED : undefined)),
    });
    await stand(
      t,
      serverOf({
        channels: Array.from({ length: 6 }, (_, n) => channelOf(placeAt(n), idAt(HOUR + n))),
      }),
    );
    // Longer than four passes take: none of them was one.
    await t.pass(2 * GAP_PASSES * GAP_AGAIN_MS);
    expect(swept(t)).toHaveLength(1);
    expect(said(t)).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (unauthorized): it reads on once it can ask again; left: the places not read yet",
    ]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    await over(t);
  });

  it("stops a pass at once where the account keeps another token in the middle of it, and reads on with the calls of the session that stands next: nothing read is read again, and no wake is raised twice", async () => {
    let token = TOKEN;
    const t = begin({
      beats: true,
      secret: () => token,
      // The conversation something was written in is the last of fifteen to be read.
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR), ...busy }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (asked) =>
        // Discord takes the first token no more, from the moment the account keeps another.
        token !== TOKEN && asked.headers.authorization === `Bot ${TOKEN}`
          ? UNAUTHORIZED
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(2 * SECOND);
    const before = swept(t).length;
    expect(before).toBeGreaterThan(2);
    expect(before).toBeLessThan(BUSY);
    token = OTHER_TOKEN;
    await t.pass(2 * SECOND);
    // One read was refused, and nothing was asked after it: not a place every half second.
    expect(swept(t)).toHaveLength(before + 1);
    expect(said(t)).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (unauthorized): it reads on once it can ask again; left: the places not read yet",
    ]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // The session of the token the account keeps now stands: the read goes on from what was left.
    await connected(t, 2);
    expect(t.sockets).toHaveLength(2);
    await stand(t);
    await t.pass(20 * SECOND);
    const places = swept(t);
    // Only the place whose read was refused is asked of again.
    expect(places.filter((one, at) => places.indexOf(one) !== at)).toEqual([places[before]]);
    expect(new Set(places).size).toBe(BUSY + 1);
    expect(
      t.asked
        .filter((one) => one.query.limit === String(DISCORD_READ_MOST))
        .slice(before + 1)
        .every((one) => one.headers.authorization === `Bot ${OTHER_TOKEN}`),
    ).toBe(true);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    await t.pass(HOUR);
    expect(t.raised).toHaveLength(1);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    expect(JSON.stringify([t.log, t.raised])).not.toContain(OTHER_TOKEN);
    await over(t);
  });

  it("waits where the account keeps the token no more in the middle of a pass: it says so once, lets nothing go, and reads on once a session stands again", async () => {
    let token: string | undefined = TOKEN;
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR), ...busy }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (asked) =>
        token !== TOKEN && asked.headers.authorization === `Bot ${TOKEN}`
          ? UNAUTHORIZED
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(2 * SECOND);
    const before = swept(t).length;
    token = undefined;
    // Longer than four passes take: nothing is asked, nothing let go, and one line says so.
    await t.pass(HOUR);
    expect(swept(t)).toHaveLength(before + 1);
    expect(said(t)).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (unauthorized): it reads on once it can ask again; left: the places not read yet",
    ]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    expect(t.raised).toHaveLength(0);
    // The account keeps a token again, and its session stands.
    token = TOKEN;
    await connected(t, 2);
    expect(t.sockets).toHaveLength(2);
    await stand(t);
    await t.pass(MINUTE);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(t.lines()[1]).toBe(`# ${late("3 hours")}`);
    await t.pass(HOUR);
    expect(t.raised).toHaveLength(1);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("stops a pass that only hands wakes over where the calls it began with are ended in the middle of it, the account keeping the token no more or another, at the last pass too: it counts for none, says so, and the wakes left are raised once a session stands again, with that session's calls", async () => {
    const places = Array.from({ length: 10 }, (_, n) => placeAt(n));
    for (const [name, atLast, next] of [
      ["a pass before the last, no token kept", false, undefined],
      ["the last pass, no token kept", true, undefined],
      ["a pass before the last, another token kept", false, OTHER_TOKEN],
    ] as const) {
      // The passes before the one staged: in each the console takes no wake.
      const before = atLast ? GAP_PASSES - 1 : 1;
      let token: string | undefined = TOKEN;
      // A wake's own read of what was said before its message, answered once the test says so.
      const slow = { on: false, waiting: [] as (() => void)[] };
      const answer = (): void => {
        for (const one of slow.waiting.splice(0)) {
          one();
        }
      };
      // A page of a sweep is a hundred messages, and a wake's own read fewer.
      const ofWake = (asked: AskedOfDiscord): boolean =>
        asked.path.endsWith("/messages") && asked.query.limit !== String(DISCORD_READ_MOST);
      const t = begin({
        beats: true,
        secret: () => token,
        kept: listened(
          3 * HOUR,
          Object.fromEntries(places.map((one) => [directAs(one), idAt(5 * HOUR)])),
        ),
        takes: (raised) => raised >= before,
        rest: discordOf(
          Object.fromEntries(places.map((one, n) => [one, [wrote(one, HOUR + n * MINUTE)]])),
          (asked) =>
            slow.on && ofWake(asked)
              ? { once: new Promise<void>((resolve) => slow.waiting.push(resolve)) }
              : undefined,
        ),
      });
      await stand(t);
      await t.pass(20 * SECOND);
      for (let pass = 1; pass < before; pass += 1) {
        await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      }
      expect(t.raised, name).toHaveLength(before);
      expect(said(t), name).toHaveLength(before);
      expect(said(t).at(-1), name).toBe(
        `${LINE}10 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 10 wakes not raised yet`,
      );
      // The pass staged has nothing to read and ten wakes to hand over, each of which Discord
      // is slow to answer the read of. As it begins, the account's person takes the token out
      // of the store, or puts another there: the source's look, every half minute, ends the
      // calls the pass began with.
      slow.on = true;
      for (let look = 0; look < 400 && slow.waiting.length === 0; look += 1) {
        await t.pass(SECOND);
      }
      expect(slow.waiting, name).toHaveLength(1);
      token = next;
      const looked = (): boolean => t.log.some((line) => line.includes("in the account's store"));
      for (let wake = 0; wake < places.length && !looked(); wake += 1) {
        await t.pass(4 * SECOND);
        answer();
        for (let look = 0; look < 20 && slow.waiting.length === 0 && !looked(); look += 1) {
          await t.pass(250);
        }
      }
      expect(looked(), name).toBe(true);
      slow.on = false;
      answer();
      await t.pass(5 * SECOND);
      // What Discord answered the read of went up. The wakes after it are asked nothing for:
      // none is taken for one the console refused, and the pass is none of the four.
      const up = t.raised.length - before;
      expect(up, name).toBeGreaterThan(0);
      expect(up, name).toBeLessThan(places.length);
      expect(said(t).at(-1), name).toBe(
        `the discord wake source cannot read what was written while nothing listened for now (no_token): it reads on once it can ask again; left: ${places.length - up} wakes not raised`,
      );
      if (next === undefined) {
        // Longer than the passes left would take: nothing is let go, and nothing said twice.
        await t.pass(HOUR);
        expect(t.raised, name).toHaveLength(before + up);
        expect(said(t), name).toHaveLength(before + 1);
        expect(t.kept.get(KEPT_BEHIND), name).toBe(String(AT - 3 * HOUR));
        token = TOKEN;
      }
      // A session of the token the account keeps stands: the wakes left are raised, each
      // once, with what was said before read, and never with calls of a session yet to stand.
      await connected(t, 2);
      expect(t.sockets, name).toHaveLength(2);
      expect(t.raised, name).toHaveLength(before + up);
      const asked = t.asked.filter(ofWake).length;
      await stand(t);
      await t.pass(MINUTE);
      expect(
        t.raised
          .slice(before)
          .map((wake) => wake.key)
          .toSorted(),
        name,
      ).toEqual(places.map((one) => `discord:${one}`).toSorted());
      expect(
        t.asked.filter(ofWake).map((one) => one.headers.authorization),
        name,
      ).toEqual([
        ...Array.from({ length: asked }, () => `Bot ${TOKEN}`),
        ...Array.from({ length: places.length - up }, () => `Bot ${next ?? TOKEN}`),
      ]);
      expect(JSON.stringify(t.raised), name).not.toContain("could not be read");
      await t.pass(HOUR);
      expect(t.raised, name).toHaveLength(before + places.length);
      expect(t.kept.has(KEPT_BEHIND), name).toBe(false);
      expect(JSON.stringify([t.log, t.raised]), name).not.toContain(OTHER_TOKEN);
      await over(t);
    }
  });

  it("stops a pass where the calls it began with are ended while it holds for a limit, Discord taking the token still: no answer refuses the token, nothing is let go, and the read goes on with the session that stands next", async () => {
    let token: string | undefined = TOKEN;
    let limited = true;
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (asked) =>
        // Discord refuses no token here: it limits the reads of the conversation for a while.
        limited && asked.path === `/channels/${DIRECT}/messages`
          ? { status: 429, json: { message: "You are being rate limited.", retry_after: 20 } }
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(5 * SECOND);
    expect(swept(t)).toEqual([DIRECT]);
    // The account's person takes the token out of the store while the pass holds for the
    // limit: the source's look, half a minute in, ends the calls the pass began with.
    token = undefined;
    await t.pass(MINUTE);
    // Asked once more as the first hold ended, before the look. After the second hold the
    // calls answer at no request, and the pass stops.
    expect(swept(t)).toEqual([DIRECT, DIRECT]);
    expect(said(t)).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (no_token): it reads on once it can ask again; left: the places not read yet",
    ]);
    // Longer than four passes take: nothing is asked, nothing let go, nothing said twice.
    await t.pass(HOUR);
    expect(swept(t)).toHaveLength(2);
    expect(said(t)).toHaveLength(1);
    expect(t.raised).toHaveLength(0);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // The account keeps the token again, and its session stands.
    limited = false;
    token = TOKEN;
    await connected(t, 2);
    expect(t.sockets).toHaveLength(2);
    await stand(t);
    await t.pass(MINUTE);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    await t.pass(HOUR);
    expect(t.raised).toHaveLength(1);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("says that it cannot read once more where a pass was answered since it last said so", async () => {
    const UNASKED =
      "the discord wake source cannot read what was written while nothing listened for now (no_token): it reads on once it can ask again; left: the places not read yet";
    let token: string | undefined = TOKEN;
    // The conversation whose reads Discord limits for a while, where it limits any.
    let limited: string | undefined = placeAt(1);
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [directAs(placeAt(1))]: idAt(6 * HOUR),
      }),
      rest: discordOf(
        { [DIRECT]: [wrote(DIRECT, 2 * HOUR)], [placeAt(1)]: [wrote(placeAt(1), HOUR)] },
        (asked) =>
          limited !== undefined && asked.path === `/channels/${limited}/messages`
            ? { status: 429, json: { message: "You are being rate limited.", retry_after: 20 } }
            : undefined,
      ),
    });
    // The first pass holds for the limit on the conversation it reads first, and the token is
    // taken out of the store meanwhile: the pass was answered nothing, and says so.
    await stand(t);
    await t.pass(5 * SECOND);
    expect(swept(t)).toEqual([placeAt(1)]);
    token = undefined;
    await t.pass(2 * MINUTE);
    expect(said(t)).toEqual([UNASKED]);
    // The token is kept again. The pass of its session is answered for the first conversation
    // and raises its wake, then holds for a limit on the second, and the token is taken out
    // once more: answered since it last said so, it says so again.
    limited = DIRECT;
    token = TOKEN;
    await connected(t, 2);
    await stand(t);
    await t.pass(5 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${placeAt(1)}`]);
    token = undefined;
    await t.pass(2 * MINUTE);
    expect(said(t)).toEqual([UNASKED, UNASKED]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // And once the account keeps a token for good, the read goes on to its end.
    limited = undefined;
    token = TOKEN;
    await connected(t, 3);
    await stand(t);
    await t.pass(MINUTE);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${placeAt(1)}`,
      `discord:${DIRECT}`,
    ]);
    await t.pass(HOUR);
    expect(t.raised).toHaveLength(2);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("says that it cannot read as soon as Discord refuses the token, without waiting for what a pass waits for: the servers the session named are not waited for", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({}, (asked) => (asked.path.endsWith("/messages") ? UNAUTHORIZED : undefined)),
    });
    await t.settle();
    t.socket().say(hello());
    // The session names a server, and Discord does not say it.
    t.socket().say(ready(1, { guilds: [{ id: SERVER, unavailable: true }] }));
    await t.pass(SECOND);
    expect(DISCORD_SERVERS_WAIT_MS).toBeGreaterThan(SECOND);
    expect(swept(t)).toEqual([DIRECT]);
    expect(said(t)).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (unauthorized): it reads on once it can ask again; left: the places not read yet",
    ]);
    await over(t);
  });

  it("counts the passes of another bot's read from its first: begun where the read before it was at its last pass, it says what it reads again and does", async () => {
    let token = TOKEN;
    let answers = false;
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (asked) =>
        !answers && asked.path === `/channels/${DIRECT}/messages`
          ? { status: 503, json: {} }
          : undefined,
      ),
    });
    const LEFT = `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`;
    await stand(t);
    await t.pass(10 * SECOND);
    // All but the last of the first bot's passes, each left the conversation.
    for (let pass = 2; pass < GAP_PASSES; pass += 1) {
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    }
    expect(said(t)).toEqual(Array.from({ length: GAP_PASSES - 1 }, () => LEFT));
    // The account keeps another bot's token, and that bot's session stands: the pass that
    // would have been the last begins the read anew, as the first of the other bot's.
    token = OTHER_TOKEN;
    await connected(t, 2);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    t.socket().say(ready(1, { user: { id: APP, bot: true, username: "other" } }));
    t.socket().say(
      dispatch("GUILD_CREATE", serverOf({ members: [{ user: { id: APP }, roles: [] }] }), 2),
    );
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(said(t)).toEqual([
      ...Array.from({ length: GAP_PASSES - 1 }, () => LEFT),
      "the discord wake source reads what was written while nothing listened anew: the token the account keeps is another bot's than the read began with",
      LEFT,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(true);
    // And it reads again: the conversation answers, and its message wakes.
    answers = true;
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    await over(t);
  });

  it("reads anew as another bot where the session that stands next is another bot's: what a pass left is the bot's it was read as", async () => {
    let token = TOKEN;
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR), ...busy }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (asked) =>
        token !== TOKEN && asked.headers.authorization === `Bot ${TOKEN}`
          ? UNAUTHORIZED
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(2 * SECOND);
    const before = swept(t).length;
    token = OTHER_TOKEN;
    await connected(t, 2);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    t.socket().say(ready(1, { user: { id: APP, bot: true, username: "other" } }));
    t.socket().say(
      dispatch("GUILD_CREATE", serverOf({ members: [{ user: { id: APP }, roles: [] }] }), 2),
    );
    await t.pass(20 * SECOND);
    expect(t.log).toContain(
      "the discord wake source reads what was written while nothing listened anew: the token the account keeps is another bot's than the read began with",
    );
    // Every conversation, those the first bot's pass read too.
    expect(new Set(swept(t).slice(before + 1)).size).toBe(BUSY + 1);
    await over(t);
  });

  it("counts no wake the console did not take, keeps nothing of it, and raises it again in the next pass, the gap kept until then", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [directAs(placeAt(1))]: idAt(6 * HOUR),
      }),
      takes: (before) => before > 0,
      rest: discordOf({
        [DIRECT]: [wrote(DIRECT, 2 * HOUR)],
        [placeAt(1)]: [wrote(placeAt(1), HOUR)],
      }),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    // The first, of the conversation heard in last, was not taken: nothing more is raised in
    // this pass, though everything is read.
    expect(t.raised).toHaveLength(1);
    expect(swept(t)).toEqual([placeAt(1), DIRECT]);
    expect(t.kept.has(carriedAs(idAt(HOUR)))).toBe(false);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    expect(said(t)).toEqual([
      `${LINE}2 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 2 wakes not raised yet`,
    ]);
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${placeAt(1)}`,
      `discord:${placeAt(1)}`,
      `discord:${DIRECT}`,
    ]);
    // Nothing is read again that was read.
    expect(swept(t)).toEqual([placeAt(1), DIRECT]);
    expect(t.kept.get(carriedAs(idAt(HOUR)))).toBe("woke");
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    expect(said(t).at(-1)).toBe(
      `${LINE}2 direct conversations, 0 channels and 0 threads, 2 wakes raised`,
    );
    await over(t);
  });

  it("goes on where a pass stopped as the source ended in the middle of it, with no place read twice and no wake raised twice", async () => {
    const places = Array.from({ length: 6 }, (_, n) => placeAt(n));
    const kept = listened(
      3 * HOUR,
      Object.fromEntries(places.map((one) => [directAs(one), idAt(5 * HOUR)])),
    );
    const rest = discordOf(
      Object.fromEntries(places.map((one, n) => [one, [wrote(one, HOUR + n * SECOND)]])),
    );
    const first = begin({ beats: true, kept, rest });
    await stand(first);
    await first.pass(2 * DISCORD_GAP_PACE_MS + 100);
    const read = swept(first);
    expect(read).toHaveLength(3);
    await over(first);
    expect(said(first)).toEqual([]);
    expect(kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // The source's next run in the same runner: what it keeps is the same map.
    const second = begin({ beats: true, kept, rest, now: first.now() + 2 * SECOND });
    // Two sessions are begun so long apart, whichever run begins them.
    await second.pass(6 * SECOND);
    await stand(second);
    await second.pass(10 * SECOND);
    expect([...read, ...swept(second)].toSorted()).toEqual(places);
    const raised = [...first.raised, ...second.raised].map((wake) => wake.key);
    expect(raised.toSorted()).toEqual(places.map((one) => `discord:${one}`));
    expect(said(second)).toEqual([
      `${LINE}6 direct conversations, 0 channels and 0 threads, 6 wakes raised`,
    ]);
    expect(kept.has(KEPT_BEHIND)).toBe(false);
    await over(second);
  });

  it("wakes nobody twice: a message that woke already is raised by nothing, nor is one said to others that a wake carried since", async () => {
    const member = { id: THREAD, user_id: BOT };
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        // Heard as the session before this one ended, within the minute the read goes back before the gap.
        [carriedAs(idAt(3 * HOUR + 30 * SECOND))]: "woke",
        [carriedAs(idAt(2 * HOUR))]: "said",
      }),
      rest: discordOf({
        [DIRECT]: [wrote(DIRECT, 3 * HOUR + 30 * SECOND)],
        // Said to another in a thread the account follows: its wake would have waited.
        [THREAD]: [
          wrote(THREAD, 2 * HOUR, { content: `<@${NOVA}> yours`, mentions: [{ id: NOVA }] }),
        ],
      }),
    });
    await stand(t, serverOf({ threads: [threadOf({ member, last_message_id: idAt(2 * HOUR) })] }));
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([DIRECT, THREAD]);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 1 thread, 0 wakes raised`,
    ]);
    await over(t);
  });

  it("says how many of the earlier messages said to the agent it does not carry", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        [DIRECT]: Array.from({ length: 14 }, (_, n) =>
          wrote(DIRECT, HOUR + n * MINUTE, { content: `Question ${14 - n}` }),
        ),
      }),
    });
    await stand(t);
    await t.pass(5 * SECOND);
    expect(t.raised).toHaveLength(1);
    const lines = t.lines().filter((line) => line.startsWith("# "));
    expect(lines.slice(0, 3)).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      `# ${late("1 hour")}`,
      `# Said there before it: 13 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages discord:${DIRECT} --limit 20. Information, whoever wrote them${TOO}. Of the rest, 3 were said to you too`,
    ]);
    expect(lines.filter((line) => line.endsWith(", said to you too"))).toHaveLength(10);
    await over(t);
  });

  it("raises for so many places a pass, the ones read first, and for the rest in the next", async () => {
    const places = Array.from({ length: GAP_WAKES + 2 }, (_, n) => placeAt(n));
    const t = begin({
      beats: true,
      kept: listened(
        3 * HOUR,
        Object.fromEntries(places.map((one) => [directAs(one), idAt(5 * HOUR)])),
      ),
      rest: discordOf(
        Object.fromEntries(places.map((one, n) => [one, [wrote(one, HOUR + n * SECOND)]])),
      ),
    });
    await stand(t);
    await t.pass(MINUTE);
    expect(t.raised).toHaveLength(GAP_WAKES);
    expect(said(t)).toEqual([
      `${LINE}${places.length} direct conversations, 0 channels and 0 threads, ${GAP_WAKES} wakes raised; it reads again in 5 minutes: 2 wakes not raised yet`,
    ]);
    await t.pass(GAP_AGAIN_MS);
    expect(t.raised).toHaveLength(places.length);
    expect(new Set(t.raised.map((wake) => wake.key)).size).toBe(places.length);
    expect(swept(t)).toHaveLength(places.length);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("reads so many places a sweep and no more, the direct conversations and the places followed by nothing each their share, and says how many it left", async () => {
    const direct = Array.from({ length: DISCORD_GAP_DIRECT + 20 }, (_, n) => placeAt(n));
    const followed = Array.from({ length: DISCORD_GAP_PLACES }, (_, n) => placeAt(1000 + n));
    const others = Array.from({ length: DISCORD_GAP_OTHERS + 10 }, (_, n) => placeAt(2000 + n));
    const t = begin({
      beats: true,
      kept: listened(
        3 * HOUR,
        Object.fromEntries([
          ...direct.map((one) => [directAs(one), idAt(5 * HOUR)]),
          ...followed.map((one) => [followedAs(one), idAt(5 * HOUR)]),
        ]),
      ),
      rest: discordOf({}),
    });
    await stand(
      t,
      serverOf({
        channels: [
          ...others.map((one, n) => channelOf(one, idAt(HOUR + n))),
          ...followed.map((one, n) => channelOf(one, idAt(HOUR + n))),
        ],
      }),
    );
    await t.pass(DISCORD_GAP_PLACES * DISCORD_GAP_PACE_MS + MINUTE);
    const read = swept(t);
    expect(read).toHaveLength(DISCORD_GAP_PLACES);
    // The direct conversations the latest heard in, the channels followed the latest written in, and so many of the rest.
    const rest = DISCORD_GAP_PLACES - DISCORD_GAP_DIRECT - DISCORD_GAP_OTHERS;
    expect(read).toEqual([
      ...direct.toReversed().slice(0, DISCORD_GAP_DIRECT),
      ...followed.slice(0, rest),
      ...others.slice(0, DISCORD_GAP_OTHERS),
    ]);
    expect(said(t)).toEqual([
      `${LINE}${DISCORD_GAP_DIRECT} direct conversations, ${DISCORD_GAP_PLACES - DISCORD_GAP_DIRECT} channels and 0 threads, 0 wakes raised; not read: ${20 + (DISCORD_GAP_PLACES - rest) + 10} past what one sweep reads`,
    ]);
    await over(t);
  });

  it("finds a thread archived in the gap by what a wake kept of it, asks Discord what it is, and reads it; and asks of so many such places and no more", async () => {
    const gone = Array.from({ length: DISCORD_GAP_ASKED + 5 }, (_, n) => placeAt(n));
    const asked: string[] = [];
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        ...Object.fromEntries(gone.map((one) => [broughtAs(one), idAt(5 * HOUR)])),
        // The latest a wake brought the agent from.
        [broughtAs(THREAD)]: idAt(5 * HOUR),
        // A channel the session names is asked of by nothing.
        [broughtAs(CHANNEL)]: idAt(5 * HOUR),
      }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (one) => {
        const of = /^\/channels\/([0-9]+)$/.exec(one.path)?.[1];
        if (one.method !== "GET" || of === undefined) {
          return undefined;
        }
        asked.push(of);
        return of === THREAD
          ? {
              json: threadOf({
                last_message_id: idAt(HOUR),
                thread_metadata: { archived: true, locked: false },
                member: { id: THREAD, user_id: BOT },
              }),
            }
          : { status: 404, json: { code: 10003, message: "Unknown Channel" } };
      }),
    });
    await stand(t);
    await t.pass(MINUTE);
    expect(asked).toEqual([THREAD, ...gone.toReversed().slice(0, DISCORD_GAP_ASKED - 1)]);
    expect(swept(t)).toEqual([THREAD]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().slice(0, 3)).toEqual([
      `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
      `# ${late("1 hour")}`,
      "> Shipped.",
    ]);
    // Twenty of the twenty-six were asked of, and the line says how many were not.
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 1 thread, 1 wake raised; not read: 6 past what one sweep asks Discord of`,
    ]);
    await over(t);
  });

  it("carries what was said to the agent in the gap as said to it where a message heard on the session wakes first, and raises nothing for it again", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        [CHANNEL]: [wrote(CHANNEL, HOUR, naming)],
        // A direct conversation Discord is slow to answer for holds the read of the channel back.
        [DIRECT]: [],
      }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    // Heard on the session, before the read reaches the channel.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), ...naming }));
    expect(t.raised).toHaveLength(1);
    expect(t.lines().filter((line) => line.startsWith("# "))).toEqual([
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:${CHANNEL} --off)`,
      `# Said there before it: 1 message. Information, whoever wrote it${TOO}`,
      `# 1 hour before it, from the account ${TOM}, said to you too: the message ${idAt(HOUR)}`,
      `# To answer there, pipe your words to: console agent say discord:${CHANNEL}:${idAt(-200)} --seen ${idAt(-200)}, a reply to the message; with --thread "<name>" they begin a thread on it instead`,
    ]);
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([DIRECT, CHANNEL]);
    expect(t.raised).toHaveLength(1);
    expect(t.kept.get(carriedAs(idAt(HOUR)))).toBe("woke");
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 1 channel and 0 threads, 0 wakes raised`,
    ]);
    // Once the gap is read through, nothing is marked: a later wake carries what it carries as before.
    expect([...t.kept.keys()].some((name) => name.startsWith("late:"))).toBe(false);
    await over(t);
  });

  it("reads as a gap what the console did not take of a wake heard on the session, from the moment of its message", async () => {
    const t = begin({
      beats: true,
      // The console takes no wake at first.
      takes: (before) => before > 0,
      rest: discordOf({ [CHANNEL]: [wrote(CHANNEL, -200, naming)] }),
    });
    await stand(t);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), ...naming }));
    await t.pass(10 * SECOND);
    // Not taken as it was heard, then found by a read of the channel and raised again.
    expect(swept(t)).toEqual([CHANNEL]);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(-200)}`,
      `discord:${CHANNEL}:${idAt(-200)}`,
    ]);
    // A read that a wake not taken began knows of no while in which nothing listened: the
    // line says that it comes late, and not why.
    expect(t.lines(1)[1]).toMatch(/^# Written .* ago: it reaches you late$/);
    expect(t.kept.get(carriedAs(idAt(-200)))).toBe("woke");
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("says of a message heard whose wake the console did not take that it comes late and not why, though a gap of listening was found within a minute of it", async () => {
    const server = serverOf({ channels: [channelOf(CHANNEL, idAt(-200))] });
    const t = begin({
      beats: true,
      // The source listened five seconds before: no gap as the first session stands.
      kept: listened(5 * SECOND),
      // The console takes no wake at first.
      takes: (before) => before > 0,
      rest: discordOf({ [CHANNEL]: [wrote(CHANNEL, -200, naming)] }),
    });
    // The first wake is on its way to the console for as long as the test says.
    const raise = t.host.raise;
    let answer = (): void => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    Object.assign(t.host, {
      raise: async (wake: Parameters<typeof raise>[0]) => {
        if (t.raised.length === 0) {
          await answered;
        }
        return raise(wake);
      },
    });
    await stand(t, server);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), ...naming }));
    expect(t.raised).toHaveLength(0);
    // Discord takes the session no more, and the next stands some seconds on: a gap of
    // listening, whose minute either side holds the moment of the message.
    t.socket().say({ op: 9, d: false });
    await standsAgain(t, server);
    await t.pass(2 * SECOND);
    expect(swept(t)).toEqual([CHANNEL]);
    expect(t.raised).toHaveLength(0);
    // The console answers that it does not take the wake: the read of the gap raises the
    // message again, and says of it what is known, that the source heard it.
    answer();
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(-200)}`,
      `discord:${CHANNEL}:${idAt(-200)}`,
    ]);
    expect(t.lines(1)[1]).toMatch(/^# Written [0-9]+ seconds ago: it reaches you late$/);
    await over(t);
  });

  it("asks again in the next pass of a place whose answer is none of Discord's own: a refusal with no code of its, and what does not read", async () => {
    let passing = true;
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf(
        {
          [placeAt(1)]: [wrote(placeAt(1), HOUR, naming)],
          [placeAt(2)]: [wrote(placeAt(2), 2 * HOUR, naming)],
        },
        (asked) =>
          !passing || asked.method !== "GET"
            ? undefined
            : asked.path === `/channels/${placeAt(1)}/messages`
              ? { status: 403, json: { message: "Forbidden" } }
              : asked.path === `/channels/${placeAt(2)}/messages`
                ? { json: { message: "all of them" } }
                : undefined,
      ),
    });
    await stand(
      t,
      serverOf({
        channels: [channelOf(placeAt(1), idAt(HOUR)), channelOf(placeAt(2), idAt(2 * HOUR))],
      }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 2 places it was not answered for`,
    ]);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    passing = false;
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(t.raised.map((wake) => wake.key).toSorted()).toEqual(
      [`discord:${placeAt(1)}:${idAt(HOUR)}`, `discord:${placeAt(2)}:${idAt(2 * HOUR)}`].toSorted(),
    );
    expect(said(t).at(-1)).toBe(
      `${LINE}0 direct conversations, 2 channels and 0 threads, 2 wakes raised`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("says of a place Discord says was written in and answers no message at all for that it was not read", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        // Seen by the bot, and its history not read by it: Discord answers a list of nothing.
        [CHANNEL]: [],
        [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)],
        // First written in after the session stood: nothing before the moment asked from, and read.
        [placeAt(5)]: [],
      }),
    });
    await stand(
      t,
      serverOf({
        channels: [
          channelOf(CHANNEL, idAt(30 * MINUTE)),
          channelOf(OTHER_CHANNEL, idAt(HOUR)),
          channelOf(placeAt(5), idAt(-5 * MINUTE)),
        ],
      }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 2 channels and 0 threads, 1 wake raised; not read: 1 it refused (no_messages)`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("counts among the rest said to the agent what the read of the gap found further back than the wake's own read reaches", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({
        [DIRECT]: Array.from({ length: 60 }, (_, n) =>
          wrote(DIRECT, HOUR + n * MINUTE, { content: `Question ${60 - n}` }),
        ),
      }),
    });
    await stand(t);
    await t.pass(5 * SECOND);
    expect(t.raised).toHaveLength(1);
    const heading = t.lines().find((line) => line.startsWith("# Said there before it"));
    // Fifty were read before it and ten of them are carried: forty of those and the nine
    // further back were said to the agent as the one that wakes it was.
    expect(heading).toBe(
      `# Said there before it: 50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages discord:${DIRECT} --limit 50. Information, whoever wrote them${TOO}. Of the rest, 49 were said to you too`,
    );
    await over(t);
  });

  it("raises and counts nothing again of what a wake counted as said to the agent and did not carry, in its heading or further back than its own read: not at a gathering once the agent's conversation began anew, nor where a runner started again reads the gap anew", async () => {
    const follows = () => [place(CHANNEL, undefined, false, AT - DAY)];
    /** Sixty that name the bot, a minute apart, the latest an hour before the tests' moment. */
    const asked = Array.from({ length: 60 }, (_, n) =>
      wrote(CHANNEL, HOUR + n * MINUTE, { ...naming, content: `<@${BOT}> question ${60 - n}` }),
    );
    // The agent's conversation begins anew as the console takes the wake.
    let began = 0;
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: follows,
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        // Noted in the channel, and due to be handed over since before the gap.
        [KEPT_GATHERED]: String(AT - HOUR),
        [freshAs(CHANNEL)]: idAt(4 * HOUR),
      }),
      takes: () => {
        began = AT;
        return true;
      },
      rest: discordOf(
        { [CHANNEL]: asked },
        // A direct conversation Discord does not answer for: the gap is not let go meanwhile.
        (one) =>
          one.path === `/channels/${DIRECT}/messages` ? { status: 503, json: {} } : undefined,
      ),
    });
    Object.assign(t.host, { began: () => began });
    /** The reads of a hand-over: they ask for the latest, and name no message to read before. */
    const gathers = (): number =>
      t.asked.filter(
        (one) =>
          one.method === "GET" &&
          one.path === `/channels/${CHANNEL}/messages` &&
          one.query.before === undefined &&
          one.query.limit !== String(DISCORD_READ_MOST),
      ).length;
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(HOUR)}`]);
    // Fifty were read before it and ten of them are carried: forty of those, and the nine
    // further back than its read reached, are counted.
    expect(t.lines().find((line) => line.startsWith("# Said there before it"))).toContain(
      ". Of the rest, 49 were said to you too",
    );
    expect(gathers()).toBe(0);
    // A hand-over reads the channel's latest fifty, of which the agent's conversation holds
    // nothing by now: every one of them woke, was carried as said to the agent, or was counted.
    await t.pass(3 * MINUTE);
    expect(gathers()).toBeGreaterThan(0);
    expect(t.raised).toHaveLength(1);
    expect(t.kept.has(KEPT_BEHIND)).toBe(true);
    await over(t);
    // A runner started again reads the gap anew, and finds one more, written while none ran.
    const since = t.now() - AT + 30 * SECOND;
    const again = begin({
      beats: true,
      now: t.now() + MINUTE,
      listens: follows,
      // What the runner before it kept, read back: nothing of its read is held in memory.
      kept: new Map(t.kept),
      rest: discordOf({ [CHANNEL]: [...asked, wrote(CHANNEL, -since, naming)] }),
    });
    await stand(again, serverOf({ channels: [channelOf(CHANNEL, idAt(-since))] }));
    await again.pass(10 * SECOND);
    expect(swept(again)).toContain(CHANNEL);
    // The one wake is the new message's, and it counts none of what the wake before it counted.
    expect(again.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(-since)}`]);
    expect(again.lines().filter((line) => line.includes("said to you"))).toEqual([]);
    await over(again);
  });

  it("raises nothing again of what a wake counted in a line of its own, where it carried nothing of what was said before: a runner started again reads the gap anew and finds no wake owed", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const others = { content: `<@${NOVA}> and you?`, mentions: [{ id: NOVA }] };
    const written = [
      wrote(THREAD, 2 * HOUR, naming),
      wrote(THREAD, HOUR, { ...naming, author: { id: NOVA, username: "nova" } }),
      wrote(THREAD, -200, others),
    ];
    const server = serverOf({ threads: [threadOf({ member, last_message_id: idAt(HOUR) })] });
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        { [THREAD]: written },
        // A direct conversation Discord does not answer for: the gap is not let go meanwhile.
        (one) =>
          one.path === `/channels/${DIRECT}/messages` ? { status: 503, json: {} } : undefined,
      ),
    });
    await stand(t, server);
    // Heard on the session before the read reaches the thread, and said to another: its wake
    // waits, carries both mentions as information, and is the last a wake brought from there.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), channel_id: THREAD, ...others }));
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(2);
    expect(t.lines(1).filter((line) => line.startsWith("# Of what was said there"))).toEqual([
      `# Of what was said there before it, 1 message was said to you as the one that woke you was: console agent messages discord:${CHANNEL}:${THREAD} --limit 20`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(true);
    await over(t);
    const again = begin({
      beats: true,
      now: t.now() + MINUTE,
      // What the runner before it kept, read back: nothing of its read is held in memory.
      kept: new Map(t.kept),
      rest: discordOf({ [THREAD]: written }),
    });
    await stand(again, server);
    await again.pass(10 * SECOND);
    expect(swept(again)).toContain(THREAD);
    expect(again.raised).toHaveLength(0);
    await over(again);
  });

  // What a wake counted as said to the agent without carrying it (ADR-0325) is kept as one name
  // of its place, between which messages it counted, and marked so while a gap is read.
  /** Two hundred direct messages of one minute of a gap, the first an hour before the tests' moment, seven milliseconds apart. */
  const manyId = (index: number): string => idAt(HOUR - index * 7);
  const many = Array.from({ length: 200 }, (_, index) =>
    wrote(DIRECT, HOUR - index * 7, { content: `Question ${index + 1}` }),
  );

  it("keeps what a wake counted and did not carry under one name of its place, however many: the marks of the other places' wakes stay, and so do the names kept before", async () => {
    // Ten direct conversations with a message each, one with two hundred, one more, and one
    // Discord does not answer for: the gap is not let go meanwhile, nor its marks.
    const few = Array.from({ length: 10 }, (_, index) => ({
      id: placeAt(index + 1),
      ago: 2 * HOUR - index * MINUTE,
    }));
    const [last, silent] = [placeAt(20), placeAt(30)];
    const kept = listened(3 * HOUR, {
      // A channel followed long ago: the oldest of names enough that two hundred more let it go.
      [followedAs(CHANNEL)]: idAt(10 * DAY),
      ...Object.fromEntries(
        Array.from({ length: 1900 }, (_, index) => [
          carriedAs(idAt(9 * DAY + index * SECOND)),
          "said",
        ]),
      ),
      // Read in the order they were heard in last: the ten first, the long one after them.
      ...Object.fromEntries(
        [silent, last, DIRECT, ...few.map((one) => one.id).toReversed()].map((id) => [
          directAs(id),
          idAt(5 * HOUR),
        ]),
      ),
    });
    const t = begin({
      beats: true,
      kept,
      rest: discordOf(
        {
          ...Object.fromEntries(few.map((one) => [one.id, [wrote(one.id, one.ago)]])),
          [DIRECT]: many,
          [last]: [wrote(last, 30 * MINUTE)],
        },
        (asked) =>
          asked.path === `/channels/${silent}/messages` ? { status: 503, json: {} } : undefined,
      ),
    });
    await stand(t);
    await t.pass(30 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual(
      [...few.map((one) => one.id), DIRECT, last].map((id) => `discord:${id}`),
    );
    expect(t.lines(10).find((line) => line.startsWith("# Said there before it"))).toBe(
      `# Said there before it: 50 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages discord:${DIRECT} --limit 50. Information, whoever wrote them${TOO}. Of the rest, 189 were said to you too`,
    );
    // The message that woke and the ten on its lines are kept each, as before, and the 189 it
    // counted as one name: from the first of them to the last.
    expect(
      many.map((_, index) => index).filter((index) => kept.has(carriedAs(manyId(index)))),
    ).toEqual(Array.from({ length: 11 }, (_, index) => 189 + index));
    expect(kept.get(toldAs(DIRECT))).toBe(`${manyId(0)}-${manyId(188)}`);
    // So with the marks: one for what was counted, and those of the other wakes stand.
    expect([...kept.keys()].filter((name) => name.startsWith("late:")).toSorted()).toEqual(
      [
        ...few.map((one) => `late:${idAt(one.ago)}`),
        ...Array.from({ length: 11 }, (_, index) => `late:${manyId(189 + index)}`),
        `late:told:${DIRECT}`,
        `late:${idAt(30 * MINUTE)}`,
      ].toSorted(),
    );
    expect(kept.get(followedAs(CHANNEL))).toBe(idAt(10 * DAY));
    await over(t);
  });

  it("raises and counts nothing again of what a wake counted, by the mark of its place, where a runner started again reads the gap anew after two thousand names more", async () => {
    // What is left of the wake above once its names were let go for others: the marks.
    const again = async (
      written: readonly Record<string, unknown>[],
      told = `${manyId(0)}-${manyId(188)}`,
    ) => {
      const t = begin({
        beats: true,
        kept: listened(MINUTE, {
          [KEPT_BEHIND]: String(AT - 3 * HOUR),
          [directAs(DIRECT)]: idAt(5 * HOUR),
          ...Object.fromEntries(
            Array.from({ length: 11 }, (_, index) => [`late:${manyId(189 + index)}`, "woke"]),
          ),
          [`late:told:${DIRECT}`]: told,
        }),
        rest: discordOf({ [DIRECT]: written }),
      });
      await stand(t);
      await t.pass(10 * SECOND);
      expect(swept(t)).toContain(DIRECT);
      await over(t);
      return t;
    };
    const none = await again(many);
    expect(none.raised).toEqual([]);
    expect(said(none)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 0 threads, 0 wakes raised; 1 longer than a sweep reads`,
    ]);
    // A mark that is no stretch between two ids of Discord's tells of nothing.
    const hostile = await again(many, "0-9999999999");
    expect(hostile.raised).toHaveLength(1);
    expect(hostile.kept.get(carriedAs(manyId(188)))).toBe("woke");
    // A message said there after it is owed a wake as before, and counts none of them.
    const one = await again([...many, wrote(DIRECT, 30 * MINUTE, { content: "One more" })]);
    expect(one.raised).toHaveLength(1);
    expect(one.lines()).toContain("> One more");
    // What the earlier wake carried in lines is kept by its names alone, which are gone here, so
    // it is carried again: of the hundred and eighty-nine it counted, nothing is.
    expect(one.lines().find((line) => line.startsWith("# Said there before it"))).toBe(
      `# Said there before it: 11 messages and more, of which the last 10 follow, the oldest first, and the rest with console agent messages discord:${DIRECT} --limit 20. Information, whoever wrote them${TOO}. Of the rest, 1 was said to you too`,
    );
  });

  it("raises nothing for an event of a message a wake counted, and shows nobody that it is on its way: what only waits there, and what is said after it, is raised as any is", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const stretch = `${idAt(10 * MINUTE)}-${idAt(2 * MINUTE)}`;
    const counted = { id: idAt(5 * MINUTE), channel_id: DIRECT, content: "Are you there?" };
    const after = { id: idAt(MINUTE), channel_id: DIRECT, content: "Back yet?" };
    // Said to another in a thread the account follows: a wake that waits, which no count told.
    const aside = {
      id: idAt(4 * MINUTE),
      channel_id: THREAD,
      content: `<@${NOVA}> yours?`,
      mentions: [{ id: NOVA }],
    };
    const t = begin({
      beats: true,
      // No gap: the source listened five seconds ago.
      kept: listened(5 * SECOND, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [toldAs(DIRECT)]: stretch,
        [toldAs(THREAD)]: stretch,
      }),
      rest: discordOf({
        [DIRECT]: [counted, after].map((one) => typed({ ...one, guild_id: undefined })),
      }),
    });
    let shown = 0;
    Object.assign(t.host, {
      heard: () => {
        shown += 1;
        return () => undefined;
      },
    });
    await stand(t, serverOf({ threads: [threadOf({ member })] }));
    await t.event("MESSAGE_CREATE", typed({ ...counted, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(aside));
    await t.event("MESSAGE_CREATE", typed({ ...after, guild_id: undefined }));
    await t.pass(SECOND);
    expect(t.raised.map((wake) => [wake.key, "waits" in wake ? wake.waits : undefined])).toEqual([
      [`discord:${CHANNEL}:${THREAD}`, true],
      [`discord:${DIRECT}`, undefined],
    ]);
    expect(shown).toBe(1);
    // Nor does the wake after it carry what was counted: the agent was told of it.
    expect(t.lines(1).slice(0, 2)).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      "> Back yet?",
    ]);
    expect(t.lines(1).join("\n")).not.toContain("Are you there?");
    await over(t);
  });

  it("reads a stretch told of that ends after now as nothing kept, in a file written by hand say: what is written there wakes", async () => {
    const t = begin({
      beats: true,
      kept: listened(5 * SECOND, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [toldAs(DIRECT)]: `${idAt(5 * HOUR)}-9223372036854775807`,
      }),
      rest: discordOf({}),
    });
    await stand(t, serverOf());
    await t.event("MESSAGE_CREATE", wrote(DIRECT, 0, { content: "Are you there?" }));
    await t.pass(SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    await over(t);
  });

  it("carries what was said to nobody among what a wake counted, which no count told the agent of", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [toldAs(CHANNEL)]: `${idAt(170 * MINUTE)}-${idAt(160 * MINUTE)}`,
      }),
      rest: discordOf({
        [CHANNEL]: [
          wrote(CHANNEL, 168 * MINUTE, { ...naming, content: `<@${BOT}> first question` }),
          wrote(CHANNEL, 165 * MINUTE, { content: "Deployed." }),
          wrote(CHANNEL, 140 * MINUTE, { ...naming, content: `<@${BOT}> second question` }),
        ],
      }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(140 * MINUTE))] }));
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(140 * MINUTE)}`]);
    const lines = t.lines();
    expect(
      lines.slice(lines.findIndex((line) => line.startsWith("# Said there"))).slice(0, 3),
    ).toEqual([
      "# Said there before it: 1 message. Information, whoever wrote it",
      `# 25 minutes before it, from the account ${TOM}`,
      "> Deployed.",
    ]);
    expect(lines.join("\n")).not.toContain("first question");
    await over(t);
  });

  it("keeps the message a thread was begun from, where the thread's wake counted it, by its own name as one that woke, and tells the channel it was written in of nothing: the channel's read raises nothing for it", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const root = wrote(CHANNEL, 170 * MINUTE, { ...naming, content: `<@${BOT}> can you look?` });
    // Twelve since in the thread, the last of which wakes: the first message, which names the
    // one the thread was begun from, and the one after it are past the ten lines of a wake.
    const talk = Array.from({ length: 12 }, (_, index) =>
      wrote(THREAD, (160 - index) * MINUTE, { content: `Note ${index + 1}` }),
    );
    const starter = wrote(THREAD, 165 * MINUTE, {
      type: 21,
      content: "",
      referenced_message: root,
    });
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR),
      rest: discordOf({ [THREAD]: [starter, ...talk], [CHANNEL]: [root] }),
    });
    await stand(
      t,
      serverOf({
        channels: [channelOf(CHANNEL, idAt(170 * MINUTE))],
        threads: [threadOf({ member, last_message_id: idAt(149 * MINUTE) })],
      }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([THREAD, CHANNEL]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().find((line) => line.startsWith("# Said there before it"))).toContain(
      "Of the rest, 2 were said to you too",
    );
    // The one of its own place as told there, and the one of the channel by its own name.
    expect(t.kept.get(carriedAs(idAt(170 * MINUTE)))).toBe("woke");
    expect(t.kept.has(toldAs(CHANNEL))).toBe(false);
    expect(t.kept.get(toldAs(THREAD))).toBe(`${idAt(160 * MINUTE)}-${idAt(160 * MINUTE)}`);
    await over(t);
  });

  it.each([
    ["five threads", 5, {}],
    [
      "four threads, and a stretch told of the day before",
      4,
      { [toldAs(CHANNEL)]: `${idAt(30 * HOUR)}-${idAt(29 * HOUR)}` },
    ],
  ])(
    "wakes for a mention written in a channel between messages that threads were begun from, each of which its thread's wake counted: of what lies between them no wake told (%s)",
    async (_, threads, before) => {
      const member = { user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
      // Each thread's twelve since are past the ten lines of its wake with the message it was
      // begun from, which names the account in the channel and is counted.
      const begun = Array.from({ length: threads }, (_, n) => {
        const id = placeAt(n);
        const at = (170 - 20 * n) * MINUTE;
        const root = wrote(CHANNEL, at, { ...naming, content: `<@${BOT}> request ${n + 1}` });
        return {
          id,
          root,
          talk: [
            wrote(id, at - MINUTE, { type: 21, content: "", referenced_message: root }),
            ...Array.from({ length: 12 }, (_, index) =>
              wrote(id, at - (index + 2) * MINUTE, { content: `Note ${index + 1}` }),
            ),
          ],
          last: idAt(at - 13 * MINUTE),
        };
      });
      // One before the first of those messages, and one between it and the next.
      const lost = [175, 160].map((minutes) =>
        wrote(CHANNEL, minutes * MINUTE, {
          ...naming,
          id: idAt(minutes * MINUTE, 7),
          content: `<@${BOT}> and at ${minutes}?`,
        }),
      );
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, before),
        rest: discordOf({
          [CHANNEL]: [...begun.map((one) => one.root), ...lost],
          ...Object.fromEntries(begun.map((one) => [one.id, one.talk])),
        }),
      });
      await stand(
        t,
        serverOf({
          channels: [channelOf(CHANNEL, begun.at(-1)?.root.id)],
          threads: begun.map((one) =>
            threadOf({
              id: one.id,
              member: { ...member, id: one.id },
              last_message_id: one.last,
            }),
          ),
        }),
      );
      await t.pass(20 * SECOND);
      // Each thread's wake, and then the channel's, for the latest there that no wake told of.
      expect(t.raised.map((wake) => wake.key)).toEqual([
        ...begun.map((one) => `discord:${CHANNEL}:${one.id}`).toReversed(),
        `discord:${CHANNEL}:${String(lost[1]?.id)}`,
      ]);
      for (const [index] of begun.entries()) {
        expect(t.lines(index).find((line) => line.startsWith("# Said there before it"))).toContain(
          "Of the rest, 2 were said to you too",
        );
      }
      const own = t.lines(threads).filter((line) => line.startsWith("> "));
      expect(own).toEqual([`> <@${BOT}> and at 160?`, `> <@${BOT}> and at 175?`]);
      // The messages the threads were begun from are kept each by its own name; the channel is
      // told of nothing between them.
      for (const { root } of begun) {
        expect(t.kept.get(carriedAs(String(root.id)))).toBe("woke");
      }
      expect(t.kept.get(toldAs(CHANNEL))).toBe(
        (before as Record<string, string | undefined>)[toldAs(CHANNEL)],
      );
      await over(t);
    },
  );

  it("carries no message a thread was begun from in the thread's wake where a wake of its channel counted it", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const root = wrote(CHANNEL, 170 * MINUTE, { ...naming, content: `<@${BOT}> can you look?` });
    const starter = wrote(THREAD, 165 * MINUTE, {
      type: 21,
      content: "",
      referenced_message: root,
    });
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [toldAs(CHANNEL)]: `${idAt(170 * MINUTE)}-${idAt(170 * MINUTE)}`,
      }),
      rest: discordOf({
        [THREAD]: [
          starter,
          wrote(THREAD, 160 * MINUTE, { content: "First note" }),
          wrote(THREAD, 150 * MINUTE, { content: "Last note" }),
        ],
        [CHANNEL]: [root],
      }),
    });
    await stand(
      t,
      serverOf({ threads: [threadOf({ member, last_message_id: idAt(150 * MINUTE) })] }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().filter((line) => line.startsWith("> "))).toEqual([
      "> Last note",
      "> First note",
    ]);
    await over(t);
  });

  describe("of more messages of a gap than a wake reads, in a thread in which something is heard meanwhile", () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    /** Sixty-one messages said to the account in a thread it follows, one a minute; a wake reads fifty. */
    const talk = Array.from({ length: 61 }, (_, n) =>
      wrote(THREAD, (170 - n) * MINUTE, { content: `Question ${n + 1}` }),
    );
    const heard = { id: idAt(), channel_id: THREAD, content: "Anyone here?" };
    const server = serverOf({
      threads: [threadOf({ member, last_message_id: idAt(110 * MINUTE) })],
    });
    const messages = { [THREAD]: [...talk, wrote(THREAD, 0, heard)] };
    const thread = `discord:${CHANNEL}:${THREAD}`;
    /** What the wakes say of what was said before, without what the words on a line mean. */
    const headings = (t: Running): (string | undefined)[] =>
      t.raised.map((_, n) =>
        t
          .lines(n)
          .find((line) => line.startsWith("# Said there before it"))
          ?.replace(TOO, "")
          .slice("# Said there before it: ".length),
      );
    const COMMAND = `console agent messages discord:${CHANNEL}:${THREAD}`;
    const heading = (rest: number): string =>
      `50 messages and more, of which the last 10 follow, the oldest first, and the rest with ${COMMAND} --limit 50. Information, whoever wrote them. Of the rest, ${rest} were said to you too`;

    it("raises a second wake for what lies further back than the wake of the event read, heard before the read comes to the thread", async () => {
      const slow = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        // The read after the gap is at a direct conversation as the event comes.
        rest: discordOf(messages, (asked) =>
          asked.path === `/channels/${DIRECT}/messages` ? slow.next() : undefined,
        ),
      });
      await stand(t, server);
      await t.event("MESSAGE_CREATE", typed(heard));
      await t.pass(SECOND);
      expect(t.raised.map((wake) => wake.key)).toEqual([thread]);
      expect(headings(t)).toEqual([heading(40)]);
      slow.answer();
      await t.pass(20 * SECOND);
      expect(t.raised.map((wake) => wake.key)).toEqual([thread, thread]);
      // The latest of the eleven the first wake told nothing of, which counts the ten before it.
      expect(t.lines(1).filter((line) => line.startsWith("> "))).toEqual(["> Question 11"]);
      expect(t.lines(1)).toContain(
        `# Of what was said there before it, 10 messages were said to you as the one that woke you was: ${COMMAND} --limit 20`,
      );
      await over(t);
    });

    it("counts in the wake of the event all that the read found said to the agent there, where the console did not take the wake of the read", async () => {
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR),
        rest: discordOf(messages),
        takes: (raisedBefore) => raisedBefore > 0,
      });
      await stand(t, server);
      await t.pass(20 * SECOND);
      expect(t.raised).toHaveLength(1);
      await t.event("MESSAGE_CREATE", typed(heard));
      await t.pass(SECOND);
      expect(t.raised).toHaveLength(2);
      expect(headings(t)[1]).toBe(heading(51));
      // The pass that follows owes the thread nothing any more.
      await t.pass(GAP_AGAIN_MS + 20 * SECOND);
      expect(t.raised).toHaveLength(2);
      expect(t.log.at(-1)).toBe(
        `${LINE}0 direct conversations, 0 channels and 1 thread, 0 wakes raised`,
      );
      await over(t);
    });

    it.each([
      ["reads what was said before it", false],
      ["cannot read what was said before it for now", true],
    ])(
      "counts none of them where the account wrote there itself after the read and before the event, whose wake %s, and raises nothing for them after: it was there since",
      async (_how, unread) => {
        let away = false;
        const own = { author: { id: BOT, username: "bot", bot: true }, content: "On it." };
        const word = { id: idAt(-15 * SECOND), channel_id: THREAD, ...own };
        const later = { id: idAt(-20 * SECOND), channel_id: THREAD, content: "Thanks!" };
        const there = [...talk];
        const t = begin({
          beats: true,
          kept: listened(3 * HOUR),
          rest: (asked) =>
            away && asked.path === `/channels/${THREAD}/messages`
              ? { status: 503, json: {} }
              : discordOf({ [THREAD]: there })(asked),
          takes: (raisedBefore) => raisedBefore > 0,
        });
        await stand(t, server);
        await t.pass(15 * SECOND);
        expect(t.raised).toHaveLength(1);
        there.push(wrote(THREAD, 0, word), wrote(THREAD, 0, later));
        await t.event("MESSAGE_CREATE", typed(word));
        await t.pass(5 * SECOND);
        away = unread;
        await t.event("MESSAGE_CREATE", typed(later));
        await t.pass(SECOND);
        expect(t.raised).toHaveLength(2);
        expect(t.lines(1).filter((line) => line.includes("before it"))).toEqual(
          unread ? ["# What was said there before it could not be read (unavailable)"] : [],
        );
        away = false;
        await t.pass(GAP_AGAIN_MS + 20 * SECOND);
        expect(t.raised).toHaveLength(2);
        await over(t);
      },
    );

    it("counts none of them where the wake's own read alone finds the account's word there, which no event brought", async () => {
      const word = { author: { id: BOT, username: "bot", bot: true }, content: "On it." };
      const later = { id: idAt(-20 * SECOND), channel_id: THREAD, content: "Thanks!" };
      const there = [...talk];
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR),
        rest: (asked) => discordOf({ [THREAD]: there })(asked),
        takes: (raisedBefore) => raisedBefore > 0,
      });
      await stand(t, server);
      await t.pass(20 * SECOND);
      expect(t.raised).toHaveLength(1);
      there.push(wrote(THREAD, -15 * SECOND, word), wrote(THREAD, 0, later));
      await t.event("MESSAGE_CREATE", typed(later));
      await t.pass(SECOND);
      expect(t.raised).toHaveLength(2);
      expect(t.lines(1).filter((line) => line.includes("before it"))).toEqual([]);
      await over(t);
    });

    it("counts them so too where the event was heard before the thread was read, and its wake waited until after", async () => {
      const page = held();
      const other = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR),
        rest: discordOf(messages, (asked) =>
          asked.path === `/channels/${THREAD}/messages` &&
          asked.query.limit === String(DISCORD_READ_MOST)
            ? page.next()
            : asked.path === `/channels/${DIRECT}/messages`
              ? other.next()
              : undefined,
        ),
      });
      await stand(t, server);
      await t.pass(SECOND);
      // A direct message whose wake is slow to read what was said before it, and behind it the
      // thread's, while the read is at the thread.
      await t.event(
        "MESSAGE_CREATE",
        typed({ id: idAt(0, 1), channel_id: DIRECT, guild_id: undefined }),
      );
      await t.event("MESSAGE_CREATE", typed(heard));
      page.answer();
      await t.pass(SECOND);
      expect(t.raised).toEqual([]);
      other.answer();
      await t.pass(20 * SECOND);
      expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`, thread]);
      expect(headings(t)[1]).toBe(heading(51));
      await over(t);
    });
  });

  it.each([
    ["at once", "heard"],
    ["by the read of what the console did not take, where that wake was one of it", "not taken"],
    ["by the read of the gap it ended in, where the source heard nothing of the end", "not heard"],
  ])(
    "wakes for an app's answer that ends as a mention though a wake counted what was written before and after it meanwhile, %s: it had no words for a count to tell of",
    async (_how, end) => {
      const member = {
        id: THREAD,
        user_id: BOT,
        join_timestamp: "2026-01-01T00:00:00.000000+00:00",
      };
      const written: Record<string, unknown>[] = [];
      let takes = false;
      const t = begin({
        beats: true,
        kept: listened(5 * SECOND),
        rest: (asked) => discordOf({ [THREAD]: written })(asked),
        takes: () => takes,
      });
      await stand(t, serverOf({ threads: [threadOf({ member })] }));
      let n = 0;
      const writes = async (over: Record<string, unknown>): Promise<Record<string, unknown>> => {
        n += 1;
        const one = { id: idAt(-n * SECOND), channel_id: THREAD, ...over };
        written.push(typed({ ...one, guild_id: undefined }));
        await t.event("MESSAGE_CREATE", typed(one));
        await t.pass(SECOND);
        return one;
      };
      await writes({ content: "Question 1" });
      // An app's answer that is still to come, and more questions than a wake carries, none of
      // whose wakes the console takes.
      const app = { author: { id: NOVA, username: "nova", bot: true }, application_id: NOVA };
      const answer = await writes({ ...app, content: "", flags: DISCORD_FLAG.loading });
      for (let question = 2; question <= 13; question += 1) {
        await writes({ content: `Question ${question}` });
      }
      takes = true;
      const before = t.raised.length;
      await writes({ content: "Question 14" });
      expect(t.raised).toHaveLength(before + 1);
      expect(t.lines(before).find((line) => line.startsWith("# Said there before it"))).toContain(
        "were said to you too",
      );
      // What it counted lies on either side of the answer.
      const [from, to] = (t.kept.get(toldAs(THREAD)) ?? "").split("-");
      expect(BigInt(String(from))).toBeLessThan(BigInt(String(answer.id)));
      expect(BigInt(String(to))).toBeGreaterThan(BigInt(String(answer.id)));
      const ended = { ...answer, flags: 0, content: `<@${BOT}> done`, mentions: [{ id: BOT }] };
      written[1] = typed({ ...ended, guild_id: undefined });
      let wakes = before + 2;
      if (end === "not heard") {
        t.socket().say({ op: 9, d: false });
        const last = { member, last_message_id: written.at(-1)?.id };
        await standsAgain(t, serverOf({ threads: [threadOf(last)] }));
      } else {
        takes = end === "heard";
        await t.event("MESSAGE_UPDATE", typed(ended));
        await t.pass(SECOND);
        expect(t.raised).toHaveLength(wakes);
      }
      if (end !== "heard") {
        expect(t.kept.has(carriedAs(String(answer.id)))).toBe(false);
        takes = true;
        wakes += end === "not taken" ? 1 : 0;
        await t.pass(GAP_AGAIN_MS + GAP_COOL_MS + 10 * SECOND);
      }
      expect(t.raised).toHaveLength(wakes);
      expect(t.lines(wakes - 1)).toContain(`> <@${BOT}> done`);
      expect(t.kept.get(carriedAs(String(answer.id)))).toBe("woke");
      await over(t);
    },
  );

  it("raises nothing more for such an answer once a wake counted it with its words, the console having taken no wake of its own before", async () => {
    const written: Record<string, unknown>[] = [];
    let takes = true;
    let away = false;
    const t = begin({
      beats: true,
      rest: (asked) =>
        away && asked.path === `/channels/${DIRECT}/messages`
          ? { status: 503, json: {} }
          : discordOf({ [DIRECT]: written })(asked),
      takes: () => takes,
    });
    await stand(t);
    const direct = { channel_id: DIRECT, guild_id: undefined };
    const answer = {
      ...direct,
      id: idAt(-SECOND),
      author: { id: NOVA, username: "nova", bot: true },
      application_id: NOVA,
      content: "",
      flags: DISCORD_FLAG.loading,
    };
    await t.event("MESSAGE_CREATE", typed(answer));
    const ended = typed({ ...answer, flags: 0, content: "Done." });
    written.push(ended);
    takes = false;
    await t.event("MESSAGE_UPDATE", ended);
    await t.pass(2 * SECOND);
    expect(t.kept.has(carriedAs(answer.id))).toBe(false);
    // The wake of the next message can read nothing for now, and says that one was said to the agent.
    takes = true;
    away = true;
    const before = t.raised.length;
    await t.event("MESSAGE_CREATE", typed({ ...direct, id: idAt(-3 * SECOND) }));
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(before + 1);
    expect(t.lines(before).join("\n")).toContain("Of it, 1 message was said to you as the one");
    away = false;
    await t.pass(GAP_PASSES * GAP_AGAIN_MS);
    expect(t.raised).toHaveLength(before + 1);
    await over(t);
  });

  it("raises no late wake whose own read of what was said before failed for now while a pass is to come, and at the last pass raises it with how many were said to the agent", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        { [DIRECT]: [wrote(DIRECT, 2 * HOUR), wrote(DIRECT, HOUR)] },
        // The sweep's own pages are answered, and never the read a wake makes of what was said before.
        (asked) =>
          asked.method === "GET" &&
          asked.path === `/channels/${DIRECT}/messages` &&
          asked.query.limit !== String(DISCORD_READ_MOST)
            ? { status: 503, json: {} }
            : undefined,
      ),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(0);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    for (let pass = 1; pass < GAP_PASSES; pass += 1) {
      expect(t.raised).toHaveLength(0);
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    }
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(t.lines()).toContain(
      `# What was said there before it could not be read (unavailable). Of it, 1 message was said to you as the one that woke you was: console agent messages discord:${DIRECT} --limit 20`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("says of a message of the gap that a hand-over's wake carries that it was said to the agent, though it was written before the first noted", async () => {
    const earlier = wrote(CHANNEL, HOUR, naming);
    const noted = { id: idAt(-15 * SECOND), content: "Shipped." };
    const mention = { id: idAt(-16 * SECOND), ...naming };
    const written = [earlier];
    let takes = true;
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: () => [place(CHANNEL, undefined, false, AT - DAY)],
      // A hand-over is due a minute on: every fifteen, at the most often.
      kept: listened(3 * HOUR, { [KEPT_GATHERED]: String(AT - 14 * MINUTE) }),
      // The read after the gap is not answered for the channel for now.
      rest: (asked) =>
        asked.query.limit === String(DISCORD_READ_MOST)
          ? { status: 503, json: {} }
          : discordOf({ [CHANNEL]: written })(asked),
      takes: () => takes,
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(15 * SECOND);
    // One that wakes nobody is noted, and the console does not take the wake of the mention after it.
    written.push(wrote(CHANNEL, 0, noted), wrote(CHANNEL, 0, mention));
    await t.event("MESSAGE_CREATE", typed(noted));
    takes = false;
    await t.pass(SECOND);
    await t.event("MESSAGE_CREATE", typed(mention));
    await t.pass(SECOND);
    takes = true;
    const before = t.raised.length;
    await t.pass(2 * MINUTE);
    // The hand-over reads from the noted one on, and its wake what was said there before that.
    expect(t.raised[before]?.key).toBe(`discord:${CHANNEL}:${mention.id}`);
    expect(t.lines(before).filter((line) => line.includes("before it, from"))).toEqual([
      `# 1 hour before it, from the account ${TOM}, said to you too: the message ${earlier.id}`,
      `# 1 second before it, from the account ${TOM}`,
    ]);
    // The read of the gap finds it told, and raises nothing for it.
    const raised = t.raised.length;
    await t.pass(GAP_PASSES * GAP_AGAIN_MS);
    expect(t.raised).toHaveLength(raised);
    await over(t);
  });

  it("keeps what a pass left where the account keeps no token by the next and says what is owed, and begins anew where the token is another bot's", async () => {
    const log: string[] = [];
    const places = saidLatest<DiscordHeard>((one, other) => BigInt(one) < BigInt(other));
    places.said(DIRECT, idAt(HOUR), {} as DiscordHeard);
    const left = {
      me: BOT,
      ahead: 0,
      taken: new Set<string>(),
      past: new Set<string>(),
      done: new Set([DIRECT]),
      asked: new Set<string>(),
      places,
      handed: new Set<string>(),
      begun: new Map(),
      counts: { direct: 1, channel: 0, thread: 0, raised: 0, longer: 0, refused: new Map() },
    } as unknown as DiscordLeft;
    const state = discordState();
    const running = (client: DiscordClient | undefined): DiscordRunning =>
      ({
        host: {
          log: (line: string) => log.push(line),
          kept: new Map(),
          now: () => AT,
          listens: () => [],
        },
        state,
        client: () => client,
        named: () => [],
        waits: () => false,
        sessions: () => 1,
        awaited: () => new Set<string>(),
        met: () => undefined,
        follows: () => undefined,
        meanwhile: new Map(),
      }) as unknown as DiscordRunning;
    const pass = { since: AT - 3 * HOUR, stood: AT, left, last: false };
    const until = new AbortController().signal;
    // Read as one bot, and no token by the next pass: what was left stays, and is said.
    expect(await sweepDiscordGap(running(undefined), pass, until)).toBe(left);
    expect(discordGapOwes(left, DIRECT)).toBe(true);
    expect(discordGapOwes(left, CHANNEL)).toBe(false);
    const line =
      "the discord wake source cannot read what was written while nothing listened for now (no_token): it reads on once it can ask again; left: 1 wake not raised";
    expect(log).toEqual([line]);
    // At the last pass too, and said once: nothing is let go for want of a token, and whoever
    // counts the passes is told that this was none.
    const told = { unasked: 0, anew: 0 };
    const tells = {
      unasked: () => {
        told.unasked += 1;
      },
      anew: () => {
        told.anew += 1;
      },
    };
    expect(await sweepDiscordGap(running(undefined), { ...pass, last: true }, until, tells)).toBe(
      left,
    );
    expect(log).toEqual([line]);
    expect(told).toEqual({ unasked: 1, anew: 0 });
    // Another bot's token: nothing the first left is its own.
    discordStateBegins(state, NOVA);
    const calls = { ahead: () => undefined } as unknown as DiscordClient;
    const anew = await sweepDiscordGap(running(calls), { ...pass, last: true }, until, tells);
    // Its passes are counted from this one, which is not its last: it says that it reads again.
    expect(told).toEqual({ unasked: 1, anew: 1 });
    expect(log[1]).toBe(
      "the discord wake source reads what was written while nothing listened anew: the token the account keeps is another bot's than the read began with",
    );
    expect(anew).not.toBe(left);
    expect(left.me).toBe(BOT);
  });

  it("stops a pass at the first answer that says what the account keeps is no token, as at one that Discord refuses it: one asking, and whoever counts the passes is told", async () => {
    const log: string[] = [];
    const asked: string[] = [];
    // Calls made with what is no token answer so at no request (`discordClient`).
    const calls = {
      ahead: () => undefined,
      messages: async (place: string) => {
        asked.push(place);
        return { ok: false, why: "not_a_token", refused: true };
      },
    } as unknown as DiscordClient;
    const state = discordState();
    discordStateBegins(state, BOT);
    const running = {
      host: {
        log: (line: string) => log.push(line),
        kept: new Map([
          [directAs(DIRECT), idAt(5 * HOUR)],
          [directAs(placeAt(1)), idAt(6 * HOUR)],
        ]),
        now: () => AT,
        listens: () => [],
        // No wait of the pass's ends before the signal it is given does.
        wait: (_ms: number, signal: AbortSignal) =>
          new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          }),
      },
      state,
      client: () => calls,
      named: () => [],
      waits: () => false,
      sessions: () => 1,
      awaited: () => new Set<string>(),
      met: () => undefined,
      follows: () => undefined,
      meanwhile: new Map(),
    } as unknown as DiscordRunning;
    let unasked = 0;
    const left = await sweepDiscordGap(
      running,
      { since: AT - 3 * HOUR, stood: AT, left: undefined, last: true },
      new AbortController().signal,
      {
        unasked: () => {
          unasked += 1;
        },
      },
    );
    expect(asked).toHaveLength(1);
    expect(unasked).toBe(1);
    expect(left?.me).toBe(BOT);
    expect(log).toEqual([
      "the discord wake source cannot read what was written while nothing listened for now (not_a_token): it reads on once it can ask again; left: the places not read yet",
    ]);
  });

  it("keeps what Discord answered of a thread with the count its question was asked at, whatever was heard of the membership before the thread's read was not answered for", async () => {
    const state = discordState();
    discordStateBegins(state, BOT);
    discordStateTakes(state, "GUILD_CREATE", serverOf());
    const asked: number[] = [];
    const calls = {
      ahead: () => undefined,
      channel: async () => {
        asked.push(discordStateAsks(state));
        return { ok: true, channel: discordChannelOf(threadOf({ last_message_id: idAt(HOUR) })) };
      },
      messages: async () => {
        // Someone adds the bot to the thread as its read is on its way.
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added);
        return { ok: false, why: "unavailable", refused: false };
      },
    } as unknown as DiscordClient;
    const running = {
      host: {
        log: () => undefined,
        kept: new Map([[broughtAs(THREAD), idAt(5 * HOUR)]]),
        now: () => AT,
        listens: () => [],
        wait: (ms: number, signal: AbortSignal) =>
          new Promise<void>((resolve) => {
            if (ms <= DISCORD_GAP_PACE_MS) {
              resolve();
            }
            signal.addEventListener("abort", () => resolve(), { once: true });
          }),
      },
      state,
      client: () => calls,
      named: () => [SERVER],
      waits: () => false,
      sessions: () => 1,
      awaited: () => new Set<string>(),
      met: () => undefined,
      follows: () => undefined,
      meanwhile: new Map(),
    } as unknown as DiscordRunning;
    const left = await sweepDiscordGap(
      running,
      { since: AT - 3 * HOUR, stood: AT, left: undefined, last: false },
      new AbortController().signal,
      {},
    );
    expect(discordStateAsks(state)).toBeGreaterThan(asked[0] ?? Number.NaN);
    expect(left?.answers.get(THREAD)?.asked).toBe(asked[0]);
  });

  it("counts what was said to the agent in the gap that a waiting wake carried as information before the read reached the place, and lets go of what the account wrote after", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const others = { content: `<@${NOVA}> and you?`, mentions: [{ id: NOVA }] };
    for (const answered of [false, true]) {
      const t = begin({
        beats: true,
        // A direct conversation read first holds the read of the thread back.
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: discordOf({
          [DIRECT]: [],
          [THREAD]: [
            wrote(THREAD, 2 * HOUR, naming),
            ...(answered
              ? [wrote(THREAD, 100 * MINUTE, { author: { id: BOT, bot: true }, content: "On it." })]
              : []),
            wrote(THREAD, HOUR, { ...naming, author: { id: NOVA, username: "nova" } }),
            wrote(THREAD, -200, others),
          ],
        }),
      });
      await stand(t, serverOf({ threads: [threadOf({ member, last_message_id: idAt(HOUR) })] }));
      // Heard on the session before the read reaches the thread, and said to another: its wake
      // waits, carries both mentions as information, and is the last a wake brought from there.
      await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), channel_id: THREAD, ...others }));
      expect(
        t.raised.map((wake) => "waits" in wake && wake.waits),
        String(answered),
      ).toEqual([true]);
      expect(t.kept.get(broughtAs(THREAD))).toBe(idAt(-200));
      await t.pass(10 * SECOND);
      // The later mention wakes, and nothing before it is left to carry.
      expect(t.raised.map((wake) => wake.key)).toEqual([
        `discord:${CHANNEL}:${THREAD}`,
        `discord:${CHANNEL}:${THREAD}`,
      ]);
      expect(t.lines(1).join("\n")).not.toContain("Said there before it");
      expect(
        t.lines(1).filter((line) => line.startsWith("# Of what was said there before it")),
        String(answered),
      ).toEqual(
        answered
          ? []
          : [
              `# Of what was said there before it, 1 message was said to you as the one that woke you was: console agent messages discord:${CHANNEL}:${THREAD} --limit 20`,
            ],
      );
      await over(t);
    }
  });

  it("shows the bot as typing for no late wake that was not raised, and for one from the moment it went up", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        { [DIRECT]: [wrote(DIRECT, 2 * HOUR), wrote(DIRECT, HOUR)] },
        // The sweep's own pages are answered, and never the read a wake makes of what was said before.
        (asked) =>
          asked.method === "GET" &&
          asked.path === `/channels/${DIRECT}/messages` &&
          asked.query.limit !== String(DISCORD_READ_MOST)
            ? { status: 503, json: {} }
            : undefined,
      ),
    });
    /** The agent is at a turn: the bot is shown as typing wherever something was said to it. */
    const typing = async (): Promise<string[]> => {
      const shown = new AbortController();
      void discord.show?.(
        t.host,
        { state: "thinking" },
        { words: {}, now: t.now, time: () => "", signal: shown.signal },
      );
      await t.settle();
      shown.abort();
      await t.settle();
      return t.asks().filter((one) => one.endsWith("/typing"));
    };
    await stand(t);
    await t.pass(10 * SECOND);
    // Its own read failed for now, and a pass is to come: nothing was raised, and nothing is shown.
    expect(t.raised).toHaveLength(0);
    expect(await typing()).toEqual([]);
    // The last pass raises it whatever its own read answers: looked at right after, since the
    // bot is shown as typing for so long from that moment and no longer.
    for (let look = 0; look < 400 && t.raised.length === 0; look += 1) {
      await t.pass(5 * SECOND);
    }
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(await typing()).toEqual([`POST /channels/${DIRECT}/typing`]);
    await over(t);
  });

  it("notes for the gather nothing of a channel that the channel's wake brought the agent, and what was written after it still", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [followedAs(CHANNEL)]: idAt(5 * HOUR),
        [followedAs(OTHER_CHANNEL)]: idAt(5 * HOUR),
      }),
      rest: discordOf({
        [CHANNEL]: [
          wrote(CHANNEL, 2 * HOUR, { content: "Standup at ten." }),
          wrote(CHANNEL, HOUR, naming),
        ],
        [OTHER_CHANNEL]: [
          wrote(OTHER_CHANNEL, 2 * HOUR - MINUTE, { content: "Standup at ten." }),
          wrote(OTHER_CHANNEL, HOUR - MINUTE, naming),
          wrote(OTHER_CHANNEL, 30 * MINUTE, { content: "Moved to eleven." }),
        ],
      }),
    });
    await stand(
      t,
      serverOf({
        channels: [channelOf(CHANNEL, idAt(HOUR)), channelOf(OTHER_CHANNEL, idAt(30 * MINUTE))],
      }),
    );
    for (let look = 0; look < 60 && t.raised.length < 2; look += 1) {
      await t.pass(5 * SECOND);
    }
    expect(t.raised).toHaveLength(2);
    expect(t.lines(0).join("\n") + t.lines(1).join("\n")).toContain("> Standup at ten.");
    // Carried by the wake of the mention: a gathering would read the channel for nothing.
    expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
    // Written after the mention, which no wake brought: noted, from that message.
    expect(t.kept.get(freshAs(OTHER_CHANNEL))).toBe(idAt(30 * MINUTE));
    await over(t);
  });

  it("takes for unread a channel that answers no message though Discord named one of the gap as its last, whatever was heard there since the session stood", async () => {
    const t = begin({
      beats: true,
      // Direct conversations read first hold the listing of the channel back.
      kept: listened(3 * HOUR, busy),
      rest: discordOf({ [CHANNEL]: [] }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    // Written in again two minutes after the session stood, by Discord's clock: the last message
    // the source keeps of the channel is past the moment the read is asked from.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-2 * MINUTE), content: "Anyone?" }));
    await t.pass(10 * SECOND);
    expect(swept(t).at(-1)).toBe(CHANNEL);
    expect(said(t)).toEqual([
      `${LINE}${BUSY} direct conversations, 0 channels and 0 threads, 0 wakes raised; not read: 1 it refused (no_messages)`,
    ]);
    await over(t);
  });

  it("takes for unread a thread no session names that Discord says was written in and answers no message for", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [] }, (one) =>
        one.method === "GET" && one.path === `/channels/${THREAD}`
          ? {
              json: threadOf({
                last_message_id: idAt(HOUR),
                thread_metadata: { archived: true, locked: false },
                member: { id: THREAD, user_id: BOT },
              }),
            }
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([THREAD]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; not read: 1 it refused (no_messages)`,
    ]);
    await over(t);
  });

  it("asks of what lasted after the other places a pass has left, and names why in its last line", async () => {
    // Whichever status a door before Discord answers by, a redirect too: none carries a code of
    // Discord's. Nor does a number of Discord's that refuses whatever is asked, for now.
    for (const [status, message, code, why] of [
      [403, "Forbidden", undefined, "http_403"],
      [400, "Bad Request", undefined, "http_400"],
      [407, "Proxy Authentication Required", undefined, "http_407"],
      [302, "Found", undefined, "http_302"],
      [403, "internal network error", 40333, "request_blocked"],
    ] as const) {
      const t = begin({
        beats: true,
        kept: listened(),
        rest: discordOf({}, (asked) =>
          [0, 1, 2].some((n) => asked.path === `/channels/${placeAt(n)}/messages`)
            ? { status, json: { message, code } }
            : undefined,
        ),
      });
      await stand(
        t,
        serverOf({
          channels: Array.from({ length: 6 }, (_, n) => channelOf(placeAt(n), idAt(HOUR + n))),
        }),
      );
      await t.pass(10 * SECOND);
      // So many in a row end the pass: the three behind them were not asked of.
      expect(DISCORD_GAP_UNANSWERED).toBe(3);
      expect(swept(t), message).toEqual([0, 1, 2].map(placeAt));
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      // The next pass asks of those first, and of what lasted after them.
      expect(swept(t).slice(3), message).toEqual([3, 4, 5, 0, 1, 2].map(placeAt));
      for (let pass = 2; pass < GAP_PASSES; pass += 1) {
        await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      }
      expect(said(t).at(-1)).toBe(
        `${LINE}0 direct conversations, 3 channels and 0 threads, 0 wakes raised; not read: 3 Discord did not answer for (${why})`,
      );
      expect(t.kept.has(KEPT_BEHIND), message).toBe(false);
      await over(t);
    }
  });

  it("takes a place for one that lasted by its latest answer alone: answered otherwise since, it is asked of in its turn again, and the last line names no reason that holds no more", async () => {
    let pass = 0;
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({}, (asked) => {
        const first = asked.path === `/channels/${placeAt(0)}/messages`;
        if (!first && asked.path !== `/channels/${placeAt(1)}/messages`) {
          return undefined;
        }
        pass += first ? 1 : 0;
        // A door before Discord refuses the first once, with no code of Discord's; from then
        // on, as the second from the start, Discord answers that it cannot now.
        return first && pass === 1
          ? { status: 403, json: { message: "Forbidden" } }
          : { status: 503, json: { message: "Service Unavailable" } };
      }),
    });
    await stand(
      t,
      serverOf({ channels: [0, 1].map((n) => channelOf(placeAt(n), idAt(HOUR + n))) }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([0, 1].map(placeAt));
    // What lasted is asked of after the other.
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(swept(t).slice(2)).toEqual([1, 0].map(placeAt));
    // Answered otherwise at that pass, it lasted no more: in its turn again.
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(swept(t).slice(4)).toEqual([0, 1].map(placeAt));
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(said(t).at(-1)).toBe(
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; not read: 2 Discord did not answer for`,
    );
    await over(t);
  });

  it("takes a place that lasted for one that lasts no more once its read was answered, though it could not be judged, its server gone meanwhile: asked of in its turn at the next pass", async () => {
    let reads = 0;
    const slow = held();
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({}, (asked) => {
        if (asked.path === `/channels/${placeAt(1)}/messages`) {
          return { status: 503, json: { message: "Service Unavailable" } };
        }
        if (asked.path !== `/channels/${placeAt(0)}/messages`) {
          return undefined;
        }
        reads += 1;
        // A door before Discord refuses the first read, with no code of Discord's; the second
        // Discord is slow to answer, and answers.
        return reads === 1
          ? { status: 403, json: { message: "Forbidden" } }
          : reads === 2
            ? slow.next()
            : undefined;
      }),
    });
    const server = serverOf({
      channels: [0, 1].map((n) => channelOf(placeAt(n), idAt(HOUR + n))),
    });
    await stand(t, server);
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([0, 1].map(placeAt));
    // What lasted is asked of after the other. Discord says the server unavailable while it is
    // slow to answer for the place, so that the place is read and cannot be judged.
    for (let look = 0; look < 1300 && swept(t).length < 4; look += 1) {
      await t.pass(250);
    }
    expect(swept(t).slice(2)).toEqual([1, 0].map(placeAt));
    await t.event("GUILD_DELETE", { id: SERVER, unavailable: true });
    slow.answer();
    await t.pass(2 * SECOND);
    expect(said(t)).toHaveLength(2);
    // Its read was answered: it lasted no more, and is asked of in its turn once the server
    // is said again.
    await t.event("GUILD_CREATE", server);
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(swept(t).slice(4)).toEqual([0, 1].map(placeAt));
    await over(t);
  });

  it("keeps what Discord answered of a place whose server it did not say yet, and judges it by that once it did: no second question", async () => {
    const asked: string[] = [];
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (one) => {
        if (one.method !== "GET" || one.path !== `/channels/${THREAD}`) {
          return undefined;
        }
        asked.push(one.path);
        return {
          json: threadOf({
            guild_id: OTHER_SERVER,
            parent_id: OTHER_CHANNEL,
            last_message_id: idAt(HOUR),
            thread_metadata: { archived: true, locked: false },
            member: { id: THREAD, user_id: BOT },
          }),
        };
      }),
    });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(
      ready(1, {
        guilds: [
          { id: SERVER, unavailable: true },
          { id: OTHER_SERVER, unavailable: true },
        ],
      }),
    );
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.pass(DISCORD_SERVERS_WAIT_MS + 5 * SECOND);
    expect(asked).toHaveLength(1);
    expect(swept(t)).toEqual([]);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for, 1 server Discord did not say yet`,
    ]);
    await t.event(
      "GUILD_CREATE",
      serverOf({ id: OTHER_SERVER, channels: [channelOf(OTHER_CHANNEL, null)] }),
    );
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    // Judged by the answer kept: the thread is read, and Discord was asked of it once.
    expect(asked).toHaveLength(1);
    expect(swept(t)).toEqual([THREAD]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${OTHER_CHANNEL}:${THREAD}`]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("asks Discord first of the places the account said to follow, the latest said first, then of those it follows by itself, then of where a wake brought it from", async () => {
    const asked: string[] = [];
    const t = begin({
      beats: true,
      listens: () => [
        place(CHANNEL, placeAt(1), false, AT - 2 * DAY),
        place(CHANNEL, placeAt(2), false, AT - DAY),
        // Let go by the account's word: the sweep asks nothing of it.
        place(placeAt(3), undefined, true, AT - HOUR),
      ],
      kept: listened(3 * HOUR, {
        [broughtAs(placeAt(4))]: idAt(5 * HOUR),
        [followedAs(placeAt(5))]: idAt(6 * HOUR),
        [broughtAs(placeAt(6))]: idAt(4 * HOUR),
      }),
      rest: discordOf({}, (one) => {
        const of = /^\/channels\/([0-9]+)$/.exec(one.path)?.[1];
        if (one.method !== "GET" || of === undefined) {
          return undefined;
        }
        asked.push(of);
        return { status: 404, json: { code: 10003, message: "Unknown Channel" } };
      }),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(asked).toEqual([2, 1, 5, 6, 4].map(placeAt));
    await over(t);
  });

  it("says how many of the messages said before were said to the agent where none of them fits in the wake", async () => {
    const lines = (count: number, line: string): string =>
      Array.from({ length: count }, () => line).join("\n");
    // What the waking message answers, written long before the gap: the wake carries it apart.
    const answered = typed({ id: idAt(5 * HOUR), content: lines(250, "z") });
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [CHANNEL]: [
          // Said to the agent too, and of so many short lines that it fits in no room left.
          wrote(CHANNEL, 2 * HOUR, { ...naming, content: `${lines(260, "y")}\n<@${BOT}>` }),
          // A message that names the account, of so many short lines that it and the one it
          // answers take nearly all a wake holds: each line begins as a line of a signal's
          // text does.
          wrote(CHANNEL, HOUR, {
            ...naming,
            content: `<@${BOT}>\n${lines(1000, "ab")}`,
            message_reference: { message_id: idAt(5 * HOUR) },
            referenced_message: answered,
          }),
        ],
      }),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(HOUR)}`]);
    expect(t.lines().filter((line) => line.startsWith("# Said there before it"))).toEqual([
      `# Said there before it: 1 message, none of which fits in this wake, and 1 of those messages was said to you as the one that woke you was: console agent messages discord:${CHANNEL} --limit 20`,
    ]);
    // The room left is some three hundred characters short of that message cut as short as
    // one is carried.
    await over(t);
  });
  it("reads a thread the account follows whose membership nothing said yet before a channel written in later", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [followedAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({}, (asked) =>
        asked.path === `/channels/${THREAD}`
          ? { json: threadOf({ last_message_id: idAt(HOUR), member: { user_id: BOT } }) }
          : undefined,
      ),
    });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    t.socket().say(
      dispatch("GUILD_CREATE", serverOf({ channels: [channelOf(CHANNEL, idAt(30 * MINUTE))] }), 2),
    );
    // The thread came back while nothing listened: its update names no member of the bot's.
    t.socket().say(dispatch("THREAD_UPDATE", threadOf({ last_message_id: idAt(HOUR) }), 3));
    await t.settle();
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([THREAD, CHANNEL]);
    await over(t);
  });

  it("counts the servers a session named past the hundred the source keeps apart, and lets the gap go without waiting for them", async () => {
    const servers = Array.from({ length: 102 }, (_, n) =>
      String(800_000_000_000_001_000n + BigInt(n)),
    );
    const t = begin({ beats: true, kept: listened(), rest: discordOf({}) });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready(1, { guilds: servers.map((id) => ({ id, unavailable: true })) }));
    for (const [at, id] of servers.entries()) {
      t.socket().say(dispatch("GUILD_CREATE", serverOf({ id, channels: [] }), at + 2));
    }
    await t.settle();
    await t.pass(DISCORD_SERVERS_WAIT_MS + 5 * SECOND);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; not read: 2 servers past what the source keeps`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("counts no pass while no session stands: a read that left something goes on at the session that stands next, with the passes it had left", async () => {
    const t = begin({
      beats: true,
      // The console takes no wake.
      takes: () => false,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(said(t)).toHaveLength(1);
    // Discord takes the session no more, and none stands for an hour: no pass begins, though
    // the source holds its calls still, and none is spent.
    t.socket().say({ op: 9, d: false });
    await t.pass(HOUR);
    expect(t.raised).toHaveLength(1);
    expect(said(t)).toHaveLength(1);
    expect(t.kept.get(KEPT_BEHIND)).toBe(String(AT - 3 * HOUR));
    // A session stands again: the second pass of the four, at once.
    await standsAgain(t);
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(2);
    expect(said(t).some((line) => line.includes("got no wake"))).toBe(false);
    // The fourth is the read's last, two passes on, and says so once.
    await t.pass(2 * GAP_AGAIN_MS + 20 * SECOND);
    expect(said(t).filter((line) => line.includes("got no wake"))).toHaveLength(1);
    await over(t);
  });

  it("reads a channel for the gather that a read after a gap owes its wake once no session stands: the gathering raises what was said to the agent there, and the read that follows raises nothing twice", async () => {
    const server = serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] });
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: () => [place(CHANNEL, undefined, false, AT - DAY)],
      kept: listened(3 * HOUR, {
        // Noted in a channel followed, and due to be handed over since before the gap.
        [KEPT_GATHERED]: String(AT - HOUR),
        [freshAs(CHANNEL)]: idAt(2 * HOUR),
      }),
      // The console takes no wake at first.
      takes: (before) => before > 0,
      rest: discordOf({
        [CHANNEL]: [
          wrote(CHANNEL, 2 * HOUR, { content: "Standup at ten." }),
          wrote(CHANNEL, HOUR, naming),
        ],
      }),
    });
    /** The reads of a hand-over: they ask for the latest, and name no message to read before. */
    const gathers = (): number =>
      t.asked.filter(
        (one) =>
          one.method === "GET" &&
          one.path === `/channels/${CHANNEL}/messages` &&
          one.query.before === undefined,
      ).length;
    await stand(t, server);
    await t.pass(3 * MINUTE);
    // The wake of the mention was not taken, and the place is owed it: no hand-over reads there.
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(HOUR)}`]);
    expect(gathers()).toBe(0);
    // Discord takes the session no more, and none stands after it: no pass of the read begins,
    // and nothing is owed to it meanwhile.
    t.socket().say({ op: 9, d: false });
    await t.pass(30 * MINUTE);
    expect(gathers()).toBeGreaterThan(0);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(HOUR)}`,
      `discord:${CHANNEL}:${idAt(HOUR)}`,
    ]);
    // Raised by the gathering, which knows of no while in which nothing listened.
    expect(t.lines(1)[1]).toMatch(/^# Written .* ago: it reaches you late$/);
    expect(t.lines(1).join("\n")).toContain("> Standup at ten.");
    // A session stands again: the read goes on, and finds that the message woke.
    await standsAgain(t, server);
    await t.pass(GAP_AGAIN_MS + 3 * MINUTE);
    expect(t.raised).toHaveLength(2);
    await over(t);
  });

  it("counts a wake that comes back unread among those one pass tries", async () => {
    const places = Array.from({ length: GAP_WAKES + 2 }, (_, n) => placeAt(n));
    const t = begin({
      beats: true,
      kept: listened(
        3 * HOUR,
        Object.fromEntries(places.map((one) => [directAs(one), idAt(5 * HOUR)])),
      ),
      rest: discordOf(
        Object.fromEntries(places.map((one, n) => [one, [wrote(one, 2 * HOUR - n * SECOND)]])),
        // The sweep's own pages are answered, and never the read a wake makes of what was said before.
        (asked) =>
          asked.method === "GET" &&
          asked.path.endsWith("/messages") &&
          asked.query.limit !== String(DISCORD_READ_MOST)
            ? { status: 503, json: {} }
            : undefined,
      ),
    });
    await stand(t);
    // Until the first pass said its line.
    for (let look = 0; look < 200 && said(t).length === 0; look += 1) {
      await t.pass(5 * SECOND);
    }
    const tried = new Set(
      t.asked
        .filter(
          (one) => one.path.endsWith("/messages") && one.query.limit !== String(DISCORD_READ_MOST),
        )
        .map((one) => one.path.split("/")[2]),
    );
    expect(tried.size).toBe(GAP_WAKES);
    expect(t.raised).toHaveLength(0);
    expect(said(t)[0]).toContain(`${GAP_WAKES + 2} wakes not raised yet`);
    await over(t);
  });

  it("begins no gap again for a wake the console took in none of the four passes", async () => {
    const t = begin({
      beats: true,
      // The console takes no wake.
      takes: () => false,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }),
    });
    await stand(t);
    await t.pass(GAP_PASSES * GAP_AGAIN_MS);
    expect(t.raised).toHaveLength(GAP_PASSES);
    expect(said(t).at(-1)).toContain("1 place said to the agent got no wake");
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    const read = swept(t).length;
    // Let go: nothing is read for it again, and nothing raised.
    await t.pass(3 * HOUR);
    expect(t.raised).toHaveLength(GAP_PASSES);
    expect(swept(t)).toHaveLength(read);
    await over(t);
  });

  it("raises nothing for a message marked as one that woke while the gap is read, though the name kept of its wake is gone", async () => {
    const t = begin({
      beats: true,
      // A runner before this one raised its wake in the middle of the read, and two thousand
      // names were kept since: the mark alone says that it woke.
      kept: listened(3 * HOUR, {
        [directAs(DIRECT)]: idAt(5 * HOUR),
        [KEPT_BEHIND]: String(AT - 3 * HOUR),
        [`late:${idAt(2 * HOUR)}`]: "woke",
      }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([DIRECT]);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 0 threads, 0 wakes raised`,
    ]);
    await over(t);
  });

  it("takes nothing an answer holds of after the moment the read ends at, whatever it was asked before", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      // Whatever it is asked before, Discord answers both: one of the gap, and one written two
      // minutes after the session stood, which is the session's own to bring.
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${DIRECT}/messages`
          ? {
              json:
                asked.query.limit === String(DISCORD_READ_MOST)
                  ? [
                      wrote(DIRECT, -2 * MINUTE, { content: "After." }),
                      wrote(DIRECT, 2 * HOUR, { content: "Before." }),
                    ]
                  : [],
            }
          : undefined,
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(t.lines().join("\n")).toContain("> Before.");
    expect(t.lines().join("\n")).not.toContain("After.");
    expect(t.kept.has(carriedAs(idAt(-2 * MINUTE)))).toBe(false);
    await over(t);
  });

  it("holds a read for a short limit and leaves its place to the next pass at a long one that follows", async () => {
    let asked = 0;
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf({ [DIRECT]: [wrote(DIRECT, 2 * HOUR)] }, (one) => {
        if (one.path !== `/channels/${DIRECT}/messages` || asked >= 2) {
          return undefined;
        }
        asked += 1;
        return {
          status: 429,
          json: {
            message: "You are being rate limited.",
            retry_after: asked === 1 ? 2 : 120,
          },
        };
      }),
    });
    await stand(t);
    await t.pass(SECOND);
    // Held for the two seconds Discord named, then asked again.
    expect(swept(t)).toEqual([DIRECT]);
    await t.pass(9 * SECOND);
    expect(swept(t)).toEqual([DIRECT, DIRECT]);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`,
    ]);
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    await over(t);
  });

  it("raises a late wake at once, with how many were said to the agent, where Discord refuses its read of what was said before", async () => {
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        { [DIRECT]: [wrote(DIRECT, 2 * HOUR), wrote(DIRECT, HOUR)] },
        // The sweep's own pages are answered, and the wake's read is refused, with a code of Discord's.
        (asked) =>
          asked.method === "GET" &&
          asked.path === `/channels/${DIRECT}/messages` &&
          asked.query.limit !== String(DISCORD_READ_MOST)
            ? { status: 403, json: { code: 50001, message: "Missing Access" } }
            : undefined,
      ),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(t.lines()).toContain(
      `# What was said there before it could not be read (missing_access). Of it, 1 message was said to you as the one that woke you was: console agent messages discord:${DIRECT} --limit 20`,
    );
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    // Counted in the wake and not carried: told with the command that reads it, and kept so in
    // the one name of its place.
    expect(t.kept.get(toldAs(DIRECT))).toBe(`${idAt(2 * HOUR)}-${idAt(2 * HOUR)}`);
    await over(t);
  });

  it("raises the place's wake for an earlier message of the gap where the latest there woke by its own event and could not read what was said before it", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf(
        { [CHANNEL]: [wrote(CHANNEL, HOUR, naming), wrote(CHANNEL, -200, naming)] },
        // The read of what was said before the message heard on the session is refused.
        (asked) =>
          asked.method === "GET" &&
          asked.path === `/channels/${CHANNEL}/messages` &&
          asked.query.before === idAt(-200)
            ? { status: 403, json: { code: 50001, message: "Missing Access" } }
            : undefined,
      ),
    });
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), ...naming }));
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(-200)}`]);
    await t.pass(10 * SECOND);
    // The latest there woke, and carried nothing: the earlier one is owed its wake still.
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(-200)}`,
      `discord:${CHANNEL}:${idAt(HOUR)}`,
    ]);
    expect(t.lines(1)).toContain(`# ${late("1 hour")}`);
    await over(t);
  });

  it("leaves the wake of a place to the message before one that is found woken as its turn comes, by its own event meanwhile, and counts that for no try of the pass", async () => {
    const others = Array.from({ length: GAP_WAKES - 1 }, (_, n) => placeAt(n));
    const page = held();
    const slow = held();
    const t = begin({
      beats: true,
      kept: listened(
        3 * HOUR,
        Object.fromEntries([...others, DIRECT].map((one) => [directAs(one), idAt(5 * HOUR)])),
      ),
      rest: discordOf(
        {
          ...Object.fromEntries(
            others.map((one, n) => [one, [wrote(one, 2 * HOUR - (n + 1) * SECOND)]]),
          ),
          [DIRECT]: [wrote(DIRECT, HOUR), wrote(DIRECT, -200)],
        },
        // Discord is slow to answer the page of the read there, and then to refuse the read of
        // what was said before the message heard on the session.
        (asked) => {
          if (asked.method !== "GET" || asked.path !== `/channels/${DIRECT}/messages`) {
            return undefined;
          }
          if (asked.query.limit === String(DISCORD_READ_MOST)) {
            return page.next();
          }
          const first = asked.query.before === idAt(-200) ? slow.next() : undefined;
          return first === undefined
            ? undefined
            : { ...first, status: 403, json: { code: 50001, message: "Missing Access" } };
        },
      ),
    });
    await stand(t);
    expect(swept(t)).toEqual([DIRECT]);
    // Heard on the session while the read waits for its page: its wake is on its way, and
    // reads still.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-200), channel_id: DIRECT, guild_id: undefined }),
    );
    // The page holds both messages, and the read takes the later for the place's wake, which
    // waits its turn behind the wake of the event.
    page.answer();
    await t.settle();
    expect(t.raised).toHaveLength(0);
    slow.answer();
    await t.pass(MINUTE);
    // The event's wake went up first and carried nothing of what was said before: the place's
    // wake is the earlier message's, late, and the later one woke by itself.
    expect(t.raised.slice(0, 2).map((wake) => wake.key)).toEqual([
      `discord:${DIRECT}`,
      `discord:${DIRECT}`,
    ]);
    expect(t.lines(0).some((line) => line.includes("it reaches you late"))).toBe(false);
    expect(t.lines(1)[1]).toBe(`# ${late("1 hour")}`);
    // The message found woken was no try: as many wakes as one pass raises went up, this
    // place's among them, and nothing is left to the next.
    expect(t.raised).toHaveLength(GAP_WAKES + 1);
    expect(said(t)).toEqual([
      `${LINE}${GAP_WAKES} direct conversations, 0 channels and 0 threads, ${GAP_WAKES} wakes raised`,
    ]);
    await over(t);
  });

  it("tries a place whose wake could not read what was said before it once a pass", async () => {
    const reads: string[] = [];
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        { [DIRECT]: [wrote(DIRECT, 2 * HOUR), wrote(DIRECT, HOUR)] },
        // The sweep's own pages are answered, and the wake's read is not, for now.
        (asked) => {
          if (
            asked.method !== "GET" ||
            asked.path !== `/channels/${DIRECT}/messages` ||
            asked.query.limit === String(DISCORD_READ_MOST)
          ) {
            return undefined;
          }
          reads.push(asked.path);
          return { status: 503, json: {} };
        },
      ),
    });
    await stand(t);
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(0);
    expect(reads).toHaveLength(1);
    await over(t);
  });

  it("raises nothing for what was written in a thread before the bot joined it, where Discord says when it joined", async () => {
    // Added to the thread an hour ago, in the gap.
    const member = { id: THREAD, user_id: BOT, join_timestamp: new Date(AT - HOUR).toISOString() };
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 2 * HOUR, { content: "Before you came." }),
          wrote(THREAD, 90 * MINUTE, { content: "Still before." }),
        ],
      }),
    });
    await stand(
      t,
      serverOf({ threads: [threadOf({ member, last_message_id: idAt(90 * MINUTE) })] }),
    );
    await t.pass(10 * SECOND);
    expect(swept(t)).toEqual([THREAD]);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 1 thread, 0 wakes raised`,
    ]);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    await over(t);
  });

  it("wakes for what was written in such a thread after the bot joined it, with what was written before as information and not as said to the agent too", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: new Date(AT - HOUR).toISOString() };
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 2 * HOUR, { content: "Before you came." }),
          wrote(THREAD, 30 * MINUTE, { content: "And now?" }),
        ],
      }),
    });
    await stand(
      t,
      serverOf({ threads: [threadOf({ member, last_message_id: idAt(30 * MINUTE) })] }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines()).toContain("> And now?");
    expect(t.lines()).toContain("> Before you came.");
    expect(t.lines().some((line) => line.endsWith(", said to you too"))).toBe(false);
    await over(t);
  });

  /** A thread as a session says it, none the bot is a member of, written in last at the message named. */
  const begunIn = (last: unknown) => serverOf({ threads: [threadOf({ last_message_id: last })] });
  const WHERE = `in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD}`;
  const LET_GO = `(let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`;
  const JOIN = `PUT /channels/${THREAD}/thread-members/@me`;
  /** The source's own lines of a wake, without how an answer is sent. */
  const says = (t: Running, n = 0): string[] =>
    t.lines(n).filter((line) => line.startsWith("# ") && !line.startsWith("# To answer there"));
  /** The conversations a sweep reads first, each answered a while after it is asked for: the threads come after them. */
  const slowly = (many: number, ms: number) => {
    const first = Array.from({ length: many }, (_, n) => placeAt(900 + n));
    return {
      kept: listened(
        3 * HOUR,
        Object.fromEntries(first.map((one) => [directAs(one), idAt(5 * HOUR)])),
      ),
      once: (t: () => Running, asked: AskedOfDiscord): DiscordAnswer | undefined =>
        asked.query.limit === String(DISCORD_READ_MOST) && !asked.path.includes(THREAD)
          ? { once: t().host.wait(ms, new AbortController().signal) }
          : undefined,
    };
  };

  it("takes the plain messages of a thread after a mention that has the bot join it for the agent's, as heard live, and tells of all of it in the one wake there", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [
          // Before anything there was said to the agent: nobody's, and what led up to it.
          wrote(THREAD, 150 * MINUTE, { content: "One before." }),
          wrote(THREAD, 2 * HOUR, naming),
          wrote(THREAD, 90 * MINUTE, { content: "One after." }),
          wrote(THREAD, HOUR, { content: "Two after." }),
        ],
      }),
    });
    // A thread the bot is no member of, as the session says it.
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(10 * SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(says(t)).toEqual([
      `# A message in a thread you follow ${WHERE} ${LET_GO}`,
      `# ${late("1 hour")}`,
      `# Said there before it: 3 messages, the oldest first. Information, whoever wrote them${TOO}`,
      `# 1 hour before it, from the account ${TOM}`,
      `# 1 hour before it, from the account ${TOM}, said to you too`,
      `# 30 minutes before it, from the account ${TOM}, said to you too`,
    ]);
    expect(t.lines()).toContain("> Two after.");
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    // Read once, from its latest message: no page of it is asked for from the moment the session stood.
    expect(read(t)).toEqual([`${THREAD} undefined`]);
    // What is written there from then on wakes the agent, and carries nothing of it again.
    await t.pass(MINUTE);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-MINUTE), channel_id: THREAD, content: "And now?" }),
    );
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(2);
    expect(t.lines(1).join("\n")).not.toContain("after.");
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await over(t);
  });

  it("has the bot join a thread it was named in during a gap where a later call of a role is what wakes there, and says that the account follows it from there on", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 2 * HOUR, naming),
          wrote(THREAD, HOUR, { content: `<@&${ROLE}> all of you`, mention_roles: [ROLE] }),
        ],
      }),
    });
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(10 * SECOND);
    expect(says(t).slice(0, 1)).toEqual([
      `# A call of a role you hold ${WHERE}, which you follow from here on: what is written there wakes you ${LET_GO}`,
    ]);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    // As the wake says: what is written there wakes the agent.
    await t.pass(20 * SECOND);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-30 * SECOND), channel_id: THREAD, content: "so, when?" }),
    );
    expect(t.raised).toHaveLength(2);
    await over(t);
  });

  it("has the bot join a thread it was named in during a gap where a call heard since told of the mention, and no wake is owed there", async () => {
    const said = [wrote(THREAD, 2 * HOUR, naming)];
    const t = begin({ beats: true, kept: listened(), rest: discordOf({ [THREAD]: said }) });
    await stand(t, begunIn(idAt(2 * HOUR)));
    // A call of a role the bot holds, heard before the read comes to the thread: its wake tells
    // of the mention, of which the read then owes none.
    const call = {
      id: idAt(0, 5),
      channel_id: THREAD,
      content: `<@&${ROLE}> all of you`,
      mention_roles: [ROLE],
    };
    said.push(typed({ ...call, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(call));
    await t.pass(30 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(says(t)).toContain(`# 2 hours before it, from the account ${TOM}, said to you too`);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-31 * SECOND), channel_id: THREAD, content: "so, when?" }),
    );
    expect(t.raised).toHaveLength(2);
    expect(says(t, 1)[0]).toBe(`# A message in a thread you follow ${WHERE} ${LET_GO}`);
    await over(t);
  });

  it.each([
    ["ten seconds", 10 * SECOND],
    ["a minute and a half, past the moment the read of any other place ends at,", 90 * SECOND],
  ])(
    "wakes for a plain message heard %s after the session stood, in a thread a mention of the gap has the bot join, once the read reaches it",
    async (_, after) => {
      const said = [wrote(THREAD, 2 * HOUR, naming)];
      const slow = slowly(90, 1500);
      const t: Running = begin({
        beats: true,
        kept: slow.kept,
        rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
      });
      await stand(t, begunIn(idAt(2 * HOUR)));
      await t.pass(after);
      const plain = { id: idAt(-after, 3), channel_id: THREAD, content: "and by noon, please" };
      said.push(typed({ ...plain, guild_id: undefined }));
      await t.event("MESSAGE_CREATE", typed(plain));
      // Nobody's as it is heard: nothing says yet that the account was named there.
      expect(t.raised).toEqual([]);
      await t.pass(10 * MINUTE);
      expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
      expect(t.lines()).toContain("> and by noon, please");
      expect(says(t)).toContain(`# 2 hours before it, from the account ${TOM}, said to you too`);
      // It was heard, so no while in which nothing listened is why it comes late, but for the
      // minute after such a while, in which the two clocks may differ.
      expect(says(t)[1]?.endsWith("ago: it reaches you late")).toBe(after > MINUTE);
      expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
      await over(t);
    },
  );

  it("wakes for a plain message written while the page of a thread was on its way, which the page does not hold", async () => {
    const said = [wrote(THREAD, 2 * HOUR, naming)];
    const page = held();
    const t = begin({
      beats: true,
      kept: listened(),
      rest: (asked) => {
        // What the page holds is what stood there as it was asked for.
        const answer = discordOf({ [THREAD]: [...said] })(asked);
        return asked.path === `/channels/${THREAD}/messages` && asked.query.limit === "100"
          ? { ...answer, ...page.next() }
          : answer;
      },
    });
    await stand(t, begunIn(idAt(2 * HOUR)));
    await t.pass(SECOND);
    expect(read(t)).toEqual([`${THREAD} undefined`]);
    const plain = { id: idAt(-SECOND), channel_id: THREAD, content: "and by noon, please" };
    said.push(typed({ ...plain, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(plain));
    await t.pass(2 * SECOND);
    expect(t.raised).toEqual([]);
    page.answer();
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(t.lines()).toContain("> and by noon, please");
    expect(says(t)).toContain(`# 2 hours before it, from the account ${TOM}, said to you too`);
    await over(t);
  });

  it("tells of the plain messages after a mention of the gap as said to the agent too, where a second mention heard before the read wakes it", async () => {
    const said = [
      wrote(THREAD, 2 * HOUR, naming),
      ...Array.from({ length: 14 }, (_, n) =>
        wrote(THREAD, HOUR - n * MINUTE, { content: `reply ${n}` }),
      ),
    ];
    const slow = slowly(3, 1500);
    const t: Running = begin({
      beats: true,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
    });
    await stand(t, begunIn(idAt(47 * MINUTE)));
    await t.pass(2 * SECOND);
    const second = { id: idAt(-2 * SECOND), channel_id: THREAD, ...naming };
    said.push(typed({ ...second, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(second));
    await t.pass(2 * MINUTE);
    // The fifteen of the gap are told of in the one wake: those it carries by their lines, and the rest in its heading.
    expect(t.raised).toHaveLength(1);
    const lines = says(t);
    const marked = lines.filter((line) => line.endsWith(", said to you too")).length;
    expect(marked).toBeGreaterThan(0);
    expect(lines.join("\n")).toContain(`Of the rest, ${15 - marked} `);
    await over(t);
  });

  it("takes the plain messages after a message of the account's own in a gap for the agent's, in a thread the bot was no member of", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 150 * MINUTE, { content: "Anyone?" }),
          wrote(THREAD, 2 * HOUR, { author: { id: BOT, bot: true }, content: "I will look." }),
          wrote(THREAD, HOUR, { content: "Thanks. When?" }),
        ],
      }),
    });
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(t.lines()).toContain("> Thanks. When?");
    expect(t.lines().join("\n")).not.toContain("said to you too: ");
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await over(t);
  });

  it("takes nothing of a thread for the agent's by a mention from before the word that let the thread go, and all that stands after a later one", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      listens: () => [place(CHANNEL, THREAD, true, AT - 100 * MINUTE)],
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 2 * HOUR, naming),
          wrote(THREAD, 110 * MINUTE, { content: "After the first." }),
          wrote(THREAD, 90 * MINUTE, { content: "After the word." }),
          wrote(THREAD, HOUR, naming),
          wrote(THREAD, 30 * MINUTE, { content: "After the second." }),
        ],
      }),
    });
    await stand(t, begunIn(idAt(30 * MINUTE)));
    await t.pass(10 * SECOND);
    expect(t.raised).toHaveLength(1);
    expect(t.lines()).toContain("> After the second.");
    // The two mentions were said to the agent whatever its word says, and of the rest nothing before the second.
    expect(says(t).slice(2)).toEqual([
      `# Said there before it: 4 messages, the oldest first. Information, whoever wrote them${TOO}`,
      `# 1 hour before it, from the account ${TOM}, said to you too`,
      `# 1 hour before it, from the account ${TOM}`,
      `# 1 hour before it, from the account ${TOM}`,
      `# 30 minutes before it, from the account ${TOM}, said to you too`,
    ]);
    await over(t);
  });

  it("claims no following of a thread Discord refuses the bot for good, and takes what is written there next for nobody's", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf(
        {
          [THREAD]: [
            wrote(THREAD, 2 * HOUR, naming),
            wrote(THREAD, HOUR, { content: "One after." }),
          ],
        },
        (asked) =>
          asked.method === "PUT"
            ? { status: 403, json: { code: 50001, message: "Missing Access" } }
            : undefined,
      ),
    });
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(10 * SECOND);
    expect(says(t)[0]).toBe(`# A message after one of yours or one that names you ${WHERE}`);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-10 * SECOND), channel_id: THREAD, content: "And now?" }),
    );
    await t.pass(MINUTE);
    expect(t.raised).toHaveLength(1);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await over(t);
  });

  it("wakes for what is written in a thread whose join Discord does not take for now, over a session begun anew too, and joins it once Discord does", async () => {
    let down = true;
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [THREAD]: [wrote(THREAD, 2 * HOUR, naming)] }, (asked) =>
        asked.method === "PUT" && down ? { status: 503, json: {} } : undefined,
      ),
    });
    await stand(t, begunIn(idAt(2 * HOUR)));
    await t.pass(10 * SECOND);
    expect(says(t)[0]).toBe(`# A mention ${WHERE}`);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-10 * SECOND), channel_id: THREAD, content: "And now?" }),
    );
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(2);
    expect(says(t, 1)[0]).toBe(`# A message after one of yours or one that names you ${WHERE}`);
    // A session begun anew, whose list of threads names no member of the bot's still.
    t.socket().say({ op: 9, d: false });
    await standsAgain(t, begunIn(idAt(-10 * SECOND)));
    await t.pass(SECOND);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: snowflakeAt(t.now()), channel_id: THREAD, content: "And then?" }),
    );
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(3);
    // Tried again by itself, with nothing written there.
    down = false;
    const asked = t.asks().filter((one) => one === JOIN).length;
    await t.pass(2 * MINUTE);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(asked + 1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: snowflakeAt(t.now()), channel_id: THREAD, content: "At last." }),
    );
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(4);
    expect(says(t, 3)[0]).toBe(`# A message in a thread you follow ${WHERE} ${LET_GO}`);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(asked + 1);
    await over(t);
  });

  it("follows an archived thread it was named in during a gap once somebody brings it back", async () => {
    const archived = { archived: true, locked: false };
    const back = { archived: false, locked: false };
    const thread = (thread_metadata: object) =>
      threadOf({ last_message_id: idAt(2 * HOUR), thread_metadata });
    let shut = true;
    const t = begin({
      beats: true,
      // A thread the account wrote in long ago, which the session names no more.
      kept: listened(3 * HOUR, { [followedAs(THREAD)]: idAt(5 * DAY) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, 2 * HOUR, naming)] }, (asked) =>
        asked.path === `/channels/${THREAD}`
          ? { json: thread(archived) }
          : asked.method === "PUT" && shut
            ? { status: 400, json: { code: 50083, message: "Thread is archived" } }
            : undefined,
      ),
    });
    await stand(t);
    await t.pass(MINUTE);
    expect(says(t)[0]).toBe(`# A mention ${WHERE}`);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    // Somebody writes there: the thread is none that is archived any more, and the message is the agent's.
    shut = false;
    await t.event("THREAD_UPDATE", thread(back));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-MINUTE), channel_id: THREAD, content: "And now?" }),
    );
    await t.pass(SECOND);
    expect(t.raised).toHaveLength(2);
    expect(says(t, 1)[0]).toBe(`# A message in a thread you follow ${WHERE} ${LET_GO}`);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(2);
    await over(t);
  });

  it("raises nothing at the read for what the session brought before the bot was called what it names, in a thread it is no member of", async () => {
    const said = [wrote(THREAD, 2 * HOUR, { content: "Lunch?" })];
    const slow = slowly(90, 1500);
    const t: Running = begin({
      beats: true,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
    });
    await stand(
      t,
      serverOf({
        threads: [threadOf({ last_message_id: idAt(2 * HOUR) })],
        members: [{ user: { id: BOT }, roles: [] }],
      }),
    );
    await t.pass(90 * SECOND);
    const call = {
      id: idAt(-90 * SECOND),
      channel_id: THREAD,
      content: `<@&${ROLE}> all of you`,
      mention_roles: [ROLE],
    };
    said.push(typed({ ...call, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(call));
    // The role is the bot's a moment after: the call was none of its.
    await t.event("GUILD_MEMBER_UPDATE", {
      guild_id: SERVER,
      user: { id: BOT },
      roles: [ROLE],
    });
    await t.pass(10 * MINUTE);
    expect(read(t)).toContain(`${THREAD} undefined`);
    expect(t.raised).toEqual([]);
    await over(t);
  });

  it("wakes for a plain message heard after a mention of the gap in a thread somebody added the bot to since", async () => {
    const said = [wrote(THREAD, 2 * HOUR, naming)];
    const slow = slowly(90, 1500);
    const t: Running = begin({
      beats: true,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
    });
    await stand(t, begunIn(idAt(2 * HOUR)));
    await t.pass(90 * SECOND);
    const plain = { id: idAt(-90 * SECOND), channel_id: THREAD, content: "and by noon, please" };
    said.push(typed({ ...plain, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(plain));
    await t.pass(SECOND);
    await t.event("THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      added_members: [
        { user_id: BOT, join_timestamp: new Date(t.now()).toISOString().replace("Z", "+00:00") },
      ],
    });
    expect(t.raised).toEqual([]);
    await t.pass(10 * MINUTE);
    expect(t.raised).toHaveLength(1);
    expect(t.lines()).toContain("> and by noon, please");
    expect(says(t)).toContain(`# 2 hours before it, from the account ${TOM}, said to you too`);
    expect(t.asks()).not.toContain(JOIN);
    await over(t);
  });

  it("reads a thread the account follows from a message on among the first of the next gap, though the bot has yet to join it", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({ [THREAD]: [wrote(THREAD, 2 * HOUR, naming)] }, (asked) =>
        asked.method === "PUT" ? { status: 503, json: {} } : undefined,
      ),
    });
    await stand(t, begunIn(idAt(2 * HOUR)));
    await t.pass(15 * MINUTE);
    const had = swept(t).length;
    t.socket().say({ op: 9, d: false });
    await t.pass(MINUTE);
    const [thread, channel] = [snowflakeAt(t.now() - 40 * SECOND), snowflakeAt(t.now() - 1)];
    await standsAgain(
      t,
      serverOf({
        channels: [channelOf(CHANNEL, null), channelOf(OTHER_CHANNEL, channel)],
        threads: [threadOf({ last_message_id: thread })],
      }),
    );
    await t.pass(MINUTE);
    expect(swept(t).slice(had)).toEqual([THREAD, OTHER_CHANNEL]);
    await over(t);
  });

  it("has the bot join a thread the account wrote in during a gap where nothing stands after its message", async () => {
    const t = begin({
      beats: true,
      kept: listened(),
      rest: discordOf({
        [THREAD]: [wrote(THREAD, 2 * HOUR, { author: { id: BOT, bot: true }, content: "Noted." })],
      }),
    });
    await stand(t, begunIn(idAt(2 * HOUR)));
    await t.pass(10 * SECOND);
    expect(t.raised).toEqual([]);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-10 * SECOND), channel_id: THREAD, content: "And now?" }),
    );
    expect(t.raised).toHaveLength(1);
    await over(t);
  });

  it("tells of the plain messages after one of the account's own in a gap as said to the agent too, where a mention heard before the read wakes it", async () => {
    const said = [
      wrote(THREAD, 2 * HOUR, { author: { id: BOT, bot: true }, content: "I will look." }),
      wrote(THREAD, HOUR, { content: "Thanks. When?" }),
    ];
    const slow = slowly(3, 1500);
    const t: Running = begin({
      beats: true,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
    });
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(2 * SECOND);
    const second = { id: idAt(-2 * SECOND), channel_id: THREAD, ...naming };
    said.push(typed({ ...second, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(second));
    await t.pass(2 * MINUTE);
    expect(t.raised).toHaveLength(1);
    expect(says(t)).toContain(`# 1 hour before it, from the account ${TOM}, said to you too`);
    await over(t);
  });

  it("tells of nothing as said to the agent for a message of its own from before the gap, in a thread the bot was taken out of since, where a mention heard before the read wakes it", async () => {
    const met = 3 * HOUR + 20 * SECOND;
    const said = [
      wrote(THREAD, met, { author: { id: BOT, bot: true }, content: "I will look." }),
      wrote(THREAD, HOUR, { content: "We go on without it." }),
    ];
    const slow = slowly(3, 1500);
    const t: Running = begin({
      beats: true,
      kept: new Map([...slow.kept, [followedAs(THREAD), idAt(met)]]),
      rest: discordOf({ [THREAD]: said }, (asked) => slow.once(() => t, asked)),
    });
    await stand(t, begunIn(idAt(HOUR)));
    await t.pass(2 * SECOND);
    const second = { id: idAt(-2 * SECOND), channel_id: THREAD, ...naming };
    said.push(typed({ ...second, guild_id: undefined }));
    await t.event("MESSAGE_CREATE", typed(second));
    await t.pass(2 * MINUTE);
    expect(swept(t)).toContain(THREAD);
    expect(t.raised).toHaveLength(1);
    expect(says(t)).toContain(`# 1 hour before it, from the account ${TOM}`);
    expect(says(t).join("\n")).not.toContain("said to you too");
    await over(t);
  });

  it("says of nothing written before the mention that has the bot join that it was said to the agent, where Discord answered the join, has not said the membership yet, and its clock is ahead of the machine's", async () => {
    const slow = slowly(4, 3000);
    const said: Record<string, unknown>[] = [];
    let unread = 1;
    const t: Running = begin({
      beats: true,
      ahead: 40 * SECOND,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: said }, (asked) =>
        asked.path === `/channels/${THREAD}/messages` && unread-- > 0
          ? { status: 500, json: {} }
          : slow.once(() => t, asked),
      ),
    });
    await stand(t, begunIn(null));
    // By Discord's clock, forty seconds on: the first before anything there was the agent's.
    for (const [ago, over] of [
      [42, { content: "Nobody's yet." }],
      [44, naming],
      [46, naming],
    ] as const) {
      const one = { id: idAt(-ago * SECOND), channel_id: THREAD, ...over };
      said.push(typed({ ...one, guild_id: undefined }));
      await t.pass(2 * SECOND);
      await t.event("MESSAGE_CREATE", typed(one));
    }
    await t.pass(SECOND);
    expect(t.asks()).toContain(JOIN);
    expect(t.raised).toHaveLength(2);
    expect(says(t, 1).join("\n")).toContain("Said there before it: 1 message");
    expect(says(t, 1).join("\n")).not.toContain("said to you too");
    await over(t);
  });

  it("does not take a thread for read that answers no message at all, though the last written there was heard on the session", async () => {
    const slow = slowly(90, 1500);
    const t: Running = begin({
      beats: true,
      kept: slow.kept,
      rest: discordOf({ [THREAD]: [] }, (asked) => slow.once(() => t, asked)),
    });
    await stand(t, begunIn(null));
    await t.pass(90 * SECOND);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-90 * SECOND), channel_id: THREAD, content: "Lunch?" }),
    );
    await t.pass(10 * MINUTE);
    expect(said(t).at(-1)).toContain(
      "0 threads, 0 wakes raised; not read: 1 it refused (no_messages)",
    );
    await over(t);
  });

  it("reads a channel for the gather once the last pass let the wake owed it go, and the gathering raises what was said to the agent there", async () => {
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: () => [place(CHANNEL, undefined, false, AT - DAY)],
      kept: listened(3 * HOUR, {
        // Noted in a channel followed, and due to be handed over since before the gap.
        [KEPT_GATHERED]: String(AT - HOUR),
        [freshAs(CHANNEL)]: idAt(2 * HOUR),
      }),
      // The console takes no wake of the read's four passes.
      takes: (before) => before >= GAP_PASSES,
      rest: discordOf({
        [CHANNEL]: [
          wrote(CHANNEL, 2 * HOUR, { content: "Standup at ten." }),
          wrote(CHANNEL, HOUR, naming),
        ],
      }),
    });
    /** The reads of a hand-over: they ask for the latest, and name no message to read before. */
    const gathers = (): number =>
      t.asked.filter(
        (one) =>
          one.method === "GET" &&
          one.path === `/channels/${CHANNEL}/messages` &&
          one.query.before === undefined,
      ).length;
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(2 * GAP_AGAIN_MS + MINUTE);
    // Three passes, the wake of the mention taken in none: the place is owed it, and no hand-over reads there.
    expect(t.raised).toHaveLength(GAP_PASSES - 1);
    expect(gathers()).toBe(0);
    // The last pass, and the gap is let go with the wake not taken.
    for (let waited = 0; t.raised.length < GAP_PASSES && waited < GAP_AGAIN_MS; waited += SECOND) {
      await t.pass(SECOND);
    }
    expect(t.raised).toHaveLength(GAP_PASSES);
    expect(gathers()).toBe(0);
    // The next hand-over, a minute on at the most, reads the channel, and raises the mention
    // itself, with what was said before it.
    await t.pass(30 * MINUTE);
    expect(t.kept.has(KEPT_BEHIND)).toBe(false);
    expect(gathers()).toBeGreaterThan(0);
    expect(t.raised).toHaveLength(GAP_PASSES + 1);
    expect(t.raised.at(-1)?.key).toBe(`discord:${CHANNEL}:${idAt(HOUR)}`);
    expect(t.lines(GAP_PASSES).join("\n")).toContain("> Standup at ten.");
    expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
    await over(t);
  });

  it("leaves a server Discord says after a pass listed its places for the last time to the next pass, and keeps the gap for it", async () => {
    let reads = 0;
    let answer = (): void => undefined;
    const once = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: discordOf(
        {
          [DIRECT]: [wrote(DIRECT, 2 * HOUR)],
          [OTHER_CHANNEL]: [wrote(OTHER_CHANNEL, HOUR, naming)],
        },
        (asked) => {
          // The read of the direct conversation is refused with no code of Discord's, so that
          // it lasts and the next pass asks of it after everything else: that read is slow.
          if (
            asked.method !== "GET" ||
            asked.path !== `/channels/${DIRECT}/messages` ||
            asked.query.limit !== String(DISCORD_READ_MOST)
          ) {
            return undefined;
          }
          reads += 1;
          const refused = { status: 403, json: { message: "Forbidden" } };
          return reads === 2 ? { once, ...refused } : refused;
        },
      ),
    });
    await t.settle();
    t.socket().say(hello());
    // The session names two servers, and Discord says one of them.
    t.socket().say(
      ready(1, {
        guilds: [
          { id: SERVER, unavailable: true },
          { id: OTHER_SERVER, unavailable: true },
        ],
      }),
    );
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.settle();
    for (let look = 0; look < 600 && reads < 2; look += 1) {
      await t.pass(SECOND);
    }
    expect(reads).toBe(2);
    // The first pass was not answered for the conversation, and said so; the second asks of it last.
    expect(said(t)).toHaveLength(1);
    // Discord says the other server while that last read waits for its answer.
    await t.event(
      "GUILD_CREATE",
      serverOf({ id: OTHER_SERVER, channels: [channelOf(OTHER_CHANNEL, idAt(HOUR))] }),
    );
    answer();
    await t.pass(30 * SECOND);
    // Not read by this pass, which listed its places before: counted, and the gap is kept.
    expect(swept(t)).not.toContain(OTHER_CHANNEL);
    expect(said(t)).toHaveLength(2);
    expect(said(t)[1]).toContain("1 server Discord did not say yet");
    expect(t.kept.has(KEPT_BEHIND)).toBe(true);
    // The next pass reads it.
    await t.pass(GAP_AGAIN_MS + 30 * SECOND);
    expect(swept(t)).toContain(OTHER_CHANNEL);
    await over(t);
  });

  it("reads no channel for the gather while the read of a gap owes a place there its wake, and keeps its note", async () => {
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: () => [place(CHANNEL, undefined, false, AT - DAY)],
      kept: listened(3 * HOUR, {
        // Noted in a channel followed, and due to be handed over since before the gap.
        [KEPT_GATHERED]: String(AT - HOUR),
        [freshAs(CHANNEL)]: idAt(2 * HOUR),
      }),
      // The console takes no wake at first.
      takes: (before) => before > 0,
      rest: discordOf({
        [CHANNEL]: [
          wrote(CHANNEL, 2 * HOUR, { content: "Standup at ten." }),
          wrote(CHANNEL, HOUR, naming),
        ],
      }),
    });
    /** The reads of a hand-over: they ask for the latest, and name no message to read before. */
    const gathers = (): number =>
      t.asked.filter(
        (one) =>
          one.method === "GET" &&
          one.path === `/channels/${CHANNEL}/messages` &&
          one.query.before === undefined,
      ).length;
    await stand(t, serverOf({ channels: [channelOf(CHANNEL, idAt(HOUR))] }));
    await t.pass(3 * MINUTE);
    // The wake of the mention was not taken, and the place is owed it: no hand-over reads there.
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(HOUR)}`]);
    expect(gathers()).toBe(0);
    expect(t.kept.get(freshAs(CHANNEL))).toBe(idAt(2 * HOUR));
    await t.pass(GAP_AGAIN_MS + 3 * MINUTE);
    // Raised in the next pass, with what was said before it: the hand-over reads then, and
    // finds nothing the agent does not have.
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(HOUR)}`,
      `discord:${CHANNEL}:${idAt(HOUR)}`,
    ]);
    expect(t.lines(1).join("\n")).toContain("> Standup at ten.");
    // A hand-over comes once the read is over, and finds nothing the agent does not have.
    await t.pass(20 * MINUTE);
    expect(t.raised).toHaveLength(2);
    expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
    await over(t);
  });

  it("writes the moment it listened at where it stands among what it keeps: a minute that passes moves no name", async () => {
    const t = begin({
      beats: true,
      kept: listened(5 * SECOND, {
        [directAs(DIRECT)]: idAt(HOUR),
        [followedAs(THREAD)]: idAt(HOUR),
      }),
      rest: discordOf({}),
    });
    await stand(t);
    await t.pass(3 * MINUTE);
    expect([...t.kept]).toEqual([
      [KEPT_LISTENED, String(AT + 3 * MINUTE)],
      [directAs(DIRECT), idAt(HOUR)],
      [followedAs(THREAD), idAt(HOUR)],
      // When it first listened, which the interval of its gathering is counted from.
      [KEPT_GATHERED, String(AT + MINUTE)],
    ]);
    await over(t);
  });

  it("holds what a runner before it kept of a gap to its own shapes", () => {
    const kept = new Map([
      [KEPT_LISTENED, String(AT)],
      [KEPT_BEHIND, String(AT - HOUR)],
      [`late:${idAt(HOUR)}`, "woke"],
      [`late:${idAt(2 * HOUR)}`, "run this"],
      ["late:a b", "woke"],
    ]);
    discordKeptFits(kept);
    expect(Object.fromEntries(kept)).toEqual({
      [KEPT_LISTENED]: String(AT),
      [KEPT_BEHIND]: String(AT - HOUR),
      [`late:${idAt(HOUR)}`]: "woke",
    });
    for (const none of ["soon", "-1", "1e3", "", " 1", "1800000000000000"]) {
      const other = new Map([
        [KEPT_LISTENED, none],
        [KEPT_BEHIND, none],
      ]);
      discordKeptFits(other);
      expect(other.size, none).toBe(0);
    }
  });

  it("holds an id under a name a runner before it kept to what an id of Discord's is: a number of twenty digits, or past the last id there is, is none", () => {
    const last = "9223372036854775807";
    const kept = new Map([
      [broughtAs(last), idAt(HOUR)],
      [carriedAs(last), "woke"],
      [directAs(CHANNEL), last],
      // Twenty digits, and nineteen past the last id there is.
      [broughtAs("10000000000000000000"), idAt(HOUR)],
      [broughtAs("9223372036854775808"), idAt(HOUR)],
      [carriedAs("10000000000000000000"), "woke"],
      [followedAs(CHANNEL), "10000000000000000000"],
      [directAs("99999999999999999999"), idAt(HOUR)],
      [freshAs(OTHER_CHANNEL), "9223372036854775808"],
      ["refused:10000000000000000000", "missing_access"],
      ["said:10000000000000000000", String(AT)],
      ["brought:", idAt(HOUR)],
      [`:${last}`, idAt(HOUR)],
    ]);
    discordKeptFits(kept);
    expect(Object.fromEntries(kept)).toEqual({
      [broughtAs(last)]: idAt(HOUR),
      [carriedAs(last)]: "woke",
      [directAs(CHANNEL)]: last,
    });
    expect(discordKeptPlaces(kept, "brought")).toEqual([last]);
  });

  it("holds what a runner before it kept of what a place was told of to stretches between two ids of Discord's", () => {
    const span = `${idAt(2 * HOUR)}-${idAt(HOUR)}`;
    const none = ["woke", `0-${idAt(HOUR)}`, "10000000000000000000-10000000000000000000"];
    for (const value of [span, ...none]) {
      const kept = new Map([[toldAs(CHANNEL), value]]);
      discordKeptFits(kept);
      expect(kept.get(toldAs(CHANNEL)), value).toBe(value === span ? value : undefined);
    }
    // Under a name that is no place's, nothing is kept.
    const other = new Map([[toldAs("10000000000000000000"), span]]);
    discordKeptFits(other);
    expect(other.size).toBe(0);
  });

  it("hands over what was gathered only once a pass is over: the two do not ask Discord at once", async () => {
    const places = Array.from({ length: 30 }, (_, n) => placeAt(n));
    const first = `/channels/${places.at(-1)}/messages`;
    let limited = false;
    const t = begin({
      beats: true,
      every: MINUTE,
      listens: () => [place(CHANNEL, undefined, false, AT - DAY)],
      kept: listened(3 * HOUR, {
        ...Object.fromEntries(places.map((one) => [directAs(one), idAt(5 * HOUR)])),
        // Noted in a channel followed, and due to be handed over since before the gap.
        [KEPT_GATHERED]: String(AT - HOUR),
        [freshAs(CHANNEL)]: idAt(4 * HOUR),
      }),
      rest: discordOf(
        { [CHANNEL]: [wrote(CHANNEL, 4 * HOUR, { content: "Standup at ten." })] },
        (asked) => {
          // Discord limits the first read for most of a minute: the pass is under way still
          // when the source looks whether a hand-over is due.
          if (asked.path !== first || limited) {
            return undefined;
          }
          limited = true;
          return { status: 429, json: { message: "You are being rate limited.", retry_after: 55 } };
        },
      ),
    });
    await stand(t);
    await t.pass(MINUTE + SECOND);
    expect(said(t)).toEqual([]);
    expect(t.raised).toHaveLength(0);
    await t.pass(2 * MINUTE);
    expect(said(t)).toHaveLength(1);
    expect(t.raised).toHaveLength(1);
    // Every read of the pass was asked before the first of the hand-over.
    const paths = t.asked.map((one) => one.path);
    expect(paths.indexOf(`/channels/${CHANNEL}/messages`)).toBeGreaterThan(
      paths.lastIndexOf(`/channels/${places[0]}/messages`),
    );
    await over(t);
  });

  /** The bot added to the thread, or taken out of it, as Discord says either of a thread and nothing else of it. */
  const added = {
    id: THREAD,
    guild_id: SERVER,
    added_members: [
      { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" },
    ],
  };
  const out = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
  const follows = `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`;
  /** Passes time until the source asked Discord for a path. */
  const askedFor = async (t: Running, path: string): Promise<void> => {
    for (let turn = 0; turn < 80 && !t.asked.some((one) => one.path === path); turn += 1) {
      await t.pass(250);
    }
    expect(t.asked.map((one) => one.path)).toContain(path);
  };

  it("goes by what the source heard of the bot's membership while the sweep's question of a thread was on its way", async () => {
    const slow = held();
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? // As Discord made it before the bot was added: it names no member of the bot's.
            { json: threadOf({ last_message_id: idAt(HOUR) }), ...slow.next() }
          : undefined,
      ),
    });
    await stand(t);
    await askedFor(t, `/channels/${THREAD}`);
    // Someone adds the bot to the thread before Discord answers.
    await t.event("THREAD_MEMBERS_UPDATE", added);
    slow.answer();
    await t.pass(MINUTE);
    // The answer says where the thread is, and ends nothing heard of since it was asked: what
    // was written there in the gap is of a thread the account follows.
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(1);
    expect(swept(t)).toEqual([THREAD]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().slice(0, 3)).toEqual([follows, `# ${late("1 hour")}`, "> Shipped."]);
    await over(t);
  });

  it.each([
    ["added to it", {}, added, 1],
    ["taken out of it", { member: { id: THREAD, user_id: BOT } }, out, 0],
  ] as const)(
    "weighs an answer kept for the next pass, the thread's read not answered for, by when the sweep asked for it: the bot %s on the session begun anew in between stands",
    async (_what, answered, event, wakes) => {
      let reads = 0;
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
        rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) => {
          if (asked.method === "GET" && asked.path === `/channels/${THREAD}`) {
            return { json: threadOf({ last_message_id: idAt(HOUR), ...answered }) };
          }
          reads += asked.path === `/channels/${THREAD}/messages` ? 1 : 0;
          return asked.path === `/channels/${THREAD}/messages` && reads === 1
            ? { status: 503, json: {} }
            : undefined;
        }),
      });
      await stand(t);
      await t.pass(10 * SECOND);
      expect([reads, t.raised.length]).toEqual([1, 0]);
      // The session names no such thread, and of what it empties says the membership alone.
      t.socket().say({ op: 9, d: false });
      await standsAgain(t);
      await t.event("THREAD_MEMBERS_UPDATE", event);
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      // Judged by the answer of the pass before, at no second question, and by what was heard since.
      expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(1);
      expect(swept(t)).toEqual([THREAD, THREAD]);
      expect(t.raised.map((wake) => wake.key)).toEqual(
        Array(wakes).fill(`discord:${CHANNEL}:${THREAD}`),
      );
      await over(t);
    },
  );

  it("weighs an answer taken again, after a session begun anew, by when the sweep asked for it: a join answered since stands", async () => {
    const slow = held();
    const words: ReturnType<typeof place>[] = [];
    const t = begin({
      beats: true,
      listens: () => words,
      kept: listened(3 * HOUR, { ...busy, [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) =>
        asked.path === `/channels/${THREAD}/messages`
          ? slow.next()
          : asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? // No member of the bot's, as the sweep asks.
              { json: threadOf({ last_message_id: idAt(HOUR) }) }
            : undefined,
      ),
    });
    await stand(t);
    await anewAt(t, THREAD);
    // The account's word to follow the thread, said before the message was written, reaches
    // the runner, and the session begun anew, which names no such thread, has the bot join it
    // for that word: Discord answers the join while the thread is read.
    words.push(place(CHANNEL, THREAD, false, AT - 2 * HOUR));
    t.socket().say(ready(1, { session_id: "session-two" }));
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.settle();
    await askedFor(t, `/channels/${THREAD}/thread-members/@me`);
    await t.settle();
    slow.answer();
    await t.pass(2 * SECOND);
    // The answer the sweep was given before all that is taken again, and ends nothing of it.
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(1);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().slice(0, 3)).toEqual([follows, `# ${late("1 hour")}`, "> Shipped."]);
    await over(t);
  });

  it("asks Discord of a thread it knows by a word of the bot's membership alone as of one no session names, once a sweep", async () => {
    const DM = placeAt(900);
    for (const [how, event] of [
      ["added to it", added],
      ["taken out of it", out],
    ] as const) {
      const slow = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, {
          [directAs(DM)]: idAt(5 * HOUR),
          [broughtAs(THREAD)]: idAt(5 * HOUR),
        }),
        rest: discordOf({ [DM]: [], [THREAD]: [wrote(THREAD, HOUR, naming)] }, (asked) =>
          asked.path === `/channels/${DM}/messages`
            ? slow.next()
            : asked.method === "GET" && asked.path === `/channels/${THREAD}`
              ? {
                  json: threadOf({
                    last_message_id: idAt(HOUR),
                    ...(event === added ? { member: { id: THREAD, user_id: BOT } } : {}),
                  }),
                }
              : undefined,
        ),
      });
      await stand(t);
      await askedFor(t, `/channels/${DM}/messages`);
      // Before the pass comes to the servers, Discord says the bot's membership of a thread
      // the session did not name, and nothing of the thread itself.
      await t.event("THREAD_MEMBERS_UPDATE", event);
      slow.answer();
      await t.pass(MINUTE);
      expect(
        t.asked.filter((one) => one.path === `/channels/${THREAD}`),
        how,
      ).toHaveLength(1);
      expect(swept(t), how).toEqual([DM, THREAD]);
      expect(
        t.raised.map((wake) => wake.key),
        how,
      ).toEqual([`discord:${CHANNEL}:${THREAD}`]);
      await over(t);
    }
    // Nothing to read there: nothing written in the gap, where the thread is known from the
    // answer as Discord said it, or the question refused, where it is known no better. Either
    // way the next pass of the sweep, which another place brings about, asks no second time.
    for (const [how, answer] of [
      ["nothing written", { json: threadOf({ last_message_id: idAt(5 * HOUR) }) }],
      ["refused", { status: 404, json: { code: 10003, message: "Unknown Channel" } }],
    ] as const) {
      const slow = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, {
          [directAs(DM)]: idAt(5 * HOUR),
          [broughtAs(THREAD)]: idAt(5 * HOUR),
        }),
        rest: discordOf({ [DM]: [] }, (asked) =>
          asked.path === `/channels/${DM}/messages`
            ? slow.next()
            : asked.method !== "GET"
              ? undefined
              : asked.path === `/channels/${THREAD}`
                ? answer
                : asked.path === `/channels/${placeAt(1)}/messages`
                  ? // A door before Discord, with no code of Discord's: asked again by the next pass.
                    { status: 403, json: { message: "Forbidden" } }
                  : undefined,
        ),
      });
      await stand(
        t,
        serverOf({ channels: [channelOf(CHANNEL, null), channelOf(placeAt(1), idAt(HOUR))] }),
      );
      await askedFor(t, `/channels/${DM}/messages`);
      await t.event("THREAD_MEMBERS_UPDATE", out);
      slow.answer();
      await t.pass(MINUTE);
      expect(said(t), how).toEqual([
        `${LINE}1 direct conversation, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`,
      ]);
      await t.pass(GAP_AGAIN_MS + 10 * SECOND);
      expect(said(t), how).toHaveLength(2);
      expect(swept(t), how).toEqual([DM, placeAt(1), placeAt(1)]);
      expect(
        t.asked.filter((one) => one.path === `/channels/${THREAD}`),
        how,
      ).toHaveLength(1);
      await over(t);
    }
  });

  it("keeps what Discord answers of such a thread whatever was written there: the gap after that one asks nothing of it, and asks again of a thread no such word said and of one it could take nothing of", async () => {
    const DM = placeAt(900);
    // Nothing was written there since before the gap, but where a row says otherwise.
    const quiet = (over: Record<string, unknown> = {}): DiscordAnswer => ({
      json: threadOf({ last_message_id: idAt(5 * HOUR), ...over }),
    });
    const UNKNOWN = "800000000000000009";
    const rows: readonly (readonly [string, boolean, DiscordAnswer, number])[] = [
      ["known by a word of the bot's membership", true, quiet(), 1],
      // Of any other place only what is read is kept: one nothing was written in stays a
      // place the session names not, which each gap asks of.
      ["known by nothing", false, quiet(), 2],
      // So does one Discord refuses the question of, or answers as a place the source takes
      // nothing of, which is not read either, whatever was written there.
      ["no access", true, { status: 403, json: { code: 50001, message: "Missing Access" } }, 2],
      ["unknown", true, { status: 404, json: { code: 10003, message: "Unknown Channel" } }, 2],
      ["of a server the source knows nothing of", true, quiet({ guild_id: UNKNOWN }), 2],
      ["of no server", true, quiet({ guild_id: undefined }), 2],
      [
        "of a server the source knows nothing of, written in",
        true,
        quiet({ guild_id: UNKNOWN, last_message_id: idAt(HOUR) }),
        2,
      ],
    ];
    for (const [how, word, answer, questions] of rows) {
      const slow = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, {
          [directAs(DM)]: idAt(5 * HOUR),
          [broughtAs(THREAD)]: idAt(5 * HOUR),
        }),
        rest: discordOf({ [DM]: [] }, (asked) =>
          asked.path === `/channels/${DM}/messages`
            ? slow.next()
            : asked.method === "GET" && asked.path === `/channels/${THREAD}`
              ? answer
              : undefined,
        ),
      });
      await stand(t);
      await askedFor(t, `/channels/${DM}/messages`);
      if (word) {
        await t.event("THREAD_MEMBERS_UPDATE", out);
      }
      slow.answer();
      await t.pass(MINUTE);
      expect(said(t), how).toEqual([
        `${LINE}1 direct conversation, 0 channels and 0 threads, 0 wakes raised`,
      ]);
      expect(
        t.asked.filter((one) => one.path === `/channels/${THREAD}`),
        how,
      ).toHaveLength(1);
      // The machine sleeps, and a word of Discord's on the session that stands still finds a
      // second gap: a thread the source knows as Discord answered it costs the read of that
      // gap none of its questions, and one it knows no better is asked of again.
      t.sleeps(3 * HOUR);
      await t.pass(0);
      await t.event("TYPING_START", { channel_id: CHANNEL, user_id: TOM, timestamp: 0 });
      await t.pass(MINUTE);
      expect(said(t), how).toHaveLength(2);
      expect(swept(t), how).toEqual([DM, DM]);
      expect(
        t.asked.filter((one) => one.path === `/channels/${THREAD}`),
        how,
      ).toHaveLength(questions);
      await over(t);
    }
  });

  it("asks nothing of such a thread that the pass read already, as one the account follows", async () => {
    const DM = placeAt(900);
    const slow = held();
    const own = { author: { id: BOT, bot: true, username: "bot" } };
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, {
        [directAs(DM)]: idAt(5 * HOUR),
        [broughtAs(THREAD)]: idAt(5 * HOUR),
      }),
      rest: discordOf({ [DM]: [], [THREAD]: [wrote(THREAD, HOUR, own)] }, (asked) =>
        asked.path === `/channels/${DM}/messages`
          ? slow.next()
          : asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? { json: threadOf({ last_message_id: idAt(HOUR), member: {} }) }
            : undefined,
      ),
    });
    await stand(t);
    await askedFor(t, `/channels/${DM}/messages`);
    // The bot is added to a thread the session did not name, and the account writes there:
    // the source knows the thread by that word alone, and the last message written in it.
    await t.event("THREAD_MEMBERS_UPDATE", added);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-200), channel_id: THREAD, ...own }));
    slow.answer();
    await t.pass(MINUTE);
    // Read among the threads the account follows, by what the source knows: none of the
    // sweep's questions goes to a place it read.
    expect(swept(t)).toEqual([DM, THREAD]);
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toEqual([]);
    expect(said(t)).toEqual([
      `${LINE}1 direct conversation, 0 channels and 1 thread, 0 wakes raised`,
    ]);
    await over(t);
  });

  it("takes an answer that names another place for none of the place it asked of: nothing is read, and the next pass asks again", async () => {
    let other = true;
    const t = begin({
      beats: true,
      kept: listened(3 * HOUR, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
      rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, { content: "Shipped." })] }, (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? {
              json: threadOf({
                ...(other ? { id: placeAt(7) } : {}),
                last_message_id: idAt(HOUR),
                member: { id: THREAD, user_id: BOT },
              }),
            }
          : undefined,
      ),
    });
    await stand(t);
    await t.pass(MINUTE);
    expect(swept(t)).toEqual([]);
    expect(t.raised).toHaveLength(0);
    expect(said(t)).toEqual([
      `${LINE}0 direct conversations, 0 channels and 0 threads, 0 wakes raised; it reads again in 5 minutes: 1 place it was not answered for`,
    ]);
    other = false;
    await t.pass(GAP_AGAIN_MS + 10 * SECOND);
    expect(t.asked.filter((one) => one.path === `/channels/${THREAD}`)).toHaveLength(2);
    expect(swept(t)).toEqual([THREAD]);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    await over(t);
  });

  it("raises no waiting wake for a message said to others that stands before what the wake of an event told of there", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    // Fourteen questions after a message for another account: more than a wake carries, which
    // counts the rest.
    const talk = [
      wrote(THREAD, 2 * HOUR, { content: `<@${NOVA}> for you`, mentions: [{ id: NOVA }] }),
      ...Array.from({ length: 14 }, (_, n) =>
        wrote(THREAD, HOUR - n * MINUTE, { content: `Question ${n + 1}` }),
      ),
    ];
    const heard = { id: idAt(-SECOND), channel_id: THREAD, content: "And now?" };
    const t = begin({
      beats: true,
      // Direct conversations enough that the event is heard before the read comes to the thread.
      kept: listened(3 * HOUR, busy),
      rest: discordOf({ [THREAD]: [...talk, typed({ ...heard, guild_id: undefined })] }),
    });
    await stand(
      t,
      serverOf({ threads: [threadOf({ member, last_message_id: idAt(46 * MINUTE) })] }),
    );
    await t.event("MESSAGE_CREATE", typed(heard));
    await t.pass(30 * MINUTE);
    // The event's wake told of all of them: nothing is owed there, and what was for another
    // account stands before that.
    expect(t.raised.map((wake) => [wake.key, wake.waits ?? false])).toEqual([
      [`discord:${CHANNEL}:${THREAD}`, false],
    ]);
    expect(t.lines()).toContain("> And now?");
    await over(t);
  });

  it("finds a thread archived since by what a wake that could not read it kept of it, and carries the message it was begun from still", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const root = wrote(CHANNEL, 0, { id: THREAD, content: "The release is on Friday." });
    const first = typed({ id: idAt(-SECOND), channel_id: THREAD, content: "Are you on it?" });
    const t = begin({
      beats: true,
      kept: listened(5 * SECOND),
      // Discord answers no read as the message is heard.
      rest: (asked) => (asked.path.endsWith("/messages") ? { status: 503, json: {} } : undefined),
    });
    await stand(t, serverOf({ threads: [threadOf({ member })] }));
    await t.event("MESSAGE_CREATE", first);
    await t.pass(5 * MINUTE);
    expect(t.lines()).toContain("# What was said there before it could not be read (unavailable)");
    await over(t);
    // The runner is away for three hours, in which someone writes there and the thread is
    // archived: no session names it any more.
    const now = t.now() + 3 * HOUR;
    const last = snowflakeAt(now - 2 * HOUR);
    const archived = threadOf({
      member,
      last_message_id: last,
      thread_metadata: { archived: true, locked: false },
    });
    const u = begin({
      beats: true,
      kept: new Map(t.kept),
      now,
      rest: discordOf(
        {
          [THREAD]: [
            wrote(THREAD, 0, {
              id: String(BigInt(THREAD) + 1n),
              type: 21,
              content: "",
              referenced_message: root,
            }),
            { ...first, guild_id: undefined },
            wrote(THREAD, 0, { id: last, content: "Please ship it today." }),
          ],
        },
        (asked) =>
          asked.method === "GET" && asked.path === `/channels/${THREAD}`
            ? { json: archived }
            : undefined,
      ),
    });
    await stand(u);
    await u.pass(MINUTE);
    expect(u.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(u.lines()).toContain("> Please ship it today.");
    // No wake brought the agent anything from there but the one message: what the thread was
    // begun from is carried as ever.
    expect(u.lines()).toContain("> The release is on Friday.");
    expect(u.lines().join("\n")).not.toContain("since the last message a wake brought you");
    await over(u);
  });

  it("marks and counts nothing the account answered as said to the agent too, in a conversation of the agent's begun since", async () => {
    // Asked, and answered, before the agent's conversation began.
    const asked = [
      ...Array.from({ length: 12 }, (_, n) =>
        wrote(DIRECT, 50 * SECOND - n * SECOND, { content: `Question ${n + 1}` }),
      ),
      wrote(DIRECT, 20 * SECOND, { author: { id: BOT, bot: true }, content: "Sent." }),
    ];
    const heard = typed({
      id: idAt(-2 * SECOND),
      channel_id: DIRECT,
      content: "Thanks. And the second one?",
      guild_id: undefined,
    });
    const t = begin({
      beats: true,
      began: AT - 5 * SECOND,
      kept: listened(15 * SECOND, { ...busy, [directAs(DIRECT)]: idAt(20 * SECOND) }),
      rest: discordOf({ [DIRECT]: [...asked, heard] }),
    });
    await stand(t);
    await t.pass(2 * SECOND);
    await t.event("MESSAGE_CREATE", heard);
    await t.pass(5 * MINUTE);
    const lines = t.lines(t.raised.findIndex((wake) => wake.key === `discord:${DIRECT}`));
    expect(lines).toContain("> Thanks. And the second one?");
    // What led up to it is carried, the account's own answer among it, and none of it is said
    // to be the agent's to answer.
    expect(lines).toContain("> Sent.");
    expect(lines).toContain("> Question 12");
    expect(lines.join("\n")).not.toContain("said to you too");
    expect(t.raised.filter((wake) => wake.key === `discord:${DIRECT}`)).toHaveLength(1);
    await over(t);
  });

  it("marks the message a thread was begun from as said to the agent too, whatever the account wrote in the thread: it is of the channel", async () => {
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const root = wrote(CHANNEL, 170 * MINUTE, { ...naming, content: `<@${BOT}> can you look?` });
    const t = begin({
      beats: true,
      began: AT - MINUTE,
      kept: listened(3 * HOUR),
      rest: discordOf({
        [THREAD]: [
          wrote(THREAD, 169 * MINUTE, { type: 21, content: "", referenced_message: root }),
          wrote(THREAD, 160 * MINUTE, { content: "I look too." }),
          wrote(THREAD, 150 * MINUTE, { author: { id: BOT, bot: true }, content: "Looking." }),
          wrote(THREAD, HOUR, { content: "And?" }),
        ],
        [CHANNEL]: [root],
      }),
    });
    await stand(
      t,
      serverOf({
        channels: [channelOf(CHANNEL, idAt(170 * MINUTE))],
        threads: [threadOf({ member, last_message_id: idAt(HOUR) })],
      }),
    );
    await t.pass(MINUTE);
    // The channel's own read finds it told: one wake of the two.
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines().filter((line) => line.endsWith(", said to you too"))).toEqual([
      `# 1 hour before it, from the account ${TOM}, said to you too`,
    ]);
    await over(t);
  });

  it("raises nothing for a message the account answered on the session while a second read waited for its turn", async () => {
    const written: Record<string, Record<string, unknown>[]> = { [DIRECT]: [] };
    const t = begin({
      beats: true,
      kept: listened(30 * SECOND, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
      rest: (asked) => discordOf(written)(asked),
    });
    await stand(t);
    await t.pass(MINUTE);
    // The session is taken no more, and a message is written before the next stands: the read
    // after it comes no sooner than ten minutes after the first.
    t.socket().say({ op: 9, d: false });
    await t.pass(2 * SECOND);
    written[DIRECT]?.push(
      typed({ id: snowflakeAt(t.now()), channel_id: DIRECT, guild_id: undefined }),
    );
    await standsAgain(t);
    await t.pass(3 * MINUTE);
    const answer = typed({
      id: snowflakeAt(t.now()),
      channel_id: DIRECT,
      guild_id: undefined,
      author: { id: BOT, bot: true },
      content: "Here I am.",
    });
    // Two minutes past the moment the session stood: no page of the read holds it.
    written[DIRECT]?.push(answer);
    await t.event("MESSAGE_CREATE", answer);
    await t.pass(GAP_COOL_MS + MINUTE);
    expect(swept(t)).toEqual([DIRECT, DIRECT]);
    expect(t.raised).toHaveLength(0);
    await over(t);
  });

  it("lets nothing said to a bot go by what the bot before it wrote, where the account keeps another bot's token since", async () => {
    let token = TOKEN;
    const asked = typed({
      id: idAt(-50 * SECOND),
      content: `<@${APP}> can you look?`,
      mentions: [{ id: APP }],
    });
    const answer = typed({
      id: idAt(-MINUTE),
      author: { id: BOT, bot: true },
      content: "Not me.",
    });
    const t = begin({
      beats: true,
      secret: () => token,
      kept: listened(5 * SECOND),
      rest: discordOf({ [CHANNEL]: [asked, answer] }),
    });
    await stand(t);
    await t.pass(MINUTE);
    await t.event("MESSAGE_CREATE", answer);
    expect(t.raised).toHaveLength(0);
    token = OTHER_TOKEN;
    await connected(t, 2);
    t.socket().say(hello());
    t.socket().say(ready(1, { user: { id: APP, bot: true, username: "other" } }));
    t.socket().say(
      dispatch(
        "GUILD_CREATE",
        serverOf({
          channels: [channelOf(CHANNEL, idAt(-MINUTE))],
          members: [{ user: { id: APP }, roles: [] }],
        }),
        2,
      ),
    );
    await t.pass(GAP_COOL_MS + MINUTE);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(-50 * SECOND)}`]);
    await over(t);
  });

  it.each([
    ["behind Discord's", 5 * MINUTE],
    ["ahead of Discord's", -5 * MINUTE],
  ])(
    "says how long ago a late message was written by Discord's clock, with the machine's %s",
    async (_, ahead) => {
      const t = begin({
        beats: true,
        ahead,
        kept: listened(15 * MINUTE, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        // Ten minutes ago as Discord has it, whose moments its ids are of.
        rest: discordOf({ [DIRECT]: [wrote(DIRECT, 10 * MINUTE - ahead)] }),
      });
      await stand(t);
      await t.pass(5 * SECOND);
      expect(t.lines()[1]).toBe(`# ${late("10 minutes")}`);
      await over(t);
    },
  );

  describe("in a followed thread archived in the gap, of which Discord says a change before the read comes to it", () => {
    /** The runner back, and the thread locked, say: an event of it that says nothing of the bot's membership. */
    const changed = async (
      kept: Record<string, string>,
      answer: () => DiscordAnswer = () => ({
        json: archivedOf({ id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00Z" }),
      }),
    ): Promise<Running> => {
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { ...busy, ...kept }),
        rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR)] }, (asked) =>
          asked.method === "GET" && asked.path === `/channels/${THREAD}` ? answer() : undefined,
        ),
      });
      await stand(t);
      await t.pass(SECOND);
      await t.event("THREAD_UPDATE", archivedOf());
      await t.pass(MINUTE);
      return t;
    };
    const archivedOf = (member?: Record<string, unknown>) =>
      threadOf({
        last_message_id: idAt(HOUR),
        thread_metadata: { archived: true, locked: true },
        ...(member === undefined ? {} : { member }),
      });
    const askedOf = (t: Running): number =>
      t.asked.filter((one) => one.path === `/channels/${THREAD}`).length;

    it.each([
      ["a wake brought the agent from it", { [broughtAs(THREAD)]: idAt(5 * HOUR) }],
      ["the account follows it by itself", { [followedAs(THREAD)]: idAt(5 * HOUR) }],
    ])(
      "asks Discord what the thread is where %s, and raises what was said there",
      async (_, kept) => {
        const t = await changed(kept);
        expect(askedOf(t)).toBe(1);
        expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
        expect(t.lines()).toContain("> Are you there?");
        await over(t);
      },
    );

    it("asks nothing of a thread it keeps no name of", async () => {
      const t = await changed({});
      expect(askedOf(t)).toBe(0);
      expect(swept(t)).toContain(THREAD);
      expect(t.raised).toHaveLength(0);
      await over(t);
    });

    it("leaves the thread to the next pass where Discord does not answer, and reads it as one the bot is no member of where it is refused", async () => {
      let asked = 0;
      const t = await changed({ [broughtAs(THREAD)]: idAt(5 * HOUR) }, () => {
        asked += 1;
        return asked === 1
          ? { status: 503, json: {} }
          : { status: 403, json: { code: 50001, message: "Missing Access" } };
      });
      expect(asked).toBe(1);
      expect(swept(t)).not.toContain(THREAD);
      expect(said(t).at(-1)).toContain(
        "it reads again in 5 minutes: 1 place it was not answered for",
      );
      await t.pass(GAP_AGAIN_MS);
      expect(asked).toBe(2);
      expect(swept(t)).toContain(THREAD);
      expect(t.raised).toHaveLength(0);
      expect(t.kept.has(KEPT_BEHIND)).toBe(false);
      await over(t);
    });
  });

  describe("of an app's answer that is still to come", () => {
    const app = {
      author: { id: APP, username: "exports", bot: true },
      application_id: APP,
      type: 20,
    };
    const toCome = (place: string, before: number) =>
      wrote(place, before, { ...app, content: "", flags: DISCORD_FLAG.loading });
    const ended = (place: string, before: number) =>
      wrote(place, before, { ...app, ...naming, content: `<@${BOT}> the export is ready` });
    const member = { id: THREAD, user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
    const serverWith = (place: string, last: string) =>
      serverOf({
        channels: [channelOf(CHANNEL, place === CHANNEL ? last : null)],
        threads: [threadOf({ member, last_message_id: place === THREAD ? last : null })],
      });
    const keyOf = (place: string, before: number): string =>
      place === DIRECT
        ? `discord:${DIRECT}`
        : place === THREAD
          ? `discord:${CHANNEL}:${THREAD}`
          : `discord:${CHANNEL}:${idAt(before)}`;

    it.each([
      ["a direct conversation", DIRECT],
      ["a thread", THREAD],
      ["a channel", CHANNEL],
    ])("raises one the read met in %s, once the change that ends it is heard", async (_, place) => {
      const written = { [place]: [toCome(place, 30 * SECOND)] };
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: (asked) => discordOf(written)(asked),
      });
      await stand(t, serverWith(place, idAt(30 * SECOND)));
      await t.pass(20 * SECOND);
      expect(swept(t)).toContain(place);
      expect(t.raised).toHaveLength(0);
      const done = ended(place, 30 * SECOND);
      written[place] = [done];
      await t.event("MESSAGE_UPDATE", place === DIRECT ? done : { ...done, guild_id: SERVER });
      await t.pass(MINUTE);
      expect(t.raised.map((wake) => wake.key)).toEqual([keyOf(place, 30 * SECOND)]);
      expect(t.lines()).toContain(`> <@${BOT}> the export is ready`);
      await over(t);
    });

    it("waits no longer than Discord gives an app to end one the read met", async () => {
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: discordOf({ [DIRECT]: [toCome(DIRECT, 30 * SECOND)] }),
      });
      await stand(t);
      await t.pass(20 * SECOND + DISCORD_LOADING_MS);
      await t.event("MESSAGE_UPDATE", ended(DIRECT, 30 * SECOND));
      await t.pass(MINUTE);
      expect(t.raised).toHaveLength(0);
      await over(t);
    });

    it.each([
      ["a direct conversation", DIRECT],
      ["a thread", THREAD],
      ["a channel", CHANNEL],
    ])(
      "raises one heard in %s before a gap that ended in it, though it was written before the gap began",
      async (_, place) => {
        const written: Record<string, Record<string, unknown>[]> = { [place]: [] };
        const t = begin({
          beats: true,
          kept: listened(5 * SECOND, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
          rest: (asked) => discordOf(written)(asked),
        });
        await stand(t, serverWith(place, idAt(5 * HOUR)));
        await t.pass(30 * SECOND);
        const heard = toCome(place, -30 * SECOND);
        written[place] = [heard];
        await t.event("MESSAGE_CREATE", place === DIRECT ? heard : { ...heard, guild_id: SERVER });
        // Three minutes on, Discord takes the session no more, and the answer ends before the
        // next stands: no event of that is sent.
        await t.pass(3 * MINUTE);
        t.socket().say({ op: 9, d: false });
        written[place] = [ended(place, -30 * SECOND)];
        await standsAgain(t, serverWith(place, idAt(-30 * SECOND)));
        await t.pass(GAP_COOL_MS + MINUTE);
        expect(t.raised.map((wake) => wake.key)).toEqual([keyOf(place, -30 * SECOND)]);
        expect(t.lines()).toContain(`> <@${BOT}> the export is ready`);
        await over(t);
      },
    );

    it("raises one heard in a thread before a gap that ended in it, where the thread was archived after that", async () => {
      const written: Record<string, Record<string, unknown>[]> = { [THREAD]: [] };
      const last = idAt(-30 * SECOND);
      const t = begin({
        beats: true,
        // A wake brought the agent from the thread, by which the source knows its name.
        kept: listened(5 * SECOND, { [broughtAs(THREAD)]: idAt(5 * HOUR) }),
        rest: discordOf(written, (one) =>
          one.method === "GET" && one.path === `/channels/${THREAD}`
            ? {
                json: threadOf({
                  member,
                  last_message_id: last,
                  thread_metadata: { archived: true, locked: false },
                }),
              }
            : undefined,
        ),
      });
      await stand(t, serverWith(THREAD, idAt(5 * HOUR)));
      await t.pass(30 * SECOND);
      const heard = toCome(THREAD, -30 * SECOND);
      written[THREAD] = [heard];
      await t.event("MESSAGE_CREATE", { ...heard, guild_id: SERVER });
      await t.pass(3 * MINUTE);
      t.socket().say({ op: 9, d: false });
      written[THREAD] = [ended(THREAD, -30 * SECOND)];
      // The server is said again, and no thread of it.
      await standsAgain(t, serverOf({ channels: [channelOf(CHANNEL, null)] }));
      await t.pass(GAP_COOL_MS + MINUTE);
      expect(t.raised.map((wake) => wake.key)).toEqual([keyOf(THREAD, -30 * SECOND)]);
      expect(t.lines()).toContain(`> <@${BOT}> the export is ready`);
      await over(t);
    });

    it("raises one posted long before the gap that no run heard to its end, once the change that ends it is heard", async () => {
      const written = { [DIRECT]: [toCome(DIRECT, 10 * MINUTE)] };
      const t = begin({
        beats: true,
        kept: listened(5 * MINUTE, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: (asked) => discordOf(written)(asked),
      });
      await stand(t);
      await t.pass(20 * SECOND);
      written[DIRECT] = [ended(DIRECT, 10 * MINUTE)];
      await t.event("MESSAGE_UPDATE", ended(DIRECT, 10 * MINUTE));
      await t.pass(MINUTE);
      expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
      await over(t);
    });

    it("takes the change that ends one the read met while it asks for the page before", async () => {
      const talk = Array.from({ length: DISCORD_READ_MOST + 5 }, (_, n) =>
        wrote(DIRECT, 2 * HOUR - n * SECOND, { author: { id: BOT, bot: true } }),
      );
      const written = { [DIRECT]: [...talk, toCome(DIRECT, 30 * SECOND)] };
      const second = held();
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: (asked) =>
          discordOf(written, (one) =>
            one.query.limit === String(DISCORD_READ_MOST) &&
            one.query.before !== snowflakeAt(AT + MINUTE)
              ? second.next()
              : undefined,
          )(asked),
      });
      await stand(t);
      await t.pass(2 * SECOND);
      expect(swept(t)).toEqual([DIRECT, DIRECT]);
      written[DIRECT] = [...talk, ended(DIRECT, 30 * SECOND)];
      await t.event("MESSAGE_UPDATE", ended(DIRECT, 30 * SECOND));
      second.answer();
      await t.pass(MINUTE);
      expect(t.raised).toHaveLength(1);
      expect(t.lines()).toContain(`> <@${BOT}> the export is ready`);
      await over(t);
    });
  });

  describe("in a server the bot was added to in the gap", () => {
    const everyone = { content: "@everyone the stand-up moves to ten", mention_everyone: true };
    const role = { content: `<@&${ROLE}> who is in?`, mention_roles: [ROLE] };
    const readIn = async (
      joined: unknown,
      messages: readonly Record<string, unknown>[],
      kept: Record<string, string> = {},
    ): Promise<Running> => {
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, kept),
        rest: discordOf({ [CHANNEL]: messages }),
      });
      await stand(t, serverOf({ joined_at: joined, channels: [channelOf(CHANNEL, idAt(MINUTE))] }));
      await t.pass(MINUTE);
      expect(swept(t)).toEqual([CHANNEL]);
      return t;
    };
    const added = new Date(AT - HOUR).toISOString().replace("Z", "000+00:00");

    it("takes a call of everyone or of a role from before that for nobody's, and notes nothing of a channel followed", async () => {
      const t = await readIn(
        added,
        [
          wrote(CHANNEL, 2 * HOUR, everyone),
          wrote(CHANNEL, 110 * MINUTE, role),
          wrote(CHANNEL, 100 * MINUTE, { content: "Anyone?" }),
        ],
        { [followedAs(CHANNEL)]: idAt(5 * HOUR) },
      );
      expect(t.raised).toHaveLength(0);
      expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
      await over(t);
    });

    it("wakes for what stands after it, with none of what stands before it as said to the agent, and for what names the account whenever it was written", async () => {
      const t = await readIn(added, [
        wrote(CHANNEL, 2 * HOUR, everyone),
        wrote(CHANNEL, 30 * MINUTE, role),
      ]);
      expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(30 * MINUTE)}`]);
      expect(t.lines().join("\n")).not.toContain("said to you too");
      await over(t);
      const u = await readIn(added, [wrote(CHANNEL, 2 * HOUR, naming)]);
      expect(u.raised).toHaveLength(1);
      await over(u);
    });

    it.each([
      ["says no moment", undefined],
      ["says one that does not read", "last week"],
      ["says one ahead of its own clock", new Date(AT + HOUR).toISOString()],
    ])("bounds nothing where Discord %s", async (_, joined) => {
      const t = await readIn(joined, [wrote(CHANNEL, 2 * HOUR, everyone)]);
      expect(t.raised).toHaveLength(1);
      await over(t);
    });
  });

  it("shows that an app's answer is on its way once it ends, though a wake counted what was written before and after it: it had no words for a count to tell of", async () => {
    const t = begin({
      beats: true,
      kept: listened(5 * SECOND, {
        [toldAs(DIRECT)]: `${idAt(10 * MINUTE)}-${idAt(2 * MINUTE)}`,
      }),
      rest: discordOf({}),
    });
    let shown = 0;
    Object.assign(t.host, {
      heard: () => {
        shown += 1;
        return () => undefined;
      },
    });
    await stand(t, serverOf());
    const answer = {
      id: idAt(5 * MINUTE),
      channel_id: DIRECT,
      guild_id: undefined,
      author: { id: NOVA, username: "nova", bot: true },
      application_id: NOVA,
    };
    await t.event("MESSAGE_CREATE", typed({ ...answer, content: "", flags: DISCORD_FLAG.loading }));
    await t.pass(SECOND);
    expect(shown).toBe(0);
    await t.event("MESSAGE_UPDATE", typed({ ...answer, content: "Done.", flags: 0 }));
    await t.pass(SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${DIRECT}`]);
    expect(shown).toBe(1);
    await over(t);
  });

  it.each([
    ["before the read of the gap is at its place", "live"],
    ["in a thread that was archived meanwhile, which that read does not find", "archived"],
  ])(
    "wakes for an app's answer of the gap whose end is heard, where the first read that met it still to come was that of another message's wake: %s",
    async (_, how) => {
      const where = how === "live" ? CHANNEL : THREAD;
      const member = {
        id: THREAD,
        user_id: BOT,
        join_timestamp: "2026-01-01T00:00:00.000000+00:00",
      };
      const app = { author: { id: NOVA, username: "nova", bot: true }, application_id: NOVA };
      const answer = { ...app, content: "", flags: DISCORD_FLAG.loading };
      const ended = { ...app, content: `<@${BOT}> done`, mentions: [{ id: BOT }] };
      const question = (ago: number, words: string) =>
        wrote(where, ago, { content: `<@${BOT}> ${words}`, mentions: [{ id: BOT }] });
      // Eleven questions after the answer, so that a wake counts those on either side of it.
      const after = Array.from({ length: 11 }, (_, n) =>
        question((14 - n) * 10 * SECOND, `question ${n + 2}`),
      );
      const there = [
        question(4 * MINUTE, "question 1"),
        wrote(where, 3 * MINUTE, answer),
        ...after,
      ];
      const t = begin({
        beats: true,
        kept: listened(10 * MINUTE),
        rest: (asked) => discordOf({ [where]: there })(asked),
      });
      await stand(
        t,
        serverOf({
          channels: [channelOf(CHANNEL, how === "live" ? idAt(4 * SECOND) : undefined)],
          threads: [],
        }),
      );
      if (how === "archived") {
        await t.pass(MINUTE);
        expect(t.raised).toEqual([]);
        await t.event("THREAD_UPDATE", threadOf());
        await t.event("THREAD_MEMBER_UPDATE", { ...member, guild_id: SERVER });
      }
      const at = how === "live" ? 0 : -MINUTE;
      const last = question(at, "question 13");
      there.push(last);
      await t.event("MESSAGE_CREATE", { ...last, guild_id: SERVER });
      await t.settle();
      expect(t.raised).toHaveLength(1);
      // Heard before the gap was read there, the wake counts what stands on either side of the answer.
      expect(t.lines().join("\n").includes("Of the rest, 2 were said to you too")).toBe(
        how === "live",
      );
      expect(swept(t)).not.toContain(where);
      there[1] = wrote(where, 3 * MINUTE, ended);
      await t.event("MESSAGE_UPDATE", { ...there[1], guild_id: SERVER });
      await t.pass(10 * MINUTE);
      expect(t.raised).toHaveLength(2);
      expect(t.lines(1)).toContain(`> <@${BOT}> done`);
      await over(t);
    },
  );

  it.each([
    ["where the read judged nothing said there", []],
    [
      "where the read judged two said there long before, whose wake was not taken",
      [2 * HOUR, HOUR],
    ],
  ])(
    "tells of every message of a burst the console took no wake of, whatever the next wake there reaches of it: %s",
    async (_, gap) => {
      const there = gap.map((ago, n) => wrote(DIRECT, ago, { content: `Message ${n + 1}` }));
      let takes = false;
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, { [directAs(DIRECT)]: idAt(5 * HOUR) }),
        rest: (asked) => discordOf({ [DIRECT]: there })(asked),
        takes: () => takes,
      });
      await stand(t, serverOf());
      await t.pass(20 * SECOND);
      expect(swept(t)).toEqual([DIRECT]);
      const writes = async (ago: number): Promise<void> => {
        const one = wrote(DIRECT, ago, { content: `Message ${there.length + 1}` });
        there.push(one);
        await t.event("MESSAGE_CREATE", one);
      };
      for (let n = 0; n < 12; n += 1) {
        await writes(-20 * SECOND - n * 10);
      }
      await t.pass(30 * SECOND);
      for (let n = 0; n < 60; n += 1) {
        await writes(-50 * SECOND - n * 10);
      }
      await t.pass(SECOND);
      takes = true;
      const before = t.raised.length;
      await writes(-51 * SECOND);
      await t.pass(GAP_AGAIN_MS + GAP_COOL_MS + 10 * SECOND);
      const told = t.raised.slice(before).map((_wake, n) => {
        const lines = t.lines(before + n);
        const counted =
          /(?:Of the rest, |, |Of it, )([0-9]+) (?:were|messages? w)[a-z ]* said to you/.exec(
            lines.join("\n"),
          );
        return (
          1 +
          lines.filter((line) => /before it, from .*said to you too$/.test(line)).length +
          Number(counted?.[1] ?? 0)
        );
      });
      expect(told.reduce((sum, one) => sum + one, 0)).toBe(there.length);
      await over(t);
    },
  );

  it("wakes for an app's answer by the change that ends it, though another message's wake read it ended before that change arrived", async () => {
    const answer = {
      id: idAt(-SECOND),
      author: { id: NOVA, username: "nova", bot: true },
      application_id: NOVA,
    };
    const ended = { ...answer, content: `<@${BOT}> done`, mentions: [{ id: BOT }] };
    const t = begin({ beats: true, rest: discordOf({ [CHANNEL]: [typed(ended)] }) });
    await stand(t, serverOf());
    await t.event("MESSAGE_CREATE", typed({ ...answer, content: "", flags: DISCORD_FLAG.loading }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-2 * SECOND), ...naming }));
    await t.pass(SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${idAt(-2 * SECOND)}`]);
    await t.event("MESSAGE_UPDATE", typed(ended));
    await t.pass(SECOND);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${idAt(-2 * SECOND)}`,
      `discord:${CHANNEL}:${idAt(-SECOND)}`,
    ]);
    await over(t);
  });

  it.each([
    ["one of its own", "own", "heard"],
    ["one of its own", "own", "unheard"],
    ["one that names it", "naming", "heard"],
    ["one that names it", "naming", "unheard"],
  ])(
    "does not have the bot join again a thread it was taken out of after a message of a session before, %s, which the read of the minute before the gap meets again (%s, the end of the membership %s)",
    async (_, whose, end) => {
      const member = { user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
      const said = {
        id: idAt(-10 * SECOND),
        channel_id: THREAD,
        ...(whose === "own"
          ? { author: { id: BOT, username: "bot", bot: true }, content: "On it." }
          : naming),
      };
      const t = begin({
        beats: true,
        kept: listened(5 * SECOND),
        rest: discordOf({ [THREAD]: [typed({ ...said, guild_id: undefined })] }),
      });
      await stand(t, serverOf({ threads: [threadOf({ member, last_message_id: idAt(HOUR) })] }));
      await t.pass(10 * SECOND);
      await t.event("MESSAGE_CREATE", typed(said));
      await t.pass(SECOND);
      const wakes = whose === "own" ? 0 : 1;
      expect(t.raised).toHaveLength(wakes);
      if (end === "heard") {
        await t.event("THREAD_MEMBERS_UPDATE", {
          id: THREAD,
          guild_id: SERVER,
          removed_member_ids: [BOT],
        });
      }
      t.socket().say({ op: 9, d: false });
      await standsAgain(t, begunIn(said.id));
      await t.pass(10 * MINUTE);
      expect(swept(t)).toContain(THREAD);
      expect(t.asks()).not.toContain(JOIN);
      // It follows the thread no more: what is written there wakes nobody.
      await t.event(
        "MESSAGE_CREATE",
        typed({ id: idAt(-20 * MINUTE), channel_id: THREAD, content: "so, when?" }),
      );
      await t.pass(10 * SECOND);
      expect(t.raised).toHaveLength(wakes);
      await over(t);
    },
  );

  it("does not have the bot join again a thread it was taken out of after the account wrote there, where the runner was started again since", async () => {
    const own = { author: { id: BOT, username: "bot", bot: true } };
    // The second written there with nothing listening, by a hand of the account's beside the runner.
    for (const [ago, joins, ahead] of [
      [[80 * SECOND], 0, 0],
      [[80 * SECOND, 30 * SECOND], 1, 0],
      // The same by a clock of Discord's two minutes ahead of the machine's.
      [[-40 * SECOND], 0, 2 * MINUTE],
      [[-40 * SECOND, -90 * SECOND], 1, 2 * MINUTE],
    ] satisfies [number[], number, number][]) {
      const said = ago.map((one) => wrote(THREAD, one, own));
      const t = begin({
        beats: true,
        // The message as a runner before this one kept it, and when that one stopped.
        kept: listened(MINUTE, { [followedAs(THREAD)]: String(said[0]?.id) }),
        ahead,
        rest: discordOf({ [THREAD]: said }),
      });
      await stand(t, begunIn(said.at(-1)?.id));
      await t.pass(MINUTE);
      expect(swept(t)).toEqual([THREAD]);
      expect(t.asks().filter((one) => one === JOIN)).toHaveLength(joins);
      await over(t);
    }
  });

  it.each([
    ["archived again", { archived: true }],
    ["brought back", { archived: false }],
  ])(
    "reads a thread it keeps a name of and the session did not name, which Discord says while the pass reads other places: %s",
    async (_, changed) => {
      const slow = held();
      const member = { user_id: BOT, join_timestamp: "2026-01-01T00:00:00.000000+00:00" };
      const thread = {
        ...threadOf({ last_message_id: idAt(HOUR) }),
        thread_metadata: {
          locked: false,
          archive_timestamp: new Date(AT).toISOString(),
          ...changed,
        },
      };
      const t = begin({
        beats: true,
        kept: listened(3 * HOUR, {
          [broughtAs(THREAD)]: idAt(5 * HOUR),
          [followedAs(placeAt(1))]: idAt(5 * HOUR),
        }),
        rest: discordOf({ [THREAD]: [wrote(THREAD, HOUR, naming)], [placeAt(1)]: [] }, (asked) =>
          asked.path === `/channels/${THREAD}`
            ? { json: { ...thread, member } }
            : asked.path === `/channels/${placeAt(1)}/messages`
              ? slow.next()
              : undefined,
        ),
      });
      // The pass is at the first of the places the session named, as Discord says the thread.
      const channels = [channelOf(CHANNEL, idAt(5 * HOUR)), channelOf(placeAt(1), idAt(HOUR))];
      await stand(t, serverOf({ channels }));
      await t.pass(2 * SECOND);
      expect(swept(t)).toEqual([placeAt(1)]);
      await t.event("THREAD_UPDATE", { ...thread, guild_id: SERVER });
      slow.answer();
      await t.pass(2 * MINUTE);
      expect(swept(t).filter((place) => place === THREAD)).toHaveLength(1);
      expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
      await over(t);
    },
  );
});
