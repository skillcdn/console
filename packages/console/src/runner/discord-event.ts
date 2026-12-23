import * as z from "zod/mini";
import { followedAs } from "./discord-kept.js";
import type { DiscordMessage } from "./discord-message.js";
import {
  DISCORD_CHANNEL,
  discordChannelOf,
  isDiscordThread,
  isSnowflake,
  momentOfSnowflake,
  snowflakeBefore,
  snowflakeOf,
} from "./discord-rest.js";
import type { WakeListen } from "./types.js";

// What an event of Discord's gateway means to the `discord` wake source (ADR-0322): what the
// source knows of the servers its bot is in, which no message says and the events before it
// do, and by that which message wakes the agent, which is noted to be gathered, and which is
// nobody's. An event is data: read by schema, its ids held to the shape Discord gives one, so
// many of a list and no more, and one that does not read is passed over and costs nothing
// else. Written from Discord's documentation of its gateway's events and of its threads, and
// tested against invented events.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** How many servers the source knows the places of: the first it is told of. */
const MAX_SERVERS = 100;
/** How many channels, and how many threads, of one server are read at once: what Discord lets a server hold of each. */
const MAX_CHANNELS = 500;
const MAX_THREADS = 1000;
/** How many places of each kind the source knows in all: one past that is known as nothing. */
const MAX_PLACES = 20_000;
/** How many members of a server are read for the bot's own, and how many roles of it: what Discord lets a server hold. */
const MAX_MEMBERS_READ = 1000;
const MAX_ROLES = 250;
/** How many accounts an event names as added to a thread or taken out of it are read. */
const MAX_THREAD_MEMBERS = 100;
/** Discord's number for the kind of message that answers another. */
const REPLY = 19;

const id = z.string().check(z.regex(/^[0-9]{17,20}$/));

const serverSchema = z.object({
  id,
  unavailable: z.optional(z.unknown()),
  channels: z.optional(z.unknown()),
  threads: z.optional(z.unknown()),
  members: z.optional(z.unknown()),
});
const syncSchema = z.object({
  guild_id: id,
  channel_ids: z.optional(z.unknown()),
  threads: z.optional(z.unknown()),
  members: z.optional(z.unknown()),
});
const threadMemberSchema = z.object({ id, guild_id: z.optional(z.unknown()) });
const threadMembersSchema = z.object({
  id,
  guild_id: z.optional(z.unknown()),
  added_members: z.optional(z.unknown()),
  removed_member_ids: z.optional(z.unknown()),
});
const memberSchema = z.object({
  guild_id: id,
  user: z.object({ id }),
  roles: z.optional(z.unknown()),
});
const roleGoneSchema = z.object({ guild_id: id, role_id: id });

/** A channel or a thread of a server, of what the source goes by: ids and kinds, never a name. */
export interface DiscordPlace {
  readonly server: string;
  /** Discord's number for its kind (`DISCORD_CHANNEL`). */
  readonly type: number;
  /** For a thread, the channel it is under, where that is a channel the source knows of the same server. */
  readonly parent: string | undefined;
  /** The id of the last message written there, as far as the source was told: what a read after a gap goes by. */
  last: string | undefined;
  /** For a thread: whether the bot is a member of it, which is how one is followed, and whether it is archived. */
  member: boolean;
  archived: boolean;
}

/**
 * What the source knows of where its bot is, from the events of one session and held in memory
 * for as long as that session is gone on with: Discord says it again whenever a session begins.
 */
export interface DiscordState {
  /** The bot's own account; nothing before a session said who it is. */
  me: string | undefined;
  /** The servers the bot is in, each with the roles the bot holds there. */
  readonly servers: Map<string, Set<string>>;
  /** The channels of those servers that hold messages, and their threads that are not archived or that the source heard of since. */
  readonly channels: Map<string, DiscordPlace>;
  readonly threads: Map<string, DiscordPlace>;
}

export const discordState = (): DiscordState => ({
  me: undefined,
  servers: new Map(),
  channels: new Map(),
  threads: new Map(),
});

/** A session began anew, as this account: nothing known before it stands, and Discord says every server again. */
export function discordStateBegins(state: DiscordState, me: string): void {
  state.me = me;
  state.servers.clear();
  state.channels.clear();
  state.threads.clear();
}

/** The ids of a list that read as ids, so many at the most. */
const idsOf = (values: unknown, most: number): string[] =>
  listOf(values)
    .slice(0, most)
    .flatMap((value) => (isSnowflake(value) ? [value] : []));

const put = (places: Map<string, DiscordPlace>, place: string, one: DiscordPlace): void => {
  if (places.size < MAX_PLACES || places.has(place)) {
    places.set(place, one);
  }
};

function forget(places: Map<string, DiscordPlace>, gone: (one: DiscordPlace) => boolean): void {
  for (const [place, one] of places) {
    if (gone(one)) {
      places.delete(place);
    }
  }
}

/** A channel that holds messages, as an event carries one, of a server the source knows. */
function takeChannel(state: DiscordState, value: unknown, of?: string): void {
  const channel = discordChannelOf(value);
  const server = of ?? channel?.server;
  if (
    channel === undefined ||
    server === undefined ||
    !state.servers.has(server) ||
    isDiscordThread(channel.type) ||
    channel.type === DISCORD_CHANNEL.category ||
    channel.type === DISCORD_CHANNEL.direct ||
    channel.type === DISCORD_CHANNEL.group
  ) {
    return;
  }
  const was = state.channels.get(channel.id);
  put(state.channels, channel.id, {
    server,
    type: channel.type,
    parent: undefined,
    last: channel.last ?? was?.last,
    member: false,
    archived: false,
  });
}

/**
 * A thread, as an event carries one. Its channel is named only where it is a channel the
 * source knows of the same server: a thread is never said to be under a channel on its word
 * alone. The bot is a member where the event says so, or where it was one already.
 */
function takeThread(state: DiscordState, value: unknown, of?: string): void {
  const thread = discordChannelOf(value);
  const server = of ?? thread?.server;
  if (
    thread === undefined ||
    server === undefined ||
    !state.servers.has(server) ||
    !isDiscordThread(thread.type)
  ) {
    return;
  }
  const was = state.threads.get(thread.id);
  const parent =
    thread.parent !== undefined && state.channels.get(thread.parent)?.server === server
      ? thread.parent
      : undefined;
  put(state.threads, thread.id, {
    server,
    type: thread.type,
    parent: parent ?? (was?.server === server ? was.parent : undefined),
    last: thread.last ?? was?.last,
    member: thread.member || (was?.server === server && was.member),
    archived: thread.archived,
  });
}

/** Whether the bot is a member of a thread, as an event says of it: a thread the source knew nothing of is known from here, under no channel. */
function member(state: DiscordState, thread: string, server: unknown, is: boolean): void {
  const was = state.threads.get(thread);
  if (was !== undefined) {
    was.member = is;
    return;
  }
  const of = snowflakeOf(server);
  if (is && of !== undefined && state.servers.has(of)) {
    put(state.threads, thread, {
      server: of,
      type: DISCORD_CHANNEL.publicThread,
      parent: undefined,
      last: undefined,
      member: true,
      archived: false,
    });
  }
}

/**
 * Takes an event of the gateway that says where the bot is: a server with its channels, its
 * threads and the bot's own roles there (`GUILD_CREATE`, which Discord sends for each server
 * as a session begins, and when the bot joins one), a server gone or unavailable, a channel
 * or a thread made, changed or deleted, the threads of channels the bot came to see
 * (`THREAD_LIST_SYNC`), the bot added to a thread or taken out of one, and its roles changed.
 * Any other event, and one that does not read, changes nothing.
 */
export function discordStateTakes(state: DiscordState, name: string, data: unknown): void {
  const me = state.me;
  if (me === undefined) {
    return;
  }
  if (name === "GUILD_CREATE" || name === "GUILD_DELETE") {
    const parsed = serverSchema.safeParse(data);
    if (!parsed.success) {
      return;
    }
    const server = parsed.data.id;
    forget(state.channels, (one) => one.server === server);
    forget(state.threads, (one) => one.server === server);
    state.servers.delete(server);
    if (
      name === "GUILD_DELETE" ||
      parsed.data.unavailable === true ||
      state.servers.size >= MAX_SERVERS
    ) {
      return;
    }
    // Without the intent that shows a server's members, the bot's own is the one Discord sends.
    const own = listOf(parsed.data.members)
      .slice(0, MAX_MEMBERS_READ)
      .find((one) => isObject(one) && isObject(one.user) && one.user.id === me);
    state.servers.set(server, new Set(isObject(own) ? idsOf(own.roles, MAX_ROLES) : []));
    for (const channel of listOf(parsed.data.channels).slice(0, MAX_CHANNELS)) {
      takeChannel(state, channel, server);
    }
    for (const thread of listOf(parsed.data.threads).slice(0, MAX_THREADS)) {
      takeThread(state, thread, server);
    }
    return;
  }
  if (name === "CHANNEL_CREATE" || name === "CHANNEL_UPDATE") {
    takeChannel(state, data);
    return;
  }
  if (name === "CHANNEL_DELETE" || name === "THREAD_DELETE") {
    const gone = discordChannelOf(data);
    if (gone !== undefined) {
      state.channels.delete(gone.id);
      state.threads.delete(gone.id);
      forget(state.threads, (one) => one.parent === gone.id);
    }
    return;
  }
  if (name === "THREAD_CREATE" || name === "THREAD_UPDATE") {
    takeThread(state, data);
    return;
  }
  if (name === "THREAD_LIST_SYNC") {
    const parsed = syncSchema.safeParse(data);
    // One that carries no list of threads says nothing of them, and clears none.
    if (
      !parsed.success ||
      !state.servers.has(parsed.data.guild_id) ||
      !Array.isArray(parsed.data.threads)
    ) {
      return;
    }
    const server = parsed.data.guild_id;
    // The threads of the channels named are these and no others: of the whole server where none is named.
    const under =
      parsed.data.channel_ids === undefined
        ? undefined
        : new Set(idsOf(parsed.data.channel_ids, MAX_CHANNELS));
    forget(
      state.threads,
      (one) =>
        one.server === server &&
        (under === undefined || (one.parent !== undefined && under.has(one.parent))),
    );
    for (const thread of listOf(parsed.data.threads).slice(0, MAX_THREADS)) {
      takeThread(state, thread, server);
    }
    // The members named are the bot's own, of the threads it was added to.
    for (const one of listOf(parsed.data.members).slice(0, MAX_THREADS)) {
      const thread = isObject(one) ? snowflakeOf(one.id) : undefined;
      const known = thread === undefined ? undefined : state.threads.get(thread);
      if (known !== undefined && known.server === server) {
        known.member = true;
      }
    }
    return;
  }
  if (name === "THREAD_MEMBER_UPDATE") {
    // Sent of the bot's own membership alone: it is a member of the thread.
    const parsed = threadMemberSchema.safeParse(data);
    if (parsed.success) {
      member(state, parsed.data.id, parsed.data.guild_id, true);
    }
    return;
  }
  if (name === "THREAD_MEMBERS_UPDATE") {
    const parsed = threadMembersSchema.safeParse(data);
    if (!parsed.success) {
      return;
    }
    if (idsOf(parsed.data.removed_member_ids, MAX_THREAD_MEMBERS).includes(me)) {
      member(state, parsed.data.id, parsed.data.guild_id, false);
    }
    const added = listOf(parsed.data.added_members)
      .slice(0, MAX_THREAD_MEMBERS)
      .some((one) => isObject(one) && one.user_id === me);
    if (added) {
      member(state, parsed.data.id, parsed.data.guild_id, true);
    }
    return;
  }
  if (name === "GUILD_MEMBER_UPDATE") {
    // Sent of the bot's own member whatever the intents: a role given or taken is heard.
    const parsed = memberSchema.safeParse(data);
    if (parsed.success && parsed.data.user.id === me && state.servers.has(parsed.data.guild_id)) {
      state.servers.set(parsed.data.guild_id, new Set(idsOf(parsed.data.roles, MAX_ROLES)));
    }
    return;
  }
  if (name === "GUILD_ROLE_DELETE") {
    const parsed = roleGoneSchema.safeParse(data);
    if (parsed.success) {
      state.servers.get(parsed.data.guild_id)?.delete(parsed.data.role_id);
    }
  }
}

/** A message was written in a place the source knows: its id is the last there, which no other event says. */
export function discordStateHeard(state: DiscordState, message: DiscordMessage): void {
  const place = state.threads.get(message.channel) ?? state.channels.get(message.channel);
  if (
    place !== undefined &&
    (place.last === undefined || snowflakeBefore(place.last, message.id))
  ) {
    place.last = message.id;
  }
}

/** The kind of channel an event says its message was written in, where it says one. */
export const discordChannelTypeOf = (data: unknown): number | undefined =>
  isObject(data) && typeof data.channel_type === "number" && Number.isSafeInteger(data.channel_type)
    ? data.channel_type
    : undefined;

/**
 * What the account's own word says of where it listens at Discord (ADR-0190, ADR-0322,
 * ADR-0323), and what the source keeps of what it follows by itself.
 *
 * - **A thread** is followed by the bot being a member of it, which Discord keeps. A thread the
 *   account let go by its word is followed no more by anything before that word, and again
 *   once the account writes there or is named there after it.
 * - **A channel** is followed where the account says so, or where it wrote there or was named
 *   there, which the source keeps; one it let go by its word stays so until it says otherwise.
 */
export interface DiscordHears {
  /** The account's last word of a thread, where it said one. */
  threadWord(thread: string): WakeListen | undefined;
  /** Whether a thread the bot is a member of is followed still. */
  followsThread(thread: string): boolean;
  /** Whether the account follows a channel, and whether it let one go by its word. */
  follows(channel: string): boolean;
  leftOut(channel: string): boolean;
}

export function discordHearsOf(
  listens: readonly WakeListen[],
  kept: ReadonlyMap<string, string>,
): DiscordHears {
  const last = (of: (one: WakeListen) => boolean): WakeListen | undefined => {
    let word: WakeListen | undefined;
    for (const one of listens) {
      if (of(one) && (word === undefined || one.at >= word.at)) {
        word = one;
      }
    }
    return word;
  };
  // A thread is a channel of its own, and is named by its own id or under its channel's.
  const threadWord = (thread: string): WakeListen | undefined =>
    last(
      (one) => one.thread === thread || (one.thread === undefined && one.conversation === thread),
    );
  const channelWord = (channel: string): WakeListen | undefined =>
    last((one) => one.thread === undefined && one.conversation === channel);
  return {
    threadWord,
    followsThread: (thread) => {
      const word = threadWord(thread);
      if (word === undefined || !word.off) {
        return true;
      }
      const since = kept.get(followedAs(thread));
      return isSnowflake(since) && momentOfSnowflake(since) > word.at;
    },
    follows: (channel) => {
      const word = channelWord(channel);
      return word === undefined ? isSnowflake(kept.get(followedAs(channel))) : !word.off;
    },
    leftOut: (channel) => channelWord(channel)?.off === true,
  };
}

/** Where a message was written, as the source knows it. */
export interface DiscordWhere {
  /** The channel, the direct conversation or the thread it was written in: what a read of it is asked by. */
  readonly id: string;
  /** The server it is of; nothing for a direct conversation. */
  readonly server: string | undefined;
  readonly direct: boolean;
  readonly thread: boolean;
  /** For a thread, the channel it is under, where the source was told. */
  readonly parent: string | undefined;
}

/** The place a message was written in, as the account's commands name it: a thread under its channel where that is known, and by its own id otherwise. */
export const discordPlaceNamed = (where: DiscordWhere): string =>
  where.thread && where.parent !== undefined
    ? `discord:${where.parent}:${where.id}`
    : `discord:${where.id}`;

/** A message that wakes the agent, and what its wake goes by. */
export interface DiscordHeard {
  /** Why it wakes, the first of these that holds. */
  readonly kind: "direct" | "mention" | "reply" | "everyone" | "role" | "thread";
  readonly message: DiscordMessage;
  readonly where: DiscordWhere;
  /** The bot's own account. */
  readonly me: string;
  /** The wake's key: the direct conversation, the thread, or the message of a channel outside any thread. */
  readonly key: string;
  /** The accounts it names where it does not name the agent, in a thread the account follows. */
  readonly others: readonly string[];
  /** Whether its wake waits (ADR-0214): said to others by name in a thread the account follows. */
  readonly waits: boolean;
  /** What the account follows from this message on, where it followed it by nothing before: the channel it was named in, or the thread. */
  readonly begins: "channel" | "thread" | undefined;
  /** Whether the bot is to join the thread, being no member of it yet. */
  readonly joins: boolean;
}

/** A message that wakes nobody, written in a channel the account follows: noted to be handed over gathered (ADR-0216). */
export interface DiscordNoted {
  readonly channel: string;
  readonly server: string;
  readonly message: string;
}

/** What a message means to the agent. */
export type DiscordMeant =
  | { readonly what: "own"; readonly where: DiscordWhere }
  | { readonly what: "wakes"; readonly heard: DiscordHeard }
  | { readonly what: "noted"; readonly noted: DiscordNoted };

/**
 * Where a message was written: by the server its event names, the kind of channel the event
 * says, and what the source knows of its threads. Nothing for a message of no server that the
 * event says is no direct conversation's. What the source knows of a thread counts only where
 * it knows it as one of the same server.
 */
function whereOf(
  message: DiscordMessage,
  channelType: number | undefined,
  state: DiscordState,
): DiscordWhere | undefined {
  const server = message.server;
  if (server === undefined) {
    const known = state.threads.has(message.channel) || state.channels.has(message.channel);
    return known ||
      (channelType !== undefined &&
        channelType !== DISCORD_CHANNEL.direct &&
        channelType !== DISCORD_CHANNEL.group)
      ? undefined
      : { id: message.channel, server: undefined, direct: true, thread: false, parent: undefined };
  }
  const known = state.threads.get(message.channel);
  const thread = known?.server === server ? known : undefined;
  return {
    id: message.channel,
    server,
    direct: false,
    thread: thread !== undefined || (channelType !== undefined && isDiscordThread(channelType)),
    parent: thread?.parent,
  };
}

/**
 * What a message means to the agent, or nothing: what Discord notifies a member of wakes it
 * (ADR-0191, ADR-0322), whoever wrote it but the bot itself, a person, another agent's bot or
 * an app.
 *
 * - In a direct conversation, everything.
 * - A message that names the bot, a reply to a message of its own, with or without the call
 *   Discord adds to a reply, a call of everyone (`@everyone`, `@here`) and a call of a role the
 *   bot holds in that server, wherever the bot reads it.
 * - Every message of a thread the bot is a member of and the account has not let go
 *   (`DiscordHears`). One that names other accounts and not the bot is theirs first: its wake
 *   waits (ADR-0214).
 *
 * No channel is heard whole: what else is written in a channel the account follows wakes
 * nobody and is noted, and anything else is nobody's. Only someone's words count: an edit, a
 * deletion, a reaction, a pin, a join and every other kind of message are none, and a message
 * that names no writer cannot be told from the bot's own. The bot's own words wake nobody, and
 * are said as its own (`own`).
 *
 * Named in a channel, or answered there, the account follows the channel from that message on,
 * unless it let it go by its word; named in a thread, or answered there, it follows the
 * thread, which the bot joins where it is no member, unless the message is from before the
 * word that let the thread go.
 */
export function discordMeantOf(
  message: DiscordMessage,
  channelType: number | undefined,
  state: DiscordState,
  hears: DiscordHears,
): DiscordMeant | undefined {
  const me = state.me;
  const author = message.author;
  if (me === undefined || author === undefined || !message.words) {
    return undefined;
  }
  const where = whereOf(message, channelType, state);
  if (where === undefined) {
    return undefined;
  }
  if (author.id === me && !author.webhook) {
    return { what: "own", where };
  }
  const heard = (
    kind: DiscordHeard["kind"],
    over: Partial<Pick<DiscordHeard, "others" | "begins" | "joins">> = {},
  ): DiscordMeant => {
    const others = over.others ?? [];
    return {
      what: "wakes",
      heard: {
        kind,
        message,
        where,
        me,
        key:
          where.direct || where.thread
            ? discordPlaceNamed(where)
            : `discord:${where.id}:${message.id}`,
        others,
        waits: others.length > 0,
        begins: over.begins,
        joins: over.joins ?? false,
      },
    };
  };
  if (where.direct || where.server === undefined) {
    return heard("direct");
  }
  const answered = message.referenced?.author;
  const named = message.mentions.includes(me)
    ? "mention"
    : message.type === REPLY && answered?.id === me && !answered.webhook
      ? "reply"
      : undefined;
  const isMember =
    where.thread &&
    state.threads.get(where.id)?.server === where.server &&
    state.threads.get(where.id)?.member === true;
  const followed = isMember && hears.followsThread(where.id);
  if (named !== undefined) {
    if (!where.thread) {
      return heard(named, {
        begins: hears.follows(where.id) || hears.leftOut(where.id) ? undefined : "channel",
      });
    }
    // A thread let go by word is followed again by what names the account after that word alone.
    const word = hears.threadWord(where.id);
    const again = !followed && !(word?.off === true && message.at <= word.at);
    return heard(named, { begins: again ? "thread" : undefined, joins: again && !isMember });
  }
  const roles = state.servers.get(where.server);
  if (message.everyone) {
    return heard("everyone");
  }
  if (message.roles.some((role) => roles?.has(role) === true)) {
    return heard("role");
  }
  if (followed) {
    return heard("thread", {
      others: message.mentions.filter((one) => one !== me && one !== author.id),
    });
  }
  return !where.thread && hears.follows(where.id)
    ? { what: "noted", noted: { channel: where.id, server: where.server, message: message.id } }
    : undefined;
}
