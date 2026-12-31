import { randomUUID } from "node:crypto";
import { lineToRun } from "../cli/to-run.js";
import { discordClientOf } from "./discord-gateway.js";
import { discordKnew } from "./discord-kept.js";
import {
  type DiscordMessage,
  discordAccountsAmong,
  discordAccountsOf,
  discordMessageOf,
  discordPlaceOf,
  discordSaidOf,
  discordWriterOf,
} from "./discord-message.js";
import {
  DISCORD_BOT_TOKEN,
  DISCORD_CHANNEL,
  DISCORD_MESSAGE_MOST,
  DISCORD_MESSAGES_DEFAULT,
  DISCORD_MESSAGES_MOST,
  DISCORD_READ_MOST,
  type DiscordAsk,
  type DiscordChannel,
  type DiscordClient,
  type DiscordRefusal,
  discordClient,
  isDiscordThread,
  isForum,
  isSnowflake,
  snowflakeBefore,
} from "./discord-rest.js";
import { discordTypingOf } from "./discord-status.js";
import { wakeTextOf } from "./message.js";
import {
  asItIs,
  carriedOf,
  cutSaid,
  furtherThan,
  MAX_BEFORE_MOST,
  partsOf,
  stretchOf,
} from "./messenger-words.js";
import { NO_WRITERS, type Writers, writersOf } from "./messenger-writers.js";
import type { WakeAccount, WakeHost, WakePart, WakeRead, WakeSaid, WakeSource } from "./types.js";

// How an agent account writes and reads at Discord by its own command (ADR-0192, ADR-0326):
// `sayOf` and `readOf`, the `say` and the `read` of the `discord` wake source. A place is named
// as a wake's key names it after the source's name, by ids alone: a channel, a direct
// conversation or a thread by itself, or a channel and after it a thread of it or the message
// of it that is answered. Words longer than Discord holds in a message go as several, cut where
// a reader would cut them; a thread is opened where the account asks for one by a name. What
// Discord answers is data: read by schema, bounded, never run, and nothing it writes in words
// reaches a line of the source's. Written from Discord's documentation of its messages and its
// threads, and tested against invented answers; what of it was seen at Discord is in the spec.

/** The most one sending takes, in characters: what one takes at Slack, so that words written for one messenger go at the other. */
export const DISCORD_SAY_MOST = 12_000;
/** In how many messages one sending goes at the most: what twelve thousand characters come to, cut as they are here, and one to spare. */
export const DISCORD_PARTS_MOST = 10;
/** How near the end of what a message holds a line's end, or a space, is cut at, in characters. */
const CUT_NEAR = 500;
/** How far the cut of a message that is full backs off, in characters, to keep a mark or an address whole. */
const BACK_OFF_MOST = 300;
/** What opens and closes a block of code, as Discord reads Markdown. */
const FENCE = "```";
/** How long a limit on requests is waited out for one call, in milliseconds: the parts of one sending go within Discord's count of a channel's messages. */
const PATIENCE_MS = 15_000;
/** The longest a message at Discord is, in characters, its words with what it embeds: what a read that is asked for them whole prints of one. */
const DISCORD_WHOLE_MOST = 10_000;
/** The most a read prints, in characters, and how many of the messages written since a sending shows. */
const MAX_READ_LENGTH = 12_000;
const MAX_SINCE = 5;
/** How many times one read asks Discord for messages, where what came is not all someone's words. */
const READS_MOST = 3;
/** How many of the accounts the words name are added to a private thread, and the most a thread's name holds. */
const MAX_ADDED = 20;
const NAME_MOST = 100;

type Host = Parameters<NonNullable<WakeSource["say"]>>[0] &
  // Whoever runs the source has these besides. The account's own command has what the source
  // keeps alone, as the runner last wrote it, and only where it runs at the desk or under it.
  Partial<Pick<WakeHost, "kept" | "wait" | "now">>;
type SayOptions = Parameters<NonNullable<WakeSource["say"]>>[2];
type ReadOptions = Parameters<NonNullable<WakeSource["read"]>>[2];
/** What makes a command of the console one the account runs next: every sentence of the source's that names one is made where it is at hand. */
type Line = NonNullable<SayOptions["line"]>;

/**
 * The calls of the bot. Where the source listens, inside the runner, they are the calls it
 * listens with: one client keeps what Discord said of the bot's limits, whoever asked. In the
 * account's own command nothing listens, and the calls are made with the token the account
 * keeps now. Nothing where it keeps none.
 */
async function callsOf(host: Host): Promise<DiscordClient | undefined> {
  const held = host.kept === undefined ? undefined : discordClientOf(host.kept);
  if (held !== undefined) {
    return held;
  }
  const token = await host.secret(DISCORD_BOT_TOKEN);
  return token === undefined ? undefined : discordClient(host, token);
}

/** Code in the words, as Discord reads it: a block, from three backticks to the next three, or a span, from one or two to as many again. */
interface Code {
  /** Where what opens it begins, where what it holds begins, and where what closes it begins and ends: the end of the words for a block nothing closes. */
  readonly start: number;
  readonly body: number;
  readonly close: number;
  readonly end: number;
  /** What opens it again in the next message: a block's fence with the language it named, or a span's backticks. */
  readonly opens: string;
  readonly span: boolean;
}

/** What of the words is shown as it is written, so that no name in it calls anyone: code, and what stands behind a backslash, by where the backslash is. */
interface Shown {
  readonly code: readonly Code[];
  readonly escapes: readonly number[];
}

/**
 * What of the words is shown as it is written, in one reading from their start, by which they
 * are cut and by which a private thread's members are found. Outside code a backslash takes the
 * character after it, so that a backtick written to be shown opens nothing; inside code nothing
 * does. Three backticks open a block, which the next three close, and a word directly after
 * them, alone on its line, is the language Discord colours the block by. One or two open a span
 * where as many stand again, over a line's end too, but not over a line that begins with three,
 * which is a block whatever stands before it: a backtick left alone before a block is a
 * character like any other, and never the beginning of code that takes the block's fence in.
 */
function asWrittenIn(text: string): Shown {
  const code: Code[] = [];
  const escapes: number[] = [];
  const reading = /\\\S|```|(`{1,2})(?:(?!\n[ \t>]*```)[\s\S])*?[^`]\1(?!`)/g;
  for (let found = reading.exec(text); found !== null; found = reading.exec(text)) {
    const start = found.index;
    const ticks = found[1];
    if (ticks !== undefined) {
      const end = reading.lastIndex;
      const body = start + ticks.length;
      code.push({ start, body, close: end - ticks.length, end, opens: ticks, span: true });
      continue;
    }
    if (found[0] !== FENCE) {
      escapes.push(start);
      continue;
    }
    const inside = start + FENCE.length;
    // A line of a pipe may end with a carriage return before its break: the language is the
    // word before either.
    const language = /^[A-Za-z0-9_+#.-]{1,24}(?=\r?\n)/.exec(text.slice(inside, inside + 26))?.[0];
    const body =
      language === undefined
        ? inside
        : inside + language.length + (text.charCodeAt(inside + language.length) === 0x0d ? 2 : 1);
    const next = text.indexOf(FENCE, body);
    const close = next === -1 ? text.length : next;
    const end = next === -1 ? text.length : next + FENCE.length;
    code.push({ start, body, close, end, opens: `${FENCE}${language ?? ""}\n`, span: false });
    reading.lastIndex = end;
  }
  return { code, escapes };
}

/**
 * What Discord reads as one thing, and as nothing once it is cut in two: the name of an account
 * or a role, a channel, an emoji of a server, a moment, a command. Which digits are the id each
 * but a moment carries is said by the calls' own rule alone (`markAt`), and by no count here.
 */
const MARK =
  /<(?:@[!&]?([0-9]{1,24})|#([0-9]{1,24})|a?:[A-Za-z0-9_]{2,32}:([0-9]{1,24})|t:-?[0-9]{1,13}(?::[tTdDfFR])?|\/[^<>\n]{1,100}:([0-9]{1,24}))>/y;
/** The mark of Discord's that begins at a place, whole: nothing where none does, or where what it carries is no id (`isSnowflake`), so that nothing is an id here and none to the calls. */
function markAt(text: string, at: number): string | undefined {
  MARK.lastIndex = at;
  const found = MARK.exec(text);
  if (found === null) {
    return undefined;
  }
  const id = found[1] ?? found[2] ?? found[3] ?? found[4];
  return id === undefined || isSnowflake(id) ? found[0] : undefined;
}
/** The names that call without an id: everyone of the channel, and everyone who is there. */
const EVERYONE = ["@everyone", "@here"];
const GLYPHS = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * Where what a cut at a place would break begins, for each thing it would: a span of code, a
 * backslash with what it shows, a mark of Discord's, a name that calls everyone, and backticks
 * in a row, which are read by how many they are. Broken, the first two let a name in them call,
 * and the others call nobody they were written to call.
 */
function brokenAt(text: string, shown: Shown, at: number): number[] {
  const starts = shown.code
    .filter((one) => one.span && one.start < at && at < one.end)
    .map((one) => one.start);
  if (shown.escapes.includes(at - 1)) {
    starts.push(at - 1);
  }
  const mark = text.lastIndexOf("<", at - 1);
  if (mark !== -1 && mark + (markAt(text, mark)?.length ?? 0) > at) {
    starts.push(mark);
  }
  for (const name of EVERYONE) {
    const start = text.lastIndexOf(name, at - 1);
    if (start !== -1 && start + name.length > at) {
      starts.push(start);
    }
  }
  if (text.charCodeAt(at) === 0x60 && text.charCodeAt(at - 1) === 0x60) {
    let start = at - 1;
    while (text.charCodeAt(start - 1) === 0x60) {
      start -= 1;
    }
    starts.push(start);
  }
  return starts;
}

/** Where a message is full, between two characters: never inside the pair that is one. */
function hardAt(text: string, limit: number): number {
  const last = text.charCodeAt(limit - 1);
  return last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit;
}

/**
 * Where a message that is full ends, with no line's end and no space near: at the place it is
 * full, moved back to before whatever would be cut in two there (`brokenAt`), where that began
 * within what the cut backs off. An address is kept whole so too, since half of one leads
 * elsewhere; and so is what one glyph is made of, a face with its colour or a letter with its
 * accent. Never back to where the message began.
 */
function fullAt(text: string, shown: Shown, from: number, limit: number): number {
  let end = limit;
  const address = Math.max(
    text.lastIndexOf("https://", end - 1),
    text.lastIndexOf("http://", end - 1),
  );
  if (
    address > from &&
    end - address <= BACK_OFF_MOST &&
    end < text.length &&
    !/[\s<>]/.test(text.slice(address, end + 1))
  ) {
    // With the angle bracket before it, where one keeps Discord from previewing the address.
    end = address - 1 > from && text.charCodeAt(address - 1) === 0x3c ? address - 1 : address;
  }
  // Before one thing may be within another, a name behind a backslash say: until nothing moves.
  for (let last = -1; last !== end; ) {
    last = end;
    end = Math.min(
      end,
      ...brokenAt(text, shown, end).filter(
        (start) => start > from && last - start <= BACK_OFF_MOST,
      ),
    );
    let glyph = from;
    for (const { index, segment } of GLYPHS.segment(
      text.slice(from, Math.min(text.length, end + 64)),
    )) {
      const stop = from + index + segment.length;
      if (stop > end) {
        break;
      }
      glyph = stop;
    }
    if (glyph === from) {
      // One glyph longer than a message: cut where the message is full, between two characters.
      return hardAt(text, limit);
    }
    end = glyph;
  }
  return end;
}

/**
 * Where a message ends and the next begins: at the end of a line where one is near, else at a
 * space, neither within anything a cut would break (`brokenAt`); else where the message is
 * full (`fullAt`). Where that is within a span of code too long to be kept whole, at a line's
 * end or a space of the span, where one is near: the span is closed there, and opened again.
 */
function cutAt(
  text: string,
  shown: Shown,
  from: number,
  limit: number,
): { end: number; next: number } {
  const near = Math.max(from + 1, limit - CUT_NEAR);
  /** The last such place from one on, with nothing broken there but, where one is named, the span that begins there. */
  const blankAt = (least: number, span?: number): number | undefined => {
    for (const blank of ["\n", " "]) {
      let at = text.lastIndexOf(blank, limit);
      while (at >= least) {
        if (brokenAt(text, shown, at).every((start) => start === span)) {
          return at;
        }
        at = text.lastIndexOf(blank, at - 1);
      }
    }
    return undefined;
  };
  let blank = blankAt(near);
  let end = limit;
  if (blank === undefined) {
    end = fullAt(text, shown, from, limit);
    const span = shown.code.find((one) => one.span && one.start < end && end < one.end);
    blank = span === undefined ? undefined : blankAt(near, span.start);
  }
  return blank === undefined ? { end, next: end } : { end: blank, next: blank + 1 };
}

/** One of the messages the words of a sending go as. */
export interface DiscordPart {
  /** What the message holds, within what Discord takes of one. */
  readonly content: string;
  /** Where in the words it begins, and what it begins with besides: the fence of a block of code that was open there. */
  readonly from: number;
  readonly opens: string;
}

/**
 * The words of one sending as the messages they go as (ADR-0326), each within the two thousand
 * characters Discord holds in one, counted as a text's length is, which is never fewer than
 * Discord counts. A message ends at the end of a line where one is within the last quarter of
 * it, else at a space there, else where it is full. A block of code open where a message ends
 * is closed in it and opened again in the next with its language, so that each message shows
 * as code what was written as code, and so is a span of code too long to be kept whole; one
 * that would only begin or only end there is kept whole on one side, and no message is code
 * with nothing in it. A name calls in the messages where it calls in the words, and nowhere
 * else: Discord calls whoever a message names outside code. Every message takes some of the
 * words, so the cutting ends whatever they are made of: where keeping something whole would
 * leave a message nothing, a glyph longer than a message behind the line that opens a block,
 * the words are cut where the message is full. Nothing for words that come to more messages
 * than one sending goes as.
 */
export function discordPartsOf(words: string): DiscordPart[] | undefined {
  const shown = asWrittenIn(words);
  const parts: DiscordPart[] = [];
  let from = 0;
  let opens = "";
  while (from < words.length) {
    const room = DISCORD_MESSAGE_MOST - opens.length;
    if (words.length - from <= room) {
      parts.push({ content: `${opens}${words.slice(from)}`, from, opens });
      break;
    }
    // Room is kept for the fence that closes a block, should the message end inside one.
    const limit = from + room - FENCE.length - 1;
    const begins = from;
    const fence = opens;
    /**
     * The message that ends at a place, and where the next begins. Nothing where the message
     * begins with a block and would end before anything of it: such a cut moves nothing.
     */
    const endingAt = (
      end: number,
      after: number,
    ): { content: string; next: number; reopens: string } | undefined => {
      const code = shown.code.find((one) => one.start < end && end < one.end);
      if (code === undefined) {
        return {
          content: `${fence}${words.slice(begins, end).trimEnd()}`,
          next: after,
          reopens: "",
        };
      }
      /**
       * What the message holds, closed: a block by a fence on a line of its own, a span by its
       * backticks, with a space where a backtick of what it holds would stand against them.
       */
      const closed = (kept: string): string => {
        if (!code.span) {
          return kept.endsWith("\n") ? `${kept}${FENCE}` : `${kept}\n${FENCE}`;
        }
        const held = kept.trimEnd();
        return `${held}${held.endsWith("`") ? " " : ""}${code.opens}`;
      };
      const reopens = code.span && words.charCodeAt(after) === 0x60 ? `${code.opens} ` : code.opens;
      const shows =
        words.slice(Math.max(begins, code.body), Math.min(end, code.close)).trim() !== "";
      if (!shows && begins < code.start) {
        // Within the line that opens it, or before anything it holds: the code begins the
        // next message, and with it a backslash directly before its fence with what it shows.
        // A backtick so shown, left behind with no fence against it, would close a backtick
        // left alone before it, and take the names between the two for code. Never where the
        // message begins with it: such a cut would move nothing.
        const slash = code.start - 2;
        const next = slash > begins && shown.escapes.includes(slash) ? slash : code.start;
        return { content: `${fence}${words.slice(begins, next).trimEnd()}`, next, reopens: "" };
      }
      if (end <= code.body) {
        return undefined;
      }
      const left = end <= code.close && words.slice(after, code.close).trim() !== "";
      if (!shows) {
        // Empty lines of the code alone: they make no message, and nothing opens and closes
        // around nothing.
        return left
          ? { content: "", next: after, reopens }
          : { content: "", next: code.end, reopens: "" };
      }
      const kept = words.slice(begins, Math.min(end, code.close));
      // Where nothing of it is left for the next message it ends here, by a close in place of
      // its own.
      return left
        ? { content: `${fence}${closed(kept)}`, next: after, reopens }
        : { content: `${fence}${closed(kept.trimEnd())}`, next: code.end, reopens: "" };
    };
    const near = cutAt(words, shown, from, limit);
    const full = hardAt(words, limit);
    // A cut that moves nothing gives way to the place the message is full, which is past the
    // line that opens any block: every turn takes some of the words. That place always
    // answers. `endingAt` answers nothing only where the message begins at or within the line
    // that opens a block and ends within it, a line of 29 characters at the most (the fence, a
    // language of 24 and a break of two), and a message is full no fewer than 1,967 characters
    // past where it begins (2,000, less the fence it opens with, 28 at the most, the fence that
    // closes it and its break, and one where a pair would be cut). Nothing reaches the last of
    // the three, then, and no test does. It stays as what ends the loop should a bound above
    // change: the words as they are up to that place, where a loop that took nothing would
    // never end.
    const ending = endingAt(near.end, near.next) ??
      endingAt(full, full) ?? {
        content: `${fence}${words.slice(from, full)}`,
        next: full,
        reopens: "",
      };
    const { content, reopens } = ending;
    let { next } = ending;
    // Between two messages the empty lines say nothing: outside a block they are left out.
    if (reopens === "") {
      while (words.charCodeAt(next) === 0x0a || words.charCodeAt(next) === 0x0d) {
        next += 1;
      }
    }
    if (content.trim() !== "") {
      if (parts.length === DISCORD_PARTS_MOST) {
        return undefined;
      }
      parts.push({ content, from, opens });
    }
    from = next;
    opens = reopens;
  }
  return parts.length > DISCORD_PARTS_MOST ? undefined : parts;
}

/** Where the account writes or reads, as Discord has it. */
interface Place {
  /** The channel the key names first. */
  readonly channel: string;
  /** Where messages are written and read: the channel itself, or the thread named under it. */
  readonly target: string;
  /** The thread, where the key names one under its channel, with what Discord said of it. */
  readonly thread: string | undefined;
  readonly known: DiscordChannel | undefined;
  /** The message of the channel that is answered, where the key names one outside a thread, and that message as Discord has it now. */
  readonly reply: string | undefined;
  readonly answered: DiscordMessage | undefined;
}

/** The refusals of the server's own moderation for what the words say: the same words are refused again. */
const FILTERED: ReadonlySet<string> = new Set(["blocked_by_moderation", "blocked_link"]);

/** What was asked of Discord when it refused, by which the source says what the account can do. */
type Act = "find" | "read" | "send" | "open" | "open-private" | "post";

/** Why a key names no place: that neither a thread nor a message of the channel has its second id. */
const UNKNOWN_PLACE = "unknown_place";
/**
 * Why a key names no place though a message of the channel has its id: a thread was there by it
 * and was taken away, by what is known of the thread (`thread`) or only since the last message
 * read there is none of the channel's (`seen`); or the message is Discord's own, that a thread
 * was opened, which has an id of its own (`notice`).
 */
type Gone = "thread" | "seen" | "notice";
/** Discord's number for its own message in a channel that a thread was opened there: from no message, with the thread's id, or from an older one, with an id of its own and the thread's in what it refers to. */
const THREAD_OPENED = 18;

/**
 * The place a key names. A second id is a thread where Discord answers a thread of that channel
 * by it, and a message of the channel where Discord knows no channel by it and answers a
 * message of the channel by it: a thread begun from a message has the message's id, so one name
 * serves both, and the thread is where the talk went on. Where Discord knows neither by it, a
 * thread that was taken away or an id that is another's, the key names no place
 * (`unknown_place`): nothing is ever written anywhere but where the key says, so words for a
 * thread that is gone never stand in the channel it was under. What Discord answers a channel
 * of its own by, or a thread of another channel, names nothing here either.
 *
 * A thread that was taken away leaves the message it was begun from, which answers by the
 * thread's id and says nothing of it: seen at a real server, Discord takes back its mark that a
 * thread hangs there. Words for the thread are no answer to that message, which would call its
 * writer before the whole channel. So what the account knows of the id decides (`gone`): that
 * the source knew a thread by it (`kept`, `discordKnew`), that the message is Discord's own of
 * a thread opened from none, or that the last message the account read there (`seen`) is none
 * of the channel's. Where nothing says so, the message is what the key names. Discord's own of a
 * thread opened from an older message takes no answer either, and is said as what it is.
 */
async function placeOf(
  client: DiscordClient,
  named: { readonly conversation: string; readonly thread?: string | undefined },
  ask: DiscordAsk,
  known: { readonly kept?: ReadonlyMap<string, string>; readonly seen?: string | undefined },
): Promise<
  | { readonly ok: true; readonly place: Place }
  | (DiscordRefusal & { readonly act?: Act; readonly gone?: Gone })
> {
  const channel = named.conversation;
  const none = { thread: undefined, known: undefined, reply: undefined, answered: undefined };
  if (named.thread === undefined) {
    return { ok: true, place: { ...none, channel, target: channel } };
  }
  const under = await client.channel(named.thread, ask);
  if (!under.ok) {
    if (under.why !== "unknown_channel") {
      return under;
    }
    const one = await client.message(channel, named.thread, ask);
    if (!one.ok) {
      return one.why === "unknown_message"
        ? { ok: false, why: UNKNOWN_PLACE, refused: true }
        : { ...one, act: "read" };
    }
    const answered = discordMessageOf(one.message);
    if (answered?.id !== named.thread) {
      return { ok: false, why: "unreadable", refused: false };
    }
    if (answered.type === THREAD_OPENED) {
      const opened = answered.reference?.channel ?? named.thread;
      const gone = opened === named.thread ? "thread" : "notice";
      return { ok: false, why: UNKNOWN_PLACE, refused: true, gone };
    }
    if (known.kept !== undefined && discordKnew(known.kept, named.thread)) {
      return { ok: false, why: UNKNOWN_PLACE, refused: true, gone: "thread" };
    }
    if (known.seen !== undefined && known.seen !== named.thread) {
      const last = await client.message(channel, known.seen, ask);
      if (!last.ok) {
        return last.why === "unknown_message"
          ? { ok: false, why: UNKNOWN_PLACE, refused: true, gone: "seen" }
          : { ...last, act: "read" };
      }
    }
    return {
      ok: true,
      place: { ...none, channel, target: channel, reply: named.thread, answered },
    };
  }
  const there = under.channel;
  if (there.id !== named.thread) {
    return { ok: false, why: "unreadable", refused: false };
  }
  return isDiscordThread(there.type) && there.parent === channel
    ? { ok: true, place: { ...none, channel, target: there.id, thread: there.id, known: there } }
    : { ok: false, why: "not_a_conversation", refused: true };
}

/**
 * That a key's second id is of nothing in its channel now, or of a message that is no place
 * (`gone`), and where the channel itself is: never a place the words are sent to in its stead.
 */
function unknownPlaceSaid(
  named: { readonly conversation: string; readonly thread?: string | undefined },
  line: Line,
  gone?: Gone,
): string {
  const id = named.thread ?? "";
  const channel = named.conversation;
  const itself = `The channel itself is discord:${channel}, which everyone of the channel reads.`;
  switch (gone) {
    case "thread":
      return `The thread ${id} of the channel ${channel} was taken away: Discord knows none by that id now, and only the message it began with stands. Nothing is written elsewhere in its stead, as an answer to that message either. ${itself}`;
    case "seen":
      return `Discord knows no thread by the id ${id} now, and the message of --seen is none of the channel ${channel}: you read it in a thread that was taken away, or it was taken away itself. Nothing is written elsewhere in its stead. To answer the message ${id}, read from it first: ${line(readWith(`${channel}:${id}`))}. ${itself}`;
    case "notice":
      return `The message ${id} is Discord's own, that a thread was opened in the channel ${channel}, and takes no answer: the thread has an id of its own. Nothing is written elsewhere in its stead. ${itself}`;
    default:
      return `Discord knows no thread and no message of the channel ${channel} by the id ${id} now: it was taken away, or the id is none of that channel. Nothing is written elsewhere in its stead. ${itself}`;
  }
}

/** What the bot may not do there, by what was asked: the permission is named as Discord's settings name it. */
const NOT_PERMITTED: Readonly<Record<Act, string>> = {
  find: "your bot may not see that place: whoever manages the channel gives it View Channel.",
  read: "your bot may not read there: whoever manages the channel gives it View Channel and Read Message History.",
  send: "your bot may not write there: whoever manages the channel gives it Send Messages, and Send Messages in Threads for a thread.",
  open: "your bot may not open a thread there: whoever manages the channel gives it Create Public Threads. Without --thread your words go as a message or a reply.",
  "open-private":
    "your bot may not open a private thread there: whoever manages the channel gives it Create Private Threads.",
  post: "your bot may not post in that forum: whoever manages it gives it Send Messages there.",
};

/** What a kind of channel does not take, by what was asked. */
const NOT_THAT_KIND: Readonly<Record<Act, string>> = {
  find: "that is no place a message is written in.",
  read: "that channel holds no messages of its own, as a forum holds none: read a post of it by its thread, discord:<channel>:<thread>.",
  // Discord refuses a forum and a category by one number, so both are answered here.
  send: 'that kind of channel takes no message. A forum takes a post, opened with --thread "<title>", and a post that stands is written in as discord:<forum>:<thread>. Where it is no forum, write in a channel or a thread a wake of yours names.',
  open: "no thread opens in that kind of conversation. Send without --thread.",
  "open-private":
    "no private thread opens in that kind of channel: Discord has them in a text channel alone.",
  post: "that channel takes no post.",
};

/** The source's own sentence for a refusal, by its short name, where it has one: what is so, and what the account can do. Never a word Discord wrote. */
const SAYS: Readonly<Record<string, string>> = {
  missing_access:
    "your bot does not see that place at Discord: it is not in the server, or the channel or the thread is closed to it. Whoever manages the channel lets it in, and a member of a private thread adds it.",
  thread_archived:
    "the thread is archived, and Discord did not open it for your message, as it does for one that is not locked. Whoever manages threads there opens it; or write in its channel.",
  thread_locked:
    "the thread is locked: only whoever manages threads there writes in it. Write in its channel, or ask them to open it.",
  cannot_message_user:
    "that account takes no direct message of your bot's: it closed them, shares no server with the bot, or blocked it. Write where both of you are.",
  unknown_channel:
    "no such channel or thread is at Discord now: it is gone, or its id is none your bot sees. Write in the channel it was under, or where your last wake came from.",
  unknown_message: "that message is gone, and no thread opens from it. Write to its channel.",
  thread_exists: "a thread hangs from that message already: write in it, without --thread.",
  too_many_threads:
    "the server holds as many open threads as Discord lets it. Send without --thread, or once one was archived.",
  thread_full: "the thread holds as many members as Discord lets one.",
  forum_channel:
    'a forum takes no message of its own: it takes a post, opened with --thread "<title>", and a post that stands is written in as discord:<forum>:<thread>.',
  tag_required:
    "that forum takes a post only under one of its tags, and this command gives none. Write in a post that stands, discord:<forum>:<thread>, or ask whoever manages the forum.",
  empty_message:
    "Discord took your words for an empty message: what shows nothing, which it takes out of a message, left none. Say it in words that show.",
  no_server_in_common:
    "that account shares no server with your bot, and Discord lets a bot write only to one that does. Write where both of you are.",
  blocked_name: "the server's own moderation refused the thread's name. Name it otherwise.",
  private_in_announcement:
    "no private thread opens in an announcement channel: Discord has them in a text channel alone. Send without --private, or name a text channel.",
  // A limit Discord numbers, where it did not say for how long: with the seconds, `LIMITS` says it.
  slowmode: "the channel takes one message of an account in a while (slow mode). Send again later.",
  write_limit:
    "the channel takes no more written in it for now, a limit Discord keeps on a channel. Send again later.",
  no_history_permission:
    "your bot may not answer a message there, since it may not read what was written: whoever manages the channel gives it Read Message History. To the channel itself, discord:<channel>, it sends without.",
  blocked_by_moderation: "the server's own moderation refused the words. Say it otherwise.",
  blocked_link: "the server's own moderation refused a link in the words. Say it without.",
  unauthorized:
    "Discord refuses the token kept as discord.bot_token. references/discord-app.md of the skill running-an-agent says how another is made.",
  // The source's own refusals, before Discord is asked to write.
  too_long: `the words are more than ${DISCORD_SAY_MOST.toLocaleString("en-US")} characters, the most one sending takes at Discord, where they go as messages of ${DISCORD_MESSAGE_MOST.toLocaleString("en-US")} each. Send them in several, or as a file.`,
  too_many_messages: `the words come to more than ${DISCORD_PARTS_MOST} messages, the most one sending goes as at Discord, though they are within its ${DISCORD_SAY_MOST.toLocaleString("en-US")} characters. Send them in two sendings, the first half and then the rest.`,
  not_a_name: `a thread's name at Discord is one line of 1 to ${NAME_MOST} characters.`,
  private_without_thread:
    '--private goes with --thread "<name>": it opens a thread only its members read.',
  private_in_forum:
    "a post of a forum is read by everyone who reads the forum: none is private. Send without --private, or open a private thread in a text channel.",
  already_a_thread:
    "that place is a thread already, and no thread opens in one. Write in it without --thread, or name its channel to open another beside it.",
  no_threads_there:
    "no thread opens in that kind of conversation, a direct one among them. Send without --thread.",
};

/** What is said of words no message is made of, which are none (`no_words`): the cut leaves out what shows nothing. */
const SHOW_NOTHING =
  "nothing in your words shows. They are blank space and empty lines in a block of code, and no message is made of those. Say it in words that show.";
/**
 * What is said where a call ended with no request under way (`unasked`): the time of the
 * sending ran out, a caller stopped it or its calls were ended, before Discord was asked or
 * once a limit it answered with was waited out. Nothing was done by that call, which no answer
 * of Discord's is there to say, so the sentence says it, with why: beside it, the same short
 * name says of an asking under way that nothing tells.
 */
const NOT_ASKED =
  "that is certain, since the sending timed out or was stopped, with no request to Discord under way.";
/**
 * And that the same sending again stands once, said only where nothing of the sending took
 * effect: with a thread opened or a message standing, the same command again would open a
 * second thread or write the first message twice, and the line that sends what is left is the
 * command's to print.
 */
const SENDS_ONCE = "Sending it again sends it once.";

/**
 * A limit Discord numbers, as the sentence that says for how long begins: every other limit is
 * one on the bot's own requests.
 */
const LIMITS: Readonly<Record<string, string>> = {
  slowmode: "the channel takes one message of an account in a while (slow mode).",
  write_limit:
    "the channel takes no more written in it for now, a limit Discord keeps on a channel.",
  direct_conversations_too_fast:
    "Discord takes no more direct conversations opened by your bot for now.",
};
const LIMIT_OF_THE_BOT = "Discord takes no more of your bot's requests for now.";

/** How one looks for a thread or a post Discord may have made without a word: no command of the console lists them, and a call of the bot's own does. */
const lookSaid = (server: string | undefined): string =>
  `a call of your own to Discord, GET /guilds/${server ?? "<the server's id>"}/threads/active with your bot's token, lists the server's open threads, each with its name and the channel it is under (parent_id); references/discord-sending.md of the skill running-an-agent says how such a call is made`;

/**
 * What is said where a thread was asked for and nothing says whether it was opened, by how it
 * was to open. From a message, that none hangs from it yet is said on Discord's answer alone
 * (`none`): a look that failed, or an answer that is no thread of the message, says nothing of it.
 */
const openUnanswered = (
  place: Place,
  opens: "from" | "under" | "post",
  server: string | undefined,
  line: Line,
  none = false,
): string =>
  opens === "from"
    ? `Discord gave no answer to read when it was asked to open the thread, and ${none ? "none hangs from the message yet: one may come to" : "whether one hangs from the message now is not known: one may,"} with none of your words in it. Look before you open another: ${line(readWith(`${place.channel}:${place.reply ?? ""}`))} reads the thread once it is there, and its first line says a thread.`
    : `Discord gave no answer to read when it was asked to open the thread: one may stand under the channel with none of your words in it. Look before you open another: ${lookSaid(server)}. One that stands is written in as discord:${place.channel}:<its id>, without --thread.`;

/**
 * What is said where an opening from a message got no answer and a thread hangs from the
 * message after it: whose asking opened it nothing says, so no answer says the account's did.
 */
const FOUND =
  "Discord gave no answer to read when it was asked to open the thread, and one hangs from the message now, opened by that asking or by someone else meanwhile: this sending writes into it";
/** And where the first of the words did not come to stand in it: the key the account named is the thread's own now. */
const foundSaid = (place: Place): string =>
  `A thread hangs from the message now, opened by the asking Discord gave no answer to read for or by someone else meanwhile: it is written in as discord:${place.channel}:${place.reply ?? ""}, without --thread.`;

/** The command that reads a place at Discord, and what was written there after a message of it. */
const readWith = (where: string, after?: string, limit?: number, full = false): string =>
  lineToRun(
    `console agent messages discord:${where}${after === undefined ? "" : ` --after ${after}`}${limit === undefined ? "" : ` --limit ${limit}`}${full ? " --full" : ""}`,
  );

/** What is said where a forum itself was read: Discord answers that with no message, and with no refusal. */
const forumRead = (forum: string, server: string | undefined): string =>
  `a forum holds no message of its own but posts, which no command of the console lists: ${lookSaid(server)}. Read a post with its own thread, discord:${forum}:<its id>.`;

/** What is said beside "not known whether it was sent" for a post of a forum, which no command reads. */
const postUnanswered = (forum: string, server: string | undefined): string =>
  `A forum's posts are listed by no command of the console. Look before you post again: ${lookSaid(server)}. A post that stands is discord:${forum}:<its id>: read it there, and send what is left of your words to it.`;

/** What is said of a kept text that is no token, with the command that keeps another. */
const notAToken = (line: Line): string =>
  `what is kept as discord.bot_token is no token by its shape. ${line("console secret discord.bot_token --set")} keeps the bot's token in its place.`;

function saysOf(refusal: DiscordRefusal, act: Act, line: Line): string | undefined {
  if (refusal.why === "not_a_token") {
    return notAToken(line);
  }
  if (refusal.why === "missing_permissions") {
    return NOT_PERMITTED[act];
  }
  // A forum, where words were sent to it as a message, has a sentence of its own (`SAYS`).
  if (
    refusal.why === "wrong_channel_kind" ||
    refusal.why === "not_a_text_channel" ||
    (refusal.why === "forum_channel" && act !== "send")
  ) {
    return NOT_THAT_KIND[act];
  }
  // A limit, which Discord names the seconds of wherever it refuses for one: said for each,
  // the limit of a channel's among them, so that the agent knows when to send again.
  if (refusal.after !== undefined) {
    const after = Number.isFinite(refusal.after) ? Math.max(1, Math.ceil(refusal.after)) : 1;
    // Never less than Discord asks for, since a stretch is said in whole minutes and what is
    // sent again before its time is refused again: up to the next whole minute, then.
    const wait = after < 60 ? after : Math.ceil(after / 60) * 60;
    const limit = Object.hasOwn(LIMITS, refusal.why) ? LIMITS[refusal.why] : LIMIT_OF_THE_BOT;
    return `${limit} Again in ${stretchOf(wait)}${after >= 3600 ? " or more" : ""}.`;
  }
  // By a name of the source's own alone: a name it has no sentence for says nothing.
  return Object.hasOwn(SAYS, refusal.why) ? SAYS[refusal.why] : undefined;
}

/** An answer that nothing was sent, or that nothing says whether it was. */
type Unsent = Extract<WakeSaid, { readonly why: string }>;

/**
 * That nothing was sent, by a short name, with the source's own sentence for it where it has
 * one. `nothing` says that nothing of the sending took effect, no thread opened and no message
 * standing: only there is a call that never asked said to send once where it is sent again.
 */
function unsent(refusal: DiscordRefusal, act: Act, line: Line, nothing = true): Unsent {
  const says =
    refusal.unasked === true
      ? nothing
        ? `${NOT_ASKED} ${SENDS_ONCE}`
        : NOT_ASKED
      : saysOf(refusal, act, line);
  return { sent: false, why: refusal.why, ...(says === undefined ? {} : { says }) };
}

/** The source's own refusal, before Discord is asked to write. */
function refused(why: string, says = SAYS[why]): Unsent {
  return { sent: false, why, ...(says === undefined ? {} : { says }) };
}

/** The messages of an answer that read, each once, the oldest first. */
function messagesOf(raw: readonly unknown[]): DiscordMessage[] {
  const read = new Map<string, DiscordMessage>();
  for (const one of raw) {
    const message = discordMessageOf(one);
    if (message !== undefined && !read.has(message.id)) {
      read.set(message.id, message);
    }
  }
  return [...read.values()].sort((one, other) =>
    one.id === other.id ? 0 : snowflakeBefore(one.id, other.id) ? -1 : 1,
  );
}

/** Whether a read shows a message: someone's words, or the first of a thread, which brings the message the thread is of. */
const isShown = (message: DiscordMessage): boolean =>
  message.starter ? Boolean(message.referenced) : message.words;

/** Where a place is, as a line of the source's says it. */
const placeSaid = (place: Place): string =>
  place.thread === undefined
    ? `in the conversation ${place.channel}`
    : `in the thread ${place.thread} of the conversation ${place.channel}`;

/** Who wrote, as the console says it, and the servers the console is asked by. */
interface Who {
  readonly writers: Writers;
  readonly server: string | undefined;
  readonly servers: readonly string[];
}

/**
 * Asks the console who wrote these messages (ADR-0164), by the server the place is of, which
 * an answer of a read does not say: a thread's own answer says it, and a channel is asked for
 * it. The bot's servers are asked for besides: an account is one wherever it writes, so it is
 * asked of as an account of each, the place's own first, and what says most of it is said, as
 * in a wake's line (`discordAccountsAmong`, `discordWriterOf`). Whatever of it cannot be
 * learned costs the console's word alone: the lines are then as Discord has them.
 */
async function whoOf(
  host: Host,
  client: DiscordClient,
  place: Place,
  messages: readonly DiscordMessage[],
  ask: DiscordAsk,
): Promise<Who> {
  const nobody: Who = { writers: NO_WRITERS, server: undefined, servers: [] };
  if (host.writers === undefined || messages.length === 0) {
    return nobody;
  }
  let known = place.known;
  if (known === undefined) {
    const channel = await client.channel(place.channel, ask);
    if (!channel.ok) {
      return nobody;
    }
    known = channel.channel;
  }
  const server = known.server;
  const listed = await client.servers(ask);
  const servers = listed.ok ? listed.servers : [];
  const writers = await writersOf(
    host,
    discordAccountsAmong(
      messages.map((message) => ({ author: message.author, server: message.server ?? server })),
      servers,
    ),
    ask.until,
  );
  return { writers, server, servers };
}

/** The one account at the other end of a direct conversation, as each server the bot is in may know them (`WakeSource.onlyReader`). */
export async function onlyReaderOf(
  host: Host,
  where: string,
  until: AbortSignal,
): Promise<readonly WakeAccount[]> {
  const named = discordPlaceOf(where);
  const client = named === undefined ? undefined : await callsOf(host);
  if (named === undefined || client === undefined) {
    return [];
  }
  const ask: DiscordAsk = { until, patience: PATIENCE_MS };
  const [found, listed] = await Promise.all([
    client.channel(named.conversation, ask),
    client.servers(ask),
  ]);
  const channel = found.ok ? found.channel : undefined;
  const [reader, ...more] = channel?.recipients ?? [];
  return channel?.id !== named.conversation ||
    channel.type !== DISCORD_CHANNEL.direct ||
    reader === undefined ||
    more.length > 0 ||
    !listed.ok
    ? []
    : discordAccountsOf(
        { author: { id: reader, bot: false, webhook: false, name: "" }, server: undefined },
        [...listed.servers],
      );
}

/** A message as the account's own command shows one: behind a line that says how long ago it was written, by whom and under which id, its words as a wake carries them. */
function shownMessage(
  message: DiscordMessage,
  now: number,
  who: Who,
  most: number,
  note = "",
  asked = true,
): WakePart[] {
  const carried = carriedOf(discordSaidOf(message.shown), most);
  const answers =
    message.type === 19 && message.reference?.message !== undefined && !message.reference.forward
      ? `, in answer to the message ${message.reference.message}`
      : "";
  const from = discordWriterOf(
    { author: message.author, server: message.server ?? who.server },
    who.writers,
    who.servers,
  ).says;
  return [
    {
      says: `${stretchOf(Math.max(0, Math.floor((now - message.at) / 1000)))} ago, from ${from}, the message ${message.id}${note}${answers}${
        carried.length > most ? cutSaid(most, carried.length, asked) : ""
      }`,
    },
    ...partsOf(carried),
  ];
}

/** Messages as a sending shows them, the oldest first: the last few, behind the line that leads them. */
async function shownOf(
  host: Host,
  client: DiscordClient,
  place: Place,
  messages: readonly DiscordMessage[],
  leads: (shown: number) => string,
  now: number,
  ask: DiscordAsk,
): Promise<WakePart[]> {
  const latest = messages.slice(-MAX_SINCE);
  const who = await whoOf(host, client, place, latest, ask);
  return [
    { says: leads(latest.length) },
    ...latest.flatMap((message) => shownMessage(message, now, who, MAX_BEFORE_MOST)),
  ];
}

/**
 * What others wrote in a place after a message, and before another where one is given
 * (ADR-0192): in a thread, a direct conversation or a channel named alone, every message
 * there. Where the place is a message of a channel that is answered outside a thread, the
 * channel whole would refuse nearly every answer in a busy one, so what counts is what answers
 * that message, what its writer wrote, and what names the account. Others are everyone but the
 * bot itself, and only someone's words count: a join, a pin or a thread begun is none. With
 * them, the id of the latest message read there, whoever wrote it. Discord answers a hundred
 * at once: where as many were written since, the latest hundred are read besides, and `whole`
 * says whether the two readings met, so that nothing written between them went unread.
 */
async function sinceOf(
  client: DiscordClient,
  place: Place,
  after: string,
  own: string,
  writer: string | undefined,
  ask: DiscordAsk,
  upTo?: string,
): Promise<
  | {
      readonly ok: true;
      readonly others: readonly DiscordMessage[];
      readonly latest: string;
      readonly whole: boolean;
    }
  | DiscordRefusal
> {
  const read = await client.messages(place.target, { after, limit: DISCORD_READ_MOST }, ask);
  if (!read.ok) {
    return read;
  }
  const raw = [...read.messages];
  let whole = true;
  if (raw.length >= DISCORD_READ_MOST) {
    const latest = await client.messages(place.target, { limit: DISCORD_READ_MOST }, ask);
    if (!latest.ok) {
      return latest;
    }
    // Whole where the oldest of the latest is no later than the newest of the first.
    const reached = messagesOf(raw).at(-1)?.id;
    const begins = messagesOf(latest.messages).at(0)?.id;
    whole = reached !== undefined && begins !== undefined && !snowflakeBefore(reached, begins);
    raw.push(...latest.messages);
  }
  const written = messagesOf(raw).filter(
    (message) =>
      snowflakeBefore(after, message.id) &&
      (upTo === undefined || snowflakeBefore(message.id, upTo)),
  );
  return {
    ok: true,
    others: written.filter(
      (message) =>
        message.words &&
        message.author !== undefined &&
        message.author.id !== own &&
        (place.reply === undefined ||
          (message.reference?.message === place.reply && !message.reference.forward) ||
          message.author.id === writer ||
          message.mentions.includes(own)),
    ),
    latest: written.at(-1)?.id ?? after,
    whole,
  };
}

/** How many wrote, as a line says it: of what counts there, and "or more" where not everything written since was read. */
const countSaid = (count: number, whole: boolean): string =>
  `${count === 1 ? "another wrote 1 message" : `others wrote ${count} messages`}${whole ? "" : " or more"}`;

/** That a check read the first and the latest of what was written since, and not what is between them. */
const NOT_WHOLE = `more was written there than one check reads, so the first ${DISCORD_READ_MOST} and the latest ${DISCORD_READ_MOST} after that message were read, and what is between them was not`;

/** What of a channel counts where a message of it is answered outside a thread, as a line says it. */
const countedSaid = (place: Place): string =>
  place.reply === undefined
    ? ""
    : `, of what answers the message ${place.reply}, what its writer wrote and what names you`;

/**
 * The accounts the words name, each once, as Discord writes a name and calls by one: a name in
 * code or behind a backslash is shown as it is written, and calls nobody. The words are read as
 * they are for the cut (`asWrittenIn`), so nobody is added whom no message of them calls.
 */
function namedIn(words: string): string[] {
  const shown = asWrittenIn(words);
  const named = new Set<string>();
  // An id as the calls take one (`isSnowflake`): what is none names nobody, and is asked for
  // by no call.
  for (const { 1: account, index } of words.matchAll(/<@!?([0-9]{1,24})>/g)) {
    if (
      isSnowflake(account) &&
      !shown.escapes.includes(index - 1) &&
      !shown.code.some((one) => one.start < index && index < one.end)
    ) {
      named.add(account);
    }
  }
  return [...named];
}

/** The thread an answer names, where it is one of that channel, and the one asked for where its id is known beforehand: anything else Discord answers is written into by nobody. */
const threadOf = (made: DiscordChannel, channel: string, id?: string): string | undefined =>
  isDiscordThread(made.type) && made.parent === channel && (id === undefined || made.id === id)
    ? made.id
    : undefined;

/**
 * Sends one message, under a word of its own for this sending: where Discord gives no answer
 * that reads, it is asked once more under the same word, and then answers the message it made
 * the first time or makes it now, never a second. An asking that got no answer may have made
 * the message all the same, and a refusal of the second says nothing of the first: so wherever
 * the first went unanswered and the second did not answer the message, nothing says whether it
 * was sent, and the answer is no refusal. An asking that never left (`unasked`) made nothing,
 * and is answered as it is: only one that left and went unanswered leaves the outcome unknown.
 */
async function sendOnce(
  client: DiscordClient,
  target: string,
  words: { readonly content: string; readonly replyTo?: string | undefined },
  ask: DiscordAsk,
): Promise<{ readonly ok: true; readonly id: string } | DiscordRefusal> {
  const nonce = randomUUID().replaceAll("-", "").slice(0, 25);
  const first = await client.send(target, { ...words, nonce }, ask);
  // Refused, or never asked: nothing was made, and a second asking would say no more.
  if (first.ok || first.refused || first.unasked === true) {
    return first;
  }
  const second = await client.send(target, { ...words, nonce }, ask);
  return second.ok
    ? second
    : { ok: false, why: second.refused ? first.why : second.why, refused: false };
}

/**
 * Sends the account's words at Discord, as its bot, for the account's own command (ADR-0192,
 * ADR-0326).
 *
 * - **Where.** To a channel, a direct conversation or a thread named alone, a message; to a
 *   thread named under its channel, a message in the thread; to a message of a channel, a
 *   reply to it, which calls its writer. Never anywhere else: where the thread or the message
 *   named is gone, nothing is sent (`placeOf`). With `thread`, a thread is opened first and the words
 *   go into it: from the message where one is named, under the channel where it is named
 *   alone, one everyone of the channel reads or, with `private`, one only its members read, to
 *   which each account the words name is added; in a forum it is a post, whose first message
 *   the words are. The answer names the thread as a place.
 * - **In parts.** Words longer than a message holds go as several (`discordPartsOf`), in order,
 *   each after the one before stood; the first alone is the reply. Where one is not sent, the
 *   answer says how many stand and hands back the words from there on, with where they go: after
 *   a reply, into the channel itself.
 * - **Checked once.** Told the last message the account read there (`seen`), it reads the place
 *   before anything is opened or sent, and sends nothing where another wrote since
 *   (`sinceOf`); what was written between that and its own last message is said with the
 *   answer, whether all of the words were sent or some. Where more was written since than the
 *   check reads and nothing read counts, the words are sent and the answer says so.
 *
 * The words go as they are written: whom they name is called as Discord calls them for anyone,
 * and what the bot may not call, Discord leaves uncalled. A place, a moment, a name and the
 * words are held to their shapes before Discord is asked.
 */
export async function sayOf(host: Host, where: string, options: SayOptions): Promise<WakeSaid> {
  const named = discordPlaceOf(where);
  if (named === undefined) {
    return { sent: false, why: "not_a_conversation" };
  }
  const seen = options.seen;
  if (seen !== undefined && !isSnowflake(seen)) {
    return { sent: false, why: "not_a_moment" };
  }
  const secret = options.private === true;
  if (secret && options.thread === undefined) {
    return refused("private_without_thread");
  }
  // One line: a break, a tab and whatever else shows nothing in a name is a space of it.
  const name = options.thread
    ?.replaceAll(/\p{Cc}+/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (name !== undefined && (name === "" || [...name].length > NAME_MOST)) {
    return refused("not_a_name");
  }
  // What a pipe adds around the words is none of them.
  const given = options.words.replace(/^(?:[ \t]*\r?\n)+/, "");
  const words = given.trimEnd();
  if (words === "") {
    return { sent: false, why: "no_words" };
  }
  if (words.length > DISCORD_SAY_MOST) {
    return refused("too_long");
  }
  const parts = discordPartsOf(words);
  if (parts === undefined) {
    // Within the characters of one sending, and more messages than one goes as.
    return refused("too_many_messages");
  }
  const lead = parts[0];
  if (lead === undefined) {
    // Words no message is made of are none, whatever their length.
    return refused("no_words", SHOW_NOTHING);
  }
  const client = await callsOf(host);
  if (client === undefined) {
    return { sent: false, why: "no_token" };
  }
  const ask: DiscordAsk = { until: options.signal, patience: PATIENCE_MS };
  const line = options.line ?? asItIs;
  const found = await placeOf(client, named, ask, { kept: host.kept, seen });
  if (!found.ok) {
    return found.why === "not_a_conversation"
      ? { sent: false, why: found.why }
      : found.why === UNKNOWN_PLACE
        ? refused(found.why, unknownPlaceSaid(named, line, found.gone))
        : unsent(found, found.act ?? "find", line);
  }
  const place = found.place;

  // How a thread is opened, by what the place is.
  let opens: "from" | "under" | "post" | undefined;
  let announcement = false;
  let server: string | undefined;
  if (name !== undefined) {
    if (place.thread !== undefined) {
      return refused("already_a_thread");
    }
    if (place.reply !== undefined) {
      if (secret) {
        return refused(
          "private_from_message",
          `a private thread hangs from no message. Name the channel alone: discord:${place.channel}, with --thread and --private.`,
        );
      }
      opens = "from";
    } else {
      const channel = await client.channel(place.channel, ask);
      if (!channel.ok) {
        return unsent(channel, "find", line);
      }
      server = channel.channel.server;
      const kind = channel.channel.type;
      if (isDiscordThread(kind)) {
        return refused("already_a_thread");
      }
      if (isForum(kind)) {
        if (secret) {
          return refused("private_in_forum");
        }
        opens = "post";
      } else if (kind === DISCORD_CHANNEL.announcement) {
        // By Discord's documentation a private thread opens in a text channel alone, and a
        // thread has the kind of the channel it is under.
        if (secret) {
          return refused("private_in_announcement");
        }
        opens = "under";
        announcement = true;
      } else if (kind === DISCORD_CHANNEL.text) {
        opens = "under";
      } else {
        return refused("no_threads_there");
      }
    }
  }

  // The check, once, before anything is opened or sent. A forum holds no messages of its own,
  // and a post answers nobody: nothing is there to check.
  const notes: string[] = [];
  let own: string | undefined;
  const writer = place.answered?.author?.id;
  if (seen !== undefined && opens !== "post") {
    const me = await client.me(ask);
    if (!me.ok) {
      return unsent(me, "read", line);
    }
    own = me.id;
    const since = await sinceOf(client, place, seen, own, writer, ask);
    if (!since.ok) {
      return unsent(since, "read", line);
    }
    if (since.others.length > 0) {
      const count = since.others.length;
      return {
        sent: false,
        seen: since.latest,
        since: await shownOf(
          host,
          client,
          place,
          since.others,
          (shown) =>
            `Not sent: since the message ${seen}, ${countSaid(count, since.whole)} ${placeSaid(place)} at Discord${countedSaid(place)}${since.whole ? "" : ` (${NOT_WHOLE})`}${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}${shown < count ? `, and the rest with ${line(readWith(where, seen))}` : ""}. A line that begins with > is what someone wrote`,
          options.now,
          ask,
        ),
      };
    }
    if (!since.whole) {
      // Nothing that was read counts, and not everything was read: sent, and said.
      notes.push(
        `The check since the message ${seen} was not whole: ${NOT_WHOLE}. Nothing of what was read counted`,
      );
    }
  }

  let target = place.target;
  let opened: string | undefined;
  /** Whether the thread written into was found hanging, after an opening nothing answered: no answer says this sending opened it. */
  let hanging = false;
  let stood = 0;
  let last: string | undefined;
  /** The accounts added to a private thread. */
  const members: string[] = [];
  // The sign that the bot types ends where it wrote, for a source that runs here: the account's
  // own command has none, and there Discord takes the sign away itself.
  const wrote = (): void => {
    if (host.kept !== undefined) {
      const typing = discordTypingOf(host.kept);
      typing.wrote(place.channel);
      typing.wrote(target);
    }
  };
  if (name !== undefined && opens === "post") {
    // A post is made with its first message, and Discord's documentation names no word to
    // make it under: it is asked once, and with no answer to read the words may stand.
    const unknown = (why: string): Unsent => ({
      sent: false,
      why,
      unknown: true,
      says: postUnanswered(place.channel, server),
    });
    const made = await client.post(place.channel, { name, content: lead.content }, ask);
    if (!made.ok) {
      return made.refused || made.unasked === true ? unsent(made, "post", line) : unknown(made.why);
    }
    const thread = threadOf(made.channel, place.channel);
    if (thread === undefined) {
      return unknown("unreadable");
    }
    target = thread;
    opened = `${place.channel}:${thread}`;
    stood = 1;
    // A post's first message has the id of its thread.
    last = made.message ?? thread;
    wrote();
  } else if (name !== undefined && opens !== undefined) {
    let made =
      opens === "from" && place.reply !== undefined
        ? await client.threadFrom(place.channel, place.reply, { name }, ask)
        : // Its members may add others: by Discord's documentation, nobody who does not manage
          // threads adds anyone to a thread that is not so, the bot that opened it included.
          await client.thread(
            place.channel,
            {
              name,
              private: secret,
              ...(announcement ? { announcement } : {}),
              ...(secret ? { invitable: true } : {}),
            },
            ask,
          );
    // Whether Discord answered that no thread hangs from the message, after an opening it gave
    // no answer for.
    let none = false;
    if (
      !made.ok &&
      !made.refused &&
      made.unasked !== true &&
      opens === "from" &&
      place.reply !== undefined
    ) {
      // A thread begun from a message has the message's id: with no answer to read, Discord
      // is asked whether one hangs there now, and the words go into the one that does.
      const hangs = await client.channel(place.reply, ask);
      if (hangs.ok) {
        made = hangs;
        hanging = true;
      } else {
        none = hangs.refused && hangs.why === "unknown_channel";
      }
    }
    if (!made.ok) {
      return made.refused || made.unasked === true
        ? unsent(made, secret ? "open-private" : "open", line)
        : { sent: false, why: made.why, says: openUnanswered(place, opens, server, line, none) };
    }
    const thread = threadOf(
      made.channel,
      place.channel,
      opens === "from" ? place.reply : undefined,
    );
    if (thread === undefined) {
      return { sent: false, why: "unreadable", says: openUnanswered(place, opens, server, line) };
    }
    target = thread;
    opened = `${place.channel}:${thread}`;
    if (hanging) {
      notes.push(FOUND);
    }
    if (secret) {
      // Added before the words are sent, so that whoever they name is there to be called. The
      // bot is the thread's member already: it is told from the others by the thread's own
      // answer, which names whoever opened it, or by asking who the bot is, and where neither
      // says, nobody is left out.
      const all = namedIn(words);
      const self =
        all.length === 0
          ? undefined
          : (own ??
            made.channel.owner ??
            (await client.me(ask).then((me) => (me.ok ? me.id : undefined))));
      const accounts = all.filter((account) => account !== self);
      const not: string[] = [];
      /** The accounts no request under way was to add (`unasked`): the sending ended first. */
      const unasked: string[] = [];
      for (const account of accounts.slice(0, MAX_ADDED)) {
        const added = await client.add(thread, account, ask);
        if (added.ok) {
          members.push(account);
        } else if (added.unasked === true) {
          unasked.push(account);
        } else {
          not.push(`${account} (${added.why})`);
        }
      }
      if (accounts.length === 0) {
        notes.push(
          `Nobody was added to the thread: your words name no account ${all.length === 0 ? "(<@id>) outside code" : "but your bot's own"}. Your bot is its one member, and whoever manages threads in the channel reads it`,
        );
      }
      if (not.length > 0) {
        notes.push(
          `Not added to the thread, which Discord refused or did not answer: the account${not.length === 1 ? "" : "s"} ${not.join(", ")}`,
        );
      }
      if (unasked.length > 0) {
        notes.push(
          `Not added to the thread, since this sending ended first: the account${unasked.length === 1 ? "" : "s"} ${unasked.join(", ")}`,
        );
      }
      if (accounts.length > MAX_ADDED) {
        notes.push(
          `This command added the first ${MAX_ADDED} of the accounts your words name, and not the ${accounts.length - MAX_ADDED} after them`,
        );
      }
    }
  }

  // What was written between the check and the sending, which no check sees: said after, so
  // that the agent knows its message crossed another, whatever became of the rest of its words.
  // A read that fails costs the sending nothing.
  const crossedOf = async (upTo: string, all: boolean): Promise<WakePart[] | undefined> => {
    if (seen === undefined || own === undefined) {
      return undefined;
    }
    const between = await sinceOf(client, place, seen, own, writer, ask, upTo);
    if (!between.ok || between.others.length === 0) {
      return undefined;
    }
    const count = between.others.length;
    return shownOf(
      host,
      client,
      place,
      between.others,
      (shown) =>
        `While ${all ? "it" : "what stands"} was sent, ${countSaid(count, between.whole)} ${placeSaid(place)}${countedSaid(place)}${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}: yours crossed ${count === 1 ? "it" : "them"}. A line that begins with > is what someone wrote`,
      options.now,
      ask,
    );
  };

  // In a thread, opened or found, a message answers nobody: the thread hangs from the message.
  const reply = opened === undefined ? place.reply : undefined;
  for (let index = stood; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) {
      break;
    }
    const sent = await sendOnce(
      client,
      target,
      { content: part.content, ...(index === 0 && reply !== undefined ? { replyTo: reply } : {}) },
      ask,
    );
    if (!sent.ok) {
      if (
        index === 0 &&
        reply !== undefined &&
        (sent.why === "unknown_message" || sent.why === "invalid_form")
      ) {
        // A reply is refused where the message it answers is gone, by which of its numbers
        // Discord's documentation does not say: the message is asked for, and where it is
        // gone the answer says so. The words are never made a message of the channel.
        const still = await client.message(place.channel, reply, ask);
        if (!still.ok && still.why === "unknown_message") {
          return refused(UNKNOWN_PLACE, unknownPlaceSaid(named, line));
        }
      }
      // Not sent, and that is known: Discord refused it, or was never asked for it.
      const unmade = sent.refused || sent.unasked === true;
      // Nothing stands, and no thread was opened or found hanging: nothing of the sending
      // took effect.
      const nothing = index === 0 && opened === undefined;
      const why: Unsent = unmade
        ? unsent(sent, "send", line, nothing)
        : { sent: false, why: sent.why, unknown: true };
      // Nothing was sent, then, or nothing says.
      if (nothing) {
        return why;
      }
      // So too in a thread found hanging, which the key the account named is now: the answer
      // says that it hangs there, and never that this sending opened it.
      if (index === 0 && hanging) {
        return {
          ...why,
          says:
            why.unknown === true
              ? `${foundSaid(place)} Read what stands in it before you send again: ${line(readWith(`${place.channel}:${place.reply ?? ""}`))}`
              : `${why.says === undefined ? "" : `${why.says} `}${foundSaid(place)}`,
        };
      }
      if (index === 0 && members.length > 0) {
        // That the thread holds none of the words is said where the first of them is known
        // not to stand, and not where nothing says whether it does.
        notes.push(
          `Added to the thread${unmade ? ", which holds none of your words" : ""}: the account${members.length === 1 ? "" : "s"} ${members.join(", ")}`,
        );
      }
      const crossed = await crossedOf(last ?? target, false);
      return {
        ...why,
        stands: {
          parts: index,
          of: parts.length,
          // After the last message that stands; in a thread just opened, after the thread itself.
          seen: last ?? target,
          rest: `${part.opens}${words.slice(part.from)}`,
          ...(FILTERED.has(sent.why) ? { otherwise: true } : {}),
          // How many characters of the words given stand: where the rest cannot be kept, this
          // says where it begins.
          chars: options.words.length - given.length + part.from,
          // Where the rest goes: into the thread that was opened, and after a reply into the
          // channel itself, since the first message alone answers. A thread found hanging is
          // the place the key names.
          ...(opened !== undefined
            ? hanging
              ? {}
              : { place: opened }
            : place.reply !== undefined
              ? { place: place.channel }
              : {}),
        },
        ...(notes.length === 0 ? {} : { notes }),
        ...(crossed === undefined ? {} : { crossed }),
      };
    }
    last = sent.id;
    if (index === 0) {
      wrote();
    }
  }
  if (last === undefined) {
    return { sent: false, why: "no_words" };
  }
  const crossed = await crossedOf(last, true);
  return {
    sent: true,
    message: last,
    ...(parts.length > 1 ? { parts: parts.length } : {}),
    ...(opened === undefined || hanging ? {} : { place: opened }),
    ...(notes.length === 0 ? {} : { notes }),
    ...(crossed === undefined ? {} : { crossed }),
  };
}

/** That nothing was read, by a short name, with the source's own sentence for it where it has one. */
function unread(refusal: DiscordRefusal, line: Line): WakeRead {
  const says = saysOf(refusal, "read", line);
  return { ok: false, why: refusal.why, ...(says === undefined ? {} : { says }) };
}

/**
 * What was said in a place at Discord, for the account's own command: each message behind a
 * line of the source's own that says how long ago it was written, by whom, under which id and
 * which message it answers, its words as a wake carries them and what hangs under it apart.
 *
 * - **The latest** of a channel, a direct conversation or a thread, the oldest first, twenty
 *   where nothing says how many and fifty at the most; in a thread begun from a message, that
 *   message first where the read reaches the thread's beginning.
 * - **From a message on**, where the place is a message of a channel that is answered outside
 *   a thread: the message itself and what was written in the channel after it, where a line
 *   says which of it answers a message. Where neither a thread nor a message of the channel
 *   has the id, nothing is read, and the answer says so: the channel is not read in its stead.
 * - **After a message** (`after`), what was written after it alone, the first of it: where more
 *   may follow, the first line names the command that reads on.
 *
 * So much of it all together as a command prints: of the latest the newest are kept, of what
 * is read onward the oldest, and the first line says what was left out.
 */
export async function readOf(host: Host, where: string, options: ReadOptions): Promise<WakeRead> {
  const named = discordPlaceOf(where);
  if (named === undefined) {
    return { ok: false, why: "not_a_conversation" };
  }
  const after = options.after;
  if (after !== undefined && !isSnowflake(after)) {
    return { ok: false, why: "not_a_moment" };
  }
  const client = await callsOf(host);
  if (client === undefined) {
    return { ok: false, why: "no_token" };
  }
  const line = options.line ?? asItIs;
  const limit =
    options.limit === undefined || !Number.isFinite(options.limit)
      ? DISCORD_MESSAGES_DEFAULT
      : Math.min(Math.max(Math.trunc(options.limit), 1), DISCORD_MESSAGES_MOST);
  const ask: DiscordAsk = { until: options.signal, patience: PATIENCE_MS };
  const found = await placeOf(client, named, ask, { kept: host.kept });
  if (!found.ok) {
    return found.why === "not_a_conversation"
      ? { ok: false, why: found.why }
      : found.why === UNKNOWN_PLACE
        ? { ok: false, why: found.why, says: unknownPlaceSaid(named, line, found.gone) }
        : unread(found, line);
  }
  const place = found.place;

  // The message a place is named by, where the read begins with it.
  let first: DiscordMessage | undefined;
  let from = after;
  if (place.reply !== undefined && after === undefined) {
    first = place.answered;
    from = place.reply;
  }
  const asked = first === undefined ? limit : limit - 1;
  const raw: unknown[] = [];
  // Where the one message asked for is the one the place is named by, nothing after it was
  // read, and nothing says that nothing follows.
  let full = true;
  // What is nobody's words, Discord's own that a thread was opened say, is none of the messages
  // asked for: the read goes on past it for as many as it lacks, a few times at the most.
  let lacks = asked;
  let edge = from;
  for (let reads = 0; lacks > 0 && reads < READS_MOST; reads += 1) {
    const read = await client.messages(
      place.target,
      {
        limit: lacks,
        ...(edge === undefined ? {} : from === undefined ? { before: edge } : { after: edge }),
      },
      ask,
    );
    if (!read.ok) {
      if (reads === 0) {
        return unread(read, line);
      }
      break;
    }
    raw.push(...read.messages);
    full = read.messages.length >= lacks;
    const came = messagesOf(read.messages);
    const next = (from === undefined ? came[0] : came.at(-1))?.id;
    if (!full || next === undefined) {
      break;
    }
    edge = next;
    lacks = asked - messagesOf(raw).filter(isShown).length;
  }
  // A forum answers a read with no message, as an empty channel does: which it is, is asked.
  if (raw.length === 0 && place.thread === undefined && place.reply === undefined) {
    const channel = await client.channel(place.channel, ask);
    if (channel.ok && isForum(channel.channel.type)) {
      return {
        ok: false,
        why: "forum_channel",
        says: forumRead(place.channel, channel.channel.server),
      };
    }
  }
  const listed = messagesOf(raw).filter(
    (message) => from === undefined || snowflakeBefore(from, message.id),
  );
  const said = [
    ...(first === undefined ? [] : [{ message: first, note: "" }]),
    ...listed.flatMap((message) =>
      // The first message of a thread begun from a message says nothing itself, and brings the
      // message the thread is of.
      message.starter
        ? message.referenced
          ? [{ message: message.referenced, note: ", which the thread was begun from" }]
          : []
        : message.words
          ? [{ message, note: "" }]
          : [],
    ),
  ];
  const who = await whoOf(
    host,
    client,
    place,
    said.map((one) => one.message),
    ask,
  );
  // Read onward, the oldest are kept and the rest is read next; of the latest, the newest are.
  const onward = from !== undefined;
  const whole = options.most === undefined;
  const most = options.most ?? DISCORD_WHOLE_MOST;
  const shown: WakePart[][] = [];
  let length = 0;
  let last: string | undefined;
  for (const one of onward ? said : said.toReversed()) {
    const parts = shownMessage(one.message, options.now, who, most, one.note, whole);
    length += wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length + 1;
    if (shown.length > 0 && length > MAX_READ_LENGTH) {
      break;
    }
    if (onward) {
      shown.push(parts);
      last = one.message.id;
    } else {
      shown.unshift(parts);
    }
  }
  const left = said.length - shown.length;
  const count = shown.length;
  const further = furtherThan(limit, DISCORD_MESSAGES_DEFAULT, DISCORD_MESSAGES_MOST);
  const messages = count === 1 ? "message" : `${count} messages`;
  // Where every message of a full answer was shown, the next is after the newest read, which
  // may be one that is nobody's words.
  const next = left === 0 ? (listed.at(-1)?.id ?? last) : last;
  const says = onward
    ? `${count === 0 ? "Nothing is said" : `The first ${messages}`} ${
        after === undefined ? `from the message ${from} on` : `after ${after}`
      } ${placeSaid(place)} at Discord${count < 2 ? "" : ", the oldest first"}${
        (full || left > 0) && next !== undefined
          ? `; read on with ${line(readWith(where, next, undefined, whole))}`
          : ""
      }`
    : `${count === 0 ? "Nothing is said" : `The last ${messages}`} ${placeSaid(place)} at Discord${
        count < 2 ? "" : ", the oldest first"
      }${full ? `; there may be more before${further === undefined ? "" : `: ${line(readWith(where, undefined, further, whole))}`}` : ""}${
        left === 0
          ? ""
          : `; ${left} before ${count === 1 ? "it" : "these"} left out, past what one reading holds`
      }`;
  return {
    ok: true,
    parts: [{ says: `${says}. A line that begins with > is what someone wrote` }, ...shown.flat()],
  };
}
