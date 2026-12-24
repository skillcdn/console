import { describe, expect, it } from "vitest";
import {
  discordHearsOf,
  discordMeantOf,
  discordState,
  discordStateBegins,
  discordStateTakes,
} from "./discord-event.js";
import {
  DISCORD_LET_GO_MOST,
  DISCORD_LOADING_MOST,
  DISCORD_LOADING_MS,
  DISCORD_SERVERS_HELD_MOST,
  DISCORD_SERVERS_WAIT_MS,
  DISCORD_THREAD_HELD_MOST,
  DISCORD_THREAD_SAID_EVERY_MS,
  DISCORD_THREAD_WAIT_MS,
  discordBroughtTo,
  discordHold,
} from "./discord-hold.js";
import { DISCORD_FLAG, type DiscordMessage, discordMessageOf } from "./discord-message.js";
import { BOT, CHANNEL, DIRECT, fakeDiscord, SERVER, THREAD } from "./testing/discord.js";
import { AT, idAt, serverOf, threadOf, typed } from "./testing/discord-frames.js";

// What the source holds for a moment, with events the test invents in the orders Discord
// promises nothing about. Nothing connects anywhere.

const OTHER_SERVER = "800000000000000002";

/** A moment as Discord writes one, so long before the tests' moment. */
const stamp = (before: number): string =>
  new Date(AT - before).toISOString().replace("Z", "000+00:00");

const read = (over: Record<string, unknown> = {}): DiscordMessage => {
  const message = discordMessageOf(typed(over));
  if (message === undefined) {
    throw new Error("the message of the test does not read");
  }
  return message;
};

/** The hold over a source that takes by writing down what it was handed, in a session that just began. */
function holding(over: { readonly fails?: (id: string) => boolean } = {}) {
  const t = fakeDiscord();
  const state = discordState();
  discordStateBegins(state, BOT);
  const taken: string[] = [];
  let arrived = 0;
  const hold = discordHold({
    host: t.host,
    state,
    now: t.now,
    take: (message, channelType) => {
      if (over.fails?.(message.id) === true) {
        throw new TypeError("the words of a message, which no line carries");
      }
      taken.push(channelType === undefined ? message.id : `${message.id} as ${channelType}`);
    },
    means: (message, channelType) =>
      discordMeantOf(message, channelType, state, discordHearsOf([], new Map(), state)),
    arrived: () => {
      arrived += 1;
    },
  });
  /** An event that is no message, taken into what the source knows and told to the hold. */
  const event = (name: string, data: unknown): void => {
    discordStateTakes(state, name, data);
    hold.news(name, data);
  };
  return { ...t, state, hold, taken, event, arrived: () => arrived };
}

describe("what is heard before the servers a session named were said", () => {
  it("waits for each of them, and is taken in the order it was heard", async () => {
    const t = holding();
    t.hold.begins([SERVER, OTHER_SERVER]);
    expect(t.hold.waits()).toBe(true);
    t.hold.written(read({ id: idAt(3000), channel_id: DIRECT, guild_id: undefined }), 1);
    t.hold.written(read({ id: idAt(2000) }), undefined);
    t.event("GUILD_CREATE", serverOf());
    t.hold.written(read({ id: idAt(1000) }), 0);
    expect(t.taken).toEqual([]);
    expect(t.arrived()).toBe(0);
    // The last of them said, or said gone: everything is taken, against what is known by then.
    t.event("GUILD_DELETE", { id: OTHER_SERVER, unavailable: true });
    expect(t.taken).toEqual([`${idAt(3000)} as 1`, idAt(2000), `${idAt(1000)} as 0`]);
    expect(t.arrived()).toBe(1);
    expect(t.hold.waits()).toBe(false);
    t.hold.written(read({ id: idAt(500) }), undefined);
    expect(t.taken).toHaveLength(4);
    // The wait that stood is over: nothing is taken twice, and nothing arrives twice.
    await t.pass(DISCORD_SERVERS_WAIT_MS);
    expect(t.taken).toHaveLength(4);
    expect(t.arrived()).toBe(1);
  });

  it("waits no longer than its bound, and for no more messages than its bound", async () => {
    const late = holding();
    late.hold.begins([SERVER]);
    late.hold.written(read({ id: idAt(1000) }), undefined);
    await late.pass(DISCORD_SERVERS_WAIT_MS - 1);
    expect(late.taken).toEqual([]);
    await late.pass(1);
    expect(late.taken).toEqual([idAt(1000)]);
    expect(late.arrived()).toBe(1);
    // The server said after that changes nothing.
    late.event("GUILD_CREATE", serverOf());
    expect(late.arrived()).toBe(1);

    const many = holding();
    many.hold.begins([SERVER]);
    for (let n = 0; n < DISCORD_SERVERS_HELD_MOST - 1; n += 1) {
      many.hold.written(read({ id: idAt(0, n) }), undefined);
    }
    expect(many.taken).toEqual([]);
    many.hold.written(read({ id: idAt(0, 999) }), undefined);
    expect(many.taken).toHaveLength(DISCORD_SERVERS_HELD_MOST);
    expect(many.taken[0]).toBe(idAt(0, 0));
    expect(many.taken.at(-1)).toBe(idAt(0, 999));
    expect(many.arrived()).toBe(1);
    await many.pass(DISCORD_SERVERS_WAIT_MS);
    expect(many.arrived()).toBe(1);
  });

  it("waits for nothing where the session named no server, or before any session", async () => {
    const none = holding();
    none.hold.written(read({ id: idAt(2000) }), undefined);
    expect(none.taken).toEqual([idAt(2000)]);
    none.hold.begins([]);
    expect(none.hold.waits()).toBe(false);
    expect(none.arrived()).toBe(1);
    none.hold.written(read({ id: idAt(1000) }), undefined);
    expect(none.taken).toHaveLength(2);
  });

  it("goes on waiting through events that name no server of the session", async () => {
    const t = holding();
    t.hold.begins([SERVER]);
    t.hold.written(read({ id: idAt(1000) }), undefined);
    for (const data of [
      undefined,
      null,
      "a server",
      [SERVER],
      {},
      { id: 7 },
      { id: [SERVER] },
      { id: OTHER_SERVER },
      { id: { toString: () => SERVER } },
    ]) {
      t.hold.news("GUILD_CREATE", data);
      t.hold.news("GUILD_DELETE", data);
    }
    t.hold.news("CHANNEL_CREATE", { id: SERVER });
    expect(t.taken).toEqual([]);
    t.hold.news("GUILD_CREATE", { id: SERVER });
    expect(t.taken).toEqual([idAt(1000)]);
  });

  it("keeps what waits through a session begun anew meanwhile, and takes it when the source ends", async () => {
    const t = holding();
    t.hold.begins([SERVER]);
    t.hold.written(read({ id: idAt(2000) }), undefined);
    await t.pass(DISCORD_SERVERS_WAIT_MS - 1000);
    // Another session: its servers are waited for from here, for the whole of the bound.
    discordStateBegins(t.state, BOT);
    t.hold.begins([SERVER, OTHER_SERVER]);
    t.hold.written(read({ id: idAt(1000) }), undefined);
    await t.pass(DISCORD_SERVERS_WAIT_MS - 1);
    expect(t.taken).toEqual([]);
    // The source ends: what waits is taken as things stand, and nothing is said to have arrived.
    t.hold.end();
    expect(t.taken).toEqual([idAt(2000), idAt(1000)]);
    expect(t.arrived()).toBe(0);
    expect(t.hold.waits()).toBe(false);
    await t.pass(DISCORD_SERVERS_WAIT_MS);
    expect(t.arrived()).toBe(0);
  });

  it("takes what is behind a message that cannot be taken, and names the kind of failure alone", async () => {
    const t = holding({ fails: (id) => id === idAt(2000) });
    t.hold.begins([SERVER]);
    for (const before of [3000, 2000, 1000]) {
      t.hold.written(read({ id: idAt(before) }), undefined);
    }
    await t.pass(DISCORD_SERVERS_WAIT_MS);
    expect(t.taken).toEqual([idAt(3000), idAt(1000)]);
    expect(t.log).toEqual(["the discord wake source could not take a message it held (TypeError)"]);
    expect(t.arrived()).toBe(1);
  });
});

describe("a message of a thread, before the event that says the bot is a member of it", () => {
  /** A source whose session stands in the one server, with the thread as the test says. */
  function standing(thread?: Record<string, unknown>) {
    const t = holding();
    t.event("GUILD_CREATE", serverOf({ threads: thread === undefined ? [] : [thread] }));
    return t;
  }
  const written = (before: number, over: Record<string, unknown> = {}): DiscordMessage =>
    read({ id: idAt(before), channel_id: THREAD, ...over });

  it("is taken again once Discord says a membership that began before it", () => {
    // An archived thread brought back by a message: the source did not know it.
    const t = standing();
    t.hold.passed(written(1000), 11);
    t.event("THREAD_UPDATE", threadOf());
    expect(t.taken).toEqual([]);
    t.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(90_000),
    });
    expect(t.taken).toEqual([`${idAt(1000)} as 11`]);
    // Once: the next event takes nothing again.
    t.event("THREAD_UPDATE", threadOf());
    expect(t.taken).toHaveLength(1);
  });

  it("is not raised after the fact where the bot joined the thread since, or where no moment is said", () => {
    const joined = standing(threadOf());
    joined.hold.passed(written(5000), undefined);
    joined.event("THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      added_members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(1000) }],
    });
    expect(joined.taken).toEqual([]);
    const unsaid = standing(threadOf());
    unsaid.hold.passed(written(5000), undefined);
    unsaid.event("THREAD_MEMBER_UPDATE", { id: THREAD, guild_id: SERVER });
    expect(unsaid.taken).toEqual([]);
    // A thread of another server that bears the id is none of the message's.
    const elsewhere = standing(threadOf());
    elsewhere.hold.passed(written(5000, { guild_id: OTHER_SERVER }), 11);
    elsewhere.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(90_000),
    });
    expect(elsewhere.taken).toEqual([]);
  });

  it("waits a few seconds and no longer, the latest few and no more", async () => {
    const said = { id: THREAD, guild_id: SERVER, join_timestamp: stamp(90_000) };
    const late = standing(threadOf());
    late.hold.passed(written(1000), undefined);
    await late.pass(DISCORD_THREAD_WAIT_MS);
    late.event("THREAD_MEMBER_UPDATE", said);
    expect(late.taken).toEqual([]);

    const many = standing(threadOf());
    for (let n = 0; n < DISCORD_THREAD_HELD_MOST + 5; n += 1) {
      many.hold.passed(written(1000, { id: idAt(1000, n) }), undefined);
    }
    // The same message passed over twice waits once.
    many.hold.passed(written(1000, { id: idAt(1000, DISCORD_THREAD_HELD_MOST + 4) }), undefined);
    many.event("THREAD_MEMBER_UPDATE", said);
    expect(many.taken).toHaveLength(DISCORD_THREAD_HELD_MOST);
    expect(many.taken[0]).toBe(idAt(1000, 5));
    expect(many.taken.at(-1)).toBe(idAt(1000, DISCORD_THREAD_HELD_MOST + 4));
  });

  it("is remembered once it is held no more, the latest of each thread, and answered for a moment before it, once", async () => {
    const t = standing(threadOf());
    t.hold.passed(written(4000), undefined);
    // Held still: the news of a membership brings it.
    expect(t.hold.letGo(THREAD, AT - 9000)).toBe(false);
    await t.pass(DISCORD_THREAD_WAIT_MS);
    t.hold.look();
    expect(t.hold.letGo(THREAD, AT - 4000)).toBe(false);
    expect(t.hold.letGo(THREAD, AT - 4001)).toBe(true);
    expect(t.hold.letGo(THREAD, AT - 4001)).toBe(false);
    // What a read answered waits for no event, and an earlier one says nothing of the later.
    t.hold.passed(written(3000), undefined, false);
    t.hold.passed(written(8000), undefined, false);
    t.event("THREAD_MEMBER_UPDATE", { id: THREAD, guild_id: SERVER, join_timestamp: stamp(9000) });
    expect(t.taken).toEqual([]);
    expect(t.hold.letGo(THREAD, AT - 5000)).toBe(true);
  });

  it("is remembered as a later one is passed over, and where it gives way to one", async () => {
    const place = (n: number): string => String(BigInt(THREAD) + 100n + BigInt(n));
    const t = standing(threadOf());
    t.hold.passed(written(4000), undefined);
    await t.pass(DISCORD_THREAD_WAIT_MS);
    t.hold.passed(written(1000, { channel_id: place(0) }), undefined);
    expect(t.hold.letGo(THREAD, 0)).toBe(true);
    for (let n = 1; n <= DISCORD_THREAD_HELD_MOST; n += 1) {
      t.hold.passed(written(1000, { id: idAt(1000, n), channel_id: place(n) }), undefined);
    }
    expect([0, 1].map((n) => t.hold.letGo(place(n), 0))).toEqual([true, false]);
  });

  it("is remembered of someone's words alone, in no place known as a channel, and of so many places", () => {
    const place = (n: number): string => String(BigInt(THREAD) + 100n + BigInt(n));
    const t = standing(threadOf({ member: { join_timestamp: stamp(90_000) } }));
    // A line of Discord's own, that somebody was added say.
    t.hold.passed(written(1000, { type: 1 }), 11);
    t.hold.passed(written(1000, { channel_id: CHANNEL }), 0);
    expect([THREAD, CHANNEL].map((id) => t.hold.letGo(id, 0))).toEqual([false, false]);
    t.hold.passed(written(1000), 11);
    for (let n = 1; n < DISCORD_LET_GO_MOST; n += 1) {
      t.hold.passed(written(1000, { channel_id: place(n) }), undefined, false);
    }
    expect(t.hold.letGo(THREAD, 0)).toBe(true);
    t.hold.passed(written(1000), 11);
    t.hold.passed(written(1000, { channel_id: place(DISCORD_LET_GO_MOST) }), undefined, false);
    expect([place(1), place(2), THREAD].map((id) => t.hold.letGo(id, 0))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("says how many gave way to later ones, in counts, once their interval is over with no later one needed, and as the source ends", async () => {
    const line = (count: number): string =>
      `the discord wake source held more than ${DISCORD_THREAD_HELD_MOST} messages of threads at once for the news of a membership, and let go of ${count} before it came`;
    const t = standing(threadOf());
    const pass = (from: number, count: number): void => {
      for (let n = from; n < from + count; n += 1) {
        t.hold.passed(written(1000, { id: idAt(1000, n), content: "words no line carries" }), 11);
      }
    };
    pass(0, DISCORD_THREAD_HELD_MOST);
    expect(t.log).toEqual([]);
    // A burst gives way: no line yet, and all of the interval that began with its first in one.
    pass(DISCORD_THREAD_HELD_MOST, 500);
    expect(t.log).toEqual([]);
    await t.pass(DISCORD_THREAD_SAID_EVERY_MS - 1);
    // What was held then waited its five seconds out: as many again are held before any gives way.
    pass(1000, DISCORD_THREAD_HELD_MOST + 3);
    expect(t.log).toEqual([]);
    // The interval is over: said, though nothing gives way at that moment or after it.
    await t.pass(1);
    expect(t.log).toEqual([line(503)]);
    await t.pass(DISCORD_THREAD_SAID_EVERY_MS * 3);
    expect(t.log).toEqual([line(503)]);
    // The next that gives way begins an interval of its own.
    pass(2000, DISCORD_THREAD_HELD_MOST + 2);
    await t.pass(DISCORD_THREAD_SAID_EVERY_MS - 1);
    expect(t.log).toEqual([line(503)]);
    await t.pass(1);
    expect(t.log).toEqual([line(503), line(2)]);
    // What no line said yet as the source ends is said then, once.
    pass(3000, DISCORD_THREAD_HELD_MOST + 7);
    t.hold.end();
    expect(t.log).toEqual([line(503), line(2), line(7)]);
    await t.pass(DISCORD_THREAD_SAID_EVERY_MS);
    t.hold.end();
    expect(t.log).toHaveLength(3);
    expect(t.log.join("\n")).not.toContain("words");
    // A source that ends with nothing let go says nothing.
    const quiet = standing(threadOf());
    quiet.hold.passed(written(1000), 11);
    quiet.hold.end();
    expect(quiet.log).toEqual([]);
  });

  it("holds nothing that the news of a membership could not change", () => {
    const t = standing(threadOf({ member: { join_timestamp: stamp(90_000) } }));
    // Of a thread of the bot's already, of a channel, of a direct conversation, the bot's own.
    t.hold.passed(written(1000), undefined);
    t.hold.passed(read({ id: idAt(900) }), 0);
    t.hold.passed(read({ id: idAt(800), channel_id: DIRECT, guild_id: undefined }), 1);
    t.event("THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(90_000),
    });
    expect(t.taken).toEqual([]);
  });
});

describe("an app's answer that is still to come", () => {
  const loading = (over: Record<string, unknown> = {}): DiscordMessage =>
    read({ id: idAt(1000), type: 20, flags: DISCORD_FLAG.loading, content: "", ...over });
  const ended = (over: Record<string, unknown> = {}): DiscordMessage =>
    read({ id: idAt(1000), type: 20, flags: 0, content: "Here it is", ...over });

  it("is taken as the message by the update that ends it, once", () => {
    const t = holding();
    t.hold.written(loading(), 0);
    // The answer still to come is handed on as any message: the rules say it means nothing.
    expect(t.taken).toEqual([`${idAt(1000)} as 0`]);
    // An update of it that is still to come says nothing new.
    t.hold.changed(loading(), 0);
    expect(t.taken).toHaveLength(1);
    t.hold.changed(ended(), 0);
    expect(t.taken).toEqual([`${idAt(1000)} as 0`, `${idAt(1000)} as 0`]);
    // An edit of the answer after that is an edit, and nobody's.
    t.hold.changed(ended({ content: "Here it is, mended" }), 0);
    expect(t.taken).toHaveLength(2);
  });

  it("has a place brought no further than the message before it, for as long as its app may end it", () => {
    const coming = (before: number) => read({ id: idAt(before), flags: DISCORD_FLAG.loading });
    const said = (before: number) => read({ id: idAt(before) });
    const old = DISCORD_LOADING_MS;
    expect(discordBroughtTo([said(3000), coming(2000), said(1000)], AT)).toBe(idAt(3000));
    expect(discordBroughtTo([coming(2000), said(1000)], AT)).toBeUndefined();
    expect(discordBroughtTo([coming(old), said(1000)], AT)).toBe(idAt(1000));
    expect(discordBroughtTo([coming(old - 1), said(1000)], AT)).toBeUndefined();
    expect(discordBroughtTo([], AT)).toBeUndefined();
  });

  it("takes no other change of a message for one", () => {
    const t = holding();
    t.hold.written(read({ id: idAt(2000) }), 0);
    t.hold.changed(read({ id: idAt(2000), content: "edited" }), 0);
    t.hold.changed(ended({ id: idAt(3000) }), 0);
    expect(t.taken).toEqual([`${idAt(2000)} as 0`]);
  });

  it("waits for the servers a session named like any message", async () => {
    const t = holding();
    t.hold.written(loading(), 0);
    t.hold.begins([SERVER]);
    t.hold.changed(ended(), 0);
    expect(t.taken).toHaveLength(1);
    t.event("GUILD_CREATE", serverOf());
    expect(t.taken).toHaveLength(2);
  });

  it("is remembered as long as Discord gives an app to end it, the latest so many", async () => {
    const late = holding();
    late.hold.written(loading(), 0);
    await late.pass(DISCORD_LOADING_MS + 1);
    late.hold.changed(ended(), 0);
    expect(late.taken).toHaveLength(1);

    const many = holding();
    for (let n = 0; n <= DISCORD_LOADING_MOST; n += 1) {
      many.hold.written(loading({ id: idAt(1000, n) }), 0);
    }
    const before = many.taken.length;
    // The first of them was let go for the latest; the second and the last are remembered.
    many.hold.changed(ended({ id: idAt(1000, 0) }), 0);
    expect(many.taken).toHaveLength(before);
    many.hold.changed(ended({ id: idAt(1000, 1) }), 0);
    many.hold.changed(ended({ id: idAt(1000, DISCORD_LOADING_MOST) }), 0);
    expect(many.taken).toHaveLength(before + 2);
  });

  it("is remembered where a read met it, and named by its place until its words were heard or met, past its time too", async () => {
    const t = holding();
    t.hold.met(loading());
    t.hold.met(loading({ id: idAt(900), channel_id: DIRECT, guild_id: undefined }));
    t.hold.met(read({ id: idAt(800) }));
    // Met by a read is taken by nothing: what it means is the read's to ask.
    expect(t.taken).toEqual([]);
    expect([...t.hold.awaited(CHANNEL)]).toEqual([idAt(1000)]);
    expect([...t.hold.awaited(DIRECT)]).toEqual([idAt(900)]);
    t.hold.changed(ended(), 0);
    expect(t.taken).toEqual([`${idAt(1000)} as 0`]);
    expect(t.hold.awaited(CHANNEL).size).toBe(0);
    await t.pass(DISCORD_LOADING_MS + 1);
    // Its change is taken no more, and a read may find that it ended.
    expect([...t.hold.awaited(DIRECT)]).toEqual([idAt(900)]);
    t.hold.met(ended({ id: idAt(900), channel_id: DIRECT, guild_id: undefined }));
    expect(t.hold.awaited(DIRECT).size).toBe(0);
  });
});
