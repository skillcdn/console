import type { WakeQueue } from "./messenger-queue.js";
import { endedBy, unlessEnded, within } from "./messenger-reads.js";
import { stretchOf } from "./messenger-words.js";
import type { WakeHost } from "./types.js";

// What was written while nothing listened (ADR-0325), whichever messenger a source listens to.
// A messenger sends nothing again that no connection of the source's heard, so a source keeps
// the moment it last knew itself to listen, and once a connection stands a while after that
// moment, it reads what was written since and hands each message to the rules an event of it
// meets. Here: the two moments kept and when a gap is one, the passes a read of one takes, the
// one wake a place, its turn among the wakes, the marks of what woke, and the line it carries.
// What is read, and how, is each source's own.

/**
 * The names a source keeps two moments of the machine's clock under: when it last knew itself
 * to listen, and where a gap began whose read is not through. Each in milliseconds since the
 * epoch, in digits.
 */
export const KEPT_LISTENED = "listened";
export const KEPT_BEHIND = "behind";
/**
 * The name under which the beginning of one place is kept that is read back alone
 * (`Gap.alone`): from when on something was written there that the agent may have nothing of,
 * while the source listened. It says nothing of any other place.
 */
export const behindAs = (place: string): string => `${KEPT_BEHIND}:${place}`;
const KEPT_ALONE = /^behind:[\x21-\x7e]{1,200}$/;
/** Whether a name is the beginning of a place read back alone. */
export const gapAlone = (name: string): boolean => KEPT_ALONE.test(name);
/** How often the moment a source listened at is kept while a connection stands. */
export const LISTENED_EVERY_MS = 60_000;
/**
 * How long nothing listened before it is a gap: a messenger asks for a new connection now and
 * then, which is opened within a second or two, and that is none.
 */
export const GAP_LEAST_MS = 10_000;
/** How far back a gap is read at the most. */
export const GAP_MOST_MS = 7 * 24 * 60 * 60_000;
/**
 * How long before the gap's beginning it is read from, and how long past the moment the
 * connection stood: the moments kept are of the machine's clock and a message's of the
 * messenger's, and the two are not one clock. What a wake brought already of those minutes is
 * told by what the source keeps of it, and wakes nobody twice.
 */
export const GAP_MARGIN_MS = 60_000;
/** How many wakes one pass of a read raises, the places read first among them. */
export const GAP_WAKES = 20;
/**
 * How a read of a gap is taken up again where a pass left something: a read the messenger did
 * not answer in passing, a wake the console did not take, a place past what one pass raises.
 * So many passes at the most, so long apart; after the last, the gap is let go.
 */
export const GAP_PASSES = 4;
export const GAP_AGAIN_MS = 5 * 60_000;
/** How long after one read of a gap began the next begins at the earliest, however many gaps are found meanwhile. */
export const GAP_COOL_MS = 10 * 60_000;
/** How long whoever reads the same messenger for what can wait holds off for a read of a gap, at the most (`reads`). */
export const GAP_HELD_MS = 15 * 60_000;
/** How many messages are marked as having woke while a gap is read, the latest. */
export const GAP_MARKS = 200;
/**
 * How long a pass is put off at the most where the messenger named a wait longer than a pass
 * holds for (`GapTold.limited`): the next pass begins no sooner than the moment it named, and
 * never later than this after it was told.
 */
export const GAP_LIMITED_MOST_MS = 30 * 60_000;
/**
 * How far apart a messenger's clock and the machine's are believed to be: a difference past
 * this, read from an answer's `Date`, is taken for none read (`clockAheadOf`).
 */
export const GAP_CLOCKS_MOST_MS = 24 * 60 * 60_000;
/** How many messages said to the agent so as to wake it a read holds of a place, by who wrote each and when: as many as a source reads of one (`saidLatest`). */
export const GAP_SAID = 200;
/** Of how many of them it holds the words, whoever wrote them: the latest, beside the latest of each writer (`saidLatest`). */
export const GAP_OWED = 20;
/** How many gaps of listening one read remembers the two ends of, the latest: what a late wake's line names its cause by (`GapTold.unheard`). */
export const GAP_UNHEARD = 8;
/** Of how many messages heard whose wake was not taken a read remembers the moment, the latest: none of them was written while nothing listened (`GapTold.unheard`). */
export const GAP_HEARD = 64;
/** Of how many wakes the console did not take a read is handed the places (`GapWatch.missed`): past them, everything is read. */
export const GAP_MISSED = 20;
/** How long a place is named at the most, as a source names one of a wake not taken. */
const MISSED_PLACE = /^[\x21-\x7e]{1,200}$/;

const MOMENT = /^[0-9]{1,15}$/;
/** The name a message is marked under that woke while a gap is read: an id of the source's own after it, held to this. */
const MARK = /^late:[A-Za-z0-9.:_-]{1,80}$/;
const MARKED = "late:";
/** Whether a name is a mark of what woke while a gap is read (`gapMark`), by the one test of it: the two moments a gap is told by are none. */
export const gapMarked = (name: string): boolean => name.startsWith(MARKED);
/** The name what a place was told of is marked under meanwhile (`gapMarkTold`): the place as the source names it after it, and a value of the source's own, held to this. */
const TOLD = "told:";
const TOLD_VALUE = /^[0-9.,-]{1,200}$/;

/** A moment as this part keeps one, or nothing where what stands there is none. */
const momentOf = (value: string | undefined): number | undefined =>
  value !== undefined && MOMENT.test(value) ? Number(value) : undefined;

/**
 * Whether what a source kept under a name fits what this part keeps there, for the source's
 * own check of what it reads back from a file; nothing where the name is none of this part's.
 * `told` is the source's own test of what a place was told of (`toldBy`), which a mark of that
 * is held to as the name it is of.
 */
export const gapKeptFits = (
  name: string,
  value: string,
  told: (value: string) => boolean = () => true,
): boolean | undefined =>
  name === KEPT_LISTENED || name === KEPT_BEHIND || gapAlone(name)
    ? MOMENT.test(value)
    : gapMarked(name)
      ? MARK.test(name) &&
        (name.startsWith(`${MARKED}${TOLD}`)
          ? TOLD_VALUE.test(value) && told(value)
          : value === "woke")
      : undefined;

/**
 * Whether a name is one of this part's: kept apart from the latest so many names a source
 * keeps (`keep`), since the gap's beginning is written once and must outlast a busy read, and
 * so must the marks of what woke in it (`gapMark`), which this part bounds itself.
 */
export const gapKept = (name: string): boolean =>
  name === KEPT_LISTENED || name === KEPT_BEHIND || gapAlone(name) || gapMarked(name);

/** The places whose own beginning is kept (`behindAs`), each with that moment, the earliest kept first. */
export const gapPlaces = (kept: ReadonlyMap<string, string>): [string, number][] =>
  [...kept].flatMap(([name, value]) => {
    const moment = gapAlone(name) ? momentOf(value) : undefined;
    return moment === undefined ? [] : [[name.slice(KEPT_BEHIND.length + 1), moment]];
  });

/** Whether a read is not through, of everything or of a place alone. */
export const gapReading = (kept: ReadonlyMap<string, string>): boolean =>
  kept.has(KEPT_BEHIND) || [...kept.keys()].some(gapAlone);

/**
 * What tells one stretch of a source's listening from the next while a read is not through: how
 * many gaps a run of the runner found so far, and from where everything is read. While it stays
 * as it is, whatever was written since was heard as it was written.
 */
export const gapsHeard = (kept: ReadonlyMap<string, string>): string =>
  `${READINGS.get(kept)?.gaps ?? 0} ${kept.get(KEPT_BEHIND) ?? ""}`;

/**
 * From where a gap whose read is not through is read, in milliseconds since the epoch: so long
 * before its beginning, and never further back than a read goes. Nothing where no gap is being
 * read. With `place`, from where that place is: from its own beginning, where one is kept that
 * is before the gap's or where no gap of everything is being read.
 */
export const gapSince = (
  kept: ReadonlyMap<string, string>,
  now: number,
  place?: string,
): number | undefined => {
  const begins = [KEPT_BEHIND, ...(place === undefined ? [] : [behindAs(place)])].flatMap(
    (name) => momentOf(kept.get(name)) ?? [],
  );
  return begins.length === 0
    ? undefined
    : Math.max(Math.min(...begins) - GAP_MARGIN_MS, now - GAP_MOST_MS, 0);
};

/**
 * Marks a message as one that woke the agent, by an id of the source's own, for as long as a
 * gap is being read: a pass of the read that meets it again, after the runner was started
 * again or after two thousand names more, raises nothing for it. The latest so many, apart
 * from what else the source keeps, and all let go with the gap. Nothing is marked while no gap
 * is read.
 */
export function gapMark(kept: Map<string, string>, message: string): void {
  const name = `${MARKED}${message}`;
  if (!MARK.test(name) || !gapReading(kept)) {
    return;
  }
  kept.delete(name);
  kept.set(name, "woke");
  latestMarks(kept);
}

/** Lets go of the oldest marks past the most (`GAP_MARKS`). */
function latestMarks(kept: Map<string, string>): void {
  const marks = [...kept.keys()].filter(gapMarked);
  for (const oldest of marks.slice(0, Math.max(0, marks.length - GAP_MARKS))) {
    kept.delete(oldest);
  }
}

/** Whether a message is marked as one that woke while the gap is read (`gapMark`). */
export const gapWoke = (kept: ReadonlyMap<string, string>, message: string): boolean =>
  kept.get(`${MARKED}${message}`) === "woke";

/**
 * Marks, for as long as a gap is being read, what a place was told of beside the messages that
 * woke there: a value of the source's own, the moments between which a wake counted what was
 * said to the agent say. One mark a place, whatever it stands for, so that a wake which counts
 * two hundred messages costs the marks one and not two hundred; among the latest marks, and
 * let go with the gap as they are. Nothing is marked while no gap is read.
 */
export function gapMarkTold(kept: Map<string, string>, place: string, told: string): void {
  const name = `${MARKED}${TOLD}${place}`;
  if (!MARK.test(name) || !TOLD_VALUE.test(told) || !gapReading(kept)) {
    return;
  }
  kept.delete(name);
  kept.set(name, told);
  latestMarks(kept);
}

/** What a place is marked as told of while the gap is read (`gapMarkTold`), or nothing. */
export const gapTold = (kept: ReadonlyMap<string, string>, place: string): string | undefined => {
  const told = kept.get(`${MARKED}${TOLD}${place}`);
  return told !== undefined && TOLD_VALUE.test(told) ? told : undefined;
};

/** One pass of a read of a gap, as a source is asked for it. */
export interface GapPass<Left> {
  /**
   * From where to read, in milliseconds since the epoch, the margin and the most a read goes back
   * applied. Of a place with a beginning of its own (`Gap.alone`) that is `gapSince` of the
   * place; of a read of such places alone this is the earliest of theirs.
   */
  readonly since: number;
  /**
   * The moment the connection stood that the read is for, by the machine's clock: what was
   * written after it is the connection's own to bring, and is read only for the margin.
   */
  readonly stood: number;
  /** What the pass before this one left, where this one goes on from it; nothing at the first. */
  readonly left: Left | undefined;
  /** Whether the gap is let go after this pass, whatever it leaves. */
  readonly last: boolean;
  /**
   * The places of the wakes the console did not take that the read is for, as the source named
   * them (`GapWatch.missed`), where it is for any. `only` where nothing else began the read: no
   * connection found a gap, and every such wake named its place, so a source that holds what it
   * heard there raises it again and reads nothing else. The same through all the passes of a read.
   * Of a source that reads such places alone (`Gap.alone`), those it is read back for otherwise
   * are among them.
   */
  readonly missed?: { readonly places: readonly string[]; readonly only: boolean } | undefined;
}

/** What a pass tells whoever watches the source's listening, of the read it is a pass of. */
export interface GapTold {
  /**
   * The messenger named a wait of so many seconds, longer than a pass holds for: the next pass
   * begins no sooner than that, within `GAP_LIMITED_MOST_MS`, and a pass that cannot begin for
   * it is none of the read's passes. Answers how long from now the next pass begins at the
   * earliest, in milliseconds.
   */
  limited(seconds: number): number;
  /**
   * Whether a moment, in milliseconds since the epoch, lies in a while in which nothing
   * listened, as far as whoever watches knows: between the moment kept before a gap this read
   * is for and the moment the connection stood that found it, `GAP_MARGIN_MS` either side for
   * the messenger's clock. `at` is the message's own moment, by the messenger's clock, and
   * `ahead` how far that clock is ahead of the machine's, where it is known. A message heard
   * whose wake was not taken (`GapWatch.missed`) was written while the source listened, in
   * whatever while its moment lies. A read that only a wake not taken began knows of no such
   * while, and neither does a runner started again in the middle of a read of before it began.
   */
  unheard(at: number, ahead?: number): boolean;
  /**
   * The pass could ask nothing more with what the source has to ask with, which each source
   * says when. Such a pass is none of the read's passes, and what it answers stays held, at
   * the last pass too: nothing is let go for it while a pass could still read something of
   * the gap. The read goes on at once where a connection stood while the pass read, with the
   * connection that stands next where none stands, and otherwise looks again `GAP_AGAIN_MS`
   * on, at no request. It ends where nothing of the gap lies within what a read goes back for
   * any more (`gapWatch`).
   */
  unasked(): void;
  /**
   * What the pass holds of the read, said as it begins to hold it: `GapWatch.left` answers it
   * while the pass is under way, as it answers what a pass left once that is over.
   */
  holds(left: unknown): void;
  /**
   * The pass began the read anew, for another account of the messenger's than it was read as
   * so far: the read's passes are counted from this one, which is not its last.
   */
  anew(): void;
}

/** What a source says of itself, for its listening to be watched. */
export interface Gap<Left> {
  /** The source's name, for the runner's line. */
  readonly name: string;
  /**
   * Set where the source reads a place named to it (`GapWatch.missed`) by itself, with nothing
   * else read for it. Such a place has a beginning of its own, kept under its own name
   * (`behindAs`) until its read is through, and moves the beginning of no gap: whatever counts
   * from that goes by what nothing listened to, whichever places are read back meanwhile. A
   * runner started again reads those places alone too. A read of such places alone costs a few
   * requests: it waits for no read before it but one of the same place, puts off none after it
   * (`GAP_COOL_MS`) but while its own passes are not over, and holds no gathering back
   * (`GapWatch.reads`).
   */
  readonly alone?: true | undefined;
  /** Keeps a name as the source keeps its own, within its bound. */
  keep(name: string, value: string): void;
  /**
   * Reads what was written in a gap and hands it over, in the background of the source's
   * listening: one pass. It answers what it left for the next pass, as the source holds it in
   * memory, or nothing where the read is through. It ends as soon as the signal ends, with
   * nothing more read or raised, and answers what it left then.
   */
  sweep(pass: GapPass<Left>, until: AbortSignal, told: GapTold): Promise<Left | undefined>;
}

/** What watches a source's listening. */
export interface GapWatch<Left = unknown> {
  /**
   * A connection stands, which is when the messenger said a word on it: the moment is kept from
   * now on, and where the one kept before is a gap ago, or a read before this one was not
   * through, what was written since is read. Said again on a connection that stands, it says
   * only that the connection lives, which matters to one that was doubted (`gapWatch`).
   * `caught` where the messenger itself sends again what was written since the connection
   * before, on a connection taken up again: no gap begins then, whatever the moment kept.
   */
  stands(caught?: boolean): void;
  /**
   * The connection ended. `heard` where the source knows that it listened until this moment:
   * the moment is kept then, and which ends say so is each source's own. Any other end leaves
   * the last moment kept, up to a minute old, since nothing says when the source stopped
   * hearing, and the next connection that stands anew reads what was written since, however
   * soon it stands.
   */
  ended(heard: boolean): void;
  /**
   * A wake of something heard on a connection was not taken by the console, so the agent has
   * nothing of it: a gap begins at the moment it was written at, in milliseconds since the
   * epoch, and is read as any is, at once where a connection stands and no read was begun in
   * the last `GAP_COOL_MS`. The read finds the message where it was written and raises it by
   * the rules that stand, with the line that says it comes late. With `place`, the place of the
   * message as the source names it, which the read is handed (`GapPass.missed`): so many of
   * them, and a read that only such wakes began is for those places alone. Said once the
   * source's listening ended, the gap's beginning is kept and nothing begins: the source's
   * next run reads it. A source that reads such places alone (`Gap.alone`) says so of a place
   * for anything written there while it listened that the agent may have nothing of.
   */
  missed(at: number, place?: string): void;
  /**
   * What the read holds: of the pass under way, where that said it (`GapTold.holds`), or from
   * the last one, as the source left it; nothing where no read is taken up again. Whoever
   * reads the same messenger for what can wait sees there which places are owed a wake still,
   * and the wake of something heard meanwhile what the read judged said to the agent in its
   * place, which it counts.
   */
  left(): Left | undefined;
  /**
   * Whether a pass of a read is under way, or one is about to begin once a connection stands:
   * whoever reads the same messenger for what can wait, a gathering say, holds off meanwhile,
   * so that the two do not share one limit on requests. Never for longer than `GAP_HELD_MS`.
   */
  reads(): boolean;
  /** Ends the pass under way, the gap's beginning still kept, and answers once it is over. */
  end(): Promise<void>;
}

/**
 * How a read stands, from one run of a source to its next in one runner: what the last pass
 * left, how many passes it took, when it began and when its last pass ended, and the moment of
 * the connection its gap was found at (`stood`), which it holds through all its passes.
 * `found` is the moment a gap was last found at, by a connection that stood or by a wake that
 * was not taken: the read that begins next is for it. `again` where a gap was found while a
 * read ran, with the beginning of the earliest such (`later`); `broke` where the connection
 * before the next broke; `due` since when a read has been waiting for a connection to stand;
 * `limited` the moment before which the messenger said it answers nothing, so no pass begins.
 * `unheard` between which moments nothing listened, a gap each, by the gaps this read is for:
 * the latest `GAP_UNHEARD` of them; `heard` the moments of the messages heard whose wake was
 * not taken, which no such while holds; `gaps` how many gaps were found so far (`gapsHeard`).
 * `places` the places of the wakes not taken since the last read began, for the read that begins
 * next, each with the moment of the earliest there, and `whole` whether that read reads
 * everything, a gap having been found otherwise than by such a wake; `read` when the last read
 * that was handed a place began, for so long as the next read of that place alone waits for it;
 * `missed` what the read under way was handed of them.
 */
interface Reading {
  left: unknown;
  passes: number;
  began: number | undefined;
  passed: number | undefined;
  stood: number | undefined;
  found: number | undefined;
  again: boolean;
  later: number | undefined;
  broke: boolean;
  due: number | undefined;
  limited: number | undefined;
  unheard: { readonly from: number; readonly to: number }[];
  gaps: number;
  heard: number[];
  places: Map<string, number>;
  read: Map<string, number>;
  whole: boolean;
  missed: { readonly places: readonly string[]; readonly only: boolean } | undefined;
}

/** By what a source keeps, which a runner hands every run of the source as the same map. */
const READINGS = new WeakMap<object, Reading>();

/**
 * Watches a source's listening (ADR-0325): keeps the moment it last knew itself to listen, once
 * a minute while a connection stands, and has what was written in a gap read once a connection
 * stands again.
 *
 * - A gap is `GAP_LEAST_MS` or more between the moment kept and the one a connection stands
 *   at, and whatever stands after a connection that broke. Its beginning is kept (`behind`)
 *   until its read is through, so that a runner started again in the middle reads from the
 *   same moment.
 * - A read is so many passes at the most (`GAP_PASSES`), one at a time, each from
 *   `GAP_MARGIN_MS` before the gap's beginning and never further back than `GAP_MOST_MS`. A
 *   pass that leaves nothing lets the gap go. One that leaves something, which the source
 *   holds in memory, is followed by the next `GAP_AGAIN_MS` after it ended, which goes on from
 *   what was left; after the last, the gap is let go whatever is left, and the source's line
 *   says what. A pass the source's end cut short counts for none: the source's next run goes
 *   on from what it left at once, and a runner started again reads anew. No pass begins while
 *   no connection stands, nor before the moment a messenger named as the end of a limit
 *   (`GapTold.limited`): the read goes on at the connection that stands next, and a pass that
 *   did not begin is none of its passes. Neither is one that could ask nothing more with
 *   what its source has to ask with (`GapTold.unasked`): what it held stays, at the last
 *   pass too.
 * - A read held from a pass before is let go, before a pass begins, once what a pass would
 *   read from (`gapSince`) lies more than `GAP_MARGIN_MS` past the moment the connection stood
 *   that the read is for: nothing of its gap lies within `GAP_MOST_MS` then, and no pass could
 *   read anything, with a token or without. One line says so, and a gap found meanwhile is
 *   read as after any read.
 * - A read is for the connection its gap was found at, through all its passes: what was
 *   written after that connection stood is the connection's own to bring.
 * - One read begins at most every `GAP_COOL_MS`. A gap found while one runs leaves the earlier
 *   beginning kept until that read is through, and is then read from its own, after that
 *   wait, for the connection that found it, whether the read before it came through or failed
 *   in a way of its own.
 * - A wake of something heard that the console did not take begins a gap at the moment of its
 *   message (`missed`), read as any is; or, of a source that reads the place of one alone
 *   (`Gap.alone`), a read of that place from there, which no read before it puts off.
 * - A source that kept no moment, at its first run say, reads nothing and begins to keep one.
 *   A moment still to come, of a clock set back, says nothing of a gap either. A host that
 *   says no moment (`now`) keeps none.
 * - A minute that comes `GAP_LEAST_MS` late or more is a machine that slept, or a runner held
 *   up: nothing says that the connection heard meanwhile, so it is doubted, and the moment is
 *   kept no more on it. It leaves the moment of before the sleep however it ends, and the
 *   connection that stands next finds the gap; where the messenger says a word on it after
 *   all, it lives, and the gap is found then.
 */
export function gapWatch<Left>(
  host: Pick<WakeHost, "now" | "kept" | "wait" | "log">,
  gap: Gap<Left>,
): GapWatch<Left> {
  const clocked = host.now !== undefined;
  const now = (): number => Math.floor(host.now?.() ?? 0);
  const ending = new AbortController();
  const state: Reading = READINGS.get(host.kept) ?? {
    left: undefined,
    passes: 0,
    began: undefined,
    passed: undefined,
    stood: undefined,
    found: undefined,
    again: false,
    later: undefined,
    broke: false,
    due: undefined,
    limited: undefined,
    unheard: [],
    gaps: 0,
    heard: [],
    // The places a runner before this one was to read alone, and a beginning it kept, which is
    // a gap of which nothing more is known.
    places: new Map(gap.alone === true ? gapPlaces(host.kept) : []),
    read: new Map(),
    whole: host.kept.has(KEPT_BEHIND),
    missed: undefined,
  };
  READINGS.set(host.kept, state);
  state.due ??= now();
  /** The connection that stands: what ends its minutes, the last moment kept on it, and whether a minute came late. */
  let standing: { readonly minutes: AbortController; kept: number; doubted: boolean } | undefined;
  let sweeping: Promise<void> | undefined;
  /** When the pass under way began, and what it holds, where it said so (`GapTold.holds`). */
  let passing: number | undefined;
  let holding: unknown;
  /** How many connections stood so far, and whether the pass under way said that it could ask nothing (`GapTold.unasked`). */
  let connections = 0;
  let unasked = false;
  /** Ends the wait of a read whose last pass could ask nothing, where a connection stands meanwhile: the read goes on with it at once. */
  let idle: AbortController | undefined;
  /** Ends the wait of the places that were read by themselves just before, as another is named or a connection stands. */
  let cooling: AbortController | undefined;
  const unmark = (): void => {
    for (const name of [...host.kept.keys()]) {
      if (gapMarked(name)) {
        host.kept.delete(name);
      }
    }
  };
  // Marks with no gap being read stand for nothing, whatever file they were read back from.
  if (!gapReading(host.kept)) {
    unmark();
  }
  const letGo = (): void => {
    for (const name of [KEPT_BEHIND, ...[...host.kept.keys()].filter(gapAlone)]) {
      host.kept.delete(name);
    }
    unmark();
    state.left = undefined;
    state.passes = 0;
    state.passed = undefined;
    state.unheard = [];
    state.heard = [];
  };
  /**
   * A read is over, through or not: where a gap was found while it ran or was held, in places
   * it had read by then, that gap is read anew from its own beginning, which is the one kept
   * from here on; otherwise everything is let go. Answers whether another read begins.
   */
  const over = (): boolean => {
    state.left = undefined;
    if (!state.again) {
      letGo();
      return false;
    }
    const behind = momentOf(host.kept.get(KEPT_BEHIND));
    if (state.later === undefined) {
      // What was found since is a place alone: of everything nothing is to be read.
      host.kept.delete(KEPT_BEHIND);
    } else if (behind !== undefined && behind < state.later) {
      gap.keep(KEPT_BEHIND, String(state.later));
    }
    for (const place of gap.alone === true ? (state.missed?.places ?? []) : []) {
      const later = state.places.get(place);
      if (later === undefined) {
        host.kept.delete(behindAs(place));
      } else {
        gap.keep(behindAs(place), String(later));
      }
    }
    return true;
  };
  /** Whether the read under way, or the one that begins next (`next`), is of places alone, each from its own beginning. */
  const alone = (next = false): boolean =>
    gap.alone === true && (next ? !state.whole : state.missed?.only === true);
  /** From where the read under way reads (`GapPass.since`). */
  const sinceOf = (): number | undefined => {
    if (!alone()) {
      return gapSince(host.kept, now());
    }
    const begins = (state.missed?.places ?? []).flatMap(
      (place) => gapSince(host.kept, now(), place) ?? [],
    );
    return begins.length === 0 ? undefined : Math.min(...begins);
  };
  /** What a line of the runner's says was read: what nothing listened to, but for places alone. */
  const what = (): string =>
    alone()
      ? `what the agent may have missed at ${gap.name}`
      : `what was written at ${gap.name} while nothing listened`;
  /** How long from a moment until so long after another, never longer than that, whatever a clock set back says. */
  const still = (from: number | undefined, ms: number): number =>
    from === undefined ? 0 : Math.min(ms, from + ms - now());
  /** How long until a place named for a read of its own is read again. */
  const cools = (place: string): number => still(state.read.get(place), GAP_COOL_MS);
  const told: GapTold = {
    limited(seconds) {
      const ms = Math.min(
        GAP_LIMITED_MOST_MS,
        Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds * 1000)) : 0,
      );
      state.limited = now() + ms;
      return Math.max(GAP_AGAIN_MS, ms);
    },
    unheard(at, ahead = 0) {
      // A message's moment is the messenger's, and the watch's are the machine's. A clock
      // said to be further from the machine's than any is (`GAP_CLOCKS_MOST_MS`) is none known.
      const then = at - (Math.abs(ahead) <= GAP_CLOCKS_MOST_MS ? ahead : 0);
      return (
        Number.isFinite(then) &&
        !state.heard.includes(Math.floor(at)) &&
        state.unheard.some(
          (span) => then >= span.from - GAP_MARGIN_MS && then <= span.to + GAP_MARGIN_MS,
        )
      );
    },
    unasked() {
      unasked = true;
    },
    holds(left) {
      holding = left;
    },
    anew() {
      state.passes = 1;
    },
  };
  const begin = (): void => {
    sweeping = (async (): Promise<void> => {
      while (!ending.signal.aborted) {
        // A read begins so long after the one before it began, at the earliest, and a pass that
        // follows another so long after that one ended, whichever run of the source it is in;
        // and none before the moment the messenger named as the end of a limit. A read of
        // places alone begins with the first of them that was not read just before.
        const apart = state.left === undefined && alone(true);
        const wait = Math.max(
          state.left !== undefined
            ? still(state.passed, GAP_AGAIN_MS)
            : apart
              ? Math.min(GAP_COOL_MS, ...[...state.places.keys()].map(cools))
              : still(state.began, GAP_COOL_MS),
          state.limited === undefined ? 0 : Math.min(GAP_LIMITED_MOST_MS, state.limited - now()),
        );
        if (apart && wait > 0) {
          cooling = new AbortController();
        }
        const looked = apart ? cooling : idle;
        if (wait > 0) {
          await host.wait(
            wait,
            looked === undefined ? ending.signal : AbortSignal.any([ending.signal, looked.signal]),
          );
          if (ending.signal.aborted) {
            return;
          }
          if (apart) {
            // Looked at anew: what was found meanwhile may be due before what this waited for.
            continue;
          }
        }
        idle = undefined;
        if (standing === undefined) {
          // Nothing stands: no pass begins, and none is counted. The connection that stands
          // next takes the read up from here.
          return;
        }
        state.limited = undefined;
        if (state.left === undefined) {
          state.began = apart ? state.began : now();
          state.passes = 0;
          state.later = undefined;
          // A read is for the connection its gap was found at, the last of them where several
          // were found before it began; one kept by a runner before this one, for the first
          // connection of this one.
          state.stood = state.found ?? state.stood ?? now();
          state.found = undefined;
          // What this read is for: the places of the wakes not taken since the one before it
          // began, and those alone where nothing else found a gap. One read by itself just
          // before waits for the next.
          const places = [...state.places.keys()].filter((place) => !apart || cools(place) <= 0);
          state.missed = places.length === 0 ? undefined : { places, only: !state.whole };
          state.read = new Map([...state.read].filter(([place]) => cools(place) > 0));
          for (const place of places) {
            state.places.delete(place);
            state.read.set(place, now());
          }
          state.again = state.places.size > 0;
          state.whole = false;
        }
        const since = sinceOf();
        if (since === undefined || since >= now()) {
          // No moment stands there, or one still to come, of a clock set back: nothing was
          // written between it and now, and nothing is kept.
          letGo();
          return;
        }
        if (state.left !== undefined && since > (state.stood ?? now()) + GAP_MARGIN_MS) {
          // Held from a pass before, one that could ask nothing say, until nothing of the gap lies
          // within what a read goes back for: what was written after the connection stood
          // that the read is for is that connection's own, so no pass could read anything
          // more. It is through as a pass that came through leaves it, and the line says so.
          host.log(
            `${what()} was not read through: what is left of it lies further back than a read goes`,
          );
          if (over()) {
            continue;
          }
          return;
        }
        state.passes += 1;
        state.passed = undefined;
        const last = state.passes >= GAP_PASSES;
        let left: Left | undefined;
        let failed = false;
        passing = now();
        unasked = false;
        const connection = connections;
        try {
          left = await gap.sweep(
            {
              since,
              stood: state.stood ?? now(),
              left: state.left as Left | undefined,
              last,
              ...(state.missed === undefined ? {} : { missed: state.missed }),
            },
            ending.signal,
            told,
          );
        } catch (error) {
          // Said, and not taken up again: what failed once in a way of its own fails again.
          failed = true;
          host.log(
            `${what()} was not read through (${error instanceof Error ? error.name : "error"})`,
          );
        }
        passing = undefined;
        holding = undefined;
        const through = failed || left === undefined;
        if (ending.signal.aborted && !through) {
          // Cut short by the source's end: its next run goes on from here, and no pass is counted.
          state.left = left;
          state.passes -= 1;
          return;
        }
        if (unasked && !failed) {
          // It could ask nothing more (`GapTold.unasked`): none of the read's passes, and what
          // it held stays, at the last too. The read goes on at once where a connection stood
          // while the pass read, which has the source's calls of now; with the connection
          // that stands next where none does; and otherwise looks again so long on.
          state.left = left ?? state.left;
          state.passes -= 1;
          if (standing === undefined) {
            return;
          }
          if (connections === connection) {
            state.passed = now();
            idle = new AbortController();
          }
          continue;
        }
        // A read begun anew by this pass counts its passes from it (`GapTold.anew`).
        if (through || state.passes >= GAP_PASSES) {
          // A gap found while it ran is read anew, where the read failed in a way of its own
          // too: the gap found since is none of its failing.
          if (over()) {
            continue;
          }
          return;
        }
        state.left = left;
        state.passed = now();
      }
    })().finally(() => {
      sweeping = undefined;
      passing = undefined;
      holding = undefined;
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
      const gapped =
        !caught &&
        was !== undefined &&
        was <= at &&
        // Nothing says how long a connection that broke had heard nothing: read, however soon.
        (at - was >= GAP_LEAST_MS || state.broke);
      state.broke = false;
      state.due = undefined;
      if (gapped) {
        const behind = momentOf(host.kept.get(KEPT_BEHIND));
        gap.keep(KEPT_BEHIND, String(behind !== undefined && behind < was ? behind : was));
        // The read of this gap is for this connection. Where a read is under way, that one
        // holds the moment of its own, and what it has read by now is read again once it is
        // through.
        state.found = at;
        state.whole = true;
        state.gaps += 1;
        // Nothing listened between the two, which a late wake's line says only of what was
        // written then: a connection that stood between two gaps listened.
        state.unheard = [...state.unheard, { from: was, to: at }].slice(-GAP_UNHEARD);
        if (sweeping !== undefined || state.left !== undefined) {
          state.again = true;
          state.later = Math.min(state.later ?? was, was);
        }
      }
      gap.keep(KEPT_LISTENED, String(at));
      const one = { minutes: new AbortController(), kept: at, doubted: false };
      standing = one;
      connections += 1;
      idle?.abort();
      cooling?.abort();
      void (async (): Promise<void> => {
        while (!one.minutes.signal.aborted) {
          await host.wait(LISTENED_EVERY_MS, one.minutes.signal);
          if (one.minutes.signal.aborted) {
            return;
          }
          const minute = now();
          if (minute - one.kept >= LISTENED_EVERY_MS + GAP_LEAST_MS) {
            one.doubted = true;
            return;
          }
          gap.keep(KEPT_LISTENED, String(minute));
          one.kept = minute;
        }
      })();
      if (sweeping === undefined && gapReading(host.kept)) {
        begin();
      }
    },
    ended(heard) {
      if (standing === undefined) {
        return;
      }
      const { doubted, kept } = standing;
      standing.minutes.abort();
      standing = undefined;
      const at = now();
      // A moment later than a minute should be is a machine that slept before the minute came
      // due: nothing says that the connection heard meanwhile, as for a minute that comes late.
      if (heard && !doubted && at - kept < LISTENED_EVERY_MS + GAP_LEAST_MS) {
        gap.keep(KEPT_LISTENED, String(at));
      }
      state.broke ||= !heard;
    },
    missed(at, place) {
      if (!clocked || !Number.isFinite(at)) {
        return;
      }
      // Heard, so written while the source listened: no line says otherwise of it.
      state.heard = [...state.heard, Math.floor(at)].slice(-GAP_HEARD);
      // Never a moment still to come: a messenger's clock ahead of the machine's says one.
      const moment = Math.max(0, Math.min(Math.floor(at), now()));
      // The read that begins next is handed the place, so many of them: a wake that names
      // none, or one more than that, has it read everything.
      const named =
        place !== undefined &&
        MISSED_PLACE.test(place) &&
        (state.places.has(place) || state.places.size < GAP_MISSED);
      if (named) {
        state.places.set(place, Math.min(state.places.get(place) ?? moment, moment));
      } else {
        state.whole = true;
      }
      const own = named && gap.alone === true;
      const name = own ? behindAs(place) : KEPT_BEHIND;
      const behind = momentOf(host.kept.get(name));
      gap.keep(name, String(behind !== undefined && behind < moment ? behind : moment));
      state.found = now();
      if (sweeping !== undefined || state.left !== undefined) {
        state.again = true;
        state.later = own ? state.later : Math.min(state.later ?? moment, moment);
        if (own && state.missed?.only !== true && !state.read.has(place)) {
          // Found while everything is read: it waits as the read after that one does.
          state.read.set(place, state.began ?? now());
        }
        cooling?.abort();
      } else if (standing !== undefined && !ending.signal.aborted) {
        // Once the listening ended nothing begins: the beginning is kept for the next run.
        begin();
      }
    },
    left() {
      return (holding ?? state.left) as Left | undefined;
    },
    reads() {
      if (!clocked) {
        return false;
      }
      const at = now();
      if (passing !== undefined) {
        return !alone() && at - passing < GAP_HELD_MS;
      }
      if (state.due === undefined || at - state.due >= GAP_HELD_MS) {
        return false;
      }
      // No connection stood yet: a read begins once one does, where the moment kept is a gap ago.
      const was = momentOf(host.kept.get(KEPT_LISTENED));
      return host.kept.has(KEPT_BEHIND) || (was !== undefined && at - was >= GAP_LEAST_MS);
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
 * The one wake a place (ADR-0325): of what a read of a gap read, the places where something was
 * said to the agent, each with one message alone, which is the one that wakes. It is the latest
 * that would have woken the agent at once; where every one of them would only have waited
 * (ADR-0214), the latest of those, so that what was said to others in a place never stands
 * before what was said to the agent there. The earlier ones reach the agent as what was said
 * there before it, by the rule a source has for that, and the later by what brings a place's
 * messages otherwise. What was written before the account's own last message there counts for
 * nothing: the account was there since. Moments are the messenger's own, told apart by
 * `before`. What the agent has by the time it is told here (`has`), woken by it or told of it
 * in a count, is passed over, its place and how late the latest of it is alone kept: the few
 * messages held are of those it has not, however many later ones a wake of an event brought it.
 * What would only have waited and stands before that is owed nothing: that wake was the one wake
 * there, and it reached past it.
 *
 * Who wrote decides besides which of them wakes (ADR-0354), so a read holds every message said
 * to the agent in a place, as many as it reads of one (`GAP_SAID`), for each to be taken by
 * its writer (`by`) before anything of it is let go of (`owed`): whoever wrote last there, and
 * however much, puts nobody else's message out of its hands. The latest few and the latest of
 * each writer are held whole, one of which wakes; of the others who wrote, where and when, as
 * the source says it without the words (`bare`). Past so many the oldest goes that is not the
 * latest of its writer, and the place says that there was more (`more`).
 */
export function saidLatest<Said>(
  before: (one: string, other: string) => boolean,
  has: (one: Said) => boolean = () => false,
  by: (one: Said) => string | undefined = () => undefined,
  bare: (one: Said) => Said = (one) => one,
): {
  /** A message said to the agent in a place, at a moment, and whether its wake would have waited. */
  said(place: string, moment: string, one: Said, waits?: boolean): void;
  /** The moment of a message said to the agent there so as to wake it that nobody holds any more: it is counted (`woke`) and never the one that wakes. */
  counts(place: string, moment: string): void;
  /** A message the account wrote there itself. */
  own(place: string, moment: string): void;
  /** More was written in a place than the source read of it. */
  longer(place: string): void;
  /** Whether more may have been said to the agent in a place than is held of it: more was written there than was read, or said than is held. */
  more(place: string): boolean;
  /**
   * The message that wakes in a place, or nothing where none does. With `owed`, which says of a
   * message whether a wake is owed it still, the latest that is of those held: one that woke
   * already, by an event that came after all say, leaves the wake to the latest before it that
   * did not, and nothing where none is owed one. What would only have waited is answered where
   * nothing else was said there, and is owed.
   */
  of(place: string, owed?: (one: Said) => boolean): Said | undefined;
  /**
   * Every message held of a place that was said to the agent so as to wake it and is owed a
   * wake still, the oldest first, and none of before the account's own last message there:
   * what whoever raises takes one by one by who wrote it, as an event of each would have been.
   * Past the latest few, one that is not the latest of its writer is without its words.
   */
  owed(place: string, owed: (one: Said) => boolean): Said[];
  /**
   * The moments of all that was said to the agent in a place so as to wake it, each once in the
   * order it was told, the latest `GAP_SAID`, and none of before the account's own last
   * message there: what the place's one wake counts as said to the agent beside its own
   * message, where its own read does not reach as far as the read of the gap did.
   */
  woke(place: string): string[];
  /** The places something was said in, in the order something was first said in them. */
  places(): string[];
} {
  type Latest = { readonly moment: string; readonly one: Said } | undefined;
  interface Held {
    readonly moment: string;
    /** Whose the message is: nobody's, of what nothing says who wrote, is one writer's too. */
    readonly writer: string;
    one: Said;
  }
  const said = new Map<string, { woke: Latest; waited: Latest }>();
  const mine = new Map<string, string>();
  /** The latest message of a place the agent had by the time it was told here. */
  const had = new Map<string, string>();
  const all = new Map<string, Set<string>>();
  /** What is held of each place, the oldest first, and the moment of the latest of each writer there. */
  const ones = new Map<string, { readonly held: Held[]; readonly latest: Map<string, string> }>();
  /** The places of which there was more than is held. */
  const past = new Set<string>();
  /** Holds a message of a place, in whichever order they are told, and lets go of the words and the messages past what is held. */
  const holds = (place: string, moment: string, one: Said): void => {
    const { held, latest } = ones.get(place) ?? { held: [], latest: new Map<string, string>() };
    ones.set(place, { held, latest });
    const writer = by(one) ?? "";
    // From the end: a source tells a page of messages the oldest first.
    const at = held.findLastIndex((each) => !before(moment, each.moment)) + 1;
    const was = held[at - 1];
    if (was?.moment === moment) {
      held[at - 1] = { moment, writer, one };
    } else {
      held.splice(at, 0, { moment, writer, one });
    }
    const wrote = latest.get(writer);
    const later = wrote === undefined || !before(moment, wrote);
    if (later) {
      latest.set(writer, moment);
    }
    const isLatest = (each: Held): boolean => latest.get(each.writer) === each.moment;
    // The words are held of the latest few and of each writer's latest: what this one put past
    // both is itself, the one before it of its writer, or the one that was the last of the few.
    const few = held.length - GAP_OWED;
    for (const index of [
      held.findIndex((each) => each.moment === moment),
      later && wrote !== undefined ? held.findIndex((each) => each.moment === wrote) : -1,
      few - 1,
    ]) {
      const each = held[index];
      if (each !== undefined && index < few && !isLatest(each)) {
        each.one = bare(each.one);
      }
    }
    if (held.length > GAP_SAID) {
      held.splice(
        Math.max(
          0,
          held.findIndex((each) => !isLatest(each)),
        ),
        1,
      );
      past.add(place);
    }
  };
  /** The messages held of a place, the oldest first, and none of before the account's own last message there. */
  const heldOf = (place: string): Said[] => {
    const wrote = mine.get(place);
    return (ones.get(place)?.held ?? []).flatMap(({ moment, one }) =>
      wrote === undefined || !before(moment, wrote) ? [one] : [],
    );
  };
  const counts = (place: string, moment: string): void => {
    const moments = all.get(place) ?? new Set<string>();
    moments.add(moment);
    if (moments.size > GAP_SAID) {
      const [first] = moments;
      if (first !== undefined) {
        moments.delete(first);
      }
    }
    all.set(place, moments);
  };
  /** Notes a moment of a place where it is later than the one noted. */
  const notes = (latest: Map<string, string>, place: string, moment: string): void => {
    const was = latest.get(place);
    if (was === undefined || before(was, moment)) {
      latest.set(place, moment);
    }
  };
  return {
    counts,
    said(place, moment, one, waits = false) {
      const was = said.get(place) ?? { woke: undefined, waited: undefined };
      said.set(place, was);
      if (!waits && has(one)) {
        notes(had, place, moment);
        return;
      }
      if (!waits) {
        holds(place, moment, one);
        counts(place, moment);
      }
      const slot = waits ? "waited" : "woke";
      const latest = was[slot];
      if (latest === undefined || !before(moment, latest.moment)) {
        was[slot] = { moment, one };
      }
    },
    own(place, moment) {
      notes(mine, place, moment);
    },
    longer(place) {
      past.add(place);
    },
    more: (place) => past.has(place),
    of(place, owed) {
      const wrote = mine.get(place);
      const since = (latest: Latest, moment = wrote): Latest =>
        latest !== undefined && moment !== undefined && before(latest.moment, moment)
          ? undefined
          : latest;
      const was = said.get(place);
      const waited = since(since(was?.waited), had.get(place))?.one;
      if (owed === undefined) {
        return since(was?.woke)?.one ?? waited;
      }
      if (since(was?.woke) === undefined) {
        return waited !== undefined && owed(waited) ? waited : undefined;
      }
      return heldOf(place).findLast(owed);
    },
    owed(place, owed) {
      return heldOf(place).filter(owed);
    },
    woke(place) {
      const wrote = mine.get(place);
      return [...(all.get(place) ?? [])].filter(
        (moment) => wrote === undefined || !before(moment, wrote),
      );
    },
    places() {
      return [...said.keys()];
    },
  };
}

/**
 * Raises a wake of a read of a gap in its turn among the wakes, and answers whether it was
 * raised, once it was or will not be, so that a pass hands its wakes over one at a time and
 * knows which the console took. It waits behind what was heard before it and counts for
 * nothing among what waits (`MAX_WAITING`): a read never costs the wake of an event its read,
 * nor one of its own. `raise` answers whether the agent has the message. With `shown`, asked
 * at its turn, whoever wrote sees that the agent has the message for as long as it is raised
 * (`WakeHost.heard`, ADR-0170). Where the source ends, or the pass does, before its turn,
 * nothing is raised.
 */
export async function raisedInTurn(
  host: Pick<WakeHost, "heard" | "log">,
  queue: Pick<WakeQueue, "after">,
  until: AbortSignal,
  raise: (reading: AbortSignal) => Promise<boolean>,
  shown: () => boolean,
): Promise<boolean> {
  const raised = new Promise<boolean>((resolve) => {
    queue.after(async (reading) => {
      const over = until.aborted || reading.aborted || !shown() ? undefined : host.heard?.();
      let taken = false;
      try {
        if (!until.aborted && !reading.aborted) {
          taken = await raise(reading);
        }
      } catch (error) {
        // The queue is the one order of every wake: nothing a read raises ends it.
        host.log(
          `a wake of what was written while nothing listened was not raised (${error instanceof Error ? error.name : "error"})`,
        );
      } finally {
        over?.();
        resolve(taken);
      }
    });
  });
  const answered = await unlessEnded(until, raised);
  return answered === true;
}

/**
 * Why a read of a pass came to nothing, in a short name of the source's, and where the
 * messenger limits requests (`ratelimited`), for how many seconds it says to wait, where it says.
 */
export interface GapUnread {
  readonly ok: false;
  readonly why: string;
  readonly after?: number | undefined;
}

/** How a pass keeps its reads apart, and within a messenger's limit on requests (`gapPaced`). */
export interface GapPace<Unread extends GapUnread> {
  /** How long apart two reads are, in milliseconds. */
  readonly apart: number;
  /** How many times one read is held for a limit, and for how many seconds a pass is held in all. */
  readonly holds: number;
  readonly held: number;
  /** After how many reads in a row that went unanswered the pass asks no more, and whether a read went so, by its why. */
  readonly unanswered: number;
  silent(why: string): boolean;
  /** What a read is answered that the pass does not ask any more, by why. */
  unasked(why: string): Unread;
  /** Told where the messenger names a wait longer than a pass holds for at a time, in seconds: the pass asks no more, and whoever paces the passes puts the next one off (`GapTold.limited`). */
  limited?(seconds: number): void;
}

/** The longest one hold for a limit, and the hold where the messenger names a limit and no time, in seconds. */
export const GAP_HOLD_MOST_S = 60;
const GAP_HOLD_UNSAID_S = 30;

/**
 * The reads of one pass, one after another (ADR-0325), each waited for as long as all a wake
 * reads is, and kept to the messenger's limit on requests: so long apart, and where the
 * messenger says to wait, held for as long as it says and asked again. A read is held so many
 * times, a pass for so long in all, and never for longer at a time than the longest hold: past
 * any of them nothing more is asked in this pass, and every read after that is answered as
 * limited, at no request. So it is, as not answered, once so many reads in a row went
 * unanswered: a messenger that is not there is not asked two hundred times over.
 */
export function gapPaced<Unread extends GapUnread>(
  host: Pick<WakeHost, "wait">,
  until: AbortSignal,
  pace: GapPace<Unread>,
): <Answer extends { readonly ok: true }>(
  read: (until: AbortSignal) => Promise<Answer | Unread>,
) => Promise<Answer | Unread> {
  let begun = false;
  let held = 0;
  let unanswered = 0;
  let over: string | undefined;
  return async (read) => {
    for (let holds = 0; ; holds += 1) {
      if (over !== undefined) {
        return pace.unasked(over);
      }
      if (begun) {
        await host.wait(pace.apart, until);
      }
      begun = true;
      if (until.aborted) {
        return pace.unasked(endedBy(until));
      }
      const answer = await within(host, until, read);
      if (answer.ok || answer.why !== "ratelimited") {
        unanswered = !answer.ok && pace.silent(answer.why) ? unanswered + 1 : 0;
        if (unanswered >= pace.unanswered) {
          over = "no_answer";
        }
        return answer;
      }
      const after = answer.after ?? GAP_HOLD_UNSAID_S;
      if (after > GAP_HOLD_MOST_S || holds >= pace.holds || held + after > pace.held) {
        over = "ratelimited";
        if (after > GAP_HOLD_MOST_S) {
          pace.limited?.(after);
        }
        return answer;
      }
      held += after;
      await host.wait(after * 1000, until);
    }
  };
}

/**
 * So many of several kinds together, each kind in its order: of each its share at the most,
 * and then what the shares left unused, to the first kinds first. Never more than `most` in
 * all, whatever the shares sum to: a share past what is left is what is left.
 */
export function sharedOut<One>(
  kinds: readonly (readonly One[])[],
  shares: readonly number[],
  most: number,
): One[][] {
  let room = Math.max(0, most);
  const taken = kinds.map((kind, at) => {
    const share = Math.min(kind.length, Math.max(0, shares[at] ?? 0), room);
    room -= share;
    return share;
  });
  return kinds.map((kind, at) => {
    const share = taken[at] ?? 0;
    const more = Math.min(room, kind.length - share);
    room -= more;
    return kind.slice(0, share + more);
  });
}

/**
 * What the heading of what was said before a message ends with while a gap is read (ADR-0325),
 * after it says that those messages are information: what the words on a line mean, once, where
 * `marked` of the messages carried were said to the agent too, and how many of the messages the
 * wake does not carry were (`rest`). Nothing where none was. Of a message the wake carries it
 * says that no wake of its own brings it, which holds once the wake is taken: it is kept as one
 * that woke. Of the rest it says what is known, that they were said to the agent, and nothing
 * of a wake to come: whether one brings such a message still is the source's, which may keep
 * what a wake counted as told (`gapMarkTold`) and raise nothing for it again.
 */
export const saidTooOf = (marked: number, rest: number): string =>
  `${marked === 0 ? "" : ', unless its line says "said to you too": such a message was said to you as the one that woke you was, and no wake of its own brings it'}${
    rest === 0
      ? ""
      : `. Of the rest, ${rest} ${rest === 1 ? "was" : "were"} said to you ${marked === 0 ? "as the one that woke you was" : "too"}`
  }`;

/**
 * What that heading says where the wake carries none of the messages said before (ADR-0325):
 * how many of them were said to the agent, before the command that reads them. Nothing where
 * none was.
 */
export const saidTooUnfit = (said: number): string =>
  said === 0
    ? ""
    : `, and ${said} of those messages ${said === 1 ? "was" : "were"} said to you as the one that woke you was`;

/**
 * The line a wake carries in place of that heading where it carries nothing of what was said
 * before, a wake having brought the agent all of it as information, and `said` of those
 * messages were said to the agent with nothing woken for them (ADR-0325): before the command
 * that reads them. Discord's wake alone says it so: at Slack such a count stands in a line
 * beside a heading of what the wake carries too, where "before it" would say something else,
 * so the two are not one sentence.
 */
export const saidTooAlone = (said: number): string =>
  `Of what was said there before it, ${said} ${said === 1 ? "message was" : "messages were"} said to you as the one that woke you was`;

/** The moment an answer says it was sent at, as HTTP writes one (`Date`): read as that and as nothing else. */
const HTTP_DATE =
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/;

/**
 * How far a messenger's clock is ahead of the machine's, in milliseconds, by the moment an
 * answer of its says it was sent at (`Date`) and the machine's moment as the answer arrived:
 * negative where the machine's is ahead. To the second, rounded toward the messenger's being
 * ahead, since an answer names a second that has begun. Nothing where the answer names no
 * moment that reads, or one further from the machine's than `GAP_CLOCKS_MOST_MS`.
 */
export function clockAheadOf(
  headers: { get(name: string): string | null } | undefined,
  now: number,
): number | undefined {
  const said = headers?.get("date") ?? "";
  const at = HTTP_DATE.test(said) ? Date.parse(said) : Number.NaN;
  if (!Number.isFinite(at) || !Number.isFinite(now)) {
    return undefined;
  }
  const ahead = Math.ceil((at - now) / 1000) * 1000;
  return Math.abs(ahead) > GAP_CLOCKS_MOST_MS ? undefined : ahead + 0;
}

/**
 * Whether an answer names a moment (`Date`) further from the machine's than
 * `GAP_CLOCKS_MOST_MS`, by the same second as `clockAheadOf` reads it: a difference no read
 * corrects for, which a source says in a line of the runner's, since what was written in a gap
 * may then lie outside what its read asks for. Never where the answer names no moment that reads.
 */
export function clocksApart(
  headers: { get(name: string): string | null } | undefined,
  now: number,
): boolean {
  const said = headers?.get("date") ?? "";
  const at = HTTP_DATE.test(said) ? Date.parse(said) : Number.NaN;
  return (
    Number.isFinite(at) &&
    Number.isFinite(now) &&
    Math.abs(Math.ceil((at - now) / 1000) * 1000) > GAP_CLOCKS_MOST_MS
  );
}

/**
 * Between which moments of the messenger's a pass reads (ADR-0325), in milliseconds since the
 * epoch, where the messenger's clock is so far ahead of the machine's (`clockAheadOf`). The
 * moments a pass is given are the machine's, and a message's is the messenger's: the read
 * begins earlier by what the messenger's clock is behind, and ends `GAP_MARGIN_MS` past the
 * moment the connection stood, later by what the messenger's clock is ahead. The difference
 * only ever widens the read. Where none was read, nothing says how the clocks stand: no upper
 * moment is put on the read, and what woke already is told apart by what the source keeps.
 */
export const gapSpan = (
  pass: Pick<GapPass<unknown>, "since" | "stood">,
  ahead: number | undefined,
): { readonly from: number; readonly upTo: number | undefined } => ({
  from: Math.max(0, pass.since + Math.min(ahead ?? 0, 0)),
  upTo: ahead === undefined ? undefined : pass.stood + Math.max(ahead, 0) + GAP_MARGIN_MS,
});

/**
 * The line a wake carries after its first where its message reaches the agent late (ADR-0325):
 * how long ago the message was written, and why it comes late where that is known. `seconds`
 * is how long ago. `at` is the messenger as a line names it, given where the message was
 * written in a while in which nothing listened there (`GapTold.unheard`); without it the line
 * says that the message comes late and no more, since nothing says why: a gathering found it,
 * or the console did not take its first wake, and the source may have listened all the while.
 * It claims no more than is known: the moment a source kept is up to a minute older than the
 * end of its listening, so the message may have been written just before that end.
 */
export const lateLine = (seconds: number, at?: string): string =>
  `Written ${stretchOf(Math.max(0, seconds))} ago: it reaches you late${at === undefined ? "" : `, after a while in which nothing listened at ${at} for you`}`;
