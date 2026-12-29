import * as z from "zod/mini";
import { followedAs } from "./discord-kept.js";
import { type DiscordMessage, discordToCome } from "./discord-message.js";
import {
  DISCORD_CHANNEL,
  type DiscordChannel,
  type DiscordRefusal,
  discordChannelOf,
  discordForNow,
  isDiscordThread,
  isSnowflake,
  momentOfSnowflake,
  momentOfTimestamp,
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
export const MAX_SERVERS = 100;
/** How many channels, and how many threads, of one server are read at once: what Discord lets a server hold of each. */
const MAX_CHANNELS = 500;
const MAX_THREADS = 1000;
/**
 * How many places of each kind the source knows in all. A channel past that is known as nothing.
 * A thread past that takes the place of the one the source needs least: an archived thread the
 * bot is no member of, then any it is no member of.
 */
const MAX_PLACES = 20_000;
/** How many members of a server are read for the bot's own, and how many roles of it: what Discord lets a server hold. */
const MAX_MEMBERS_READ = 1000;
const MAX_ROLES = 250;
/** How many accounts an event names as added to a thread or taken out of it are read. */
const MAX_THREAD_MEMBERS = 100;
/** How many threads the source remembers having joined itself since a session began: the latest. */
const MAX_JOINS = 1000;
/** Of how many threads the source remembers from when on the account follows each (`DiscordState.begun`): the latest. */
const MAX_BEGUN = 1000;
/** From when on a thread is followed that the account follows no more: from no moment. */
const ENDED = Number.POSITIVE_INFINITY;
/**
 * How far apart the moment Discord answered the source's own join, by its clock as the source
 * knows it, and the moment Discord says the membership began may be for the two to be one
 * membership: so long before the answer, and so long after it.
 */
const JOIN_APART_MS = 60_000;
/** How many of the apps' answers it met while they were still to come the source remembers, the latest: as many as it waits for at once. */
const DISCORD_AWAITED_MOST = 200;
/**
 * Of how many places the source remembers the account's own latest message it heard, the latest
 * written in: a place past that whose read comes after is judged by what the read finds alone.
 */
const OWN_PLACES_MOST = 1000;
/** How many servers the source remembers Discord to have said since a session began: one past them counts as said for the first time. */
const MAX_SERVERS_SAID = 1000;
/** Discord's number for the kind of message that answers another. */
const REPLY = 19;

// An id as every part of the source takes one (`isSnowflake`): an event that names another does not read.
const id = z.string().check(z.refine(isSnowflake));

const serverSchema = z.object({
  id,
  unavailable: z.optional(z.unknown()),
  joined_at: z.optional(z.unknown()),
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
const threadMemberSchema = z.object({
  id,
  guild_id: z.optional(z.unknown()),
  join_timestamp: z.optional(z.unknown()),
});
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
  /**
   * What Discord said of the last message there as it first named the place to the session,
   * apart from what was heard on the session since, which moves `last`: what a read after a
   * gap takes for Discord's word that something was written in the gap.
   */
  told?: string | undefined;
  /** For a thread: whether the bot is a member of it, which is how one is followed, and whether it is archived. */
  member: boolean;
  archived: boolean;
  /**
   * For a thread the bot is a member of: when that membership began, in milliseconds since the
   * epoch, where Discord said (`join_timestamp` of the bot's own thread member, which every
   * event that says the membership carries). A word of the account's is weighed against it.
   */
  joined?: number | undefined;
  /**
   * For a thread the bot is a member of by a call of the source's own: the moment of what that
   * call was made for, the account's word, its message, or the message that named it. A word
   * the account said after that moment stands against this membership, whatever moment Discord
   * gives the join: the word was on its way while the bot joined.
   */
  made?: number | undefined;
  /**
   * For a thread: the source's count (`DiscordState.sayings`) as the bot's membership of it
   * was last said, either way: by an event, by a list or an answer of Discord's, or by a call
   * of the source's own. What was asked for before that says nothing of the membership.
   */
  said?: number | undefined;
  /**
   * For a thread: set where nothing said whether the bot is a member of it, the thread first
   * heard of in an event that carries no membership (a thread made, or changed). `member` is
   * false then, and says nothing: no word of the account's is done with by it.
   */
  unsure?: true | undefined;
  /**
   * For a thread: set where the source knows it by a word of the bot's membership alone, the
   * bot added to it or taken out of it, and nothing said the thread itself: its kind, the
   * channel it is under, whether it is archived and what was last written there are not known.
   * For a wake's place and for a read after a gap it is a thread the source does not know, and
   * Discord is asked of it (`discordThreadPlaced`); whatever says the thread ends it. It never
   * stands against what Discord says of the place: none is made of an id the source knows as a
   * channel, and one ends where Discord says the place a channel, or a thread of another
   * server than the word named (`discordPlaceSaid`).
   */
  bare?: true | undefined;
}

/**
 * From when on the account follows a thread, where the bot's membership does not say it: the bot
 * was no member yet as a message or a word had the account follow the thread, and joins later, a
 * moment or hours, or it stayed a member of a thread the account let go and follows again. What
 * is written there from then on is the account's, and nothing from before it.
 */
export interface DiscordBegun {
  /** The moment, in milliseconds since the epoch; endless where the following ended and nothing has the account follow the thread since. */
  readonly at: number;
  /**
   * When the following before this one ended: the moment of the word that let the thread go, or
   * that at which the source heard that somebody took the bot out of it (`DiscordState.behind`,
   * `discordStateBrings`). What is from before it says nothing of this one, a membership no
   * more than a message.
   */
  readonly ended?: number | undefined;
  /** Set where the bot was known as a member in a session before this one: what this one says of the membership decides whether it stands. */
  readonly stood?: true | undefined;
  /** Set where nothing said yet whether the place is a thread at all. */
  readonly unsure?: true | undefined;
  /** Set where a word of the account's began it: what was written since, before the source knew the word, was nobody's as it was heard. */
  readonly word?: true | undefined;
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
  /**
   * When the bot joined each of them, in milliseconds since the epoch, where Discord said
   * (`joined_at`): what was written there before that was said to its members of then
   * (`discordMeantOf`).
   */
  readonly added: Map<string, number>;
  /** The channels of those servers that hold messages, and their threads that are not archived or that the source heard of since. */
  readonly channels: Map<string, DiscordPlace>;
  readonly threads: Map<string, DiscordPlace>;
  /**
   * The threads the bot joined by a call of the source's own since the session began, by the
   * thread's id and whatever else is known of the thread: the moment of what the call was made
   * for (`DiscordPlace.made`), the moment Discord answered it, and the
   * source's count as it did (`sayings`). A thread the source knew nothing of as it joined,
   * and one Discord says again, is weighed by it (`discordMadeFor`). It ends with the
   * membership, wherever the source hears of that.
   */
  readonly joins: Map<
    string,
    { readonly made: number; readonly at: number; readonly said: number }
  >;
  /**
   * From when on the account follows a thread, by the thread's id, where that is another moment
   * than the bot's membership of it says (`DiscordBegun`, `discordStateBegan`). It ends with
   * the membership, wherever the source hears of that, and where Discord refuses the join for
   * good. It is kept from one session to the next, and not from one run of the source to the
   * next.
   */
  readonly begun: Map<string, DiscordBegun>;
  /**
   * The account's own latest message of a place, by the place's id, as a session brought it, of
   * the latest `OWN_PLACES_MOST` places it wrote in: a read after a gap lets go by it of what
   * was said to the account there before, however late it comes to the place, and begins by no
   * such message what was begun as it was heard (`discordFollowsRead`). For as long as the
   * source runs, and as one bot.
   */
  readonly wrote: Map<string, string>;
  /**
   * How many times the source heard of the bot's membership of a thread, by anything that says
   * one, for as long as the source runs: the order by which what Discord answers is weighed
   * against what the source heard while the question was on its way (`discordStateAsks`).
   */
  sayings: number;
  /** The servers Discord said since the session began: the first saying of one was asked for as the session began. */
  readonly listed: Set<string>;
  /**
   * The apps' answers the source heard, or read in a gap or for a wake, while they were still to come
   * (`discordStateHeard`), by id, the latest `DISCORD_AWAITED_MOST`, for as long as the source
   * runs: each was written, and had no words then, so no wake that counted what was written
   * about it told of it (`discordHas`). One that a wake counted once it had words is none of
   * them any more.
   */
  readonly awaited: Set<string>;
  /**
   * Discord's clock as its answers say it, or the runner's where none said it, where whoever
   * made this gave one: what a moment Discord says the bot joined a thread at is held against
   * as it is taken (`joinedBy`).
   */
  readonly now?: (() => number) | undefined;
  /**
   * While the source has yet to hear what it missed of a session it goes on with: when it last
   * heard of anything before, or when the last message sent again since was written. Discord gives
   * no moment to the bot being taken out of a thread, and what is heard of it then happened at
   * some moment since that one.
   */
  behind?: number | undefined;
}

export const discordState = (now?: () => number): DiscordState => ({
  now,
  me: undefined,
  servers: new Map(),
  added: new Map(),
  channels: new Map(),
  threads: new Map(),
  joins: new Map(),
  begun: new Map(),
  wrote: new Map(),
  sayings: 0,
  listed: new Set(),
  awaited: new Set(),
});

/** Counts one more saying of a membership, and answers the count. */
const saying = (state: DiscordState): number => {
  state.sayings += 1;
  return state.sayings;
};

/**
 * The source's count as a question of a thread is sent, taken before it goes out: what Discord
 * answers is weighed by it, since the source may hear of the membership while the question is
 * on its way (`discordStateLearns`).
 */
export const discordStateAsks = (state: Pick<DiscordState, "sayings">): number => state.sayings;

/**
 * The moment Discord says the bot last joined a thread, or a server, as the source takes it:
 * none said where it lies ahead of Discord's own clock (`DiscordState.now`) by more than a
 * minute. A membership the source hears of has begun; a moment still to come would leave
 * everything written there until then to nobody (`discordMeantOf`), and stand against every
 * word the account says of the thread, for as long as the membership is known.
 */
const joinedBy = (
  state: Pick<DiscordState, "now">,
  joined: number | undefined,
): number | undefined =>
  joined !== undefined && state.now !== undefined && joined > state.now() + JOIN_APART_MS
    ? undefined
    : joined;

/** Whether Discord says a membership began well before a moment. Where that is its answer to the source's own join of the thread, that join found the bot a member and began nothing. */
const beganBefore = (at: number, joined: number | undefined): boolean =>
  joined !== undefined && joined < at - JOIN_APART_MS;

/**
 * What a membership of a thread that Discord says began at `joined` was made for, where the
 * source began it itself since the session began (`DiscordState.joins`). A membership that
 * began well after Discord answered the source's own join is another, which someone gave the
 * bot since, the first having ended unheard; one that began well before it is another too,
 * which the join found there and did nothing to. Nothing of the source's stands behind either.
 */
export const discordMadeFor = (
  state: Pick<DiscordState, "joins">,
  thread: string,
  joined: number | undefined,
): number | undefined => {
  const join = state.joins.get(thread);
  return join !== undefined &&
    !beganBefore(join.at, joined) &&
    (joined === undefined || joined <= join.at + JOIN_APART_MS)
    ? join.made
    : undefined;
};

/**
 * What stands behind a membership the source knew already, as Discord says when it began:
 * what stood, but where that is well before Discord answered the source's own join, which
 * began nothing then.
 */
const madeOf = (
  state: DiscordState,
  thread: string,
  stood: number | undefined,
  joined: number | undefined,
): number | undefined => {
  const join = state.joins.get(thread);
  return stood !== undefined && !(join !== undefined && beganBefore(join.at, joined))
    ? stood
    : discordMadeFor(state, thread, joined);
};

/**
 * A session began anew, as this account: nothing known before it stands, and Discord says every
 * server again, with the membership of a thread the bot joined. From when on the account follows
 * a thread is said by nothing of Discord's, and stands: with the membership, where the bot had
 * one, and by itself where it has yet to join.
 */
export function discordStateBegins(state: DiscordState, me: string): void {
  if (state.me !== undefined && state.me !== me) {
    state.begun.clear();
    state.wrote.clear();
  }
  for (const [thread, one] of state.begun) {
    if (discordMemberOf(state, thread)) {
      state.begun.set(thread, { ...one, stood: true });
    }
  }
  state.me = me;
  state.servers.clear();
  state.added.clear();
  state.channels.clear();
  state.threads.clear();
  state.joins.clear();
  state.listed.clear();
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

/**
 * Puts a thread among those the source knows. Where they are as many as it knows, what it needs
 * least makes room, the one it heard of first of each: an archived thread the bot is no member
 * of, then any thread it is no member of, and for a thread the bot is a member of, where every
 * other is one too, an archived one and then the oldest. A thread the bot is a member of never
 * gives way to one it is no member of, and the one that arrives is never the one left out: its
 * messages wake the agent. Where every thread known is the bot's, an older one of them is
 * known no more, and what is written there wakes nobody until Discord says the thread again.
 */
function putThread(threads: Map<string, DiscordPlace>, thread: string, one: DiscordPlace): void {
  if (threads.size >= MAX_PLACES && !threads.has(thread)) {
    const first = (of: (each: DiscordPlace) => boolean): string | undefined => {
      for (const [place, each] of threads) {
        if (of(each)) {
          return place;
        }
      }
      return undefined;
    };
    const gone =
      first((each) => each.archived && !each.member) ??
      first((each) => !each.member) ??
      (one.member ? (first((each) => each.archived) ?? first(() => true)) : undefined);
    if (gone === undefined) {
      return;
    }
    threads.delete(gone);
  }
  threads.set(thread, one);
}

function forget(places: Map<string, DiscordPlace>, gone: (one: DiscordPlace) => boolean): void {
  for (const [place, one] of places) {
    if (gone(one)) {
      places.delete(place);
    }
  }
}

/**
 * Threads the source knows no more, until Discord says them again: what is said next of one says
 * whether the bot is a member still, and with that whether what the account follows of it stands
 * (`DiscordState.begun`).
 */
function forgetThreads(state: DiscordState, gone: (one: DiscordPlace) => boolean): void {
  for (const [thread, one] of state.threads) {
    const begun = state.begun.get(thread);
    if (gone(one) && one.member && begun !== undefined) {
      state.begun.set(thread, { ...begun, stood: true });
    }
  }
  forget(state.threads, gone);
}

/**
 * Discord said a place itself, in an event of it or in an answer, as of a server or of none. A
 * thread the source knows under that id by a word of the bot's membership alone
 * (`DiscordPlace.bare`) stands only where that says a thread of the same server: the word
 * named an id and nothing else, and never stands against what Discord says of the place.
 * Nothing else changes by it: what the source takes of the place is its caller's to say.
 */
export function discordPlaceSaid(
  state: Pick<DiscordState, "threads">,
  place: Pick<DiscordChannel, "id" | "type">,
  server: string | undefined,
): void {
  const known = state.threads.get(place.id);
  if (known?.bare === true && !(isDiscordThread(place.type) && server === known.server)) {
    state.threads.delete(place.id);
  }
}

/** A channel that holds messages, as an event carries one, of a server the source knows. */
function takeChannel(state: DiscordState, value: unknown, of?: string): void {
  const channel = discordChannelOf(value);
  if (channel !== undefined) {
    channelTaken(state, channel, of ?? channel.server);
  }
}

function channelTaken(
  state: DiscordState,
  channel: DiscordChannel,
  server: string | undefined,
): void {
  discordPlaceSaid(state, channel, server);
  if (
    server === undefined ||
    !state.servers.has(server) ||
    isDiscordThread(channel.type) ||
    channel.type === DISCORD_CHANNEL.category ||
    channel.type === DISCORD_CHANNEL.direct ||
    channel.type === DISCORD_CHANNEL.group
  ) {
    return;
  }
  // A channel is followed by the account's word and by what the source keeps, from no moment.
  state.begun.delete(channel.id);
  const was = state.channels.get(channel.id);
  put(state.channels, channel.id, {
    server,
    type: channel.type,
    parent: undefined,
    // What Discord says of a channel the bot may not view is not gone by: nothing says that
    // anything was written there, and nothing is read there after a gap.
    last: channel.hidden ? undefined : (channel.last ?? was?.last),
    told: channel.hidden ? undefined : (was?.told ?? channel.last),
    member: false,
    archived: false,
  });
}

/**
 * A thread, as an event carries one. Its channel is named only where it is a channel the
 * source knows of the same server: a thread is never said to be under a channel on its word
 * alone. The bot is a member where the event says so, or where it was one already and the
 * event says nothing of it.
 */
function takeThread(
  state: DiscordState,
  value: unknown,
  says: boolean,
  of?: string,
  asked?: number,
): void {
  const thread = discordChannelOf(value);
  if (thread !== undefined) {
    threadTaken(state, thread, of ?? thread.server, says, asked);
  }
}

/**
 * A thread as Discord said it, in an event or in answer to a question, of a server the source
 * knows. `says` is whether what carries it says the bot's membership: the threads of a server,
 * those of channels the bot came to see, and the answer to a question name the bot's member
 * where it is one, so a thread without it is one the bot is no member of, whatever was known
 * before. A thread made or changed carries none, and says nothing of it: what was known stands,
 * and where nothing was, the membership is unsaid (`unsure`).
 *
 * `asked` is the source's count as what says the membership was asked for, where it was: an
 * answer by the question, and the first saying of a session's server by the session's
 * beginning. It may have been made before the source heard of the membership by something
 * else, and is taken after: what the source heard since then stands, a join of its own that
 * Discord answered among it. What Discord sends unasked is weighed by when it arrives.
 */
function threadTaken(
  state: DiscordState,
  thread: DiscordChannel,
  server: string | undefined,
  says: boolean,
  asked?: number,
): void {
  if (server === undefined || !state.servers.has(server) || !isDiscordThread(thread.type)) {
    return;
  }
  const known = state.threads.get(thread.id);
  const was = known?.server === server ? known : undefined;
  const parent =
    thread.parent !== undefined && state.channels.get(thread.parent)?.server === server
      ? thread.parent
      : undefined;
  const join = state.joins.get(thread.id);
  const since =
    asked === undefined
      ? undefined
      : was?.said !== undefined && was.said > asked
        ? was
        : !thread.member && join !== undefined && join.said > asked
          ? { member: true, joined: join.at, said: join.said }
          : undefined;
  const member =
    since === undefined ? thread.member || (!says && was?.member === true) : since.member;
  // What says the membership now says when it began; what says nothing of it leaves what was known.
  const joined = !member
    ? undefined
    : since === undefined
      ? (joinedBy(state, thread.joined) ?? was?.joined)
      : since.joined;
  if (says && !member) {
    // No member of the bot's: a membership the source began itself is over, and so is what the
    // account followed by it, but where the join is still to come.
    if (was?.member === true || join !== undefined || state.begun.get(thread.id)?.stood === true) {
      state.begun.delete(thread.id);
    }
    state.joins.delete(thread.id);
  }
  putThread(state.threads, thread.id, {
    server,
    type: thread.type,
    parent: parent ?? was?.parent,
    last: thread.last ?? was?.last,
    told: was?.told ?? thread.last,
    member,
    archived: thread.archived,
    joined,
    made: member ? madeOf(state, thread.id, was?.made, joined) : undefined,
    said: since !== undefined ? since.said : says || thread.member ? saying(state) : was?.said,
    ...(!member && !says && (was === undefined || was.unsure === true)
      ? { unsure: true as const }
      : {}),
  });
}

/**
 * Whether the bot is a member of a thread, as an event says of it, either way: a thread the
 * source knew nothing of is known from here, under no channel, as one the bot is a member of
 * or as one it was taken out of, which is then none to leave. Nothing else is known of such a
 * thread (`DiscordPlace.bare`): its kind and that it is not archived are taken for granted
 * until Discord says the thread itself. An id the source knows as a channel names no thread:
 * a word of membership that names one is not taken, so that no thread stands before a channel
 * Discord said.
 */
function member(
  state: DiscordState,
  thread: string,
  server: unknown,
  is: boolean,
  said?: number,
): void {
  const joined = joinedBy(state, said);
  const was = state.threads.get(thread);
  if (!is) {
    // Heard of a thread the source knows nothing of too: what it joined that thread for is over.
    state.joins.delete(thread);
    // And what the account followed by it, but where the source knew the bot as no member: that
    // is the end of a membership before the one still to come, a leave of its own say.
    if (was === undefined || was.member || was.unsure === true) {
      begins(state, thread, { at: ENDED, ended: state.behind ?? state.now?.() ?? Date.now() });
    }
  } else if (was?.member !== true) {
    // Heard of after the last following ended, the membership is what came last, though the
    // clocks differ by a little: the account follows the thread from where it begins, or by the
    // membership alone where Discord does not say when. One from well before that end is the
    // membership that was, said again as somebody brings the thread back.
    const begun = state.begun.get(thread);
    if (begun?.at === ENDED) {
      if (joined === undefined) {
        state.begun.delete(thread);
      } else if (!beganBefore(begun.ended ?? 0, joined)) {
        begins(state, thread, { ...begun, at: joined });
      }
    }
  }
  if (was !== undefined) {
    was.member = is;
    was.joined = is ? (joined ?? was.joined) : undefined;
    was.made = is ? madeOf(state, thread, was.made, was.joined) : undefined;
    was.unsure = undefined;
    was.said = saying(state);
    return;
  }
  const of = snowflakeOf(server);
  if (of !== undefined && state.servers.has(of) && !state.channels.has(thread)) {
    putThread(state.threads, thread, {
      server: of,
      type: DISCORD_CHANNEL.publicThread,
      parent: undefined,
      last: undefined,
      member: is,
      archived: false,
      joined: is ? joined : undefined,
      made: is ? discordMadeFor(state, thread, joined) : undefined,
      said: saying(state),
      bare: true,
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
    forgetThreads(state, (one) => one.server === server);
    state.servers.delete(server);
    state.added.delete(server);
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
    const added = joinedBy(state, momentOfTimestamp(parsed.data.joined_at));
    if (added !== undefined) {
      state.added.set(server, added);
    }
    // A session's server said for the first time was asked for as the session began, before
    // anything the source heard of since: a join of its own that Discord answered meanwhile
    // stands against a list made before it. A server said again is weighed as it arrives.
    const asked = state.listed.has(server) ? undefined : 0;
    if (state.listed.size < MAX_SERVERS_SAID) {
      state.listed.add(server);
    }
    for (const channel of listOf(parsed.data.channels).slice(0, MAX_CHANNELS)) {
      takeChannel(state, channel, server);
    }
    for (const thread of listOf(parsed.data.threads).slice(0, MAX_THREADS)) {
      takeThread(state, thread, true, server, asked);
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
      state.joins.delete(gone.id);
      state.begun.delete(gone.id);
      forgetThreads(state, (one) => one.parent === gone.id);
    }
    return;
  }
  if (name === "THREAD_CREATE" || name === "THREAD_UPDATE") {
    // Neither says whether the bot is a member, but for a thread the bot was added to.
    takeThread(state, data, false);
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
    forgetThreads(
      state,
      (one) =>
        one.server === server &&
        (under === undefined || (one.parent !== undefined && under.has(one.parent))),
    );
    // The members named are the bot's own, of the threads it was added to, each with the
    // moment it last joined: a thread the list names without one is none of the bot's.
    const mine = new Map<string, number | undefined>();
    for (const one of listOf(parsed.data.members).slice(0, MAX_THREADS)) {
      const thread = isObject(one) ? snowflakeOf(one.id) : undefined;
      if (isObject(one) && thread !== undefined) {
        mine.set(thread, momentOfTimestamp(one.join_timestamp));
      }
    }
    for (const value of listOf(parsed.data.threads).slice(0, MAX_THREADS)) {
      const thread = discordChannelOf(value);
      if (thread !== undefined) {
        const joined = mine.get(thread.id) ?? thread.joined;
        threadTaken(
          state,
          mine.has(thread.id) ? { ...thread, member: true, joined } : thread,
          server,
          true,
        );
        mine.delete(thread.id);
      }
    }
    // A member named of a thread the list does not carry says the membership of one the source knows.
    for (const [thread, joined] of mine) {
      if (state.threads.get(thread)?.server === server) {
        member(state, thread, server, true, joined);
      }
    }
    return;
  }
  if (name === "THREAD_MEMBER_UPDATE") {
    // Sent of the bot's own membership alone: it is a member of the thread.
    const parsed = threadMemberSchema.safeParse(data);
    if (parsed.success) {
      member(
        state,
        parsed.data.id,
        parsed.data.guild_id,
        true,
        momentOfTimestamp(parsed.data.join_timestamp),
      );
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
      .find((one) => isObject(one) && one.user_id === me);
    if (isObject(added)) {
      member(
        state,
        parsed.data.id,
        parsed.data.guild_id,
        true,
        momentOfTimestamp(added.join_timestamp),
      );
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

/**
 * The bot joined a thread, or left one, by a call of the source's own that Discord answered:
 * known from the answer, before the event that says it too. A thread joined is one the bot is
 * a member of from that moment, by Discord's clock (`DiscordState.now`) and by the runner's,
 * `now`, where the source knows no other: it is held against the moments Discord gives a
 * message and a membership, and the wait for the event may be long. `made` is the
 * moment of what the call was made for (`DiscordPlace.made`), kept whichever of the answer
 * and the event came first; a thread the source knows nothing of stays unknown until an event
 * names it, and is weighed then by what the call was made for, which is kept by the thread's
 * id until the session begins anew (`DiscordState.joins`), so many threads and no more.
 * Where Discord said the bot a member since well before the call, the call began nothing:
 * what stood behind that membership stands, and nothing of this call does.
 */
export function discordStateJoined(
  state: DiscordState,
  thread: string,
  now: number,
  made?: number,
): void {
  const at = state.now?.() ?? now;
  const said = saying(state);
  const known = state.threads.get(thread);
  if (known?.member === true && beganBefore(at, known.joined)) {
    known.unsure = undefined;
    known.said = said;
    return;
  }
  state.joins.delete(thread);
  if (made !== undefined) {
    state.joins.set(thread, { made, at, said });
    for (const oldest of state.joins.keys()) {
      if (state.joins.size <= MAX_JOINS) {
        break;
      }
      state.joins.delete(oldest);
    }
  }
  if (known === undefined) {
    return;
  }
  if (!known.member) {
    known.member = true;
    known.joined = at;
  }
  known.made = made;
  known.unsure = undefined;
  known.said = said;
}

/** The bot left a thread, by a word of the account's said at that moment: what has the account follow the thread since that word stands. */
export function discordStateLeft(state: DiscordState, thread: string, word: number): void {
  if ((state.begun.get(thread)?.at ?? 0) <= word) {
    begins(state, thread, { at: ENDED, ended: word });
  }
  state.joins.delete(thread);
  const said = saying(state);
  const known = state.threads.get(thread);
  if (known !== undefined) {
    known.member = false;
    known.joined = undefined;
    known.made = undefined;
    known.unsure = undefined;
    known.said = said;
  }
}

/**
 * Discord refused the source's own join of a thread: for good, and nothing has the account follow
 * it any more. An archived thread is joined by nobody, and whoever writes there next brings it
 * back: what has the account follow it stands, as a refusal for now leaves it.
 */
export function discordStateRefused(
  state: Pick<DiscordState, "begun">,
  thread: string,
  answer: DiscordRefusal,
): void {
  if (!discordForNow(answer) && answer.why !== "thread_archived") {
    state.begun.delete(thread);
  }
}

/**
 * Takes a channel or a thread as Discord answered it to a question of the source's own
 * (`GET /channels/{id}`), by the rules an event of one meets: of a server the source knows, a
 * thread under a channel it knows. Answers whether the source knows the place now.
 *
 * `asked` is the source's count as the question was sent (`discordStateAsks`). What the source
 * heard of the bot's membership of the thread after that, by an event or by a call of its own
 * that Discord answered, stands against the answer, which may have been made before it: the
 * answer ends no membership that began since, and brings back none that ended since.
 *
 * A thread the source knows by a word of the bot's membership alone (`DiscordPlace.bare`) is
 * known from the answer where that says a thread of the same server, and known no more where
 * it says anything else of the place, whatever is taken of it (`discordPlaceSaid`).
 */
export function discordStateLearns(
  state: DiscordState,
  place: DiscordChannel,
  asked: number,
): boolean {
  const server = place.server;
  discordPlaceSaid(state, place, server);
  if (isDiscordThread(place.type)) {
    if (server !== undefined && state.servers.has(server)) {
      threadTaken(state, place, server, true, asked);
      return state.threads.get(place.id)?.server === server;
    }
    // Of a server the source does not know nothing is taken, but that an answer that names
    // no member of the bot's ends a join of the source's own answered before it was asked.
    const join = state.joins.get(place.id);
    if (!place.member && join !== undefined && join.said <= asked) {
      state.joins.delete(place.id);
    }
    return false;
  }
  if (server === undefined) {
    return false;
  }
  channelTaken(state, place, server);
  return state.channels.get(place.id)?.server === server;
}

/**
 * Whether the source knows a thread as Discord said the thread itself, in an event of it, among
 * the threads of a server or of a channel, or in an answer: not where all it has is a word of
 * the bot's membership (`DiscordPlace.bare`), which says nothing of where the thread is.
 */
export const discordThreadPlaced = (
  state: Pick<DiscordState, "threads">,
  thread: string,
): boolean => {
  const known = state.threads.get(thread);
  return known !== undefined && known.bare !== true;
};

/**
 * A message was heard, or read: written in a place the source knows, its id is the
 * last there, which no other event says; and an app's answer that is still to come is
 * remembered as one that had no words yet (`DiscordState.awaited`).
 */
export function discordStateHeard(state: DiscordState, message: DiscordMessage): void {
  if (discordToCome(message)) {
    state.awaited.delete(message.id);
    state.awaited.add(message.id);
    const [oldest] = state.awaited;
    if (oldest !== undefined && state.awaited.size > DISCORD_AWAITED_MOST) {
      state.awaited.delete(oldest);
    }
  }
  const place = state.threads.get(message.channel) ?? state.channels.get(message.channel);
  if (
    place !== undefined &&
    (place.last === undefined || snowflakeBefore(place.last, message.id))
  ) {
    place.last = message.id;
  }
}

/** The account wrote a message in a place, as a session brought it (`DiscordState.wrote`). */
export function discordStateWrote(state: DiscordState, place: string, message: string): void {
  state.wrote.delete(place);
  state.wrote.set(place, message);
  const [oldest] = state.wrote.keys();
  if (oldest !== undefined && state.wrote.size > OWN_PLACES_MOST) {
    state.wrote.delete(oldest);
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
 * - **A thread** is followed by the bot being a member of it, which Discord keeps, with the
 *   moment that membership began. A thread the account let go by its word is followed no more
 *   by anything before that word, and again by what is after it: a membership that began after
 *   the word, which needs nothing kept to stand, or a message of the account's own or one that
 *   names it there, which the source keeps.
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

/**
 * Whether the bot's membership of a thread began after a moment, by what Discord says of when
 * it last joined. A join of the source's own that was made for something before that moment is
 * none that began after it: the account's word was on its way while the bot joined.
 */
export const discordJoinedSince = (
  known: Pick<DiscordPlace, "member" | "joined" | "made"> | undefined,
  at: number,
): boolean =>
  known?.member === true &&
  known.joined !== undefined &&
  known.joined > at &&
  !(known.made !== undefined && known.made < at);

/** Whether the bot is a member of a thread as far as the source knows: of one it knows nothing else of, by a join of its own that Discord answered. */
export const discordMemberOf = (
  state: Pick<DiscordState, "threads" | "joins">,
  thread: string,
): boolean => state.threads.get(thread)?.member ?? state.joins.has(thread);

/**
 * Whether what is written in a thread at a moment is the account's: by the latest that says so,
 * in the order it happened, its word, a message of its own there, one that names it there, the
 * bot added or taken out. The bot's own joining is how a following is brought about and decides
 * none: what stands between what had the account follow the thread and the join is the
 * account's, and so is what stands there while Discord does not take the join.
 *
 * - Followed from a moment the source knows (`DiscordState.begun`), it is what stands at that
 *   moment and after it. Not where that is from before a word that let the thread go, nor
 *   where the bot was a member already as the account began to follow and no following had
 *   ended since: the membership says it then.
 * - Otherwise it is what was written while the bot was a member (`discordJoinedSince`), and
 *   where the account let the thread go and follows it again from a moment nothing knows any
 *   more, the source having been started again, what was written since the word.
 */
export function discordFollowedAt(
  state: Pick<DiscordState, "threads" | "begun">,
  thread: string,
  at: number,
  hears: DiscordHears,
): boolean {
  if (!hears.followsThread(thread)) {
    return false;
  }
  const known = state.threads.get(thread);
  const word = hears.threadWord(thread);
  const letGo = word?.off === true ? word.at : Number.NEGATIVE_INFINITY;
  const begun = state.begun.get(thread);
  if (begun !== undefined && begun.at > letGo) {
    const joined = known?.member === true ? known.joined : undefined;
    const before =
      joined !== undefined &&
      joined < begun.at &&
      joined > (begun.ended ?? Number.NEGATIVE_INFINITY);
    if (!before) {
      return begun.at <= at && (known?.member === true || begun.stood !== true);
    }
  }
  return known?.member === true && !discordJoinedSince(known, at) && at > letGo;
}

/** When a following of a thread ended last, by the account's word or by what the source heard: nothing from before it has the account follow the thread. */
const endedAt = (
  state: Pick<DiscordState, "begun">,
  thread: string,
  hears: DiscordHears,
): number => {
  const word = hears.threadWord(thread);
  return Math.max(
    word?.off === true ? word.at : Number.NEGATIVE_INFINITY,
    state.begun.get(thread)?.ended ?? Number.NEGATIVE_INFINITY,
  );
};

/** The account follows a thread from a moment on (`DiscordState.begun`): not where it followed it then already, nor from before the following ended that was. */
export function discordStateBegan(
  state: Pick<DiscordState, "threads" | "begun">,
  thread: string,
  at: number,
  hears: DiscordHears,
  by: Pick<DiscordBegun, "unsure" | "word"> = {},
): void {
  const ended = endedAt(state, thread, hears);
  if (at > ended && !discordFollowedAt(state, thread, at, hears)) {
    begins(state, thread, { at, ended, ...by });
  }
}

/**
 * The session brought a message. Discord sends what happens in a thread in the order it happened,
 * so a following the source heard end before the message ended before it was written, whatever
 * moment the source heard of that at; and what is sent again after it happened after it.
 */
export function discordStateBrings(
  state: Pick<DiscordState, "begun" | "behind">,
  message: Pick<DiscordMessage, "channel" | "at">,
): void {
  if (state.behind !== undefined) {
    state.behind = message.at;
  }
  const begun = state.begun.get(message.channel);
  if (begun?.at === ENDED && (begun.ended ?? 0) >= message.at) {
    state.begun.set(message.channel, { ...begun, ended: message.at - 1 });
  }
}

/**
 * The account let a thread go, by its word of that moment, and nothing has it follow the thread
 * since: a following after this one begins where it begins, and with nothing from before the
 * word, a membership that stands still or a message a read meets only then.
 */
export function discordStateLetGo(
  state: Pick<DiscordState, "begun">,
  thread: string,
  word: number,
): void {
  if ((state.begun.get(thread)?.ended ?? 0) < word) {
    begins(state, thread, { at: ENDED, ended: word });
  }
}

/** Whether the following of a thread ended at a moment or after it, and nothing has the account follow the thread since. */
export const discordEndedSince = (
  state: Pick<DiscordState, "begun">,
  thread: string,
  at = Number.NEGATIVE_INFINITY,
): boolean => {
  const begun = state.begun.get(thread);
  return begun?.at === ENDED && (begun.ended ?? 0) >= at;
};

/** Keeps from when on a thread is followed, of so many threads and no more: the latest. */
function begins(state: Pick<DiscordState, "begun">, thread: string, one: DiscordBegun): void {
  state.begun.delete(thread);
  state.begun.set(thread, one);
  for (const oldest of state.begun.keys()) {
    if (state.begun.size <= MAX_BEGUN) {
      break;
    }
    state.begun.delete(oldest);
  }
}

export function discordHearsOf(
  listens: readonly WakeListen[],
  kept: ReadonlyMap<string, string>,
  state?: Pick<DiscordState, "threads">,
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
      // Discord says when the bot last joined: a membership begun after the word is none the
      // word was said of. Where it says no moment, the word stands.
      const known = state?.threads.get(thread);
      if (discordJoinedSince(known, word.at)) {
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
  /**
   * Set where nothing says what kind of place it is, neither what the source knows nor the
   * event: it is gone by as a channel, and no line says that it is one.
   */
  readonly unknown?: true | undefined;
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
  /** Whether it is held without its words, by a read that holds many of a place (`saidLatest`). */
  readonly bare?: boolean | undefined;
}

/** What a read holds of a message past the latest few: who wrote, where and when, without the words or the message it answers. */
export const discordBare = (one: DiscordHeard): DiscordHeard => ({
  ...one,
  bare: true,
  message: { ...one.message, shown: {}, referenced: undefined },
});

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
    ...(thread === undefined &&
    channelType === undefined &&
    state.channels.get(message.channel)?.server !== server
      ? { unknown: true as const }
      : {}),
  };
}

/** The wake's key: the direct conversation, the thread, or the message of a channel outside any thread. */
const keyOf = (where: DiscordWhere, message: string): string =>
  where.direct || where.thread ? discordPlaceNamed(where) : `discord:${where.id}:${message}`;

/**
 * Whether the source knows too little of the place a message that wakes was written in to name
 * it as it will from then on: a thread it does not know, or knows by a word of the bot's
 * membership alone (`DiscordPlace.bare`), whose channel it cannot say, or a place nothing says
 * the kind of. Only of a server the source knows, where what Discord answers of the place can
 * be taken (`discordStateLearns`), and by what the source knows now: what it learned of the
 * place since the message was heard is asked no second time. A thread Discord said itself is
 * asked of no more, under a channel the source knows or not: the answer would say no other.
 */
export const discordPlaceUnsure = (heard: DiscordHeard, state: DiscordState): boolean => {
  const { where } = heard;
  if (where.direct || where.server === undefined || !state.servers.has(where.server)) {
    return false;
  }
  const thread = state.threads.get(where.id);
  if (thread !== undefined) {
    // Of the same server: an id is of one place in all of Discord, so the test tells nothing
    // apart but an id said of two servers, which no test here makes up.
    return thread.bare === true && thread.server === where.server;
  }
  return where.unknown === true
    ? state.channels.get(where.id)?.server !== where.server
    : where.thread;
};

/**
 * A message that wakes, by what the source knows of its place now, after it asked Discord of
 * it: the thread under its channel, and the key that names it so, so that one thread is under
 * one key. What the message meant when it was heard stands, but that one which names the account
 * in a place that turned out a thread has it follow the thread from there on, where the bot is no
 * member of it and nothing had before the message (`discordStateFollows`).
 */
export function discordHeardKnown(heard: DiscordHeard, state: DiscordState): DiscordHeard {
  const { where, message } = heard;
  if (where.direct || where.server === undefined) {
    return heard;
  }
  const thread = state.threads.get(where.id);
  const channel = state.channels.get(where.id);
  const known: DiscordWhere | undefined =
    thread?.server === where.server
      ? { id: where.id, server: where.server, direct: false, thread: true, parent: thread.parent }
      : channel?.server === where.server
        ? { id: where.id, server: where.server, direct: false, thread: false, parent: undefined }
        : undefined;
  if (known === undefined) {
    return heard;
  }
  const turned = where.unknown === true && known.thread;
  return {
    ...heard,
    where: known,
    key: keyOf(known, message.id),
    ...(turned
      ? {
          begins:
            thread?.member !== true && state.begun.get(where.id)?.at === message.at
              ? ("thread" as const)
              : undefined,
        }
      : {}),
  };
}

/**
 * Whether a message that meant nothing may mean something once the source hears that the bot is
 * a member of the thread it was written in: someone's words, in a thread the source does not
 * know as the bot's, or in a place it knows nothing of. Discord says a membership in an event
 * of its own, which may come after the message that brought a thread back.
 */
export function discordWaitsForThread(
  message: DiscordMessage,
  channelType: number | undefined,
  state: DiscordState,
): boolean {
  const author = message.author;
  if (
    state.me === undefined ||
    author === undefined ||
    message.server === undefined ||
    !message.words ||
    discordToCome(message) ||
    (author.id === state.me && !author.webhook)
  ) {
    return false;
  }
  const known = state.threads.get(message.channel);
  if (known !== undefined) {
    return known.server === message.server && !known.member;
  }
  return channelType === undefined
    ? !state.channels.has(message.channel)
    : isDiscordThread(channelType);
}

/**
 * Whether what is written in a thread reaches the source while the bot is no member of it: of a
 * private thread Discord sends a bot nothing before it is one, and of a thread the source knows
 * by its id or by a word of the bot's membership alone nothing says which it is.
 */
export const discordSentUnjoined = (
  state: Pick<DiscordState, "threads">,
  thread: string,
): boolean => {
  const known = state.threads.get(thread);
  return known !== undefined && known.bare !== true && known.type !== DISCORD_CHANNEL.privateThread;
};

/**
 * What a message means to the agent, or nothing: what Discord notifies a member of wakes it
 * (ADR-0191, ADR-0322), whoever wrote it but the bot itself, a person, another agent's bot or
 * an app.
 *
 * - In a direct conversation, everything.
 * - A reply to a message of its own, with or without the call Discord adds to a reply, a
 *   message that names the bot, and a call of a role the bot holds in that server, wherever the
 *   bot reads it. A call of everyone (`@everyone`, `@here`) too, which inside a thread is a
 *   call of the thread's members: there it wakes where the bot is one.
 * - Every message of a thread the bot is a member of and the account has not let go
 *   (`DiscordHears`). One that names other accounts and not the bot is theirs first: its wake
 *   waits (ADR-0214). What was written there before the bot joined is nobody's, as a call of
 *   everyone there is, where Discord said when the membership began (`DiscordPlace.joined`):
 *   a read after a gap meets such messages, and no member heard them. But for what stands
 *   after what has the account follow the thread, which is the account's whenever the bot
 *   joins (`discordFollowedAt`), as nothing is from before the account followed again a thread
 *   it had let go.
 * - Of a server, what was written before the bot joined it is nobody's in the same way
 *   (`DiscordState.added`): no call, and nothing the account follows. What names the account
 *   wakes it whenever it was written.
 *
 * No channel is heard whole: what else is written in a channel the account follows wakes
 * nobody and is noted, and anything else is nobody's. Only someone's words count: an edit, a
 * deletion, a reaction, a pin, a join and every other kind of message are none, a message that
 * names no writer cannot be told from the bot's own, and an app's answer that is still to come
 * (`LOADING`) holds no words yet: whoever hears the update that ends it takes that as the
 * message. A message sent without a notification is a message like any other. The bot's own
 * words wake nobody, and are said as its own (`own`).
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
  if (me === undefined || author === undefined || !message.words || discordToCome(message)) {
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
        key: keyOf(where, message.id),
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
  // A reply to a message of the bot's own says more than the call Discord adds to one.
  const answered = message.referenced?.author;
  const named =
    message.type === REPLY && answered?.id === me && !answered.webhook
      ? "reply"
      : message.mentions.includes(me)
        ? "mention"
        : undefined;
  const thread = where.thread ? state.threads.get(where.id) : undefined;
  const isMember = thread?.server === where.server && thread.member === true;
  const mine =
    where.thread &&
    (thread === undefined || thread.server === where.server) &&
    discordFollowedAt(state, where.id, message.at, hears);
  if (named !== undefined) {
    if (!where.thread) {
      return heard(named, {
        begins: hears.follows(where.id) || hears.leftOut(where.id) ? undefined : "channel",
      });
    }
    // A thread let go, or one the bot was taken out of, is followed again by what names the
    // account after that alone.
    const again =
      !(isMember && hears.followsThread(where.id)) && message.at > endedAt(state, where.id, hears);
    return heard(named, { begins: again ? "thread" : undefined, joins: again && !isMember });
  }
  if (message.at < (state.added.get(where.server) ?? 0)) {
    // Written before the bot was in the server: a call was one of its members of then.
    return undefined;
  }
  const roles = state.servers.get(where.server);
  // Inside a thread a call of everyone is a call of its members: not where Discord says that the
  // membership began after it, a join of the source's own counted from what it was made for.
  if (
    message.everyone &&
    (!where.thread || mine || (isMember && !discordJoinedSince(thread, message.at)))
  ) {
    return heard("everyone");
  }
  if (message.roles.some((role) => roles?.has(role) === true)) {
    return heard("role");
  }
  if (mine) {
    return heard("thread", {
      others: message.mentions.filter((one) => one !== me && one !== author.id),
    });
  }
  // A place nothing says the kind of is noted on no name or word alone: it may be a thread the
  // account follows that came back, which the news of the bot's membership will say.
  return !where.thread && where.unknown !== true && hears.follows(where.id)
    ? { what: "noted", noted: { channel: where.id, server: where.server, message: message.id } }
    : undefined;
}

/**
 * Takes what a message meant to the agent for what the source knows: one of the account's own in
 * a thread, or one that names it there, has the account follow the thread from that message on,
 * whether the bot is a member of it yet or not (`discordStateBegan`). Not where the account let
 * the thread go by a word at or after the message. A place of a server the source knows that
 * nothing says the kind of may be a thread, and is followed so until something says that it is
 * a channel.
 */
export function discordStateFollows(
  state: DiscordState,
  meant: DiscordMeant,
  message: DiscordMessage,
  hears: DiscordHears,
): void {
  const where =
    meant.what === "own"
      ? meant.where
      : meant.what === "wakes" && (meant.heard.kind === "mention" || meant.heard.kind === "reply")
        ? meant.heard.where
        : undefined;
  const unsure =
    where?.unknown === true && where.server !== undefined && state.servers.has(where.server);
  if (where === undefined || !(where.thread || unsure)) {
    return;
  }
  discordStateBegan(state, where.id, message.at, hears, unsure ? { unsure } : {});
}
