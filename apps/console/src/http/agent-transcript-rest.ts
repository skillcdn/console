// The routes of an agent account's sessions and their transcript (docs/specs/runner.md;
// ADR-0086): its runner begins and ends a session, reports its events in numbered batches and
// hands in its pictures; its supervisors and the account read them, a page at a time and as
// they happen; an administrator seals an event. What a runner sends is untrusted data, parsed
// by schema, bounded, stored as data and answered as text and as pictures that are never run.

import {
  MAX_FILE_BYTES,
  MAX_SESSIONS_PAGE_LIMIT,
  MAX_TRANSCRIPT_BATCH_BYTES,
  MAX_TRANSCRIPT_PAGE_LIMIT,
  MAX_TURNS_PAGE_LIMIT,
  REST_ROUTES,
  type RestAgentSession,
  type RestAgentSessions,
  type RestAgentTurns,
  type RestTranscriptBatch,
  type RestTranscriptEvent,
  type RestTranscriptEvents,
  type RestTranscriptFile,
  type RestTranscriptText,
  restAgentSessionEndInputSchema,
  restAgentSessionInputSchema,
  restFileInputSchema,
  restTranscriptBatchInputSchema,
  restTranscriptSealInputSchema,
  SESSIONS_PAGE_LIMIT,
  TRANSCRIPT_PAGE_LIMIT,
  TRANSCRIPT_PICTURE_TYPES,
  TURN_UNKNOWNS,
  TURNS_PAGE_LIMIT,
  type TurnUnknown,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import {
  administers,
  sealsTranscriptOf,
  transcriptConsoleFrom,
  transcriptReadFrom,
} from "../auth/policy.js";
import type { Database } from "../db/client.js";
import type { PersonRecord } from "../db/queries/people.js";
import {
  addTranscriptFile,
  appendEvents,
  attachedMonths,
  beginSession,
  endSession,
  eventsReceivedBefore,
  findSession,
  findTranscriptFile,
  listSessionEvents,
  listSessions,
  type SessionRecord,
  sealEvent,
  TranscriptError,
  type TranscriptEventRecord,
  type TranscriptFileRecord,
  wholeTextOf,
} from "../db/queries/transcript.js";
import { type AccountTurns, readAccountTurns } from "../db/queries/transcript-turns.js";
import { BoundError } from "../db/queries/usage.js";
import type { Logger } from "../logger.js";
import { keptBytesOf, UnreadablePictureError } from "../picture-bytes.js";
import { type BlobStore, BlobStoreError } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { Previews } from "../previews/previews.js";
import type { Quotas } from "../quotas.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import type { FileRoom } from "../room-for-bytes.js";
import { SoManyAtOnce } from "../so-many-at-once.js";
import type { ReadTurn } from "../transcript-turns.js";
import { createAgentGuards } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, anotherAdministratorRequired } from "./auth.js";
import { tooManyStreams } from "./feed-refusals.js";
import { takesForm } from "./form.js";
import { imageTypeOf, type KeptPictureType, pictureResponse } from "./kept-pictures.js";
import type { LiveFeed } from "./live-feed.js";
import { previewAsked, previewQuery, previewResponse, readOnce } from "./preview-response.js";
import { type Problem, problemOf } from "./problem.js";
import { askedOf, takes } from "./query.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";
import { tells } from "./stream.js";

export interface AgentTranscriptRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly blobs: BlobStore;
  /** Whether there is room for a picture, asked before it is kept (ADR-0365). */
  readonly room: FileRoom;
  /** The previews of the pictures of sessions (ADR-0287). */
  readonly previews: Previews;
  /** The streams of this process: whoever waits for something new of a session, and how many streams a person holds. */
  readonly feed: LiveFeed;
  readonly quotas: Quotas;
  readonly clock: Clock;
  readonly logger: Logger;
}

const MAX_BODY_BYTES = 64 * 1024;
/** How many events one look of a stream sends before it looks again. */
const STREAM_PAGE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The largest number an event has: what the column that keeps it takes. */
const MAX_NUMBER = 2_147_483_647;

/** A moment as a query names one: whatever the runtime reads as a date. */
const moment = z.string().refine((value) => !Number.isNaN(new Date(value).getTime()));
const sessionsQuery = z.object({
  before: moment.optional(),
  limit: z.coerce.number().int().min(1).max(MAX_SESSIONS_PAGE_LIMIT).default(SESSIONS_PAGE_LIMIT),
});
const turnsQuery = z.object({
  since: moment.optional(),
  before: moment.optional(),
  limit: z.coerce.number().int().min(1).max(MAX_TURNS_PAGE_LIMIT).default(TURNS_PAGE_LIMIT),
});
/** From after which event a session is read; the number of one, or 0 for its beginning. */
const after = z.coerce.number().int().min(0).max(MAX_NUMBER).default(0);
const transcriptStreamQuery = z.object({ after });
/** What a reader of a session is told as it goes on: an event, and the session once it is over. */
const SESSION_STREAM = tells("event", "end");
/** A picture of a session. */
const PICTURE_FORM = takesForm({ file: "needed" });
const transcriptQuery = z.object({
  after,
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_TRANSCRIPT_PAGE_LIMIT)
    .default(TRANSCRIPT_PAGE_LIMIT),
});

const PICTURE_TYPES: ReadonlySet<string> = new Set(TRANSCRIPT_PICTURE_TYPES);

/** What the API says of each thing that is wrong with what was asked of a transcript. */
const WORDS = {
  "transcript.session_not_found": "The session was not found.",
  "transcript.event_not_found": "The event was not found.",
  "transcript.session_over": "The session is over: nothing more is added to it.",
  "transcript.gap": "The events of a session are numbered one after another.",
  "transcript.away": "The month the session is kept under is put away.",
  "transcript.out_of_order": "The events of a batch are numbered in order, none twice.",
  "transcript.unknown_file": "An event names a picture that was not handed in to its session.",
  "transcript.too_fast": "The session hands in pictures faster than it may.",
  "transcript.too_many":
    "The session took as many events within the hour as one may. What is sent again later is taken.",
  "transcript.too_many_sessions":
    "The account began as many sessions within the hour as it may. Begin one later.",
} as const satisfies Partial<Record<RefusalCode, string>>;

/**
 * What of a session its reader reads through the console now (ADR-0230): its events after
 * `upTo`, the ones up to `awayUpTo` past thirty days among those it does not; and its pictures
 * received from `since` on.
 */
export interface SessionReading {
  readonly upTo: number;
  readonly awayUpTo: number;
  readonly since: Date;
}

export const restAgentSession = (
  session: SessionRecord,
  attached: ReadonlySet<string>,
  reading: SessionReading,
): RestAgentSession => ({
  id: session.id,
  month: session.month,
  startedAt: session.startedAt.toISOString(),
  endedAt: session.endedAt?.toISOString() ?? null,
  ended: session.ended ?? null,
  product: session.product,
  model: session.model ?? null,
  effort: session.effort ?? null,
  resumed: session.resumed,
  machine: session.machine,
  events: session.events,
  lastEventAt: session.lastEventAt?.toISOString() ?? null,
  // A session whose every event is past thirty days answers as one whose month is put away.
  away: !attached.has(session.month) || (session.events > 0 && reading.awayUpTo >= session.events),
  older:
    reading.upTo === 0
      ? null
      : { upTo: reading.upTo, kept: reading.awayUpTo >= reading.upTo ? "away" : "administrators" },
});

const restFile = (file: TranscriptFileRecord): RestTranscriptFile => ({
  id: file.id,
  name: file.name,
  size: file.size,
  contentType: file.contentType,
});

/** What is not known of a turn, in the words its record says it with; nothing where all is (ADR-0391). */
const unknownOf = (turn: ReadTurn): { readonly unknown?: TurnUnknown[] } => {
  const said = {
    tools: !turn.known.tools,
    subagentTools: !turn.known.subagentTools,
    end: turn.how === "unheard",
  } satisfies Record<TurnUnknown, boolean>;
  const unknown = TURN_UNKNOWNS.filter((what) => said[what]);
  return unknown.length === 0 ? {} : { unknown };
};

export const restTranscriptEvent = (event: TranscriptEventRecord): RestTranscriptEvent => ({
  n: event.n,
  kind: event.kind,
  at: event.at.toISOString(),
  text: event.text,
  whole: event.whole ?? null,
  data: event.data,
  files: event.files.map(restFile),
  sealed:
    event.sealed === undefined
      ? null
      : {
          by: event.sealed.by === undefined ? null : restPerson(event.sealed.by),
          at: event.sealed.at.toISOString(),
          reason: event.sealed.reason,
        },
});

/** How many pages of turns wait for others to be read at the most; beyond them, one is refused. */
const TURNS_READS_WAITING = 20;

export function registerAgentTranscriptRest(
  app: Hono<AppEnv>,
  dependencies: AgentTranscriptRestDependencies,
): void {
  const { database, access, blobs, room, previews, feed, quotas, clock, logger } = dependencies;
  const wakes = feed.agents;
  // A page of turns goes through thousands of events, by a dozen statements and this process's own
  // work on them: a third of the connections at the most are at such pages, and the rest of the
  // board has the others, whoever asks for how many.
  const turnsReads = new SoManyAtOnce(
    Math.max(1, Math.floor(database.maxConnections / 3)),
    TURNS_READS_WAITING,
  );
  const { running, reading } = createAgentGuards(database, access);
  const OWN = `${REST_ROUTES.agents}/me/sessions`;
  const THEIRS = `${REST_ROUTES.agents}/:handle/sessions`;

  const tooLarge = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
    });
  const invalid = (c: Context<AppEnv>, problem: string | Problem): Response =>
    c.json(errorBody("request.invalid", problem), 400);
  const noSuchSession = (c: Context<AppEnv>): Response =>
    c.json(errorBody("transcript.session_not_found", WORDS["transcript.session_not_found"]), 404);
  /** What went wrong, as the API says it; anything that is neither the transcript's own nor the store's is thrown on. */
  const failure = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof BoundError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    if (error instanceof TranscriptError) {
      const code = error.code as keyof typeof WORDS;
      const next = error.expected === undefined ? "" : ` The next is ${error.expected}.`;
      // An hour's bound says when the hour has room again.
      if (error.retryAfter !== undefined) {
        c.header("retry-after", String(error.retryAfter));
      }
      return c.json(errorBody(code, `${WORDS[code]}${next}`), statusOf(code));
    }
    if (error instanceof BlobStoreError) {
      // The store is the deployment's to fix, and the log says what it refused; what was asked
      // was not done, and whoever asked can only ask again.
      logger.error({ err: error, requestId: c.get("requestId") }, "the blob store failed");
      c.header("retry-after", "30");
      return c.json(
        errorBody(
          "file.store_unavailable",
          "The files of the console could not be reached. Try again later.",
        ),
        503,
      );
    }
    throw error;
  };
  const json = async (c: Context<AppEnv>): Promise<unknown> => {
    try {
      return await c.req.json();
    } catch {
      return undefined;
    }
  };
  /** A whole number a path or a query names, at least `least` and no larger than an event's number is, or nothing for what is none. */
  const wholeOf = (value: string | undefined, least: number): number | undefined => {
    const number = Number(value);
    return value !== undefined && /^[0-9]+$/.test(value) && number <= MAX_NUMBER
      ? number >= least
        ? number
        : undefined
      : undefined;
  };

  /**
   * What of a session `reader` reads through the console now (ADR-0230): what the policy says of
   * whoever reads it, by the console's clock, against when each event was received.
   */
  const readingOf = async (
    session: SessionRecord,
    reader: PersonRecord,
    now: Date,
  ): Promise<SessionReading> => {
    const since = transcriptReadFrom(reader, now);
    const [upTo = session.events, awayUpTo = session.events] = await eventsReceivedBefore(
      database,
      session,
      [since, transcriptConsoleFrom(now)],
    );
    return { upTo, awayUpTo, since };
  };

  /** The session `:id` names of the account `:handle` names, for whoever may read it; or the refusal. */
  const sessionOf = async (
    c: Context<AppEnv>,
  ): Promise<
    | {
        readonly session: SessionRecord;
        readonly agentId: string;
        readonly reader: PersonRecord;
        readonly readerId: string;
      }
    | Response
  > => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id") ?? "";
    const session = UUID.test(id) ? await findSession(database, found.agent.id, id) : undefined;
    return session === undefined
      ? noSuchSession(c)
      : {
          session,
          agentId: found.agent.id,
          reader: found.caller.person,
          readerId: found.caller.person.id,
        };
  };

  // The runner begins a session: what it runs, and where. One of the account's is open at a
  // time; the one that was is taken over.
  app.post(OWN, tooLarge(MAX_BODY_BYTES), async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const parsed = restAgentSessionInputSchema.safeParse(await json(c));
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    let begun: Awaited<ReturnType<typeof beginSession>>;
    try {
      begun = await beginSession(database, {
        account: caller.person,
        session: parsed.data,
        perHour: quotas.agentSessionsPerHour,
        now: clock.now(),
      });
    } catch (error) {
      return failure(c, error);
    }
    for (const previous of begun.tookOver) {
      wakes.nudge(previous);
    }
    logger.info(
      {
        agent: caller.person.id,
        session: begun.session.id,
        tookOver: begun.tookOver.length,
        requestId: c.get("requestId"),
      },
      "a session began",
    );
    return c.json(
      restAgentSession(begun.session, new Set([begun.session.month]), {
        upTo: 0,
        awayUpTo: 0,
        since: transcriptReadFrom(caller.person, clock.now()),
      }),
      201,
    );
  });

  // A batch of the session's events, in order. The same number sent again changes nothing.
  app.post(`${OWN}/:id/events`, tooLarge(MAX_TRANSCRIPT_BATCH_BYTES), async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchSession(c);
    }
    const parsed = restTranscriptBatchInputSchema.safeParse(await json(c));
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    try {
      const body: RestTranscriptBatch = await appendEvents(database, blobs, {
        account: caller.person,
        sessionId: id,
        events: parsed.data.events,
        perHour: quotas.transcriptEventsPerHour,
        now: clock.now(),
      });
      // In this process at once; in the others through the database's own channel.
      wakes.nudge(id);
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  // A picture of the session, as the part of a form: kept on the month's shelf, and answered
  // with the id an event names it by.
  app.post(
    `${OWN}/:id/files`,
    PICTURE_FORM.declared,
    tooLarge(MAX_FILE_BYTES + MAX_BODY_BYTES),
    async (c) => {
      const caller = await running(c);
      if (caller instanceof Response) {
        return caller;
      }
      const id = c.req.param("id");
      if (!UUID.test(id)) {
        return noSuchSession(c);
      }
      const form = await PICTURE_FORM.read(c);
      if (form === undefined) {
        return invalid(c, "The request body is not a form with a file in it.");
      }
      const part = form.get("file");
      if (!(part instanceof File)) {
        return invalid(c, "file: the form needs a part called file.");
      }
      const type = part.type.split(";")[0]?.trim().toLowerCase() ?? "";
      const parsed = restFileInputSchema.safeParse({ name: part.name, contentType: type });
      if (!parsed.success || parsed.data === undefined) {
        return invalid(c, problemOf(parsed.success ? [] : parsed.error.issues, "file"));
      }
      if (!PICTURE_TYPES.has(type)) {
        return invalid(c, `file: a picture, one of ${TRANSCRIPT_PICTURE_TYPES.join(", ")}.`);
      }
      if (part.size === 0) {
        return invalid(c, "file: the file is empty.");
      }
      if (part.size > MAX_FILE_BYTES) {
        return c.json(errorBody("request.too_large", "The file is too large."), 413);
      }
      const bytes = new Uint8Array(await part.arrayBuffer());
      // What it is is read off its bytes: a picture said to be one kind and being another is none.
      if (imageTypeOf(bytes) !== type) {
        return invalid(c, "file: the bytes are not a picture of the kind it is said to be.");
      }
      try {
        const kept = await room.ofWorkspace(caller.person.workspaceId, bytes.byteLength, () =>
          addTranscriptFile(database, blobs, {
            account: caller.person,
            sessionId: id,
            name: parsed.data.name,
            contentType: type,
            // Kept without what is written beside its image, as a picture handed in to the board
            // is: the agent was handed its pixels, never what a camera wrote beside them
            // (ADR-0278). One that cannot be read to its end is refused, and its event goes
            // without it.
            picture: () => keptBytesOf(bytes),
            now: clock.now(),
          }),
        );
        return c.json(restFile(kept), 201);
      } catch (error) {
        if (error instanceof UnreadablePictureError) {
          return c.json(errorBody(error.code, error.message), statusOf(error.code));
        }
        return failure(c, error);
      }
    },
  );

  // The runner ends a session, and says how. Ended already, it stays as it ended.
  app.post(`${OWN}/:id/end`, tooLarge(MAX_BODY_BYTES), async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchSession(c);
    }
    const parsed = restAgentSessionEndInputSchema.safeParse(await json(c));
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    const ended = await endSession(database, {
      account: caller.person,
      sessionId: id,
      how: parsed.data.how,
      now: clock.now(),
    });
    if (ended === undefined) {
      return noSuchSession(c);
    }
    wakes.nudge(id);
    logger.info(
      { agent: caller.person.id, session: id, ended: ended.ended, requestId: c.get("requestId") },
      "a session ended",
    );
    return c.json(
      restAgentSession(
        ended,
        await attachedMonths(database),
        await readingOf(ended, caller.person, clock.now()),
      ),
    );
  });

  // The account's sessions, the newest first, for its supervisors and for the account.
  app.get(THEIRS, takes(sessionsQuery), async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const query = askedOf(c, sessionsQuery);
    if (!query.success) {
      return invalid(
        c,
        `before: the moment a session began; limit: from 1 to ${MAX_SESSIONS_PAGE_LIMIT}.`,
      );
    }
    const { before, limit } = query.data;
    const page = { before: before === undefined ? undefined : new Date(before), limit };
    const [listed, attached] = await Promise.all([
      listSessions(database, found.agent.id, page),
      attachedMonths(database),
    ]);
    const now = clock.now();
    const readings = await Promise.all(
      listed.items.map((session) => readingOf(session, found.caller.person, now)),
    );
    const body: RestAgentSessions = {
      items: listed.items.map((session, index) => {
        const read = readings[index];
        if (read === undefined) {
          throw new Error("a session was listed without what its reader reads of it");
        }
        return restAgentSession(session, attached, read);
      }),
      more: listed.more,
      total: listed.total,
    };
    return c.json(body);
  });

  // What the account's turns cost, read off its transcript without its content (ADR-0233): for
  // its supervisors and for the account, the turns begun from as far back as the asker reads
  // its events on (ADR-0230), and its conversation as it stands: since when it is counted and
  // what the last turn the product counted cost, in tokens (ADR-0265).
  app.get(`${REST_ROUTES.agents}/:handle/turns`, takes(turnsQuery), async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const query = askedOf(c, turnsQuery);
    if (!query.success) {
      return invalid(
        c,
        `since and before: moments a turn began after and before; limit: from 1 to ${MAX_TURNS_PAGE_LIMIT}.`,
      );
    }
    const { since, before, limit } = query.data;
    const now = clock.now();
    const reach = transcriptReadFrom(found.caller.person, now);
    const page = {
      since: since === undefined ? reach : new Date(since),
      before: before === undefined ? undefined : new Date(before),
      limit,
    };
    const from = new Date(Math.max(page.since.getTime(), reach.getTime()));
    const turn = await turnsReads.take();
    if (turn === undefined) {
      return c.json(
        errorBody(
          "request.too_slow",
          "Too many read turns at once here. Ask for one page after another, and again in a moment.",
        ),
        503,
      );
    }
    let read: AccountTurns;
    try {
      read = await readAccountTurns(database, found.agent.id, { ...page, since: from, reach });
    } finally {
      turn();
    }
    const last = read.conversation?.last;
    const body: RestAgentTurns = {
      items: read.turns.map((turn) => ({
        session: turn.session,
        n: turn.n,
        begun: turn.begun.toISOString(),
        last: turn.last.toISOString(),
        received: turn.received.toISOString(),
        // It is over, and with no completion: a command of before reads that and no more.
        how: turn.how === "unheard" ? "ended" : turn.how,
        woke: turn.woke.map((signal) => ({
          number: signal.number ?? null,
          source: signal.source ?? null,
          kind: signal.kind ?? null,
          key: signal.key ?? null,
          waited: signal.waited,
          ...(signal.sender === undefined ? {} : { sender: signal.sender }),
        })),
        tools: turn.tools,
        subagentTools: turn.subagentTools,
        ...unknownOf(turn),
        read: turn.read ?? null,
        cached: turn.cached ?? null,
        written: turn.written ?? null,
        context: turn.context ?? null,
        ...(turn.subagentsAfter.length === 0
          ? {}
          : {
              subagentsAfter: turn.subagentsAfter.map((one) => ({
                from: one.from.toISOString(),
                to: one.to.toISOString(),
              })),
            }),
      })),
      more: read.more,
      since: from.toISOString(),
      conversation:
        read.conversation === undefined
          ? null
          : {
              since: read.conversation.since.toISOString(),
              from: read.conversation.from,
              sessions: read.conversation.sessions,
              last:
                last === undefined
                  ? null
                  : {
                      at: last.at.toISOString(),
                      read: last.read,
                      context: last.context ?? null,
                    },
            },
    };
    return c.json(body);
  });

  app.get(`${THEIRS}/:id`, async (c) => {
    const found = await sessionOf(c);
    if (found instanceof Response) {
      return found;
    }
    return c.json(
      restAgentSession(
        found.session,
        await attachedMonths(database),
        await readingOf(found.session, found.reader, clock.now()),
      ),
    );
  });

  // The events of a session after a number, in order, a page at a time. Of a session whose
  // month is put away there are none to read, and the session says so; nor of those older than
  // its reader reads (ADR-0230), which the session says too.
  app.get(`${THEIRS}/:id/events`, takes(transcriptQuery), async (c) => {
    const found = await sessionOf(c);
    if (found instanceof Response) {
      return found;
    }
    const query = askedOf(c, transcriptQuery);
    if (!query.success) {
      return invalid(
        c,
        `after: the number of an event, or 0; limit: from 1 to ${MAX_TRANSCRIPT_PAGE_LIMIT}.`,
      );
    }
    const { upTo } = await readingOf(found.session, found.reader, clock.now());
    const listed = await listSessionEvents(
      database,
      found.session,
      Math.max(query.data.after, upTo),
      query.data.limit,
    );
    const body: RestTranscriptEvents = {
      items: listed.items.map(restTranscriptEvent),
      more: listed.more,
    };
    return c.json(body);
  });

  // The same as they happen: each `event` with an event as its data and its number as its id,
  // and an `end` with the session once it is over and everything of it was sent.
  app.get(
    `${THEIRS}/:id/events/stream`,
    takes(transcriptStreamQuery),
    SESSION_STREAM.declared,
    async (c) => {
      const found = await sessionOf(c);
      if (found instanceof Response) {
        return found;
      }
      const query = askedOf(c, transcriptStreamQuery);
      if (!query.success) {
        return invalid(c, "after: the number of an event, or 0.");
      }
      const asked = query.data.after;
      const lastSeen = wholeOf(c.req.header("last-event-id"), 0);
      // From after what is older than the reader reads (ADR-0230): what is appended later is new.
      const { upTo } = await readingOf(found.session, found.reader, clock.now());
      let cursor = Math.max(lastSeen !== undefined && lastSeen > asked ? lastSeen : asked, upTo);
      const { agentId, reader, readerId } = found;
      const sessionId = found.session.id;
      // Counted with the streams the reader holds, as a stream of the feed is.
      const refused = tooManyStreams(c, feed, quotas, readerId);
      if (refused !== undefined) {
        return refused;
      }
      const release = feed.hold(readerId);
      // Read while the handler runs: asked of the request after it, the path names no account.
      const handle = c.req.param("handle");
      /** Whether whoever opened the stream may still read the session: asked before every look, since a stream outlives the request that opened it. */
      const stillReads = async (): Promise<boolean> => {
        try {
          const again = await reading(c, handle);
          return (
            !(again instanceof Response) &&
            again.agent.id === agentId &&
            again.caller.person.id === readerId
          );
        } catch {
          return false;
        }
      };
      return SESSION_STREAM.open(
        c,
        async (stream) => {
          let open = true;
          stream.onAbort(() => {
            open = false;
            release();
            wakes.nudge(sessionId);
          });
          try {
            while (open && !wakes.closed) {
              // Taken before the look, so that what is appended while looking wakes the wait after it.
              const mark = wakes.mark;
              if (!(await stillReads())) {
                break;
              }
              // The session first: one that is over had all its events before it ended.
              const session = await findSession(database, agentId, sessionId);
              if (session === undefined) {
                break;
              }
              const page = await listSessionEvents(database, session, cursor, STREAM_PAGE);
              for (const event of page.items) {
                cursor = event.n;
                await stream.tell({
                  id: String(event.n),
                  event: "event",
                  data: JSON.stringify(restTranscriptEvent(event)),
                });
              }
              if (page.more) {
                continue;
              }
              if (session.endedAt !== undefined) {
                await stream.tell({
                  event: "end",
                  data: JSON.stringify(
                    restAgentSession(
                      session,
                      await attachedMonths(database),
                      await readingOf(session, reader, clock.now()),
                    ),
                  ),
                });
                break;
              }
              const how = await wakes.wait(sessionId, mark);
              if (how === "timeout" && open) {
                await stream.beat();
              }
            }
          } finally {
            release();
          }
        },
        async (error) => {
          release();
          logger.warn({ err: error, requestId: c.get("requestId") }, "a transcript stream failed");
        },
      );
    },
  );

  // The whole text of one event, where its row keeps the beginning alone.
  app.get(`${THEIRS}/:id/events/:n/text`, async (c) => {
    const found = await sessionOf(c);
    if (found instanceof Response) {
      return found;
    }
    const { upTo } = await readingOf(found.session, found.reader, clock.now());
    // An event older than its reader reads is none they find (ADR-0230).
    const n = wholeOf(c.req.param("n"), upTo + 1);
    let text: string | undefined;
    try {
      text = n === undefined ? undefined : await wholeTextOf(database, blobs, found.session, n);
    } catch (error) {
      return failure(c, error);
    }
    if (n === undefined || text === undefined) {
      return c.json(
        errorBody("transcript.event_not_found", WORDS["transcript.event_not_found"]),
        404,
      );
    }
    const body: RestTranscriptText = { n, text };
    return c.json(body);
  });

  // A picture of a session, shown in place: one of the kinds a transcript keeps, never sniffed
  // and never run.
  app.get(`${THEIRS}/:id/files/:file`, takes(previewQuery), async (c) => {
    const found = await sessionOf(c);
    if (found instanceof Response) {
      return found;
    }
    const edge = previewAsked(c);
    if (edge instanceof Response) {
      return edge;
    }
    const fileId = c.req.param("file");
    const file = UUID.test(fileId)
      ? await findTranscriptFile(
          database,
          found.session,
          fileId,
          transcriptReadFrom(found.reader, clock.now()),
        )
      : undefined;
    const read = readOnce(async () =>
      file === undefined || !PICTURE_TYPES.has(file.contentType)
        ? undefined
        : await blobs.get(file.sha256, { transcript: found.session.month }),
    );
    if (file !== undefined && PICTURE_TYPES.has(file.contentType) && edge !== undefined) {
      const preview = await previewResponse(
        c,
        previews,
        file,
        async () => (await read()) ?? new Uint8Array(0),
        edge,
        found.readerId,
      ).catch(() => undefined);
      if (preview !== undefined) {
        return preview;
      }
    }
    let bytes: Uint8Array | undefined;
    try {
      bytes = await read();
    } catch (error) {
      return failure(c, error);
    }
    if (file === undefined || bytes === undefined) {
      return c.json(errorBody("file.not_found", "The file was not found."), 404);
    }
    return pictureResponse(c, file.contentType as KeptPictureType, bytes);
  });

  // An administrator seals an event (ADR-0086): what it held is replaced by who
  // sealed it, when and why. The one way anything leaves a transcript.
  app.post(`${THEIRS}/:id/events/:n/seal`, tooLarge(MAX_BODY_BYTES), async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return c.json(
        errorBody("auth.forbidden_origin", "This request must come from the console itself."),
        403,
      );
    }
    const found = await sessionOf(c);
    if (found instanceof Response) {
      return found;
    }
    const caller = await access.caller(c);
    if (caller === undefined || !administers(caller.person)) {
      return c.json(errorBody("auth.forbidden", "Only an administrator may do this."), 403);
    }
    // Of another's: an account that administers seals nothing of what it did itself (ADR-0180).
    if (!sealsTranscriptOf(caller.person, found.agentId)) {
      return anotherAdministratorRequired(c, "An account seals nothing of its own transcript");
    }
    // An event past what an administrator reads through the console is sealed in the database
    // alone, as one of a month put away is (ADR-0230).
    const { upTo } = await readingOf(found.session, caller.person, clock.now());
    const n = wholeOf(c.req.param("n"), upTo + 1);
    const parsed = restTranscriptSealInputSchema.safeParse(await json(c));
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    if (n === undefined) {
      return c.json(
        errorBody("transcript.event_not_found", WORDS["transcript.event_not_found"]),
        404,
      );
    }
    try {
      const sealed = await sealEvent(database, blobs, {
        session: found.session,
        n,
        by: caller.person,
        reason: parsed.data.reason,
        now: clock.now(),
      });
      // Who sealed which event; never why, and never what it held.
      logger.info(
        {
          person: caller.person.id,
          agent: found.agentId,
          session: found.session.id,
          event: n,
          requestId: c.get("requestId"),
        },
        "a transcript event was sealed",
      );
      return c.json(restTranscriptEvent(sealed));
    } catch (error) {
      return failure(c, error);
    }
  });
}
