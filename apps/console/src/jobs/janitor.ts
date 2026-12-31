import { NOTIFICATIONS_KEPT_DAYS } from "@skillcdn/console/api";
import { PLUGIN_EVENT_DAYS, PLUGIN_EVENTS_KEPT } from "@skillcdn/console/plugin";
import type { Database } from "../db/client.js";
import { deleteExpiredConnectRequests } from "../db/queries/connect.js";
import { deleteNotificationsBefore } from "../db/queries/notifications.js";
import { sweepPluginEvents } from "../db/queries/plugin-board.js";
import { endLinksOver, forgetLinks } from "../db/queries/product-sign-ins.js";
import { sweepSessions } from "../db/queries/sessions.js";
import { deleteExpiredTokens } from "../db/queries/tokens.js";
import type { Logger } from "../logger.js";
import { deleteExpiredUploads } from "../plugins/records.js";
import type { Clock } from "../ports/clock.js";

/**
 * Removes what time has ended: tokens three days past their end, by when their holders were told
 * (ADR-0404), connection requests past theirs, the sessions past theirs, which it marks as past
 * sign-ins first where the deployment keeps a history of them and removes once that history is
 * over (ADR-0256), the link and the code of a product's sign-in that was begun and whose time is
 * over (ADR-0387), and
 * the notifications older than a member's list keeps (ADR-0157), whose record is the feed. None of it is needed for correctness,
 * since every read checks the time itself; this only keeps the tables from growing.
 *
 * Every process may run it: deleting twice deletes once. The worker runs it on a schedule, and
 * so does the `api` role when told to carry the worker's work itself.
 */
export class Janitor {
  readonly #database: Database;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #sessionHistoryMs: number;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly clock: Clock;
    readonly logger: Logger;
    /** How many days a session that ended is kept as a past sign-in; 0 keeps none. */
    readonly sessionHistoryDays: number;
  }) {
    this.#database = options.database;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#sessionHistoryMs = options.sessionHistoryDays * 86_400_000;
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
        const signInsBegun = await endLinksOver(this.#database, now);
        await forgetLinks(this.#database, now);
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
          signInsBegun > 0 ||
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
              signInsBegun,
              pluginEvents,
              notifications,
            },
            "what time has ended was removed",
          );
        }
      } catch (error) {
        this.#logger.warn({ err: error }, "what time has ended was not removed");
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
