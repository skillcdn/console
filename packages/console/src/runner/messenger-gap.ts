import type { WakeQueue } from "./messenger-queue.js";
import { unlessEnded } from "./messenger-reads.js";
import { stretchOf } from "./messenger-words.js";
import type { WakeHost } from "./types.js";

// What was written while nothing listened (ADR-0325), whichever messenger a source listens to.
// A messenger sends nothing again that no connection of the source's heard, so a source keeps
// the moment it last knew itself to listen, and once a connection stands a while after that
// moment, it reads what was written since and hands each message to the rules an event of it
// meets. Here: the two moments kept and when a gap is one, the one wake a place, its turn among
// the wakes, and the line it carries. What is read, and how, is each source's own.

/**
 * The names a source keeps two moments of the machine's clock under: when it last knew itself
 * to listen, and where a gap began whose sweep is not through. Each in milliseconds since the
 * epoch, in digits.
 */
export const KEPT_LISTENED = "listened";
export const KEPT_BEHIND = "behind";
/** How often the moment a source listened at is kept while a connection stands. */
export const LISTENED_EVERY_MS = 60_000;
/**
 * How long nothing listened before it is a gap: a messenger asks for a new connection now and
 * then, which is opened within a second or two, and that is none.
 */
export const GAP_LEAST_MS = 10_000;
/** How far back a sweep reads at the most. */
export const GAP_MOST_MS = 7 * 24 * 60 * 60_000;
/**
 * How long before the gap's beginning a sweep reads from: the moment kept is of the machine's
 * clock and a message's of the messenger's, and the two are not one clock. What a wake carried
 * already of that minute is told by what the source keeps of it, and wakes nobody twice.
 */
export const GAP_MARGIN_MS = 60_000;
/** How many places one sweep raises a wake for, the direct ones first. */
export const GAP_WAKES = 20;

const MOMENT = /^[0-9]{1,15}$/;

/** A moment as this part keeps one, or nothing where what stands there is none. */
const momentOf = (value: string | undefined): number | undefined =>
  value !== undefined && MOMENT.test(value) ? Number(value) : undefined;

/**
 * Whether what a source kept under a name fits what this part keeps there, for the source's
 * own check of what it reads back from a file; nothing where the name is none of this part's.
 */
export const gapKeptFits = (name: string, value: string): boolean | undefined =>
  name === KEPT_LISTENED || name === KEPT_BEHIND ? MOMENT.test(value) : undefined;

/**
 * Whether a name is one of this part's: kept apart from the latest so many names a source
 * keeps (`keep`), since the gap's beginning is written once and must outlast a busy sweep.
 */
export const gapKept = (name: string): boolean => name === KEPT_LISTENED || name === KEPT_BEHIND;

/** What a source says of itself, for its listening to be watched. */
export interface Gap {
  /** The source's name, for the runner's line. */
  readonly name: string;
  /** Keeps a name as the source keeps its own, within its bound. */
  keep(name: string, value: string): void;
  /**
   * Reads what was written since a moment, in milliseconds since the epoch, and hands it over,
   * in the background of the source's listening. It ends when it is through, or as soon as the
   * signal ends, with nothing more read or raised.
   */
  sweep(since: number, until: AbortSignal): Promise<void>;
}

/** What watches a source's listening. */
export interface GapWatch {
  /**
   * A connection stands, which is when the messenger said a word on it: the moment is kept from
   * now on, and where the one kept before is a gap ago, or a sweep before this one was not
   * through, what was written since is swept. Said again on a connection that stands, it says
   * only that the connection lives, which matters to one that was doubted (`gapWatch`).
   * `caught` where the messenger itself sends again what was written since the connection
   * before, on a connection taken up again: no gap begins then, whatever the moment kept.
   */
  stands(caught?: boolean): void;
  /**
   * The connection ended. `heard` where the source knows that it listened until this moment,
   * having ended the connection itself or been asked for a new one in so many words: the moment
   * is kept then. A connection that broke leaves the last moment kept, up to a minute old,
   * since nothing says when it stopped hearing.
   */
  ended(heard: boolean): void;
  /** Ends the sweep under way, the gap's beginning still kept, and answers once it is over. */
  end(): Promise<void>;
}

/**
 * Watches a source's listening (ADR-0325): keeps the moment it last knew itself to listen, once
 * a minute while a connection stands, and has what was written in a gap swept once a connection
 * stands again.
 *
 * - A gap is `GAP_LEAST_MS` or more between the moment kept and the one a connection stands
 *   at. Its beginning is kept (`behind`) until a sweep is through, so that a runner started
 *   again in the middle sweeps from the same moment; a second gap meanwhile keeps the earlier
 *   beginning, and is swept again from it.
 * - A sweep reads from `GAP_MARGIN_MS` before the gap's beginning, and never further back than
 *   `GAP_MOST_MS`. One at a time. A sweep that ran to its end lets the beginning go, whatever
 *   the messenger refused it: only one the source's end cut short is taken up again.
 * - A source that kept no moment, at its first run say, sweeps nothing and begins to keep one.
 *   A moment still to come, of a clock set back, says nothing of a gap either. A host that
 *   says no moment (`now`) keeps none.
 * - A minute that comes `GAP_LEAST_MS` late or more is a machine that slept, or a runner held
 *   up: nothing says that the connection heard meanwhile, so it is doubted, and the moment is
 *   kept no more on it. It leaves the moment of before the sleep however it ends, and the
 *   connection that stands next finds the gap; where the messenger says a word on it after
 *   all, it lives, and the gap is found then.
 */
export function gapWatch(
  host: Pick<WakeHost, "now" | "kept" | "wait" | "log">,
  gap: Gap,
): GapWatch {
  const clocked = host.now !== undefined;
  const now = (): number => Math.floor(host.now?.() ?? 0);
  const ending = new AbortController();
  /** The connection that stands: what ends its minutes, and whether one of them came late. */
  let standing: { readonly minutes: AbortController; doubted: boolean } | undefined;
  let sweeping: Promise<void> | undefined;
  let again = false;
  const begin = (): void => {
    sweeping = (async (): Promise<void> => {
      do {
        again = false;
        const behind = momentOf(host.kept.get(KEPT_BEHIND));
        if (behind === undefined) {
          // No moment stands there: nothing to sweep from, and nothing to keep.
          host.kept.delete(KEPT_BEHIND);
          return;
        }
        try {
          await gap.sweep(Math.max(behind - GAP_MARGIN_MS, now() - GAP_MOST_MS, 0), ending.signal);
        } catch (error) {
          host.log(
            `what was written at ${gap.name} while nothing listened was not read through (${error instanceof Error ? error.name : "error"})`,
          );
        }
        if (!ending.signal.aborted && !again) {
          host.kept.delete(KEPT_BEHIND);
        }
      } while (again && !ending.signal.aborted);
    })().finally(() => {
      sweeping = undefined;
    });
  };
  return {
    stands(caught = false) {
      if (!clocked || ending.signal.aborted || (standing !== undefined && !standing.doubted)) {
        return;
      }
      // A connection that was doubted and lives stands anew, from the moment kept before the doubt.
      standing?.minutes.abort();
      const at = now();
      const was = momentOf(host.kept.get(KEPT_LISTENED));
      const gapped = !caught && was !== undefined && at - was >= GAP_LEAST_MS;
      if (gapped) {
        const behind = momentOf(host.kept.get(KEPT_BEHIND));
        gap.keep(KEPT_BEHIND, String(behind !== undefined && behind < was ? behind : was));
      }
      gap.keep(KEPT_LISTENED, String(at));
      const one = { minutes: new AbortController(), doubted: false };
      standing = one;
      void (async (): Promise<void> => {
        let kept = at;
        while (!one.minutes.signal.aborted) {
          await host.wait(LISTENED_EVERY_MS, one.minutes.signal);
          if (one.minutes.signal.aborted) {
            return;
          }
          const minute = now();
          if (minute - kept >= LISTENED_EVERY_MS + GAP_LEAST_MS) {
            one.doubted = true;
            return;
          }
          gap.keep(KEPT_LISTENED, String(minute));
          kept = minute;
        }
      })();
      if (sweeping !== undefined) {
        // What was written in this gap, where the sweep under way has read already, it reads again.
        again ||= gapped;
      } else if (host.kept.has(KEPT_BEHIND)) {
        begin();
      }
    },
    ended(heard) {
      if (standing === undefined) {
        return;
      }
      const { doubted } = standing;
      standing.minutes.abort();
      standing = undefined;
      if (heard && !doubted) {
        gap.keep(KEPT_LISTENED, String(now()));
      }
    },
    async end() {
      standing?.minutes.abort();
      standing = undefined;
      ending.abort("stopped");
      await sweeping;
    },
  };
}

/**
 * The one wake a place (ADR-0325): of what a sweep read, the places where something was said to
 * the agent, each with the latest such message alone, which is the one that wakes. The earlier
 * ones reach the agent as what was said there before it, by the rule a source has for that. A
 * place where the account itself wrote after it raises nothing: the account was there since.
 * Moments are the messenger's own, told apart by `before`.
 */
export function saidLatest<Said>(before: (one: string, other: string) => boolean): {
  /** A message said to the agent in a place, at a moment. */
  said(place: string, moment: string, one: Said): void;
  /** A message the account wrote there itself. */
  own(place: string, moment: string): void;
  /** The latest said in each place, the places in the order something was first said in them. */
  latest(): Said[];
} {
  const places = new Map<string, { readonly moment: string; readonly one: Said }>();
  const mine = new Map<string, string>();
  return {
    said(place, moment, one) {
      const was = places.get(place);
      if (was === undefined || !before(moment, was.moment)) {
        places.set(place, { moment, one });
      }
    },
    own(place, moment) {
      const was = mine.get(place);
      if (was === undefined || before(was, moment)) {
        mine.set(place, moment);
      }
    },
    latest() {
      return [...places].flatMap(([place, { moment, one }]) => {
        const wrote = mine.get(place);
        return wrote !== undefined && before(moment, wrote) ? [] : [one];
      });
    },
  };
}

/**
 * Raises a wake of a sweep in its turn among the wakes, and answers once it was raised, so that
 * a sweep hands its wakes over one at a time. It waits behind what was heard before it and
 * counts for nothing among what waits (`MAX_WAITING`): a sweep never costs the wake of an event
 * its read, nor one of its own. With `shown`, asked at its turn, whoever wrote sees that the
 * agent has the message for as long as it is raised (`WakeHost.heard`, ADR-0170). Where the
 * source ends, or the sweep does, before its turn, nothing is raised: the gap's beginning is
 * kept, and the sweep after this one raises it with what it reads.
 */
export async function raisedInTurn(
  host: Pick<WakeHost, "heard" | "log">,
  queue: Pick<WakeQueue, "after">,
  until: AbortSignal,
  raise: (reading: AbortSignal) => Promise<void>,
  shown: () => boolean,
): Promise<void> {
  const raised = new Promise<void>((resolve) => {
    queue.after(async (reading) => {
      const over = until.aborted || reading.aborted || !shown() ? undefined : host.heard?.();
      try {
        if (!until.aborted && !reading.aborted) {
          await raise(reading);
        }
      } catch (error) {
        // The queue is the one order of every wake: nothing a sweep raises ends it.
        host.log(
          `a wake of what was written while nothing listened was not raised (${error instanceof Error ? error.name : "error"})`,
        );
      } finally {
        over?.();
        resolve();
      }
    });
  });
  await unlessEnded(until, raised);
}

/**
 * The line a wake of a sweep carries after its first (ADR-0325): how long ago the message was
 * written, and why it comes late. `seconds` is how long ago, `at` the messenger as a line names
 * it. It claims no more than is known: the moment a source kept is up to a minute older than
 * the end of its listening, so the message may have been written just before that end.
 */
export const lateLine = (seconds: number, at: string): string =>
  `Written ${stretchOf(Math.max(0, seconds))} ago: it reaches you late, after a while in which nothing listened at ${at} for you`;
