// The bounds of the calls on `ctx` (ADR-0239): every call is a message to the parent, which
// checks it and does it, most often with the database, whose pool the console's own requests
// share. A plugin runs a few calls at once and the rest wait their turn, each within its own
// call's time; a plugin that keeps more waiting than any work needs is refused the next; and the
// plugins of a process together hold no more than half the pool's connections in calls.
import type { WireError } from "./protocol.js";
import { TIMEOUT, UNAVAILABLE } from "./protocol.js";

/** How many calls on `ctx` one plugin runs at once. */
export const CONTEXT_CALLS_AT_ONCE = 4;
/** How many calls on `ctx` one plugin may keep waiting for a turn; the next is refused. */
export const CONTEXT_CALLS_WAITING_AT_MOST = 1_000;
/**
 * What the arguments of one plugin's waiting calls may come to together, as the frames' walk
 * measures them; the next is refused. A call carries what a frame holds at most, a request's body
 * of ten mebibytes among it (ADR-0284), and a thousand of them waiting would hold gigabytes of the
 * process.
 */
export const CONTEXT_BYTES_WAITING_AT_MOST = 64 * 1024 * 1024;
/**
 * The members whose calls wait mostly on something other than the console's database, and do
 * not count against the calls the plugins of a process run at once: `fetch`, a request elsewhere,
 * and `plugins`, a call into another plugin, whose own calls on `ctx` take their turns.
 */
const ELSEWHERE: ReadonlySet<string> = new Set(["fetch", "plugins"]);

/** How many calls on `ctx` the plugins of a process run at once, for a pool of `poolMax` connections. */
export function contextCallsAtOnceFor(poolMax: number): number {
  return Math.max(1, Math.floor(poolMax / 2));
}

/** A call that was not given a turn: the wait was full, its time ran out, or its plugin went. */
export class GateRefusal extends Error {
  override readonly name = "GateRefusal";
  readonly wire: WireError;

  constructor(wire: WireError) {
    super(wire.message);
    this.wire = wire;
  }
}

/** What gives a turn back: the process's at once, and the plugin's own once `after` has passed, where it is given. */
export type Release = (after?: Promise<void>) => void;

interface Waiter {
  readonly bytes: number;
  readonly grant: () => void;
  readonly refuse: (refusal: GateRefusal) => void;
  readonly timer: NodeJS.Timeout;
}

/** Turns given in the order they were asked for, so many at once. */
class Turns {
  private running = 0;
  private readonly waiting: Waiter[] = [];
  /** What the waiting calls carry together. */
  private waitingBytes = 0;
  private readonly atOnce: number;
  private readonly waitingAtMost: number;
  private readonly bytesAtMost: number;
  private readonly full: WireError;

  constructor(atOnce: number, waitingAtMost: number, full: WireError, bytesAtMost: number) {
    this.atOnce = atOnce;
    this.waitingAtMost = waitingAtMost;
    this.bytesAtMost = bytesAtMost;
    this.full = full;
  }

  /**
   * A turn now or in order, by `deadline` (ms since the epoch), for a call that carries `bytes`;
   * refused when the wait is full, by its count or by what it carries.
   */
  take(deadline: number, now: number, bytes = 0): Promise<Release> {
    if (this.running < this.atOnce && this.waiting.length === 0) {
      this.running += 1;
      return Promise.resolve(this.releaser());
    }
    if (this.waiting.length >= this.waitingAtMost || this.waitingBytes + bytes > this.bytesAtMost) {
      return Promise.reject(new GateRefusal(this.full));
    }
    this.waitingBytes += bytes;
    return new Promise<Release>((resolve, reject) => {
      const waiter: Waiter = {
        bytes,
        grant: () => {
          clearTimeout(waiter.timer);
          this.running += 1;
          resolve(this.releaser());
        },
        refuse: (refusal) => {
          clearTimeout(waiter.timer);
          reject(refusal);
        },
        timer: setTimeout(
          () => {
            const at = this.waiting.indexOf(waiter);
            if (at >= 0) {
              this.waiting.splice(at, 1);
              this.waitingBytes -= waiter.bytes;
              reject(new GateRefusal(TIMEOUT));
            }
          },
          Math.max(0, deadline - now),
        ),
      };
      this.waiting.push(waiter);
    });
  }

  private releaser(): Release {
    let released = false;
    const giveBack = (): void => {
      this.running -= 1;
      const next = this.waiting.shift();
      if (next !== undefined) {
        this.waitingBytes -= next.bytes;
        next.grant();
      }
    };
    return (after) => {
      if (released) {
        return;
      }
      released = true;
      if (after === undefined) {
        giveBack();
      } else {
        void after.then(giveBack);
      }
    };
  }

  /** Refuses everything waiting. */
  clear(refusal: GateRefusal): void {
    for (const waiter of this.waiting.splice(0)) {
      this.waitingBytes -= waiter.bytes;
      waiter.refuse(refusal);
    }
  }

  get idle(): boolean {
    return this.running === 0 && this.waiting.length === 0;
  }
}

export interface ContextGateOptions {
  /** How many calls the plugins of the process run at once: `contextCallsAtOnceFor` the pool. */
  readonly atOnce: number;
  /** Tests narrow these; the console uses the constants. */
  readonly perPlugin?: number | undefined;
  readonly waitingAtMost?: number | undefined;
  readonly bytesWaitingAtMost?: number | undefined;
  readonly now?: (() => number) | undefined;
}

/** The turns of every call on `ctx` in a process: its plugin's first, then the process's. */
export class ContextGate {
  private readonly all: Turns;
  private readonly plugins = new Map<string, Turns>();
  private readonly perPlugin: number;
  private readonly waitingAtMost: number;
  private readonly bytesWaitingAtMost: number;
  private readonly now: () => number;

  constructor(options: ContextGateOptions) {
    this.perPlugin = options.perPlugin ?? CONTEXT_CALLS_AT_ONCE;
    this.waitingAtMost = options.waitingAtMost ?? CONTEXT_CALLS_WAITING_AT_MOST;
    this.bytesWaitingAtMost = options.bytesWaitingAtMost ?? CONTEXT_BYTES_WAITING_AT_MOST;
    this.now = options.now ?? Date.now;
    // Every call waiting here holds a turn of its plugin already: the plugins bound this wait.
    this.all = new Turns(
      Math.max(1, options.atOnce),
      Number.POSITIVE_INFINITY,
      UNAVAILABLE,
      Number.POSITIVE_INFINITY,
    );
  }

  /**
   * The turns a call of `plugin` on `member` needs, by its call's `deadline`, its arguments
   * coming to `bytes`; refused with `plugin.too_many` when the plugin keeps as many waiting as
   * it may, or as much, with `plugin.timeout` when the deadline comes first.
   */
  async enter(plugin: string, member: string, deadline: number, bytes = 0): Promise<Release> {
    let own = this.plugins.get(plugin);
    if (own === undefined) {
      own = new Turns(
        this.perPlugin,
        this.waitingAtMost,
        {
          code: "plugin.too_many",
          message: `the plugin has as many calls on ctx waiting as it may (${this.waitingAtMost}, or ${this.bytesWaitingAtMost} bytes of arguments); the next waits until fewer do`,
        },
        this.bytesWaitingAtMost,
      );
      this.plugins.set(plugin, own);
    }
    const releaseOwn = await own.take(deadline, this.now(), bytes);
    if (ELSEWHERE.has(member)) {
      return releaseOwn;
    }
    let releaseAll: Release;
    try {
      releaseAll = await this.all.take(deadline, this.now());
    } catch (error) {
      releaseOwn();
      throw error;
    }
    return (after) => {
      releaseAll();
      releaseOwn(after);
    };
  }

  /** Refuses what of a plugin waits, its host gone; what runs gives its turns back as it ends. */
  drop(plugin: string): void {
    const own = this.plugins.get(plugin);
    own?.clear(new GateRefusal(UNAVAILABLE));
    if (own?.idle === true) {
      this.plugins.delete(plugin);
    }
  }
}
