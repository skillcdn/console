import {
  MAX_AGENT_CONVERSATIONS_FOLLOWED,
  MAX_AGENT_FOLLOWED,
  MAX_AGENT_LISTENED,
} from "../limits.js";
import { isSnowflake, snowflakeBefore } from "./discord-rest.js";
import {
  GAP_MARKS,
  gapKept,
  gapKeptFits,
  gapMarked,
  gapMarkTold,
  gapTold,
  gapWoke,
} from "./messenger-gap.js";
import { keep as keepLatest } from "./messenger-kept.js";

// What the `discord` wake source keeps from one run to the next (`WakeHost.kept`, ADR-0166,
// ADR-0322): the names, the shape each holds, and their bounds, in the one place every part of
// the source reads them from. An id of Discord's carries its moment, so what Slack's source
// keeps as a moment is kept here as the id of a message; and an id is of one thing in all of
// Discord, so a thread is named by its own and never by its channel too. Never a secret, and
// never a word of a message.

/** The id of the last message a wake brought from a place: a channel outside its threads, a direct conversation, or a thread. */
export const broughtAs = (place: string): string => `brought:${place}`;
/** A message a wake carried: `woke`, or `said` among what was said before another. */
export const carriedAs = (message: string): string => `carried:${message}`;
/**
 * Whether a message woke the agent already, or was carried to it as said to it: by the name
 * kept among the latest, and while a gap is read by its mark, which outlasts them (ADR-0325,
 * `gapMark`). An id is of one message in all of Discord, and is what the mark names.
 */
export const discordWoke = (kept: ReadonlyMap<string, string>, message: string): boolean =>
  kept.get(carriedAs(message)) === "woke" || gapWoke(kept, message);
/**
 * The name the source keeps under, for a place, between which messages what was said to the
 * agent there so as to wake it was told to it in a count (`discordToldTo`): `from-to` by the
 * ids of the two, a few such stretches, the oldest first.
 */
export const toldAs = (place: string): string => `told:${place}`;
/** How many stretches a place is kept as told of: past them, the two oldest become one. */
export const DISCORD_TOLD_SPANS = 4;

/** Two ids of messages, the first written no later than the second. */
type Span = readonly [from: string, to: string];

/**
 * The stretches a value kept says, or nothing where it is none: so many at the most, each
 * between two ids of Discord's, the first written no later than the second.
 */
function spansOf(value: string | undefined): Span[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  const spans: Span[] = [];
  for (const one of value.split(",", DISCORD_TOLD_SPANS + 1)) {
    const [from, to, more] = one.split("-", 3);
    if (!isSnowflake(from) || !isSnowflake(to) || more !== undefined || snowflakeBefore(to, from)) {
      return undefined;
    }
    spans.push([from, to]);
  }
  return spans.length > DISCORD_TOLD_SPANS ? undefined : spans;
}

/**
 * Between which messages what was said to the agent in a place was told to it in a count
 * (`discordToldTo`): by the name kept among the latest, and while a gap is read by the place's
 * mark, which outlasts them (ADR-0325). Nothing where what stands there is none.
 */
export const discordToldOf = (kept: ReadonlyMap<string, string>, place: string): Span[] =>
  spansOf(kept.get(toldAs(place)) ?? gapTold(kept, place)) ?? [];

/** Whether a message lies in one of such stretches, by its id. */
export const discordToldIn = (spans: readonly Span[], message: string): boolean =>
  spans.some(([from, to]) => !snowflakeBefore(message, from) && !snowflakeBefore(to, message));

/**
 * Keeps that these messages of a place were told to the agent in a count (ADR-0325): a wake
 * counted them as said to it without carrying them, with the command that reads them. One name
 * for the place, whatever the count, so that a wake keeps no more names than it carries lines
 * and a few: the stretch from the earliest of them to the latest, in which every message said
 * to the agent there so as to wake it woke it already, is marked on a line of the wake, is
 * counted in it, or stands before the account's own later word. A stretch kept before that
 * lies within it becomes one with it, and it is kept beside the others, so many of them
 * (`DISCORD_TOLD_SPANS`): past those the two oldest become one, with what lies between them.
 * While a gap is read the same is marked, one mark a place (`gapMarkTold`).
 */
export function discordToldTo(
  kept: Map<string, string>,
  place: string,
  messages: readonly string[],
): void {
  const ids = messages.filter(isSnowflake);
  const [first] = ids;
  if (first === undefined || !isSnowflake(place)) {
    return;
  }
  let from = first;
  let to = first;
  for (const one of ids) {
    from = snowflakeBefore(one, from) ? one : from;
    to = snowflakeBefore(to, one) ? one : to;
  }
  const spans = [...discordToldOf(kept, place), [from, to] as const].sort(([one], [other]) =>
    snowflakeBefore(one, other) ? -1 : snowflakeBefore(other, one) ? 1 : 0,
  );
  const joined: Span[] = [];
  for (const span of spans) {
    const last = joined.at(-1);
    if (last !== undefined && !snowflakeBefore(last[1], span[0])) {
      joined[joined.length - 1] = [last[0], snowflakeBefore(last[1], span[1]) ? span[1] : last[1]];
    } else {
      joined.push(span);
    }
  }
  while (joined.length > DISCORD_TOLD_SPANS) {
    const [oldest, next] = joined;
    if (oldest === undefined || next === undefined) {
      break;
    }
    joined.splice(0, 2, [oldest[0], next[1]]);
  }
  const value = joined.map(([one, other]) => `${one}-${other}`).join(",");
  keepDiscord(kept, toldAs(place), value);
  gapMarkTold(kept, place, value);
}

/**
 * Whether the agent has a message already: it woke the agent, or was carried to it as said to
 * it (`discordWoke`), or a wake counted it as said to the agent (`discordToldTo`), which is
 * said of what would have woken it alone: what would only have waited (ADR-0214) is never
 * counted so.
 */
export const discordHas = (
  kept: ReadonlyMap<string, string>,
  heard: {
    readonly message: { readonly id: string };
    readonly where: { readonly id: string };
    readonly waits: boolean;
  },
): boolean =>
  discordWoke(kept, heard.message.id) ||
  (!heard.waits && discordToldIn(discordToldOf(kept, heard.where.id), heard.message.id));
/** The id of the message whose wake last said in full, of a place, what the agent judges by whether to answer. */
export const judgedAs = (place: string): string => `judged:${place}`;
/** The id of the message whose wake last said in full, of a place, how an answer is sent there (ADR-0248): said once for a place in a conversation of the agent's. */
export const answeredAs = (place: string): string => `answered:${place}`;
/**
 * The id of the message that had the account follow a place by itself (ADR-0322, ADR-0323): a
 * channel it wrote in or was named in, and a thread it let go by its word and wrote in or was
 * named in after that.
 */
export const followedAs = (place: string): string => `followed:${place}`;
/** The moment of the account's word of a thread that the source brought about last, in milliseconds: a word is acted on once. */
export const saidAs = (thread: string): string => `said:${thread}`;
const SAID = "said:";
/**
 * The moment of the account's word that lets a thread go, where Discord refused the bot the
 * sight of that thread: the word waits until Discord says the thread again, a runner started
 * again asks nothing of it, and its line was said.
 */
export const unseenAs = (thread: string): string => `unseen:${thread}`;
const UNSEEN = "unseen:";
/** A direct conversation the source heard in, with the id of the last message heard there: Discord lists a bot none of them. */
export const directAs = (channel: string): string => `direct:${channel}`;
/** A channel in which something was written that woke nobody and was not handed over yet (ADR-0216), with the id of the first such message. */
export const freshAs = (channel: string): string => `fresh:${channel}`;
/** When the source last handed over what it gathered, or first listened, in milliseconds since the epoch. */
export const KEPT_GATHERED = "gathered";
/**
 * A channel Discord refused the bot the read of, with the source's short name of why
 * (ADR-0216): named to the agent once, and again only where it was read since or is refused
 * for another reason.
 */
export const refusedAs = (channel: string): string => `refused:${channel}`;

/**
 * Whether a name is of one of so many kinds with an id of Discord's under it, by the one rule
 * of what an id is (`isSnowflake`): a number of twenty digits, or past the last id there is,
 * is none, and what stands under such a name is nothing kept.
 */
const idUnder = (...kinds: readonly string[]) => ({
  test: (name: string): boolean => {
    const at = name.indexOf(":");
    return at > 0 && kinds.includes(name.slice(0, at)) && isSnowflake(name.slice(at + 1));
  },
});
const KEPT_ID = idUnder("brought", "judged", "answered", "followed", "direct", "fresh");
const KEPT_MESSAGE = idUnder("carried");
const KEPT_TOLD = idUnder("told");
const KEPT_SAID = idUnder("said");
const KEPT_UNSEEN = idUnder("unseen");
const KEPT_DIRECT = idUnder("direct");
const KEPT_FRESH = idUnder("fresh");
const KEPT_REFUSED = idUnder("refused");
const KEPT_WHY = /^[a-z0-9_]{1,60}$/;
const SNOWFLAKE = { test: (value: string): boolean => isSnowflake(value) };
const MOMENT = /^[0-9]{1,16}$/;

/** How many direct conversations are kept by name, the latest heard in: they are kept apart from the latest names of every other kind. */
export const DISCORD_DIRECT_MOST = 200;
/** How many words of threads are kept as brought about, the latest: as many as the console keeps of where an account listens, so that each word has room for its own. */
export const DISCORD_SAID_MOST =
  MAX_AGENT_LISTENED + MAX_AGENT_FOLLOWED + MAX_AGENT_CONVERSATIONS_FOLLOWED;
/**
 * How many channels wait by name to be handed over gathered, the latest noted in: more than an
 * account's words can say to follow, and many times what one hand-over reads and names. Past
 * that the channel noted in longest ago waits no more, and is noted again by the next message
 * written there.
 */
export const DISCORD_FRESH_MOST = 500;

/**
 * The marks of what woke while a gap is read (`gapMark`), which that part bounds as it keeps
 * one, by its own test of what a mark is: the two moments a gap is told by are none, and are
 * held to no bound.
 */
const KEPT_MARK = { test: gapMarked };

/**
 * The kinds kept apart from the latest names that hold a name for each place, word or message,
 * each with how many names it holds, the latest: said here once, for a name as it is kept and
 * for what is read back from the file. Together they leave the latest names room among the two
 * thousand a file holds.
 */
const APART_MOST: readonly (readonly [{ test(name: string): boolean }, number])[] = [
  [KEPT_DIRECT, DISCORD_DIRECT_MOST],
  [KEPT_SAID, DISCORD_SAID_MOST],
  [KEPT_UNSEEN, DISCORD_SAID_MOST],
  [KEPT_FRESH, DISCORD_FRESH_MOST],
  [KEPT_MARK, GAP_MARKS],
];

/**
 * Lets go of the oldest names of a kind kept apart past the bound that kind has: of the kind of
 * `name` alone where one is given, as that name is kept, and of every kind otherwise.
 */
function holdApart(kept: Map<string, string>, name?: string): void {
  for (const [kind, most] of APART_MOST) {
    if (name !== undefined && !kind.test(name)) {
      continue;
    }
    const names = [...kept.keys()].filter((one) => kind.test(one));
    for (const oldest of names.slice(0, Math.max(0, names.length - most))) {
      kept.delete(oldest);
    }
  }
}

/**
 * Holds what the source kept to its own shapes and bounds (ADR-0166): it is read back from a
 * file of the desk, where anything may stand, and compared as it is. An id that is none under a
 * place would count everything said there as brought, for good; anything that does not fit is
 * nothing kept for that name. And a kind kept apart is held to the bound it has where a name of
 * it is kept (`APART_MOST`), the oldest let go: a file full of one of them would leave the
 * latest names no room, and each name kept after it would cost the one kept before.
 */
export function discordKeptFits(kept: Map<string, string>): void {
  for (const [name, value] of [...kept]) {
    // The moments a gap is told by, and the marks of what woke while one is read (ADR-0325).
    const fits =
      gapKeptFits(name, value) ??
      (KEPT_ID.test(name)
        ? SNOWFLAKE.test(value)
        : KEPT_MESSAGE.test(name)
          ? value === "woke" || value === "said"
          : KEPT_TOLD.test(name)
            ? spansOf(value) !== undefined
            : KEPT_REFUSED.test(name)
              ? KEPT_WHY.test(value)
              : (name === KEPT_GATHERED || KEPT_SAID.test(name) || KEPT_UNSEEN.test(name)) &&
                MOMENT.test(value));
    if (!fits) {
      kept.delete(name);
    }
  }
  holdApart(kept);
}

/**
 * Whether a name is kept apart from the latest so many: a channel that waits to be handed over
 * gathered, when that was last done, a direct conversation, what a gap is told by (`gapKept`),
 * and a word of a thread that was brought about or that waits for the sight of its thread. They
 * are written seldom, a busy hour's names would let them go, and without them what was noted
 * would be lost, gathering would begin again from nothing at every interval, a direct
 * conversation would not be found again after a gap, a gap would not be read from its
 * beginning, and a word done with would be asked of Discord again, a thread someone took the
 * bot out of joined once more, a thread Discord refuses the sight of asked of at every start.
 */
const keptApart = (name: string): boolean =>
  name === KEPT_GATHERED ||
  KEPT_FRESH.test(name) ||
  KEPT_DIRECT.test(name) ||
  KEPT_SAID.test(name) ||
  KEPT_UNSEEN.test(name) ||
  gapKept(name);

/**
 * The places kept under one kind of name, the latest kept first: the direct conversations the
 * source heard in, the places a wake brought the agent from, or those the account follows by
 * itself. What a read after a gap goes by where no session names a place (ADR-0325).
 */
export const discordKeptPlaces = (
  kept: ReadonlyMap<string, string>,
  kind: "direct" | "brought" | "followed",
): string[] =>
  [...kept.keys()]
    .filter((name) => name.startsWith(`${kind}:`) && KEPT_ID.test(name))
    .map((name) => name.slice(kind.length + 1))
    .toReversed();

/** The channels in which something waits to be handed over gathered, each with the first message noted there, and how many Discord refused the read of. */
export function discordNotedOf(kept: ReadonlyMap<string, string>): {
  readonly noted: { readonly channel: string; readonly since: string }[];
  readonly refused: number;
} {
  const noted: { readonly channel: string; readonly since: string }[] = [];
  let refused = 0;
  for (const [name, value] of kept) {
    if (KEPT_FRESH.test(name)) {
      noted.push({ channel: name.slice("fresh:".length), since: value });
    } else if (KEPT_REFUSED.test(name)) {
      refused += 1;
    }
  }
  return { noted, refused };
}

/**
 * Keeps a name as the latest, and lets go of the oldest past the most (`MAX_KEPT`), but for
 * what is kept apart: of a kind kept apart, the oldest past that kind's own bound.
 */
export function keepDiscord(kept: Map<string, string>, name: string, value: string): void {
  keepLatest(kept, name, value, keptApart);
  holdApart(kept, name);
}

/** Keeps a direct conversation as the latest heard in, within the bound they have. */
export const keepDirect = (kept: Map<string, string>, channel: string, message: string): void =>
  keepDiscord(kept, directAs(channel), message);

/** Keeps the moment of a word of a thread as brought about, within the bound such words have. */
export const keepSaid = (kept: Map<string, string>, thread: string, moment: string): void =>
  keepDiscord(kept, saidAs(thread), moment);

/** Keeps the moment of a word that waits for the sight of its thread, within the bound the words brought about have. */
export const keepUnseen = (kept: Map<string, string>, thread: string, moment: string): void =>
  keepDiscord(kept, unseenAs(thread), moment);

/**
 * Lets go of what was kept of the words the account says no more, brought about or waiting for
 * the sight of their thread: `stands` answers whether a thread has a word still.
 */
export function forgetSaid(kept: Map<string, string>, stands: (thread: string) => boolean): void {
  for (const name of [...kept.keys()]) {
    const thread = KEPT_SAID.test(name)
      ? name.slice(SAID.length)
      : KEPT_UNSEEN.test(name)
        ? name.slice(UNSEEN.length)
        : undefined;
    if (thread !== undefined && !stands(thread)) {
      kept.delete(name);
    }
  }
}
