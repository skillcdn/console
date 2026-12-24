import { GAP_CLOCKS_MOST_MS, gapMarkTold, gapTold } from "./messenger-gap.js";

// What a wake source keeps from one run of its own to the next (`WakeHost.kept`, ADR-0166):
// names of its own with an id, a moment or a word under each, never a secret and never a word
// of a message. Every source bounds it in the one way: the latest so many names. Which names
// there are, and what shape each holds, is the source's own to say and to check, but for what
// a place was told of in a count, which every source keeps alike (`toldBy`).

/** How many names a source keeps, of the messages its wakes carried and of where they were raised: the latest. */
export const MAX_KEPT = 2000;

/**
 * Keeps a name as the latest, and lets go of the oldest past the most, but for what is kept
 * apart: the names `apart` answers for, which a source writes too seldom to stay among the
 * latest and cannot do without.
 */
export function keep(
  kept: Map<string, string>,
  name: string,
  value: string,
  apart: (name: string) => boolean = () => false,
): void {
  kept.delete(name);
  kept.set(name, value);
  for (const oldest of kept.keys()) {
    if (kept.size <= MAX_KEPT) {
      break;
    }
    if (oldest !== name && !apart(oldest)) {
      kept.delete(oldest);
    }
  }
}

/**
 * The name a source keeps under, for a place, between which messages what was said to the
 * agent there so as to wake it was told to it in a count (`toldBy`): `from-to`, a few such
 * stretches, the oldest first.
 */
export const toldAs = (place: string): string => `told:${place}`;

/** How many stretches a place is kept as told of: past them, the two oldest become one. */
export const TOLD_SPANS = 4;

/** Two messages of a place, each by its moment or its id, the first written no later than the second. */
export type ToldSpan = readonly [from: string, to: string];

/** What is a messenger's own in how its source keeps what a place was told of. */
export interface ToldOwn {
  /** A place by the name the source keeps it under (`toldAs`), or nothing where what it was given is none. */
  readonly place: (place: string) => string | undefined;
  /** Whether a text is what the messenger names a message by, its moment or its id: one end of a stretch. */
  readonly end: (text: string) => boolean;
  /** When the message such an end names was written, in milliseconds since the epoch by the messenger's clock. */
  readonly writtenAt: (end: string) => number;
  /** Whether the one message was written before the other. */
  readonly before: (one: string, other: string) => boolean;
  /** How the source keeps a name as the latest: `keep`, with what it keeps apart. */
  readonly keep: (kept: Map<string, string>, name: string, value: string) => void;
}

/** What a place was told of in a count, as a source keeps and reads it. */
export interface Told {
  /**
   * Whether a value is one kept under such a name: so many stretches at the most, each between
   * two messages, the first written no later than the second, and none after `now`, the
   * machine's moment, by more than a messenger's clock may differ from it. A stretch that ends
   * later was told by no wake, and every message written until then would be taken for told.
   * Without a moment, at a host with no clock, by the shape alone.
   */
  readonly toldFits: (value: string, now?: number) => boolean;
  /**
   * Between which messages what was said to the agent in a place was told to it in a count: by
   * the name kept among the latest, and while a gap is read by the place's mark, which
   * outlasts them (ADR-0325). Nothing where what stands there is none.
   */
  readonly toldOf: (kept: ReadonlyMap<string, string>, place: string) => readonly ToldSpan[];
  /** Whether a message lies in one of such stretches. */
  readonly toldIn: (spans: readonly ToldSpan[], message: string) => boolean;
  /**
   * Keeps that these messages of a place were told to the agent in a count (ADR-0325): a wake
   * counted them as said to it without carrying them, with the command that reads them. One
   * name for the place, whatever the count, so that a wake keeps no more names than it carries
   * lines and a few: the stretch from the earliest of them to the latest. A stretch kept
   * before that lies within it becomes one with it, and it is kept beside the others, so many
   * of them (`TOLD_SPANS`): past those the two oldest become one, with what lies between them.
   * While a gap is read the same is marked, one mark a place (`gapMarkTold`).
   *
   * What a caller owes it: the messages one wake of that very place counted, in one call as
   * far as nothing written between them went unseen. Of those of a call it holds, from the
   * earliest to the latest, that every message said to the agent there so as to wake it woke
   * it already, is marked on a line of a wake, is counted in one, or stands before the
   * account's own later word. Between what a read saw and what a later connection heard may lie
   * what neither did, written as the one before broke say: nobody told of it, and a read still
   * to come finds it. That is two calls: two stretches that meet become one here, and two that
   * do not stay apart. Of a message another place's wake counted none of it holds: what was
   * written about it in its own place was told by nobody. Such a message is kept by its own
   * name, as one that woke.
   */
  readonly toldTo: (kept: Map<string, string>, place: string, messages: readonly string[]) => void;
}

/**
 * What a place was told of in a count, kept and read in the one way by every messenger's
 * source: the messenger's own is its name of a place, what it names a message by, and the
 * order two of those are in (`ToldOwn`).
 */
export function toldBy({ place: named, end, writtenAt, before, keep: keepIn }: ToldOwn): Told {
  const spansOf = (value: string): ToldSpan[] | undefined => {
    const spans: ToldSpan[] = [];
    for (const one of value.split(",", TOLD_SPANS + 1)) {
      const [from = "", to = "", more] = one.split("-", 3);
      if (!end(from) || !end(to) || more !== undefined || before(to, from)) {
        return undefined;
      }
      spans.push([from, to]);
    }
    return spans.length > TOLD_SPANS ? undefined : spans;
  };
  const toldOf = (kept: ReadonlyMap<string, string>, given: string): readonly ToldSpan[] => {
    const place = named(given);
    const value =
      place === undefined ? undefined : (kept.get(toldAs(place)) ?? gapTold(kept, place));
    return (value === undefined ? undefined : spansOf(value)) ?? [];
  };
  return {
    toldFits: (value, now = Number.POSITIVE_INFINITY) =>
      spansOf(value)?.every(([, to]) => writtenAt(to) <= now + GAP_CLOCKS_MOST_MS) ?? false,
    toldOf,
    toldIn: (spans, message) =>
      spans.some(([from, to]) => !before(message, from) && !before(to, message)),
    toldTo: (kept, given, messages) => {
      const place = named(given);
      const ends = messages.filter(end);
      const [first] = ends;
      if (first === undefined || place === undefined) {
        return;
      }
      let from = first;
      let to = first;
      for (const one of ends) {
        from = before(one, from) ? one : from;
        to = before(to, one) ? one : to;
      }
      const spans = [...toldOf(kept, given), [from, to] as const].sort(([one], [other]) =>
        before(one, other) ? -1 : before(other, one) ? 1 : 0,
      );
      const joined: ToldSpan[] = [];
      for (const span of spans) {
        const last = joined.at(-1);
        if (last !== undefined && !before(last[1], span[0])) {
          joined[joined.length - 1] = [last[0], before(last[1], span[1]) ? span[1] : last[1]];
        } else {
          joined.push(span);
        }
      }
      while (joined.length > TOLD_SPANS) {
        const [oldest, next] = joined;
        if (oldest === undefined || next === undefined) {
          break;
        }
        joined.splice(0, 2, [oldest[0], next[1]]);
      }
      const value = joined.map(([one, other]) => `${one}-${other}`).join(",");
      keepIn(kept, toldAs(place), value);
      gapMarkTold(kept, place, value);
    },
  };
}
