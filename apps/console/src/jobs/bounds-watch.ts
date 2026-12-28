import type { Database } from "../db/client.js";
import { noteBoundsNear, workspaceUsageOf } from "../db/queries/usage.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { boundsNear, type Quotas } from "../quotas.js";

/** How often what the workspace holds is counted against what it may. */
export const BOUNDS_WATCH_INTERVAL_MS = 5 * 60_000;

/**
 * Tells a workspace's administrators once when what it holds comes to four fifths of a bound its
 * deployment set (ADR-0365): each pass counts what the workspace holds, and writes one event
 * for a bound that stands near and did not when the pass before looked, which the board's wakes
 * turn into a notification of each administrator. What was near is kept on the workspace's row,
 * so any number of workers may run it and a restart tells nothing twice. The package's own
 * bound on projects holds on every console, so every console is counted, and a console whose
 * deployment set nothing has that one bound to come near.
 */
export class BoundsWatch {
  readonly #database: Database;
  readonly #workspaceId: () => Promise<string>;
  readonly #quotas: Quotas;
  readonly #clock: Clock;
  readonly #logger: Logger;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly workspaceId: () => Promise<string>;
    /** Read as each pass counts: a bound of the workspace's own ends by the clock. */
    readonly quotas: Quotas;
    readonly clock: Clock;
    readonly logger: Logger;
  }) {
    this.#database = options.database;
    this.#workspaceId = options.workspaceId;
    this.#quotas = options.quotas;
    this.#clock = options.clock;
    this.#logger = options.logger;
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.#running = this.#running.then(async () => {
      try {
        const workspaceId = await this.#workspaceId();
        const used = await workspaceUsageOf(this.#database, workspaceId);
        const crossed = await noteBoundsNear(this.#database, {
          workspaceId,
          near: boundsNear(this.#quotas, used),
          now: this.#clock.now(),
        });
        if (crossed.length > 0) {
          this.#logger.info({ bounds: crossed }, "the workspace came near what it may hold");
        }
      } catch (error) {
        this.#logger.warn({ err: error }, "what the workspace holds was not counted");
      }
    });
    return this.#running;
  }

  start(intervalMs: number = BOUNDS_WATCH_INTERVAL_MS): void {
    if (this.#timer === undefined) {
      this.#timer = setInterval(() => void this.sweep(), intervalMs);
      this.#timer.unref();
    }
  }

  /** Stops the timer and waits for a pass that is under way. */
  async close(): Promise<void> {
    clearInterval(this.#timer);
    this.#timer = undefined;
    await this.#running;
  }
}
