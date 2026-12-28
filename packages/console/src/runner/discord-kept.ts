import {
  MAX_AGENT_CONVERSATIONS_FOLLOWED,
  MAX_AGENT_FOLLOWED,
  MAX_AGENT_LISTENED,
} from "../limits.js";
import { DISCORD_OUTSIDE } from "./discord-outsiders.js";
import { discordFails, isSnowflake, momentOfSnowflake, snowflakeBefore } from "./discord-rest.js";
import {
  GAP_MARKS,
  GAP_MISSED,
  gapAlone,
  gapKept,
  gapKeptFits,
  gapMarked,
  gapWoke,
} from "./messenger-gap.js";
import { keep as keepLatest, toldAs, toldBy } from "./messenger-kept.js";
import { outsidersKept, outsidersKeptFits } from "./messenger-outsiders.js";

export { toldAs };

// What the `discord` wake source keeps from one run to the next (`WakeHost.kept`, ADR-0166,
// ADR-0322): the names, the shape each holds, and their bounds, in the one place every part of
// the source reads them from. An id of Discord's carries its moment, so what Slack's source
// keeps as a moment is kept here as the id of a message; and an id is of one thing in all of
// Discord, so a thread is named by its own and never by its channel too. Never a secret, and
// never a word of a message.

/** The id of the last message a wake brought from a place: a channel outside its threads, a direct conversation, or a thread. */
export const broughtAs = (place: string): string => `brought:${place}`;
/**
 * What stands under that name for a thread whose wake could not read what was said before its
 * message: the first id there is, before every message, so that the thread is found again by its
 * name, archived since say, and nothing there counts as brought.
 */
export const NOTHING_BROUGHT = "10000000000000000";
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
 * Between which messages what was said to the agent in a place so as to wake it was told to it
 * in a count (ADR-0325), as every messenger's source keeps it (`toldBy`): by the ids of the
 * messages, and by the place's own.
 */
const told = toldBy({
  place: (place) => (isSnowflake(place) ? place : undefined),
  end: isSnowflake,
  writtenAt: momentOfSnowflake,
  before: snowflakeBefore,
  keep: (kept, name, value) => keepDiscord(kept, name, value),
});
export const { toldOf: discordToldOf, toldIn: discordToldIn, toldTo: discordToldTo } = told;

/**
 * Whether the agent has a message already: it woke the agent, or was carried to it as said to
 * it (`discordWoke`), or a wake counted it as said to the agent (`discordToldTo`), which is
 * said of what would have woken it alone: what would only have waited (ADR-0214) is never
 * counted so. Nor was an app's answer that had no words until it ended (`awaited`,
 * `DiscordState`), whatever a wake counted of what was written before and after it meanwhile.
 */
export const discordHas = (
  kept: ReadonlyMap<string, string>,
  heard: {
    readonly message: { readonly id: string };
    readonly where: { readonly id: string };
    readonly waits: boolean;
  },
  awaited: ReadonlySet<string> | undefined,
): boolean =>
  discordWoke(kept, heard.message.id) ||
  (!heard.waits &&
    awaited?.has(heard.message.id) !== true &&
    discordToldIn(discordToldOf(kept, heard.where.id), heard.message.id));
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
/** A thread the account follows by itself and the bot did not join before the runner stopped: from which moment on it is followed, in milliseconds. */
export const owedAs = (thread: string): string => `owed:${thread}`;
/** A direct conversation the source heard in, with the id of the last message heard there: Discord lists a bot none of them. */
export const directAs = (channel: string): string => `direct:${channel}`;
/** A channel in which something was written that woke nobody and was not handed over yet (ADR-0216), with the id of the oldest such message noted. */
export const freshAs = (channel: string): string => `fresh:${channel}`;
/** When the source last handed over what it gathered, or first listened, in milliseconds since the epoch. */
export const KEPT_GATHERED = "gathered";
/**
 * A channel that could not be read, with the source's short name of why (ADR-0216): Discord
 * refused the bot the read, or the read failed so many times in a row (`discordFails`). Named
 * to the agent once, and again only where it was read since, or is refused for another reason.
 */
export const refusedAs = (channel: string): string => `refused:${channel}`;

/**
 * Whether the source knew a place by this id: a wake brought the agent from it or told it of
 * what was said there, or the account follows it or wrote in it. Of an id named under a channel
 * it is that a thread was there, which Discord says nothing of once the thread was taken away.
 * A word the account said of an id and the source is done with (`saidAs`) is no sign of it: it is
 * kept of a message no thread hangs from too.
 */
export const discordKnew = (kept: ReadonlyMap<string, string>, place: string): boolean =>
  [broughtAs, judgedAs, answeredAs, followedAs, unseenAs, owedAs, toldAs].some((named) =>
    kept.has(named(place)),
  );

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
const KEPT_OWED = idUnder("owed");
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
/** The places read back alone, each by its own beginning: those of the read under way, and those of the next. */
const KEPT_ALONE = { test: gapAlone };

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
  [KEPT_ALONE, 2 * GAP_MISSED],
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
 * nothing kept for that name. So is a place told of what is written after `now`, the machine's
 * moment (`toldFits`): nothing said there would wake until then. And a kind kept apart is held
 * to the bound it has where a name of it is kept (`APART_MOST`), the oldest let go: a file full
 * of one of them would leave the latest names no room, and each name kept after it would cost
 * the one kept before.
 */
export function discordKeptFits(kept: Map<string, string>, now?: number): void {
  const toldThen = (value: string): boolean => told.toldFits(value, now);
  for (const [name, value] of [...kept]) {
    // The moments a gap is told by, and the marks of what woke while one is read (ADR-0325).
    const fits =
      gapKeptFits(name, value, toldThen) ??
      // What is kept of what outsiders wrote (ADR-0354): counts, ids and moments.
      outsidersKeptFits(DISCORD_OUTSIDE, name, value) ??
      (KEPT_ID.test(name)
        ? SNOWFLAKE.test(value)
        : KEPT_MESSAGE.test(name)
          ? value === "woke" || value === "said"
          : KEPT_TOLD.test(name)
            ? toldThen(value)
            : KEPT_REFUSED.test(name)
              ? KEPT_WHY.test(value)
              : (name === KEPT_GATHERED ||
                  KEPT_SAID.test(name) ||
                  KEPT_UNSEEN.test(name) ||
                  KEPT_OWED.test(name)) &&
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
  gapKept(name) ||
  outsidersKept(name);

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

/** The threads whose joining was still owed as the runner stopped, each with the moment it is followed from (`owedAs`). */
export const discordOwedOf = (kept: ReadonlyMap<string, string>): [string, number][] =>
  [...kept].flatMap(([name, value]) =>
    KEPT_OWED.test(name) ? [[name.slice("owed:".length), Number(value)]] : [],
  );

/** A channel in which something waits to be handed over gathered, with the oldest message noted there. */
export interface DiscordWaiting {
  readonly channel: string;
  readonly since: string;
}

/**
 * The channels in which something waits to be handed over gathered: those that wait their turn
 * (`noted`), and those the agent was told of as failing (`failing`), the one read longest ago
 * first, since each is kept by its reason again as it is read. And how many could not be read,
 * refused or failing: a failing one is counted there, and not among those that wait their turn.
 * None of a channel the account left out (`leftOut`): nothing there is read, nor was to be.
 */
export function discordNotedOf(
  kept: ReadonlyMap<string, string>,
  leftOut: (channel: string) => boolean = () => false,
): {
  readonly noted: DiscordWaiting[];
  readonly failing: DiscordWaiting[];
  readonly refused: number;
} {
  const noted: DiscordWaiting[] = [];
  const failing: DiscordWaiting[] = [];
  let refused = 0;
  for (const [name, value] of kept) {
    const fresh = KEPT_FRESH.test(name);
    if (!fresh && !KEPT_REFUSED.test(name)) {
      continue;
    }
    const channel = name.slice(name.indexOf(":") + 1);
    if (leftOut(channel)) {
      continue;
    }
    if (fresh) {
      if (!discordFails(kept.get(refusedAs(channel)) ?? "")) {
        noted.push({ channel, since: value });
      }
    } else {
      refused += 1;
      const since = kept.get(freshAs(channel));
      if (discordFails(value) && since !== undefined) {
        failing.push({ channel, since });
      }
    }
  }
  return { noted, failing, refused };
}

/**
 * Keeps a name as the latest, and lets go of the oldest past the most (`MAX_KEPT`), but for
 * what is kept apart: of a kind kept apart, the oldest past that kind's own bound.
 */
export function keepDiscord(kept: Map<string, string>, name: string, value: string): void {
  keepLatest(kept, name, value, keptApart);
  holdApart(kept, name);
}

/** Keeps how far a place was brought to the agent: never back to a message before that. */
export const keepBrought = (kept: Map<string, string>, place: string, upTo: string): void => {
  const was = kept.get(broughtAs(place));
  keepDiscord(kept, broughtAs(place), isSnowflake(was) && snowflakeBefore(upTo, was) ? was : upTo);
};

/** Has the account follow a place from a message of its own or one that names it: kept as the latest, and never back to an earlier message. */
export const keepFollowed = (kept: Map<string, string>, place: string, message: string): void => {
  const was = kept.get(followedAs(place));
  const later = isSnowflake(was) && snowflakeBefore(message, was) ? was : message;
  keepDiscord(kept, followedAs(place), later);
};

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
