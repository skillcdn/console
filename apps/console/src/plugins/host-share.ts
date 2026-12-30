import type { Readable } from "node:stream";

// What one plugin's host may take of the one thread that serves every workspace of a process
// (ADR-0372). Each frame a host writes is read, walked and acted on there, each line of its output
// looked at, and what it asks for is read of the database and written out, however much: a host
// that pours, or asks for long answers one upon another, holds up every other workspace. So the
// time that goes into one host is counted: what is done for it at a stretch by the clock, and
// what was read for it by what came, since a clock around an answer that is waited for counts
// everybody's time. Past its share its pipes are left unread for a moment, and its calls on `ctx`
// get no further turn: it waits, which is its plugin's to feel and nobody else's, and nothing of
// what it wrote is dropped. A console of one workspace has none of this: whoever waits there for
// a plugin waits for what they installed themselves.

/** The share of the thread's time one host may take, over a while. */
const SHARE = 0.2;
/** What it may take at once, beyond that: what reads a plugin's records whole now and then is not held up by it. */
const AT_ONCE_MS = 1_000;
/**
 * How much is made up for before a host that took more goes on: a quarter of a second's worth. A
 * plugin has one way to the console, and what a person asks of it stands there behind what its
 * job reads: the stops are short and come often, and not long and now and then.
 */
const MADE_UP_MS = 50;

/**
 * What reading takes of the thread, measured with the database's driver over texts of megabytes
 * and rows of one number and of forty: nine milliseconds a megabyte, and one for three thousand
 * values, a row being two of them beside those it has. An answer over https takes about as long.
 */
const BYTES_A_MS = 110_000;
const VALUES_A_MS = 3_000;
const VALUES_A_ROW = 2;
/** What a call on `ctx` takes beside what it reads, the shortest one too. */
const CALL_MS = 0.5;

/** What was read for a host of its database or of a service, whatever became of it: arrived, cut off or refused. */
export interface Came {
  readonly bytes: number;
  readonly rows?: number | undefined;
  /** The values in those rows together. */
  readonly values?: number | undefined;
}

export interface HostShareOptions {
  readonly share?: number | undefined;
  readonly atOnceMs?: number | undefined;
  readonly madeUpMs?: number | undefined;
  /** The clock the time is counted by, in milliseconds; a test's own. */
  readonly now?: (() => number) | undefined;
}

/** The time one host took, and its pipes, which wait where it took too much. */
export class HostShare {
  private readonly pipes: Readable[] = [];
  private readonly share: number;
  private readonly atOnceMs: number;
  private readonly madeUpMs: number;
  private readonly now: () => number;
  /** What was taken and is not made up for yet, in milliseconds, as of `at`. */
  private taken = 0;
  private at: number;
  /** The wait of a host that took more: until when, and whoever waits for its end. */
  private over: { readonly ends: Promise<void>; readonly end: () => void } | undefined;
  private gone = false;

  constructor(options: HostShareOptions = {}) {
    this.share = options.share ?? SHARE;
    this.atOnceMs = options.atOnceMs ?? AT_ONCE_MS;
    this.madeUpMs = options.madeUpMs ?? MADE_UP_MS;
    this.now = options.now ?? (() => performance.now());
    this.at = this.now();
  }

  /** Reads one of the host's pipes, each piece as `take` does, for as long as the host is within its share. */
  read(pipe: Readable | null | undefined, take: (chunk: Buffer) => void): void {
    if (pipe === null || pipe === undefined) {
      return;
    }
    this.pipes.push(pipe);
    pipe.on("data", (chunk: Buffer) => this.spend(() => take(chunk)));
  }

  /** Does something for the host at a stretch, and counts the time it took. */
  spend<T>(work: () => T): T {
    const began = this.now();
    try {
      return work();
    } finally {
      this.count(this.now() - began);
    }
  }

  /** Counts a call on `ctx`, whatever comes of it. */
  asked(): void {
    this.count(CALL_MS);
  }

  /** Counts what was read for the host elsewhere, by what came. */
  came({ bytes, rows = 0, values = 0 }: Came): void {
    this.count(bytes / BYTES_A_MS + (values + rows * VALUES_A_ROW) / VALUES_A_MS);
  }

  /** Resolves once the host is within its share again; nothing where it is. */
  within(): Promise<void> | undefined {
    return this.over?.ends;
  }

  private count(ms: number): void {
    const now = this.now();
    this.taken = Math.max(0, this.taken - (now - this.at) * this.share) + ms;
    this.at = now;
    if (this.taken > this.atOnceMs && this.over === undefined && !this.gone) {
      this.stop();
    }
  }

  /** Leaves the host's pipes unread until it has made up for what it took, what is counted meanwhile with it. */
  private stop(): void {
    for (const pipe of this.pipes) {
      pipe.pause();
    }
    const { promise: ends, resolve } = Promise.withResolvers<void>();
    let timer: NodeJS.Timeout | undefined;
    const end = (): void => {
      clearTimeout(timer);
      this.over = undefined;
      for (const pipe of this.pipes) {
        pipe.resume();
      }
      resolve();
    };
    this.over = { ends, end };
    const wait = (): void => {
      this.count(0);
      const left = this.taken - (this.atOnceMs - this.madeUpMs);
      if (left <= 0) {
        end();
        return;
      }
      timer = setTimeout(wait, Math.ceil(left / this.share));
      timer.unref();
    };
    wait();
  }

  /** The host is gone: nothing of it is waited for, nor held up. */
  end(): void {
    this.gone = true;
    this.over?.end();
  }
}
