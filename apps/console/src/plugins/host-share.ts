import type { Readable } from "node:stream";

// What one plugin's host may take of the one thread that serves everybody (ADR-0372). Each frame a
// host writes is read, walked and acted on there, each line of its output looked at, and each
// answer it asked for written out, however many: a host that pours, or asks for the longest
// answers one upon another, holds up every other plugin and, where a deployment holds several
// workspaces, every other workspace. So the time that goes into one host is counted. Past its
// share its pipes are left unread for a while, and its calls on `ctx` get no further turn: it
// waits, which is its plugin's to feel and nobody else's, and nothing of what it wrote is dropped.

/** The share of the thread's time one host may take, over a while. */
const SHARE = 0.2;
/** What it may take at once, beyond that: what reads a plugin's records whole now and then is not held up by it. */
const AT_ONCE_MS = 1_000;

export interface HostShareOptions {
  readonly share?: number | undefined;
  readonly atOnceMs?: number | undefined;
  /** The clock the time is counted by, in milliseconds; a test's own. */
  readonly now?: (() => number) | undefined;
}

/** The time one host took, and its pipes, which wait where it took too much. */
export class HostShare {
  private readonly pipes: Readable[] = [];
  private readonly share: number;
  private readonly atOnceMs: number;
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

  /** Does something for the host, and counts the time it took, as often as `times` says where more was done for it elsewhere. */
  spend<T>(work: () => T, times = 1): T {
    const began = this.now();
    try {
      return work();
    } finally {
      this.count(began, this.now(), times);
    }
  }

  /** Resolves once the host is within its share again; nothing where it is. */
  within(): Promise<void> | undefined {
    return this.over?.ends;
  }

  private count(began: number, ended: number, times: number): void {
    this.taken = Math.max(0, this.taken - (began - this.at) * this.share) + (ended - began) * times;
    this.at = ended;
    if (this.taken <= this.atOnceMs || this.over !== undefined || this.gone) {
      return;
    }
    for (const pipe of this.pipes) {
      pipe.pause();
    }
    const { promise: ends, resolve } = Promise.withResolvers<void>();
    const end = (): void => {
      clearTimeout(timer);
      this.over = undefined;
      for (const pipe of this.pipes) {
        pipe.resume();
      }
      resolve();
    };
    // Until half of what it may take at once is free again, so that it is not stopped at every piece.
    const timer = setTimeout(end, (this.taken - this.atOnceMs / 2) / this.share);
    timer.unref();
    this.over = { ends, end };
  }

  /** The host is gone: nothing of it is waited for, nor held up. */
  end(): void {
    this.gone = true;
    this.over?.end();
  }
}
