import type { ClientWrite } from "./client.js";
import { documentView, type PageView } from "./components/plugin-events.js";

// What the pages show and keep current (ADR-0304). A piece of what a page shows, who is signed
// in with what waits for them, a list of the workspace, a page's own list, is kept by one keeper
// under one rule, in place of a rule of its own written beside each: it is read again after
// every write its window made, when it is told that it changed, when the window comes back into
// view, and with a beat while it is in view. One read of it is under way at a time, so that no
// answer arrives after a newer one, and one wanted meanwhile begins a moment after it ended,
// never back to back; a read asked for before a write was answered is given up for one asked
// after it, a bounded many in a row; and a read that failed is tried again, the first read of a
// piece as any later one, after a pause that grows and that a stream's say does not cut short,
// but for one the console refused for good, which is asked for seldom. A window out of view
// reads nothing but what it is asked for. Pure: it is given the way to wait and the page's
// view, so that the hook around it is a few lines and a test needs no page.

/** How often what is kept is read again while its window is in view: the keeper's beat. */
export const KEPT_AGAIN_MS = 30_000;
/** How many beats pass between two reads of what is read seldom: five minutes. */
export const KEPT_SELDOM_BEATS = 10;
/** How long after a write what it may have changed is read again: writes that come together are read after once. */
export const KEPT_SETTLE_MS = 150;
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
   * good: nobody is signed in, it is not the asker's to see, or it is not there.
   */
  readonly read: (signal: AbortSignal) => Promise<T>;
  /** Takes an answer: never one older than what it took before, never one of before a write. */
  readonly take: (answer: T) => void;
  /**
   * How often the beat reads it again: `often`, with every beat, where left out; `seldom`, every
   * few minutes, for what changes seldom and is not small; `asked`, never, for what something
   * else says when to read, a project's stream. A window that comes back into view reads what
   * is read often, and what is read seldom where a beat has passed since its last read.
   */
  readonly again?: "often" | "seldom" | "asked" | undefined;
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
   * Told that it changed, by a stream say: read again a moment later, in view; a read under way
   * is taken and followed by another a moment after it, and one that failed is tried when its
   * pause is over, no sooner.
   */
  changed(): void;
  /** A page shows it: read now and with every beat, until what is answered is called. */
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
  /** How many beats it has been under way. */
  beats: number;
}

interface Entry {
  readonly options: KeptOptions<unknown>;
  /** Whether it was asked for and not let be since: what the beat, a write and a return keep current, answered yet or not. */
  kept: boolean;
  reading: Reading | undefined;
  /** Whether it is read once more when the read under way ends. */
  wanted: boolean;
  /** Whether a read is owed: after a write, a failure, or something asked out of view. */
  owed: boolean;
  /** Whether it is read when what came together has settled. */
  settling: boolean;
  /** Who waits for the read under way, and who for the one after it. */
  waiting: Waiter[];
  next: Waiter[];
  /** The way to call off the try that waits after a failure. */
  retry: (() => void) | undefined;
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

/** Whether a read failed for good: the console said that nobody is signed in, that it is not the asker's to see, or that it is not there. */
const refusedForGood = (failure: unknown): boolean => {
  if (typeof failure !== "object" || failure === null || !("status" in failure)) {
    return false;
  }
  return failure.status === 401 || failure.status === 403 || failure.status === 404;
};

const soon = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** The keeper of what the pages of one console show. */
export function createKeeper(options: KeeperOptions = {}): Keeper {
  const view = options.view ?? documentView;
  const later = options.later ?? soon;
  const now = options.now ?? Date.now;
  const entries = new Set<Entry>();
  let beat: (() => void) | undefined;
  let settle: (() => void) | undefined;
  let unwatch: (() => void) | undefined;

  const paceOf = (entry: Entry): "often" | "seldom" | "asked" => {
    const pace = entry.options.again ?? "often";
    if (entry.refused) {
      // What the console refused for good is asked for as what changes seldom is, shown or
      // not: it may be the asker's again, and half a minute later it is not.
      return pace === "asked" ? "asked" : "seldom";
    }
    return entry.shown > 0 ? "often" : pace;
  };

  /** Begins a read, unless one is under way, which is then followed by another. */
  const start = (entry: Entry, asked: boolean): void => {
    if (entry.stopped) {
      return;
    }
    if (entry.reading !== undefined) {
      entry.wanted = true;
      return;
    }
    if (!asked && view.hidden()) {
      // Read when the window comes back into view.
      entry.owed = true;
      return;
    }
    entry.retry?.();
    entry.retry = undefined;
    entry.owed = false;
    entry.settling = false;
    entry.beats = 0;
    entry.readAt = now();
    const reading: Reading = { controller: new AbortController(), beats: 0 };
    entry.reading = reading;
    entry.waiting = entry.next;
    entry.next = [];
    let answer: Promise<unknown>;
    try {
      answer = entry.options.read(reading.controller.signal);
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
      for (const waiter of waiters) {
        waiter.reject(outcome.failure);
      }
      const wanted = entry.wanted;
      entry.wanted = false;
      entry.refused = refusedForGood(outcome.failure);
      if (entry.refused) {
        // The console answered, and would answer the same a moment later: no try again. It is
        // read when something may have changed it, a write, a say of its stream, and at the
        // pace of what changes seldom.
        entry.failures = 0;
        if (wanted) {
          owe(entry);
        }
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
    if (entry.wanted) {
      // Read once more, a moment later and not back to back: with whatever else comes by then.
      entry.wanted = false;
      owe(entry);
    }
    follow();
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
      const pace = paceOf(entry);
      if (
        entry.owed ||
        pace === "often" ||
        (pace === "seldom" && entry.beats >= KEPT_SELDOM_BEATS)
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
      return;
    }
    beat ??= later(tick, KEPT_AGAIN_MS);
    unwatch ??= view.onVisible(() => {
      // Back in view: what the beat keeps is read again, at one moment, with what is owed,
      // and the beat counts from here. What is read seldom is read where a beat has passed
      // since its last read: a window gone back and forth to does not ask for all of it
      // each time.
      for (const entry of [...entries]) {
        const pace = paceOf(entry);
        if (
          entry.kept &&
          (entry.owed ||
            pace === "often" ||
            (pace === "seldom" && now() - entry.readAt >= KEPT_AGAIN_MS))
        ) {
          start(entry, false);
        }
      }
      beat?.();
      beat = later(tick, KEPT_AGAIN_MS);
    });
  };

  /**
   * What may have changed is read again a moment later, once for everything that came together.
   * A read under way is followed by another. After a write of this window (`written`) it is
   * given up instead: what it would answer may be of before the write, whose own answer the
   * page may show by then, and the read asked for after the write does not wait for it, however
   * long it is on its way. Whoever waited for it waits for that one. Not without end: where
   * writes come closer together than a read takes, every read would be given up and none land,
   * so after `KEPT_OVERTAKEN_AT_MOST` given up in a row the read under way is left to end, taken,
   * and followed by another.
   */
  const mark = (entry: Entry, written: boolean): void => {
    const reading = entry.reading;
    if (reading !== undefined && (!written || entry.overtaken >= KEPT_OVERTAKEN_AT_MOST)) {
      entry.wanted = true;
      return;
    }
    if (reading !== undefined) {
      entry.overtaken += 1;
      reading.controller.abort();
      entry.reading = undefined;
      entry.next = [...entry.waiting, ...entry.next];
      entry.waiting = [];
      entry.wanted = false;
    } else if (!entry.kept) {
      // Never asked for, or let be: nothing reads it.
      return;
    } else if (!written && entry.retry !== undefined) {
      // It failed and waits for its next try, which a say from a stream does not hasten.
      return;
    }
    owe(entry);
  };

  const rest = (entry: Entry): void => {
    entry.reading?.controller.abort();
    entry.reading = undefined;
    entry.retry?.();
    entry.retry = undefined;
    entry.kept = false;
    entry.wanted = false;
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
        wanted: false,
        owed: false,
        settling: false,
        waiting: [],
        next: [],
        retry: undefined,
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
        changed: () => mark(entry, false),
        shown() {
          entry.shown += 1;
          if (entry.shown === 1 && entry.kept) {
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
    rest() {
      for (const entry of [...entries]) {
        rest(entry);
      }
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
          mark(entry, true);
        }
      }
    },
  };
}
