// How many plugin hosts a process that serves several workspaces has up at once (ADR-0372). A
// host is a process of some fifty megabytes, and a deployment has as many of them to run as it
// has workspaces times plugins, most of them idle: each is started by the first call into it and
// takes a place here, and where every place is taken the host nobody has called for longest is
// ended for the next. A host with a call in it is never ended for another's: whoever finds no
// place waits, and is refused past its wait, so that no workspace pays with its own work for how
// much another asks. No workspace has more than its share of the places, however many plugins it
// has and however fast they are called.
import type { WireError } from "./protocol.js";

/** How long a call waits for a place where every host is at work, whatever its own time is. */
export const HOST_PLACE_WAIT_MS = 10_000;
/** The fewest places a room has: a plugin that calls another has both up at once. */
export const HOST_PLACES_AT_LEAST = 2;

/**
 * What a call is told that found no place. The one value, which whoever delivers a hook or runs
 * a job knows it by: nothing is wrong with the plugin, and its turn comes again.
 */
export const NO_PLACE: WireError = {
  code: "plugin.unavailable",
  message: "as many plugins are at work as this deployment runs at once; try again in a moment",
};

/**
 * What a call is told that was cut off, or not begun, because the process ends its work for the
 * workspace: as little a failure of the plugin's as a place it did not find.
 */
export const WORK_ENDED: WireError = {
  code: "plugin.unavailable",
  message: "the plugin's host was ended with the work it did; try again in a moment",
};

/** Whether a call was refused before the plugin had its turn, or cut off by its own process: it is made again, and no try is counted. */
export function hadNoTurn(error: WireError): boolean {
  return error === NO_PLACE || error === WORK_ENDED;
}

/** A host that has a place: whose it is, whether anything runs in it, and how it is ended. */
export interface Lodger {
  /** The workspace it is for, by which places are shared out. */
  readonly holder: string;
  /** Whether nothing runs in it and nobody waits for it. */
  idle(): boolean;
  /** Ends it for another; resolves once its process is gone. */
  end(): Promise<void>;
}

interface Waiter {
  readonly lodger: Lodger;
  readonly admit: () => void;
  /** Whether a host is being ended to make it a place. */
  making: boolean;
}

export class HostRoom {
  /** How many hosts may be up at once, and how many of them one holder's. */
  readonly atMost: number;
  readonly share: number;
  /** Who has a place, the one used longest ago first. */
  private readonly lodgers = new Set<Lodger>();
  /** Those among them that are being ended, whose places are free once they are gone. */
  private readonly leaving = new Set<Lodger>();
  private readonly waiting: Waiter[] = [];

  constructor(atMost: number) {
    this.atMost = Math.max(HOST_PLACES_AT_LEAST, Math.floor(atMost));
    this.share = Math.max(HOST_PLACES_AT_LEAST, Math.floor(this.atMost / 2));
  }

  /** How many places are taken. */
  get taken(): number {
    return this.lodgers.size;
  }

  /**
   * A place for a host about to be started, now or as one is free, the host used longest ago
   * ended for it: whether it got one within `waitMs`. One that got a place gives it back with
   * `leave` once its process is gone.
   */
  async enter(lodger: Lodger, waitMs: number = HOST_PLACE_WAIT_MS): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const waiter: Waiter = {
        lodger,
        making: false,
        admit: () => {
          clearTimeout(timer);
          this.lodgers.add(lodger);
          resolve(true);
        },
      };
      const timer = setTimeout(() => {
        const at = this.waiting.indexOf(waiter);
        if (at >= 0) {
          this.waiting.splice(at, 1);
          resolve(false);
        }
      }, waitMs);
      this.waiting.push(waiter);
      this.settle();
    });
  }

  /** A host was called: it is the last to be ended for another. */
  used(lodger: Lodger): void {
    if (this.lodgers.delete(lodger)) {
      this.lodgers.add(lodger);
    }
  }

  /** Nothing runs in a host any more: it may be ended for whoever waits. */
  rested(): void {
    if (this.waiting.length > 0) {
      this.settle();
    }
  }

  /** A host's process is gone, whatever ended it: its place is free. */
  leave(lodger: Lodger): void {
    this.leaving.delete(lodger);
    if (this.lodgers.delete(lodger)) {
      this.settle();
    }
  }

  /** Gives whoever waits a place, in the order they came, each that may have one now. */
  private settle(): void {
    for (const waiter of [...this.waiting]) {
      const { holder } = waiter.lodger;
      const own = [...this.lodgers].filter((one) => one.holder === holder);
      const full = own.length >= this.share;
      if (!full && this.lodgers.size < this.atMost) {
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        waiter.admit();
        continue;
      }
      if (waiter.making) {
        continue;
      }
      // Past its own share, a holder's own host makes room for it and nobody else's does.
      const out = (full ? own : [...this.lodgers]).find(
        (one) => !this.leaving.has(one) && one.idle(),
      );
      if (out === undefined) {
        // This one waits; one after it, of a holder with a share left, may still find a place.
        continue;
      }
      waiter.making = true;
      this.leaving.add(out);
      void out
        .end()
        .catch(() => undefined)
        .then(() => {
          waiter.making = false;
          this.leave(out);
        });
    }
  }
}
