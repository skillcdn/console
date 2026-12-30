import type { RestSignal } from "../schemas.js";
import type { Cut, CutFacts } from "./cut.js";
import {
  countIn,
  type NumberRange,
  numbersIn,
  rangesOf,
  rangesWithout,
  STANDINGS,
  type Standing,
} from "./ranges.js";

// What the agent was told (ADR-0384): the one record of every signal the runner holds, where it
// is and what the agent's conversation holds of it. Everything that is said again, named, counted
// as delivered or written down is read from here, and it changes by what happened alone: a
// message handed over, taken, refused or lost, a turn over, a conversation let go, a session or a
// runner that ends. No clock, no file and no product is in it: what a run of the runner may come
// to is tried on it alone, by the thousand (`told.test.ts`).

/** Where a signal is. */
type Place =
  /** Its number alone is known, from the state file: the stream brings its words once more. */
  | "asked"
  /** In the runner's hands, to be handed over. */
  | "waits"
  /** A message is being made of it. */
  | "making"
  /** Handed to the product, which has not said that it took it. */
  | "handed"
  /** The product took it, and the turn it is in is not over. */
  | "turn"
  /** The turn it was in was cut (ADR-0321), and the conversation holds it: the word of the cut names it. */
  | "cut"
  /** Nothing more of it is the agent's to hear from the runner. */
  | "done";

interface Entry {
  readonly number: number;
  /** Its words: none where the state file alone tells of it. */
  signal: RestSignal | undefined;
  place: Place;
  /** Which message of the session it went with last, counted from 1; 0 for none. */
  nth: number;
  /**
   * What a conversation holds of it, once a turn began with it: `unanswered`, all of it, in the
   * conversation the agent goes on in; `before`, in one that was let go, or as a summary at best.
   */
  told: Exclude<Standing, "done"> | undefined;
  /** The conversation holds less of it than its words: a summary since it took it (ADR-0166), or that there was one more. */
  summed: boolean;
  /** The message it went with last named it by its number alone. */
  named: boolean;
  /** That message went to a conversation that holds none of it: named there, it was not said. */
  unsaid: boolean;
  /** A turn that was cut had been handed it (ADR-0321). */
  cut: boolean;
  /** It is said again for the cut alone: let go of with it. */
  again: boolean;
  /**
   * The message whose turn may run still where the product works, for all that was refused or
   * ended here since: 0 for one of a session before this one, and none that can be counted
   * (`ELSEWHERE`) for one of another conversation, whose end is told of nowhere here.
   */
  runs: number | undefined;
  /** A product that did not start was handed it; `last` where a reset gave it one more try. */
  tried: "once" | "last" | undefined;
}

/** Signals of which nobody knows whether the product took them, and how many more are counted and named no more. */
export interface Doubt {
  readonly ranges: readonly NumberRange[];
  readonly more: number;
}

/** A message that was handed to the product, with what the runner keeps of it for itself (`M`). */
export type Handed<M> = M & {
  /** Which message of the session it is, counted from 1: what a turn's end is an end for is counted so. */
  readonly nth: number;
  readonly signals: readonly RestSignal[];
  /** The numbers of those it only counted, past the bounds of a message. */
  readonly left?: readonly number[];
  /** Whether it carried word that the agent was cut (ADR-0321). */
  readonly cuts?: boolean;
  /** The signals in doubt it named. */
  readonly doubt?: Doubt | undefined;
};

/** What the state file holds of the record (`RunnerState`). */
export interface ToldKept {
  readonly delivered: number;
  readonly kept?: readonly number[] | undefined;
  readonly told?: { readonly [how in Standing]?: readonly NumberRange[] | undefined } | undefined;
  readonly atWork?: Pick<Cut, "signals" | "summed"> | undefined;
  readonly cut?: Cut | undefined;
  readonly unsure?: readonly NumberRange[] | undefined;
  readonly unsureMore?: number | undefined;
}

/** How the product refused what it was handed. */
export type Refusal =
  /** A usage limit (ADR-0150): what the agent had not come to is kept for its return. */
  | { readonly how: "limit"; readonly unread: number }
  /** It did not start, or is not signed in: it took nothing, and all of it is tried again. */
  | { readonly how: "start" }
  /** It failed, or its model refused. */
  | { readonly how: "failed" };

/** The most signals the state file lists one by one: what the agent was told is kept as ranges. */
export const MAX_KEPT = 50;
/**
 * The most ranges of signals in doubt that are kept (ADR-0384). Signals that go in one call are
 * numbered one after another and are one range, however many: fifty ranges are fifty calls lost
 * apart with no message taken between them. Past it the oldest range goes, and its signals are
 * counted, for the record and for the agent.
 */
export const MAX_UNSURE_RANGES = 50;
/** Which message a turn began with that runs in a conversation the agent goes on in no more: no end that is said here is its. */
const ELSEWHERE = Number.POSITIVE_INFINITY;
/** The most numbers read from a state file for one standing: a file may say any range. */
const MAX_TOLD = 1000;

/**
 * The record of one runner. `holds` says that its driver vouches that what the product took
 * stands in the conversation (`can.holdsTaken`), and `away` that the product works on a machine
 * the runner cannot reach (ADR-0381). Where both are so the runner remembers (ADR-0384): a signal
 * a turn began with is unanswered until a turn with it ended well, whatever the agent said and
 * whichever session or runner comes after.
 */
export function createTold<M extends object>(of: {
  readonly holds: boolean;
  readonly away: boolean;
}) {
  const remembers = of.holds && of.away;
  const entries = new Map<number, Entry>();
  let delivered = 0;
  /** The highest number of a signal that is dealt with: taken, on the record as let go, or acted on by the runner itself. */
  let most = 0;
  /** The messages the product was handed and has not said it took, the oldest first. */
  let handed: Handed<M>[] = [];
  /** Those it took in the turn under way. One it took and was not handed, for all this knows, counts as one that held nothing. */
  let taken: (Handed<M> | undefined)[] = [];
  /** The first message of the work under way: one before it was refused, or its turn is over. */
  let from = 1;
  /**
   * Those it took in a turn that may run still where the product works, for all that was refused
   * since: what the turn's end settles beside its signals, a doubt they told, is settled by it yet.
   */
  let running: { readonly nth: number; readonly message: Handed<M> }[] = [];
  let doubt: readonly NumberRange[] = [];
  /** The signals in doubt that are named no more: how many there were ever, and how many of them the agent was told of. */
  let older = { ever: 0, told: 0 };
  /** How many there were ever as a message was handed over that told of them. */
  const olderBy = new WeakMap<object, number>();
  /** Those in doubt since a message that named them was lost, whose own turn may run still: with the message that turn began with (`runs`). */
  const doubtRuns = new Map<number, number>();
  /** The work that was cut and that the agent is not done with, how far the word of it is, and which message carries that. */
  let cut: CutFacts | undefined;
  let word: { readonly how: "owed" | "handed" | "read" | "over"; readonly nth: number } = {
    how: "owed",
    nth: 0,
  };
  /** The message that carried that word into a turn which may run still, for all that was refused since: as an `Entry` says it (`runs`). */
  let wordRuns: number | undefined;

  const inPlace = (...places: readonly Place[]): Entry[] =>
    [...entries.values()]
      .filter(({ place }) => places.includes(place))
      .sort((one, other) => one.number - other.number);
  const enter = (number: number, place: Place, more: Partial<Entry> = {}): Entry => {
    const entry: Entry = {
      number,
      signal: undefined,
      place,
      nth: 0,
      told: undefined,
      summed: false,
      named: false,
      unsaid: false,
      cut: false,
      again: false,
      runs: undefined,
      tried: undefined,
      ...more,
    };
    entries.set(number, entry);
    return entry;
  };
  const ofMessage = (message: Handed<M>): Entry[] =>
    message.signals.flatMap(({ number }) => {
      const entry = entries.get(number);
      return entry?.place === "handed" && entry.nth === message.nth ? [entry] : [];
    });
  const upTo = (messages: readonly Handed<M>[], nth: number): Handed<M>[] =>
    messages.filter((message) => message.nth <= nth);

  /** Counts what is delivered: in order, and never past one that waits or that the product has not said it took. */
  const count = (): void => {
    let least = Number.POSITIVE_INFINITY;
    for (const { number } of inPlace("waits", "making", "handed")) {
      least = Math.min(least, number);
    }
    delivered = Math.max(delivered, Math.min(most, least - 1));
    for (const { number } of inPlace("done")) {
      // The console sends none of these again.
      if (number <= delivered) {
        entries.delete(number);
      }
    }
  };
  const done = (entry: Entry): void => {
    Object.assign(entry, { place: "done", told: undefined, cut: false, again: false });
    entry.runs = undefined;
    most = Math.max(most, entry.number);
  };
  /** What was only named went to a conversation that holds none of it: said whole with the next message. */
  const saidNot = (entry: Entry): void => {
    Object.assign(entry, { place: "waits", unsaid: false, told: remembers ? "before" : undefined });
  };
  const wait = (entry: Entry, more: Partial<Entry> = {}): void => {
    Object.assign(entry, { place: "waits", ...more });
  };
  /** None of these stands whole in the agent's conversation any more. */
  const gone = (entry: Entry): void => {
    if (entry.told === "unanswered") {
      entry.told = remembers ? "before" : undefined;
    }
  };
  const doubtOf = (numbers: readonly number[]): number => {
    const all = rangesOf(numbers, doubt);
    const gone = countIn(all.slice(0, -MAX_UNSURE_RANGES));
    doubt = all.slice(-MAX_UNSURE_RANGES);
    older = { ...older, ever: older.ever + gone };
    return gone;
  };
  const inDoubt = (): Doubt => ({ ranges: doubt, more: older.ever - older.told });
  const doubtTold = (messages: readonly (Handed<M> | undefined)[]): void => {
    for (const message of messages) {
      if (message?.doubt !== undefined) {
        doubt = rangesWithout(doubt, message.doubt.ranges);
        // Two messages may tell of the same: each says how far, and none is counted off twice.
        older = { ...older, told: Math.max(older.told, olderBy.get(message) ?? 0) };
      }
    }
  };
  /** One the word of a cut would name, and that no conversation of the agent's holds: said whole where its words are here, and else named as one in doubt, with the command that reads it. */
  const cutUnheld = (entry: Entry): void => {
    if (entry.signal !== undefined) {
      // One that the word named, in a turn which may run still, is done with as that turn is.
      const runs = entry.place === "cut" ? wordRuns : undefined;
      wait(entry, { again: true, cut: true, runs });
    } else {
      done(entry);
      doubtOf([entry.number]);
    }
  };
  /** The turn under way is this session's no more, and `runs` on where the product works, for all that is known: its end settles what it was told of all the same. */
  const turnGoes = (runs: boolean): void => {
    if (runs) {
      running.push(
        ...taken.flatMap((message) =>
          message === undefined ? [] : [{ nth: message.nth, message }],
        ),
      );
    }
    taken = [];
  };
  /** The word of the cut is owed still: the message that carried it was not taken, or its turn did not end well; `anew` where all that turn was handed is said again, and `runs` where that turn may go on all the same. */
  const wordOwed = (nth = Number.POSITIVE_INFINITY, anew = remembers, runs = false): void => {
    if (word.nth <= nth && (word.how === "handed" || (anew && word.how === "read"))) {
      wordRuns = runs ? word.nth : wordRuns;
      word = { how: "owed", nth: 0 };
      for (const entry of inPlace("cut")) {
        if (entry.told !== "unanswered") {
          cutUnheld(entry);
        }
      }
    }
  };
  const cutOver = (): void => {
    cut = undefined;
    word = { how: "owed", nth: 0 };
    wordRuns = undefined;
    for (const entry of entries.values()) {
      if (entry.place === "cut") {
        done(entry);
      }
      entry.cut = false;
      entry.again = false;
    }
    count();
  };

  const cutSignals = (): Pick<Cut, "signals" | "summed"> => {
    const all = [...entries.values()]
      .filter((entry) => entry.cut && entry.place !== "done")
      .sort((one, other) => one.number - other.number);
    const summed = all.filter((entry) => entry.summed).map(({ number }) => number);
    return {
      signals: all.map(({ number }) => number).slice(-MAX_KEPT),
      ...(summed.length === 0 ? {} : { summed: summed.slice(-MAX_KEPT) }),
    };
  };
  const atWork = (): Pick<Cut, "signals" | "summed"> => {
    const all = inPlace("making", "handed", "turn").filter(
      ({ nth, place }) => place === "making" || nth >= from,
    );
    const summed = all.filter((entry) => entry.summed).map(({ number }) => number);
    return {
      signals: all.map(({ number }) => number).slice(-MAX_KEPT),
      ...(summed.length === 0 ? {} : { summed: summed.slice(-MAX_KEPT) }),
    };
  };
  const kept = (beside: readonly number[] = []): number[] =>
    [
      ...new Set([
        ...inPlace("asked", "waits", "making", "handed").map(({ number }) => number),
        ...beside,
      ]),
    ]
      .filter((number) => number <= delivered)
      .sort((one, other) => one - other)
      .slice(0, MAX_KEPT);
  /**
   * What the agent was told, as ranges: of a signal that is done with and delivered nothing,
   * since no runner meets it again, and of one the runner holds itself (`beside`) nothing either,
   * since it is not done with, whatever stands further on.
   */
  const toldRanges = (beside: readonly number[] = []): NonNullable<ToldKept["told"]> =>
    Object.fromEntries(
      STANDINGS.flatMap((how) => {
        const numbers = [...entries.values()].flatMap(({ number, place, told }) =>
          (place === "done" ? "done" : told) === how && !beside.includes(number) ? [number] : [],
        );
        // A conversation is another session's to go on with only where the runner remembers.
        const ranges = remembers || how !== "unanswered" ? rangesOf(numbers) : [];
        return ranges.length === 0 ? [] : [[how, ranges]];
      }),
    );

  return {
    /** Whether what a turn began with stays unanswered until a turn with it ended well. */
    remembers,

    // What the record says.

    /** The number of the last signal delivered, every one before it too (ADR-0131). */
    delivered: (): number => delivered,
    /** What waits to be handed over, in order. */
    waiting: (): RestSignal[] =>
      inPlace("waits").flatMap(({ signal }) => (signal === undefined ? [] : [signal])),
    /** Whether the conversation the agent goes on in holds it, and no turn with it ended well: named there, and never said a second time. */
    isAbove: (number: number): boolean => entries.get(number)?.told === "unanswered",
    /** Whether a turn had begun with it, in a conversation the agent goes on in no more. */
    isBefore: (number: number): boolean => entries.get(number)?.told === "before",
    /** Whether a turn began with it already. */
    isTold: (number: number): boolean => entries.get(number)?.told !== undefined,
    /** Whether its turn may run still, for all that is known here. */
    mayRun: (number: number): boolean => entries.get(number)?.runs !== undefined,
    /** Whether the state file told of signals the stream has not brought once more. */
    asks: (): boolean => inPlace("asked").length > 0,
    /** After which signal the stream is read from: before the first whose words are not here. */
    readsAfter: (): number =>
      Math.min(
        delivered,
        ...[...entries.values()]
          .filter(({ place, signal }) =>
            place === "cut" ? remembers && signal === undefined : place === "asked",
          )
          .map(({ number }) => number - 1),
      ),
    /** The messages handed over and not taken, the oldest first. */
    handed: (): readonly Handed<M>[] => handed,
    /** Whether a turn is under way, for all that the product said: it was handed a message, or took one, since the last was over. */
    underWay: (): boolean =>
      [...handed, ...taken].some((message) => message !== undefined && message.nth >= from),
    /** What the agent is to be told is in doubt: nothing while a message that says so is handed over, or in the turn under way. */
    doubted: (): Doubt | undefined => {
      const owed = inDoubt();
      return (owed.ranges.length === 0 && owed.more === 0) ||
        [...handed, ...taken].some((message) => message?.doubt !== undefined)
        ? undefined
        : owed;
    },
    /** The signals of the work under way: handed over since the agent was last done, taken or not. */
    atHand: (): RestSignal[] =>
      inPlace("making", "handed", "turn").flatMap(({ nth, place, signal }) =>
        signal === undefined || (place !== "making" && nth < from) ? [] : [signal],
      ),
    /** What is noted of the work that was cut, while the agent is not done with it, and whether it is still to be told so. */
    cut: (): CutFacts | undefined => cut,
    owesCut: (): boolean => cut !== undefined && word.how === "owed",
    /** Whether the agent was told of the cut: the product took the word of it, for all that is known. */
    cutTold: (): boolean =>
      cut !== undefined && word.how !== "owed" && !handed.some((message) => message.cuts === true),
    /** Whether the word of the cut was handed over and the agent did nothing since. */
    cutHanded: (): boolean => cut !== undefined && word.how === "handed",
    /** The signals the word of the cut names, since the conversation holds them. */
    cutNames: (): number[] => inPlace("cut").map(({ number }) => number),
    /** Whether the turn that was cut had been handed it. */
    ofCut: (number: number): boolean => entries.get(number)?.cut === true,

    // What the state file holds.

    kept,
    told: toldRanges,
    /** The signals of the work under way, and those of the work that was cut. */
    atWork,
    cutSignals,
    unsure: inDoubt,
    /** All that the state file holds of it, in one word: written again where it changed. */
    stamp: (beside: readonly number[] = []): string =>
      JSON.stringify([
        delivered,
        kept(beside),
        toldRanges(beside),
        atWork(),
        cutSignals(),
        inDoubt(),
      ]),

    // What happens.

    /**
     * The runner starts, from what one before it wrote: 0.8.3, which kept what the agent never
     * read and what it was at work with, and one that kept what it was told. `goesOn` says that
     * the agent goes on in the conversation that holds it.
     */
    starts(file: ToldKept, goesOn: boolean): void {
      delivered = file.delivered;
      most = delivered;
      for (const number of file.kept ?? []) {
        enter(number, "asked");
      }
      for (const how of STANDINGS) {
        for (const number of numbersIn(file.told?.[how] ?? [], MAX_TOLD)) {
          if (how === "done") {
            if (number > delivered) {
              enter(number, "done");
            }
          } else {
            const entry = entries.get(number) ?? enter(number, "asked");
            entry.told = how === "unanswered" && remembers && goesOn ? how : "before";
          }
        }
      }
      const summed = new Set([...(file.atWork?.summed ?? []), ...(file.cut?.summed ?? [])]);
      const ofKept = new Set(file.kept ?? []);
      for (const number of [...(file.atWork?.signals ?? []), ...(file.cut?.signals ?? [])]) {
        const entry = entries.get(number) ?? enter(number, "asked");
        if (entry.place === "done") {
          continue;
        }
        entry.cut = true;
        entry.summed = summed.has(number);
        if (entry.summed) {
          gone(entry);
        }
        // What the product never took is past what is delivered: it comes from the stream all the
        // same, and stays the agent's to read where the cut is let go of. So does what was kept.
        const wasTaken = number <= delivered || entry.told !== undefined;
        if (!wasTaken || ofKept.has(number)) {
          continue;
        }
        if (goesOn && !entry.summed && entry.told !== "before") {
          Object.assign(entry, { place: "cut", told: "unanswered" });
        } else {
          entry.again = true;
        }
      }
      doubt = rangesOf([], file.unsure ?? []).slice(-MAX_UNSURE_RANGES);
      older = { ever: file.unsureMore ?? 0, told: 0 };
      if (file.cut !== undefined) {
        const { signals: _signals, summed: _summed, ...facts } = file.cut;
        cut = facts;
      }
      count();
    },

    /** The console's record stands further than the state file says. */
    counted(number: number): void {
      delivered = Math.max(delivered, number);
      most = Math.max(most, delivered);
      count();
    },

    /**
     * The stream brings a signal: `passes`, nothing is to be done of it; `waits`, one that was
     * acted on before, whose words alone are the agent's; `reset`, the account's own, which a
     * runner before this one held for its turn to end; or `acts`, one that is new.
     */
    arrives(signal: RestSignal, ownReset: boolean): "passes" | "waits" | "reset" | "acts" {
      for (const { number } of inPlace("asked")) {
        // The stream is in order: one it passed is not coming.
        if (number < signal.number) {
          entries.delete(number);
        }
      }
      const entry = entries.get(signal.number);
      if (entry === undefined) {
        return signal.number <= delivered ? "passes" : "acts";
      }
      entry.signal ??= signal;
      if (entry.place === "asked") {
        if (ownReset && entry.told === undefined && !entry.cut) {
          entries.delete(signal.number);
          return "reset";
        }
        wait(entry);
        return "waits";
      }
      if (entry.place === "done" || entry.place === "cut") {
        // Counted as it passes: nobody hands it over again.
        most = Math.max(most, signal.number);
        count();
      }
      return "passes";
    },

    /** The runner holds it for the agent, to be handed over. */
    keeps(signal: RestSignal): void {
      enter(signal.number, "waits", { signal });
    },

    /** The runner acted on it itself, a stop or a choice of model say, or let it go: delivered in its turn. */
    acts(number: number): void {
      most = Math.max(most, number);
      if (!entries.has(number)) {
        // One before it waits still: a runner after this one is not to act on this again.
        enter(number, "done");
      }
      count();
    },

    /**
     * A message is being made of these, and of nothing else: written down before the product is
     * started for it, or handed it (ADR-0321).
     */
    begins(numbers: readonly number[]): void {
      const these = new Set(numbers);
      for (const entry of inPlace("waits", "making")) {
        entry.place = these.has(entry.number) ? "making" : "waits";
      }
    },

    /** No message was made of them after all: they wait. */
    beginsNot(): void {
      for (const entry of inPlace("making")) {
        wait(entry);
      }
    },

    /** The message was handed to the product. */
    hands(message: Handed<M>): void {
      for (const { number } of message.signals) {
        const entry = entries.get(number);
        if (entry !== undefined) {
          Object.assign(entry, {
            place: "handed",
            nth: message.nth,
            named: entry.told === "unanswered",
            unsaid: false,
          });
        }
      }
      handed.push(message);
      if (message.doubt !== undefined) {
        olderBy.set(message, older.told + message.doubt.more);
      }
      if (message.cuts === true) {
        word = { how: "handed", nth: message.nth };
      }
    },

    /** The product took the oldest message it was handed: a turn began with it, or it joined the one under way. */
    takes(): Handed<M> | undefined {
      const message = handed.shift();
      taken.push(message);
      if (message === undefined) {
        return undefined;
      }
      // One before it failed, and the product goes on: this is the work under way from here.
      from = Math.min(from, message.nth);
      for (const entry of ofMessage(message)) {
        most = Math.max(most, entry.number);
        if (entry.unsaid) {
          saidNot(entry);
          continue;
        }
        // Named alone, and put in fewer words since the message was made: what the turn begins
        // with of it is a summary at best, as of one that the message only counted.
        const isLess =
          message.left?.includes(entry.number) === true ||
          (entry.named && entry.told !== "unanswered");
        Object.assign(entry, {
          place: "turn",
          runs: undefined,
          told: of.holds ? "unanswered" : undefined,
          summed: of.holds && isLess,
        });
        if (isLess) {
          gone(entry);
        }
        if (remembers) {
          // The product started with it: it is never let go as one it did not start with.
          entry.tried = undefined;
        }
      }
      if (!remembers) {
        doubtTold([message]);
      }
      count();
      return message;
    },

    /** The agent said or did something since it was handed the word of the cut. */
    answers(): void {
      if (word.how === "handed") {
        word = { ...word, how: "read" };
      }
    },

    /**
     * A turn is over and ended well, for the first `nth` messages of the session: the agent is
     * done with them, and with no other. `known` is false where nothing said so, and its driver
     * waits for the turn no longer. What the product had not said it took of them is read.
     */
    over(nth: number, known = true): readonly Handed<M>[] {
      const read = upTo(handed, nth);
      handed = handed.filter((message) => message.nth > nth);
      for (const entry of read.flatMap(ofMessage)) {
        if (entry.unsaid) {
          most = Math.max(most, entry.number);
          saidNot(entry);
        } else {
          done(entry);
        }
      }
      for (const entry of inPlace("turn")) {
        if (entry.nth <= nth) {
          done(entry);
        }
      }
      for (const entry of inPlace("waits", "making", "handed")) {
        // Kept for the agent as a message behind it was refused: its own turn ended well since,
        // also where a message that is not taken yet names it.
        if (known && entry.runs !== undefined && entry.runs <= nth) {
          done(entry);
        }
      }
      const isOver = (message: { readonly nth: number } | undefined): boolean =>
        message === undefined || message.nth <= nth;
      doubtTold(remembers ? [...taken.filter(isOver), ...read] : read);
      taken = taken.filter((message) => !isOver(message));
      if (known) {
        doubtTold(running.filter(isOver).map(({ message }) => message));
        running = running.filter((one) => !isOver(one));
        for (const [number, runs] of doubtRuns) {
          if (runs <= nth) {
            doubt = rangesWithout(doubt, [[number, number]]);
            doubtRuns.delete(number);
          }
        }
      }
      from = Math.max(from, nth + 1);
      if (
        cut !== undefined &&
        ((word.how !== "owed" && word.nth <= nth) ||
          // The turn that began with the word ended well, for all that was refused after it.
          (known && wordRuns !== undefined && wordRuns <= nth))
      ) {
        if (remembers) {
          cutOver();
        } else {
          // How often in a row it was cut is counted until nothing is at work any more.
          // The word of it is said no more, whatever is refused of what came after.
          word = { how: "over", nth: word.nth };
          for (const entry of inPlace("cut")) {
            done(entry);
          }
        }
      }
      count();
      return read;
    },

    /**
     * The product refused, or failed: of the first `nth` messages of the session, and `runs` where
     * its driver says that a turn before them may go on all the same. What waits again is told
     * back, and what a reset had given its last try, which is let go, with the messages it was in.
     */
    refuses(
      refusal: Refusal,
      nth: number,
      runs = false,
    ): {
      readonly again: readonly RestSignal[];
      readonly gone: readonly RestSignal[];
      readonly messages: readonly Handed<M>[];
    } {
      if (!remembers && refusal.how === "failed") {
        // The turn is over with what it had, and the product may take the rest yet.
        for (const entry of inPlace("turn")) {
          done(entry);
        }
        from = Math.max(from, nth + 1);
        count();
        return { again: [], gone: [], messages: [] };
      }
      const messages = remembers ? upTo(handed, nth) : handed;
      const back = messages.flatMap(ofMessage);
      const begun = inPlace("turn");
      const again: Entry[] = [];
      const letGo: Entry[] = [];
      if (refusal.how === "limit") {
        const unread = new Set(
          refusal.unread === 0 ? [] : taken.slice(-refusal.unread).map((message) => message?.nth),
        );
        for (const entry of begun) {
          // Under a desk away whatever the agent said since is no answer: its turn did not end well.
          if (remembers || unread.has(entry.nth)) {
            wait(entry, { runs: runs ? entry.nth : undefined });
            again.push(entry);
          } else {
            done(entry);
          }
        }
        for (const entry of back) {
          wait(entry);
          again.push(entry);
        }
      } else {
        for (const entry of begun) {
          if (remembers) {
            wait(entry, { runs: runs ? entry.nth : undefined });
          } else if (of.away) {
            done(entry);
          } else {
            back.push(entry);
          }
        }
        for (const entry of back) {
          if (entry.tried === "last") {
            letGo.push(entry);
            continue;
          }
          wait(entry, {
            // A product that took nothing is told all of it again, where nothing is remembered.
            ...(remembers ? {} : { told: undefined }),
            ...(refusal.how === "start" ? { tried: "once" } : {}),
          });
          again.push(entry);
        }
      }
      for (const entry of letGo) {
        done(entry);
        entry.tried = undefined;
      }
      handed = handed.filter((message) => !messages.includes(message));
      const isRead = !messages.some((message) => message.cuts === true);
      turnGoes(runs);
      from = Math.max(from, nth + 1);
      wordOwed(nth, remembers || refusal.how === "start", runs && isRead);
      count();
      const signalsOf = (some: readonly Entry[]): RestSignal[] =>
        some.flatMap(({ signal }) => (signal === undefined ? [] : [signal]));
      return { again: signalsOf(again), gone: signalsOf(letGo), messages };
    },

    /**
     * Whether the product took the oldest message it was handed is not known (ADR-0384), and will
     * not be: its signals are delivered, handed over by nothing of the runner's again, and in
     * doubt (`numbers`): not one that the message only named and whose own turn ended well as the
     * message was on its way. `older` is how many are named no more for it.
     */
    loses():
      | {
          readonly message: Handed<M>;
          readonly numbers: readonly number[];
          readonly older: number;
        }
      | undefined {
      const message = handed.shift();
      if (message === undefined) {
        return undefined;
      }
      const lost = ofMessage(message);
      for (const entry of lost) {
        if (entry.runs !== undefined) {
          doubtRuns.set(entry.number, entry.runs);
        }
        done(entry);
        entry.tried = undefined;
      }
      const numbers = lost.map(({ number }) => number);
      const gone = doubtOf(numbers);
      if (message.cuts === true) {
        wordOwed();
      }
      count();
      return { message, numbers, older: gone };
    },

    /**
     * What becomes of what the product was handed and never took, as its session ends or is
     * stopped (ADR-0131): the console sends it to the runner started `after` this one, this
     * runner hands it over in the `next` session, a product having not started with it; else the
     * `record` says that it was never read. Where the runner remembers, not of one that a turn
     * began with, there or before: that waits all the same, since whoever read that it was never
     * taken would say it a second time (ADR-0384). `letGo` has the numbers the record is to say
     * so of, and `again` those that are handed over again.
     */
    leaves(how: "after" | "next" | "record"): {
      readonly messages: readonly Handed<M>[];
      readonly letGo: ReadonlySet<number>;
      readonly again: readonly number[];
    } {
      const messages = handed;
      handed = [];
      const letGo = new Set<number>();
      const again: number[] = [];
      const left = messages.flatMap(ofMessage);
      if (messages.some((message) => message.cuts === true)) {
        wordOwed();
      }
      if (how === "after") {
        count();
        return { messages, letGo, again: left.map(({ number }) => number) };
      }
      for (const entry of left) {
        if (how === "record" && !(remembers && entry.told !== undefined)) {
          letGo.add(entry.number);
          done(entry);
        } else {
          again.push(entry.number);
          wait(entry, how === "next" ? { tried: entry.tried ?? "once" } : {});
        }
      }
      count();
      return { messages, letGo, again };
    },

    /** The agent goes on in a conversation that holds nothing of what it was told so far. */
    another(): void {
      if (wordRuns !== undefined) {
        wordRuns = ELSEWHERE;
      }
      for (const entry of [...entries.values()]) {
        if (entry.place === "handed" && entry.named) {
          entry.unsaid = true;
        }
        gone(entry);
        if (entry.runs !== undefined) {
          entry.runs = ELSEWHERE;
        }
        if (entry.place === "cut") {
          cutUnheld(entry);
        }
      }
      // No end that is told of here is that of a turn there.
      running = [];
      wordRuns = undefined;
      doubtRuns.clear();
      count();
    },

    /** The product put the conversation in fewer words (ADR-0166): of what it took it holds a summary at best. */
    summarized(): void {
      for (const entry of entries.values()) {
        // What it was handed and has not taken yet it reads after, whole.
        entry.summed ||= entry.place === "turn" || entry.place === "cut";
        gone(entry);
        if (entry.place === "cut" && word.how === "owed") {
          // The word that is to name it is not said yet: it says it whole.
          cutUnheld(entry);
        }
      }
      count();
    },

    /**
     * The agent was cut at work (ADR-0321), as `facts` say: the word of it is owed. What the turn
     * had been handed is named by it where the agent goes on in the conversation that holds it
     * (`goesOn`), and is else said whole again.
     */
    cuts(facts: CutFacts, goesOn: boolean): void {
      for (const entry of inPlace("waits", "turn", "cut")) {
        if (entry.place === "waits") {
          // Handed over in the turn, and never taken.
          entry.cut ||= entry.nth >= from && entry.nth > 0;
        } else if (goesOn && entry.told === "unanswered") {
          Object.assign(entry, { place: "cut", cut: true });
        } else {
          gone(entry);
          cutUnheld(entry);
        }
      }
      turnGoes(remembers);
      cut = facts;
      word = { how: "owed", nth: 0 };
      wordRuns = undefined;
      count();
    },

    /** What is noted of the cut changes, and nothing of what the agent was told. */
    notes(facts: CutFacts): void {
      cut = facts;
    },

    /** The agent is done with what was cut, or was told of it and is at work no more. */
    cutOver,

    /** Whoever decides over the agent has it go on with nothing of what was cut: nor is what was said again for that alone. */
    letsCutGo(): void {
      if (cut !== undefined && word.how === "owed") {
        for (const entry of inPlace("asked", "waits")) {
          if (entry.again) {
            done(entry);
          }
        }
      }
      cutOver();
    },

    /** A reset gives what a product did not start with one more try, in the new conversation: a third it does not get. */
    triesLast(): void {
      for (const entry of inPlace("waits")) {
        if (entry.tried === "once" && entry.told === undefined) {
          entry.tried = "last";
        }
      }
    },

    /**
     * The session is over. What its turn held is over with it, unless the agent was at work and
     * the runner ends (`atWork`). A session after it is named nothing of what this one was told,
     * unless the runner remembers: nothing says before its first message whether its product went
     * on with the conversation.
     */
    ends(isAtWork: boolean): void {
      turnGoes(remembers);
      for (const entry of inPlace("waits", "turn")) {
        if (entry.place === "turn" && !isAtWork) {
          done(entry);
        } else if (!remembers && entry.place === "waits") {
          gone(entry);
        }
      }
      count();
    },

    /** A session begins: its messages are counted from 1. */
    opens(): void {
      handed = [];
      taken = [];
      running = running.map(({ message }) => ({ nth: 0, message }));
      wordRuns = wordRuns === undefined ? undefined : 0;
      for (const number of doubtRuns.keys()) {
        doubtRuns.set(number, 0);
      }
      from = 1;
      for (const entry of entries.values()) {
        entry.nth = 0;
        if (entry.runs !== undefined && entry.runs !== ELSEWHERE) {
          entry.runs = 0;
        }
      }
    },
  };
}

export type Told<M extends object> = ReturnType<typeof createTold<M>>;
