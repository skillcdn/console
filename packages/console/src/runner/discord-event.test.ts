import { describe, expect, it } from "vitest";
import {
  type DiscordHears,
  type DiscordState,
  discordChannelTypeOf,
  discordEndedSince,
  discordFollowedAt,
  discordHeardKnown,
  discordHearsOf,
  discordJoinedSince,
  discordMadeFor,
  discordMeantOf,
  discordPlaceNamed,
  discordPlaceUnsure,
  discordState,
  discordStateAsks,
  discordStateBegan,
  discordStateBegins,
  discordStateBrings,
  discordStateFollows,
  discordStateHeard,
  discordStateJoined,
  discordStateLearns,
  discordStateLeft,
  discordStateLetGo,
  discordStateRefused,
  discordStateTakes,
  discordThreadPlaced,
  discordWaitsForThread,
} from "./discord-event.js";
import { followedAs } from "./discord-kept.js";
import { DISCORD_FLAG, discordMessageOf } from "./discord-message.js";
import { discordChannelOf } from "./discord-rest.js";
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

  it("remembers when the bot joined each server, for as long as it is in it and the session stands", () => {
    const joined = new Date(AT - 90_000).toISOString().replace("Z", "000+00:00");
    const state = known({ joined_at: joined });
    expect([...state.added]).toEqual([[SERVER, AT - 90_000]]);
    // Said again with no moment, or one that does not read, nothing is known of it.
    discordStateTakes(state, "GUILD_CREATE", serverOf({ joined_at: 7 }));
    expect(state.added.size).toBe(0);
    discordStateTakes(state, "GUILD_CREATE", serverOf({ joined_at: joined }));
    discordStateTakes(state, "GUILD_DELETE", { id: SERVER });
    expect(state.added.size).toBe(0);
    discordStateTakes(state, "GUILD_CREATE", serverOf({ joined_at: joined }));
    discordStateBegins(state, BOT);
    expect(state.added.size).toBe(0);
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

  it("reads no event that names an id of twenty digits, or one past the last id there is", () => {
    for (const none of ["10000000000000000000", "9223372036854775808"]) {
      const state = known();
      discordStateTakes(state, "GUILD_CREATE", serverOf({ id: none }));
      expect([...state.servers.keys()], none).toEqual([SERVER]);
    }
    // The last id there is reads.
    const state = known();
    discordStateTakes(state, "GUILD_CREATE", serverOf({ id: "9223372036854775807" }));
    expect(state.servers.has("9223372036854775807")).toBe(true);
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
    // A word is said of what was written before it: one of the same moment has the last say.
    expect(
      discordHearsOf(off, new Map([[followedAs(THREAD), idAt(1000)]])).followsThread(THREAD),
    ).toBe(false);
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
    // The call Discord adds to a reply says less than what it answers.
    expect(
      heard(state, { ...reply, referenced_message: answered, mentions: [{ id: BOT }] })?.kind,
    ).toBe("reply");
    // A reply to another's message that names the bot is a mention.
    expect(
      heard(state, {
        ...reply,
        referenced_message: typed({ id: idAt(60_000) }),
        mentions: [{ id: BOT }],
      })?.kind,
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

  it("wakes by no plain message of a thread written before the bot last joined it, where Discord says when that was, and by what was written since", () => {
    const joined = new Date(AT - 30_000).toISOString();
    const state = known({ threads: [threadOf({ member: { join_timestamp: joined } })] });
    // Written a millisecond before the bot joined: it was no member of the thread then.
    expect(meant(state, { channel_id: THREAD, id: idAt(30_001) })).toBeUndefined();
    // As it joined, and since.
    expect(heard(state, { channel_id: THREAD, id: idAt(30_000) })?.kind).toBe("thread");
    expect(heard(state, { channel_id: THREAD })?.kind).toBe("thread");
    // What names the account is said to it whenever it was written, a member then or not.
    expect(
      heard(state, { channel_id: THREAD, id: idAt(30_001), mentions: [{ id: BOT }] })?.kind,
    ).toBe("mention");
    // Where Discord says no moment, the membership as it stands is all there is to go by.
    const unsaid = known({ threads: [threadOf({ member: {} })] });
    expect(heard(unsaid, { channel_id: THREAD, id: idAt(30_001) })?.kind).toBe("thread");
    // A join of the source's own counts from what it was made for: what was written between
    // that and Discord's answer wakes, and what was written before it does not.
    const own = known({ threads: [threadOf()] });
    discordStateJoined(own, THREAD, AT - 30_000, AT - 60_000);
    expect(heard(own, { channel_id: THREAD, id: idAt(45_000) })?.kind).toBe("thread");
    expect(meant(own, { channel_id: THREAD, id: idAt(60_001) })).toBeUndefined();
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
    // Nothing is noted on a name alone where nothing says the kind of the place: an id the
    // account follows may be a thread's, whose messages wake a member and are no gathered news.
    const elsewhere = discordHearsOf([word(OTHER_CHANNEL, undefined, false)], new Map());
    expect(meant(state, { channel_id: OTHER_CHANNEL }, elsewhere)).toBeUndefined();
    expect(meant(state, { channel_id: OTHER_CHANNEL, channel_type: 0 }, elsewhere)).toEqual({
      what: "noted",
      noted: { channel: OTHER_CHANNEL, server: SERVER, message: idAt() },
    });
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

/** A moment as Discord writes one, so long before the tests' moment. */
const stamp = (before: number): string =>
  new Date(AT - before).toISOString().replace("Z", "000+00:00");

describe("when the bot's membership of a thread began", () => {
  it("is read from every event that says the membership", () => {
    const other = "700000000000000012";
    const state = known({
      threads: [
        threadOf({ member: { join_timestamp: stamp(90_000), flags: 0 } }),
        threadOf({ id: other }),
      ],
    });
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 90_000 });
    expect(state.threads.get(other)).toMatchObject({ member: false, joined: undefined });
    // Added to a thread, by itself or by another.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: other,
      guild_id: SERVER,
      added_members: [
        { id: other, user_id: TOM, join_timestamp: stamp(1) },
        { id: other, user_id: BOT, join_timestamp: stamp(40_000) },
      ],
    });
    expect(state.threads.get(other)).toMatchObject({ member: true, joined: AT - 40_000 });
    // Its own membership changed: the moment it last joined is said again.
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(30_000),
    });
    expect(state.threads.get(THREAD)?.joined).toBe(AT - 30_000);
    // A thread made with the bot in it, and the threads of a channel it came to see.
    const made = "700000000000000013";
    discordStateTakes(
      state,
      "THREAD_CREATE",
      threadOf({ id: made, member: { join_timestamp: stamp(20_000) } }),
    );
    expect(state.threads.get(made)?.joined).toBe(AT - 20_000);
    discordStateTakes(state, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      threads: [threadOf()],
      members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(10_000) }],
    });
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 10_000 });
  });

  it("is none said where the moment Discord says lies more than a minute ahead of the runner's clock", () => {
    const other = "700000000000000012";
    const state = discordState(() => AT);
    discordStateBegins(state, BOT);
    discordStateTakes(
      state,
      "GUILD_CREATE",
      serverOf({
        threads: [
          threadOf({ member: { join_timestamp: stamp(-60_001) } }),
          threadOf({ id: other, member: { join_timestamp: stamp(-60_000) } }),
        ],
      }),
    );
    // A minute ahead is what the two clocks may be apart; past it, Discord said no moment.
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, joined: undefined });
    expect(state.threads.get(other)).toMatchObject({ member: true, joined: AT + 60_000 });
    // By an event of the membership alone too: the moment known stands.
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: other,
      guild_id: SERVER,
      join_timestamp: stamp(-24 * 60 * 60_000),
    });
    expect(state.threads.get(other)).toMatchObject({ member: true, joined: AT + 60_000 });
    // So no such moment leaves what is written in the thread to nobody, nor stands against a
    // word of the account's that let the thread go.
    expect(heard(state, { channel_id: THREAD })?.kind).toBe("thread");
    const off = [word(CHANNEL, THREAD, true)];
    expect(discordHearsOf(off, new Map(), state).followsThread(THREAD)).toBe(false);
  });

  it("stands through an event that says nothing of it, and ends with the membership", () => {
    const state = known({ threads: [threadOf({ member: { join_timestamp: stamp(90_000) } })] });
    // A thread changed: the event carries no member of the bot's.
    discordStateTakes(state, "THREAD_UPDATE", threadOf({ thread_metadata: { archived: true } }));
    expect(state.threads.get(THREAD)).toMatchObject({
      member: true,
      archived: true,
      joined: AT - 90_000,
    });
    // An event that says the membership and no moment that reads leaves the one known.
    for (const join_timestamp of [undefined, null, 7, "yesterday", "9".repeat(60), {}]) {
      discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
        id: THREAD,
        guild_id: SERVER,
        join_timestamp,
      });
      expect(state.threads.get(THREAD)?.joined).toBe(AT - 90_000);
    }
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(state.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
  });

  it("is known from the answer to a call of the source's own, before the event says it", () => {
    const state = known({ threads: [threadOf()] });
    discordStateJoined(state, THREAD, AT);
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT });
    // A member already is one since it was: a call that changed nothing says no new moment.
    discordStateJoined(state, THREAD, AT + 5000);
    expect(state.threads.get(THREAD)?.joined).toBe(AT);
    discordStateLeft(state, THREAD, AT);
    expect(state.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    // A thread the source knows nothing of stays unknown.
    discordStateJoined(state, "700000000000000012", AT);
    discordStateLeft(state, "700000000000000012", AT);
    expect(state.threads.has("700000000000000012")).toBe(false);
    expect(discordEndedSince(state, "700000000000000012", AT)).toBe(true);
  });

  it("is told apart from a membership nothing said: a thread made or changed says nothing of the bot", () => {
    const state = known();
    discordStateTakes(state, "THREAD_CREATE", threadOf());
    expect(state.threads.get(THREAD)).toMatchObject({ member: false, unsure: true });
    discordStateTakes(state, "THREAD_UPDATE", threadOf());
    expect(state.threads.get(THREAD)?.unsure).toBe(true);
    // The event of the membership says it, whichever way.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(state.threads.get(THREAD)?.member).toBe(false);
    expect(state.threads.get(THREAD)?.unsure).toBeUndefined();
    for (const [name, data] of [
      ["THREAD_MEMBER_UPDATE", { id: THREAD, guild_id: SERVER }],
      [
        "THREAD_MEMBERS_UPDATE",
        { id: THREAD, guild_id: SERVER, added_members: [{ user_id: BOT }] },
      ],
      ["THREAD_CREATE", threadOf({ member: {} })],
    ] as const) {
      const said = known();
      discordStateTakes(said, "THREAD_CREATE", threadOf());
      discordStateTakes(said, name, data);
      expect(said.threads.get(THREAD)?.member, name).toBe(true);
      expect(said.threads.get(THREAD)?.unsure, name).toBeUndefined();
    }
    // The threads a session says of a server, those of channels the bot came to see, and the
    // answer to a question say it too: a thread without the bot's member is none of its own.
    expect(known({ threads: [threadOf()] }).threads.get(THREAD)?.unsure).toBeUndefined();
    const synced = known();
    discordStateTakes(synced, "THREAD_UPDATE", threadOf());
    discordStateTakes(synced, "THREAD_LIST_SYNC", { guild_id: SERVER, threads: [threadOf()] });
    expect(synced.threads.get(THREAD)?.member).toBe(false);
    expect(synced.threads.get(THREAD)?.unsure).toBeUndefined();
    const asked = known();
    discordStateTakes(asked, "THREAD_UPDATE", threadOf());
    const answer = discordChannelOf(threadOf());
    expect(answer !== undefined && discordStateLearns(asked, answer, discordStateAsks(asked))).toBe(
      true,
    );
    expect(asked.threads.get(THREAD)?.member).toBe(false);
    expect(asked.threads.get(THREAD)?.unsure).toBeUndefined();
    // What was said stands through an event that says nothing of it.
    const said = known({ threads: [threadOf()] });
    discordStateTakes(said, "THREAD_UPDATE", threadOf());
    expect(said.threads.get(THREAD)?.unsure).toBeUndefined();
    // A call of the source's own that Discord answered says it as well.
    const called = known();
    discordStateTakes(called, "THREAD_CREATE", threadOf());
    discordStateLeft(called, THREAD, AT);
    expect(called.threads.get(THREAD)?.unsure).toBeUndefined();
  });

  it("is no later than a word said while the join it began with was on its way", () => {
    const state = known({ threads: [threadOf()] });
    // The source joined for something of a minute ago, and Discord answered now.
    discordStateJoined(state, THREAD, AT, AT - 60_000);
    const place = state.threads.get(THREAD);
    expect(place).toMatchObject({ member: true, joined: AT, made: AT - 60_000 });
    // A word from before what the join was made for is outweighed; one said since is not.
    expect(discordJoinedSince(place, AT - 90_000)).toBe(true);
    expect(discordJoinedSince(place, AT - 30_000)).toBe(false);
    const off = [word(CHANNEL, THREAD, true, AT - 30_000)];
    expect(discordHearsOf(off, new Map(), state).followsThread(THREAD)).toBe(false);
    // The event that says the same membership changes nothing of that.
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(-200),
    });
    expect(state.threads.get(THREAD)).toMatchObject({ joined: AT + 200, made: AT - 60_000 });
    expect(discordHearsOf(off, new Map(), state).followsThread(THREAD)).toBe(false);
    // Whichever came first, the event or the answer.
    const echoed = known({ threads: [threadOf()] });
    discordStateTakes(echoed, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(0),
    });
    discordStateJoined(echoed, THREAD, AT + 200, AT - 60_000);
    expect(echoed.threads.get(THREAD)).toMatchObject({ joined: AT, made: AT - 60_000 });
    // A membership that ended took what it was made for with it: the next is someone's else.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(-5000),
    });
    expect(state.threads.get(THREAD)?.joined).toBe(AT + 5000);
    expect(state.threads.get(THREAD)?.made).toBeUndefined();
    expect(discordHearsOf(off, new Map(), state).followsThread(THREAD)).toBe(true);
    // No membership, or none with a moment, began since nothing.
    expect(discordJoinedSince(undefined, 0)).toBe(false);
    expect(discordJoinedSince({ member: true, joined: undefined, made: undefined }, 0)).toBe(false);
    expect(discordJoinedSince({ member: false, joined: AT, made: undefined }, 0)).toBe(false);
  });

  it("ends where what says the membership names the thread without the bot's member", () => {
    const mine = { member: { join_timestamp: stamp(90_000) } };
    // The answer to a question of a thread names the bot's member where it is one.
    const asked = known({ threads: [threadOf(mine)] });
    const answer = discordChannelOf(threadOf());
    expect(answer !== undefined && discordStateLearns(asked, answer, discordStateAsks(asked))).toBe(
      true,
    );
    expect(asked.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    expect(asked.threads.get(THREAD)?.unsure).toBeUndefined();
    // So do the threads of channels the bot came to see: one of a channel the source does not
    // know is not forgotten first, and is none of the bot's where no member of it is named.
    const far = { parent_id: OTHER_CHANNEL };
    const synced = known({ threads: [threadOf({ ...mine, ...far })] });
    discordStateTakes(synced, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [OTHER_CHANNEL],
      threads: [threadOf(far)],
    });
    expect(synced.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    // Named with its member, it stays the bot's, since the moment that reads.
    for (const [join_timestamp, joined] of [
      [stamp(30_000), AT - 30_000],
      ["yesterday", AT - 90_000],
    ] as const) {
      const still = known({ threads: [threadOf({ ...mine, ...far })] });
      discordStateTakes(still, "THREAD_LIST_SYNC", {
        guild_id: SERVER,
        channel_ids: [OTHER_CHANNEL],
        threads: [threadOf(far)],
        members: [{ id: THREAD, user_id: BOT, join_timestamp }],
      });
      expect(still.threads.get(THREAD), join_timestamp).toMatchObject({ member: true, joined });
    }
    // A member named of a thread the list does not carry says the membership of one the source knows.
    const beside = known({ threads: [threadOf(far)] });
    discordStateTakes(beside, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [OTHER_CHANNEL],
      threads: [],
      members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(30_000) }],
    });
    expect(beside.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 30_000 });
    // What says nothing of the membership ends none.
    const unsaid = known({ threads: [threadOf(mine)] });
    discordStateTakes(unsaid, "THREAD_UPDATE", threadOf());
    expect(unsaid.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 90_000 });
  });

  it("keeps what the source joined a thread for by the thread's id, whatever it knows of the thread", () => {
    const off = [word(CHANNEL, THREAD, true, AT - 30_000)];
    const follows = (state: DiscordState): boolean =>
      discordHearsOf(off, new Map(), state).followsThread(THREAD);
    const echo = { id: THREAD, guild_id: SERVER, join_timestamp: stamp(-200) };
    // A thread the source knows nothing of as Discord answers its join, for something of a
    // minute ago: the event that names the thread later is weighed by it.
    const unknown = known();
    discordStateJoined(unknown, THREAD, AT, AT - 60_000);
    expect(unknown.threads.has(THREAD)).toBe(false);
    discordStateTakes(unknown, "THREAD_MEMBER_UPDATE", echo);
    expect(unknown.threads.get(THREAD)).toMatchObject({ joined: AT + 200, made: AT - 60_000 });
    expect(follows(unknown)).toBe(false);
    // And so is the server said after it, with its threads.
    const late = discordState();
    discordStateBegins(late, BOT);
    discordStateJoined(late, THREAD, AT, AT - 60_000);
    discordStateTakes(
      late,
      "GUILD_CREATE",
      serverOf({ threads: [threadOf({ member: { join_timestamp: stamp(-200) } })] }),
    );
    expect(late.threads.get(THREAD)).toMatchObject({ joined: AT + 200, made: AT - 60_000 });
    expect(follows(late)).toBe(false);
    // Discord says the thread again, with the threads of channels the bot came to see or with
    // its server: what the join was made for stands through it.
    for (const [name, data] of [
      [
        "THREAD_LIST_SYNC",
        { guild_id: SERVER, channel_ids: [CHANNEL], threads: [threadOf()], members: [echo] },
      ],
      [
        "GUILD_CREATE",
        serverOf({ threads: [threadOf({ member: { join_timestamp: stamp(-200) } })] }),
      ],
    ] as const) {
      const again = known({ threads: [threadOf()] });
      discordStateJoined(again, THREAD, AT, AT - 60_000);
      discordStateTakes(again, name, data);
      expect(again.threads.get(THREAD), name).toMatchObject({ member: true, made: AT - 60_000 });
      expect(follows(again), name).toBe(false);
    }
    // A membership Discord says began well after the source's own join is another, which
    // someone gave the bot since: nothing of the source's stands behind it.
    const given = known({ threads: [threadOf()] });
    discordStateJoined(given, THREAD, AT - 3_600_000, AT - 3_660_000);
    discordStateTakes(given, "THREAD_LIST_SYNC", {
      guild_id: SERVER,
      channel_ids: [CHANNEL],
      threads: [threadOf()],
      members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(10_000) }],
    });
    expect(given.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 10_000 });
    expect(given.threads.get(THREAD)?.made).toBeUndefined();
    expect(follows(given)).toBe(true);
    // A membership that ended took what it was made for with it, heard of a thread the source
    // knows nothing of too, by an event, by a list that names no member, or by the bot leaving.
    const gone: readonly ((state: DiscordState) => void)[] = [
      (state) =>
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
          id: THREAD,
          guild_id: SERVER,
          removed_member_ids: [BOT],
        }),
      (state) => discordStateTakes(state, "GUILD_CREATE", serverOf({ threads: [threadOf()] })),
      (state) => discordStateLeft(state, THREAD, AT),
      (state) => discordStateTakes(state, "THREAD_DELETE", threadOf()),
      // A session begun anew knows nothing of what the one before it joined.
      (state) => {
        discordStateBegins(state, BOT);
        discordStateTakes(state, "GUILD_CREATE", serverOf());
      },
    ];
    for (const [nth, ends] of gone.entries()) {
      const ended = known();
      discordStateJoined(ended, THREAD, AT, AT - 60_000);
      ends(ended);
      discordStateTakes(ended, "THREAD_MEMBER_UPDATE", echo);
      expect(ended.threads.get(THREAD)?.member, String(nth)).toBe(true);
      expect(ended.threads.get(THREAD)?.made, String(nth)).toBeUndefined();
      expect(follows(ended), String(nth)).toBe(true);
    }
    // So many joins are remembered and no more, the latest.
    const many = known();
    for (let n = 0; n <= 1000; n += 1) {
      discordStateJoined(many, String(720_000_000_000_000_000n + BigInt(n)), AT, AT - 60_000);
    }
    const said = (n: number): number | undefined => {
      const thread = String(720_000_000_000_000_000n + BigInt(n));
      discordStateTakes(many, "THREAD_MEMBER_UPDATE", { ...echo, id: thread });
      return many.threads.get(thread)?.made;
    };
    expect(said(0)).toBeUndefined();
    expect(said(1)).toBe(AT - 60_000);
    expect(said(1000)).toBe(AT - 60_000);
  });

  it("stands against an answer asked before the source heard of it, and against the list of a server asked for before it", () => {
    const off = [word(CHANNEL, THREAD, true, AT - 30_000)];
    const follows = (state: DiscordState): boolean =>
      discordHearsOf(off, new Map(), state).followsThread(THREAD);
    const echo = { id: THREAD, guild_id: SERVER, join_timestamp: stamp(-200) };
    const none = discordChannelOf(threadOf());
    const mine = discordChannelOf(threadOf({ member: { join_timestamp: stamp(90_000) } }));
    if (none === undefined || mine === undefined) {
      throw new Error("the thread of the test does not read");
    }
    // A question is on its way, an event says the bot a member, and the answer, which Discord
    // made before that, names none: the membership stands.
    const heard = known({ threads: [threadOf()] });
    const before = discordStateAsks(heard);
    discordStateTakes(heard, "THREAD_MEMBER_UPDATE", { ...echo, join_timestamp: stamp(0) });
    expect(discordStateLearns(heard, none, before)).toBe(true);
    expect(heard.threads.get(THREAD)).toMatchObject({ member: true, joined: AT });
    // An answer asked after the source heard of it ends it.
    expect(discordStateLearns(heard, none, discordStateAsks(heard))).toBe(true);
    expect(heard.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    // So with a join of the source's own that Discord answered meanwhile, of a thread the
    // source knows and of one it knows nothing of: it stands, with what it was made for.
    for (const threads of [[threadOf()], []]) {
      const joined = known({ threads });
      const sent = discordStateAsks(joined);
      discordStateJoined(joined, THREAD, AT, AT - 60_000);
      expect(discordStateLearns(joined, none, sent), String(threads.length)).toBe(true);
      expect(joined.threads.get(THREAD), String(threads.length)).toMatchObject({
        member: true,
        joined: AT,
        made: AT - 60_000,
      });
      expect(follows(joined), String(threads.length)).toBe(false);
      // Asked after the join was answered, an answer that names no member ends it, and what
      // it was made for with it: the next membership is someone's else.
      discordStateLearns(joined, none, discordStateAsks(joined));
      expect(joined.threads.get(THREAD)?.member, String(threads.length)).toBe(false);
      discordStateTakes(joined, "THREAD_MEMBER_UPDATE", echo);
      expect(joined.threads.get(THREAD)?.made, String(threads.length)).toBeUndefined();
    }
    // Of a server the source does not know nothing is taken, and the join is weighed the same.
    const far = discordState();
    discordStateBegins(far, BOT);
    const early = discordStateAsks(far);
    discordStateJoined(far, THREAD, AT, AT - 60_000);
    expect(discordStateLearns(far, none, early)).toBe(false);
    expect(discordMadeFor(far, THREAD, AT)).toBe(AT - 60_000);
    expect(discordStateLearns(far, none, discordStateAsks(far))).toBe(false);
    expect(discordMadeFor(far, THREAD, AT)).toBeUndefined();
    // The other way too: the bot was taken out, or left by a call of the source's own, while
    // the question was on its way, and the answer made before that brings nothing back.
    for (const ends of [
      (state: DiscordState) =>
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
          id: THREAD,
          guild_id: SERVER,
          removed_member_ids: [BOT],
        }),
      (state: DiscordState) => discordStateLeft(state, THREAD, AT),
    ]) {
      const out = known({ threads: [threadOf({ member: { join_timestamp: stamp(90_000) } })] });
      const sent = discordStateAsks(out);
      ends(out);
      discordStateLearns(out, mine, sent);
      expect(out.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
      discordStateLearns(out, mine, discordStateAsks(out));
      expect(out.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 90_000 });
    }
    // A server a session named is said after the source's join of one of its threads was
    // answered, in a list Discord made before the join: it was asked for as the session
    // began, and the join stands against it, as the event of the membership then finds it.
    const late = discordState();
    discordStateBegins(late, BOT);
    discordStateJoined(late, THREAD, AT, AT - 60_000);
    discordStateTakes(late, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    expect(late.threads.get(THREAD)).toMatchObject({
      member: true,
      joined: AT,
      made: AT - 60_000,
    });
    discordStateTakes(late, "THREAD_MEMBER_UPDATE", echo);
    expect(late.threads.get(THREAD)).toMatchObject({ joined: AT + 200, made: AT - 60_000 });
    expect(follows(late)).toBe(false);
    // Said again while the session stands, the server's list is weighed as it arrives.
    discordStateTakes(late, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    expect(late.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
    expect(discordMadeFor(late, THREAD, AT)).toBeUndefined();
    // And in the session after it the server is one said for the first time again.
    discordStateBegins(late, BOT);
    discordStateJoined(late, THREAD, AT, AT - 60_000);
    discordStateTakes(late, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    expect(late.threads.get(THREAD)).toMatchObject({ member: true, made: AT - 60_000 });
  });

  it("has the source's own join behind it only where Discord says it began within a minute of that join's answer", () => {
    const said = (before: number): Record<string, unknown> => ({
      id: THREAD,
      guild_id: SERVER,
      join_timestamp: stamp(before),
    });
    // A thread the source knew nothing of as it joined: what Discord then says of when the
    // membership began is weighed on both sides, to the millisecond.
    for (const [before, made] of [
      [60_000, AT - 90_000],
      [60_001, undefined],
      [-60_000, AT - 90_000],
      [-60_001, undefined],
    ] as const) {
      const unknown = known();
      discordStateJoined(unknown, THREAD, AT, AT - 90_000);
      discordStateTakes(unknown, "THREAD_MEMBER_UPDATE", said(before));
      expect(unknown.threads.get(THREAD)?.member, String(before)).toBe(true);
      expect(unknown.threads.get(THREAD)?.made, String(before)).toBe(made);
    }
    // A thread the source knew the bot a member of since well before its join: someone gave
    // that membership, the join found it there and began nothing, and nothing of the source's
    // stands behind it. A word said before that membership began stays outweighed by it.
    const off = [word(CHANNEL, THREAD, true, AT - 70_000)];
    const given = known({ threads: [threadOf({ member: { join_timestamp: stamp(60_001) } })] });
    discordStateJoined(given, THREAD, AT, AT - 90_000);
    expect(given.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 60_001 });
    expect(given.threads.get(THREAD)?.made).toBeUndefined();
    expect(discordMadeFor(given, THREAD, AT - 60_001)).toBeUndefined();
    expect(discordHearsOf(off, new Map(), given).followsThread(THREAD)).toBe(true);
    // At the minute exactly it is the join's own, said by the event before the answer came.
    const own = known({ threads: [threadOf({ member: { join_timestamp: stamp(60_000) } })] });
    discordStateJoined(own, THREAD, AT, AT - 90_000);
    expect(own.threads.get(THREAD)).toMatchObject({ joined: AT - 60_000, made: AT - 90_000 });
    expect(discordHearsOf(off, new Map(), own).followsThread(THREAD)).toBe(false);
    // A thread the source knew, and the bot no member of it, as it joined: the membership is
    // the join's from the answer on. Where Discord then says it began well before the answer,
    // the join began nothing; where it says a moment after the answer, however late, what the
    // source knew as its own stands, the later side being for a thread unknown at the join.
    for (const [before, made] of [
      [60_000, AT - 90_000],
      [60_001, undefined],
      [-60_001, AT - 90_000],
    ] as const) {
      const there = known({ threads: [threadOf()] });
      discordStateJoined(there, THREAD, AT, AT - 90_000);
      expect(there.threads.get(THREAD), String(before)).toMatchObject({
        joined: AT,
        made: AT - 90_000,
      });
      discordStateTakes(there, "THREAD_MEMBER_UPDATE", said(before));
      expect(there.threads.get(THREAD)?.joined, String(before)).toBe(AT - before);
      expect(there.threads.get(THREAD)?.made, String(before)).toBe(made);
    }
  });

  it("is known ended of a thread the source knows nothing of, where Discord says the bot taken out of it", () => {
    const state = known();
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(state.threads.get(THREAD)).toMatchObject({
      member: false,
      joined: undefined,
      parent: undefined,
    });
    expect(state.threads.get(THREAD)?.unsure).toBeUndefined();
    // Never of a server the source does not know, on an event's word alone.
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: "700000000000000012",
      guild_id: "700000000000000099",
      removed_member_ids: [BOT],
    });
    expect(state.threads.has("700000000000000012")).toBe(false);
  });

  it("goes by the first taken of two answers asked for before either came, until an event says the membership", () => {
    const none = discordChannelOf(threadOf());
    const mine = discordChannelOf(threadOf({ member: { join_timestamp: stamp(5000) } }));
    if (none === undefined || mine === undefined) {
      throw new Error("the thread of the test does not read");
    }
    const added = {
      id: THREAD,
      guild_id: SERVER,
      added_members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(5000) }],
    };
    // Two questions on their way, of a thread the source knows and of one it knows nothing of:
    // the first answer names no member, and the second, which names one, was asked for before
    // the first said so. Nothing tells which Discord made last: nothing is brought back.
    for (const threads of [[threadOf()], []]) {
      const state = known({ threads });
      const first = discordStateAsks(state);
      const second = discordStateAsks(state);
      expect(discordStateLearns(state, none, first), String(threads.length)).toBe(true);
      expect(discordStateLearns(state, mine, second), String(threads.length)).toBe(true);
      expect(state.threads.get(THREAD), String(threads.length)).toMatchObject({
        parent: CHANNEL,
        member: false,
        joined: undefined,
      });
      // The event of the membership says it, as it does whatever the answers said.
      discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added);
      expect(state.threads.get(THREAD), String(threads.length)).toMatchObject({
        member: true,
        joined: AT - 5000,
      });
      // And an answer asked for after that is gone by.
      expect(discordStateLearns(state, none, discordStateAsks(state))).toBe(true);
      expect(state.threads.get(THREAD)?.member, String(threads.length)).toBe(false);
    }
    // The other way: the first answer names the member, and the second, asked for before it
    // was taken, names none. The membership stands until an event says it ended.
    const state = known({ threads: [threadOf()] });
    const first = discordStateAsks(state);
    const second = discordStateAsks(state);
    discordStateLearns(state, mine, first);
    discordStateLearns(state, none, second);
    expect(state.threads.get(THREAD)).toMatchObject({ member: true, joined: AT - 5000 });
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(state.threads.get(THREAD)).toMatchObject({ member: false, joined: undefined });
  });
});

describe("a thread let go by word, and what Discord says of the membership", () => {
  const off = [word(CHANNEL, THREAD, true, AT - 60_000)];

  it("follows a thread again whose membership began after the word, with nothing kept", () => {
    const before = known({ threads: [threadOf({ member: { join_timestamp: stamp(90_000) } })] });
    expect(discordHearsOf(off, new Map(), before).followsThread(THREAD)).toBe(false);
    const after = known({ threads: [threadOf({ member: { join_timestamp: stamp(30_000) } })] });
    expect(discordHearsOf(off, new Map(), after).followsThread(THREAD)).toBe(true);
    // What is written there wakes, and what the source kept has no part in it.
    expect(
      heard(after, { channel_id: THREAD }, discordHearsOf(off, new Map(), after)),
    ).toMatchObject({ kind: "thread" });
    expect(
      meant(before, { channel_id: THREAD }, discordHearsOf(off, new Map(), before)),
    ).toBeUndefined();
  });

  it("lets the word stand where Discord says no moment, and where the bot is no member", () => {
    const unsaid = known({ threads: [threadOf({ member: {} })] });
    expect(discordHearsOf(off, new Map(), unsaid).followsThread(THREAD)).toBe(false);
    const none = known({ threads: [threadOf()] });
    expect(discordHearsOf(off, new Map(), none).followsThread(THREAD)).toBe(false);
    // What the source kept of a message after the word outweighs it still.
    const kept = new Map([[followedAs(THREAD), idAt(30_000)]]);
    expect(discordHearsOf(off, kept, unsaid).followsThread(THREAD)).toBe(true);
    // A word after the membership began stands, by either spelling of the thread.
    const joined = known({ threads: [threadOf({ member: { join_timestamp: stamp(30_000) } })] });
    for (const later of [word(CHANNEL, THREAD, true, AT - 1000), word(THREAD, undefined, true)]) {
      expect(discordHearsOf([...off, later], new Map(), joined).followsThread(THREAD)).toBe(false);
    }
  });
});

describe("the threads the source knows, at the most it knows", () => {
  it("knows so many channels and no more, and goes on hearing of those it knows", () => {
    const state = known();
    const channel = (n: number): string => String(710_000_000_000_000_000n + BigInt(n));
    const said = (n: number, over: Record<string, unknown> = {}): void =>
      discordStateTakes(state, "CHANNEL_CREATE", {
        id: channel(n),
        type: 0,
        guild_id: SERVER,
        ...over,
      });
    for (let n = 1; n <= 20_001; n += 1) {
      said(n);
    }
    expect(state.channels.size).toBe(20_000);
    expect(state.channels.has(channel(20_001))).toBe(false);
    said(1, { last_message_id: idAt(1000) });
    expect(state.channels.get(channel(1))?.last).toBe(idAt(1000));
  });

  it("makes room by what it needs least, and never leaves out a thread the bot is a member of", () => {
    const state = known();
    const thread = (n: number): string => String(710_000_000_000_000_000n + BigInt(n));
    const archived = thread(1);
    discordStateTakes(
      state,
      "THREAD_CREATE",
      threadOf({ id: archived, thread_metadata: { archived: true } }),
    );
    discordStateTakes(state, "THREAD_CREATE", threadOf({ id: thread(2), member: {} }));
    for (let n = 3; n <= 20_000; n += 1) {
      discordStateTakes(state, "THREAD_CREATE", threadOf({ id: thread(n) }));
    }
    expect(state.threads.size).toBe(20_000);
    // One more: the archived thread the bot is no member of makes room.
    discordStateTakes(state, "THREAD_CREATE", threadOf({ id: thread(20_001) }));
    expect(state.threads.size).toBe(20_000);
    expect(state.threads.has(archived)).toBe(false);
    expect(state.threads.has(thread(20_001))).toBe(true);
    // Then the thread heard of first that the bot is no member of, never the one it is in.
    discordStateTakes(state, "THREAD_CREATE", threadOf({ id: thread(20_002), member: {} }));
    expect(state.threads.has(thread(2))).toBe(true);
    expect(state.threads.has(thread(3))).toBe(false);
    expect(state.threads.get(thread(20_002))?.member).toBe(true);
    // A thread known already is changed in its place, and costs no other its own.
    discordStateTakes(
      state,
      "THREAD_UPDATE",
      threadOf({ id: thread(4), thread_metadata: { archived: true } }),
    );
    expect(state.threads.size).toBe(20_000);
    expect(state.threads.get(thread(4))?.archived).toBe(true);
    // The bot added to a thread the source did not know is known from there.
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", { id: thread(20_003), guild_id: SERVER });
    expect(state.threads.get(thread(20_003))?.member).toBe(true);
    expect(state.threads.has(thread(4))).toBe(false);
    expect(state.threads.size).toBe(20_000);
  });
});

describe("what a message's flags say", () => {
  it("takes an app's answer that is still to come for no message, and a silent one for a message", () => {
    const state = known();
    const loading = { flags: DISCORD_FLAG.loading, type: 20, mentions: [{ id: BOT }] };
    expect(meant(state, loading)).toBeUndefined();
    expect(meant(state, { ...loading, channel_id: DIRECT, guild_id: undefined })).toBeUndefined();
    // The update that ends it is the message: the same id, with its words and no such flag.
    expect(heard(state, { ...loading, flags: 0 })?.kind).toBe("mention");
    // Sent without a notification, a mention is a mention, and so is everything else.
    const silent = { flags: DISCORD_FLAG.silent };
    expect(heard(state, { ...silent, mentions: [{ id: BOT }] })?.kind).toBe("mention");
    expect(heard(state, { ...silent, channel_id: DIRECT, guild_id: undefined })?.kind).toBe(
      "direct",
    );
    expect(heard(state, { ...silent, mention_everyone: true })?.kind).toBe("everyone");
  });
});

describe("an app's answer the source met while it was still to come", () => {
  it("is remembered over the sessions that follow, the latest two hundred", () => {
    const state = known();
    const id = idAt(1000);
    const heardOf = (n: string, flags: number) =>
      discordStateHeard(state, must(typed({ id: n, type: 20, flags })));
    heardOf(idAt(2000), 0);
    heardOf(id, DISCORD_FLAG.loading);
    // Of that message alone, and whatever a session begun anew empties.
    discordStateBegins(state, BOT);
    expect([...state.awaited]).toEqual([id]);
    for (let n = 1; n < 200; n += 1) {
      heardOf(idAt(1000, n), DISCORD_FLAG.loading);
    }
    expect(state.awaited.has(id)).toBe(true);
    heardOf(idAt(1000, 200), DISCORD_FLAG.loading);
    expect([state.awaited.size, state.awaited.has(id)]).toEqual([200, false]);
  });
});

describe("a call of everyone inside a thread", () => {
  it("wakes a member of the thread, and nobody else", () => {
    const everyone = { channel_id: THREAD, mention_everyone: true };
    const outside = known({ threads: [threadOf()] });
    expect(meant(outside, everyone)).toBeUndefined();
    // By the kind of channel the event says too, where the source knows nothing of the thread.
    expect(meant(known(), { ...everyone, channel_type: 11 })).toBeUndefined();
    const inside = known({ threads: [threadOf({ member: {} })] });
    expect(heard(inside, everyone)?.kind).toBe("everyone");
    // A member still of a thread the account let go: the call is of the members.
    const letGo = discordHearsOf([word(CHANNEL, THREAD, true)], new Map(), inside);
    expect(heard(inside, everyone, letGo)?.kind).toBe("everyone");
    // A call of a role the bot holds wakes there as anywhere.
    expect(heard(outside, { channel_id: THREAD, mention_roles: [ROLE] })?.kind).toBe("role");
    expect(meant(outside, { channel_id: THREAD, mention_roles: [OTHER_ROLE] })).toBeUndefined();
  });

  it("wakes no member by a call written before the bot last joined the thread, where Discord says when that was", () => {
    const everyone = { channel_id: THREAD, mention_everyone: true };
    const state = known({ threads: [threadOf({ member: { join_timestamp: stamp(30_000) } })] });
    // A call of the members the thread had then, and the bot was none of them.
    expect(meant(state, { ...everyone, id: idAt(30_001) })).toBeUndefined();
    expect(heard(state, { ...everyone, id: idAt(30_000) })?.kind).toBe("everyone");
    // Outside a thread a call of everyone asks of no membership, whenever it was written.
    expect(heard(state, { mention_everyone: true, id: idAt(30_001) })?.kind).toBe("everyone");
  });
});

describe("a place the source knows too little of", () => {
  const read = (data: Record<string, unknown>) => {
    const message = discordMessageOf(typed(data));
    if (message === undefined) {
      throw new Error("the message of the test does not read");
    }
    return message;
  };

  it("says where nothing tells a channel from a thread, and no more once it is known", () => {
    const state = known();
    const elsewhere = { channel_id: THREAD, mentions: [{ id: BOT }] };
    const unsure = heard(state, elsewhere);
    expect(unsure?.where).toEqual({
      id: THREAD,
      server: SERVER,
      direct: false,
      thread: false,
      parent: undefined,
      unknown: true,
    });
    expect(unsure !== undefined && discordPlaceUnsure(unsure, state)).toBe(true);
    // A channel the source knows, and a thread the event says the kind of, are no such place.
    expect(heard(state, { mentions: [{ id: BOT }] })?.where.unknown).toBeUndefined();
    const byEvent = heard(state, { ...elsewhere, channel_type: 11 });
    expect(byEvent?.where).toMatchObject({ thread: true, parent: undefined });
    expect(byEvent?.where.unknown).toBeUndefined();
    // A thread whose channel the source cannot say is asked of all the same.
    expect(byEvent !== undefined && discordPlaceUnsure(byEvent, state)).toBe(true);
    // Asked by what the source knows now: one heard before the place was known asks nothing.
    const channel = discordChannelOf({ id: OTHER_CHANNEL, type: 0, guild_id: SERVER });
    const early = heard(state, { channel_id: OTHER_CHANNEL, mentions: [{ id: BOT }] });
    expect(early?.where.unknown).toBe(true);
    expect(
      channel !== undefined && discordStateLearns(state, channel, discordStateAsks(state)),
    ).toBe(true);
    expect(early !== undefined && discordPlaceUnsure(early, state)).toBe(false);
    // Nothing is asked of a server the source does not know, nor of a direct conversation.
    const far = heard(state, { ...elsewhere, guild_id: "800000000000000009" });
    expect(far !== undefined && discordPlaceUnsure(far, state)).toBe(false);
    const direct = heard(state, { channel_id: DIRECT, guild_id: undefined });
    expect(direct !== undefined && discordPlaceUnsure(direct, state)).toBe(false);
  });

  it("takes what Discord answers of the place, and names the thread under its channel from then on", () => {
    const state = known();
    const first = heard(state, { channel_id: THREAD, mentions: [{ id: BOT }] });
    if (first === undefined) {
      throw new Error("the mention of the test does not wake");
    }
    expect(first.key).toBe(`discord:${THREAD}:${idAt()}`);
    const answer = discordChannelOf(threadOf({ member: { join_timestamp: stamp(5000) } }));
    expect(answer !== undefined && discordStateLearns(state, answer, discordStateAsks(state))).toBe(
      true,
    );
    expect(state.threads.get(THREAD)).toMatchObject({
      parent: CHANNEL,
      member: true,
      joined: AT - 5000,
    });
    const now = discordHeardKnown(first, state);
    expect(now.key).toBe(`discord:${CHANNEL}:${THREAD}`);
    expect(now.where).toEqual({
      id: THREAD,
      server: SERVER,
      direct: false,
      thread: true,
      parent: CHANNEL,
    });
    expect(now.kind).toBe("mention");
    expect(discordPlaceUnsure(now, state)).toBe(false);
    // And so is the message as it was first heard: the source knows the thread by now.
    expect(discordPlaceUnsure(first, state)).toBe(false);
    // The next message there is of the thread from the start, under the same key.
    expect(heard(state, { id: idAt(-1000), channel_id: THREAD })?.key).toBe(now.key);
  });

  it("learns a channel as one, and nothing of a server it does not know or a place of another server", () => {
    const state = known();
    const channel = discordChannelOf({ id: OTHER_CHANNEL, type: 0, guild_id: SERVER });
    expect(
      channel !== undefined && discordStateLearns(state, channel, discordStateAsks(state)),
    ).toBe(true);
    const named = heard(state, { channel_id: OTHER_CHANNEL, mentions: [{ id: BOT }] });
    expect(named?.where.unknown).toBeUndefined();
    for (const answered of [
      threadOf({ guild_id: "800000000000000009" }),
      threadOf({ guild_id: undefined }),
      { id: DIRECT, type: 1 },
      { id: "700000000000000010", type: 4, guild_id: SERVER },
    ]) {
      const place = discordChannelOf(answered);
      expect(place !== undefined && discordStateLearns(state, place, discordStateAsks(state))).toBe(
        false,
      );
    }
    expect(state.threads.size).toBe(0);
    // What the source does not know leaves the message as it was heard.
    const first = heard(state, { channel_id: THREAD, mentions: [{ id: BOT }] });
    expect(first !== undefined && discordHeardKnown(first, state)).toBe(first);
  });

  it("holds a message of a thread the source does not know as the bot's for the news of the membership", () => {
    const state = known({ threads: [threadOf()] });
    const written = read({ channel_id: THREAD });
    expect(discordWaitsForThread(written, undefined, state)).toBe(true);
    // A thread the source knows nothing of, by the event's word or by none.
    const other = read({ channel_id: "700000000000000012" });
    expect(discordWaitsForThread(other, 11, state)).toBe(true);
    expect(discordWaitsForThread(other, undefined, state)).toBe(true);
    expect(discordWaitsForThread(other, 0, state)).toBe(false);
    // Not what is written in a channel, in a direct conversation or in a thread of the bot's.
    expect(discordWaitsForThread(read({}), undefined, state)).toBe(false);
    expect(
      discordWaitsForThread(read({ channel_id: DIRECT, guild_id: undefined }), undefined, state),
    ).toBe(false);
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", { id: THREAD, guild_id: SERVER });
    expect(discordWaitsForThread(written, undefined, state)).toBe(false);
    // Nor the bot's own words, an app's answer still to come, or what is no words at all.
    const none = known({ threads: [threadOf()] });
    for (const over of [
      { author: { id: BOT, bot: true } },
      { flags: DISCORD_FLAG.loading },
      { type: 7 },
      { author: undefined },
    ]) {
      expect(discordWaitsForThread(read({ channel_id: THREAD, ...over }), undefined, none)).toBe(
        false,
      );
    }
    expect(discordWaitsForThread(written, undefined, discordState())).toBe(false);
  });

  it("knows a thread by a word of the bot's membership alone as one whose place is still to ask, until Discord says the thread", () => {
    const named = { channel_id: THREAD, channel_type: 11, mentions: [{ id: BOT }] };
    const out = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
    const added = {
      id: THREAD,
      guild_id: SERVER,
      added_members: [{ id: THREAD, user_id: BOT, join_timestamp: stamp(5000) }],
    };
    const says: readonly (readonly [string, (state: DiscordState) => void])[] = [
      ["an event of the thread", (state) => discordStateTakes(state, "THREAD_UPDATE", threadOf())],
      [
        "the threads of its channel",
        (state) =>
          discordStateTakes(state, "THREAD_LIST_SYNC", {
            guild_id: SERVER,
            channel_ids: [CHANNEL],
            threads: [threadOf()],
          }),
      ],
      [
        "an answer",
        (state) => {
          const answer = discordChannelOf(threadOf());
          if (answer !== undefined) {
            discordStateLearns(state, answer, discordStateAsks(state));
          }
        },
      ],
    ];
    for (const [how, say] of says) {
      for (const [event, member] of [
        [out, false],
        [added, true],
      ] as const) {
        const state = known();
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", event);
        expect(state.threads.get(THREAD), how).toMatchObject({
          member,
          parent: undefined,
          bare: true,
        });
        expect(discordThreadPlaced(state, THREAD), how).toBe(false);
        const first = heard(state, named);
        expect(first?.key, how).toBe(`discord:${THREAD}`);
        expect(first !== undefined && discordPlaceUnsure(first, state), how).toBe(true);
        // Another word of the membership says no more of the thread than the first did.
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", member ? out : added);
        expect(discordThreadPlaced(state, THREAD), how).toBe(false);
        discordStateTakes(state, "THREAD_MEMBERS_UPDATE", event);
        // Discord says the thread itself: placed, and under its channel from then on.
        say(state);
        expect(discordThreadPlaced(state, THREAD), how).toBe(true);
        expect(state.threads.get(THREAD)?.bare, how).toBeUndefined();
        expect(state.threads.get(THREAD)?.parent, how).toBe(CHANNEL);
        expect(first !== undefined && discordPlaceUnsure(first, state), how).toBe(false);
        expect(heard(state, { ...named, id: idAt(-1000) })?.key, how).toBe(
          `discord:${CHANNEL}:${THREAD}`,
        );
      }
    }
    // A thread Discord said itself under a channel the source does not know is asked of no
    // more: the answer would say no other.
    const hidden = known();
    discordStateTakes(hidden, "THREAD_UPDATE", threadOf({ parent_id: OTHER_CHANNEL }));
    expect(hidden.threads.get(THREAD)).toMatchObject({ parent: undefined });
    expect(discordThreadPlaced(hidden, THREAD)).toBe(true);
    const there = heard(hidden, named);
    expect(there !== undefined && discordPlaceUnsure(there, hidden)).toBe(false);
    // And one the source knows nothing of is not placed.
    expect(discordThreadPlaced(known(), THREAD)).toBe(false);
  });

  it("lets no word of the bot's membership stand against what Discord says of the place itself", () => {
    const added = (id: string) => ({
      id,
      guild_id: SERVER,
      added_members: [{ id, user_id: BOT, join_timestamp: stamp(5000) }],
    });
    const learn = (state: DiscordState, answered: Record<string, unknown>): boolean => {
      const place = discordChannelOf(answered);
      return place !== undefined && discordStateLearns(state, place, discordStateAsks(state));
    };
    // An id the source knows as a channel names no thread, whichever event says the bot a
    // member of one or taken out of it: no record is made, and a message there is the
    // channel's, in which a plain one wakes nobody.
    const state = known();
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(CHANNEL));
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", { id: CHANNEL, guild_id: SERVER });
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", {
      id: CHANNEL,
      guild_id: SERVER,
      removed_member_ids: [BOT],
    });
    expect(state.threads.size).toBe(0);
    expect(meant(state)).toBeUndefined();
    expect(heard(state, { mentions: [{ id: BOT }] })?.key).toBe(`discord:${CHANNEL}:${idAt()}`);

    // Known as a thread by such a word, and then said a channel: in an event of the channel,
    // or in an answer. The record ends, and the place is the channel.
    const says: readonly (readonly [string, (state: DiscordState) => void])[] = [
      [
        "an event of the channel",
        (to) => discordStateTakes(to, "CHANNEL_UPDATE", { id: THREAD, type: 0, guild_id: SERVER }),
      ],
      ["an answer", (to) => void learn(to, { id: THREAD, type: 0, guild_id: SERVER })],
    ];
    for (const [how, say] of says) {
      const one = known();
      discordStateTakes(one, "THREAD_MEMBERS_UPDATE", added(THREAD));
      expect(one.threads.get(THREAD)?.bare, how).toBe(true);
      expect(meant(one, { channel_id: THREAD })?.what, how).toBe("wakes");
      say(one);
      expect(one.threads.has(THREAD), how).toBe(false);
      expect(one.channels.get(THREAD)?.server, how).toBe(SERVER);
      expect(meant(one, { channel_id: THREAD }), how).toBeUndefined();
      // And no later word makes a thread of it.
      discordStateTakes(one, "THREAD_MEMBERS_UPDATE", added(THREAD));
      expect(one.threads.has(THREAD), how).toBe(false);
    }

    // Said in an event as a channel the source takes nothing of, a category, a channel of a
    // server it does not know or one that names no server: the record ends all the same. A
    // thread Discord said itself stands, whatever such an event says under its id.
    for (const channel of [
      { id: THREAD, type: 4, guild_id: SERVER },
      { id: THREAD, type: 0, guild_id: "800000000000000009" },
      { id: THREAD, type: 0 },
    ]) {
      const how = JSON.stringify(channel);
      const one = known();
      discordStateTakes(one, "THREAD_MEMBERS_UPDATE", added(THREAD));
      discordStateTakes(one, "CHANNEL_UPDATE", channel);
      expect(one.threads.has(THREAD), how).toBe(false);
      expect(one.channels.has(THREAD), how).toBe(false);
      discordStateTakes(one, "THREAD_UPDATE", threadOf());
      discordStateTakes(one, "CHANNEL_UPDATE", channel);
      expect(one.threads.get(THREAD), how).toMatchObject({ server: SERVER, parent: CHANNEL });
    }

    // Answered as a place of a kind the source keeps none of, as a thread of a server it does
    // not know, or as one of none: nothing is taken, and the record ends all the same.
    for (const answered of [
      { id: THREAD, type: 4, guild_id: SERVER },
      threadOf({ guild_id: "800000000000000009", member: {} }),
      threadOf({ guild_id: undefined, member: {} }),
    ]) {
      const one = known();
      discordStateTakes(one, "THREAD_MEMBERS_UPDATE", added(THREAD));
      expect(learn(one, answered), JSON.stringify(answered)).toBe(false);
      expect(one.threads.size, JSON.stringify(answered)).toBe(0);
      expect(one.channels.has(THREAD), JSON.stringify(answered)).toBe(false);
    }

    // Answered as a thread of another server the source knows, it is that server's thread,
    // by the answer alone: nothing of the word is carried over.
    const OTHER_SERVER = "800000000000000002";
    const two = known();
    discordStateTakes(
      two,
      "GUILD_CREATE",
      serverOf({
        id: OTHER_SERVER,
        channels: [{ id: OTHER_CHANNEL, type: 0, last_message_id: null }],
      }),
    );
    discordStateTakes(two, "THREAD_MEMBERS_UPDATE", added(THREAD));
    expect(learn(two, threadOf({ guild_id: OTHER_SERVER, parent_id: OTHER_CHANNEL }))).toBe(true);
    expect(two.threads.get(THREAD)).toMatchObject({
      server: OTHER_SERVER,
      parent: OTHER_CHANNEL,
      member: false,
    });
    expect(two.threads.get(THREAD)?.bare).toBeUndefined();
  });
});

describe("a thread the account follows from a message on, before the bot joined it", () => {
  const named = { content: `<@${BOT}> a question`, mentions: [{ id: BOT }] };
  /** A message of the thread, met: what it means, and what it has the account follow, is taken. */
  const met = (
    state: DiscordState,
    before: number,
    over: Record<string, unknown> = {},
    hears: DiscordHears = NOTHING_SAID,
  ) => {
    const message = discordMessageOf(typed({ id: idAt(before), channel_id: THREAD, ...over }));
    if (message === undefined) {
      throw new Error("the message of the test does not read");
    }
    const one = discordMeantOf(message, undefined, state, hears);
    if (one !== undefined) {
      discordStateFollows(state, one, message, hears);
    }
    return one?.what === "wakes" ? one.heard.kind : one?.what;
  };
  const own = { author: { id: BOT, bot: true } };
  const everyone = { content: "@everyone", mention_everyone: true };
  const gone = { id: THREAD, guild_id: SERVER, removed_member_ids: [BOT] };
  const added = (before: number) => ({
    id: THREAD,
    guild_id: SERVER,
    added_members: [
      { user_id: BOT, join_timestamp: new Date(AT - before).toISOString().replace("Z", "+00:00") },
    ],
  });

  it("is the account's from the first message that names it there or that it wrote, a call of everyone there with it, whenever the bot joins", () => {
    for (const first of [named, own]) {
      const state = known({ threads: [threadOf()] });
      expect(met(state, 9000)).toBeUndefined();
      met(state, 8000, first);
      expect(met(state, 7000)).toBe("thread");
      expect(met(state, 6000, everyone)).toBe("everyone");
      // A later message that names it moves the beginning nowhere, and one from before it to itself.
      met(state, 5000, named);
      expect(state.begun.get(THREAD)?.at).toBe(AT - 8000);
      expect(met(state, 9000)).toBeUndefined();
      expect(met(state, 9000, everyone)).toBeUndefined();
      met(state, 8500, named);
      expect(met(state, 8200)).toBe("thread");
      // The bot joins after all of it: what stood stands.
      discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(1000));
      expect(met(state, 7000)).toBe("thread");
      expect(met(state, 9000)).toBeUndefined();
    }
  });

  it("is begun by no call and no plain message, in no channel, and by nothing written while the bot was a member", () => {
    const state = known({ threads: [threadOf()] });
    met(state, 9000, { content: "<@&1>", mention_roles: [ROLE] });
    met(state, 8000, everyone);
    met(state, 7000);
    met(state, 6000, { ...named, channel_id: CHANNEL });
    expect(state.begun.size).toBe(0);
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(5000));
    met(state, 4000, named);
    expect(state.begun.size).toBe(0);
    // One from before the bot was added begins it all the same.
    met(state, 6000, named);
    expect(met(state, 5500)).toBe("thread");
  });

  it("goes by the account's word that lets the thread go: by nothing before it, and by the first after it", () => {
    const state = known({ threads: [threadOf()] });
    met(state, 9000, named);
    const kept = new Map([[followedAs(THREAD), idAt(9000)]]);
    const off = () => discordHearsOf([word(CHANNEL, THREAD, true, AT - 7000)], kept, state);
    expect(met(state, 8000, {}, off())).toBeUndefined();
    expect(met(state, 6500, everyone, off())).toBeUndefined();
    kept.set(followedAs(THREAD), idAt(6000));
    met(state, 6000, named, off());
    expect(met(state, 6500, {}, off())).toBeUndefined();
    expect(met(state, 5000, {}, off())).toBe("thread");
    met(state, 7000, named, off());
    expect(state.begun.get(THREAD)?.at).toBe(AT - 6000);
  });

  it("begins by the account's word, and not by a membership from before the last that let the thread go, said again as somebody brings the thread back", () => {
    const state = known({ threads: [threadOf()] });
    discordStateLetGo(state, THREAD, AT - 7000);
    discordStateTakes(state, "THREAD_MEMBER_UPDATE", {
      id: THREAD,
      guild_id: SERVER,
      user_id: BOT,
      join_timestamp: new Date(AT - 3_600_000).toISOString(),
    });
    const on = discordHearsOf([word(CHANNEL, THREAD, false, AT - 5000)], new Map(), state);
    discordStateBegan(state, THREAD, AT - 5000, on);
    expect(met(state, 6000, {}, on)).toBeUndefined();
    expect(met(state, 4000, {}, on)).toBe("thread");
  });

  it("is the account's since the word that let it go and a message after that, where a runner started again knows no beginning", () => {
    const member = { join_timestamp: stamp(3_600_000) };
    const state = known({ threads: [threadOf({ member })] });
    const kept = new Map([[followedAs(THREAD), idAt(3000)]]);
    const off = discordHearsOf([word(CHANNEL, THREAD, true, AT - 5000)], kept, state);
    expect(met(state, 6000, {}, off)).toBeUndefined();
    expect(met(state, 4000, {}, off)).toBe("thread");
  });

  it("ends as the source hears that the bot was taken out, or before what the session brings after that", () => {
    const state = discordState(() => AT);
    discordStateBegins(state, BOT);
    discordStateTakes(state, "GUILD_CREATE", serverOf({ threads: [threadOf()] }));
    met(state, 9000, own);
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(8000));
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", gone);
    // An earlier word that let the thread go and an answer that names no member move no end.
    discordStateLetGo(state, THREAD, AT - 5000);
    const answer = discordChannelOf(threadOf());
    if (answer !== undefined) {
      discordStateLearns(state, answer, discordStateAsks(state));
    }
    expect(discordEndedSince(state, THREAD, AT)).toBe(true);
    met(state, 200, own);
    expect(met(state, 100)).toBeUndefined();
    // Discord sends in the order of what happened: the message was written after the bot was out.
    discordStateBrings(state, { channel: THREAD, at: AT - 200 });
    met(state, 200, own);
    expect(met(state, 100)).toBe("thread");
  });

  it("begins again with a membership Discord says no moment of", () => {
    const state = known({ threads: [threadOf()] });
    met(state, 9000, named);
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(8000));
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", gone);
    expect(met(state, 7000)).toBeUndefined();
    const again = { id: THREAD, guild_id: SERVER, added_members: [{ user_id: BOT }] };
    discordStateTakes(state, "THREAD_MEMBERS_UPDATE", again);
    expect(met(state, 6000)).toBe("thread");
  });

  it("ends with a membership the source knew by its own join alone, or not at all", () => {
    const mine = (of: DiscordState) => discordFollowedAt(of, THREAD, AT - 7000, NOTHING_SAID);
    const answer = discordChannelOf(threadOf());
    const says = [
      (state: DiscordState) => discordStateTakes(state, "THREAD_MEMBERS_UPDATE", gone),
      (state: DiscordState) =>
        answer !== undefined && discordStateLearns(state, answer, discordStateAsks(state)),
    ];
    for (const does of says) {
      const state = known();
      discordStateBegan(state, THREAD, AT - 9000, NOTHING_SAID);
      discordStateJoined(state, THREAD, AT - 8000, AT - 9000);
      expect(mine(state)).toBe(true);
      does(state);
      expect(mine(state)).toBe(false);
    }
    // A thread made or changed says nothing of the membership: the bot may have been a member.
    const unsaid = known();
    discordStateTakes(unsaid, "THREAD_CREATE", threadOf());
    met(unsaid, 9000, own);
    expect(mine(unsaid)).toBe(true);
    discordStateTakes(unsaid, "THREAD_MEMBERS_UPDATE", gone);
    expect(mine(unsaid)).toBe(false);
  });

  it("is begun in a place nothing says the kind of, until it is said to be a channel, and in none of a server the source does not know", () => {
    const state = known();
    met(state, 9000, { ...named, guild_id: "800000000000000009" });
    expect(state.begun.size).toBe(0);
    met(state, 9000, named);
    expect(state.begun.has(THREAD)).toBe(true);
    discordStateTakes(state, "CHANNEL_CREATE", { id: THREAD, type: 0, guild_id: SERVER });
    expect(state.begun.size).toBe(0);
  });

  it("ends with the membership wherever Discord says it ended, and stands where the bot has yet to join", () => {
    const joined = () => {
      const state = known({ threads: [threadOf()] });
      met(state, 9000, named);
      discordStateTakes(state, "THREAD_MEMBERS_UPDATE", added(8000));
      return state;
    };
    const answer = discordChannelOf(threadOf());
    const list = { guild_id: SERVER, threads: [threadOf()], members: [] };
    const ends: [string, (state: DiscordState) => void, boolean][] = [
      ["taken out", (state) => discordStateTakes(state, "THREAD_MEMBERS_UPDATE", gone), true],
      ["a list", (state) => discordStateTakes(state, "THREAD_LIST_SYNC", list), true],
      [
        "an answer",
        (state) =>
          answer !== undefined && discordStateLearns(state, answer, discordStateAsks(state)),
        true,
      ],
      ["a server", (state) => discordStateTakes(state, "GUILD_CREATE", serverOf()), true],
      ["left", (state) => discordStateLeft(state, THREAD, AT - 5000), true],
      ["left by a word before it", (state) => discordStateLeft(state, THREAD, AT - 9500), false],
      ["deleted", (state) => discordStateTakes(state, "THREAD_DELETE", threadOf()), true],
      ["a session", (state) => discordStateBegins(state, BOT), true],
    ];
    for (const [how, does, over] of ends) {
      const mine = (of: DiscordState) => discordFollowedAt(of, THREAD, AT - 7000, NOTHING_SAID);
      const state = joined();
      does(state);
      expect(mine(state), how).toBe(!over);
      // Of a thread the bot has yet to join, what says that it is no member says nothing new.
      const owed = known({ threads: [threadOf()] });
      met(owed, 9000, named);
      does(owed);
      expect(mine(owed), `${how}, and owed`).toBe(!(how === "left" || how === "deleted"));
    }
    // Another bot's messages are none of this one's.
    const other = known({ threads: [threadOf()] });
    met(other, 9000, named);
    discordStateBegins(other, NOVA);
    expect(other.begun.size).toBe(0);
  });

  it("ends where Discord refuses the join for good, and stands where it does for now or the thread is archived", () => {
    for (const [why, stands] of [
      ["missing_access", false],
      ["thread_archived", true],
      ["unavailable", true],
      ["ratelimited", true],
    ] as const) {
      const state = known({ threads: [threadOf()] });
      met(state, 9000, named);
      discordStateRefused(state, THREAD, {
        ok: false,
        why,
        refused: !stands || why === "thread_archived",
      });
      expect(state.begun.has(THREAD), why).toBe(stands);
    }
  });

  it("remembers the latest thousand of them", () => {
    const state = known({ threads: [threadOf()] });
    for (let n = 0; n <= 1000; n += 1) {
      const channel_id = String(710_000_000_000_000_000n + BigInt(n));
      const message = discordMessageOf(typed({ id: idAt(9000), channel_id, ...named }));
      const one =
        message === undefined ? undefined : discordMeantOf(message, 11, state, NOTHING_SAID);
      if (message !== undefined && one !== undefined) {
        discordStateFollows(state, one, message, NOTHING_SAID);
      }
    }
    expect(state.begun.size).toBe(1000);
    expect(state.begun.has("710000000000000000")).toBe(false);
  });
});
