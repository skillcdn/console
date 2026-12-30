import { ApiError, type FetchLike, retryAfterOf } from "../client.js";
import { VERSION_HEADER } from "../compat.js";
import { boundedText } from "../desk-records.js";
import { restErrorSchema } from "../schemas.js";

// What a run of the command keeps of a console that refused a request as one too many (`429`
// with `retry-after`, ADR-0366): the moment the console named. Until then this run asks that
// console nothing more. A command that asks once says when to try again and ends. Whoever goes
// on after a refusal, a runner, a setup, a wait for a person, waits that long and no shorter, and
// asks again what was refused (`askingAgain`): nothing was done of it, and it says nothing of
// what was asked. To take it for an answer loses what the answer would have said: a sign-in its
// person has just approved, a picture, the files of a message.
//
// Only that refusal is kept, by its code (`request.limited`) on an answer that says the console's
// version, as every answer of its API does. A bound on one kind of request, such as the wakes an
// account raises within an hour, says `retry-after` too and holds nothing else of the run back;
// and a messenger that limits its requests is paced where the messenger is asked.

/** The code of the refusal that holds every request of a run back. */
const LIMITED = "request.limited";

/** How many bytes of such an answer are read, by any console: a refusal is a code and a sentence. */
const REFUSAL_BYTES = 64 * 1024;

/** How often a wait is looked at again before it is let go: a clock that stands still ends no run. */
const ROUNDS_AT_MOST = 100;

/** How often the same request is asked again, each time when the console said, before its refusal is said. */
const ASKED_AGAIN_AT_MOST = 20;

/** Whether what went wrong is that refusal: one request too many just then, and nothing of what was asked. */
export const wasOneTooMany = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.code === LIMITED;

/**
 * Whether the console could not say at all what was asked: no answer, one that is none, its own
 * failure, or one request too many just then. None of it is a word on what was asked, so none is
 * taken for "there is none"; a refusal, a thing that is not there, is.
 */
export const wasUnanswered = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  (error.status === 0 ||
    error.status >= 500 ||
    error.code === "invalid_response" ||
    wasOneTooMany(error));

export interface RetryAfterClock {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

/**
 * Both answer nothing where there is nothing to wait for, and not a promise that is done: a run
 * no console holds back sends each request, and has its answer, in the turn it would without
 * this, and looks at no clock for it. A command counts its deadlines by that clock, and what it
 * asks a messenger goes the same way.
 */
export interface KeptRetryAfter {
  /** Waits until the console at this address may be asked again; nothing where none said to wait. */
  before(address: string, signal?: AbortSignal | null | undefined): Promise<void> | undefined;
  /** Whether a moment this console named is still to come. */
  holds(address: string): boolean;
  /** Keeps what a refusal of the console says of when to ask again, and whether the answer was one; it is left to be read. */
  after(address: string, answer: Response): Promise<boolean> | undefined;
  /** The moment the console at this address last named, over or not; nothing where it never named one. */
  named(address: string): number | undefined;
}

/** Ends when the signal does; `forget` takes what listens for it off again. */
const endOf = (signal: AbortSignal | null | undefined) => {
  let forget = (): void => undefined;
  const ended = new Promise<void>((resolve) => {
    if (signal === null || signal === undefined) {
      return;
    }
    const heard = (): void => resolve();
    signal.addEventListener("abort", heard, { once: true });
    forget = () => signal.removeEventListener("abort", heard);
  });
  return { ended, forget: () => forget() };
};

const originOf = (address: string): string | undefined => {
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
};

export function keepingRetryAfter(clock: RetryAfterClock): KeptRetryAfter {
  /** The moment each console named, by its origin: while it is to come, and the last one whenever it was. */
  const until = new Map<string, number>();
  const last = new Map<string, number>();

  const waited = async (origin: string, signal: AbortSignal | null | undefined): Promise<void> => {
    for (let round = 0; round < ROUNDS_AT_MOST; round += 1) {
      const moment = until.get(origin);
      if (moment === undefined) {
        return;
      }
      const left = moment - clock.now();
      if (left <= 0) {
        until.delete(origin);
        return;
      }
      if (signal?.aborted === true) {
        return;
      }
      const stopped = endOf(signal);
      await Promise.race([clock.sleep(left), stopped.ended]);
      stopped.forget();
    }
  };

  const noted = async (origin: string, seconds: number, copy: Response): Promise<boolean> => {
    const said = restErrorSchema.safeParse(
      await boundedText(copy, REFUSAL_BYTES)
        .then((text) => JSON.parse(text ?? ""))
        .catch(() => undefined),
    );
    if (!said.success || said.data.error.code !== LIMITED) {
      return false;
    }
    const moment = Math.max(until.get(origin) ?? 0, clock.now() + seconds * 1000);
    until.set(origin, moment);
    last.set(origin, moment);
    return true;
  };

  return {
    before(address, signal) {
      const origin = until.size === 0 ? undefined : originOf(address);
      return origin === undefined || !until.has(origin) ? undefined : waited(origin, signal);
    },
    after(address, answer) {
      if (answer.status !== 429 || !answer.headers.has(VERSION_HEADER)) {
        return undefined;
      }
      const origin = originOf(address);
      const seconds = retryAfterOf(answer.headers);
      // Read from a copy, so that whoever asked reads the answer itself.
      return origin === undefined || seconds === undefined
        ? undefined
        : noted(origin, seconds, answer.clone());
    },
    holds(address) {
      const origin = originOf(address);
      return origin !== undefined && until.has(origin);
    },
    named(address) {
      const origin = originOf(address);
      return origin === undefined ? undefined : last.get(origin);
    },
  };
}

/**
 * A `fetch` for whoever goes on after a refusal: it asks the console nothing sooner than the
 * console said, and asks again, then, what was refused as one too many. The wait ends with the
 * signal of whoever asked, and a console that refuses the same request time after time is
 * believed in the end: the refusal is answered.
 */
export function askingAgain(
  ask: FetchLike,
  kept: KeptRetryAfter,
  /** Told the moment a request that was refused is asked again. */
  onWait?: ((moment: number | undefined) => void) | undefined,
): FetchLike {
  return async (input, init) => {
    for (let tries = 0; ; tries += 1) {
      const held = kept.before(input, init?.signal);
      if (held !== undefined) {
        await held;
      }
      const answer = await ask(input, init);
      if ((await kept.after(input, answer)) !== true || tries >= ASKED_AGAIN_AT_MOST) {
        return answer;
      }
      onWait?.(kept.named(input));
      await kept.before(input, init?.signal);
      if (kept.holds(input)) {
        // The wait was ended before its time, by the signal or by whoever keeps the clock.
        return answer;
      }
      // Let go of, unread: the same is asked again.
      await answer.body?.cancel().catch(() => undefined);
    }
  };
}
