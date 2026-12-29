import { setMaxListeners } from "node:events";
import process from "node:process";
import type { Logger } from "./logger.js";

/** Where the signals are listened for: the process, or a stand-in in a test. */
export interface SignalSource {
  once(signal: "SIGTERM" | "SIGINT", listener: () => void): unknown;
}

/** What stops a role: the signal, and when it came, on the clock of `performance.now()`. */
export interface Signalled {
  readonly signal: string;
  readonly at: number;
}

/**
 * Resolves on the first of the signals a platform stops a container with. The entry point asks
 * for it before any other module is loaded, and hands it to the role: the first process of a
 * container ignores a signal nobody listens for, so one that came while the console still loaded
 * was lost, and the container was killed at its stop timeout. This module imports nothing of the
 * console, so that asking costs no time. Being listened for holds nothing: a role that could not
 * start ends as before.
 */
export function shutdownSignal(source: SignalSource = process): Promise<Signalled> {
  return new Promise((resolve) => {
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      source.once(signal, () => resolve({ signal, at: performance.now() }));
    }
  });
}

/**
 * Waits for the signal, and holds the process until it comes. Nothing else of a role must: its
 * jobs run by timers that hold nothing, and a database that is away has no connection open, so
 * a worker started before its database ended by itself with nothing said, where its jobs were
 * to try again at their next pass.
 */
export async function untilStopped(stopped: Promise<string>): Promise<string> {
  // A timer that does nothing but be there, as long as a timer may wait: about 24 days.
  const held = setInterval(() => undefined, 2 ** 31 - 1);
  try {
    return await stopped;
  } finally {
    clearInterval(held);
  }
}

/** What a role that runs until it is stopped is told of its end. */
export interface Stop {
  /** The signal that ends it, once one came. */
  readonly told: Promise<string>;
  /** Aborted as the signal comes: work of several steps finishes the one in hand and begins no other. */
  readonly asked: AbortSignal;
  /**
   * Aborted when the grace that begins with the signal has passed: what still runs is cut off.
   * Every connection of the role to a database is handed it (`db/client.ts`), so that whatever
   * waits for one waits no longer, a silent one too, and the database does not go on with it.
   */
  readonly over: AbortSignal;
  /** Says that the role could not start, and why, before it closes what it opened: that has the same grace. */
  failed(why: unknown): void;
}

/** How long what was cut off may take to end, before the role is over without it. */
const CUT_OFF_MS = 500;
/** How long a process whose role is over may be held by what the role left. */
const LEFT_MS = 250;

/**
 * Runs a role that ends with a signal, and holds its end to the grace the operator set
 * (`SHUTDOWN_GRACE_SECONDS`), whatever it is at then: a start, requests, a pass of its jobs. The
 * grace counts from the signal, as the platform's own bound does, and not from where the role
 * comes to hear of it: loading it takes seconds of a busy machine. The one place that rule is in,
 * for the `api` and the `worker`, over one database or several.
 * What a role was cut off from is the next process's work, as after any end it did not choose: so
 * one that fails because it was cut off has stopped, and has not failed.
 */
export async function withinGrace(
  {
    stopped,
    graceMs,
    logger,
  }: {
    readonly stopped: Promise<Signalled>;
    readonly graceMs: number;
    readonly logger: Pick<Logger, "warn">;
  },
  role: (stop: Stop) => Promise<void>,
): Promise<void> {
  const asked = new AbortController();
  const over = new AbortController();
  // Every connection of every workspace listens to it.
  setMaxListeners(0, over.signal);
  let ended = false;
  let failure: { readonly why: unknown } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = (from: number): void => {
    if (!ended && !asked.signal.aborted) {
      asked.abort();
      timer = setTimeout(() => over.abort(), Math.max(0, from + graceMs - performance.now()));
    }
  };
  const told = stopped.then(({ signal, at }) => {
    end(at);
    return signal;
  });
  const failed = (why: unknown): void => {
    failure ??= { why };
    end(performance.now());
  };
  const cutOff = new Promise<void>((resolve, reject) => {
    over.signal.addEventListener(
      "abort",
      () => {
        logger.warn({ graceMs }, "grace period over: what is still under way is cut off");
        timer = setTimeout(
          () => (failure === undefined ? resolve() : reject(failure.why)),
          CUT_OFF_MS,
        );
      },
      { once: true },
    );
  });
  try {
    await Promise.race([role({ told, asked: asked.signal, over: over.signal, failed }), cutOff]);
  } catch (error) {
    if (failure !== undefined || !over.signal.aborted) {
      throw error;
    }
    logger.warn({ err: error }, "the role ended as it was cut off");
  } finally {
    ended = true;
    clearTimeout(timer);
  }
}

/**
 * Ends the process soon, once its role is over. It ends by itself where nothing is left open; what
 * a role was cut off from may hold it, a question to another server that nobody waits for any more.
 */
export function endSoon(exit: () => void = () => process.exit()): void {
  setTimeout(exit, LEFT_MS).unref();
}
