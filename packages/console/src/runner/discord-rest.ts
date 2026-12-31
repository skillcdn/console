import * as z from "zod/mini";
import { clockAheadOf } from "./messenger-gap.js";
import { ENDED, endedBy, unlessEnded } from "./messenger-reads.js";
import type { WakeHost } from "./types.js";

// How the `discord` wake source asks Discord over HTTP (ADR-0322): every call goes through one
// function, with the bot's token in the `authorization` header and nowhere else, an id held to
// the shape of one before an address is built from it, the answer read by schema, and the
// limit on requests kept to, by what Discord says of it in its headers and its `429`. Written
// from Discord's own documentation of its HTTP API (version 10); what an answer holds is data,
// bounded and never run, and nothing Discord writes in words reaches a line of the source's.

/** The secret of the account's store that holds its bot's token. */
export const DISCORD_BOT_TOKEN = "discord.bot_token";

const API = "https://discord.com/api/v10";
/**
 * What Discord asks every bot to name itself with: the address of what calls and a version of
 * it. The version is this module's own, raised where how it calls changes: no account's name,
 * and nothing of the machine.
 */
const USER_AGENT = "DiscordBot (https://github.com/skillcdn/console, 1)";

/**
 * An id as Discord spells one: a number of seventeen to nineteen digits, written as text, below
 * 2^63. Past that no id carries a moment the source can spell one for (`snowflakeAt`), so
 * nothing there is taken for an id: what an id says of its moment and the id made of a moment
 * meet for every id there is.
 */
const DIGITS = /^[0-9]{17,19}$/;
const LAST_ID = "9223372036854775807";
/** Whether a value is an id as Discord spells one: nothing else is ever put into an address or a key. */
export const isSnowflake = (value: unknown): value is string =>
  typeof value === "string" &&
  DIGITS.test(value) &&
  // Of as many digits as the last id, the text is compared as the number is.
  (value.length < LAST_ID.length || value <= LAST_ID);
/** An id as Discord spells one, or nothing for anything else. */
export const snowflakeOf = (value: unknown): string | undefined =>
  isSnowflake(value) ? value : undefined;

/** The first millisecond Discord counts its ids from: the beginning of 2015. */
const DISCORD_EPOCH = 1_420_070_400_000;
/** The least id that is spelled as one, of Discord's first weeks: the source reads nothing with a lesser one. And the last millisecond an id can carry. */
const FIRST_ID = 10n ** 16n;
const LAST_MS = 2 ** 41 - 1;
/**
 * When the thing an id names was made, in milliseconds since the epoch: an id carries its
 * moment. No moment (`NaN`) for what is no id, which is before nothing and after nothing.
 */
export const momentOfSnowflake = (id: string): number =>
  isSnowflake(id) ? Number(BigInt(id) >> 22n) + DISCORD_EPOCH : Number.NaN;
/**
 * The id a moment would have, for a read "after" or "before" a moment: what was made at that
 * millisecond or later has a greater id. It is spelled as an id whatever the moment is, so
 * that no read is refused for it: a moment before the least id there is, or one that is no
 * number, is that least id, and one past the last an id can carry is that last.
 */
export function snowflakeAt(ms: number): string {
  const since = Number.isNaN(ms)
    ? 0
    : Math.min(LAST_MS, Math.max(0, Math.floor(ms) - DISCORD_EPOCH));
  const id = BigInt(since) << 22n;
  return String(id < FIRST_ID ? FIRST_ID : id);
}
/** Whether one id was made before another: ids are numbers too long to compare as text. What is no id is before nothing, and nothing is before it. */
export const snowflakeBefore = (one: string, other: string): boolean =>
  isSnowflake(one) && isSnowflake(other) && BigInt(one) < BigInt(other);

/** The most a message holds, in the characters Discord counts; held to here so that no call is made for a refusal. */
export const DISCORD_MESSAGE_MOST = 2000;
/** The most messages a read is answered at once. */
export const DISCORD_READ_MOST = 100;
/** How many messages of a place the account's own command is answered where none is said, and at the most. */
export const DISCORD_MESSAGES_DEFAULT = 20;
export const DISCORD_MESSAGES_MOST = 50;
/** The kinds of channel the source tells apart, by Discord's numbers. */
export const DISCORD_CHANNEL = {
  text: 0,
  direct: 1,
  voice: 2,
  group: 3,
  category: 4,
  announcement: 5,
  announcementThread: 10,
  publicThread: 11,
  privateThread: 12,
  stage: 13,
  forum: 15,
  media: 16,
} as const;
/** Whether a kind of channel is a thread: a channel of its own under another. */
export const isDiscordThread = (type: number): boolean =>
  type === DISCORD_CHANNEL.announcementThread ||
  type === DISCORD_CHANNEL.publicThread ||
  type === DISCORD_CHANNEL.privateThread;

/** Whether a kind of channel holds posts, each a thread, and no message of its own. */
export const isForum = (type: number): boolean =>
  type === DISCORD_CHANNEL.forum || type === DISCORD_CHANNEL.media;

/** How long a thread stays in the channel's list with nothing written, in minutes: the four Discord takes. */
export type DiscordArchiveAfter = 60 | 1440 | 4320 | 10080;

/**
 * Why a call came to nothing, in a short name: one of the source's own for what Discord
 * numbers and the source acts on, `discord_<number>` for any other of its numbers,
 * `http_<status>` where it gave none, `ratelimited` with how many seconds it asks to be left
 * alone, `unavailable` for a failure of its own, `unreadable` for an answer that does not
 * read, `failed` where the request did not go through, and the word the signal was ended with,
 * `no_answer` where it has none. `refused` says that Discord answered, and did not do what was
 * asked: where it is false, nothing says that it was not done, unless `unasked` says that
 * Discord was never asked.
 */
export interface DiscordRefusal {
  readonly ok: false;
  readonly why: string;
  readonly refused: boolean;
  /**
   * Nothing was done, and that is known: the call ended with no request of its own under way,
   * never asked or refused for a limit that was then waited out, or the calls ask nothing more
   * (`DiscordClient.end`). Left out wherever a request went unanswered.
   */
  readonly unasked?: true | undefined;
  /**
   * The seconds Discord asks to be left alone, wherever it refused for a limit and only there:
   * for `ratelimited`, and for a limit Discord numbers and the source names (`slowmode`,
   * `write_limit`, `direct_conversations_too_fast`).
   */
  readonly after?: number | undefined;
}

/**
 * The names of Discord's numbers that refuse whatever is asked, for now, and say nothing of it:
 * the door before Discord blocks the request, Discord is overloaded, or it switched a feature
 * off for a while.
 */
const PASSES: ReadonlySet<string> = new Set(["request_blocked", "overloaded", "disabled_for_now"]);

/**
 * Whether an answer says nothing of what was asked and may last all the same: a refusal that
 * carries no code of Discord's (`http_<status>`), which is none of its own, a door before it
 * say; an answer that does not read; or a number of Discord's that passes (`PASSES`). Unlike
 * what else comes to nothing for now it may last, so whoever asks again for it bounds how often.
 */
export const discordLasts = (why: string): boolean =>
  why.startsWith("http_") || why === "unreadable" || PASSES.has(why);

/**
 * Whether what a read came to is a failure that may last, whoever's it is: Discord's own
 * (`unavailable`), or what `discordLasts` names. A gathering counts these (`gatherCount`).
 */
export const discordFails = (why: string): boolean => why === "unavailable" || discordLasts(why);

/**
 * Whether what was asked of a place came to nothing for now, and may not the next time: a
 * limit Discord names, a request that did not go through or was not waited for, a failure of
 * Discord's own, a token Discord takes no more, which the account may replace, and what says
 * nothing of the place (`discordLasts`). Anything else Discord answered is its refusal of the
 * place. One notion for whoever asks Discord of a place and then leaves the place alone: a
 * read after a gap, a wake, a gathering, and the joining and the leaving of a thread.
 */
export const discordForNow = (read: DiscordRefusal): boolean =>
  read.after !== undefined ||
  !read.refused ||
  read.why === "unauthorized" ||
  read.why === "not_a_token" ||
  discordLasts(read.why);

/**
 * Whether a text is a token by its shape: one line of printable characters with no space among
 * them, three hundred at the most. Nothing else is ever put into a header or a frame.
 */
export const isDiscordToken = (token: unknown): token is string =>
  typeof token === "string" && /^[\x21-\x7e]{1,300}$/.test(token);

/**
 * Discord's numbers for what the source acts on, each by a short name of the source's own.
 * `unauthorized` is none of them: that name is a `401`'s alone, whatever the answer says with
 * it, since the calls remember it and whoever reads it takes the token for refused at every
 * call. Discord's own number for it (40001) on any other answer is one call's refusal.
 */
const CODES: Readonly<Record<number, string>> = {
  10003: "unknown_channel",
  10008: "unknown_message",
  10013: "unknown_user",
  20016: "slowmode",
  20028: "write_limit",
  30033: "thread_full",
  40003: "direct_conversations_too_fast",
  40005: "too_large",
  40006: "disabled_for_now",
  40058: "forum_channel",
  40067: "tag_required",
  40333: "request_blocked",
  50001: "missing_access",
  50003: "wrong_channel_kind",
  50006: "empty_message",
  50007: "cannot_message_user",
  50008: "not_a_text_channel",
  50013: "missing_permissions",
  50024: "wrong_channel_kind",
  50035: "invalid_form",
  50083: "thread_archived",
  50278: "no_server_in_common",
  130000: "overloaded",
  160002: "no_history_permission",
  160004: "thread_exists",
  160005: "thread_locked",
  160006: "too_many_threads",
  160007: "too_many_threads",
  200000: "blocked_by_moderation",
  200001: "blocked_name",
  240000: "blocked_link",
};

const errorSchema = z.object({
  code: z.optional(z.unknown()),
  retry_after: z.optional(z.unknown()),
  global: z.optional(z.unknown()),
});

/** A channel as Discord answers one: what the source reads of it, and nothing else. */
const channelSchema = z.object({
  id: z.string().check(z.refine(isSnowflake)),
  type: z.number(),
  guild_id: z.optional(z.unknown()),
  parent_id: z.optional(z.unknown()),
  owner_id: z.optional(z.unknown()),
  last_message_id: z.optional(z.unknown()),
  flags: z.optional(z.unknown()),
  thread_metadata: z.optional(z.unknown()),
  member: z.optional(z.unknown()),
  recipients: z.optional(z.unknown()),
  message: z.optional(z.unknown()),
});

/** A channel, or a thread, as the source goes by one: ids and what kind it is, never its name. */
export interface DiscordChannel {
  readonly id: string;
  /** Discord's number for its kind (`DISCORD_CHANNEL`). */
  readonly type: number;
  /** The server it is of; nothing for a direct conversation. */
  readonly server: string | undefined;
  /** For a thread, the channel it is under; for a channel, its category. */
  readonly parent: string | undefined;
  /** Who began a thread. */
  readonly owner: string | undefined;
  /** The id of the last message written there, where Discord says: it may name one that is gone. */
  readonly last: string | undefined;
  /** For a thread: whether it is archived, and whether it is locked. */
  readonly archived: boolean;
  readonly locked: boolean;
  /** Whether the answer names the bot as a member of the thread. */
  readonly member: boolean;
  /** For a thread it names the bot as a member of: when the bot last joined it (`join_timestamp`), in milliseconds since the epoch, where that reads. */
  readonly joined?: number | undefined;
  /**
   * Whether the bot may not view it: Discord sends such a channel over its gateway all the
   * same, with a flag that says so, and nothing it says of one but its id, its kind and what
   * it is under is to be gone by.
   */
  readonly hidden: boolean;
  /** The accounts of a direct conversation other than the bot's own. */
  readonly recipients: readonly string[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TIMESTAMP =
  /^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(?:\.([0-9]{1,9}))?(Z|[+-][0-9]{2}:[0-9]{2})$/;

/**
 * A moment as Discord writes one (ISO 8601, with a fraction of a second as long as it likes),
 * in milliseconds since the epoch; nothing for what is none.
 */
export function momentOfTimestamp(value: unknown): number | undefined {
  const read = typeof value === "string" && value.length <= 40 ? TIMESTAMP.exec(value) : null;
  if (read === null) {
    return undefined;
  }
  const [, second = "", fraction = "", zone = ""] = read;
  const at = Date.parse(`${second}.${fraction.slice(0, 3).padEnd(3, "0")}${zone}`);
  return Number.isFinite(at) && at >= 0 ? at : undefined;
}

/** Discord's flag for a channel it sends with nothing told of it, the bot not being let to view it. */
const CHANNEL_OBFUSCATED = 1 << 17;

/** A channel as the source goes by one, of what Discord answers or an event carries; nothing for what does not read. */
export function discordChannelOf(value: unknown): DiscordChannel | undefined {
  const parsed = channelSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const one = parsed.data;
  const metadata = isObject(one.thread_metadata) ? one.thread_metadata : {};
  return {
    id: one.id,
    type: one.type,
    server: snowflakeOf(one.guild_id),
    parent: snowflakeOf(one.parent_id),
    owner: snowflakeOf(one.owner_id),
    last: snowflakeOf(one.last_message_id),
    archived: metadata.archived === true,
    locked: metadata.locked === true,
    member: isObject(one.member),
    joined: isObject(one.member) ? momentOfTimestamp(one.member.join_timestamp) : undefined,
    hidden:
      typeof one.flags === "number" &&
      Number.isSafeInteger(one.flags) &&
      (one.flags & CHANNEL_OBFUSCATED) !== 0,
    recipients: (Array.isArray(one.recipients) ? one.recipients : [])
      .slice(0, 20)
      .flatMap((each) => (isObject(each) && isSnowflake(each.id) ? [each.id] : [])),
  };
}

/** What a message is sent with. */
export interface DiscordWords {
  /** The words, within `DISCORD_MESSAGE_MOST`. */
  readonly content: string;
  /** The message they answer, of the same channel: sent as a reply to it, and refused where it is gone, so that words meant for one place never stand in another. */
  readonly replyTo?: string | undefined;
  /** Whether a reply calls whoever wrote the message it answers; it does where nothing says. */
  readonly ping?: boolean | undefined;
  /**
   * A word of the sender's own for this sending, twenty-five characters at the most: asked
   * again with the same word within a few minutes, Discord answers the message it made the
   * first time and makes no second.
   */
  readonly nonce?: string | undefined;
  /** Discord's flags for a message it is sent with: no previews of links (`1 << 2`), nobody notified (`1 << 12`). */
  readonly flags?: number | undefined;
}

const NONCE = /^[A-Za-z0-9_-]{1,25}$/;
/** The most a thread's name holds, in characters. */
const NAME_MOST = 100;

/** A thread's name as Discord takes one: one line, within its bound; nothing where no word is left. */
function nameOf(name: string): string | undefined {
  const line = [...name.replaceAll(/\s+/g, " ").trim()].slice(0, NAME_MOST).join("").trim();
  return line === "" ? undefined : line;
}

/** A call as the one function takes it. */
interface Call {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  /** The path after the API's root, built from ids held to their shape. */
  readonly path: string;
  readonly query?: Readonly<Record<string, string>> | undefined;
  readonly body?: unknown;
  readonly until: AbortSignal;
  /** How long a limit on requests is waited out before the call is made, once more at the most, in milliseconds; not waited where left out. */
  readonly patience?: number | undefined;
}

/** What every call takes beside what it asks: until when, and how long a limit on requests is waited out. */
export interface DiscordAsk {
  readonly until: AbortSignal;
  /** In milliseconds: a limit on requests that ends within it is waited out and the call made, once more at the most. Left out, a limit is answered as `ratelimited` at once. */
  readonly patience?: number | undefined;
}

type Taken = { readonly ok: true; readonly json: unknown };

/** What Discord asks of a bot's requests is counted by route: the method and the path, with every id but that of the channel or the server it is under left out. */
function routeOf(method: string, path: string): string {
  const [, top, first, ...rest] = path.split("/");
  return `${method} /${top ?? ""}/${first ?? ""}/${rest.map((part) => (isSnowflake(part) ? ":id" : part)).join("/")}`;
}

/** Why a call came to nothing for a limit on requests that Discord gives no number of its own. */
const LIMITED = "ratelimited";
/** The longest a limit on requests is held to, whatever a header says: an hour. */
const HELD_MOST_MS = 60 * 60_000;
/** How long a limit is held where Discord names one and no number that reads. */
const HELD_UNSAID_MS = 1000;
/**
 * How long every route is held by a refusal for a limit that is none of the answers Discord
 * refuses a route or the bot with, and names no wait: no body that says how long or whose, no
 * number of Discord's own for a limit, and no header that says whose limit it is. What stands
 * before Discord answers so, or Discord itself for an address that asked too much of what it
 * refuses, and such a refusal is of no one route.
 */
const HELD_FOREIGN_MS = 60_000;
/** How many routes a limit is remembered for: past that, those that are over are let go. */
const ROUTES_MOST = 500;

const secondsOf = (value: unknown): number | undefined => {
  const seconds =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[0-9]{1,9}(\.[0-9]{1,6})?$/.test(value.trim())
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
};

/** Waits so long by a timer of the process, or less where the signal ends the wait: for a host that has no wait of its own. */
const timerOf = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const over = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", over);
      resolve();
    };
    const timer = setTimeout(over, ms);
    signal.addEventListener("abort", over, { once: true });
  });

/** What the calls are made through: the host's own request, and its wait and its clock where it has them. */
export type DiscordHost = Pick<WakeHost, "fetch"> & Partial<Pick<WakeHost, "wait" | "now">>;

/** The calls the source makes of Discord, each answered as what it read or as why it read nothing. */
export interface DiscordClient {
  /** The address of the gateway, and how many sessions the bot may still begin: `resetAfter` in milliseconds. */
  gateway(ask: DiscordAsk): Promise<
    | {
        readonly ok: true;
        readonly url: string;
        readonly remaining: number | undefined;
        readonly total: number | undefined;
        readonly resetAfter: number | undefined;
      }
    | DiscordRefusal
  >;
  /** The bot's own account. */
  me(ask: DiscordAsk): Promise<{ readonly ok: true; readonly id: string } | DiscordRefusal>;
  /** The servers the bot is in, by their ids, as Discord lists them: the first two hundred. */
  servers(
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly servers: readonly string[] } | DiscordRefusal>;
  /** A channel or a thread, by its id. */
  channel(
    id: string,
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly channel: DiscordChannel } | DiscordRefusal>;
  /** The messages of a channel or a thread, the newest first as Discord answers them, each as it came: read one at a time by `discordMessageOf`. One of `before`, `after` and `around` at the most. */
  messages(
    channel: string,
    asked: {
      readonly limit?: number | undefined;
      readonly before?: string | undefined;
      readonly after?: string | undefined;
      readonly around?: string | undefined;
    },
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly messages: readonly unknown[] } | DiscordRefusal>;
  /** One message of a channel, as it came. */
  message(
    channel: string,
    id: string,
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly message: unknown } | DiscordRefusal>;
  /** Sends words to a channel, a thread or a direct conversation: the id of the message made, and the message as it came. */
  send(
    channel: string,
    words: DiscordWords,
    ask: DiscordAsk,
  ): Promise<
    { readonly ok: true; readonly id: string; readonly message: unknown } | DiscordRefusal
  >;
  /** Begins a thread under a message of a channel: the thread has the message's id. */
  threadFrom(
    channel: string,
    message: string,
    thread: { readonly name: string; readonly archiveAfter?: DiscordArchiveAfter | undefined },
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly channel: DiscordChannel } | DiscordRefusal>;
  /** Begins a thread of a channel under no message: one everyone of the channel sees, or a private one, which only its members and whoever manages threads see. */
  thread(
    channel: string,
    thread: {
      readonly name: string;
      readonly private: boolean;
      /** Whether the channel is an announcement channel, whose threads are a kind of their own: by Discord's documentation a thread has the kind of the channel it is under. */
      readonly announcement?: boolean | undefined;
      /** For a private one: whether its members may add others. */
      readonly invitable?: boolean | undefined;
      readonly archiveAfter?: DiscordArchiveAfter | undefined;
    },
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly channel: DiscordChannel } | DiscordRefusal>;
  /** Begins a post of a forum, which is a thread with its first message: the thread, and the id of that message. */
  post(
    forum: string,
    post: { readonly name: string; readonly content: string },
    ask: DiscordAsk,
  ): Promise<
    | { readonly ok: true; readonly channel: DiscordChannel; readonly message: string | undefined }
    | DiscordRefusal
  >;
  /** Has the bot join a thread, and leave one. */
  join(thread: string, ask: DiscordAsk): Promise<{ readonly ok: true } | DiscordRefusal>;
  leave(thread: string, ask: DiscordAsk): Promise<{ readonly ok: true } | DiscordRefusal>;
  /** Adds an account to a thread. */
  add(
    thread: string,
    account: string,
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true } | DiscordRefusal>;
  /** Shows the bot as typing in a channel, for the ten seconds Discord shows it. */
  typing(channel: string, ask: DiscordAsk): Promise<{ readonly ok: true } | DiscordRefusal>;
  /** The direct conversation with an account: made where there was none. */
  direct(
    account: string,
    ask: DiscordAsk,
  ): Promise<{ readonly ok: true; readonly channel: DiscordChannel } | DiscordRefusal>;
  /** The threads of a server that are not archived, and those of them the bot is a member of. */
  threads(
    server: string,
    ask: DiscordAsk,
  ): Promise<
    | {
        readonly ok: true;
        readonly threads: readonly DiscordChannel[];
        readonly joined: readonly string[];
      }
    | DiscordRefusal
  >;
  /**
   * How far Discord's clock is ahead of the machine's, in milliseconds, by the latest answer of
   * its that said the moment it was sent at (`clockAheadOf`): what a read between two moments
   * sets them by (ADR-0325). Nothing while no answer said one.
   */
  ahead(): number | undefined;
  /**
   * Has the calls ask nothing more: the source ended them, since the account keeps their token
   * no more or keeps another, after the wait that follows a refusal of Discord's for good, or
   * as its own run ends. Every call from then on, one that waits a limit out among them,
   * answers `no_token` with no request made, or as before where it asked nothing already:
   * `unauthorized` where Discord had refused the token, `not_a_token` where it is none by its
   * shape.
   */
  end(): void;
}

/** What whoever makes the calls is told of them. */
export interface DiscordHeardOf {
  /**
   * Discord refused the token (a `401`): said once, at the first such answer. The calls ask
   * nothing more from then on, since every such answer counts against the bot.
   */
  unauthorized?(): void;
}

const NOT_AN_ID: DiscordRefusal = { ok: false, why: "not_an_id", refused: true };

/**
 * The calls of one bot, by its token. One client keeps what Discord said of its limits on
 * requests, by route and for all of them, so a source makes one for as long as it listens with
 * that token and a command one for itself. The token is held to what a header takes before
 * anything is asked, and stands in the `authorization` header alone. A token Discord refused
 * once is asked nothing more with: each later call answers `unauthorized` with no request.
 */
export function discordClient(
  host: DiscordHost,
  token: string,
  heard: DiscordHeardOf = {},
): DiscordClient {
  const now = (): number => host.now?.() ?? Date.now();
  const pause = (ms: number, signal: AbortSignal): Promise<void> =>
    host.wait === undefined ? timerOf(ms, signal) : host.wait(ms, signal);
  /** Until when Discord asked to be left alone, and by which name it refused: by all calls, and by those of a route. */
  interface Held {
    readonly until: number;
    readonly why: string;
  }
  const NOT_HELD: Held = { until: 0, why: LIMITED };
  let all = NOT_HELD;
  const routes = new Map<string, Held>();
  const later = (one: Held, other: Held): Held => (other.until > one.until ? other : one);
  const hold = (route: string | undefined, ms: number, why: string = LIMITED): void => {
    const held = { until: now() + Math.min(HELD_MOST_MS, Math.max(0, Math.ceil(ms))), why };
    if (route === undefined) {
      all = later(all, held);
      return;
    }
    if (!routes.has(route) && routes.size >= ROUTES_MOST) {
      // Room is made by what is over, then by the hold that ends soonest: never by letting all
      // of them go, which would ask Discord past every limit it named.
      const at = now();
      let soonest: { readonly name: string; readonly until: number } | undefined;
      for (const [name, one] of routes) {
        if (one.until <= at) {
          routes.delete(name);
        } else if (soonest === undefined || one.until < soonest.until) {
          soonest = { name, until: one.until };
        }
      }
      if (routes.size >= ROUTES_MOST && soonest !== undefined) {
        routes.delete(soonest.name);
      }
    }
    routes.set(route, later(routes.get(route) ?? NOT_HELD, held));
  };
  /** Why the calls ask nothing more, once they do not: Discord refused the token, or the source ended the calls. */
  let over: DiscordRefusal | undefined;
  /** How far Discord's clock was ahead of the machine's at the latest answer that said its moment. */
  let ahead: number | undefined;

  const call = async (asked: Call): Promise<Taken | DiscordRefusal> => {
    const { until } = asked;
    // A token that is no line of printable characters is no token: a header is never made of it.
    if (!isDiscordToken(token)) {
      return { ok: false, why: "not_a_token", refused: true };
    }
    const route = routeOf(asked.method, asked.path);
    const query =
      asked.query === undefined || Object.keys(asked.query).length === 0
        ? ""
        : `?${new URLSearchParams(asked.query).toString()}`;
    let patience = Math.max(0, asked.patience ?? 0);
    // How many times Discord was asked: a limit it answers with is waited out once.
    let calls = 0;
    for (;;) {
      if (over !== undefined) {
        return over;
      }
      if (until.aborted) {
        // Ended with no request under way: Discord was not asked, or what it answered was a
        // limit that was then waited out. Nothing was done, and the answer says so.
        return { ok: false, why: endedBy(until), refused: false, unasked: true };
      }
      // Discord said when it takes this call again: asked before that, it would only refuse,
      // and a bot that goes on asking is shut out for longer.
      const holding = later(all, routes.get(route) ?? NOT_HELD);
      const held = holding.until - now();
      if (held > 0) {
        if (held > patience) {
          // By the name Discord refused with when it said so: the same limit is the same word.
          return { ok: false, why: holding.why, refused: true, after: Math.ceil(held / 1000) };
        }
        patience -= held;
        await pause(held, until);
        const left = holding.until - now();
        if (until.aborted && left > 0 && over === undefined) {
          // The wait for the limit ended first: the limit refused the call, as it does whoever
          // does not wait, and nothing was sent.
          return { ok: false, why: holding.why, refused: true, after: Math.ceil(left / 1000) };
        }
        continue;
      }
      calls += 1;
      let answered:
        | {
            readonly status: number | undefined;
            readonly headers: { get(name: string): string | null } | undefined;
            readonly json: unknown;
          }
        | typeof ENDED;
      try {
        answered = await unlessEnded(
          until,
          host
            .fetch(`${API}${asked.path}${query}`, {
              method: asked.method,
              headers: {
                authorization: `Bot ${token}`,
                "user-agent": USER_AGENT,
                ...(asked.body === undefined
                  ? {}
                  : { "content-type": "application/json; charset=utf-8" }),
              },
              ...(asked.body === undefined ? {} : { body: JSON.stringify(asked.body) }),
              signal: until,
            })
            .then(async (one) => ({
              status: one.status,
              headers: one.headers,
              // An answer with nothing in it, as one that only says it was done, reads as nothing.
              json: await one.json().catch(() => undefined),
            })),
        );
      } catch {
        return { ok: false, why: until.aborted ? endedBy(until) : "failed", refused: false };
      }
      if (answered === ENDED) {
        return { ok: false, why: endedBy(until), refused: false };
      }
      const { status, headers, json } = answered;
      // Whatever it answered, it said when: the latest such moment is what the clocks are told apart by.
      ahead = clockAheadOf(headers, now()) ?? ahead;
      const error = errorSchema.safeParse(json);
      const said = error.success ? error.data : {};
      const code =
        typeof said.code === "number" && Number.isSafeInteger(said.code) && said.code >= 0
          ? said.code
          : undefined;
      const limited =
        status === 429 || (status === undefined && secondsOf(said.retry_after) !== undefined);
      if (limited) {
        // A limit Discord numbers, of a channel's slow mode say, is said by the source's name
        // for that number: it is waited out the same, and whoever asked reads which it was.
        const why = (code === undefined ? undefined : CODES[code]) ?? LIMITED;
        const seconds = Math.max(
          secondsOf(said.retry_after) ?? 0,
          secondsOf(headers?.get("retry-after")) ?? 0,
        );
        // None of the answers Discord refuses a route or the bot for a limit with: no body that
        // says how long or whose, no number of Discord's own for a limit, and no header that
        // says whose limit it is. It is of no one route. The number 0 is no limit's: Discord
        // writes it where it has none to give, in what it answers an address it shuts out too.
        const foreign =
          status === 429 &&
          !(isObject(json) && ("retry_after" in json || "global" in json)) &&
          (code === undefined || code === 0) &&
          (headers?.get("x-ratelimit-scope") ?? null) === null &&
          (headers?.get("x-ratelimit-global") ?? null) === null;
        const ms =
          seconds > 0 ? Math.ceil(seconds * 1000) : foreign ? HELD_FOREIGN_MS : HELD_UNSAID_MS;
        const everything =
          foreign ||
          said.global === true ||
          headers?.get("x-ratelimit-global") === "true" ||
          headers?.get("x-ratelimit-scope") === "global";
        hold(everything ? undefined : route, ms, why);
        // Waited out above, where it ends within what the caller waits, and asked once more.
        if (calls === 1 && ms <= patience) {
          continue;
        }
        return {
          ok: false,
          why,
          refused: true,
          after: Math.ceil(Math.min(HELD_MOST_MS, ms) / 1000),
        };
      }
      // The last call the route takes for now: the next waits until Discord says it takes one again.
      if (headers?.get("x-ratelimit-remaining") === "0") {
        const after = secondsOf(headers.get("x-ratelimit-reset-after"));
        if (after !== undefined && after > 0) {
          hold(route, after * 1000);
        }
      }
      if (status === undefined) {
        // A host that says no status: an answer that is an error's alone is one.
        return code !== undefined && isObject(json) && !("id" in json) && "message" in json
          ? { ok: false, why: CODES[code] ?? `discord_${code}`, refused: true }
          : { ok: true, json };
      }
      if (status >= 200 && status < 300) {
        return { ok: true, json };
      }
      if (status === 401) {
        // Remembered: a token Discord refused is refused at every call, and each one asked
        // counts against the bot. Whoever made the calls is told once.
        const first = over === undefined;
        over ??= { ok: false, why: "unauthorized", refused: true };
        if (first) {
          try {
            heard.unauthorized?.();
          } catch {
            // What whoever listens does with it is none of the call's.
          }
        }
        return { ok: false, why: "unauthorized", refused: true };
      }
      if (status >= 400 && status < 500) {
        return {
          ok: false,
          why:
            code === undefined || code === 0
              ? `http_${status}`
              : (CODES[code] ?? `discord_${code}`),
          refused: true,
        };
      }
      // A failure of Discord's own: nothing says whether what was asked was done.
      return {
        ok: false,
        why: status >= 500 && status < 600 ? "unavailable" : `http_${status}`,
        refused: false,
      };
    }
  };

  const UNREADABLE: DiscordRefusal = { ok: false, why: "unreadable", refused: false };
  const channelBy = async (
    asked: Call,
  ): Promise<{ readonly ok: true; readonly channel: DiscordChannel } | DiscordRefusal> => {
    const answer = await call(asked);
    if (!answer.ok) {
      return answer;
    }
    const channel = discordChannelOf(answer.json);
    return channel === undefined ? UNREADABLE : { ok: true, channel };
  };
  const done = async (asked: Call): Promise<{ readonly ok: true } | DiscordRefusal> => {
    const answer = await call(asked);
    return answer.ok ? { ok: true } : answer;
  };

  return {
    ahead: () => ahead,
    end() {
      over ??= { ok: false, why: "no_token", refused: false, unasked: true };
    },
    async gateway(ask) {
      const answer = await call({ method: "GET", path: "/gateway/bot", ...ask });
      if (!answer.ok) {
        return answer;
      }
      const json = isObject(answer.json) ? answer.json : {};
      const limit = isObject(json.session_start_limit) ? json.session_start_limit : {};
      const count = (value: unknown): number | undefined =>
        typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
      return typeof json.url !== "string" || json.url.length > 2000
        ? UNREADABLE
        : {
            ok: true,
            url: json.url,
            remaining: count(limit.remaining),
            total: count(limit.total),
            resetAfter: count(limit.reset_after),
          };
    },
    async me(ask) {
      const answer = await call({ method: "GET", path: "/users/@me", ...ask });
      if (!answer.ok) {
        return answer;
      }
      const id = isObject(answer.json) ? snowflakeOf(answer.json.id) : undefined;
      return id === undefined ? UNREADABLE : { ok: true, id };
    },
    async servers(ask) {
      const answer = await call({ method: "GET", path: "/users/@me/guilds", ...ask });
      if (!answer.ok) {
        return answer;
      }
      return Array.isArray(answer.json)
        ? {
            ok: true,
            servers: answer.json
              .slice(0, 200)
              .flatMap((one) => (isObject(one) && isSnowflake(one.id) ? [one.id] : [])),
          }
        : UNREADABLE;
    },
    async channel(id, ask) {
      return isSnowflake(id)
        ? channelBy({ method: "GET", path: `/channels/${id}`, ...ask })
        : NOT_AN_ID;
    },
    async messages(channel, asked, ask) {
      const around = [asked.before, asked.after, asked.around].filter((one) => one !== undefined);
      if (!isSnowflake(channel) || around.length > 1 || !around.every(isSnowflake)) {
        return NOT_AN_ID;
      }
      const limit = Math.min(
        DISCORD_READ_MOST,
        Math.max(1, Math.floor(asked.limit ?? DISCORD_READ_MOST)),
      );
      const answer = await call({
        method: "GET",
        path: `/channels/${channel}/messages`,
        query: {
          limit: String(Number.isFinite(limit) ? limit : DISCORD_READ_MOST),
          ...(asked.before === undefined ? {} : { before: asked.before }),
          ...(asked.after === undefined ? {} : { after: asked.after }),
          ...(asked.around === undefined ? {} : { around: asked.around }),
        },
        ...ask,
      });
      if (!answer.ok) {
        return answer;
      }
      return Array.isArray(answer.json)
        ? { ok: true, messages: answer.json.slice(0, DISCORD_READ_MOST) }
        : UNREADABLE;
    },
    async message(channel, id, ask) {
      if (!isSnowflake(channel) || !isSnowflake(id)) {
        return NOT_AN_ID;
      }
      const answer = await call({
        method: "GET",
        path: `/channels/${channel}/messages/${id}`,
        ...ask,
      });
      if (!answer.ok) {
        return answer;
      }
      return isObject(answer.json) ? { ok: true, message: answer.json } : UNREADABLE;
    },
    async send(channel, words, ask) {
      if (!isSnowflake(channel) || (words.replyTo !== undefined && !isSnowflake(words.replyTo))) {
        return NOT_AN_ID;
      }
      if (words.content.trim() === "") {
        return { ok: false, why: "no_words", refused: true };
      }
      if (words.content.length > DISCORD_MESSAGE_MOST) {
        return { ok: false, why: "too_long", refused: true };
      }
      if (words.nonce !== undefined && !NONCE.test(words.nonce)) {
        return { ok: false, why: "not_a_nonce", refused: true };
      }
      const answer = await call({
        method: "POST",
        path: `/channels/${channel}/messages`,
        body: {
          content: words.content,
          // Said in so many words, whatever Discord would take where nothing is said: the
          // words call whom they name, and a reply calls whoever it answers unless told not to.
          allowed_mentions: {
            parse: ["users", "roles", "everyone"],
            replied_user: words.ping !== false,
          },
          ...(words.replyTo === undefined
            ? {}
            : // Said in so many words, as Discord has it where nothing is said: a reply whose
              // message is gone is refused, and never made a message of the channel in its place.
              { message_reference: { message_id: words.replyTo, fail_if_not_exists: true } }),
          ...(words.nonce === undefined ? {} : { nonce: words.nonce, enforce_nonce: true }),
          ...(words.flags === undefined ? {} : { flags: words.flags }),
        },
        ...ask,
      });
      if (!answer.ok) {
        return answer;
      }
      const id = isObject(answer.json) ? snowflakeOf(answer.json.id) : undefined;
      return id === undefined ? UNREADABLE : { ok: true, id, message: answer.json };
    },
    async threadFrom(channel, message, thread, ask) {
      if (!isSnowflake(channel) || !isSnowflake(message)) {
        return NOT_AN_ID;
      }
      const name = nameOf(thread.name);
      return name === undefined
        ? { ok: false, why: "no_name", refused: true }
        : channelBy({
            method: "POST",
            path: `/channels/${channel}/messages/${message}/threads`,
            body: {
              name,
              ...(thread.archiveAfter === undefined
                ? {}
                : { auto_archive_duration: thread.archiveAfter }),
            },
            ...ask,
          });
    },
    async thread(channel, thread, ask) {
      if (!isSnowflake(channel)) {
        return NOT_AN_ID;
      }
      const name = nameOf(thread.name);
      return name === undefined
        ? { ok: false, why: "no_name", refused: true }
        : channelBy({
            method: "POST",
            path: `/channels/${channel}/threads`,
            body: {
              name,
              // Said in so many words: where nothing is said Discord makes a private one.
              type: thread.private
                ? DISCORD_CHANNEL.privateThread
                : thread.announcement === true
                  ? DISCORD_CHANNEL.announcementThread
                  : DISCORD_CHANNEL.publicThread,
              ...(thread.private && thread.invitable !== undefined
                ? { invitable: thread.invitable }
                : {}),
              ...(thread.archiveAfter === undefined
                ? {}
                : { auto_archive_duration: thread.archiveAfter }),
            },
            ...ask,
          });
    },
    async post(forum, post, ask) {
      if (!isSnowflake(forum)) {
        return NOT_AN_ID;
      }
      const name = nameOf(post.name);
      if (name === undefined) {
        return { ok: false, why: "no_name", refused: true };
      }
      if (post.content.trim() === "") {
        return { ok: false, why: "no_words", refused: true };
      }
      if (post.content.length > DISCORD_MESSAGE_MOST) {
        return { ok: false, why: "too_long", refused: true };
      }
      const answer = await call({
        method: "POST",
        path: `/channels/${forum}/threads`,
        body: {
          name,
          message: {
            content: post.content,
            allowed_mentions: { parse: ["users", "roles", "everyone"] },
          },
        },
        ...ask,
      });
      if (!answer.ok) {
        return answer;
      }
      const channel = discordChannelOf(answer.json);
      const first = isObject(answer.json) ? answer.json.message : undefined;
      return channel === undefined
        ? UNREADABLE
        : { ok: true, channel, message: isObject(first) ? snowflakeOf(first.id) : undefined };
    },
    async join(thread, ask) {
      return isSnowflake(thread)
        ? done({ method: "PUT", path: `/channels/${thread}/thread-members/@me`, ...ask })
        : NOT_AN_ID;
    },
    async leave(thread, ask) {
      return isSnowflake(thread)
        ? done({ method: "DELETE", path: `/channels/${thread}/thread-members/@me`, ...ask })
        : NOT_AN_ID;
    },
    async add(thread, account, ask) {
      return isSnowflake(thread) && isSnowflake(account)
        ? done({ method: "PUT", path: `/channels/${thread}/thread-members/${account}`, ...ask })
        : NOT_AN_ID;
    },
    async typing(channel, ask) {
      return isSnowflake(channel)
        ? done({ method: "POST", path: `/channels/${channel}/typing`, ...ask })
        : NOT_AN_ID;
    },
    async direct(account, ask) {
      return isSnowflake(account)
        ? channelBy({
            method: "POST",
            path: "/users/@me/channels",
            body: { recipient_id: account },
            ...ask,
          })
        : NOT_AN_ID;
    },
    async threads(server, ask) {
      if (!isSnowflake(server)) {
        return NOT_AN_ID;
      }
      const answer = await call({
        method: "GET",
        path: `/guilds/${server}/threads/active`,
        ...ask,
      });
      if (!answer.ok) {
        return answer;
      }
      const json = isObject(answer.json) ? answer.json : undefined;
      if (json === undefined || !Array.isArray(json.threads)) {
        return UNREADABLE;
      }
      return {
        ok: true,
        threads: json.threads.slice(0, 1000).flatMap((one) => {
          const thread = discordChannelOf(one);
          return thread === undefined ? [] : [thread];
        }),
        joined: (Array.isArray(json.members) ? json.members : [])
          .slice(0, 1000)
          .flatMap((one) => (isObject(one) && isSnowflake(one.id) ? [one.id] : [])),
      };
    },
  };
}
