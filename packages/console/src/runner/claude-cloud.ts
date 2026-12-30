import { lineToRun } from "../cli/to-run.js";
import { type AgentReport, agentReportSchema } from "../schemas.js";
import { claudeSignInEnds, claudeVersion, SIGN_IN } from "./claude.js";
import { claudeConversationOf } from "./claude-report.js";
import { cloudSessionOf } from "./config.js";
import { beganOf, wait, waitFrom } from "./process.js";
import {
  errorLine,
  limitMet,
  lineEvent,
  noSessionSince,
  notSignedIn,
  notStarted,
  withWhy,
} from "./record-line.js";
import type { DriverHost, Scratch } from "./registry.js";
import { endOf as endFor, READ_NOTHING, type TurnRead, turnReadIn } from "./turn-read.js";
import {
  type Child,
  type Driver,
  type DriverEvent,
  type DriverMessage,
  type DriverReport,
  type DriverSession,
  errorsShown,
  type Fact,
  plainCut,
  plainCutEnd,
  type StartOptions,
  type TurnTokens,
} from "./types.js";
import { saysUsageLimit } from "./usage.js";

// The `claude-cloud` driver (docs/specs/runner/the-claude-cloud-driver.md; ADR-0383): Claude
// Code at work on its provider's machines, in a session a person made once at the product's
// page and the account's settings name. The driver speaks to it by the product's own binary,
// unmodified, on the runner's machine. A session of the runner's starts no process. A message
// is one call, `claude -p --cloud <session> --output-format json`, its words on the standard
// input and never an argument, in an empty folder of the driver's own, handed no secret: the
// call answers that the session took the message, or why not, and ends; the turn runs there.
//
// The command says nothing more of the turn, so nothing here reads what the agent does or when
// it is done. The session says that itself, through the console: a hook of its desk runs
// `console agent record` as a turn ends, the account's runner is handed the report, and this
// driver reads it as the record's lines and the turn's end (`told`). Where no report comes,
// the end of a turn is not known and is said so, never guessed.
//
// Written from what the binary did when it was run signed in (2.1.358, on Windows, 2026-12-28):
// every refusal the driver reads, in the product's own words. No session of the product's
// could be made from a script, so the answer of a message that was taken was never seen: its
// shape is read off the refusals' and off the product's own word for the call. What the
// command prints, and what a report says, is data: read by shape, never run, and shown through
// the session's cut.

/** What every call begins and ends with: one answer as JSON; the session's name stands between. */
const SENDS = ["-p", "--cloud"] as const;
const READS = ["--output-format", "json"] as const;
/**
 * What the product says where it is not signed in for its provider's machines, beside what the
 * `claude` driver reads as that: its own words for no sign-in at all (seen), and for a token of
 * a variable, which is no sign-in there (seen, of a token it did not take).
 */
const SIGNED_OUT = /need a claude\.ai sign-in|didn't accept this session's credentials/i;
/** The session the settings name is none the product has: its words for a name it cannot read, and for one it does not find (both seen). */
const NO_SESSION = /invalid session id|session not found|is not a cloud session id/i;
/**
 * What it says where it refuses the call before it sends anything, by an argument or for no
 * words (seen, each with nothing on its standard output): certain, and nothing was sent.
 */
const NOT_SENT =
  /requires a prompt|does not support --output-format|cannot be combined with|requires an interactive terminal|unknown option/i;
/** How long one call is given to answer, from when its process began: the ones seen took two to four seconds. */
const CALL_MS = 120_000;
/** How long a call that was told to end is given before it is ended for good. */
const END_MS = 2_000;
/**
 * How long a turn's end is waited for after the last word of it: ten minutes while no report of
 * the session was heard, since a desk may have no hooks at all, and two hours once one was.
 */
const REPORT_MS: readonly [number, number] = [10 * 60_000, 2 * 3_600_000];
/** How much of what a call prints is read, and how many kinds the driver says it has no reading for. */
const MAX_ANSWER_LENGTH = 64 * 1024;
const MAX_UNKNOWN = 8;
/** How many reports are remembered by their names, so that one handed over twice is read once. */
const MAX_REPORTS_KEPT = 200;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The words a call is started with, for the session it speaks to. */
export function claudeCloudArguments(session: string): string[] {
  return [...SENDS, session, ...READS];
}

/**
 * The session the account's settings name, as the command takes one: its name, or the one its
 * address at the product's page ends with. Nothing for anything the product does not tag as a
 * session, which never becomes a word of the command line.
 */
export function claudeCloudSession(named: string | undefined): string | undefined {
  const name = cloudSessionOf(named);
  return claudeConversationOf(name) === undefined ? undefined : name;
}

/** What a report says a turn read, where it counted (ADR-0391): nothing where it says none. */
const tokensOf = (tokens: AgentReport["tokens"]): TurnTokens | undefined =>
  tokens === undefined
    ? undefined
    : {
        read: tokens.read,
        cached: tokens.cached,
        written: tokens.written,
        context: tokens.context,
      };

/** A turn's end as a report told of it: what the turn counted, and which messages it read, where it says so. */
type End = Pick<AgentReport, "tokens" | "read">;

/** A message as a turn's end names it. */
interface Sent {
  readonly says: TurnRead;
}

/** How one call ended, for what the session does next. */
type Outcome =
  /** The session took the messages: a turn runs there, or begins. */
  | "taken"
  /** The session cannot go on, and said why. */
  | "ended"
  /** The session was stopped before the call was begun, or before its process was: nothing was sent, and the messages are the runner's still. */
  | "unsent"
  /** The session is being stopped. */
  | "stopped"
  /** Nothing says whether the product took the messages, or the limit stopped it: the session waits for the next. */
  | "waits";

function sessionOf(
  host: {
    readonly spawn: DriverHost["spawn"];
    readonly command: string;
    readonly cwd: string;
    readonly scratch: DriverHost["scratch"];
    /** The session the account's settings name, as the command takes it; nothing where they name none it would. */
    readonly session: string | undefined;
    /** Whether the settings name something at all. */
    readonly named: boolean;
    readonly callMs: number;
    readonly reportMs: readonly [number, number];
  },
  options: StartOptions,
): DriverSession {
  const said: DriverEvent[] = [];
  let reader: (() => void) | undefined;
  const emit = (...events: DriverEvent[]): void => {
    said.push(...events);
    reader?.();
    reader = undefined;
  };
  async function* events(): AsyncGenerator<DriverEvent> {
    for (;;) {
      const next = said.shift();
      if (next === undefined) {
        await new Promise<void>((resolve) => {
          reader = resolve;
        });
        continue;
      }
      yield next;
      if (next.type === "ended") {
        return;
      }
    }
  }

  const cut = options.cut ?? plainCut;
  const cutEnd = options.cutEnd ?? plainCutEnd;
  /** The messages no call was begun with yet. */
  let waiting: DriverMessage[] = [];
  /** Whether a call is under way, and what ends it before it answered, for whoever asks. */
  let busy = false;
  let ends: ((why: "stopped" | "interrupted") => void) | undefined;
  /** Whether the session is over, and whether it was told to end. */
  let over = false;
  let stopping = false;
  let folder: Scratch | undefined;
  /**
   * The messages the session took and whose turns are not known to be over, the oldest first: a
   * turn runs where the product works while there is one, for all that is known here.
   */
  let open: Sent[] = [];
  /** The messages of the call under way. */
  let calling: Sent[] = [];
  /** Whether a report of the session was heard: its desk has the hooks. */
  let heard = false;
  /** The wait for a turn's end that counts, by its number: one begun later stands for it. */
  let watch = 0;
  /** Whether it was said, of the turn under way, that nothing here stops it. */
  let goesOnSaid = false;
  /**
   * How many of the messages handed here have their answer, whatever it was: what a turn's end
   * is an end for that does not say what its turn read. One whose call is under way may yet be
   * refused.
   */
  let answered = 0;
  /**
   * The ends that came while a call was under way whose message may be theirs, a short turn's
   * say that was over before the command that began it: said once the call answered, which tells.
   */
  let held: End[] = [];
  const unknown = new Set<string>();
  /** Whether it was said that a session the settings do not name reported a turn. */
  let otherSaid = false;
  /** The reports read, by their names, the oldest first. */
  const reports: string[] = [];
  /** The calls under way, one after another, for whoever waits for the last to end. */
  let pumping: Promise<void> | undefined;

  const end = (how: "exited" | "crashed"): void => {
    if (over) {
      return;
    }
    over = true;
    waiting = [];
    watch += 1;
    emit({ type: "ended", how });
    void folder?.remove();
  };

  /** The turn under way is over, or was let go: another is begun by the next message taken, or runs with one that it did not read. */
  const overNow = (left: readonly Sent[] = []): void => {
    open = [...left];
    goesOnSaid = false;
    watch += 1;
    if (open.length > 0) {
      watches();
    }
  };

  /** Whether a turn that read these read a message of the call under way: the session has it, whatever the call comes to. */
  const hasRead = (read: TurnRead): boolean => endFor(calling, read).ended.length > 0;

  /**
   * Whether a turn's end waits for the call under way. One that says what its turn read does
   * where the call's message is among that. One that does not is the end of the turn that is
   * under way, whatever becomes of a message whose call has no answer yet, and waits where no
   * turn is known.
   */
  const waits = ({ read }: End): boolean =>
    busy && (read === undefined ? open.length === 0 : hasRead(read));

  /** Says the turns' ends that are held: `all` of them once the call answered, and else those that wait for none. */
  const sayHeld = (all = true): void => {
    const said = held.filter((end) => all || !waits(end));
    held = held.filter((end) => !said.includes(end));
    for (const { tokens, read } of said) {
      if (read === undefined) {
        overNow();
      } else {
        const { ended, after } = endFor(open, read);
        if (ended.length > 0) {
          overNow(after);
        }
      }
      emit({ type: "turn_completed", tokens: tokensOf(tokens), messages: answered, read });
    }
  };

  /** The session cannot go on: said once, with why, and the session is over. */
  const cannot = (why: DriverEvent, reason: "start" | "sign_in"): Outcome => {
    sayHeld();
    emit(why, {
      type: "cannot_go_on",
      state: "failed",
      reason,
      runs: open.length > 0 || undefined,
    });
    end("crashed");
    return "ended";
  };

  /** Says once that something came of a kind the driver has no reading for, a few kinds at the most. */
  const unread = (what: string): void => {
    if (!unknown.has(what) && unknown.size < MAX_UNKNOWN) {
      unknown.add(what);
      emit({ type: "unknown", what });
    }
  };

  /** A turn's end, by the session's own word: said at once, or once the call it waits for answered. */
  const endOf = (end: End): void => {
    held.push(end);
    sayHeld(false);
  };

  /**
   * Waits for word of the turn under way, from now: where none comes in time, its end is not
   * known. Said so, and the turn is waited for no longer: what runs there goes on, and a report
   * that comes later is read all the same.
   */
  const watches = (): void => {
    watch += 1;
    const mine = watch;
    void wait(host.reportMs[heard ? 1 : 0]).then(() => {
      if (mine !== watch || open.length === 0 || over || stopping) {
        return;
      }
      overNow();
      emit(
        lineEvent(
          "turn_unheard",
          "Nothing was heard of the turn from where the product works: whether it is over is not known, and it is waited for no longer. A session reports its turns once its desk has the hooks of a desk away.",
        ),
        { type: "turn_completed", known: false, messages: answered },
      );
    });
  };

  /**
   * Reads what the call prints for its answer, the first line that is one, of a bounded
   * reading: kept in `heard` as it is read, since a call that is ended may never close what it
   * prints on.
   */
  const answerOf = async (
    mine: Child,
    heard: { answer?: { ok: boolean; error: string } },
  ): Promise<void> => {
    let read = 0;
    try {
      for await (const line of mine.lines) {
        read += line.length;
        if (heard.answer !== undefined || read > MAX_ANSWER_LENGTH || line.trim().length === 0) {
          continue;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          parsed = undefined;
        }
        if (isObject(parsed) && typeof parsed.ok === "boolean") {
          heard.answer = {
            ok: parsed.ok,
            error: typeof parsed.error === "string" ? parsed.error : "",
          };
        } else {
          unread("a line that is no answer of its call");
        }
      }
    } catch {
      // Its output broke: how it ended says the rest.
    }
  };

  /** One call: the messages as one message's words, read to its answer. */
  const call = async (messages: readonly DriverMessage[]): Promise<Outcome> => {
    if (host.session === undefined) {
      // The product makes no session from a script, and the settings name none it takes: what
      // is needed is said, and nothing is started.
      return cannot(
        host.named
          ? noSessionSince(
              "unset",
              "the account's settings name one the product does not tag as a session. Say the address of a session of its page in the account's settings, as cloud.session.",
            )
          : noSessionSince(
              "unset",
              "the account's settings name none, and none is made from here. Make one at the product's page, and say its address in the account's settings, as cloud.session.",
            ),
        "start",
      );
    }
    if (folder === undefined && host.scratch !== undefined) {
      try {
        folder = await host.scratch();
      } catch (error) {
        return cannot(
          notStarted(error instanceof Error ? error.message : "no folder could be made for it"),
          "start",
        );
      }
    }
    // Asked to stop meanwhile: nothing is started, and nothing was sent.
    if (stopping) {
      return "unsent";
    }
    let mine: Child;
    try {
      mine = host.spawn(host.command, claudeCloudArguments(host.session), {
        cwd: folder?.path ?? host.cwd,
        env: {},
      });
    } catch (error) {
      return cannot(notStarted(error instanceof Error ? error.message : "", host.command), "start");
    }
    const began = beganOf(mine);
    const asked = new Promise<"stopped" | "interrupted">((resolve) => {
      // One that waits to be started holds nothing back that an interrupt would let go on: it
      // keeps its place, and its message goes once it has one.
      ends = (why) => {
        if (why === "stopped" || began()) {
          resolve(why);
        }
      };
    });
    // The words on its standard input, and nothing after them: it sends them once that closes.
    // Not waited for: a program that reads none of them would hold the call past its time.
    void mine.write(messages.map((message) => message.text).join("\n\n")).catch(() => undefined);
    mine.end();
    const heardOf: { answer?: { ok: boolean; error: string } } = {};
    const reading = answerOf(mine, heardOf);
    // It answers in seconds or not at all: waited for so long, unless it is ended before.
    const first = await Promise.race([mine.exited, waitFrom(mine, host.callMs), asked]);
    ends = undefined;
    /** Why the call was ended from here, where it was. */
    const cutShort = typeof first !== "string" ? undefined : first === "timeout" ? "late" : first;
    let exit = typeof first === "string" ? undefined : first;
    if (cutShort !== undefined) {
      // Asked first, then made to. A program that stands before the binary cannot pass the
      // second on, and what it started may keep its pipes open: neither its end nor the rest
      // of what it prints is waited for longer than this.
      mine.kill("SIGTERM");
      let gone = await Promise.race([mine.exited, wait(END_MS)]);
      if (gone === "timeout") {
        mine.kill("SIGKILL");
        gone = await Promise.race([mine.exited, wait(END_MS)]);
      }
      exit = gone === "timeout" ? undefined : gone;
    }
    if (exit !== undefined) {
      // What it prints on is closed: read to its end.
      await reading;
    }
    const answer = heardOf.answer;
    const doubt = (what: string): Outcome => {
      if (held.some(({ read }) => read !== undefined && hasRead(read))) {
        // A turn read it: the session took it, though the call never said so.
        emit(...messages.map((): DriverEvent => ({ type: "taken" })));
        return stopping ? "stopped" : "taken";
      }
      // Sent or not, nothing tells (ADR-0384): the runner hands these over no second time.
      emit(...messages.map((): DriverEvent => ({ type: "outcome_unknown", what })));
      return stopping ? "stopped" : "waits";
    };
    if (answer?.ok === true) {
      emit(...messages.map((): DriverEvent => ({ type: "taken" })));
      return stopping ? "stopped" : "taken";
    }
    if (!began() || exit?.error !== undefined) {
      // No process ever was, whatever ended the wait for it: nothing was sent, for certain.
      return stopping ? "unsent" : cannot(notStarted(exit?.error ?? "", host.command), "start");
    }
    const written = mine.errors();
    const shown = errorsShown(written, cutEnd);
    if (answer !== undefined) {
      // The product's own word that it did not send the message, with why.
      const why = cut(answer.error, 4000);
      if (SIGNED_OUT.test(answer.error) || SIGN_IN.test(answer.error)) {
        return cannot(notSignedIn(why), "sign_in");
      }
      if (NO_SESSION.test(answer.error)) {
        return cannot(
          errorLine("no_session", withWhy("The product did not open a session.", why)),
          "start",
        );
      }
      if (saysUsageLimit(answer.error)) {
        sayHeld();
        // The runner keeps what waited too, and hands it over anew.
        answered += waiting.length;
        waiting = [];
        emit(limitMet(why), {
          type: "cannot_go_on",
          state: "failed",
          reason: "usage_limit",
          messages: answered + messages.length,
          runs: open.length > 0 || undefined,
        });
        return "waits";
      }
      // A refusal in words the driver was never run against: it may be of a request that the
      // provider had taken already.
      return doubt(why);
    }
    if (cutShort === "stopped" || stopping) {
      // Ended by the session's own stop before it answered.
      return doubt("");
    }
    if (cutShort !== undefined) {
      // Ended from here with no answer: said with why, before what it wrote.
      const why =
        cutShort === "late"
          ? `The call did not answer in ${Math.round(host.callMs / 1000)} seconds and was ended.`
          : "The call was ended by an interrupt before it answered.";
      return doubt(shown.length === 0 ? why : `${why} ${shown}`);
    }
    // It ended by itself with no answer: what it refused before it called anybody is certain.
    if (SIGNED_OUT.test(written) || SIGN_IN.test(written)) {
      return cannot(notSignedIn(shown), "sign_in");
    }
    if (NO_SESSION.test(written)) {
      return cannot(
        errorLine("no_session", withWhy("The product did not open a session.", shown)),
        "start",
      );
    }
    if (NOT_SENT.test(written)) {
      return cannot(
        errorLine("turn_refused", withWhy("The product refused the turn.", shown)),
        "start",
      );
    }
    // It says nothing that tells.
    return doubt(shown);
  };

  /** Hands over what waits, a call each time, each after the one before it ended. */
  const pump = async (): Promise<void> => {
    if (busy || over || stopping) {
      return;
    }
    busy = true;
    try {
      while (!over && !stopping && waiting.length > 0) {
        const messages = waiting.splice(0);
        calling = messages.map(({ text }) => ({ says: turnReadIn(text) ?? READ_NOTHING }));
        const outcome = await call(messages);
        if (over) {
          break;
        }
        if (outcome !== "unsent") {
          answered += messages.length;
        }
        if (outcome === "taken") {
          // A turn runs with it there, or begins: its end is the session's to say.
          open.push(...calling);
          watches();
        }
        calling = [];
        // An end that waited is of the turn the message began, a short one, where the message
        // was taken: nothing of it goes on. Where it was not, of one that nobody here began.
        sayHeld();
      }
    } finally {
      busy = false;
      calling = [];
    }
  };

  /** Says once, of the turn under way, that nothing here stops it. */
  const goesOn = (): void => {
    if (open.length > 0 && !goesOnSaid) {
      goesOnSaid = true;
      emit(
        lineEvent(
          "turn_goes_on",
          "The turn was not stopped: it runs where the product works, and nothing here stops one.",
        ),
      );
    }
  };

  /**
   * An interrupt, or a message to be read now. A call that runs and has not answered is ended,
   * so that one that hangs holds nothing back for longer: of its message nothing then tells. One
   * that waits to begin keeps its place. A turn is the session's own, and is not stopped.
   */
  const interrupted = (): void => {
    ends?.("interrupted");
    goesOn();
  };

  // Nothing is started: the session is open. The model and the effort are the product's own
  // session's, which says them with what it reports.
  emit({ type: "running", model: null, effort: null, version: null });
  if (host.session !== undefined) {
    emit(
      { type: "conversation", id: host.session },
      lineEvent("started", "The product started.", { model: null, effort: null, version: null }),
    );
    if (options.resume !== host.session || options.model !== null || options.effort !== null) {
      // A new conversation, another one, a model or an effort was asked for: none is chosen
      // from here. So it is of the first session of a desk, which goes on with none.
      emit(
        lineEvent(
          "session_kept",
          "The conversation is the session the account's settings name, with the model it runs there: a new conversation or another model is chosen at the product's page, not from here.",
        ),
      );
    }
  }

  return {
    events: events(),
    async send(message) {
      if (over || stopping) {
        throw new Error("the session takes no more input");
      }
      waiting.push(message);
      if (message.priority === "now") {
        interrupted();
      }
      // One call at a time: the one under way takes what waits when it is over.
      if (!busy) {
        pumping = pump();
      }
    },
    async interrupt() {
      interrupted();
    },
    // The session's model is its own: nothing is taken, and the runner says so with the next session.
    async set() {
      return false;
    },
    told(report: DriverReport) {
      if (over || stopping) {
        return false;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(report.text);
      } catch {
        parsed = undefined;
      }
      const read = agentReportSchema.safeParse(parsed);
      if (!read.success) {
        unread("a report that does not read as one");
        return true;
      }
      const told = read.data;
      // An account may be at work in more than one session at the provider's, and each reports
      // its turns as the account: the ends and the words of another are none of this one's.
      const reported = claudeConversationOf(told.session);
      if (reported === undefined || reported !== claudeConversationOf(host.session)) {
        if (!otherSaid) {
          otherSaid = true;
          emit(
            lineEvent(
              "report_elsewhere",
              "The account reported a turn of another session of the product's than the one its settings name: nothing of it is on this record. Where the agent works in that one, name it in the account's settings, as cloud.session.",
            ),
          );
        }
        return true;
      }
      // One handed over twice, by a hook that ran twice say, is read once.
      if (reports.includes(told.key)) {
        return true;
      }
      reports.push(told.key);
      if (reports.length > MAX_REPORTS_KEPT) {
        reports.shift();
      }
      heard = true;
      if (told.model !== undefined || told.effort !== undefined || told.version !== undefined) {
        emit({
          type: "running",
          model: told.model ?? null,
          effort: told.effort ?? null,
          version: told.version ?? null,
        });
      }
      for (const event of told.events) {
        const data: Readonly<Record<string, Fact>> | undefined =
          event.kind === "tool_call"
            ? { tool: event.tool ?? "a tool", id: event.id ?? null }
            : event.kind === "tool_result"
              ? { id: event.id ?? null, error: event.error === true }
              : undefined;
        emit({
          type: "event",
          kind: event.kind,
          text: cut(event.text, 4000),
          ...(data === undefined ? {} : { data }),
        });
      }
      if (told.left !== undefined && told.left > 0) {
        emit(
          lineEvent(
            "report_cut",
            `The session's report holds no room for ${told.left} more of what the agent did in the turn: the whole of it is at the product's page.`,
            { left: told.left },
          ),
        );
      }
      if (told.over) {
        endOf(told);
      } else if (open.length > 0) {
        // Word of a turn that goes on: its end is waited for from here.
        watches();
      }
      return true;
    },
    async stop() {
      if (over) {
        return;
      }
      stopping = true;
      watch += 1;
      // A call under way is ended, asked first and then made to, and what its end says is
      // said before the session's.
      ends?.("stopped");
      await pumping?.catch(() => undefined);
      if (open.length > 0) {
        emit(
          lineEvent(
            "turn_goes_on",
            "The turn goes on where the product works: what the agent does in the rest of it is not on this record.",
            { seen: false },
          ),
        );
      }
      end("exited");
    },
  };
}

/**
 * The build of the binary whose refusals the driver was written from, signed in (2026-12-28, on
 * Windows). No message was taken by a session in that run: none could be made from a script.
 */
const TRIED: readonly string[] = ["2.1.358"];

export function createClaudeCloudDriver(host: DriverHost): Driver {
  const command = host.command ?? "claude";
  const version = claudeVersion(host, command);
  const session = claudeCloudSession(host.cloud?.session);
  return {
    name: "claude-cloud",
    ...(host.cloud?.session === undefined
      ? {
          lacks: `the session it works in, made by a person at the product's page: ${lineToRun("console agent settings --set cloud.session=<its address>")}`,
        }
      : {}),
    product: { name: "Claude Code", tried: TRIED },
    // No message is put into a turn from here, and none stops one. The command takes words and
    // no picture. The conversation is the one session the settings name, gone on with from one
    // session of the runner's to the next. The model and the effort are that session's own.
    // And no conversation begins from here: a reset goes on in the session there is.
    can: { steer: false, images: false, resume: true, set: false, holdsTaken: true, anew: false },
    desk: "away",
    opens: session,
    // The session there says them with the end of its turn, and before that nothing does.
    tools: "reported",
    // What runs unasked there is the session's own, chosen where it was made.
    permissions: { modes: ["session"], unattended: "session", least: "session" },
    // The sign-in of the OS account the runner runs in, by a person's `claude auth login`: a
    // token of a variable is none for the provider's machines (seen).
    signIn: { ends: claudeSignInEnds(host, command) },
    async probe() {
      return { version: await version(), models: [], efforts: [] };
    },
    start(options) {
      return sessionOf(
        {
          spawn: host.spawn,
          command,
          cwd: host.cwd,
          scratch: host.scratch,
          session,
          named: host.cloud?.session !== undefined,
          callMs: host.timing?.callMs ?? CALL_MS,
          reportMs: host.timing?.reportMs ?? REPORT_MS,
        },
        options,
      );
    },
  };
}
