import {
  MAX_TRANSCRIPT_FILES_PER_MINUTE,
  type RestAgentSessionInput,
  type RestTranscriptEventInput,
  type SessionEnd,
  type ToolCallsSaid,
  TRANSCRIPT_INLINE_BYTES,
  type TranscriptKind,
} from "@skillcdn/console/api";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { DomainError } from "../../errors.js";
import type { KeptBytes } from "../../picture-bytes.js";
import { type BlobStore, isMonth } from "../../ports/blob-store.js";
import { chainNext, chainStart, eventDigest } from "../../transcript-chain.js";
import {
  NO_WORK,
  signalsForWork,
  signalsIn,
  signalsUnreadIn,
  type WorkedSession,
  workAfter,
  workEnded,
  workKept,
  workShownAnew,
} from "../../transcript-work.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  people,
  type TranscriptTables,
  transcriptBlobs,
  transcriptEvents,
  transcriptFiles,
  transcriptSessions,
} from "../schema.js";
import { AGENTS_CHANNEL, signalsRecorded } from "./agent-runners.js";
import { noteWakesTaken } from "./agent-wakes.js";
import { tellAgent } from "./changes.js";
import { type PersonRecord, personColumns, refuseOut, stillIn, toPerson } from "./people.js";

// The transcript of an agent account's sessions (ADR-0086): the sessions, a row each, which
// stay; their events, whole blocks numbered per session by the runner, appended and never
// changed but by sealing; and the pictures a session hands in. Everything of a session is kept
// under the month it began in, the events and the pictures in partitions of that month and the
// bytes on the month's shelf of the blob store, so that whoever keeps the database moves a
// month alone. Nothing here is an event of the board's feed: what is appended wakes whoever
// watches that session, on the agent accounts' own channel.

/** Arbitrary constant: serializes the making of a month's partitions. */
const MONTHS_LOCK_KEY = 5_434_086;

/** The tables partitioned by month, as the migration made them. */
const MONTHLY_TABLES = ["events", "files", "blobs"] as const;

/** PostgreSQL's code for a row no partition takes: its month is not with the database. */
const NO_PARTITION = "23514";

/** The hour what a runner writes is counted over (ADR-0132). */
const HOUR_MS = 60 * 60_000;

/**
 * How long nothing was heard of a session before what comes next is told to its account's pages
 * (ADR-0332): they say of work under way when it was last heard of from ten minutes on, and what
 * a page shows is read every five minutes where nothing tells of it.
 */
const QUIET_TOLD_MS = 5 * 60_000;

/** How many seconds until what was written at `at` is an hour old: when what was refused may be tried again. */
const secondsUntilOld = (at: Date, now: Date): number =>
  Math.max(1, Math.ceil((at.getTime() + HOUR_MS - now.getTime()) / 1000));

const WORDS = {
  "transcript.session_not_found": "the session was not found",
  "transcript.session_over": "the session is over",
  "transcript.out_of_order": "the events of a batch are numbered in order, none twice",
  "transcript.gap": "the events are numbered one after another",
  "transcript.unknown_file": "an event names a picture that was not handed in to its session",
  "transcript.too_fast": "the session hands in pictures faster than it may",
  "transcript.too_many": "the session took as many events within the hour as one may",
  "transcript.too_many_sessions": "the account began as many sessions within the hour as it may",
  "transcript.away": "the month the session is kept under is not with the database",
  "transcript.event_not_found": "the event was not found",
} as const;

/** What is wrong with what was asked of a transcript. `code` is what the API answers with. */
export class TranscriptError extends DomainError {
  /** For `transcript.gap`: the number the session takes next. */
  readonly expected: number | undefined;
  /** For what an hour's bound refused: in how many seconds the hour has room again. */
  readonly retryAfter: number | undefined;

  constructor(code: keyof typeof WORDS, expected?: number, retryAfter?: number) {
    super(code, WORDS[code]);
    this.expected = expected;
    this.retryAfter = retryAfter;
  }
}

export interface SessionRecord {
  readonly id: string;
  readonly personId: string;
  readonly month: string;
  readonly startedAt: Date;
  readonly endedAt: Date | undefined;
  readonly ended: SessionEnd | undefined;
  readonly product: {
    driver: string;
    name: string;
    version: string | null;
    tried: boolean;
    tools?: ToolCallsSaid | undefined;
  };
  readonly model: string | undefined;
  readonly effort: string | undefined;
  readonly resumed: boolean;
  readonly machine: { name: string; os: string; user: string };
  /** The number of its last event; 0 for none. */
  readonly events: number;
  readonly lastEventAt: Date | undefined;
  /** The numbers of its events that were sealed, in the order they were (ADR-0103). */
  readonly sealed: readonly number[];
}

type SessionRow = typeof transcriptSessions.$inferSelect;

const toSession = (row: SessionRow): SessionRecord => ({
  id: row.id,
  personId: row.personId,
  month: row.month,
  startedAt: row.startedAt,
  endedAt: row.endedAt ?? undefined,
  ended: row.ended ?? undefined,
  product: row.product,
  model: row.model ?? undefined,
  effort: row.effort ?? undefined,
  resumed: row.resumed,
  machine: row.machine,
  events: row.events,
  lastEventAt: row.lastEventAt ?? undefined,
  sealed: row.sealed,
});

export interface TranscriptFileRecord {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly sha256: string;
}

export interface TranscriptEventRecord {
  readonly n: number;
  readonly kind: TranscriptKind;
  readonly at: Date;
  /** The whole text, or its beginning where `whole` says how many bytes the whole is. */
  readonly text: string;
  readonly whole: number | undefined;
  readonly data: Record<string, string | number | boolean | null>;
  readonly files: readonly TranscriptFileRecord[];
  readonly sealed:
    | { readonly by: PersonRecord | undefined; readonly at: Date; readonly reason: string }
    | undefined;
}

/** The month a moment is in, as `2026-11`, by the clock everyone shares. */
export const monthOf = (moment: Date): string => moment.toISOString().slice(0, 7);

/** The month after a month. */
export function monthAfter(month: string): string {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return monthOf(new Date(Date.UTC(year, index, 1)));
}

const NUL = String.fromCodePoint(0);
const REPLACEMENT = String.fromCodePoint(0xfffd);

/**
 * A text as the database keeps one: what the product said, with the two things no text column
 * takes replaced, a NUL and half of a surrogate pair. Everything else stays, control characters
 * among it: it is data, shown as text.
 */
const kept = (text: string): string => text.toWellFormed().replaceAll(NUL, REPLACEMENT);

/** The beginning of a text that fits in `bytes` of UTF-8, cut between characters. */
function beginningOf(encoded: Buffer, bytes: number): string {
  let end = Math.min(bytes, encoded.byteLength);
  // A byte that continues a character is not where one begins.
  while (end > 0 && end < encoded.byteLength && ((encoded[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return encoded.subarray(0, end).toString("utf8");
}

const codeOf = (error: unknown): unknown => {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return undefined;
    }
    if ("code" in at && typeof at.code === "string") {
      return at.code;
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return undefined;
};

/** The months whose partitions this process has seen made, by database: asked once each. */
const made = new WeakMap<Database, Set<string>>();

/**
 * Makes the partitions of the months named where they are not there: of the events, of the
 * pictures, and of the bytes the database's own store keeps. Each is made as a table of its own,
 * shaped as its parent, and attached to it, which takes SHARE UPDATE EXCLUSIVE on the parent: no
 * read or write of the transcript stands in its way, nor what any role holds through the
 * catalog's functions that take a table's number and ask for no right. `create table ...
 * partition of` would take ACCESS EXCLUSIVE, which such a function holds off until its caller's
 * transaction ends (`pg_get_partition_constraintdef` of a partition keeps the parent), a plugin's
 * role among the callers, and which queues every read and write of the transcript behind it while
 * it waits. The new table is empty and nobody else can know it yet: the attach's check of its rows
 * reads none and waits on nobody. Under a lock, since two processes begin a month at the same
 * moment: the second finds the tables there. A month whose table is there and detached is left
 * as it was left, put away by the console or by its operator.
 */
export async function ensureMonths(database: Database, months: readonly string[]): Promise<void> {
  const seen = made.get(database) ?? new Set<string>();
  made.set(database, seen);
  const missing = months.filter((month) => !seen.has(month));
  if (missing.length === 0) {
    return;
  }
  for (const month of missing) {
    if (!isMonth(month)) {
      throw new Error("a partition of the transcript is named by a month");
    }
  }
  const wanted = missing.flatMap((month) =>
    MONTHLY_TABLES.map((table) => ({ month, table, name: `${table}_${month.replace("-", "_")}` })),
  );
  await drizzleOf(database).transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${MONTHS_LOCK_KEY})`);
    const there = await tx.execute<{ name: string }>(sql`
      select c.relname as name from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'transcript' and c.relname in (${sql.join(
        wanted.map(({ name }) => sql`${name}`),
        sql`, `,
      )})`);
    const found = new Set(there.rows.map((row) => row.name));
    for (const { month, table, name } of wanted) {
      if (found.has(name)) {
        continue;
      }
      // The names are a constant and a month checked above, never input.
      await tx.execute(
        sql.raw(`create table "transcript"."${name}" (like "transcript"."${table}" including all)`),
      );
      await tx.execute(
        sql.raw(
          `alter table "transcript"."${table}" attach partition "transcript"."${name}" for values in ('${month}')`,
        ),
      );
    }
  });
  for (const month of missing) {
    seen.add(month);
  }
}

/** The partitions attached to the transcript's monthly tables, each with the months its bound names; one being detached is none. */
async function attachedPartitions(
  database: Database,
): Promise<{ readonly table: string; readonly name: string; readonly months: string[] }[]> {
  const found = await drizzleOf(database).execute<{
    table: string;
    name: string;
    bound: string | null;
  }>(sql`
    select parent.relname as table, child.relname as name,
           pg_get_expr(child.relpartbound, child.oid) as bound
    from pg_inherits
    join pg_class child on child.oid = pg_inherits.inhrelid
    join pg_class parent on parent.oid = pg_inherits.inhparent
    join pg_namespace on pg_namespace.oid = parent.relnamespace
    where pg_namespace.nspname = 'transcript' and not pg_inherits.inhdetachpending
      and parent.relname in (${sql.join(
        MONTHLY_TABLES.map((table) => sql`${table}`),
        sql`, `,
      )})`);
  return found.rows.map((row) => ({
    table: row.table,
    name: row.name,
    months: [...(row.bound ?? "").matchAll(/'([0-9]{4}-[0-9]{2})'/g)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    ),
  }));
}

/** The three tables of a month of the transcript, by name, where they are in the database. */
export async function monthTables(
  database: Database,
  month: string,
): Promise<
  { readonly events: string; readonly files: string; readonly blobs: string } | undefined
> {
  if (!isMonth(month)) {
    throw new Error("a month of the transcript is named by a month");
  }
  const suffix = month.replace("-", "_");
  const names = { events: `events_${suffix}`, files: `files_${suffix}`, blobs: `blobs_${suffix}` };
  const found = await drizzleOf(database).execute<{ name: string }>(sql`
    select c.relname as name from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'transcript' and c.relname in (${names.events}, ${names.files}, ${names.blobs})`);
  const there = new Set(found.rows.map((row) => row.name));
  return there.has(names.events) && there.has(names.files) && there.has(names.blobs)
    ? names
    : undefined;
}

/** The months whose events are with the database now: attached to the events' table, whatever they are called. */
export async function attachedMonths(database: Database): Promise<Set<string>> {
  const months = new Set<string>();
  for (const partition of await attachedPartitions(database)) {
    if (partition.table === "events") {
      for (const month of partition.months) {
        months.add(month);
      }
    }
  }
  return months;
}

/**
 * Puts away the months of the transcript whose every session is past `before` (ADR-0230), as
 * deploy/README.md has an operator do by hand: a month that ended before that moment, whose
 * sessions all ended before it or were last heard from before it (ADR-0231), has its partitions of the
 * events, the pictures' records and the bytes the database keeps detached, the events first, so
 * that its sessions say at once that they are put away. The tables stay in the database, every
 * row of them, for whoever keeps it to read, dump or move; nothing is deleted, and a bucket's
 * objects stay under the month's prefix. Each is detached `CONCURRENTLY`, which no read or write
 * of the console waits behind; one left half detached by a pass that was cut short is finished
 * first. A month brought back by its operator is put away again by the same rule. Answers the
 * months put away by this pass; a pass that finds none changes nothing.
 */
export async function putAwayMonths(
  database: Database,
  input: { readonly before: Date },
): Promise<string[]> {
  const handle = drizzleOf(database);
  // A detach cut short between its two transactions leaves the partition pending: finished
  // before anything else, since the table takes no other detach while it is so.
  const pending = await handle.execute<{ table: string; name: string }>(sql`
    select parent.relname as table, child.relname as name
    from pg_inherits
    join pg_class child on child.oid = pg_inherits.inhrelid
    join pg_class parent on parent.oid = pg_inherits.inhparent
    join pg_namespace on pg_namespace.oid = parent.relnamespace
    where pg_namespace.nspname = 'transcript' and pg_inherits.inhdetachpending`);
  for (const { table, name } of pending.rows) {
    await handle.execute(
      sql`alter table ${sql.identifier("transcript")}.${sql.identifier(
        table,
      )} detach partition ${sql.identifier("transcript")}.${sql.identifier(name)} finalize`,
    );
  }
  // The months that ended before the moment, each with its partitions still attached.
  const ended = monthOf(input.before);
  const byMonth = new Map<string, { readonly table: string; readonly name: string }[]>();
  for (const partition of await attachedPartitions(database)) {
    // A partition that holds several months is an operator's own: left as they made it.
    const [month] = partition.months;
    if (partition.months.length !== 1 || month === undefined || monthAfter(month) > ended) {
      continue;
    }
    byMonth.set(month, [...(byMonth.get(month) ?? []), partition]);
  }
  const done: string[] = [];
  for (const month of [...byMonth.keys()].sort()) {
    // Not while a session of the month ended after the moment, or is open and was heard from
    // after it: what it said last is not past it yet (ADR-0231). A session writes to its own
    // month alone, so one of another month holds none of this one; and one left open by a runner
    // that is gone, last heard from before the moment, holds nothing, or a single account
    // nobody runs would keep every month with the console. Its runner, should it come back,
    // is answered that the month is put away, and sends no more of it.
    const [kept] = await handle
      .select({ id: transcriptSessions.id })
      .from(transcriptSessions)
      .where(
        and(
          eq(transcriptSessions.month, month),
          or(
            gte(transcriptSessions.endedAt, input.before),
            and(
              isNull(transcriptSessions.endedAt),
              sql`coalesce(${transcriptSessions.lastEventAt}, ${transcriptSessions.startedAt}) >= ${input.before.toISOString()}::timestamptz`,
            ),
          ),
        ),
      )
      .limit(1);
    if (kept !== undefined) {
      continue;
    }
    const tables: readonly string[] = MONTHLY_TABLES;
    const order = (table: string): number => tables.indexOf(table);
    const partitions = [...(byMonth.get(month) ?? [])].sort(
      (a, b) => order(a.table) - order(b.table),
    );
    for (const { table, name } of partitions) {
      await handle.execute(
        sql`alter table ${sql.identifier("transcript")}.${sql.identifier(
          table,
        )} detach partition ${sql.identifier("transcript")}.${sql.identifier(name)} concurrently`,
      );
    }
    done.push(month);
  }
  return done;
}

/**
 * Begins a session of the account, and ends the one that was open as taken over, as a run takes
 * over a run: one main session per account at a time (ADR-0085). The session, and the ids of
 * those it took over, whose watchers are to be woken.
 */
export async function beginSession(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly session: RestAgentSessionInput;
    /** How many sessions the account begins within an hour; unbounded where left out. */
    readonly perHour?: number | undefined;
    readonly now: Date;
  },
): Promise<{ readonly session: SessionRecord; readonly tookOver: readonly string[] }> {
  const { account, session, now } = input;
  const month = monthOf(now);
  await ensureMonths(database, [month]);
  return drizzleOf(database).transaction(async (tx) => {
    // The runner was decided before its body was read: asked again here, so that no session
    // begins for an account that was let go or erased since (ADR-0352).
    await stillIn(tx, account.id);
    // Two beginnings at once are one after the other: each sees the other's session.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`transcript:${account.id}`}))`);
    if (input.perHour !== undefined) {
      // The hour's bound (ADR-0132): the session that would be one too many is refused before
      // the open one is ended for it. A product that fails as it starts, again and again, is
      // what meets it.
      const [oldest] = await tx
        .select({ startedAt: transcriptSessions.startedAt })
        .from(transcriptSessions)
        .where(
          and(
            eq(transcriptSessions.personId, account.id),
            gt(transcriptSessions.startedAt, new Date(now.getTime() - HOUR_MS)),
          ),
        )
        .orderBy(desc(transcriptSessions.startedAt))
        .limit(1)
        .offset(Math.max(0, input.perHour - 1));
      if (oldest !== undefined || input.perHour < 1) {
        throw new TranscriptError(
          "transcript.too_many_sessions",
          undefined,
          oldest === undefined ? HOUR_MS / 1000 : secondsUntilOld(oldest.startedAt, now),
        );
      }
    }
    const open = await tx
      .select({ id: transcriptSessions.id })
      .from(transcriptSessions)
      .where(and(eq(transcriptSessions.personId, account.id), isNull(transcriptSessions.endedAt)))
      .for("update");
    for (const previous of open) {
      await tx
        .update(transcriptSessions)
        .set({ endedAt: now, ended: "taken_over" })
        .where(eq(transcriptSessions.id, previous.id));
      await tx.execute(sql`select pg_notify(${AGENTS_CHANNEL}, ${previous.id})`);
    }
    // When the account's last turn ended, and the last of its work, goes with it from one
    // session to the next (ADR-0332): a list reads its last session alone.
    const before = (await workedIn(tx, [account.id])).get(account.id);
    const [row] = await tx
      .insert(transcriptSessions)
      .values({
        workspaceId: account.workspaceId,
        personId: account.id,
        month,
        startedAt: now,
        product: session.product,
        model: session.model,
        effort: session.effort,
        resumed: session.resumed,
        machine: session.machine,
        work: before === undefined ? null : { ...NO_WORK, ...workEnded(before) },
      })
      .returning();
    if (row === undefined) {
      throw new Error("session insert returned no row");
    }
    // The chain its events are held by begins at the session itself (ADR-0090).
    await tx
      .update(transcriptSessions)
      .set({ chain: chainStart(row.id) })
      .where(eq(transcriptSessions.id, row.id));
    await tellAgent(tx, account.id);
    return { session: toSession(row), tookOver: open.map((previous) => previous.id) };
  });
}

/**
 * Ends a session of the account, as its runner says it ended. One that ended already stays as
 * it ended: an end sent twice changes nothing. Nothing for a session that is not the account's.
 */
export async function endSession(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly sessionId: string;
    readonly how: Exclude<SessionEnd, "taken_over">;
    readonly now: Date;
  },
): Promise<SessionRecord | undefined> {
  const { account, sessionId, how, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, account.id);
    const [row] = await tx
      .update(transcriptSessions)
      .set({ endedAt: now, ended: how })
      .where(
        and(
          eq(transcriptSessions.id, sessionId),
          eq(transcriptSessions.personId, account.id),
          isNull(transcriptSessions.endedAt),
        ),
      )
      .returning();
    if (row !== undefined) {
      await tx.execute(sql`select pg_notify(${AGENTS_CHANNEL}, ${sessionId})`);
      await tellAgent(tx, account.id);
      return toSession(row);
    }
    const [ended] = await tx
      .select()
      .from(transcriptSessions)
      .where(and(eq(transcriptSessions.id, sessionId), eq(transcriptSessions.personId, account.id)))
      .limit(1);
    return ended === undefined ? undefined : toSession(ended);
  });
}

/** One session of an account, or nothing: of that account, never another's. */
export async function findSession(
  database: Database,
  personId: string,
  sessionId: string,
): Promise<SessionRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select()
    .from(transcriptSessions)
    .where(and(eq(transcriptSessions.id, sessionId), eq(transcriptSessions.personId, personId)))
    .limit(1);
  return row === undefined ? undefined : toSession(row);
}

/** The account's open session, or nothing: what a run begun now is begun in. */
export async function openSessionOf(
  database: Database,
  personId: string,
): Promise<SessionRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select()
    .from(transcriptSessions)
    .where(and(eq(transcriptSessions.personId, personId), isNull(transcriptSessions.endedAt)))
    .limit(1);
  return row === undefined ? undefined : toSession(row);
}

/**
 * What each of some accounts is at, as its last session says it (ADR-0332): a row an account,
 * by the index their sessions are found by, and no event of any. What a listing of agent
 * accounts reads at every request.
 */
export const workOfAccounts = (
  database: Database,
  personIds: readonly string[],
): Promise<Map<string, WorkedSession>> => workedIn(drizzleOf(database), personIds);

async function workedIn(
  handle: Pick<Transaction, "select">,
  personIds: readonly string[],
): Promise<Map<string, WorkedSession>> {
  if (personIds.length === 0) {
    return new Map();
  }
  const last = handle
    .select({
      id: transcriptSessions.id,
      endedAt: transcriptSessions.endedAt,
      lastEventAt: transcriptSessions.lastEventAt,
      events: transcriptSessions.events,
      work: transcriptSessions.work,
    })
    .from(transcriptSessions)
    .where(eq(transcriptSessions.personId, people.id))
    .orderBy(desc(transcriptSessions.startedAt), desc(transcriptSessions.id))
    .limit(1)
    .as("last");
  const rows = await handle
    .select({
      personId: people.id,
      id: last.id,
      endedAt: last.endedAt,
      lastEventAt: last.lastEventAt,
      events: last.events,
      work: last.work,
    })
    .from(people)
    .innerJoinLateral(last, sql`true`)
    .where(inArray(people.id, [...personIds]));
  return new Map(
    rows.map((row) => [
      row.personId,
      {
        id: row.id,
        endedAt: row.endedAt ?? undefined,
        lastEventAt: row.lastEventAt ?? undefined,
        work: workKept(row.work, row.events),
      },
    ]),
  );
}

/**
 * The account's sessions, the newest first: a page of them, from before a moment on, and how
 * many there are from there on, this page and every one after it (ADR-0275).
 */
export async function listSessions(
  database: Database,
  personId: string,
  page: { readonly before: Date | undefined; readonly limit: number },
): Promise<{ readonly items: SessionRecord[]; readonly more: boolean; readonly total: number }> {
  const handle = drizzleOf(database);
  const where = and(
    eq(transcriptSessions.personId, personId),
    page.before === undefined ? undefined : lt(transcriptSessions.startedAt, page.before),
  );
  const [rows, [counted]] = await Promise.all([
    handle
      .select()
      .from(transcriptSessions)
      .where(where)
      .orderBy(desc(transcriptSessions.startedAt), desc(transcriptSessions.id))
      .limit(page.limit + 1),
    handle.select({ total: count() }).from(transcriptSessions).where(where),
  ]);
  return {
    items: rows.slice(0, page.limit).map(toSession),
    more: rows.length > page.limit,
    total: counted?.total ?? 0,
  };
}

/**
 * Keeps a picture a session's runner hands in, on the month's shelf, and answers what an event
 * names it by. Of an open session of the account; at a bounded rate. The bytes are those
 * `keptBytesOf` answers, without what is written beside the image, which the type holds
 * (ADR-0278); `picture` makes them once the session and the rate allow it (ADR-0281), so
 * that a picture sent to no open session, or past the rate, is never read through, and one that
 * cannot be read to its end throws what `keptBytesOf` throws.
 */
export async function addTranscriptFile(
  database: Database,
  blobs: BlobStore,
  input: {
    readonly account: PersonRecord;
    readonly sessionId: string;
    readonly name: string;
    readonly contentType: string;
    readonly picture: () => KeptBytes;
    readonly now: Date;
  },
): Promise<TranscriptFileRecord> {
  const { account, sessionId, now } = input;
  // Before any bytes are stored, which no transaction takes back (ADR-0352).
  await refuseOut(database, account.id);
  const session = await findSession(database, account.id, sessionId);
  if (session === undefined) {
    throw new TranscriptError("transcript.session_not_found");
  }
  if (session.endedAt !== undefined) {
    throw new TranscriptError("transcript.session_over");
  }
  const handle = drizzleOf(database);
  const [recent] = await handle
    .select({ count: count() })
    .from(transcriptFiles)
    .where(
      and(
        eq(transcriptFiles.month, session.month),
        eq(transcriptFiles.sessionId, sessionId),
        gt(transcriptFiles.createdAt, new Date(now.getTime() - 60_000)),
      ),
    );
  if ((recent?.count ?? 0) >= MAX_TRANSCRIPT_FILES_PER_MINUTE) {
    throw new TranscriptError("transcript.too_fast");
  }
  const picture = input.picture();
  try {
    const stored = await blobs.put(picture, now, { transcript: session.month });
    const [row] = await handle.transaction(async (tx) => {
      // Asked again where the record is written, and the session with it: an erasure that came
      // meanwhile has the account's row, and takes the session's records a session at a time.
      await stillIn(tx, account.id);
      const [open] = await tx
        .select({ id: transcriptSessions.id })
        .from(transcriptSessions)
        .where(eq(transcriptSessions.id, sessionId))
        .for("key share");
      if (open === undefined) {
        throw new TranscriptError("transcript.session_not_found");
      }
      return tx
        .insert(transcriptFiles)
        .values({
          month: session.month,
          id: sql`uuidv7()`,
          sessionId,
          personId: account.id,
          name: input.name,
          size: stored.size,
          contentType: input.contentType,
          sha256: stored.sha256,
          createdAt: now,
        })
        .returning();
    });
    if (row === undefined) {
      throw new Error("transcript file insert returned no row");
    }
    return {
      id: row.id,
      name: row.name,
      size: row.size,
      contentType: row.contentType,
      sha256: row.sha256,
    };
  } catch (error) {
    throw codeOf(error) === NO_PARTITION ? new TranscriptError("transcript.away") : error;
  }
}

/**
 * One picture of a session, by the id its upload answered, or nothing: received at `since` or
 * after it, where that is said (ADR-0230). A picture is received before the event that names it,
 * so it is never younger than its event.
 */
export async function findTranscriptFile(
  database: Database,
  session: SessionRecord,
  fileId: string,
  since?: Date,
): Promise<TranscriptFileRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select()
    .from(transcriptFiles)
    .where(
      and(
        eq(transcriptFiles.month, session.month),
        eq(transcriptFiles.id, fileId),
        eq(transcriptFiles.sessionId, session.id),
        since === undefined ? undefined : gte(transcriptFiles.createdAt, since),
      ),
    )
    .limit(1);
  return row === undefined
    ? undefined
    : {
        id: row.id,
        name: row.name,
        size: row.size,
        contentType: row.contentType,
        sha256: row.sha256,
      };
}

/**
 * The number at which the events of a batch stop following one another, counted on from the
 * session's last; nothing where every event past it is the next one.
 */
function gapAfter(events: readonly { readonly n: number }[], last: number): number | undefined {
  let next = last + 1;
  for (const event of events) {
    if (event.n < next) {
      continue;
    }
    if (event.n !== next) {
      return next;
    }
    next += 1;
  }
  return undefined;
}

/**
 * Appends a batch of a session's events, in order, and answers the number of its last event
 * now. An event whose number the session has already is left as it is, so that a batch sent
 * twice changes nothing; one that would leave a gap is refused with the number expected, so that
 * whoever reads from a number on misses nothing. The beginning of a long text stays in the row
 * and the whole goes to the month's shelf. Whoever watches the session is woken.
 */
export async function appendEvents(
  database: Database,
  blobs: BlobStore,
  input: {
    readonly account: PersonRecord;
    readonly sessionId: string;
    readonly events: readonly RestTranscriptEventInput[];
    /** How many events the session takes within an hour; unbounded where left out. */
    readonly perHour?: number | undefined;
    readonly now: Date;
  },
): Promise<{ readonly last: number }> {
  const { account, sessionId, events, now } = input;
  // Before any bytes are stored, which no transaction takes back (ADR-0352).
  await refuseOut(database, account.id);
  const session = await findSession(database, account.id, sessionId);
  if (session === undefined) {
    throw new TranscriptError("transcript.session_not_found");
  }
  if (session.endedAt !== undefined) {
    throw new TranscriptError("transcript.session_over");
  }
  events.forEach((event, index) => {
    if (index > 0 && event.n <= (events[index - 1]?.n ?? 0)) {
      throw new TranscriptError("transcript.out_of_order");
    }
  });
  const shelf = { transcript: session.month };
  // A batch that would leave a gap is refused before any of its long texts is kept: the bytes
  // of a refused batch are bytes nothing names. By the session as it was read, and read once
  // more before the refusal, since another batch of it may have been kept since.
  let known = session.events;
  let expected = gapAfter(events, known);
  if (expected !== undefined) {
    known = (await findSession(database, account.id, sessionId))?.events ?? known;
    expected = gapAfter(events, known);
    if (expected !== undefined) {
      throw new TranscriptError("transcript.gap", expected);
    }
  }
  try {
    // The hour's bound (ADR-0132), before anything of the batch is kept. The events of a
    // session are received in the order of their numbers, so those of the last hour are its
    // last ones: the batch fits where the event that many before its end is an hour old, which
    // one row says. A batch that is more than an hour takes by itself is refused as it is.
    const fresh = events.filter((event) => event.n > known).length;
    if (input.perHour !== undefined && fresh > 0) {
      const mark = known + fresh - input.perHour;
      if (mark > known) {
        throw new TranscriptError("transcript.too_many", undefined, HOUR_MS / 1000);
      }
      if (mark >= 1) {
        const [row] = await drizzleOf(database)
          .select({ receivedAt: transcriptEvents.receivedAt })
          .from(transcriptEvents)
          .where(
            and(
              eq(transcriptEvents.month, session.month),
              eq(transcriptEvents.sessionId, sessionId),
              eq(transcriptEvents.n, mark),
            ),
          )
          .limit(1);
        if (row !== undefined && row.receivedAt.getTime() > now.getTime() - HOUR_MS) {
          throw new TranscriptError(
            "transcript.too_many",
            undefined,
            secondsUntilOld(row.receivedAt, now),
          );
        }
      }
    }
    // The long texts are kept before the rows that name them, outside the transaction: what
    // is kept for a batch that is refused after all costs nothing else. Inside the handling of
    // a month that is away, which the store the database keeps says as the events' table does.
    const prepared: {
      readonly event: RestTranscriptEventInput;
      readonly text: string;
      readonly textSha256: string | null;
      readonly textSize: number | null;
    }[] = [];
    for (const event of events) {
      if (event.n <= known) {
        continue;
      }
      const text = kept(event.text);
      const encoded = Buffer.from(text, "utf8");
      if (encoded.byteLength <= TRANSCRIPT_INLINE_BYTES) {
        prepared.push({ event, text, textSha256: null, textSize: null });
        continue;
      }
      const stored = await blobs.put(encoded, now, shelf);
      prepared.push({
        event,
        text: beginningOf(encoded, TRANSCRIPT_INLINE_BYTES),
        textSha256: stored.sha256,
        textSize: stored.size,
      });
    }
    return await drizzleOf(database).transaction(async (tx) => {
      await stillIn(tx, account.id);
      const [locked] = await tx
        .select({
          events: transcriptSessions.events,
          endedAt: transcriptSessions.endedAt,
          chain: transcriptSessions.chain,
          lastEventAt: transcriptSessions.lastEventAt,
          work: transcriptSessions.work,
        })
        .from(transcriptSessions)
        .where(eq(transcriptSessions.id, sessionId))
        .for("update");
      if (locked === undefined) {
        throw new TranscriptError("transcript.session_not_found");
      }
      if (locked.endedAt !== null) {
        throw new TranscriptError("transcript.session_over");
      }
      let last = locked.events;
      // A session begun before the chain was kept has none, and gets none halfway.
      let chain = locked.chain;
      const fresh = prepared.filter((item) => item.event.n > last);
      const first = fresh[0]?.event.n ?? events[0]?.n ?? last + 1;
      if (first > last + 1) {
        throw new TranscriptError("transcript.gap", last + 1);
      }
      if (fresh.length === 0) {
        return { last };
      }
      // The pictures an event names are this session's own uploads, and nothing else's.
      const named = [...new Set(fresh.flatMap((item) => item.event.files ?? []))];
      const uploads =
        named.length === 0
          ? []
          : await tx
              .select()
              .from(transcriptFiles)
              .where(
                and(
                  eq(transcriptFiles.month, session.month),
                  eq(transcriptFiles.sessionId, sessionId),
                  inArray(transcriptFiles.id, named),
                ),
              );
      const byId = new Map(uploads.map((upload) => [upload.id, upload]));
      const rows = fresh.map((item) => {
        if (item.event.n !== last + 1) {
          throw new TranscriptError("transcript.gap", last + 1);
        }
        last = item.event.n;
        const files = (item.event.files ?? []).map((id) => {
          const upload = byId.get(id);
          if (upload === undefined) {
            throw new TranscriptError("transcript.unknown_file");
          }
          return {
            id: upload.id,
            name: upload.name,
            size: upload.size,
            contentType: upload.contentType,
            sha256: upload.sha256,
          };
        });
        const data: Record<string, string | number | boolean | null> = {};
        for (const [name, fact] of Object.entries(item.event.data ?? {})) {
          data[kept(name)] = typeof fact === "string" ? kept(fact) : fact;
        }
        const held = {
          sessionId,
          n: item.event.n,
          kind: item.event.kind,
          at: new Date(item.event.at),
          text: item.text,
          textSha256: item.textSha256,
          textSize: item.textSize,
          data,
          files,
        };
        // A link of the session's chain (ADR-0090): the digest of the event as it is kept.
        const digest = chain === null ? null : eventDigest(held);
        if (chain !== null && digest !== null) {
          chain = chainNext(chain, digest);
        }
        return { ...held, month: session.month, personId: account.id, receivedAt: now, digest };
      });
      await tx.insert(transcriptEvents).values(rows).onConflictDoNothing();
      // What its agent is at from here on (ADR-0332). Whether a signal waited and whose word it
      // was is the signal's record: read for a batch that hands one over, which few do.
      const signals = await signalsRecorded(tx, account.id, signalsIn(rows));
      // Where a wake the account keeps for itself was handed over, for how its turn goes to be
      // read from there (ADR-0397): one its session ended on unread too, which no turn takes.
      await noteWakesTaken(
        tx,
        account.id,
        sessionId,
        rows.flatMap((row) =>
          [
            ...signalsIn([row]).filter((signal) => signals.get(signal)?.sender?.is === "own"),
            ...signalsUnreadIn([row]),
          ].map((signal) => ({ signal, n: row.n })),
        ),
      );
      const before = workKept(locked.work, locked.events);
      const work = {
        ...workAfter(before, rows, now, {
          before: locked.lastEventAt ?? undefined,
          ...signalsForWork(signals),
        }),
        upTo: last,
      };
      await tx
        .update(transcriptSessions)
        .set({ events: last, lastEventAt: now, chain, work })
        .where(eq(transcriptSessions.id, sessionId));
      await tx.execute(sql`select pg_notify(${AGENTS_CHANNEL}, ${sessionId})`);
      if (
        workShownAnew(before, work) ||
        now.getTime() - (locked.lastEventAt?.getTime() ?? 0) >= QUIET_TOLD_MS
      ) {
        await tellAgent(tx, account.id);
      }
      return { last };
    });
  } catch (error) {
    throw codeOf(error) === NO_PARTITION ? new TranscriptError("transcript.away") : error;
  }
}

const eventColumns = {
  n: transcriptEvents.n,
  kind: transcriptEvents.kind,
  at: transcriptEvents.at,
  text: transcriptEvents.text,
  textSha256: transcriptEvents.textSha256,
  textSize: transcriptEvents.textSize,
  data: transcriptEvents.data,
  files: transcriptEvents.files,
  sealedAt: transcriptEvents.sealedAt,
  sealedReason: transcriptEvents.sealedReason,
  sealedBy: personColumns(people),
};

type EventRow = {
  readonly n: number;
  readonly kind: TranscriptKind;
  readonly at: Date;
  readonly text: string;
  readonly textSha256: string | null;
  readonly textSize: number | null;
  readonly data: Record<string, string | number | boolean | null>;
  readonly files: TranscriptFileRecord[];
  readonly sealedAt: Date | null;
  readonly sealedReason: string | null;
  readonly sealedBy: Parameters<typeof toPerson>[0] | null;
};

const toEvent = (row: EventRow): TranscriptEventRecord => ({
  n: row.n,
  kind: row.kind,
  at: row.at,
  text: row.text,
  whole: row.textSize ?? undefined,
  data: row.data,
  files: row.files,
  sealed:
    row.sealedAt === null
      ? undefined
      : {
          by: row.sealedBy === null ? undefined : toPerson(row.sealedBy),
          at: row.sealedAt,
          reason: row.sealedReason ?? "",
        },
});

/**
 * For each moment, the number of the last event of the session the console received before it,
 * or 0 (ADR-0230): what of the session is older than the moment is its events up to that number,
 * the ones before it included, so that what is older is the session's beginning and a reader
 * goes on from a number. The session's own row answers where it can, as it does for every
 * session but one that goes on across the moment: one begun after the moment has none older,
 * and one whose last event came before it has every one older.
 */
export async function eventsReceivedBefore(
  database: Database,
  session: SessionRecord,
  moments: readonly Date[],
): Promise<number[]> {
  const answers: number[] = [];
  for (const moment of moments) {
    if (session.events === 0 || session.startedAt >= moment) {
      answers.push(0);
    } else if (session.lastEventAt !== undefined && session.lastEventAt < moment) {
      answers.push(session.events);
    } else {
      const near = placeNear(session, new Date(moment.getTime() + CLOCKS_APART_MS));
      const [found] = await drizzleOf(database)
        .select({ n: transcriptEvents.n })
        .from(transcriptEvents)
        .where(
          and(
            eq(transcriptEvents.month, session.month),
            eq(transcriptEvents.sessionId, session.id),
            lte(transcriptEvents.n, near),
            lt(transcriptEvents.receivedAt, moment),
          ),
        )
        .orderBy(desc(transcriptEvents.n))
        .limit(1);
      answers.push(found?.n ?? 0);
    }
  }
  return answers;
}

/** The number of the first event of the session the console received from the moment on, or nothing where it received none. */
export async function firstReceivedFrom(
  database: Database,
  session: Pick<SessionRecord, "id" | "month" | "events">,
  moment: Date,
): Promise<number | undefined> {
  const near = placeNear(session, new Date(moment.getTime() - CLOCKS_APART_MS));
  const [found] = await drizzleOf(database)
    .select({ n: transcriptEvents.n })
    .from(transcriptEvents)
    .where(
      and(
        eq(transcriptEvents.month, session.month),
        eq(transcriptEvents.sessionId, session.id),
        gt(transcriptEvents.n, near),
        gte(transcriptEvents.receivedAt, moment),
      ),
    )
    .orderBy(asc(transcriptEvents.n))
    .limit(1);
  return found?.n;
}

/**
 * How far the clocks of two processes of one console may lie apart, and a batch wait for the one
 * before it: a session's events are received in the order of their numbers but for that much.
 */
const CLOCKS_APART_MS = 60_000;

/**
 * The number of an event of a session, or 0, that was received before a moment where the next was
 * not: found by halves, a search by the key for each, sixteen for sixty thousand events. Where
 * the events are not quite in the order they were received in, those up to there were received
 * less than `CLOCKS_APART_MS` after the moment, and those past it no more than that before it.
 */
const placeNear = (
  session: Pick<SessionRecord, "id" | "month" | "events">,
  moment: Date,
): SQL => sql`(
  with recursive halves(low, high) as (
    select 0, ${session.events}::int + 1
    union all
    select case when probe.early then probe.middle else low end,
      case when probe.early then high else probe.middle end
    from halves cross join lateral (
      select (low + high) / 2 as middle, coalesce((
        select ${transcriptEvents.receivedAt} < ${moment.toISOString()}::timestamptz from ${transcriptEvents}
        where ${eq(transcriptEvents.month, session.month)} and ${eq(transcriptEvents.sessionId, session.id)}
          and ${transcriptEvents.n} = (low + high) / 2
      ), true) as early
    ) as probe
    where high - low > 1
  )
  select max(low) from halves
)`;

/** The events of a session after a number, in order: a page of them, and whether there are more. */
export async function listSessionEvents(
  database: Database,
  session: SessionRecord,
  after: number,
  limit: number,
): Promise<{ readonly items: TranscriptEventRecord[]; readonly more: boolean }> {
  const rows = await drizzleOf(database)
    .select(eventColumns)
    .from(transcriptEvents)
    .leftJoin(people, eq(people.id, transcriptEvents.sealedById))
    .where(
      and(
        eq(transcriptEvents.month, session.month),
        eq(transcriptEvents.sessionId, session.id),
        gt(transcriptEvents.n, after),
      ),
    )
    .orderBy(asc(transcriptEvents.n))
    .limit(limit + 1);
  return { items: rows.slice(0, limit).map(toEvent), more: rows.length > limit };
}

/**
 * The whole text of one event: the row's, or what the month's shelf keeps for one whose row
 * keeps its beginning alone. Nothing for an event that is not there; the text a sealed event has
 * left, which is none.
 */
export async function wholeTextOf(
  database: Database,
  blobs: BlobStore,
  session: SessionRecord,
  n: number,
): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ text: transcriptEvents.text, textSha256: transcriptEvents.textSha256 })
    .from(transcriptEvents)
    .where(
      and(
        eq(transcriptEvents.month, session.month),
        eq(transcriptEvents.sessionId, session.id),
        eq(transcriptEvents.n, n),
      ),
    )
    .limit(1);
  if (row === undefined) {
    return undefined;
  }
  if (row.textSha256 === null) {
    return row.text;
  }
  const bytes = await blobs.get(row.textSha256, { transcript: session.month });
  return bytes === undefined ? row.text : Buffer.from(bytes).toString("utf8");
}

/** The tables of every month that is with the database: each a parent, which reads the months attached to it. */
export const ATTACHED: TranscriptTables = {
  events: transcriptEvents,
  files: transcriptFiles,
  blobs: transcriptBlobs,
};

interface Seal {
  readonly session: SessionRecord;
  readonly n: number;
  readonly by: PersonRecord;
  readonly reason: string;
  readonly now: Date;
}

/** Seals an event of a month that is with the database, as `sealIn` does, and answers it. */
export async function sealEvent(
  database: Database,
  blobs: BlobStore,
  input: Seal,
): Promise<TranscriptEventRecord> {
  await sealIn(database, blobs, ATTACHED, input);
  const [sealed] = await drizzleOf(database)
    .select(eventColumns)
    .from(transcriptEvents)
    .leftJoin(people, eq(people.id, transcriptEvents.sealedById))
    .where(
      and(
        eq(transcriptEvents.month, input.session.month),
        eq(transcriptEvents.sessionId, input.session.id),
        eq(transcriptEvents.n, input.n),
      ),
    )
    .limit(1);
  if (sealed === undefined) {
    throw new TranscriptError("transcript.event_not_found");
  }
  return toEvent(sealed);
}

/**
 * Seals an event (ADR-0086) in the tables its month stands in: what it held is replaced by who
 * sealed it, when and why, and its long text and its pictures are taken off the month's shelf
 * where nothing else of the month names the same bytes. Its number, its kind and its time stay,
 * and its session notes that it was sealed (ADR-0103). The bytes go with the seal: a store that
 * refuses to let them go leaves the event as it was, unsealed, for the seal to be asked again.
 * An event sealed already stays as it was sealed. Answers whether this sealed it.
 */
export async function sealIn(
  database: Database,
  blobs: BlobStore,
  tables: TranscriptTables,
  input: Seal,
): Promise<boolean> {
  const { session, n, by, reason, now } = input;
  const { events, files } = tables;
  const one = and(
    eq(events.month, session.month),
    eq(events.sessionId, session.id),
    eq(events.n, n),
  );
  const shelf = { transcript: session.month };
  return drizzleOf(database).transaction(async (tx) => {
    // The session first, as an append takes it: its row says which of its events were sealed.
    await tx
      .select({ id: transcriptSessions.id })
      .from(transcriptSessions)
      .where(eq(transcriptSessions.id, session.id))
      .for("update");
    const [row] = await tx
      .select({ textSha256: events.textSha256, files: events.files, sealedAt: events.sealedAt })
      .from(events)
      .where(one)
      .for("update");
    if (row === undefined) {
      throw new TranscriptError("transcript.event_not_found");
    }
    if (row.sealedAt !== null) {
      return false;
    }
    await tx
      .update(events)
      .set({
        text: "",
        textSha256: null,
        textSize: null,
        data: {},
        files: [],
        sealedAt: now,
        sealedById: by.id,
        sealedReason: reason,
      })
      .where(one);
    await tx
      .update(transcriptSessions)
      .set({ sealed: sql`array_append(${transcriptSessions.sealed}, ${n}::integer)` })
      .where(eq(transcriptSessions.id, session.id));
    if (row.files.length > 0) {
      await tx.delete(files).where(
        and(
          eq(files.month, session.month),
          inArray(
            files.id,
            row.files.map((file) => file.id),
          ),
        ),
      );
    }
    const hashes = new Set([
      ...(row.textSha256 === null ? [] : [row.textSha256]),
      ...row.files.map((file) => file.sha256),
    ]);
    for (const sha256 of hashes) {
      // The same bytes may be what another event of the month says too: those stay.
      const [text] = await tx
        .select({ n: events.n })
        .from(events)
        .where(and(eq(events.month, session.month), eq(events.textSha256, sha256)))
        .limit(1);
      const [file] = await tx
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.month, session.month), eq(files.sha256, sha256)))
        .limit(1);
      if (text === undefined && file === undefined) {
        // Before the seal is kept: a store that refuses throws, and nothing above stands. Then
        // the month's own table of bytes, which the store reaches only while the month is
        // attached; in this order, since the store deletes on a connection of its own.
        await blobs.remove(sha256, shelf);
        await tx
          .delete(tables.blobs)
          .where(and(eq(tables.blobs.month, session.month), eq(tables.blobs.sha256, sha256)));
      }
    }
    return true;
  });
}
