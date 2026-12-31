import { MAX_OWN_WAKES_PER_HOUR, moveChange } from "@skillcdn/console/api";
import { packNoteReadableBy } from "../auth/policy.js";
import { againLine, passedLine, stoodLine, zoneOf } from "../comes-again.js";
import type { Database } from "../db/client.js";
import { drizzleOf } from "../db/client.js";
import {
  askAgain,
  callOffMove,
  moveLacks,
  movesPending,
  noteThere,
  standsStill,
} from "../db/queries/agent-moves.js";
import { RunnerError, type SignalInput, sendSignal } from "../db/queries/agent-runners.js";
import { lapseSecretOffers } from "../db/queries/agent-secret-offers.js";
import { changeSettings, SettingsChangedError, settingsOf } from "../db/queries/agent-settings.js";
import {
  dueOwnWakes,
  OwnWakeGone,
  type OwnWakeRecord,
  raiseAgain,
  recountOwnWakes,
  takeOwnWake,
} from "../db/queries/agent-wakes.js";
import { accountsOfAgent } from "../db/queries/agents.js";
import {
  accountsToBrief,
  type BoardTelling,
  begunKey,
  boardTellingsOf,
  boardWakesOf,
  moveWakeCursor,
  noteBriefed,
  noteSecretWarned,
  plateOf,
  secretsEnding,
  takeWakeCursor,
} from "../db/queries/board-wakes.js";
import { settledEnd, unsettledFor } from "../db/queries/event-order.js";
import { type EventRecord, listAllEventsAfter } from "../db/queries/events.js";
import { makeNotification } from "../db/queries/notifications.js";
import { lookForNotices, noteJoined, tellJoined } from "../db/queries/own-notices.js";
import {
  notePackRounded,
  packNotesWaiting,
  packRoundKeeper,
  packRoundsStill,
  recordPackRound,
} from "../db/queries/pack-notes.js";
import type { PersonRecord } from "../db/queries/people.js";
import { forgetTelling, holdTold, noticeToldOf } from "../db/queries/plugin-notices.js";
import { doerOf } from "../db/queries/standing.js";
import { workedOnSince } from "../db/queries/transcript-turns.js";
import { lastOf } from "../db/queries/wake-ends.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import { MemberOutError } from "../errors.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import {
  briefingOf,
  briefingsDue,
  clockIn,
  dayAfter,
  OWN_WAKE_WORDS,
  PACK_ROUND_KEY,
  packRoundDue,
  packRoundNight,
  packRoundWake,
  secretWake,
  WRAP_BRIEFING,
} from "./briefings.js";

/** How often the worker reads the feed for the agent accounts (ADR-0085). */
export const BOARD_WAKES_INTERVAL_MS = 5_000;
/** How many events one pass reads, and how many times it reads on while there are more. */
const BATCH = 100;
const MAX_BATCHES = 10;
/**
 * For how long a batch begins one more of its events: the place in the feed is kept after it, and
 * the server ends a transaction that asks it nothing for thirty seconds, which would keep no place
 * at all and tell the same events pass after pass.
 */
const BATCH_MS = 10_000;
/** How many days before a secret's day its account is told of it. */
export const SECRET_WARNING_DAYS = 30;
/**
 * How many passes in a row may fail at one event before it is passed over: a minute of them,
 * which a database that was away for a moment does not fill and a wake that can never be sent
 * always does.
 */
export const WAKE_TRIES = 12;
/**
 * For how long the feed may stand unsettled before the job says so in the log, and how long it
 * waits before it says so again: a writer that is stuck is ended by the server within thirty
 * seconds, so longer than that is writers that overlap without a gap, or something worse.
 */
export const UNSETTLED_WARNING_MS = 30_000;
const UNSETTLED_WARNING_EVERY_MS = 60_000;
/** How often the job looks for what broke or was mended (ADR-0404). */
const NOTICES_EVERY_MS = 30_000;

/** The day it is in a time zone, as the board writes a day; in UTC where the zone is none or unknown. */
export function dayIn(zone: string | null | undefined, now: Date): string {
  const parts = (timeZone: string): string => {
    const said = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const part = (type: string) => said.find((one) => one.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
  if (zone !== null && zone !== undefined) {
    try {
      return parts(zone);
    } catch {
      // A zone this runtime does not know: the day everyone shares.
    }
  }
  return parts("UTC");
}

/** A member was told of this event already, by a pass that ended before it kept its place. */
class AlreadyTold extends Error {}

/**
 * Whom the board tells (ADR-0157): the worker reads the feed from where
 * it read it to, and makes each member the notification an event means to them, which for an
 * agent account is a wake too, a signal on the account's record made with its notification or
 * not at all. One pass at a time, in whatever process: the place in the feed is the pass's
 * lock. An event is told before the place moves past it, and the place is kept a batch at a
 * time: a pass that ends halfway reads again the batch it was in and tells nobody of the board
 * twice, since a member is told of an event once, and never loses one. Within a pass a member
 * is told once that a task is theirs to begin, however many of its events would say so. What
 * the console wakes every account for of its own accord, a change of the workspace's services,
 * has no notification to be told once by: a pass that failed in the middle of it sends it
 * again to those it had reached, which an agent reads as one. A pass reads no
 * further than the feed's settled end (ADR-0125): an event numbered before another and
 * committed after it is read when it is there, never passed over. An event whose wakes fail
 * pass after pass is passed over after `WAKE_TRIES` of them, with an error in the log that
 * names it, so that one wake that can never be sent does not hold every wake after it.
 */
export class BoardWakes {
  readonly #database: Database;
  readonly #workspaceId: () => Promise<string>;
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #tries: number;
  readonly #batch: number;
  readonly #batchMs: number;
  readonly #unsettledWarningMs: number;
  readonly #ownWakesPerHour: number;
  readonly #organizationPack: string | undefined;
  readonly #upForMs: () => number;
  /** When the job last looked for what broke. */
  #lookedAt: Date | undefined;
  /** When the job last said that the feed stands unsettled, on this process's own clock. */
  #warnedOfUnsettled: number | undefined;
  /** The event the last failed pass stopped at, and how many passes in a row have: kept by this process. */
  #stuck: { readonly event: number; readonly tries: number } | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running: Promise<void> = Promise.resolve();

  constructor(options: {
    readonly database: Database;
    readonly workspaceId: () => Promise<string>;
    readonly clock: Clock;
    readonly logger: Logger;
    /** How many passes in a row may fail at one event before it is passed over; `WAKE_TRIES` when left out. */
    readonly tries?: number | undefined;
    /** How many events a batch reads; `BATCH` when left out. */
    readonly batch?: number | undefined;
    /** For how long a batch begins one more event; `BATCH_MS` when left out. */
    readonly batchMs?: number | undefined;
    /** For how long the feed may stand unsettled before the job says so; `UNSETTLED_WARNING_MS` when left out. */
    readonly unsettledWarningMs?: number | undefined;
    /** How many wakes an account raises for itself within an hour, those kept for later among them; `MAX_OWN_WAKES_PER_HOUR` when left out. */
    readonly ownWakesPerHour?: number | undefined;
    /**
     * The address of the organization's pack, as the notes on it keep it (ADR-0178): the round
     * counts the notes its keeper reads, which the policy decides by it. None where the
     * deployment names no address.
     */
    readonly organizationPack?: string | undefined;
    /**
     * For how long this process has run, before which it tells of no silence (ADR-0405): its own
     * time and not the job's, which a quiet workspace is given anew for each pass.
     */
    readonly upForMs?: (() => number) | undefined;
  }) {
    this.#database = options.database;
    this.#upForMs = options.upForMs ?? (() => performance.now());
    this.#workspaceId = options.workspaceId;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#tries = options.tries ?? WAKE_TRIES;
    this.#batch = options.batch ?? BATCH;
    this.#batchMs = options.batchMs ?? BATCH_MS;
    this.#unsettledWarningMs = options.unsettledWarningMs ?? UNSETTLED_WARNING_MS;
    this.#ownWakesPerHour = options.ownWakesPerHour ?? MAX_OWN_WAKES_PER_HOUR;
    this.#organizationPack = options.organizationPack;
  }

  /** One pass. Resolves when it is done, or given up on: a failed pass is the next one's work. */
  sweep(): Promise<void> {
    this.#running = this.#running.then(async () => {
      try {
        const sent = await this.#pass();
        if (sent > 0) {
          this.#logger.info({ sent }, "agent accounts were woken by the board");
        }
      } catch (error) {
        this.#logger.warn({ err: error }, "the board's wakes were not sent");
      }
    });
    return this.#running;
  }

  async #pass(): Promise<number> {
    const database = this.#database;
    const workspaceId = await this.#workspaceId();
    let sent = 0;
    await this.#notices(workspaceId);
    // Whom this pass told that a task is theirs to begin, or that it was given to them. A task
    // is read as it stands, so the first telling had in it every change written before the
    // pass read it: a later event of the same task, in this batch or the next, says the same
    // to the same member, and is not said again. Kept for the pass and not a batch, since a
    // task written and changed at once may fall either side of a batch's end. What is written
    // while the pass runs is taken for the same act; what the next pass reads is another.
    const begun = new Set<string>();
    // A batch a transaction: the place is taken, the batch's wakes are sent, and the place is
    // kept before the next batch is read. Where an event's wakes fail, the place is kept at the
    // event before it: what was sent for the events before is not sent again.
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const last = batch === MAX_BATCHES - 1;
      // Asked before the place is taken, on a connection of its own: the lock it asks for is
      // never held by the pass. Nothing where this process never saw the feed settle and a
      // writer is under way: the events are the next pass's, and the schedule is still this one's.
      const through = await settledEnd(database, "console");
      this.#sayUnsettled();
      const read = await drizzleOf(database).transaction(async (tx) => {
        const now = this.#clock.now();
        const taken = await takeWakeCursor(tx, workspaceId, now);
        if (taken === undefined) {
          return undefined;
        }
        const settings = await readWorkspaceSettings(database, workspaceId);
        const today = dayIn(settings.timeZone, now);
        let after = taken;
        let woke = 0;
        let failed: { readonly error: unknown; readonly event: EventRecord } | undefined;
        let passedOver = false;
        const events =
          through === undefined
            ? []
            : await listAllEventsAfter(database, workspaceId, after, this.#batch, through);
        let at: EventRecord | undefined;
        const began = performance.now();
        let cut = false;
        try {
          for (const event of events) {
            // One event at least, so that every batch comes further.
            if (at !== undefined && performance.now() - began >= this.#batchMs) {
              cut = true;
              break;
            }
            at = event;
            for (const telling of await boardTellingsOf(database, event, today, begun)) {
              woke += await this.#tell(event, telling, now);
              if (
                telling.taskId !== undefined &&
                (telling.kind === "ready" || telling.kind === "assigned")
              ) {
                begun.add(begunKey(telling.person.id, telling.taskId));
              }
            }
            if (event.kind === "person.joined" && event.actor !== undefined) {
              await noteJoined(database, {
                workspaceId,
                personId: event.actor.id,
                at: event.createdAt,
              });
            }
            // What the console says of its own accord: no notification, and nobody's to turn off.
            for (const wake of await boardWakesOf(database, event)) {
              await sendSignal(database, {
                account: wake.account,
                kind: "wake",
                by: undefined,
                source: wake.source,
                key: wake.key,
                text: wake.text,
                names: [],
                set: undefined,
                now,
              });
              woke += 1;
            }
            after = event.id;
          }
        } catch (error) {
          if (at === undefined) {
            throw error;
          }
          failed = { error, event: at };
        }
        if (failed !== undefined) {
          const tries = this.#stuck?.event === failed.event.id ? this.#stuck.tries + 1 : 1;
          this.#stuck = { event: failed.event.id, tries };
          if (tries >= this.#tries) {
            // A wake that fails every time would hold every wake after it for good. It is
            // passed over, and said where the job's failures are said: nothing of the event but
            // its number and its kind, which is all the log may hold of the board.
            this.#logger.error(
              { err: failed.error, event: failed.event.id, kind: failed.event.kind, tries },
              "an event's wakes failed every time and were passed over",
            );
            after = failed.event.id;
            this.#stuck = undefined;
            failed = undefined;
            passedOver = true;
          }
        }
        if (after !== taken) {
          await moveWakeCursor(tx, workspaceId, after, now);
        }
        // Passed over in the middle of a batch, or cut there: the rest of it is read on from there.
        const more = failed === undefined && (passedOver || cut || events.length === this.#batch);
        if (failed === undefined && (!more || last)) {
          // What the schedule sends, under the same lock: one pass at a time notes a day as sent.
          const scheduled = { now, today, clock: clockIn(settings.timeZone, now) };
          woke += await this.#brief(workspaceId, settings.weekStart, scheduled);
          woke += await this.#warn(workspaceId, scheduled);
          woke += await this.#round(workspaceId, settings.timeZone, scheduled);
          // An offered secret whose days ran out (ADR-0169): its value is gone from the row
          // from here on, whoever reads the account's listing or does not. Nobody is woken.
          await lapseSecretOffers(this.#database, workspaceId, now);
          woke += await this.#own(workspaceId, settings.timeZone, now);
          await this.#move(now);
        }
        return { woke, more, failed };
      });
      if (read === undefined) {
        break;
      }
      sent += read.woke;
      if (read.failed !== undefined) {
        // The place is kept: the pass is given up on here, and the next begins at the event that failed.
        throw read.failed.error;
      }
      if (!read.more) {
        break;
      }
    }
    return sent;
  }

  /**
   * Writes down what broke, what is mended and who came in, for the pass that follows to tell of
   * (ADR-0404), now and then and not in every pass. What fails here is the next look's, and
   * keeps nothing of the board waiting.
   */
  async #notices(workspaceId: string): Promise<void> {
    const now = this.#clock.now();
    if (
      this.#lookedAt !== undefined &&
      Math.abs(now.getTime() - this.#lookedAt.getTime()) < NOTICES_EVERY_MS
    ) {
      return;
    }
    this.#lookedAt = now;
    const database = this.#database;
    try {
      // All but the plugins, of which the process that runs them tells.
      await lookForNotices(database, {
        workspaceId,
        now,
        upForMs: this.#upForMs(),
        failed: ({ key, item }, error) =>
          this.#logger.warn({ err: error, notice: key, item }, "one notice was not kept or told"),
      });
    } catch (error) {
      this.#logger.warn({ err: error }, "what broke and what was mended was not told");
    }
    try {
      await tellJoined(database, { workspaceId, now });
    } catch (error) {
      this.#logger.warn({ err: error }, "who came in was not told");
    }
  }

  /**
   * Tells one member of an event: their notification, and for an agent account the wake that
   * is how it learns of anything, the two made together or neither. How many were woken.
   */
  async #tell(event: EventRecord, telling: BoardTelling, now: Date): Promise<number> {
    const database = this.#database;
    // A plugin's notice may be cleared or closed since its telling was read, by whoever sees it
    // on their front page already: it is looked at again here, and nobody is told of one that is over.
    const notice = event.kind === "plugin.notified" ? noticeToldOf(event) : undefined;
    let over = false;
    const make = async (tx: Parameters<typeof makeNotification>[0], woken: boolean) => {
      over =
        notice !== undefined && !(await holdTold(tx, notice, event.id, telling.person.id, now));
      if (over) {
        return false;
      }
      return makeNotification(tx, {
        workspaceId: event.workspaceId,
        personId: telling.person.id,
        eventId: event.id,
        kind: telling.kind,
        followed: telling.followed,
        woken,
        projectId: telling.projectId,
        taskId: telling.taskId,
        decisionId: telling.decisionId,
        aboutId: telling.aboutId,
        createdAt: event.createdAt,
      });
    };
    // Outside of what was undone with it: they were told nothing, and are told when it stands again.
    const untold = async () => {
      if (notice !== undefined && over) {
        await forgetTelling(database, notice, event, [telling.person.id]);
      }
    };
    if (telling.person.kind !== "agent") {
      await drizzleOf(database).transaction((tx) => make(tx, false));
      await untold();
      return 0;
    }
    try {
      await sendSignal(database, {
        account: telling.person,
        kind: "wake",
        // Who did what woke it, where the board says: the header names them, or the plugin that
        // did it and whom the event names for it alone.
        by:
          event.actor === undefined
            ? undefined
            : { id: event.actor.id, agent: event.agent, plugin: doerOf(event)?.plugin },
        source: "board",
        key: telling.key,
        text: telling.text,
        names: telling.names,
        set: undefined,
        // News that asks nothing of the account begins no turn (ADR-0214).
        waits: telling.waits,
        within: async (tx) => {
          if (!(await make(tx, true))) {
            throw new AlreadyTold();
          }
        },
        now,
      });
      return 1;
    } catch (error) {
      if (error instanceof AlreadyTold) {
        await untold();
        return 0;
      }
      // The account it was for, or the one it is about, was erased since the telling was read
      // (ADR-0352): there is nobody to tell, or nothing to tell of. Where it was whoever did what
      // it tells of, the event is read again in the next pass, and names nobody.
      if (
        error instanceof MemberOutError &&
        (error.personId === telling.person.id || error.personId === telling.aboutId)
      ) {
        return 0;
      }
      throw error;
    }
  }

  /**
   * Says in the log that the feed has stood unsettled for long: events are committed and no
   * moment comes at which no writer is under way, so the wakes, the hooks and the pages read no
   * further (ADR-0125). Nothing is lost, and it ends with the writers; said so that it does not
   * last unseen, once a minute at most.
   */
  #sayUnsettled(): void {
    const unsettled = unsettledFor(this.#database, "console");
    const now = performance.now();
    if (
      unsettled <= this.#unsettledWarningMs ||
      (this.#warnedOfUnsettled !== undefined &&
        now - this.#warnedOfUnsettled < UNSETTLED_WARNING_EVERY_MS)
    ) {
      return;
    }
    this.#warnedOfUnsettled = now;
    this.#logger.warn(
      { seconds: Math.round(unsettled / 1000) },
      "the feed has not settled: its writers overlap without a gap, or one of them is stuck",
    );
  }

  /**
   * The briefings (ADR-0085): to each account whose runner was heard from, at the
   * hours it keeps, once a day each. The day is noted before the next account is looked at, so
   * that a pass that ends halfway sends nobody the same briefing twice. A day's and a week's
   * name the accounts the account holds elsewhere, for it to look at what they were sent
   * (ADR-0211); a wrap does not.
   */
  async #brief(
    workspaceId: string,
    weekStart: string,
    at: { readonly now: Date; readonly today: string; readonly clock: string },
  ): Promise<number> {
    const database = this.#database;
    let sent = 0;
    for (const one of await accountsToBrief(database, workspaceId)) {
      const due = briefingsDue({ ...one, today: at.today, clock: at.clock, weekStart });
      for (const kind of due) {
        const text =
          kind === "wrap"
            ? WRAP_BRIEFING
            : briefingOf(kind, {
                today: at.today,
                ...(await plateOf(database, workspaceId, one.account)),
                // The accounts it holds elsewhere, read when the briefing is written: what its
                // record names that morning is what the day's line names (ADR-0211).
                elsewhere:
                  one.account.handle === undefined
                    ? undefined
                    : {
                        handle: one.account.handle,
                        services: Object.keys(await accountsOfAgent(database, one.account.id)),
                      },
              });
        await noteBriefed(
          database,
          one.account.id,
          kind === "wrap" ? { wrappedOn: at.today } : { briefedOn: at.today },
        );
        await sendSignal(database, {
          account: one.account,
          kind: "wake",
          by: undefined,
          source: "schedule",
          key: kind,
          text,
          names: [],
          set: undefined,
          now: at.now,
        });
        sent += 1;
      }
    }
    return sent;
  }

  /**
   * The moves that were asked for (ADR-0392): each account that said it is ready is moved once
   * what it needs where it goes is there, in the name of whoever asked for it and only while they
   * supervise it. Where it works then its runner is given the first word (`tellMoved`).
   */
  async #move(now: Date): Promise<void> {
    const database = this.#database;
    for (const move of await movesPending(database)) {
      const { account, askedBy } = move;
      try {
        if (!move.stands) {
          await callOffMove(database, { account, now });
          continue;
        }
        if (!move.ready) {
          continue;
        }
        const { settings, revision } = await settingsOf(database, account.id);
        if ((settings.runs === "hosted") === (move.to === "cloud")) {
          await noteThere(database, move, now);
          continue;
        }
        if ((await moveLacks(database, { account, move, settings, now })).length > 0) {
          continue;
        }
        if (move.saidAt !== null && (await workedOnSince(database, account.id, move.saidAt))) {
          await askAgain(database, move, now);
          continue;
        }
        const change = moveChange(settings, move.to, { driver: move.driver });
        if (change === undefined) {
          continue;
        }
        await changeSettings(database, {
          account,
          actor: { id: askedBy.id },
          asAsked: (tx) => standsStill(tx, move),
          change,
          revision,
          now,
        });
      } catch (error) {
        // Said anew since they were read: the next pass goes by what they say then. Whatever else
        // keeps one account where it is holds up neither the others nor the board's wakes.
        if (!(error instanceof SettingsChangedError)) {
          this.#logger.error({ err: error, agent: account.id }, "an account could not be moved");
        }
      }
    }
  }

  /** A wake from the console a month before a secret's day (ADR-0087), once for a value. */
  async #warn(
    workspaceId: string,
    at: { readonly now: Date; readonly today: string },
  ): Promise<number> {
    const database = this.#database;
    const ending = await secretsEnding(
      database,
      workspaceId,
      dayAfter(at.today, SECRET_WARNING_DAYS),
    );
    for (const secret of ending) {
      await noteSecretWarned(database, secret.account.id, secret.name, at.today);
      await sendSignal(database, {
        account: secret.account,
        kind: "wake",
        by: undefined,
        source: "console",
        key: `secret:${secret.name}`,
        text: secretWake(secret.name, secret.expiresOn),
        names: [],
        set: undefined,
        now: at.now,
      });
    }
    return ending.length;
  }

  /**
   * The round of whoever keeps the pack (ADR-0262): once a night at most, within the hours kept
   * for it, while a note is open and the keeper's allowance is not near a limit, and no more
   * than `PACK_ROUND_STILL` in a row since a note was last left or closed. A keeper that is an
   * agent account is woken; a person is told by a notification (ADR-0178), whose night ends
   * where a day starts that nobody set. The notes counted are those the keeper reads, by the
   * policy's one condition, so that no round is raised for a note its keeper cannot list. The moment is noted in the transaction that sends the wake: a pass that ends
   * halfway wakes nobody twice for one night, and notes no night it sent no wake for, which
   * would leave the notes before it waiting for a new one. The notes are counted only within
   * the round's hours on a night not yet raised: every other pass reads the keeper's row and
   * no more.
   */
  async #round(
    workspaceId: string,
    zone: string | null,
    at: { readonly now: Date; readonly today: string; readonly clock: string },
  ): Promise<number> {
    const database = this.#database;
    const round = await packRoundKeeper(database, workspaceId, at.now);
    if (round === undefined) {
      return 0;
    }
    const hours = { roundAt: round.roundAt, dayStart: round.dayStart };
    const night = packRoundNight({ today: at.today, clock: at.clock, ...hours });
    const lastNight =
      round.roundedAt === undefined
        ? undefined
        : packRoundNight({
            today: dayIn(zone, round.roundedAt),
            clock: clockIn(zone, round.roundedAt),
            ...hours,
          });
    if (night === undefined || night === lastNight || round.short) {
      return 0;
    }
    const readable = packNoteReadableBy(round.keeper, round.keeper.id, this.#organizationPack);
    const waiting = await packNotesWaiting(database, workspaceId, round.roundedAt, readable);
    if (waiting.open === 0) {
      return 0;
    }
    // A note left since the last round is a moment after every round: none was raised since.
    const still =
      waiting.fresh > 0
        ? 0
        : await packRoundsStill(database, {
            workspaceId,
            keeper: round.keeper,
            woken: round.woken,
            key: PACK_ROUND_KEY,
            readable,
          });
    if (!packRoundDue({ night, lastNight, open: waiting.open, still, short: round.short })) {
      return 0;
    }
    const noted = round.told ? recordPackRound : notePackRounded;
    if (!round.woken) {
      await drizzleOf(database).transaction((tx) => noted(tx, workspaceId, at.now));
      return 0;
    }
    await sendSignal(database, {
      account: round.keeper,
      kind: "wake",
      by: undefined,
      source: "schedule",
      key: PACK_ROUND_KEY,
      text: packRoundWake(waiting.open, waiting.fresh),
      names: [],
      set: undefined,
      within: (tx) => noted(tx, workspaceId, at.now),
      now: at.now,
    });
    return 1;
  }

  /**
   * The wakes agent accounts kept for themselves whose moment has come (ADR-0145): each raised
   * once, as a signal of the account's record sent by the account, and taken in the
   * transaction that raises it. The hour's bound on an account's own wakes holds here as it
   * does for one raised at once: a wake that is due while the hour is full stays kept, and is
   * raised by a later pass, when the hour has room. One that cannot be raised costs no other.
   * One that comes again (ADR-0397) stays kept and moves to its next time, by the workspace's
   * clock as it is set now.
   */
  async #own(workspaceId: string, timeZone: string | null, now: Date): Promise<number> {
    const database = this.#database;
    const zone = zoneOf(timeZone);
    await recountOwnWakes(database, workspaceId, zone, now);
    /** The accounts whose hour is full: nothing more of theirs is tried in this pass. */
    const full = new Set<string>();
    let raised = 0;
    for (const { account, wake } of await dueOwnWakes(database, workspaceId, now)) {
      if (full.has(account.id)) {
        continue;
      }
      const signal: SignalInput = {
        account,
        kind: "wake",
        by: { id: account.id, ...(wake.agent === undefined ? {} : { agent: wake.agent }) },
        source: "person",
        key: wake.key,
        text: wake.text.length === 0 ? OWN_WAKE_WORDS : wake.text,
        names: [],
        set: undefined,
        perHour: this.#ownWakesPerHour,
        now,
      };
      try {
        if (wake.every !== undefined) {
          raised += (await this.#again(account, wake, wake.every, signal, zone, now)) ? 1 : 0;
          continue;
        }
        await sendSignal(database, {
          ...signal,
          within: (tx) => takeOwnWake(tx, account.id, wake),
        });
        raised += 1;
      } catch (error) {
        if (error instanceof RunnerError) {
          full.add(account.id);
        } else if (!(error instanceof OwnWakeGone)) {
          // Kept as it was, and tried by the next pass: nothing of the wake but that it failed.
          this.#logger.warn({ err: error }, "a wake an account kept for itself was not raised");
        }
      }
    }
    return raised;
  }

  /**
   * Raises a wake that comes again (ADR-0397), its words with the console's line under them: how
   * the last time went is read before the transaction, which raises nothing for a row that is no
   * more as it was read.
   */
  async #again(
    account: PersonRecord,
    wake: OwnWakeRecord,
    every: NonNullable<OwnWakeRecord["every"]>,
    signal: SignalInput,
    zone: string,
    now: Date,
  ): Promise<boolean> {
    const [last] = await lastOf(this.#database, account.id, [wake]);
    return raiseAgain(this.#database, {
      account,
      wake,
      every,
      zone,
      signal: {
        ...signal,
        text: `${signal.text}\n\n${againLine({ key: wake.key, every, zone, last })}`,
      },
      stoodLine: (passed) => stoodLine({ ...passed, zone }),
      passedLine: (when, passed) => passedLine(when, { ...passed, zone }),
      now,
    });
  }

  start(intervalMs: number = BOARD_WAKES_INTERVAL_MS): void {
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
