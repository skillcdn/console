import { firstOf } from "../text.js";
import {
  type DiscordHeard,
  type DiscordState,
  discordEndedSince,
  discordHeardKnown,
  discordHearsOf,
  discordMeantOf,
  discordMemberOf,
  discordPlaceNamed,
  discordPlaceSaid,
  discordPlaceUnsure,
  discordStateAsks,
  discordStateHeard,
  discordStateJoined,
  discordStateLearns,
  discordStateRefused,
} from "./discord-event.js";
import { discordBroughtTo } from "./discord-hold.js";
import {
  answeredAs,
  broughtAs,
  carriedAs,
  discordHas,
  discordToldIn,
  discordToldOf,
  discordToldTo,
  discordWoke,
  judgedAs,
  keepBrought,
  keepDiscord,
  NOTHING_BROUGHT,
  saidAs,
} from "./discord-kept.js";
import {
  type DiscordMessage,
  discordAccountsOf,
  discordMessageOf,
  discordSaidOf,
  discordToCome,
  discordWriterOf,
} from "./discord-message.js";
import { DISCORD_OUTSIDE, discordTaken } from "./discord-outsiders.js";
import {
  DISCORD_CHANNEL,
  type DiscordClient,
  type DiscordRefusal,
  discordForNow,
  isSnowflake,
  momentOfSnowflake,
  snowflakeBefore,
} from "./discord-rest.js";
import { gapMark, lateLine, saidTooAlone, saidTooOf, saidTooUnfit } from "./messenger-gap.js";
import { askedOnce, outsidersOf } from "./messenger-outsiders.js";
import { within } from "./messenger-reads.js";
import {
  carriedOf,
  earlierWithin,
  leadOf,
  MAX_BEFORE,
  MAX_BEFORE_ANEW,
  MAX_BEFORE_TEXT,
  partsOf,
  roomBefore,
  stretchOf,
} from "./messenger-words.js";
import { NO_WRITERS, type Writers, writersOf } from "./messenger-writers.js";
import type { WakeHost, WakePart } from "./types.js";

// What a wake from Discord says (ADR-0322): the line of the source's own that names the kind of
// message, where it was written and by which account, the message's words and what hangs under
// it, what was said there before it, who else writes there as an agent's bot does, and how an
// answer is sent. Modeled line for line on what a wake from Slack says (ADR-0163, ADR-0166),
// with Discord's own words where the thing differs. Nothing a message holds reaches a line of
// the source's: an id and a stretch of time, each held to its shape.

/** How many messages before the one that woke are read. */
const READ_MESSAGES = 50;
/** How many accounts a line names as called in place of the agent, and how many others that write through an app. */
const MAX_NAMED = 5;
const MAX_OTHERS = 5;

/** The line a wake begins with: the kind of message, where, and who wrote, with what the account follows from here where the message begins that. */
function firstLine(heard: DiscordHeard, from: string, joined: boolean): string {
  const { kind, where } = heard;
  if (where.direct) {
    return `A direct message at Discord, ${from}, in the conversation ${where.id}`;
  }
  const what =
    kind === "mention"
      ? "A mention"
      : kind === "reply"
        ? "A reply to a message of yours"
        : kind === "everyone"
          ? "A call of everyone"
          : kind === "role"
            ? "A call of a role you hold"
            : joined
              ? "A message in a thread you follow"
              : "A message after one of yours or one that names you";
  const channel = where.thread ? where.parent : where.id;
  const place = discordPlaceNamed(where);
  // Woken by its following the thread and by nothing else, or following it from here on: the
  // line says how the thread is let go, which is what the agent has no other way to know.
  const followed = kind === "thread";
  const begun = heard.begins === "thread" && !followed;
  const letGo =
    joined && (followed || begun) ? ` (let it go: console agent listen ${place} --off)` : "";
  if (where.unknown === true) {
    // Nothing says whether it is a channel or a thread, and Discord did not answer which: the
    // line says the place by its id, and claims neither.
    return `${what} at Discord, ${from}, in ${where.id}, a channel or a thread`;
  }
  const tail = where.thread
    ? `in the thread ${where.id}${joined && begun ? ", which you follow from here on: what is written there wakes you" : ""}${letGo}`
    : `outside any thread${heard.begins === "channel" ? `; from here on what else is written in the channel is gathered for you (leave it out: console agent listen ${place} --off)` : ""}`;
  return `${what}${channel === undefined ? "" : ` in the channel ${channel}`} at Discord, ${from}, ${tail}`;
}

/**
 * The parts a wake leads with, nothing read of the place it was written in: the line of the
 * source's own, with what the console says of who wrote (`who`, asked of `discordAccountsOf`
 * with the same servers), then the message's words, then what hangs under it, each thing behind
 * a line that says what it is. `joined` says that the bot joined the thread the message has the
 * account follow, or was a member of it already, or that the account's own word has it follow
 * the thread. `late` is how many seconds ago the message
 * was written, where it reaches the agent late (ADR-0325): the line after the first says so,
 * and names why only where `unheard` says that nothing listened as it was written.
 */
export function discordWakeOf(
  heard: DiscordHeard,
  who: Writers = NO_WRITERS,
  servers: readonly string[] = [],
  joined = true,
  late?: number,
  unheard = false,
): WakePart[] {
  const { message, others } = heard;
  // Whom a message names where it does not name the agent: among several, that is whom it was said to.
  const naming =
    others.length === 0
      ? ""
      : `, naming ${others.slice(0, MAX_NAMED).join(", ")}${others.length > MAX_NAMED ? ` and ${others.length - MAX_NAMED} more` : ""} and not you`;
  const first = firstLine(heard, `from ${discordWriterOf(message, who, servers)}${naming}`, joined);
  const whole = discordSaidOf(message.shown, heard.me);
  // A cut is said in the source's own line, with the message to read whole by its id: said
  // after the words, it would read as theirs.
  const carried = (most: number): WakePart[] => {
    const said = carriedOf(whole, most);
    const cut =
      said.length > most
        ? ` (cut in this wake after ${most} of its ${said.length} characters: read the message ${message.id} whole with the messenger's own tool)`
        : "";
    return [
      { says: `${first}${cut}` },
      ...(late === undefined ? [] : [{ says: lateLine(late, unheard ? "Discord" : undefined) }]),
      ...partsOf(said),
    ];
  };
  return leadOf(carried);
}

/** Whether a message is the bot's own. */
export const mine = (message: DiscordMessage, me: string): boolean =>
  message.author?.id === me && !message.author.webhook;

/**
 * A message's words as a wake carries them among others, before the message that woke or
 * gathered: what hangs under it is marked in the words and not carried, and the agent reads it
 * with the command. `own` is the agent's own account, whose name is not shown to it.
 */
export function wordsAmong(message: DiscordMessage, own?: string): string {
  const said = discordSaidOf(message.shown, own);
  return [
    said.words,
    ...said.under.map((one) =>
      one.passedOn
        ? "[a message passed on, not carried in this wake]"
        : "[what Discord shows under it, not carried in this wake]",
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");
}

/**
 * An earlier message as a wake carries it: a line of the source's own that says how long before
 * and who wrote it, and its writer's own words, so much of them (`wordsAmong`). `too` is what
 * its line ends with where it was said to the agent as well (`beforeOf`).
 */
function earlierOf(
  message: DiscordMessage,
  heard: DiscordHeard,
  who: Writers,
  servers: readonly string[],
  most: number,
  answers = false,
  too = "",
): readonly [WakePart, WakePart] {
  const words = wordsAmong(message, heard.me);
  const cut = words.length > most ? `, cut after ${most} of its ${words.length} characters` : "";
  // The agent's own message, carried where its conversation holds it no more, is said as its own.
  const from = mine(message, heard.me) ? "you" : discordWriterOf(message, who, servers);
  const ago = stretchOf((heard.message.at - message.at) / 1000);
  return [
    {
      says: `${answers ? `It answers a message of ${ago} before it` : `${ago} before it`}, from ${from}${cut}${too}`,
    },
    { words: cut === "" ? words : `${firstOf(words, most)}…` },
  ];
}

/** What a wake carries after the message itself, how far it brings the agent the place, and the ids of the messages it carries of it. */
interface Prior {
  readonly parts: readonly WakePart[];
  /** How far it brings the agent the place, the message that woke among it (`discordBroughtTo`): nowhere where nothing was read. */
  readonly upTo?: string | undefined;
  readonly carried: readonly string[];
  /** Whether it says in full what the agent judges by whether to answer: kept, so that the next there says it short. */
  readonly judged?: boolean | undefined;
  /** Whether it says in full how an answer is sent there: kept, so that the next there says it short, or not at all. */
  readonly answered?: boolean | undefined;
  /** Of the messages it carries, the ids of those it says were said to the agent too (ADR-0325): kept as messages that woke. */
  readonly stood?: readonly string[] | undefined;
  /**
   * The ids it counts as said to the agent and does not carry: kept as told, in one name for
   * the place (`discordToldTo`), the agent told of them with the command that reads them. In
   * two stretches where nobody looked at what lies between them, which was told by no count.
   */
  readonly counted?: readonly (readonly string[])[] | undefined;
  /** And the one of another place it counts so, the message a thread was begun from: kept by its own name, as one that woke. */
  readonly elsewhere?: readonly string[] | undefined;
  /** Whether the read failed for now where whoever raises tries again (`DiscordGapTold.patient`): nothing is raised. */
  readonly unread?: boolean | undefined;
}

/** What a wake is told of a read of a gap (ADR-0325), by whoever raises it. */
export interface DiscordGapTold {
  /** Whether whoever raises took the message already by who wrote it (`discordTaken`, ADR-0354): it is not taken twice. */
  readonly judged?: boolean | undefined;
  /** The message reaches the agent late, read after a gap or by a gathering: its wake says so after its first line. */
  readonly late?: boolean | undefined;
  /**
   * With `late`: the message was written in a while in which nothing listened at Discord, as
   * far as whoever raises knows (`GapTold.unheard`), and the line names that as why. Otherwise
   * the line says only that the message comes late.
   */
  readonly unheard?: boolean | undefined;
  /**
   * Whether a message read among what was said before this one was written in a gap that is
   * being read, and would itself have woken the agent at once, by the rules an event of it
   * meets. Nothing while no gap is read.
   */
  toAgent?(message: DiscordMessage): boolean;
  /**
   * The ids of the messages whoever read the place judged said to the agent there so as to wake
   * it: the wake counts those its own read does not reach among the rest said to the agent,
   * and says how many there were where it could read nothing.
   */
  readonly said?: readonly string[] | undefined;
  /**
   * Whether whoever raises tries again later where the read of what was said before failed so:
   * nothing is raised then, and the wake is owed still.
   */
  patient?(read: DiscordRefusal): boolean;
  /**
   * The wake's own read met an app's answer that is still to come, which may have been written
   * while nothing listened: it wakes by the change that ends it, as one heard does.
   */
  met?(message: DiscordMessage): void;
}

/**
 * What whoever read the place judged said to the agent there before the message, for which
 * nothing woke yet and which no wake counted (`discordToldTo`): a wake that waits wakes nobody
 * (ADR-0214), and says of none that it was.
 */
const saidBefore = (
  host: Pick<WakeHost, "kept">,
  heard: DiscordHeard,
  gap: DiscordGapTold,
  awaited: ReadonlySet<string> | undefined,
): string[] => {
  if (heard.waits) {
    return [];
  }
  const told = discordToldOf(host.kept, heard.where.id);
  return (gap.said ?? []).filter(
    (id) =>
      snowflakeBefore(id, heard.message.id) &&
      !discordWoke(host.kept, id) &&
      // An app's answer that had no words until it ended was told by no count.
      (awaited?.has(id) === true || !discordToldIn(told, id)),
  );
};

/**
 * The line of a wake whose read of what was said before came to nothing, by the source's short
 * name of why, with how many of those messages were said to the agent (`saidBefore`) and the
 * command that reads them: the wake is all that tells the agent of them.
 */
const unreadOf = (why: string, said: number, command: string): string =>
  `What was said there before it could not be read (${why})${said === 0 ? "" : `. Of it, ${said} ${said === 1 ? "message was" : "messages were"} said to you as the one that woke you was: ${command}`}`;

/**
 * What a wake carries of the place it was raised in, after the message itself (ADR-0163,
 * ADR-0166), read with the bot's own token:
 *
 * - the message it answers, where it is a reply: Discord sends it along with the event, so it
 *   costs no read. Carried where no wake carried it before and the agent's conversation does
 *   not hold it as its own;
 * - what was said there before the message and since the later of two, the agent's own last
 *   message there and the last message a wake brought it from there, and of that what no wake
 *   carried: the oldest first, each behind a line that says who wrote it and how long before,
 *   the last few, so much of each as their number leaves room for, and where there was more,
 *   how many and the command that reads them. In a thread it is the thread that is read, the
 *   message it was begun from standing where the thread's first message names it. An app's
 *   answer that is still to come is none of it: its words wake the agent, or are news, once
 *   they arrive, and the wake brings the agent the place no further than the first such;
 * - each of the two counts only where the agent's conversation still holds it
 *   (`WakeHost.began`): the first wake of a place in a conversation begun since carries the
 *   last few messages before it, whoever wrote them, the agent's own said as its own;
 * - who else there writes through an app, as an agent's bot does, the last to write first,
 *   with what the agent judges by whether to answer, said in full once for a place in a
 *   conversation of the agent's;
 * - how an answer is sent: every time where several are, with the message the agent read
 *   last, and once for a place where the line is the same at every wake;
 * - what a wake counted as said to the agent and did not carry (`discordToldTo`) is not
 *   carried after it: `wakes` answers whether a message read would itself wake the agent at
 *   once, which is what a count is of, and `awaited` holds the apps' answers that had no words
 *   as they were written, of which no such count told;
 * - while a gap is read (ADR-0325), a message of it among what was said before that would
 *   itself have woken the agent at once is no information of anyone's: it was said to the
 *   agent, and no event of it comes. Its line says so, with its id in a channel outside any
 *   thread, where an answer to it is a reply to it and not to the message that woke, and the
 *   heading says once what the words mean and how many of the messages it does not carry are
 *   such: every one whoever raises the wake judged said to the agent (`DiscordGapTold.said`)
 *   that nothing woke for and the account did not write after, whatever wake brought the agent
 *   past it as information. Where the wake carries nothing of what was said before, a line of
 *   its own says how many. No other wake is changed by this.
 *
 * Where Discord refuses the read or does not answer, a line says so, with why in a short name.
 */
async function beforeOf(
  host: Pick<WakeHost, "kept" | "writers" | "began">,
  client: DiscordClient,
  heard: DiscordHeard,
  servers: readonly string[],
  leading: Promise<{ readonly who: Writers; readonly joined: boolean }>,
  until: AbortSignal,
  gap: DiscordGapTold = {},
  late?: number,
  wakes: (message: DiscordMessage) => boolean = () => false,
  awaited?: ReadonlySet<string> | undefined,
): Promise<Prior> {
  const { message, where, me } = heard;
  // What was written or brought before the agent's conversation began, that conversation holds
  // no more: an id counts only where its moment is of since then.
  const began = host.began?.() ?? 0;
  const held = (one: string): boolean => momentOfSnowflake(one) >= began;
  const keptOf = (name: string): string | undefined => {
    const one = host.kept.get(name);
    return isSnowflake(one) && held(one) ? one : undefined;
  };
  const place = discordPlaceNamed(where);
  // How the agent sends (ADR-0192), the last line of a wake. Where several are, the
  // command that checks at the moment of sending, with the message that woke, which is the
  // last the agent read there: a message of a channel is answered by a reply to it, and a
  // thread in the thread. That a thread may be begun on the message in place of a reply, which
  // is the agent's to choose, is said once for a channel in a conversation of the agent's. In
  // a direct conversation nobody else answers and the command checks nothing: it is the same
  // at every wake, and named once (ADR-0248). Where nothing says whether the place is a
  // channel or a thread, the line is the reply, which holds in either, and offers no thread:
  // that is said once the place is known.
  const fuller =
    (where.direct || !where.thread) &&
    where.unknown !== true &&
    keptOf(answeredAs(where.id)) === undefined;
  const sending: readonly WakePart[] = where.direct
    ? fuller
      ? [{ says: `To answer there, pipe your words to: console agent say ${place}` }]
      : []
    : [
        {
          says: where.thread
            ? `To answer there, pipe your words to: console agent say ${place} --seen ${message.id}`
            : `To answer there, pipe your words to: console agent say discord:${where.id}:${message.id} --seen ${message.id}${fuller ? `, a reply to the message; with --thread "<name>" they begin a thread on it instead` : ""}`,
        },
      ];
  const command = `console agent messages ${place}`;
  // The message it answers came with the event: it is read whether or not the place is.
  const replied = message.reference?.forward === true ? undefined : message.referenced;
  const answer =
    replied?.words === true &&
    !(held(replied.id) && (host.kept.has(carriedAs(replied.id)) || mine(replied, me)))
      ? replied
      : undefined;
  const read = await client.messages(
    where.id,
    { limit: READ_MESSAGES, before: message.id },
    { until },
  );
  const saidToo = saidBefore(host, heard, gap, awaited);
  if (!read.ok) {
    if (gap.patient?.(read) === true) {
      return { parts: [], carried: [], unread: true };
    }
    const { who } = await leading;
    return {
      parts: [
        ...(answer === undefined
          ? []
          : earlierOf(answer, heard, who, servers, MAX_BEFORE_TEXT, true)),
        { says: unreadOf(read.why, saidToo.length, command) },
        ...sending,
      ],
      carried: answer === undefined ? [] : [answer.id],
      answered: fuller,
      counted: [saidToo],
    };
  }
  const page = read.messages.slice(0, READ_MESSAGES);
  const inTime = (one: DiscordMessage, other: DiscordMessage): number =>
    snowflakeBefore(one.id, other.id) ? -1 : snowflakeBefore(other.id, one.id) ? 1 : 0;
  const written = page
    .flatMap((raw) => {
      const one = discordMessageOf(raw, message.server);
      return one === undefined ? [] : [one];
    })
    .sort(inTime);
  /** The first written of the page, whatever it says. */
  const oldest = written[0]?.id;
  const upTo = discordBroughtTo([...written, message], message.at);
  const before = new Map<string, DiscordMessage>();
  for (const one of written) {
    if (discordToCome(one)) {
      gap.met?.(one);
      continue;
    }
    // The first message of a thread begun from a message says nothing itself: the message the
    // thread was begun from stands for it, where Discord sent it along.
    const said = one.starter === true ? (one.referenced ?? undefined) : one;
    if (said?.words === true && snowflakeBefore(said.id, message.id)) {
      before.set(said.id, said);
    }
  }
  const earlier = [...before.values()].sort(inTime);
  const more = page.length >= READ_MESSAGES;
  // What was judged said to the agent there and what this page holds stand apart where more was
  // written before the page and nothing judged reaches into it: what was heard between the two,
  // and whose wakes the console did not take, is still to be read, and is told by no count.
  const stretchesOf = (counted: readonly string[]): readonly (readonly string[])[] => {
    const inPage = (id: string): boolean => oldest === undefined || !snowflakeBefore(id, oldest);
    return !more || gap.said?.some(inPage) === true
      ? [counted]
      : [counted.filter((id) => !inPage(id)), counted.filter(inPage)];
  };
  // Who else writes there as an agent's bot does, the last to write first, the agent itself
  // in its place among them: the account that wrote the message is not woken by it.
  const writers: string[] = [];
  for (const one of earlier.toReversed()) {
    const author = one.author;
    if (
      author?.bot === true &&
      !author.webhook &&
      author.id !== message.author?.id &&
      !writers.includes(author.id)
    ) {
      writers.push(author.id);
    }
  }
  const shown =
    where.direct || writers.every((one) => one === me) ? [] : writers.slice(0, MAX_OTHERS + 1);
  const own = earlier.findLastIndex((one) => mine(one, me));
  const wrote = own !== -1 && held(earlier[own]?.id ?? "0") ? own : -1;
  // What a wake already brought of this place, as the message that woke or among what was said
  // before it, is not carried again: the agent has it, whether or not it answered.
  const mark = keptOf(broughtAs(where.id));
  const brought =
    mark === undefined ? -1 : earlier.findLastIndex((one) => !snowflakeBefore(mark, one.id));
  const last = Math.max(wrote, brought);
  // Nothing of the place is in the agent's conversation, and something was said there before
  // that conversation began: what is carried is what leads up to the message, whoever wrote it.
  const anew = last === -1 && earlier.some((one) => !held(one.id));
  // Nor is what a wake counted as said to the agent, without carrying it (`discordToldTo`):
  // the agent was told of it, with the command that reads it. What was said to nobody between
  // two such messages no count told it of, and is carried as any is. Each by its own place:
  // the message a thread was begun from is one of the thread's channel.
  const stretches = new Map<string, ReturnType<typeof discordToldOf>>();
  const countedBefore = (one: DiscordMessage): boolean => {
    const spans = stretches.get(one.channel) ?? discordToldOf(host.kept, one.channel);
    stretches.set(one.channel, spans);
    return discordToldIn(spans, one.id) && wakes(one);
  };
  const since = earlier
    .slice(last + 1)
    .filter((one) => !(held(one.id) && (host.kept.has(carriedAs(one.id)) || countedBefore(one))));
  const latest = since.toReversed().slice(0, anew ? MAX_BEFORE_ANEW : MAX_BEFORE);
  // While a gap is read (ADR-0325): which of them, written in it, would each have woken the
  // agent at once. What the line of such a message ends with: in a channel outside any thread,
  // where an answer is a reply to one message, the id an answer to it names.
  // Never by a wake that waits: it wakes nobody, so what it carries is information, all of it,
  // and a message said to the agent keeps the wake of its own.
  // What stands before the account's own later message there is let go, unmarked and uncounted,
  // whichever conversation of the agent's that was written in: the account was there since. By
  // the place: the message a thread was begun from is of the thread's channel, and what the
  // account wrote in the thread lets nothing go there, as the read of the channel has it.
  const wroteAt = earlier.findLast((one) => one.channel === where.id && mine(one, me))?.id;
  const letGo = (id: string): boolean => wroteAt !== undefined && snowflakeBefore(id, wroteAt);
  // Judged in their order, all that was read: one that has the account follow the thread, which
  // the agent may have by now, has what stands after it said to the agent (`discordSaidInGap`).
  const judged = heard.waits ? [] : earlier.filter((one) => gap.toAgent?.(one) === true);
  const toAgent = new Set(
    judged
      .filter((one) => since.includes(one) && !(one.channel === where.id && letGo(one.id)))
      .map((one) => one.id),
  );
  // What whoever read the place judged said to the agent that no line of this wake marks:
  // counted among the rest said to the agent, whatever a mark says and whichever wake carried
  // it before as information, since nothing woke for it (`saidToo`). So it is further back
  // than this read reaches.
  const further = saidToo.filter((id) => !toAgent.has(id) && !letGo(id));
  const beyond = further.length;
  const tooOf = (one: DiscordMessage): string =>
    !toAgent.has(one.id)
      ? ""
      : where.direct || where.thread
        ? ", said to you too"
        : `, said to you too: the message ${one.id}`;
  // The message it answers is carried apart only where it is not among those carried anyway.
  const answers =
    answer !== undefined && !latest.some((one) => one.id === answer.id) ? answer : undefined;
  // Who wrote each, as the console says it (ADR-0164), asked at once for all whose account is
  // another than that of the message that woke, which is asked of beside the read.
  const theirs = new Map<string, DiscordMessage>();
  for (const one of shown) {
    const written = earlier.findLast((each) => each.author?.id === one && each.author.bot);
    if (one !== me && written !== undefined) {
      theirs.set(one, written);
    }
  }
  const { who: first, joined } = await leading;
  const rest = await writersOf(
    host,
    [...latest, ...theirs.values(), ...(answers === undefined ? [] : [answers])]
      .filter((one) => !mine(one, me) && one.author?.id !== message.author?.id)
      .flatMap((one) => discordAccountsOf(one, servers)),
    until,
  );
  const who: Writers = (account) => first(account) || rest(account);
  const knownOf = (one: DiscordMessage): string =>
    discordAccountsOf(one, servers)
      .map((account) => who(account))
      .find((said) => said !== "") ?? "";
  const named = shown
    .map((one) => {
      const written = theirs.get(one);
      return one === me ? "you" : `${one}${written === undefined ? "" : knownOf(written)}`;
    })
    .join(", ");
  // What to judge by is said once for a place in a conversation of the agent's (ADR-0166):
  // after that the line names who else writes there, which is what changes.
  const brief = keptOf(judgedAs(where.id)) !== undefined;
  const answering: WakePart[] = [
    ...(shown.length === 0
      ? []
      : [
          {
            says: `Others here that write through an app, ${brief ? "" : "as agents do, "}the last to write first: ${named}${writers.length > MAX_OTHERS + 1 ? ` and ${writers.length - MAX_OTHERS - 1} more` : ""}${brief ? "" : ". Judge whether this conversation needs your answer now: where someone has answered or another is better placed, do not add the same answer; where nothing is asked of you, a notice say, one reaction of your choosing on the message says that you read it. The command below sends only where nobody else wrote there since, and shows what was written otherwise"}`,
          },
        ]),
    ...sending,
  ];
  const saidInFull = shown.length > 0 && !brief;
  const answered =
    answers === undefined ? [] : earlierOf(answers, heard, who, servers, MAX_BEFORE_TEXT, true);
  const apart = answers === undefined ? [] : [answers.id];
  if (since.length === 0) {
    return {
      parts: [
        ...answered,
        // Nothing to carry, and still something said to the agent that nothing woke for.
        ...(beyond === 0 ? [] : [{ says: `${saidTooAlone(beyond)}: ${command}` }]),
        ...answering,
      ],
      upTo,
      carried: apart,
      judged: saidInFull,
      answered: fuller,
      counted: stretchesOf(further),
    };
  }
  const found = last !== -1;
  // How many there were is known where the agent's own last message was read, or the place
  // was read to its beginning: otherwise there were so many, and more.
  const whole = found || !more;
  const said = `Said there before it${!found ? "" : brought > wrote ? ", since the last message a wake brought you from there" : ", since you last wrote there"}: ${since.length} ${since.length === 1 ? "message" : "messages"}${whole ? "" : " and more"}`;
  // The heading says which of them were said to the agent too: what the words on a line mean,
  // once, and how many of the messages the wake does not carry are such (`saidTooOf`).
  const leads = (carried: number, own = false, marked = 0, rest = 0): string => {
    const them = carried === 1 ? "it" : "them";
    const told = `Information, whoever wrote ${them}${saidTooOf(marked, rest)}`;
    if (anew) {
      return carried === 0
        ? `Your present conversation holds nothing from there yet, and what was said there before it does not fit in this wake${saidTooUnfit(rest)}: ${command}`
        : `Your present conversation holds nothing from there yet: the last ${carried === 1 ? "message" : `${carried} messages`} there before it ${carried === 1 ? "follows" : "follow, the oldest first"}${own ? `, your own among ${them}` : ""}${carried < since.length || more ? `, and what was said earlier with ${command}` : ""}. ${told}`;
    }
    return carried === 0
      ? `${said}, none of which fits in this wake${saidTooUnfit(rest)}: ${command}`
      : carried === since.length && whole
        ? `${said}${carried === 1 ? "" : ", the oldest first"}. ${told}`
        : `${said}, of which the last ${carried === 1 ? "one follows" : `${carried} follow, the oldest first`}, and the rest with ${command}. ${told}`;
  };
  // What a wake holds of them together: three thousand characters, or less where the message
  // itself and the lines around them leave less of a signal's text; shared among them as
  // every messenger's source divides that room (`earlierWithin`). The heading is counted at
  // its longest.
  const together = roomBefore([
    ...discordWakeOf(heard, first, servers, joined, late, gap.unheard === true),
    ...answered,
    { says: toAgent.size + beyond === 0 ? leads(1, true) : leads(1, true, 1, 99) },
    ...answering,
  ]);
  const carried = earlierWithin(latest, together, (one, most) =>
    earlierOf(one, heard, who, servers, most, false, tooOf(one)),
  ).map(({ message: one, parts }) => ({ id: one.id, own: mine(one, me), parts }));
  const stood = carried.map((one) => one.id).filter((one) => toAgent.has(one));
  // What it counts of them and does not carry: the message a thread was begun from is of the
  // thread's channel, of which this wake tells nothing else.
  const uncarried = [...toAgent].filter((id) => !stood.includes(id));
  const here = (id: string): boolean => (before.get(id)?.channel ?? where.id) === where.id;
  return {
    parts: [
      ...answered,
      {
        says: leads(
          carried.length,
          carried.some((one) => one.own),
          stood.length,
          toAgent.size - stood.length + beyond,
        ),
      },
      ...carried.flatMap((one) => [...one.parts]),
      ...answering,
    ],
    upTo,
    carried: [...apart, ...carried.map((one) => one.id)],
    judged: saidInFull,
    answered: fuller,
    stood,
    counted: stretchesOf([...uncarried.filter(here), ...further]),
    elsewhere: uncarried.filter((id) => !here(id)),
  };
}

/** How many places are remembered for each source as asked of no more, before all are forgotten. */
const MAX_NO_MORE = 500;
/**
 * The places asked of no more, by what each source knows: those Discord refused the question
 * of, and those it answered of and left the source no wiser, whose next answer would say no
 * other. None of them is asked of twice while it is remembered.
 */
const noMoreOf = new WeakMap<object, Set<string>>();

/**
 * A message that wakes, by what Discord answers of its place where the source knows too little
 * of it: asked once, and taken into what the source knows. As it was heard, where nothing is
 * to ask or nothing was answered.
 *
 * What Discord answers of the place and the source cannot take, a place of another server
 * than the message's or of none, or of a kind the source keeps none of, settles the question
 * as a refusal does: one request, and not one a wake. A thread the source knew there by a word
 * of the bot's membership alone is known no more for such an answer (`discordPlaceSaid`).
 */
async function placed(
  client: DiscordClient,
  heard: DiscordHeard,
  state: DiscordState | undefined,
  until: AbortSignal,
): Promise<DiscordHeard> {
  if (state === undefined) {
    return heard;
  }
  if (!discordPlaceUnsure(heard, state)) {
    // By what the source knows now: a wake that waited behind the one that asked goes under
    // the same key, and asks nothing.
    return discordHeardKnown(heard, state);
  }
  const { id, server } = heard.where;
  const noMore = noMoreOf.get(state) ?? new Set<string>();
  noMoreOf.set(state, noMore);
  if (noMore.has(id)) {
    // By what the source knows now here too, which may be more than as the message was heard:
    // a word of the bot's membership of the thread, say, that came before this wake's turn.
    return discordHeardKnown(heard, state);
  }
  const asked = discordStateAsks(state);
  const answer = await client.channel(id, { until });
  let settled: boolean;
  if (!answer.ok) {
    // Discord's own refusal of the place, as a read after a gap counts one: a token Discord
    // refuses says nothing of the place, nor does a refusal that carries no code of Discord's,
    // which a door before it may answer, and the next wake from there asks again.
    settled = !discordForNow(answer);
  } else if (answer.channel.id !== id) {
    // An answer that names another place says nothing of this one.
    settled = false;
  } else {
    if (answer.channel.server === server) {
      discordStateLearns(state, answer.channel, asked);
    } else {
      // A place of another server than the message's, or of none, is nothing the source
      // takes: only a word of membership that named it a thread of this server stands no more.
      discordPlaceSaid(state, answer.channel, answer.channel.server);
    }
    // Answered of the place, and the source knows it no better: the next would say no other.
    settled = discordPlaceUnsure(heard, state);
  }
  if (settled) {
    if (noMore.size >= MAX_NO_MORE) {
      noMore.clear();
    }
    noMore.add(id);
  }
  return discordHeardKnown(heard, state);
}

/**
 * Raises the wake of one message, with who wrote it and what it carries of its place, all of it
 * asked within one wait, and keeps what the agent was brought by it, once the console took it:
 * the message itself, so that it is not raised again where its event comes again; each message
 * it carries of what was said before, so that none is carried twice; the message as the last a
 * wake brought from its place, where what was said before it was read, and otherwise a thread by
 * its name alone (`NOTHING_BROUGHT`); and that a wake said in full, of that place, what the
 * agent judges by and how it answers. A message the wake carried
 * as said to the agent too (`beforeOf`, ADR-0325) is kept as one that woke: nothing raises it
 * again. What it counted so and did not carry is kept by the place, in one name whatever the
 * count (`discordToldTo`), and the message a thread was begun from, which is of another place,
 * as one that woke: nothing raises or counts that again either. While a gap is read,
 * what woke is marked apart besides, and what a place was told of, so that a read of the gap
 * raises none of it again however many names were kept since (`gapMark`, `gapMarkTold`).
 *
 * Named in a thread it is no member of, or woken by what stands after such a message there, the
 * bot joins it within the same wait, and the wake says that the account follows the thread only
 * where Discord took the joining.
 *
 * Where the source knows too little of the place to name it as it will from then on
 * (`discordPlaceUnsure`: a thread it does not know, or a place nothing says the kind of),
 * Discord is asked of the place once, within the same wait, and what it answers is taken into
 * what the source knows (`state`): the wake's key and its lines follow from that, so that one
 * thread goes under one key. Where it does not answer, the wake says what is known and no
 * more. A place Discord refused the question of, by a refusal of its own (`discordForNow`), is
 * not asked of again.
 *
 * The id of a message is kept, and of where it was written, never a word of one.
 *
 * Answers whether the agent has the message: the console took the wake, or it woke already.
 */
export async function raiseDiscordWake(
  host: WakeHost,
  client: DiscordClient,
  first: DiscordHeard,
  servers: readonly string[],
  reading: AbortSignal,
  state?: DiscordState,
  gap: DiscordGapTold = {},
): Promise<boolean | "unread"> {
  const { message } = first;
  const name = carriedAs(message.id);
  if (discordHas(host.kept, first, state?.awaited)) {
    return true;
  }
  // Who wrote decides whether it wakes at once (ADR-0354): what is held for the hand-over, or
  // left by the account's word, is nothing a wake is owed for. A read found it, of a gap or a
  // gathering's, so it waits for no writer to be done.
  if (gap.judged !== true) {
    const how = await discordTaken(host, first, servers, reading);
    if (how === "held" || how === "left") {
      return true;
    }
  }
  // By Discord's clock, which its message's moment is of, where an answer of its said it.
  const late =
    gap.late === true
      ? Math.max(0, ((host.now?.() ?? 0) + (client.ahead() ?? 0) - message.at) / 1000)
      : undefined;
  const { parts, prior, heard } = await within(host, reading, async (until) => {
    // Who wrote, as the console says it (ADR-0164), is asked beside the read of the place and
    // not after it: a messenger that does not answer costs the wake's first line nothing.
    const writer = writersOf(askedOnce(host), discordAccountsOf(message, servers), until);
    const heard = await placed(client, first, state, until);
    const { where } = heard;
    let hears: ReturnType<typeof discordHearsOf> | undefined;
    // The bot joins the thread the message has the account follow, and one that a message
    // before it does (`DiscordState.begun`), where it is no member by now.
    const joins =
      where.thread &&
      !(
        state !== undefined &&
        (discordMemberOf(state, where.id) || discordEndedSince(state, where.id))
      ) &&
      (heard.joins ||
        (state?.begun.has(where.id) === true &&
          discordHearsOf(host.listens(), host.kept, state).followsThread(where.id)));
    // From when on the account follows it, which this message may stand long after: a word that
    // lets the thread go is weighed against that. As it is known now and not as Discord answers,
    // since the word may be heard between the two.
    const made = state?.begun.get(where.id)?.at ?? message.at;
    const joining = joins
      ? client.join(where.id, { until }).then((answer) => {
          if (answer.ok) {
            // Known from the answer, before the event that says it too.
            if (state !== undefined) {
              discordStateJoined(state, where.id, host.now?.() ?? Date.now(), made);
              // A word that let the thread go may have been done with while the join was on its
              // way, the bot being no member then: it is looked at again.
              const word = discordHearsOf(host.listens(), host.kept, state).threadWord(where.id);
              if (word?.off === true) {
                host.kept.delete(saidAs(where.id));
              }
            }
          } else {
            if (state !== undefined) {
              discordStateRefused(state, where.id, answer);
            }
            host.log(
              `the discord wake source could not join a thread the account was named in (${answer.why})`,
            );
          }
          return answer.ok;
        })
      : Promise.resolve(true);
    const leading = Promise.all([writer, joining]).then(([who, joined]) => ({ who, joined }));
    // A read that fails in a way of its own costs the wake nothing: it goes as it stands, and
    // says how many of the messages it could not read were said to the agent, as one Discord
    // refused does.
    // Whether a message read there would itself wake the agent at once, by the rules an event
    // of it meets, and had words to from the first: what a wake counted before is told of by
    // that (`discordToldTo`).
    const wakes = (one: DiscordMessage): boolean => {
      if (state === undefined) {
        return false;
      }
      hears ??= discordHearsOf(host.listens(), host.kept, state);
      const meant = discordMeantOf(
        one,
        heard.where.direct ? DISCORD_CHANNEL.direct : undefined,
        state,
        hears,
      );
      return meant?.what === "wakes" && !meant.heard.waits && !state.awaited.has(one.id);
    };
    // Remembered as one that had no words yet, too: what this wake counts tells nothing of it.
    const met = (one: DiscordMessage): void => {
      if (state !== undefined) {
        discordStateHeard(state, one);
      }
      gap.met?.(one);
    };
    const prior = await beforeOf(
      host,
      client,
      heard,
      servers,
      leading,
      until,
      { ...gap, met },
      late,
      wakes,
      state?.awaited,
    ).catch((): Prior => {
      if (gap.patient?.({ ok: false, why: "failed", refused: false }) === true) {
        return { parts: [], carried: [], unread: true };
      }
      const said = saidBefore(host, heard, gap, state?.awaited);
      const command = `console agent messages ${discordPlaceNamed(heard.where)}`;
      return {
        parts: [{ says: unreadOf("failed", said.length, command) }],
        carried: [],
        counted: [said],
      };
    });
    const { who, joined } = await leading;
    // A thread the account's own word says to follow is one it follows whether Discord took the
    // joining yet or not, and is let go by the same command: but where Discord refused it for good.
    // Said of a message that woke by that alone: a naming there begins no following of its own.
    const follows =
      joined ||
      (heard.kind === "thread" &&
        state?.begun.has(where.id) === true &&
        discordHearsOf(host.listens(), host.kept, state).threadWord(where.id)?.off === false);
    return {
      parts: discordWakeOf(heard, who, servers, follows, late, gap.unheard === true),
      prior,
      heard,
    };
  });
  if (prior.unread === true) {
    // Owed still: whoever raises tries again, once what was said before can be read.
    return "unread";
  }
  const { where } = heard;
  const taken = await host
    .raise({
      key: heard.key,
      parts: [...parts, ...prior.parts],
      // Said to others in a thread the account follows: read with what wakes it next (ADR-0214).
      ...(heard.waits ? { waits: true } : {}),
    })
    .catch((error: unknown) => {
      host.log(
        `a wake from discord was not raised (${error instanceof Error ? error.name : "error"})`,
      );
      return false;
    });
  if (!taken) {
    return false;
  }
  for (const one of prior.carried) {
    // One that woke stays one that woke, though it is carried again among what led up to this
    // message, in a conversation begun since: its own event, come again, wakes nobody twice.
    // And one carried as said to the agent too woke with this one.
    const carried = carriedAs(one);
    const stood = prior.stood?.includes(one) === true;
    keepDiscord(host.kept, carried, stood || host.kept.get(carried) === "woke" ? "woke" : "said");
    if (stood) {
      gapMark(host.kept, one);
    }
  }
  // What the wake counted as said to the agent and did not carry: the agent was told of it,
  // with the command that reads it, and nothing raises it, or counts it again in the same
  // conversation. Kept by the place, in one name whatever the count, and the one of another
  // place by its own: nobody told the agent of what else was written there about that time.
  for (const stretch of prior.counted ?? []) {
    discordToldTo(host.kept, where.id, stretch);
    for (const one of stretch) {
      // An app's answer that ended before this wake was counted with its words.
      state?.awaited.delete(one);
    }
  }
  for (const one of prior.elsewhere ?? []) {
    keepDiscord(host.kept, carriedAs(one), "woke");
    gapMark(host.kept, one);
  }
  keepDiscord(host.kept, name, "woke");
  gapMark(host.kept, message.id);
  if (prior.judged === true) {
    keepDiscord(host.kept, judgedAs(where.id), message.id);
  }
  if (prior.answered === true) {
    keepDiscord(host.kept, answeredAs(where.id), message.id);
  }
  if (prior.upTo !== undefined) {
    keepBrought(host.kept, where.id, prior.upTo);
    // What an outsider wrote there before it the wake carried: it waits for no hand-over.
    if (host.now !== undefined) {
      outsidersOf(host, DISCORD_OUTSIDE).brought(where.id, prior.upTo);
    }
  } else if (where.thread && !host.kept.has(broughtAs(where.id))) {
    // Nothing of the place was brought: a thread is kept by name all the same, which is how a
    // read after a gap finds it where no session names it any more (ADR-0325).
    keepDiscord(host.kept, broughtAs(where.id), NOTHING_BROUGHT);
  }
  return true;
}
