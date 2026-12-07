import type { Database } from "../db/client.js";
import { putAwayMonths } from "../db/queries/transcript.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";

const DAY_MS = 86_400_000;

/**
 * Puts away the months of the transcript that are past (ADR-0230): a month whose sessions all
 * ended `afterDays` ago, or, left open, were last heard from as long ago (ADR-0231), a month
 * that ended as long ago, has its partitions detached, as deploy/README.md has an operator do by hand. Nothing is
 * deleted: the tables stay in the database and the bucket's objects under the month's prefix,
 * for whoever keeps them. Every process may run it: a month put away is put away once. The
 * worker runs it on a schedule, and so does the `api` role when told to carry the worker's work
 * itself.
 */
export class TranscriptArchivist {
  readonly #database: Database;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #afterDays: number;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly clock: Clock;
    readonly logger: Logger;
    /** How many days after its last session ended a month is put away; thirty at the least. */
    readonly afterDays: number;
  }) {
    this.#database = options.database;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#afterDays = options.afterDays;
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.#running = this.#running.then(async () => {
      try {
        const before = new Date(this.#clock.now().getTime() - this.#afterDays * DAY_MS);
        const months = await putAwayMonths(this.#database, { before });
        if (months.length > 0) {
          this.#logger.info(
            { months, afterDays: this.#afterDays },
            "months of the transcript were put away",
          );
        }
      } catch (error) {
        this.#logger.warn({ err: error }, "months of the transcript were not put away");
      }
    });
    return this.#running;
  }

  start(intervalMs: number): void {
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
