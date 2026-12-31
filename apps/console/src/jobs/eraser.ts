import type { Database } from "../db/client.js";
import { goOnWithErasure, nextErasure } from "../db/queries/erasure.js";
import { beginErasureDue, letLateOnesWait } from "../db/queries/erasure-waits.js";
import type { Logger } from "../logger.js";
import type { BlobStore } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";

/** How often a pass begins: an erasure the request did not end goes on within this. */
export const ERASER_INTERVAL_MS = 60_000;
/** How long a pass goes on beginning steps: what it did not reach is the next one's. */
const PASS_MS = 60_000;

/**
 * Begins the erasures whose day has come (ADR-0406), and goes on with those that are under way
 * (ADR-0352) until nothing of them is left: what the request that erased a member did not reach
 * in its few seconds, what a store refused, and what a request under way wrote for the member
 * meanwhile. An erasure waits for nobody to ask again; it waits for this pass.
 *
 * A job of its own, since one member's erasure may take many minutes and nothing else is to wait
 * for it: a pass is bounded by time, begun without being awaited, and takes up the erasure that
 * waited longest first, so that a large one holds back no other. Any number of processes may run
 * it: each step holds its erasure for as long as the step takes, and whoever meets it held goes
 * on with the next. The worker runs it, and so does the `api` role when told to carry the
 * worker's work itself.
 */
export class Eraser {
  readonly #database: Database;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #blobs: () => Promise<BlobStore>;
  readonly #passMs: number;
  readonly #begins: boolean;
  readonly #closing = new AbortController();
  #timer: ReturnType<typeof setInterval> | undefined;
  #pass: Promise<void> | undefined;

  constructor(options: {
    readonly database: Database;
    readonly clock: Clock;
    readonly logger: Logger;
    /** Where the bytes of files are, asked for when an erasure has records to remove. */
    readonly blobs: () => Promise<BlobStore>;
    readonly passMs?: number | undefined;
    /**
     * Whether an erasure whose day has come is begun, as it is where left out; not where the
     * workspace is served to nobody, whose time stands still (ADR-0407), and nobody could call
     * it off.
     */
    readonly begins?: boolean | undefined;
  }) {
    this.#database = options.database;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#blobs = options.blobs;
    this.#passMs = options.passMs ?? PASS_MS;
    this.#begins = options.begins ?? true;
  }

  /** Begins what is due, each once a pass: one that fails keeps no other waiting, and is the next pass's again. */
  async #begin(signal: AbortSignal): Promise<void> {
    const passed: string[] = [];
    try {
      await letLateOnesWait(this.#database, this.#clock.now());
    } catch (error) {
      this.#logger.warn({ err: error }, "whose erasure is late could not be read");
      return;
    }
    for (let due = true; due && !signal.aborted; ) {
      const before = passed.length;
      try {
        const begun = await beginErasureDue(this.#database, {
          now: this.#clock.now(),
          passed,
          begins: (personId) => passed.push(personId),
        });
        due = begun !== undefined;
        if (typeof begun === "object" && begun.now) {
          this.#logger.info(
            { subject: begun.person.id },
            "a member was erased, as was asked for seven days before",
          );
        }
      } catch (error) {
        this.#logger.warn(
          { err: error, subject: passed[before] },
          "an erasure whose day has come could not begin; the next pass begins it",
        );
        // Of nobody, where the database did not say who is due: it is not asked again in this pass.
        due = passed.length > before;
      }
    }
  }

  async #goOn(): Promise<void> {
    const signal = AbortSignal.any([this.#closing.signal, AbortSignal.timeout(this.#passMs)]);
    if (this.#begins) {
      await this.#begin(signal);
    }
    /** Those this pass went on with, each once: one that a store holds back is not asked again at once. */
    const passed: string[] = [];
    try {
      while (!signal.aborted) {
        const personId = await nextErasure(this.#database, { now: this.#clock.now(), passed });
        if (personId === undefined) {
          return;
        }
        passed.push(personId);
        const { sessions, refusal } = await goOnWithErasure(this.#database, {
          personId,
          now: this.#clock.now(),
          blobs: this.#blobs,
          signal,
        });
        // The id and the count alone: nothing of who the member was is logged.
        if (sessions > 0) {
          this.#logger.info({ subject: personId, sessions }, "an erased member's records went");
        }
        if (refusal !== undefined) {
          this.#logger.warn(
            { err: refusal, subject: personId },
            "an erasure did not get further; the next pass goes on with it",
          );
        }
      }
    } catch (error) {
      this.#logger.warn({ err: error }, "what erasures left was not gone on with");
    }
  }

  /** One pass, or the one under way. Resolves when nothing is left to do now, when its time is up, or when it is given up on. */
  sweep(): Promise<void> {
    if (this.#pass === undefined && !this.#closing.signal.aborted) {
      this.#pass = this.#goOn().finally(() => {
        this.#pass = undefined;
      });
    }
    return this.#pass ?? Promise.resolve();
  }

  /** Begins a pass now, and one at every interval from here on. */
  start(intervalMs: number): void {
    if (this.#timer === undefined) {
      void this.sweep();
      this.#timer = setInterval(() => void this.sweep(), intervalMs);
      this.#timer.unref();
    }
  }

  /** Stops the timer and the pass under way, which ends with the step in hand. */
  async close(): Promise<void> {
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#closing.abort();
    await this.#pass;
  }
}
