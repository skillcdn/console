import { TRANSCRIPT_COMPACTED_WORDS } from "@skillcdn/console/api";
import { and, asc, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import {
  type CountedTurn,
  type ReadConversation,
  type ReadTurn,
  readTurns,
  type TurnEvent,
  type TurnSession,
  type TurnSignal,
} from "../../transcript-turns.js";
import { type Database, drizzleOf } from "../client.js";
import { agentSignals, transcriptEvents, transcriptSessions } from "../schema.js";
import { attachedMonths } from "./transcript.js";

// What an agent account's turns cost, read off its transcript (ADR-0233): the sessions of the
// conversation the turns asked for are in, from the turn's boundary before the conversation was
// last begun or compacted, read as kinds, facts, moments and sizes, never as words. What the
// database keeps alone is read: a month put away holds its events apart.

const data = transcriptEvents.data;
const kind = transcriptEvents.kind;
/** A `status` of the session's own that says the product compacted the conversation: by its fact, or by the words a runner before 0.6.7 said it in alone. */
const compacted = sql<boolean>`(${kind} = 'status' and ${data}->>'parent' is null and (${data}->>'compacted' = 'true' or ${transcriptEvents.text} = ${TRANSCRIPT_COMPACTED_WORDS}))`;
const completed = sql<boolean>`(${kind} = 'status' and ${data}->>'parent' is null and ${data}->>'turn' = 'completed')`;
const handed = sql`${kind} in ('wake', 'person')`;

/** A whole number a fact says, or nothing: a fact is the runner's word, read as data. */
const countOf = (value: string | null): number | undefined => {
  if (value === null || !/^[0-9]{1,15}$/.test(value)) {
    return undefined;
  }
  return Number(value);
};
const wordOf = (value: string | null): string | undefined => value ?? undefined;

export interface AccountTurns {
  /** The turns that began from `since` on and before `before`, the newest first. */
  readonly turns: (Omit<ReadTurn, "woke"> & {
    readonly woke: (TurnSignal & { readonly waited: boolean })[];
  })[];
  readonly more: boolean;
  readonly conversation: ReadConversation | undefined;
}

/**
 * The turns of an account whose first event the console received from `since` on, and before
 * `before` where that is given: `limit` of them, the newest first, whether there are more, and
 * the account's conversation as it stands. A turn is told by when its first event was received,
 * as what of a transcript is read is (ADR-0230).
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
  const months = await attachedMonths(database);
  const listed = await drizzleOf(database)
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
  const [compaction] = await drizzleOf(database)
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
      const [boundary] = await drizzleOf(database)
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
  const startId = start[0]?.id;
  const rows = await drizzleOf(database)
    .select({
      session: transcriptEvents.sessionId,
      n: transcriptEvents.n,
      kind,
      at: transcriptEvents.at,
      receivedAt: transcriptEvents.receivedAt,
      size: sql<number>`coalesce(${transcriptEvents.textSize}, octet_length(${transcriptEvents.text}))`.mapWith(
        Number,
      ),
      parent: sql<string | null>`${data}->>'parent'`,
      call: sql<string | null>`case when ${kind} = 'tool_call' then ${data}->>'id' end`,
      unread: sql<boolean>`coalesce(${data}->>'unread' = 'true', false)`,
      completed,
      read: sql<string | null>`case when ${completed} then ${data}->>'read' end`,
      context: sql<string | null>`case when ${completed} then ${data}->>'context' end`,
      compacted,
      signal: sql<string | null>`case when ${handed} then ${data}->>'signal' end`,
      source: sql<string | null>`case when ${handed} then ${data}->>'source' end`,
      signalKind: sql<string | null>`case when ${handed} then ${data}->>'kind' end`,
      key: sql<string | null>`case when ${handed} then ${data}->>'key' end`,
    })
    .from(transcriptEvents)
    .where(
      and(
        inArray(transcriptEvents.month, [...new Set(start.map((session) => session.month))]),
        inArray(
          transcriptEvents.sessionId,
          start.map((session) => session.id),
        ),
        startId === undefined || after === 0
          ? undefined
          : sql`(${transcriptEvents.sessionId} <> ${startId} or ${transcriptEvents.n} > ${after})`,
      ),
    )
    .orderBy(asc(transcriptEvents.sessionId), asc(transcriptEvents.n));
  const eventsOf = new Map<string, TurnEvent[]>();
  for (const row of rows) {
    const handedOne = row.kind === "wake" || row.kind === "person";
    const event: TurnEvent = {
      n: row.n,
      kind: row.kind,
      at: row.at,
      receivedAt: row.receivedAt,
      size: row.size,
      parent: wordOf(row.parent),
      call: wordOf(row.call),
      unread: row.unread === true,
      completed: row.completed === true,
      read: countOf(row.read),
      context: countOf(row.context),
      compacted: row.compacted === true,
      signal: handedOne
        ? {
            number: countOf(row.signal),
            source: wordOf(row.source),
            kind: wordOf(row.signalKind),
            key: wordOf(row.key),
          }
        : undefined,
    };
    const events = eventsOf.get(row.session);
    if (events === undefined) {
      eventsOf.set(row.session, [event]);
    } else {
      events.push(event);
    }
  }
  const read = readTurns(
    start.map((session) => ({
      session: {
        id: session.id,
        startedAt: session.startedAt,
        ended: session.endedAt !== null,
        resumed: session.resumed,
      } satisfies TurnSession,
      events: eventsOf.get(session.id) ?? [],
    })),
    kept && start === chain,
  );
  const asked = read.turns
    .filter(
      (turn) =>
        turn.received >= page.since && (page.before === undefined || turn.received < page.before),
    )
    .reverse();
  const shown = asked.slice(0, page.limit);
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
            await drizzleOf(database)
              .select({ number: agentSignals.number, waits: agentSignals.waits })
              .from(agentSignals)
              .where(
                and(eq(agentSignals.personId, personId), inArray(agentSignals.number, numbers)),
              )
          ).map((row) => [row.number, row.waits]),
        );
  const conversation = read.conversation;
  if (conversation !== undefined) {
    conversation.last =
      conversation.last ??
      (await countedBefore(database, sessions.slice(0, sessions.indexOf(start[0] ?? first)), {
        session: start[0],
        upTo: after,
        reach: page.reach,
      }));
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
        read: sql<string | null>`${data}->>'read'`,
        context: sql<string | null>`${data}->>'context'`,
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
    const read = countOf(found?.read ?? null);
    if (found !== undefined && read !== undefined) {
      return {
        at: found.at,
        received: found.receivedAt,
        read,
        context: countOf(found.context),
      };
    }
  }
  return undefined;
}
