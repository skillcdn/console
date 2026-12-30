import { performance } from "node:perf_hooks";
import { isWriterId, wakeTextOf } from "@skillcdn/console/api";
import { and, asc, eq, inArray, isNotNull, isNull, like, ne, or, type SQL, sql } from "drizzle-orm";
import { type BlobStore, BlobStoreError } from "../../ports/blob-store.js";
import { type Database, drizzleOf } from "../client.js";
import {
  agentHosted,
  agentListens,
  agentRunners,
  agentSignals,
  agentWriters,
  messengerAccounts,
  people,
  type TranscriptTables,
  transcriptSessions,
  transcriptTablesNamed,
} from "../schema.js";
import { monthTables } from "./erasure.js";
import { REMOVED_AT_MOST, REMOVED_FOR_MS, removedDigest } from "./outsiders-removed.js";
import type { PersonRecord } from "./people.js";
import {
  ATTACHED,
  attachedMonths,
  findSession,
  type SessionRecord,
  sealIn,
  TranscriptError,
} from "./transcript.js";

// What the console keeps of someone outside the workspace who wrote to its agent accounts at a
// messenger (ADR-0354), and how an administrator removes it, in pieces (ADR-0357). Such a
// person has no row here to be erased as: what there is of them is the id their messenger gives
// their account, in an account's word of a writer and in a day's counts, and their words, in
// the wakes a wake source raised and in the events of an agent account's transcript. All of it
// is found by that id, in a text no index serves: so every wake and every event is read once,
// a page at a time, and a call reads as many pages as its time allows.

/** What a wake says once what it carried was removed: one line of the console's own, which names nobody. */
export const REMOVED_WAKE = wakeTextOf([
  {
    says: "What this wake carried was removed by an administrator, at the request of whoever wrote it at the messenger",
  },
]);

/** Why an event of the transcript was sealed by such a removal: a line that names nobody. */
export const REMOVED_REASON = "Removed at the request of whoever wrote it at a messenger.";

/** How many wakes or events one statement reads: a small part of what a statement's time allows. */
const PAGE = 1000;
/** How long a call goes on before it answers what it did and where the next goes on. */
const CALL_MS = 5000;
/** How many events are read from the store, and sealed, between two looks at the clock. */
const AT_A_TIME = 8;

/**
 * A text names an account where the id stands whole, with no letter or digit on either side.
 * Where an id of that source may hold `.`, `_` or `-`, a run of them beside it makes a longer
 * id where a letter or a digit follows the run: `ab-12345.` at a sentence's end is found, and
 * `ab-12345.x` is another's. Slack's and Discord's hold none, so there the file an agent named
 * after the writer is found by its name, `U0123ABCD.md`.
 * An event's facts are read as JSON, and so is much of what a tool answered: there a line's end
 * is written `\n`, whose letter is none of the id's, so an escape is an edge on the left. So is
 * a byte as an address or a form writes it (`%2F`, and `%252F` written twice), and what a
 * terminal is told of colour, which the record keeps without the character before its bracket
 * (`[1m`, `[m`). The id is one the package's schema read, of those characters alone, so only its
 * dots are escaped.
 */
export const namingPattern = (source: string, writer: string): string => {
  const marks = isWriterId(source, "a.b_c-1") ? "._-" : "";
  const run = marks === "" ? "" : `[${marks}]*`;
  const escapes =
    "\\\\[nrtbf]|\\\\u[0-9A-Fa-f]{4}|%(?:25)*[0-9A-Fa-f]{2}|\\[(?:[0-9;]*[mK]|[0-9][0-9;]*[A-Za-z])";
  return `(^|[^A-Za-z0-9${marks}]|${escapes})${run}${writer.replaceAll(".", "[.]")}${run}([^A-Za-z0-9${marks}]|$)`;
};

/**
 * What a wake of a source says of a conversation or a thread by its id, in a line of the
 * console's own: the command that reads there, which ends the line but for the flags of a
 * runner that works at another console than the default of its machine, and the list of what was
 * written in and not read (`messenger-outsiders.ts`, the gatherings of `slack.ts` and
 * `discord-gather.ts`). A wake whose key names no conversation, as a hand-over of what
 * outsiders wrote does not, says so where it was. Nobody who writes at a messenger writes such
 * a line: the runner begins each of its own with `#`, and each of theirs with `>`
 * (`wakeTextOf`), and says of who wrote the id alone, with no such command.
 */
export const placePattern = (source: string, id: string): string => {
  const place = id.replaceAll(".", "[.]");
  return `(^|\n)# ([^\n]* Read there: console agent messages ${source}:([^ :\n]+:)?${place}(:[^ :\n]+)?( [(-][^\n]*)?|Written in too, [^\n]*[: ]${place}[,. ][^\n]*)(\n|$)`;
};

/**
 * Whether what a store answered is of the one object it was asked for: it is there, and does
 * not hand this one out or let it go, as of one in an archive class or under a lock, or holds
 * other bytes under its hash. Whatever else a store answers says that it is away or not where
 * it should be: a call ends there, and the next goes on from where it stood.
 */
const ofOneObject = (error: unknown): boolean =>
  error instanceof BlobStoreError && (error.kind === "forbidden" || error.kind === "corrupt");

export interface OutsiderErased {
  /**
   * How many of the accounts' words of the writer went: how each takes them (`agent_writers`),
   * and where one said their id as a place it listens at (`agent_listens`).
   */
  readonly words: number;
  /** In how many accounts' counts of a day the writer was named, and is no more. */
  readonly counts: number;
  /** How many wakes lost what they carried. */
  readonly signals: number;
  /** How many events of the transcript were sealed. */
  readonly events: number;
  /**
   * The months of the accounts' transcripts whose tables are no longer in the database, moved
   * elsewhere by whoever keeps it: what they hold is not reached, and theirs to remove there.
   */
  readonly monthsAway: readonly string[];
  /**
   * The long texts this call passed over, by the month they stand in: nobody could say whether
   * one names the writer past the beginning the database keeps, since the store does not hand
   * it out, holds other bytes or none; or one that names them stands still, since the store did
   * not let its bytes go. Each stands unsealed, for the removal to be asked again.
   */
  readonly textsLeft: readonly { readonly month: string; readonly texts: number }[];
  /** Whether something is left to read: the next call goes on from `cursor`. */
  readonly more: boolean;
  readonly cursor?: string;
}

/**
 * Why nothing was removed: the account is one the console knows a member by; the id is one of
 * a conversation; what would go is of the asker's own record; or `cursor` is none of these.
 */
export type OutsiderRefused = "member" | "place" | "own" | "cursor";

/** Where a removal stands: which of its steps, and after which wake or event it goes on. */
type Step =
  | { readonly at: "look-wakes"; readonly after?: WakeKey | undefined }
  | { readonly at: "look-events"; readonly in?: InMonth | undefined }
  | { readonly at: "words" }
  | { readonly at: "wakes"; readonly after?: WakeKey | undefined }
  | { readonly at: "events"; readonly in?: InMonth | undefined };
interface WakeKey {
  readonly personId: string;
  readonly number: number;
}
interface EventKey {
  readonly sessionId: string;
  readonly n: number;
}
/** A month of the transcript, from its beginning or after one of its events. */
interface InMonth {
  readonly month: string;
  readonly after?: EventKey | undefined;
}

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const OF_WAKES = new RegExp(`^(look-wakes|wakes)(?:\\.(${UUID})\\.([0-9]{1,9}))?$`);
const OF_EVENTS = new RegExp(
  `^(look-events|events)(?:\\.([0-9]{4}-[0-9]{2})(?:\\.(${UUID})\\.([0-9]{1,9}))?)?$`,
);

/** A step as the answer's `cursor` says it: read by nobody but the call after. */
function cursorOf(step: Step): string {
  switch (step.at) {
    case "words":
      return step.at;
    case "look-wakes":
    case "wakes":
      return [step.at, ...(step.after ? [step.after.personId, step.after.number] : [])].join(".");
    default: {
      const after = step.in?.after;
      return [
        step.at,
        ...(step.in ? [step.in.month] : []),
        ...(after ? [after.sessionId, after.n] : []),
      ].join(".");
    }
  }
}

/** The step a `cursor` says, or nothing for what no answer said. */
function stepOf(cursor: string): Step | undefined {
  if (cursor === "words") {
    return { at: "words" };
  }
  const wakes = OF_WAKES.exec(cursor);
  if (wakes !== null) {
    const [, at, personId, number] = wakes;
    return {
      at: at as "look-wakes" | "wakes",
      ...(personId === undefined ? {} : { after: { personId, number: Number(number) } }),
    };
  }
  const events = OF_EVENTS.exec(cursor);
  if (events === null) {
    return undefined;
  }
  const [, at, month, sessionId, n] = events;
  return {
    at: at as "look-events" | "events",
    ...(month === undefined
      ? {}
      : {
          in: { month, ...(sessionId === undefined ? {} : { after: { sessionId, n: Number(n) } }) },
        }),
  };
}

/**
 * Removes what the console keeps of a writer outside the workspace, by the wake source they
 * wrote through and the account its messenger gives them:
 *
 * - every agent account's word of them, one that said their id as a place it listens at among
 *   them, and each account's runner reads its words again;
 * - their id among who wrote most in the day's counts a runner last said, and for two days
 *   after from what any runner of the workspace says of that source: a machine counts by the
 *   id until the day turns, so each runner's row keeps a digest that stands for them, by which
 *   a runner lets go of what it holds of them too;
 * - what the console keeps for a runner it runs itself (ADR-0380), of that source: the counts,
 *   the places and the moments under their id, which stand here and in no file of a machine;
 * - what every wake of that source that names them carried: the wake stays in its account's
 *   record under its number, with one line in place of its text, so whatever else it carried,
 *   another writer's words gathered beside theirs or a member's message it was read with, goes
 *   from that record too;
 * - every event of an agent account's transcript that names them, in its text, in its facts or
 *   in the name of a file, sealed as an administrator seals one (ADR-0090), by whoever asks:
 *   such a wake as the agent was handed it, and what the agent read, said and did that names
 *   them, its pictures with it. A text too long for the database is read through from the
 *   store; one the store does not hand out is passed over, and counted under its month in the
 *   answer. Every month whose tables are in the database is read, one the console put away and
 *   detached as one that is attached; a month moved out of it is named in the answer.
 *
 * What a member wrote stays, where it names the account too: a signal a member sent or the
 * board raised, and the same in a transcript, an event of a member's word and a wake that no
 * wake source of that name raised.
 *
 * It goes in pieces (ADR-0357): a call does as much as its time allows, each statement within a
 * page, and answers what it removed, whether more is left to read and the `cursor` the next
 * call goes on from. First everything is looked at that would refuse it, with nothing touched;
 * then the words and the runners' rows, in one short transaction that searches nothing, before
 * the wakes and the events, so that a runner lets go of the writer before what it raised is
 * read. A removal that was broken off is asked for again from the beginning: what went is gone,
 * and only a whole pass that found nothing, and left no text, says that nothing is left.
 *
 * Refused where the account is one the console knows a member by (`member`): a member is erased
 * as a member. Refused where the id is a conversation's (`place`), as the keys of that source's
 * wakes say, or a line of the console's own in one (`placePattern`): it would be found in every
 * wake raised there, members' among them, and in every hand-over that names it. An account's
 * word of where it listens says nothing of that, since anything may be said there, a writer's
 * id among it. Refused too where any of it is the asker's own record
 * (`own`): an agent account that administers does not take from what its supervisors read of
 * it, and no statement here that takes from a wake or an event reaches the asker's own,
 * whatever a `cursor` says. Asked again it finds what was written since. Nothing here records
 * the id: the answer is counts, and the months it did not reach.
 */
export async function eraseOutsider(
  database: Database,
  blobs: BlobStore,
  input: {
    readonly workspaceId: string;
    readonly source: string;
    readonly writer: string;
    readonly by: PersonRecord;
    readonly now: Date;
    /** Where the call before said to go on, the beginning where left out. */
    readonly cursor?: string | undefined;
  },
  bounds: { readonly page?: number; readonly callMs?: number } = {},
): Promise<OutsiderErased | { readonly refused: OutsiderRefused }> {
  const { workspaceId, source, writer, by } = input;
  const page = bounds.page ?? PAGE;
  const callMs = bounds.callMs ?? CALL_MS;
  const db = drizzleOf(database);
  const pattern = namingPattern(source, writer);
  const names = new RegExp(pattern);
  const done = { words: 0, counts: 0, signals: 0, events: 0 };
  let step = input.cursor === undefined ? undefined : stepOf(input.cursor);
  if (input.cursor !== undefined && step === undefined) {
    return { refused: "cursor" };
  }

  const [member] = await db
    .select({ id: messengerAccounts.id })
    .from(messengerAccounts)
    .where(
      and(eq(messengerAccounts.workspaceId, workspaceId), eq(messengerAccounts.account, writer)),
    )
    .limit(1);
  if (member !== undefined) {
    return { refused: "member" };
  }

  const ofWorkspace = db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.workspaceId, workspaceId));
  // A source's name holds no character a pattern reads as more than itself.
  const ofSource = `${source}:%`;
  /** The id found first where it stands at all, which costs a fraction of the pattern. */
  const named = (text: SQL): SQL => sql`(strpos(${text}, ${writer}) > 0 and ${text} ~ ${pattern})`;
  /** Whether a key or a place names the id after the source's name, as a conversation or a thread. */
  const asPlace = (key: SQL): SQL => sql`strpos(':' || ${key} || ':', ${`:${writer}:`}) > 0`;
  /** Whether a wake says the id is a conversation's or a thread's, by its key or in a line of the console's own. */
  const ofPlace = sql`(${asPlace(sql`${agentSignals.key}`)} or (strpos(${agentSignals.text}, ${writer}) > 0 and ${agentSignals.text} ~ ${placePattern(source, writer)}))`;
  const wakesOfSource = and(
    eq(agentSignals.kind, "wake"),
    eq(agentSignals.source, "messenger"),
    like(agentSignals.key, ofSource),
    inArray(agentSignals.personId, ofWorkspace),
  );

  /** The page of wakes after one, by the key they are kept under, and its last where more follow. */
  const pageOfWakes = async (after: WakeKey | undefined) => {
    const key = sql`(${agentSignals.personId}, ${agentSignals.number})`;
    const past =
      after === undefined
        ? undefined
        : sql`${key} > (${after.personId}::uuid, ${after.number}::integer)`;
    const [last] = await db
      .select({ personId: agentSignals.personId, number: agentSignals.number })
      .from(agentSignals)
      .where(past)
      .orderBy(agentSignals.personId, agentSignals.number)
      .offset(page - 1)
      .limit(1);
    return {
      last,
      within: and(
        past,
        last === undefined
          ? undefined
          : sql`${key} <= (${last.personId}::uuid, ${last.number}::integer)`,
      ),
    };
  };
  /** The months the workspace's accounts have a transcript of, the oldest first: a session's row stays, wherever its month went. */
  const months = (
    await db
      .selectDistinct({ month: transcriptSessions.month })
      .from(transcriptSessions)
      .where(inArray(transcriptSessions.personId, ofWorkspace))
      .orderBy(asc(transcriptSessions.month))
  ).map((row) => row.month);
  /**
   * The tables a month's events stand in, nothing where they are not in the database. By the
   * month's own names where they are there, attached or detached, so that a month the worker puts
   * away while it is read is read on; and through the parents where a month is attached in
   * tables its operator named.
   */
  const tablesOf = async (month: string): Promise<TranscriptTables | undefined> => {
    const own = await monthTables(database, month);
    if (own !== undefined) {
      return transcriptTablesNamed(own);
    }
    return (await attachedMonths(database)).has(month) ? ATTACHED : undefined;
  };
  /** Where the reading of the events goes on, from a month on: nothing once every month was read. */
  const standing = async (from: InMonth | undefined) => {
    for (const month of months) {
      if (from !== undefined && month < from.month) {
        continue;
      }
      const tables = await tablesOf(month);
      if (tables !== undefined) {
        return { month, tables, after: from?.month === month ? from.after : undefined };
      }
    }
    return undefined;
  };
  type Standing = NonNullable<Awaited<ReturnType<typeof standing>>>;
  /** The month after one, from its beginning. */
  const monthAfter = (month: string): InMonth | undefined => {
    const next = months.find((one) => one > month);
    return next === undefined ? undefined : { month: next };
  };

  /** The page of a month's events after one, as `pageOfWakes`. */
  const pageOfEvents = async ({ month, tables: { events }, after }: Standing) => {
    const key = sql`(${events.sessionId}, ${events.n})`;
    const past = and(
      eq(events.month, month),
      after === undefined
        ? undefined
        : sql`${key} > (${after.sessionId}::uuid, ${after.n}::integer)`,
    );
    const [last] = await db
      .select({ sessionId: events.sessionId, n: events.n })
      .from(events)
      .where(past)
      .orderBy(events.sessionId, events.n)
      .offset(page - 1)
      .limit(1);
    return {
      last,
      within: and(
        past,
        last === undefined
          ? undefined
          : sql`${key} <= (${last.sessionId}::uuid, ${last.n}::integer)`,
      ),
    };
  };
  /** What a page of events holds that names the writer, or may past the beginning the database keeps. */
  const eventsAmong = (events: TranscriptTables["events"], within: SQL | undefined, whose: SQL) => {
    const eventNamed = sql<boolean>`(${named(sql`${events.text}`)} or ${named(sql`${events.data}::text`)} or ${named(sql`${events.files}::text`)})`;
    return db
      .select({
        month: events.month,
        sessionId: events.sessionId,
        n: events.n,
        personId: events.personId,
        named: eventNamed,
        sha256: events.textSha256,
      })
      .from(events)
      .where(
        and(
          within,
          whose,
          inArray(events.personId, ofWorkspace),
          isNull(events.sealedAt),
          // A member's word to the agent is the member's, and so is a wake of the board's, the
          // schedule's or another source's: of the wakes, those of this source alone.
          ne(events.kind, "person"),
          or(
            ne(events.kind, "wake"),
            and(
              sql`${events.data}->>'source' = 'messenger'`,
              sql`${events.data}->>'key' like ${ofSource}`,
            ),
          ),
          // One whose text is kept by its beginning alone is read whole from the store.
          or(eventNamed, isNotNull(events.textSha256)),
        ),
      )
      .orderBy(events.sessionId, events.n);
  };
  type Found = Awaited<ReturnType<typeof eventsAmong>>[number];
  /**
   * The whole of a long text: the store's, or the month's own table of bytes, which the store
   * reaches only while the month is attached. Nothing where nobody has it to read.
   */
  const wholeText = async (kept: TranscriptTables["blobs"], month: string, sha256: string) => {
    let stored: Uint8Array | undefined;
    try {
      stored = await blobs.get(sha256, { transcript: month });
    } catch (error) {
      if (!ofOneObject(error)) {
        throw error;
      }
    }
    if (stored !== undefined) {
      return Buffer.from(stored).toString("utf8");
    }
    const [row] = await db
      .select({ bytes: kept.bytes })
      .from(kept)
      .where(and(eq(kept.month, month), eq(kept.sha256, sha256)))
      .limit(1);
    return row === undefined ? undefined : Buffer.from(row.bytes).toString("utf8");
  };
  /** The long texts passed over, by month. */
  const left = new Map<string, number>();
  /**
   * Counts an event's long text as passed over, unless the event was sealed meanwhile, its bytes
   * with it: a seal takes the bytes before it stands, so one under way is waited for.
   */
  const leave = async (events: TranscriptTables["events"], event: Found): Promise<void> => {
    const [still] = await db
      .select({ n: events.n })
      .from(events)
      .where(
        and(
          eq(events.month, event.month),
          eq(events.sessionId, event.sessionId),
          eq(events.n, event.n),
          isNull(events.sealedAt),
        ),
      )
      .limit(1)
      .for("update");
    if (still !== undefined) {
      left.set(event.month, (left.get(event.month) ?? 0) + 1);
    }
  };
  /** Of some events, those that name the writer: by what the database holds, or by the whole text. */
  const naming = async (tables: TranscriptTables, some: readonly Found[]): Promise<Found[]> => {
    const read = await Promise.all(
      some.map(async (event) => {
        if (event.named || event.sha256 === null) {
          return event.named;
        }
        const text = await wholeText(tables.blobs, event.month, event.sha256);
        return text === undefined ? undefined : text.includes(writer) && names.test(text);
      }),
    );
    for (const [index, event] of some.entries()) {
      if (read[index] === undefined) {
        await leave(tables.events, event);
      }
    }
    return some.filter((_, index) => read[index] === true);
  };

  /** The sessions sealed in, by their ids: a session's events follow one another. */
  const sessions = new Map<string, SessionRecord | undefined>();
  const seal = async (tables: TranscriptTables, event: Found): Promise<void> => {
    if (!sessions.has(event.sessionId)) {
      sessions.clear();
      sessions.set(event.sessionId, await findSession(database, event.personId, event.sessionId));
    }
    const session = sessions.get(event.sessionId);
    if (session === undefined) {
      return;
    }
    try {
      const sealed = await sealIn(database, blobs, tables, {
        session,
        n: event.n,
        by,
        reason: REMOVED_REASON,
        now: input.now,
      });
      // One another removal sealed meanwhile is that one's to count.
      done.events += sealed ? 1 : 0;
    } catch (error) {
      // The bytes go with the seal or neither does: what the store does not let go stands. An
      // event that went meanwhile is none to seal.
      if (ofOneObject(error)) {
        await leave(tables.events, event);
      } else if (!(error instanceof TranscriptError)) {
        throw error;
      }
    }
  };

  /** The months whose tables are not in the database: said with every answer, as they stand now. */
  const monthsAway = async (): Promise<string[]> => {
    const away: string[] = [];
    for (const month of months) {
      if ((await tablesOf(month)) === undefined) {
        away.push(month);
      }
    }
    return away;
  };
  const textsLeft = (): { month: string; texts: number }[] =>
    [...left]
      .map(([month, texts]) => ({ month, texts }))
      .sort((a, b) => (a.month < b.month ? -1 : 1));

  const began = performance.now();
  const timeIsUp = (): boolean => performance.now() - began >= callMs;

  /** Does one piece, and answers the step after it: nothing once everything was read. */
  const doOne = async (
    now: Step,
  ): Promise<Step | undefined | { readonly refused: OutsiderRefused }> => {
    if (now.at === "look-wakes") {
      const { last, within } = await pageOfWakes(now.after);
      const [found] = await db
        .select({ place: sql<boolean>`${ofPlace}` })
        .from(agentSignals)
        .where(
          and(
            within,
            wakesOfSource,
            or(ofPlace, and(eq(agentSignals.personId, by.id), named(sql`${agentSignals.text}`))),
          ),
        )
        // A conversation's id is said as one, whoever's record names it.
        .orderBy(sql`1 desc`)
        .limit(1);
      if (found !== undefined) {
        return { refused: found.place ? "place" : "own" };
      }
      return last === undefined ? { at: "look-events" } : { at: "look-wakes", after: last };
    }
    if (now.at === "look-events") {
      // Of the asker's own record alone: whoever has none here is done at once.
      const [own] = await db
        .select({ personId: agentRunners.personId })
        .from(agentRunners)
        .where(eq(agentRunners.personId, by.id));
      if (own === undefined) {
        return { at: "words" };
      }
      const month = await standing(now.in);
      if (month === undefined) {
        return { at: "words" };
      }
      const { events } = month.tables;
      const { last, within } = await pageOfEvents(month);
      const found = await eventsAmong(events, within, eq(events.personId, by.id));
      for (let from = 0; from < found.length; from += AT_A_TIME) {
        if ((await naming(month.tables, found.slice(from, from + AT_A_TIME))).length > 0) {
          return { refused: "own" };
        }
      }
      const next =
        last === undefined ? monthAfter(month.month) : { month: month.month, after: last };
      return next === undefined ? { at: "words" } : { at: "look-events", in: next };
    }
    if (now.at === "words") {
      const went = await removeWords();
      done.words += went.words;
      done.counts += went.counts;
      return { at: "wakes" };
    }
    if (now.at === "wakes") {
      const { last, within } = await pageOfWakes(now.after);
      const went = await db
        .update(agentSignals)
        .set({ text: REMOVED_WAKE })
        .where(
          and(
            within,
            wakesOfSource,
            ne(agentSignals.personId, by.id),
            sql`not ${ofPlace}`,
            named(sql`${agentSignals.text}`),
          ),
        )
        .returning({ number: agentSignals.number });
      done.signals += went.length;
      return last === undefined ? { at: "events" } : { at: "wakes", after: last };
    }
    const month = await standing(now.in);
    if (month === undefined) {
      return undefined;
    }
    const { events } = month.tables;
    const { last, within } = await pageOfEvents(month);
    const found = await eventsAmong(events, within, ne(events.personId, by.id));
    for (let from = 0; from < found.length; from += AT_A_TIME) {
      const some = found.slice(from, from + AT_A_TIME);
      for (const event of await naming(month.tables, some)) {
        await seal(month.tables, event);
      }
      // A page that has much to seal is left in its middle, after what was read of it.
      const latest = some.at(-1);
      if (latest !== undefined && from + AT_A_TIME < found.length && timeIsUp()) {
        const { sessionId, n } = latest;
        return { at: "events", in: { month: month.month, after: { sessionId, n } } };
      }
    }
    const next = last === undefined ? monthAfter(month.month) : { month: month.month, after: last };
    return next === undefined ? undefined : { at: "events", in: next };
  };

  /**
   * The words of the writer and their place in the day's counts, with every runner's row held
   * for as long as it takes to write them: nothing is searched for meanwhile, so that no
   * heartbeat waits on a search. Each runner reads its account's words again, as after a word
   * of its own, and with them whom it is to let go of, from this moment: asked again, it lets
   * go again, of what they wrote since.
   */
  const removeWords = () =>
    db.transaction(async (tx) => {
      const words = await tx
        .delete(agentWriters)
        .where(
          and(
            eq(agentWriters.source, source),
            eq(agentWriters.writer, writer),
            inArray(agentWriters.personId, ofWorkspace),
          ),
        )
        .returning({ personId: agentWriters.personId });
      // Said by an account as a place it listens at, a writer's id is as much its word of them.
      const places = await tx
        .delete(agentListens)
        .where(
          and(
            eq(agentListens.source, source),
            inArray(agentListens.personId, ofWorkspace),
            asPlace(sql`${agentListens.place}`),
          ),
        )
        .returning({ personId: agentListens.personId });
      const runners = await tx
        .select({
          personId: agentRunners.personId,
          sources: agentRunners.sources,
          removed: agentRunners.outsideRemoved,
        })
        .from(agentRunners)
        .where(inArray(agentRunners.personId, ofWorkspace))
        .orderBy(agentRunners.personId)
        .for("update");
      const digest = removedDigest(source, writer);
      const until = new Date(input.now.getTime() + REMOVED_FOR_MS).toISOString();
      let counts = 0;
      for (const runner of runners) {
        // Whoever else stands removed still, and they among them from now.
        const standing = (runner.removed ?? []).filter(
          (one) => Date.parse(one.until) > input.now.getTime() && one.digest !== digest,
        );
        let named = false;
        const sources = (runner.sources ?? []).map((one) => {
          if (one.name !== source || one.outside === undefined) {
            return one;
          }
          const most = one.outside.most.filter((each) => each.writer !== writer);
          if (most.length === one.outside.most.length) {
            return one;
          }
          named = true;
          return { ...one, outside: { ...one.outside, most } };
        });
        counts += named ? 1 : 0;
        await tx
          .update(agentRunners)
          .set({
            ...(named ? { sources } : {}),
            outsideRemoved: [...standing, { digest, until }].slice(-REMOVED_AT_MOST),
            listens: sql`${agentRunners.listens} + 1`,
            updatedAt: input.now,
          })
          .where(eq(agentRunners.personId, runner.personId));
      }
      // One that runs writes over this with what it holds, and lets go of them by the digest;
      // one that rests or waits for something may do neither for longer than that is said.
      await tx
        .update(agentHosted)
        .set({
          kept: sql`jsonb_set(${agentHosted.kept}, array[${source}]::text[], (
            select coalesce(jsonb_agg(pair order by n), '[]'::jsonb)
            from jsonb_array_elements(${agentHosted.kept} -> ${source}::text) with ordinality as one(pair, n)
            where not (pair ->> 0 ~ ${pattern} or pair ->> 1 ~ ${pattern})))`,
          updatedAt: input.now,
        })
        .where(
          and(
            inArray(agentHosted.personId, ofWorkspace),
            sql`strpos((${agentHosted.kept} -> ${source}::text)::text, ${writer}) > 0`,
          ),
        );
      return { words: words.length + places.length, counts };
    });

  step ??= { at: "look-wakes" };
  for (;;) {
    const next = await doOne(step);
    if (next === undefined) {
      return { ...done, monthsAway: await monthsAway(), textsLeft: textsLeft(), more: false };
    }
    if ("refused" in next) {
      return next;
    }
    step = next;
    if (timeIsUp()) {
      return {
        ...done,
        monthsAway: await monthsAway(),
        textsLeft: textsLeft(),
        more: true,
        cursor: cursorOf(step),
      };
    }
  }
}
