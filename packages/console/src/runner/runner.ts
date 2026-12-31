import { createHash } from "node:crypto";
import { COSTS_ITSELF } from "../agent-settings.js";
import { usageDrawnOn, usageNear } from "../agent-usage.js";
import { lineToRun } from "../cli/to-run.js";
import { ApiError, type ConsoleClient } from "../client.js";
import { compareVersions, judgeClient, parseVersion } from "../compat.js";
import {
  MAX_RUNNER_GATHER_COUNT,
  MAX_RUNNER_LINE_LENGTH,
  MAX_RUNNER_OFFERS,
  MAX_RUNNER_OUTSIDE_NAMED,
  MAX_RUNNER_PLACES,
  MAX_TRANSCRIPT_ATTACHMENTS,
  MAX_TRANSCRIPT_BATCH,
  MAX_TRANSCRIPT_BATCH_BYTES,
  MAX_TRANSCRIPT_FACT_LENGTH,
  MAX_TRANSCRIPT_FACT_NAME_LENGTH,
  MAX_TRANSCRIPT_FACTS,
  MAX_TRANSCRIPT_TEXT_BYTES,
} from "../limits.js";
import {
  type RestListens,
  type RestSignal,
  type RestTranscriptEventInput,
  RUNNER_CHOICE,
  restRunnerHeartbeatInputSchema,
} from "../schemas.js";
import { firstOf, hasForbiddenCodePoint, withoutForbiddenCodePoints } from "../text.js";
import {
  type AgentStateReason,
  type RunnerLine,
  type TranscriptKind,
  UNKNOWN_WRITERS,
  WAKE_PLACE,
  WAKE_SOURCE_REASONS,
  type WakeSourceReason,
  WRITER_HOWS,
} from "../vocabulary.js";
import { wallClockIn } from "../zone-clock.js";
import {
  accountNotesOf,
  UPDATE_WORDS_IN_MESSAGE_AT_MOST,
  updateFileName,
  updateFileWordsOf,
  updateUnreadWordsOf,
  updateWordsOf,
} from "./changelog.js";
import { cloudSessionOf, type RunnerConfig, STATUS_AFTER } from "./config.js";
import {
  CONSOLES,
  CONSOLES_EVERY_MS,
  consoles as consolesOf,
  consolesSource,
  type OtherConsoles,
} from "./consoles.js";
import { alsoElsewhere, askingElsewhere } from "./consoles-writers.js";
import {
  type AtWork,
  type Cut,
  type CutFacts,
  cutBackLine,
  cutFacts,
  cutLine,
  cutWords,
  type FoundCut,
  MAX_GOES_ON,
  type WorkFacts,
} from "./cut.js";
import { END_AT_MOST_MS, endTime, LAST_CALLS_MS, UNDER_WAY_MS } from "./end-time.js";
import { createJobs, type JobsKept } from "./jobs.js";
import {
  type LastingSeen,
  LOAD_EVERY_MS,
  LOAD_FIRST_MS,
  type LoadLook,
  lastingWords,
  MAX_LASTING_TOLD,
  type RunnerLoad,
  toldKey,
  wasTold,
} from "./load.js";
import {
  AT_A_CHAT,
  type Attached,
  BEGINS_AWAY,
  composeSignals,
  deskName,
  GROUP_WINDOW_MS,
  introOf,
  makeMark,
  type Slept,
  signalWaits,
  sizeOf,
  sleptOf,
  unfinishedWords,
  unsureWords,
  WITH_OUTSIDERS,
  wakeTextOf,
} from "./message.js";
import { type Listed, type NumberRange, rangesNamed, rangesOf, type Standing } from "./ranges.js";
import { withWhy } from "./record-line.js";
import { cutShown, cutShownEnd, type Redactor, redactorOf } from "./redact.js";
import {
  endOfDay,
  noDayWords,
  periodOf,
  SIGN_IN_LOOK_MS,
  type SignInEnd,
  type SignInKept,
  sameEnd,
  signInWords,
  wordOwed,
} from "./sign-in.js";
import {
  SOURCES_ANSWER_MS,
  SOURCES_END_MS,
  SOURCES_MARK_MS,
  type SourcesLeft,
  sourcesEnd,
} from "./sources-end.js";
import { createTold, MAX_UNSURE_RANGES, type OpenTurn } from "./told.js";
import { turnReadIn } from "./turn-read.js";
import type {
  AgentStatus,
  Driver,
  DriverEvent,
  DriverSession,
  Fact,
  Own,
  Picture,
  Probe,
  RunCommand,
  RunnerKept,
  TurnTokens,
  WakeHost,
  WakeListen,
  WakePlace,
  WakeSource,
  WakeWriterRemoved,
  WakeWriterWord,
} from "./types.js";

/** An account at a messenger, as the console takes one a runner names: an id, never a name. */
const WRITER_NAMED = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

import {
  type Limited,
  limitWords,
  noteUsage,
  RESET_MARGIN_MS,
  runnerSays,
  type ToldOfUsage,
  type UsageSeen,
  usageSaid,
  usageToTell,
  usageWords,
} from "./usage.js";

// The runner (ADR-0085, docs/specs/runner.md): one process per agent account on its machine. It
// keeps one session of the agent's product at a time, feeds it what the console sends, reports
// what the product does, and says every thirty seconds that it is there. It restarts nothing by
// itself: an agent that cannot go on waits, and a supervisor's signal is what is tried next,
// but for an agent its product's usage limit stopped, which the runner brings back by itself
// when the limit resets (ADR-0150), and one that was cut at work by the end of its machine, its
// runner or its product, which it brings back once it is up (ADR-0321).
// The one thing it ends for by itself is an update of the command it runs from (ADR-0101): when
// no turn is under way, for the service that keeps it to start it again with the new one.
//
// Everything that changes what the runner holds goes through one queue, handled one at a time:
// a signal received, a word of the driver's, a timer that fired. What the product prints is
// numbered and kept for the next batch as it arrives, so that nothing of a session is left
// behind when the session ends.

/** How long a wake a source raised is waited for on the stream before the source is shown nothing of it. */
const RAISED_MS = 60_000;
/** Of how many wakes raised here that carry a word of somebody outside the runner knows so (ADR-0373), the latest: far more than wait at once. */
const OUTSIDE_RAISED_MOST = 1000;
/** From how far away a moment is said with its day in a status. */
const FAR_MS = 20 * 60 * 60_000;
/** How long the runner's end waits for the wake sources to take back what they showed. */
const SHOWN_END_MS = 3000;
/** What the wake sources are said as the runner ends. */
const LAST_STATUS: AgentStatus = { state: "idle", last: true };

/** How often the runner says it is there. */
export const HEARTBEAT_MS = 30_000;
/** How often the runner looks whether a job of its `runner.json` is due (ADR-0295): a job runs every minute at the most. */
export const JOBS_MS = 1000;
/** How often what the product did is sent, while there is something to send. */
export const BATCH_MS = 1000;
/**
 * How long the runner waits for the console to take one picture of a transcript, and, when a
 * session ends, for all the pictures left of it together: one the console did not take by then
 * is let go with a line that says why, and what waits behind it is sent (ADR-0252).
 */
export const PICTURE_MS = 60_000;
/** How many times a picture is sent that did not reach a console which answers everything else. */
const PICTURE_TRIES = 3;
/** How often a picture is handed in again after a wait the console asked for, before it is let go. */
const PICTURE_HELD_BACK_AT_MOST = 20;
/** How many pictures the console did not take the runner remembers, the oldest forgotten first. */
const MAX_PICTURES_NOT_TAKEN = 256;
/** How long what arrives by itself waits after the agent could not go on: at first, and at most, twice as long after each try that ends the same way. */
export const COOL_DOWN_MS = 15 * 60_000;
export const MAX_COOL_DOWN_MS = 4 * 60 * 60_000;
/**
 * How long the runner holds an ending that waits for the agent's turn, a model chosen, the
 * account's own reset, an update or a `runner.json` that changed, for the sub-agents at work
 * in the background of the session (ADR-0162): counted from when it first held one for them.
 */
export const SUBAGENTS_MS = 60 * 60_000;
/**
 * How long a session that had sub-agents in the background is not taken for idle after one
 * ended or a turn did: the product hands the agent a sub-agent's report in a turn it starts
 * itself, a moment after.
 */
export const REPORT_MS = 10_000;
/** How long the runner waits before it asks for its stream of signals again. */
export const RECONNECT_MS = 5000;
/**
 * How long the push of an autosave is given while the runner goes on: a large desk on a slow line
 * takes it, and nothing waits for it. One that never ends would keep the next from being made.
 */
export const PUSH_MS = 30 * 60_000;
/**
 * How long the runner's end waits for a push that goes on, counted from when the session is ended
 * and the desk committed: the small one an autosave mostly is takes a second or two. It fits
 * behind the last calls to the console, within the time the whole end has (`end-time.ts`).
 */
export const PUSH_END_MS = 5000;
/** What an autosave's commit says: the runner's, and never the agent's own words. */
export const AUTOSAVE_MESSAGE = "Autosave at the end of a session";
/**
 * How long the runner holds back what the console refused as more than an hour takes
 * (ADR-0132), the events of a session and the wakes of its wake sources: a minute at first,
 * twice as long after each refusal that follows, a quarter of an hour at most.
 */
export const HOLD_MS = 60_000;
export const MAX_HOLD_MS = 15 * 60_000;
/** The longest the runner waits before it starts a wake source again that keeps ending at once. */
export const MAX_SOURCE_PAUSE_MS = 5 * 60_000;
/** How long a wake source holds before the runner takes it to have worked. */
const SOURCE_HELD_MS = 60_000;
/**
 * How far past a heartbeat's interval the clock is, when the runner looks at it, before the
 * runner takes itself not to have run in between: a process that runs is never a minute late
 * for a timer of its own.
 */
const SLEPT_MS = 60_000;
/** The kinds of event that are the agent's own answer: what it said, thought or called. */
const ANSWERS: ReadonlySet<TranscriptKind> = new Set(["assistant", "thinking", "tool_call"]);
/**
 * How long before its wake is on the record a message may have been written (ADR-0166): what a
 * wake source reads for a wake, and the wakes ahead of it, are waited for half a minute at the
 * most, and the messenger's clock and the console's differ by less than the rest.
 */
const RAISED_AFTER_MS = 60_000;
/** What an agent told to update the command is told with it (ADR-0101): the runner does the rest. */
const UPDATE_FOLLOWS =
  "The runner sees the update and is started again with it by itself, once no turn is under way.";
const UPDATE_OTHERWISE = "Where you cannot update it, say so to whom you report to.";
/**
 * How long the runner waits before it tries again to install a version it could not
 * (ADR-0220): a day, since what failed, a right the machine withholds or a registry out of
 * reach, is seldom put right sooner, and the agent was told meanwhile.
 */
export const INSTALL_AGAIN_MS = 24 * 3_600_000;
/** A version the runner installs itself (ADR-0220): three numbers, and nothing a registry names otherwise. */
const PLAIN_VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
/** How many kinds of output a driver has no reading for the runner keeps as said on a record already. */
const MAX_UNKNOWN_SAID = 32;
/** How many reports of the product's own session are held for the next one of the runner's, and their length in all: the newest (ADR-0384). */
const MAX_REPORTS_LEFT = 16;
const MAX_REPORTS_LEFT_LENGTH = 512 * 1024;
/** How many of them a session names where it says that the product's version may be why. */
const MAX_UNKNOWN_NAMED = 3;
/** How long before its moment a timer may ring: a delivery asked for at a moment is taken within it. */
const TIMER_EARLY_MS = 20;
/**
 * The furthest off a product's usage limit is waited for at the moment it names: longer than
 * any window a subscription counts in, a month. A moment past it is taken for none, and the
 * runner tries after the cool-down instead.
 */
const MAX_LIMIT_MS = 32 * 24 * 3_600_000;
/**
 * How often an agent is told to keep its product current (ADR-0206), beside the telling after
 * every update of the command: a week, which is how far behind a product is let fall.
 */
export const PRODUCT_EVERY_MS = 7 * 24 * 3_600_000;
/** The kinds of file a console keeps as a picture: what a product is handed as one. */
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

/**
 * How many events wait to be sent, and how many bytes of them, their pictures counted, before
 * the oldest are let go: a console away for hours is not kept up with in memory. What is let go
 * is said on the record, in the place of the first of them.
 */
const MAX_OUTBOX = 20_000;
export const MAX_OUTBOX_BYTES = 64 * 1024 * 1024;
/** Room left in a batch for what wraps its events. */
const BATCH_ROOM_BYTES = MAX_TRANSCRIPT_BATCH_BYTES - 64 * 1024;
/** What the id of a picture takes of a batch, with its quotes and its comma. */
const FILE_ID_BYTES = 48;
/** The fewest bytes a text is cut down to where the console refuses its event alone as too large. */
const LEAST_CUT_BYTES = 1024;
/** The name of the secret an account keeps its git host's token under (ADR-0088): what the autosave's push is handed. */
export const GIT_TOKEN_SECRET = "git.token";

/** What of the console the runner asks: the account's own routes, on its command's session. */
export type RunnerClient = Pick<
  ConsoleClient,
  | "runnerHeartbeat"
  | "signalStream"
  | "beginAgentSession"
  | "sendTranscript"
  | "uploadTranscriptFile"
  | "endAgentSession"
  | "agentSession"
  | "secrets"
  | "secret"
  | "readSignalFile"
  | "raiseWake"
> &
  // Who wrote at a messenger (ADR-0164): asked where the client has it, by a wake source. And
  // where the account listens by its own word (ADR-0190, ADR-0216), read where the client has
  // it: the runner writes none.
  // And the wake of a job (ADR-0295), raised as the account's own where the client has it.
  Partial<Pick<ConsoleClient, "writers" | "listens" | "raiseOwnWake">>;

/** What the runner keeps between its own restarts. No secret is in it. */
export interface RunnerState {
  /**
   * The number of the last signal that is delivered, every one before it too (ADR-0131): the
   * product said it took it, or the record says it was never read or was let go, or the runner
   * acted on it itself. One handed to a product that has not said so is not delivered yet, and
   * is sent again to a runner started after.
   */
  readonly delivered: number;
  /** The conversation the next session goes on with, where the product resumes one. */
  readonly conversation: string | undefined;
  /**
   * The driver the conversation was begun under. A conversation is a product's own: a desk whose
   * `runner.json` names another product since begins a new one. Kept by a runner that did not
   * say, it is taken as this driver's.
   */
  readonly driver?: string | undefined;
  /**
   * The usage limit that stopped the agent and that it is not back from (ADR-0150): since
   * when, and until when where the product said. Kept, so that a runner started meanwhile
   * brings the agent back all the same.
   */
  readonly limited?: Limited | undefined;
  /**
   * The numbers of the signals the record has as delivered and the agent never read, since a
   * usage limit stopped it (ADR-0150): the console sends none of them again by itself, so a
   * runner started meanwhile takes them from the stream once more. Written as ranges, and read
   * one by one too.
   */
  readonly kept?: Listed | undefined;
  /**
   * What the agent was told already, under a desk away (ADR-0384): how each signal stands that a
   * turn began with and that the runner may still meet, as ranges of their numbers. A runner
   * started after names the unanswered as standing above, and says none of them whole again in
   * the conversation that holds it.
   */
  readonly told?: { readonly [how in Standing]?: readonly NumberRange[] | undefined } | undefined;
  /**
   * When the conversation the agent goes on with began, in milliseconds since the epoch
   * (ADR-0166): what it was handed before, it holds no more, and a wake source counts nothing
   * from before as brought. Left out by a runner of before, whose conversation is taken to hold
   * all it was handed.
   */
  readonly began?: number | undefined;
  /**
   * When the agent was last told how it writes at a team's chat (ADR-0248), in milliseconds
   * since the epoch: said once in a conversation, so again only where the conversation began
   * after it. A file of before names none, and the agent is told with the next wake from a
   * messenger.
   */
  readonly chat?: number | undefined;
  /** When the agent was last told how it takes people outside its organization (ADR-0373), said and kept as `chat` is. */
  readonly outside?: number | undefined;
  /**
   * The kinds of the product's output the driver had no reading for that are on a session's
   * record already (ADR-0182), each in the driver's own words: a kind is said there once, and
   * not at every session a version of the product writes it in.
   */
  readonly unknown?: readonly string[] | undefined;
  /**
   * The version of the console the agent was told a newer command exists for (ADR-0182): said
   * once for a version, whichever runner said it.
   */
  readonly newer?: string | undefined;
  /**
   * The version of the package up to which the agent was told what an update asks of an agent
   * account (ADR-0187): the one a runner ran as, kept once the product took the word of it, or
   * at once where the changelog asked nothing. A runner of a newer version says what came
   * after it; a file of before names none, and is told of every version.
   */
  readonly version?: string | undefined;
  /**
   * The agent's product as the runner keeps it current (ADR-0206): the version it last started
   * as, when the agent was last told to keep it current, the version of the command the
   * runner that told it ran as, and the version of the product it was last asked of to tell
   * whom it reports to where it cannot update it. A file of before names none: the agent is
   * told at once.
   */
  readonly product?:
    | {
        readonly started?: string | undefined;
        readonly said?: number | undefined;
        readonly under?: string | undefined;
        readonly reported?: string | undefined;
      }
    | undefined;
  /**
   * The product's sign-in (ADR-0261): the end the leads are counted for, the smallest lead the
   * agent was told at for it, and when the secret was set of which it was told that it carries
   * no day.
   */
  readonly signIn?: SignInKept | undefined;
  /**
   * The processes of the account's that last and that the agent was told of (ADR-0293), each
   * by its number and when it started: a process is said once, whichever runner said it.
   */
  readonly lasting?: readonly string[] | undefined;
  /**
   * What the agent is at work with, for as long as it is (ADR-0321): written before a turn is
   * begun, so that it stands here where the machine, the runner or the product went away
   * meanwhile, and a runner started after knows that the agent was cut.
   */
  readonly atWork?: AtWork | undefined;
  /** The work that was cut and that the agent is not done with since, with how many times in a row (ADR-0321). */
  readonly cut?: Cut | undefined;
  /**
   * The numbers of the signals of which it is not known whether the product took them
   * (ADR-0384), which the agent was not told of yet: delivered, handed over no second time by
   * a runner, and named to the agent with the next message it takes, whichever runner hands it.
   * As ranges, each from a number to one, the lowest first, fifty at the most.
   */
  readonly unsure?: readonly NumberRange[] | undefined;
  /** How many more are in doubt and named no more, since more ranges stood than the runner keeps: counted to the agent with the rest. */
  readonly unsureMore?: number | undefined;
  /**
   * The turns that are not known to be over, under a desk away (ADR-0384), each with what its end
   * settles: a runner started after says of none of them that it ended, and hears its end. Left
   * out by a runner of before, whose turns are taken to have ended with it.
   */
  readonly turns?: readonly OpenTurn[] | undefined;
  /**
   * Whether the conversation before was let go, at a reset or with a new day (ADR-0166), and
   * the product named none since: a driver whose settings name a conversation to begin from
   * (ADR-0382) begins a new one all the same, under a runner started meanwhile too.
   */
  readonly fresh?: true | undefined;
  /**
   * The model the conversation was begun with, `null` for none said, where its driver said so:
   * said again to every session that goes on with it, since such a product keeps a
   * conversation's model and does not say which one that is (ADR-0382).
   */
  readonly begunWith?: string | null | undefined;
  /**
   * The conversation at the product the account's settings named when the runner last went by
   * them, `null` where they named none, under a desk away (ADR-0392): another one named since is
   * where the conversation goes, once. Left out by a runner of before, and what the settings
   * name is then taken as what they named.
   */
  readonly named?: string | null | undefined;
  /**
   * The environment at the product the conversation kept began in, under a driver whose
   * conversations stay in theirs (ADR-0409): another one the settings name since is where a new
   * conversation begins, once. Left out by a runner of before, and the one the settings name is
   * then taken as the conversation's.
   */
  readonly begunIn?: string | undefined;
  /** That no turn is known to have begun in the conversation kept, which its driver opened: said to it with the conversation. */
  readonly unbegun?: true | undefined;
}

/** What a wake source keeps, as it is written down: each name with what stands under it, the oldest first. */
export type KeptBySource = readonly (readonly [string, string])[];

export interface RunnerOptions {
  readonly client: RunnerClient;
  readonly driver: Driver;
  readonly config: RunnerConfig;
  /** The desk: the directory the runner was started in. */
  readonly cwd: string;
  /**
   * The id of the account the runner is: a `reset` that account sent is its own (ADR-0154),
   * taken when the turn under way is over. Left out, every reset is a supervisor's.
   */
  readonly account?: string | undefined;
  /**
   * What is the account's own, read as a session begins (ADR-0188): the console it works at
   * and the accounts it holds elsewhere, for a driver whose product checks each action by
   * rules of its own. Nothing where it cannot be read; left out, a session is started without.
   */
  readonly own?: (() => Promise<Own | undefined>) | undefined;
  /**
   * What every session and every job is handed as its environment beside the secrets the
   * settings name: where the account's own command goes. Never a secret. Left out, nothing.
   */
  readonly sessionEnv?: Readonly<Record<string, string>> | undefined;
  readonly machine: { readonly name: string; readonly os: string; readonly user: string };
  /** What keeps this runner running, as it was found when it started (ADR-0292); left out where nothing says. */
  readonly kept?: RunnerKept | undefined;
  /**
   * A look at the machine (ADR-0293): the account's share and the machine's room, with the
   * account's processes that last. Asked for a few minutes apart, by a timer of the runner's
   * own and never by a turn; left out, the runner says nothing of its machine's load.
   */
  readonly load?: (() => Promise<LoadLook>) | undefined;
  /** The version of the package the runner runs from. */
  readonly version: string;
  /**
   * The version of that package as it stands on the machine now, read again from where the
   * runner runs from; nothing where it cannot be read. Left out, the runner never ends for an
   * update (ADR-0101).
   */
  readonly installed?: (() => Promise<string | undefined>) | undefined;
  /**
   * The command that installs the console's version of the package where the runner runs from,
   * for an agent whose runner the console refuses as too old; nothing where it cannot be said.
   */
  readonly updateCommand?: (() => string | undefined) | undefined;
  /**
   * Installs a version of the package where the runner runs from, the way it was installed
   * (ADR-0220), and answers whether that ended well, or why not in a few words of the runner's
   * own. Left out where the way is none the runner takes itself, a checkout or a run fetched
   * for the moment: the agent is told what installs it, as before.
   */
  readonly install?:
    | ((
        version: string,
      ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly why: string }>)
    | undefined;
  /**
   * The moment the console last said to ask it nothing before (ADR-0366), whether it is over or
   * not; nothing where it never said one. Every request waits for it (`askingAgain`), and what the
   * runner gives a time of its own is given that time from then on. Left out, none is known.
   */
  readonly askAgainAt?: (() => number | undefined) | undefined;
  /**
   * The console's version, as its last answer said it (ADR-0025); nothing where none said one.
   * Left out, the runner says nothing to its agent of a newer command (ADR-0182).
   */
  readonly consoleVersion?: (() => string | undefined) | undefined;
  /**
   * The changelog of the package the runner runs from, as it stands on the machine, with where
   * it is: read once, by a runner started from a state another version wrote, for what the
   * update asks of an agent account (ADR-0187); no text where it cannot be read, and the agent is
   * told where it is all the same (ADR-0221). Left out, the runner says nothing of an update and
   * keeps no version.
   */
  readonly changelog?:
    | (() => Promise<
        { readonly text?: string | undefined; readonly path?: string | undefined } | undefined
      >)
    | undefined;
  readonly now: () => number;
  /**
   * When the machine started, in milliseconds since the epoch: what says that a runner before
   * this one ended with its machine (ADR-0321). Left out, that is said of none.
   */
  readonly booted?: (() => number | undefined) | undefined;
  readonly random: () => number;
  /** A moment as a header says it: the hour and the minute in the workspace's zone. */
  readonly time: (iso: string) => string;
  /** The workspace's time zone, for a day said beside the hour; none where it has none. */
  readonly zone?: string | undefined;
  /**
   * A moment with its day, as the command prints one, for what the runner says of a moment that
   * may be on another day: a stretch the runner did not run in, when a window of the product's
   * allowance resets, and from when a usage limit stopped the agent. Left out, as ISO 8601
   * says it, in UTC.
   */
  readonly moment?: ((iso: string) => string) | undefined;
  /**
   * Files under the desk's ignored `work/`, written for their owner alone: what a session is
   * handed of the account's store, removed at its end, and what came with a signal, under
   * `inbox/<number>/`, which is the agent's to keep or to remove.
   */
  readonly files: {
    write(path: string, value: string | Uint8Array): Promise<void>;
    remove(path: string): Promise<void>;
  };
  readonly state: {
    load(): Promise<RunnerState | undefined>;
    save(state: RunnerState): Promise<void>;
  };
  /** A line for whoever reads the runner's own output: ids, numbers and codes, never what a signal or an event says. */
  readonly log: (line: string) => void;
  /**
   * Runs git in the desk to its end and answers how it ended, for the autosave (ADR-0088); left
   * out, the runner saves nothing. It asks nobody at a terminal, and what it prints is not kept.
   * A step that reaches the git host is handed the token the account's store keeps for it,
   * where it keeps one: for that command alone, on no command line and in no file. It is handed
   * how long it has too, and what ends it before that as the runner ends: ended with whatever it
   * started, and answered as nothing.
   */
  readonly git?:
    | ((
        args: readonly string[],
        handed?: {
          readonly token?: string | undefined;
          readonly timeoutMs?: number | undefined;
          readonly signal?: AbortSignal | undefined;
        },
      ) => Promise<number | null>)
    | undefined;
  /** The wake sources the account's settings name beside the console's own, and what they need of the machine. */
  readonly wakes?:
    | {
        readonly sources: readonly WakeSource[];
        /** The other consoles the account is signed in at where its agent runs the command (ADR-0394); left out, none is asked. */
        readonly consoles?: OtherConsoles | undefined;
        readonly fetch: WakeHost["fetch"];
        readonly socket: WakeHost["socket"];
        /**
         * Where what a wake source keeps (`WakeHost.kept`) outlasts the runner (ADR-0166): read
         * when the source is started, and written when it changed, a source at a time by its
         * name. Left out, a runner started again begins with nothing kept.
         */
        readonly kept?:
          | {
              load(source: string): Promise<KeptBySource | undefined>;
              save(source: string, kept: KeptBySource): Promise<void>;
            }
          | undefined;
      }
    | undefined;
  /**
   * What the jobs `runner.json` names need of the machine (ADR-0295): what runs a command to
   * its end, and where what the runner keeps of them outlasts it, so that a runner started
   * again wakes nobody a second time for what still holds. Left out, no job is run.
   */
  readonly jobs?:
    | {
        readonly run: RunCommand;
        readonly kept?:
          | {
              load(): Promise<JobsKept | undefined>;
              save(kept: JobsKept): Promise<void>;
            }
          | undefined;
      }
    | undefined;
  /**
   * The language of the workspace, where whoever starts the runner knows it: what a wake source
   * shows of the agent to the people at its messenger is in it, where the source has the words
   * (ADR-0170). Left out, the source's own.
   */
  readonly language?: string | undefined;
  /**
   * How the desk's `runner.json` stands against the one this runner was started with (ADR-0144),
   * and the account's settings at the console against those it was started with (ADR-0385), of
   * which the heartbeat's answer says how many times they were said anew (`settings`; nothing
   * from a console that keeps none): the same, a file that is another and reads (`changed`),
   * settings that are others while the file is the same (`settings`), what another runner of the
   * account had put by and left since (`left`, ADR-0392), that the account is another runner's
   * (`elsewhere`, as the heartbeat's answer says it), or what does not read, with what is wrong
   * with it in a few words, `of` the settings where it is they that do not.
   * Left out, the runner never ends for either.
   */
  readonly reconfigured?:
    | ((said: {
        readonly settings: number | undefined;
        readonly elsewhere?: boolean | undefined;
      }) => Promise<
        | "same"
        | "changed"
        | "settings"
        | "left"
        | "elsewhere"
        | { readonly problem: string; readonly of?: "settings" | undefined }
      >)
    | undefined;
  /** The durations, for a test to shorten. */
  readonly timing?: Partial<{
    heartbeatMs: number;
    batchMs: number;
    groupWindowMs: number;
    coolDownMs: number;
    maxCoolDownMs: number;
    reconnectMs: number;
    holdMs: number;
    maxHoldMs: number;
    resetMarginMs: number;
    subagentsMs: number;
    reportMs: number;
    productEveryMs: number;
    installAgainMs: number;
    pictureMs: number;
    signInLookMs: number;
    jobsMs: number;
    loadFirstMs: number;
    loadEveryMs: number;
    sourcesEndMs: number;
    sourcesAnswerMs: number;
    consolesMs: number;
    pushMs: number;
    pushEndMs: number;
    underWayMs: number;
    lastCallsMs: number;
    endMs: number;
  }>;
  /** The bounds, for a test to lower. */
  readonly bounds?: Partial<{ outboxBytes: number }>;
}

/**
 * How a runner ended: stopped by whoever runs it, by itself for an update of the command it runs
 * from, or by itself for a `runner.json` that changed, which the next runner is started with.
 */
export type RunnerEnd = "stopped" | "updated" | "changed";

export interface Runner {
  /** Runs until it ends: resolves, with how, when the open session is ended and nothing is left to send. */
  run(): Promise<RunnerEnd>;
  /** Stops the runner: the session open is ended as exited. */
  stop(): void;
}

interface Outgoing {
  n: number;
  readonly kind: TranscriptKind;
  readonly at: string;
  text: string;
  data: Record<string, Fact>;
  readonly pictures: readonly Picture[];
  /** The ids its pictures were kept under, once they were handed in: a batch sent again hands none in twice. */
  files?: readonly string[];
  /**
   * How far the handing in of its pictures is, until it is done: the ids the console answered,
   * and how many of its pictures are settled, kept or let go. A batch put together again goes
   * on from there, and sends the console no picture it has.
   */
  handing?: { readonly ids: string[]; settled: number } | undefined;
  /** What it holds of the runner's memory while it waits: its text and its pictures. */
  held: number;
  /** How many events it stands for, where it says that the runner let some go unsent. */
  gone?: number;
}

/** What an ending is for, as the record says it of one that waits for sub-agents (ADR-0162). */
const ENDS_FOR = {
  update: "for an update of the command the runner runs from",
  change: "for the desk's runner.json, which changed",
  settings: "for the account's settings, which changed",
  choice: "for the model or the effort chosen",
  reset: "for the account's own reset",
  left: "for what another runner of the account had put by",
  elsewhere: "for another runner of the account, which has it now",
};

/** What an event takes of a batch as the console counts one: its JSON, and the ids of its pictures. */
const sentBytes = (event: Outgoing): number =>
  Buffer.byteLength(
    JSON.stringify({
      n: event.n,
      kind: event.kind,
      at: event.at,
      text: event.text,
      data: event.data,
    }),
  ) +
  event.pictures.length * FILE_ID_BYTES +
  16;

/**
 * A word that is somebody else's, on one line of the runner's own and no longer than a line
 * takes: whole characters, and none that hides or turns another round.
 */
const oneLine = (text: string, most = 160): string => {
  const flat = withoutForbiddenCodePoints(
    [...text]
      .map((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code < 0x20 || code === 0x7f ? " " : character;
      })
      .join(""),
    "line",
  ).trim();
  return flat.length > most ? `${firstOf(flat, most)}…` : flat;
};

/** A picture as a line of the runner names it: its name, its kind and its size. */
const pictured = (picture: Picture): string =>
  `${oneLine(picture.name, 80)} (${oneLine(picture.contentType, 40)}, ${sizeOf(picture.bytes.byteLength)})`;

/** What an event holds of memory: its text, its facts roughly, and the bytes of its pictures. */
const heldBytes = (event: Pick<Outgoing, "text" | "pictures">): number =>
  Buffer.byteLength(event.text) +
  1024 +
  event.pictures.reduce((sum, picture) => sum + picture.bytes.byteLength, 0);

/**
 * What the runner keeps for itself of a message it handed to the product, beside its signals and
 * what of the record of what the agent was told it carries (`told.ts`). It is written on the
 * session's record at once where the product was waiting for one, and when the product takes it
 * where a turn was under way.
 */
interface Carried {
  written: boolean;
  /** Writes its signals on the record, as never read where so, and only those asked for where some are. */
  readonly write: (unread?: boolean, only?: (signal: RestSignal) => boolean) => void;
  /** Marks pictures of it as not shown to the agent, before it is written: the product was not handed them after all. */
  readonly unshown?: (pictures: readonly Picture[]) => void;
  /** Whether it carried what an update asks of the account (ADR-0187): told once the product took it. */
  readonly asks?: boolean;
  /**
   * Whether it told the agent to keep its product current (ADR-0206): told once the product
   * took it, and the product is looked at once its turn is over.
   */
  readonly keeps?: boolean;
  /** The version of the product it asked the agent to tell whom it reports to of, where it cannot update it (ADR-0206): kept once the product took it. */
  readonly reported?: string;
  /** The version of the console it told the agent a newer command exists for (ADR-0204): told once the product took it. */
  readonly newer?: string;
  /** Whether it carried word that a usage limit stopped the agent (ADR-0150): the turn after the product took it is the try's own. */
  readonly returns?: boolean;
  /** The lead it told the agent of its sign-in's end at, and the end (ADR-0261): kept once the product took it. */
  readonly signs?: { readonly lead: number; readonly end: string };
  /** When the secret was set of which it said that it carries no day (ADR-0261): kept once the product took it. */
  readonly noDay?: string;
}

interface OpenSession {
  readonly id: string;
  readonly mark: string;
  readonly driver: DriverSession;
  readonly startedAt: number;
  /** Whether its first message, which says what a header is, is still to be sent. */
  first: boolean;
  /** Whether a turn is under way: something was sent and the product has not said it is done. */
  turn: boolean;
  /**
   * The tool calls of the agent's own under way, by the product's id for each: no sub-agent's,
   * and none once the agent says or thinks something, which it does only with its calls done.
   * What waits joins a turn only while one is (ADR-0214).
   */
  readonly calls: Set<string>;
  /** How many messages the product was handed in the session. */
  given: number;
  /**
   * Whether the product took a message of this session, or completed a turn of it. One that
   * has not is still starting, for all the runner knows: it took nothing it was handed.
   */
  took: boolean;
  /**
   * How many of the last messages the product took the agent has not answered since: none once it
   * said or did anything. A turn that ends on the usage limit left those unread (ADR-0150).
   */
  unread: number;
  /** Whether the agent was handed word that it is back, from a usage limit or after it was cut, and has not answered since. */
  returning: boolean;
  /** How the product's process ended, where its driver knows nothing more of why (ADR-0321): its last event follows. */
  exit?: { readonly code: number | null; readonly signal: string | null } | undefined;
  /** Whether the driver said that the agent cannot go on, and no turn was begun since: an end after it is explained. */
  cannot: boolean;
  /** How many sub-agents are at work in its background, as the driver said last (ADR-0162). */
  background: number;
  /**
   * Whether the product said it began a turn that did not end since. With no turn of the
   * runner's under way, it is one the product started itself, as it does to hand the agent the
   * report of a sub-agent that ended.
   */
  own: boolean;
  /** Until when the product is left to start such a turn: 0 in a session that had no sub-agent in the background. */
  reportBy: number;
  /**
   * Since when the runner holds an ending for what goes on with no turn of its own under way
   * (ADR-0162), and whether the record says that it waits and that it waited in vain.
   */
  heldSince?: number | undefined;
  heldSaid?: "waits" | "over" | undefined;
  /** The number of the last event of it. */
  n: number;
  /** What the product did and the console has not been sent yet, and what that holds of memory. */
  outbox: Outgoing[];
  waiting: number;
  /** Whether the console takes nothing more of it: over there, or its month away. */
  refused: boolean;
  /** The console took as many of its events as an hour takes: until when nothing is sent, and how long that was. */
  hold?: { readonly until: number; readonly pause: number } | undefined;
  /** Why the console did not take what waits, in its code: said where the session ends with it unsent. */
  unsent?: string | undefined;
  /** The handing in of a picture under way: given up where the session's end waited for its pictures as long as it does. */
  uploading?: AbortController | undefined;
  /** Whether the session's end waited for its pictures as long as it does: none is begun after. */
  cut?: boolean | undefined;
  running: { model: string | null; effort: string | null };
  /** The kinds of output the driver said it has no reading for, in this session (ADR-0182), each with the product's own name for it where that is a plain word. */
  readonly unknown: Map<string, string | undefined>;
  /** Whether its record says that the product's version may be why something went wrong. */
  versionSaid: boolean;
  /** Whether its product said that it runs: one that did started (ADR-0206). */
  ran: boolean;
  /** Whether its record says that the product's version changed since it last started. */
  changeSaid: boolean;
  /** Whether the agent was told in it to keep its product current, and the turn that carried the word is not over. */
  keeps: boolean;
  /** Whether the agent was told in it that its sign-in ends (ADR-0261), and the turn that carried the word is not over. */
  signs: boolean;
  /** When the secret the product signs in with was set, as the session began with it (ADR-0261). */
  readonly signedWith: string | undefined;
  /** The files written for it, to remove at its end. */
  readonly written: string[];
  /** Resolves when the product's output has been read to its end. */
  pumped: Promise<void>;
}

type Message =
  | { readonly t: "signal"; readonly signal: RestSignal }
  /** What the product's own session reported through the console, as the stream sent it: for the session's driver. */
  | { readonly t: "report"; readonly text: string }
  | {
      readonly t: "driver";
      readonly session: OpenSession;
      readonly event: DriverEvent;
      /** For an agent that cannot go on: how many of the last messages the product took the agent had not answered. */
      readonly unread?: number | undefined;
    }
  /** The agent answered again, after it was handed word that it is back. */
  | { readonly t: "answered"; readonly session: OpenSession }
  | { readonly t: "deliver" }
  /** The moment the runner gives the stream to bring what was sent before is over: behind all it brought until then. */
  | { readonly t: "streamed" }
  /** The driver said what it read in the reports that were held for its session: a message is made now. */
  | { readonly t: "heard"; readonly woken: boolean }
  | { readonly t: "flush" }
  /** A wake source raised something, or what it raised was not taken: how the agent stands to it is looked at again. */
  | { readonly t: "shown" }
  /** What the product answered of its sign-in's end, asked beside the loop (ADR-0261). */
  | {
      readonly t: "signed";
      readonly said: { readonly endsAt: string } | "unasked" | undefined;
    }
  | { readonly t: "heartbeat" }
  /** The runner's own install of a newer command ended (ADR-0220): well, or not and why. */
  | {
      readonly t: "installed";
      readonly version: string;
      readonly ended: { readonly ok: true } | { readonly ok: false; readonly why: string };
    }
  | { readonly t: "stop" };

/** The word a text the runner cut ends with: how long it was whole. */
const CUT_NOTE = /\n\[cut by the runner: (\d+) bytes in all\]$/;

/**
 * A text within `bytes` of UTF-8, cut between characters, with a word that says it was cut. A
 * text cut before and cut again still says how long it was whole.
 */
function boundedText(text: string, bytes: number): string {
  if (text.length * 3 <= bytes) {
    return text;
  }
  const encoded = Buffer.from(text, "utf8");
  if (encoded.byteLength <= bytes) {
    return text;
  }
  const before = CUT_NOTE.exec(text);
  const whole = before === null ? encoded.byteLength : Number(before[1]);
  const body = before === null ? encoded : Buffer.from(text.slice(0, before.index), "utf8");
  const note = `\n[cut by the runner: ${whole} bytes in all]`;
  let end = Math.min(body.byteLength, Math.max(0, bytes - Buffer.byteLength(note)));
  while (end > 0 && ((body[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return `${body.subarray(0, end).toString("utf8")}${note}`;
}

/** The facts of a block within the bounds the console takes them in, a text among them with its secrets taken out. */
function boundedFacts(
  data: Readonly<Record<string, Fact>> | undefined,
  redact: (text: string) => string,
): Record<string, Fact> {
  const facts: Record<string, Fact> = {};
  for (const [name, fact] of Object.entries(data ?? {}).slice(0, MAX_TRANSCRIPT_FACTS)) {
    if (name.length === 0 || name.length > MAX_TRANSCRIPT_FACT_NAME_LENGTH) {
      continue;
    }
    if (typeof fact === "string") {
      facts[name] = redact(fact).slice(0, MAX_TRANSCRIPT_FACT_LENGTH);
    } else if (typeof fact !== "number" || Number.isFinite(fact)) {
      facts[name] = fact;
    }
  }
  return facts;
}

/** A model or a level of effort as the console takes one, or nothing for a name it would refuse. */
const choiceOf = (value: string | null | undefined): string | null =>
  typeof value === "string" && value.length <= MAX_RUNNER_LINE_LENGTH && RUNNER_CHOICE.test(value)
    ? value
    : null;

/** Of what a product offers to choose from, what the console takes: the names it would refuse left out, the most it takes. */
const offeredOf = (values: readonly string[]): string[] =>
  values.filter((value) => choiceOf(value) !== null).slice(0, MAX_RUNNER_OFFERS);

/** A line a runner says of its product as the console takes one, or nothing where it is none. */
const lineOf = (value: string | null | undefined): string | null => {
  const line = firstOf((value ?? "").trim(), MAX_RUNNER_LINE_LENGTH).trim();
  return line.length === 0 || hasForbiddenCodePoint(line) ? null : line;
};

/**
 * The facts of the `status` a turn ends with: that it completed, and what it cost where the
 * product counted it (ADR-0233, ADR-0265), `read` over its requests, `cached` of that from the
 * product's cache, `written` by them, and `context` at the last of them.
 */
const turnFacts = (tokens: TurnTokens | undefined): Record<string, Fact> => {
  // A turn that completed read its conversation at least once: a count of nothing read is a
  // product that counted nothing, which is not known and is never written as zero (ADR-0391).
  const counted = tokens === undefined || tokens.read === 0 ? undefined : tokens;
  return {
    turn: "completed",
    ...(counted === undefined ? {} : { read: counted.read }),
    ...(counted?.cached === undefined ? {} : { cached: counted.cached }),
    ...(counted?.written === undefined ? {} : { written: counted.written }),
    ...(counted?.context === undefined ? {} : { context: counted.context }),
  };
};

/** What a wake source keeps, which says whether it changed since it was last written down. */
class Kept extends Map<string, string> {
  changed = false;

  override set(name: string, value: string): this {
    this.changed = true;
    return super.set(name, value);
  }

  override delete(name: string): boolean {
    const had = super.delete(name);
    this.changed ||= had;
    return had;
  }
}

export function createRunner(options: RunnerOptions): Runner {
  const { driver, config } = options;
  /**
   * Whether the product works on a machine the runner cannot reach (ADR-0381). The runner then
   * writes nothing for it on its own machine and runs nothing for it there, and tells the agent
   * nothing that only someone at the runner's machine could act on.
   */
  const away = driver.desk === "away";
  /** What is noted of work under this driver, for the words of a cut: whether it goes on where the runner does not reach. */
  const ranAway: { readonly away?: true } = away ? { away: true } : {};
  /** Whether the time of the runner's end is over: what goes on of it writes nothing and, once all is said, says nothing. */
  let givenUp = false;
  let silent = false;
  const log = (line: string): void => {
    if (!silent) {
      options.log(line);
    }
  };
  const timing = {
    heartbeatMs: HEARTBEAT_MS,
    batchMs: BATCH_MS,
    groupWindowMs: GROUP_WINDOW_MS,
    coolDownMs: COOL_DOWN_MS,
    maxCoolDownMs: MAX_COOL_DOWN_MS,
    reconnectMs: RECONNECT_MS,
    holdMs: HOLD_MS,
    maxHoldMs: MAX_HOLD_MS,
    resetMarginMs: RESET_MARGIN_MS,
    subagentsMs: SUBAGENTS_MS,
    reportMs: REPORT_MS,
    productEveryMs: PRODUCT_EVERY_MS,
    installAgainMs: INSTALL_AGAIN_MS,
    pictureMs: PICTURE_MS,
    signInLookMs: SIGN_IN_LOOK_MS,
    jobsMs: JOBS_MS,
    loadFirstMs: LOAD_FIRST_MS,
    loadEveryMs: LOAD_EVERY_MS,
    sourcesEndMs: SOURCES_END_MS,
    sourcesAnswerMs: SOURCES_ANSWER_MS,
    consolesMs: CONSOLES_EVERY_MS,
    pushMs: PUSH_MS,
    pushEndMs: PUSH_END_MS,
    underWayMs: UNDER_WAY_MS,
    lastCallsMs: LAST_CALLS_MS,
    endMs: END_AT_MOST_MS,
    ...options.timing,
  };
  /** The time the runner's end has: whatever it waits for stands under it. */
  const time = endTime(timing);
  const client = time.held(options.client);
  /** What the runner is at as it ends, for the line that says what it no longer waited for. */
  let step = "what was under way as it was told to stop";
  /** How long what an hour's bound refused is held back: the first time, and twice as long each time after. */
  const heldFor = (before: { readonly pause: number } | undefined): number =>
    before === undefined ? timing.holdMs : Math.min(before.pause * 2, timing.maxHoldMs);
  const bounds = {
    outboxBytes: MAX_OUTBOX_BYTES,
    ...options.bounds,
  };
  const moment = options.moment ?? ((iso: string): string => iso);

  // What keeps failing is said once, and again when what is said of it changes, so that an hour
  // without the console is a line and not thousands; that it is over is said once too.
  const saidOf = new Map<string, string>();
  const sayOnce = (about: string, line: string): void => {
    if (saidOf.get(about) !== line) {
      saidOf.set(about, line);
      log(line);
    }
  };
  const sayOver = (about: string, line?: string): void => {
    if (saidOf.delete(about) && line !== undefined) {
      log(line);
    }
  };

  // The queue: everything that changes what the runner holds, one at a time.
  const queue: Message[] = [];
  let wake: (() => void) | undefined;
  const push = (message: Message): void => {
    queue.push(message);
    wake?.();
  };
  const next = async (): Promise<Message> => {
    for (;;) {
      const message = queue.shift();
      if (message !== undefined) {
        return message;
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      wake = undefined;
    }
  };

  let stopped = false;
  const abort = new AbortController();
  /** The end of the wake sources: the runner's own, and before it where the account is another runner's (ADR-0392). */
  const sourcesOver = new AbortController();
  abort.signal.addEventListener("abort", () => sourcesOver.abort(), { once: true });
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, message: Message): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      push(message);
    }, ms);
    timers.add(timer);
  };

  // What the runner holds.
  /**
   * What the agent was told: where every signal the runner holds is, what is delivered, what is
   * named and what is said again, what was in the turn that was cut (ADR-0384). The one record of
   * it, which says what is asked and changes by what happened alone.
   */
  const told = createTold<Carried>({ holds: driver.can.holdsTaken === true, away });
  /** The number of the last signal the stream gave, and of the last one acted on: the second is behind the first while one waits in the queue. */
  let received = 0;
  let handled = 0;
  let conversation: string | undefined;
  /**
   * When the conversation the agent goes on with began (ADR-0166), 0 where nothing says, and
   * whether that moment is of a conversation no session has begun yet: the session that begins
   * it then leaves the moment as it stands.
   */
  let began = 0;
  let renewed = false;
  /**
   * Whether the conversation before was let go by someone's word or with the day, and the
   * product named none since: said to the driver with every session until it names one, and
   * kept, so that a runner started meanwhile does not go back to a conversation its settings
   * name (ADR-0382).
   */
  let fresh = false;
  /** The conversation at the product the account's settings name (ADR-0392), for as long as the runner runs. */
  const namedSession = cloudSessionOf(config.cloud?.session) ?? null;
  /** The model the conversation kept was begun with, where its driver said one (ADR-0382): kept with it, and let go with it. */
  let begunWith: string | null | undefined;
  /** The environment the conversation kept began in, and the one before it for as long as none was named since (ADR-0409). */
  let begunIn: string | undefined;
  /** Whether no turn is known to have begun in the conversation kept. */
  let unbegun = false;
  /**
   * The conversation let go of for another environment, in the state until one began there: the
   * account goes on in it where the settings name its own again before that.
   */
  let stayed: Pick<RunnerState, "conversation" | "begunWith" | "unbegun"> | undefined;
  /**
   * When the agent was last told how it writes at a team's chat (ADR-0248): its conversation
   * holds the word for as long as it began before that moment, as a wake source counts what
   * it brought (ADR-0166).
   */
  let chatSaid: number | undefined;
  /** When it was last told how it takes people outside its organization (ADR-0373), in the same way. */
  let outsideSaid: number | undefined;
  /** What each wake source keeps, by its name, and whether it changed since it was last written. */
  const keeps = new Map<string, Kept>();
  /**
   * How the agent stands and why, with when the runner said so (`at`): the console is told that
   * moment with the reason, since a reason is said again the same under a state that stays, a
   * turn that completed after another say, and nothing else tells the two apart.
   */
  let stands: {
    state: "running" | "stopped" | "refused" | "failed";
    reason: AgentStateReason;
    at: number;
  } = {
    state: "running",
    reason: "started",
    at: options.now(),
  };
  let said = "";
  let settings: { model: string | null; effort: string | null } = { model: null, effort: null };
  let probe: Probe = { version: undefined, models: [], efforts: [] };
  let productVersion: string | null = null;
  /** The kinds of output the driver had no reading for that a record says already (ADR-0182). */
  const unknownSaid = new Set<string>();
  let session: OpenSession | undefined;
  /**
   * A supervisor's interruption with no words of its own has the agent read what it was sent:
   * what is held is handed over with the next delivery, though nothing in it wakes (ADR-0214).
   */
  let carry = false;
  /** A supervisor's stop stands: nothing is delivered until a restart or a reset. */
  let held = false;
  /** The agent could not go on: how many tries ended so, and when what arrives by itself goes next. */
  let waits: { tries: number; until: number } | undefined;
  /**
   * A wake of the runner's own (ADR-0204, ADR-0206) whose session could not be begun, at the
   * console or in the desk: owed still, and tried again once the cool-down is over, as what a
   * signal brought is.
   */
  let wakeOwed = false;
  /**
   * The product's usage limit stopped the agent (ADR-0150): since when, until when where the
   * product said, and whether the agent was handed word of it since the product last refused,
   * and whether the product said that it took the message with that word: a turn that
   * completes before it did is none the try began. `tried` is the supervisor's signals that
   * were tried ahead of the reset and refused, by number: each is tried so once, and waits
   * with the rest from then on. It stands until the agent answers again.
   */
  let limited:
    | {
        since: number;
        until: number | undefined;
        handed: boolean;
        taken: boolean;
        readonly tried: Set<number>;
      }
    | undefined;
  /** That the agent is at work, while it is (ADR-0321): with which signals, and the work that was cut before, the record of what it was told says. */
  let atWork: WorkFacts | undefined;
  /** The number of the last signal there was when the console first answered this runner: the stream is waited for to bring the signals up to it (ADR-0321). */
  let sentMeanwhile: number | undefined;
  /**
   * How many waits for the stream are under way: a moment from when it is first asked, and from
   * when a console that was away first answers, the time in which it is asked again and a moment
   * more. Each ends as a message of the queue, so that all the stream brought until then is acted
   * on first, however late the runner comes to it: no look at the clock says that of a busy
   * machine.
   */
  let streamAwaited = 0;
  const awaitStream = (ms: number): void => {
    streamAwaited += 1;
    later(ms, { t: "streamed" });
  };
  /** What the agent was told of each window of its product's allowance: the mark it had reached, and when that window resets. */
  let usageTold = new Map<string, ToldOfUsage>();
  /** What the product last said of each window of its allowance, which the console is told with the heartbeat (ADR-0156). */
  const usageSeen: UsageSeen = new Map();
  /** Whether a window the agent's model draws on is near its limit: what begins turns of the runner's own accord waits then. */
  const allowanceNear = (): boolean =>
    usageSaid(usageSeen, options.now()).some(
      (window) =>
        usageNear(window) && usageDrawnOn(window, session?.running.model ?? settings.model),
    );
  /** What the state file last said of what the agent was told. */
  let keptSaved = "";
  /** The next session begins a new conversation, and says who reset it, and under which header why. */
  let resetBy: { by: string; own?: boolean; number?: number; kept?: boolean } | undefined;
  /** The account's own reset (ADR-0154), which waits for the turn under way to end: owed until then, so not delivered. */
  let ownReset: RestSignal | undefined;
  /** The open session is to end as soon as no turn is under way: what was chosen for it is taken when one starts. */
  let renew = false;
  let deliverAt: number | undefined;
  let flushing = false;
  /**
   * The sending of a transcript under way, where one is. The loop begins it and does not wait:
   * a console slow to take a picture or a batch holds neither the heartbeat nor what a
   * supervisor sends. A session's end waits for it (ADR-0252).
   */
  let sending: Promise<void> | undefined;
  /**
   * The pictures the console did not take as they are, by a digest of their bytes, with why in
   * a word: none of them is sent, or waited for, again while the runner runs (ADR-0252).
   */
  const notTaken = new Map<string, string>();
  /** The values of the account's store, by what the store said of them last. */
  let secretsStamp: string | undefined;
  let secretValues = new Map<string, string>();
  /** When each secret of the store was set, and the day it carries, by its name. */
  let secretDays = new Map<string, { readonly setAt: string; readonly expiresOn: string | null }>();
  let redact: Redactor = redactorOf([]);
  let tooOldSaid = false;
  /** The console refuses this runner as too old, as its last answer to a heartbeat said, and in what words. */
  let refused = false;
  let refusal = "";
  /**
   * The runner's own install of a newer command (ADR-0220): the version under way, and the last
   * one tried, when, and why it failed where it did. Kept while the runner runs: a runner
   * started again tries once more.
   */
  let installing: string | undefined;
  let installTried:
    | { readonly version: string; readonly at: number; readonly failed?: string | undefined }
    | undefined;
  /** The version of the console the agent was told a newer command exists for (ADR-0182). */
  let toldNewer: string | undefined;
  /**
   * The product as the runner keeps it current (ADR-0206): the version it last started as,
   * whichever runner saw it, when the agent was last told to keep it current, and the version
   * of the command the runner that told it ran as.
   */
  let startedAs: string | undefined;
  let productSaid: number | undefined;
  let productUnder: string | undefined;
  /**
   * The version of the product the agent was last asked of to tell whom it reports to where it
   * cannot update it: asked once a version, since its supervisors hear it once (ADR-0206).
   */
  let productReported: string | undefined;
  /**
   * The product's sign-in (ADR-0261): its end as the runner last read it, what is kept of it
   * between the runner's restarts, and when it was last looked at.
   */
  let signIn: SignInEnd | undefined;
  let signInKept: SignInKept = {};
  let signInLooked: number | undefined;
  /** The question of it that is out, and whether what it was asked with may have changed since. */
  let signInAsked: { readonly letGo: AbortController; anew: boolean } | undefined;
  /** The version the state is kept as (ADR-0187): up to it the agent was told what an update asks of an account. */
  let ranAs: string | undefined;
  /**
   * What the agent is owed of an update (ADR-0187), until the product took a message that
   * said it: the words, the version the runner before this one kept, and how many items of
   * the changelog they hold; the file that holds them where the words name one, and whether
   * the changelog could not be read (ADR-0221).
   */
  let updateAsks:
    | {
        readonly words: string;
        readonly from: string | undefined;
        readonly count: number;
        readonly file?: string | undefined;
        readonly unread?: true | undefined;
      }
    | undefined;
  /** The console took as many wakes of this runner's as an hour takes: until when none is raised, and how long that was. */
  let wakesHeld: { readonly until: number; readonly pause: number } | undefined;
  /**
   * The package the runner runs from, where it is another version than the runner's: the one
   * last seen, and the one seen twice running, which the runner ends for.
   */
  let seenVersion: string | undefined;
  let seenAt = 0;
  let updatedTo: string | undefined;
  /**
   * The desk's `runner.json`, where it is another than the one the runner was started with:
   * how it was last seen, a file that reads or what is wrong with one that does not, and since
   * when it is seen so; whether the runner ends for it; and what is wrong with it that the
   * agent was told of.
   */
  let sighted:
    | { readonly what: "changed" | { readonly problem: string }; readonly at: number }
    | undefined;
  let reconfigure = false;
  let toldOf: string | undefined;
  /** Which of the two it ends for: the desk's file, or the account's settings alone (ADR-0385). */
  let changedIs: "change" | "settings" | "left" | "elsewhere" = "change";
  /**
   * Whether the console said that the account is another runner's (ADR-0392). It is not taken
   * back: whoever started the runner asks for what that one left before the next begins.
   */
  let anothers = false;
  /** How many times the console said the account's settings were said anew, as its last answer had it. */
  let settingsSaid: number | undefined;
  /**
   * When the runner last looked at the clock, and the time it did not run in that its agent is
   * still to be told of: said with the next message the agent is handed.
   */
  let lookedAt = options.now();
  let slept: Slept | undefined;
  // The machine's load as it was last measured (ADR-0293), the account's processes that last
  // with it, those the agent was told of, and when a look is next due.
  let load: RunnerLoad | undefined;
  let lasting: readonly LastingSeen[] = [];
  let lastingTold: readonly string[] = [];
  let loadDue: number | undefined;
  let measuring = false;
  /** How each wake source stands, by its name: what the heartbeat says of them. */
  const sources = new Map<
    string,
    {
      state: "connected" | "waiting" | "failing";
      since: number;
      why: string | undefined;
      reason: WakeSourceReason | undefined;
      places: readonly WakePlace[] | undefined;
    }
  >();
  /** How each wake source's gathering stands (ADR-0216), by its name, as the source last said. */
  const gatherings = new Map<
    string,
    { reads: boolean; waiting: number; refused: number; at: number | undefined }
  >();
  /** What outsiders wrote to the account at each wake source's messenger in a day (ADR-0354), by its name, as the source last counted. */
  const outsides = new Map<
    string,
    {
      day: number;
      messages: number;
      wakes: number;
      left: number;
      waiting: number;
      most: readonly { readonly writer: string; readonly messages: number }[];
    }
  >();
  /**
   * The wake sources that show how the agent stands (ADR-0170), by name: the host each runs
   * with, and what it was last said and when.
   */
  const shows = new Map<
    string,
    { readonly source: WakeSource; readonly host: WakeHost; said: string; at: number }
  >();
  /**
   * What the settings say of how the agent stands is shown: `false` for not at all, and the
   * sources' own way where it says nothing, a desk of before and a config put together by hand
   * among them.
   */
  const shownAs: NonNullable<RunnerConfig["status"]> = config.status ?? {};
  /**
   * What each wake source raised that the stream has not brought back yet: when it was raised,
   * and its number once the console took it. A message that reached the runner is on its way
   * to the agent from then on, which its source shows.
   */
  const raising = new Map<string, Set<{ readonly at: number; number: number | undefined }>>();
  /** What the runner alone holds beside what it is to hand over: the account's own reset, which waits for its turn to end. */
  const beside = (): number[] => (ownReset === undefined ? [] : [ownReset.number]);
  /** What the product's own session reported while no session was open here to read it, the oldest first. */
  let reportsLeft: string[] = [];
  /** Whether the session that began is reading them: no message is made until what it says of them is here. */
  let hearing = false;

  /**
   * Writes the state down, one write at a time: whoever asks waits for a write that began after
   * it asked, so that what stands in the file is never older than what was asked for last.
   */
  let saving: Promise<void> = Promise.resolve();
  let toSave: Promise<void> | undefined;
  const persist = (): Promise<void> => {
    if (toSave === undefined) {
      saving = saving.then(() => {
        toSave = undefined;
        return save();
      });
      toSave = saving;
    }
    return toSave;
  };
  const save = async (): Promise<void> => {
    const kept = told.kept(beside());
    const standings = told.told(beside());
    const cut = told.cut();
    const { ranges: unsure, more: unsureMore } = told.unsure();
    const turns = told.turns();
    keptSaved = told.stamp(beside());
    try {
      await options.state.save({
        delivered: told.delivered(),
        conversation,
        driver: driver.name,
        ...(limited === undefined
          ? {}
          : { limited: { since: limited.since, until: limited.until } }),
        ...(kept.length === 0 ? {} : { kept }),
        ...(Object.keys(standings).length === 0 ? {} : { told: standings }),
        ...(began === 0 ? {} : { began }),
        ...(chatSaid === undefined ? {} : { chat: chatSaid }),
        ...(outsideSaid === undefined ? {} : { outside: outsideSaid }),
        ...(unknownSaid.size === 0 ? {} : { unknown: [...unknownSaid] }),
        ...(toldNewer === undefined ? {} : { newer: toldNewer }),
        ...(ranAs === undefined ? {} : { version: ranAs }),
        ...(startedAs === undefined && productSaid === undefined
          ? {}
          : {
              product: {
                ...(startedAs === undefined ? {} : { started: startedAs }),
                ...(productSaid === undefined ? {} : { said: productSaid }),
                ...(productUnder === undefined ? {} : { under: productUnder }),
                ...(productReported === undefined ? {} : { reported: productReported }),
              },
            }),
        ...(signInKept.end === undefined && signInKept.day === undefined
          ? {}
          : { signIn: signInKept }),
        ...(lastingTold.length === 0 ? {} : { lasting: lastingTold }),
        ...(atWork === undefined ? {} : { atWork: { ...atWork, ...ranAway, ...told.atWork() } }),
        ...(cut === undefined ? {} : { cut: { ...cut, ...told.cutSignals() } }),
        ...(unsure.length === 0 ? {} : { unsure }),
        ...(unsureMore === 0 ? {} : { unsureMore }),
        ...(turns.length === 0 ? {} : { turns }),
        ...(fresh ? { fresh: true as const } : {}),
        ...(begunWith === undefined ? {} : { begunWith }),
        ...(away ? { named: namedSession } : {}),
        ...(begunIn === undefined ? {} : { begunIn }),
        ...(unbegun ? { unbegun: true as const } : {}),
        ...stayed,
      });
      sayOver("state", "the runner's state is written again");
    } catch {
      sayOnce(
        "state",
        "the runner's state could not be written; it goes on from the console's record",
      );
    }
  };

  /**
   * When a conversation that begins now is taken to have begun (ADR-0166): now, or, where wakes
   * of a wake source wait to be handed over, a little before the oldest of them was raised.
   * They are handed over in the new conversation, which holds them from then on: counted as
   * from before it, their messages would be carried once more with the next wake. `handed` is
   * what the conversation holds beside what waits: what goes in the message that begins it, or
   * what a session was handed in it already, where the moment is set once it is under way.
   */
  const beginsAt = (handed: readonly RestSignal[] = []): number => {
    let at = options.now();
    for (const signal of [...told.waiting(), ...handed]) {
      const raised = signal.source === "messenger" ? Date.parse(signal.at) : Number.NaN;
      if (Number.isFinite(raised)) {
        at = Math.min(at, raised - RAISED_AFTER_MS);
      }
    }
    return at;
  };

  /**
   * The product started, and says what it runs as. The version it started as is noted
   * (ADR-0206), for a runner started after too: it is what a product that does not start is
   * held against. Whether there is something new to keep.
   */
  const startsAs = (
    target: OpenSession,
    event: Extract<DriverEvent, { type: "running" }>,
  ): boolean => {
    productVersion = event.version ?? productVersion;
    target.ran = true;
    const runs = lineOf(productVersion ?? probe.version ?? null);
    if (runs === null || runs === startedAs) {
      return false;
    }
    startedAs = runs;
    return true;
  };

  /**
   * The driver named the conversation its session runs in. Where it began one in place of the
   * one it was asked to go on with (`anew`), the agent's conversation began with the session
   * (ADR-0166): it holds what the session was handed, and nothing from before. So does one that
   * is not the conversation kept, whatever its driver says of it, where what the agent was told
   * is remembered from one session to the next (ADR-0384).
   */
  const converses = (
    target: OpenSession,
    event: Extract<DriverEvent, { type: "conversation" }>,
  ): void => {
    const anew =
      event.anew === true ||
      (told.remembers && conversation !== undefined && conversation !== event.id);
    if (fresh && isElsewhere()) {
      // Whoever named the other environment reads here that this is where the agent is now: said
      // as one began there, and not of one that is refused.
      record(
        target,
        "status",
        "The account's settings name another environment than the one the conversation before began in: a new conversation begins there.",
        { line: "conversation_anew", by: "environment" },
      );
    }
    if (conversation !== event.id || begunIn === undefined) {
      begunIn = driver.environment;
    }
    conversation = event.id;
    stayed = undefined;
    unbegun = event.unbegun === true;
    begunWith = event.model;
    if (event.model !== undefined) {
      // A product that keeps a conversation's model for its life runs that one (ADR-0382),
      // `null` for none said, whatever was chosen since.
      target.running = { ...target.running, model: event.model };
    }
    fresh = false;
    if (anew) {
      began = beginsAt(told.atHand());
      told.another();
    }
  };

  /**
   * The product put the conversation in fewer words (ADR-0166): what the agent was handed
   * before is a summary at best, so what a wake source brought before counts no more, and what
   * the product took is not named as standing there. What it was handed and has not taken yet
   * it reads after, whole: the conversation is taken to hold that.
   */
  const summarized = (): void => {
    began = beginsAt(told.handed().flatMap((message) => message.signals));
    told.summarized();
  };

  /**
   * When the agent's conversation began, as a wake source is told it (ADR-0166): never after
   * now. A moment ahead of the clock, kept by a runner whose machine's clock ran ahead or set
   * back since, is none a message was written before: counted from, every wake of a place
   * would carry again what the last one carried, for as long as the clock is behind it. It is
   * taken as now, and kept so.
   */
  const beganBy = (): number => {
    const now = options.now();
    if (began > now) {
      began = now;
      void persist();
    }
    return began;
  };

  /**
   * Lets go of the conversation kept: the next session begins a new one, which holds nothing
   * the agent was handed before this moment (ADR-0166), but for what waits to be handed over.
   */
  const letGo = (): void => {
    conversation = undefined;
    begunWith = undefined;
    unbegun = false;
    stayed = undefined;
    began = beginsAt();
    renewed = true;
    fresh = true;
    told.another();
  };

  /** Whether the settings name another environment of the product's cloud than the last conversation began in (ADR-0409). */
  const isElsewhere = (): boolean =>
    begunIn !== undefined && driver.environment !== undefined && begunIn !== driver.environment;

  /**
   * A reset asks for a new conversation: the one there is is let go, unless its driver begins
   * none from here (ADR-0383). The conversation then goes on, and whether it does is what the
   * agent and the record are told, never that it is new.
   */
  const keptAtReset = (): boolean => {
    if (driver.can.anew === false) {
      return true;
    }
    letGo();
    return false;
  };

  /** Writes what the wake sources keep where it changed since it was last written. */
  const keepKept = async (): Promise<void> => {
    const store = options.wakes?.kept;
    if (store === undefined) {
      return;
    }
    for (const [name, kept] of keeps) {
      if (!kept.changed) {
        continue;
      }
      kept.changed = false;
      try {
        await store.save(name, [...kept]);
      } catch {
        // Kept in memory still, and written with the next change.
        sayOnce(
          `kept ${name}`,
          `what the wake source ${name} keeps could not be written; it is kept while the runner runs`,
        );
      }
    }
  };

  const setState = (state: typeof stands.state, reason: AgentStateReason): void => {
    stands = { state, reason, at: options.now() };
    push({ t: "heartbeat" });
  };

  /** Asks for a delivery after the window that groups what arrives together, or at a moment. */
  const scheduleDeliver = (at: number = options.now() + timing.groupWindowMs): void => {
    if (deliverAt !== undefined && deliverAt <= at) {
      return;
    }
    deliverAt = at;
    later(Math.max(0, at - options.now()), { t: "deliver" });
  };

  const record = (
    target: OpenSession,
    kind: TranscriptKind,
    text: string,
    data?: Readonly<Record<string, Fact>>,
    pictures: readonly Picture[] = [],
  ): void => {
    target.n += 1;
    const event = {
      n: target.n,
      kind,
      at: new Date(options.now()).toISOString(),
      text: boundedText(redact(text), MAX_TRANSCRIPT_TEXT_BYTES),
      data: boundedFacts(data, redact),
      pictures: pictures.slice(0, MAX_TRANSCRIPT_ATTACHMENTS),
    };
    const held = heldBytes(event);
    target.outbox.push({ ...event, held });
    target.waiting += held;
    // A batch on its way names the events at the head: they are let go, where they must be,
    // before the next one is put together.
    if (!flushing) {
      trim(target);
    }
  };

  /** Writes a line of the runner's own on the record, by its name and with what it carries (ADR-0012). */
  const recordLine = (
    target: OpenSession,
    line: RunnerLine,
    text: string,
    data: Readonly<Record<string, Fact>> = {},
  ): void => record(target, "status", text, { line, ...data });

  /**
   * Lets go of the oldest of what waits to be sent once more waits than the runner keeps, and
   * says so on the record: one event stands in the place of the first let go, with how many
   * went, and those after it are numbered on from it, so that the console is sent no gap.
   */
  const trim = (target: OpenSession): void => {
    if (target.outbox.length <= MAX_OUTBOX && target.waiting <= bounds.outboxBytes) {
      return;
    }
    let first: Outgoing | undefined;
    let gone = 0;
    // Down to nine tenths of each bound, so that the next event does not find it full again.
    while (
      target.outbox.length > 1 &&
      (target.outbox.length > MAX_OUTBOX * 0.9 || target.waiting > bounds.outboxBytes * 0.9)
    ) {
      const event = target.outbox.shift();
      if (event === undefined) {
        break;
      }
      first ??= event;
      target.waiting -= event.held;
      gone += event.gone ?? 1;
    }
    if (first === undefined) {
      return;
    }
    const said = {
      text: `The runner let go of ${gone} ${gone === 1 ? "event" : "events"} of this session unsent: more waited for the console than the runner keeps.`,
      pictures: [],
    };
    const held = heldBytes(said);
    target.outbox.unshift({
      n: first.n,
      kind: "status",
      at: first.at,
      ...said,
      data: { line: "unsent" satisfies RunnerLine, let_go: gone },
      held,
      gone,
    });
    target.waiting += held;
    target.outbox.forEach((event, index) => {
      event.n = first.n + index;
    });
    target.n = first.n + target.outbox.length - 1;
    sayOnce(
      `outbox ${target.id}`,
      `events of session ${target.id} are let go unsent: more waits for the console than the runner keeps`,
    );
  };

  /**
   * Reads the values of the account's store where the store changed, for what a session is
   * handed and for what is taken out of events, and the day each secret carries, for the
   * product's sign-in (ADR-0261). Answers whether the store changed.
   */
  const readSecrets = async (): Promise<boolean> => {
    try {
      const listed = await client.secrets(abort.signal);
      const stamp = JSON.stringify(
        listed.items.map((item) => [item.name, item.setAt, item.expiresOn ?? null]),
      );
      if (stamp === secretsStamp) {
        return false;
      }
      const values = new Map<string, string>();
      for (const item of listed.items) {
        values.set(item.name, (await client.secret(item.name, abort.signal)).value);
      }
      secretValues = values;
      secretDays = new Map(
        listed.items.map((item) => [
          item.name,
          { setAt: item.setAt, expiresOn: item.expiresOn ?? null },
        ]),
      );
      secretsStamp = stamp;
      redact = redactorOf(values.values());
      return true;
    } catch (error) {
      if (!stopped) {
        log(`the account's secrets could not be read (${codeOf(error)})`);
      }
      return false;
    }
  };

  /** The secret the product is handed as its sign-in, where the settings map the product's variable to one. */
  const signInSecret = (): string | undefined => {
    const variable = driver.signIn?.variable;
    return variable !== undefined && Object.hasOwn(config.secrets.env, variable)
      ? config.secrets.env[variable]
      : undefined;
  };

  /** When the secret the product signs in with was set, as the store says now. */
  const signedNow = (): string | undefined => {
    const name = signInSecret();
    return name === undefined ? undefined : secretDays.get(name)?.setAt;
  };

  /**
   * Looks at the product's sign-in (ADR-0261): the day of the secret the product is handed as
   * its sign-in, where the settings map one, and else what the product says of itself, asked
   * beside the loop. A product that renews its sign-in by itself is not asked, and an end that
   * does not read is not known: nothing is said of it.
   */
  const lookAtSignIn = async (): Promise<void> => {
    signInLooked = options.now();
    const watched = driver.signIn;
    if (watched === undefined || watched.renews === true) {
      signIn = undefined;
      return;
    }
    const name = signInSecret();
    if (name === undefined && watched.ends !== undefined) {
      askSignIn(watched.ends);
      return;
    }
    const day = name === undefined ? null : (secretDays.get(name)?.expiresOn ?? null);
    const endsAt = day === null ? undefined : endOfDay(day);
    await takeSignIn(
      name === undefined || endsAt === undefined
        ? undefined
        : { endsAt, by: "secret", secret: name },
    );
  };

  /**
   * Asks the product of its sign-in's end, with what a session is handed of the store. Beside
   * the loop, which takes the answer when it comes (`signed`): at the console the question may
   * wait for its place for as long as another account's turn lasts, and no heartbeat, signal or
   * stop waits with it.
   */
  const askSignIn = (ends: NonNullable<NonNullable<Driver["signIn"]>["ends"]>): void => {
    if (signInAsked !== undefined) {
      signInAsked.anew = true;
      return;
    }
    const env: Record<string, string> = {};
    // A product that works elsewhere is handed no secret (ADR-0381), when it is asked too.
    for (const [variable, secret] of away ? [] : Object.entries(config.secrets.env)) {
      const value = secretValues.get(secret);
      if (value !== undefined) {
        env[variable] = value;
      }
    }
    const letGo = new AbortController();
    signInAsked = { letGo, anew: false };
    void ends(env, letGo.signal)
      .catch(() => undefined)
      .then((said) => push({ t: "signed", said }));
  };

  /** Takes what the product answered: asked again where that is of before, and at the next heartbeat where it never was. */
  const onSigned = async (
    said: { readonly endsAt: string } | "unasked" | undefined,
  ): Promise<void> => {
    const anew = signInAsked?.anew === true;
    signInAsked = undefined;
    if (anew) {
      await lookAtSignIn();
      return;
    }
    if (said === "unasked") {
      signInLooked = undefined;
      return;
    }
    const before = signIn?.endsAt;
    const at = said === undefined ? Number.NaN : Date.parse(said.endsAt);
    // A product that knows no end may say one from before any sign-in was.
    await takeSignIn(at > 0 ? { endsAt: new Date(at).toISOString(), by: "product" } : undefined);
    if (signIn?.endsAt !== before) {
      // Said at once, and an agent at rest woken where a word of it is owed.
      push({ t: "heartbeat" });
    }
  };

  const takeSignIn = async (read: SignInEnd | undefined): Promise<void> => {
    signIn = read;
    if (read === undefined) {
      return;
    }
    const before = signInKept.end;
    const period = periodOf(signInKept, read, options.now());
    if (before === undefined || !sameEnd(before, period.end)) {
      log(
        `the product's sign-in ends ${read.endsAt}, ${read.secret === undefined ? "as the product says" : `by the day the secret ${read.secret} carries`}`,
      );
    }
    if (period.end !== signInKept.end || period.said !== signInKept.said) {
      signInKept = { ...signInKept, end: period.end, said: period.said };
      await persist();
    }
  };

  /**
   * The lead a word of the sign-in's end is owed for (ADR-0261), where one is. None to an agent
   * whose product works elsewhere (ADR-0381): the sign-in is of the command on the runner's
   * machine, which that agent cannot renew, and the heartbeat says its end to people.
   */
  const signInOwed = (): number | undefined =>
    signIn === undefined || away ? undefined : wordOwed(signInKept, signIn, options.now());

  /**
   * The secret the product signs in with, where it carries no day and the agent was not told so
   * of this value (ADR-0261): said with a message, once, and nobody is woken for it.
   */
  const noDayOwed = (): { readonly name: string; readonly setAt: string } | undefined => {
    const watched = driver.signIn;
    const name =
      watched === undefined || watched.renews === true || away ? undefined : signInSecret();
    const kept = name === undefined ? undefined : secretDays.get(name);
    return name === undefined ||
      kept === undefined ||
      kept.expiresOn !== null ||
      kept.setAt === signInKept.day
      ? undefined
      : { name, setAt: kept.setAt };
  };

  /** The sign-in's end as the console is told it (ADR-0261): nothing where none is known. */
  const signInSaid = (): { endsAt: string; by: SignInEnd["by"] } | null =>
    signIn === undefined ? null : { endsAt: signIn.endsAt, by: signIn.by };

  const codeOf = (error: unknown): string =>
    error instanceof ApiError ? error.code : error instanceof Error ? error.name : "error";

  const digestOf = (picture: Picture): string =>
    createHash("sha256").update(picture.bytes).digest("base64url");

  /** Keeps that the console did not take a picture as it is, and why, within what the runner remembers. */
  const remember = (picture: Picture, why: string): void => {
    notTaken.set(digestOf(picture), why);
    const [oldest] = notTaken.keys();
    if (notTaken.size > MAX_PICTURES_NOT_TAKEN && oldest !== undefined) {
      notTaken.delete(oldest);
    }
  };

  /**
   * Whether the console answers at all: asked where a picture did not reach it, to tell a
   * console that is away, for which everything waits, from one that takes all but the picture.
   */
  const answers = async (target: OpenSession): Promise<boolean> => {
    try {
      await client.agentSession("me", target.id, abort.signal);
      return true;
    } catch (error) {
      return error instanceof ApiError && error.status !== 0;
    }
  };

  /**
   * Hands one picture of a transcript in (ADR-0252): the id the console keeps it under, or
   * nothing where it is let go, with a line that says why in the console's own words where it
   * gave any. It waits as long as the runner waits for a picture and no longer. A picture the
   * console did not take as it is, is not sent again. One that did not reach a console which
   * is away is thrown back, and goes with the next batch. One request too many in a short time
   * (`request.limited`) says nothing of the picture: it is handed in when the console said, and
   * that wait is no part of the time a picture has.
   */
  const handIn = async (target: OpenSession, picture: Picture): Promise<string | undefined> => {
    const about = `a picture of session ${target.id}`;
    const lost = (why: string): undefined => {
      log(`${about} was not kept, ${pictured(picture)}: ${why}`);
      return undefined;
    };
    const before = notTaken.size === 0 ? undefined : notTaken.get(digestOf(picture));
    if (before !== undefined) {
      log(
        `${about} was not sent, ${pictured(picture)}: the console did not take the same picture before (${before})`,
      );
      return undefined;
    }
    const ended = "the session ended before the console took it";
    const within = `within ${timing.pictureMs / 1000} seconds`;
    let heldBack = 0;
    for (let tries = 1; ; tries += 1) {
      if (target.cut === true) {
        return lost(ended);
      }
      const given = new AbortController();
      target.uploading = given;
      // The console said when to ask it again: the picture's own time begins then.
      const named = options.askAgainAt?.();
      if (named !== undefined && named > options.now()) {
        await pause(named - options.now(), given.signal);
      }
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        given.abort();
      }, timing.pictureMs);
      try {
        return (await client.uploadTranscriptFile(target.id, picture, given.signal)).id;
      } catch (error) {
        const limited = error instanceof ApiError && error.code === "request.limited";
        if (
          (limited || (late && options.askAgainAt?.() !== named)) &&
          heldBack < PICTURE_HELD_BACK_AT_MOST
        ) {
          // Refused as one too many, or the time went by in a wait the console asked for
          // meanwhile: no word on the picture, which goes again and has its whole time.
          clearTimeout(timer);
          heldBack += 1;
          tries -= 1;
          if (limited && error.retryAfter !== undefined && options.askAgainAt === undefined) {
            await pause(error.retryAfter * 1000, given.signal);
          }
          continue;
        }
        if (late) {
          remember(picture, within);
          return lost(`the console did not take it ${within}`);
        }
        if (given.signal.aborted) {
          return lost(ended);
        }
        if (!(error instanceof ApiError)) {
          return lost(codeOf(error));
        }
        if (error.status === 0) {
          // Nothing answered. A console that is away takes the picture when it is back, as
          // it does the events; one that answers everything else is sent it a few times.
          if (!(await answers(target))) {
            throw error;
          }
          if (tries < PICTURE_TRIES) {
            continue;
          }
          remember(picture, error.code);
          return lost(
            `it did not reach the console in ${PICTURE_TRIES} tries, while the console answered everything else (${error.code})`,
          );
        }
        if (error.code === "invalid_response") {
          // What stands before the console answered, a proxy say: its status is all it said.
          // Too large for it, the picture is too large the next time too.
          if (error.status === 413) {
            remember(picture, `HTTP ${error.status}`);
          }
          return lost(
            `what answered was not the console's own answer (${error.code}, HTTP ${error.status})`,
          );
        }
        // The console's own refusal. What it says of the request, or of the picture's bytes
        // that it cannot read to their end (ADR-0281), is so of the picture whenever it is
        // sent; what it says of the session or of the minute is not.
        if (
          (error.code.startsWith("request.") && !limited) ||
          error.code === "file.unreadable_picture"
        ) {
          remember(picture, error.code);
        }
        return lost(
          `the console refused it (${error.code}, HTTP ${error.status}: ${oneLine(error.message)})`,
        );
      } finally {
        clearTimeout(timer);
        target.uploading = undefined;
      }
    }
  };

  /**
   * Sends what the product did, a batch at a time, the pictures first. What the console has
   * already is left there. Nothing is sent while the console holds the session to its hour
   * (ADR-0132), but at the session's end, which is `last`.
   */
  const flush = async (target: OpenSession, last = false): Promise<void> => {
    if (flushing) {
      return;
    }
    if (!last && target.hold !== undefined && options.now() < target.hold.until) {
      return;
    }
    flushing = true;
    const about = `transcript ${target.id}`;
    try {
      // The most events a batch carries: fewer once the console refused one as too large.
      let most = MAX_TRANSCRIPT_BATCH;
      while (target.outbox.length > 0 && !target.refused) {
        trim(target);
        const batch: Outgoing[] = [];
        let bytes = 0;
        for (const event of target.outbox) {
          // Sized as it is sent: what a text grows by when it is spelled as JSON is counted.
          const size = sentBytes(event);
          if (batch.length >= most || (batch.length > 0 && bytes + size > BATCH_ROOM_BYTES)) {
            break;
          }
          // What came before a picture does not wait for the picture: an event with pictures
          // still to hand in begins a batch.
          if (batch.length > 0 && event.files === undefined && event.pictures.length > 0) {
            break;
          }
          batch.push(event);
          bytes += size;
        }
        const events: RestTranscriptEventInput[] = [];
        for (const event of batch) {
          if (event.files === undefined) {
            event.handing ??= { ids: [], settled: 0 };
            const handing = event.handing;
            for (
              let picture = event.pictures[handing.settled];
              picture !== undefined;
              picture = event.pictures[handing.settled]
            ) {
              const id = await handIn(target, picture);
              if (id !== undefined) {
                handing.ids.push(id);
              }
              handing.settled += 1;
            }
            event.files = handing.ids;
            event.handing = undefined;
          }
          const files = event.files;
          events.push({
            n: event.n,
            kind: event.kind,
            at: event.at,
            text: event.text,
            data: event.data,
            ...(files.length === 0 ? {} : { files: [...files] }),
          });
        }
        try {
          await client.sendTranscript(target.id, { events });
          for (const event of target.outbox.splice(0, batch.length)) {
            target.waiting -= event.held;
          }
          target.hold = undefined;
          target.unsent = undefined;
          sayOver(about, `the transcript of session ${target.id} is sent again`);
          sayOver(`outbox ${target.id}`);
        } catch (error) {
          const code = codeOf(error);
          if (code === "transcript.gap") {
            // The console is behind what was sent: it says where it stands, and the rest goes on from there.
            const last = (await client.agentSession("me", target.id, abort.signal)).events;
            target.outbox = target.outbox.filter((event) => event.n > last);
            target.outbox.forEach((event, index) => {
              event.n = last + 1 + index;
            });
            target.n = last + target.outbox.length;
            target.waiting = target.outbox.reduce((sum, event) => sum + event.held, 0);
            continue;
          }
          if (code === "request.too_large") {
            // More than the console takes in one request, whatever the runner counted: sent
            // again in halves, and never the same batch twice. One event alone that is still
            // too large is cut, with a word that says so, then sent without its facts, then
            // let go: nothing waits behind it for ever.
            const [only] = batch;
            if (batch.length > 1 || only === undefined) {
              most = Math.max(1, Math.floor(batch.length / 2));
              continue;
            }
            const before = only.held;
            const size = Buffer.byteLength(only.text);
            if (size > LEAST_CUT_BYTES) {
              only.text = boundedText(only.text, Math.floor(size / 2));
            } else if (Object.keys(only.data).length > 0) {
              only.data = {};
            } else {
              target.outbox.shift();
              target.outbox.forEach((event) => {
                event.n -= 1;
              });
              target.n -= 1;
              target.waiting -= before;
              log(
                `an event of session ${target.id} was let go: the console refused it alone as too large`,
              );
              continue;
            }
            only.held = heldBytes(only);
            target.waiting += only.held - before;
            continue;
          }
          if (code === "transcript.too_many") {
            // As many events as the console takes of a session within an hour: what waits is
            // kept, within what the runner keeps, and sent again after a while, longer each
            // time, so that the console is not asked every second for what it will refuse.
            const pause = heldFor(target.hold);
            target.hold = { until: options.now() + pause, pause };
            target.unsent = code;
            // Nothing is kept past the session's end: what is let go then is said there.
            if (!last) {
              sayOnce(
                about,
                `the console takes no more events of session ${target.id} within the hour (${code}); they are kept and sent again later`,
              );
            }
            return;
          }
          if (
            code === "transcript.session_over" ||
            code === "transcript.session_not_found" ||
            code === "transcript.away"
          ) {
            log(`the console takes nothing more of session ${target.id} (${code})`);
            target.refused = true;
            target.outbox = [];
            target.waiting = 0;
            return;
          }
          throw error;
        }
      }
    } catch (error) {
      // Kept, and sent with the next batch. Said once for as long as it lasts, and when it is
      // over; at the session's end there is no next batch, and what is let go is said there.
      target.unsent = codeOf(error);
      if (!stopped && !last) {
        sayOnce(
          about,
          `the transcript of session ${target.id} waits to be sent (${codeOf(error)})`,
        );
      }
    } finally {
      flushing = false;
    }
  };

  /** Whether something goes on in a session with no turn of the runner's under way: sub-agents in the background, or a turn the product started or is about to. */
  const goesOn = (target: OpenSession): boolean =>
    target.background > 0 || target.own || options.now() < target.reportBy;

  /**
   * Whether the agent is at work in a session (ADR-0321): a turn is under way, or something goes
   * on with none. Not where a usage limit stopped it: the product takes no request, a sub-agent's
   * neither, and the limit has a way back of its own (ADR-0150).
   */
  const working = (target: OpenSession | undefined): target is OpenSession =>
    target !== undefined &&
    (target.turn || goesOn(target)) &&
    !(limited !== undefined && !limited.handed);

  /**
   * Writes down that the agent is at work, before the product is started for a message, and
   * before a message is handed to one that runs (ADR-0321): what stands in the state file when
   * the machine loses its power.
   */
  const begins = async (id: string): Promise<void> => {
    const now = options.now();
    atWork = {
      since: atWork?.since ?? now,
      seen: now,
      session: id,
      turn: true,
      ...(atWork?.call === undefined ? {} : { call: atWork.call }),
    };
    await persist();
  };

  /** Nothing is at work any more (ADR-0321): the mark goes, and with it what was cut where the agent was told of it. */
  const restsNow = async (): Promise<void> => {
    const isTold = told.cutTold();
    if (atWork === undefined && !isTold) {
      return;
    }
    atWork = undefined;
    if (isTold) {
      told.cutOver();
    }
    await persist();
  };

  /**
   * Holds what is written down of the agent's work to how it is (ADR-0321): looked at after
   * whatever the runner did. Taken away once nothing is at work any more, and with it the count
   * of the cuts in a row, since the agent is done with what was cut; written again with the
   * heartbeats while it stands, so that a cut is dated.
   */
  const markWork = async (): Promise<void> => {
    if (!working(session)) {
      await restsNow();
      return;
    }
    const now = options.now();
    const turn = session.turn || session.own;
    if (
      atWork?.session === session.id &&
      atWork.turn === turn &&
      now - atWork.seen < timing.heartbeatMs
    ) {
      return;
    }
    atWork = {
      since: atWork?.since ?? now,
      seen: now,
      session: session.id,
      turn,
      ...(turn && atWork?.call !== undefined ? { call: atWork.call } : {}),
    };
    await persist();
  };

  /**
   * Whether what the product took is in the conversation the agent goes on in (ADR-0321): there
   * it is named to an agent that was cut, and where it is not, or the driver does not vouch for
   * it (`can.holdsTaken`), it is said whole again, as what the product has put in fewer words is.
   */
  const holdsHanded = (): boolean =>
    driver.can.resume && driver.can.holdsTaken === true && conversation !== undefined;

  /** Whether the agent was cut and was not told yet, and the runner brings it back for it by itself (ADR-0321). */
  const goesBack = (): boolean => told.owesCut() && (told.cut()?.times ?? 0) <= MAX_GOES_ON;

  /**
   * Whether the stream brought what was sent while the runner was away (ADR-0321): a stop or a
   * reset among it is taken before anything is gone on with, and the rest goes in one message
   * with it. Waited for no longer than a moment once the console answered, and until it does.
   */
  const caughtUp = (): boolean =>
    sentMeanwhile !== undefined && (handled >= sentMeanwhile || streamAwaited === 0);

  /**
   * Notes that the agent was cut (ADR-0321): how many times in a row, and from the second on
   * until when the runner waits before it goes on. Kept before anything is handed over again.
   */
  const cutShort = ({ mark, ...found }: FoundCut): CutFacts => {
    const times = (told.cut()?.times ?? 0) + 1;
    const noted: CutFacts = {
      since: mark.since,
      ...found,
      turn: mark.turn,
      ...(mark.away === undefined ? {} : { away: mark.away }),
      ...(mark.call === undefined ? {} : { call: mark.call }),
      times,
      ...(times === 1 ? {} : { until: cooled({ tries: times - 2, until: 0 }).until }),
      session: mark.session,
    };
    told.cuts(noted, holdsHanded());
    atWork = undefined;
    return noted;
  };

  /**
   * Settles a cut (ADR-0321), in one way for the end of the machine or of the runner, which the
   * runner started after finds, and for that of the product under a runner that goes on:
   * `found` is a new one, and without it the one noted before is looked at again. The account's
   * own reset goes first: a new conversation begins, and nothing of the old one is gone on with.
   * Then the cut is counted, and then how the agent stands until it is gone on with. A usage
   * limit stands for as long as its moment is ahead, or nothing was tried since it came; one
   * that was tried and cut in the trying is no way back for an agent that was cut too often.
   * What was noted is answered, for the record.
   */
  const settleCut = (found?: FoundCut): CutFacts | undefined => {
    const noted = found === undefined ? told.cut() : cutShort(found);
    let cut = told.cut();
    if (cut === undefined) {
      return undefined;
    }
    const said = `the agent was cut at work, ${cut.times} in a row`;
    if (ownReset !== undefined) {
      if (found !== undefined) {
        log(said);
        // What the runner waited for before this turn is over with it.
        waits = undefined;
      }
      letCutGo("it had reset itself");
      return noted;
    }
    const now = options.now();
    if (cut.until !== undefined) {
      cut = { ...cut, until: Math.min(cut.until, now + timing.maxCoolDownMs) };
      told.notes(cut);
    }
    const limits = limited !== undefined && (found === undefined || (limited.until ?? 0) > now);
    if (!goesBack() && !limits) {
      limited = undefined;
      waits = undefined;
      stands = { state: "failed", reason: "cut_again", at: cut.at };
    }
    // What comes of it is said here where it is known: whether the agent is brought back at once
    // is not, since a stop that was sent meanwhile is heard of after this.
    const wait = cut.until !== undefined && cut.until > now ? cut.until : undefined;
    log(
      !goesBack()
        ? `${said}: it is no longer brought back by itself`
        : wait === undefined
          ? said
          : `${said}: the runner waits until ${new Date(wait).toISOString()} before it brings it back`,
    );
    return noted;
  };

  /**
   * Has the runner go on with what was cut (ADR-0321): a few seconds after, in which a machine
   * that goes down ends the runner too and the cut is counted once; from the second in a row on
   * after the cool-down; and past the last it goes on with, no more by itself.
   */
  const goOn = (): void => {
    const cut = told.cut();
    if (cut === undefined) {
      return;
    }
    const now = options.now();
    if (cut.until !== undefined && cut.until > now && (waits?.until ?? 0) < cut.until) {
      waits = { tries: cut.times - 1, until: cut.until };
    }
    if (goesBack() || told.waiting().length > 0) {
      scheduleDeliver(waits?.until ?? now + timing.reconnectMs);
    }
    push({ t: "heartbeat" });
  };

  /** Lets go of what was cut (ADR-0321): a supervisor or the account itself decided otherwise meanwhile. */
  const letCutGo = (why: string): void => {
    const cut = told.cut();
    if (cut === undefined) {
      return;
    }
    if (told.owesCut()) {
      log(`the agent is not brought back to what was cut: ${why}`);
      if (waits !== undefined && waits.until === cut.until) {
        waits = undefined;
      }
    }
    told.letsCutGo();
  };

  /**
   * The line of a cut on its session's record. What the runner does next is in it only where it
   * goes on: not after a stop that stands, nor once the account's own reset let go of the work.
   */
  const lineOfCut = (of: CutFacts): { text: string; data: Record<string, Fact> } => {
    const said = held || told.cut() === undefined ? { ...of, times: 1, until: undefined } : of;
    return {
      text: cutLine(said, moment),
      data: { line: "cut" satisfies RunnerLine, cut: of.by, ...cutFacts(said) },
    };
  };

  /** The line of a cut on the record of the session that was cut, by its number: tried again it keeps that, which the console takes once. */
  let cutEvent: { readonly session: string; readonly n: number } | undefined;

  /**
   * Says on the record of the session that was cut that it was (ADR-0321), where the runner of
   * then had no time to: the session is open still at the console, and is ended with the line.
   * Said once the console answers, tried again where it is unwell, and before the next session
   * takes that one over.
   */
  const noteCut = async (): Promise<void> => {
    const cut = told.cut();
    const about = cut?.session;
    if (cut === undefined || about === undefined) {
      return;
    }
    try {
      const before = await client.agentSession("me", about, abort.signal);
      if (before.endedAt === null) {
        if (cutEvent?.session !== about) {
          cutEvent = { session: about, n: before.events + 1 };
        }
        await client.sendTranscript(about, {
          events: [
            {
              n: cutEvent.n,
              kind: "status",
              at: new Date(options.now()).toISOString(),
              ...lineOfCut(cut),
            },
          ],
        });
        await client.endAgentSession(about, { how: "crashed" });
      }
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.status === 0 ||
        error.status === 429 ||
        error.status >= 500
      ) {
        return;
      }
      log(`the record of session ${about} does not say that it was cut (${codeOf(error)})`);
    }
    const { session: _said, ...rest } = cut;
    told.notes(rest);
    await persist();
  };

  /**
   * Whether an ending is held still for what goes on in the session (ADR-0162): for as long as
   * the runner waits for it, counted from when it first held an ending so, and said on the
   * record once where sub-agents are what it waits for, and once more where it waited in vain.
   */
  const within = (target: OpenSession, ends: keyof typeof ENDS_FOR): boolean => {
    const why = ENDS_FOR[ends];
    const now = options.now();
    target.heldSince ??= now;
    const waits = now - target.heldSince < timing.subagentsMs;
    const word = waits ? "waits" : "over";
    if (target.background > 0 && target.heldSaid !== word) {
      target.heldSaid = word;
      const many = `${target.background} ${target.background === 1 ? "sub-agent" : "sub-agents"} at work in the background`;
      const minutes = Math.round(timing.subagentsMs / 60_000);
      const most = `${minutes} minutes`;
      recordLine(
        target,
        waits ? "waits_for_subagents" : "waited_for_subagents",
        waits
          ? `The session is to end ${why}, with ${many}: the runner waits until none is at work, ${most} at most.`
          : `The runner waited ${most} for the sub-agents in the background, and waits no longer: the session ends ${why}, with ${many}.`,
        { for: ends, agents: target.background, minutes },
      );
      log(
        `session ${target.id} is to end ${why}, with ${many}: the runner ${waits ? "waits for them" : "waited for long enough"}`,
      );
    }
    return waits;
  };

  /**
   * Whether a session is at work, for an ending that waits until it is not: a turn is under
   * way, or sub-agents work on in the background, or the product started a turn of its own,
   * the last two for as long as the runner waits for them. What a supervisor ends, a stop, a
   * restart or a reset, asks nothing of it.
   */
  const busy = (target: OpenSession | undefined, ends: keyof typeof ENDS_FOR): boolean =>
    target !== undefined && (target.turn || (goesOn(target) && within(target, ends)));

  /**
   * Whether the runner is to end for an update and hands nothing more over (ADR-0101). Not
   * while it waits for sub-agents in the background: that may take an hour, in which the agent
   * goes on reading what it is sent.
   */
  const closing = (): boolean =>
    updatedTo !== undefined &&
    !(session !== undefined && session.background > 0 && within(session, "update"));

  /**
   * Notes a tool call of the agent's own begun or done (ADR-0214). One begun in a turn under
   * way hands over what is held for the agent, which the product then reads when the call is
   * done, in the same turn: a message that reaches it with no call under way, as the turn's last
   * answer is written, would begin a turn of its own once this one ends.
   */
  const calling = (target: OpenSession, event: Extract<DriverEvent, { type: "event" }>): void => {
    const id = typeof event.data?.id === "string" ? event.data.id : undefined;
    // A turn that ends its own runner or its own machine is cut by what it ran last: written
    // down as the call begins, its secrets out before it is cut to a line (ADR-0321).
    if (event.kind === "tool_call" && atWork?.session === target.id) {
      const tool = typeof event.data?.tool === "string" ? event.data.tool : "a tool";
      atWork = {
        ...atWork,
        seen: options.now(),
        call: oneLine(redact(`${tool}: ${event.text}`)),
      };
      void persist();
    }
    if (event.kind === "tool_call" && id !== undefined) {
      target.calls.add(id);
      if (
        target === session &&
        target.turn &&
        driver.can.steer &&
        told.waiting().some((signal) => signalWaits(signal))
      ) {
        scheduleDeliver(options.now());
      }
    } else if (event.kind === "tool_result" && id !== undefined) {
      target.calls.delete(id);
    } else if (event.kind === "assistant" || event.kind === "thinking") {
      target.calls.clear();
    }
  };

  /** Reads what the product does: the blocks are numbered and kept as they arrive, its own words go to the queue. */
  const pump = async (target: OpenSession): Promise<void> => {
    try {
      for await (const event of target.driver.events) {
        if (event.type === "event") {
          // What the agent itself said or did, and no sub-agent of its: it has read what it
          // was handed before.
          if (ANSWERS.has(event.kind) && event.data?.parent === undefined) {
            target.unread = 0;
            if (target.returning) {
              target.returning = false;
              push({ t: "answered", session: target });
            }
          }
          if (event.data?.parent === undefined) {
            calling(target, event);
          }
          record(target, event.kind, event.text, event.data, event.pictures);
        } else if (event.type === "background") {
          target.background = event.agents;
          target.reportBy = options.now() + timing.reportMs;
        } else if (event.type === "turn_started") {
          target.own = true;
          target.cannot = false;
          // Written down as every turn is (ADR-0321).
          push({ t: "shown" });
        } else if (event.type === "outcome_unknown") {
          // Nothing says that a turn is under way (ADR-0384): one the driver said began is not
          // waited for.
          target.own = false;
          target.calls.clear();
          push({ t: "driver", session: target, event });
        } else if (event.type === "cannot_go_on") {
          // A turn the product began is under way still where its process alone ended.
          target.own &&= event.exit !== undefined;
          target.calls.clear();
          // Counted here, in the order the product wrote: the queue is behind what is read, and
          // a message may be handed over ahead of it.
          push({
            t: "driver",
            session: target,
            event: { ...event, messages: event.messages ?? target.given },
            unread: target.unread,
          });
        } else {
          if (event.type === "taken") {
            target.unread += 1;
          } else if (event.type === "turn_completed") {
            target.unread = 0;
            target.own = false;
            target.calls.clear();
            // A report that came while the turn was under way is read in the next.
            if (target.reportBy > 0) {
              target.reportBy = options.now() + timing.reportMs;
            }
            // What it is an end for, noted as it leaves the driver where the driver did not say:
            // the queue is behind what is read, and a message may be handed over ahead of it.
            push({
              t: "driver",
              session: target,
              event: { ...event, messages: event.messages ?? target.given },
            });
            continue;
          }
          push({ t: "driver", session: target, event });
        }
      }
    } catch (error) {
      log(`the product's output could not be read (${codeOf(error)})`);
      push({ t: "driver", session: target, event: { type: "ended", how: "crashed" } });
    }
  };

  /** Takes away what a session was handed as files: they go with it, or at once where it does not begin. */
  const takeAway = async (paths: readonly string[]): Promise<void> => {
    for (const path of paths) {
      await options.files.remove(path).catch(() => undefined);
    }
  };

  /**
   * What a session is handed of the account's store: as its environment, and as files under
   * `work/`, none of which stays where one of them could not be written.
   */
  const handOver = async (): Promise<{ env: Record<string, string>; written: string[] }> => {
    const env: Record<string, string> = {};
    const written: string[] = [];
    if (away) {
      // The product works on a machine the runner cannot reach (ADR-0381): a variable or a file
      // here would be handed to the command that speaks to it and never to the agent, which
      // reads a secret with its own command where it works.
      if (Object.keys(config.secrets.env).length + Object.keys(config.secrets.files).length > 0) {
        sayOnce(
          "secrets away",
          `the account's settings map secrets for the product, which works on a machine this runner cannot reach under the driver ${driver.name}: none is handed over, and the agent reads a secret with ${lineToRun("console secret")}`,
        );
      }
      return { env, written };
    }
    for (const [variable, name] of Object.entries(config.secrets.env)) {
      const value = secretValues.get(name);
      if (value === undefined) {
        log(
          `the account's settings name the secret ${name}, which the account's store does not hold`,
        );
      } else {
        env[variable] = value;
      }
    }
    for (const [path, name] of Object.entries(config.secrets.files)) {
      const value = secretValues.get(name);
      if (value === undefined) {
        log(
          `the account's settings name the secret ${name}, which the account's store does not hold`,
        );
        continue;
      }
      try {
        await options.files.write(path, value);
      } catch (error) {
        await takeAway(written);
        throw error;
      }
      written.push(path);
    }
    return { env: { ...env, ...options.sessionEnv }, written };
  };

  /** Begins a session: the product started, and the console told. Nothing where either could not be. */
  const begin = async (): Promise<OpenSession | undefined> => {
    await noteCut();
    if (await readSecrets()) {
      await lookAtSignIn();
    }
    // What the product's own check of an action is told is the account's, as it stands now
    // (ADR-0188): a read that failed says nothing, and the session begins without it.
    const own = options.own === undefined ? undefined : await options.own().catch(() => undefined);
    const resume = driver.can.resume ? conversation : undefined;
    // The model the session runs: the one its conversation was begun with, where its product
    // keeps that one for the conversation's life (ADR-0382), and else the one chosen. Of a
    // conversation that was begun elsewhere, where the product works away, nothing here knows
    // it: `null`, and never the one chosen, which it does not run.
    const elsewhere =
      away &&
      (resume === undefined
        ? driver.can.anew === false || (driver.named === true && !fresh)
        : begunWith === undefined);
    const model = elsewhere
      ? null
      : resume === undefined || begunWith === undefined
        ? settings.model
        : begunWith;
    let handed: { env: Record<string, string>; written: string[] };
    try {
      handed = await handOver();
    } catch (error) {
      log(`a session's files could not be written (${codeOf(error)})`);
      setState("failed", "start");
      return undefined;
    }
    let created: { id: string };
    try {
      created = await client.beginAgentSession({
        product: productOf(),
        model,
        effort: settings.effort,
        resumed: resume !== undefined,
        machine: options.machine,
      });
    } catch (error) {
      const code = codeOf(error);
      log(
        code === "transcript.too_many_sessions"
          ? `the console begins no more sessions of this account within the hour (${code}); tried again after the cool-down`
          : `a session could not be begun at the console (${code})`,
      );
      await takeAway(handed.written);
      return undefined;
    }
    // Of a session's messages the first is the one that is being made.
    told.opens();
    await begins(created.id);
    let product: DriverSession;
    try {
      product = driver.start({
        cwd: options.cwd,
        env: handed.env,
        own,
        model: settings.model,
        effort: settings.effort,
        resume,
        ...(fresh ? { fresh: true } : {}),
        ...(resume === undefined || begunWith === undefined ? {} : { begunWith }),
        ...(resume === undefined || !unbegun ? {} : { unbegun: true }),
        ...(resume === undefined || began === 0 ? {} : { begunAt: beganBy() }),
        // Neither is the runner's to say of a product that works elsewhere (ADR-0381): what runs
        // unasked there is its environment's own, and so is its browser.
        permissions: away ? undefined : config.permissions,
        browser: away ? undefined : config.browser,
        // Whatever the driver shows a part of is cut once the secrets, as the store has them
        // now, are out of it: no part of one stands where a text was cut.
        cut: (text, most, more) => cutShown(redact, text, most, more),
        cutEnd: (text, most, more) => cutShownEnd(redact, text, most, more),
      });
    } catch (error) {
      // The system refuses some commands before there is a process that could say so.
      log(`the product could not be started (${codeOf(error)})`);
      setState("failed", "start");
      await client.endAgentSession(created.id, { how: "crashed" }).catch(() => undefined);
      await takeAway(handed.written);
      return undefined;
    }
    const started: OpenSession = {
      id: created.id,
      mark: makeMark(options.random),
      driver: product,
      startedAt: options.now(),
      first: true,
      turn: false,
      calls: new Set(),
      given: 0,
      took: false,
      unread: 0,
      returning: false,
      cannot: false,
      background: 0,
      own: false,
      reportBy: 0,
      n: 0,
      outbox: [],
      waiting: 0,
      refused: false,
      running: { model, effort: settings.effort },
      unknown: new Map(),
      versionSaid: false,
      ran: false,
      changeSaid: false,
      keeps: false,
      signs: false,
      signedWith: signedNow(),
      written: handed.written,
      pumped: Promise.resolve(),
    };
    started.pumped = pump(started);
    session = started;
    renew = false;
    if (resetBy?.kept === true) {
      // Whoever reset the account reads on the record that its conversation went on.
      record(
        started,
        "status",
        "A new conversation was asked for, and the one there was goes on: its driver begins none from here. A new one is made where the product works, and named in the account's settings.",
        { line: "session_kept" },
      );
    }
    if (resume === undefined) {
      // A conversation of its own: it holds nothing the agent was handed before (ADR-0166).
      // Where it was let go a moment ago, at a reset say, it began then, and what was kept
      // for it since is handed over in it.
      if (!renewed) {
        began = beginsAt(told.atHand());
      }
      told.another();
    }
    renewed = false;
    log(
      `session ${started.id} began${resume === undefined ? "" : ", going on with the conversation before"}`,
    );
    push({ t: "heartbeat" });
    return started;
  };

  /**
   * What the mark of an agent at work comes to once the runner itself ended its session
   * (ADR-0321): a turn that completed in the time the product had to end was not cut, and the
   * mark goes; any other is, and the record says so.
   */
  const endsAtWork = async (
    target: OpenSession,
    mark: WorkFacts,
    ended: NonNullable<WorkFacts["ended"]>,
  ): Promise<void> => {
    if (!working(target)) {
      await restsNow();
      return;
    }
    if (mark.turn && !target.turn && !target.own) {
      // The turn is over, and what is cut is its sub-agents.
      atWork = { ...mark, turn: false, call: undefined };
      await persist();
    }
    const here = { at: mark.seen, by: ended, times: 1 };
    recordLine(target, "cut", cutLine(here, moment), { cut: ended, ...cutFacts(here) });
    log("the runner ends with the agent at work: the runner started after brings it back");
  };

  /**
   * Ends the open session, whoever ends it and why, in one order: the product is stopped, unless
   * it ended by itself (`already`), its last words are heard, and what it was handed is settled
   * by them, since a call that is ended says as it ends what became of its message; then what
   * `says` writes on the record, what is left of that sent, the console told how, the session's
   * files removed.
   */
  const end = async (
    how: "stopped" | "restarted" | "reset" | "crashed" | "exited",
    { already = false, says }: { readonly already?: boolean; readonly says?: () => void } = {},
  ): Promise<void> => {
    const target = session;
    if (target === undefined) {
      return;
    }
    session = undefined;
    if (!stopped) {
      // Ended by the runner that lives on: nothing is left at work that it was cut from (ADR-0321).
      // Written before the product is stopped, which takes a while: the mark of a turn that is
      // over would have a runner started after bring the agent back to it. Whoever ends a session
      // still holds what it ends it for where the state is written from.
      await restsNow();
    }
    if (!already) {
      step = "the end of the agent's product";
      await target.driver.stop().catch(() => undefined);
    }
    await target.pumped;
    await hearLast(target);
    if (atWork?.ended !== undefined) {
      await endsAtWork(target, atWork, atWork.ended);
    }
    // What the product was handed and never took is sent again, by the console where the
    // runner itself ends and by the runner where the product had not started; else it is on
    // the record as never read. What the turn that ends with the session was handed is over with
    // it, unless it was cut.
    await leave(target, stopped ? "after" : already || target.took ? "record" : "next");
    told.ends(atWork !== undefined);
    await account();
    says?.();
    recordLine(target, "session_ended", `The session ended: ${how}.`, { ended: how });
    // The pictures left of the session get one wait together, counted from here: the end
    // holds the loop, and so the heartbeat, no longer than that for them (ADR-0252).
    const cut = setTimeout(() => {
      target.cut = true;
      target.uploading?.abort();
    }, timing.pictureMs);
    await sending;
    await flush(target, true);
    clearTimeout(cut);
    // What the console did not take by now goes with the session: nothing of it is sent
    // later, and the runner's line says how many, where an earlier one said they were kept.
    const unsent = target.outbox.length;
    if (unsent > 0) {
      const one = unsent === 1;
      log(
        `${unsent} ${one ? "event" : "events"} of session ${target.id} ${one ? "was" : "were"} let go unsent when it ended: ${
          target.unsent === "transcript.too_many"
            ? `the console takes no more of it within the hour (${target.unsent})`
            : `the console did not take ${one ? "it" : "them"} (${target.unsent ?? "error"})`
        }`,
      );
    }
    saidOf.delete(`transcript ${target.id}`);
    saidOf.delete(`outbox ${target.id}`);
    try {
      await client.endAgentSession(target.id, { how });
    } catch (error) {
      log(`the end of session ${target.id} was not told to the console (${codeOf(error)})`);
    }
    await takeAway(target.written);
    log(`session ${target.id} ended: ${how}`);
    step = "the save of the desk";
    await autosave();
    step = "what was under way as it was told to stop";
    push({ t: "heartbeat" });
  };

  /** The pushes of the desk under way, one after another, which the runner's end alone waits for. */
  let pushing: Promise<void> | undefined;
  /** Whether the desk was saved since the push under way was begun, which may have taken none of that. */
  let pushAgain = false;
  /** Ends the push under way, once the runner's end waited for it as long as it does. */
  const letPushGo = new AbortController();

  /**
   * Pushes what is committed of the desk, and holds up nothing: the loop that waited for a slow
   * line, or for a git host that never answers, would hear nothing and say no heartbeat for as
   * long. One push at a time, and one more where the desk was saved meanwhile. What a push that
   * was ended did not bring goes with the next, which is made whether or not anything changed.
   */
  const pushDesk = (git: NonNullable<RunnerOptions["git"]>): void => {
    pushAgain = true;
    pushing ??= (async () => {
      do {
        pushAgain = false;
        try {
          const ended = await git(["push", "--quiet"], {
            token: secretValues.get(GIT_TOKEN_SECRET),
            timeoutMs: timing.pushMs,
            signal: letPushGo.signal,
          });
          const next = "and the next autosave pushes it";
          log(
            ended === 0
              ? "the desk was saved"
              : `the desk was committed and not pushed: ${
                  letPushGo.signal.aborted
                    ? `the runner ended before git push did, ${next}`
                    : ended === null
                      ? `git push did not end by itself in the time it is given, ${next}`
                      : `git push ended in ${ended}`
                }`,
          );
        } catch (error) {
          log(`the desk was not pushed (${codeOf(error)})`);
        }
      } while (pushAgain && !letPushGo.signal.aborted);
      pushing = undefined;
    })();
  };

  /** The runner's end waits for the push under way, for a while: the runner ends within the time it has. */
  const pushLast = async (): Promise<void> => {
    if (pushing === undefined) {
      return;
    }
    const over = setTimeout(() => letPushGo.abort(), timing.pushEndMs);
    await pushing;
    clearTimeout(over);
  };

  /**
   * The autosave (ADR-0088): the desk committed and pushed at the end of a session, a net under
   * the agent's own commits, where `runner.json` leaves it on and the desk is a repository. A
   * step that does not succeed is said by how git ended, and the runner goes on.
   */
  const autosave = async (): Promise<void> => {
    const git = options.git;
    // Nothing the agent wrote is in the desk on this machine where its product works on
    // another (ADR-0381): the agent commits and pushes where it works, and the runner neither.
    if (away || !config.autosave || git === undefined) {
      return;
    }
    try {
      if ((await git(["rev-parse", "--is-inside-work-tree"])) !== 0) {
        return;
      }
      // Everything but `work/`, by name: what a supervisor sent and what the runner keeps
      // there stay on the machine, whatever the desk's own list of what git ignores says.
      await git(["add", "--all", "--", ".", ":(exclude)work"]);
      // Ends in 1 where something is staged, and in 0 where nothing is.
      if ((await git(["diff", "--cached", "--quiet"])) === 1) {
        const committed = await git(["commit", "--quiet", "--message", AUTOSAVE_MESSAGE]);
        if (committed !== 0) {
          log(`the desk was not saved: git commit ended in ${committed}`);
          return;
        }
      }
      pushDesk(git);
    } catch (error) {
      log(`the desk was not saved (${codeOf(error)})`);
    }
  };

  /**
   * Looks at the machine where a look is due (ADR-0293): begun by the heartbeat's timer and
   * waited for by nothing, so that a program of the system's that takes its seconds is in the
   * way of no turn. What it finds is said with the heartbeats after it. One look at a time; a
   * look that fails says nothing, and the next is due as any other.
   */
  const measure = (): void => {
    const look = options.load;
    if (look === undefined || measuring) {
      return;
    }
    const now = options.now();
    loadDue ??= now + timing.loadFirstMs;
    if (now < loadDue) {
      return;
    }
    loadDue = now + timing.loadEveryMs;
    measuring = true;
    void look()
      .then((found) => {
        lasting = found.lasting;
        // Said on only as the console takes it: a figure out of its bounds would cost the
        // heartbeat whole, and the runner would read as one that is not heard from.
        if (restRunnerHeartbeatInputSchema.shape.load.safeParse(found.load).success) {
          load = found.load;
        } else {
          log("the machine's load was measured out of bounds, and is not said");
        }
      })
      .catch((error: unknown) => {
        log(`the machine's load was not measured (${codeOf(error)})`);
      })
      .finally(() => {
        measuring = false;
      });
  };

  /**
   * The account's processes that last and that the agent was not told of yet (ADR-0293). None
   * to an agent whose product works elsewhere (ADR-0381): they are of the runner's machine,
   * where that agent ended none and can end none.
   */
  const lastingOwed = (): readonly LastingSeen[] =>
    away ? [] : lasting.filter((one) => !wasTold(lastingTold, one));

  /**
   * Looks whether the runner ran since it last looked, with every heartbeat's timer and before
   * a message is handed over. Where the clock is a minute or more past where such a timer
   * leaves it, the runner did not run in between: the machine was asleep, most likely, whatever
   * holds it awake. Read from the clock alone, which is the same on every system, and from no
   * log of one. Said in the runner's own line, and kept for the agent with what was kept before.
   * A look is the timer's own and waits for no turn of the queue: a step of the runner's that
   * takes long is no time it did not run in.
   */
  const look = (): void => {
    const now = options.now();
    const before = lookedAt;
    lookedAt = now;
    if (now - before < timing.heartbeatMs + SLEPT_MS) {
      return;
    }
    slept = {
      from: slept?.from ?? before,
      to: now,
      lasted: (slept?.lasted ?? 0) + now - before,
      times: (slept?.times ?? 0) + 1,
    };
    log(
      `the runner did not run from ${new Date(before).toISOString()} to ${new Date(now).toISOString()}: the machine was asleep, most likely`,
    );
  };

  /**
   * Whether the agent rests (ADR-0204): no turn is under way and nothing goes on in its
   * session, nothing waits to be handed to it but what begins no turn (ADR-0214), nobody
   * stopped it, no usage limit and no cool-down holds it, and the runner is about to end its
   * session for nothing. Only then is it woken for a word of the runner's own. The cool-down
   * after a wake whose session could not be begun holds it until it is over.
   */
  const rests = (): boolean =>
    !held &&
    installing === undefined &&
    updatedTo === undefined &&
    !reconfigure &&
    !renew &&
    ownReset === undefined &&
    limited === undefined &&
    told.cut() === undefined &&
    (waits === undefined || (wakeOwed && options.now() >= waits.until)) &&
    !told.waiting().some((signal) => !signalWaits(signal)) &&
    deliverAt === undefined &&
    (!told.asks() || streamAwaited === 0) &&
    (session === undefined || (!session.turn && !goesOn(session)));

  /**
   * Whether the agent is to be told to keep its product current (ADR-0206): it was never told,
   * the command was updated since it was, or a week went by.
   */
  const productDue = (): boolean =>
    // Never of a product that works elsewhere (ADR-0381): what is installed here is the command
    // that speaks to it, on a machine the agent cannot reach.
    !away &&
    (productSaid === undefined ||
      (parseVersion(options.version) !== undefined && productUnder !== options.version) ||
      options.now() - productSaid >= timing.productEveryMs);

  /**
   * What the agent is told to keep its product current (ADR-0206): the product by its name and
   * the version the runner last saw it start as, whichever runner that was. The agent updates
   * its own product, by the way it was installed, which the runner does not know; the runner
   * says when, and sees the new version once the turn is over. `alone` says that the word is
   * all the message holds. Whom the agent reports to hears once a version that it cannot
   * update it (ADR-0206): the agent is asked to say so where it was not asked of the version
   * named before, and `reported` is that version, kept once the product took the word.
   */
  const productWords = (alone: boolean): { text: string; reported: string | undefined } => {
    const name = lineOf(driver.product.name) ?? "your product";
    const started = lineOf(startedAs ?? null);
    const read = lineOf(productVersion ?? probe.version ?? null);
    const seen =
      started !== null
        ? `this runner last saw ${name} start as ${started}`
        : read !== null
          ? `${name} said it is ${read} when this runner started`
          : `this runner does not know which version of ${name} runs here`;
    // Where no version is known there is nothing to hold the last word against: it asks again.
    const named = started ?? read ?? undefined;
    const asked = named !== undefined && named === productReported;
    return {
      text: `Keep your product current: ${seen}${alone ? ", and you were woken for this alone" : ""}. Look whether a newer version of it is out, by the way it was installed on this machine, and update it ${alone ? "where one is" : "once what you are at allows"}. The runner sees the new version once ${alone ? "this turn" : "a turn"} is over, ends this session and begins the next one with it, in the same conversation. ${asked ? "Where it is the newest already, or where you cannot update it, there is nothing to do: whom you report to was to hear that you cannot when you were told of this version before." : "Where it is the newest already there is nothing to do, and where you cannot update it, say so to whom you report to."} Your runner says this after every update of the console command and once a week.`,
      reported: asked ? undefined : named,
    };
  };

  /** Whether the runner has a word of its own that an agent at rest is woken for (ADR-0204, ADR-0206, ADR-0261). */
  const wakes = (): boolean =>
    newerCommand() !== undefined || productDue() || signInOwed() !== undefined;

  /**
   * Hands the product what is pending, as one message; begins a session where none is open.
   * With `woken`, it hands an agent at rest a word of the runner's own with nothing pending
   * (ADR-0204, ADR-0206), which begins a turn as any message does.
   */
  const deliver = async (priority: "now" | "next", woken = false): Promise<void> => {
    try {
      await handsNext(priority, woken);
    } finally {
      // Where no message came of it, what it was to carry waits on.
      told.beginsNot();
    }
  };
  const handsNext = async (priority: "now" | "next", woken: boolean): Promise<void> => {
    deliverAt = undefined;
    // Nothing more is handed over once the runner is to end for an update: what waits is sent
    // again by the console, in order, to the runner started after.
    if (held || hearing || closing()) {
      return;
    }
    // An agent its usage limit stopped is brought back by the runner itself, with nothing to
    // hand it too: word that it is back is a message of its own.
    const back = limited !== undefined && !limited.handed;
    // What a runner before this one kept unread comes from the stream first: the agent is not
    // brought back without it, for the moment the stream takes.
    if (told.asks() && streamAwaited > 0) {
      scheduleDeliver();
      return;
    }
    // One that was cut is brought back so too (ADR-0321), once what was sent meanwhile is here.
    if (told.owesCut() && !caughtUp()) {
      scheduleDeliver();
      return;
    }
    // What waits begins no turn (ADR-0214): it is held until something that wakes goes with
    // it, a word of the runner's own among that, or a supervisor's act has the agent read what
    // it was sent. A turn under way takes it as any signal, where the product takes a message
    // within a turn and a tool call of the agent's is under way, which the product reads it
    // after: handed to one that takes it when the turn is over, or as the turn's last answer is
    // written, it would begin the next.
    const due = told.waiting();
    const joins =
      due.length > 0 && session?.turn === true && driver.can.steer && session.calls.size > 0;
    const carries = due.length > 0 && carry;
    if (
      !due.some((signal) => !signalWaits(signal)) &&
      !joins &&
      !carries &&
      !back &&
      !goesBack() &&
      !(woken && wakes())
    ) {
      return;
    }
    // An agent that could not go on is tried at once for what a person or the account itself
    // sent, and after the cool-down for the rest: for one a usage limit stopped, when the limit
    // resets. Under a usage limit it is a supervisor's signal alone, and tried so once: one the
    // product refused waits with the rest, or everything that arrived afterwards would hand it
    // to a product that refuses again.
    const ahead = (signal: RestSignal): boolean =>
      triedAtOnce(signal) && !signalWaits(signal) && limited?.tried.has(signal.number) !== true;
    if (waits !== undefined && !due.some(ahead)) {
      if (options.now() < waits.until) {
        scheduleDeliver(waits.until);
        return;
      }
    }
    // A new day or a new week begins a new conversation where the settings say so, when the agent
    // is idle then: one, and not another where a turn that had begun with its wake ended too soon.
    const anew = due.some(
      (signal) =>
        !told.isTold(signal.number) &&
        signal.kind === "wake" &&
        signal.source === "schedule" &&
        ((config.conversation === "daily" && signal.key === "day") ||
          (config.conversation !== "continuous" && signal.key === "week")),
    );
    // An agent that is back from a usage limit, or after it was cut, goes on in the conversation
    // it was stopped in: what it was doing is there, and the day after begins the next one.
    // Not with sub-agents at work in its background either (ADR-0162): the conversation they
    // report to goes on, as it does under a turn.
    if (
      anew &&
      // Nor under a driver that begins no conversation from here (ADR-0383): nothing is ended
      // for one that would go on all the same.
      driver.can.anew !== false &&
      session?.turn !== true &&
      (session === undefined || !goesOn(session)) &&
      limited === undefined &&
      !told.owesCut()
    ) {
      await end("restarted");
      // By nobody's word: where no conversation was kept and none let go before, there is none
      // to leave, and one the settings name is where the first begins (ADR-0382).
      const left = conversation !== undefined || fresh;
      letGo();
      fresh = left;
    }
    // Under a usage limit, before the runner's own try, a supervisor's signals alone are tried:
    // what else is kept stays kept, and undelivered, for a product that most likely refuses.
    // The runner's own try is the one its timer rings for, which may be a moment before the
    // clock says it is time: taken for a supervisor's, it would be said in the words of a try
    // that is ahead of the reset, and counted as one.
    const early =
      limited !== undefined && waits !== undefined && options.now() < waits.until - TIMER_EARLY_MS;
    const batch = early ? told.waiting().filter(ahead) : told.waiting();
    told.begins(batch.map((signal) => signal.number));
    // Whether the message goes into a conversation that holds what the agent was at.
    const resumed = session !== undefined || (driver.can.resume && conversation !== undefined);
    const open = session;
    const target = open ?? (await begin());
    if (target === undefined) {
      // Tried again when the cool-down ends, or when a supervisor says something: a wake of
      // the runner's own too, which nothing pending brings back.
      waits = cooled(waits);
      wakeOwed ||= woken;
      scheduleDeliver(waits.until);
      return;
    }
    if (hearsLeft()) {
      // What was reported meanwhile is heard before a message is made: what it says is over is
      // said no more, and there may be nothing left to say. The driver's own word of it is on
      // its way to the queue, and this one comes behind it.
      hearing = true;
      later(0, { t: "heard", woken });
      return;
    }
    wakeOwed = false;
    if (!early) {
      carry = false;
    }
    if (early) {
      for (const signal of batch) {
        limited?.tried.add(signal.number);
      }
    }
    // The files a supervisor sent, read from the console and written in the desk, under its
    // ignored work/, for the agent to open; a picture is handed to the product as a picture
    // too, where the product takes one. What could not be handed over is said to the agent in
    // the message, and what a product was not shown as a picture is said on the record.
    const pictures = new Map<number, Picture[]>();
    const attached = new Map<number, Attached[]>();
    const images: Picture[] = [];
    /** The line of each picture that is handed over, by the picture. */
    const shownAs = new Map<Picture, Attached>();
    // What the session says of itself where it knows, an agent that said what it takes; else
    // what the driver says of its product.
    const takesPictures = target.driver.images?.() ?? driver.can.images;
    for (const signal of batch) {
      // What is only named is handed over with nothing: its files stand in the desk and its
      // pictures in the conversation, with the message the product took (ADR-0166).
      if (told.isAbove(signal.number)) {
        continue;
      }
      const taken = new Set<string>();
      for (const file of signal.attachments) {
        const picture = PICTURE_TYPES.has(file.contentType);
        if (away && !picture) {
          // Written nowhere on this machine, where the agent does not work (ADR-0381): named
          // with the command that writes the signal's files where the agent runs it.
          attached.set(signal.number, [
            ...(attached.get(signal.number) ?? []),
            {
              name: file.name,
              path: undefined,
              contentType: file.contentType,
              size: file.size,
              picture: undefined,
              fetch: signal.number,
            },
          ]);
          continue;
        }
        let bytes: Uint8Array | undefined;
        try {
          bytes = (await client.readSignalFile(signal.number, file.id, abort.signal)).bytes;
        } catch (error) {
          if (codeOf(error) === "runner.ends") {
            // Told to stop meanwhile: nothing is handed over without its file, and the next run is
            // sent all of it again.
            return;
          }
          log(`a file of signal #${signal.number} could not be read (${codeOf(error)})`);
        }
        let path: string | undefined;
        // A picture is read for the record, and for a product that takes its bytes: under a
        // product that works elsewhere it is written nowhere all the same (ADR-0381).
        if (bytes !== undefined && !away) {
          const name = deskName(file.name, taken);
          taken.add(name);
          try {
            await options.files.write(`inbox/${signal.number}/${name}`, bytes);
            path = `work/inbox/${signal.number}/${name}`;
          } catch (error) {
            log(`a file of signal #${signal.number} could not be written (${codeOf(error)})`);
          }
        }
        let handed: Picture | undefined;
        // A product that takes a picture as a file takes it by its path in the desk.
        let shown =
          picture &&
          bytes !== undefined &&
          takesPictures &&
          (driver.can.imageFiles !== true || path !== undefined);
        if (picture && bytes !== undefined) {
          const kept = { name: file.name, contentType: file.contentType, bytes, path };
          if (shown && target.driver.keep !== undefined) {
            // A product that is handed a picture as a file its driver writes: one the driver
            // could not make ready is said not to be shown, and marked so on the record.
            shown = await target.driver.keep(kept).catch(() => false);
            if (!shown) {
              log(`a picture of signal #${signal.number} could not be made ready for the product`);
            }
          }
          pictures.set(signal.number, [...(pictures.get(signal.number) ?? []), kept]);
          handed = shown ? kept : undefined;
        }
        const line: Attached = {
          name: file.name,
          // A picture that could not be written is still handed over where its bytes are taken.
          path: bytes === undefined ? undefined : path,
          contentType: file.contentType,
          size: file.size,
          picture: !picture ? undefined : shown ? "shown" : "unseen",
          ...(away && !shown ? { fetch: signal.number } : {}),
        };
        if (handed !== undefined) {
          images.push(handed);
          shownAs.set(handed, line);
        }
        attached.set(signal.number, [...(attached.get(signal.number) ?? []), line]);
      }
    }
    // A product that is handed a picture as a file may refuse it all the same, and its driver
    // then hands the message over without: a picture of it is then one that was not shown.
    const mayRefuse = images.length > 0 && target.driver.keep !== undefined;
    const notShown = (number: number, which?: ReadonlySet<Attached | undefined>): Attached[] =>
      (attached.get(number) ?? []).map((file) =>
        file.picture !== "shown" || which?.has(file) === false
          ? file
          : { ...file, picture: "unseen", ...(away ? { fetch: number } : {}) },
      );
    // What the conversation holds already, the product having taken it there as the limit was
    // reached, is named and not said again (ADR-0166).
    const isAbove = (signal: RestSignal): boolean => told.isAbove(signal.number);
    const named = batch.filter(isAbove);
    const signalsAs = (filesOf: (number: number) => readonly Attached[]) =>
      composeSignals(batch, {
        mark: target.mark,
        time: options.time,
        attached: (signal) => filesOf(signal.number),
        own: options.account,
        above: isAbove,
      });
    const composed = signalsAs((number) => attached.get(number) ?? []);
    const intro = target.first
      ? introOf(target.mark, resetBy, config.costs === COSTS_ITSELF)
      : undefined;
    // What the runner says of its own goes ahead of the signals, under its own header: that
    // the agent is back from a usage limit, and a stretch the runner did not run in, which is
    // said in the turn that follows anyway and in none of its own. The stretch is looked for
    // here too: a timer that counts no time the machine sleeps in fires a while after it woke.
    const returned = back ? limited : undefined;
    // That it was cut is said alone where both are owed (ADR-0321): the agent did nothing since,
    // so that nothing the limit stopped is left to say.
    const gone = told.owesCut() ? told.cut() : undefined;
    look();
    const stretch = slept;
    // What an update asks of the account (ADR-0187), until the product took a message that
    // said it: not again while one that did is handed over and not taken yet.
    const handed = told.handed();
    const asks = handed.some((message) => message.asks === true) ? undefined : updateAsks;
    // Whether nothing a signal brought, nor the end of a usage limit, began this message: the
    // agent was woken for a word of the runner's own (ADR-0204). It is told so where that word
    // is all that woke it, and the record says why a turn began with nothing sent. What waited
    // (ADR-0214) is in the message and began nothing.
    const unsent =
      returned === undefined &&
      gone === undefined &&
      !batch.some((signal) => !signalWaits(signal)) &&
      !(batch.length > 0 && (joins || carries));
    // To keep its product current (ADR-0206), and of a newer command (ADR-0204), until the
    // product took a message that said so: not again while one that did is handed over and
    // not taken yet.
    const keeps = productDue() && !handed.some((message) => message.keeps === true);
    const newerHanded = handed.some((message) => message.newer !== undefined);
    // Of the end of its sign-in (ADR-0261) by the same rule, at the lead that is owed.
    const signs = handed.some((message) => message.signs !== undefined) ? undefined : signInOwed();
    if (unsent && !keeps && signs === undefined && (newerHanded || newerCommand() === undefined)) {
      // What the agent was to be woken for holds no more: nothing is left to say, and what
      // waited is held on.
      return;
    }
    const newer = newerHanded
      ? undefined
      : newerCommand(unsent && asks === undefined && !keeps && signs === undefined);
    // How the account writes at a team's chat (ADR-0248), ahead of the first wake from a
    // messenger in a conversation of the agent's: where it is about to write there, and once,
    // until its conversation holds the word no more.
    const chats =
      batch.some(
        (signal) =>
          signal.source === "messenger" &&
          // What another console has for the account is read there, and written at no chat (ADR-0394).
          signal.key?.startsWith(`${CONSOLES}:`) !== true &&
          !isAbove(signal),
      ) && !(chatSaid !== undefined && chatSaid >= began);
    // How it takes people outside its organization (ADR-0373), ahead of the first wake that
    // carries a word of one, and once in the same way.
    const outsiders =
      batch.some((signal) => !isAbove(signal) && ofOutsider(signal)) &&
      !(outsideSaid !== undefined && outsideSaid >= began);
    const product = keeps
      ? productWords(unsent && asks === undefined && newer === undefined && signs === undefined)
      : undefined;
    const ending = signs === undefined ? undefined : signIn;
    const signed =
      ending === undefined
        ? undefined
        : signInWords({
            product: lineOf(driver.product.name) ?? "your product",
            end: ending,
            now: options.now(),
            moment,
            alone: unsent && asks === undefined && newer === undefined && product === undefined,
            longest: driver.signIn?.longest,
            variable: driver.signIn?.variable,
            name: driver.signIn?.secret,
          });
    // A sign-in secret that carries no day is said with a message, once for a value, and
    // nobody is woken for it (ADR-0261).
    const noDay = handed.some((message) => message.noDay !== undefined) ? undefined : noDayOwed();
    // A process of the account's that passed a day outside the runner's own tree is said with
    // a message, once for the process, and nobody is woken for it (ADR-0293).
    const lasted = lastingOwed();
    // The signals of which it is not known whether the agent took them (ADR-0384), until the
    // product took a message that named them: not again while one that did is handed over
    // and not taken yet, or is what the turn under way began with.
    const doubt = told.doubted();
    // What a turn had begun with and was not done with as it ended (ADR-0384), but for what the
    // words of a usage limit say so of already: that a turn ended with it.
    const mayRun = (signal: RestSignal): boolean => told.mayRun(signal.number);
    const ofLimit = returned !== undefined && gone === undefined && !early;
    const left = unfinishedWords(
      ofLimit ? named.filter(mayRun) : named,
      batch.filter((signal) => told.isBefore(signal.number)),
      mayRun,
    );
    const textWith = (signals: string | undefined): string =>
      [
        intro,
        gone === undefined
          ? undefined
          : runnerSays(
              target.mark,
              cutWords(gone, {
                moment,
                follow: batch.length,
                named: told.cutNames(),
                again: batch.some((signal) => told.ofCut(signal.number)),
                resumed,
                away,
              }),
            ),
        returned === undefined || gone !== undefined
          ? undefined
          : runnerSays(
              target.mark,
              limitWords(returned, {
                now: options.now(),
                moment,
                follow: batch.length - named.length,
                above: named.length,
                early,
                // A call that was refused where the product works ended no turn (ADR-0384).
                ended:
                  !told.remembers ||
                  batch.some((signal) => told.isTold(signal.number) && !mayRun(signal)),
              }),
            ),
        left === undefined ? undefined : runnerSays(target.mark, left),
        doubt === undefined
          ? undefined
          : runnerSays(target.mark, unsureWords(doubt.ranges, doubt.more)),
        stretch === undefined ? undefined : sleptOf(stretch, { mark: target.mark, moment, away }),
        asks === undefined ? undefined : runnerSays(target.mark, asks.words),
        newer === undefined ? undefined : runnerSays(target.mark, newer.words),
        product === undefined ? undefined : runnerSays(target.mark, product.text),
        signed === undefined ? undefined : runnerSays(target.mark, signed),
        noDay === undefined ? undefined : runnerSays(target.mark, noDayWords(noDay.name)),
        lasted.length === 0 ? undefined : runnerSays(target.mark, lastingWords(lasted)),
        chats ? runnerSays(target.mark, AT_A_CHAT) : undefined,
        outsiders ? runnerSays(target.mark, WITH_OUTSIDERS) : undefined,
        signals,
      ]
        .filter((part) => part !== undefined)
        .join("\n\n");
    const text = textWith(composed.text);
    if (open !== undefined) {
      await begins(open.id);
      open.cannot = false;
    }
    // Counted before it is sent: a product may take it, and be done, before that returns.
    target.given += 1;
    try {
      await target.driver.send({
        text,
        images,
        ...(mayRefuse ? { unshown: textWith(signalsAs((number) => notShown(number)).text) } : {}),
        ...(away ? { first: runnerSays(target.mark, BEGINS_AWAY) } : {}),
        priority,
      });
    } catch (error) {
      // Not handed over: kept, and what the product says of itself decides what is next.
      target.given -= 1;
      log(`a message could not be handed to the product (${codeOf(error)})`);
      return;
    }
    // Said, once it is handed over, as what the runner says of its own is. A stretch found
    // while the message was handed over is said with the next one.
    if (slept === stretch) {
      slept = undefined;
    }
    if (chats || outsiders) {
      chatSaid = chats ? options.now() : chatSaid;
      outsideSaid = outsiders ? options.now() : outsideSaid;
      void persist();
    }
    if (lasted.length > 0) {
      // Said once it is handed over, as what the runner says of its own is.
      lastingTold = [...lastingTold, ...lasted.map(toldKey)].slice(-MAX_LASTING_TOLD);
      void persist();
      log(
        `the agent was told of ${lasted.length} ${lasted.length === 1 ? "process" : "processes"} of its OS account that ran for more than a day outside its session`,
      );
    }
    // A word of the runner's own is told once the product took the message (`wordsTold`).
    if (newer !== undefined) {
      log(
        `a newer command exists: the console runs ${newer.version}, and this runner runs from ${options.version}; the agent was ${unsent ? "woken for it" : "told"}, with what installs it`,
      );
      if (unsent) {
        recordLine(
          target,
          "woken",
          `The runner woke the agent to say that a newer command exists: the console runs ${newer.version}, and the runner runs from ${options.version}.`,
          { woken: "newer", console: newer.version, runs: options.version },
        );
      }
    }
    if (product !== undefined) {
      // The product is looked at once the turn that carries the word is over.
      target.keeps = true;
      const started = lineOf(startedAs ?? null);
      log(
        `the agent was ${unsent ? "woken" : "told"} to keep its product current${started === null ? "" : `: ${lineOf(driver.product.name) ?? "the product"} last started as ${started}`}`,
      );
      if (unsent) {
        recordLine(
          target,
          "woken",
          `The runner woke the agent to keep its product current${started === null ? "" : `: ${lineOf(driver.product.name) ?? "the product"} last started as ${started}`}.`,
          { woken: "product", started },
        );
      }
    }
    if (signed !== undefined && ending !== undefined) {
      // The sign-in is looked at once the turn that carries the word is over.
      target.signs = true;
      log(
        `the agent was ${unsent ? "woken" : "told"} that its product's sign-in ends ${ending.endsAt}`,
      );
      if (unsent) {
        recordLine(
          target,
          "woken",
          `The runner woke the agent to renew its product's sign-in, which ends ${moment(ending.endsAt)}.`,
          { woken: "sign_in", until: ending.endsAt },
        );
      }
    }
    if (noDay !== undefined) {
      log(`the agent was told that its secret ${noDay.name} carries no day`);
    }
    if (returned !== undefined) {
      // Handed over, and not yet read: the agent stands as stopped until it answers.
      returned.handed = true;
      returned.taken = false;
      target.returning = true;
    }
    if (gone !== undefined) {
      target.returning = true;
      recordLine(target, "cut_back", cutBackLine(gone, moment), {
        cut: "back",
        by: gone.by,
        ...cutFacts({ ...gone, times: undefined, until: undefined }),
      });
      log(`the agent is brought back to what was cut, with ${batch.length} kept for it`);
    } else if (returned !== undefined) {
      recordLine(
        target,
        "limit_back",
        `The runner handed the agent word that its usage limit stopped it, since ${moment(new Date(returned.since).toISOString())}, with what reached it meanwhile.`,
        { limit: "back", since: new Date(returned.since).toISOString(), kept: batch.length },
      );
      log(`the agent is handed word of its usage limit, with ${batch.length} kept for it`);
    }
    if (target.first) {
      target.first = false;
      resetBy = undefined;
    }
    const write = (unread?: boolean, only?: (signal: RestSignal) => boolean): void => {
      for (const signal of batch) {
        if (only !== undefined && !only(signal)) {
          continue;
        }
        const files = attached.get(signal.number) ?? [];
        const named = (which: (file: Attached) => boolean): string | undefined => {
          const names = files.filter(which).map((file) => file.name);
          return names.length === 0 ? undefined : names.join(", ");
        };
        // Beside the pictures: the other files by name, and the pictures the product was not
        // handed as pictures, which whoever sent them is told of on the page.
        const others = named((file) => file.picture === undefined);
        const unseen = named((file) => file.picture === "unseen");
        record(
          target,
          signal.source === "person" ? "person" : "wake",
          signal.text,
          {
            ...signalData(signal),
            ...(others === undefined ? {} : { files: others }),
            ...(unseen === undefined ? {} : { unseen }),
            ...(unread === true ? { unread: true } : {}),
          },
          pictures.get(signal.number),
        );
      }
    };
    // A product that waited for a message takes this one at once, and the record says so here.
    // One at a turn takes it when it comes to it, after the tool call under way or after the
    // turn: the record is written then, where the agent read it, and until then the page shows
    // it as waiting. So is one with a picture that the product may refuse yet: the record says
    // of each whether the agent was shown it, which is known once the product took the message.
    const waited = !target.turn && !mayRefuse;
    if (waited) {
      write();
    }
    // Handed over, and not delivered until the product says it took it: a product that did
    // not start took nothing, and a runner that ends then is sent it again when it is back.
    const says = told.remembers ? turnReadIn(text) : undefined;
    told.hands({
      nth: target.given,
      ...(says === undefined ? {} : { says }),
      written: waited,
      write,
      ...(mayRefuse
        ? {
            unshown: (gone: readonly Picture[]): void => {
              const lines = new Set(gone.map((picture) => shownAs.get(picture)));
              for (const number of attached.keys()) {
                attached.set(number, notShown(number, lines));
              }
            },
          }
        : {}),
      signals: batch,
      ...(asks === undefined ? {} : { asks: true }),
      ...(product === undefined
        ? {}
        : {
            keeps: true,
            ...(product.reported === undefined ? {} : { reported: product.reported }),
          }),
      ...(newer === undefined ? {} : { newer: newer.version }),
      ...(returned === undefined ? {} : { returns: true }),
      ...(ending === undefined || signs === undefined
        ? {}
        : { signs: { lead: signs, end: ending.endsAt } }),
      ...(noDay === undefined ? {} : { noDay: noDay.setAt }),
      ...(gone === undefined ? {} : { cuts: true }),
      ...(doubt === undefined ? {} : { doubt }),
      ...(composed.left.length === 0 ? {} : { left: composed.left }),
    });
    target.turn = true;
    await account();
  };

  /**
   * The product took the message that said what the update asks of the account (ADR-0187): it
   * stands in the agent's conversation, so it is told, once, and the version is kept. A message
   * the product never took, one it ended before or a usage limit refused, leaves the word owed,
   * and the next message carries it again.
   */
  const updateTold = async (target: OpenSession): Promise<void> => {
    const words = updateAsks;
    if (words === undefined) {
      return;
    }
    updateAsks = undefined;
    ranAs = options.version;
    const across = `${words.from === undefined ? "" : `from ${words.from} `}to ${options.version}`;
    recordLine(
      target,
      "update_told",
      words.unread === true
        ? `The runner told the agent that its command was updated ${across}, and where what that asks of an agent account is read: it could not read the package's changelog.`
        : `The runner told the agent what the update of its command ${across} asks of an agent account, as the package's changelog says it${words.file === undefined ? "" : `, in ${words.file}, which it wrote for it`}.`,
      {
        update: "told",
        from: words.from ?? null,
        to: options.version,
        notes: words.count,
        ...(words.file === undefined ? {} : { file: words.file }),
        ...(words.unread === true ? { unread: true } : {}),
      },
    );
    log(`the agent was told what the update to ${options.version} asks of an agent account`);
    await persist();
  };

  /**
   * The product took a message that carried a word of the runner's own, of a newer command
   * (ADR-0204) or to keep the product current (ADR-0206): it stands in the agent's
   * conversation, so it is told, and kept so for a runner started after. A message the product
   * never took, one it did not start with or a usage limit refused, leaves the word owed, and
   * the next message carries it.
   */
  const wordsTold = async (message: Carried): Promise<void> => {
    if (
      message.newer === undefined &&
      message.keeps !== true &&
      message.signs === undefined &&
      message.noDay === undefined
    ) {
      return;
    }
    if (
      message.signs !== undefined &&
      signInKept.end !== undefined &&
      sameEnd(signInKept.end, message.signs.end)
    ) {
      // Once a lead for an end (ADR-0261): the leads after it are said as they come. Not kept
      // where the end moved on since, which is a period of its own.
      signInKept = {
        ...signInKept,
        said: Math.min(message.signs.lead, signInKept.said ?? Number.POSITIVE_INFINITY),
      };
    }
    if (message.noDay !== undefined) {
      signInKept = { ...signInKept, day: message.noDay };
    }
    if (message.newer !== undefined) {
      toldNewer = message.newer;
    }
    if (message.keeps === true) {
      // Once for this version of the command, and again in a week.
      productSaid = options.now();
      productUnder = options.version;
      productReported = message.reported ?? productReported;
    }
    await persist();
  };

  /**
   * The product took the oldest message it was handed: on the record now, where it was not
   * written at once, and delivered.
   */
  const take = async (target: OpenSession, begins?: true): Promise<void> => {
    target.took = true;
    unbegun = false;
    const message = told.takes(begins);
    if (message === undefined) {
      return;
    }
    // A turn began with it, or it joined the one under way: also where one before it failed.
    target.turn = true;
    if (!message.written) {
      message.write();
    }
    await account();
    if (message.asks === true) {
      await updateTold(target);
    }
    await wordsTold(message);
    if (message.returns === true && limited !== undefined) {
      limited.taken = true;
    }
  };

  /**
   * The product is not handed these pictures after all: the record of the messages they came
   * with, written once the product took them, says that the agent was not shown them.
   */
  const unshown = (pictures: readonly Picture[]): void => {
    for (const message of told.handed()) {
      message.unshown?.(pictures);
    }
    log(
      `the product was not handed ${pictures.length === 1 ? "a picture" : `${pictures.length} pictures`} it refused: the agent is told what writes ${pictures.length === 1 ? "it" : "them"} where it works`,
    );
  };

  /**
   * A turn is over, for the messages it read where the end says which, and else for the first of
   * the session, as many as it is an end for: the agent is done with what it was sent of them,
   * and what the product was handed of that and did not say it took is taken, on the record where
   * the record does not hold it yet, and delivered. One handed over after the turn ended is no
   * part of it (ADR-0384): it stays handed over, for the product to take or refuse. The end is
   * not `known` where nothing said that the turn is over. Whether it is the end of a turn that an
   * agent back from its usage limit did: no limit stands, or the product said that it took the
   * runner's own try after it, before this end, and that turn is over.
   */
  const settle = async (
    target: OpenSession,
    event: Extract<DriverEvent, { type: "turn_completed" }>,
  ): Promise<boolean> => {
    const isTried = limited === undefined || (limited.handed && limited.taken);
    target.took = true;
    const messages = told.over(event.messages ?? target.given, event.known !== false, event.read);
    for (const message of messages) {
      if (!message.written) {
        message.write();
      }
    }
    await account();
    if (messages.some((message) => message.asks === true)) {
      await updateTold(target);
    }
    for (const message of messages) {
      await wordsTold(message);
    }
    // Taken with the rest, for the turn after this one: whether this turn was the try's own was
    // asked before.
    if (messages.some((message) => message.returns === true) && limited !== undefined) {
      limited.taken = true;
    }
    return (
      isTried &&
      (limited === undefined || !told.going().some((message) => message.returns === true))
    );
  };

  /** How the session stands after a turn of it: one is under way for the runner until the product says what became of what it was handed since. */
  const standsAfter = (target: OpenSession): void => {
    target.turn = told.underWay();
    target.returning = told
      .going()
      .some((message) => message.returns === true || message.cuts === true);
  };

  /**
   * Whether the product took the oldest message it was handed is not known (ADR-0384): its
   * driver lost the call that handed the message over before the product said that a turn
   * began with it. The message is on the record with a line that says so, and its signals are
   * delivered: handed over a second time, an agent that did take them would act on them twice,
   * and nothing here can tell. They are named to the agent with the next message it takes,
   * with the command that reads them, and whoever sent them reads the line. A word of the
   * runner's own that the message carried is owed still, since it is said twice at no cost;
   * and the runner waits a cool-down before it hands anything over by itself, so that a
   * product it cannot reach is not asked without a pause.
   */
  const outcomeUnknown = async (target: OpenSession, what: string): Promise<void> => {
    const lost = told.loses();
    if (lost === undefined) {
      return;
    }
    const { message, numbers, older } = lost;
    if (!message.written) {
      message.write();
    }
    const named = rangesNamed(rangesOf(numbers));
    // Kept as ranges, so that those of one call are one however many they are. Where more
    // ranges stand than the runner keeps, the oldest go: counted from here on, and said.
    const olderSaid = `${older === 1 ? "1 older signal in doubt is" : `${older} older signals in doubt are`} named to the agent no more`;
    record(
      target,
      "error",
      withWhy(
        numbers.length === 0
          ? "Whether the product took what the runner said of its own is not known: the call that handed it over ended before the product said so. The runner says it again with the next message."
          : `Whether the product took what it was sent is not known: ${named}. The call that handed it over ended before the product said so. The runner does not send it again, and tells the agent so with its next message. Whoever sent it says it again where it still matters.${older === 0 ? "" : ` ${olderSaid}, and counted for it: the runner keeps ${MAX_UNSURE_RANGES} ranges of them.`}`,
        what,
      ),
      {
        line: "outcome_unknown",
        ...(numbers.length === 0 ? {} : { numbers: named }),
        ...(older === 0 ? {} : { older }),
      },
    );
    log(
      numbers.length === 0
        ? "whether the product took a word of the runner's own is not known: said again with the next message"
        : `whether the product took ${named} is not known: not sent again, and named to the agent with the next message`,
    );
    if (older > 0) {
      log(`${olderSaid}: more ranges of them stand than the runner keeps`);
    }
    if (message.returns === true && limited !== undefined) {
      limited.handed = false;
      limited.taken = false;
    }
    // A turn is under way still where the product took a message before this one.
    standsAfter(target);
    waits = cooled(waits);
    await account();
    await persist();
  };

  /**
   * The product refused what it was handed, or its turn failed, for another reason than a usage
   * limit that is waited out. One that did not start, or is not signed in, took nothing: what was
   * sent is tried again. So is what waited behind a turn that failed under a desk away, and what
   * that turn began with is not left undone in silence, whatever the agent had said in it. What a
   * reset gave one more try and the product did not start with again is let go: on the record as
   * never read, with a line that says so, and sent no more.
   */
  const hearRefusal = async (
    target: OpenSession,
    { reason, messages: upTo, runs }: Extract<DriverEvent, { type: "cannot_go_on" }>,
  ): Promise<void> => {
    const { messages, gone } = told.refuses(
      { how: reason === "start" || reason === "sign_in" ? "start" : "failed" },
      upTo ?? target.given,
      runs,
    );
    target.turn = told.underWay();
    if (gone.length > 0) {
      for (const message of messages) {
        if (!message.written) {
          message.write(true, (signal) => gone.includes(signal));
        }
      }
      const numbers = gone.map((signal) => `#${signal.number}`).join(", ");
      recordLine(
        target,
        "let_go_after_reset",
        `What the agent was sent before the reset was let go, since the product did not start with it again: ${numbers}. Whoever sent it says it again where it still matters.`,
        { let_go: numbers },
      );
      log(`${numbers} let go: the product did not start with what it was sent, after a reset too`);
    }
    await account();
  };

  /**
   * Hears what the product said as its session was ended. Its words wait in the queue behind
   * whatever ended the session, and are let go there once the session is no longer the open
   * one: a message it said it took then is taken, and not sent again, and the conversation it
   * named is the one to go on with, where that message is. That it began that conversation
   * anew, or put it in fewer words, moves the moment the conversation began as it does in a
   * session that goes on (ADR-0166): the next session goes on with what was said here. The
   * version it said it started as is noted as in one that goes on too (ADR-0206).
   */
  const hearLast = async (target: OpenSession): Promise<void> => {
    let named = false;
    for (const message of queue) {
      if (message.t !== "driver" || message.session !== target) {
        continue;
      }
      const { event } = message;
      if (event.type === "running") {
        named = startsAs(target, event) || named;
      } else if (event.type === "conversation") {
        converses(target, event);
        named = true;
      } else if (event.type === "compacted") {
        summarized();
        named = true;
      } else if (event.type === "unshown") {
        unshown(event.pictures);
      } else if (event.type === "taken") {
        await take(target, event.begins);
      } else if (event.type === "outcome_unknown") {
        // Said as the session ended: on the record as that, and not as never taken (ADR-0384).
        await outcomeUnknown(target, event.what);
      } else if (event.type === "cannot_go_on" && event.exit === undefined && told.remembers) {
        // What the turn began with is not left undone in silence, and what was refused is the
        // runner's to hand over again (ADR-0384): neither is settled by the session's end.
        await hearRefusal(target, event);
      } else if (event.type === "turn_completed") {
        const tried = await settle(target, event);
        if (event.known !== false) {
          record(target, "status", "The turn completed.", turnFacts(event.tokens));
        }
        if (tried) {
          // Done in the time its end took: nothing of it is left to go on with (ADR-0321), but
          // where something was handed over after it.
          target.turn = told.underWay();
          target.reportBy = 0;
          limited = undefined;
        }
      }
    }
    if (named) {
      await persist();
    }
  };

  /**
   * What becomes of what the product was handed and never took, as its session ends
   * (ADR-0131). Sent again, it is not delivered, and the record holds nothing more of it than
   * a line that says so: by the console to the runner started `after` this one, where the
   * runner itself ends; by this runner in the `next` session, where the product had taken
   * nothing of this one, and so had not started. Else it is let go: on the record as never
   * read, which delivers it; what the record holds since it was handed over, to a product that
   * waited for a message, is said in a line not to have been taken. Not of what a turn had
   * begun with before, which waits on (ADR-0384).
   */
  const leave = async (target: OpenSession, how: "after" | "next" | "record"): Promise<void> => {
    const { messages, letGo, again: goesAgain } = told.leaves(how);
    const signals = messages.flatMap((message) => message.signals);
    if (signals.length === 0) {
      return;
    }
    const numbersOf = (some: readonly RestSignal[]): string =>
      some.map((signal) => `#${signal.number}`).join(", ");
    const isLetGo = (signal: RestSignal): boolean => letGo.has(signal.number);
    const again = signals.filter((signal) => goesAgain.includes(signal.number));
    if (again.length > 0) {
      const numbers = numbersOf(again);
      recordLine(
        target,
        "sent_again",
        `The session ended before the product took what it was sent: ${numbers}. It is sent again.`,
        { numbers },
      );
      log(`${numbers} not taken when session ${target.id} ended: sent again`);
    }
    const written = messages
      .filter((message) => message.written)
      .flatMap((message) => message.signals.filter(isLetGo));
    if (written.length > 0) {
      const numbers = numbersOf(written);
      recordLine(
        target,
        "never_taken",
        `The session ended before the product took what it was sent: ${numbers}. Whoever sent it says it again where it still matters.`,
        { numbers },
      );
    }
    for (const message of messages) {
      if (!message.written) {
        message.write(true, isLetGo);
      }
    }
  };

  /**
   * What the transcript says of a signal beside its words: its number and kind, where it came
   * from, and who sent it, by the login, with the agent they sent it through. One shape for
   * every signal, so that whoever reads a session reads who stopped it as who told it.
   */
  const signalData = (signal: RestSignal) => ({
    signal: signal.number,
    kind: signal.kind,
    source: signal.source,
    key: signal.key,
    by: signal.by?.login ?? null,
    agent: signal.agent,
  });

  /** The next cool-down: the first, or twice the one before, up to the most. */
  const cooled = (before: typeof waits): { tries: number; until: number } => {
    const tries = (before?.tries ?? 0) + 1;
    const length = Math.min(timing.coolDownMs * 2 ** (tries - 1), timing.maxCoolDownMs);
    return { tries, until: options.now() + length };
  };

  /**
   * Has the state file hold what the agent was told where that changed, and what is delivered by
   * it, of the signal the runner acted on itself too, a stop or a choice of model say.
   */
  const account = async (signal?: RestSignal): Promise<void> => {
    if (signal !== undefined) {
      told.acts(signal.number);
    }
    if (told.stamp(beside()) !== keptSaved) {
      await persist();
    }
  };

  /** Stops the turn under way through the driver, and says so where it could not. */
  const stopTurn = async (target: OpenSession): Promise<void> => {
    await target.driver.interrupt().catch((error: unknown) => {
      log(`the turn could not be stopped (${codeOf(error)})`);
    });
  };

  /** Whether the account sent a signal itself: a wake it keeps, or a reset of its own. */
  const sentByItself = (signal: RestSignal): boolean =>
    options.account !== undefined && signal.by?.id === options.account;
  /**
   * Whether a signal is tried at once where the agent could not go on: a supervisor's, and what
   * the account sent itself, which is how whoever signed its product in again has it go on
   * (ADR-0145). Not the account's own under a usage limit, which no word of its own lifts: a
   * wake that comes again would be refused each time it comes (ADR-0397).
   */
  const triedAtOnce = (signal: RestSignal): boolean =>
    signal.source === "person" && (limited === undefined || !sentByItself(signal));

  const onSignal = async (signal: RestSignal): Promise<void> => {
    handled = Math.max(handled, signal.number);
    // What a runner before this one was handed and held for the agent is taken from the stream
    // once more for its words alone, whatever its kind, since it was acted on when it first came:
    // but for the account's own reset, which that runner held for its turn to end.
    const how = told.arrives(signal, signal.kind === "reset" && sentByItself(signal));
    if (how === "reset") {
      ownReset = signal;
      settleCut();
      return;
    }
    if (how === "waits") {
      scheduleDeliver();
      return;
    }
    if (how === "passes") {
      await account();
      return;
    }
    const by = signal.by?.name ?? signal.by?.login ?? "a supervisor";
    switch (signal.kind) {
      case "stop": {
        held = true;
        letCutGo("a supervisor stopped it");
        // The account's own reset that waits is let go with the stop (ADR-0154), here and not
        // when the loop next looks: an agent that could not go on is not looked at until it
        // can, and a restart would then begin the new conversation nobody asked it for.
        const reset = ownReset;
        ownReset = undefined;
        if (reset !== undefined) {
          log(`#${reset.number} let go: the agent was stopped before its own reset was taken`);
        }
        const target = session;
        await end("stopped", {
          // On the record behind what the product had not taken, which the stop leaves unread.
          says: () => {
            if (target === undefined) {
              return;
            }
            record(target, "person", signal.text, signalData(signal));
            if (reset !== undefined) {
              recordLine(
                target,
                "own_reset_stopped",
                `The account's own reset #${reset.number} was let go: the agent was stopped before it was taken.`,
                { let_go: `#${reset.number}` },
              );
            }
          },
        });
        await account(signal);
        setState("stopped", "stop");
        return;
      }
      case "restart":
      case "reset": {
        if (signal.kind === "reset" && sentByItself(signal)) {
          // The account's own: taken by the loop once no turn is under way, the one it was
          // sent in among them. Counted as delivered at once and kept by this runner until
          // then, as what the agent never read is: owed, it would hold back the count of every
          // signal taken after it, and a runner started meanwhile would be sent those again,
          // into a conversation that knows nothing of having acted on them. A second stands
          // for the first.
          const earlier = ownReset;
          ownReset = signal;
          if (told.owesCut()) {
            settleCut();
          }
          if (earlier !== undefined && session !== undefined) {
            recordLine(
              session,
              "own_reset_replaced",
              `The account's own reset #${earlier.number} was let go: #${signal.number} stands for it.`,
              { let_go: `#${earlier.number}`, stands: `#${signal.number}` },
            );
          }
          await account(signal);
          await persist();
          return;
        }
        held = false;
        waits = undefined;
        // A supervisor starts it now, whatever a limit said: the product says so again where it still stands.
        limited = undefined;
        letCutGo(`a supervisor ${signal.kind === "reset" ? "reset" : "restarted"} it`);
        await end(signal.kind === "reset" ? "reset" : "restarted");
        if (signal.kind === "reset") {
          const kept = keptAtReset();
          resetBy = {
            by,
            ...(kept ? { kept } : {}),
            ...(signal.text.trim().length > 0 ? { number: signal.number } : {}),
          };
          // What a product was handed and never took is tried once more, in the new
          // conversation: a product that does not start with it again is not sent it a
          // third time, so that no signal stands in the way of every one after it for ever.
          told.triesLast();
        }
        // Its words are the agent's to read, in the first message of the session that follows.
        if (signal.text.trim().length > 0) {
          told.keeps(signal);
        } else {
          await account(signal);
        }
        await persist();
        setState("running", signal.kind === "reset" ? "reset" : "resumed");
        // What was held begins no session of its own (ADR-0214): an act with no words asks the
        // agent to read nothing, and it is counted with what is held once something wakes the
        // agent. A runner started meanwhile acts on it again, which changes nothing: no session
        // is open, and the conversation was let go already where it was a reset.
        if (told.waiting().length > 0) {
          scheduleDeliver();
        }
        return;
      }
      case "set": {
        if (signal.set !== null) {
          settings = signal.set;
        }
        await account(signal);
        if (session !== undefined && !(await session.driver.set(settings))) {
          // Taken when the product starts: the session ends when it is not at work, and the next has it.
          renew = true;
          if (!busy(session, "choice")) {
            await end("restarted");
          }
        }
        push({ t: "heartbeat" });
        return;
      }
      case "interrupt": {
        // A turn of the session open when it was sent is stopped first; anything else just reads the words.
        const sent = Date.parse(signal.at);
        const stops = session?.turn === true && !held && sent >= session.startedAt;
        if (signal.text.trim().length === 0 && signal.attachments.length === 0) {
          // No words of its own: the turn is stopped so that what the agent was sent and has
          // not taken is read now. On the record as who stopped the turn, where one was.
          if (session !== undefined && stops) {
            record(session, "person", "", signalData(signal));
          }
          if (told.owesCut() && session?.turn !== true) {
            // The turn it was to stop is the one that was cut: nothing of it is gone on with,
            // whatever else waits to be read.
            letCutGo("a supervisor interrupted it");
          }
          // Nothing is handed over once the runner is to end for an update: the turn is
          // stopped all the same, and what waits is sent again to the runner started after.
          if (told.waiting().length > 0 && !closing()) {
            // Read now, what waited among it (ADR-0214).
            carry = true;
            if (stops) {
              await deliver("now");
            } else {
              scheduleDeliver();
            }
          } else if (session !== undefined && stops) {
            await stopTurn(session);
          }
          await account(signal);
          return;
        }
        told.keeps(signal);
        if (stops && closing() && session !== undefined) {
          // Its words are not handed to a runner that is to end: the turn is stopped, the
          // runner ends for the update, and the console sends them again to the one after.
          await stopTurn(session);
        } else if (stops) {
          await deliver("now");
        } else {
          scheduleDeliver();
        }
        return;
      }
      default: {
        told.keeps(signal);
        if (signalWaits(signal)) {
          // Held, or handed into a turn under way: the delivery says which (ADR-0214).
          scheduleDeliver();
        } else if (waits !== undefined && triedAtOnce(signal)) {
          await deliver("next");
        } else {
          scheduleDeliver();
        }
      }
    }
  };

  /**
   * The product's usage limit stopped the agent (ADR-0150): nothing goes better before a window
   * of its allowance resets. What the agent was handed and never came to is kept to be handed
   * over again, the state says why and until when, and the runner brings the agent back by
   * itself: at the moment the product named, a little after, or after the cool-down where it
   * named none or one that is past, longer each time the product refuses again.
   */
  const limitReached = async (
    target: OpenSession,
    { until, messages, runs }: Extract<DriverEvent, { type: "cannot_go_on" }>,
    unread: number,
  ): Promise<void> => {
    const now = options.now();
    // Taken by the product and never answered: on the record, and delivered, so kept by this
    // runner alone. Handed over and never taken: not delivered, and owed no word any more.
    const { again } = told.refuses({ how: "limit", unread }, messages ?? target.given, runs);
    standsAfter(target);
    const before = limited;
    // The first refusal, or the refusal of what the runner tried since: one that follows no
    // try of the runner's, a message the product still had on its input say, is the same
    // stretch, and waits no longer for it.
    const tried = before === undefined || before.handed;
    // A moment further off than any window lasts is no moment to wait for: the agent would
    // stand stopped until then with nothing tried, for a number read wrongly.
    const named =
      until !== undefined && until > now && until - now <= MAX_LIMIT_MS ? until : undefined;
    const known = named ?? (tried ? undefined : before.until);
    limited = {
      since: before?.since ?? now,
      until: known,
      handed: false,
      taken: false,
      // What a supervisor said and the limit kept from being read was tried, and refused with
      // the limit itself: it waits for the reset as what was tried ahead of it does.
      tried: new Set([
        ...(before?.tried ?? []),
        ...again.filter((signal) => signal.source === "person").map((signal) => signal.number),
      ]),
    };
    if (tried || waits === undefined || known !== before.until) {
      waits =
        known === undefined
          ? cooled(tried ? waits : undefined)
          : { tries: (waits?.tries ?? 0) + 1, until: known + timing.resetMarginMs };
    }
    const when = known === undefined ? undefined : new Date(known).toISOString();
    // Said once for a stretch: again only where there is something new to say of it.
    if (tried || again.length > 0 || known !== before.until) {
      recordLine(
        target,
        "limit_reached",
        when === undefined
          ? "The product's usage limit stopped the agent, and the product did not say when it resets: what reaches the agent meanwhile is kept, and the runner tries again by itself after a while."
          : `The product's usage limit stopped the agent until ${moment(when)}: what reaches the agent meanwhile is kept, and the runner brings it back then by itself.`,
        { limit: "reached", until: when ?? null, kept: again.length },
      );
      log(
        `the product's usage limit stopped the agent ${when === undefined ? "and names no reset" : `until ${when}`}: tried again at ${new Date(waits.until).toISOString()}, ${again.length} kept to hand over again`,
      );
    }
    await persist();
    setState("failed", "usage_limit");
    scheduleDeliver(waits.until);
  };

  /** The agent answered again after a usage limit, or after it was cut (ADR-0321): it is back, and stands as running. */
  const onAnswered = async (target: OpenSession): Promise<void> => {
    const back = told.cutHanded() ? told.cut() : undefined;
    if (target !== session || (limited === undefined && back === undefined)) {
      return;
    }
    told.answers();
    if (limited !== undefined || waits?.until === back?.until) {
      waits = undefined;
    }
    if (limited !== undefined) {
      limited = undefined;
      await persist();
      log("the agent is back from its usage limit");
    }
    setState("running", "resumed");
    // What stayed kept while a supervisor's signal was tried is the agent's now.
    if (told.waiting().length > 0) {
      scheduleDeliver();
    }
  };

  /**
   * What the product said of its allowance (ADR-0150): the agent is told once for each mark a
   * window reaches, at once, in the open session. After the tool call under way where a turn is
   * under way; in a turn of its own where none is, since sub-agents left at work spend the
   * allowance after the session's own turn ended, and a word kept for the next message may come
   * after the limit. What cannot be said now is not counted as told: it is said at what the
   * product says next.
   */
  const onUsage = async (
    target: OpenSession,
    windows: Extract<DriverEvent, { type: "usage" }>["windows"],
  ): Promise<void> => {
    const looked = usageToTell(windows, usageTold, options.now());
    if (looked.tell.length > 0) {
      if (target.first || limited !== undefined) {
        return;
      }
      if (!(await sayToAgent(target, usageWords(looked.tell, moment)))) {
        return;
      }
      for (const one of looked.tell) {
        const used = one.window.used === undefined ? null : Math.floor(one.window.used * 100);
        const resets =
          one.window.resetsAt === undefined ? null : new Date(one.window.resetsAt).toISOString();
        recordLine(
          target,
          "usage_near",
          `The product's allowance is ${used === null ? "near its limit" : `${used}% used`} in its ${one.window.name} window${resets === null ? "" : `, which resets ${moment(resets)}`}: the agent is told.`,
          { usage: one.window.name, used, resets },
        );
        log(
          `the product's allowance: ${one.window.name} ${used === null ? "near its limit" : `${used}%`}${resets === null ? "" : `, resets ${resets}`}; the agent is told`,
        );
      }
    }
    usageTold = looked.told;
  };

  /**
   * Takes the account's own reset (ADR-0154), once no turn is under way: the open session ends
   * as reset, and the next begins a new conversation with the account's words, at once. It
   * changes nothing of how the agent stands: where a supervisor's stop came meanwhile it is let
   * go, and whoever starts the agent again says with which conversation.
   */
  const beginAnew = async (signal: RestSignal): Promise<void> => {
    if (held) {
      ownReset = undefined;
      log(`#${signal.number} let go: the agent was stopped before its own reset was taken`);
      await account(signal);
      await persist();
      return;
    }
    // Kept as unread until the session is ended: the state is written while it ends.
    await end("reset");
    ownReset = undefined;
    letCutGo("it had reset itself");
    const kept = keptAtReset();
    // Where a supervisor reset the agent meanwhile, the first message says so: the account's
    // words are read under their own header all the same.
    resetBy ??= {
      by: signal.by?.name ?? signal.by?.login ?? "you",
      own: true,
      number: signal.number,
      ...(kept ? { kept } : {}),
    };
    told.keeps(signal);
    await persist();
    setState("running", "reset");
    scheduleDeliver();
  };

  /**
   * What is said of the product's version where the driver was not tried with it (ADR-0182),
   * or nothing: where it was, where the product said no version, and for a driver that names
   * no version it was tried with, a protocol's say, which is held to the protocol and to no
   * build. Said where something went wrong and never as a standing word of the account: a
   * product updates itself every few days and works on, and a line that always stands is read
   * by nobody.
   */
  const untried = ():
    | {
        readonly words: string;
        readonly facts: { readonly version: string; readonly newest: string };
      }
    | undefined => {
    const version = lineOf(productVersion ?? probe.version ?? null);
    const { name, tried } = driver.product;
    const newest = tried.at(-1);
    return version === null || newest === undefined || tried.includes(version)
      ? undefined
      : {
          words: `${name} ${version} is a version the driver was not tried with (the newest it was tried with is ${newest})`,
          facts: { version, newest },
        };
  };

  /**
   * The driver had no reading for something the product wrote (ADR-0182). In the runner's own
   * lines once for a kind in a session, whatever the version. On the record once for a kind,
   * whichever session first met it, and only under a version the driver was not tried with:
   * there it may be why the agent is not heard as it should be, and whoever reads the record
   * for that finds it where it happened.
   */
  const meetsUnknown = async (
    target: OpenSession,
    what: string,
    kind: string | undefined,
  ): Promise<void> => {
    if (target.unknown.has(what)) {
      return;
    }
    target.unknown.set(what, kind);
    const version = untried();
    log(
      `the product wrote ${what}, which the driver does not read${version === undefined ? "" : `; ${version.words}`}`,
    );
    if (version === undefined || unknownSaid.has(what) || unknownSaid.size >= MAX_UNKNOWN_SAID) {
      return;
    }
    unknownSaid.add(what);
    recordLine(
      target,
      "unknown_output",
      `The product wrote ${what}, which the driver does not read: something it says may be missed. ${version.words}. A newer console command may know it.`,
      { unknown: what, ...(kind === undefined ? {} : { type: kind }), ...version.facts },
    );
    await persist();
  };

  /**
   * The product failed, or its session ended as none should: where the driver was not tried
   * with the product's version, the record says that the version may be why (ADR-0182), once
   * in a session, with what the driver had no reading for in it.
   */
  const versionMayBeWhy = (target: OpenSession): void => {
    const version = untried();
    if (version === undefined || target.versionSaid) {
      return;
    }
    target.versionSaid = true;
    const unread = [...target.unknown.keys()];
    const met =
      unread.length === 0
        ? ""
        : ` In this session it wrote what the driver does not read: ${unread.slice(0, MAX_UNKNOWN_NAMED).join("; ")}${unread.length > MAX_UNKNOWN_NAMED ? ", and more" : ""}.`;
    const types = [...target.unknown.values()].filter((kind) => kind !== undefined);
    recordLine(
      target,
      "version_untried",
      `The product's version may be why: ${version.words}.${met} A newer console command may know it.`,
      {
        untried: true,
        ...version.facts,
        ...(unread.length === 0 ? {} : { unread: unread.length }),
        ...(types.length === 0 ? {} : { types: types.slice(0, MAX_UNKNOWN_NAMED).join(", ") }),
      },
    );
    log(`the product's version may be why the agent could not go on: ${version.words}`);
  };

  /**
   * The product did not start (ADR-0206): where the product on the machine is another version
   * than the one it last started as, the record names the change, from which version to which,
   * once in a session, so that whoever reads why the agent stands still can go back to the
   * version that ran. Nothing where this session's product did start, where no version was
   * ever noted, or where the product says none now.
   */
  const changeMayBeWhy = async (target: OpenSession): Promise<void> => {
    const started = lineOf(startedAs ?? null);
    if (target.ran || target.changeSaid || started === null) {
      return;
    }
    const now = lineOf((await driver.probe().catch(() => undefined))?.version ?? null);
    if (now === null || now === started) {
      return;
    }
    target.changeSaid = true;
    const name = lineOf(driver.product.name) ?? "The product";
    recordLine(
      target,
      "product_changed",
      `The product did not start, and its version changed since it last did: ${name} last started as ${started} and is ${now} now. Going back to ${started} is a way to have the agent at work again.`,
      { product: "changed", from: started, to: now },
    );
    log(
      `the product did not start, and its version changed since it last did: from ${started} to ${now}`,
    );
  };

  /**
   * Looks at the product on the machine once the turn in which the agent was told to keep it
   * current is over (ADR-0206): where it is another version than the session runs as, the
   * session ends once nothing goes on in it, and the next one starts the new product, in the
   * same conversation.
   */
  const seeProduct = async (target: OpenSession): Promise<void> => {
    const was = lineOf(productVersion ?? probe.version ?? null);
    const read = await driver.probe().catch(() => undefined);
    const now = lineOf(read?.version ?? null);
    if (read === undefined || was === null || now === null || now === was) {
      return;
    }
    // What the product offers is the new version's to say, and what the console is told of it.
    probe = read;
    productVersion = null;
    renew = true;
    const name = lineOf(driver.product.name) ?? "The product";
    recordLine(
      target,
      "product_updated",
      `The product was updated, from ${name} ${was} to ${now}: this session ends once nothing goes on in it, and the next one starts with the new version, in the same conversation.`,
      { product: "updated", from: was, to: now },
    );
    log(
      `the product on the machine is ${now} now, and the session runs ${was}: it ends once nothing goes on in it, and the next one starts with the new version`,
    );
  };

  /**
   * The secret the product signs in with was set again while a session is open (ADR-0261): the
   * session holds the value it began with, so it ends once nothing goes on in it, and the next
   * one starts with the new one, in the same conversation.
   */
  const signedAnew = (target: OpenSession): void => {
    const now = signedNow();
    if (renew || now === undefined || now === target.signedWith) {
      return;
    }
    renew = true;
    recordLine(
      target,
      "signed_anew",
      "The secret the product signs in with was set again: this session ends once nothing goes on in it, and the next one starts with the new sign-in, in the same conversation.",
    );
    log(
      "the secret the product signs in with was set again: the session ends once nothing goes on in it, and the next one starts with it",
    );
  };

  const onDriver = async (target: OpenSession, event: DriverEvent, unread = 0): Promise<void> => {
    if (target !== session) {
      return;
    }
    switch (event.type) {
      case "running": {
        // What the product does not say of itself stays what the session was started with.
        target.running = {
          model: event.model ?? target.running.model,
          effort: event.effort ?? target.running.effort,
        };
        if (startsAs(target, event)) {
          await persist();
        }
        push({ t: "heartbeat" });
        return;
      }
      case "conversation": {
        converses(target, event);
        await persist();
        if (event.model !== undefined) {
          push({ t: "heartbeat" });
        }
        return;
      }
      case "taken": {
        await take(target, event.begins);
        return;
      }
      case "turn_completed": {
        // The agent is done with everything the end is an end for: what a product did not say
        // it took of that is taken. Whether the turn is one the runner's try after a usage limit
        // began: the product said that it took the message with the word that the agent is back.
        const tried = await settle(target, event);
        // The record says where a turn ends, so that whoever reads it live knows the agent is
        // done, and what the turn read where the product counted it (ADR-0233). A turn whose
        // end nothing said is over in a line of its driver's own, and is not said to have
        // completed (ADR-0383).
        if (event.known !== false) {
          record(target, "status", "The turn completed.", turnFacts(event.tokens));
        }
        if (atWork !== undefined) {
          // The last tool call was the turn's that is over.
          atWork = { ...atWork, call: undefined };
        }
        standsAfter(target);
        // A turn the runner began none of since a usage limit stopped the agent says nothing
        // of the allowance: the turn the limit cut, or one the product began by itself for
        // what a sub-agent left in the background, which the limit refuses in turn. The limit
        // stands, with what is kept for the agent's return and the moment the runner waits
        // for, until the runner's own try: the account is not said to be running, nor shown
        // as at work, while its product takes no request. A turn that ends after the try was
        // handed over and before the product said that it took it is such a turn too: one
        // under way when a supervisor's word was tried ahead of the reset, say.
        if (!tried) {
          return;
        }
        if (limited !== undefined) {
          // The turn the runner's own try began completed: whatever stopped the agent is over.
          limited = undefined;
          await persist();
        }
        if (waits !== undefined || stands.state !== "running") {
          waits = undefined;
          setState("running", "completed");
        }
        if (target.keeps && !told.going().some((message) => message.keeps === true)) {
          target.keeps = false;
          await seeProduct(target);
        }
        if (target.signs && !told.going().some((message) => message.signs !== undefined)) {
          // What the agent did of its sign-in is seen now (ADR-0261): in its store, and by
          // the product's own word.
          target.signs = false;
          await readSecrets();
          await lookAtSignIn();
          signedAnew(target);
        }
        if (renew && !busy(target, "choice")) {
          await end("restarted");
        }
        if (told.waiting().length > 0) {
          scheduleDeliver();
        }
        return;
      }
      case "compacted": {
        summarized();
        await persist();
        return;
      }
      case "usage": {
        noteUsage(usageSeen, event.windows, options.now());
        await onUsage(target, event.windows);
        return;
      }
      case "unknown": {
        await meetsUnknown(target, event.what, event.kind);
        return;
      }
      case "unshown": {
        unshown(event.pictures);
        return;
      }
      case "outcome_unknown": {
        await outcomeUnknown(target, event.what);
        if (told.waiting().length > 0 || goesBack() || limited !== undefined) {
          scheduleDeliver(waits?.until);
        }
        return;
      }
      case "cannot_go_on": {
        // The product's process ended with the agent at work, and nothing says more of why: what
        // it was at is gone on with, once the end is heard (ADR-0321).
        if (event.exit !== undefined && working(target)) {
          target.exit = event.exit;
          return;
        }
        // Reported, and nothing restarted: a supervisor's signal is tried at once, the rest after the cool-down.
        // What was handed over since the driver said so, under a desk away, is a call of its own,
        // which the product takes or refuses by itself.
        target.cannot = true;
        if (event.reason === "usage_limit") {
          await limitReached(target, event, unread);
          return;
        }
        // What the runner tried after a usage limit ended some other way: the limit is not
        // what stops the agent now.
        if (limited?.handed === true) {
          limited = undefined;
          target.returning = false;
          await persist();
        }
        await hearRefusal(target, event);
        waits = cooled(waits);
        setState(event.state, event.reason);
        // The product failed, and no sign-in or model's refusal is why: its version may be.
        if (event.reason === "crashed" || event.reason === "start") {
          versionMayBeWhy(target);
          await changeMayBeWhy(target);
        }
        if (told.waiting().length > 0 || goesBack()) {
          scheduleDeliver(waits.until);
        }
        return;
      }
      case "ended": {
        if (limited === undefined && !target.cannot && working(target)) {
          await productGone(target, event.how);
          return;
        }
        // A product that ended before the agent answered the word that it is back brought it back
        // to nothing: what it was handed with that word is kept, taken or not, and handed over
        // again with the word, as what a limit kept from being read is. Left to the session's
        // end, it would be written as never read, or be over with the turn, and the agent told
        // that nothing reached it meanwhile.
        if (limited?.handed === true) {
          told.refuses({ how: "limit", unread: Number.POSITIVE_INFINITY }, target.given);
        }
        // An end as none should be, which nothing the product said explains: not after a
        // usage limit, a sign-in that ran out or a model's refusal, which say why themselves.
        if (
          event.how === "crashed" &&
          limited === undefined &&
          !["usage_limit", "sign_in", "model_refused"].includes(stands.reason)
        ) {
          versionMayBeWhy(target);
          await changeMayBeWhy(target);
        }
        await end(event.how, { already: true });
        // A product that ended before it answered the word that it is back, or refused it, was
        // not brought back: the word is owed still, at the moment the runner waits for, or
        // after the cool-down where that moment is past, longer each time it ends so.
        if (limited?.handed === true) {
          limited.handed = false;
          limited.taken = false;
          if (waits === undefined || options.now() >= waits.until) {
            waits = cooled(waits);
          }
          scheduleDeliver(waits.until);
          return;
        }
        // At the moment the runner waits for where it waits for one: a word that came between the
        // product's refusal and its end was tried in the session that still stood, and took the
        // moment with it.
        if (told.waiting().length > 0 || goesBack()) {
          scheduleDeliver(waits?.until);
        }
        return;
      }
      default:
    }
  };

  /**
   * The product's process ended with the agent at work, and no word of it or of its driver says
   * why (ADR-0321): the agent was cut, as it is by the end of the runner or the machine, and is
   * brought back the same way. What the product had not taken is handed over again, and what it
   * had is in the conversation, or is handed over again where that does not go on.
   */
  const productGone = async (target: OpenSession, how: "exited" | "crashed"): Promise<void> => {
    const now = options.now();
    // How the agent was at work, as it was noted before its product was gone.
    const mark: WorkFacts = {
      since: now,
      seen: now,
      ...atWork,
      ...ranAway,
      session: target.id,
      turn: target.turn || target.own,
    };
    await leave(target, "next");
    const { exit } = target;
    const detail =
      exit === undefined
        ? undefined
        : exit.signal === null
          ? `with code ${exit.code}`
          : `on ${oneLine(exit.signal, 40)}`;
    log(`the product ended with the agent at work (${detail ?? how})`);
    const noted = settleCut({
      mark,
      by: "product",
      at: now,
      ...(detail === undefined ? {} : { detail }),
    });
    if (noted !== undefined) {
      const { text, data } = lineOfCut(noted);
      record(target, "status", text, data);
    }
    const cut = told.cut();
    if (cut !== undefined) {
      // Said here, on the record of the session itself.
      told.notes({ ...cut, session: undefined });
    }
    if (how === "crashed") {
      versionMayBeWhy(target);
      await changeMayBeWhy(target);
    }
    await persist();
    await end(how, { already: true });
    goOn();
  };

  /** The product as the console is told of it: its version as the product said it last, where that is a line the console takes. */
  const productOf = () => {
    const version = productVersion ?? probe.version ?? null;
    return {
      driver: driver.name,
      name: driver.product.name,
      version: lineOf(version),
      tried: driver.product.tried.includes(version ?? ""),
      ...(driver.tools === undefined ? {} : { tools: driver.tools }),
    };
  };

  /** What the product offers to choose from, as far as the console takes it, and what the driver can do. */
  const offersOf = () => ({
    models: offeredOf(probe.models),
    efforts: offeredOf(probe.efforts),
    steer: driver.can.steer,
    images: driver.can.images,
    resume: driver.can.resume,
  });

  /**
   * What the agent is told of a newer command (ADR-0182), or nothing: the console runs a
   * version newer than the one the runner runs from, within what it takes, and the agent was
   * not told of that version or of a newer one yet: a console that goes back, or two of one
   * deployment that answer in turn, tell nothing again. Said with the next message the agent is
   * handed, ahead of it and under the runner's own header, and to an agent at rest in a message
   * of its own, which wakes it once for that version (ADR-0204): `alone` says that the word is
   * all the message holds. Nothing while the package on the machine is another version
   * already, which the runner ends for by itself. Nothing where the runner installs that
   * version itself (ADR-0220): the agent is told only where it cannot, or could not, and why.
   */
  const newerCommand = (
    alone = false,
  ): { readonly version: string; readonly words: string } | undefined => {
    const seen = options.consoleVersion?.();
    const theirs = parseVersion(seen);
    const own = parseVersion(options.version);
    // An agent whose product works elsewhere (ADR-0381) cannot update a command on this
    // machine: the heartbeat says the version to people, and the runner installs where it can.
    if (away || seen === undefined || theirs === undefined || own === undefined) {
      return undefined;
    }
    const said = parseVersion(toldNewer);
    if (said !== undefined && compareVersions(theirs, said) <= 0) {
      return undefined;
    }
    if (updatedTo !== undefined || seenVersion !== undefined) {
      return undefined;
    }
    const failed = installTried?.version === seen ? installTried.failed : undefined;
    if (installsItself(seen) && failed === undefined) {
      return undefined;
    }
    const install = options.updateCommand?.();
    if (install === undefined || judgeClient(own, theirs).verdict !== "behind") {
      return undefined;
    }
    return {
      version: seen,
      words: `A newer command exists: the console runs ${seen}, and this runner runs from ${options.version}${failed === undefined ? "" : ` and could not install it itself: ${failed}`}. Nothing is refused meanwhile${alone ? ", and you were woken for this alone. Update it" : ". Update it once what you are at allows"}: ${install}\n${UPDATE_FOLLOWS}\n${UPDATE_OTHERWISE}`,
    };
  };

  /**
   * Whether the runner installs this version of the console itself (ADR-0220): it has a way to,
   * the way its command was installed, it sees the package on the machine to take the update
   * from, and the console names three numbers, newer than its own.
   */
  const installsItself = (version: string): boolean => {
    const theirs = parseVersion(version);
    const own = parseVersion(options.version);
    return (
      options.install !== undefined &&
      options.installed !== undefined &&
      PLAIN_VERSION.test(version) &&
      theirs !== undefined &&
      own !== undefined &&
      compareVersions(theirs, own) > 0
    );
  };

  /**
   * The version of the console the runner installs itself now (ADR-0220), or nothing: the
   * console runs a newer one, no install is under way, no update is on the machine already, and
   * that version was not tried within a day.
   */
  const toInstall = (): string | undefined => {
    const seen = options.consoleVersion?.();
    if (
      seen === undefined ||
      !installsItself(seen) ||
      installing !== undefined ||
      updatedTo !== undefined ||
      seenVersion !== undefined
    ) {
      return undefined;
    }
    return installTried?.version === seen && options.now() - installTried.at < timing.installAgainMs
      ? undefined
      : seen;
  };

  /**
   * Begins the runner's own install of a newer command (ADR-0220), apart from its queue: an
   * install takes a while, and signals and heartbeats go on meanwhile. How it ended comes back
   * through the queue. The update itself is taken as one the agent made is (ADR-0101): the
   * runner sees the package on the machine change, and ends once no turn is under way.
   */
  const installNewer = (version: string): void => {
    const installer = options.install;
    if (installer === undefined) {
      return;
    }
    installing = version;
    log(
      `the console runs ${version}, and this runner runs from ${options.version}: the runner installs ${version} itself, the way its command was installed`,
    );
    void installer(version)
      .catch((): { readonly ok: false; readonly why: string } => ({
        ok: false,
        why: "the install could not be begun",
      }))
      .then((ended) => push({ t: "installed", version, ended }));
  };

  /**
   * The runner's own install ended (ADR-0220). One that ended well and left the package on the
   * machine at another version installed it elsewhere, and failed as far as the runner goes.
   * One that failed is said on the runner's output, and to the agent, once, with what installs
   * it: where the console refuses the runner, as a refused runner tells it, and otherwise as the
   * word of a newer command is said, with the next message or by a wake.
   */
  const onInstalled = async (
    version: string,
    ended: { readonly ok: true } | { readonly ok: false; readonly why: string },
  ): Promise<void> => {
    installing = undefined;
    let failed = ended.ok ? undefined : ended.why;
    if (failed === undefined) {
      const now = await options.installed?.().catch(() => undefined);
      if (now !== version) {
        failed = `the package the runner runs from is ${now ?? "of a version that does not read"} still`;
      }
    }
    installTried = { version, at: options.now(), failed };
    if (failed === undefined) {
      log(
        `the runner installed ${version} of its command: it ends once no turn is under way, to be started again with it`,
      );
      return;
    }
    log(`the runner could not install ${version} of its command: ${failed}`);
    if (refused && !tooOldSaid) {
      await tooOld(failed);
    }
  };

  /**
   * Says that the console refuses this runner as too old (ADR-0101): on the runner's output,
   * with what installs the console's version, and once to the agent in the open session, with
   * that and why the runner did not install it itself where it tried.
   */
  const tooOld = async (failed?: string): Promise<void> => {
    tooOldSaid = true;
    const install = options.updateCommand?.();
    log(
      `the console no longer takes this version of the command: ${refusal}${install === undefined ? "" : ` What installs it: ${install}`}`,
    );
    // The agent is told, once: what installs the version the console takes, which the runner
    // then sees and starts again for; and whom to tell where it cannot. Not one whose product
    // works elsewhere (ADR-0381), which can install nothing on this machine.
    if (session !== undefined && !session.first && !away) {
      const target = session;
      const itself =
        failed === undefined ? "" : ` The runner could not install it itself: ${failed}.`;
      const update = install === undefined ? "" : ` Update it: ${install}\n${UPDATE_FOLLOWS}`;
      // Not told where it could not be: the runner's own line above says it to whoever reads
      // its output.
      await sayToAgent(
        target,
        `The console no longer takes this version of the command the runner runs from, and hands you nothing until it is updated.${itself}${update}\n${UPDATE_OTHERWISE}`,
      );
    }
  };

  /**
   * Says something of the runner's own to the agent, in the open session, under a header that
   * carries the session's mark: read after the tool call under way. The agent has a turn's work
   * in it, so it is counted as a turn, and what the runner does between two turns, an update or
   * a `runner.json` taken, waits for that turn to end. What the product says it took then is
   * this message, which the record holds nothing of, and not the message of a signal that waits
   * behind it. Whether it was said.
   */
  const sayToAgent = async (target: OpenSession, words: string): Promise<boolean> => {
    await begins(target.id);
    target.cannot = false;
    target.given += 1;
    try {
      await target.driver.send({
        text: `[console ${target.mark} · runner]\n${words}`,
        images: [],
        priority: "next",
      });
      target.turn = true;
      told.hands({
        nth: target.given,
        written: true,
        write: () => undefined,
        signals: [],
      });
      return true;
    } catch {
      target.given -= 1;
      return false;
    }
  };

  /** The wake sources as the console is told of them: each by its name, how it stands, since when and why. */
  const sourcesOf = () =>
    [...sources].map(([name, one]) => {
      const why = lineOf(one.why);
      // What a source gathers is said while it listens: one that does not gathers nothing new.
      const gathering = one.state === "connected" ? gatherings.get(name) : undefined;
      // Held to what the console takes, so that a count past it costs the account no heartbeat.
      const counted = (count: number): number =>
        Number.isFinite(count)
          ? Math.max(0, Math.min(MAX_RUNNER_GATHER_COUNT, Math.trunc(count)))
          : 0;
      const at = gathering?.at;
      // What outsiders wrote there in a day is said while the source listens, as counts and
      // the accounts that wrote most, each held to what the console takes.
      const outside = one.state === "connected" ? outsides.get(name) : undefined;
      const tally = (count: number): number =>
        Number.isFinite(count) ? Math.max(0, Math.min(9_999_999, Math.trunc(count))) : 0;
      return {
        name,
        state: one.state,
        since: new Date(one.since).toISOString(),
        ...(why === null ? {} : { why }),
        ...(one.reason === undefined ? {} : { reason: one.reason }),
        ...(one.places === undefined ? {} : { places: [...one.places] }),
        ...(gathering === undefined
          ? {}
          : {
              gathering: {
                token: gathering.reads,
                waiting: counted(gathering.waiting),
                refused: counted(gathering.refused),
                at:
                  at === undefined || !Number.isFinite(at) || Math.abs(at) > 8.64e15
                    ? null
                    : new Date(at).toISOString(),
              },
            }),
        ...(outside === undefined ||
        !Number.isFinite(outside.day) ||
        Math.abs(outside.day) > 8.64e15
          ? {}
          : {
              outside: {
                day: new Date(outside.day).toISOString(),
                messages: tally(outside.messages),
                wakes: tally(outside.wakes),
                left: tally(outside.left),
                waiting: tally(outside.waiting),
                most: outside.most
                  .filter((each) => WRITER_NAMED.test(each.writer))
                  .slice(0, MAX_RUNNER_OUTSIDE_NAMED)
                  .map((each) => ({ writer: each.writer, messages: tally(each.messages) })),
              },
            }),
      };
    });

  /** Notes how a wake source stands, and has the console told at once where that is news. */
  const sourceStands = (
    name: string,
    state: "connected" | "waiting" | "failing",
    why?: string,
    said?: unknown,
    of?: readonly WakePlace[],
  ): void => {
    // A source may be anyone's module: a name that is none of the reasons is left out, and a
    // place whose name does not read as one.
    const reasonOf = (word: unknown) => WAKE_SOURCE_REASONS.find((one) => one === word);
    const reason = reasonOf(said);
    const places = of
      ?.filter((one) => WAKE_PLACE.test(one.name))
      .slice(0, MAX_RUNNER_PLACES)
      .map((one): WakePlace => {
        const why = reasonOf(one.reason);
        return {
          name: one.name,
          state: one.state === "connected" ? "connected" : "waiting",
          ...(why === undefined ? {} : { reason: why }),
        };
      });
    const before = sources.get(name);
    if (
      before?.state === state &&
      before.why === why &&
      before.reason === reason &&
      JSON.stringify(before.places) === JSON.stringify(places)
    ) {
      return;
    }
    sources.set(name, { state, since: options.now(), why, reason, places });
    if (!stopped) {
      push({ t: "heartbeat" });
    }
  };

  /**
   * Whether the agent is thinking over what a wake source raised (ADR-0170): the turn a wake
   * of that source's was handed over in is under way, or one is on its way to the agent, a
   * message the source took and reads for, a wake raised and not back on the stream yet, or
   * one waiting to be handed over. What waits is nothing the agent thinks over while nothing
   * is handed over at all, a supervisor's stop standing or the agent unable to go on.
   */
  const thinksOf = (name: string, now: number): boolean => {
    const own = (signal: RestSignal): boolean =>
      signal.kind === "wake" &&
      signal.source === "messenger" &&
      signal.key?.startsWith(`${name}:`) === true;
    if (session?.turn === true && told.atHand().some(own)) {
      return true;
    }
    if (held || waits !== undefined) {
      return false;
    }
    const raised = raising.get(name);
    for (const one of raised ?? []) {
      // Back on the stream, and among what waits from then on; or never to come, for all the
      // runner waits for it.
      if ((one.number !== undefined && one.number <= handled) || now - one.at >= RAISED_MS) {
        raised?.delete(one);
      }
    }
    // What is held for the agent (ADR-0214) it does not think over.
    return (
      (raised?.size ?? 0) > 0 ||
      told.waiting().some((signal) => own(signal) && !signalWaits(signal))
    );
  };

  /**
   * How the agent stands to whoever waits for it at a wake source (ADR-0170). Its usage limit
   * first, until the moment the product named where it named one: nothing is answered before
   * it, whatever else goes on, and past it the runner brings the agent back in a turn as any
   * other. Then that it has been at work for longer than the settings give a turn, whatever
   * woke it; then that it thinks over what this source raised.
   */
  const statusFor = (name: string, now: number): AgentStatus => {
    if (limited !== undefined && (limited.until === undefined || now < limited.until)) {
      return limited.until === undefined
        ? { state: "limited" }
        : { state: "limited", until: limited.until };
    }
    if (
      atWork !== undefined &&
      shownAs !== false &&
      now - atWork.since >= (shownAs.after ?? STATUS_AFTER) * 1000
    ) {
      return { state: "working" };
    }
    return { state: thinksOf(name, now) ? "thinking" : "idle" };
  };

  /**
   * A moment as a status says one: the hour and the minute in the workspace's zone, and with
   * its day where it is most of a day away; in UTC, and said so, where no zone is known. Read
   * of the zone's own clock, never of how the command prints a moment, which says no more than
   * its own reader needs.
   */
  const statusTime = (at: number): string => {
    if (at - options.now() < FAR_MS) {
      return options.time(new Date(at).toISOString());
    }
    const clock = new Date(wallClockIn(options.zone ?? "UTC", new Date(at))).toISOString();
    return `${clock.slice(5, 10)} ${clock.slice(11, 16)}${options.zone === undefined ? " UTC" : ""}`;
  };

  /** Says to a wake source how the agent stands. What the source cannot show costs the agent nothing. */
  const say = (
    one: { readonly source: WakeSource; readonly host: WakeHost },
    status: AgentStatus,
    signal: AbortSignal,
  ): Promise<void> =>
    Promise.resolve()
      .then(() =>
        one.source.show?.(one.host, status, {
          words: shownAs === false ? {} : shownAs,
          language: options.language,
          now: options.now,
          time: statusTime,
          signal,
        }),
      )
      .catch((error: unknown) => {
        sayOnce(
          `status ${one.source.name}`,
          `the wake source ${one.source.name} could not show how the agent stands (${codeOf(error)})`,
        );
      });

  /**
   * Has the wake sources show how the agent stands (ADR-0170): each is said when that changed,
   * and again every heartbeat while it stands, so that a source keeps what it shows from
   * lapsing. Nothing is said where the settings turned it off.
   */
  const showStatus = (): void => {
    if (shownAs === false) {
      return;
    }
    const now = options.now();
    for (const [name, one] of shows) {
      const status = statusFor(name, now);
      const word = `${status.state} ${status.state === "limited" ? (status.until ?? "") : ""}`;
      if (word === one.said && now - one.at < timing.heartbeatMs) {
        continue;
      }
      one.said = word;
      one.at = now;
      void say(one, status, abort.signal);
    }
  };

  /**
   * The last thing the sources are said: nothing to show, as the runner ends, so that what they
   * showed is taken back. Waited for a few seconds and no longer: a messenger that does not
   * answer holds no runner's end, and what stays there ends by itself.
   */
  const showLast = async (): Promise<void> => {
    if (shownAs === false || shows.size === 0) {
      return;
    }
    const ending = new AbortController();
    const over = new Promise<void>((resolve) => {
      ending.signal.addEventListener("abort", () => resolve(), { once: true });
    });
    const timer = setTimeout(() => ending.abort(), SHOWN_END_MS);
    await Promise.race([
      Promise.all([...shows.values()].map((one) => say(one, LAST_STATUS, ending.signal))),
      over,
    ]);
    clearTimeout(timer);
    ending.abort();
  };

  /**
   * What was cut and is gone on with later (ADR-0321), where nothing runs until then: not at the
   * first cut, a few seconds long, nor where something else has the agent wait.
   */
  const waitsCut = (): (CutFacts & { readonly until: number }) | undefined => {
    const cut = told.cut();
    return stands.state === "running" &&
      goesBack() &&
      limited === undefined &&
      cut?.until !== undefined &&
      cut.until > options.now()
      ? { ...cut, until: cut.until }
      : undefined;
  };

  /** How the agent stands in one line, as a heartbeat says it: said at once where it changed. */
  const standing = (): string =>
    `${stands.state} ${waitsCut() === undefined ? stands.reason : "was_cut"} ${session?.id ?? ""}`;

  /**
   * Why the agent stands as it does, and until when where the runner knows: when its usage
   * limit resets, or when it goes on with what was cut. With it, when the runner said so.
   */
  const saidOfState = (): {
    reason: AgentStateReason;
    until?: string | null;
    reasonAt: string;
  } => {
    const waited = waitsCut();
    // A moment kept by a runner before this one is taken as it reads; one that is no moment is now.
    const from = waited?.at ?? stands.at;
    const at = Number.isFinite(from) && Math.abs(from) <= 8.64e15 ? from : options.now();
    const reasonAt = new Date(at).toISOString();
    if (waited !== undefined) {
      return { reason: "was_cut", until: new Date(waited.until).toISOString(), reasonAt };
    }
    if (stands.reason !== "usage_limit") {
      return { reason: stands.reason, reasonAt };
    }
    return {
      reason: stands.reason,
      until: limited?.until === undefined ? null : new Date(limited.until).toISOString(),
      reasonAt,
    };
  };

  const beat = async (): Promise<void> => {
    const now = standing();
    said = now;
    try {
      const answer = await client.runnerHeartbeat({
        state: stands.state,
        ...saidOfState(),
        delivered: told.delivered(),
        session: session?.id ?? null,
        machine: options.machine,
        runner: options.version,
        product: productOf(),
        offers: offersOf(),
        // What the product says it runs with, where the console takes the name; nothing where
        // it would refuse it, so that one name does not cost the account its heartbeat.
        running: {
          model: choiceOf(session?.running.model),
          effort: choiceOf(session?.running.effort),
        },
        sources: sourcesOf(),
        usage: usageSaid(usageSeen, options.now()),
        signIn: signInSaid(),
        ...(options.kept === undefined ? {} : { kept: options.kept }),
        // The jobs the runner runs by itself (ADR-0295): left out where the desk names none,
        // which the console keeps as none.
        ...(jobs === undefined ? {} : { jobs: jobs.said() }),
        ...(load === undefined ? {} : { load }),
      });
      settings = answer.settings;
      listensCounted(answer.listens);
      settingsSaid = answer.settingsRevision;
      anothers ||= answer.elsewhere === true;
      tooOldSaid = false;
      refused = false;
      sayOver("heartbeat", "the console takes the heartbeat again");
      if (sentMeanwhile === undefined) {
        sentMeanwhile = answer.latest;
        awaitStream(2 * timing.reconnectMs);
      }
      await noteCut();
      // A stop that stands at the console and that this runner did not see: it was sent before
      // the runner started. One still on its way down the stream is acted on when it arrives,
      // with its words.
      if (answer.state === "stopped" && !held && answer.latest <= handled) {
        held = true;
        letCutGo("a supervisor stopped it");
        await end("stopped");
        stands = { state: "stopped", reason: "stop", at: options.now() };
      }
    } catch (error) {
      if (stopped) {
        return;
      }
      if (error instanceof ApiError && error.code === "client.outdated") {
        refused = true;
        refusal = error.message;
        // The runner installs the console's version itself where it can (ADR-0220), and says
        // so only where that fails; a version it could not install within a day is said as
        // before, with why.
        const version = toInstall();
        if (version !== undefined) {
          installNewer(version);
          return;
        }
        // Nothing while an install is under way, or an update is on the machine, which the
        // runner ends for by itself.
        const seen = options.consoleVersion?.();
        const tried =
          seen !== undefined && installTried?.version === seen ? installTried : undefined;
        if (
          !tooOldSaid &&
          installing === undefined &&
          updatedTo === undefined &&
          seenVersion === undefined &&
          (tried === undefined || tried.failed !== undefined)
        ) {
          await tooOld(tried?.failed);
        }
        return;
      }
      sayOnce("heartbeat", `the console did not take the heartbeat (${codeOf(error)})`);
    }
  };

  /**
   * Looks whether the package the runner runs from was updated (ADR-0101). A version is taken
   * once it was seen twice, a heartbeat's interval apart, so that an install under way has put
   * its last file down by the time the runner is started again.
   */
  const lookForUpdate = async (): Promise<void> => {
    // The runner's own install is looked at once it ended (ADR-0220): a manifest it wrote
    // before its last file is no update yet.
    if (options.installed === undefined || updatedTo !== undefined || installing !== undefined) {
      return;
    }
    const now = await options.installed().catch(() => undefined);
    if (now === undefined || now === options.version) {
      seenVersion = undefined;
      return;
    }
    if (seenVersion !== now) {
      seenVersion = now;
      seenAt = options.now();
      return;
    }
    // A heartbeat is said at every change of state too: two looks a moment apart are one
    // sighting, and the second counts a heartbeat's interval after the first, less what a
    // timer may be early by.
    if (options.now() - seenAt < timing.heartbeatMs - Math.min(1000, timing.heartbeatMs / 2)) {
      return;
    }
    updatedTo = now;
    log(
      `the command the runner runs from is ${now} now, and was ${options.version} when the runner started: the runner ends once no turn is under way, to be started again`,
    );
  };

  /**
   * Looks whether the desk's `runner.json` is another than the one the runner was started with
   * (ADR-0144). How it stands is taken once it was seen the same way twice, a heartbeat's
   * interval apart, so that a file being written is not read halfway. One that reads has the
   * runner end between two turns, for whoever started it to start the next with the file as it
   * is; the look goes on until then, and a file put back, or one that stopped reading, ends
   * nothing. One that does not read changes nothing: the runner goes on with what it has, and
   * the agent, whose file it is, is told what is wrong with it, once for each thing that is,
   * in the session that is open or in the next one.
   */
  const lookForChange = async (): Promise<void> => {
    if (options.reconfigured === undefined || changedIs === "elsewhere") {
      return;
    }
    const read = await options
      .reconfigured({ settings: settingsSaid, elsewhere: anothers })
      .catch(() => "same" as const);
    if (read === "elsewhere") {
      // The messenger hands a message to one of the connections an account has there, and the
      // other runner's is one of them: this one's is ended now, whatever turn is under way.
      changedIs = "elsewhere";
      reconfigure = true;
      sourcesOver.abort();
      log(
        "the account is another runner's by now: this one listens at no messenger any more, and ends once no turn is under way",
      );
      return;
    }
    if (read === "same") {
      if (reconfigure) {
        log(
          changedIs === "settings"
            ? "the account's settings are as the runner was started with them again: the runner goes on"
            : "runner.json is as the runner was started with it again: the runner goes on",
        );
      }
      sighted = undefined;
      reconfigure = false;
      toldOf = undefined;
      sayOver(
        "config",
        changedIs === "settings"
          ? "the account's settings are as the runner was started with them again"
          : "runner.json is as the runner was started with it again",
      );
      return;
    }
    // The account's settings alone changed (ADR-0385): taken as a file that changed is.
    const ofSettings = read === "settings" || (typeof read === "object" && read.of === "settings");
    const now = read === "settings" || read === "left" ? "changed" : read;
    const is = ofSettings ? "settings" : read === "left" ? "left" : "change";
    const same =
      sighted !== undefined &&
      is === changedIs &&
      (now === "changed"
        ? sighted.what === "changed"
        : sighted.what !== "changed" && sighted.what.problem === now.problem);
    changedIs = is;
    // The account's settings are said whole or not at all (ADR-0385), and so is what was left:
    // that they changed is taken at the first sight of it, since nothing of them is read halfway,
    // as a file that is being written is.
    const whole = is !== "change" && now === "changed";
    if (!same) {
      // Another state than the one before: counted from now, and nothing ends for the old one.
      sighted = { what: now, at: options.now() };
      if (!whole) {
        reconfigure = false;
        return;
      }
    }
    const since = sighted?.at ?? options.now();
    if (
      !whole &&
      options.now() - since < timing.heartbeatMs - Math.min(1000, timing.heartbeatMs / 2)
    ) {
      return;
    }
    if (now === "changed") {
      if (!reconfigure) {
        reconfigure = true;
        log(
          is === "left"
            ? "what another runner of the account had put by was left since the runner started: the runner ends once no turn is under way, and starts again with it"
            : ofSettings
              ? "the account's settings at the console changed since the runner started: the runner ends once no turn is under way, and starts again with them"
              : "runner.json changed since the runner started: the runner ends once no turn is under way, and starts again with it",
        );
      }
      return;
    }
    sayOnce(
      "config",
      ofSettings
        ? `${now.problem}: the runner goes on with the settings it was started with`
        : `${now.problem}: the runner goes on with the runner.json it was started with`,
    );
    // Told once it can be: a session that opens later is told then. Not an agent whose
    // product works elsewhere (ADR-0381): the file that does not read is the one on this machine.
    if (!away && toldOf !== now.problem && session !== undefined && !session.first) {
      const said = await sayToAgent(
        session,
        ofSettings
          ? `Your settings at the console are not ones this runner can run with: ${now.problem}. The runner goes on with those it was started with. Put them right (${lineToRun("console agent settings")}), and the runner takes them by itself once your turn is over.`
          : `The desk's runner.json does not read: ${now.problem}. The runner goes on with the one it was started with. Put the file right, and the runner takes it by itself once your turn is over.`,
      );
      if (said) {
        toldOf = now.problem;
      }
    }
  };

  /**
   * The jobs the desk's `runner.json` names (ADR-0295), run beside whatever the runner does: a
   * run is handed what a session is handed of the account's store as its environment, and no
   * file; what it wrote leaves the machine in its wake alone, the store's values taken out.
   * The wake is raised as the account's own, under the job's name, and is held to what the
   * console takes of those within an hour. None is run while a supervisor's stop stands.
   */
  let jobWakesHeld: { readonly until: number; readonly pause: number } | undefined;
  const jobs =
    options.jobs === undefined || config.jobs === undefined || config.jobs.length === 0
      ? undefined
      : createJobs({
          jobs: config.jobs,
          run: options.jobs.run,
          cwd: options.cwd,
          env: () => {
            const env: Record<string, string> = {};
            for (const [variable, name] of Object.entries(config.secrets.env)) {
              const value = secretValues.get(name);
              if (value !== undefined) {
                env[variable] = value;
              }
            }
            return { ...env, ...options.sessionEnv };
          },
          redact: () => redact,
          raise: async (key, text) => {
            if (client.raiseOwnWake === undefined) {
              sayOnce("job wakes", "this runner's client raises no wake for a job");
              return "later";
            }
            if (jobWakesHeld !== undefined && options.now() < jobWakesHeld.until) {
              return "later";
            }
            try {
              await client.raiseOwnWake({ key, text });
            } catch (error) {
              if (stopped) {
                return "later";
              }
              // Refused however often it is raised: the job raises it without what the run wrote.
              if (codeOf(error) === "secret.in_words") {
                return "refused";
              }
              if (codeOf(error) === "signal.too_many") {
                const pause = heldFor(jobWakesHeld);
                jobWakesHeld = { until: options.now() + pause, pause };
                sayOnce(
                  "job wakes",
                  "the console takes no more wakes of the account's own within the hour (signal.too_many); what its jobs raise waits for a while",
                );
              } else {
                sayOnce(
                  "job wakes",
                  `the console did not take the wake of a job (${codeOf(error)}); it is raised again`,
                );
              }
              return "later";
            }
            jobWakesHeld = undefined;
            sayOver("job wakes", "the console takes the wakes of the runner's jobs again");
            return "taken";
          },
          paused: () => held,
          now: options.now,
          moment,
          log,
          raiseAgainMs: timing.holdMs,
          kept: options.jobs.kept,
        });

  /**
   * Waits so long, or until the runner stops. A wait that is over leaves nothing on the signal:
   * a wake source waits on the one signal every few seconds for as long as it listens.
   */
  const pause = (ms: number, signal: AbortSignal = abort.signal): Promise<void> =>
    new Promise<void>((resolve) => {
      if (signal.aborted) {
        // At once, and still after whatever else is due: a wake source that asks for one wait
        // after another past its end would otherwise leave the runner no moment to end in.
        setImmediate(resolve);
        return;
      }
      const over = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", over);
        resolve();
      };
      const timer = setTimeout(over, ms);
      signal.addEventListener("abort", over, { once: true });
    });

  /**
   * Where the account listens by its own word (ADR-0190, ADR-0216), as the console keeps it,
   * with how many times it was said anew: read when the runner starts, and again when a
   * heartbeat's answer counts another saying. Nothing until it was read. The channels a
   * `runner.json` of before names say nothing any more: no conversation is heard whole.
   */
  let listens: RestListens | undefined;
  let listensRead: Promise<void> | undefined;
  const counted = (count: number, what: string): string =>
    `${count} ${what}${count === 1 ? "" : "s"}`;
  /** Whose words were removed at the console, where it says nobody's were: one list, so that a source goes through it once. */
  const NOBODY: readonly WakeWriterRemoved[] = [];
  /** What each source was last handed of them, by its name, with the reading it was made of. */
  const listensBy = new Map<
    string,
    { readonly of: RestListens | undefined; readonly places: readonly WakeListen[] }
  >();
  const readListens = (): Promise<void> => {
    if (client.listens === undefined) {
      return Promise.resolve();
    }
    listensRead ??= client
      .listens("me", abort.signal)
      .then(
        (read) => {
          const said = listens !== undefined && read.revision !== listens.revision;
          listens = read;
          if (said) {
            log(
              `what the account says of where it listens and whom it hears was read again: ${counted(read.items.length, "place")}, ${counted(read.writers?.length ?? 0, "writer")}`,
            );
          }
        },
        (error: unknown) => {
          if (!stopped) {
            log(`where the account listens could not be read (${codeOf(error)})`);
          }
        },
      )
      .finally(() => {
        listensRead = undefined;
      });
    return listensRead;
  };
  /** A heartbeat's answer counts how many times the account said where it listens: read again where the number is another. */
  const listensCounted = (revision: number): void => {
    if (revision !== listens?.revision) {
      void readListens();
    }
  };
  /** The places of one source among them, as that source spells its places. */
  const listensOf = (source: WakeSource): readonly WakeListen[] => {
    const handed = listensBy.get(source.name);
    if (handed !== undefined && handed.of === listens) {
      return handed.places;
    }
    const places: readonly WakeListen[] =
      listens === undefined
        ? []
        : listens.items.flatMap((item) => {
            const place = item.source === source.name ? source.place?.(item.place) : undefined;
            const at = Date.parse(item.at);
            return place === undefined
              ? []
              : [{ ...place, off: item.off, at: Number.isNaN(at) ? 0 : at }];
          });
    listensBy.set(source.name, { of: listens, places });
    return places;
  };

  /** What each source was last handed of the account's words of writers, by its name, with the reading it was made of. */
  const writersBy = new Map<
    string,
    { readonly of: RestListens | undefined; readonly words: readonly WakeWriterWord[] }
  >();
  /** What the account said of writers at one source's messenger (ADR-0355), as that source spells an account. */
  const writerWordsOf = (source: WakeSource): readonly WakeWriterWord[] => {
    const handed = writersBy.get(source.name);
    if (handed !== undefined && handed.of === listens) {
      return handed.words;
    }
    const words: readonly WakeWriterWord[] = (listens?.writers ?? []).flatMap((item) => {
      const writer =
        item.source !== source.name
          ? undefined
          : item.writer === UNKNOWN_WRITERS
            ? item.writer
            : source.writer?.(item.writer);
      // A way of taking a writer this version does not know is no word: who wrote decides.
      const how = WRITER_HOWS.find((one) => one === item.how);
      const at = Date.parse(item.at);
      return writer === undefined || how === undefined
        ? []
        : [{ writer, how, at: Number.isNaN(at) ? 0 : at }];
    });
    writersBy.set(source.name, { of: listens, words });
    return words;
  };

  /** What the wake sources have on their way to the console, and the wait for them as the runner ends. */
  const ending = sourcesEnd({
    quietMs: timing.sourcesEndMs,
    answerMs: timing.sourcesAnswerMs,
    markMs: SOURCES_MARK_MS,
  });
  /**
   * The wakes raised here that carry a word of somebody outside (ADR-0373), as their source says
   * of who wrote (`RaisedPart`), the latest so many: by the number the console gave each, and by
   * the key alone until it said one, since the stream may bring a wake back before that. The
   * console is told nothing of it, so of one that a runner before this one raised nothing is known.
   */
  const outsideRaised = new Set<{ readonly key: string; number: number | undefined }>();
  const ofOutsider = (signal: Pick<RestSignal, "key" | "number">): boolean =>
    [...outsideRaised].some((one) =>
      one.number === undefined ? one.key === signal.key : one.number === signal.number,
    );
  /** Who wrote, of the account's other consoles (ADR-0394). */
  const elsewhere = askingElsewhere(
    async () => (await options.wakes?.consoles?.()) ?? [],
    options.now,
    (place) => listensOf(consolesOf).some((word) => word.off && word.conversation === place),
  );

  /**
   * Keeps a wake source listening for as long as the runner runs: started again when it ends,
   * soon where it held for a while, and after longer and longer where it keeps ending at once.
   * What it raises goes to the console, and comes back in order on the runner's own stream.
   * One that is `unsaid` stands nowhere until it says how it does.
   */
  const keepSource = async (source: WakeSource, unsaid = false): Promise<void> => {
    const wakes = options.wakes;
    if (source.run === undefined || wakes === undefined) {
      return;
    }
    // What the source kept under a runner before this one, where the machine keeps it
    // (ADR-0166): the ids and the moments of what it brought, so that a runner started again
    // says nothing a second time. What does not read is nothing kept.
    const kept = new Kept();
    try {
      for (const [name, value] of (await wakes.kept?.load(source.name)) ?? []) {
        kept.set(name, value);
      }
    } catch {
      log(`what the wake source ${source.name} kept could not be read; it begins with nothing`);
    }
    kept.changed = false;
    keeps.set(source.name, kept);
    const host: WakeHost = {
      secret: async (name) => secretValues.get(name),
      listens: () => listensOf(source),
      // What the account said of writers (ADR-0355), and what the desk says of what outsiders
      // cost (ADR-0354), each the source's own where the desk says nothing.
      writerWords: () => writerWordsOf(source),
      // Whose words were removed at the console (ADR-0357): nothing said until it was read.
      removedWriters: () => (listens === undefined ? undefined : (listens.removed ?? NOBODY)),
      ...(config.gather?.outsiders === undefined
        ? {}
        : {
            outsiders: () => {
              const said = config.gather?.outsiders;
              return {
                ...(said?.every === undefined ? {} : { every: said.every * 60_000 }),
                ...(said?.hour === undefined ? {} : { hour: said.hour }),
                ...(said?.day === undefined ? {} : { day: said.day }),
              };
            },
          }),
      // Whether a turn is under way, which an outsider's word does not break into, and
      // whether a wake of a key waits to be handed to the agent still.
      atWork: () => session?.turn === true,
      holds: (key) => told.waiting().some((signal) => signal.kind === "wake" && signal.key === key),
      outside: (said) => {
        outsides.set(source.name, { ...said });
      },
      raise: async (raised) => {
        // The console takes so many wakes a runner raises itself within an hour (ADR-0132):
        // past that, what the sources raise is let go for a while, longer each time, and said
        // once, so that a source that repeats itself costs the console nothing more.
        if (wakesHeld !== undefined && options.now() < wakesHeld.until) {
          return false;
        }
        // Written in parts whatever the source handed over (ADR-0163): its own lines apart from
        // what someone else wrote, and a text with no line of the source's as words whole, so
        // that no word of a message reads as a line of the source's when the signal returns.
        const parts = "parts" in raised ? raised.parts : [{ words: raised.text }];
        // Cleaned once more as it is now, cut and put together: the console takes a wake whole or
        // not at all, and none is lost for one character that does not show (ADR-0358).
        const text = withoutForbiddenCodePoints(wakeTextOf(parts), "text");
        // On its way to the agent from here, which the source shows (ADR-0170): until the
        // stream brings it back, or the console did not take it.
        const underWay: { readonly at: number; number: number | undefined } = {
          at: options.now(),
          number: undefined,
        };
        const others = raising.get(source.name) ?? new Set();
        const outsider: { readonly key: string; number: number | undefined } | undefined =
          parts.some((part) => "outside" in part && part.outside)
            ? { key: raised.key, number: undefined }
            : undefined;
        if (outsider !== undefined) {
          outsideRaised.add(outsider);
          for (const oldest of outsideRaised) {
            if (outsideRaised.size <= OUTSIDE_RAISED_MOST) {
              break;
            }
            outsideRaised.delete(oldest);
          }
        }
        const notRaised = (): void => {
          others.delete(underWay);
          if (outsider !== undefined) {
            outsideRaised.delete(outsider);
          }
        };
        // One that waits is on its way to nobody's turn (ADR-0214): nothing is shown for it.
        if (raised.waits !== true) {
          raising.set(source.name, others.add(underWay));
          push({ t: "shown" });
        }
        try {
          const taken = await ending.taking(source.name, () =>
            client.raiseWake({
              source: "messenger",
              key: raised.key,
              text,
              // Said where the wake waits, and left out where it wakes (ADR-0214).
              ...(raised.waits === true ? { waits: true } : {}),
            }),
          );
          if (taken === undefined) {
            // The runner went without the answer as it ended, or without the source: another
            // runner may keep one of its name by now, which brings what is said there.
            notRaised();
            return false;
          }
          underWay.number = taken.number;
          if (outsider !== undefined) {
            outsider.number = taken.number;
          }
        } catch (error) {
          notRaised();
          push({ t: "shown" });
          if (codeOf(error) !== "signal.too_many") {
            throw error;
          }
          const pause = heldFor(wakesHeld);
          wakesHeld = { until: options.now() + pause, pause };
          sayOnce(
            "wakes",
            "the console takes no more wakes of this runner's within the hour (signal.too_many); what its wake sources raise is let go for a while",
          );
          return false;
        }
        if (wakesHeld !== undefined) {
          wakesHeld = undefined;
          sayOver("wakes", "the console takes the wakes of this runner's wake sources again");
        }
        return true;
      },
      // Taken by the source, and on its way to the agent before any wake of it went up
      // (ADR-0170): shown from here, until the source says the wake was raised or will not be.
      heard: () => {
        // A message whose wake the console takes none of for a while is let go when it is
        // raised (ADR-0132): it reaches no agent, and nothing shows the agent thinking it over.
        if (wakesHeld !== undefined && options.now() < wakesHeld.until) {
          return () => undefined;
        }
        const taken: { readonly at: number; number: number | undefined } = {
          at: options.now(),
          number: undefined,
        };
        const others = raising.get(source.name) ?? new Set();
        raising.set(source.name, others.add(taken));
        push({ t: "shown" });
        return () => {
          if (others.delete(taken)) {
            push({ t: "shown" });
          }
        };
      },
      kept,
      began: beganBy,
      log,
      stands: (state, why, reason, places) => sourceStands(source.name, state, why, reason, places),
      // How its gathering stands (ADR-0216): said with the next heartbeat, since nobody waits
      // for it as for a source that stopped listening.
      gathers: (said) => {
        gatherings.set(source.name, { ...said });
      },
      fetch: wakes.fetch,
      socket: wakes.socket,
      wait: (ms, signal = sourcesOver.signal) => pause(ms, signal),
      // The moment and the interval a source gathers by (ADR-0216): the desk's own, in minutes,
      // or the source's where it says none.
      now: options.now,
      ...(config.gather?.every === undefined
        ? {}
        : { gatherEvery: () => (config.gather?.every ?? 0) * 60_000 }),
      // Who wrote, as the console answers the account's own sign-in (ADR-0164), of the
      // messenger the source is named for. A console that does not answer says nothing, and
      // the source says of an account what the messenger does. Of a workspace it is told
      // nothing of, the other consoles of the account's are asked (ADR-0394).
      ...(client.writers === undefined
        ? {}
        : {
            writers: alsoElsewhere(
              async (accounts, signal) =>
                (
                  await client.writers?.(
                    { messenger: source.name, accounts: [...accounts] },
                    signal,
                  )
                )?.items ?? [],
              source.name,
              elsewhere,
            ),
          }),
    };
    if (!unsaid) {
      sourceStands(source.name, "waiting");
    }
    if (source.show !== undefined) {
      shows.set(source.name, { source, host, said: "", at: 0 });
    }
    const over = (): boolean => stopped || sourcesOver.signal.aborted;
    let wait = timing.reconnectMs;
    while (!over()) {
      const startedAt = options.now();
      try {
        await source.run(host, sourcesOver.signal);
        // Ended with no error, a connection the other side closed say: it listens no more
        // until it says so again. What it said of why it waits stands.
        if (!over() && sources.get(source.name)?.state === "connected") {
          sourceStands(source.name, "waiting");
        }
      } catch (error) {
        if (!over()) {
          log(`the wake source ${source.name} ended (${codeOf(error)}); started again`);
          sourceStands(
            source.name,
            "failing",
            codeOf(error),
            error instanceof Error && "reason" in error ? error.reason : undefined,
          );
        }
      }
      wait =
        options.now() - startedAt >= SOURCE_HELD_MS
          ? timing.reconnectMs
          : Math.min(wait * 2, MAX_SOURCE_PAUSE_MS);
      await pause(wait, sourcesOver.signal);
    }
  };

  /**
   * What the product's own session reported through the console (ADR-0383), handed to the
   * session's driver, which reads it as it reads what a process writes. Untrusted data: nothing
   * of it is read here. The console sends it once: where no session is open to read it, or the
   * one there is ends, it is held for the next, the newest within a bound. Left where the driver
   * reads none, which is said once in the log.
   */
  const onReport = (text: string): void => {
    if (session !== undefined && session.driver.told === undefined) {
      sayOnce(
        "report",
        "the product's own session reported, and this driver reads no report: it was left",
      );
      return;
    }
    if (session?.driver.told?.({ text }) === true) {
      sayOver("report");
      return;
    }
    reportsLeft.push(text);
    let length = reportsLeft.reduce((sum, report) => sum + report.length, 0);
    while (reportsLeft.length > MAX_REPORTS_LEFT || length > MAX_REPORTS_LEFT_LENGTH) {
      length -= reportsLeft.shift()?.length ?? 0;
      log(
        "more was reported while no session was open here than the runner holds: the oldest report was left",
      );
    }
    sayOnce(
      "report",
      "the product's own session reported while no session was open here: the report is held for the next one",
    );
  };

  /** Has the session that began read what was reported while none was open, before it is handed anything. Whether it read something. */
  const hearsLeft = (): boolean => {
    const reports = reportsLeft;
    reportsLeft = [];
    for (const text of reports) {
      onReport(text);
    }
    return reportsLeft.length < reports.length;
  };

  /** Reads the account's signals as they are sent, from the last one received on, for as long as the runner runs. */
  const listen = async (): Promise<void> => {
    while (!stopped) {
      try {
        for await (const signal of client.signalStream(received, abort.signal, (text) =>
          push({ t: "report", text }),
        )) {
          received = Math.max(received, signal.number);
          sayOver("stream");
          push({ t: "signal", signal });
        }
      } catch (error) {
        if (!stopped) {
          sayOnce("stream", `the stream of signals ended (${codeOf(error)}); asked for again`);
        }
      }
      if (!stopped) {
        // A console that is away is asked every few seconds for as long as it is: each wait
        // takes what it put on the signal away (`pause`).
        await pause(timing.reconnectMs);
      }
    }
  };

  /** The wake sources that go on, by name. */
  const sourcing = new Map<string, Promise<void>>();
  /**
   * Says what the end went without: what the console did not answer, the wakes it did not take and
   * the sources that go on; and what it no longer `waited` for, where its time is over.
   */
  const sayLeft = ({ untaken, going }: SourcesLeft, waited?: string): void => {
    const asked = [...time.unanswered].join(", ");
    const without = [
      ...(asked === "" ? [] : [`the console to answer ${asked}`]),
      ...(waited === undefined ? [] : [waited]),
    ];
    if (without.length > 0) {
      log(`the runner ended without waiting any longer for ${without.join(", and for ")}`);
    }
    for (const [name, count] of untaken) {
      log(
        `the runner ended before the console took ${count} ${count === 1 ? "wake" : "wakes"} of the wake source ${name}: its next run raises again what it can read back at the messenger`,
      );
    }
    for (const name of going) {
      log(`the wake source ${name} did not end when it was told to: the runner goes without it`);
    }
  };

  /** The runner from its start to its end, however long that takes. */
  const work = {
    async run(): Promise<RunnerEnd> {
      const kept = await options.state.load().catch(() => undefined);
      conversation = kept?.conversation;
      begunWith = kept?.begunWith;
      unbegun = kept?.unbegun === true;
      // Another driver's environment is none of this one's.
      begunIn = kept?.driver === driver.name ? kept.begunIn : undefined;
      // A moment after now is none the conversation began at: held to the clock here, and
      // wherever a wake source asks.
      began = Math.min(kept?.began ?? 0, options.now());
      // Let go under this driver alone: what another product's conversation was is nothing to it.
      fresh = kept?.fresh === true && (kept.driver === undefined || kept.driver === driver.name);
      if (conversation !== undefined && kept?.driver !== undefined && kept.driver !== driver.name) {
        // Another product's conversation is nothing this one can go on with: asked to, it fails
        // at every turn until a supervisor resets it.
        letGo();
        // By nobody's word: where this driver's settings name a conversation, it begins there.
        fresh = false;
        log(
          `the conversation kept was begun under the driver ${kept.driver}: a new one begins under ${driver.name}`,
        );
      } else if (
        conversation !== undefined &&
        driver.opens !== undefined &&
        conversation !== driver.opens
      ) {
        // The driver goes on in the conversation the settings name, whichever was kept: known
        // before the first message is made, which is not to name there what another one holds.
        letGo();
        fresh = false;
        log(
          "the account's settings name another conversation than the one kept: the agent goes on in that one",
        );
      }
      if (conversation !== undefined && isElsewhere()) {
        // A conversation stays in the environment it began in, and whoever named another means
        // the agent to be there (ADR-0409): the one kept is let go of, once a name.
        letGo();
        stayed = {
          conversation: kept?.conversation,
          begunWith: kept?.begunWith,
          unbegun: kept?.unbegun,
        };
        log("the account's settings name another environment: a new conversation begins there");
      } else if (conversation !== undefined) {
        // Of a runner of before, whose state does not say which: the one that is named now.
        begunIn ??= driver.environment;
      }
      if (
        away &&
        kept?.driver === driver.name &&
        kept.named !== undefined &&
        namedSession !== null &&
        kept.named !== namedSession &&
        conversation !== namedSession
      ) {
        // Whoever named another conversation at the product means the agent to be there
        // (ADR-0392): the one kept is let go of, and the next session begins in the one named.
        // Once a name: a reset after begins anew, and does not go back to it.
        letGo();
        fresh = false;
        log(
          `the account's settings name another conversation at the product, ${namedSession}: the agent goes on there`,
        );
      }
      // What a runner before this one held for the agent alone is taken from the stream once
      // more, whether or not a limit still stands: a supervisor's restart under a limit lifts
      // the limit and leaves them kept, and a runner started before they were handed over
      // again would otherwise read on from after them. And what the agent was told already
      // (ADR-0384) is named as standing above where it goes on in the conversation that holds
      // it, and else said whole, with the word that a turn had begun with it.
      told.starts(kept ?? { delivered: 0 }, holdsHanded());
      for (const what of (kept?.unknown ?? []).slice(-MAX_UNKNOWN_SAID)) {
        unknownSaid.add(what);
      }
      toldNewer = kept?.newer;
      lastingTold = (kept?.lasting ?? []).slice(-MAX_LASTING_TOLD);
      // A moment after now is held to the clock, as when the conversation began is.
      chatSaid = kept?.chat === undefined ? undefined : Math.min(kept.chat, options.now());
      outsideSaid = kept?.outside === undefined ? undefined : Math.min(kept.outside, options.now());
      // The product (ADR-0206): what a runner before this one noted and said. An account with
      // no state was set up now, its product with it, and is told in a week. A moment after now
      // is held to the clock, as when the conversation began is: one written while the clock
      // ran ahead would silence the week for as long as it did.
      startedAs = kept?.product?.started;
      const toldAt = kept === undefined ? options.now() : kept.product?.said;
      productSaid = toldAt === undefined ? undefined : Math.min(toldAt, options.now());
      productUnder = kept === undefined ? options.version : kept.product?.under;
      productReported = kept?.product?.reported;
      // The product's sign-in (ADR-0261): the end a runner before this one counted the leads
      // for, and what it said.
      signInKept = kept?.signIn ?? {};
      // What the update asks of the account (ADR-0187): a runner started from a state another
      // version wrote, an older one or one of before that kept none, reads the package's
      // changelog once for the versions between. A fresh account was set up with this
      // version, and is owed nothing; a version kept is never lowered, so a command that went
      // back and came on again says nothing twice.
      const own = parseVersion(options.version);
      const before = parseVersion(kept?.version);
      const from = before === undefined ? undefined : kept?.version;
      ranAs = from;
      let keepsVersion = false;
      if (options.changelog !== undefined && own !== undefined) {
        if (kept === undefined) {
          ranAs = options.version;
          keepsVersion = true;
        } else if (before === undefined || compareVersions(before, own) < 0) {
          const across = `${from === undefined ? "" : `from ${from} `}to ${options.version}`;
          const update = { from, to: options.version };
          const read = await options.changelog().catch(() => undefined);
          if (read?.text === undefined) {
            // Not silent (ADR-0221): the agent is told that its command was updated, and where
            // what that asks of it is read.
            updateAsks = {
              words: updateUnreadWordsOf({ ...update, path: read?.path }),
              from,
              count: 0,
              unread: true,
            };
            log(
              `the package's changelog could not be read: the agent is told with the next message that the command was updated ${across}, and where what that asks of an agent account is read`,
            );
          } else {
            const found = accountNotesOf(read.text, { after: from, upTo: options.version });
            const words = updateWordsOf(found, { ...update, path: read.path });
            const count = found.notes.length;
            if (words === undefined) {
              ranAs = options.version;
              keepsVersion = true;
            } else if (words.length <= UPDATE_WORDS_IN_MESSAGE_AT_MOST || away) {
              // In the message whole, however long, for an agent whose product works elsewhere
              // (ADR-0381): a file written on this machine is none it reads.
              updateAsks = { words, from, count };
              log(
                `the command the runner runs from was updated ${across}: the agent is told with the next message what that asks of an agent account, ${count} from the changelog`,
              );
            } else {
              // More than a message carries: all of it whole in a file of the runner's own,
              // which the message names (ADR-0221), or, where none can be written, in the
              // message all the same.
              const name = updateFileName(update);
              const file = `work/${name}`;
              try {
                await options.files.write(name, `${words}\n`);
                updateAsks = {
                  words: updateFileWordsOf(found, { ...update, file }),
                  from,
                  count,
                  file,
                };
                log(
                  `the command the runner runs from was updated ${across}: the agent is told with the next message to read what that asks of an agent account, ${count} from the changelog, in ${file}`,
                );
              } catch (error) {
                updateAsks = { words, from, count };
                log(
                  `the command the runner runs from was updated ${across}: what that asks of an agent account could not be written to ${file} (${codeOf(error)}), and the next message carries all of it, ${count} from the changelog`,
                );
              }
            }
          }
        }
      }
      if (kept?.limited !== undefined) {
        // A usage limit stopped the agent under a runner before this one: it is brought back
        // all the same, when the limit resets or after the cool-down where no moment is known.
        const now = options.now();
        const known =
          kept.limited.until !== undefined && kept.limited.until - now <= MAX_LIMIT_MS
            ? kept.limited.until
            : undefined;
        limited = {
          since: kept.limited.since,
          until: known,
          handed: false,
          taken: false,
          tried: new Set(),
        };
        waits = {
          tries: 1,
          until: known === undefined ? now + timing.coolDownMs : known + timing.resetMarginMs,
        };
        // Said as of when the limit was reached, which the runner before this one kept.
        stands = { state: "failed", reason: "usage_limit", at: kept.limited.since };
        log(
          `the product's usage limit stopped the agent before this runner started: tried again at ${new Date(waits.until).toISOString()}`,
        );
      }
      // The agent was at work when the runner before this one ended (ADR-0321), whatever ended
      // it; or it was cut before that, and not brought back yet.
      const cut = told.cut();
      if (kept?.atWork !== undefined || cut !== undefined) {
        const now = options.now();
        const booted = options.booted?.();
        const last = Math.min(kept?.atWork?.seen ?? cut?.at ?? now, now);
        // Said beside what ended the product or the runner, where that is known: a machine that
        // goes down ends either first, and one that started again days after is no reason why.
        const again = booted !== undefined && booted > last && booted <= now ? { booted } : {};
        if (kept?.atWork === undefined && cut !== undefined) {
          told.notes({ ...cut, ...again });
        }
        settleCut(
          kept?.atWork === undefined
            ? undefined
            : {
                mark: kept.atWork,
                at: last,
                by: kept.atWork.ended ?? (again.booted === undefined ? "lost" : "machine"),
                ...again,
              },
        );
      }
      if (
        (kept?.began ?? 0) > began ||
        kept?.atWork !== undefined ||
        (away &&
          kept !== undefined &&
          (kept.named !== namedSession ||
            kept.begunIn !== begunIn ||
            kept.conversation !== conversation))
      ) {
        // Kept as it is taken, once everything else the file said is in place again.
        await persist();
      }
      probe = await driver.probe();
      const left =
        probe.models.length +
        probe.efforts.length -
        offeredOf(probe.models).length -
        offeredOf(probe.efforts).length;
      if (left > 0) {
        log(
          `${left} of the models and the levels of effort the product offers are not said to the console: it takes a name of letters, digits and . _ : [ ] - and ${MAX_RUNNER_OFFERS} of each`,
        );
      }
      await readSecrets();
      await lookAtSignIn();
      // What a runner before this one kept of the jobs is read first (ADR-0295), so that the
      // first heartbeat says each as it stood and not as one that never ran.
      await jobs?.ready();
      // The first heartbeat says the runner is there, and learns where the console's record stands.
      try {
        const first = await client.runnerHeartbeat({
          state: stands.state,
          ...saidOfState(),
          delivered: told.delivered(),
          session: null,
          machine: options.machine,
          runner: options.version,
          product: productOf(),
          offers: offersOf(),
          running: { model: null, effort: null },
          sources: sourcesOf(),
          usage: usageSaid(usageSeen, options.now()),
          signIn: signInSaid(),
          ...(options.kept === undefined ? {} : { kept: options.kept }),
          ...(jobs === undefined ? {} : { jobs: jobs.said() }),
        });
        settings = first.settings;
        // Where the account listens is read before a source listens (ADR-0190).
        await readListens();
        told.counted(first.delivered);
        if (first.state === "stopped") {
          held = true;
          stands = { state: "stopped", reason: "stop", at: options.now() };
        }
        sentMeanwhile = first.latest;
        await noteCut();
        if (held) {
          letCutGo("a supervisor stopped it");
          await persist();
        }
      } catch (error) {
        log(`the console did not take the first heartbeat (${codeOf(error)}); the runner goes on`);
      }
      if (keepsVersion) {
        // Kept from here on, with where the console's record stands: the next update is held
        // against it.
        await persist();
      }
      // From before what a runner before this one kept unread, where it kept any.
      received = told.readsAfter();
      handled = told.delivered();
      said = standing();
      goOn();
      if (waits !== undefined) {
        scheduleDeliver(waits.until);
      }
      const listening = listen();
      awaitStream(timing.reconnectMs);
      const keep = (source: WakeSource, unsaid?: boolean): void => {
        sourcing.set(
          source.name,
          keepSource(source, unsaid).finally(() => sourcing.delete(source.name)),
        );
      };
      for (const source of options.wakes?.sources ?? []) {
        keep(source);
      }
      // What the account's other consoles have for it (ADR-0394): shown once there is one to ask.
      if (options.wakes?.consoles !== undefined) {
        const { consoles } = options.wakes;
        keep(
          consolesSource(consoles, {
            random: options.random,
            short: allowanceNear,
            everyMs: timing.consolesMs,
          }),
          true,
        );
      }
      // Counted from here: what the runner waited for before it began is no time it did not run in.
      lookedAt = options.now();
      const beating = setInterval(() => {
        look();
        measure();
        push({ t: "heartbeat" });
      }, timing.heartbeatMs);
      const batching = setInterval(() => push({ t: "flush" }), timing.batchMs);
      // The jobs go by a clock of their own (ADR-0295): no turn and no heartbeat waits for one.
      const jobbing =
        jobs === undefined ? undefined : setInterval(() => jobs.tick(), timing.jobsMs);
      if (jobs !== undefined) {
        log(
          `the runner runs the jobs of runner.json by itself: ${(config.jobs ?? []).map((job) => `${job.name} every ${job.every} min`).join(", ")}`,
        );
      }
      log(
        `the runner is there: ${driver.product.name} ${probe.version ?? "of a version it did not say"}, signals after #${told.delivered()}`,
      );
      if (probe.version === undefined) {
        // Said before a session fails on it: asked for its version, the product's command did not answer.
        log(
          `the command of ${driver.product.name} did not answer when asked for its version: it is not installed where the runner looks for programs, or does not start there`,
        );
      }
      let how: RunnerEnd = "stopped";
      try {
        for (;;) {
          // An update is taken between two turns, and at once where none is under way; so is
          // a runner.json that changed. Neither while sub-agents work on in the background of
          // the session, for as long as the runner waits for them (ADR-0162).
          if (
            (updatedTo !== undefined || reconfigure) &&
            !busy(session, updatedTo !== undefined ? "update" : changedIs)
          ) {
            how = updatedTo !== undefined ? "updated" : "changed";
            if (session !== undefined) {
              if (updatedTo !== undefined) {
                recordLine(
                  session,
                  "runner_updated",
                  `The command the runner runs from was updated, from ${options.version} to ${updatedTo}: the runner ends, to be started again with it.`,
                  { from: options.version, to: updatedTo },
                );
              } else if (changedIs === "settings") {
                recordLine(
                  session,
                  "settings_changed",
                  "The account's settings at the console changed: the runner ends, and starts again with them.",
                );
              } else if (changedIs === "change") {
                recordLine(
                  session,
                  "runner_changed",
                  "The desk's runner.json changed: the runner ends, and starts again with it.",
                );
              }
            }
            break;
          }
          const message = await next();
          if (message.t === "stop") {
            break;
          }
          try {
            if (message.t === "signal") {
              await onSignal(message.signal);
            } else if (message.t === "report") {
              onReport(message.text);
            } else if (message.t === "driver") {
              await onDriver(message.session, message.event, message.unread);
            } else if (message.t === "answered") {
              await onAnswered(message.session);
            } else if (message.t === "deliver") {
              // A timer may fire a moment before the clock says it is time.
              if (deliverAt !== undefined && options.now() >= deliverAt - TIMER_EARLY_MS) {
                await deliver("next");
              }
            } else if (message.t === "flush") {
              // Begun, and not waited for (ADR-0252): the next tick finds it under way.
              if (session !== undefined && sending === undefined) {
                const over = (): void => {
                  sending = undefined;
                };
                sending = flush(session).then(over, over);
              }
              await keepKept();
            } else if (message.t === "streamed") {
              streamAwaited -= 1;
            } else if (message.t === "heard") {
              hearing = false;
              await deliver("next", message.woken);
            } else if (message.t === "shown") {
              // Looked at below, as after anything else.
            } else if (message.t === "installed") {
              await onInstalled(message.version, message.ended);
            } else if (message.t === "signed") {
              await onSigned(message.said);
            } else {
              // A timer counts no time the machine sleeps in, and rings late by as much: what
              // was to be handed over at a moment is looked for by the clock at every heartbeat.
              if (deliverAt !== undefined && options.now() >= deliverAt) {
                await deliver("next");
              }
              await lookForUpdate();
              await lookForChange();
              // A newer command the runner installs itself, at work or at rest (ADR-0220): the
              // update is taken between two turns, as one the agent made is.
              const newer = toInstall();
              if (newer !== undefined) {
                installNewer(newer);
              }
              // An agent at rest is woken for a newer command, once for a version of the
              // console (ADR-0204), and to keep its product current, after an update of the
              // command and once a week (ADR-0206): looked at here, after the package on the
              // machine was, so that nothing is said of a version the runner is about to end
              // for. And ahead of the end of its product's sign-in (ADR-0261), which is looked
              // at here every few hours.
              if (
                signInLooked === undefined ||
                options.now() - signInLooked >= timing.signInLookMs
              ) {
                await lookAtSignIn();
              }
              if (rests() && wakes()) {
                await deliver("next", true);
              }
              // Said every thirty seconds, and at once when how the agent stands changed.
              const changed = said !== standing();
              if (changed || !queue.some((queued) => queued.t === "heartbeat")) {
                const settingsBefore = settingsSaid;
                await beat();
                // The answer counts how many times the account's settings were said anew
                // (ADR-0385): another count is looked into now and not a heartbeat later, so
                // that a change is taken within one heartbeat of its being said.
                if (settingsSaid !== settingsBefore || anothers) {
                  await lookForChange();
                }
                if (await readSecrets()) {
                  // The store changed, the secret the product signs in with perhaps (ADR-0261).
                  await lookAtSignIn();
                  if (session !== undefined) {
                    signedAnew(session);
                  }
                }
              }
            }
            // The account's own reset is taken between two turns, where the agent can go on:
            // it changes nothing of how the agent stands, so one that could not go on, the
            // model having refused or a usage limit standing, waits as it would without it,
            // and the reset is taken once a turn completed again.
            if (
              ownReset !== undefined &&
              waits === undefined &&
              limited === undefined &&
              !busy(session, "reset")
            ) {
              await beginAnew(ownReset);
            }
            // A model or an effort the product takes only when it starts, held for what went
            // on in the session: it ends once nothing does. Not where the agent could not go
            // on, which keeps its session as it does under a turn.
            if (
              renew &&
              session !== undefined &&
              stands.state === "running" &&
              !busy(session, "choice")
            ) {
              await end("restarted");
              if (told.waiting().length > 0) {
                scheduleDeliver();
              }
            }
            // Nothing waits to end the session: the next thing that does counts from its own
            // moment how long it waits for the sub-agents.
            if (
              session !== undefined &&
              !renew &&
              ownReset === undefined &&
              updatedTo === undefined &&
              !reconfigure
            ) {
              session.heldSince = undefined;
              session.heldSaid = undefined;
            }
          } catch (error) {
            log(`the runner could not do what it was about to (${codeOf(error)}); it goes on`);
          }
          await markWork();
          // Whatever was done may have changed how the agent stands to whoever waits for it,
          // and so does the time that passed: looked at once a second at the least.
          showStatus();
        }
      } finally {
        stopped = true;
        ending.begin();
        time.begin();
        time.ends();
        clearInterval(beating);
        clearInterval(batching);
        clearInterval(jobbing);
        // A run under way is ended with the runner, and says nothing of its job.
        const jobsEnded = jobs?.stop().catch(() => undefined);
        for (const timer of timers) {
          clearTimeout(timer);
        }
        // A question that waits for its place gives it up: nobody is there for the answer.
        signInAsked?.letGo.abort();
        // What the wake sources showed of the agent is taken back while its session ends
        // (ADR-0170): a runner that is gone shows nothing.
        const shown = showLast();
        // The agent at work when the runner ends is cut, and the runner started after brings it
        // back (ADR-0321): what is written down of its work stands, with how the runner ended.
        await markWork();
        if (atWork !== undefined && session !== undefined) {
          // Written ahead of the session's end, which may take seconds that a machine going
          // down does not give, and looked at again there: the turn may complete in them.
          atWork = { ...atWork, seen: options.now(), ended: how };
          await persist();
        }
        // The console sends a report once: one that waits behind the end is read before it.
        for (const message of queue) {
          if (message.t === "report") {
            onReport(message.text);
          }
        }
        // A session ended for an update goes on, in the runner started after, as one a
        // supervisor restarted does: with the same conversation.
        await end(how === "stopped" ? "exited" : "restarted");
        if (reportsLeft.length > 0) {
          log(
            `${reportsLeft.length} ${reportsLeft.length === 1 ? "report" : "reports"} of the product's own session ${reportsLeft.length === 1 ? "was" : "were"} left: the runner ended before a session was open to read ${reportsLeft.length === 1 ? "it" : "them"}`,
          );
        }
        // Beside the wait for the wake sources, which it makes no longer.
        const pushed = pushLast();
        await shown;
        abort.abort();
        await listening;
        step = "its wake sources";
        const left = await ending.wait(sourcing);
        step = "the end of a job";
        await jobsEnded;
        step = "the push of the desk";
        await pushed;
        time.clear();
        if (!givenUp) {
          sayLeft(left);
          // What the sources raised as they ended is kept too, and what of it was not taken.
          await keepKept();
          log(
            how === "updated"
              ? "the runner ended, for the update"
              : how === "changed"
                ? {
                    settings: "the runner ended, for the account's settings",
                    left: "the runner ended, for what another runner of the account had put by",
                    elsewhere: "the runner ended, the account being another runner's",
                    change: "the runner ended, for its runner.json",
                  }[changedIs]
                : "the runner stopped",
          );
        }
      }
      return how;
    },
  };

  return {
    stop() {
      // Whoever says so waits only so long: counted from here, whatever the runner is at.
      ending.begin();
      time.told();
      if (!stopped) {
        push({ t: "stop" });
      }
    },

    async run() {
      const how = await Promise.race([work.run(), time.over]);
      if (how !== undefined) {
        return how;
      }
      // Something the end waits for has no time of its own, git in a desk another git holds, or a
      // product that does not say its version. The last of the run is written without it.
      givenUp = true;
      // The loop may not have come to its own end: no source is begun again, and no job goes on.
      stopped = true;
      void jobs?.stop().catch(() => undefined);
      void session?.driver.stop().catch(() => undefined);
      letPushGo.abort();
      signInAsked?.letGo.abort();
      abort.abort();
      sayLeft(await ending.giveUp(sourcing), step);
      await keepKept();
      log("the runner stopped");
      silent = true;
      return "stopped";
    },
  };
}
