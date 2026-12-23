import type { WakeHost } from "./types.js";

// What a wake source that reads a messenger waits by, whichever messenger it is: all that one
// wake reads is waited for together and no longer, and an answer that comes after the wait is
// nobody's to hear. Each source asks its own messenger in its own way, under these.

/** How long all that one wake reads is waited for, however many requests it takes, before the wake goes without. */
export const READ_WAIT_MS = 5000;

/** Why what was asked came to nothing as the signal ended: by the word it was ended with, or because the wait for it was over. */
export const endedBy = (until: AbortSignal): string =>
  typeof until.reason === "string" ? until.reason : "no_answer";

/** What is answered before the signal ends, or that it ended: an answer that comes or fails after that is nobody's to hear. */
export const ENDED = Symbol("ended");
export async function unlessEnded<T>(
  until: AbortSignal,
  answer: Promise<T>,
): Promise<T | typeof ENDED> {
  answer.catch(() => undefined);
  let stop = (): void => undefined;
  const ended = new Promise<typeof ENDED>((resolve) => {
    stop = () => resolve(ENDED);
    until.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([answer, ended]);
  } finally {
    until.removeEventListener("abort", stop);
  }
}

/**
 * Does what one wake reads, all of it within one wait: the signal handed to the work ends once
 * the wait is over (`no_answer`), or before that with the one given, and what is asked under it
 * comes to nothing then. Where the one given has ended already, nothing is asked at all.
 */
export async function within<T>(
  host: Pick<WakeHost, "wait">,
  signal: AbortSignal,
  read: (until: AbortSignal) => Promise<T>,
): Promise<T> {
  const control = new AbortController();
  const stop = (): void => control.abort(signal.reason);
  if (signal.aborted) {
    stop();
  } else {
    signal.addEventListener("abort", stop, { once: true });
    void host.wait(READ_WAIT_MS, control.signal).then(() => control.abort("no_answer"));
  }
  try {
    return await read(control.signal);
  } finally {
    control.abort();
    signal.removeEventListener("abort", stop);
  }
}
