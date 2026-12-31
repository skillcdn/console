import {
  RUNNER_SOURCE,
  RUNNER_WAKES,
  type RunnerWake,
  TOOL_CALLS_SAID,
  type ToolCallsSaid,
  TURN_OVER_LINES,
  TURN_UNHEARD_LINES,
  type TurnEnd,
  worksInCloud,
} from "@skillcdn/console/api";
import {
  and,
  asc,
  type Column,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import {
  beginsTurn,
  type CountedTurn,
  countedEarlier,
  goingOn,
  type ReadConversation,
  type ReadTurn,
  readTurns,
  type TurnEvent,
  type TurnSignal,
  type TurnsMidway,
  turnCost,
} from "../../transcript-turns.js";
import { isSignalNumber, momentOf } from "../../transcript-work.js";
import { type Database, drizzleOf } from "../client.js";
import { transcriptEvents, transcriptSessions } from "../schema.js";
import { callMark, MARK_OF_EVENT, type TranscriptMark } from "../transcript-marks.js";
import { type SignalRecorded, signalsRecorded } from "./agent-runners.js";
import { attachedMonths, firstReceivedFrom } from "./transcript.js";

// What an agent account's turns cost, read off its transcript (ADR-0233, ADR-0265): the
// sessions the turns asked for are in, read as kinds, facts and moments, never as words. What
// the database keeps alone is read: a month put away holds its events apart.
//
// A page costs what it holds, wherever in the account's history it lies: weeks of events after
// it, and the months a conversation goes back, are not gone through for it. Where a stretch of
// moments begins in a session is found by halves, since a session's events are received in the
// order of their numbers; where its turns completed, which sub-agents went on past one and what
// they called, where the conversation was last compacted and which turn was last counted is found
// by the index of the events that say so (`transcript-marks.ts`); and of the events only those of the
// turns asked for come out of the database, from a turn's boundary before the first of them on,
// no further than the turn under way at the end of the page, so many at a time.

/** How many events one statement hands over at the most: a page with more is read by several, and nobody waits for a connection behind a long one. */
const EVENTS_A_READ = 5_000;
/** How many events a page goes through at the most: one whose turns hold more ends sooner than asked, with a whole turn at the least, and says that there are more. */
export const TURNS_EVENTS_A_PAGE = 20_000;
/** How many sessions one statement looks into, each by a search of the index of its own. */
const SESSIONS_A_READ = 50;

const data = transcriptEvents.data;
const kind = transcriptEvents.kind;
const mark = sql`${sql.raw(MARK_OF_EVENT)}`;
const marked = (what: TranscriptMark) => sql`${mark} = ${sql.raw(`'${what}'`)}`;
/** A turn completed there, the session's own. */
const completed = sql<boolean>`coalesce(${mark} in ('counted', 'completed'), false)`;
/** A line of the session's own that lets a turn go, nobody having heard how it ended (ADR-0391). It marks nothing: a page is read from the end of a turn that completed, and comes past every such line after it. */
const unheard = sql`coalesce(${kind} in ('status', 'error') and ${data}->>'parent' is null and ${inArray(sql`${data}->>'line'`, [...TURN_UNHEARD_LINES])}, false)`;
const handed = sql`${kind} in ('wake', 'person')`;
const unread = sql<boolean>`coalesce(${data}->>'unread' = 'true', false)`;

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
/** What a session's driver knows of its product's tool calls, by its word (ADR-0391). */
const toolCallsOf = (value: string | null): ToolCallsSaid | undefined =>
  TOOL_CALLS_SAID.find((said) => said === value);

export interface AccountTurns {
  /**
   * The turns that began from `since` on and before `before`, the newest first: `limit` of
   * them, and with them those the console received in the same moment as the last; or fewer,
   * where they hold more events than a page goes through (`TURNS_EVENTS_A_PAGE`).
   */
  readonly turns: (Omit<ReadTurn, "woke"> & {
    readonly woke: (TurnSignal & {
      readonly waited: boolean;
      readonly sender: SignalRecorded["sender"];
    })[];
  })[];
  readonly more: boolean;
  readonly conversation: ReadConversation | undefined;
}

export interface TurnsPage {
  readonly since: Date;
  readonly before: Date | undefined;
  readonly limit: number;
  /** As far back as the asker reads the transcript: no turn older is named, even by its count. */
  readonly reach: Date;
}

interface Listed {
  readonly id: string;
  readonly month: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly resumed: boolean;
  /** The number of its last event, as its row was read: what comes after is none of this answer. */
  readonly events: number;
  readonly lastEventAt: Date | null;
  readonly toolCalls: string | null;
  readonly driver: string | null;
}

/** A place in the sessions read, in the order they began: after the event `n` of the one at `index`. */
interface Place {
  readonly index: number;
  readonly n: number;
}
const isAfter = (one: Place, other: Place): boolean =>
  one.index > other.index || (one.index === other.index && one.n > other.n);
const isAt = (one: Place, other: Place): boolean => one.index === other.index && one.n === other.n;

/** Events of one session that follow one another: those after `low`, up to `high`. */
interface Stretch {
  readonly session: Listed;
  readonly low: number;
  readonly high: number;
}

/** The events between two places by their sessions, in order: `most` of them at a time, of so many sessions as one statement asks. */
function* stretches(
  sessions: readonly Listed[],
  from: Place,
  to: Place,
  most: number,
): Generator<readonly Stretch[]> {
  let some: Stretch[] = [];
  let room = most;
  for (const [index, session] of sessions.entries()) {
    if (index < from.index || index > to.index) {
      continue;
    }
    const end = index === to.index ? to.n : session.events;
    let low = index === from.index ? from.n : 0;
    while (low < end) {
      const high = Math.min(end, low + room);
      some.push({ session, low, high });
      room -= high - low;
      low = high;
      if (room === 0 || some.length === SESSIONS_A_READ) {
        yield some;
        some = [];
        room = most;
      }
    }
  }
  if (some.length > 0) {
    yield some;
  }
}

/** The place so many events before another, or `floor` where that is the later. */
function placeBefore(sessions: readonly Listed[], to: Place, events: number, floor: Place): Place {
  let left = events;
  for (let index = to.index; index >= floor.index; index -= 1) {
    const end = index === to.index ? to.n : (sessions[index]?.events ?? 0);
    const begin = index === floor.index ? floor.n : 0;
    if (end - begin >= left) {
      return { index, n: end - left };
    }
    left -= end - begin;
  }
  return floor;
}

const ofSession = (session: Pick<Listed, "id" | "month">) =>
  and(eq(transcriptEvents.month, session.month), eq(transcriptEvents.sessionId, session.id));
const inStretch = ({ session, low, high }: Stretch) =>
  and(ofSession(session), gt(transcriptEvents.n, low), lte(transcriptEvents.n, high));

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

/** The line of a cut of the session's own (ADR-0321), and not that the agent is brought back to it. */
const cut = sql`${kind} = 'status' and ${data}->>'parent' is null and coalesce(jsonb_typeof(${data}->'cut') = 'string' and ${data}->>'cut' <> 'back', false)`;

/** A line of the session's own by which a turn is over with no word that it completed. */
const over = sql`coalesce(${kind} in ('status', 'error') and ${data}->>'parent' is null and ${inArray(sql`${data}->>'line'`, [...TURN_OVER_LINES])}, false)`;
/** The end of a turn of the session's own, however it ended. */
const ends = sql`(${completed} or ${over} or ${cut})`;
/** Something handed to the account, and taken. */
const handedOver = sql`(${data}->>'parent' is null and ${handed} and not ${unread})`;
/** A call of the session's own. */
const calls = sql`(${data}->>'parent' is null and ${kind} = 'tool_call')`;
/** What a turn is told by where none is under way: something handed, or the product at work. */
const working = sql`(${handedOver} or (${data}->>'parent' is null and ${kind} in ('assistant', 'thinking', 'tool_call', 'tool_result')))`;

/** A call of the session's own by which an account said that it is ready to move, as every driver tells of a command it runs. */
const saysReady = sql<boolean>`coalesce(${kind} = 'tool_call' and ${data}->>'parent' is null and ${transcriptEvents.text} like '%agent move%--ready%', false)`;

/**
 * Whether an account worked on after it said, at a moment, that it is ready to move: what was
 * handed to it, or what it called, beyond that call in the turn it said so in, or a turn that
 * began since that one was over, whether or not that is over by now. What it says itself as that
 * turn ends is none. Where no call that said so is found, what the rest of that turn called is
 * not known to come after it, and what was handed to it alone counts. What was put away
 * meanwhile says nothing, and counts as work.
 */
export async function workedOnSince(
  database: Database,
  personId: string,
  since: Date,
): Promise<boolean> {
  const db = drizzleOf(database);
  const sessions = await db
    .select({
      id: transcriptSessions.id,
      month: transcriptSessions.month,
      startedAt: transcriptSessions.startedAt,
    })
    .from(transcriptSessions)
    .where(
      and(eq(transcriptSessions.personId, personId), gt(transcriptSessions.lastEventAt, since)),
    )
    .orderBy(asc(transcriptSessions.startedAt));
  if (sessions.length === 0) {
    return false;
  }
  const attached = await attachedMonths(database);
  if (sessions.some(({ month }) => !attached.has(month))) {
    return true;
  }
  let ended = false;
  for (const { id, month, startedAt } of sessions) {
    // A session that began since is none that turn was in: it was over with its own.
    ended ||= startedAt > since;
    const its = and(eq(transcriptEvents.month, month), eq(transcriptEvents.sessionId, id));
    const holds = async (...what: readonly (SQL | undefined)[]): Promise<boolean> => {
      const [more] = await db
        .select({ n: transcriptEvents.n })
        .from(transcriptEvents)
        .where(and(its, ...what))
        .limit(1);
      return more !== undefined;
    };
    const received = gt(transcriptEvents.receivedAt, since);
    if (ended) {
      if (await holds(received, working)) {
        return true;
      }
      continue;
    }
    ended = true;
    const [end] = await db
      .select({ n: transcriptEvents.n })
      .from(transcriptEvents)
      .where(and(its, received, ends))
      .orderBy(asc(transcriptEvents.n))
      .limit(1);
    const within = end === undefined ? undefined : lt(transcriptEvents.n, end.n);
    const [last] = await db
      .select({ n: transcriptEvents.n, saysReady })
      .from(transcriptEvents)
      .where(and(its, within, sql`(${saysReady} or ${ends})`))
      .orderBy(desc(transcriptEvents.n))
      .limit(1);
    const rest =
      last?.saysReady === true
        ? [gt(transcriptEvents.n, last.n), sql`(${handedOver} or ${calls})`]
        : [received, handedOver];
    if (
      (await holds(within, ...rest)) ||
      (end !== undefined && (await holds(gt(transcriptEvents.n, end.n), working)))
    ) {
      return true;
    }
  }
  return false;
}

/** The driver of a session, by which its product works where its runner is, or away from it (ADR-0391). */
const DRIVER = sql<string | null>`${transcriptSessions.product}->>'driver'`;

/** Milliseconds, as a moment is made from: the driver reads a moment a hundred times slower. */
const msOf = (moment: Column) => sql`(extract(epoch from ${moment}) * 1000)::float8`;
/** The kinds that say more than whose call an event is, each of which says little of it. */
const saying = sql`${kind} in ('status', 'wake', 'person', 'error')`;

/**
 * An event as a turn is read off it: its kind, its facts and its moments. A page goes through
 * thousands, and most are calls and answers: what those never say comes in one column, empty for them.
 */
const EVENT = sql`${transcriptEvents.sessionId} as session, ${transcriptEvents.n} as n, ${kind} as kind,
  ${msOf(transcriptEvents.at)} as at, ${msOf(transcriptEvents.receivedAt)} as received,
  ${data}->>'parent' as parent,
  case when ${kind} in ('tool_call', 'tool_result') then ${data}->>'id' end as call,
  ${kind} = 'tool_call' and ${data} ? 'starts' as starts,
  ${kind} = 'tool_result' and coalesce(${data}->>'background' = 'true', false) as background,
  ${unread} as unread,
  case when ${saying} then json_build_object(
    'over', ${kind} = 'status' and ${data} ? 'over',
    'cut', ${cut},
    'cutAt', case when ${cut} then ${data}->>'at' end,
    'again', ${kind} = 'error' and ${data} ? 'attempt',
    'completed', ${completed},
    'unheard', ${unheard},
    'read', case when ${completed} then ${data}->>'read' end,
    'cached', case when ${completed} then ${data}->>'cached' end,
    'written', case when ${completed} then ${data}->>'written' end,
    'context', case when ${completed} then ${data}->>'context' end,
    'signal', case when ${handed} then ${data}->>'signal' end,
    'source', case when ${handed} then ${data}->>'source' end,
    'signalKind', case when ${handed} then ${data}->>'kind' end,
    'key', case when ${handed} then ${data}->>'key' end,
    'runner', case when ${kind} = 'status' and ${data}->>'parent' is null then coalesce(${data}->>'woken',
      case when ${data}->>'limit' = 'back' then 'back' when ${data}->>'cut' = 'back' then 'cut' end) end
  ) end as said`;

/** An event as a row the query answered. */
type EventRow = {
  readonly session: string;
  readonly n: number;
  readonly kind: TurnEvent["kind"];
  readonly at: number;
  readonly received: number;
  readonly parent: string | null;
  /** The call a `tool_call` makes, or a `tool_result` answers. */
  readonly call: string | null;
  readonly starts: boolean;
  /** An answer that says the sub-agent its call started goes on in the background (ADR-0161). */
  readonly background: boolean;
  readonly unread: boolean;
  readonly said: {
    readonly over: boolean;
    readonly cut: boolean;
    readonly cutAt: string | null;
    readonly again: boolean;
    readonly completed: boolean;
    readonly unheard: boolean;
    readonly read: string | null;
    readonly cached: string | null;
    readonly written: string | null;
    readonly context: string | null;
    readonly signal: string | null;
    readonly source: string | null;
    readonly signalKind: string | null;
    readonly key: string | null;
    /** What a `status` of the session's own says the runner began a turn for with a word of its own (ADR-0237): `woken`, or the way back from a usage limit or a cut. */
    readonly runner: string | null;
  } | null;
};

const NOTHING_SAID: NonNullable<EventRow["said"]> = {
  over: false,
  cut: false,
  cutAt: null,
  again: false,
  completed: false,
  unheard: false,
  read: null,
  cached: null,
  written: null,
  context: null,
  signal: null,
  source: null,
  signalKind: null,
  key: null,
  runner: null,
};

const toEvent = (row: EventRow): TurnEvent => {
  const said = row.said ?? NOTHING_SAID;
  return {
    n: row.n,
    kind: row.kind,
    at: new Date(row.at),
    receivedAt: new Date(row.received),
    parent: wordOf(row.parent),
    call: row.kind === "tool_call" ? wordOf(row.call) : undefined,
    answers: row.kind === "tool_result" ? wordOf(row.call) : undefined,
    starts: row.starts === true,
    background: row.background === true,
    over: said.over === true,
    cut: said.cut === true ? { at: momentOf(said.cutAt) } : undefined,
    again: said.again === true,
    unread: row.unread === true,
    completed: said.completed === true,
    unheard: said.unheard === true,
    ...costOf(said),
    signal:
      row.kind === "wake" || row.kind === "person"
        ? {
            number: signalOf(said.signal),
            source: wordOf(said.source),
            kind: wordOf(said.signalKind),
            key: wordOf(said.key),
          }
        : undefined,
    runner: runnerOf(said.runner),
  };
};

/** The events of a session that something holds of, in order: the first `most` of them, where that is said. */
async function eventsWhere(
  database: Database,
  session: Pick<Listed, "id" | "month">,
  holds: SQL | undefined,
  most?: number,
): Promise<TurnEvent[]> {
  const { rows } = await drizzleOf(database).execute<EventRow>(
    sql`select ${EVENT} from ${transcriptEvents} where ${and(ofSession(session), holds)} order by ${transcriptEvents.n} ${most === undefined ? sql`` : sql`limit ${most}`}`,
  );
  return rows.map(toEvent);
}

/** Reads events of some sessions, each session's in order, into what was read of them before. */
async function readInto(
  database: Database,
  eventsOf: Map<string, TurnEvent[]>,
  some: readonly Stretch[],
): Promise<void> {
  if (some.length === 0) {
    return;
  }
  // A search by the key for each stretch, whatever the database thinks of how many they are.
  const { rows } = await drizzleOf(database).execute<EventRow>(
    sql.join(
      some.map((one) => sql`select ${EVENT} from ${transcriptEvents} where ${inStretch(one)}`),
      sql` union all `,
    ),
  );
  const read = new Map<string, TurnEvent[]>();
  for (const row of rows) {
    const events = read.get(row.session) ?? [];
    read.set(row.session, events);
    events.push(toEvent(row));
  }
  for (const [session, events] of read) {
    events.sort((one, other) => one.n - other.n);
    const before = eventsOf.get(session);
    if (before === undefined) {
      eventsOf.set(session, events);
    } else {
      before.push(...events);
    }
  }
}

/** The end of a turn that lies nearest: the last up to an event's number, or the first from it on; nothing where there is none. */
async function turnEnd(
  database: Database,
  session: Pick<Listed, "id" | "month">,
  side: "up to" | "from",
  n: number,
): Promise<number | undefined> {
  const number = transcriptEvents.n;
  const of = (what: TranscriptMark) =>
    side === "up to"
      ? sql`(select max(${number}) from ${transcriptEvents} where ${ofSession(session)} and ${marked(what)} and ${lte(number, n)})`
      : sql`(select min(${number}) from ${transcriptEvents} where ${ofSession(session)} and ${marked(what)} and ${gte(number, n)})`;
  // Each mark by itself: the index has the events of one in the order of their numbers.
  const { rows } = await drizzleOf(database).execute<{ n: number | null }>(
    side === "up to"
      ? sql`select greatest(${of("counted")}, ${of("completed")}) as n`
      : sql`select least(${of("counted")}, ${of("completed")}) as n`,
  );
  return rows[0]?.n ?? undefined;
}

/** The last event of some sessions with a mark, by its place among them: looked for in the latest first, and in more of them with every statement. */
async function lastMarked(
  database: Database,
  sessions: readonly Listed[],
  what: TranscriptMark,
): Promise<Place | undefined> {
  let end = sessions.length;
  for (let some = SESSIONS_A_READ; end > 0; some *= 4) {
    const from = Math.max(0, end - some);
    const asked = sessions.slice(from, end);
    const { rows } = await drizzleOf(database).execute<{ at: number; n: number }>(sql`
      select asked.at::int as at, found.n from unnest(
        ${sql.param(asked.map((session) => session.id))}::uuid[],
        ${sql.param(asked.map((session) => session.month))}::text[]
      ) with ordinality as asked(id, month, at) cross join lateral (
        select ${transcriptEvents.n} as n from ${transcriptEvents}
        where ${transcriptEvents.month} = asked.month and ${transcriptEvents.sessionId} = asked.id
          and ${marked(what)}
        order by ${transcriptEvents.n} desc limit 1
      ) as found order by asked.at desc limit 1`);
    const [found] = rows;
    if (found !== undefined) {
      return { index: from + found.at - 1, n: found.n };
    }
    end = from;
  }
  return undefined;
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
  page: TurnsPage,
): Promise<AccountTurns> {
  const db = drizzleOf(database);
  // Only what the database keeps is read: a session of a month put away holds no events here.
  const months = [...(await attachedMonths(database))];
  const sessions: Listed[] =
    months.length === 0
      ? []
      : await db
          .select({
            id: transcriptSessions.id,
            month: transcriptSessions.month,
            startedAt: transcriptSessions.startedAt,
            endedAt: transcriptSessions.endedAt,
            resumed: transcriptSessions.resumed,
            events: transcriptSessions.events,
            lastEventAt: transcriptSessions.lastEventAt,
            toolCalls: sql<string | null>`${transcriptSessions.product}->>'tools'`,
            driver: DRIVER,
          })
          .from(transcriptSessions)
          .where(
            and(
              eq(transcriptSessions.personId, personId),
              inArray(transcriptSessions.month, months),
            ),
          )
          .orderBy(asc(transcriptSessions.startedAt), asc(transcriptSessions.id));
  if (!sessions.some((session) => session.lastEventAt !== null)) {
    return { turns: [], more: false, conversation: undefined };
  }
  const { turns, more } = await turnsAsked(database, sessions, page);
  const numbers = [
    ...new Set(
      turns.flatMap((turn) =>
        turn.woke.flatMap((signal) => (signal.number === undefined ? [] : [signal.number])),
      ),
    ),
  ];
  // Whether each signal waited (ADR-0214) and whose word it was is the signal's record, not the
  // transcript's.
  const recorded = await signalsRecorded(db, personId, numbers);
  return {
    turns: turns.map((turn) => ({
      ...turn,
      woke: turn.woke.map((signal) => {
        const of = signal.number === undefined ? undefined : recorded.get(signal.number);
        return { ...signal, waited: of?.waits ?? false, sender: of?.sender };
      }),
    })),
    more,
    conversation: await conversationOf(database, sessions, page.reach),
  };
}

/** The turns a page asks for, the newest first, and whether there are more before them. */
async function turnsAsked(
  database: Database,
  sessions: readonly Listed[],
  page: TurnsPage,
): Promise<{ readonly turns: readonly ReadTurn[]; readonly more: boolean }> {
  const NONE = { turns: [], more: false };
  const heardFrom = (moment: Date) =>
    sessions.findIndex((session) => session.lastEventAt !== null && session.lastEventAt >= moment);
  /** The place before the first event of a session that was received from a moment on. */
  const placeOf = async (index: number, moment: Date): Promise<Place> => {
    const session = sessions[index];
    if (session !== undefined && session.startedAt >= moment) {
      return { index, n: 0 };
    }
    const n = session && (await firstReceivedFrom(database, session, moment));
    return { index, n: n === undefined ? (session?.events ?? 0) : n - 1 };
  };
  const reached = heardFrom(page.since);
  const oldest = sessions[reached];
  if (oldest === undefined) {
    return NONE;
  }
  // The turn's end before `since`, or where its session begins: a turn is of one session, and
  // none that began before that end is asked for.
  const since = await placeOf(reached, page.since);
  const floor: Place = {
    index: reached,
    n: since.n === 0 ? 0 : ((await turnEnd(database, oldest, "up to", since.n)) ?? 0),
  };
  // Where what is asked for ends, and where the turn under way there does: the first turn's end
  // from there on, or its session's. None is under way where one ended just there.
  const beyond = page.before === undefined ? -1 : heardFrom(page.before);
  const newest = sessions[beyond];
  let end: Place =
    page.before === undefined || newest === undefined
      ? { index: sessions.length - 1, n: sessions.at(-1)?.events ?? 0 }
      : await placeOf(beyond, page.before);
  if (!isAfter(end, floor)) {
    return NONE;
  }
  let until: Place =
    newest === undefined || end.n === 0
      ? end
      : {
          index: beyond,
          n: (await turnEnd(database, newest, "from", end.n)) ?? newest.events,
        };

  /** Where turns completed between two places, in order. */
  const endsBetween = async (from: Place, to: Place): Promise<Place[]> => {
    const db = drizzleOf(database);
    const places: Place[] = [];
    const indexOf = new Map(sessions.map((session, index) => [session.id, index]));
    for (const some of stretches(sessions, from, to, Number.POSITIVE_INFINITY)) {
      const each = some.map((one) =>
        db
          .select({ session: transcriptEvents.sessionId, n: transcriptEvents.n })
          .from(transcriptEvents)
          .where(and(inStretch(one), sql`${mark} in ('counted', 'completed')`)),
      );
      const [first, second, ...others] = each;
      if (first !== undefined) {
        const rows = second === undefined ? await first : await unionAll(first, second, ...others);
        places.push(...rows.map((row) => ({ index: indexOf.get(row.session) ?? -1, n: row.n })));
      }
    }
    return places.sort((one, other) => one.index - other.index || one.n - other.n);
  };

  /**
   * A turn's boundary to read from: the end of a turn, or the beginning of a session, that leaves
   * so many completed turns before the page's end, or `floor` where fewer are left. It lies no
   * more than `most` events back, unless not one boundary does, and says where that bound cut it short.
   */
  const boundaryLeaving = async (
    turns: number,
    most: number,
  ): Promise<{ readonly place: Place; readonly short: boolean }> => {
    // Looked for among so many events as the turns may hold, and among four times as many where
    // they hold more.
    for (let events = Math.min(turns * 50, most); ; events *= 4) {
      const from = placeBefore(sessions, end, events, floor);
      const ends = await endsBetween(from, end);
      const place = ends.at(-1 - turns);
      if (place !== undefined) {
        return { place, short: false };
      }
      if (isAt(from, floor)) {
        return { place: floor, short: false };
      }
      if (events >= most) {
        const begun: Place = from.n === 0 ? from : { index: from.index + 1, n: 0 };
        const [first = begun] = ends;
        const least = isAfter(first, begun) ? begun : first;
        if (isAfter(end, least)) {
          return { place: least, short: true };
        }
      } else if (events * 4 > most) {
        events = most / 4;
      }
    }
  };

  /** The turns read from a turn's boundary, to the end of the one under way where the page ends. */
  const readFrom = async (boundary: Place): Promise<readonly ReadTurn[]> => {
    const eventsOf = new Map<string, TurnEvent[]>();
    for (const some of stretches(sessions, boundary, until, EVENTS_A_READ)) {
      await readInto(database, eventsOf, some);
    }
    const head = sessions[boundary.index];
    const last = sessions[until.index];
    const midway =
      boundary.n === 0 || head === undefined
        ? undefined
        : await midwayAt(database, head, boundary.n, eventsOf.get(head.id) ?? []);
    const past =
      last === undefined || until.n === last.events
        ? undefined
        : await goneOnPast(database, last, until.n, eventsOf.get(last.id) ?? []);
    return readTurns(
      sessions.slice(boundary.index, until.index + 1).map((session) => ({
        session: {
          id: session.id,
          ended: session.endedAt !== null,
          toolCalls: toolCallsOf(session.toolCalls),
          away: worksInCloud(session.driver ?? undefined),
        },
        events: eventsOf.get(session.id) ?? [],
        ...(session === last ? past : {}),
      })),
      midway,
    );
  };

  // From the boundary that leaves the page and a turn more. The turns received in the oldest
  // moment read may have others of that moment before the boundary, which are on no other page:
  // they are shown where everything was read, and otherwise from a boundary further back, unless
  // the page went through as many events as it may and has others to show. Where not one turn
  // lies after a boundary, what is asked for ends there: events that begin none, or a turn's end
  // said twice, are no reason to say that there is none, and a page that holds none is the last.
  let most = TURNS_EVENTS_A_PAGE;
  for (let turns = page.limit + 1; ; turns *= 4) {
    const { place, short } = await boundaryLeaving(turns, most);
    const asked = (await readFrom(place))
      .filter(
        (turn) =>
          turn.received >= page.since && (page.before === undefined || turn.received < page.before),
      )
      .reverse();
    const momentOfTurn = (index: number) => asked[index]?.received.getTime();
    let whole = asked.length;
    if (!isAt(place, floor)) {
      while (whole > 0 && momentOfTurn(whole - 1) === momentOfTurn(asked.length - 1)) {
        whole -= 1;
      }
    }
    if (asked.length === 0 && !isAt(place, floor)) {
      end = place;
      until = place;
      continue;
    }
    let count = Math.min(page.limit, asked.length);
    while (count < asked.length && momentOfTurn(count) === momentOfTurn(count - 1)) {
      count += 1;
    }
    if (count <= whole || (short && whole > 0)) {
      const shown = asked.slice(0, Math.min(count, whole));
      return { turns: shown, more: asked.length > shown.length };
    }
    if (short) {
      most *= 4;
    }
  }
}

/** The calls named by what sub-agents did among some events, but for those made among them. */
function callsAbove(events: readonly TurnEvent[]): string[] {
  const made = new Set(events.flatMap((event) => event.call ?? []));
  return [
    ...new Set(
      events.flatMap(({ kind: what, parent }) =>
        what === "tool_call" && parent !== undefined && !made.has(parent) ? [parent] : [],
      ),
    ),
  ];
}

/**
 * What of a session lies before a turn's boundary in it that the turns after are read with: the
 * sub-agents at work in the background there, told to go on and not said to have ended by then;
 * and of the calls the events read name and do not hold, those made before it. Each is, where a
 * sub-agent went on, which may have called others; where none did, one that called something then.
 */
async function midwayAt(
  database: Database,
  session: Listed,
  n: number,
  read: readonly TurnEvent[],
): Promise<TurnsMidway> {
  const db = drizzleOf(database);
  const told = await eventsWhere(
    database,
    session,
    and(marked("background"), lte(transcriptEvents.n, n)),
  );
  const running = [...goingOn(new Set(), told)];
  const named = callsAbove(read);
  if (named.length === 0 || running.length > 0) {
    return { calls: named, running };
  }
  const { rows } = await db.execute<{ call: string }>(sql`
    select asked.call from unnest(${sql.param(named)}::text[], ${sql.param(named.map(callMark))}::text[]) as asked(call, mark)
    where exists (select 1 from ${transcriptEvents} where ${ofSession(session)}
      and ${mark} = asked.mark and ${lte(transcriptEvents.n, n)})`);
  return { calls: rows.map((row) => row.call), running };
}

/**
 * What of a session goes on past the last turn read from it: the events up to the one the next
 * turn begins with, which say how long sub-agents were at work there (ADR-0332); and the calls
 * its turns' sub-agents make from there on, and those that these start, however much later.
 */
async function goneOnPast(
  database: Database,
  session: Listed,
  n: number,
  read: readonly TurnEvent[],
): Promise<{ readonly after: readonly TurnEvent[]; readonly beyond: readonly TurnEvent[] }> {
  const beyond: TurnEvent[] = [];
  // A turn follows another at once as a rule, and what sub-agents do for hours between is not little.
  for (let low = n, some = 100; low < session.events; some = EVENTS_A_READ) {
    const high = Math.min(session.events, low + some);
    const events = await eventsWhere(
      database,
      session,
      and(gt(transcriptEvents.n, low), lte(transcriptEvents.n, high)),
    );
    const next = events.findIndex(beginsTurn);
    beyond.push(...(next === -1 ? events : events.slice(0, next + 1)));
    low = next === -1 ? high : session.events;
  }
  const after: TurnEvent[] = [];
  const made = new Set(read.flatMap((event) => event.call ?? []));
  const named = read.flatMap((event) => (event.starts ? event.call : event.parent) ?? []);
  const asked = new Set(named.filter((call) => made.has(call)));
  let calls = [...asked];
  while (calls.length > 0) {
    const events = await eventsWhere(
      database,
      session,
      and(sql`${mark} = any(${sql.param(calls.map(callMark))}::text[])`, gt(transcriptEvents.n, n)),
    );
    after.push(...events);
    calls = events
      .flatMap((event) => (event.starts ? (event.call ?? []) : []))
      .filter((call) => !asked.has(call));
    for (const call of calls) {
      asked.add(call);
    }
  }
  return { after: after.sort((one, other) => one.n - other.n), beyond };
}

/**
 * The account's conversation as it stands: since when it is counted, its last compaction or the
 * beginning of the session that began it, as far back as the database keeps; through how many
 * sessions; and the last turn the product counted, no older than `reach`, with its context where
 * it lies after that place (ADR-0270). Whether it does is told by where the turn lies among the
 * events and never by its moment: a turn's moment is its runner's clock, and the moment a session
 * began the console's.
 */
async function conversationOf(
  database: Database,
  sessions: readonly Listed[],
  reach: Date,
): Promise<ReadConversation | undefined> {
  const db = drizzleOf(database);
  let begun = sessions.length - 1;
  while (begun > 0 && sessions[begun]?.resumed === true) {
    begun -= 1;
  }
  const session = sessions[begun];
  if (session === undefined) {
    return undefined;
  }
  const eventAt = async (place: Place) => {
    const of = sessions[place.index];
    const [found] =
      of === undefined
        ? []
        : await db
            .select({
              at: transcriptEvents.at,
              receivedAt: transcriptEvents.receivedAt,
              ...COUNTS,
            })
            .from(transcriptEvents)
            .where(and(ofSession(of), eq(transcriptEvents.n, place.n)));
    return found;
  };
  const cutAt = await lastMarked(database, sessions.slice(begun), "compacted");
  const reset: Place =
    cutAt === undefined ? { index: begun, n: 0 } : { index: begun + cutAt.index, n: cutAt.n };
  const compacted = cutAt === undefined ? undefined : await eventAt(reset);
  // Only in the sessions something was heard of since: an older turn is none the asker reads.
  const heard = sessions.findIndex(
    ({ lastEventAt }) => lastEventAt !== null && lastEventAt >= reach,
  );
  const found =
    heard === -1 ? undefined : await lastMarked(database, sessions.slice(heard), "counted");
  const place = found === undefined ? undefined : { index: heard + found.index, n: found.n };
  const counted = place === undefined ? undefined : await eventAt(place);
  const cost = counted === undefined ? undefined : turnCost(costOf(counted));
  let last: CountedTurn | undefined;
  if (place !== undefined && counted !== undefined && cost !== undefined) {
    const turn = { at: counted.at, received: counted.receivedAt, ...cost };
    last =
      counted.receivedAt < reach ? undefined : isAfter(place, reset) ? turn : countedEarlier(turn);
  }
  return {
    since: compacted?.at ?? session.startedAt,
    from: compacted !== undefined ? "compacted" : session.resumed ? "kept" : "begun",
    sessions: sessions.length - reset.index,
    last,
  };
}

/** How many events that say how a turn went are read of it: more in one turn, and how it went is not said. */
const MARKS_READ = 200;
/** How often a turn that did not come through is followed into the one its runner went on with it in. */
const BROUGHT_BACK = 4;

/**
 * How the turn went that a signal was handed to an account in (ADR-0397), from the event of the
 * session that says it was: as `readTurns` tells it, by the events alone that begin and end one,
 * and no further than the first turn that completed from there on.
 * A turn that was cut or that an error ended is followed into the next where that is the same
 * work gone on with: by a word of the runner's own, back from a usage limit or from a cut, or by
 * the same signal, handed over once more. One the session ended on before the product took it
 * began no turn and is handed over no more: it is told as one that was cut off. Nothing where
 * the database keeps no such event, or nobody heard how the turn ended.
 */
export async function howTurnWent(
  database: Database,
  personId: string,
  handedAt: { readonly signal: number; readonly session: string; readonly n: number },
): Promise<TurnEnd | undefined> {
  const db = drizzleOf(database);
  const months = await attachedMonths(database);
  let place: { readonly session: string; readonly n: number } = handedAt;
  let how: TurnEnd | undefined;
  for (let again = 0; again <= BROUGHT_BACK; again += 1) {
    const [session] = await db
      .select({
        id: transcriptSessions.id,
        month: transcriptSessions.month,
        startedAt: transcriptSessions.startedAt,
        endedAt: transcriptSessions.endedAt,
        driver: DRIVER,
      })
      .from(transcriptSessions)
      .where(
        and(eq(transcriptSessions.id, place.session), eq(transcriptSessions.personId, personId)),
      );
    if (session === undefined || !months.has(session.month)) {
      return how;
    }
    const end = await turnEnd(database, session, "from", place.n);
    const events = await eventsWhere(
      database,
      session,
      and(
        gte(transcriptEvents.n, place.n),
        end === undefined ? undefined : lte(transcriptEvents.n, end),
        saying,
        sql`${data}->>'parent' is null`,
      ),
      MARKS_READ,
    );
    if (again === 0 && events[0]?.n === place.n && events[0].unread) {
      return "ended";
    }
    const [turn, next] = readTurns([
      {
        session: {
          id: session.id,
          ended: session.endedAt !== null,
          away: worksInCloud(session.driver ?? undefined),
        },
        events,
      },
    ]);
    const same =
      again === 0 ||
      turn?.woke.some(
        (signal) =>
          signal.number === handedAt.signal ||
          (signal.source === RUNNER_SOURCE && (signal.kind === "back" || signal.kind === "cut")),
      ) === true;
    if (turn === undefined || !same) {
      return how;
    }
    if (events.length === MARKS_READ && next === undefined && turn.how !== "completed") {
      return undefined;
    }
    // Of one let go with nobody having heard its end (ADR-0391) nothing is known: it may have
    // completed at the product's, or gone on in the turn after it.
    how = turn.how === "unheard" ? undefined : turn.how;
    if (how === "completed" || how === "under_way") {
      return how;
    }
    if (next !== undefined) {
      place = { session: session.id, n: next.n };
      continue;
    }
    const [after] = await db
      .select({ id: transcriptSessions.id })
      .from(transcriptSessions)
      .where(
        and(
          eq(transcriptSessions.personId, personId),
          gt(transcriptSessions.startedAt, session.startedAt),
        ),
      )
      .orderBy(asc(transcriptSessions.startedAt), asc(transcriptSessions.id))
      .limit(1);
    if (after === undefined) {
      return how;
    }
    place = { session: after.id, n: 1 };
  }
  return how;
}
