import { describe, expect, it } from "vitest";
import { discord } from "./discord.js";
import { DISCORD_REFUSED_WAIT_MS, discordClientOf } from "./discord-gateway.js";
import { DISCORD_SERVERS_WAIT_MS } from "./discord-hold.js";
import {
  answeredAs,
  carriedAs,
  directAs,
  followedAs,
  freshAs,
  keepDiscord,
  saidAs,
} from "./discord-kept.js";
import { DISCORD_FLAG } from "./discord-message.js";
import { discordTypingOf } from "./discord-status.js";
import { KEPT_LISTENED } from "./messenger-gap.js";
import { MAX_KEPT } from "./messenger-kept.js";
import { ownRunnerModules } from "./modules.js";
import {
  BOT,
  CHANNEL,
  DIRECT,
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
import { begin, place, stand, standing } from "./testing/discord-source.js";
import type { WakeListen } from "./types.js";

// The source as it runs (`testing/discord-source.ts`): Discord's side of everything here is the
// test's own, frames and answers as its documentation describes them, and some it would never
// send. Nothing connects anywhere.

const REFUSED =
  "the discord wake source is refused by Discord (authentication_failed); it looks again in a while";
/** How many sessions the source began: each said who it is once. */
const identified = (t: Awaited<ReturnType<typeof standing>>): number =>
  t.sockets.flatMap((one) => one.sent).filter((frame) => frame.op === 2).length;
/**
 * Has frames of Discord's be on their way as the source closes a connection: they arrive on it
 * after the close and before the socket ends, as what Discord sent a moment earlier does. For
 * every socket opened from here on, once each.
 */
const onTheirWayAtClose = (t: ReturnType<typeof begin>, frames: readonly unknown[]): void => {
  const open = t.host.socket;
  Object.assign(t.host, {
    socket: (url: string) => {
      const socket = open(url);
      const discords = t.socket();
      let said = false;
      return {
        ...socket,
        close: (code?: number) => {
          socket.close(code);
          if (!said) {
            said = true;
            for (const frame of frames) {
              discords.say(frame);
            }
          }
        },
      };
    },
  });
};
const ANOTHER =
  "the discord wake source finds another discord.bot_token in the account's store; it listens with that one";
/** Has a machine's log take one line no more, once: answers how often it threw. */
const unwritten = (t: ReturnType<typeof begin>, line: string): (() => number) => {
  const log = t.host.log;
  let threw = 0;
  Object.assign(t.host, {
    log: (one: string) => {
      if (one === line && threw === 0) {
        threw += 1;
        throw new Error("no room");
      }
      log(one);
    },
  });
  return () => threw;
};

describe("the discord wake source", () => {
  it("is a module the package ships, which listens, names its places and shows a status", () => {
    const source = ownRunnerModules({ user: "mira" }).wakeSources.get("discord");
    expect(source).toBe(discord);
    expect(discord.name).toBe("discord");
    expect(discord.place?.(`${CHANNEL}:${THREAD}`)).toEqual({
      conversation: CHANNEL,
      thread: THREAD,
    });
    expect(discord.place?.("general")).toBeUndefined();
    expect(typeof discord.show).toBe("function");
  });

  it("waits where the account keeps no token, and looks again in five minutes", async () => {
    const t = begin({ token: undefined });
    await t.settle();
    expect(t.stood).toEqual(["waiting: no discord.bot_token in the account's store"]);
    expect(t.reasons).toEqual(["no_token"]);
    expect(t.log).toEqual([
      "the discord wake source finds no discord.bot_token in the account's store",
    ]);
    expect(t.sockets).toHaveLength(0);
    expect(t.asked).toHaveLength(0);
    await t.pass(5 * 60_000);
    expect(t.log).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });

  it("listens within half a minute of the account keeping a token", async () => {
    let kept: string | undefined;
    const t = begin({ secret: () => kept });
    await t.settle();
    expect(t.stood).toEqual(["waiting: no discord.bot_token in the account's store"]);
    kept = TOKEN;
    await t.pass(29_999);
    expect(t.asked).toHaveLength(0);
    await t.pass(1);
    expect(t.asks()).toEqual(["GET /gateway/bot"]);
    expect(t.sockets).toHaveLength(1);
    expect(t.log).toEqual([
      "the discord wake source finds no discord.bot_token in the account's store",
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("ends its session once the account keeps the token no more, and stands as it does with none", async () => {
    let kept: string | undefined = TOKEN;
    const t = await standing({ secret: () => kept, beats: true });
    const calls = discordClientOf(t.kept);
    expect(t.stood.at(-1)).toBe("connected");
    const asked = t.asked.length;
    // A person takes the token out of the account's store: seen at the next look.
    kept = undefined;
    await t.pass(29_999);
    expect(t.socket().over()).toBe(false);
    await t.pass(1);
    // Closed as a session that is over, so that Discord shows the bot as away.
    expect(t.socket().closedWith).toEqual([1000]);
    expect(t.stood.at(-1)).toBe("waiting: no discord.bot_token in the account's store");
    expect(t.log.at(-1)).toBe(
      "the discord wake source finds no discord.bot_token in the account's store",
    );
    expect(discordClientOf(t.kept)).toBeUndefined();
    // The session that follows is another, which is sent nothing of what was written before it
    // stood: the moment kept stays the one of the last minute, and a read follows however soon.
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(t.now() - 30_000));
    // Nothing more is asked with the token that was: not by the calls made with it, not for
    // the sign that the bot types, not by the source.
    expect(await calls?.me({ until: t.stop.signal })).toEqual({
      ok: false,
      why: "no_token",
      refused: false,
      unasked: true,
    });
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    void discord.show?.(
      t.host,
      { state: "thinking" },
      { words: {}, now: t.now, time: () => "", signal: t.stop.signal },
    );
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    expect(t.asked).toHaveLength(asked);
    expect(t.sockets).toHaveLength(1);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
    t.stop.abort();
    await t.ended;
  });

  it("begins a session with the token the account keeps now, once it keeps another", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({ secret: () => kept, beats: true });
    const calls = discordClientOf(t.kept);
    kept = other;
    await t.pass(30_000);
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    expect(t.log.at(-1)).toBe(
      "the discord wake source finds another discord.bot_token in the account's store; it listens with that one",
    );
    // Where to connect is asked with the new one, and the session begun with it.
    expect(t.asked.at(-1)).toMatchObject({ method: "GET", path: "/gateway/bot" });
    expect(t.asked.at(-1)?.headers.authorization).toBe(`Bot ${other}`);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent).toMatchObject([{ op: 2, d: { token: other } }]);
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    expect(t.stood.at(-1)).toBe("connected");
    // The calls of the token that was ask nothing more, and the source listens with others.
    const asked = t.asked.length;
    expect(await calls?.me({ until: t.stop.signal })).toMatchObject({ ok: false, unasked: true });
    expect(t.asked).toHaveLength(asked);
    expect(discordClientOf(t.kept)).not.toBe(calls);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(other);
    t.stop.abort();
    await t.ended;
  });

  it("looks at the token at once where Discord refuses it on a call, and begins with another no sooner than Discord takes a session", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({
      secret: () => kept,
      rest: (asked) =>
        asked.headers.authorization === `Bot ${TOKEN}` && asked.path !== "/gateway/bot"
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    // The token is reset at Discord and the new one kept; a call with the one that was is refused.
    kept = other;
    const before = t.asked.length;
    expect(await discordClientOf(t.kept)?.me({ until: t.stop.signal })).toMatchObject({
      why: "unauthorized",
    });
    await t.settle();
    // Not at the interval: the session is ended at once, and where to connect asked with the new one.
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    expect(t.asked.slice(before).map((one) => [one.path, one.headers.authorization])).toEqual([
      ["/users/@me", `Bot ${TOKEN}`],
      ["/gateway/bot", `Bot ${other}`],
    ]);
    // Within the count of sessions: five seconds and a half after the one before it was begun.
    await t.pass(5499);
    expect(t.sockets).toHaveLength(1);
    await t.pass(1);
    expect(t.sockets).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });

  it("ends its session where Discord refuses the token on a call and the account keeps the same, says so, and asks again in five minutes", async () => {
    let looks = 0;
    const t = begin({
      beats: true,
      secret: () => {
        looks += 1;
        return TOKEN;
      },
      rest: (asked) =>
        asked.path === "/users/@me"
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    // Discord ends the session in a frame of its own, on its way as the source closes the
    // connection for the refusal.
    onTheirWayAtClose(t, [{ op: 9, d: false }]);
    await stand(t);
    const calls = discordClientOf(t.kept);
    const said = t.log.length;
    const looked = looks;
    // Three calls at once, each refused: the token is looked at once for them, and it is said once.
    const until = t.stop.signal;
    const answers = await Promise.all([
      calls?.me({ until }),
      calls?.me({ until }),
      calls?.me({ until }),
    ]);
    expect(answers.map((one) => one?.ok === false && one.why)).toEqual([
      "unauthorized",
      "unauthorized",
      "unauthorized",
    ]);
    await t.settle();
    expect(looks - looked).toBe(1);
    // As after the number Discord closes a connection with for the token: the session is
    // ended, so that Discord shows the bot as away, and the page says why.
    expect(t.socket().closedWith).toEqual([1000]);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    // No state in which the page says that the source is connected and its calls are refused:
    // the frame that came on that connection as it was closed is nobody's, so no line says
    // that Discord ended the session, nothing stands as connected by it and no session is
    // begun in its place; and the calls ask nothing more, by the refusal they remember.
    expect(t.log.slice(said)).toEqual([REFUSED]);
    expect(t.stood.filter((one) => one === "connected")).toHaveLength(1);
    expect(t.sockets).toHaveLength(1);
    expect(identified(t)).toBe(1);
    const asked = t.asked.length;
    expect(await calls?.typing(CHANNEL, { until })).toEqual({
      ok: false,
      why: "unauthorized",
      refused: true,
    });
    // Nor does the sign that the bot types ask with calls of its own meanwhile.
    discordTypingOf(t.kept).said(CHANNEL, t.now());
    void discord.show?.(
      t.host,
      { state: "thinking" },
      { words: {}, now: t.now, time: () => "", signal: until },
    );
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(t.asked).toHaveLength(asked);
    expect(t.sockets).toHaveLength(1);
    // Five minutes on the token is read again and Discord asked once, with calls that remember
    // nothing: it answers, and a session is begun.
    await t.pass(1);
    expect(t.asks().slice(asked)).toEqual(["GET /gateway/bot"]);
    expect(t.sockets).toHaveLength(2);
    expect(discordClientOf(t.kept)).not.toBe(calls);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent).toMatchObject([{ op: 2 }]);
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    expect(t.stood.at(-1)).toBe("connected");
    expect(t.log.filter((line) => line === REFUSED)).toHaveLength(1);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
    t.stop.abort();
    await t.ended;
  });

  it("asks a Discord that goes on refusing the token once every five minutes, and nothing else", async () => {
    let refuses = false;
    let fails = false;
    const t = await standing({
      beats: true,
      secret: () => {
        if (fails) {
          throw new Error("no store");
        }
        return TOKEN;
      },
      rest: () =>
        refuses ? { status: 401, json: { message: "401: Unauthorized", code: 0 } } : undefined,
    });
    refuses = true;
    // The look that follows the refusal fails: the token is taken for the one kept still.
    fails = true;
    const before = t.asked.length;
    expect(await discordClientOf(t.kept)?.typing(CHANNEL, { until: t.stop.signal })).toMatchObject({
      why: "unauthorized",
    });
    await t.settle();
    fails = false;
    expect(t.socket().closedWith).toEqual([1000]);
    expect(t.log.filter((line) => line === REFUSED)).toHaveLength(1);
    // An hour of it: one question for the address each five minutes, each refused and said.
    await t.pass(60 * 60_000);
    expect(t.asks().slice(before)).toEqual([
      `POST /channels/${CHANNEL}/typing`,
      ...Array.from({ length: 12 }, () => "GET /gateway/bot"),
    ]);
    expect(t.sockets).toHaveLength(1);
    expect(t.log.filter((line) => line === REFUSED)).toHaveLength(13);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
    t.stop.abort();
    await t.ended;
  });

  it("ends nothing where a look at the token fails, and goes by the next one", async () => {
    let fails = false;
    let kept: string | undefined = TOKEN;
    const t = await standing({
      beats: true,
      secret: () => {
        if (fails) {
          throw new Error("no store");
        }
        return kept;
      },
    });
    const calls = discordClientOf(t.kept);
    const said = [...t.log];
    const stood = [...t.stood];
    // The account's store cannot be read at one look: nothing says that the token is gone.
    fails = true;
    await t.pass(30_000);
    expect(t.socket().over()).toBe(false);
    expect(t.log).toEqual(said);
    expect(t.stood).toEqual(stood);
    expect(discordClientOf(t.kept)).toBe(calls);
    expect(await calls?.typing(CHANNEL, { until: t.stop.signal })).toEqual({ ok: true });
    // Nor where the host throws before it answers anything: nobody waits for a look, and none fails.
    fails = false;
    const secret = t.host.secret;
    Object.assign(t.host, {
      secret: () => {
        throw new Error("no store");
      },
    });
    await t.pass(30_000);
    expect(t.socket().over()).toBe(false);
    expect(t.log).toEqual(said);
    expect(t.stood).toEqual(stood);
    Object.assign(t.host, { secret });
    // The next look reads it: the token was taken out meanwhile.
    kept = undefined;
    await t.pass(30_000);
    expect(t.socket().closedWith).toEqual([1000]);
    expect(t.stood.at(-1)).toBe("waiting: no discord.bot_token in the account's store");
    t.stop.abort();
    await t.ended;
  });

  it("listens with another token found at a look also where the line that says so cannot be written", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({ secret: () => kept, beats: true });
    const threw = unwritten(t, ANOTHER);
    kept = other;
    await t.pass(30_000);
    expect(threw()).toBe(1);
    // The session of the token that was is ended all the same, and the next begun with the other.
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    expect(t.asked.at(-1)?.headers.authorization).toBe(`Bot ${other}`);
    expect(t.sockets).toHaveLength(2);
    expect(t.log).not.toContain(ANOTHER);
    t.stop.abort();
    await t.ended;
  });

  it("listens with another token found after a call Discord refused also where the line that says so cannot be written", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({
      secret: () => kept,
      rest: (asked) =>
        asked.headers.authorization === `Bot ${TOKEN}` && asked.path !== "/gateway/bot"
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    const threw = unwritten(t, ANOTHER);
    kept = other;
    // Nobody waits for the look that follows the refusal: what it throws would be nobody's.
    await discordClientOf(t.kept)?.me({ until: t.stop.signal });
    await t.settle();
    expect(threw()).toBe(1);
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    expect(t.asked.at(-1)?.headers.authorization).toBe(`Bot ${other}`);
    expect(t.log).not.toContain(ANOTHER);
    t.stop.abort();
    await t.ended;
  });

  it("begins no session in place of one Discord ends in a frame as it refuses the token on a call", async () => {
    const t = await standing({
      beats: true,
      rest: (asked) =>
        asked.path === "/users/@me"
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    const calls = discordClientOf(t.kept);
    // The call and the frame together, which stages one order: the frame is taken first, so the
    // session is Discord's to have ended, and the refusal lands in the wait before the next.
    // That session is followed by none, and the refusal is said once. The other order, the
    // refusal first and the frame on its way as the source closes, is the test above of a token
    // refused on a call while the account keeps the same.
    const refused = calls?.me({ until: t.stop.signal });
    t.socket().say({ op: 9, d: false });
    expect(await refused).toMatchObject({ why: "unauthorized" });
    await t.settle();
    expect(t.stood.slice(-2)).toEqual([
      "waiting: Discord ended the session",
      "waiting: Discord refuses the token kept as discord.bot_token",
    ]);
    expect(t.log.filter((line) => line === REFUSED)).toHaveLength(1);
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(t.stood.filter((one) => one === "connected")).toHaveLength(1);
    expect(t.sockets).toHaveLength(1);
    expect(identified(t)).toBe(1);
    expect(t.asks().filter((one) => one === "GET /gateway/bot")).toHaveLength(1);
    expect(t.log.filter((line) => line === REFUSED)).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("waits the refusal of a token on a call out no longer than the account keeps that token", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({
      beats: true,
      secret: () => kept,
      rest: (asked) =>
        asked.path === "/users/@me" && asked.headers.authorization === `Bot ${TOKEN}`
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    await discordClientOf(t.kept)?.me({ until: t.stop.signal });
    await t.settle();
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    // The token is reset at Discord and the new one kept: seen at the next look.
    kept = other;
    await t.pass(30_000);
    expect(t.log.at(-1)).toBe(
      "the discord wake source finds another discord.bot_token in the account's store; it listens with that one",
    );
    expect(t.asked.at(-1)).toMatchObject({ method: "GET", path: "/gateway/bot" });
    expect(t.asked.at(-1)?.headers.authorization).toBe(`Bot ${other}`);
    expect(t.sockets).toHaveLength(2);
    // And as the runner stops while it waits, at once.
    const stopped = await standing({
      beats: true,
      rest: (asked) =>
        asked.path === "/users/@me"
          ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
          : undefined,
    });
    await discordClientOf(stopped.kept)?.me({ until: stopped.stop.signal });
    await stopped.pass(60_000);
    stopped.stop.abort();
    await stopped.ended;
    expect(stopped.sockets).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("stands refused with a token Discord refuses for no longer than the account keeps it", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({ secret: () => kept });
    t.socket().end(4004);
    await t.pass(1000);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    // The five minutes are not waited out once the account keeps another.
    kept = other;
    await t.pass(30_000);
    expect(t.sockets).toHaveLength(2);
    expect(t.asked.at(-1)?.headers.authorization).toBe(`Bot ${other}`);
    t.stop.abort();
    await t.ended;
  });

  it("raises a wake for a direct message, and keeps the conversation by name", async () => {
    const t = await standing({ writers: () => [] });
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(1);
    expect(t.raised[0]).toMatchObject({ key: `discord:${DIRECT}` });
    expect(t.lines()).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      "> Are you there?",
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    // Who wrote is asked by each server the bot is in.
    expect(t.askedOf).toEqual([[{ workspace: SERVER, account: TOM }]]);
    expect(t.kept.get(directAs(DIRECT))).toBe(idAt());
    expect(t.kept.get(carriedAs(idAt()))).toBe("woke");
    // The same event come again, after a session gone on with say, wakes nobody twice.
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("is woken by nothing of its own, follows the channel it wrote in, and notes what is written there next", async () => {
    const t = await standing();
    const own = { author: { id: BOT, bot: true } };
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000) }));
    // Nothing but the moment it listened at, which a session that stands keeps (ADR-0325).
    expect(Object.fromEntries(t.kept)).toEqual({ [KEPT_LISTENED]: String(AT) });
    await t.event("MESSAGE_CREATE", typed({ ...own, id: idAt(8000), mentions: [{ id: BOT }] }));
    expect(t.raised).toHaveLength(0);
    // And when it wrote there: what is written to it there next wakes it at once for a
    // while, whoever writes it (ADR-0354).
    expect(Object.fromEntries(t.kept)).toEqual({
      [KEPT_LISTENED]: String(AT),
      [followedAs(CHANNEL)]: idAt(8000),
      [`out:o:${CHANNEL}`]: String(AT - 8000),
    });
    // What wakes nobody there is noted by the first such message, until it is handed over.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000) }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(6000) }));
    expect(t.kept.get(freshAs(CHANNEL))).toBe(idAt(7000));
    // An edit, a deletion and a reaction are nobody's, and neither is a reply in a thread it is no member of.
    await t.event("MESSAGE_UPDATE", typed({ id: idAt(7000), mentions: [{ id: BOT }] }));
    await t.event("MESSAGE_DELETE", { id: idAt(7000), channel_id: CHANNEL, guild_id: SERVER });
    await t.event("MESSAGE_REACTION_ADD", { message_id: idAt(7000), channel_id: CHANNEL });
    await t.event("THREAD_CREATE", threadOf({ newly_created: true }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(5000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(0);
    expect(t.kept.size).toBe(4);
    // Its own message in a direct conversation keeps that conversation too.
    await t.event(
      "MESSAGE_CREATE",
      typed({ ...own, id: idAt(4000), channel_id: DIRECT, guild_id: undefined }),
    );
    expect(t.kept.get(directAs(DIRECT))).toBe(idAt(4000));
    t.stop.abort();
    await t.ended;
  });

  it("keeps the channel something was written in last among the latest names, and never as followed from an earlier message", async () => {
    const t = await standing();
    const own = { author: { id: BOT, bot: true } };
    const followed = () => [...t.kept.keys()].filter((name) => name.startsWith("followed:"));
    await t.event("MESSAGE_CREATE", typed({ ...own, id: idAt(9000) }));
    await t.event("MESSAGE_CREATE", typed({ ...own, id: idAt(8000), channel_id: OTHER_CHANNEL }));
    expect(followed()).toEqual([followedAs(CHANNEL), followedAs(OTHER_CHANNEL)]);
    // What wakes nobody there says as well that the channel is one of the latest.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000) }));
    expect(followed()).toEqual([followedAs(OTHER_CHANNEL), followedAs(CHANNEL)]);
    await t.event("MESSAGE_CREATE", typed({ ...own, id: idAt(9500) }));
    expect(t.kept.get(followedAs(CHANNEL))).toBe(idAt(9000));
    t.stop.abort();
    await t.ended;
  });

  it("is woken by a message that names it after a hundred others, and after as many as the words can hold", async () => {
    const others = Array.from({ length: 200 }, (_, at) => ({
      id: String(60000000000000000n + BigInt(at)),
    }));
    const t = await standing();
    for (const [before, at] of [
      [100, 9000],
      [200, 8000],
    ] as const) {
      await t.event(
        "MESSAGE_CREATE",
        typed({ id: idAt(at), mentions: [...others.slice(0, before), { id: BOT }] }),
      );
    }
    expect(t.raised).toHaveLength(2);
    expect(t.lines(1)[0]).toBe(
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread`,
    );
    t.stop.abort();
    await t.ended;
  });

  it("follows no channel the account let go by its word, whatever is written or said there", async () => {
    const t = await standing({ listens: () => [place(CHANNEL, undefined, true, AT - 60_000)] });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), author: { id: BOT, bot: true } }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), mentions: [{ id: BOT }] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000) }));
    // The mention wakes all the same.
    expect(t.lines()[0]).toBe(
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread`,
    );
    expect(t.kept.has(followedAs(CHANNEL))).toBe(false);
    expect(t.kept.has(freshAs(CHANNEL))).toBe(false);
    t.stop.abort();
    await t.ended;
  });

  it("follows a channel the account said to follow, and one it was named in, from then on", async () => {
    const t = await standing({ listens: () => [place(CHANNEL, undefined, false, AT - 60_000)] });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000) }));
    expect(t.kept.get(freshAs(CHANNEL))).toBe(idAt(9000));
    t.stop.abort();
    await t.ended;

    const named = await standing();
    await named.event("MESSAGE_CREATE", typed({ id: idAt(9000), mentions: [{ id: BOT }] }));
    expect(named.lines()[0]).toBe(
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:${CHANNEL} --off)`,
    );
    expect(named.kept.get(followedAs(CHANNEL))).toBe(idAt(9000));
    // The next mention there begins nothing, and what names nobody is noted.
    await named.event("MESSAGE_CREATE", typed({ id: idAt(8000), mentions: [{ id: BOT }] }));
    expect(named.lines(1)[0]).toBe(
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread`,
    );
    await named.event("MESSAGE_CREATE", typed({ id: idAt(7000) }));
    expect(named.kept.get(freshAs(CHANNEL))).toBe(idAt(7000));
    named.stop.abort();
    await named.ended;
  });

  it("joins a thread the account is named in, and is woken by what is written there once a member", async () => {
    const t = await standing({}, serverOf({ threads: [threadOf()] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(0);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(8000), channel_id: THREAD, mentions: [{ id: BOT }] }),
    );
    expect(t.asks()).toContain(`PUT /channels/${THREAD}/thread-members/@me`);
    expect(t.raised[0]).toMatchObject({ key: `discord:${CHANNEL}:${THREAD}` });
    expect(t.lines()[0]).toBe(
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD}, which you follow from here on: what is written there wakes you (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
    );
    // Discord says that the bot is a member, and what is written there wakes it.
    await t.event("THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      added_members: [{ id: THREAD, user_id: BOT }],
    });
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(7000), channel_id: THREAD, author: { id: NOVA, bot: true } }),
    );
    expect(t.lines(1)[0]).toBe(
      `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${NOVA} through an app, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
    );
    // Said to another by name, its wake waits.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(6000), channel_id: THREAD, mentions: [{ id: NOVA }] }),
    );
    expect(t.raised[2]).toMatchObject({ waits: true });
    t.stop.abort();
    await t.ended;
  });

  it("joins and leaves a thread as the account said, once for each word", async () => {
    const said: WakeListen[] = [place(CHANNEL, THREAD, false, AT - 60_000)];
    const t = await standing({ listens: () => said }, serverOf({ threads: [threadOf()] }));
    const join = `PUT /channels/${THREAD}/thread-members/@me`;
    const leave = `DELETE /channels/${THREAD}/thread-members/@me`;
    expect(t.asks().filter((one) => one === join)).toHaveLength(1);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === join)).toHaveLength(1);
    // The account lets it go: looked at within a quarter of a minute, and brought about once.
    said.splice(0, 1, place(CHANNEL, THREAD, true, AT + 1000));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === leave)).toHaveLength(1);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT + 1000));
    t.stop.abort();
    await t.ended;
    expect(t.asks().filter((one) => one === leave)).toHaveLength(1);
    expect(t.log.filter((line) => line.includes("thread"))).toEqual([]);
  });

  it("joins a thread the account wrote in where it is no member, once, and leaves none it followed again since its word", async () => {
    const said: WakeListen[] = [];
    const t = await standing({ listens: () => said }, serverOf({ threads: [threadOf()] }));
    const join = `PUT /channels/${THREAD}/thread-members/@me`;
    const leave = `DELETE /channels/${THREAD}/thread-members/@me`;
    const own = (before: number): Record<string, unknown> =>
      typed({ id: idAt(before), channel_id: THREAD, author: { id: BOT, bot: true } });
    await t.event("MESSAGE_CREATE", own(9000));
    await t.event("MESSAGE_CREATE", own(8000));
    expect(t.raised).toHaveLength(0);
    expect(t.asks().filter((one) => one === join)).toHaveLength(1);
    // Discord says that the bot is a member: what is written there wakes it.
    await t.event("THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      added_members: [{ id: THREAD, user_id: BOT }],
    });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(7000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(1);
    // The account let the thread go and wrote there after that word, before the source looked
    // at the word: it follows the thread again, and the bot leaves nothing.
    said.push(place(CHANNEL, THREAD, true, AT - 5000));
    await t.event("MESSAGE_CREATE", own(1000));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === leave)).toHaveLength(0);
    // The word is outweighed, not brought about: nothing is kept of it as done.
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.kept.get(followedAs(THREAD))).toBe(idAt(1000));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(500), channel_id: THREAD }));
    expect(t.raised).toHaveLength(2);
    expect(t.asks().filter((one) => one === join)).toHaveLength(1);
    t.stop.abort();
    await t.ended;

    // Where Discord refuses the joining, the runner's lines say why once, and it is asked again
    // only where the account writes there again, a try a message.
    const refused = await standing(
      {
        rest: (asked) =>
          asked.method === "PUT"
            ? { status: 403, json: { code: 50001, message: "Missing Access" } }
            : undefined,
      },
      serverOf({ threads: [threadOf()] }),
    );
    await refused.event("MESSAGE_CREATE", own(9000));
    await refused.pass(16_000);
    expect(refused.asks().filter((one) => one === join)).toHaveLength(1);
    await refused.event("MESSAGE_CREATE", own(8000));
    expect(refused.asks().filter((one) => one === join)).toHaveLength(2);
    expect(refused.log.filter((line) => line.includes("thread"))).toEqual([
      "the discord wake source could not join a thread the account wrote in or was named in (missing_access)",
    ]);
    refused.stop.abort();
    await refused.ended;
  });

  it("wakes for what is written in a thread between the mention that has the bot join it and the join", async () => {
    let answer = (): void => undefined;
    const once = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const t = await standing(
      { rest: (asked) => (asked.method === "PUT" ? { status: 204, once } : undefined) },
      serverOf({ threads: [threadOf()] }),
    );
    const named = { content: `<@${BOT}> a question`, mentions: [{ id: BOT }] };
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), channel_id: THREAD }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), channel_id: THREAD, ...named }));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(7500), channel_id: THREAD, content: "By noon, please." }),
    );
    answer();
    await t.settle();
    // Discord says when the bot joined: after both.
    await t.event("THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      added_members: [
        { user_id: BOT, join_timestamp: new Date(AT - 7000).toISOString().replace("Z", "+00:00") },
      ],
    });
    // The two after the first wake, each once, and one join is asked for.
    expect(t.raised).toHaveLength(2);
    expect(t.lines(1)).toContain("> By noon, please.");
    expect(t.asks().filter((one) => one.startsWith("PUT"))).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("tries the join of a thread it was named in again by itself where Discord did not take it, and not once the account let the thread go", async () => {
    const said: WakeListen[] = [];
    let down = true;
    const t = await standing(
      {
        listens: () => said,
        rest: (asked) => (asked.method === "PUT" && down ? { status: 503, json: {} } : undefined),
      },
      serverOf({ threads: [threadOf()] }),
    );
    const joins = (): number => t.asks().filter((one) => one.startsWith("PUT")).length;
    const named = { content: `<@${BOT}> a question`, mentions: [{ id: BOT }] };
    await t.event("MESSAGE_CREATE", typed({ id: idAt(8000), channel_id: THREAD, ...named }));
    expect(t.raised).toHaveLength(1);
    const asked = joins();
    // The account lets the thread go: a call of a role wakes it there still, and joins nothing.
    said.push(place(CHANNEL, THREAD, true, AT - 5000));
    const call = { content: `<@&${ROLE}> all of you`, mention_roles: [ROLE] };
    await t.event("MESSAGE_CREATE", typed({ id: idAt(4000), channel_id: THREAD, ...call }));
    expect(t.raised).toHaveLength(2);
    expect(joins()).toBe(asked);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(3500), channel_id: THREAD, content: "By noon, please." }),
    );
    expect(t.raised).toHaveLength(2);
    // Named there again, and nothing written after it.
    await t.event("MESSAGE_CREATE", typed({ id: idAt(3000), channel_id: THREAD, ...named }));
    expect(t.raised).toHaveLength(3);
    const again = joins();
    expect(again).toBeGreaterThan(asked);
    down = false;
    await t.pass(5 * 60_000);
    expect(joins()).toBe(again + 1);
    t.stop.abort();
    await t.ended;
  });

  it("wakes for what is written after a mention in a thread the bot is leaving by the account's word, while it goes back", async () => {
    const said: WakeListen[] = [];
    const slow = () => {
      let answer = (): void => undefined;
      const once = new Promise<void>((resolve) => {
        answer = resolve;
      });
      return { once, answer: () => answer() };
    };
    const [leaving, joining] = [slow(), slow()];
    const t = await standing(
      {
        listens: () => said,
        rest: (asked) =>
          asked.method === "DELETE"
            ? { status: 204, once: leaving.once }
            : asked.method === "PUT"
              ? { status: 204, once: joining.once }
              : undefined,
      },
      serverOf({
        threads: [
          threadOf({
            member: { join_timestamp: new Date(AT - 90_000).toISOString().replace("Z", "+00:00") },
          }),
        ],
      }),
    );
    said.push(place(CHANNEL, THREAD, true, AT - 5000));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one.startsWith("DELETE"))).toHaveLength(1);
    const named = { content: `<@${BOT}> a question`, mentions: [{ id: BOT }] };
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-16_000), channel_id: THREAD, ...named }));
    leaving.answer();
    await t.settle();
    expect(t.asks().filter((one) => one.startsWith("PUT"))).toHaveLength(1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-16_500), channel_id: THREAD, content: "By noon, please." }),
    );
    joining.answer();
    await t.settle();
    expect(t.raised).toHaveLength(2);
    expect(t.lines(1)).toContain("> By noon, please.");
    t.stop.abort();
    await t.ended;
  });

  it("counts a word Discord refused as acted on, and asks again past a limit on requests", async () => {
    const refused = await standing({
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT"
          ? { status: 403, json: { code: 50001, message: "Missing Access" } }
          : undefined,
    });
    await refused.pass(16_000);
    expect(refused.asks().filter((one) => one.startsWith("PUT"))).toHaveLength(1);
    expect(refused.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    expect(refused.log).toContain(
      "the discord wake source could not join a thread as the account said (missing_access)",
    );
    refused.stop.abort();
    await refused.ended;

    let limited = true;
    const t = await standing({
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT" && limited
          ? {
              status: 429,
              json: { retry_after: 10, global: false },
              headers: { "retry-after": "10" },
            }
          : undefined,
    });
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    limited = false;
    await t.pass(16_000);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    t.stop.abort();
    await t.ended;
  });

  it("asks again past a limit Discord numbers, whichever it names, and counts no such word as acted on", async () => {
    let limited = true;
    const t = await standing({
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT" && limited
          ? {
              status: 429,
              json: { code: 20028, retry_after: 10, global: false },
              headers: { "retry-after": "10" },
            }
          : undefined,
    });
    expect(t.log).toContain(
      "the discord wake source could not join a thread as the account said (write_limit)",
    );
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    limited = false;
    await t.pass(16_000);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    t.stop.abort();
    await t.ended;
  });

  it("holds what a runner before it kept to its own shapes", async () => {
    const kept = new Map([
      [carriedAs(idAt(9000)), "woke"],
      [carriedAs(idAt(8000)), "run this"],
      [followedAs(CHANNEL), "999999999999999999999999999"],
      [directAs(DIRECT), idAt(9000)],
      [saidAs(THREAD), "1800000000000"],
      ["said:thread", "1800000000000"],
      [saidAs(CHANNEL), "soon"],
      ["token", "something of another's"],
      [`brought:${CHANNEL}:${THREAD}`, idAt(9000)],
    ]);
    const t = begin({ kept });
    await t.settle();
    expect(Object.fromEntries(t.kept)).toEqual({
      [carriedAs(idAt(9000))]: "woke",
      [directAs(DIRECT)]: idAt(9000),
      [saidAs(THREAD)]: "1800000000000",
    });
    t.stop.abort();
    await t.ended;
  });

  it("passes over an event that does not read, and listens on", async () => {
    const t = await standing();
    for (const data of [
      undefined,
      null,
      "words",
      [],
      {},
      { id: "not an id", channel_id: DIRECT },
      { id: idAt(), channel_id: DIRECT, author: { id: TOM }, type: 0, mentions: { length: 1e9 } },
      { id: idAt(), channel_id: { toString: () => DIRECT }, author: { id: TOM }, type: 0 },
    ]) {
      await t.event("MESSAGE_CREATE", data);
      await t.event("GUILD_CREATE", data);
      await t.event("THREAD_LIST_SYNC", data);
    }
    // The one of them that is a message wakes: what it names is no list, and names nobody.
    expect(t.raised).toHaveLength(1);
    expect(t.log.filter((line) => line.includes("could not take an event"))).toEqual([]);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-1000), channel_id: DIRECT, guild_id: undefined }),
    );
    expect(t.raised).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });

  it("raises what it heard before it ended, with nothing more read for it", async () => {
    const t = await standing({
      rest: (asked) =>
        asked.method === "GET" && asked.path.endsWith("/messages") ? { silent: true } : undefined,
    });
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(0);
    t.stop.abort();
    await t.ended;
    expect(t.lines()).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      "> Are you there?",
      "# What was said there before it could not be read (stopped)",
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
  });

  it("says of a wake that waited behind another as the runner stopped that it stopped, and ends its calls once that one is raised", async () => {
    const t = await standing({
      rest: (asked) =>
        asked.method === "GET" && asked.path.endsWith("/messages") ? { silent: true } : undefined,
    });
    const calls = discordClientOf(t.kept);
    // Two messages: the read for the first is under way, and the second waits behind it.
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-1000), channel_id: CHANNEL, mentions: [{ id: BOT }] }),
    );
    expect(t.raised).toHaveLength(0);
    const asked = t.asked.length;
    t.stop.abort();
    await t.ended;
    expect(t.raised).toHaveLength(2);
    expect(t.lines(0)).toContain("# What was said there before it could not be read (stopped)");
    // The one behind it asked Discord nothing, and says why as the first does: the calls it
    // was heard with were not ended before it was raised.
    expect(t.lines(1)).toContain("# What was said there before it could not be read (stopped)");
    expect(t.asked).toHaveLength(asked);
    // They are ended once the source is: nothing more is asked with them.
    expect(await calls?.me({ until: new AbortController().signal })).toEqual({
      ok: false,
      why: "no_token",
      refused: false,
      unasked: true,
    });
    expect(t.asked).toHaveLength(asked);
  });

  it("ends its calls as the runner stops also where a turn among its wakes had failed", async () => {
    // What the source keeps takes one name no more: the turn that keeps it fails.
    let full = false;
    const kept = new (class extends Map<string, string> {
      override set(name: string, value: string): this {
        if (full && name === carriedAs(idAt())) {
          throw new RangeError("no room");
        }
        return super.set(name, value);
      }
    })();
    const t = await standing({ kept });
    const calls = discordClientOf(t.kept);
    full = true;
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(1);
    expect(t.log.at(-1)).toBe("a turn among a wake source's wakes failed (RangeError)");
    // The source ends with that failure, as the runner is told, and its calls are ended all the
    // same.
    t.stop.abort();
    await expect(t.ended).rejects.toThrow("no room");
    const asked = t.asked.length;
    expect(await calls?.me({ until: new AbortController().signal })).toEqual({
      ok: false,
      why: "no_token",
      refused: false,
      unasked: true,
    });
    expect(t.asked).toHaveLength(asked);
  });

  it("ends its calls as the runner stops also where what waited for a session's servers cannot be taken, nor that be said", async () => {
    // What the source keeps takes the direct conversation's name no more, and the machine's log
    // not the line that says so of a message held: the end of what was held throws, before the
    // wakes are ended.
    const kept = new (class extends Map<string, string> {
      override set(name: string, value: string): this {
        if (name === directAs(DIRECT)) {
          throw new RangeError("no room");
        }
        return super.set(name, value);
      }
    })();
    const t = begin({ kept });
    const threw = unwritten(
      t,
      "the discord wake source could not take a message it held (RangeError)",
    );
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    const calls = discordClientOf(t.kept);
    // Heard before the session's servers were said: it waits for them, and the source ends first.
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(0);
    t.stop.abort();
    await expect(t.ended).rejects.toThrow("no room");
    expect(threw()).toBe(1);
    const asked = t.asked.length;
    expect(await calls?.me({ until: new AbortController().signal })).toEqual({
      ok: false,
      why: "no_token",
      refused: false,
      unasked: true,
    });
    expect(t.asked).toHaveLength(asked);
  });

  it("shows the bot as typing where something was said to the agent itself, and nowhere else", async () => {
    const t = await standing({}, serverOf({ threads: [threadOf({ member: {} })] }));
    const shown = new AbortController();
    const thinking = () =>
      void discord.show?.(
        t.host,
        { state: "thinking" },
        { words: {}, now: t.now, time: () => "", signal: shown.signal },
      );
    await t.event("MESSAGE_CREATE", typed({ id: idAt(9000), channel_id: THREAD }));
    thinking();
    await t.settle();
    expect(t.asks().filter((one) => one.endsWith("/typing"))).toEqual([]);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(8000), channel_id: DIRECT, guild_id: undefined }),
    );
    thinking();
    await t.settle();
    expect(t.asks().filter((one) => one.endsWith("/typing"))).toEqual([
      `POST /channels/${DIRECT}/typing`,
    ]);
    shown.abort();
    t.stop.abort();
    await t.ended;
  });
});

/** A moment as Discord writes one, so long before the tests' moment. */
const stamp = (before: number): string =>
  new Date(AT - before).toISOString().replace("Z", "000+00:00");
const JOIN = `PUT /channels/${THREAD}/thread-members/@me`;
const LEAVE = `DELETE /channels/${THREAD}/thread-members/@me`;
/** The thread with the bot a member of it since so long before the tests' moment. */
const memberSince = (before: number): Record<string, unknown> =>
  threadOf({ member: { join_timestamp: stamp(before) } });

describe("the discord wake source, through what Discord says out of order", () => {
  it("takes what is heard before a session's servers were said once they were, a direct message among it", async () => {
    const t = begin({ writers: () => [] });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(3000), channel_id: DIRECT, guild_id: undefined }),
    );
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(2000), channel_id: THREAD, channel_type: 11 }),
    );
    expect(t.raised).toHaveLength(0);
    await t.event("GUILD_CREATE", serverOf({ threads: [memberSince(90_000)] }));
    // Who wrote the direct message is asked by the server, and the thread is one the bot follows.
    expect(t.askedOf[0]).toEqual([{ workspace: SERVER, account: TOM }]);
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${DIRECT}`,
      `discord:${CHANNEL}:${THREAD}`,
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("waits for a server Discord does not say no longer than a few seconds, and takes what waits as the source ends", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(3000), channel_id: DIRECT, guild_id: undefined }),
    );
    await t.pass(DISCORD_SERVERS_WAIT_MS - 1);
    expect(t.raised).toHaveLength(0);
    await t.pass(1);
    expect(t.raised).toHaveLength(1);
    t.stop.abort();
    await t.ended;

    const ending = begin();
    await ending.settle();
    ending.socket().say(hello());
    ending.socket().say(ready());
    await ending.settle();
    await ending.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(3000), channel_id: DIRECT, guild_id: undefined }),
    );
    ending.stop.abort();
    await ending.ended;
    expect(ending.lines()[0]).toBe(
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
    );
  });

  it("looks at the account's words once the servers were said, and takes two spellings of a thread for one", async () => {
    // Named under its channel to follow, then by its own id to let go: the last word is the word.
    const said = [
      place(CHANNEL, THREAD, false, AT - 60_000),
      place(THREAD, undefined, true, AT - 30_000),
    ];
    const t = begin({ listens: () => said });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    await t.pass(DISCORD_SERVERS_WAIT_MS - 1000);
    // Before the server was said the source knows no thread, and asks nothing.
    expect(t.asks().filter((one) => one.includes("thread-members"))).toEqual([]);
    await t.event("GUILD_CREATE", serverOf({ threads: [memberSince(90_000)] }));
    expect(t.asks().filter((one) => one.includes("thread-members"))).toEqual([LEAVE]);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 30_000));
    t.stop.abort();
    await t.ended;
  });

  it("wakes by the message that brings an archived thread back, heard before the bot's membership of it", async () => {
    const t = await standing();
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(1000), channel_id: THREAD, channel_type: 11 }),
    );
    await t.event("THREAD_UPDATE", threadOf());
    expect(t.raised).toHaveLength(0);
    await t.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(90_000),
    });
    expect(t.lines()[0]).toBe(
      `# A message in a thread you follow in the channel ${CHANNEL} at Discord, from the account ${TOM}, in the thread ${THREAD} (let it go: console agent listen discord:${CHANNEL}:${THREAD} --off)`,
    );
    // Once: the event come again raises nothing.
    await t.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(90_000),
    });
    expect(t.raised).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("wakes by an app's answer once it is there, and by a message sent without a notification", async () => {
    const t = await standing();
    const answer = { id: idAt(2000), type: 20, mentions: [{ id: BOT }] };
    await t.event("MESSAGE_CREATE", typed({ ...answer, content: "", flags: DISCORD_FLAG.loading }));
    expect(t.raised).toHaveLength(0);
    await t.event("MESSAGE_UPDATE", typed({ ...answer, content: "Here it is" }));
    expect(t.lines().slice(0, 2)).toEqual([
      `# A mention in the channel ${CHANNEL} at Discord, from the account ${TOM}, outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:${CHANNEL} --off)`,
      "> Here it is",
    ]);
    await t.event("MESSAGE_UPDATE", typed({ ...answer, content: "Here it is, mended" }));
    expect(t.raised).toHaveLength(1);
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(1000), mentions: [{ id: BOT }], flags: DISCORD_FLAG.silent }),
    );
    expect(t.raised).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });

  it("notes nothing where no kind is said of a followed id, and wakes once the membership is said", async () => {
    // The account follows an id the source knows nothing of: a thread that was archived when
    // the session began, which a message brings back. The event of the message names no kind.
    const t = await standing({ listens: () => [place(THREAD, undefined, false, AT - 60_000)] });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(1000), channel_id: THREAD }));
    expect(t.raised).toEqual([]);
    expect([...t.kept.keys()].filter((name) => name.startsWith("fresh:"))).toEqual([]);
    await t.event("THREAD_UPDATE", threadOf());
    await t.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: "2026-01-15T08:00:00.000000+00:00",
    });
    expect(t.raised.map((wake) => wake.key)).toEqual([`discord:${CHANNEL}:${THREAD}`]);
    expect(t.lines(0)[0]).toContain("# A message in a thread you follow");
    t.stop.abort();
    await t.ended;
  });

  it("names a thread it did not know under its channel, by asking Discord of it once", async () => {
    const t = await standing({
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${THREAD}`
          ? { json: threadOf() }
          : undefined,
    });
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(2000), channel_id: THREAD, channel_type: 11, mentions: [{ id: BOT }] }),
    );
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(1000), channel_id: THREAD, channel_type: 11, mentions: [{ id: BOT }] }),
    );
    expect(t.raised.map((wake) => wake.key)).toEqual([
      `discord:${CHANNEL}:${THREAD}`,
      `discord:${CHANNEL}:${THREAD}`,
    ]);
    expect(t.asks().filter((one) => one === `GET /channels/${THREAD}`)).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });
});

describe("the discord wake source, a thread let go and followed again", () => {
  it("leaves no thread the bot was added to after the word, with nothing kept, through a session begun anew", async () => {
    const said = [place(CHANNEL, THREAD, true, AT - 60_000)];
    const t = await standing(
      { beats: true, listens: () => said },
      serverOf({ threads: [memberSince(30_000)] }),
    );
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === LEAVE)).toEqual([]);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-1000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(1);
    // What the source kept is lost, and a session begins anew: Discord says the membership again.
    t.kept.clear();
    t.socket().end(4009);
    await t.pass(10_000);
    await stand(t, serverOf({ threads: [memberSince(30_000)] }));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === LEAVE)).toEqual([]);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-30_000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });

  it.each([
    ["ahead of", 90_000],
    ["behind", -90_000],
  ])(
    "wakes for what is written in a thread the bot was added to again after the word that let it go, with Discord's clock a minute and a half %s the runner's",
    async (_, ahead) => {
      /** The moment it is by Discord's clock. */
      let clock = AT + ahead;
      const passes = async (ms: number): Promise<void> => {
        await t.pass(ms);
        clock += ms;
      };
      const t = await standing({
        ahead,
        listens: () => [place(CHANNEL, THREAD, true, AT + ahead - 60_000)],
      });
      await t.event("THREAD_CREATE", threadOf());
      const added = (joined: number) => ({
        id: THREAD,
        guild_id: SERVER,
        added_members: [
          { id: THREAD, user_id: BOT, join_timestamp: new Date(joined).toISOString(), flags: 0 },
        ],
      });
      const writes = async (content: string): Promise<void> => {
        await t.event(
          "MESSAGE_CREATE",
          typed({ id: idAt(AT - clock), channel_id: THREAD, content }),
        );
        await passes(1000);
      };
      // A moment that lies more than a minute ahead of Discord's own clock is none said, however
      // it stands to the runner's: nothing says that the bot was added since the word, so it leaves.
      await t.event("THREAD_MEMBERS_UPDATE", added(clock + 61_000));
      await passes(16_000);
      await writes("Before it is said when.");
      expect(t.raised).toEqual([]);
      expect(t.asks().filter((one) => one === LEAVE)).toEqual([LEAVE]);
      // One that is now, by Discord's clock, is taken: the account follows the thread again.
      await t.event("THREAD_MEMBERS_UPDATE", added(clock));
      await passes(16_000);
      for (let n = 1; n <= 3; n += 1) {
        await writes(`Note ${n}`);
      }
      expect(t.raised.map((wake) => wake.key)).toEqual(
        Array.from({ length: 3 }, () => `discord:${CHANNEL}:${THREAD}`),
      );
      expect(t.asks().filter((one) => one === LEAVE)).toEqual([LEAVE]);
      t.stop.abort();
      await t.ended;
    },
  );

  it("weighs a mention against a word that reaches it later, and keeps what outweighs the word through a busy day", async () => {
    const said: ReturnType<typeof place>[] = [];
    const t = await standing(
      { beats: true, listens: () => said },
      serverOf({ threads: [memberSince(90_000)] }),
    );
    // Named in the thread, a member of it since long: nothing begins, and the message is kept.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(1000), channel_id: THREAD, mentions: [{ id: BOT }] }),
    );
    expect(t.kept.get(followedAs(THREAD))).toBe(idAt(1000));
    // The word that let the thread go was said before that mention, and reaches the source now.
    said.push(place(CHANNEL, THREAD, true, AT - 5000));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === LEAVE)).toEqual([]);
    // Near two thousand names a round, round after round: the name that outweighs the word stays.
    for (let round = 0; round < 3; round += 1) {
      for (let n = 0; n < MAX_KEPT - 100; n += 1) {
        keepDiscord(t.kept, carriedAs(idAt(50_000, round * MAX_KEPT + n)), "said");
      }
      await t.pass(16_000);
    }
    expect(t.kept.get(followedAs(THREAD))).toBe(idAt(1000));
    expect(t.asks().filter((one) => one === LEAVE)).toEqual([]);
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-900_000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(2);
    // A word after the mention stands: the bot leaves.
    said.push(place(CHANNEL, THREAD, true, t.now()));
    await t.pass(16_000);
    expect(t.asks().filter((one) => one === LEAVE)).toEqual([LEAVE]);
    t.stop.abort();
    await t.ended;
  });

  it("looks again at a word of an archived thread, and of a thread that hangs from nothing yet, once the thread is heard of", async () => {
    let archived = true;
    const t = await standing({
      beats: true,
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT" && archived
          ? { status: 400, json: { code: 50083, message: "Thread is archived" } }
          : undefined,
    });
    await t.pass(60_000);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    archived = false;
    await t.event("THREAD_UPDATE", threadOf());
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(2);
    expect(t.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    t.stop.abort();
    await t.ended;

    let made = false;
    const none = await standing({
      beats: true,
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT" && !made
          ? { status: 404, json: { code: 10003, message: "Unknown Channel" } }
          : undefined,
    });
    await none.pass(60_000);
    expect(none.asks().filter((one) => one === JOIN)).toHaveLength(1);
    expect(none.kept.has(saidAs(THREAD))).toBe(false);
    made = true;
    await none.event("THREAD_CREATE", threadOf({ newly_created: true }));
    expect(none.asks().filter((one) => one === JOIN)).toHaveLength(2);
    expect(none.kept.get(saidAs(THREAD))).toBe(String(AT - 60_000));
    none.stop.abort();
    await none.ended;
  });

  it("holds no wake behind a join Discord does not answer, and ends the call with a wake's wait", async () => {
    const t = await standing({
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) => (asked.method === "PUT" ? { silent: true } : undefined),
    });
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(1);
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    expect(t.raised).toHaveLength(1);
    await t.pass(5000);
    expect(t.log).toContain(
      "the discord wake source could not join a thread as the account said (no_answer)",
    );
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    // Asked again after a quarter of a minute; the runner stops while that call waits, and
    // it ends at once.
    await t.pass(25_000);
    expect(t.asks().filter((one) => one === JOIN)).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });
});

describe("the discord wake source, through sessions and refusals", () => {
  it("goes on with what it knows through a session gone on with, and looks at the account's words then", async () => {
    const other = "700000000000000012";
    const said: ReturnType<typeof place>[] = [];
    const t = await standing({ listens: () => said }, serverOf({ threads: [memberSince(90_000)] }));
    t.socket().end();
    // Nothing says why it ended: the number is waited for a moment, then the session is gone on
    // with after a wait of the bot's own.
    await t.pass(10_000);
    expect(t.sockets).toHaveLength(2);
    // The account said a word while nothing was connected.
    said.push(place(CHANNEL, other, false, t.now()));
    t.socket().say(hello());
    // What was missed is sent again, and read by what the source knew: no server is said again.
    t.socket().say(dispatch("MESSAGE_CREATE", typed({ id: idAt(-1000), channel_id: THREAD }), 3));
    await t.settle();
    expect(t.raised).toHaveLength(1);
    expect(t.asks().filter((one) => one.includes("thread-members"))).toEqual([]);
    t.socket().say(dispatch("RESUMED", {}, 4));
    await t.settle();
    expect(t.asks().filter((one) => one.includes("thread-members"))).toEqual([
      `PUT /channels/${other}/thread-members/@me`,
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("begins no gap by what is sent again before a session is gone on with, however long that takes", async () => {
    const t = await standing({ beats: true }, serverOf({ threads: [threadOf()] }));
    await t.pass(2 * 60_000);
    t.socket().end(4000);
    await t.pass(6000);
    t.socket().say(hello());
    await t.settle();
    const direct = typed({ id: idAt(-125_000), channel_id: DIRECT, guild_id: undefined });
    t.socket().say(dispatch("MESSAGE_CREATE", { ...direct, channel_type: 1 }, 40));
    await t.pass(20_000);
    t.socket().say(dispatch("RESUMED", {}, 41));
    const asked = t.asks().length;
    await t.pass(5 * 60_000);
    expect(t.raised).toHaveLength(1);
    expect(t.asks().slice(asked)).toEqual([]);
    expect(t.log.filter((line) => line.includes("nothing listened"))).toEqual([]);
    t.stop.abort();
    await t.ended;
  });

  it("knows nothing of the session before once one begins anew, until Discord says it again", async () => {
    const t = await standing({}, serverOf({ threads: [memberSince(90_000)] }));
    t.socket().end(4009);
    await t.pass(10_000);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    // The server is said with no thread of the bot's this time.
    await t.event("GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(-20_000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(0);
    t.stop.abort();
    await t.ended;
  });

  it("knows nothing of a server that is gone", async () => {
    const t = await standing({ writers: () => [] }, serverOf({ threads: [memberSince(90_000)] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(3000), channel_id: THREAD }));
    expect(t.raised).toHaveLength(1);
    await t.event("GUILD_DELETE", { id: SERVER });
    await t.event("MESSAGE_CREATE", typed({ id: idAt(2000), channel_id: THREAD }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(1000), mention_roles: [ROLE] }));
    expect(t.raised).toHaveLength(1);
    // A direct message wakes still, and who wrote it is asked of no server.
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(500), channel_id: DIRECT, guild_id: undefined }),
    );
    expect(t.raised).toHaveLength(2);
    expect(t.askedOf).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("stands as refused where Discord refuses the bot for good, asks nothing meanwhile, and listens again with the token kept then", async () => {
    for (const code of [4004, 4014]) {
      const said = [place(CHANNEL, THREAD, false, AT - 60_000)];
      const t = await standing({
        listens: () => said,
        rest: (asked) => (asked.method === "PUT" ? { fails: true } : undefined),
      });
      const calls = discordClientOf(t.kept);
      const asked = t.asks().filter((one) => one === JOIN).length;
      t.socket().end(code);
      await t.pass(60_000);
      expect(t.stood.at(-1), String(code)).toMatch(/^waiting: /);
      // No session stands: the word that is not brought about yet is asked of nobody.
      expect(
        t.asks().filter((one) => one === JOIN),
        String(code),
      ).toHaveLength(asked);
      expect(t.sockets, String(code)).toHaveLength(1);
      await t.pass(DISCORD_REFUSED_WAIT_MS - 60_000);
      expect(t.sockets, String(code)).toHaveLength(2);
      // The calls it listened with before are over with their stretch, and others are found.
      const before = t.asked.length;
      expect(await calls?.me({ until: t.stop.signal }), String(code)).toEqual({
        ok: false,
        why: "no_token",
        refused: false,
        unasked: true,
      });
      expect(t.asked, String(code)).toHaveLength(before);
      expect(discordClientOf(t.kept), String(code)).not.toBe(calls);
      await stand(t);
      await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
      expect(t.raised, String(code)).toHaveLength(1);
      t.stop.abort();
      await t.ended;
    }
  });

  it("reads what was written between two sessions where the account keeps another token, however soon the next stands", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    let written: Record<string, unknown>[] = [];
    const t = await standing({
      beats: true,
      secret: () => kept,
      kept: new Map([[directAs(DIRECT), idAt(5 * 3_600_000)]]),
      rest: (asked) =>
        asked.method === "GET" && asked.path === `/channels/${DIRECT}/messages`
          ? {
              json: written.filter(
                (one) =>
                  asked.query.before === undefined ||
                  BigInt(String(one.id)) < BigInt(asked.query.before),
              ),
            }
          : undefined,
    });
    // A first run kept no moment: nothing is read.
    await t.pass(5000);
    expect(t.asks().filter((one) => one.endsWith("/messages"))).toEqual([]);
    kept = other;
    await t.pass(25_000);
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    expect(t.sockets).toHaveLength(2);
    // Written half a second after the session ended, and before the next stood.
    written = [typed({ id: idAt(-30_500), channel_id: DIRECT, guild_id: undefined })];
    await t.pass(1000);
    t.socket().say(hello());
    t.socket().say(ready(1, { session_id: "session-two" }));
    t.socket().say(dispatch("GUILD_CREATE", serverOf(), 2));
    await t.pass(5000);
    // A second after the end, and read all the same: the session before was sent nothing of it.
    expect(t.raised).toHaveLength(1);
    expect(t.lines().slice(0, 3)).toEqual([
      `# A direct message at Discord, from the account ${TOM}, in the conversation ${DIRECT}`,
      "# Written 1 second ago: it reaches you late, after a while in which nothing listened at Discord for you",
      "> Are you there?",
    ]);
    // The runner's stop, with the heartbeat answered, keeps the moment it heard until.
    await t.pass(10_000);
    t.stop.abort();
    await t.ended;
    expect(t.kept.get(KEPT_LISTENED)).toBe(String(t.now()));
  });

  it("begins no twenty-first session within the hour, however often the token is taken out, put back or replaced", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept: string | undefined = TOKEN;
    const t = await standing({ secret: () => kept, beats: true });
    expect(identified(t)).toBe(1);
    // Replaced, taken out and put back, one after the other, a look apart.
    const turns: (string | undefined)[] = [other, undefined, TOKEN, undefined];
    for (let turn = 0; identified(t) < 20; turn += 1) {
      expect(turn).toBeLessThan(60);
      kept = turns[turn % turns.length];
      await t.pass(30_000);
      if (kept !== undefined) {
        // Five seconds and a half after the session before it at the least.
        await t.pass(5500);
        t.socket().say(hello());
        t.socket().say(ready(1, { session_id: `session-${turn}` }));
        await t.settle();
      }
    }
    expect(t.now() - AT).toBeLessThan(60 * 60_000);
    const sockets = t.sockets.length;
    const asked = t.asked.length;
    // The twenty-first waits for the oldest to be an hour old, whichever token it is begun with.
    kept = kept === TOKEN ? other : TOKEN;
    await t.pass(30_000);
    expect(t.stood.at(-1)).toBe(
      "waiting: 20 sessions were begun at Discord within the hour: it waits before it begins another",
    );
    expect(t.asked).toHaveLength(asked + 1);
    // A token replaced during that wait ends it, and the next waits the same: where to connect
    // is asked once for each, and no session begun.
    kept = kept === TOKEN ? other : TOKEN;
    await t.pass(30_000);
    expect(t.asked).toHaveLength(asked + 2);
    expect(t.asked.at(-1)).toMatchObject({ method: "GET", path: "/gateway/bot" });
    expect(t.stood.at(-1)).toBe(
      "waiting: 20 sessions were begun at Discord within the hour: it waits before it begins another",
    );
    expect(t.sockets).toHaveLength(sockets);
    expect(identified(t)).toBe(20);
    // Once the first is an hour old, one more is begun.
    await t.pass(AT + 60 * 60_000 - t.now());
    expect(t.sockets).toHaveLength(sockets + 1);
    t.socket().say(hello());
    await t.settle();
    expect(identified(t)).toBe(21);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
    expect([...t.log, ...t.stood].join("\n")).not.toContain(other);
    t.stop.abort();
    await t.ended;
  });

  it("listens with the token kept now where it is replaced while Discord is asked where to connect, while a session is begun, and while one is gone on with", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    const tokens = (t: Awaited<ReturnType<typeof standing>>): unknown[] =>
      t.sockets.flatMap((one) =>
        one.sent
          .filter((frame) => frame.op === 2 || frame.op === 6)
          .map((frame) => [frame.op, (frame.d as { token?: unknown }).token]),
      );

    // While the question for the address is under way, and Discord answers nothing: the first
    // such question did not go through, so the second is asked ten seconds on, and is twenty
    // seconds old, ten before it is given up by itself, at the look that finds the other token.
    let kept = TOKEN;
    let questions = 0;
    const asking = begin({
      secret: () => kept,
      rest: (asked) => {
        if (asked.path !== "/gateway/bot" || asked.headers.authorization !== `Bot ${TOKEN}`) {
          return undefined;
        }
        questions += 1;
        return questions === 1 ? { fails: true } : { silent: true };
      },
    });
    await asking.pass(10_000);
    expect(asking.asks()).toEqual(["GET /gateway/bot", "GET /gateway/bot"]);
    kept = other;
    await asking.pass(19_999);
    expect(asking.asked).toHaveLength(2);
    expect(asking.sockets).toHaveLength(0);
    // The question is ended with the stretch, and asked with the other token at once.
    await asking.pass(1);
    expect(asking.asked.map((one) => one.headers.authorization)).toEqual([
      `Bot ${TOKEN}`,
      `Bot ${TOKEN}`,
      `Bot ${other}`,
    ]);
    expect(asking.sockets).toHaveLength(1);
    asking.socket().say(hello());
    await asking.settle();
    expect(tokens(asking)).toEqual([[2, other]]);
    asking.stop.abort();
    await asking.ended;

    // While it says who it is, before Discord took the session: closed as one that is over,
    // and counted as a session begun.
    kept = TOKEN;
    const beginning = begin({ secret: () => kept, beats: true });
    // Discord's first word of that session is on its way as the source closes the connection.
    onTheirWayAtClose(beginning, [ready()]);
    await beginning.settle();
    beginning.socket().say(hello());
    await beginning.settle();
    kept = other;
    await beginning.pass(30_000);
    expect(beginning.sockets[0]?.closedWith).toEqual([1000]);
    // It is nobody's: no connection stood by it.
    expect(beginning.stood).not.toContain("connected");
    expect(beginning.sockets).toHaveLength(2);
    beginning.socket().say(hello());
    await beginning.settle();
    expect(tokens(beginning)).toEqual([
      [2, TOKEN],
      [2, other],
    ]);
    beginning.stop.abort();
    await beginning.ended;

    // While it goes on with a session, before Discord said that it goes on: the session that
    // was is ended, and one begun with the token kept now.
    kept = TOKEN;
    const going = await standing({ secret: () => kept, beats: true });
    going.socket().end(4000);
    // The next connection follows within five seconds, after a wait of the source's own.
    await going.pass(5000);
    going.socket().say(hello());
    await going.settle();
    expect(tokens(going)).toEqual([
      [2, TOKEN],
      [6, TOKEN],
    ]);
    kept = other;
    await going.pass(25_000);
    expect(going.sockets[1]?.closedWith).toEqual([1000]);
    expect(going.sockets).toHaveLength(3);
    going.socket().say(hello());
    await going.settle();
    expect(tokens(going)).toEqual([
      [2, TOKEN],
      [6, TOKEN],
      [2, other],
    ]);
    going.stop.abort();
    await going.ended;
  });

  it("raises a wake that waited behind another as the token was replaced, and says that it read nothing for it with no token", async () => {
    const other = ["another-token", "not-real", "either"].join(".");
    let kept = TOKEN;
    const t = await standing({
      beats: true,
      secret: () => kept,
      rest: (asked) =>
        asked.method === "GET" &&
        asked.path.endsWith("/messages") &&
        asked.headers.authorization === `Bot ${TOKEN}`
          ? { silent: true }
          : undefined,
    });
    await t.pass(29_000);
    // Two messages a second before the look that finds another token: the read for the first
    // is under way, and the second waits behind it.
    kept = other;
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    await t.event(
      "MESSAGE_CREATE",
      typed({ id: idAt(-29_000), channel_id: CHANNEL, mentions: [{ id: BOT }] }),
    );
    expect(t.raised).toHaveLength(0);
    const asked = t.asks().filter((one) => one.endsWith("/messages")).length;
    await t.pass(1000);
    expect(t.sockets[0]?.closedWith).toEqual([1000]);
    // The read under way is waited for as long as any wake's read is, and no longer.
    await t.pass(4000);
    expect(t.raised).toHaveLength(2);
    expect(t.lines(0)).toContain("# What was said there before it could not be read (no_answer)");
    // The one behind it asked Discord nothing: the calls it was heard with are over.
    expect(t.lines(1)).toContain("# What was said there before it could not be read (no_token)");
    expect(t.asks().filter((one) => one.endsWith("/messages"))).toHaveLength(asked);
    t.stop.abort();
    await t.ended;
  });

  it("counts no word as done that a refused token kept from Discord, and holds no calls once the token is gone", async () => {
    const t = await standing({
      beats: true,
      listens: () => [place(CHANNEL, THREAD, false, AT - 60_000)],
      rest: (asked) =>
        asked.method === "PUT"
          ? { status: 401, json: { code: 0, message: "401: Unauthorized" } }
          : undefined,
    });
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    expect(t.log).toContain(
      "the discord wake source could not join a thread as the account said (unauthorized)",
    );
    // Discord refused the token on that call: the session is ended and the source stands refused.
    expect(t.socket().closedWith).toEqual([1000]);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    await t.pass(60_000);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    // The account keeps none when the source looks again.
    Object.assign(t.host, { secret: async () => undefined });
    await t.pass(DISCORD_REFUSED_WAIT_MS + 60_000);
    expect(t.log).toContain(
      "the discord wake source finds no discord.bot_token in the account's store",
    );
    // Nothing is said of a gathering while the source waits for a token: what it was is over.
    const said = t.gatherings.length;
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    expect(t.gatherings).toHaveLength(said);
    expect(t.gatherings.every((one) => one.reads)).toBe(true);
    expect(t.kept.has(saidAs(THREAD))).toBe(false);
    t.stop.abort();
    await t.ended;
  });

  it("shows the bot as typing for no call of a role or of everyone", async () => {
    const t = await standing();
    const shown = new AbortController();
    await t.event("MESSAGE_CREATE", typed({ id: idAt(2000), mention_roles: [ROLE] }));
    await t.event("MESSAGE_CREATE", typed({ id: idAt(1000), mention_everyone: true }));
    expect(t.raised).toHaveLength(2);
    void discord.show?.(
      t.host,
      { state: "thinking" },
      { words: {}, now: t.now, time: () => "", signal: shown.signal },
    );
    await t.settle();
    expect(t.asks().filter((one) => one.endsWith("/typing"))).toEqual([]);
    shown.abort();
    t.stop.abort();
    await t.ended;
  });

  it("raises a wake whose read Discord does not answer once the wait is over, and keeps what it said in full", async () => {
    const t = await standing({
      rest: (asked) =>
        asked.method === "GET" && asked.path.endsWith("/messages") ? { silent: true } : undefined,
    });
    await t.event("MESSAGE_CREATE", typed({ channel_id: DIRECT, guild_id: undefined }));
    await t.pass(4999);
    expect(t.raised).toHaveLength(0);
    await t.pass(1);
    expect(t.lines().slice(2)).toEqual([
      "# What was said there before it could not be read (no_answer)",
      `# To answer there, pipe your words to: console agent say discord:${DIRECT}`,
    ]);
    // How an answer is sent there was said in full, read or not: the next wake does not say it again.
    expect(t.kept.get(answeredAs(DIRECT))).toBe(idAt());
    expect(t.kept.get(carriedAs(idAt()))).toBe("woke");
    t.stop.abort();
    await t.ended;
  });
});
