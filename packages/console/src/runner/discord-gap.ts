import {
  type DiscordHeard,
  type DiscordHears,
  type DiscordMeant,
  type DiscordNoted,
  type DiscordPlace,
  type DiscordState,
  discordBare,
  discordHearsOf,
  discordJoinedSince,
  discordMeantOf,
  discordStateAsks,
  discordStateFollows,
  discordStateLearns,
  discordThreadPlaced,
  MAX_SERVERS,
} from "./discord-event.js";
import {
  broughtAs,
  carriedAs,
  directAs,
  discordHas,
  discordKeptPlaces,
  followedAs,
  keepFollowed,
} from "./discord-kept.js";
import { type DiscordMessage, discordMessageOf } from "./discord-message.js";
import { discordWakesAmong } from "./discord-outsiders.js";
import {
  DISCORD_CHANNEL,
  DISCORD_READ_MOST,
  type DiscordChannel,
  type DiscordClient,
  type DiscordRefusal,
  discordForNow,
  discordLasts,
  isDiscordThread,
  isForum,
  isSnowflake,
  momentOfSnowflake,
  snowflakeAt,
  snowflakeBefore,
} from "./discord-rest.js";
import { raiseDiscordWake } from "./discord-wake.js";
import {
  GAP_AGAIN_MS,
  GAP_HOLD_MOST_S,
  GAP_MARGIN_MS,
  GAP_WAKES,
  type GapPass,
  type GapTold,
  gapPaced,
  gapSince,
  gapSpan,
  raisedInTurn,
  saidLatest,
  sharedOut,
} from "./messenger-gap.js";
import { type OutsideGap, type OutsideQuiet, quietSaid } from "./messenger-outsiders.js";
import type { WakeQueue } from "./messenger-queue.js";
import { stretchOf } from "./messenger-words.js";
import type { WakeHost } from "./types.js";

// What was written at Discord while nothing listened (ADR-0325): the read of a gap, on what
// every messenger's source shares (`messenger-gap.ts`). A session gone on with is sent again
// what it missed, by Discord itself; a session begun anew is sent nothing of it, so the source
// reads the places something may have been said to the agent in, with the bot's own token, and
// hands each message to the rules an event of it meets. A message is data: read by schema, its
// id held to its shape and to the place it was asked of, and nothing of it reaches a line of
// the source's.

/**
 * What one sweep of a gap reads at the most, over all its passes: so many places, and of each
 * the latest so many messages written in the gap, a page of Discord's at a time. Of the places,
 * so many direct conversations, the latest heard in. Of the rest, so many are held for the
 * channels and threads the account follows by nothing, where a message that names it or calls
 * it would have woken it, and what either kind leaves goes to the other.
 */
export const DISCORD_GAP_PLACES = 200;
export const DISCORD_GAP_DIRECT = 100;
export const DISCORD_GAP_OTHERS = 40;
export const DISCORD_GAP_MESSAGES = 200;
/**
 * How many places the source keeps a name of and the session names not are asked of in one
 * sweep, the latest kept first: a thread archived since is one, and it is read where Discord
 * says it is a thread of a server the bot is in, written in since the gap began.
 */
export const DISCORD_GAP_ASKED = 20;
/**
 * How a pass keeps to Discord's limits on requests: one request after another, so long apart,
 * which leaves the reads of a wake and what the account sends their share. Where Discord says
 * to wait, a read is held for as long as it says and asked again: so many times a read, and so
 * long a pass in all. Past either the pass asks no more, and neither does it once so many
 * reads in a row went unanswered: what it did not read is the next pass's.
 */
export const DISCORD_GAP_PACE_MS = 500;
export const DISCORD_GAP_HOLDS = 3;
export const DISCORD_GAP_HELD_S = 300;
export const DISCORD_GAP_UNANSWERED = 3;
/**
 * A limit Discord names for longer than a pass holds for at a time, as a pass takes it. Discord
 * counts requests by route, and the reads of one place are a route of their own: such a limit
 * is that place's, which is left to the next pass, and the pass goes on. Where it is a limit
 * on every call, the places after it say the same at no request, and the pass asks no more
 * once so many in a row did (`DISCORD_GAP_UNANSWERED`).
 */
const LIMITED_LONG = "limited_for_long";
/** How often a pass looks whether the servers a session named were said, while they are waited for. */
const SERVERS_LOOK_MS = 500;
/** How many reasons of a refusal the runner's line names. */
const MAX_WHYS = 5;

/**
 * What the source holds while it runs, as whatever is added to its listening is handed it: the
 * read after a gap begins from here.
 */
export interface DiscordRunning {
  readonly host: WakeHost;
  /** What the source knows of where its bot is: the servers, their channels and threads with the last message of each, and the threads the bot is a member of. */
  readonly state: DiscordState;
  /** The calls of the bot, by the token the account keeps now; nothing while it keeps none. */
  client(): DiscordClient | undefined;
  /** A read of a gap, or a wake's own of what was said before, met a message: an app's answer that is still to come wakes by the change that ends it, as one heard does. */
  met(message: DiscordMessage): void;
  /** The ids of the apps' answers in a place that were still to come as the source last heard or met them. */
  awaited(place: string): ReadonlySet<string>;
  /**
   * Takes a message by the rules an event of one meets, whoever read it: it wakes, is noted, or
   * is nobody's. Answers what it meant. With `read`, the message is one a read answered: where
   * it wakes, it is handed to `read` and not to its turn among the wakes, it waits for no
   * event to come after it, and where it wakes nobody whoever read it notes it (`note`).
   */
  take(
    message: DiscordMessage,
    channelType: number | undefined,
    read?: (heard: DiscordHeard) => void,
  ): DiscordMeant | undefined;
  /** Raises the wake of a message that wakes, in its turn among the wakes. */
  hear(heard: DiscordHeard): void;
  /** Notes a message that woke nobody in a channel the account follows, to be handed over gathered. */
  note(noted: DiscordNoted): void;
  /** A thread was read: where a message has the account follow it and the bot did not join it by then, the bot joins it. */
  follows(thread: string): void;
  /**
   * The threads a read is at, each with what the session brings of it meanwhile that is nobody's
   * as it is heard, in their order: the page may have been answered before it was written, and a
   * message of the gap before it may have the account follow the thread.
   */
  readonly meanwhile: Map<string, DiscordMessage[]>;
  /** The one order of the source's wakes. */
  readonly queue: Pick<WakeQueue, "after">;
  /**
   * Whether whoever wrote a message sees that the agent has it, asked as its wake is on its
   * way: the bot is shown as typing where it was said to the agent itself, unless `typed` is
   * false, for a wake that may come back with nothing raised.
   */
  shows(heard: DiscordHeard, typed?: boolean): boolean;
  /** Shows the bot as typing where a message was said to the agent itself: for a wake that went up. */
  types(heard: DiscordHeard): void;
  /** The servers the session named as the bot's, and whether they are waited for still. */
  named(): readonly string[];
  waits(): boolean;
  /**
   * How many sessions were begun anew since the source ran. Each empties what the source knows
   * and has Discord say every server again: a pass that sees the count move judges nothing
   * against what was emptied, and lists the places once more.
   */
  sessions(): number;
}

/**
 * While a gap is read: whether a message read among what was said before another was written in
 * it and would itself have woken the agent at once, by the rules an event of it meets. Such a
 * message is said to the agent and no event of it comes, so the wake that carries it says so
 * (`raiseDiscordWake`). `direct` says that it was read in a direct conversation. The gap's
 * beginning is a moment of the machine's and a message's is Discord's: `ahead` is how far
 * Discord's clock is ahead of the machine's where an answer of its said (`DiscordClient.ahead`),
 * and the gap begins earlier by what it is behind, as the read of the gap does (`gapSpan`).
 * What it says of a thread is of the messages before this one too: whoever asks does so in the
 * order they were written, since one that has the account follow the thread has what stands
 * after it said to the agent (`discordFollowsRead`).
 */
export function discordSaidInGap(
  running: Pick<DiscordRunning, "host" | "state">,
  message: DiscordMessage,
  direct: boolean,
  ahead?: number,
): boolean {
  const { host, state } = running;
  const since = gapSince(host.kept, host.now?.() ?? 0, message.channel);
  if (
    since === undefined ||
    !snowflakeBefore(snowflakeAt(gapSpan({ since, stood: since }, ahead).from), message.id)
  ) {
    return false;
  }
  const hears = discordHearsOf(host.listens(), host.kept, state);
  const meant = discordMeantOf(message, direct ? DISCORD_CHANNEL.direct : undefined, state, hears);
  if (meant !== undefined) {
    discordFollowsRead(running, meant, message, hears);
    if (state.begun.get(message.channel)?.at === message.at) {
      // Kept as the event of it would be: the read of the gap may come to it only later, or in
      // the next run of the source, and a word that let the thread go before it is outweighed.
      keepFollowed(host.kept, message.channel, message.id);
    }
  }
  return meant?.what === "wakes" && !meant.heard.waits;
}

/**
 * Has the account follow a thread from a message a read answered, as from one heard
 * (`discordStateFollows`), but for one the source met before, in the minute before the gap say:
 * its following began then, and what Discord said of the bot's membership since stands, somebody
 * having taken the bot out of the thread say. Met before is a message the agent has, and
 * of the account's own one no later than the latest a session of this run brought, or, where it
 * is from before the gap, than the latest a run before kept of the thread (`followedAs`).
 */
export function discordFollowsRead(
  running: Pick<DiscordRunning, "host" | "state">,
  meant: DiscordMeant,
  message: DiscordMessage,
  hears: DiscordHears,
): void {
  const { host, state } = running;
  if (meant.what === "wakes" && discordHas(host.kept, meant.heard, state.awaited)) {
    return;
  }
  if (meant.what === "own") {
    const upTo = (one: string | undefined): boolean =>
      isSnowflake(one) && !snowflakeBefore(one, message.id);
    const now = host.now?.() ?? 0;
    const since = gapSince(host.kept, now, message.channel);
    const before =
      since !== undefined &&
      message.at < since + GAP_MARGIN_MS + (state.now === undefined ? 0 : state.now() - now);
    if (
      upTo(state.wrote.get(message.channel)) ||
      (before && upTo(host.kept.get(followedAs(message.channel))))
    ) {
      return;
    }
  }
  discordStateFollows(state, meant, message, hears);
}

/** A place a sweep reads: its id, the server it is of, and its kind as Discord numbers it. */
interface Swept {
  readonly id: string;
  readonly server: string | undefined;
  readonly type: number;
  readonly kind: "direct" | "channel" | "thread";
  /** The last message Discord says was written there, where the place is read for it. */
  readonly last?: string | undefined;
  /** What Discord said of its last message as it named the place to the session (`DiscordPlace.told`). */
  readonly told?: string | undefined;
  /** What Discord answered of it, where no session names it and the pass asked: what the source knows it by. */
  readonly answered?: DiscordChannel | undefined;
  /** The source's count as that question was sent (`discordStateAsks`): what the answer is weighed by where it is taken again. */
  readonly asked?: number | undefined;
}

/**
 * How a sweep stands after a pass, held in memory from one pass to the next (`gapWatch`): what
 * the next pass goes on from, so that nothing read is read again and one wake a place holds for
 * the whole sweep. A place is named by its id, which is of one place in all of Discord.
 */
export interface DiscordLeft {
  /** The bot the sweep was read as: what a pass leaves is that bot's, and another bot's token begins the read anew. */
  me: string | undefined;
  /** Whether the pass before could ask nothing, and the runner's line said so: it says so once. */
  unasked: boolean;
  /**
   * How far Discord's clock was ahead of the machine's as the first pass that could tell began,
   * by the latest answer of Discord's that said its moment (`DiscordClient.ahead`): every pass
   * of the sweep reads between the same two moments of Discord's by it. Nothing while none did.
   */
  ahead: number | undefined;
  /** The places taken among those one sweep reads, and those past that. */
  readonly taken: Set<string>;
  readonly past: Set<string>;
  /** The places read, and those Discord refused: no pass reads one again. */
  readonly done: Set<string>;
  /** The places Discord was asked of, which the session did not name, and answered or refused. */
  readonly asked: Set<string>;
  /**
   * What Discord answered of such a place where the pass left it to the next: of a server the
   * session named and Discord did not say, not judged against a session begun anew, or its
   * read not answered for. The next pass judges it by this, with no second question and no
   * second place among those asked of, weighed by the source's count as the question was sent
   * (`discordStateAsks`).
   */
  readonly answers: Map<string, { readonly channel: DiscordChannel; readonly asked: number }>;
  /**
   * The places whose last answer was none of Discord's own (`lasts`), each with the source's
   * short name of why: a pass asks of them after the other places, and the last line names why.
   */
  readonly lasting: Map<string, string>;
  /** What was said to the agent, by place (`saidLatest`), and the places that are owed no wake any more: raised, or nothing to raise. */
  readonly places: ReturnType<typeof saidLatest<DiscordHeard>>;
  readonly handed: Set<string>;
  /** The messages it raised no wake for by who wrote them (ADR-0354), each by its id: what the runner's line counts. */
  readonly quiet: OutsideQuiet;
  /**
   * The places a message of the gap has the account follow from there on, a channel or a thread
   * it was named in: the one wake of the place says so, whichever message of it wakes, since the
   * message that began it has no wake of its own to say it in.
   */
  readonly begun: Map<string, "channel" | "thread">;
  /** What the runner's line says, in counts. */
  readonly counts: {
    direct: number;
    channel: number;
    thread: number;
    raised: number;
    /** Places of which there was more than a sweep reads of one. */
    longer: number;
    /** Places the source keeps a name of and the session names not, past those a sweep asks Discord of. */
    unnamed: number;
    /** Places refused, by the source's word of why. */
    readonly refused: Map<string, number>;
  };
}

const inTime = (one: string, other: string): number =>
  snowflakeBefore(one, other) ? -1 : snowflakeBefore(other, one) ? 1 : 0;

/** Whether an answer says nothing of the place and may last. */
const lasts = discordLasts;
/** The names a read goes unanswered by, beside those. */
const UNANSWERED: readonly string[] = ["failed", "no_answer", "unavailable", LIMITED_LONG];
/** What a place that Discord says was written in answers where it holds no message for the bot: the name a gathering has for it. */
const NO_MESSAGES = "no_messages";

/**
 * Whether a read came to nothing for now, and may not at the next pass: a limit Discord names,
 * a request that did not go through or was not waited for, a failure of Discord's own, a token
 * Discord takes no more, which the account may replace, and what says nothing of the place
 * (`lasts`). Anything else Discord answered is its refusal of the place. A wake that asks
 * Discord of its place goes by the same notion, which is one (`discordForNow`).
 */
const forNow = discordForNow;

/**
 * What a read after a gap judged said to the agent in a place (ADR-0325), by the ids: the wake
 * of an event heard there before the read raised its own counts them, so that nothing of them
 * is hidden behind it.
 */
export const discordGapSaid = (left: DiscordLeft | undefined, place: string): readonly string[] =>
  left?.places.woke(place) ?? [];

/** Whether a read after a gap still owes a place its wake (ADR-0325): a gathering reads no such place, and keeps its note. */
export const discordGapOwes = (left: DiscordLeft | undefined, place: string): boolean =>
  left?.places.places().includes(place) === true && !left.handed.has(place);

/**
 * One pass of a sweep (ADR-0325): reads what was written between a moment at which the source
 * stopped listening and the one at which a session stood again, and hands each message to the
 * rules an event of it meets (`DiscordRunning.take`). It answers what it leaves for the next
 * pass, or nothing where the sweep is through.
 *
 * - The direct conversations the source keeps by name, the latest heard in first: Discord
 *   lists a bot none of them, so one nobody wrote in before the gap is not found.
 * - Once the servers the session named were said, or were waited for as long as they are, the
 *   channels and threads of those said in which Discord says something was written since the
 *   gap began (`last_message_id`): first the threads the bot is a member of and the channels
 *   the account follows, then the places the source keeps a name of and the session names not,
 *   a thread archived since say, then every other channel and thread, where a message that
 *   names the account or calls it would have woken it. A channel Discord hides from the bot is
 *   asked nothing. Discord is asked first of a thread whose membership no event said, where the
 *   source keeps a name of it. The places are listed again where Discord says a server while
 *   the pass reads, so that a pass reads the places of every server said by its end.
 * - A session begun anew while a pass reads empties what the source knows and has every server
 *   said again: the pass hands the messages of a place to the rules only once those servers
 *   were said, or were waited for as long as they are, lists the places once more by what that
 *   session said, and leaves a place the source does not hold then to the next pass.
 * - Of each place the latest messages before the moment the session stood, a page at a time
 *   back to the gap's beginning: what Discord's page says of a read is that it answers the
 *   newest first, and a wake reads what was said before a message the same way.
 * - Between two moments of Discord's (`gapSpan`): its clock is measured against the machine's
 *   by the moment the latest answer of its said it was sent at as the sweep's first pass began
 *   (`DiscordClient.ahead`), the one that said where to connect for a session begun anew. Where
 *   none said one, no upper moment is put on the read: a place is read from its latest message.
 * - In each place where something was said to the agent, one message is raised for the whole
 *   sweep (`saidLatest`), in its turn among the wakes and one at a time (`raisedInTurn`), with
 *   the line that says it comes late. A message that woke already is raised by nothing here,
 *   nor is one whose wake would wait that another wake carried since.
 * - So many wakes a pass. A place past that keeps its wake for the next pass, and so does
 *   every place after a wake the console did not take.
 * - What wakes nobody is noted for the gather as an event of it is.
 *
 * Within bounds, the requests one after another (`gapPaced`). A place Discord refuses costs
 * that place alone, for the whole sweep; one it did not answer for is the next pass's, and so
 * is a server the session named and Discord did not say yet. What a pass left is said in one
 * line of the runner's, in counts, and never to the agent.
 *
 * A pass that can ask nothing stops at once: the source has no calls as it begins, or does not
 * know the bot's own account; the calls it began with were ended by the source, where the
 * account keeps that token no more and after the wait that follows a refusal for good; Discord
 * refused the token those calls were made with; or what they were made with is no token by its
 * shape. It tells whoever counts the passes (`GapTold.unasked`) and answers what it held, at
 * the last pass too, and its line says so once, until a pass is answered again.
 *
 * A read of places alone (`GapPass.missed`, `Gap.alone`), a thread the account followed before
 * the source knew so and the place of a wake the console did not take, asks Discord of those
 * and of nothing else, each from its own beginning. The source listened meanwhile, and the
 * runner's line says no while in which nothing did.
 */
export async function sweepDiscordGap(
  running: DiscordRunning,
  pass: GapPass<DiscordLeft>,
  ending: AbortSignal,
  told: Partial<GapTold> = {},
): Promise<DiscordLeft | undefined> {
  const { host, state } = running;
  /** Whether the pass is for the places named to it alone, and what the runner's lines say it reads. */
  const only = pass.missed?.only === true;
  const what = only
    ? "the places where the agent may have missed a message"
    : "what was written while nothing listened";
  // What ends the pass: the source's end, and an answer that says no token of the account's is
  // taken (`bars`).
  const stopping = new AbortController();
  const until = AbortSignal.any([ending, stopping.signal]);
  const anew = (): DiscordLeft => {
    const begun: DiscordLeft = {
      me: undefined,
      unasked: false,
      ahead: undefined,
      taken: new Set(),
      past: new Set(),
      done: new Set(),
      asked: new Set(),
      answers: new Map(),
      lasting: new Map(),
      places: saidLatest<DiscordHeard>(
        snowflakeBefore,
        (one) => discordHas(host.kept, one, state.awaited),
        (one) => one.message.author?.id,
        discordBare,
      ),
      handed: new Set(),
      quiet: new Map(),
      begun: new Map(),
      counts: {
        direct: 0,
        channel: 0,
        thread: 0,
        raised: 0,
        longer: 0,
        unnamed: 0,
        refused: new Map(),
      },
    };
    told.holds?.(begun);
    return begun;
  };
  let left: DiscordLeft = pass.left ?? anew();
  let last = pass.last;
  /**
   * Nothing can be asked, by the source's short name of why: the pass counts for none and
   * answers what it held. Where a pass before this one read, the line says what is owed still.
   */
  const tokenless = (why: string): DiscordLeft => {
    told.unasked?.();
    if (!left.unasked) {
      left.unasked = true;
      const owed = left.places.places().filter((place) => !left.handed.has(place)).length;
      // Where no wake is owed, what a pass before left are places: how many is not known, the
      // servers of the bot not being said while it can ask nothing.
      const owes =
        owed === 0
          ? "the places not read yet"
          : `${owed} ${owed === 1 ? "wake" : "wakes"} not raised`;
      host.log(
        `the discord wake source cannot read ${what} for now (${why}): it reads on once it can ask again${left.me === undefined ? "" : `; left: ${owes}`}`,
      );
    }
    return left;
  };
  const client = running.client();
  if (client === undefined || state.me === undefined) {
    return tokenless("no_token");
  }
  if (left.me !== undefined && left.me !== state.me) {
    host.log(
      `the discord wake source reads ${what} anew: the token the account keeps is another bot's than the read began with`,
    );
    left = anew();
    // Another bot's read: its passes are counted from this one.
    told.anew?.();
    last = false;
  }
  left.me = state.me;
  const counts = left.counts;
  // Between which moments of Discord's the pass reads (`gapSpan`): what was written after the
  // session stood is that session's own to bring, so the read ends a margin past that moment by
  // Discord's clock, where an answer of its said how the clocks stand. Before a session is
  // begun anew Discord is asked where to connect, so one did by then.
  left.ahead ??= client.ahead();
  const span = gapSpan(pass, left.ahead);
  const upTo = span.upTo === undefined ? undefined : snowflakeAt(span.upTo);
  /** The places named to the pass, each from its own beginning on; any other is read from the gap's. */
  const alone = new Map(
    (pass.missed?.places ?? []).map((place) => [
      place,
      gapSince(host.kept, host.now?.() ?? 0, place) ?? pass.since,
    ]),
  );
  const fromOf = (place: string): string =>
    snowflakeAt(gapSpan({ ...pass, since: alone.get(place) ?? pass.since }, left.ahead).from);
  const reads = (place: string): boolean => !only || alone.has(place);
  const paced = gapPaced<DiscordRefusal>(host, until, {
    apart: DISCORD_GAP_PACE_MS,
    holds: DISCORD_GAP_HOLDS,
    held: DISCORD_GAP_HELD_S,
    unanswered: DISCORD_GAP_UNANSWERED,
    silent: (why) => UNANSWERED.includes(why) || lasts(why),
    unasked: (why) => ({ ok: false, why, refused: false }),
  });
  // A token Discord takes no more is asked nothing else with: every such answer counts toward
  // what Discord shuts a bot out for. Neither is anything asked with calls that were ended,
  // which answer at no request: the pass stops (`tokenless`), whichever asking of its met the
  // answer, a read of its own or the read of a wake it hands over.
  let barred: DiscordRefusal | undefined;
  /** Whether an answer says so, and stops the pass where it does. */
  const bars = (answer: DiscordRefusal): boolean => {
    const gone =
      answer.why === "unauthorized" ||
      answer.why === "not_a_token" ||
      (answer.why === "no_token" && answer.unasked === true);
    if (gone) {
      barred = answer;
      stopping.abort();
    }
    return gone;
  };
  // The waits the latest answers named, each a limit longer than a pass holds for, with no
  // other answer between them. So many in a row end the pass's asking, which is how a limit on
  // every call shows: a limit on one place's reads is that place's alone. Whoever paces the
  // passes is told the longest of them then (`GapTold.limited`), and `again` is how long
  // from now the next pass begins.
  let limited: number[] = [];
  let again = GAP_AGAIN_MS;
  const ask = async <Answer extends { readonly ok: true }>(
    read: (signal: AbortSignal) => Promise<Answer | DiscordRefusal>,
  ): Promise<Answer | DiscordRefusal> => {
    if (barred !== undefined) {
      return barred;
    }
    const answer = await paced(async (signal) => {
      const one = await read(signal);
      return !one.ok && one.why === "ratelimited" && (one.after ?? 0) > GAP_HOLD_MOST_S
        ? { ...one, why: LIMITED_LONG }
        : one;
    });
    limited = !answer.ok && answer.why === LIMITED_LONG ? [...limited, answer.after ?? 0] : [];
    if (limited.length === DISCORD_GAP_UNANSWERED) {
      again = told.limited?.(Math.max(...limited)) ?? again;
    }
    if (answer.ok) {
      left.unasked = false;
    } else {
      bars(answer);
    }
    return answer;
  };
  /** The places this pass was not answered for: the next pass's. */
  const pending = new Set<string>();
  /**
   * Leaves a place to the next pass. One the pass asked Discord of itself (`Swept.answered`)
   * is a place nothing else names: the answer is kept, with the count it was asked at, and the
   * next pass judges the place by it at no question, whatever emptied what the source knew of
   * the place in between. `why` is the source's short name of the answer that left it, where one
   * did: whether the place lasted follows the latest answer, so that one answered otherwise
   * since is asked of in its turn again, and the last line names no reason that holds no more.
   */
  const later = (place: Swept, why?: string): void => {
    pending.add(place.id);
    if (place.answered !== undefined) {
      left.answers.set(place.id, { channel: place.answered, asked: place.asked ?? 0 });
    }
    if (why !== undefined && lasts(why)) {
      left.lasting.set(place.id, why);
    } else {
      left.lasting.delete(place.id);
    }
  };
  const unread = (place: Swept, read: DiscordRefusal): void => {
    if (forNow(read)) {
      later(place, read.why);
    } else {
      left.done.add(place.id);
      left.lasting.delete(place.id);
      counts.refused.set(read.why, (counts.refused.get(read.why) ?? 0) + 1);
    }
  };
  /** Whether the agent's conversation holds a message of a place: a wake carried it, or brought the agent as far there. */
  const brought = (place: string, message: string): boolean => {
    const began = host.began?.() ?? 0;
    const held = (id: string): boolean => momentOfSnowflake(id) >= began;
    const mark = host.kept.get(broughtAs(place));
    return (
      held(message) &&
      (host.kept.has(carriedAs(message)) ||
        (isSnowflake(mark) && held(mark) && !snowflakeBefore(mark, message)))
    );
  };
  /** Takes a place among those one sweep reads, where there is room for it still. */
  const within = (place: string): boolean => {
    if (!left.taken.has(place)) {
      if (left.taken.size >= DISCORD_GAP_PLACES) {
        left.past.add(place);
        return false;
      }
      left.taken.add(place);
      left.past.delete(place);
    }
    return true;
  };
  let tried = 0;
  let untaken = false;
  /** The places whose wake came back unread in this pass: each is tried once a pass. */
  const unreadNow = new Set<string>();
  /** The places a wake went up of, and that are looked at once more (`OutsideWakes.again`). */
  const twice = new Map<string, OutsideGap>();
  /**
   * Whether a wake is owed a message still: nothing woke for it, no wake counted it as said to
   * the agent, nor was it, said to others, carried since among what was said before another,
   * which is read already.
   */
  const owes = (one: DiscordHeard): boolean =>
    !discordHas(host.kept, one, state.awaited) &&
    !(one.waits && host.kept.get(carriedAs(one.message.id)) === "said");
  /** Raises the one wake of a place, where one is owed it and this pass still raises. */
  const handOver = async (place: string): Promise<void> => {
    if (left.handed.has(place) || unreadNow.has(place) || until.aborted) {
      return;
    }
    // The latest there that is owed one: a message that woke already, by an event that came
    // after all say, leaves the wake to the latest before it that nothing woke for.
    const latest = left.places.of(place, owes);
    if (latest === undefined) {
      left.handed.add(place);
      return;
    }
    if (untaken || tried >= GAP_WAKES) {
      return;
    }
    tried += 1;
    // What this sweep judged said to the agent there, which the wake's own read may not reach.
    const judged = new Set(left.places.woke(place));
    const outcome: {
      late: boolean | "unread";
      quiet: boolean;
      woke?: DiscordHeard;
      again?: OutsideGap | undefined;
    } = { late: false, quiet: false };
    const has = await raisedInTurn(
      host,
      running.queue,
      until,
      async (reading) => {
        // Heard on the connection meanwhile, and raised as that.
        if (!owes(latest)) {
          return true;
        }
        // Who wrote decides which message of the place wakes (ADR-0354): each owed one is
        // taken as an event of it would have been, and the latest that wakes is raised.
        // Where only what waited stands there, said to others in a thread, that one is taken.
        const servers = [...state.servers.keys()];
        const owed = left.places.owed(place, owes);
        const among = await discordWakesAmong(
          host,
          owed.length > 0 ? owed : [latest],
          servers,
          reading,
          left.quiet,
          twice.get(place) ?? { more: left.places.more(place) },
          twice.has(place),
        );
        outcome.again = among?.again;
        const wakes = among !== undefined ? among.wakes : latest.bare === true ? undefined : latest;
        if (wakes === undefined) {
          outcome.quiet = true;
          return true;
        }
        const heard = { ...wakes, begins: wakes.begins ?? left.begun.get(place) };
        outcome.woke = heard;
        // With the calls the pass began with, never the source's of now, which may be
        // another bot's by then: ended under the pass, they answer its read at no request.
        outcome.late = await raiseDiscordWake(host, client, heard, servers, reading, state, {
          late: true,
          // Why it comes late is said only where the watch knows that nothing listened
          // then, and never of a message heard whose wake was not taken.
          unheard: told.unheard?.(heard.message.at, left.ahead ?? 0) === true,
          said: [...judged],
          // While a pass is to come, a read of what was said before that fails for now
          // raises nothing yet. Neither does one that says no token of the account's is
          // taken, at the last pass either: the pass stops as at any asking of its.
          patient: (read) => bars(read) || (!last && forNow(read)),
          toAgent: (message) =>
            judged.has(message.id) ||
            discordSaidInGap(running, message, heard.where.direct, left.ahead),
        });
        return outcome.late === true;
      },
      // The bot is shown as typing once the wake went up, never for one that comes back unread.
      () => running.shows(latest, false),
    );
    if (has && outcome.quiet) {
      // Every message owed there is held for the hand-over of what outsiders wrote, or left
      // by the account's word: the place is owed no wake, and none was raised.
      left.handed.add(place);
      tried -= 1;
    } else if (has && outcome.late === true) {
      counts.raised += 1;
      running.types(outcome.woke ?? latest);
      if (outcome.again === undefined) {
        left.handed.add(place);
      } else {
        // Somebody the console did not answer for wrote there after it.
        twice.set(place, outcome.again);
        await handOver(place);
      }
    } else if (has) {
      // It woke by its own event meanwhile, which is no try of this pass: the place's wake is
      // the latest before it that is owed one, where any is.
      tried -= 1;
      await handOver(place);
    } else if (outcome.late === "unread") {
      // What was said before it could not be read for now: owed still, the next pass's, and
      // tried no more in this one.
      unreadNow.add(place);
    } else if (!until.aborted) {
      // The console did not take it: nothing more is raised in this pass, and the next tries.
      untaken = true;
    }
  };
  /** The servers whose places this pass listed: one Discord says after that has them listed again. */
  const listed = new Set<string>();
  let session = running.sessions();
  /**
   * Waits until the servers a session named were said, or were waited for as long as they are.
   * A session begun anew since the pass last looked emptied what the source knows and has
   * every server said again: the places are listed once more, by what that session says.
   */
  const said = async (): Promise<void> => {
    while (running.waits() && !until.aborted) {
      await host.wait(SERVERS_LOOK_MS, until);
    }
    if (running.sessions() !== session) {
      session = running.sessions();
      listed.clear();
    }
  };
  /**
   * Whether the source holds what a place's messages are judged by: the server, with the roles
   * the bot holds there, and for a thread the thread, with whether the bot is a member of it.
   * A thread the pass asked Discord of itself is known by that answer, taken again where a
   * session begun anew emptied it.
   */
  const known = (place: Swept): boolean =>
    place.server === undefined ||
    (state.servers.has(place.server) &&
      (place.kind !== "thread" ||
        state.threads.get(place.id)?.server === place.server ||
        (place.answered !== undefined &&
          discordStateLearns(state, place.answered, place.asked ?? 0))));
  /**
   * A thread whose membership no event said, one archived in the gap and changed since say, by
   * what Discord answers of it, where the source keeps a name of it: the bot may be a member of
   * it, and what is written in a thread is judged by that. Asked in its turn among the places,
   * and left to the next pass where Discord does not answer for now, which answers nothing here.
   * As it is for any other place, and where Discord refuses the question.
   */
  const membered = async (place: Swept): Promise<Swept | undefined> => {
    const unsaid =
      place.kind === "thread" &&
      state.threads.get(place.id)?.unsure === true &&
      (host.kept.has(followedAs(place.id)) ||
        host.kept.has(broughtAs(place.id)) ||
        host
          .listens()
          .some((word) => !word.off && (word.thread ?? word.conversation) === place.id));
    if (!unsaid) {
      return place;
    }
    const asked = discordStateAsks(state);
    const answer = await ask((signal) => client.channel(place.id, { until: signal }));
    if (!answer.ok) {
      if (forNow(answer)) {
        later(place, answer.why);
        return undefined;
      }
      return place;
    }
    if (answer.channel.id !== place.id) {
      later(place, "unreadable");
      return undefined;
    }
    discordStateLearns(state, answer.channel, asked);
    return { ...place, answered: answer.channel, asked };
  };
  /** The places whose last answer lasted (`DiscordLeft.lasting`), in the order the pass came to them, and whether it is at them. */
  const lasted: Swept[] = [];
  let lastly = false;
  /** Reads a place, the latest of the gap first and a page at a time back to its beginning, and hands what it read over. */
  const read = async (swept: Swept): Promise<void> => {
    if (left.done.has(swept.id) || pending.has(swept.id)) {
      return;
    }
    if (!lastly && left.lasting.has(swept.id)) {
      // What lasted is asked of after whatever else the pass reads, which may answer.
      if (!lasted.some((one) => one.id === swept.id)) {
        lasted.push(swept);
      }
      return;
    }
    const place = await membered(swept);
    if (place === undefined) {
      return;
    }
    // A thread the bot was no member of as the gap began, and may be none of still: a message of
    // the gap may have the account follow it, and what the session brought after that, before
    // this read could tell, was nobody's as it was heard. So it is read from its latest message
    // and not from the moment the session stood, and beside it stands what the session brings
    // while it is read.
    const thread = place.kind === "thread" ? state.threads.get(place.id) : undefined;
    const open =
      place.kind === "thread" &&
      !(
        thread?.member === true &&
        !discordJoinedSince(thread, momentOfSnowflake(snowflakeAt(span.from)))
      );
    if (!open) {
      await readPages(place, upTo, []);
      return;
    }
    const meanwhile: DiscordMessage[] = [];
    running.meanwhile.set(place.id, meanwhile);
    try {
      await readPages(place, undefined, meanwhile);
    } finally {
      running.meanwhile.delete(place.id);
    }
    running.follows(place.id);
  };
  /** Reads the pages of a place before one of its messages, or before none, and hands what it read over, with what the session brought meanwhile. */
  const readPages = async (
    place: Swept,
    first: string | undefined,
    meanwhile: readonly DiscordMessage[],
  ): Promise<void> => {
    const from = fromOf(place.id);
    const found = new Map<string, DiscordMessage>();
    // An app's answer heard while it was still to come had no words then: ended in the gap, it
    // is of the gap whenever it was posted, and no event of that comes.
    const awaited = running.awaited(place.id);
    let before = first;
    let more = false;
    let empty = false;
    for (let page = 0; page * DISCORD_READ_MOST < DISCORD_GAP_MESSAGES; page += 1) {
      const at = before;
      const answer = await ask((signal) =>
        client.messages(place.id, { limit: DISCORD_READ_MOST, before: at }, { until: signal }),
      );
      if (!answer.ok) {
        // Refused past the first page, the place is what was read of it by then.
        if (page === 0 || forNow(answer)) {
          unread(place, answer);
          return;
        }
        break;
      }
      empty = page === 0 && answer.messages.length === 0;
      let oldest: string | undefined;
      for (const raw of answer.messages) {
        // An answer of a read names no server, and a message of another place is none of this one's.
        const message = discordMessageOf(raw, place.server);
        if (message === undefined || message.channel !== place.id) {
          continue;
        }
        if (oldest === undefined || snowflakeBefore(message.id, oldest)) {
          oldest = message.id;
        }
        running.met(message);
        if (
          (snowflakeBefore(from, message.id) || awaited.has(message.id)) &&
          (first === undefined || snowflakeBefore(message.id, first))
        ) {
          found.set(message.id, message);
        }
      }
      if (page === 0 && answer.messages.length > 0 && oldest === undefined) {
        // A page in which nothing reads as a message of the place is no answer to go by.
        unread(place, { ok: false, why: "unreadable", refused: false });
        return;
      }
      // As many as a page holds, the oldest of them of the gap still and before the one asked
      // from: there are more before it.
      more =
        answer.messages.length >= DISCORD_READ_MOST &&
        oldest !== undefined &&
        snowflakeBefore(from, oldest) &&
        (at === undefined || snowflakeBefore(oldest, at));
      if (!more || oldest === undefined) {
        break;
      }
      before = oldest;
    }
    // By what Discord said of the place as it named it, where that is of the gap: a message
    // heard on the session since moves the last id the source keeps, and says nothing of the gap.
    const told =
      place.told !== undefined && snowflakeBefore(from, place.told) ? place.told : place.last;
    if (
      empty &&
      place.kind !== "direct" &&
      (first === undefined ||
        told === undefined ||
        (snowflakeBefore(from, told) && snowflakeBefore(told, first)))
    ) {
      // Discord says something was written there since the gap began, before the moment the
      // read is asked from where it is asked from one, and answers no message at all: a
      // channel the bot may view and not read the history of. Not read.
      unread(place, { ok: false, why: NO_MESSAGES, refused: true });
      return;
    }
    if (place.server !== undefined) {
      // A session begun anew while the place was read emptied what the source knows, and
      // Discord says each server again in an event of its own: nothing is judged against
      // that. The pass waits as at its beginning, and a place the source does not hold then
      // is the next pass's (`later`).
      await said();
      if (until.aborted || !known(place)) {
        later(place);
        return;
      }
    }
    left.done.add(place.id);
    left.lasting.delete(place.id);
    counts[place.kind] += 1;
    counts.longer += more ? 1 : 0;
    if (more) {
      left.places.longer(place.id);
    }
    // What the account wrote there on a session since: no page of the read may hold it.
    const wrote = state.wrote.get(place.id);
    if (wrote !== undefined) {
      left.places.own(place.id, wrote);
    }
    for (const message of meanwhile) {
      found.set(message.id, message);
    }
    const noted: DiscordNoted[] = [];
    for (const message of [...found.values()].sort((one, other) => inTime(one.id, other.id))) {
      if (
        first === undefined &&
        upTo !== undefined &&
        !snowflakeBefore(message.id, upTo) &&
        (state.begun.get(place.id)?.at ?? Number.POSITIVE_INFINITY) > message.at
      ) {
        // Past the moment the read of any place ends at, the session's own to bring: the read
        // takes of it only what stands after the message that has the account follow the thread.
        continue;
      }
      const meant = running.take(message, place.type, (heard) => {
        left.places.said(place.id, message.id, heard, heard.waits);
        if (heard.begins !== undefined) {
          left.begun.set(place.id, heard.begins);
        }
      });
      if (meant?.what === "own") {
        left.places.own(place.id, message.id);
      } else if (meant?.what === "noted") {
        noted.push(meant.noted);
      }
    }
    await handOver(place.id);
    // What wakes nobody is noted for the gather as an event of it is, but for what the agent
    // has by now, which a wake brought it, this place's own among them: a gathering would read
    // the channel for it and find nothing new.
    for (const one of noted) {
      if (!brought(one.channel, one.message)) {
        running.note(one);
      }
    }
  };

  // What an earlier pass read and could not raise goes first.
  for (const place of left.places.places()) {
    await handOver(place);
  }
  // The direct conversations, which no session names: each is read, whatever was written there.
  for (const [at, conversation] of discordKeptPlaces(host.kept, "direct").filter(reads).entries()) {
    if (at >= DISCORD_GAP_DIRECT && !left.taken.has(conversation)) {
      left.past.add(conversation);
    } else if (within(conversation)) {
      await read({
        id: conversation,
        server: undefined,
        type: DISCORD_CHANNEL.direct,
        kind: "direct",
      });
    }
  }
  // Discord says each server of a session in an event of its own after the session's first
  // word: their places are read once it said them, or was waited for as long as it is.
  await said();
  /** Lists the places of the servers said by now and reads them, and the places the source keeps a name of. */
  const readServers = async (): Promise<void> => {
    for (const server of state.servers.keys()) {
      listed.add(server);
    }
    const hears = discordHearsOf(host.listens(), host.kept, state);
    /**
     * The places of the servers in which Discord says something was written since the gap
     * began, the latest written in first, and those of an app's answer that was still to come
     * before it: its words are of the gap, and no last message says so. And those named to the
     * pass, whatever Discord said of their last message: of a private thread it tells a bot
     * that is no member nothing more.
     */
    const written = (
      places: ReadonlyMap<string, DiscordPlace>,
      kind: "channel" | "thread",
    ): (Swept & { readonly followed: boolean; readonly last: string })[] =>
      [...places].flatMap(([id, place]) =>
        !reads(id) ||
        ((place.last === undefined || !snowflakeBefore(fromOf(id), place.last)) &&
          running.awaited(id).size === 0 &&
          !alone.has(id)) ||
        left.done.has(id) ||
        // A forum holds threads and no message of its own.
        isForum(place.type)
          ? []
          : [
              {
                id,
                server: place.server,
                type: place.type,
                kind,
                last: place.last ?? fromOf(id),
                told: place.told,
                // A thread whose membership nothing said yet, one that came back during the
                // gap say, ranks as followed where the account follows it by a name or a word.
                // And so does one a message has it follow, which the bot has yet to join.
                followed:
                  kind === "thread"
                    ? (place.member || place.unsure === true || state.begun.has(id)) &&
                      hears.followsThread(id)
                    : hears.follows(id),
              },
            ],
      );
    const all = [...written(state.threads, "thread"), ...written(state.channels, "channel")].sort(
      (one, other) => inTime(other.last, one.last),
    );
    // What the source knew as it listed them. A thread known by a word of the bot's membership
    // alone is one nothing named.
    const named = new Set([
      ...state.channels.keys(),
      ...[...state.threads.keys()].filter((id) => discordThreadPlaced(state, id)),
    ]);
    // Those an earlier pass took keep their place among what one sweep reads; of the others,
    // what is followed first, and so many of the rest whatever is followed.
    const fresh = all.filter((one) => !left.taken.has(one.id));
    const room = Math.max(0, DISCORD_GAP_PLACES - left.taken.size);
    const kept = Math.min(DISCORD_GAP_OTHERS, room);
    const [followed = [], others = []] = sharedOut(
      [fresh.filter((one) => one.followed), fresh.filter((one) => !one.followed)],
      [room - kept, kept],
      room,
    );
    const chosen = new Set([...followed, ...others].map((one) => one.id));
    for (const one of fresh) {
      if (!chosen.has(one.id)) {
        left.past.add(one.id);
      }
    }
    const taken = all.filter((one) => left.taken.has(one.id));
    for (const one of [...taken, ...followed]) {
      if (within(one.id)) {
        await read(one);
      }
    }
    // What the source keeps a name of and the session had not named by then, whatever Discord
    // said of it while those places were read, which is listed nowhere: a thread archived since the
    // agent was brought from it or the account wrote in it, or one the account said to follow.
    // Discord is asked what it is: so many places a sweep, one it did not answer for again.
    // Those named to the pass first, then the account's own words, the latest said first, then
    // what it follows by itself, then where a wake brought the agent from, each the latest kept
    // first: a thread archived long ago takes no place before one the account said to follow.
    const unnamed = [
      ...alone.keys(),
      ...host
        .listens()
        .filter((word) => !word.off)
        .toSorted((one, other) => other.at - one.at)
        .map((word) => word.thread ?? word.conversation),
      ...discordKeptPlaces(host.kept, "followed"),
      ...discordKeptPlaces(host.kept, "brought"),
    ].filter(
      (place, at, places) =>
        reads(place) &&
        isSnowflake(place) &&
        places.indexOf(place) === at &&
        !named.has(place) &&
        // But where the pass read it already, as a thread the account follows.
        !left.done.has(place) &&
        !host.kept.has(directAs(place)) &&
        (!left.asked.has(place) || left.answers.has(place)) &&
        // Not answered for in this pass: asked again by the next, and not twice by this one.
        !pending.has(place),
    );
    // Those Discord answered of already are judged by that answer; of the others, so many as
    // a sweep has left to ask of, and what is past that is said in the runner's line.
    const answered = unnamed.filter((place) => left.answers.has(place));
    const unasked = unnamed.filter((place) => !left.answers.has(place));
    const open = Math.max(0, DISCORD_GAP_ASKED - left.asked.size);
    counts.unnamed = Math.max(0, unasked.length - open);
    for (const place of [...answered, ...unasked.slice(0, open)]) {
      if (until.aborted) {
        break;
      }
      const was = left.answers.get(place);
      // The source's count as the question is sent, or as it was for an answer kept.
      const sent = was?.asked ?? discordStateAsks(state);
      const answer =
        was === undefined
          ? await ask((signal) => client.channel(place, { until: signal }))
          : { ok: true as const, channel: was.channel };
      if (!answer.ok) {
        // Not answered for now: asked again by the next pass. Refused: not a place of the bot's.
        if (forNow(answer)) {
          pending.add(place);
        } else {
          left.asked.add(place);
        }
        continue;
      }
      const { channel } = answer;
      if (channel.id !== place) {
        // An answer that names another place is none of this one's: not answered for, as
        // where an answer does not read, and asked again by the next pass.
        pending.add(place);
        continue;
      }
      // Judged against a session whose servers were said, as a place read is.
      await said();
      if (
        channel.server !== undefined &&
        !state.servers.has(channel.server) &&
        running.named().includes(channel.server)
      ) {
        // Of a server the session named and Discord did not say yet: judged once it did, by
        // the answer kept, which costs the next pass no question.
        left.asked.add(place);
        left.answers.set(place, { channel, asked: sent });
        pending.add(place);
        continue;
      }
      left.asked.add(place);
      left.answers.delete(place);
      // What Discord answers of a thread the source knows by a word of the bot's membership
      // alone is kept whatever was written there, where it is a place the source takes: the
      // thread is known as Discord said it from then on, and costs a later gap no question.
      // Of any other place only what is read is.
      const kept =
        state.threads.get(place)?.bare === true
          ? discordStateLearns(state, channel, sent)
          : undefined;
      if (
        isDiscordThread(channel.type) &&
        // As of a place the session names: written in since, or with an app's answer to come.
        ((channel.last !== undefined && snowflakeBefore(fromOf(place), channel.last)) ||
          running.awaited(place).size > 0) &&
        (kept ?? discordStateLearns(state, channel, sent)) &&
        within(place)
      ) {
        await read({
          id: place,
          server: channel.server,
          type: channel.type,
          kind: "thread",
          answered: channel,
          asked: sent,
        });
      }
    }
    for (const one of others) {
      if (within(one.id)) {
        await read(one);
      }
    }
  };
  // A server Discord says while the pass reads is read by the same pass: the places are listed
  // once more, and nothing read is read again. What Discord did not say by the pass's end is
  // counted against what was listed, and is the next pass's.
  do {
    await readServers();
  } while (!until.aborted && [...state.servers.keys()].some((server) => !listed.has(server)));
  // What lasted through the pass before: asked of now, after everything that may answer.
  lastly = true;
  for (const place of lasted) {
    await read(place);
  }
  // A place past what one pass raises, or after a wake the console did not take.
  for (const place of left.places.places()) {
    await handOver(place);
  }
  if (barred !== undefined) {
    return tokenless(barred.why);
  }
  if (until.aborted) {
    return left;
  }
  // The source keeps so many servers and no more (`MAX_SERVERS`): what Discord named past
  // that is never said to it, and is counted apart from what it did not say yet.
  const unsaid = only ? 0 : running.named().filter((server) => !listed.has(server)).length;
  const beyond = state.servers.size >= MAX_SERVERS ? unsaid : 0;
  const missing = unsaid - beyond;
  const wakeless = left.places.places().filter((place) => !left.handed.has(place)).length;
  const through = pending.size === 0 && wakeless === 0 && missing === 0;
  const more = !through && !last;
  const counted = (count: number, one: string, many = `${one}s`): string =>
    `${count} ${count === 1 ? one : many}`;
  const refused = [...counts.refused.values()].reduce((sum, count) => sum + count, 0);
  /** Why the places left unanswered lasted, by the source's short names: never a word of Discord's. */
  const lasting = [
    ...new Set([...pending].flatMap((place) => left.lasting.get(place) ?? [])),
  ].slice(0, MAX_WHYS);
  const leftovers = [
    ...(left.past.size > 0 ? [`${left.past.size} past what one sweep reads`] : []),
    ...(pending.size > 0 && !more
      ? [
          `${pending.size} Discord did not answer for${lasting.length === 0 ? "" : ` (${lasting.join(", ")})`}`,
        ]
      : []),
    ...(counts.unnamed > 0 ? [`${counts.unnamed} past what one sweep asks Discord of`] : []),
    ...(missing > 0 && !more ? [`${counted(missing, "server")} Discord did not say`] : []),
    ...(beyond > 0 ? [`${counted(beyond, "server")} past what the source keeps`] : []),
    ...(refused > 0
      ? [`${refused} it refused (${[...counts.refused.keys()].slice(0, MAX_WHYS).join(", ")})`]
      : []),
  ];
  const next = [
    ...(pending.size > 0 ? [`${counted(pending.size, "place")} it was not answered for`] : []),
    ...(missing > 0 ? [`${counted(missing, "server")} Discord did not say yet`] : []),
    ...(wakeless > 0 ? [`${counted(wakeless, "wake")} not raised yet`] : []),
  ];
  host.log(
    `the discord wake source read ${
      only
        ? `${what} (a thread followed before the source knew so, or a wake the console did not take)`
        : `what was written in the last ${stretchOf(Math.max(0, (host.now?.() ?? 0) - pass.since) / 1000)}, after nothing listened for a while`
    }: ${counted(counts.direct, "direct conversation")}, ${counted(counts.channel, "channel")} and ${counted(counts.thread, "thread")}, ${counted(counts.raised, "wake")} raised${quietSaid(left.quiet)}${
      leftovers.length === 0 ? "" : `; not read: ${leftovers.join(", ")}`
    }${counts.longer === 0 ? "" : `; ${counts.longer} longer than a sweep reads`}${
      more
        ? `; it reads again in ${stretchOf(again / 1000)}: ${next.join(", ")}`
        : wakeless === 0
          ? ""
          : `; ${counted(wakeless, "place")} said to the agent got no wake`
    }`,
  );
  return through ? undefined : left;
}
