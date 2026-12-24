import {
  MAX_TRANSCRIPT_BATCH,
  RUNNER_WAKES,
  type RunnerWake,
  TRANSCRIPT_COMPACTED_WORDS,
} from "@skillcdn/console/api";
import { and, asc, desc, eq, gt, inArray, lt, lte, or, type SQL, sql } from "drizzle-orm";
import {
  type CountedTurn,
  countedEarlier,
  type ReadConversation,
  type ReadTurn,
  readTurns,
  type TurnEvent,
  type TurnSession,
  type TurnSignal,
  turnCost,
} from "../../transcript-turns.js";
import { isSignalNumber, momentOf } from "../../transcript-work.js";
import { type Database, drizzleOf } from "../client.js";
import { agentSignals, transcriptEvents, transcriptSessions } from "../schema.js";
import { attachedMonths } from "./transcript.js";

// What an agent account's turns cost, read off its transcript (ADR-0233, ADR-0265): the
// sessions of the conversation the turns asked for are in, read as kinds, facts and moments,
// never as words. What the database keeps alone is read: a month put away holds its events
// apart. Only the events of the turns asked for come out of the database, from the turn's
// boundary before the first of them on, and no further than the turn under way at the end of
// the page; since when the conversation is counted before and after them, and the turn it last
// counted, is looked up there. Whether that turn is of the conversation as it stands, and so
// says how large it is, is told by where the turn lies among the events and never by its
// moment: a turn's moment is its runner's clock, and the moment a session began the console's.

const data = transcriptEvents.data;
const kind = transcriptEvents.kind;
/** A `status` of the session's own that says the product compacted the conversation: by its fact, or by the words a runner before 0.6.7 said it in alone. */
const compacted = sql<boolean>`(${kind} = 'status' and ${data}->>'parent' is null and (${data}->>'compacted' = 'true' or ${transcriptEvents.text} = ${TRANSCRIPT_COMPACTED_WORDS}))`;
const completed = sql<boolean>`(${kind} = 'status' and ${data}->>'parent' is null and ${data}->>'turn' = 'completed')`;
const handed = sql`${kind} in ('wake', 'person')`;
const unread = sql<boolean>`coalesce(${data}->>'unread' = 'true', false)`;
/** A completed turn's count, where it is one a count is read as. */
const counted = sql<boolean>`(${completed} and ${data}->>'read' ~ '^[0-9]{1,15}$')`;

/** A whole number a fact says, or nothing: a fact is the runner's word, read as data. */
const countOf = (value: string | null): number | undefined => {
  if (value === null || !/^[0-9]{1,15}$/.test(value)) {
    return undefined;
  }
  return Number(value);
};
const wordOf = (value: string | null): string | undefined => value ?? undefined;
/** A signal's number, or nothing for one no signal has: the database is asked for it by the page's end. */
const signalOf = (value: string | null): number | undefined => {
  const number = countOf(value);
  return isSignalNumber(number) ? number : undefined;
};
/** What a runner began a turn for, where its `status` says one it is known to say (ADR-0237). */
const runnerOf = (value: string | null): RunnerWake | undefined =>
  RUNNER_WAKES.find((wake) => wake === value);

export interface AccountTurns {
  /**
   * The turns that began from `since` on and before `before`, the newest first: `limit` of
   * them, and with them those the console received in the same moment as the last.
   */
  readonly turns: (Omit<ReadTurn, "woke"> & {
    readonly woke: (TurnSignal & { readonly waited: boolean })[];
  })[];
  readonly more: boolean;
  readonly conversation: ReadConversation | undefined;
}

interface Listed {
  readonly id: string;
  readonly month: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly resumed: boolean;
  readonly lastEventAt: Date | null;
}

/** A place in the sessions read, in the order they began: after the event `n` of the one at `index`. */
interface Place {
  readonly index: number;
  readonly n: number;
}
const isAfter = (one: Place, other: Place): boolean =>
  one.index > other.index || (one.index === other.index && one.n > other.n);

/** The events of the sessions after `from` and up to `to`, or to the last where none is said. */
function within(sessions: readonly Listed[], from: Place, to?: Place): SQL | undefined {
  const some = sessions.slice(from.index, (to?.index ?? sessions.length - 1) + 1);
  const first = sessions[from.index];
  const last = to === undefined ? undefined : sessions[to.index];
  return and(
    inArray(transcriptEvents.month, [...new Set(some.map((session) => session.month))]),
    inArray(
      transcriptEvents.sessionId,
      some.map((session) => session.id),
    ),
    first === undefined || from.n === 0
      ? undefined
      : sql`(${transcriptEvents.sessionId} <> ${first.id} or ${transcriptEvents.n} > ${from.n})`,
    last === undefined || to === undefined
      ? undefined
      : sql`(${transcriptEvents.sessionId} <> ${last.id} or ${transcriptEvents.n} <= ${to.n})`,
  );
}

/** What a completed turn's `status` counted, each as the text of its fact. */
const COUNTS = {
  read: sql<string | null>`${data}->>'read'`,
  cached: sql<string | null>`${data}->>'cached'`,
  written: sql<string | null>`${data}->>'written'`,
  context: sql<string | null>`${data}->>'context'`,
};
/** The counts as rows answer them, read as data: a whole number each, or nothing. */
const costOf = (row: {
  readonly read: string | null;
  readonly cached: string | null;
  readonly written: string | null;
  readonly context: string | null;
}) => ({
  read: countOf(row.read),
  cached: countOf(row.cached),
  written: countOf(row.written),
  context: countOf(row.context),
});

/** An answer that says the sub-agent its call started goes on in the background (ADR-0161). */
const goesOn = sql`${kind} = 'tool_result' and coalesce(${data}->>'background' = 'true', false)`;

/** The line of a cut of the session's own (ADR-0321), and not that the agent is brought back to it. */
const cut = sql`${kind} = 'status' and ${data}->>'parent' is null and coalesce(jsonb_typeof(${data}->'cut') = 'string' and ${data}->>'cut' <> 'back', false)`;

/** An event as a turn is read off it: its kind, its facts and its moments. */
const COLUMNS = {
  session: transcriptEvents.sessionId,
  n: transcriptEvents.n,
  kind,
  at: transcriptEvents.at,
  receivedAt: transcriptEvents.receivedAt,
  parent: sql<string | null>`${data}->>'parent'`,
  call: sql<string | null>`case when ${kind} = 'tool_call' then ${data}->>'id' end`,
  answers: sql<string | null>`case when ${kind} = 'tool_result' then ${data}->>'id' end`,
  starts: sql<boolean>`(${kind} = 'tool_call' and ${data} ? 'starts')`,
  background: sql<boolean>`(${goesOn})`,
  over: sql<boolean>`(${kind} = 'status' and ${data} ? 'over')`,
  cut: sql<boolean>`(${cut})`,
  cutAt: sql<string | null>`case when ${cut} then ${data}->>'at' end`,
  again: sql<boolean>`(${kind} = 'error' and ${data} ? 'attempt')`,
  unread,
  completed,
  read: sql<string | null>`case when ${completed} then ${data}->>'read' end`,
  cached: sql<string | null>`case when ${completed} then ${data}->>'cached' end`,
  written: sql<string | null>`case when ${completed} then ${data}->>'written' end`,
  context: sql<string | null>`case when ${completed} then ${data}->>'context' end`,
  compacted,
  signal: sql<string | null>`case when ${handed} then ${data}->>'signal' end`,
  source: sql<string | null>`case when ${handed} then ${data}->>'source' end`,
  signalKind: sql<string | null>`case when ${handed} then ${data}->>'kind' end`,
  key: sql<string | null>`case when ${handed} then ${data}->>'key' end`,
  /** A `status` of the session's own that says the runner began a turn with a word of its own (ADR-0237): `woken`, or the way back from a usage limit or a cut. */
  runner: sql<
    string | null
  >`case when ${kind} = 'status' and ${data}->>'parent' is null then coalesce(${data}->>'woken', case when ${data}->>'limit' = 'back' or ${data}->>'cut' = 'back' then 'back' end) end`,
};

/** The events as rows the query answered, each session's in order. */
function eventsBySession(
  rows: readonly {
    session: string;
    n: number;
    kind: TurnEvent["kind"];
    at: Date;
    receivedAt: Date;
    parent: string | null;
    call: string | null;
    answers: string | null;
    starts: boolean;
    background: boolean;
    over: boolean;
    cut: boolean;
    cutAt: string | null;
    again: boolean;
    unread: boolean;
    completed: boolean;
    read: string | null;
    cached: string | null;
    written: string | null;
    context: string | null;
    compacted: boolean;
    signal: string | null;
    source: string | null;
    signalKind: string | null;
    key: string | null;
    runner: string | null;
  }[],
): Map<string, TurnEvent[]> {
  const eventsOf = new Map<string, TurnEvent[]>();
  for (const row of rows) {
    const handedOne = row.kind === "wake" || row.kind === "person";
    const event: TurnEvent = {
      n: row.n,
      kind: row.kind,
      at: row.at,
      receivedAt: row.receivedAt,
      parent: wordOf(row.parent),
      call: wordOf(row.call),
      answers: wordOf(row.answers),
      starts: row.starts === true,
      background: row.background === true,
      over: row.over === true,
      cut: row.cut === true ? { at: momentOf(row.cutAt) } : undefined,
      again: row.again === true,
      unread: row.unread === true,
      completed: row.completed === true,
      ...costOf(row),
      compacted: row.compacted === true,
      signal: handedOne
        ? {
            number: signalOf(row.signal),
            source: wordOf(row.source),
            kind: wordOf(row.signalKind),
            key: wordOf(row.key),
          }
        : undefined,
      runner: runnerOf(row.runner),
    };
    const events = eventsOf.get(row.session);
    if (events === undefined) {
      eventsOf.set(row.session, [event]);
    } else {
      events.push(event);
    }
  }
  return eventsOf;
}

/**
 * The turns of an account whose first event the console received from `since` on, and before
 * `before` where that is given: `limit` of them, the newest first, whether there are more, and
 * the account's conversation as it stands. A turn is told by when its first event was received,
 * as what of a transcript is read is (ADR-0230). A page ends between two moments: the turns
 * received in the same moment as the last of the `limit` come with them, since the next page is
 * asked for by that moment and holds what was received before it. The events of one batch are
 * received at one moment, so a turn of that moment left for the next page would be on none.
 */
export async function readAccountTurns(
  database: Database,
  personId: string,
  page: {
    readonly since: Date;
    readonly before: Date | undefined;
    readonly limit: number;
    /** As far back as the asker reads the transcript: no turn older is named, even by its count. */
    readonly reach: Date;
  },
): Promise<AccountTurns> {
  const db = drizzleOf(database);
  const months = await attachedMonths(database);
  const listed = await db
    .select({
      id: transcriptSessions.id,
      month: transcriptSessions.month,
      startedAt: transcriptSessions.startedAt,
      endedAt: transcriptSessions.endedAt,
      resumed: transcriptSessions.resumed,
      lastEventAt: transcriptSessions.lastEventAt,
    })
    .from(transcriptSessions)
    .where(eq(transcriptSessions.personId, personId))
    .orderBy(asc(transcriptSessions.startedAt), asc(transcriptSessions.id));
  // Only what the database keeps is read: a session of a month put away holds no events here.
  const sessions = listed.filter((session) => months.has(session.month));
  const heard = sessions.filter((session) => session.lastEventAt !== null);
  // The oldest session with an event since then; or, where none has one, the latest that has any,
  // whose conversation is the one that stands.
  const first =
    heard.find((session) => session.lastEventAt !== null && session.lastEventAt >= page.since) ??
    heard.at(-1);
  if (first === undefined) {
    return { turns: [], more: false, conversation: undefined };
  }
  // Back to the session that began its conversation, as far as the database keeps.
  let from = sessions.indexOf(first);
  while (from > 0 && sessions[from]?.resumed === true) {
    from -= 1;
  }
  const chain = sessions.slice(from);
  const kept = chain[0]?.resumed === true;
  // From the last compaction before `since` where there is one in that conversation: from the
  // turn's boundary before it, which the compaction then begins the count after.
  const before = chain.slice(0, chain.indexOf(first) + 1);
  const [compaction] = await db
    .select({ session: transcriptEvents.sessionId, n: transcriptEvents.n })
    .from(transcriptEvents)
    .where(
      and(
        inArray(transcriptEvents.month, [...new Set(before.map((session) => session.month))]),
        inArray(
          transcriptEvents.sessionId,
          before.map((session) => session.id),
        ),
        lt(transcriptEvents.receivedAt, page.since),
        compacted,
      ),
    )
    .orderBy(sql`${transcriptEvents.receivedAt} desc, ${transcriptEvents.n} desc`)
    .limit(1);
  let start = chain;
  let after = 0;
  if (compaction !== undefined) {
    const at = chain.findIndex((session) => session.id === compaction.session);
    const session = chain[at];
    if (session !== undefined) {
      start = chain.slice(at);
      const [boundary] = await db
        .select({ n: sql<number>`coalesce(max(${transcriptEvents.n}), 0)`.mapWith(Number) })
        .from(transcriptEvents)
        .where(
          and(
            eq(transcriptEvents.month, session.month),
            eq(transcriptEvents.sessionId, session.id),
            lt(transcriptEvents.n, compaction.n),
            completed,
          ),
        );
      after = boundary?.n ?? 0;
    }
  }
  /** Where the conversation is read from: every count below is of what lies after it. */
  const origin: Place = { index: 0, n: after };
  const fromStart = kept && start === chain;
  const indexOf = new Map(start.map((session, index) => [session.id, index]));
  const latest = <T extends { session: string; n: number }>(found: readonly T[]) =>
    found
      .map((one) => ({ ...one, index: indexOf.get(one.session) ?? -1 }))
      .filter((one) => one.index >= 0)
      .sort((one, other) => one.index - other.index || one.n - other.n)
      .at(-1);

  // Where each session's events reach `since` and `before`, and where its turns completed
  // around those places: a row a session, summed where the events are. The events are gone
  // through once, for what little of each is asked, and that is summed twice: a window over
  // them sorts every one, which took four fifths of the time of a long conversation's page.
  const marks = await db.execute<{
    session: string;
    x: number | null;
    y: number | null;
    beforeX: number | null;
    beforeY: string;
    afterY: number | null;
    firstDone: number | null;
    lastCompacted: number | null;
  }>(sql`
    with marked as materialized (
      select ${transcriptEvents.sessionId} as sid, ${transcriptEvents.n} as n, ${completed} as done,
        ${compacted} as cut, ${transcriptEvents.receivedAt} as received
      from ${transcriptEvents}
      where ${within(start, origin)}
    ), reached as (
      select sid, min(n) filter (where received >= ${page.since}) as x,
        min(n) filter (where received >= ${page.before ?? null}::timestamptz) as y
      from marked group by sid
    )
    select reached.sid as session, x, y,
      max(n) filter (where done and (x is null or n < x)) as "beforeX",
      count(*) filter (where done and (y is null or n < y)) as "beforeY",
      min(n) filter (where done and n >= y) as "afterY",
      min(n) filter (where done) as "firstDone",
      max(n) filter (where cut) as "lastCompacted"
    from reached left join marked on marked.sid = reached.sid and (done or cut)
    group by reached.sid, x, y`);
  const markOf = new Map(marks.rows.map((row) => [row.session, row]));
  const mark = (index: number) => markOf.get(start[index]?.id ?? "");

  // The turn's boundary before `since`: no turn that began before it is asked for, and every
  // event before the first received from `since` on was received before it.
  const reached = start.findIndex((_, index) => mark(index)?.x != null);
  let sinceBoundary = origin;
  for (let index = reached === -1 ? start.length - 1 : reached; index >= 0; index -= 1) {
    const n = mark(index)?.beforeX;
    if (n != null) {
      sinceBoundary = { index, n };
      break;
    }
  }
  const beyond =
    page.before === undefined ? -1 : start.findIndex((_, index) => mark(index)?.y != null);
  /**
   * The turn's boundary that leaves `turns` turns and one more after it before `before`: the
   * turns that completed after it are that many at the least. The boundary of `since` where
   * that is the later, or where fewer completed.
   */
  const boundaryLeaving = async (turns: number): Promise<Place> => {
    let skip = turns + 1;
    for (let index = beyond === -1 ? start.length - 1 : beyond; index >= 0; index -= 1) {
      const count = Number(mark(index)?.beforeY ?? 0);
      const session = start[index];
      if (index < sinceBoundary.index) {
        // Before the boundary of `since`, which is the later then.
        break;
      }
      if (count > skip && session !== undefined) {
        const y = index === beyond ? mark(index)?.y : undefined;
        const [nth] = await db
          .select({ n: transcriptEvents.n })
          .from(transcriptEvents)
          .where(
            and(
              eq(transcriptEvents.month, session.month),
              eq(transcriptEvents.sessionId, session.id),
              index === 0 ? gt(transcriptEvents.n, origin.n) : undefined,
              y == null ? undefined : lt(transcriptEvents.n, y),
              completed,
            ),
          )
          .orderBy(desc(transcriptEvents.n))
          .offset(skip)
          .limit(1);
        if (nth !== undefined && isAfter({ index, n: nth.n }, sinceBoundary)) {
          return { index, n: nth.n };
        }
        break;
      }
      skip -= count;
    }
    return sinceBoundary;
  };
  // Where what is asked for ends: the first turn's end from `before` on, which every turn that
  // began before it has ended by.
  let until: Place | undefined;
  if (beyond !== -1) {
    const n = mark(beyond)?.afterY;
    if (n != null) {
      until = { index: beyond, n };
    } else {
      for (let index = beyond + 1; index < start.length; index += 1) {
        const done = mark(index)?.firstDone;
        if (done != null) {
          until = { index, n: done };
          break;
        }
      }
    }
  }

  /**
   * The conversation as it stood at a place, or at the end: since when it is counted, and
   * through how many sessions; and `reset`, the place it is counted from, its last compaction
   * or the beginning of the session that began it.
   */
  const conversationAt = async (
    place: Place | undefined,
  ): Promise<{
    readonly conversation: Omit<ReadConversation, "last">;
    readonly reset: Place;
  }> => {
    const last = place?.index ?? start.length - 1;
    // The last compaction at the place or before it: each session's last, unless the place's
    // own came after the place, where the one before it in that session is asked for.
    let cut: Place | undefined;
    for (let index = last; index >= 0 && cut === undefined; index -= 1) {
      const n = mark(index)?.lastCompacted;
      if (n == null) {
        continue;
      }
      if (place === undefined || index < place.index || n <= place.n) {
        cut = { index, n };
      } else {
        const [earlier] = await db
          .select({ n: sql<number | null>`max(${transcriptEvents.n})` })
          .from(transcriptEvents)
          .where(and(within(start, index === 0 ? origin : { index, n: 0 }, place), compacted));
        cut = earlier?.n == null ? undefined : { index, n: earlier.n };
      }
    }
    const cutSession = cut === undefined ? undefined : start[cut.index];
    const [cutEvent] =
      cut === undefined || cutSession === undefined
        ? []
        : await db
            .select({ at: transcriptEvents.at })
            .from(transcriptEvents)
            .where(
              and(
                eq(transcriptEvents.month, cutSession.month),
                eq(transcriptEvents.sessionId, cutSession.id),
                eq(transcriptEvents.n, cut.n),
              ),
            );
    const compactedAt =
      cut === undefined || cutEvent === undefined ? undefined : { ...cut, at: cutEvent.at };
    let begun = 0;
    for (let index = last; index > 0; index -= 1) {
      if (start[index]?.resumed === false) {
        begun = index;
        break;
      }
    }
    const reset: Place =
      compactedAt !== undefined && compactedAt.index >= begun
        ? compactedAt
        : begun > 0
          ? { index: begun, n: 0 }
          : origin;
    return {
      conversation: {
        since:
          compactedAt !== undefined && reset === compactedAt
            ? compactedAt.at
            : (start[reset.index]?.startedAt ?? first.startedAt),
        from:
          compactedAt !== undefined && reset === compactedAt
            ? "compacted"
            : reset === origin && fromStart
              ? "kept"
              : "begun",
        sessions: last - reset.index + 1,
      },
      reset: { index: reset.index, n: reset.n },
    };
  };

  /**
   * The last turn the product counted after one place and up to another, or to the end, and
   * the place of the `status` that counted it. A place that is a turn's boundary is that
   * turn's end, which is the last where it was counted.
   */
  const countedIn = async (
    from: Place,
    to: Place | undefined,
  ): Promise<{ readonly turn: CountedTurn; readonly place: Place } | undefined> => {
    const COUNT = {
      session: transcriptEvents.sessionId,
      n: transcriptEvents.n,
      at: transcriptEvents.at,
      receivedAt: transcriptEvents.receivedAt,
      ...COUNTS,
    };
    const end = to === undefined ? undefined : start[to.index];
    const [itself] =
      to === undefined || end === undefined || !isAfter(to, from)
        ? []
        : await db
            .select(COUNT)
            .from(transcriptEvents)
            .where(
              and(
                eq(transcriptEvents.month, end.month),
                eq(transcriptEvents.sessionId, end.id),
                eq(transcriptEvents.n, to.n),
                counted,
              ),
            );
    const found = latest(
      itself !== undefined
        ? [itself]
        : await db
            .selectDistinctOn([transcriptEvents.sessionId], COUNT)
            .from(transcriptEvents)
            .where(and(within(start, from, to), counted))
            .orderBy(transcriptEvents.sessionId, desc(transcriptEvents.n)),
    );
    const cost = found === undefined ? undefined : turnCost(costOf(found));
    return found === undefined || cost === undefined
      ? undefined
      : {
          turn: { at: found.at, received: found.receivedAt, ...cost },
          place: { index: found.index, n: found.n },
        };
  };
  /** A counted turn as a conversation counted from `reset` says it: with its context where it lies after that place. */
  const standing = (
    found: { readonly turn: CountedTurn; readonly place: Place },
    reset: Place,
  ): CountedTurn | undefined =>
    isAfter(found.place, reset) ? found.turn : countedEarlier(found.turn);

  /** The turns read from a turn's boundary, up to `until` where it is said. */
  const readFrom = async (boundary: Place) => {
    const midway = isAfter(boundary, origin);
    const end = until !== undefined && isAfter(until, boundary) ? until : until && boundary;
    const rows = await db
      .select(COLUMNS)
      .from(transcriptEvents)
      .where(within(start, boundary, end))
      .orderBy(asc(transcriptEvents.sessionId), asc(transcriptEvents.n));
    const last = until === undefined ? undefined : start[until.index];
    const tail =
      end === undefined || end !== until || last === undefined
        ? []
        : await db
            .select(COLUMNS)
            .from(transcriptEvents)
            .where(
              and(
                eq(transcriptEvents.month, last.month),
                eq(transcriptEvents.sessionId, last.id),
                gt(transcriptEvents.n, until.n),
                eq(kind, "tool_call"),
                sql`${data}->>'parent' is not null`,
                // A call under one of a later turn's own is that turn's, which is not read.
                sql`not exists (select 1 from ${transcriptEvents} as later where later.month = ${transcriptEvents.month} and later.session_id = ${transcriptEvents.sessionId} and later.n > ${until.n} and later.kind = 'tool_call' and later.data->>'parent' is null and later.data->>'id' = ${data}->>'parent')`,
              ),
            )
            .orderBy(asc(transcriptEvents.n));
    // What came after the last turn read, to the event the next one begins with: how long
    // sub-agents went on past it (ADR-0332).
    const beyond =
      end === undefined || end !== until || last === undefined
        ? []
        : await db
            .select(COLUMNS)
            .from(transcriptEvents)
            .where(
              and(
                eq(transcriptEvents.month, last.month),
                eq(transcriptEvents.sessionId, last.id),
                gt(transcriptEvents.n, until.n),
                sql`${transcriptEvents.n} <= coalesce((select min(next.n) from ${transcriptEvents} as next where next.month = ${last.month} and next.session_id = ${last.id} and next.n > ${until.n} and next.data->>'parent' is null and (next.kind in ('assistant', 'thinking', 'tool_call', 'tool_result') or (next.kind in ('wake', 'person') and next.data->>'unread' is distinct from 'true') or (next.kind = 'status' and (next.data ? 'woken' or next.data->>'limit' = 'back' or next.data->>'cut' = 'back')))), 2147483647)`,
              ),
            )
            .orderBy(asc(transcriptEvents.n));
    const eventsOf = eventsBySession(rows);
    const tailOf = eventsBySession(tail);
    const beyondOf = eventsBySession(beyond);
    // The calls above the boundary that a sub-agent's call below names: of a turn before it,
    // the one before a compaction among them, which the whole conversation read counts it to.
    const head = start[boundary.index];
    const calls =
      boundary.n === 0 || head === undefined
        ? []
        : (
            await db.execute<{ id: string }>(sql`
              select distinct ${data}->>'id' as id from ${transcriptEvents}
              where ${transcriptEvents.month} = ${head.month} and ${transcriptEvents.sessionId} = ${head.id}
                and ${transcriptEvents.n} <= ${boundary.n}
                and ${kind} = 'tool_call' and ${data}->>'id' is not null
                and exists (select 1 from ${transcriptEvents} as below where below.month = ${head.month}
                  and below.session_id = ${head.id} and below.n > ${boundary.n} and below.kind = 'tool_call'
                  and below.data->>'parent' = ${data}->>'id')`)
          ).rows.map((row) => row.id);
    // The sub-agents at work in the background at the boundary: told to go on, and not said to
    // have ended by then. A few rows of the session, read in one pass over it.
    const running = new Set<string>();
    if (boundary.n > 0 && head !== undefined) {
      const said = await db
        .select({
          goesOn: sql<boolean>`(${goesOn})`,
          id: sql<string | null>`${data}->>'id'`,
          parent: sql<string | null>`${data}->>'parent'`,
        })
        .from(transcriptEvents)
        .where(
          and(
            eq(transcriptEvents.month, head.month),
            eq(transcriptEvents.sessionId, head.id),
            lte(transcriptEvents.n, boundary.n),
            or(goesOn, sql`(${kind} = 'status' and ${data} ? 'over')`),
          ),
        )
        .orderBy(asc(transcriptEvents.n));
      for (const { goesOn: on, id, parent } of said) {
        if (on && id !== null) {
          running.add(id);
        } else if (!on && parent !== null) {
          running.delete(parent);
        }
      }
    }
    return readTurns(
      start.slice(boundary.index, (end?.index ?? start.length - 1) + 1).map((session) => ({
        session: {
          id: session.id,
          startedAt: session.startedAt,
          ended: session.endedAt !== null,
          resumed: session.resumed,
        } satisfies TurnSession,
        events: eventsOf.get(session.id) ?? [],
        after: tailOf.get(session.id),
        beyond: beyondOf.get(session.id),
      })),
      fromStart,
      {
        conversation: midway ? (await conversationAt(boundary)).conversation : undefined,
        calls,
        running: [...running],
      },
    );
  };

  const inPage = (turn: ReadTurn) =>
    turn.received >= page.since && (page.before === undefined || turn.received < page.before);
  /** The turns asked for of those read from a boundary, the newest first, and how many of them make the page. */
  const pageFrom = async (from: Place) => {
    const read = await readFrom(from);
    const asked = read.turns.filter(inPage).reverse();
    // With the last of the `limit`, the turns the console received in the same moment.
    let count = Math.min(page.limit, asked.length);
    const moment = asked[count - 1]?.received.getTime();
    while (count < asked.length && asked[count]?.received.getTime() === moment) {
      count += 1;
    }
    return { boundary: from, read, asked, count };
  };
  // From the boundary that leaves the page and a turn more. Where the page's last moment
  // reaches the oldest turn read, more turns of that moment may lie before the boundary: a
  // batch holds no more events than `MAX_TRANSCRIPT_BATCH`, so a boundary that leaves as many
  // turns more shows where the moment begins. Where the turns after a boundary are fewer than
  // its count said, which a `status` that ended no turn would make, or the moment is not seen
  // whole even so, from the boundary before `since`.
  let found = await pageFrom(await boundaryLeaving(page.limit));
  const whole = () =>
    found.boundary === sinceBoundary ||
    (found.asked.length > page.limit && found.count < found.asked.length);
  if (!whole() && found.asked.length > page.limit) {
    found = await pageFrom(await boundaryLeaving(page.limit + MAX_TRANSCRIPT_BATCH));
  }
  if (!whole()) {
    found = await pageFrom(sinceBoundary);
  }
  const { read, boundary, asked } = found;
  const shown = asked.slice(0, found.count);
  const numbers = [
    ...new Set(
      shown.flatMap((turn) =>
        turn.woke.flatMap((signal) => (signal.number === undefined ? [] : [signal.number])),
      ),
    ),
  ];
  // Whether each signal waited is the signal's record (ADR-0214), not the transcript's.
  const waits =
    numbers.length === 0
      ? new Map<number, boolean>()
      : new Map(
          (
            await db
              .select({ number: agentSignals.number, waits: agentSignals.waits })
              .from(agentSignals)
              .where(
                and(eq(agentSignals.personId, personId), inArray(agentSignals.number, numbers)),
              )
          ).map((row) => [row.number, row.waits]),
        );
  // The conversation at the end: as the turns read leave it, or summed past them.
  const end = until === undefined ? undefined : await conversationAt(undefined);
  const conversation: ReadConversation | undefined =
    end === undefined ? read.conversation : { ...end.conversation, last: undefined };
  if (conversation !== undefined) {
    // The last turn counted, looked for from the end back: past the turns read, among them,
    // between where the conversation is read from and them, then before that. Each says its
    // context where it lies after the place the conversation at the end is counted from
    // (ADR-0270).
    const past =
      until === undefined || end === undefined ? undefined : await countedIn(until, undefined);
    if (past !== undefined && end !== undefined) {
      conversation.last = standing(past, end.reset);
    } else if (read.conversation?.last !== undefined) {
      // The turns read leave it as the conversation stood at their end: what began anew or
      // was compacted after `until` is not among them.
      conversation.last =
        until !== undefined && end !== undefined && isAfter(end.reset, until)
          ? countedEarlier(read.conversation.last)
          : read.conversation.last;
    } else {
      const between = isAfter(boundary, origin) ? await countedIn(origin, boundary) : undefined;
      conversation.last =
        between !== undefined
          ? standing(between, (end ?? (await conversationAt(undefined))).reset)
          : // Before where the conversation is read from: of a conversation before, or of
            // before the compaction the read begins after.
            countedEarlier(
              await countedBefore(
                database,
                sessions.slice(0, sessions.indexOf(start[0] ?? first)),
                { session: start[0], upTo: after, reach: page.reach },
              ),
            );
    }
    if (conversation.last !== undefined && conversation.last.received < page.reach) {
      conversation.last = undefined;
    }
  }
  return {
    turns: shown.map((turn) => ({
      ...turn,
      woke: turn.woke.map((signal) => ({
        ...signal,
        waited: signal.number === undefined ? false : (waits.get(signal.number) ?? false),
      })),
    })),
    more: asked.length > shown.length,
    conversation,
  };
}

/**
 * The last turn the product counted before what was read: of the session read from, up to the
 * turn's boundary it was read after, then of each session before it, the latest first, as far
 * back as `reach`. Each is read from its last event back, and the first found ends the read.
 */
async function countedBefore(
  database: Database,
  earlier: readonly {
    readonly id: string;
    readonly month: string;
    readonly lastEventAt: Date | null;
  }[],
  from: {
    readonly session: { readonly id: string; readonly month: string } | undefined;
    readonly upTo: number;
    readonly reach: Date;
  },
): Promise<CountedTurn | undefined> {
  const asked = [
    ...(from.session === undefined || from.upTo === 0
      ? []
      : [{ ...from.session, upTo: from.upTo as number | undefined }]),
    ...earlier
      .filter((session) => session.lastEventAt !== null && session.lastEventAt >= from.reach)
      .reverse()
      .map((session) => ({ ...session, upTo: undefined })),
  ];
  for (const session of asked) {
    const [found] = await drizzleOf(database)
      .select({
        at: transcriptEvents.at,
        receivedAt: transcriptEvents.receivedAt,
        ...COUNTS,
      })
      .from(transcriptEvents)
      .where(
        and(
          eq(transcriptEvents.month, session.month),
          eq(transcriptEvents.sessionId, session.id),
          session.upTo === undefined ? undefined : lte(transcriptEvents.n, session.upTo),
          completed,
          sql`${data} ? 'read'`,
        ),
      )
      .orderBy(desc(transcriptEvents.n))
      .limit(1);
    const cost = found === undefined ? undefined : turnCost(costOf(found));
    if (found !== undefined && cost !== undefined) {
      return { at: found.at, received: found.receivedAt, ...cost };
    }
  }
  return undefined;
}
