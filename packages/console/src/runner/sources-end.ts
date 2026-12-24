// How the runner's end waits for its wake sources. Told to end, a source raises what it heard
// still, one wake after another, each for as long as the console takes to answer: that is waited
// for, since what an account heard and no console took is in the source's memory alone, and only
// a source that can read its messenger back finds it again. A source that does not end holds
// nothing up for long: a runner that hears nothing any more and is still there would keep what
// keeps it from starting the next.

/** How long the runner's end waits for a source that was told to end and has nothing on its way to the console. */
export const SOURCES_END_MS = 3000;
/**
 * How long it waits in all for the console to answer what its sources raise as they end, counted
 * from when the runner was told to stop, or from the end's beginning where nobody told it. What
 * was not taken is written down after it, within the time the whole end has (`end-time.ts`).
 */
export const SOURCES_ANSWER_MS = 15_000;
/** How long the sources have to keep that a wake of theirs was not taken, before what they keep is written the last time. */
export const SOURCES_MARK_MS = 500;

/** How long the runner's end waits for wake sources, each in milliseconds. */
export interface SourcesEndTimes {
  /** For a source with nothing on its way to the console, counted anew from each answer. */
  readonly quietMs: number;
  /** For one that waits for the console's answer, in all, from the moment the runner's end was asked for or began. */
  readonly answerMs: number;
  /** For what is told as not taken to be kept as such by the source it was told to. */
  readonly markMs: number;
}

/** What the runner's end went without. */
export interface SourcesLeft {
  /** By the source's name, how many of its wakes were told as not taken, the console not having answered in time. */
  readonly untaken: ReadonlyMap<string, number>;
  /** The names of the sources that go on. */
  readonly going: readonly string[];
}

/** The wakes the runner's sources have on their way, and the wait for them as it ends. */
export interface SourcesEnd {
  /**
   * Asks the console to take a wake of a source's, and answers what it said; or nothing, which
   * is a wake not taken, where the runner's end waits for no answer any more. The console may
   * have it on its record all the same, as after a connection that broke.
   */
  taking<T>(source: string, ask: () => Promise<T>): Promise<T | undefined>;
  /** The runner's end is asked for, or begins: what it waits for an answer in all is counted from the first of the two. */
  begin(): void;
  /**
   * Waits for the sources, each told to end before, by their names: a map a source leaves as it
   * ends. Over once every one ended, or is given up: with nothing on its way for so long, or at
   * the end of the whole wait. Then nothing of any is taken any more, which what is on its way
   * is told, and a moment is given for that to be kept.
   */
  wait(going: ReadonlyMap<string, Promise<void>>): Promise<SourcesLeft>;
  /** Gives the sources up without that wait, where the runner's end has no time left for it. */
  giveUp(going: ReadonlyMap<string, Promise<void>>): Promise<SourcesLeft>;
}

export function sourcesEnd(times: SourcesEndTimes): SourcesEnd {
  /** How many wakes of each source wait for the console's answer. */
  const asked = new Map<string, number>();
  const untaken = new Map<string, number>();
  /** What the wait for a source looks at again, as one of its wakes sets off or is answered. */
  const looks = new Map<string, () => void>();
  const letGo = new AbortController();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const after = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      timers.add(setTimeout(resolve, ms));
    });
  let whole: Promise<void> | undefined;
  const count = (source: string, by: 1 | -1): void => {
    asked.set(source, (asked.get(source) ?? 0) + by);
    looks.get(source)?.();
  };
  /** Over once a source had nothing on its way to the console for so long. */
  const quiet = (source: string): Promise<void> =>
    new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const look = (): void => {
        clearTimeout(timer);
        if ((asked.get(source) ?? 0) === 0) {
          timer = setTimeout(resolve, times.quietMs);
          timers.add(timer);
        }
      };
      looks.set(source, look);
      look();
    });
  const giveUp = async (going: ReadonlyMap<string, Promise<void>>): Promise<SourcesLeft> => {
    letGo.abort();
    if (going.size > 0) {
      await Promise.race([Promise.all(going.values()), after(times.markMs)]);
    }
    for (const timer of timers) {
      clearTimeout(timer);
    }
    return { untaken, going: [...going.keys()] };
  };
  return {
    giveUp,
    async taking(source, ask) {
      const { signal } = letGo;
      let over = (): void => undefined;
      const gone = new Promise<undefined>((resolve) => {
        over = () => resolve(undefined);
      });
      count(source, 1);
      try {
        if (!signal.aborted) {
          signal.addEventListener("abort", over, { once: true });
          const taken = await Promise.race([ask(), gone]);
          if (taken !== undefined) {
            return taken;
          }
        }
        untaken.set(source, (untaken.get(source) ?? 0) + 1);
        // After whatever else is due: a source that raises one after another without end would
        // leave the runner no moment to end in otherwise.
        await new Promise<void>((resolve) => {
          setImmediate(resolve);
        });
        return undefined;
      } finally {
        signal.removeEventListener("abort", over);
        count(source, -1);
      }
    },
    begin() {
      whole ??= after(times.answerMs);
    },
    async wait(going) {
      await Promise.race([
        Promise.all([...going].map(([source, ended]) => Promise.race([ended, quiet(source)]))),
        // However long the end took until here, a source has the time one with nothing on its way has.
        Promise.all([whole, after(times.quietMs)]),
      ]);
      return giveUp(going);
    },
  };
}
