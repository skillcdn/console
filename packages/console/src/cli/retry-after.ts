import { retryAfterOf } from "../client.js";
import { VERSION_HEADER } from "../compat.js";
import { restErrorSchema } from "../schemas.js";

// What a run of the command keeps of a console that refused a request as one too many (`429`
// with `retry-after`, ADR-0366): the moment the console named. Until then this run asks that
// console nothing more. A command that asks once says when to try again and ends; a runner goes
// on after a refusal, and whatever its own pauses are, it waits that long and no shorter.
//
// Only that refusal is kept, by its code (`request.limited`) on an answer that says the console's
// version, as every answer of its API does. A bound on one kind of request, such as the wakes an
// account raises within an hour, says `retry-after` too and holds nothing else of the run back;
// and a messenger that limits its requests is paced where the messenger is asked.

/** The code of the refusal that holds every request of a run back. */
const LIMITED = "request.limited";

/** How often a wait is looked at again before it is let go: a clock that stands still ends no run. */
const ROUNDS_AT_MOST = 100;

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
  /** Keeps what a refusal of the console says of when to ask again; the answer is left to be read. */
  after(address: string, answer: Response): Promise<void> | undefined;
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
  /** The moment each console named, by its origin. */
  const until = new Map<string, number>();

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

  const noted = async (origin: string, seconds: number, copy: Response): Promise<void> => {
    const said = restErrorSchema.safeParse(await copy.json().catch(() => undefined));
    if (said.success && said.data.error.code === LIMITED) {
      until.set(origin, Math.max(until.get(origin) ?? 0, clock.now() + seconds * 1000));
    }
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
  };
}
