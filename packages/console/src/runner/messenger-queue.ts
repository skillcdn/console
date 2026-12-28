import type { WakeHost } from "./types.js";

// The one order a wake source raises its wakes in, and the clock it gathers by (ADR-0216),
// whichever messenger it listens to: what is said to the agent is raised in the order it was
// heard, each wake after what it reads, and what woke nobody is handed over at an interval in
// that same order. What a wake says, and what is gathered, is each source's own.

/** How many wakes may wait behind one whose conversation is read: with more, it goes with nothing read. */
export const MAX_WAITING = 5;

/** What a source raises, one wake after another. */
export interface WakeQueue {
  /**
   * Takes a message heard, to raise in its turn. `raise` reads what the wake carries and raises
   * it, under the signal it is handed: the queue's own, or one ended already with
   * `too_many_waiting` where more than `MAX_WAITING` wait behind it, so that it goes with
   * nothing read and the latest are read for. With `shown`, whoever wrote sees that the agent
   * has the message from this moment (`WakeHost.heard`, ADR-0170), and not once the wake went
   * up, until `raise` is over: not for a message that woke already, nor for a wake that waits.
   */
  hear(raise: (reading: AbortSignal) => Promise<void>, shown: boolean): void;
  /** Does something else in the one order of wakes, under the queue's own signal: a wake no message of this moment raises. */
  after(work: (reading: AbortSignal) => Promise<void>): void;
  /**
   * Ends what is read (`stopped`) and waits for what was heard to be raised, with nothing more
   * read for it: neither the next connection nor a stop of the runner waits for a messenger to
   * answer. Where a turn failed, every turn behind it was taken all the same, and the queue
   * ends with the first failure.
   */
  end(): Promise<void>;
}

/**
 * The queue of a source's wakes: one wake after another in the order their events arrived. The
 * conversation is read for each before it is raised, and the connection is not kept waiting
 * for that.
 */
export function wakeQueue(
  host: Pick<WakeHost, "heard"> & Partial<Pick<WakeHost, "log">>,
): WakeQueue {
  const reading = new AbortController();
  let raising: Promise<void> = Promise.resolve();
  let waiting = 0;
  let failed: { readonly error: unknown } | undefined;
  // One turn that fails costs none behind it its own: the runner's line says so where the host
  // has one, and the first failure is what the queue ends with.
  const turn = (work: () => Promise<void>): void => {
    raising = raising.then(work).catch((error: unknown) => {
      failed ??= { error };
      host.log?.(
        `a turn among a wake source's wakes failed (${error instanceof Error ? error.name : "error"})`,
      );
    });
  };
  return {
    hear(raise, shown) {
      waiting += 1;
      const over = shown ? host.heard?.() : undefined;
      turn(async () => {
        waiting -= 1;
        try {
          await raise(
            waiting > MAX_WAITING ? AbortSignal.abort("too_many_waiting") : reading.signal,
          );
        } finally {
          // Raised, and shown as every wake on its way is; or not raised, and nothing stays shown.
          over?.();
        }
      });
    },
    after(work) {
      turn(() => work(reading.signal));
    },
    async end() {
      reading.abort("stopped");
      await raising;
      if (failed !== undefined) {
        throw failed.error;
      }
    },
  };
}

/**
 * How what wakes nobody is gathered (ADR-0216). It is handed over every sixty minutes where the
 * host says nothing else, and never more often than every fifteen, which is what keeps a busy
 * channel from becoming a wake a message again. A source looks once a minute whether it is
 * time.
 */
export const GATHER_EVERY_MS = 60 * 60_000;
export const GATHER_LEAST_MS = 15 * 60_000;
export const GATHER_LOOK_MS = 60_000;

/** How often what was gathered is handed over (ADR-0216): as the desk says, never more often than the floor, and by itself once an hour. */
export const gatherEveryOf = (host: Pick<WakeHost, "gatherEvery">): number =>
  Math.max(GATHER_LEAST_MS, host.gatherEvery?.() ?? GATHER_EVERY_MS);

/** What a source says of its gathering, for the clock to go by. */
export interface Gathering {
  /** The source's name, for the line that says a gathering was not handed over. */
  readonly name: string;
  /** When the source last handed over what it gathered, or first listened, in milliseconds since the epoch; nothing where it never did. */
  last(): number | undefined;
  /** Keeps that moment. */
  mark(at: number): void;
  /** Hands over what was gathered, in its turn among the wakes. */
  gather(reading: AbortSignal): Promise<void>;
  /** Says how the gathering stands: each time the clock looks, and once it gathered. */
  tell(): Promise<void>;
  /**
   * How often it is handed over, in milliseconds, where that is another interval than the
   * desk's for what wakes nobody (`gatherEveryOf`): what people outside the console wrote has
   * one of its own (ADR-0354).
   */
  every?(): number;
  /**
   * Whether the hand-over is held for now, by something else that reads the same messenger
   * within one limit on requests: a read of what was written while nothing listened, say
   * (`GapWatch.reads`). The interval is counted on from the look that hands over, not from
   * one that was held. Whoever holds bounds for how long.
   */
  holds?(): boolean;
}

/**
 * The clock a source gathers by: once a minute, until the signal ends or the clock is ended, it
 * looks whether the interval has passed since the source last handed over, and has it hand over
 * in the queue's order. The interval is counted on from each look that found it passed, whether
 * or not anything is handed over, so that what is written next waits for the one after and is
 * never a wake of its own; a source that listens for the first time hands nothing over until an
 * interval has passed, and a moment kept that is still to come, of a clock set back say, is
 * counted from now. One gathering at a time, and none while the source holds it (`holds`). A
 * host that says no moment (`now`) gathers nothing. `end` stops the looking, and answers once
 * the look under way is over.
 */
export function gatherClock(
  host: Pick<WakeHost, "now" | "gatherEvery" | "wait" | "log">,
  queue: Pick<WakeQueue, "after">,
  gathering: Gathering,
  signal: AbortSignal,
): { end(): Promise<void> } {
  const gathers = host.now !== undefined;
  const now = (): number => host.now?.() ?? 0;
  // How the gathering stands is said beside its wakes: where that fails, no wake and no look
  // to come is lost by it, and the next look says it again.
  const tell = async (): Promise<void> => {
    try {
      await gathering.tell();
    } catch {
      // Said a minute later.
    }
  };
  let under = false;
  const look = (): void => {
    if (under) {
      return;
    }
    const at = gathering.last();
    // A moment still to come, of a clock set back say, would hold everything until the clock
    // passed it: the interval is counted from now.
    if (at !== undefined && at > now()) {
      gathering.mark(now());
      return;
    }
    if (at !== undefined && now() - at < (gathering.every?.() ?? gatherEveryOf(host))) {
      return;
    }
    // Held: the next look that is not hands over, and the interval is counted from that one.
    if (at !== undefined && gathering.holds?.() === true) {
      return;
    }
    // The interval is counted from here whether or not anything is handed over: what is
    // written next waits for the one after, and is never a wake of its own. A source that
    // listens for the first time has gathered nothing yet.
    gathering.mark(now());
    if (at === undefined) {
      return;
    }
    under = true;
    queue.after(async (reading) => {
      try {
        await gathering.gather(reading);
      } catch (error) {
        host.log(
          `what ${gathering.name} gathered was not handed over (${error instanceof Error ? error.name : "error"})`,
        );
      } finally {
        under = false;
        await tell();
      }
    });
  };
  const looking = new AbortController();
  const looks = gathers
    ? (async (): Promise<void> => {
        while (!looking.signal.aborted && !signal.aborted) {
          look();
          await tell();
          await host.wait(GATHER_LOOK_MS, looking.signal);
        }
      })()
    : Promise.resolve();
  return {
    async end() {
      looking.abort();
      await looks;
    },
  };
}
