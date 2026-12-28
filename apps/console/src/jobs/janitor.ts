import { NOTIFICATIONS_KEPT_DAYS } from "@skillcdn/console/api";
import { PLUGIN_EVENT_DAYS, PLUGIN_EVENTS_KEPT } from "@skillcdn/console/plugin";
import type { Database } from "../db/client.js";
import { deleteExpiredConnectRequests } from "../db/queries/connect.js";
import { finishErasure, unfinishedErasures } from "../db/queries/erasure.js";
import { deleteNotificationsBefore } from "../db/queries/notifications.js";
import { sweepPluginEvents } from "../db/queries/plugin-board.js";
import { sweepSessions } from "../db/queries/sessions.js";
import { deleteExpiredTokens } from "../db/queries/tokens.js";
import type { Logger } from "../logger.js";
import { deleteExpiredUploads } from "../plugins/records.js";
import type { BlobStore } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";

/** How many erasures a pass goes on with, and how many sessions of each: the rest is the next pass's. */
const ERASURES_A_PASS = 20;
const ERASED_SESSIONS_A_PASS = 200;

/**
 * Removes what time has ended: tokens and connection requests past their end, the sessions past
 * theirs, which it marks as past sign-ins first where the deployment keeps a history of them and
 * removes once that history is over (ADR-0256), and
 * the notifications older than a member's list keeps (ADR-0157), whose record is the feed. None of it is needed for correctness,
 * since every read checks the time itself; this only keeps the tables from growing.
 *
 * And it finishes what an erasure left (ADR-0352), which is needed: the sessions of an erased
 * agent account that the request did not reach, or that a store refused, and whatever a request
 * under way wrote for a member while they were erased. An erasure waits for nobody to ask
 * again; it waits for this pass.
 *
 * Every process may run it: deleting twice deletes once. The worker runs it on a schedule, and
 * so does the `api` role when told to carry the worker's work itself.
 */
export class Janitor {
  readonly #database: Database;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #sessionHistoryMs: number;
  readonly #blobs: () => Promise<BlobStore>;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly clock: Clock;
    readonly logger: Logger;
    /** How many days a session that ended is kept as a past sign-in; 0 keeps none. */
    readonly sessionHistoryDays: number;
    /** Where the bytes of files are, asked for when an erasure has records to remove. */
    readonly blobs: () => Promise<BlobStore>;
  }) {
    this.#database = options.database;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#sessionHistoryMs = options.sessionHistoryDays * 86_400_000;
    this.#blobs = options.blobs;
  }

  /** What erasures left to remove; a failure of one is the next pass's work, and holds no other back. */
  async #finishErasures(): Promise<void> {
    try {
      const now = this.#clock.now();
      const unfinished = await unfinishedErasures(this.#database, {
        now,
        atMost: ERASURES_A_PASS,
      });
      if (unfinished.length === 0) {
        return;
      }
      const blobs = await this.#blobs();
      let sessions = 0;
      for (const personId of unfinished) {
        try {
          const finished = await finishErasure(this.#database, blobs, {
            personId,
            now,
            atMost: ERASED_SESSIONS_A_PASS,
          });
          sessions += finished.sessions;
        } catch (error) {
          // The id alone: nothing of who the member was is logged.
          this.#logger.warn(
            { err: error, subject: personId },
            "an erased member's records were not all removed",
          );
        }
      }
      if (sessions > 0) {
        this.#logger.info({ sessions }, "the records of erased members were removed");
      }
    } catch (error) {
      this.#logger.warn({ err: error }, "what erasures left was not removed");
    }
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.#running = this.#running.then(async () => {
      try {
        const now = this.#clock.now();
        const { expired: sessionsExpired, removed: sessions } = await sweepSessions(
          this.#database,
          now,
          this.#sessionHistoryMs,
        );
        const tokens = await deleteExpiredTokens(this.#database, now);
        const requests = await deleteExpiredConnectRequests(this.#database, now);
        const uploads = await deleteExpiredUploads(this.#database, now);
        const pluginEvents = await sweepPluginEvents(this.#database, {
          before: new Date(now.getTime() - PLUGIN_EVENT_DAYS * 86_400_000),
          keep: PLUGIN_EVENTS_KEPT,
        });
        const notifications = await deleteNotificationsBefore(
          this.#database,
          new Date(now.getTime() - NOTIFICATIONS_KEPT_DAYS * 86_400_000),
        );
        if (
          sessions > 0 ||
          sessionsExpired > 0 ||
          tokens > 0 ||
          requests > 0 ||
          uploads > 0 ||
          pluginEvents > 0 ||
          notifications > 0
        ) {
          this.#logger.info(
            {
              sessions,
              sessionsExpired,
              tokens,
              requests,
              uploads,
              pluginEvents,
              notifications,
            },
            "what time has ended was removed",
          );
        }
      } catch (error) {
        this.#logger.warn({ err: error }, "what time has ended was not removed");
      }
      await this.#finishErasures();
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
