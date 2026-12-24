import type { ClientWrite } from "./client.js";
import { documentView, type PageView } from "./page-view.js";

// What the pages show and keep current (ADR-0304). A piece of what a page shows, who is signed
// in with what waits for them, a list of the workspace, a page's own list, is kept by one keeper
// under one rule, in place of a rule of its own written beside each: it is read again after
// every write its window made, when it is told that it changed, at a pace, when the window comes
// back into view, and with a beat while it is in view. A piece that says by which names it is
// told of (ADR-0316) is not asked for with the beat while the window hears them: only now and
// then, in case one was lost, and with every beat again where the stream of names is away. One
// read of it is under way at a time, so that no answer arrives after a newer one, and one wanted
// meanwhile begins a moment after it ended, never back to back; a read asked for before a write
// was answered is given up for one asked after it, a bounded many in a row; and a read that
// failed is tried again, the first read of a piece as any later one, after a pause that grows and
// that a stream's say does not cut short, but for one the console refused for good, which is
// asked for seldom. A window out of view reads nothing but what it is asked for. Pure: it is
// given the way to wait and the page's view, so that the hook around it is a few lines and a
// test needs no page.

// The three paces of what a window in view reads, here and nowhere else. Each was measured with
// thirty windows on a busy board (ADR-0316).

/**
 * How soon after a read of it the next begins for what others changed. The first word is read
 * at once; on a board where something happens every second, a list read every three seconds is
 * read by a person as current, and costs a third of one read at each word.
 */
export const KEPT_PACE_MS = 3_000;
/**
 * The keeper's beat: how often what nobody tells the window of is read, and everything it shows
 * while it hears nothing, the stream of names away or held back by a proxy. Half a minute is as
 * long as a count beside a tab may be wrong before a person takes it for right.
 */
export const KEPT_AGAIN_MS = 30_000;
/**
 * How many beats pass between two reads of what is told: five minutes, in case a name was lost
 * on its way. What the pages show does not hang on it, so it is as seldom as costs nothing.
 */
export const KEPT_SELDOM_BEATS = 10;

/** How long after a write or a first word what it may have changed is read again: what comes together is read after once. */
export const KEPT_SETTLE_MS = 150;
/** How long a window that comes back into view waits for the stream of names to say what changed, before it reads what it shows as it does without one. */
export const KEPT_GREETED_MS = 2_000;
/** How old a read under way is given up as when the window comes back into view: a machine that slept, or a page put to sleep, answers no such read any more. */
export const KEPT_STALE_READ_MS = 10_000;
/** How long after a read that failed the next is tried, doubling from the first to the beat. */
export const KEPT_RETRY_MS = 2_000;
/** How many beats a read may be under way before it is given up as failed, so that one that never ends holds nothing up. */
export const KEPT_GIVEN_UP_BEATS = 2;
/** How many reads in a row a write of the window may overtake: the next one ends, so that a run of writes holds no read off for good. */
export const KEPT_OVERTAKEN_AT_MOST = 2;

export interface KeptOptions<T> {
  /**
   * Reads it; the signal ends a read nobody waits for any more. A failure that carries the
   * `status` 401, 403 or 404, as the client's `ApiError` does, is the console's refusal for
   * good: nobody is signed in, it is not the asker's to see, or it is not there. `said` are
   * those of `on` it was told of since the last read that was taken, all of them where anything
   * may have changed: for a piece that reads another part of itself after each.
   */
  readonly read: (signal: AbortSignal, said: ReadonlySet<string>) => Promise<T>;
  /** Takes an answer: never one older than what it took before, never one of before a write. */
  readonly take: (answer: T) => void;
  /** Told of every read that failed, the keeper trying again behind it: for a page to say so, and to show no more what the console refused it (`refusedForGood`). */
  readonly failed?: ((failure: unknown) => void) | undefined;
  /**
   * How often the beat reads it again: `often`, with every beat, where left out; `told`, for
   * what `on` names, every few minutes while the window hears those names and with every beat
   * while it does not; `seldom`, every few minutes, for what changes seldom and is not small,
   * and with every beat while nothing tells of it and a page said that it shows it (`shown`),
   * which `useRead` never says; `asked`, never, for what something else says when to read. A window that comes back into view reads what is read
   * often, what was named meanwhile, and what is read seldom and named by nothing where a beat
   * has passed since its last read.
   */
  readonly again?: "often" | "told" | "seldom" | "asked" | undefined;
  /**
   * The names that say it changed, of those the console tells a window (`CHANGE_NAMES`,
   * ADR-0316): `me`, `projects`, `project:web`. One that ends in its colon is any of its kind:
   * `project:` for a list across the projects.
   */
  readonly on?: readonly string[] | undefined;
  /**
   * Names that say it changed too, but only a little, or often: heard while a page shows it
   * (`shown`) alone, and read after no sooner than a beat after its last read. What stands across
   * the projects names `project:` here, a list of the agent accounts `agent:`.
   */
  readonly shownOn?: readonly string[] | undefined;
  /** Whether a write may have changed it: every write, where left out. */
  readonly after?: ((write: ClientWrite) => boolean) | undefined;
}

export interface Kept {
  /**
   * Reads it now, in view or not, and answers once an answer asked for after this call was
   * taken; refused with the failure where that read failed. It is kept from this call on, first
   * answer or none: a read that failed is tried again by the keeper, so that whoever asked says
   * that it failed and need not ask again, since what is taken later mends what the page shows.
   */
  again(): Promise<void>;
  /**
   * Told that it changed, by something else than a name: read again in view, at once or as soon
   * after its last read as `KEPT_PACE_MS` says; a read under way is taken and followed by another, and
   * one that failed is tried when its pause is over, no sooner.
   */
  changed(): void;
  /** A page shows it: until what is answered is called, it is read with every beat where nothing tells of it and hears `shownOn`, and it is read now, unless it is being read or was told of all along. */
  shown(): () => void;
  /** Lets it be: the read under way is given up, and nothing reads it until it is asked for again. */
  rest(): void;
  /** Ends it for good. */
  stop(): void;
}

export interface Keeper {
  /** Keeps something: nothing is read until it is asked for (`again`), and it is kept current from then on. */
  keep<T>(options: KeptOptions<T>): Kept;
  /** Told of a write the window made, once the console answered it or could not be reached. */
  wrote(write: ClientWrite): void;
  /** Told which names changed (ADR-0316), or, with `all`, that anything may have: what is kept under one of them is read again, at a pace. */
  told(names: readonly string[], all?: boolean): void;
  /** Whether the window hears the names of what changes, and which of them it is never told. */
  live(hears: boolean, untold?: readonly string[]): void;
  /** The moment it is, in milliseconds, by the clock the keeper goes by. */
  now(): number;
  /**
   * Lets everything be, the pages' own pieces among it: whoever the pages were shown to is
   * signed in no more. Nothing is read until it is asked for again.
   */
  rest(): void;
}

export interface KeeperOptions {
  /** Whether the page is out of view, and a word when it comes back: the document's, where left out. */
  readonly view?: PageView | undefined;
  /** Runs something later and answers the way to call it off; `setTimeout`, where left out. */
  readonly later?: ((run: () => void, ms: number) => () => void) | undefined;
  /** The moment it is, in milliseconds; the clock's, where left out. */
  readonly now?: (() => number) | undefined;
}

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (failure: unknown) => void;
}

interface Reading {
  readonly controller: AbortController;
  /** What it was told of before this read began: told anew to the next where this one is not taken. */
  readonly said: ReadonlySet<string>;
  /** How many beats it has been under way. */
  beats: number;
}

interface Entry {
  readonly options: KeptOptions<unknown>;
  /** Whether it was asked for and not let be since: what the beat, a write and a return keep current, answered yet or not. */
  kept: boolean;
  reading: Reading | undefined;
  /** How soon after the read under way began it is read once more, in milliseconds, where that is wanted: 0 for a write or whoever asked, and a pace for a name. */
  wanted: number | undefined;
  /** Whether a read is owed: after a write, a failure, or something asked out of view. */
  owed: boolean;
  /** Whether it is read when what came together has settled. */
  settling: boolean;
  /** The names it was told of since its last read began. */
  said: ReadonlySet<string>;
  /** Who waits for the read under way, and who for the one after it. */
  waiting: Waiter[];
  next: Waiter[];
  /** The way to call off the try that waits after a failure. */
  retry: (() => void) | undefined;
  /** The read that waits for a pace: when it begins, and the way to call it off. */
  paced: { readonly at: number; readonly off: () => void } | undefined;
  failures: number;
  /** Whether the console refused its last read for good: not the asker's to see, or not there. */
  refused: boolean;
  /** How many reads in a row were given up for a write that overtook them. */
  overtaken: number;
  /** How many beats passed since a read of it began. */
  beats: number;
  /** When its last read began. */
  readAt: number;
  /** How many pages show it. */
  shown: number;
  stopped: boolean;
}

const NONE: ReadonlySet<string> = new Set();
const both = (some: Iterable<string>, more: Iterable<string>): ReadonlySet<string> =>
  new Set([...some, ...more]);

/** Whether anything names what it is made of, at this moment: `shownOn` alone counts for nothing where no page shows it. */
const listens = (entry: Entry): boolean =>
  entry.options.on !== undefined || (entry.options.shownOn !== undefined && entry.shown > 0);

/** Whether two names are of one thing, where one that ends in its colon is any of its kind. */
const sameName = (one: string, other: string): boolean =>
  one === other ||
  (one.endsWith(":") && other.startsWith(one)) ||
  (other.endsWith(":") && one.startsWith(other));

/** Whether a read failed for good: the console said that nobody is signed in, that it is not the asker's to see, or that it is not there. */
export const refusedForGood = (failure: unknown): boolean => {
  if (typeof failure !== "object" || failure === null || !("status" in failure)) {
    return false;
  }
  return failure.status === 401 || failure.status === 403 || failure.status === 404;
};

/** Whether a read or a write was refused because nobody is signed in: whatever asks again on its own stops, since the page says so in one place (`sessionEnded`) and is opened anew once somebody is. */
export const signedOut = (failure: unknown): boolean =>
  refusedForGood(failure) && (failure as { readonly status: number }).status === 401;

const soon = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

const keepers = new WeakMap<object, Keeper>();
/** The one keeper of everything the pages of a client show, a plugin's frames among it: made when it is first asked for. */
export function keeperOf(client: object): Keeper {
  let keeper = keepers.get(client);
  if (keeper === undefined) {
    keeper = createKeeper();
    keepers.set(client, keeper);
  }
  return keeper;
}

/** A keeper of what some pages show. */
export function createKeeper(options: KeeperOptions = {}): Keeper {
  const view = options.view ?? documentView;
  const later = options.later ?? soon;
  const now = options.now ?? Date.now;
  const entries = new Set<Entry>();
  let beat: (() => void) | undefined;
  let settle: (() => void) | undefined;
  let unwatch: (() => void) | undefined;
  /** The names the window is not told while it hears the others; none at all while it hears nothing. */
  let untold: readonly string[] | undefined;
  /** Whether the stream of names is there, or was let go of because nobody looked: a window that comes back waits for its word. */
  let expected = false;
  /** The way to call off that wait. */
  let greeted: (() => void) | undefined;

  /** Whether the window would be told if it changed. */
  const isTold = (entry: Entry): boolean => {
    const names = [...(entry.options.on ?? []), ...(entry.options.shownOn ?? [])];
    return (
      listens(entry) &&
      untold !== undefined &&
      !names.some((name) => untold?.some((one) => sameName(name, one)) === true)
    );
  };

  const often = (entry: Entry): "often" | "seldom" | "asked" => {
    const again = entry.options.again ?? "often";
    if (entry.refused) {
      // What the console refused for good is asked for as what changes seldom is, shown or
      // not: it may be the asker's again, and half a minute later it is not.
      return again === "asked" ? "asked" : "seldom";
    }
    if (again === "often") {
      return "often";
    }
    if (isTold(entry)) {
      return again === "asked" ? "asked" : "seldom";
    }
    return again === "told" || entry.shown > 0 ? "often" : again;
  };

  /** Begins a read, unless one is under way, which is then followed by another. */
  const start = (entry: Entry, asked: boolean): void => {
    if (entry.stopped) {
      return;
    }
    if (entry.reading !== undefined) {
      entry.wanted = 0;
      return;
    }
    if (!asked && view.hidden()) {
      // Read when the window comes back into view.
      entry.owed = true;
      return;
    }
    entry.retry?.();
    entry.retry = undefined;
    entry.paced?.off();
    entry.paced = undefined;
    entry.owed = false;
    entry.settling = false;
    entry.beats = 0;
    entry.readAt = now();
    const reading: Reading = { controller: new AbortController(), said: entry.said, beats: 0 };
    entry.reading = reading;
    entry.said = NONE;
    entry.waiting = entry.next;
    entry.next = [];
    let answer: Promise<unknown>;
    try {
      answer = entry.options.read(reading.controller.signal, reading.said);
    } catch (failure) {
      answer = Promise.reject(failure);
    }
    answer.then(
      (read) => ended(entry, reading, { read }),
      (failure: unknown) => ended(entry, reading, { failure }),
    );
  };

  const ended = (
    entry: Entry,
    reading: Reading,
    outcome: { readonly read: unknown } | { readonly failure: unknown },
  ): void => {
    if (entry.reading !== reading) {
      // Let be, given up or ended meanwhile: nobody waits for it.
      return;
    }
    entry.reading = undefined;
    entry.overtaken = 0;
    const waiters = entry.waiting;
    entry.waiting = [];
    if ("failure" in outcome) {
      entry.said = both(reading.said, entry.said);
      try {
        entry.options.failed?.(outcome.failure);
      } catch {
        // A page of another's making: the keeper goes on.
      }
      for (const waiter of waiters) {
        waiter.reject(outcome.failure);
      }
      const wanted = entry.wanted;
      entry.wanted = undefined;
      entry.refused = refusedForGood(outcome.failure);
      if (entry.refused) {
        // The console answered, and would answer the same a moment later: no try again. It is
        // read when something may have changed it, a write, a say of its stream, and at the
        // pace of what changes seldom.
        entry.failures = 0;
        follows(entry, wanted);
      } else {
        // What is shown stays, and is not left so for good: tried again, a little later each
        // time, a first read as any other. A read wanted meanwhile waits as long: a console
        // that fails is not asked back to back, however much a stream says.
        const wait = Math.min(KEPT_RETRY_MS * 2 ** entry.failures, KEPT_AGAIN_MS);
        entry.failures += 1;
        entry.owed = true;
        entry.retry = later(() => {
          entry.retry = undefined;
          start(entry, entry.next.length > 0);
        }, wait);
      }
      follow();
      return;
    }
    entry.failures = 0;
    entry.refused = false;
    // What takes it may be a page of another's making. Where it throws, the console answered
    // all the same: whoever asked is refused with what was thrown, and the keeper goes on.
    let thrown: { readonly failure: unknown } | undefined;
    try {
      entry.options.take(outcome.read);
    } catch (failure) {
      thrown = { failure };
    }
    for (const waiter of waiters) {
      if (thrown === undefined) {
        waiter.resolve();
      } else {
        waiter.reject(thrown.failure);
      }
    }
    const wanted = entry.wanted;
    entry.wanted = undefined;
    follows(entry, wanted);
    follow();
  };

  /** Reads it once more where that was wanted while it was read: a moment later and not back to back, with whatever else comes by then. */
  const follows = (entry: Entry, wanted: Entry["wanted"]): void => {
    if (wanted === 0) {
      owe(entry);
    } else if (wanted !== undefined) {
      pace(entry, wanted);
    }
  };

  /** Reads it as soon as a pace lets what others did be read: at once where its last read is that long ago. */
  const pace = (entry: Entry, ms: number): void => {
    const at = entry.readAt + ms;
    if (entry.settling || (entry.paced !== undefined && entry.paced.at <= at)) {
      return;
    }
    entry.paced?.off();
    entry.paced = undefined;
    // Never longer than the pace itself, where the clock was set back since.
    const wait = Math.min(ms, at - now());
    if (wait <= KEPT_SETTLE_MS || view.hidden()) {
      // Out of view it is owed, and read when the window comes back.
      owe(entry);
      return;
    }
    const off = later(() => {
      entry.paced = undefined;
      start(entry, false);
    }, wait);
    entry.paced = { at, off };
  };

  /** Reads it a moment later, once for everything that came together. */
  const owe = (entry: Entry): void => {
    entry.owed = true;
    entry.settling = true;
    settle ??= later(() => {
      settle = undefined;
      for (const one of [...entries]) {
        if (one.settling) {
          one.settling = false;
          start(one, one.next.length > 0);
        }
      }
    }, KEPT_SETTLE_MS);
  };

  /** One beat: what is read often is read again, and what is read seldom when its beats have passed. */
  const tick = (): void => {
    beat = undefined;
    if (view.hidden()) {
      // Nothing is read out of view; the beat begins again when the window comes back.
      return;
    }
    for (const entry of [...entries]) {
      if (!entry.kept) {
        continue;
      }
      const reading = entry.reading;
      if (reading !== undefined) {
        reading.beats += 1;
        if (reading.beats >= KEPT_GIVEN_UP_BEATS) {
          reading.controller.abort();
          ended(entry, reading, { failure: new Error("The read did not end.") });
        }
        continue;
      }
      entry.beats += 1;
      const again = often(entry);
      if (
        entry.owed ||
        again === "often" ||
        (again === "seldom" && entry.beats >= KEPT_SELDOM_BEATS)
      ) {
        start(entry, false);
      }
    }
    follow();
  };

  /** Keeps the beat and the watch on the view for as long as something is kept. */
  const follow = (): void => {
    const holding = [...entries].some((entry) => entry.kept);
    if (!holding) {
      beat?.();
      beat = undefined;
      unwatch?.();
      unwatch = undefined;
      settle?.();
      settle = undefined;
      greeted?.();
      greeted = undefined;
      return;
    }
    beat ??= later(tick, KEPT_AGAIN_MS);
    unwatch ??= view.onVisible(back);
  };

  /**
   * Back in view: what the beat keeps is read again, at one moment, with what is owed, and the
   * beat counts from here. What is read seldom is read where a beat has passed since its last
   * read: a window gone back and forth to does not ask for all of it each time. What is told by
   * name waits a moment for the stream, which was let go of out of view, to say what changed
   * meanwhile, so that a window looked at again reads what is another and not all it shows; not
   * where the stream was away before nobody looked.
   */
  const back = (): void => {
    for (const entry of [...entries]) {
      const reading = entry.reading;
      if (reading !== undefined && now() - entry.readAt >= KEPT_STALE_READ_MS) {
        giveUp(entry, reading);
        start(entry, entry.next.length > 0);
      } else if (entry.kept) {
        const waits = expected && listens(entry);
        if (entry.owed || (!waits && stale(entry, 0))) {
          start(entry, false);
        }
      }
    }
    beat?.();
    beat = later(tick, KEPT_AGAIN_MS);
    greeted?.();
    greeted = expected ? later(ungreeted, KEPT_GREETED_MS) : undefined;
  };

  /** What waited for the stream is read where it did not come: what it told of in time is read already, and the rest is as it was. */
  const ungreeted = (): void => {
    greeted = undefined;
    for (const entry of [...entries]) {
      const waited = entry.kept && entry.reading === undefined && listens(entry);
      if (waited && !isTold(entry) && stale(entry, KEPT_GREETED_MS)) {
        start(entry, false);
      }
    }
  };

  /** Whether a window that came back into view so long ago reads it for the time it was away alone: not what it read since. */
  const stale = (entry: Entry, back: number): boolean => {
    const again = often(entry);
    const since = now() - entry.readAt;
    return again === "often" ? since >= back : again === "seldom" && since >= KEPT_AGAIN_MS;
  };

  /** Gives a read under way up: whoever waited for it waits for the next. */
  const giveUp = (entry: Entry, reading: Reading): void => {
    reading.controller.abort();
    entry.reading = undefined;
    entry.said = both(reading.said, entry.said);
    entry.next = [...entry.waiting, ...entry.next];
    entry.waiting = [];
    entry.wanted = undefined;
  };

  /**
   * What may have changed is read again a moment later, once for everything that came together,
   * and what others changed no sooner after its last read than `ms`, a pace.
   * A read under way is followed by another. After a write of this window (0 for `ms`) it is
   * given up instead: what it would answer may be of before the write, whose own answer the
   * page may show by then, and the read asked for after the write does not wait for it, however
   * long it is on its way. Whoever waited for it waits for that one. Not without end: where
   * writes come closer together than a read takes, every read would be given up and none land,
   * so after `KEPT_OVERTAKEN_AT_MOST` given up in a row the read under way is left to end, taken,
   * and followed by another.
   */
  const mark = (entry: Entry, ms: number): void => {
    const written = ms === 0;
    const reading = entry.reading;
    if (reading !== undefined && (!written || entry.overtaken >= KEPT_OVERTAKEN_AT_MOST)) {
      entry.wanted = Math.min(ms, entry.wanted ?? ms);
      return;
    }
    if (reading !== undefined) {
      entry.overtaken += 1;
      giveUp(entry, reading);
    } else if (!entry.kept) {
      // Never asked for, or let be: nothing reads it.
      return;
    } else if (!written && entry.retry !== undefined) {
      // It failed and waits for its next try, which a say from a stream does not hasten.
      return;
    }
    if (written) {
      owe(entry);
    } else {
      pace(entry, ms);
    }
  };

  const rest = (entry: Entry): void => {
    entry.reading?.controller.abort();
    entry.reading = undefined;
    entry.retry?.();
    entry.retry = undefined;
    entry.paced?.off();
    entry.paced = undefined;
    entry.kept = false;
    entry.said = NONE;
    entry.wanted = undefined;
    entry.owed = false;
    entry.settling = false;
    entry.failures = 0;
    entry.refused = false;
    entry.overtaken = 0;
    const waiters = [...entry.waiting, ...entry.next];
    entry.waiting = [];
    entry.next = [];
    for (const waiter of waiters) {
      waiter.resolve();
    }
    follow();
  };

  return {
    keep<T>(kept: KeptOptions<T>): Kept {
      const entry: Entry = {
        options: kept as KeptOptions<unknown>,
        kept: false,
        reading: undefined,
        wanted: undefined,
        said: NONE,
        owed: false,
        settling: false,
        waiting: [],
        next: [],
        retry: undefined,
        paced: undefined,
        failures: 0,
        refused: false,
        overtaken: 0,
        beats: 0,
        readAt: Number.NEGATIVE_INFINITY,
        shown: 0,
        stopped: false,
      };
      entries.add(entry);
      return {
        again: () =>
          new Promise<void>((resolve, reject) => {
            if (entry.stopped) {
              resolve();
              return;
            }
            entry.kept = true;
            entry.next.push({ resolve, reject });
            start(entry, true);
            follow();
          }),
        changed: () => mark(entry, KEPT_PACE_MS),
        shown() {
          entry.shown += 1;
          // Being read, or told of all along with no word waiting for its pace, it is as current
          // as a read would make it.
          const current =
            isTold(entry) && entry.options.shownOn === undefined && entry.paced === undefined;
          if (entry.shown === 1 && entry.kept && entry.reading === undefined && !current) {
            start(entry, false);
          }
          let over = false;
          return () => {
            if (!over) {
              over = true;
              entry.shown -= 1;
            }
          };
        },
        rest: () => rest(entry),
        stop() {
          rest(entry);
          entry.stopped = true;
          entries.delete(entry);
        },
      };
    },
    now,
    rest() {
      for (const entry of [...entries]) {
        rest(entry);
      }
    },
    told(names, all) {
      for (const entry of [...entries]) {
        const among = (of: readonly string[] = []): readonly string[] =>
          of.filter((one) => all === true || names.some((name) => sameName(one, name)));
        const said = among(entry.options.on);
        const less = entry.shown > 0 ? among(entry.options.shownOn) : [];
        if (said.length + less.length > 0) {
          if (entry.kept) {
            entry.said = both(entry.said, [...said, ...less]);
          }
          mark(entry, said.length > 0 ? KEPT_PACE_MS : KEPT_AGAIN_MS);
        }
      }
    },
    live(hears, never = []) {
      expected = hears || (expected && view.hidden());
      untold = hears ? never : undefined;
    },
    wrote(write) {
      for (const entry of [...entries]) {
        // An `after` that throws cannot say: the write is taken to have changed it, as one it
        // does not know is, and neither the write nor what else is kept is broken by it.
        let may = true;
        try {
          may = entry.options.after?.(write) !== false;
        } catch {
          may = true;
        }
        if (may) {
          mark(entry, 0);
        }
      }
    },
  };
}
