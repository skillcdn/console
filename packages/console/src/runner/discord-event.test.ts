import { describe, expect, it } from "vitest";
import {
  type DiscordHears,
  type DiscordState,
  discordChannelTypeOf,
  discordHearsOf,
  discordMeantOf,
  discordPlaceNamed,
  discordState,
  discordStateBegins,
  discordStateHeard,
  discordStateTakes,
} from "./discord-event.js";
import { followedAs } from "./discord-kept.js";
import { discordMessageOf } from "./discord-message.js";
import { BOT, CHANNEL, DIRECT, NOVA, SERVER, THREAD, TOM } from "./testing/discord.js";
import {
  AT,
  idAt,
  OTHER_CHANNEL,
  OTHER_ROLE,
  ROLE,
  serverOf,
  threadOf,
  typed,
} from "./testing/discord-frames.js";
import type { WakeListen } from "./types.js";

// Every event here is invented, shaped as Discord's documentation shapes one, or as nobody
// would on purpose but somebody could.

/** What the source knows once a session began and Discord said the one server. */
function known(server: Record<string, unknown> = {}): DiscordState {
  const state = discordState();
  discordStateBegins(state, BOT);
  discordStateTakes(state, "GUILD_CREATE", serverOf(server));
  return state;
}

const NOTHING_SAID: DiscordHears = discordHearsOf([], new Map());

/** What a message means, by what its event says of the kind of channel where the test names one. */
function meant(
  state: DiscordState,
  over: Record<string, unknown> = {},
  hears: DiscordHears = NOTHING_SAID,
) {
  const data = typed(over);
  const message = discordMessageOf(data);
  if (message === undefined) {
    throw new Error("the message of the test does not read");
  }
  return discordMeantOf(message, discordChannelTypeOf(data), state, hears);
}

const heard = (...args: Parameters<typeof meant>) => {
  const one = meant(...args);
  return one?.what === "wakes" ? one.heard : undefined;
};

const word = (
  conversation: string,
  thread: string | undefined,
  off: boolean,
  at = AT - 1000,
): WakeListen => ({ conversation, ...(thread === undefined ? {} : { thread }), off, at });

describe("what the source knows of where its bot is", () => {
  it("knows nothing before a session said who the bot is", () => {
    const state = discordState();
    discordStateTakes(state, "GUILD_CREATE", serverOf());
    expect(state.servers.size).toBe(0);
    expect(state.channels.size).toBe(0);
  });

  it("reads a server: its channels, its threads, and the roles the bot holds there", () => {
    const state = known({
      channels: [
        { id: CHANNEL, type: 0, last_message_id: idAt(5000) },
        { id: "700000000000000010", type: 4 },
        { id: "700000000000000011", type: 15 },
      ],
      threads: [
        threadOf({ member: { id: THREAD, user_id: BOT }, last_message_id: idAt(1000) }),
        threadOf({ id: "700000000000000012" }),
      ],
      members: [
        { user: { id: TOM }, roles: [OTHER_ROLE] },
        { user: { id: BOT }, roles: [ROLE, "no role at all"] },
      ],
    });
    expect([...state.servers]).toEqual([[SERVER, new Set([ROLE])]]);
    // A category holds no message, and is no channel to the source.
    expect([...state.channels.keys()]).toEqual([CHANNEL, "700000000000000011"]);
    expect(state.channels.get(CHANNEL)).toMatchObject({ server: SERVER, last: idAt(5000) });
    expect(state.threads.get(THREAD)).toMatchObject({
      server: SERVER,
      parent: CHANNEL,
      member: true,
      last: idAt(1000),
    });
    expect(state.threads.get("700000000000000012")).toMatchObject({ member: false });
  });

  it("forgets a server that is gone or unavailable, and knows it again when Discord says it again", () => {
    const state = known({ threads: [threadOf()] });
    discordStateTakes(state, "GUILD_DELETE", { id: SERVER, unavailable: true });
    expect(state.servers.size + state.channels.size + state.threads.size).toBe(0);
    discordStateTakes(state, "GUILD_CREATE", serverOf());
    expect(state.channels.has(CHANNEL)).toBe(true);
    discordStateTakes(state, "GUILD_CREATE", { id: SERVER, unavailable: true });
    expect(state.servers.size + state.channels.size).toBe(0);
  });

  it("knows nothing of a session before once a new one begins", () => {
    const state = known({ threads: [threadOf()] });
    discordStateBegins(state, BOT);
    expect(state.servers.size + state.channels.size + state.threads.size).toBe(0);
  });

  it("follows a channel made, changed and deleted, with the threads under it", () => {
    const state = known({ threads: [threadOf()] });
    discordStateTakes(state, "CHANNEL_CREATE", { id: OTHER_CHANNEL, type: 0, guild_id: SERVER });
    expect(state.channels.get(OTHER_CHANNEL)).toMatchObject({ server: SERVER, last: undefined });
    discordStateHeard(state, must(typed({ channel_id: OTHER_CHANNEL, id: idAt(100) })));
    // A change of the channel says nothing of its last message: what was heard stands.
    discordStateTakes(state, "CHANNEL_UPDATE", { id: OTHER_CHANNEL, type: 0, guild_id: SERVER });
    expect(state.channels.get(OTHER_CHANNEL)?.last).toBe(idAt(100));
    // A channel of a server the source was told nothing of is none.
    discordStateTakes(state, "CHANNEL_CREATE", {
      id: "700000000000000020",
      type: 0,
      guild_id: "800000000000000009",
    });
    expect(state.channels.has("700000000000000020")).toBe(false);
    discordStateTakes(state, "CHANNEL_DELETE", { id: CHANNEL, type: 0, guild_id: SERVER });
    expect(state.channels.has(CHANNEL)).toBe(false);
    expect(state.threads.has(THREAD)).toBe(false);
  });

  it("keeps the last message of a place by what is heard there, and never back to an earlier one", () => {
    const state = known();
    discordStateHeard(state, must(typed({ id: idAt(100) })));
    discordStateHeard(state, must(typed({ id: idAt(900) })));
    expect(state.channels.get(CHANNEL)?.last).toBe(idAt(100));
  });

  it("knows the bot as a member of a thread through each event that says so", () => {
    // Made by another: known, and the bot no member of it.
    const state = known();
    discordStateTakes(state, "THREAD_CREATE", threadOf({ newly_created: true }));
    expect(state.threads.get(THREAD)).toMatchObject({ parent: CHANNEL, member: false });
    // Added to it: the event of the thread carries the bot's own membership.
    discordStateTakes(state, "THREAD_CREATE", threadOf({ member: { id: THREAD, user_id: BOT } }));
    expect(state.threads.get(THREAD)?.member).toBe(true);
    // A change of the thread says nothing of membership, which stands.
    discordStateTakes(
      state,
      "THREAD_UPDATE",
      threadOf({ thread_metadata: { archived: true, locked: false } }),
    );
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, archived: true });
    // Taken out of it, and added again.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      member_count: 2,
      removed_member_ids: [TOM, BOT],
    });
    expect(state.threads.get(THREAD)?.member).toBe(false);
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      member_count: 3,
      added_members: [{ id: THREAD, user_id: TOM }, { id: THREAD, user_id: BOT }, "no member"],
    });
    expect(state.threads.get(THREAD)?.member).toBe(true);
    // Another account added or taken out changes nothing of the bot's own.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [TOM],
    });
    expect(state.threads.get(THREAD)?.member).toBe(true);
    discordStateTakes(state, "THREAD_DELETE", {
      id: THREAD,
      guild_id: SERVER,
      parent_id: CHANNEL,
      type: 11,
    });
    expect(state.threads.has(THREAD)).toBe(false);
  });

  it("takes the bot's own membership for a thread it knew nothing of, under no channel", () => {
    const state = known();
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      user_id: BOT,
    });
    expect(state.threads.get(THREAD)).toMatchObject({
      server: SERVER,
      member: true,
      parent: undefined,
    });
    // Of a server the source was told nothing of, it is nothing.
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: "700000000000000030",
      guild_id: "800000000000000009",
    });
    expect(state.threads.has("700000000000000030")).toBe(false);
  });

  it("takes the threads of the channels named as those and no others", () => {
    const state = known({
      channels: [
        { id: CHANNEL, type: 0 },
        { id: OTHER_CHANNEL, type: 0 },
      ],
      threads: [
        threadOf({ id: "700000000000000041" }),
        threadOf({ id: "700000000000000042", parent_id: OTHER_CHANNEL }),
      ],
    });
    discordStateTakes(state, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [CHANNEL],
      threads: [threadOf({ id: "700000000000000043" }), threadOf({ id: "700000000000000044" })],
      members: [{ id: "700000000000000044", user_id: BOT }, { id: "700000000000000099" }],
    });
    expect([...state.threads.keys()]).toEqual([
      "700000000000000042",
      "700000000000000043",
      "700000000000000044",
    ]);
    expect(state.threads.get("700000000000000043")?.member).toBe(false);
    expect(state.threads.get("700000000000000044")?.member).toBe(true);
    // With no channel named, the threads of the whole server are these.
    discordStateTakes(state, "THREAD_LIST_SYNC", { guild_id: SERVER, threads: [], members: [] });
    expect(state.threads.size).toBe(0);
  });

  it("hears a role given to the bot and taken from it, and nothing of another member's", () => {
    const state = known();
    discordStateTakes(state, "GUILD_MEMBER_UPDATE", {
      guild_id: SERVER,
      user: { id: TOM },
      roles: [OTHER_ROLE],
    });
    expect(state.servers.get(SERVER)).toEqual(new Set([ROLE]));
    discordStateTakes(state, "GUILD_MEMBER_UPDATE", {
      guild_id: SERVER,
      user: { id: BOT },
      roles: [ROLE, OTHER_ROLE],
    });
    expect(state.servers.get(SERVER)).toEqual(new Set([ROLE, OTHER_ROLE]));
    discordStateTakes(state, "GUILD_ROLE_DELETE", { guild_id: SERVER, role_id: ROLE });
    expect(state.servers.get(SERVER)).toEqual(new Set([OTHER_ROLE]));
  });

  it("reads so many channels and threads of a server and no more", () => {
    const many = (count: number, of: (id: string) => Record<string, unknown>) =>
      Array.from({ length: count }, (_, n) => of(String(710_000_000_000_000_000n + BigInt(n))));
    const state = known({
      channels: [{ id: CHANNEL, type: 0 }, ...many(10_000, (id) => ({ id, type: 0 }))],
      threads: many(10_000, (id) => threadOf({ id: `9${id.slice(1)}` })),
      members: [
        ...Array.from({ length: 5000 }, () => ({ user: { id: TOM }, roles: [] })),
        { user: { id: BOT }, roles: [ROLE] },
      ],
    });
    expect(state.channels.size).toBe(500);
    expect(state.threads.size).toBe(1000);
    // The bot's own member is looked for among the first, and no further.
    expect(state.servers.get(SERVER)).toEqual(new Set());
  });

  it("never says a thread is under a channel that is none of its server", () => {
    const state = known({
      threads: [
        threadOf({ parent_id: "700000000000000050" }),
        threadOf({ id: "700000000000000051", parent_id: "not an id" }),
      ],
    });
    expect(state.threads.get(THREAD)?.parent).toBeUndefined();
    expect(state.threads.get("700000000000000051")?.parent).toBeUndefined();
    expect(
      discordPlaceNamed({
        id: THREAD,
        server: SERVER,
        direct: false,
        thread: true,
        parent: undefined,
      }),
    ).toBe(`discord:${THREAD}`);
  });

  it("passes over an event that does not read, whatever its name", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    const before = JSON.stringify([...state.threads]);
    for (const name of [
      "GUILD_CREATE",
      "GUILD_DELETE",
      "CHANNEL_CREATE",
      "CHANNEL_DELETE",
      "THREAD_CREATE",
      "THREAD_UPDATE",
      "THREAD_DELETE",
      "THREAD_LIST_SYNC",
      "THREAD_MEMBER_UPDATE",
      "THREAD_MEMBERS_UPDATE",
      "GUILD_MEMBER_UPDATE",
      "GUILD_ROLE_DELETE",
      "TYPING_START",
    ]) {
      for (const data of [
        undefined,
        null,
        "words",
        7,
        [],
        {},
        { id: "1" },
        { id: THREAD.repeat(2), guild_id: SERVER },
        { guild_id: 5, id: { toString: () => THREAD } },
        { id: SERVER, channels: "none", threads: { length: 5 }, members: 3, unavailable: "no" },
      ]) {
        if ((name === "GUILD_CREATE" || name === "GUILD_DELETE") && isServer(data)) {
          continue;
        }
        expect(() => discordStateTakes(state, name, data)).not.toThrow();
      }
    }
    expect(JSON.stringify([...state.threads])).toBe(before);
    expect(state.servers.has(SERVER)).toBe(true);
  });
});

/** Whether an invented value names the test's server, which Discord saying it again would begin anew. */
const isServer = (data: unknown): boolean =>
  typeof data === "object" && data !== null && "id" in data && data.id === SERVER;

function must(data: Record<string, unknown>) {
  const message = discordMessageOf(data);
  if (message === undefined) {
    throw new Error("the message of the test does not read");
  }
  return message;
}

describe("what the account said of where it listens", () => {
  it("follows a thread the account let go only by what had it follow again after that word", () => {
    const off = [word(CHANNEL, THREAD, true, AT - 1000)];
    expect(discordHearsOf([], new Map()).followsThread(THREAD)).toBe(true);
    expect(discordHearsOf([word(CHANNEL, THREAD, false)], new Map()).followsThread(THREAD)).toBe(
      true,
    );
    expect(discordHearsOf(off, new Map()).followsThread(THREAD)).toBe(false);
    expect(
      discordHearsOf(off, new Map([[followedAs(THREAD), idAt(5000)]])).followsThread(THREAD),
    ).toBe(false);
    expect(
      discordHearsOf(off, new Map([[followedAs(THREAD), idAt(10)]])).followsThread(THREAD),
    ).toBe(true);
    // What is kept under the name counts only where it is an id.
    expect(
      discordHearsOf(off, new Map([[followedAs(THREAD), "99999999999999999999999"]])).followsThread(
        THREAD,
      ),
    ).toBe(false);
  });

  it("goes by the last word of a thread, named under its channel or by its own id", () => {
    const hears = discordHearsOf(
      [word(CHANNEL, THREAD, true, AT - 5000), word(THREAD, undefined, false, AT - 1000)],
      new Map(),
    );
    expect(hears.threadWord(THREAD)).toMatchObject({ off: false, at: AT - 1000 });
    expect(hears.followsThread(THREAD)).toBe(true);
    expect(hears.threadWord("700000000000000077")).toBeUndefined();
  });

  it("follows a channel by the account's word, or by what the source kept, and never one let go", () => {
    const kept = new Map([[followedAs(CHANNEL), idAt(5000)]]);
    expect(discordHearsOf([], new Map()).follows(CHANNEL)).toBe(false);
    expect(discordHearsOf([], kept).follows(CHANNEL)).toBe(true);
    expect(discordHearsOf([word(CHANNEL, undefined, false)], new Map()).follows(CHANNEL)).toBe(
      true,
    );
    const off = discordHearsOf([word(CHANNEL, undefined, true)], kept);
    expect(off.follows(CHANNEL)).toBe(false);
    expect(off.leftOut(CHANNEL)).toBe(true);
    // A word of a thread of the channel says nothing of the channel.
    expect(discordHearsOf([word(CHANNEL, THREAD, true)], kept).follows(CHANNEL)).toBe(true);
  });
});

describe("which message wakes the agent", () => {
  it("wakes by everything in a direct conversation", () => {
    const state = known();
    expect(heard(state, { channel_id: DIRECT, guild_id: undefined })).toMatchObject({
      kind: "direct",
      key: `discord:${DIRECT}`,
      where: { id: DIRECT, direct: true, thread: false, server: undefined },
      waits: false,
      begins: undefined,
    });
    expect(heard(state, { channel_id: DIRECT, guild_id: undefined, channel_type: 1 })?.kind).toBe(
      "direct",
    );
    // A message of no server that its event says is no direct conversation's is nobody's.
    expect(
      meant(state, { channel_id: DIRECT, guild_id: undefined, channel_type: 0 }),
    ).toBeUndefined();
    expect(meant(state, { guild_id: undefined })).toBeUndefined();
  });

  it("wakes by a mention, and has the account follow the channel from it", () => {
    const state = known();
    const mention = { mentions: [{ id: BOT }], content: `<@${BOT}> hello` };
    expect(heard(state, mention)).toMatchObject({
      kind: "mention",
      key: `discord:${CHANNEL}:${idAt()}`,
      where: { id: CHANNEL, direct: false, thread: false, server: SERVER },
      begins: "channel",
      joins: false,
      waits: false,
    });
    // Followed already, or let go by the account's word: nothing begins.
    expect(
      heard(state, mention, discordHearsOf([], new Map([[followedAs(CHANNEL), idAt(9000)]])))
        ?.begins,
    ).toBeUndefined();
    const off = discordHearsOf([word(CHANNEL, undefined, true)], new Map());
    expect(heard(state, mention, off)).toMatchObject({ kind: "mention", begins: undefined });
    // What names another wakes nobody, and is nobody's in a channel not followed.
    expect(meant(state, { mentions: [{ id: NOVA }] })).toBeUndefined();
  });

  it("wakes by a reply to a message of the bot's own, with or without the call of a reply", () => {
    const state = known();
    const answered = typed({ id: idAt(60_000), author: { id: BOT, bot: true } });
    const reply = { type: 19, message_reference: { message_id: idAt(60_000) } };
    expect(heard(state, { ...reply, referenced_message: answered })).toMatchObject({
      kind: "reply",
      begins: "channel",
    });
    expect(
      heard(state, { ...reply, referenced_message: answered, mentions: [{ id: BOT }] })?.kind,
    ).toBe("mention");
    // A reply to another's message, to one that is gone, and to one Discord did not send along.
    expect(
      meant(state, { ...reply, referenced_message: typed({ id: idAt(60_000) }) }),
    ).toBeUndefined();
    expect(meant(state, { ...reply, referenced_message: null })).toBeUndefined();
    expect(meant(state, reply)).toBeUndefined();
    // A webhook that bears the bot's id is no account, and its message none of the bot's.
    expect(
      meant(state, {
        ...reply,
        referenced_message: { ...answered, webhook_id: "400000000000000001" },
      }),
    ).toBeUndefined();
  });

  it("wakes by a call of everyone, and by a call of a role only where the bot holds it", () => {
    const state = known();
    expect(heard(state, { mention_everyone: true })).toMatchObject({
      kind: "everyone",
      begins: undefined,
    });
    expect(heard(state, { mention_roles: [OTHER_ROLE, ROLE] })).toMatchObject({
      kind: "role",
      begins: undefined,
    });
    expect(meant(state, { mention_roles: [OTHER_ROLE] })).toBeUndefined();
    // The role taken from the bot, its call wakes it no more.
    discordStateTakes(state, "GUILD_MEMBER_UPDATE", {
      guild_id: SERVER,
      user: { id: BOT },
      roles: [],
    });
    expect(meant(state, { mention_roles: [ROLE] })).toBeUndefined();
    // Of a server the source was told nothing of, no role is known to be the bot's.
    expect(meant(state, { guild_id: "800000000000000009", mention_roles: [ROLE] })).toBeUndefined();
  });

  it("wakes by every message of a thread the bot is a member of, and by none of any other thread", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    expect(heard(state, { channel_id: THREAD })).toMatchObject({
      kind: "thread",
      key: `discord:${CHANNEL}:${THREAD}`,
      where: { id: THREAD, thread: true, parent: CHANNEL },
      waits: false,
      others: [],
    });
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(meant(state, { channel_id: THREAD })).toBeUndefined();
  });

  it("has a wake wait where a message of a followed thread names others and not the agent", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    expect(
      heard(state, { channel_id: THREAD, mentions: [{ id: NOVA }, { id: TOM }] }),
    ).toMatchObject({ kind: "thread", waits: true, others: [NOVA] });
    // Naming the agent too, it is said to the agent.
    expect(
      heard(state, { channel_id: THREAD, mentions: [{ id: NOVA }, { id: BOT }] }),
    ).toMatchObject({ kind: "mention", waits: false, others: [], begins: undefined });
  });

  it("has the bot join a thread it is named in and is no member of", () => {
    const state = known({ threads: [threadOf()] });
    const mention = { channel_id: THREAD, mentions: [{ id: BOT }] };
    expect(heard(state, mention)).toMatchObject({
      kind: "mention",
      key: `discord:${CHANNEL}:${THREAD}`,
      begins: "thread",
      joins: true,
    });
    // A thread the source knows only by what the event says of its kind is named by its own id.
    const unknown = known();
    expect(heard(unknown, { ...mention, channel_type: 11 })).toMatchObject({
      key: `discord:${THREAD}`,
      where: { thread: true, parent: undefined },
      begins: "thread",
      joins: true,
    });
  });

  it("lets a thread go by the account's word until something names the account after it", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    const off = discordHearsOf([word(CHANNEL, THREAD, true, AT - 1000)], new Map());
    // Let go: what is written there wakes nobody, and is not noted.
    expect(meant(state, { channel_id: THREAD }, off)).toBeUndefined();
    // Named after the word, the account follows it again, a member already.
    const mention = { channel_id: THREAD, mentions: [{ id: BOT }] };
    expect(heard(state, mention, off)).toMatchObject({
      kind: "mention",
      begins: "thread",
      joins: false,
    });
    // A mention from before the word wakes, and has nothing followed again.
    expect(heard(state, { ...mention, id: idAt(5000) }, off)).toMatchObject({
      kind: "mention",
      begins: undefined,
      joins: false,
    });
    const again = discordHearsOf(
      [word(CHANNEL, THREAD, true, AT - 1000)],
      new Map([[followedAs(THREAD), idAt(10)]]),
    );
    expect(heard(state, { channel_id: THREAD }, again)?.kind).toBe("thread");
  });

  it("is woken by whoever wrote but the bot itself: a person, another bot, a webhook", () => {
    const state = known();
    const mention = { mentions: [{ id: BOT }] };
    expect(heard(state, { ...mention, author: { id: NOVA, bot: true } })?.kind).toBe("mention");
    expect(
      heard(state, {
        ...mention,
        author: { id: "400000000000000001", bot: true },
        webhook_id: "400000000000000001",
      })?.kind,
    ).toBe("mention");
    expect(meant(state, { ...mention, author: { id: BOT, bot: true } })).toEqual({
      what: "own",
      where: { id: CHANNEL, server: SERVER, direct: false, thread: false, parent: undefined },
    });
    expect(
      meant(state, { channel_id: DIRECT, guild_id: undefined, author: { id: BOT, bot: true } }),
    ).toMatchObject({ what: "own", where: { direct: true } });
  });

  it("is woken by nothing that is not someone's words, or that names no writer", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    const mention = { mentions: [{ id: BOT }], channel_id: THREAD };
    // A pin, a join, the first message of a thread begun from a message, a kind Discord has not named yet.
    for (const type of [6, 7, 21, 18, 999, "0", null]) {
      expect(meant(state, { ...mention, type })).toBeUndefined();
    }
    // An app's answer to a command is someone's words.
    expect(heard(state, { ...mention, type: 20 })?.kind).toBe("mention");
    expect(meant(state, { ...mention, author: undefined })).toBeUndefined();
    expect(meant(state, { ...mention, author: { id: "tom" } })).toBeUndefined();
    expect(meant(state, { ...mention, author: "tom" })).toBeUndefined();
  });

  it("notes what wakes nobody in a channel the account follows, and nothing of any other place", () => {
    const state = known({ threads: [threadOf()] });
    const follows = discordHearsOf([word(CHANNEL, undefined, false)], new Map());
    expect(meant(state, {}, follows)).toEqual({
      what: "noted",
      noted: { channel: CHANNEL, server: SERVER, message: idAt() },
    });
    expect(meant(state, {})).toBeUndefined();
    // A reply in a thread the bot is no member of is not noted, whatever its channel.
    expect(meant(state, { channel_id: THREAD }, follows)).toBeUndefined();
    expect(
      meant(
        state,
        { channel_id: THREAD },
        discordHearsOf([word(THREAD, undefined, false)], new Map()),
      ),
    ).toBeUndefined();
  });

  it("goes by what the source knows of a thread only where it is one of the same server", () => {
    const state = known({ threads: [threadOf({ member: {} })] });
    const elsewhere = { channel_id: THREAD, guild_id: "800000000000000009" };
    expect(meant(state, elsewhere)).toBeUndefined();
    expect(heard(state, { ...elsewhere, mentions: [{ id: BOT }] })).toMatchObject({
      key: `discord:${THREAD}:${idAt()}`,
      where: { thread: false, parent: undefined },
      begins: "channel",
    });
  });

  it("reads a message that names a million accounts and roles within its bounds", () => {
    const state = known();
    const many = Array.from({ length: 1_000_000 }, () => ({ id: NOVA }));
    expect(meant(state, { mentions: [...many, { id: BOT }] })).toBeUndefined();
    expect(heard(state, { mentions: [{ id: BOT }, ...many] })?.kind).toBe("mention");
    expect(
      meant(state, {
        mention_roles: [...Array.from({ length: 1_000_000 }, () => OTHER_ROLE), ROLE],
      }),
    ).toBeUndefined();
  });

  it("says nothing of any message before a session said who the bot is", () => {
    expect(meant(discordState(), { mentions: [{ id: BOT }] })).toBeUndefined();
  });

  it("reads the kind of channel an event names only where it is a whole number", () => {
    expect(discordChannelTypeOf({ channel_type: 11 })).toBe(11);
    for (const data of [undefined, null, [], {}, { channel_type: "11" }, { channel_type: 1.5 }]) {
      expect(discordChannelTypeOf(data)).toBeUndefined();
    }
  });
});
