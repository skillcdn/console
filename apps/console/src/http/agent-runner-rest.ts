// The routes between the console and an agent account's runner (docs/specs/runner.md;
// ADR-0085): the heartbeat, the signals a supervisor sends and the record of them, and the
// stream the runner receives them on. What a runner sends is untrusted data, parsed by schema,
// bounded, and stored as data.

import {
  everyWords,
  MAX_AGENT_CONVERSATIONS_FOLLOWED,
  MAX_AGENT_FOLLOWED,
  MAX_AGENT_LISTENED,
  MAX_AGENT_WRITERS,
  MAX_FILE_BYTES,
  MAX_OWN_WAKE_DAYS,
  MAX_OWN_WAKES,
  MAX_REPORT_BYTES,
  MAX_SIGNAL_ATTACHMENTS,
  MAX_SIGNALS_PAGE_LIMIT,
  OWN_WAKE_KEY,
  REST_ROUTES,
  type RestAgentReportKept,
  type RestListens,
  type RestOwnWake,
  type RestOwnWakeRaised,
  type RestOwnWakes,
  type RestRunnerHeartbeat,
  type RestSignal,
  type RestSignals,
  type RestWriters,
  restAgentReportInputSchema,
  restFileInputSchema,
  restListensInputSchema,
  restOwnResetInputSchema,
  restOwnWakeInputSchema,
  restRunnerHeartbeatInputSchema,
  restRunnerWakeSchema,
  restSignalInputSchema,
  restWritersInputSchema,
  SIGNAL_KINDS,
  SIGNALS_PAGE_LIMIT,
} from "@skillcdn/console/api";
import { redactorOf } from "@skillcdn/console/runner";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { signalsReadFrom } from "../auth/policy.js";
import type { Secrets } from "../auth/secrets.js";
import { readBearer } from "../auth/tokens.js";
import { nextTime, zoneOf } from "../comes-again.js";
import type { Database } from "../db/client.js";
import {
  ListenError,
  type ListensRecord,
  listensOf,
  sayListens,
  WriterWordError,
} from "../db/queries/agent-listens.js";
import { tellMoved } from "../db/queries/agent-moves.js";
import {
  keepReport,
  type ReportKept,
  reportRefused,
  reportsSent,
  reportsToSend,
} from "../db/queries/agent-reports.js";
import {
  findRunner,
  findSignalFile,
  listSignals,
  listSignalsAfter,
  RunnerError,
  recordHeartbeat,
  type SignalRecord,
  type SignalsReadable,
  StoppedError,
  sendSignal,
} from "../db/queries/agent-runners.js";
import { secretValuesOf } from "../db/queries/agent-secrets.js";
import { settingsRevisionOf } from "../db/queries/agent-settings.js";
import {
  cancelOwnWake,
  keepOwnWake,
  listOwnWakes,
  OwnWakeError,
  type OwnWakeRecord,
  takeWakeAway,
  type WakeTaken,
  wakeTakenAway,
} from "../db/queries/agent-wakes.js";
import type { Actor } from "../db/queries/events.js";
import { runsAtConsole } from "../db/queries/hosting.js";
import { writersFor } from "../db/queries/messenger-accounts.js";
import type { PersonRecord } from "../db/queries/people.js";
import { BoundError } from "../db/queries/usage.js";
import { lastOf, type WakeLast } from "../db/queries/wake-ends.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import {
  type KeptBytes,
  keepHandedIn,
  keptBytesOf,
  UnreadablePictureError,
} from "../picture-bytes.js";
import type { Plugins } from "../plugins/registry.js";
import type { BlobStore } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { Previews } from "../previews/previews.js";
import type { Quotas } from "../quotas.js";
import { statusOf } from "../refusals.js";
import type { FileRoom } from "../room-for-bytes.js";
import { createAgentGuards } from "./agent-guards.js";
import { reportWithheld } from "./agent-report.js";
import { errorBody } from "./app.js";
import { type Access, type AccessCaller, foreignOrigin, signInRequired } from "./auth.js";
import { tooManyStreams } from "./feed-refusals.js";
import { carriesForm, jsonOfPart, type SentForm, takesForm } from "./form.js";
import {
  downloadResponse,
  type KeptPictureType,
  keptTypeOf,
  pictureResponse,
} from "./kept-pictures.js";
import type { LiveFeed } from "./live-feed.js";
import { previewAsked, previewQuery, previewResponse, readOnce } from "./preview-response.js";
import { type Problem, problemOf } from "./problem.js";
import { askedOf, takes } from "./query.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";
import { tells } from "./stream.js";

export interface AgentRunnerRestDependencies {
  readonly database: Database;
  readonly access: Access;
  /** Opens the values of an account's secrets, to take them out of what its session reports; left out where nobody signs in. */
  readonly secrets: Secrets | undefined;
  /** Where the files sent with a tell are kept, among the board's files. */
  readonly blobs: BlobStore;
  /** Whether there is room for them, asked before any is kept (ADR-0365). */
  readonly room: FileRoom;
  /** The previews of the pictures among them (ADR-0287). */
  readonly previews: Previews;
  /** The streams of this process: whoever waits for something new of an agent account, and how many streams a person holds. */
  readonly feed: LiveFeed;
  readonly quotas: Quotas;
  readonly clock: Clock;
  readonly logger: Logger;
  /** The plugins, for which of them are here to have said whose account at a messenger is whose. */
  readonly plugins: Pick<Plugins, "loaded">;
}

const MAX_BODY_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The kinds of picture a signal carries, as they were read off the bytes when it was sent: shown in place, where any other file is handed over to save. */
const PICTURE_TYPES: ReadonlyMap<string, KeptPictureType> = new Map([
  ["image/png", "image/png"],
  ["image/jpeg", "image/jpeg"],
  ["image/gif", "image/gif"],
  ["image/webp", "image/webp"],
]);
/**
 * What an account that sends itself what a supervisor sends is told (ADR-0180): its own runner's
 * route takes a wake from the messenger alone, and an account's own wake and new conversation
 * have routes of their own.
 */
const SUPERVISORS_ONLY =
  "Nobody supervises themselves: a tell, an interruption, a stop, a start and a setting are an account's supervisors' to send, never its own. What an account raises for itself is a wake or a new conversation of its own.";
/** How many reports one look of a stream sends before it looks again. */
const REPORTS_PAGE = 20;
/** How many signals one look of a stream sends before it looks again. */
const STREAM_PAGE = 100;
/** The largest number a signal has: what the column that keeps it takes. */
const MAX_NUMBER = 2_147_483_647;
/** A page of a record of signals. A number past what any signal has is no number of one: refused here, not by the database. */
const signalsQuery = z.object({
  before: z.coerce.number().int().min(1).max(MAX_NUMBER).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_SIGNALS_PAGE_LIMIT).default(SIGNALS_PAGE_LIMIT),
});
/** What a runner is told as it listens: a signal, and what a session of its own reported (ADR-0383). */
const SIGNAL_STREAM = tells("signal", "report");
/** A signal with files on it: what its JSON would say, and the files. */
const SIGNAL_FORM = takesForm({ signal: "needed", file: "several" });
const signalStreamQuery = z.object({
  after: z.coerce.number().int().min(0).max(MAX_NUMBER).default(0),
});
/** A number of a record as a path or a header names one: whole, and no larger than any is. */
const numberOf = (value: string | undefined): number | undefined => {
  const number = Number(value);
  return value !== undefined && /^[0-9]+$/.test(value) && number <= MAX_NUMBER ? number : undefined;
};

export const restSignal = (signal: SignalRecord): RestSignal => ({
  number: signal.number,
  kind: signal.kind,
  by: signal.by === undefined ? null : restPerson(signal.by),
  agent: signal.agent ?? null,
  plugin: signal.plugin ?? null,
  source: signal.source,
  key: signal.key ?? null,
  text: signal.text,
  set: signal.set ?? null,
  attachments: signal.attachments.map((file) => ({
    id: file.id,
    name: file.name,
    size: file.size,
    contentType: file.contentType,
  })),
  // Said only of a signal that waits (ADR-0214): one that wakes reads as it always did.
  ...(signal.waits ? { waits: true } : {}),
  at: signal.at.toISOString(),
});

/** A wake kept for later as the API answers it: of one that comes again, how often and what is known of the last time. */
const restOwnWake = (wake: OwnWakeRecord, last?: WakeLast | undefined): RestOwnWake => ({
  key: wake.key,
  at: wake.at.toISOString(),
  text: wake.text,
  createdAt: wake.createdAt.toISOString(),
  ...(wake.every === undefined ? {} : { every: wake.every }),
  ...(last === undefined
    ? {}
    : { last: { signal: last.signal, at: last.at.toISOString(), how: last.how ?? null } }),
  ...(wake.passed === undefined
    ? {}
    : { passed: { times: wake.passed.times, since: wake.passed.since.toISOString() } }),
});

/** Where an account listens by its own word, as the API answers it. */
const restListens = (kept: ListensRecord, own: boolean): RestListens => ({
  items: kept.items.map((listen) => ({
    source: listen.source,
    place: listen.place,
    off: listen.off,
    at: listen.at.toISOString(),
  })),
  revision: kept.revision,
  // How the account takes whom by its own word (ADR-0355).
  writers: kept.writers.map((one) => ({
    source: one.source,
    writer: one.writer,
    how: one.how,
    at: one.at.toISOString(),
  })),
  // Whom the account's runner is to let go of (ADR-0357): for the account itself alone.
  ...(own && kept.removed.length > 0
    ? { removed: kept.removed.map(({ digest, until }) => ({ digest, until })) }
    : {}),
});

const DAY_MS = 24 * 60 * 60_000;

/** Who a signal is sent by: the member, and the agent they act as when with a token. */
const actorOf = (caller: AccessCaller): Actor =>
  caller.token === undefined
    ? { id: caller.person.id }
    : { id: caller.person.id, agent: caller.token.name };

export function registerAgentRunnerRest(
  app: Hono<AppEnv>,
  dependencies: AgentRunnerRestDependencies,
): void {
  const { database, access, secrets, blobs, room, previews, feed, quotas, clock, logger, plugins } =
    dependencies;
  const wakes = feed.agents;
  const OWN = `${REST_ROUTES.agents}/me`;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  /** A signal with pictures is a form: as large as its pictures may be together, and what wraps them. */
  const formTooLarge = bodyLimit({
    maxSize: MAX_FILE_BYTES + MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const invalid = (c: Context<AppEnv>, problem: string | Problem): Response =>
    c.json(errorBody("request.invalid", problem), 400);
  /** A page of a record: from before a number on, a bounded number of lines; or nothing for what does not read. */
  const pageOf = (
    c: Context<AppEnv>,
  ): { readonly before: number | undefined; readonly limit: number } | undefined => {
    const query = askedOf(c, signalsQuery);
    return query.success ? { before: query.data.before, limit: query.data.limit } : undefined;
  };
  /**
   * A page of an account's record, with how far the record is delivered (ADR-0131): the number
   * its runner last said, so that whoever reads the record tells a signal the product took from
   * one that waits, signal by signal, where the account's line says only how many. A supervisor
   * reads it within the transcript's window, and every signal not delivered yet (ADR-0245); the
   * account itself, `supervisor` left out, reads the whole of what it was sent, which its runner
   * reads again where a usage limit kept the product from answering.
   */
  const recordOf = async (
    supervisor: PersonRecord | undefined,
    accountId: string,
    page: { readonly before: number | undefined; readonly limit: number },
  ): Promise<RestSignals> => {
    const runner = await findRunner(database, accountId);
    const readable: SignalsReadable | undefined =
      supervisor === undefined
        ? undefined
        : { from: signalsReadFrom(supervisor, clock.now()), delivered: runner?.delivered ?? 0 };
    const listed = await listSignals(database, accountId, page, readable);
    return {
      items: listed.items.map(restSignal),
      more: listed.more,
      delivered: runner?.delivered ?? 0,
    };
  };

  const { running, own, supervising, reading } = createAgentGuards(database, access);
  /** Whether the account is the console's own runner's now, and this command of it asks as another (ADR-0392). */
  const outOfTurn = (caller: AccessCaller): Promise<boolean> =>
    runsAtConsole(database, {
      personId: caller.person.id,
      workspaceId: caller.person.workspaceId,
      session: caller.by.id,
      now: clock.now(),
    });

  // The heartbeat: how the agent stands, what its runner is, and where the record stands.
  app.put(`${OWN}/runner`, tooLarge, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restRunnerHeartbeatInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    const elsewhere = await outOfTurn(caller);
    const runner = await recordHeartbeat(database, {
      account: caller.person,
      heartbeat: parsed.data,
      changesPerHour: quotas.agentStateChangesPerHour,
      outOfTurn: elsewhere,
      now: clock.now(),
    });
    const body: RestRunnerHeartbeat = {
      latest: runner.latest,
      delivered: runner.delivered,
      settings: { model: runner.model ?? null, effort: runner.effort ?? null },
      state: runner.state ?? parsed.data.state,
      listens: runner.listens,
      // How many times the account's settings were said anew (ADR-0385): its runner reads
      // them again, and begins again with them, when the number is another than it began with.
      settingsRevision: await settingsRevisionOf(database, caller.person.id),
      // That it has no turn (ADR-0392), by which it stands back.
      ...(elsewhere ? { elsewhere } : {}),
    };
    return c.json(body);
  });

  // Where an agent account listens at a messenger is its own to say (ADR-0190, ADR-0216,
  // ADR-0323), signed in as itself, on its command or in its browser, never with a token it
  // made: a thread it follows or lets go, a conversation it follows or leaves out of what is
  // gathered for it. Kept with the account, so that
  // its supervisors read it and whichever machine its runner is on takes it; the runner's
  // heartbeat is answered how many times it was said, and the runner reads it when that changed.
  app.post(`${OWN}/listens`, tooLarge, async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restListensInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    if (parsed.data.listens === undefined && parsed.data.writers === undefined) {
      return invalid(c, "Say a place you listen at (listens) or a writer (writers).");
    }
    try {
      // How an account takes a writer is its own to say as well (ADR-0355), of anyone: who
      // supervises it is asked when a message arrives, and a supervisor's word wakes it
      // whatever stands here.
      const kept = await sayListens(database, {
        account: caller.person,
        listens: parsed.data.listens ?? [],
        writers: parsed.data.writers,
        writersMost: MAX_AGENT_WRITERS,
        agent: actorOf(caller).agent,
        conversations: MAX_AGENT_LISTENED,
        threads: MAX_AGENT_FOLLOWED,
        followed: MAX_AGENT_CONVERSATIONS_FOLLOWED,
        now: clock.now(),
      });
      return c.json(restListens(kept, false));
    } catch (error) {
      if (error instanceof ListenError) {
        return c.json(
          errorBody(
            "agent.too_many_listens",
            `An account leaves at most ${MAX_AGENT_LISTENED} conversations out of what is gathered for it. Put one back first.`,
          ),
          409,
        );
      }
      if (error instanceof WriterWordError) {
        return c.json(
          errorBody(
            "agent.too_many_writers",
            `An account's word is kept of at most ${MAX_AGENT_WRITERS} writers. Take one back first.`,
          ),
          409,
        );
      }
      throw error;
    }
  });

  // Read by the account, as `me` or by its handle, its runner among it, and by its supervisors.
  app.get(`${REST_ROUTES.agents}/:handle/listens`, async (c) => {
    const found = await reading(c);
    return found instanceof Response
      ? found
      : c.json(
          restListens(
            await listensOf(database, found.agent.id, clock.now()),
            found.caller.person.id === found.agent.id,
          ),
        );
  });

  // The runner's stream of signals, from the number after `after` on, in order.
  app.get(`${OWN}/signals/stream`, takes(signalStreamQuery), SIGNAL_STREAM.declared, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const query = askedOf(c, signalStreamQuery);
    const lastSeen = numberOf(c.req.header("last-event-id"));
    if (!query.success) {
      return invalid(c, "after: the number of a signal, or 0.");
    }
    const asked = query.data.after;
    let cursor = lastSeen !== undefined && lastSeen > asked ? lastSeen : asked;
    const accountId = caller.person.id;
    // Counted with the streams the account holds, as a stream of the feed is: a runner holds one.
    const refused = tooManyStreams(c, feed, quotas, accountId);
    if (refused !== undefined) {
      return refused;
    }
    const release = feed.hold(accountId);
    /** Whether the stream is still the account's command's: asked again before every delivery, since a stream outlives the request that opened it. */
    const stillRuns = async (): Promise<boolean> => {
      try {
        const again = await running(c);
        return !(again instanceof Response) && again.person.id === accountId;
      } catch {
        return false;
      }
    };
    return SIGNAL_STREAM.open(
      c,
      async (stream) => {
        let open = true;
        stream.onAbort(() => {
          open = false;
          release();
          wakes.nudge(accountId);
        });
        try {
          while (open && !wakes.closed) {
            // Taken before the look, so that a signal sent while looking wakes the wait after it.
            const mark = wakes.mark;
            if (!(await stillRuns()) || (await outOfTurn(caller))) {
              break;
            }
            // One that moved here is given its first word with whatever waits for it (ADR-0412).
            await tellMoved(database, {
              account: caller.person,
              session: caller.by.id,
              now: clock.now(),
            });
            const signals = await listSignalsAfter(database, accountId, cursor, STREAM_PAGE);
            for (const signal of signals) {
              cursor = signal.number;
              await stream.tell({
                id: String(signal.number),
                event: "signal",
                data: JSON.stringify(restSignal(signal)),
              });
            }
            // What the account's own session reported (ADR-0383): beside the signals and with
            // no number, so that a signal's place on the stream is a signal's alone, and a
            // command that knows no report passes it over.
            const reports = await reportsToSend(database, accountId, REPORTS_PAGE);
            for (const report of reports) {
              await stream.tell({ event: "report", data: report.text });
            }
            // Said to be sent where the stream still stood once they were written: a write to
            // one that broke fails without a word, and its reports are the next stream's. One
            // that was read as its stream ended comes twice, and the driver knows it by its name.
            if (!open) {
              break;
            }
            await reportsSent(
              database,
              accountId,
              reports.map((report) => report.key),
              clock.now(),
            );
            if (signals.length === STREAM_PAGE || reports.length === REPORTS_PAGE) {
              continue;
            }
            const how = await wakes.wait(accountId, mark);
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
        logger.warn({ err: error, requestId: c.get("requestId") }, "a signals stream failed");
      },
    );
  });

  // What a session of the account's product reports of one turn (ADR-0383), by the account's
  // own command where the product works: the account's own word of its own work, sent from a
  // machine nobody here controls. Parsed and bounded here, the account's secrets taken out of
  // every text of it with the values the console holds (the tools' answers among them are
  // where an agent reads a secret), and with them whatever signs in to this console, the
  // credential that the request itself presents first; kept as data until the account's runner
  // read it, and never run. One of a name the account sent before changes nothing. Its name and
  // its hour are looked at before the secrets are opened: for one that is not kept, none is.
  app.post(`${OWN}/reports`, tooLarge, async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentReportInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    if (Buffer.byteLength(JSON.stringify(parsed.data), "utf8") > MAX_REPORT_BYTES) {
      return c.json(
        errorBody("request.too_large", `A report holds ${MAX_REPORT_BYTES} bytes at the most.`),
        413,
      );
    }
    const accountId = caller.person.id;
    const named = {
      account: accountId,
      key: parsed.data.key,
      perHour: quotas.agentReportsPerHour,
      now: clock.now(),
    };
    let kept: ReportKept | undefined = await reportRefused(database, named);
    if (kept === undefined) {
      const presented = readBearer(c.req.header("authorization"));
      const report = reportWithheld(
        parsed.data,
        redactorOf([
          ...(await secretValuesOf(database, secrets, accountId)).map(({ value }) => value),
          ...(presented === undefined ? [] : [presented]),
        ]),
      );
      if (report === undefined) {
        return invalid(c, "key: a report is named by no value of the account's secrets.");
      }
      kept = await keepReport(database, { ...named, text: JSON.stringify(report) });
    }
    if (kept === "too_many") {
      c.header("retry-after", "60");
      return c.json(
        errorBody(
          "agent.too_many_reports",
          "The account's session reported as many turns within the hour as it may.",
        ),
        429,
      );
    }
    if (kept === "kept") {
      wakes.nudge(accountId);
      logger.info(
        { agent: accountId, requestId: c.get("requestId") },
        "an account's session reported a turn",
      );
    }
    const answer: RestAgentReportKept = { known: kept === "known" };
    return c.json(answer, kept === "known" ? 200 : 201);
  });

  // A wake the runner raises itself (ADR-0085), from a wake source on its machine: a messenger
  // said something to its agent. It is recorded as any signal is, by nobody, and comes back to
  // the runner on its stream in order. A wake alone, and from the messenger alone: a runner
  // tells its own agent nothing in a supervisor's name, the board's or the console's.
  app.post(`${OWN}/signals`, tooLarge, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    // What a supervisor sends, sent to the account's own record by the account: refused in
    // words, where the schema below would name a field (ADR-0180).
    const kind =
      typeof json === "object" && json !== null && "kind" in json ? json.kind : undefined;
    if (kind !== "wake" && SIGNAL_KINDS.some((one) => one === kind)) {
      return c.json(errorBody("auth.forbidden", SUPERVISORS_ONLY), 403);
    }
    const parsed = restRunnerWakeSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    // Taken of a runner that has no turn too (ADR-0392): a messenger may have handed the message
    // to its connection alone, where it was acknowledged. The key names a conversation and not a
    // message, so one that both were brought is told twice, and none is lost.
    let sent: SignalRecord;
    try {
      sent = await sendSignal(database, {
        account: caller.person,
        kind: "wake",
        by: undefined,
        source: "messenger",
        key: parsed.data.key,
        text: parsed.data.text ?? "",
        names: [],
        set: undefined,
        // The source that raised it says whether it waits (ADR-0214).
        waits: parsed.data.waits,
        perHour: quotas.runnerWakesPerHour,
        now: clock.now(),
      });
    } catch (error) {
      if (error instanceof RunnerError) {
        // The hour's bound on what a runner raises itself (ADR-0132): said with when it has room.
        c.header("retry-after", String(error.retryAfter));
        return c.json(
          errorBody(
            "signal.too_many",
            "The account's runner raised as many wakes within the hour as it may. What is raised later is taken.",
          ),
          429,
        );
      }
      throw error;
    }
    return c.json(restSignal(sent), 201);
  });

  // Who wrote at a messenger, for the account that asks (ADR-0164): of each account there, the
  // member it is, as a plugin that holds `people:accounts` said it, and whether that member
  // supervises the account. Asked by the account itself, of nobody's supervisors but its own;
  // it reads the login of whoever the account may see or has in its line, and changes nothing.
  // Any other member asks it too, with a token as well (ADR-0394): an agent account of another
  // console that is a member of this one, for its runner there. It is told who is a member, and
  // of whom it sees by which login and whether they administer; never who supervises whom.
  app.post(`${OWN}/writers`, tooLarge, async (c) => {
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restWritersInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    const found = await writersFor(
      database,
      caller.person,
      caller.person.kind === "agent" && caller.token === undefined,
      await readWorkspaceSettings(database, caller.person.workspaceId),
      await plugins.loaded(),
      parsed.data.messenger,
      parsed.data.accounts,
    );
    const answer: RestWriters = {
      items: found.map((one) => ({
        workspace: one.workspace,
        account: one.account,
        told: one.told,
        member:
          one.member === undefined
            ? null
            : {
                login: one.member.seen ? one.member.person.login : null,
                kind: one.member.person.kind,
                supervisor: one.member.supervisor,
                administrator: one.member.administrator,
                line: one.member.line ?? null,
              },
      })),
    };
    return c.json(answer);
  });

  // The account's own record of what it was told.
  app.get(`${OWN}/signals`, takes(signalsQuery), async (c) => {
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    const page = pageOf(c);
    if (page === undefined) {
      return invalid(c, `before: a signal's number; limit: from 1 to ${MAX_SIGNALS_PAGE_LIMIT}.`);
    }
    return c.json(await recordOf(undefined, caller.person.id, page));
  });

  // A wake the account raises for itself (ADR-0145), signed in as itself: now, as a signal of its
  // record sent by the account, so many within an hour; or kept for a moment to come, one under
  // a name, which the worker raises then. A wake and nothing else: what tells, stops or starts
  // an agent is its supervisors' to send.
  app.post(`${OWN}/wakes`, tooLarge, async (c) => {
    // A browser's session changes something from the console's own pages alone, as everywhere.
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restOwnWakeInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    const now = clock.now();
    const text = parsed.data.text ?? "";
    const { every, key } = parsed.data;
    if (every !== undefined && (key === undefined || key === OWN_WAKE_KEY)) {
      return invalid(
        c,
        `key: a wake that comes again has a name of its own, and not ${OWN_WAKE_KEY}.`,
      );
    }
    if (every !== undefined && every.hours === undefined && parsed.data.at !== undefined) {
      return invalid(
        c,
        "at: the hour of the clock is said in every, and the console counts the moment.",
      );
    }
    if (parsed.data.at === undefined && every === undefined) {
      try {
        const sent = await sendSignal(database, {
          account: caller.person,
          kind: "wake",
          by: actorOf(caller),
          source: "person",
          key: parsed.data.key,
          text,
          names: [],
          set: undefined,
          perHour: quotas.ownWakesPerHour,
          now,
        });
        const body: RestOwnWakeRaised = { signal: { number: sent.number }, kept: null };
        return c.json(body, 201);
      } catch (error) {
        if (error instanceof RunnerError) {
          c.header("retry-after", String(error.retryAfter));
          return c.json(
            errorBody(
              "signal.too_many",
              "The account raised as many wakes for itself within the hour as it may. What is raised later is taken.",
            ),
            429,
          );
        }
        throw error;
      }
    }
    const at = parsed.data.at === undefined ? undefined : new Date(parsed.data.at);
    if (
      at !== undefined &&
      (!(at.getTime() > now.getTime()) || at.getTime() > now.getTime() + MAX_OWN_WAKE_DAYS * DAY_MS)
    ) {
      return invalid(c, `at: a moment to come, within ${MAX_OWN_WAKE_DAYS} days.`);
    }
    // The workspace's clock says when one that comes again is due (ADR-0397), here and at each
    // raising, so that the hour stays the hour whatever the account's machine keeps.
    const comes =
      every === undefined
        ? undefined
        : {
            every,
            zone: zoneOf(
              (await readWorkspaceSettings(database, caller.person.workspaceId)).timeZone,
            ),
          };
    try {
      const { kept, replaced, waiting } = await keepOwnWake(database, {
        account: caller.person,
        key: key ?? OWN_WAKE_KEY,
        at: at ?? (comes === undefined ? now : nextTime(comes.every, comes.zone, now)),
        text: comes !== undefined && text.trim().length === 0 ? undefined : text,
        agent: actorOf(caller).agent,
        comes,
        most: MAX_OWN_WAKES,
        now,
      });
      const body: RestOwnWakeRaised = {
        signal: null,
        kept: restOwnWake(kept),
        ...(replaced === undefined ? {} : { replaced: restOwnWake(replaced) }),
        ...(waiting === undefined ? {} : { waiting }),
      };
      return c.json(body, 201);
    } catch (error) {
      if (error instanceof OwnWakeError) {
        if (error.code === "wake.not_found") {
          return invalid(
            c,
            `text: the account keeps no wake ${key} whose words would stay: say what this one is for.`,
          );
        }
        const stands = error.stands?.every;
        return c.json(
          stands === undefined
            ? errorBody(
                "wake.too_many",
                `An account keeps at most ${MAX_OWN_WAKES} wakes for later. Take one away first.`,
              )
            : errorBody(
                "wake.comes_again",
                `${key ?? OWN_WAKE_KEY} comes again by itself ${everyWords(stands)}, and a wake that is raised once does not take its place: nothing is to be kept for its next time. For something else, name this one otherwise.`,
              ),
          409,
        );
      }
      throw error;
    }
  });

  // A new conversation the account begins for itself (ADR-0154), signed in as itself: a reset
  // of its record, sent by the account with why, which its runner takes when the turn under
  // way is over. So many within an hour, and nothing of how the agent stands changes by it:
  // while a supervisor's stop stands it is refused, and it takes no stop away.
  app.post(`${OWN}/reset`, tooLarge, async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restOwnResetInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    let sent: SignalRecord;
    try {
      sent = await sendSignal(database, {
        account: caller.person,
        kind: "reset",
        by: actorOf(caller),
        source: "person",
        key: undefined,
        text: parsed.data.text.trim(),
        names: [],
        set: undefined,
        own: true,
        perHour: quotas.ownResetsPerHour,
        now: clock.now(),
      });
    } catch (error) {
      if (error instanceof StoppedError) {
        return c.json(
          errorBody(
            "agent.stopped",
            "A supervisor stopped the agent: it begins no conversation for itself until a supervisor starts it again.",
          ),
          409,
        );
      }
      if (error instanceof RunnerError) {
        c.header("retry-after", String(error.retryAfter));
        return c.json(
          errorBody(
            "signal.too_many",
            "The account began as many conversations for itself within the hour as it may. One asked for later is taken.",
          ),
          429,
        );
      }
      throw error;
    }
    wakes.nudge(caller.person.id);
    logger.info(
      { agent: caller.person.id, signal: sent.number, requestId: c.get("requestId") },
      "an account began a conversation anew for itself",
    );
    return c.json(restSignal(sent), 201);
  });

  /** The wakes an account keeps for later, the soonest first, and of one `taken` away what still waits of it. */
  const wakesOf = async (accountId: string, taken?: WakeTaken): Promise<RestOwnWakes> => {
    const kept = await listOwnWakes(database, accountId);
    const last = await lastOf(database, accountId, kept);
    return {
      items: kept.map((wake, index) => restOwnWake(wake, last[index])),
      ...(taken?.waiting === undefined ? {} : { waiting: taken.waiting }),
    };
  };

  app.get(`${OWN}/wakes`, async (c) => {
    const caller = await own(c);
    return caller instanceof Response ? caller : c.json(await wakesOf(caller.person.id));
  });

  app.delete(`${OWN}/wakes/:key`, async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await own(c);
    if (caller instanceof Response) {
      return caller;
    }
    const taken = await cancelOwnWake(database, caller.person.id, c.req.param("key"));
    if (taken === undefined) {
      return c.json(errorBody("wake.not_found", "The account keeps no wake of that name."), 404);
    }
    return c.json(await wakesOf(caller.person.id, taken));
  });

  // What an account keeps for later is read by its supervisors too, beside its record.
  app.get(`${REST_ROUTES.agents}/:handle/wakes`, async (c) => {
    const found = await supervising(c, false);
    return found instanceof Response ? found : c.json(await wakesOf(found.agent.id));
  });

  // And taken away by them (ADR-0397), who may stop the account altogether: the account is told
  // which and by whom, in the same transaction, with whatever wakes it next. Keeping one stays
  // the account's own.
  app.delete(`${REST_ROUTES.agents}/:handle/wakes/:key`, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const { caller, agent } = found;
    const now = clock.now();
    const taken = await takeWakeAway(database, agent.id, c.req.param("key"), (wake, waiting) =>
      wakeTakenAway(agent, wake, waiting, caller.person, now),
    );
    if (taken === undefined) {
      return c.json(errorBody("wake.not_found", "The account keeps no wake of that name."), 404);
    }
    wakes.nudge(agent.id);
    logger.info(
      { agent: agent.id, by: caller.person.id, requestId: c.get("requestId") },
      "a supervisor took a wake of an agent account's own away",
    );
    return c.json(await wakesOf(agent.id, taken));
  });

  /**
   * The files of a form: a few, of any kind, within the bound on a file together. A picture is
   * one by its bytes; what is called one and is none is bytes of no kind. What is to be kept of
   * each, or the refusal; nothing is kept yet.
   */
  const filesOf = async (
    c: Context<AppEnv>,
    form: SentForm<"file">,
  ): Promise<
    | {
        readonly name: string;
        readonly contentType: string;
        readonly bytes: KeptBytes;
      }[]
    | Response
  > => {
    const parts = form.getAll("file");
    if (parts.length > MAX_SIGNAL_ATTACHMENTS) {
      return invalid(c, `file: at most ${MAX_SIGNAL_ATTACHMENTS} files with one signal.`);
    }
    const named: { name: string; declared: string | undefined; part: File }[] = [];
    let total = 0;
    for (const part of parts) {
      if (!(part instanceof File)) {
        return invalid(c, "file: every part called file is a file.");
      }
      const declared = part.type.split(";")[0]?.trim() ?? "";
      const file = restFileInputSchema.safeParse({
        name: part.name,
        ...(declared.length === 0 ? {} : { contentType: declared }),
      });
      if (!file.success || file.data === undefined) {
        return invalid(c, problemOf(file.success ? [] : file.error.issues, "file"));
      }
      total += part.size;
      if (part.size === 0 || total > MAX_FILE_BYTES) {
        return part.size === 0
          ? invalid(c, `file: ${file.data.name} is empty.`)
          : c.json(errorBody("request.too_large", "The files are too large together."), 413);
      }
      named.push({ name: file.data.name, declared: file.data.contentType, part });
    }
    // A picture is read off its bytes, whatever the form called it, and kept without what is
    // written beside its image (ADR-0263); one that cannot be read to its end refuses them all,
    // before any is kept.
    const read: { name: string; contentType: string; bytes: KeptBytes }[] = [];
    for (const { name, declared, part } of named) {
      let bytes: KeptBytes;
      try {
        bytes = keptBytesOf(new Uint8Array(await part.arrayBuffer()));
      } catch (error) {
        if (error instanceof UnreadablePictureError) {
          return c.json(errorBody(error.code, error.message), statusOf(error.code));
        }
        throw error;
      }
      read.push({ name, contentType: keptTypeOf(bytes, declared), bytes });
    }
    return read;
  };

  // A supervisor sends a signal: a tell, an interruption, a stop, a start, the model and the
  // effort, a wake. In their own name, on the account's record. As JSON, or as a form where a
  // tell or an interruption carries files: the part `signal` with what the JSON would say,
  // and a part `file` for each file.
  app.post(
    `${REST_ROUTES.agents}/:handle/signals`,
    SIGNAL_FORM.declared,
    formTooLarge,
    async (c) => {
      const found = await supervising(c, true);
      if (found instanceof Response) {
        return found;
      }
      let json: unknown;
      let form: SentForm<"signal" | "file"> | undefined;
      try {
        if (carriesForm(c.req.header("content-type"))) {
          form = await SIGNAL_FORM.read(c);
          if (form === undefined) {
            return invalid(c, "The request body is not readable.");
          }
          json = jsonOfPart(form.get("signal"), MAX_BODY_BYTES);
        } else {
          const raw = await c.req.text();
          if (raw.length > MAX_BODY_BYTES) {
            return c.json(errorBody("request.too_large", "The request body is too large."), 413);
          }
          json = JSON.parse(raw);
        }
      } catch {
        return invalid(c, "The request body is not readable.");
      }
      const parsed = restSignalInputSchema.safeParse(json);
      if (!parsed.success) {
        return invalid(c, problemOf(parsed.error.issues));
      }
      const input = parsed.data;
      const carries = form !== undefined && form.getAll("file").length > 0;
      if (carries && input.kind !== "tell" && input.kind !== "interrupt") {
        return invalid(c, "file: files go with a tell or an interrupt.");
      }
      if (input.kind === "set" && input.set !== undefined) {
        // A model or an effort is one of those the runner last offered, where it offered any.
        const offers = (await findRunner(database, found.agent.id))?.offers;
        const unknown = (chosen: string | null | undefined, offered: string[] | undefined) =>
          typeof chosen === "string" &&
          offered !== undefined &&
          offered.length > 0 &&
          !offered.includes(chosen);
        if (
          unknown(input.set.model, offers?.models) ||
          unknown(input.set.effort, offers?.efforts)
        ) {
          return c.json(
            errorBody(
              "signal.not_offered",
              "The model or the effort is none of those the agent's product offers.",
            ),
            400,
          );
        }
      }
      const files = form === undefined || !carries ? [] : await filesOf(c, form);
      if (files instanceof Response) {
        return files;
      }
      const send = async () => {
        const kept = [];
        for (const file of files) {
          const stored = await keepHandedIn(blobs, file.bytes, clock.now());
          kept.push({
            name: file.name,
            size: stored.size,
            contentType: file.contentType,
            sha256: stored.sha256,
          });
        }
        return sendSignal(database, {
          account: found.agent,
          kind: input.kind,
          by: actorOf(found.caller),
          source: "person",
          key: undefined,
          text: (input.text ?? "").trim(),
          names: [],
          set: input.kind === "set" ? input.set : undefined,
          waits: input.waits,
          files: kept,
          now: clock.now(),
        });
      };
      let signal: Awaited<ReturnType<typeof send>>;
      try {
        // Within what the workspace's files may hold (ADR-0365), the files of one signal as one.
        signal = await room.ofWorkspace(
          found.agent.workspaceId,
          files.reduce((total, file) => total + file.bytes.byteLength, 0),
          send,
        );
      } catch (error) {
        if (error instanceof BoundError) {
          return c.json(errorBody(error.code, error.message), statusOf(error.code));
        }
        throw error;
      }
      // In this process at once; in the others through the database's own channel.
      wakes.nudge(found.agent.id);
      logger.info(
        {
          person: found.caller.person.id,
          agent: found.agent.id,
          signal: signal.number,
          kind: signal.kind,
          requestId: c.get("requestId"),
        },
        "a signal was sent",
      );
      return c.json(restSignal(signal), 201);
    },
  );

  /**
   * A file sent with a signal of an account, as its bytes: a picture shown in place, any other
   * handed over to save; nothing for one that is not that signal's.
   */
  const fileOf = async (
    c: Context<AppEnv>,
    supervisor: PersonRecord | undefined,
    accountId: string,
  ): Promise<Response> => {
    const number = numberOf(c.req.param("number"));
    const fileId = c.req.param("file") ?? "";
    // A supervisor reads the files of what they read of the record (ADR-0245).
    const readable: SignalsReadable | undefined =
      supervisor === undefined
        ? undefined
        : {
            from: signalsReadFrom(supervisor, clock.now()),
            delivered: (await findRunner(database, accountId))?.delivered ?? 0,
          };
    const edge = previewAsked(c);
    if (edge instanceof Response) {
      return edge;
    }
    const file =
      number !== undefined && number > 0 && UUID.test(fileId)
        ? await findSignalFile(database, accountId, number, fileId, readable)
        : undefined;
    const read = readOnce(async () =>
      file === undefined ? undefined : await blobs.get(file.sha256),
    );
    const picture = file === undefined ? undefined : PICTURE_TYPES.get(file.contentType);
    if (file !== undefined && picture !== undefined && edge !== undefined) {
      const preview = await previewResponse(
        c,
        previews,
        file,
        async () => (await read()) ?? new Uint8Array(0),
        edge,
        supervisor?.id ?? accountId,
      ).catch(() => undefined);
      if (preview !== undefined) {
        return preview;
      }
    }
    const bytes = await read();
    if (file === undefined || bytes === undefined) {
      return c.json(errorBody("file.not_found", "The file was not found."), 404);
    }
    return picture === undefined
      ? downloadResponse(c, file.name, bytes)
      : pictureResponse(c, picture, bytes);
  };

  // The files of a signal: for the account, whose runner hands them to the product, and for
  // its supervisors, who sent them.
  app.get(`${OWN}/signals/:number/files/:file`, takes(previewQuery), async (c) => {
    const caller = await own(c);
    return caller instanceof Response ? caller : fileOf(c, undefined, caller.person.id);
  });

  app.get(
    `${REST_ROUTES.agents}/:handle/signals/:number/files/:file`,
    takes(previewQuery),
    async (c) => {
      const found = await supervising(c, false);
      return found instanceof Response ? found : fileOf(c, found.caller.person, found.agent.id);
    },
  );

  app.get(`${REST_ROUTES.agents}/:handle/signals`, takes(signalsQuery), async (c) => {
    const found = await supervising(c, false);
    if (found instanceof Response) {
      return found;
    }
    const page = pageOf(c);
    if (page === undefined) {
      return invalid(c, `before: a signal's number; limit: from 1 to ${MAX_SIGNALS_PAGE_LIMIT}.`);
    }
    return c.json(await recordOf(found.caller.person, found.agent.id, page));
  });
}
