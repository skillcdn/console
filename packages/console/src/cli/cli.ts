import { basename, extname, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import type { PackRead, ReadOutput } from "@skillcdn/cli";
import type { ToolWords } from "@skillcdn/core";
import { HOSTED_DRIVERS, worksInCloud } from "../agent-hosting.js";
import {
  AGENT_MOVES,
  type AgentMoveTo,
  MAX_MOVE_LINES,
  type MoveNeed,
  machineNeeds,
  moveChange,
  moveNeeds,
  type RestAgentMove,
  type RestAgentMovePreparedInput,
} from "../agent-move.js";
import {
  AGENT_SETTING_KEYS,
  type AgentSettingKey,
  type AgentSettings,
  isLaidOnWhatStands,
  isSettingPath,
  maySetSetting,
  membersSaid,
  type RestAgentSettings,
  restAgentSettingsInputSchema,
  type SettingSaid,
  type SupervisedChange,
  settingSaidOf,
  settingsLaid,
  settingsSaid,
  supervisedChanges,
  withMemberIds,
} from "../agent-settings.js";
import { avatarScanlines, MAX_AVATAR_PIXELS, pngFile } from "../avatar.js";
import {
  ApiError,
  type ConsoleClient,
  createClient,
  type FetchLike,
  type FileUpload,
  type PackClient,
  type PluginClient,
  type ProjectClient,
} from "../client.js";
import {
  CLIENT_RANGE_HEADER,
  CONSOLE_AT_LEAST,
  compareVersions,
  consoleRange,
  formatRange,
  judgeClient,
  judgeConsole,
  parseVersion,
  VERSION_HEADER,
  formatVersion as versionText,
} from "../compat.js";
import { normalizeConnectCode } from "../connect.js";
import { addDays, dayOf as dayOfDate, firstDayOfWeek, isDay, weekOf } from "../dates.js";
import { ICON_NAMES, type IconName, isIconName } from "../icons/index.js";
import {
  DEFAULT_PAGE_LIMIT,
  ERASURE_WAIT_DAYS,
  EVENTS_PAGE_LIMIT,
  isPreviewEdge,
  LIST_LIMIT,
  MAX_DECIDERS,
  MAX_OPTION_LABEL_LENGTH,
  MAX_OPTIONS,
  MAX_OWN_WAKE_DAYS,
  MAX_PACK_NOTE_LENGTH,
  MAX_PACK_NOTE_OUTCOME_LENGTH,
  MAX_PACK_NOTES_PAGE_LIMIT,
  MAX_PROJECT_KEY_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_RUNNER_LINE_LENGTH,
  MAX_SIGNALS_PAGE_LIMIT,
  MAX_TURNS_PAGE_LIMIT,
  MIN_OPTIONS,
  OWN_WAKE_KEY,
  PACK_NOTES_PAGE_LIMIT,
  PREVIEW_EDGES,
} from "../limits.js";
import {
  MAX_NOTIFICATIONS_PAGE,
  NOTIFICATION_KINDS,
  NOTIFICATIONS_PAGE,
} from "../notifications.js";
import { onboardingTitle } from "../onboarding.js";
import { capabilityWords } from "../plugin/capabilities.js";
import { PLUGIN_LIST_LIMIT } from "../plugin/limits.js";
import { checkRecords, RECORDS_DIR, RECORDS_INDEX_FILE, type RecordsFiles } from "../records.js";
import {
  agentApprovalHref,
  agentHref,
  agentSettingsHref,
  decisionHref,
  docHref,
  myDecisionHref,
  taskHref,
} from "../router.js";
import { fillRules, RULES_PATH, RULES_TITLE } from "../rules.js";
import {
  browserHomeOf,
  HEADLESS_TOOL,
  HEADLESS_WORDS,
  headlessToolCommand,
  toolEnvironment,
  WINDOW_WORDS,
} from "../runner/browser.js";
import { downloadsTold, readyBrowserHome } from "../runner/browser-home.js";
import {
  type FramedAt,
  RELAY_WORDS,
  RelayRefusal,
  type RelayStore,
  relayBrowser,
} from "../runner/browser-relay.js";
import { claudeConversationOf, claudeHookOf, claudeReportOf } from "../runner/claude-report.js";
import {
  DEFAULT_RUNNER_CONFIG,
  movedKeysOf,
  parseRunnerConfig,
  type RunnerBrowser,
  type RunnerConfig,
  runnerConfigOf,
} from "../runner/config.js";
import {
  answeredWithin,
  CONSOLES,
  consolePlace,
  type OtherConsole,
  type OtherConsoles,
  whyNothing,
} from "../runner/consoles.js";
import { type KeptConsole, keptConsoleName, keptConsoles } from "../runner/consoles-kept.js";
import { alsoElsewhere, askingElsewhere } from "../runner/consoles-writers.js";
import {
  AWAY_HOOKS_FILE,
  awayDeskFiles,
  awayHookMissing,
  DESK_FOLDER,
  deskFiles,
  deskServicesOf,
  deskWebTitleOf,
  personDeskFiles,
} from "../runner/desk.js";
import { jobsKeptFile, jobsKeptOf } from "../runner/jobs.js";
import { keptBy } from "../runner/kept.js";
import { deskName, quotedLines, sizeOf } from "../runner/message.js";
import { MESSAGES_UNLESS_SAID } from "../runner/messenger-words.js";
import { ownRunnerModules } from "../runner/modules.js";
import { oneTimeCode, oneTimeKeyOf } from "../runner/one-time-code.js";
import { ownReader } from "../runner/own.js";
import { redactorOf } from "../runner/redact.js";
import {
  createRunner,
  GIT_TOKEN_SECRET,
  type Runner,
  type RunnerEnd,
  type RunnerOptions,
} from "../runner/runner.js";
import { secretFlags, secretsSaid } from "../runner/secret-forms.js";
import type {
  Driver,
  Service,
  ServiceCommand,
  ServiceInput,
  WakeHost,
  WakeSource,
} from "../runner/types.js";
import {
  hasLogin,
  hostOfLogin,
  isPackNotePath,
  type RestAgentInput,
  type RestAgentSetup,
  type RestAnswerInput,
  type RestClaim,
  type RestComment,
  type RestDecision,
  type RestDocument,
  type RestMember,
  type RestNotificationSettings,
  type RestOutsiderErased,
  type RestOwnWake,
  type RestOwnWakeRaised,
  type RestPackConnectStarted,
  type RestPerson,
  type RestPersonFound,
  type RestPluginDetail,
  type RestPluginEnableInput,
  type RestPluginGrantInput,
  type RestPluginInvocation,
  type RestProject,
  type RestRules,
  type RestRun,
  type RestRunBrief,
  type RestTask,
  type RestTaskPatch,
  type RestWorkspace,
  type RestWorkspacePatch,
  serviceAsTyped,
  writerIdProblem,
} from "../schemas.js";
import { secretOfText } from "../secret-file.js";
import { secretHostOf } from "../secret-host.js";
import { isSecretName } from "../secret-name.js";
import { agentLoginOf, deskRemoteOf, messengersOf } from "../services.js";
import { setupGuideOf, setupGuideText, setupSentenceOf } from "../setup-guide.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import {
  COLOR_NAMES,
  CONSOLE_LANGUAGES,
  type ColorName,
  GOAL_STATES,
  type GoalState,
  PEOPLE_VISIBILITIES,
  PERSON_ROLES,
  type PeopleVisibility,
  type PersonRole,
  PROJECT_ROLES,
  PROJECT_VISIBILITIES,
  PROVIDER_KEYS,
  type ProjectRole,
  type ProjectVisibility,
  type ProviderKey,
  SERVICE_ROLES,
  type ServiceRole,
  TASK_PRIORITIES,
  TASK_STATES,
  type TaskPriority,
  type TaskState,
  type TaskVerdict,
  UNKNOWN_WRITERS,
  WEEK_STARTS,
} from "../vocabulary.js";
import type { WakePart } from "../wake-text.js";
import { loadWebRoot, type WebRoot, WebRootError } from "../web.js";
import { workspaceLineProblem } from "../workspace-lines.js";
import { momentOn, wallClockIn } from "../zone-clock.js";
import { joined, own } from "./answers.js";
import { allKept, callsCameTo } from "./calls.js";
import { type Clipboard, ClipboardError } from "./clipboard.js";
import { rhythmOf } from "./comes-again.js";
import { type KeptInStore, keepConsoles, madeAt, notKept, reasonOf } from "./consoles-kept.js";
import {
  accountNamedAt,
  type CredentialStore,
  type Credentials,
  CredentialsError,
  DEFAULT_ACCOUNT_VARIABLE,
  DEFAULT_URL_VARIABLE,
  defaultConsoleOf,
  EMPTY_CREDENTIALS,
  fitsFile,
  keepsNothing,
  type Login,
  type Lookup,
  lasts,
  loginsAt,
  type PendingConnection,
  pendingAt,
  type Resolution,
  resolveLogin,
  withLogin,
  withoutLogin,
  withoutPending,
  withPending,
} from "./credentials.js";
import {
  DIRECTORY_FILE,
  type DirectorySettings,
  type DirectoryStore,
  THE_SENTENCE,
} from "./directory.js";
import { documentationLine } from "./documentation.js";
import {
  calledOf,
  dayInWorkspace,
  deciderLogins,
  formatAgent,
  formatAgentLine,
  formatAnswer,
  formatCalls,
  formatCategoryLine,
  formatCommented,
  formatDecision,
  formatDecisionLine,
  formatDecisionStands,
  formatDocument,
  formatDocuments,
  formatErased,
  formatGoal,
  formatGoalChanged,
  formatGoalLine,
  formatInvocation,
  formatListenLine,
  formatListingLine,
  formatMemberLine,
  formatMore,
  formatNotificationSettings,
  formatNotifications,
  formatOutside,
  formatOutsiderErased,
  formatOutsiderSoFar,
  formatOwnWakeLine,
  formatPackNoteClosed,
  formatPackNoteLeft,
  formatPackNotes,
  formatPerson,
  formatPersonLine,
  formatPersonWork,
  formatPlugin,
  formatPluginAsks,
  formatPluginEvents,
  formatPluginGrantLine,
  formatPluginHelp,
  formatPluginRecord,
  formatPluginRecords,
  formatPluginRecordVersions,
  formatPluginSettingLine,
  formatPlugins,
  formatProject,
  formatProjectChanged,
  formatProjectHead,
  formatProjectLine,
  formatRules,
  formatRulesChanged,
  formatRulesLeftOut,
  formatRun,
  formatRunLine,
  formatSecretApproval,
  formatSecretLine,
  formatSecretOffer,
  formatSignalLine,
  formatStandingNotices,
  formatTask,
  formatTaskBrief,
  formatTaskChanged,
  formatTaskComments,
  formatTaskFollow,
  formatTaskLine,
  formatTaskNumbered,
  formatTaskWritten,
  formatTeam,
  formatTeamLine,
  formatTurns,
  formatVerdict,
  formatVersion,
  formatVersionLine,
  formatWork,
  formatWorkspace,
  formatWorkspacePublic,
  formatWorkspaceUsage,
  formatWriterLine,
  gathersWhere,
  type HandedIn,
  handedInBy,
  type KeeperCalled,
  localized,
  moment,
  noticeItemLines,
  type OutsiderCounts,
  type OutsiderNotReached,
  pageLine,
  rulesMark,
  setMomentHere,
  setMomentZone,
  type TaskNeighbours,
  UNCALLED_AT_MOST,
  WORKSPACE_PUBLIC,
} from "./format.js";
import {
  COMMAND_HELP,
  formsEndingIn,
  formsOf,
  formTyped,
  held,
  helpFor,
  isThing,
  MEANT_BY,
  meantAfter,
  nearestCommands,
  ownSkillPath,
  type StandingHere,
  usage,
} from "./help.js";
import { describeInstall, type Install, installStepFor, updateCommandFor } from "./install.js";
import { commandLine, lineWithout, readOnWithoutLine } from "./line.js";
import {
  awakeWords,
  heldAwake,
  inALoginWords,
  lookAtMachine,
  type MachineLook,
  placeOf,
  type SetupBrowser,
  standsInTheWay,
  systemPageWords,
} from "./machine-check.js";
import {
  deskAt,
  lineOf,
  notReady,
  prepareLines,
  repositoryOfDesk,
  STILL_THERE,
  stillThere,
  toPrepare,
} from "./move.js";
import { nameGiven, nearLine, nearNames } from "./named.js";
import type { NoticeStore } from "./notices.js";
import { aloneAtDesk, processOf } from "./one-runner.js";
import type { ConsolePack, PackOwner } from "./pack.js";
import { type Refused, wayOn } from "./refusals.js";
import { askingAgain, keepingRetryAfter, wasOneTooMany, wasUnanswered } from "./retry-after.js";
import { keptBySourceOf, keptFileOf, runnerStateOf } from "./runner-files.js";
import { type RunnerHost, workPath } from "./runner-host.js";
import { leaveToConsole, type RunnerFiles, takeFromConsole } from "./runner-left.js";
import { onceAtMachine, readRunnerSettings, runsAtConsole } from "./runner-settings.js";
import { secretNotes } from "./secret-notes.js";
import {
  createServeHandler,
  DEFAULT_SERVE_PORT,
  type Listen,
  loadRecordsRoot,
  type RecordsRoot,
  RecordsRootError,
} from "./serve.js";
import { keptPath, servicePath, serviceProgram, shortened } from "./service-path.js";
import { setUpInCloud, variablesAnew } from "./setup-cloud.js";
import { type Ran, type SetupMachine, screenOf } from "./setup-machine.js";
import { skillPathIn } from "./skill-path.js";
import {
  type AtHand,
  atHand,
  flagsToRun,
  flagsWhereUnbound,
  formsToRun,
  goingTo,
  lineForAnother,
  lineToRun,
  signInAgain,
  typedAgain,
  withAtHand,
  workingInOnly,
} from "./to-run.js";
import { NOTHING_GONE, SAY_KEY, type UnsentGone, type UnsentStore } from "./unsent.js";

// The `console` command (docs/specs/cli.md): the agent's side of the console. A thin client of
// the REST API with no logic of its own: every command is one or two requests and the words to
// say what came back. It takes what it needs from `CliIo`, so that tests run it whole, against
// the app and no socket, with a store and readers of their own. The board is a project's: every
// command on it works in the project the flag, the environment or the working directory names.

/** The exit codes of the command, for whoever runs it: a shell, a hook, an agent. */
export const EXIT = {
  ok: 0,
  /** The console refused, or could not be reached; the reason is on stderr. */
  failed: 1,
  /** The command was not understood. */
  usage: 2,
  /** What was waited for still waits for a person: a decision's answer, or a connection's approval. */
  waiting: 3,
  /** The command and the console do not go together (ADR-0025): stderr says which to update, and how. */
  incompatible: 4,
} as const;

/** A day, for how often the command repeats what it noticed of the versions. */
const DAY_MS = 86_400_000;

/** How long one request for a decision's answer asks the console to hold it: what the server allows. */
const WAIT_STEP_SECONDS = 50;
/** A breath between two such requests, should the console answer at once. */
const WAIT_PAUSE_MS = 500;
/** The same where the console cannot answer just then (`503`), about what it says itself. */
const AWAY_PAUSE_MS = 5_000;
/** How long `ask` waits when nothing is said: within what an agent's shell gives a command. */
const DEFAULT_ASK_WAIT_SECONDS = 60;
/** The longest wait a person may ask for: a day. */
const MAX_WAIT_SECONDS = 86_400;
/**
 * How long `login` waits for the approval of a connection a call before it began, where no
 * terminal shows its words as they are printed (ADR-0129): within the two minutes an agent's
 * host gives a command before it cuts it off.
 */
const DEFAULT_LOGIN_WAIT_SECONDS = 90;

export interface CliIo {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly fetch: FetchLike;
  /**
   * A fetch for a console that is not the one the command works at (ADR-0394): what its answers
   * say of its version is held to that console alone, and never read as this one's, which a
   * runner updates itself by. Left out, `fetch`.
   */
  readonly fetchApart?: (() => FetchLike) | undefined;
  /** All of standard input, for a body given as `-`, or a token given to login. */
  readonly readStdin: () => Promise<string>;
  /**
   * What standard input holds already, without waiting for whoever writes it: nothing at a
   * terminal, and of a pipe what is there within a moment. For a form that takes no words
   * there and refuses them all the same (`agent say --again`, ADR-0218), which must neither
   * wait at a terminal nor on a pipe nobody writes to. Left out, standard input is read whole.
   */
  readonly stdinSoFar?: (() => Promise<string>) | undefined;
  /**
   * A secret the command asks for: typed unseen at the terminal after the prompt, or all of
   * standard input where that is a pipe or a file. Left out, standard input as `readStdin` reads
   * it, which the tests hand the command.
   */
  readonly readSecret?: ((prompt: string) => Promise<string>) | undefined;
  /**
   * Standard input a line at a time, for a form that speaks a protocol on it (`runner
   * browser`), with the way to let go of it, so that the process ends while more could come.
   * Left out, no such form runs.
   */
  readonly lines?: (() => { readonly lines: AsyncIterable<string>; close(): void }) | undefined;
  /** The system's clipboard (ADR-0207), for `secret --copy` and `--from-clipboard`; left out, or nothing, where the command knows no way to one. */
  readonly clipboard?: Clipboard | undefined;
  /** The name of the machine, for the agent to say where it runs; nothing when unknown. */
  readonly hostname?: string | undefined;
  /** The machine's own time zone, for a moment printed before the workspace's is known. */
  readonly timeZone?: string | undefined;
  /**
   * Whether a terminal shows the command's words as they are printed. Where none does, whoever
   * runs the command sees them when it ends, so `login` says its code and ends, and waits for
   * the approval in the next call (ADR-0129). Left out, one is taken to be there.
   */
  readonly terminal?: boolean | undefined;
  /** A file named with `--file`, as text. */
  readonly readFile: (path: string) => Promise<string>;
  /** A file handed in, as bytes. */
  readonly readBytes: (path: string) => Promise<Uint8Array>;
  /**
   * The last `most` bytes of a file, and whether it holds more before them: for a file that
   * grows for as long as a conversation does (`agent record`). Left out, the file is read whole.
   */
  readonly readTail?:
    | ((
        path: string,
        most: number,
      ) => Promise<{ readonly bytes: Uint8Array; readonly partial: boolean }>)
    | undefined;
  /**
   * A file read from the console, written at a path, or into a directory under its name; says
   * where. With `private`, the file is the OS account's alone to read, whatever was there;
   * with `after`, the bytes go after what the file holds, which stays; with `keep`, a file
   * written under its own name, the name being the path or the path a directory, takes no
   * file's place, and goes beside one of that name under a name of its own.
   */
  readonly writeBytes: (
    path: string,
    bytes: Uint8Array,
    name: string,
    options?: {
      readonly private?: boolean;
      readonly after?: boolean;
      readonly keep?: boolean;
    },
  ) => Promise<string>;
  readonly store: CredentialStore;
  /**
   * The words a sending at the messenger did not send, kept until words are sent there
   * (ADR-0218); left out, the command keeps none, and a refusal asks for the words again.
   */
  readonly unsent?: UnsentStore | undefined;
  /** What the working directory says of the project, and the way to write it. */
  readonly directory: DirectoryStore;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** The version of the package the command runs from, when the entry point knows it. */
  readonly version?: string | undefined;
  /** What the command calls itself on every request (ADR-0025); nothing when it does not know its version. */
  readonly userAgent?: string | undefined;
  /** Where the command is installed, so that an update is told the way it takes effect; nothing when unknown. */
  readonly install?: Install | undefined;
  /**
   * The version of the package as it stands on this machine now, read again from its manifest:
   * another than `version` once the package was updated under a command that runs on, which is
   * what a runner ends for (ADR-0101). Left out, a runner never ends for an update.
   */
  readonly installedVersion?: (() => Promise<string | undefined>) | undefined;
  /** The console's version as its last answer said it (ADR-0025); the command sets it for itself. */
  readonly consoleVersion?: (() => string | undefined) | undefined;
  /**
   * The `fetch` of whoever goes on after a refusal (`patiently`): what the console refused as
   * one request too many is asked again when the console said. Set by the run itself.
   */
  readonly fetchPatiently?: FetchLike | undefined;
  /** The moment a console last said to ask it nothing before (ADR-0366), over or not. Set by the run itself. */
  readonly askAgainAt?: ((address: string) => number | undefined) | undefined;
  /**
   * The changelog the package carries, as it stands on this machine, with where it is: what a
   * runner started after an update reads for what the update asks of an agent account
   * (ADR-0187); where it is with no text where it cannot be read, which the agent is told
   * (ADR-0221). Left out, a runner says nothing of an update.
   */
  readonly changelog?:
    | (() => Promise<{ readonly text?: string | undefined; readonly path: string } | undefined>)
    | undefined;
  /** What the command last said of the versions; left out, it says it every time. */
  readonly notices?: NoticeStore | undefined;
  /** The oldest console this command works with (ADR-0038); left out, the package's own floor. */
  readonly consoleAtLeast?: string | undefined;
  /** The language and region of this machine (`ko-KR`), which a week left to the device begins by; left out, the language the person chose. */
  readonly locale?: string | undefined;
  /** Where the console's own skills are on this machine, shipped with the package; nothing when they are not there. */
  readonly skillsDir?: string | undefined;
  /** How `serve` listens on the loopback (ADR-0014); left out, the command cannot serve. */
  readonly listen?: Listen | undefined;
  /** What `runner` needs of the machine (ADR-0085); left out, the command cannot run one. */
  readonly runner?: RunnerHost | undefined;
  /** What `agent setup` needs of the machine (ADR-0088), and `desk` of its files; left out, the command sets none up and writes no desk. */
  readonly machine?: SetupMachine | undefined;
  /**
   * The shell of a desk's pages as the package carries it (ADR-0115), `template/desk-web`
   * beside `dist/`: its files as text, by their path in it with forward slashes; nothing where
   * the package carries none. Left out, `desk --web` has no shell to write.
   */
  readonly deskWebTemplate?: (() => Promise<ReadonlyMap<string, string> | undefined>) | undefined;
  /**
   * The records of a desk on this machine (ADR-0117), for `desk check`: the desk's directory in
   * full, and the files of its `records/` as the format's check reads them. Left out, the
   * command checks none.
   */
  readonly recordsAt?:
    | ((directory: string) => { readonly directory: string; readonly files: RecordsFiles })
    | undefined;
}

/** The command stops with an exit code and a word on stderr. */
class CliExit extends Error {
  readonly exit: number;

  constructor(exit: number, message: string) {
    super(message);
    this.name = "CliExit";
    this.exit = exit;
  }
}

const failed = (message: string): CliExit => new CliExit(EXIT.failed, message);
const misuse = (message: string): CliExit => new CliExit(EXIT.usage, message);

/**
 * A secret given to the command, never as an argument, which a shell keeps in its history and a
 * process list shows: typed unseen at the terminal after `prompt`, or piped in; one line.
 */
async function secretGiven(io: CliIo, prompt: string): Promise<string> {
  const given = io.readSecret === undefined ? await io.readStdin() : await io.readSecret(prompt);
  return given.replace(/\r?\n$/, "");
}

/**
 * A line that hands a command a file on its standard input, as it is. PowerShell refuses `<`, and
 * what it pipes into a program it writes anew, in another encoding and with a line's end after
 * it: on Windows the redirection is the system's own shell's, which each shell there starts, but
 * for the one of Git, which reads `<` itself and `/c` as a path.
 */
const fromFile = (io: CliIo, line: string): string =>
  io.machine?.platform === "win32" && io.env.MSYSTEM === undefined
    ? `cmd /c "${line} < file"`
    : `${line} < file`;

type OptionSpec = Readonly<
  Record<string, { readonly type: "string" | "boolean"; readonly multiple?: boolean }>
>;

export const GLOBAL_OPTIONS: OptionSpec = {
  json: { type: "boolean" },
  url: { type: "string" },
  account: { type: "string" },
  project: { type: "string" },
  secret: { type: "string", multiple: true },
};

/**
 * The words as the parser is to read them: a number below zero after an option that takes a
 * value, `--since -7` say, is that value, as `+3` is after `--due`; the parser alone reads it as
 * an option and refuses it as ambiguous. Whether the number is one the option takes is the
 * command's to say. A word after `--` is left as it is.
 */
function dashedNumbers(args: readonly string[], options: OptionSpec): string[] {
  const words: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at] ?? "";
    if (word === "--") {
      words.push(...args.slice(at));
      break;
    }
    const value = args[at + 1];
    if (
      word.startsWith("--") &&
      Object.hasOwn(options, word.slice(2)) &&
      options[word.slice(2)]?.type === "string" &&
      value !== undefined &&
      /^-\d+$/.test(value)
    ) {
      words.push(`${word}=${value}`);
      at += 1;
    } else {
      words.push(word);
    }
  }
  return words;
}

/** The options that name the one thing a command is about: with nothing after one, it names none. */
const NAMING: readonly string[] = ["run", "task", "project", "url", "account"];

/**
 * Refuses an option that names one thing and was given nothing, `--run "$RUN"` with a variable
 * that is empty: asked of the console, it was an address of nothing, and the answer said only
 * that nothing is there.
 */
function nothingNamed(values: Readonly<Record<string, unknown>>): void {
  const empty = NAMING.find((name) => {
    const value = values[name];
    return typeof value === "string" && value.trim() === "";
  });
  if (empty !== undefined) {
    throw misuse(`--${empty} was given nothing: say which after it, or leave it out.`);
  }
}

function parse(args: readonly string[], options: OptionSpec, allowPositionals = true) {
  const parsed = parsedOf(args, options, allowPositionals);
  nothingNamed(parsed.values);
  return parsed;
}

function parsedOf(args: readonly string[], options: OptionSpec, allowPositionals: boolean) {
  try {
    return parseArgs({
      args: dashedNumbers(args, { ...GLOBAL_OPTIONS, ...options }),
      options: { ...GLOBAL_OPTIONS, ...options },
      allowPositionals,
      strict: true,
      // The words in the order they were typed, for a search, whose words are every bare word.
      tokens: true,
    });
  } catch (error) {
    throw misuse(refusedByParser(error));
  }
}

/**
 * The words of a search as they were typed (ADR-0179): what `--search` was given and every
 * bare word, in their order, as the skillcdn command takes every word after `find` as the
 * query. So `--search card news` asks for two words, where the second was once read as a
 * folder and the search, of one word in a folder nobody named, found nothing. Nothing where no
 * `--search` was typed: a bare word is then the command's own to read.
 */
function searchTyped(parsed: ReturnType<typeof parse>): string | undefined {
  if (typeof parsed.values.search !== "string") {
    return undefined;
  }
  const typed: string[] = [];
  for (const token of parsed.tokens) {
    if (token.kind === "positional") {
      typed.push(token.value);
    } else if (token.kind === "option" && token.name === "search" && token.value !== undefined) {
      typed.push(token.value);
    }
  }
  return typed.join(" ").trim();
}

/**
 * What the parser refused, in the command's own words (ADR-0167): an option that is none of
 * the command's is said as that, before the forms of the command, which name those it takes;
 * what the parser says of a value is said as it says it, without its advice on other things.
 */
function refusedByParser(error: unknown): string {
  if (!(error instanceof Error)) {
    return "The arguments were not understood.";
  }
  const code = "code" in error ? String(error.code) : "";
  // What was typed is between the parser's first quote and the one its sentence goes on
  // after: a word may hold a quote of its own (`it's`), and is said whole.
  const ADVICE = ". To specify a positional argument ";
  const named =
    (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
      ? /^Unknown option '(.*?)'(?:\. To specify a positional argument .*)?$/s
      : /^Unexpected argument '(.*)'\. This command does not take positional arguments$/s
    ).exec(error.message)?.[1] ??
    /'([^']*)'/.exec(error.message)?.[1] ??
    "";
  if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
    // A word of a report or a title may begin with a dash, and is then no option at all:
    // said where the command takes a word, and what was typed does not read as an option.
    const dashed =
      !error.message.includes(ADVICE) || /^--[a-z][a-z0-9-]*$/.test(named)
        ? ""
        : " A word that begins with - and is no option goes after --.";
    return `Not an option of this command: ${named}.${dashed} Every command takes --json, --project, --url and --account; this one:`;
  }
  if (code === "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL") {
    return `This command takes no word beside its options: ${named}.`;
  }
  return error.message;
}

type Values = ReturnType<typeof parse>["values"];

const text = (values: Values, name: string): string | undefined => {
  const value = values[name];
  return typeof value === "string" ? value : undefined;
};
const on = (values: Values, name: string): boolean => values[name] === true;
const texts = (values: Values, name: string): string[] => {
  const value = values[name];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return typeof value === "string" ? [value] : [];
};

/** The secrets the words of a command are let through with, by name (`--secret`, ADR-0398): what is no such name is no name here either. */
function secretsNamed(values: Values): readonly string[] {
  const names = texts(values, "secret");
  const none = names.find((name) => !isSecretName(name));
  if (none !== undefined) {
    throw misuse(
      "--secret takes the name of a secret, as the refusal of what you wrote says it, and never its value.",
    );
  }
  return names;
}

interface Session {
  readonly client: ConsoleClient;
  readonly url: string;
  /** The token the client holds: what `serve` carries the page's requests with. */
  readonly token: string;
  /** The person's login at the console, when the login kept knows it. */
  readonly account: string | undefined;
  /** Where the token came from: the environment's pair, or a login kept here. */
  readonly via: "environment" | "login";
  /** What the command keeps, as it was read for this command. */
  readonly credentials: Credentials | undefined;
  readonly json: boolean;
  /**
   * The project the command works in: named by `--project`, the environment, or the working
   * directory; where none is, the only one the member may work in (ADR-0112).
   */
  project(): Promise<ProjectClient>;
  /**
   * The same for what changes how others work in it, its rules, its members, its goals: only
   * where it is named, since nobody said that this is the project they mean. `orElse` ends the
   * refusal with what else may have been meant.
   */
  projectSaid(orElse?: string): Promise<ProjectClient>;
  /** The key of that project, or nothing where none is named and there is not one alone. */
  projectKey(): Promise<string | undefined>;
  /** The key with what named it, for `whoami` to say (ADR-0112); nothing when none is named. */
  projectNamed(): { readonly key: string; readonly source: ProjectSource } | undefined;
  /** The projects the member may work in, asked once and only where none is named. */
  projectsHere(): Promise<readonly RestProject[]>;
}

/**
 * What named the project a command works in, in the order they win: the flag, the environment,
 * the directory's file, with the directory that holds it where the store says.
 */
type ProjectSource =
  | { readonly kind: "flag" }
  | { readonly kind: "environment" }
  | { readonly kind: "directory"; readonly directory: string | undefined };

/**
 * What is said of a project the console does not have, or does not show the member: the key,
 * the console and what named the key, then the two things a person can do about it, each
 * something to ask for or to do. An agent that reads only "not found" guesses at causes; one of
 * these two is always the one. `login` is the member's, where the command knows it. Both are
 * said as what is done and by whom, never as a command to whoever reads: an agent told to do
 * as it saw fit took "bind this directory anew" for its own step, bound the checkout to another
 * project and went on with no task. Which key is right is the repository's agreement's to say,
 * or the person's.
 */
function unseenProjectWords(
  url: string,
  named: { readonly key: string; readonly source: ProjectSource },
  login: string | undefined,
): string {
  const right =
    "the right one, the key the repository's agreement names or the one the person says";
  const mend =
    named.source.kind === "directory"
      ? `the directory is bound to ${right}, with ${lineToRun("console use <key>")}`
      : named.source.kind === "environment"
        ? `CONSOLE_PROJECT is set to ${right}, or unset`
        : `--project is given ${right}`;
  return [
    `project.not_found: ${url} has no project ${named.key}, or it is not yours to see. The key is named by ${sourceWords(named.source)}.`,
    `Where the project is there and you are not in it, one of its owners lists you: ${lineForAnother(`console member add ${login ?? "<your login>"} --project ${named.key}`)}. Where the key is wrong, ${mend}; ${lineToRun("console projects")} lists the projects you may work in at this console.`,
  ].join("\n");
}

/**
 * The console's refusal of the project a directory or the environment names, with the words
 * above: still the refusal it was, for the code that reads one (a decision is looked for
 * elsewhere when its project is not found), and said in full where the command ends on it.
 */
class UnseenProject extends ApiError {
  readonly words: string;

  constructor(refusal: ApiError, words: string) {
    super(refusal.status, refusal.code, refusal.message);
    this.name = "UnseenProject";
    this.words = words;
  }
}

/**
 * A project's client whose refusals as `project.not_found` carry `words`: every command that
 * works in the directory's project goes through one, so that the refusal names the key, the
 * console and what named it wherever it is met, and no command says it for itself.
 */
function namingUnseen(project: ProjectClient, words: () => string): ProjectClient {
  return new Proxy(project, {
    get(target, property, receiver) {
      const member: unknown = Reflect.get(target, property, receiver);
      if (typeof member !== "function") {
        return member;
      }
      return (...args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(member, target, args);
        return result instanceof Promise
          ? result.catch((error: unknown) => {
              throw error instanceof ApiError && error.code === "project.not_found"
                ? new UnseenProject(error, words())
                : error;
            })
          : result;
      };
    },
  });
}

/** Where a project's key came from, as `whoami` and its refusal say it. */
function sourceWords(source: ProjectSource): string {
  switch (source.kind) {
    case "flag":
      return "--project";
    case "environment":
      return "CONSOLE_PROJECT";
    case "directory":
      return source.directory === undefined
        ? DIRECTORY_FILE
        : `${DIRECTORY_FILE} in ${source.directory}`;
  }
}

/** How many projects are named to whoever named none. */
const PROJECTS_NAMED_AT_MOST = 12;

/** What whoever may work in no project is told: an administrator makes one, and anyone else is listed in one by an administrator. */
const inNoProject = async (client: ConsoleClient): Promise<string> =>
  (await client.me()).person?.role === "admin"
    ? `No projects you may work in. Make one: ${lineToRun('console project new <key> "<name>"')}`
    : "No projects you may work in. An administrator lists you in one, or opens one to the workspace, which has everyone in it.";

/** The keys of the projects there are to name, as many as are quickly read, with the line that lists the rest. */
function keysOf(projects: readonly RestProject[]): string {
  const more = projects.length - PROJECTS_NAMED_AT_MOST;
  return `${projects
    .slice(0, PROJECTS_NAMED_AT_MOST)
    .map((one) => one.key)
    .join(", ")}${more > 0 ? ` and ${more} more (${lineToRun("console projects")})` : ""}`;
}

/**
 * What a command in a project says where none was named: the projects there are to name, since
 * a list asked for next is one more request, and the line that names one for every command here;
 * or that there is none to name.
 */
const noProject = async (
  client: ConsoleClient,
  projects: readonly RestProject[],
): Promise<string> =>
  projects.length === 0
    ? await inNoProject(client)
    : `Say which project, --project <key>: ${keysOf(projects)}. For every command in this folder: ${lineToRun("console use <key>")}.`;

/** The one project there is, where there is one alone: what a command that names none works in (ADR-0112). */
const onlyOf = (projects: readonly RestProject[] | undefined): RestProject | undefined =>
  projects?.length === 1 ? projects[0] : undefined;

/** What the command keeps, or nothing; a file that cannot be read stops the command, and is never written over. */
async function loadCredentials(io: CliIo): Promise<Credentials | undefined> {
  try {
    return await io.store.load();
  } catch (error) {
    if (error instanceof CredentialsError) {
      throw failed(
        `${error.message} Move it away, then sign in again: ${lineToRun("console login --url <the console's origin>")}`,
      );
    }
    throw error;
  }
}

/**
 * What is about to be kept, where the credentials file would read it back; else the command
 * stops, and nothing is written. What a console answered comes to rest in that file, and
 * anything at an address may answer to nobody: kept beyond the file's own bounds, it would have
 * every later command stop on a file it cannot read, at every console.
 */
function fitting(next: Credentials, url: string): Credentials {
  if (!fitsFile(next)) {
    throw failed(
      `${url} answered what the command cannot keep: a code, a token or a name beyond the bounds a console's have. Nothing was kept. Check that the address is the console's, and sign in again.`,
    );
  }
  return next;
}

/** The console a directory is bound to, as an origin, when it names one. */
function directoryOrigin(settings: DirectorySettings | undefined): string | undefined {
  if (settings?.url === undefined) {
    return undefined;
  }
  try {
    return originOf(settings.url);
  } catch {
    throw failed(`.skillcdn-console.json names a console that is not an origin: ${settings.url}`);
  }
}

/** Why no console could be talked to, for the person who reads it. */
function wordsOf(failure: Exclude<Resolution, { ok: true }>): string {
  switch (failure.reason) {
    case "nothing":
      return `Not signed in. A person signs the command in: ${lineToRun("console login --url <the console's origin>")}`;
    case "environment_half":
      return `Both CONSOLE_URL and CONSOLE_TOKEN are needed in the environment, and only ${failure.have} is set: set both, or neither.`;
    case "no_login": {
      const whom = failure.account === undefined ? "" : ` as ${failure.account}`;
      const where =
        failure.source === "directory"
          ? `This directory works at ${failure.url}${whom}, where nobody is signed in here`
          : `Nobody is signed in here at ${failure.url}${whom}`;
      return `${where}: ${lineToRun(`console login --url ${failure.url}`)}. ${lineToRun("console logins")} lists the consoles signed in.`;
    }
    case "ambiguous":
      return `Several accounts are signed in at ${failure.url} (${failure.accounts.join(", ")}): add --account <login> to the command to say which, or bind this directory to one with ${lineToRun("console use <key> --account <login>")}.`;
  }
}

/**
 * The console a command talks to, and with what (ADR-0027): the address from the flag, the
 * environment, the directory or the default login, in that order, and then the token kept for
 * that address and no other. A token never travels to a console it was not made at.
 */
async function open(io: CliIo, values: Values): Promise<Session> {
  const directory = await io.directory.load();
  const flag = text(values, "url");
  const envUrl = io.env.CONSOLE_URL;
  const credentials = await loadCredentials(io);
  const resolved = resolveLogin({
    flagUrl: flag === undefined ? undefined : originOf(flag),
    flagAccount: text(values, "account"),
    envUrl: envUrl === undefined ? undefined : originOf(envUrl),
    envToken: io.env.CONSOLE_TOKEN,
    directoryUrl: directoryOrigin(directory),
    directoryAccount: directory?.account,
    ...handedDefault(io.env),
    credentials,
  });
  if (!resolved.ok) {
    if ("url" in resolved) {
      goingTo(resolved.url);
    }
    // Where an agent account's command is itself, its store may have what is not kept here.
    if (
      resolved.reason === "no_login" &&
      !(credentials?.logins ?? []).some(({ url }) => url === resolved.url)
    ) {
      const home = homeOf(io, credentials);
      if (home !== undefined && home.url !== resolved.url) {
        const { brought, not } = await bringConsoles(io, home, (url) => url === resolved.url).catch(
          () => ({ brought: false, not: [] }),
        );
        if (brought) {
          return await open(io, values);
        }
        const [left] = not;
        if (left !== undefined) {
          throw failed(
            `${wordsOf(resolved)}\nThe sign-in there in your secret store: ${left.why}.`,
          );
        }
      }
    }
    throw failed(wordsOf(resolved));
  }
  const { url, token } = resolved;
  goingTo(url, resolved.account, resolved.via);
  // Moments are printed in the workspace's time zone as the login kept it (ADR-0035); the
  // environment's pair keeps nothing, and they stay as the API gives them.
  setMomentZone(
    resolved.via === "login"
      ? credentials?.logins.find((kept) => kept.url === url && kept.account === resolved.account)
          ?.timeZone
      : undefined,
  );
  const client = clientOf(io, url, token, secretsNamed(values));
  const projectNamed = (): ReturnType<Session["projectNamed"]> => {
    const flagged = text(values, "project");
    if (flagged !== undefined) {
      return { key: flagged, source: { kind: "flag" } };
    }
    if (io.env.CONSOLE_PROJECT !== undefined) {
      return { key: io.env.CONSOLE_PROJECT, source: { kind: "environment" } };
    }
    return directory === undefined
      ? undefined
      : { key: directory.project, source: { kind: "directory", directory: directory.directory } };
  };
  let listing: Promise<readonly RestProject[]> | undefined;
  const projectsHere = () => {
    listing ??= client.projects().then(({ items }) => items);
    return listing;
  };
  const projectKey = async () => projectNamed()?.key ?? onlyOf(await projectsHere())?.key;
  // A key typed on the command is in front of whoever typed it; one the directory or the
  // environment named is not, and is said with the refusal.
  const projectOf = (named: NonNullable<ReturnType<typeof projectNamed>>): ProjectClient =>
    named.source.kind === "flag"
      ? client.project(named.key)
      : namingUnseen(client.project(named.key), () =>
          unseenProjectWords(url, named, resolved.account),
        );
  return {
    client,
    url,
    token,
    account: resolved.account,
    via: resolved.via,
    credentials,
    json: on(values, "json"),
    projectKey,
    projectNamed,
    projectsHere,
    async project() {
      const named = projectNamed();
      if (named === undefined) {
        const projects = await projectsHere();
        const only = onlyOf(projects);
        if (only === undefined) {
          throw failed(await noProject(client, projects));
        }
        workingInOnly(only.key);
        return client.project(only.key);
      }
      return projectOf(named);
    },
    async projectSaid(orElse = "") {
      const named = projectNamed();
      if (named === undefined) {
        throw failed(`${await noProject(client, await projectsHere())}${orElse}`);
      }
      return projectOf(named);
    },
  };
}

/**
 * The console for what only an agent account does, for itself and signed in as itself (ADR-0394):
 * its secrets, where it listens and what it says at a messenger, a wake it keeps. In a folder
 * bound to another console it is a member of, that is still its own: the one its runner names in
 * the environment of its sessions and jobs, whatever it is at the other; and where nothing
 * names one, the one sign-in kept here that is the account itself, for a folder bound to a
 * console where it is none. Standard error says where it went. An address or an account that
 * was typed, or that `CONSOLE_URL` names, is taken at its word.
 */
async function openOwn(io: CliIo, values: Values): Promise<Session> {
  const session = await open(io, values);
  const logins = session.credentials?.logins ?? [];
  const isHere = ({ url }: { readonly url: string }): boolean => url === session.url;
  const { defaultUrl: named, defaultAccount: as } = handedDefault(io.env);
  const itself = logins.filter((login) => login.self === true);
  const [own, ...more] =
    named === undefined
      ? itself.some(isHere)
        ? []
        : itself
      : logins.filter(({ url, account }) => url === named && (as === undefined || account === as));
  if (
    own === undefined ||
    more.length > 0 ||
    isHere(own) ||
    text(values, "url") !== undefined ||
    text(values, "account") !== undefined ||
    io.env.CONSOLE_URL !== undefined
  ) {
    return session;
  }
  io.stderr(
    `At ${own.url}, your own console, and not at ${session.url}: this is an agent account's own, kept where its runner is.\n`,
  );
  return await open(io, { ...values, url: own.url, account: own.account });
}

/** The console for a command about one agent account: its own where it says `me`, as `openOwn` has it. */
const openAbout = (io: CliIo, values: Values, given: string): Promise<Session> =>
  given === "me" ? openOwn(io, values) : open(io, values);

/** Prints what came back: the console's JSON on `--json`, the words otherwise. */
function answer(io: CliIo, session: Session, value: unknown, words: () => string): void {
  io.stdout(session.json ? `${JSON.stringify(value, null, 2)}\n` : `${words()}\n`);
}

/** An id as the console gives one. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A task as typed, without the mark every answer prints its number under: `#4` is 4. */
const unmarked = (ref: string): string => ref.trim().replace(/^#(?=\d+$)/, "");

/** A task of the project, as it was typed. */
const taskTyped = (project: ProjectClient, ref: string): Promise<RestTask> =>
  project.task(unmarked(ref));

/** The task `--task` names, by its number or its id; what is neither is refused before the console is asked, with nothing advised of it. */
function taskNamed(values: Values): string | undefined {
  const given = text(values, "task");
  if (given === undefined) {
    return undefined;
  }
  const ref = unmarked(given);
  if (/^\d{1,9}$/.test(ref) && Number(ref) > 0) {
    return String(Number(ref));
  }
  if (!ID.test(ref)) {
    throw misuse(
      `Not a task: ${given}. --task takes its number, as ${lineToRun("console tasks")} prints it, or its id.`,
    );
  }
  return ref.toLowerCase();
}

/** A task as the command was given it, by its number or its id. */
const taskGiven = (ref: string): string => (/^[0-9]+$/.test(ref) ? `#${ref}` : `the task ${ref}`);

/** Words with commas between them, and `or` before the last. */
const oneOf = (words: readonly string[]): string =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;

/** The runs on a task named by its number or its id, among some that were read. */
const runsOn = (runs: readonly RestRunBrief[], ref: string): readonly RestRunBrief[] =>
  runs.filter((run) => String(run.taskNumber) === ref || run.taskId === ref);

/** That several open runs may be meant, with what says which: each one's task, or, where they are on one task, each one's id. */
function severalRuns(runs: readonly RestRunBrief[]): CliExit {
  const tasks = [...new Set(runs.map((run) => run.taskNumber))].sort((a, b) => a - b);
  return failed(
    tasks.length > 1
      ? `run.ambiguous: runs of yours are open on ${tasks.map((number) => `#${number}`).join(", ")}. Say which task: ${oneOf(tasks.map((number) => `--task ${number}`))}.`
      : [
          `run.ambiguous: ${runs.length} runs of yours are open on #${tasks[0]}. Say which:`,
          ...runs.map(
            (run) =>
              `  --run ${run.id}  begun ${moment(run.startedAt)}, ${run.reportCount} report${run.reportCount === 1 ? "" : "s"}, last heard ${moment(run.lastHeardAt)}`,
          ),
        ].join("\n"),
  );
}

/** The options that say which run a command is on, which every command on a run takes. */
const RUN_OPTIONS: OptionSpec = { run: { type: "string" }, task: { type: "string" } };

/** What a command names its run by: its id (`--run`), its task (`--task`), or neither; never both. */
function runNamed(values: Values): { given: string | undefined; ref: string | undefined } {
  const given = text(values, "run");
  const ref = taskNamed(values);
  if (given !== undefined && ref !== undefined) {
    throw misuse(
      "Say one of --task and --run: --task <number|id> is your open run on that task, --run <id> a run by its id",
    );
  }
  return { given, ref };
}

/**
 * The run a command on a run means: the one named by its id (`--run`), the one open run of this
 * token on the task named (`--task`), else its one open run in the project.
 */
async function currentRun(
  session: Session,
  project: ProjectClient,
  values: Values,
  /** What the command does with no run at all, where it has such a form: said after the refusal. */
  otherwise = "",
): Promise<string> {
  const { given, ref } = runNamed(values);
  if (given !== undefined) {
    return given;
  }
  // The brief form: a command on a run asks which run is open every time, and needs no report
  // of it, where a long run has many.
  const { items: open_ } = await project.runBriefs({ open: true, mine: true });
  const items = ref === undefined ? open_ : runsOn(open_, ref);
  const [only] = items;
  if (only !== undefined && items.length === 1) {
    return only.id;
  }
  if (items.length === 0) {
    // A run is its person's, and `mine` is this token's: a run begun through another of the
    // person's agents, or before the command was signed in again, is open all the same, and
    // goes on by its id. It is named before any word of taking, since a take of its task with
    // --over would end it, a run that waits for a decision included.
    const others = await openRunsOfThePerson(session, project);
    const theirs = ref === undefined ? others : runsOn(others, ref);
    const where = ref === undefined ? "in this project" : `on ${taskGiven(ref)}`;
    if (theirs.length > 0) {
      throw begunElsewhere(theirs, where, otherwise);
    }
    const over = ref === undefined ? undefined : await lastRunOn(project, ref);
    if (over !== undefined) {
      throw failed(
        `run.over: your run on #${over.taskNumber} is over: ${over.status} at ${moment(over.endedAt ?? over.lastHeardAt)}. What is to be added to the task now is a comment: ${lineToRun(`console comment ${over.taskNumber} "<markdown>"`)}. To work on it again begins another run: ${lineToRun(`console take ${over.taskNumber}`)}`,
      );
    }
    throw failed(
      `run.none: no run of yours is open ${where}. Take ${ref === undefined ? "a task" : "it"} first: ${lineToRun(`console take ${ref ?? "<number>"}`)}${open_.length === 0 ? "" : `. Yours are open on ${open_.map((run) => `#${run.taskNumber}`).join(", ")}`}${otherwise === "" ? "" : `; or${otherwise}`}`,
    );
  }
  throw severalRuns(items);
}

/** That a run of the asker's is open and was begun through another agent of theirs, or before a new sign-in: which, and how to go on with it. */
function begunElsewhere(theirs: readonly RestRunBrief[], where: string, otherwise = ""): CliExit {
  const one = theirs.length === 1;
  return failed(
    [
      `run.none: no run begun through this agent is open ${where}; ${theirs.length} of yours begun through another agent, or before a new sign-in, ${one ? "is" : "are"} open:`,
      ...theirs.map((run) => `  ${formatRunLine(run)}`),
      `Go on with ${one ? "it" : "one of them"}: add --run <id> to the command. A run is its person's, whichever of their agents began it; a take of its task ends it only with --over.${otherwise === "" ? "" : ` Or${otherwise}`}`,
    ].join("\n"),
  );
}

/**
 * The latest run of this token on a task, where it is over: what a command that is said again
 * after its answer was lost meant. A task that is not there is refused as one is anywhere.
 */
async function lastRunOn(project: ProjectClient, ref: string): Promise<RestRunBrief | undefined> {
  const { id } = await project.task(ref);
  const { items } = await project.runBriefs({ task: id, mine: true, limit: 1 });
  return items[0]?.endedAt == null ? undefined : items[0];
}

/**
 * The open runs of the project that are for the person the command acts as, whichever of their
 * agents began them: what a command on a run looks through when none was begun with its own
 * token. A courtesy before a refusal: where the console refuses to say, there are none.
 */
async function openRunsOfThePerson(
  session: Session,
  project: ProjectClient,
): Promise<readonly RestRunBrief[]> {
  const person = (await answeredOrNothing(session.client.me()))?.person ?? undefined;
  const found =
    person === undefined
      ? undefined
      : await answeredOrNothing(project.runBriefs({ person: person.id, open: true }));
  return found?.items ?? [];
}

/** A Markdown body: from `--file`, from standard input for `-`, or as given. */
async function bodyOf(
  io: CliIo,
  values: Values,
  given: string | undefined,
): Promise<string | undefined> {
  const file = text(values, "file");
  if (file !== undefined) {
    return io.readFile(file);
  }
  return given === "-" ? io.readStdin() : given;
}

/** The hosts a token may travel to in the clear: this machine, and no other. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

function originOf(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (
    url === undefined ||
    !/^https?:$/.test(url.protocol) ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw misuse(
      `Not an origin: ${value}. Say the console's address without a path, such as https://console.example.com`,
    );
  }
  // A token travels over https; in the clear only to this machine, where a console is run for development.
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw misuse(
      `Not a safe origin: ${value}. A token travels over https only; http is for a console on this machine (localhost).`,
    );
  }
  return url.origin;
}

function stateOf(value: string | undefined): TaskState | undefined {
  if (value === undefined) {
    return undefined;
  }
  const found = TASK_STATES.find((state) => state === value);
  if (found === undefined) {
    throw misuse(`Not a state: ${value}. One of ${TASK_STATES.join(", ")}`);
  }
  return found;
}

function priorityOf(value: string | undefined): TaskPriority | undefined {
  if (value === undefined) {
    return undefined;
  }
  const found = TASK_PRIORITIES.find((priority) => priority === value);
  if (found === undefined) {
    throw misuse(`Not a priority: ${value}. One of ${TASK_PRIORITIES.join(", ")}`);
  }
  return found;
}

function goalStateOf(value: string | undefined): GoalState | undefined {
  if (value === undefined) {
    return undefined;
  }
  const found = GOAL_STATES.find((state) => state === value);
  if (found === undefined) {
    throw misuse(`Not a state of a goal: ${value}. One of ${GOAL_STATES.join(", ")}`);
  }
  return found;
}

/** Today, as a day: by the workspace's clock, as every moment is printed, where the login kept its zone; else by this machine's. */
const todayOf = (io: CliIo): string => dayInWorkspace(io.now()) ?? dayOfDate(new Date(io.now()));

/**
 * A day as a flag takes one: `2026-10-24`, `today`, `tomorrow`, or `+<n>` days from today; and
 * `none` where a field may be cleared, which is `null` on the wire.
 */
function dayOf(io: CliIo, value: string | undefined, clearable = false): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (clearable && value === "none") {
    return null;
  }
  return dayNamed(value, todayOf(io));
}

/** The day a word names, counted from a today: `2026-10-24`, `today`, `tomorrow`, or `+<n>` days on. */
function dayNamed(value: string, today: string): string {
  if (value === "today") {
    return today;
  }
  if (value === "tomorrow") {
    return addDays(today, 1);
  }
  const ahead = /^\+(\d{1,3})$/.exec(value);
  if (ahead !== null) {
    return addDays(today, Number(ahead[1]));
  }
  if (!isDay(value)) {
    throw misuse(`Not a day: ${value}. Say it as 2026-10-24, today, tomorrow, or +7`);
  }
  return value;
}

/** A value a field is set to, or `none` to clear it, which is `null` on the wire. */
const orNone = (value: string | undefined): string | null | undefined =>
  value === "none" ? null : value;

/** The id of the member a flag names: `me`, or one of the workspace as `personOf` reads the word. */
async function personIdOf(
  session: Session,
  value: string | undefined,
): Promise<string | null | undefined> {
  if (value === undefined) {
    return undefined;
  }
  if (value === "none") {
    return null;
  }
  if (value === "me") {
    const me = await session.client.me();
    if (me.person === null) {
      throw failed(`The console does not know this token. Sign in again: ${signInAgain()}`);
    }
    return me.person.id;
  }
  return (await personOf(session, value)).id;
}

/**
 * The member a word names, among the workspace's, wherever a command takes one: by their exact
 * login as people sign in, by `@handle`, or by a handle alone where no login is spelled so, a
 * login first as a bare word always was. Whom the console finds for the asker is the policy's
 * (ADR-0035): whom it shows them, and, for an owner of a project, anyone of the workspace, so
 * that someone the People page does not show can still be listed. A name they may not see is
 * answered as a name nobody has, and the names offered beside it are of their own listing alone.
 */
async function personOf(session: Session, word: string): Promise<RestPersonFound> {
  const { name, handleOnly, handleLike } = nameGiven(word);
  const found =
    (handleOnly || name.length === 0 ? undefined : await session.client.findPerson(name)) ??
    (handleLike ? await session.client.findPerson(`@${name}`) : undefined);
  if (found !== undefined) {
    return found;
  }
  // A help and no more: where the listing cannot be read, the refusal is said without it.
  const seen = await session.client.people().catch(() => undefined);
  throw misuse(
    `Nobody of the workspace is called ${word} by login, by @handle or by a handle alone, or they are not yours to see: ${lineToRun("console people")} lists whom you see.${nearLine(nearNames(word, seen?.items ?? []))}`,
  );
}

/**
 * The handle of the agent account a word names in an agent command: by its handle, with or
 * without the `@`, as these commands always took one, else by the login it signs in with. It is
 * read among the accounts the console lists for the asker, which are the ones it answers of by
 * handle, so that an account they may not see is one nobody has, and the names offered beside
 * the refusal are of that listing alone. `me` is the account's own word and is left as it is.
 */
async function accountOf(session: Session, word: string): Promise<string> {
  const { name, handleOnly } = nameGiven(word);
  if (name === "me") {
    return name;
  }
  const called = name.toLowerCase();
  const { items } = await session.client.agents();
  const byHandle = items.find((item) => item.person.handle === called);
  const byLogin =
    byHandle !== undefined || handleOnly
      ? []
      : items.filter((item) => item.person.login.toLowerCase() === called);
  const [one, another] = byHandle === undefined ? byLogin : [byHandle];
  if (another !== undefined) {
    // Two rows that carry one login are two accounts: which was meant is not guessed.
    throw failed(
      `Several agent accounts sign in as ${name}: ${byLogin.map((item) => `@${item.person.handle}`).join(", ")}. Say which by its handle.`,
    );
  }
  if (typeof one?.person.handle === "string") {
    return one.person.handle;
  }
  throw failed(
    `agent.not_found: no agent account is called ${word} by handle, with or without the @, or by login, or it is not yours to see: ${lineToRun("console agents")} lists those you see.${nearLine(
      nearNames(
        word,
        items.map((item) => item.person),
      ),
    )}`,
  );
}

/**
 * The handle `console agent <handle|me>` reads or keeps: as `accountOf` finds it, and for `me`
 * the handle of the account signed in, which the console says. The console's address of one
 * account takes a handle alone, and the pages an agent reads say `console agent me`
 * (ADR-0292, ADR-0293): 0.7.4 sent the word on and was refused, `agent.not_found`.
 */
async function ownOrNamedAccountOf(session: Session, word: string): Promise<string> {
  const named = await accountOf(session, word);
  if (named !== "me") {
    return named;
  }
  const { person } = await session.client.me();
  if (person === null) {
    throw failed(`The console does not know this token. Sign in again: ${signInAgain()}`);
  }
  if (person.kind !== "agent" || typeof person.handle !== "string") {
    throw misuse(
      `me is an agent account's word for itself, and you are signed in as a person. Say which account: ${lineToRun("console agent <handle>")}; ${lineToRun("console agents")} lists those you see.`,
    );
  }
  return person.handle;
}

/** Who sees whom, as the command takes it: with a hyphen or an underscore. */
const peopleVisibilityOf = (value: string): PeopleVisibility =>
  wordOf(value.replaceAll("-", "_"), PEOPLE_VISIBILITIES, "who sees whom");

/** One word of a vocabulary, or the refusal to understand. */
function wordOf<T extends string>(value: string, words: readonly T[], what: string): T {
  const found = words.find((word) => word === value);
  if (found === undefined) {
    throw misuse(`Not ${what}: ${value}. One of ${words.join(", ")}`);
  }
  return found;
}

const personRoleOf = (value: string): PersonRole =>
  wordOf(value, PERSON_ROLES, "a role in the workspace");
const providerOf = (value: string): ProviderKey =>
  wordOf(value, PROVIDER_KEYS, "a provider people sign in through");
const projectRoleOf = (value: string): ProjectRole =>
  wordOf(value, PROJECT_ROLES, "a role in a project");
const visibilityOf = (value: string): ProjectVisibility =>
  wordOf(value, PROJECT_VISIBILITIES, "a visibility");
const colorOf = (value: string): ColorName => wordOf(value, COLOR_NAMES, "a colour");
/** A colour, or `none` for the one the pages choose, which is `null` on the wire. */
const colorOrNoneOf = (value: string | undefined): ColorName | null | undefined =>
  value === undefined ? undefined : value === "none" ? null : colorOf(value);

function secondsOf(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const seconds = Number(value);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > MAX_WAIT_SECONDS) {
    throw misuse(`Not a number of seconds to wait: ${value}`);
  }
  return seconds;
}

/** The flags of a page of a listing: how many, from which one on. */
const PAGE_OPTIONS: OptionSpec = { limit: { type: "string" }, offset: { type: "string" } };

/** The page the flags ask for: `DEFAULT_PAGE_LIMIT` items from the first when nothing is said. */
function pageOf(values: Values): { readonly limit: number; readonly offset: number } {
  const limit = text(values, "limit");
  const offset = text(values, "offset");
  const page = {
    limit: limit === undefined ? DEFAULT_PAGE_LIMIT : Number(limit),
    offset: offset === undefined ? 0 : Number(offset),
  };
  if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > LIST_LIMIT) {
    throw misuse(`Not a number of items, 1 to ${LIST_LIMIT}: ${limit}`);
  }
  if (!Number.isInteger(page.offset) || page.offset < 0) {
    throw misuse(`Not a number of items to skip: ${offset}`);
  }
  return page;
}

/** One positional, and nothing else. */
function theOne(positionals: readonly string[], ask: string): string {
  const [first] = positionals;
  if (first === undefined || positionals.length > 1) {
    throw misuse(ask);
  }
  return first;
}

/** Exactly two words, for a command on a thing and a value. */
function theTwo(positionals: readonly string[], ask: string): readonly [string, string] {
  const [first, second] = positionals;
  if (first === undefined || second === undefined || positionals.length > 2) {
    throw misuse(ask);
  }
  return [first, second];
}

/**
 * What a command is handed that goes on after a refusal, since it waits for somebody or is part
 * of the way through: one request too many in a short time ends none of that, and is asked again
 * when the console said. A command that asks once says when to try again and ends.
 */
const patiently = (io: CliIo): CliIo =>
  io.fetchPatiently === undefined ? io : { ...io, fetch: io.fetchPatiently };

/**
 * What the console answered, or nothing where it refused to: for what a command says without it.
 * Where the console could not be asked, one request too many just then among it, the command ends
 * on that, and says when to try again where it was told, rather than say what is not so: that an
 * account listens nowhere, that nothing is kept for later, that a step is somebody else's.
 */
const answeredOrNothing = <T>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((error: unknown) => {
    if (!(error instanceof ApiError) || wasUnanswered(error)) {
      throw error;
    }
    return undefined;
  });

/**
 * The decision once answered, or as it stands when the wait is over. Each request asks the
 * console to hold it for a while, so the answer arrives as soon as a person gives it.
 */
/** Whatever waits for a decision's answer: the project's client, or the decision wherever it is (ADR-0068). */
interface Waiter {
  awaitDecision(id: string, waitSeconds: number): Promise<RestDecision>;
}

async function waitForAnswer(
  io: CliIo,
  project: Waiter,
  decision: RestDecision,
  seconds: number,
): Promise<RestDecision> {
  const deadline = io.now() + seconds * 1000;
  let current = decision;
  for (;;) {
    const left = deadline - io.now();
    if (current.answer !== null || left <= 0) {
      return current;
    }
    try {
      current = await project.awaitDecision(
        current.id,
        Math.max(1, Math.min(Math.ceil(left / 1000), WAIT_STEP_SECONDS)),
      );
    } catch (error) {
      const away = error instanceof ApiError && error.status === 503;
      if (!away && !wasOneTooMany(error)) {
        throw error;
      }
      // Nothing of the decision: it is asked again when the console said, or is said to wait
      // still where the wait is over before then. A workspace that only waits gives its place to
      // one that is used where a process holds many, and has one again a moment later.
      const pause = away ? AWAY_PAUSE_MS : (error.retryAfter ?? 0) * 1000;
      await io.sleep(Math.min(deadline - io.now(), Math.max(WAIT_PAUSE_MS, pause)));
      continue;
    }
    if (current.answer === null) {
      await io.sleep(WAIT_PAUSE_MS);
    }
  }
}

/** A decision raised about a task with no run (ADR-0255) is waited for the same way, and no run waits with it. */
const stillWaiting = (decision: RestDecision): string =>
  `Decision ${decision.id} still waits for a person${decision.run === null ? "." : "; the run waits with it."} Keep waiting with: ${lineToRun(`console decision ${decision.id} --wait 100`)}, as often as needed. Meanwhile, go on only with work that does not depend on the answer.`;

/**
 * Waits for the answer and says what it is, or that it is still to come. On `--json`, a decision
 * printed already as it was raised (`shown`) is printed again only with its answer.
 */
async function settle(
  io: CliIo,
  session: Session,
  project: Waiter,
  decision: RestDecision,
  seconds: number,
  shown = false,
  /** What is said where the decision still waits, in place of how an attended agent waits on. */
  waiting?: string,
): Promise<number> {
  const outcome =
    decision.answer === null && seconds > 0
      ? await waitForAnswer(io, project, decision, seconds)
      : decision;
  if (session.json) {
    if (!shown || outcome.answer !== null) {
      io.stdout(`${JSON.stringify(outcome, null, 2)}\n`);
    }
  } else {
    io.stdout(
      `${outcome.answer === null ? (waiting ?? stillWaiting(outcome)) : formatAnswer(outcome)}\n`,
    );
  }
  return outcome.answer === null ? EXIT.waiting : EXIT.ok;
}

/**
 * Whether the command is signed in as the account itself (ADR-0084), which is how an agent
 * account's own command is: what the login kept says, and nothing the environment's pair does.
 */
function signedInAsItself(session: Session): boolean {
  return (
    session.via === "login" &&
    session.credentials?.logins.find(
      (kept) => kept.url === session.url && kept.account === session.account,
    )?.self === true
  );
}

/**
 * The address of a task's page at the console the command talks to: the console's origin and
 * the path the pages route a task by (ADR-0010), made here and asked of no console. An agent
 * that tells a person of a task links this, and not the console's front page; nothing where
 * the command works in no project.
 */
async function taskPage(session: Session, number: number): Promise<string | undefined> {
  const key = await session.projectKey();
  return key === undefined ? undefined : `${session.url}${taskHref(key, number)}`;
}

/**
 * The address of a decision's page: in the project the command reached it in, else the
 * decision's own (ADR-0068), which whoever it reaches may open, in that project or not.
 */
async function decisionPage(session: Session, id: string, atItsAddress = false): Promise<string> {
  const key = atItsAddress ? undefined : session.projectNamed()?.key;
  return `${session.url}${key === undefined ? myDecisionHref(id) : decisionHref(key, id)}`;
}

type Command = (args: readonly string[], io: CliIo) => Promise<number>;

/**
 * Who the command is, in a few words: the login and the role, and an agent account by its
 * handle first, which is what it is called by everywhere and what its setup's guide says the
 * command names.
 */
function whoOf(person: {
  readonly login: string;
  readonly role: string;
  readonly handle: string | null;
}): string {
  return person.handle === null
    ? `${person.login} (${person.role})`
    : hasLogin(person.login)
      ? `@${person.handle} (${person.login}, ${person.role})`
      : `@${person.handle} (${person.role})`;
}

/**
 * Checks a token against the console, keeps it as the login at that console for that account,
 * and says who it is. A token the login replaces is given up at the console on the way.
 */
async function keep(
  io: CliIo,
  url: string,
  token: string,
  agent: string | undefined,
  asDefault: boolean,
  /** Whether what is kept is the command's own session, signed in as the account itself (ADR-0084). */
  self = false,
  /** Whether it says so: not for a command that says its own. */
  says = true,
): Promise<number> {
  // A connection answers its token once: one request too many just then must not lose it.
  const me = await clientOf(patiently(io), url, token).me();
  const person = me.person;
  if (person === null) {
    throw failed(
      "The console does not know this token. Make one on your Agents page and try again.",
    );
  }
  const credentials = (await loadCredentials(io)) ?? EMPTY_CREDENTIALS;
  const next = withLogin(
    credentials,
    {
      url,
      account: person.login,
      token,
      agent,
      since: new Date(io.now()).toISOString(),
      ...(self ? { self: true } : {}),
      timeZone: me.workspace.timeZone ?? undefined,
    },
    io.now(),
    { default: asDefault },
  );
  // A login kept at a console ends the connection that waited there (ADR-0129): its secret
  // is spent, and is kept no longer. Asked whether it can be kept before the token it replaces
  // is given up, so that none is given up for one that never was.
  const keeping = fitting(withoutPending(next, url, io.now()), url);
  const replaced = loginsAt(credentials, url).find((login) => login.account === person.login);
  if (replaced !== undefined && replaced.token !== token) {
    await clientOf(patiently(io), url, replaced.token)
      .giveUpToken()
      .catch((error: unknown) => {
        // One the console refuses is good for nothing as it is.
        if (wasUnanswered(error)) {
          io.stderr(
            replaced.self === true
              ? "The sign-in kept here before could not be ended at the console: it stands among the account's sign-ins until it is ended there, or left unused.\n"
              : "The token kept here before could not be given up at the console: a person removes it on the Agents page.\n",
          );
        }
      });
  }
  const kept = await io.store.save(keeping);
  // Where the environment's pair signs an agent account in, at its product's cloud, no file
  // lasts: its own sign-in at another console goes into its store, for its runner and for the
  // sessions after this one (ADR-0394). Whoever has no store is told nothing of one.
  const homeHere = homeOf(io, undefined);
  const stored: KeptInStore =
    homeHere === undefined || homeHere.url === url
      ? NOTHING_KEPT
      : await keepConsoles(homeHere.client, [
          { url, token, since: new Date(io.now()).toISOString() },
        ]);
  // A machine signed in to another console before goes on working at that one, and a command
  // typed next without `--url` goes there: said here, and carried by the lines below.
  goingTo(url, person.login);
  const usual = handedDefault(io.env).defaultUrl ?? defaultConsoleOf(next);
  const standing = usual === url ? ", the default console here" : "";
  const there = flagsWhereUnbound();
  const pair = io.env.CONSOLE_TOKEN === undefined ? undefined : readsAsOrigin(io.env.CONSOLE_URL);
  const elsewhere =
    pair !== undefined
      ? `CONSOLE_URL and CONSOLE_TOKEN are set in the environment, and go before a login: a command goes to ${pair} with that token${there.length === 0 ? "" : ` unless it says${there}`}, until both are unset.\n`
      : usual === url
        ? there.length === 0
          ? ""
          : `Another account is signed in at it here: a command says${there}, or its directory is bound to this one.\n`
        : usual === undefined
          ? `No console is the default here: a command says${there}, or its directory is bound to this one.\n`
          : `The default console here stays ${usual}: a command goes there unless it says${there}, or its directory is bound to this one.\n`;
  // Last, what holds where, never a next step: the line once said to bind this directory
  // next, and a folder that is no checkout of a project's repository, a desk or a home
  // directory, was bound to a project because it said so.
  // The keys are said, since whoever binds a checkout next would ask for them first.
  const projects = !says
    ? []
    : await clientOf(io, url, token)
        .projects()
        .then(
          ({ items }) => items,
          () => [],
        );
  const binding = `${elsewhere}Only a project's checkout is bound to it: ${lineToRun("console use <key>")}${projects.length === 0 ? ` (${lineToRun("console projects")} lists them)` : `, of ${keysOf(projects)}`}.`;
  // Where it is kept: the file, for a person at a terminal. Where no terminal shows the words,
  // an agent reads them, and the path of the one file it must never open is not handed to it.
  const where =
    io.terminal === false ? "on this machine by the command, and never shown" : `in ${kept}`;
  const [left] = stored.not;
  const inStore =
    left !== undefined
      ? `It is not in your secret store (${left.why}): where you work next you sign in there anew.\n`
      : stored.kept.length === 0
        ? ""
        : `It is in your secret store too, as ${keptConsoleName(url)}${stored.renewed.length === 0 ? "" : ", in the place of the older sign-in there"}: your runner asks that console with it, and your command finds it wherever you work next.\n`;
  if (!says) {
    return EXIT.ok;
  }
  io.stdout(
    self
      ? `Signed in to ${me.workspace.name} at ${url} as ${whoOf(person)}, the account itself${standing}: what this command does, ${person.login} does, and no agent is named beside it. The session is kept while it is used; its secret is kept ${where}.\n${inStore}${binding}\n`
      : `${agent === undefined ? "Signed in" : `Connected as "${agent}"`} to ${me.workspace.name} at ${url} as ${whoOf(person)}${standing}. The token is kept ${where}.\n${inStore}${binding}\n`,
  );
  return EXIT.ok;
}

const login: Command = async (args, io) => {
  const { values } = parse(
    args,
    {
      "token-stdin": { type: "boolean" },
      agent: { type: "string" },
      self: { type: "boolean" },
      default: { type: "boolean" },
      wait: { type: "string" },
    },
    false,
  );
  const credentials = await loadCredentials(io);
  const wanted =
    text(values, "url") ??
    io.env.CONSOLE_URL ??
    handedDefault(io.env).defaultUrl ??
    credentials?.default;
  if (wanted === undefined) {
    throw misuse(
      `Say where the console is: ${lineToRun("console login --url https://console.example.com")}`,
    );
  }
  const url = originOf(wanted);
  goingTo(url);
  const asDefault = on(values, "default");
  if (on(values, "token-stdin")) {
    const token = (await secretGiven(io, "Token (typed unseen; Enter ends it): ")).trim();
    if (token.length === 0) {
      throw failed("No token was given.");
    }
    return keep(io, url, token, undefined, asDefault);
  }
  // A connection (ADR-0011): a code a person approves on the console's own pages, and the token
  // handed over here once, never shown.
  const client = clientOf(io, url);
  // With --self the command asks to be the account itself (ADR-0084): whoever approves says
  // "this is me", and what is handed over is a session of the command's, in place of a token.
  const self = on(values, "self");
  // Where no terminal shows the command's words as they are printed, whoever runs it sees them
  // when it ends: an agent's host held the address and the code back until its own limit, two
  // minutes on, while a person waited for them. There the call that begins a connection says
  // them and ends, and the next call waits for the approval (ADR-0129).
  const attended = io.terminal !== false;
  const wait = text(values, "wait");
  const waitGiven = wait === undefined ? undefined : secondsOf(wait, 0);
  // The end of the wait is a moment as any other the command prints (ADR-0035): in the
  // workspace's time zone where a login at this console kept it, which is one zone whoever
  // signed in; on a first sign-in, when none is known yet, in the machine's own, since an agent
  // relays the moment to a person; as the API gave it where the machine says none.
  setMomentZone(credentials?.logins.find((login) => login.url === url)?.timeZone ?? io.timeZone);
  const again = lineToRun(`console login --url ${url}${self ? " --self" : ""}`);
  /** Whom the code is shown to, and what they do with it. */
  const asked = (page: string, code: string): string =>
    self
      ? `To sign this command in as an account itself, open ${page} signed in as that account, check that the page shows the code ${code}, and say that it is you.`
      : `To connect this agent, a person opens ${page} signed in, checks that the page shows the code ${code}, names the agent and approves.`;
  /** Forgets the connection kept for this console, and any whose code ran out; writes nothing where none was kept. */
  const forget = async (): Promise<void> => {
    const kept = await loadCredentials(io);
    if (kept === undefined || (kept.pending ?? []).length === 0) {
      return;
    }
    const next = withoutPending(kept, url, io.now());
    if (keepsNothing(next)) {
      await io.store.clear();
    } else {
      await io.store.save(next);
    }
  };

  // A connection a call before this one began at this console, of the kind this call asks for:
  // it is gone on with, and no new code is made while its code lasts.
  let waiting = pendingAt(credentials, url);
  if (waiting !== undefined && ((waiting.self === true) !== self || !lasts(waiting, io.now()))) {
    const ranOut = !lasts(waiting, io.now());
    await forget();
    if (ranOut) {
      io.stdout(`The code ${waiting.code} ran out before a person approved it. A new one:\n`);
    }
    waiting = undefined;
  }
  for (;;) {
    const resumed = waiting !== undefined;
    if (waiting === undefined) {
      // "<agent> on <machine>": the pages say the agent and keep the machine for a hover.
      const agent = text(values, "agent") ?? agentOf(io.env) ?? "An agent";
      const begun = await client.connect({
        agent: io.hostname === undefined ? agent : `${agent} on ${io.hostname}`,
        ...(self ? { as: "self" as const } : {}),
      });
      waiting = {
        url,
        secret: begun.secret,
        code: begun.code,
        page: begun.url,
        expiresAt: begun.expiresAt,
        interval: begun.interval,
        ...(self ? { self: true } : {}),
        ...(asDefault ? { default: true } : {}),
      };
      // Kept only where this call may end before the approval: at a terminal, with no wait
      // said, the secret stays in the process as it always did.
      if (!attended || waitGiven !== undefined) {
        await io.store.save(
          fitting(
            withPending((await loadCredentials(io)) ?? EMPTY_CREDENTIALS, waiting, io.now()),
            url,
          ),
        );
      }
    }
    const pending: PendingConnection = waiting;
    const until = moment(pending.expiresAt, "elsewhere");
    const end = Date.parse(pending.expiresAt);
    const seconds =
      waitGiven ?? (attended ? MAX_WAIT_SECONDS : resumed ? DEFAULT_LOGIN_WAIT_SECONDS : 0);
    // A call that begins a connection and waits for nothing says what a person does and ends:
    // the words reach whoever ran it now, and the next call waits. A call that goes on with a
    // connection says nothing before its wait where no terminal would show it.
    const told = !resumed && seconds === 0;
    if (!resumed || attended) {
      // The telling is a sentence of its own, before the one that names the command: read in
      // one sentence, an agent ran the command first and told its person after. And the wait
      // of the next call is said apart from the code's end, which an agent took for how long
      // that call waits, and gave it half an hour. At a terminal, told not to wait, the next
      // call there waits while the code lasts, and says so.
      const next = attended
        ? `it waits for the approval while the code lasts, until ${until}`
        : `it waits for the approval up to ${DEFAULT_LOGIN_WAIT_SECONDS} seconds a call, and the code lasts until ${until}`;
      io.stdout(
        told
          ? `${asked(pending.page, pending.code)}\n${self ? "Have that done now" : "Tell the person that address and that code now, in a message of its own"}, before you run the command again.\nThen run ${again} again: ${next}.\n`
          : `${asked(pending.page, pending.code)}\nWaiting for that, until ${until}.\n`,
      );
    }
    if (told) {
      return EXIT.ok;
    }
    // Where the call may end before the approval, it waits no longer than it was given, and no
    // longer than the code lasts; at a terminal with no wait said, until the console says how
    // the connection ended, as before.
    const bounded = waitGiven !== undefined || !attended;
    const deadline = Math.min(
      io.now() + seconds * 1000,
      Number.isFinite(end) ? end : Number.POSITIVE_INFINITY,
    );
    // A connection gone on with is claimed at once, since its person may have approved between
    // the two calls; one begun now, after the breath the console asked for, as before.
    let first = resumed;
    let gone = false;
    let pause = pending.interval * 1000;
    for (;;) {
      if (!first) {
        if (bounded && io.now() + pause > deadline) {
          if (pause > pending.interval * 1000) {
            // Held back for longer than the call has: it takes its time all the same, so that
            // whoever runs it again asks no sooner than the console said.
            await io.sleep(Math.max(0, deadline - io.now()));
          }
          break;
        }
        await io.sleep(pause);
      }
      first = false;
      pause = pending.interval * 1000;
      let claim: RestClaim;
      try {
        claim = await client.claimConnection(pending.secret);
      } catch (error) {
        if (error instanceof ApiError && error.code === "connect.not_found") {
          gone = true;
          break;
        }
        if (wasOneTooMany(error)) {
          // Nothing of the connection: its person may have approved it, and it is claimed when
          // the console said.
          pause = Math.max(pause, (error.retryAfter ?? 0) * 1000);
          continue;
        }
        throw error;
      }
      if (claim.status === "connected") {
        return keep(io, url, claim.secret, claim.token.name, asDefault || pending.default === true);
      }
      if (claim.status === "signed_in") {
        return keep(io, url, claim.secret, undefined, asDefault || pending.default === true, true);
      }
    }
    if (gone) {
      await forget();
      if (!resumed) {
        throw failed(
          `The connection was not approved in time, the person said it was not theirs, or it made way for others at a console where many asked at once. Run ${again} again for a new code.`,
        );
      }
      // A connection kept from a call before, which the console no longer knows, for one of the
      // causes its refusal names. It is forgotten, and a new one begun.
      io.stdout(
        `The code ${pending.code} is good no longer: it ran out, a person said the connection was not theirs, or it made way for others at a console where many asked at once. A new one:\n`,
      );
      waiting = undefined;
      continue;
    }
    // The wait this call was given is over and the code still lasts: the connection stays kept,
    // and the same command goes on waiting for it.
    io.stdout(
      `${self ? "Not signed in yet" : "Not approved yet"}. ${asked(pending.page, pending.code)}\nKeep waiting with: ${again}, as often as needed until ${until}.\n`,
    );
    return EXIT.waiting;
  }
};

const logout: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const credentials = await loadCredentials(io);
  const directory = await io.directory.load();
  const envNote = () => {
    if (io.env.CONSOLE_TOKEN !== undefined) {
      io.stdout("CONSOLE_TOKEN in the environment still holds a token: unset it.\n");
    }
  };
  if (credentials === undefined || credentials.logins.length === 0) {
    // Nobody is signed in; a connection that waited for a person is forgotten all the same
    // (ADR-0129), with its secret.
    if (credentials !== undefined && (credentials.pending ?? []).length > 0) {
      await io.store.clear();
      io.stdout("Not signed in here; the connection that waited for a person is forgotten.\n");
    } else {
      io.stdout("Not signed in here: nothing to forget.\n");
    }
    envNote();
    return EXIT.ok;
  }
  // Which login: the console the flag names, else the directory's, else the default, else the
  // one console signed in to; and the account the same way, where the console has several.
  const consoles = [...new Set(credentials.logins.map((login) => login.url))];
  const flag = text(values, "url");
  const handed = handedDefault(io.env);
  const url =
    flag === undefined
      ? (directoryOrigin(directory) ??
        handed.defaultUrl ??
        credentials.default ??
        (consoles.length === 1 ? consoles[0] : undefined))
      : originOf(flag);
  if (url === undefined) {
    throw failed(
      `Several consoles are signed in here; say which: ${lineToRun("console logout --url <origin>")}. ${lineToRun("console logins")} lists them.`,
    );
  }
  const account = accountNamedAt(url, {
    flagAccount: text(values, "account"),
    directoryUrl: directoryOrigin(directory),
    directoryAccount: directory?.account,
    ...handed,
    credentials,
  });
  const at = loginsAt(credentials, url);
  const chosen = account === undefined ? at : at.filter((login) => login.account === account);
  const [login] = chosen;
  if (login === undefined) {
    const whom = account === undefined ? "" : ` as ${account}`;
    // Nobody to sign out there; a connection that waits for a person at that console is
    // forgotten all the same (ADR-0129): signing out of a console leaves no secret of it here.
    if (pendingAt(credentials, url) !== undefined) {
      await io.store.save(withoutPending(credentials, url, io.now()));
      io.stdout(
        `Nobody is signed in here at ${url}${whom}; the connection that waited for a person there is forgotten.\n`,
      );
      envNote();
      return EXIT.ok;
    }
    throw failed(
      `Nobody is signed in here at ${url}${whom}: nothing to forget. ${lineToRun("console logins")} lists the consoles signed in.`,
    );
  }
  if (chosen.length > 1) {
    throw failed(
      `Several accounts are signed in at ${url} (${chosen.map((kept) => kept.account ?? "?").join(", ")}); say which: ${lineToRun(`console logout --url ${url} --account <login>`)}`,
    );
  }
  // The token is given up at the console first, so that it is good for nothing from now on;
  // one the console no longer knows is gone already. A console out of reach leaves it to the
  // Agents page, and the person is told so. A console that keeps it because the person is out
  // (ADR-0044) is told so too: the token is theirs again when they are back in.
  let outcome: "gone" | "kept" | "left" = "gone";
  try {
    await clientOf(patiently(io), url, login.token).giveUpToken();
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === "auth.deactivated" || error.code === "auth.not_admitted")
    ) {
      outcome = "kept";
    } else if (!(error instanceof ApiError && error.code === "auth.required")) {
      outcome = "left";
    }
  }
  // What an agent account's store has of it is good for nothing with it, and goes too.
  const home = homeOf(io, credentials);
  const name = keptConsoleName(url);
  if (outcome !== "kept" && home !== undefined && home.url !== url && name !== undefined) {
    await home.client
      .secret(name)
      .then(async ({ value }) => value === login.token && (await home.client.removeSecret(name)))
      .catch(() => undefined);
  }
  // A connection that waited at this console goes with its login (ADR-0129), as does any
  // whose code ran out: signing out leaves no secret of the console here.
  const next = withoutPending(
    withoutLogin(credentials, url, io.now(), login.account),
    url,
    io.now(),
  );
  if (keepsNothing(next)) {
    await io.store.clear();
  } else {
    await io.store.save(next);
  }
  const whom = login.account === undefined ? "" : ` as ${login.account}`;
  io.stdout(
    outcome === "gone"
      ? `Signed out of ${url}${whom}: the token is given up at the console and forgotten here.\n`
      : outcome === "kept"
        ? `Signed out of ${url}${whom} here: the console keeps the token while the person is out, for when they are back in.\n`
        : `Signed out of ${url}${whom} here, but the console could not be reached to give the token up: a person removes it on the Agents page.\n`,
  );
  envNote();
  return EXIT.ok;
};

/** The consoles this machine is signed in to, with the account at each; never a token. */
const logins: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const credentials = await loadCredentials(io);
  // Where a command typed here goes that nothing else names a console for: in a session of a
  // runner, to the runner's as its account, whatever is kept.
  const { defaultUrl: usual = credentials?.default, defaultAccount } = handedDefault(io.env);
  const kept = (credentials?.logins ?? []).map((login) =>
    own("console logins, one of logins", {
      url: login.url,
      account: login.account ?? null,
      agent: login.agent ?? null,
      // The command's own session, signed in as the account itself (ADR-0084), where so.
      self: login.self === true,
      since: login.since ?? null,
      default:
        usual === login.url && (defaultAccount === undefined || defaultAccount === login.account),
    }),
  );
  // The connections that wait for a person while their codes last (ADR-0129): the console, the
  // code and its end, never the secret; one whose code ran out is not shown.
  const waiting = (credentials?.pending ?? [])
    .filter((pending) => lasts(pending, io.now()))
    .map((pending) =>
      own("console logins, one of waiting", {
        url: pending.url,
        code: pending.code,
        expiresAt: pending.expiresAt,
        self: pending.self === true,
      }),
    );
  if (on(values, "json")) {
    io.stdout(
      `${JSON.stringify(
        own("console logins", {
          default: usual ?? null,
          logins: kept,
          ...(waiting.length === 0 ? {} : { waiting }),
        }),
        null,
        2,
      )}\n`,
    );
    return EXIT.ok;
  }
  const lines = [
    ...kept.map(
      (login) =>
        `${login.url}  ${login.account ?? "(account unknown)"}${login.agent === null ? "" : `  ${login.agent}`}${login.self ? "  as the account itself" : ""}${login.since === null ? "" : `  since ${login.since.slice(0, 10)}`}${login.default ? "  (default)" : ""}`,
    ),
  ];
  for (const pending of waiting) {
    // The code's end as login printed it: in the zone a login at that console kept, else the machine's.
    setMomentZone(
      credentials?.logins.find((login) => login.url === pending.url)?.timeZone ?? io.timeZone,
    );
    lines.push(
      `${pending.url}  waits for a person to approve the code ${pending.code}, until ${moment(pending.expiresAt, "elsewhere")}: ${lineToRun(`console login --url ${pending.url}${pending.self ? " --self" : ""}`)}`,
    );
  }
  if (kept.length === 0) {
    lines.unshift(
      `Not signed in anywhere here: ${lineToRun("console login --url <the console's origin>")}`,
    );
  }
  io.stdout(`${lines.join("\n")}\n`);
  return EXIT.ok;
};

/** The agent the command runs under, where its environment says so: what a connection is named by default. */
function agentOf(env: CliIo["env"]): string | undefined {
  if (env.CLAUDECODE !== undefined) {
    return "Claude Code";
  }
  if (Object.keys(env).some((key) => key.startsWith("CODEX_"))) {
    return "Codex";
  }
  return undefined;
}

/**
 * Keeps the workspace's time zone on the login the command used (ADR-0035), so that moments are
 * printed in it from now on without asking; the environment's pair keeps nothing.
 */
async function rememberZone(io: CliIo, session: Session, zone: string | undefined): Promise<void> {
  setMomentZone(zone);
  if (session.via !== "login" || session.credentials === undefined) {
    return;
  }
  const kept = session.credentials.logins.find(
    (login) => login.url === session.url && login.account === session.account,
  );
  if (kept === undefined || kept.timeZone === zone) {
    return;
  }
  // Kept anew, and so without a connection whose code ran out (ADR-0129).
  await io.store.save(
    fitting(withLogin(session.credentials, { ...kept, timeZone: zone }, io.now()), session.url),
  );
}

/**
 * How a task is worked, as `whoami` says it to an agent that begins with nothing: by taking it,
 * and from what a take prints (ADR-0217). A run open on the task is the take's to say, which
 * goes on with one of this sign-in's and ends another only with `--over`. Work given with no
 * task has no number to take, and is written and taken in one command: said here too, since
 * an agent given work in chat reads nothing else before it begins.
 */
const workedByTaking = (): string =>
  `A task is worked by taking it, nothing read first: ${lineToRun("console take <number>")} prints the task, the rules and a run's commands. Work with no task: ${lineToRun('console task new "<title>" --take')}.`;

const whoami: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const me = await session.client.me();
  const person = me.person;
  if (person === null) {
    throw failed(`The console does not know this token. Sign in again: ${signInAgain()}`);
  }
  await rememberZone(io, session, me.workspace.timeZone ?? undefined);
  // The project the directory names is asked of the console (ADR-0112): a key repeated from a
  // file says nothing of whether this console has the project, or shows it to this member, and
  // an agreement has its agents check the binding with this command before the first one on
  // the board. Where the key came from is said either way, since that is where it is mended.
  const named = session.projectNamed();
  const key = named?.key;
  let projectName: string | undefined;
  // An archived project is still the directory's (ADR-0193): read, and written in by nobody,
  // which is said here, before the first command that would write.
  let projectArchived = false;
  if (named !== undefined) {
    try {
      const found = await session.client.project(named.key).get();
      projectName = found.name;
      projectArchived = found.archivedAt !== null;
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "project.not_found")) {
        throw error;
      }
    }
  }
  const missing = named !== undefined && projectName === undefined;
  // Where nothing names one, that is said first, and the only one there is after it: an
  // agreement sends its agents to the board where this names a project, which a folder that is
  // bound to none does not. Those there are to name would be asked for next.
  const projects =
    named === undefined ? await session.projectsHere().catch(() => undefined) : undefined;
  const only = onlyOf(projects);
  const projectWords =
    named === undefined
      ? `; no project named here${
          only !== undefined
            ? `: a command on the board works in ${only.key}, the only one you may work in`
            : projects === undefined
              ? ""
              : projects.length === 0
                ? ", and you are in none yet"
                : `: --project <key>, of ${keysOf(projects)}`
        }`
      : projectName === undefined
        ? `; project ${named.key}, named by ${sourceWords(named.source)}, which this console does not have or does not show you`
        : `; project ${named.key} (${projectName}), named by ${sourceWords(named.source)}${projectArchived ? `, which is archived: it is read, and nothing is written in it until an administrator restores it (${lineForAnother(`console project restore ${named.key}`)})` : ""}`;
  const command = parseVersion(io.version);
  const server = parseVersion(me.console.version);
  const verdict =
    command === undefined || server === undefined
      ? undefined
      : judgeClient(command, server).verdict;
  // The oldest console this command works with (ADR-0038), as it stands within the command's line.
  const atLeast = io.consoleAtLeast ?? CONSOLE_AT_LEAST;
  const floor =
    command === undefined ? atLeast : versionText(consoleRange(command, atLeast).atLeast);
  const consoleWords = `the console is ${me.console.version} and takes ${me.console.clientRange}; this command works with a console from ${floor} on`;
  answer(
    io,
    session,
    joined("console whoami", me, {
      project: key ?? null,
      projectName: projectName ?? null,
      projectArchived,
      projectSource: named?.source ?? null,
      onlyProject: only?.key ?? null,
      command: own("console whoami, its command", {
        version: io.version ?? null,
        install: io.install ?? null,
      }),
    }),
    () =>
      [
        `${whoOf(person)} at ${me.workspace.name}, ${session.url}${projectWords}${me.session?.kind === "command" ? "; signed in as the account itself" : ""}`,
        // The sentence of a checkout's agreement sends an agent here first and says that this
        // answer says how: so it says that a task is worked by taking it, and what a take
        // prints, the task, the board's rules and the commands of a run, with which a run is
        // worked (ADR-0217). It says that nothing is read before the take: every fresh
        // context, a new conversation and each subagent, read the rules and the whole skill
        // first on its word, and a take had printed the rules and the commands already; a
        // line that only named the skill for the rest had the skill opened whole all the same.
        // The skill is named for what a take does not make plain, and one command's flags are
        // read from that command's help. In a directory that names no project too: an agent
        // account's desk names none, and the command's help sends an agent here for where the
        // skill is. The skill's path stands last, with nothing after it, to be copied as it is.
        io.skillsDir === undefined
          ? `${workedByTaking()} For what a take leaves unsaid: the skill working-the-board, in the skills folder of the package @skillcdn/console, which this build has none of beside it.`
          : `${workedByTaking()} For what a take leaves unsaid, the skill working-the-board: ${ownSkillPath(io.skillsDir)}`,
        // Of one version there is nothing to say but that; how the command is installed is what
        // an update needs, and `--json` has it.
        ...(io.version !== undefined && io.version === me.console.version
          ? [`The console and this command are ${io.version}.`]
          : [
              `This command is ${io.version ?? "of a version it does not know"}${io.install === undefined ? "" : `, ${describeInstall(io.install)}`}; ${consoleWords}.`,
            ]),
        ...(verdict === "behind"
          ? [`A newer command exists. Update it: ${updateWords(io, me.console.version)}`]
          : verdict === "ahead"
            ? [
                `This command is newer than the console: it works, and what the console has not got yet is refused as not found; nothing to do until then. To match the console then: ${updateWords(io, me.console.version)}`,
              ]
            : []),
      ].join("\n"),
  );
  if (missing && named !== undefined) {
    // Who and where are said above, which is what mends it; the command still ends as refused,
    // so that a check of the binding never passes on a key alone.
    throw failed(unseenProjectWords(session.url, named, person.login));
  }
  return EXIT.ok;
};

const projects: Command = async (args, io) => {
  const { values } = parse(args, { archived: { type: "boolean" } }, false);
  const session = await open(io, values);
  // The archived ones are a listing of their own (ADR-0193): read, and worked in by nobody.
  if (on(values, "archived")) {
    const archived = await session.client.archivedProjects();
    answer(io, session, archived, () =>
      archived.items.length === 0
        ? "No archived projects you may see."
        : archived.items.map(formatProjectLine).join("\n"),
    );
    return EXIT.ok;
  }
  const found = await session.client.projects();
  // Who they are is asked only where there is none, so that a listing costs no request more.
  const none = found.items.length === 0 ? await inNoProject(session.client) : undefined;
  answer(io, session, found, () => none ?? found.items.map(formatProjectLine).join("\n"));
  return EXIT.ok;
};

const use: Command = async (args, io) => {
  const { values, positionals } = parse(args, {});
  const key = theOne(
    positionals,
    `Say which project: ${lineToRun("console use <key> [--url <origin>] [--account <login>]")}`,
  );
  const session = await open(io, values);
  const project = await session.client.project(key).get();
  // The directory names the console every time (ADR-0112): what is the default login on this
  // machine is another console's on the next, and a file that said only the project would
  // follow it there. The account only when asked, or where the directory named it before, so
  // that a file to be committed never carries somebody's account unasked; never a token.
  const before = await io.directory.load();
  const pinAccount =
    session.account !== undefined &&
    (text(values, "account") !== undefined || before?.account === session.account);
  const kept = await io.directory.save({
    project: project.key,
    url: session.url,
    ...(pinAccount ? { account: session.account } : {}),
  });
  const bound = ` at ${session.url}${pinAccount ? ` as ${session.account}` : ""}`;
  answer(io, session, project, () =>
    [
      // The directory may name an archived project (ADR-0193), whose record is read from here.
      ...(project.archivedAt === null
        ? []
        : [
            `The project is archived: it is read from here, and nothing is written in it until an administrator restores it: ${lineToRun(`console project restore ${project.key}`)}`,
          ]),
      `Working in ${project.name} (${project.key})${bound} from this directory on: kept in ${kept}, which names the project and the console, never a token, and is meant to be committed in a private repository and left out of a public one. What its people ask of agents: ${lineToRun("console rules")}.`,
      // Nothing sends an agent to the console until the checkout says so; the sentence is the
      // skill's (references/the-sentence.md), printed here as `skillcdn use` prints its own.
      "Then put this sentence into the checkout's agreement (AGENTS.md, or CLAUDE.md where that is the file agents read), as it is, so that every agent working here is sent to the console:",
      "",
      THE_SENTENCE,
    ].join("\n"),
  );
  return EXIT.ok;
};

/**
 * The language a person reads the plugins' words and the rules in: their own, else the
 * workspace's (ADR-0081), else none, which the formats take for English.
 */
function readingLanguage(me: {
  readonly language: string | null;
  readonly workspace: { readonly language?: string | null | undefined };
}): string | null {
  return me.language ?? me.workspace.language ?? null;
}

/**
 * The last day of this week (ADR-0039): the week begins as the workspace says, or, left to the
 * device, as this machine's language and region have it, as the pages ask the browser's.
 */
async function endOfWeek(io: CliIo, session: Session, today: string): Promise<string> {
  const me = await session.client.me();
  const language = io.locale ?? me.language ?? me.workspace.language ?? "en";
  return weekOf(today, firstDayOfWeek(language, me.workspace.weekStart ?? "auto")).at(-1) ?? today;
}

/**
 * The words a listing is searched by (ADR-0179): what `--search` was given and every bare word,
 * in the order typed, for a listing that takes no word of its own. A bare word without
 * `--search` is not understood, and the answer says where the words of a search go.
 */
function listingSearch(parsed: ReturnType<typeof parse>, command: string): string | undefined {
  const search = searchTyped(parsed);
  if (search === undefined && parsed.positionals.length > 0) {
    throw misuse(
      `This command takes no word beside its options: ${parsed.positionals[0]}. The words of a search go after --search: ${lineToRun(`console ${command} --search "<words>"`)}`,
    );
  }
  if (search === "") {
    throw misuse(`Say what to search for: ${lineToRun(`console ${command} --search "<words>"`)}`);
  }
  return search;
}

const tasks: Command = async (args, io) => {
  const parsed = parse(args, {
    state: { type: "string" },
    open: { type: "boolean" },
    all: { type: "boolean" },
    mine: { type: "boolean" },
    unassigned: { type: "boolean" },
    category: { type: "string" },
    goal: { type: "string" },
    due: { type: "string" },
    search: { type: "string" },
    archived: { type: "boolean" },
    ...PAGE_OPTIONS,
  });
  const { values } = parsed;
  // Every bare word is of the search where --search was typed, and no word goes without it.
  const search = listingSearch(parsed, "tasks");
  const state = stateOf(text(values, "state"));
  if (on(values, "mine") && on(values, "unassigned")) {
    throw misuse(
      "Say one: --mine for the tasks you work on, or --unassigned for those nobody works on",
    );
  }
  if (on(values, "open") && on(values, "all")) {
    throw misuse("Say one: the open ones are listed as it is, and --all lists every one");
  }
  const page = pageOf(values);
  const session = await open(io, values);
  // One's own tasks where no project is named are those of every project, which is one's plate:
  // what was asked is answered, and nothing narrower, whose words the plate does not take.
  // --json is a listing of a project's, and nothing else is given for it.
  const narrows = Object.keys(values).some(
    (name) => !["mine", "open", "url", "account"].includes(name),
  );
  if (on(values, "mine") && !narrows && session.projectNamed() === undefined) {
    return await ownPlate(io, session);
  }
  const project = await session.project();
  // What is due: a day, or the words for the usual windows; overdue keeps only the open ones.
  const due = text(values, "due");
  const today = todayOf(io);
  const dueBy =
    due === undefined
      ? undefined
      : due === "overdue"
        ? addDays(today, -1)
        : due === "week"
          ? await endOfWeek(io, session, today)
          : (dayOf(io, due) ?? undefined);
  const worker = on(values, "mine") ? ((await personIdOf(session, "me")) ?? undefined) : undefined;
  // The open ones, unless what was asked says otherwise: a board fills with what is done, which
  // whoever asks for the tasks does not mean. A search looks through all, since whether a thing
  // was done is what one is asked for, and the ones put away are done or dropped.
  const openUnlessSaid =
    state === undefined &&
    search === undefined &&
    !on(values, "all") &&
    !on(values, "open") &&
    !on(values, "archived");
  const filter = {
    ...(state === undefined ? {} : { state }),
    ...(openUnlessSaid || on(values, "open") || due === "overdue" ? { open: true } : {}),
    ...(worker === undefined ? {} : { worker }),
    ...(on(values, "unassigned") ? { unassigned: true } : {}),
    ...(text(values, "category") === undefined ? {} : { category: text(values, "category") }),
    ...(text(values, "goal") === undefined ? {} : { goal: text(values, "goal") }),
    ...(dueBy === undefined ? {} : { dueBy }),
    ...(search === undefined ? {} : { q: search }),
    ...(on(values, "archived") ? { archived: true } : {}),
    ...page,
  };
  // A line a task and no body: the listing is asked for in the brief form, without the bodies,
  // which weigh more than the rest of a page together. --json is the console's own answer, whole.
  const found = session.json ? await project.tasks(filter) : await project.taskBriefs(filter);
  // A search that finds nothing says how it looked: every word must be in a title, so three
  // words find nothing where one of them finds the task, and an agent that read "No tasks."
  // wrote the same work a second time.
  // What was left out is said, and the line that lists it: another flag of the command at hand.
  const left = openUnlessSaid && due !== "overdue" ? "--all lists those done or dropped too." : "";
  const none =
    search === undefined
      ? left === ""
        ? "No tasks."
        : `No open tasks. ${left}`
      : /\s/.test(search.trim())
        ? `No tasks: no title holds every word of "${search.trim()}". Fewer words find more: one word of the thing's name, in the language the board is written in.`
        : `No tasks: no title holds "${search.trim()}".`;
  answer(io, session, found, () =>
    found.items.length === 0
      ? none
      : found.items.map(formatTaskLine).join("\n") +
        formatMore(found.more, page.limit, page.offset) +
        (left === "" ? "" : `\nOnly the open ones: ${left}`),
  );
  return EXIT.ok;
};

/** Prints what is on the plate of whoever the command acts as, across their projects. */
async function ownPlate(io: CliIo, session: Session): Promise<number> {
  const found = await session.client.work();
  // Whose the plate is, for `your` and for whoever else judges: a login says it, and of a token
  // of the environment the console does.
  const login = session.json
    ? undefined
    : (session.account ?? (await answeredOrNothing(session.client.me()))?.person?.login);
  answer(io, session, found, () => formatWork(found, { today: todayOf(io), login }));
  return EXIT.ok;
}

const work: Command = async (args, io) => {
  const { values } = parse(args, { person: { type: "string" } }, false);
  const session = await open(io, values);
  const login = text(values, "person");
  if (login === undefined) {
    return await ownPlate(io, session);
  }
  // Another person's plate: the console decides whether it is the asker's to see.
  const whose = await personOf(session, login);
  const found = await session.client.personWork(whose.id);
  answer(io, session, found, () => formatPersonWork(whose, found, todayOf(io)));
  return EXIT.ok;
};

const categories: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const found = await session.client.categories();
  answer(io, session, found, () =>
    found.items.length === 0 ? "No categories." : found.items.map(formatCategoryLine).join("\n"),
  );
  return EXIT.ok;
};

/** What reads a pack: a project's client, a plugin's, whose skills are a pack of their own, or the console's for the organization's. */
type PackReader = PackClient;

/**
 * The reads of a pack, with the skillcdn command's own library behind them (ADR-0124), loaded
 * by the commands that read a pack and by no other (ADR-0179): importing it loads the whole of
 * @skillcdn/cli and @skillcdn/core, a quarter of a second that a report, a take or a page of
 * help would pay for nothing.
 */
type PackReads = typeof import("./pack.js");
const packReads = (): Promise<PackReads> => import("./pack.js");

/**
 * What its reader gives the command that reads a file of the pack, where the line that would say
 * so has no spelling every shell takes: the file, and where the pack is read where that was said.
 */
const fileGiven = (again: readonly string[]): string =>
  again.length === 0 ? "this file," : "this file and where this pack is read, each";

const SKILLS_OPTIONS: OptionSpec = {
  search: { type: "string" },
  path: { type: "string" },
  full: { type: "boolean" },
  limit: { type: "string" },
  cursor: { type: "string" },
  rows: { type: "boolean" },
  code: { type: "boolean" },
  kinds: { type: "boolean" },
  heading: { type: "string" },
  format: { type: "string" },
  grep: { type: "string" },
  out: { type: "string" },
};

/**
 * A read the pack refused, as the command ends on it (ADR-0118): the words on standard error
 * and the exit of a refusal, as the skillcdn command ends one, where the pack's answer was once
 * printed as if it were the read. `--json` still prints what the console answered, which says
 * the status. Thrown by the caller, so that nothing follows it.
 */
function refusedRead(
  reads: PackReads,
  io: CliIo,
  session: Session,
  owner: PackOwner,
  answered: unknown,
  words: string,
): CliExit {
  if (session.json) {
    io.stdout(`${JSON.stringify(answered, null, 2)}\n`);
  }
  return failed(owner === "organization" ? `${reads.organizationPackLine()}\n${words}` : words);
}

/** A whole number a flag carries, within its bounds; nothing when it is not given. */
function countOf(
  given: string | undefined,
  name: string,
  bounds: { readonly least: number; readonly most?: number },
): number | undefined {
  if (given === undefined) {
    return undefined;
  }
  const count = /^\d{1,9}$/.test(given) ? Number(given) : Number.NaN;
  if (
    Number.isNaN(count) ||
    count < bounds.least ||
    (bounds.most !== undefined && count > bounds.most)
  ) {
    throw misuse(
      `--${name} takes an integer ${bounds.most === undefined ? `from ${bounds.least}` : `between ${bounds.least} and ${bounds.most}`}: ${given}`,
    );
  }
  return count;
}

/**
 * A number a read of a pack takes, checked as the skillcdn command checks it and said in its
 * words, before anything is asked of the console.
 */
function checkedNumber(
  reads: PackReads,
  given: string | undefined,
  name: string,
  most: number,
): void {
  try {
    reads.readNumber(given, name, most);
  } catch (error) {
    throw error instanceof reads.ReadMisuse ? misuse(error.message) : error;
  }
}

/**
 * One read of a pack as the skillcdn command makes it (ADR-0124): `readPack` of @skillcdn/cli
 * over the pack made of the console's answers, in the words of the command the pack is read
 * with. What the pack refused ends the command as refused (ADR-0118): of one read, in the
 * pack's own code and words, as that command prints them; of the pack as a whole, in the
 * console's. A read not asked right is a command not understood. With `data`, nothing is
 * printed for a refusal even with `--json`: what a program takes is never one. `beside` is the
 * lines the command prints of its own around the text, which the read keeps room for, so that
 * the whole output is one a host shows whole.
 */
async function readThrough(
  reads: PackReads,
  io: CliIo,
  session: Session,
  owner: PackOwner,
  pack: ConsolePack,
  read: PackRead,
  options: {
    readonly words: ToolWords;
    readonly nextPart?: ((cursor: string) => string) | undefined;
    readonly browseFolder?: ((path: string) => string) | undefined;
    readonly readFile?: ((path: string) => string) | undefined;
    readonly loadFound?: string | undefined;
    readonly searchKind?: string | undefined;
    readonly data?: boolean | undefined;
    readonly beside?: readonly (string | undefined)[] | undefined;
  },
): Promise<ReadOutput> {
  try {
    return await reads.readPack(pack, read, {
      words: options.words,
      json: session.json,
      nextPart: options.nextPart,
      browseFolder: options.browseFolder,
      readFile: options.readFile,
      loadFound: options.loadFound,
      searchKind: options.searchKind,
      room: roomFor(reads, owner, options.beside ?? []),
    });
  } catch (error) {
    if (error instanceof reads.ReadMisuse) {
      throw misuse(error.message);
    }
    const refusal =
      error instanceof reads.PackRefusal
        ? { answer: error.answer, words: reads.refusalWords(error.what, error.answer, owner) }
        : error instanceof reads.PackError
          ? { answer: pack.answered(), words: `${error.code}: ${error.message}` }
          : undefined;
    if (refusal === undefined) {
      throw error;
    }
    throw options.data === true || refusal.answer === undefined
      ? failed(refusal.words)
      : refusedRead(reads, io, session, owner, refusal.answer, refusal.words);
  }
}

/**
 * The bytes the command prints beside what a read of the pack prints (ADR-0124): each line of
 * its own with the break that sets it apart, and the line that says the pack is the
 * organization's where it is.
 */
function roomFor(
  reads: PackReads,
  owner: PackOwner,
  beside: readonly (string | undefined)[],
): number {
  const lines = [owner === "organization" ? reads.organizationPackLine() : undefined, ...beside];
  return lines.reduce(
    (bytes, line) => (line === undefined ? bytes : bytes + reads.utf8Length(line) + 1),
    0,
  );
}

/**
 * What `--json` prints for a read: the console's answer, with the pack's own in it as the
 * skillcdn command's `--json` prints it, the pages of a skill or of a read of data joined.
 */
function jsonOfRead(session: Session, pack: ConsolePack, output: ReadOutput): unknown {
  return session.json
    ? joined("console skills and console skill, a read of the pack", pack.answered() ?? {}, {
        read: JSON.parse(output.text),
      })
    : undefined;
}

/**
 * The tables, or the code blocks, of a document or of every document under a folder, as data
 * (ADR-0100): read and printed as the skillcdn command prints them, one CSV or an array of rows,
 * the blocks as written, or written to a file with `--out`. What a program takes is never a
 * refusal: a read the pack refused fails with why.
 */
async function readData(
  reads: PackReads,
  io: CliIo,
  session: Session,
  pack: ConsolePack,
  asked: {
    readonly read: Extract<PackRead, { readonly read: "rows" | "code" }>;
    readonly out: string | undefined;
    readonly owner: PackOwner;
    readonly words: ToolWords;
  },
): Promise<number> {
  const { read } = asked;
  const output = await readThrough(reads, io, session, asked.owner, pack, read, {
    words: asked.words,
    data: true,
  });
  // Nothing is printed for nothing, which a program takes as it is; a line beside it says so.
  if (reads.holdsNothing(output.holds) && asked.out === undefined && !session.json) {
    io.stderr(
      `No ${read.read === "rows" ? "tables" : "code blocks"} in ${read.path ?? "the pack"}${read.heading === undefined ? "" : " under that heading"}.\n`,
    );
  }
  const made = session.json
    ? JSON.stringify(jsonOfRead(session, pack, output), null, 2)
    : output.text;
  const whole = made.endsWith("\n") || made.length === 0 ? made : `${made}\n`;
  if (asked.out === undefined) {
    io.stdout(whole);
    return EXIT.ok;
  }
  const name =
    read.read === "code" ? "code.txt" : read.format === "json" ? "rows.json" : "rows.csv";
  let saved: string;
  try {
    saved = await io.writeBytes(asked.out, new TextEncoder().encode(whole), name);
  } catch {
    throw failed(`The file could not be written at ${asked.out}.`);
  }
  io.stdout(`${reads.wroteLine(output.holds ?? "", saved)}\n`);
  return EXIT.ok;
}

const SKILL_OPTIONS: OptionSpec = {
  file: { type: "string" },
  offset: { type: "string" },
  limit: { type: "string" },
  cursor: { type: "string" },
};

/**
 * A command that reads a pack as the pack's own words name it, with a path or words after it:
 * the flags that say where the pack is stand before those.
 */
const readerAt = (command: string): string => commandLine(command, flagsToRun(command)) ?? command;

/** The search of a kind's folder as the kinds end with it, after the command that reads the pack: the words, the folder as --path and a few results (ADR-0197, ADR-0202). */
const SEARCH_OF_A_KIND = `--search "<words>" --path <the kind's folder> --limit 5`;

/** The line `console skills` ends with: where the plugins' own skills are. */
const pluginSkillsLine = (): string =>
  `The plugins of this console have skills of their own: ${lineToRun("console plugins")} lists the plugins, ${lineToRun("console plugin <key> skills")} the skills of one.`;

/** A folder or a file of a pack as it was typed, without the slashes it may end with: `design/` is `design`, and `/` the root. */
const folderOf = (typed: string | undefined): string | undefined => typed?.replace(/\/+$/, "");

/**
 * The pack as the words say: whole, its kinds of work, a page of a folder or of a file's
 * outline, or what words find; for the project's pack as `console skills`, and for a plugin's
 * as `console plugin <key> skills`. Each as the skillcdn command reads it, through its own reads
 * (ADR-0124), and asked for by that command's own arguments after the flag that names the read
 * (ADR-0179): with `--search`, every bare word is of the query and a folder is `--path`.
 */
async function readSkills(
  io: CliIo,
  session: Session,
  reader: PackReader,
  parsed: ReturnType<typeof parse>,
  extras: {
    /** The command these words came after, for what is said when they are not understood. */
    readonly command: string;
    /** Where the console's own skills are on this machine, said with the project's pack. */
    readonly own?: string | undefined;
    /** A line after the listing whole. */
    readonly afterwards?: string | undefined;
    /** Whose pack it is: the organization's where no project is named (ADR-0113), else a project's. */
    readonly owner?: PackOwner | undefined;
  },
): Promise<number> {
  const { values, positionals } = parsed;
  const reads = await packReads();
  const owner = extras.owner ?? "project";
  // What the command that reads on says after the cursor: where this pack is read.
  const again = flagsToRun(extras.command);
  const say = (value: unknown, words: () => string): void =>
    answerPack(reads, io, session, owner, value, words);
  // The reads by the names of this pack's own commands: a plugin's are not the project's.
  const skillCommand = extras.command.replace(/skills$/, "skill");
  const toolWords = reads.packWords(readerAt(extras.command), readerAt(skillCommand));
  // How a skill is loaded, said after a listing: the pack's own words there name how a section
  // is read, and a skill read as a file comes without its rules. A search says its next step
  // itself, once (`loadFound`).
  const loading = `A skill is loaded, its rules first, with ${lineToRun(`${skillCommand} <the path of its SKILL.md>`)}, a long one in parts; --file reads a file of the pack as it is, without the rules.`;
  const words = searchTyped(parsed);
  // A folder is taken as the pack prints it, `design/`, and as it is named, `design`, as a
  // folder of the documents is: asked for without the slash either way.
  const within = folderOf(text(values, "path"));
  const full = on(values, "full");
  const limit = text(values, "limit");
  const cursor = text(values, "cursor");
  const rows = on(values, "rows");
  const code = on(values, "code");
  const kinds = on(values, "kinds");
  const heading = text(values, "heading");
  const out = text(values, "out");
  const format = text(values, "format");
  const grep = text(values, "grep");
  const searchUsage = lineToRun(
    `${extras.command} --search "<words>" [--path <folder>] [--full] [--limit <n>]`,
  );
  // With --search every bare word is of the query; without it, the one bare word is a folder
  // or a file of the pack.
  if (words === undefined && positionals.length > 1) {
    throw misuse(
      `Say one folder, or the words of a search after --search: ${lineToRun(`${extras.command} [<folder>]`)}, or ${searchUsage}`,
    );
  }
  if (words !== undefined && words.length === 0) {
    throw misuse(`Say what to search for: ${searchUsage}`);
  }
  // The root of the pack is the mounted folder, which the deployment reads as no path at all.
  const given = words === undefined ? folderOf(positionals[0]) : undefined;
  const dataUsage = lineToRun(
    `${extras.command} --rows|--code [<folder|file>] [--heading <words>] [--out <path>]`,
  );
  // The kinds of work are of the pack whole, and are said in a few lines: nothing narrows them.
  if (
    kinds &&
    (given !== undefined ||
      rows ||
      code ||
      full ||
      [words, within, limit, cursor, heading, out, format, grep].some((one) => one !== undefined))
  ) {
    throw misuse(`--kinds goes alone: ${lineToRun(`${extras.command} --kinds`)}`);
  }
  if (rows && code) {
    throw misuse(`Say one: --rows for the tables, or --code for the code blocks: ${dataUsage}`);
  }
  if (
    (rows || code) &&
    (words !== undefined || within !== undefined || limit !== undefined || cursor !== undefined)
  ) {
    throw misuse(
      `--rows and --code read a folder or a file whole, and go without --search: ${dataUsage}`,
    );
  }
  if (!rows && !code && (heading !== undefined || out !== undefined)) {
    throw misuse(`--heading and --out go with --rows or --code: ${dataUsage}`);
  }
  if (format !== undefined && !rows) {
    throw misuse(
      `--format goes with --rows: ${lineToRun(`${extras.command} --rows [<folder|file>] [--format csv|json]`)}`,
    );
  }
  if (grep !== undefined && !code) {
    throw misuse(
      `--grep goes with --code: ${lineToRun(`${extras.command} --code [<folder|file>] [--grep <pattern>]`)}`,
    );
  }
  // The folder a search keeps to is said with --path, as the skillcdn command takes it, and
  // everything a search prints of a result with --full.
  if (within !== undefined && words === undefined) {
    throw misuse(
      `--path goes with --search; a folder is read with ${lineToRun(`${extras.command} <folder>`)}: ${searchUsage}`,
    );
  }
  if (full && words === undefined) {
    throw misuse(`--full goes with --search: ${searchUsage}`);
  }
  const named = given ?? within;
  const folder = named === undefined || named === "" || named === "." ? undefined : named;
  // The listing is as long as one read prints, and goes on from the cursor its page ended with.
  if (words === undefined && given === undefined && limit !== undefined) {
    throw misuse(
      `--limit goes with a folder or with --search: ${lineToRun(`${extras.command} <folder> [--limit <n>] [--cursor <cursor>]`)}`,
    );
  }
  // A page of what words find, or of what a folder holds: the bounds of each, as the pack has them.
  checkedNumber(
    reads,
    limit,
    "limit",
    words === undefined ? reads.BROWSE_MAX_LIMIT : reads.FIND_MAX_LIMIT,
  );
  const listing = await reader.skills();
  // With --json the console's own addresses stay in a document's outline; in words, the
  // commands that read its tables and its code blocks.
  const pack = reads.consolePack(reader, listing, {
    url: session.url,
    dataCommand: session.json ? undefined : extras.command,
  });
  // As data: a read the pack refused fails with why, and nothing is printed.
  if (rows || code) {
    if (pack === undefined) {
      throw failed(reads.refusalWords(rows ? "tables" : "code blocks", listing, owner));
    }
    return readData(reads, io, session, pack, {
      read: rows
        ? { read: "rows", path: folder, heading, format }
        : { read: "code", path: folder, heading, grep },
      out,
      owner,
      words: toolWords,
    });
  }
  // No pack at all, asked whether it has skills for a kind of work: that is an answer, and the
  // work goes on. Refused, an agent asked a second time.
  if (kinds && listing.status === "none") {
    say(listing, () => "No pack of skills here: go on without one.");
    return EXIT.ok;
  }
  // A pack that does not answer: said as that, which a folder or a search would meet too.
  if (pack === undefined) {
    throw refusedRead(
      reads,
      io,
      session,
      owner,
      listing,
      [reads.formatSkills(listing, undefined, extras.own, owner, toolWords), extras.afterwards]
        .filter((part): part is string => part !== undefined)
        .join("\n"),
    );
  }
  // A file of the pack is named by the line that reads it, whole, asked as this read was
  // (SkillCDN 0.6.4): the page a pack says to start from, an overview, the manifest.
  const readFile = (path: string): string =>
    commandLine(skillCommand, ["--file", path, ...again]) ??
    lineWithout(`${skillCommand} --file`, fileGiven(again));
  if (kinds) {
    // The kinds of work the pack has skills for (ADR-0176), as the skillcdn command reads them
    // (ADR-0179): its lines, its bound and its closing sentence, in the words of this pack's
    // commands, made of the one answer the console already has. Read once in a conversation.
    // --json is the kinds as that command prints them as data. The search and the load it
    // names are asked where this read was: without --project a desk reads the organization's
    // pack, which may be another than the one these kinds are of.
    const where = again.length === 0 ? "" : commandLine("", again);
    // The kinds end with the lines a job of one of them goes on with, each to type as it
    // stands (ADR-0202): the search, with its words, the kind's folder as --path and a few
    // results, and the load, both handed to the library as the lines they are (`searchKind`,
    // `loadFound`), which words the rest as the skillcdn command does. Where a word of where
    // the pack is read has no spelling every shell takes, a sentence stands in place of each.
    const told = await readThrough(
      reads,
      io,
      session,
      owner,
      pack,
      { read: "kinds" },
      {
        words: toolWords,
        searchKind:
          where === undefined
            ? lineWithout(
                `${extras.command} --search`,
                "the words, the kind's folder after --path and where this pack is read, each",
              )
            : `${extras.command} ${SEARCH_OF_A_KIND}${where}`,
        loadFound:
          where === undefined
            ? lineWithout(skillCommand, "its path and where this pack is read, each")
            : `${skillCommand} <its path>${where}`,
      },
    );
    say(session.json ? JSON.parse(told.text) : undefined, () => told.text);
    return EXIT.ok;
  }
  if (words === undefined && given === undefined) {
    // --json is the console's listing as it answered it, whole; the words are the pack's own,
    // read once more from that answer, a listing longer than one read prints in pages.
    if (session.json) {
      say(listing, () => "");
      return EXIT.ok;
    }
    // The console's own lines stand around the first page, and the read keeps room for them
    // and for the empty lines that set them apart.
    const around = reads.skillsAround(listing, extras.own, toolWords);
    const own = [
      ...around.host,
      ...around.own,
      loading,
      ...(extras.afterwards === undefined ? [] : [extras.afterwards]),
    ];
    const told = await readThrough(
      reads,
      io,
      session,
      owner,
      pack,
      { read: "skills", cursor },
      {
        words: toolWords,
        beside: cursor === undefined ? [around.head, ...own, "", "", ""] : [],
        readFile,
        nextPart: (next) =>
          commandLine(extras.command, ["--cursor", next, ...again]) ?? readOnWithoutLine(next),
      },
    );
    say(listing, () => {
      // A page read from a cursor is the pack's own words alone: what stands around the
      // listing was said with its first page.
      if (cursor !== undefined) {
        return told.text;
      }
      // Where the listing goes on, the command that lists the rest is the last line printed,
      // as a part of a skill ends with the command that reads the next: the console's own
      // lines stand above the listing then, and after it where it is whole.
      return told.next === undefined
        ? [
            reads.formatSkills(listing, told.text, extras.own, owner, toolWords),
            loading,
            ...(extras.afterwards === undefined ? [] : [extras.afterwards]),
          ].join("\n")
        : [around.head, ...own, "", told.text].join("\n");
    });
    return EXIT.ok;
  }
  // The command that reads the next page of a folder or of a search (SkillCDN 0.6.3): this
  // one again, asked as it was, with the cursor the page ended on. Where a word of it has no
  // spelling every shell takes, the command that was run is run again, and the line says why.
  const nextPage =
    (asked: readonly string[]) =>
    (next: string): string =>
      commandLine(extras.command, [
        ...asked,
        ...(limit === undefined ? [] : ["--limit", limit]),
        ...(full ? ["--full"] : []),
        "--cursor",
        next,
        ...again,
      ]) ?? readOnWithoutLine(next);
  if (words !== undefined) {
    // One page of what the words find, as the skillcdn command prints it (ADR-0179): each
    // result with what choosing needs and how it matches, and, where a skill was found, the
    // next step once, the command that loads it, asked as this search was. A page that ends
    // before the results do ends with the command that reads the next: the words as one word
    // of the line, which every version of the command reads as the query, the folder as --path.
    const where = commandLine("", again);
    const found = await readThrough(
      reads,
      io,
      session,
      owner,
      pack,
      { read: "find", words, path: folder, cursor, limit, full },
      {
        words: toolWords,
        readFile,
        loadFound:
          where === undefined
            ? lineWithout(skillCommand, "its path and where this pack is read, each")
            : `${skillCommand} <its path>${where}`,
        nextPart: nextPage([
          "--search",
          words,
          ...(folder === undefined ? [] : ["--path", folder]),
        ]),
      },
    );
    say(jsonOfRead(session, pack, found), () => found.text);
    return EXIT.ok;
  }
  // One page of the folder, or of a file's outline, as the skillcdn command browses: a page
  // that ends before the folder does ends with the command that reads the next.
  const browsed = await readThrough(
    reads,
    io,
    session,
    owner,
    pack,
    { read: "browse", path: folder, cursor, limit },
    {
      words: toolWords,
      readFile,
      nextPart: nextPage(folder === undefined ? [] : [folder]),
    },
  );
  say(jsonOfRead(session, pack, browsed), () => browsed.text);
  return EXIT.ok;
}

/**
 * The pack a command reads (ADR-0113): the project's where one is named; else the
 * organization's, which a desk and a folder a repository is about to be made in read, since
 * neither names a project and the skill that sets one up is in that pack.
 */
async function packNamed(
  session: Session,
): Promise<{ readonly reader: PackReader; readonly owner: PackOwner }> {
  return session.projectNamed() === undefined
    ? { reader: session.client.organizationPack(), owner: "organization" }
    : { reader: await session.project(), owner: "project" };
}

/**
 * Prints a read of a pack: as `answer` does, and, where the pack is the organization's, under
 * the line that says so. `--json` stays what the console answered.
 */
function answerPack(
  reads: PackReads,
  io: CliIo,
  session: Session,
  owner: PackOwner,
  value: unknown,
  words: () => string,
): void {
  answer(io, session, value, () =>
    owner === "organization" ? `${reads.organizationPackLine()}\n${words()}` : words(),
  );
}

/** What `console skills --notes` takes beside what a read of the pack takes. */
const SKILLS_NOTES_OPTIONS: OptionSpec = {
  notes: { type: "boolean" },
  all: { type: "boolean" },
  mine: { type: "boolean" },
  offset: { type: "string" },
};
const skillsNotesUsage = (): string =>
  lineToRun("console skills --notes [<folder|path>] [--all] [--mine] [--limit <n>] [--offset <n>]");

/** How a keeper closes a note, and how an author takes one back: said under a list of them. */
const noteClosing = (): string =>
  `Close one with what became of it: ${lineToRun('console skill note <id> --done "<what changed, and where>"')}, or --drop "<why nothing was>".`;
const noteTakingBack = (): string =>
  `These are your own; whoever keeps the skills reads everyone's. Take one back: ${lineToRun('console skill note <id> --drop "<why>"')}.`;

/**
 * The notes on the pack (ADR-0178), as the asker reads them: everyone's for whoever keeps the
 * skills and for an administrator, their own for anyone else. To whoever keeps them, the list
 * ends with how one is closed and where a keeper's work is written, the skill keeping-the-pack
 * with its place on this machine: a keeper woken for a round reads it from here, and nobody
 * else pays for a word of it.
 */
async function listNotes(
  io: CliIo,
  session: Session,
  values: Values,
  positionals: readonly string[],
): Promise<number> {
  if (positionals.length > 1) {
    throw misuse(`Say one folder or path: ${skillsNotesUsage()}`);
  }
  if (
    ["search", "path", "cursor", "heading", "format", "grep", "out"].some(
      (name) => text(values, name) !== undefined,
    ) ||
    ["rows", "code", "kinds", "full"].some((name) => on(values, name))
  ) {
    throw misuse(
      `--notes lists the notes on the pack, and reads nothing of it: ${skillsNotesUsage()}`,
    );
  }
  const limit = numberOf(text(values, "limit"), "limit", 1, MAX_PACK_NOTES_PAGE_LIMIT);
  const offset = numberOf(text(values, "offset"), "offset", 0, 1_000_000);
  const all = on(values, "all");
  const page = { limit: limit ?? PACK_NOTES_PAGE_LIMIT, offset: offset ?? 0, all };
  const found = await session.client.packNotes({
    state: all ? "all" : "open",
    mine: on(values, "mine"),
    path: positionals[0] === undefined ? undefined : notePathOf(positionals[0]),
    limit: page.limit,
    offset: page.offset,
  });
  const closing = found.everyones
    ? [
        noteClosing(),
        `How the skills are kept, and what stays a person's, is the skill keeping-the-pack, shipped with this command${io.skillsDir === undefined ? " (in the skills folder of the package @skillcdn/console, which this build has none of beside it)." : `: ${ownSkillPath(io.skillsDir, "keeping-the-pack")}`}`,
      ]
    : found.items.length === 0
      ? []
      : [noteTakingBack()];
  answer(io, session, found, () => formatPackNotes(found, page, closing));
  return EXIT.ok;
}

/** A whole number a flag names, within its bounds; nothing where the flag was not given. */
function numberOf(
  given: string | undefined,
  name: string,
  least: number,
  most: number,
): number | undefined {
  if (given === undefined) {
    return undefined;
  }
  const value = Number(given);
  if (!/^\d+$/.test(given) || value < least || value > most) {
    throw misuse(`--${name} is a whole number from ${least} to ${most}: ${given}`);
  }
  return value;
}

/**
 * A path of the pack as a note names it: from the root, with no slash at either end, and a
 * skill by its folder, which is what a skill is called, whether its `SKILL.md` or its folder
 * was said. A URI the pack names a skill by is its path.
 */
function notePathOf(given: string): string {
  const named = skillPathIn(given, null);
  if ("error" in named) {
    throw misuse(named.error);
  }
  const from = (given.startsWith("skill://") ? named.path : given)
    .trim()
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+|\/+$/g, "");
  // A pack that is one skill has it at its root, which the load's own line calls `.`.
  if (from === "." || from === "SKILL.md") {
    return ".";
  }
  const path = from.replace(/\/SKILL\.md$/, "");
  if (path.length === 0) {
    throw misuse(
      `Say which skill or page the note is on, by its path in the pack; for a job no skill fit: ${lineToRun('console skill note --none "<the job, and the words searched>"')}`,
    );
  }
  if (!isPackNotePath(path)) {
    throw misuse(
      `Not a path of the pack: ${given}. Say the skill's folder or the page's path from the pack's root, as ${lineToRun("console skills")} lists it, with no . or .. among its parts.`,
    );
  }
  return path;
}

const skills: Command = async (args, io) => {
  const parsed = parse(args, { ...SKILLS_OPTIONS, ...SKILLS_NOTES_OPTIONS });
  const { values, positionals } = parsed;
  if (on(values, "notes")) {
    return listNotes(io, await open(io, values), values, positionals);
  }
  if (on(values, "all") || on(values, "mine") || text(values, "offset") !== undefined) {
    throw misuse(`--all, --mine and --offset go with --notes: ${skillsNotesUsage()}`);
  }
  const session = await open(io, values);
  const { reader, owner } = await packNamed(session);
  return readSkills(io, session, reader, parsed, {
    command: "console skills",
    own: io.skillsDir,
    afterwards: pluginSkillsLine(),
    owner,
  });
};

/**
 * One skill of the pack, or a page of a file of it; for the project's pack as `console skill`,
 * and for a plugin's as `console plugin <key> skill`. Each as the skillcdn command reads it,
 * through its own reads (ADR-0124): a skill whole where a host shows it whole, else in parts,
 * each ending with the command that reads the next; a file a page at a time.
 */
async function readSkill(
  io: CliIo,
  session: Session,
  reader: PackReader,
  values: Values,
  positionals: readonly string[],
  command: string,
  owner: PackOwner = "project",
): Promise<number> {
  const reads = await packReads();
  // What the command that reads on says after the cursor: where this pack is read.
  const again = flagsToRun(command);
  const say = (value: unknown, words: () => string): void =>
    answerPack(reads, io, session, owner, value, words);
  const toolWords = reads.packWords(readerAt(`${command}s`), readerAt(command));
  const file = text(values, "file");
  const cursor = text(values, "cursor");
  // A file is read by its own path from the repository's root; a skill's path beside it would be
  // ignored, which reads as if it mattered, so the two together are not understood.
  if (file !== undefined && positionals.length > 0) {
    throw misuse(
      `Say one: ${lineToRun(`${command} <path of its SKILL.md>`)} for a skill, or ${lineToRun(`${command} --file <path>`)} for a file of the pack.`,
    );
  }
  // A page of a file is asked for by where it begins and how long it is: the flags mean nothing without one.
  if (
    file === undefined &&
    (text(values, "offset") !== undefined || text(values, "limit") !== undefined)
  ) {
    throw misuse(
      `--offset and --limit go with --file: ${lineToRun(`${command} --file <path> [--offset <n>] [--limit <n>]`)}`,
    );
  }
  // The next part of a skill is asked for by the cursor its part ended with; a file reads on from an offset.
  if (file !== undefined && cursor !== undefined) {
    throw misuse(
      `--cursor reads the next part of a skill; a file reads on from --offset: ${lineToRun(`${command} --file <path> [--offset <n>] [--limit <n>]`)}`,
    );
  }
  checkedNumber(reads, text(values, "offset"), "offset", Number.MAX_SAFE_INTEGER);
  checkedNumber(reads, text(values, "limit"), "limit", reads.READ_FILE_MAX_LIMIT);
  const listing = await reader.skills();
  const pack = reads.consolePack(reader, listing, { url: session.url });
  if (pack === undefined) {
    throw refusedRead(
      reads,
      io,
      session,
      owner,
      listing,
      reads.formatSkills(listing, undefined, io.skillsDir, owner, toolWords),
    );
  }
  // A file of the pack is named by the line that reads it, whole, asked as this read was
  // (SkillCDN 0.6.4): the source a skill names, and what a folder read as a file holds.
  const readFile = (path: string): string =>
    commandLine(command, ["--file", path, ...again]) ??
    lineWithout(`${command} --file`, fileGiven(again));
  if (file !== undefined) {
    // A page of the file, as the skillcdn command reads one: from --offset, as long as a host
    // shows whole where --limit says nothing, and where the next begins when the file goes on.
    const page = await readThrough(
      reads,
      io,
      session,
      owner,
      pack,
      { read: "file", path: file, offset: text(values, "offset"), limit: text(values, "limit") },
      { words: toolWords, readFile },
    );
    say(jsonOfRead(session, pack, page), () => page.text);
    return EXIT.ok;
  }
  const given = theOne(
    positionals,
    `Say which skill: ${lineToRun(`${command} <path of its SKILL.md>`)}, or ${lineToRun(`${command} --file <path>`)} for a file of the pack`,
  );
  const wanted = skillPathIn(given, listing.address);
  if ("error" in wanted) {
    throw misuse(wanted.error);
  }
  // The skill, its rules first, as load_skill lays them out: whole, or the part that begins at
  // the cursor. A part says how many pages of the skill follow it and ends with the command
  // that reads the next, asked as this one was, and the last says that it is the last: the
  // words are the skillcdn command's own (SkillCDN 0.6.2), and only the line is made here.
  // What a load of the project's or the organization's pack ends with (ADR-0178): the command
  // that leaves a note on this skill, with its folder in it, read by whoever is about to use
  // the skill and nobody else. A plugin's pack is its package's, and takes no note here.
  const noting =
    command === "console skill" && !session.json
      ? noteLineFor(skillFolderOf(wanted.path))
      : undefined;
  const loaded = await readThrough(
    reads,
    io,
    session,
    owner,
    pack,
    { read: "skill", path: wanted.path, cursor },
    {
      beside: [noting],
      words: toolWords,
      readFile,
      // Spelled so that every shell runs it as it is; where a word has no such spelling, the
      // command that was run is run again, with the cursor, and the line says why.
      nextPart: (next) =>
        commandLine(command, [given, "--cursor", next, ...again]) ?? readOnWithoutLine(next),
      // The skill's own folder, where it does not list every file of it, as the command that
      // lists a folder of this pack (SkillCDN 0.6.3): the dot for the root, since the command
      // without a folder is the listing.
      browseFolder: (path) =>
        commandLine(`${command}s`, [path.length === 0 ? "." : path, ...again]) ??
        lineWithout(
          `${command}s`,
          again.length === 0
            ? "this skill's folder,"
            : "this skill's folder and where this pack is read, each",
        ),
    },
  );
  // After the last part alone: a part that is not the last ends with the command for the next.
  say(jsonOfRead(session, pack, loaded), () =>
    noting === undefined || loaded.next !== undefined
      ? loaded.text
      : `${loaded.text.replace(/\n+$/, "")}\n${noting}`,
  );
  return EXIT.ok;
}

/** A skill's folder, which is what a skill is called, from the path of its `SKILL.md`. */
const skillFolderOf = (path: string): string => path.replace(/(?:^|\/)SKILL\.md$/, "") || ".";

/**
 * The line a skill's load ends with: where a run shows the skill wrong or lacking, a person
 * corrected its result or another way did better (ADR-0262), the command that says so to
 * whoever keeps the pack, asked as this load was. Every load of a skill of a pack ends with it,
 * so its three reasons take no more characters than the one reason did: 129 before the
 * command, where that took 130. The words are a placeholder, so the line is printed whole only
 * where the folder has a spelling every shell takes.
 */
function noteLineFor(folder: string): string {
  const named = commandLine("", [folder]) ?? " <this skill's folder>";
  return `Skill wrong or lacking, result corrected by a person, or another way better? Say so as behavior, without the run's own material: ${lineToRun(`console skill note${named} "<what the run showed>"`)}`;
}

const skillNoteUsage = (): string =>
  formsToRun(
    'console skill note <path> "<what a run showed>"',
    'console skill note --none "<the job, and the words searched>"',
    'console skill note <id> --done "<what changed>"',
    'console skill note <id> --drop "<why nothing was>"',
  );

/** What a note says, given as a word or, as `-`, on standard input: something, after its edges are trimmed. */
async function noteWords(io: CliIo, given: string): Promise<string> {
  const words = (given === "-" ? await io.readStdin() : given).trim();
  if (words.length === 0) {
    throw misuse(`A note says something: ${skillNoteUsage()}`);
  }
  if (words.length > MAX_PACK_NOTE_LENGTH) {
    throw misuse(
      `A note is at most ${MAX_PACK_NOTE_LENGTH} characters, and this is ${words.length}: say what the run showed in a few sentences, as behavior, without the run's own material.`,
    );
  }
  return words;
}

/**
 * A note on the pack (ADR-0178): left on a skill or a page of it, or with `--none` for a job no
 * skill fit, by anyone who works through the console; and closed, by its id, with what became
 * of it, by whoever keeps the skills, or taken back by its author. It is left on the pack the
 * command reads: the project's where one is named, else the organization's.
 */
async function skillNote(args: readonly string[], io: CliIo): Promise<number> {
  const { values, positionals } = parse(args, {
    none: { type: "boolean" },
    done: { type: "string" },
    drop: { type: "string" },
  });
  const done = text(values, "done");
  const drop = text(values, "drop");
  const none = on(values, "none");
  if (done !== undefined || drop !== undefined) {
    if ((done !== undefined && drop !== undefined) || none) {
      throw misuse(`Say one of --done and --drop, with the note's id: ${skillNoteUsage()}`);
    }
    const id = theOne(
      positionals,
      `Say which note, by its id as ${lineToRun("console skills --notes")} lists it: ${skillNoteUsage()}`,
    );
    if (!ID.test(id)) {
      throw misuse(
        `Not a note's id: ${id}. ${lineToRun("console skills --notes")} lists the notes with their ids.`,
      );
    }
    const outcome = (done ?? drop ?? "").trim();
    if (outcome.length === 0 || outcome.length > MAX_PACK_NOTE_OUTCOME_LENGTH) {
      throw misuse(
        `Say what became of the note, in up to ${MAX_PACK_NOTE_OUTCOME_LENGTH} characters: ${skillNoteUsage()}`,
      );
    }
    const session = await open(io, values);
    const closed = await session.client.closePackNote(id, {
      state: done === undefined ? "dropped" : "done",
      outcome,
    });
    answer(io, session, closed, () => formatPackNoteClosed(closed));
    return EXIT.ok;
  }
  // `console skill note` alone read, before this form, as the load of a skill whose folder is
  // called note: that load is still there, by the path of its file, and the sentence says so.
  const [path, words] = none
    ? [undefined, theOne(positionals, `Say the job no skill fit: ${skillNoteUsage()}`)]
    : theTwo(
        positionals,
        `Say what the note is on, and what it says: ${skillNoteUsage()}${positionals.length === 0 ? `  |  a skill in a folder called note is loaded by its file: ${lineToRun("console skill note/SKILL.md")}` : ""}`,
      );
  const body = await noteWords(io, words);
  const on_ = path === undefined ? undefined : notePathOf(path);
  const session = await open(io, values);
  const project = session.projectNamed()?.key;
  const left = await session.client.leavePackNote({
    ...(on_ === undefined ? {} : { path: on_ }),
    body,
    ...(project === undefined ? {} : { project }),
  });
  answer(io, session, left, () => formatPackNoteLeft(left));
  return EXIT.ok;
}

const skill: Command = async (args, io) => {
  if (args[0] === "note") {
    return skillNote(args.slice(1), io);
  }
  const { values, positionals } = parse(args, SKILL_OPTIONS);
  const session = await open(io, values);
  const { reader, owner } = await packNamed(session);
  return readSkill(io, session, reader, values, positionals, "console skill", owner);
};

// ---- The plugins (docs/specs/plugins/rest-and-command.md, "The command") ----
// `console plugins` and `console plugin <key> ...` are the two entries: the command sends the
// words as typed and renders the console's generic shapes, and knows nothing of any plugin.

const plugins: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const [listed, me] = await Promise.all([session.client.plugins(), session.client.me()]);
  answer(io, session, listed, () => formatPlugins(listed, readingLanguage(me)));
  return EXIT.ok;
};

/** The flags of the command's own on `console plugin ...`, wherever they stand among the words. */
const PLUGIN_GLOBAL_FLAGS: Readonly<Record<string, "string" | "boolean">> = {
  json: "boolean",
  url: "string",
  account: "string",
  project: "string",
};

/** The flags of the command's own on a plugin's command: the file it uploads first, the run it is for. */
const PLUGIN_COMMAND_FLAGS: Readonly<Record<string, "string" | "boolean">> = {
  file: "string",
  run: "string",
};

/**
 * The words with the flags named in `own` taken out, wherever they stand: the rest is the
 * plugin's, and goes to the console as typed. `--` ends the flags, and stays among the words.
 */
function splitWords(
  args: readonly string[],
  own: Readonly<Record<string, "string" | "boolean">>,
): { readonly values: Record<string, string | boolean>; readonly words: string[] } {
  const values: Record<string, string | boolean> = {};
  const words: string[] = [];
  let ended = false;
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? "";
    if (ended || !word.startsWith("--") || word.length === 2) {
      ended = ended || word === "--";
      words.push(word);
      continue;
    }
    const equals = word.indexOf("=");
    const name = equals < 0 ? word.slice(2) : word.slice(2, equals);
    const type = Object.hasOwn(own, name) ? own[name] : undefined;
    if (type === undefined) {
      words.push(word);
      continue;
    }
    if (type === "boolean") {
      if (equals >= 0) {
        throw misuse(`--${name} takes no value`);
      }
      values[name] = true;
      continue;
    }
    if (equals >= 0) {
      values[name] = word.slice(equals + 1);
      continue;
    }
    const next = args[index + 1];
    if (next === undefined) {
      throw misuse(`--${name} needs a value`);
    }
    values[name] = next;
    index += 1;
  }
  nothingNamed(values);
  return { values, words };
}

/**
 * What a plugin's command is typed with that is the command's own, and the run it names:
 * `--task` too, the asker's run by its task as on every command on a run, unless the plugin's
 * command has an argument of that name, which is then what was meant.
 */
async function splitPluginWords(
  session: Session,
  client: PluginClient,
  name: string,
  rest: readonly string[],
): Promise<{ values: Values; words: string[]; run: string | undefined }> {
  if (!rest.some((word) => word === "--task" || word.startsWith("--task="))) {
    const split = splitWords(rest, PLUGIN_COMMAND_FLAGS);
    return { ...split, run: text(split.values, "run") };
  }
  const detail = await client.get();
  const takes = detail.operations.find((one) => one.name === name)?.args ?? {};
  if (Object.hasOwn(takes, "task")) {
    const split = splitWords(rest, PLUGIN_COMMAND_FLAGS);
    return { ...split, run: text(split.values, "run") };
  }
  const split = splitWords(rest, { ...PLUGIN_COMMAND_FLAGS, task: "string" });
  return { ...split, run: await runAtThePlugin(session, detail, split.values) };
}

/**
 * The run a plugin's command names: by its id, or by its task, which is one of the plugin's board
 * project, wherever the command is run. The console takes no other for it, nor one begun through
 * another sign-in, so that none is offered here.
 */
async function runAtThePlugin(
  session: Session,
  { key, board }: RestPluginDetail,
  values: Values,
): Promise<string | undefined> {
  const { ref, given } = runNamed(values);
  if (ref === undefined) {
    return given;
  }
  if (board === null) {
    throw failed(
      `run.none: the plugin ${key} has no board project, so a command of its is on no run. Say it without --task.`,
    );
  }
  const { items } = await session.client
    .project(board.key)
    .runBriefs({ open: true, mine: true })
    .catch((error: unknown) => {
      // Nobody named that project here: said of the one they named, the refusal misleads.
      throw error instanceof ApiError && error.code === "project.not_found"
        ? failed(
            `run.none: the commands of the plugin ${key} are on runs of its board project alone, ${board.key}, which is not yours to see. Without --task a command is on no run.`,
          )
        : error;
    });
  const [only, ...more] = runsOn(items, ref);
  if (more.length > 0) {
    throw severalRuns(runsOn(items, ref));
  }
  if (only === undefined) {
    const there = session.projectNamed()?.key === board.key ? "" : ` --project ${board.key}`;
    throw failed(
      `run.none: no run begun through this sign-in is open on ${taskGiven(ref)} of ${board.key}, the board project of the plugin ${key}, whose runs alone its commands are on. ${items.length === 0 ? "" : `Yours there are open on ${items.map((run) => `#${run.taskNumber}`).join(", ")}. `}Say it without --task, or take that task first: ${lineToRun(`console take ${ref}${there}`)}`,
    );
  }
  return only.id;
}

const pluginUsage = (): string =>
  `${lineToRun("console plugin <key> [help [<command>] | <command> [args] | close-notice <notice> | records <collection> | events [--kind <kind>] | skills | skill <path> | enable | disable | settings | secret <name> [--key <key>] | grant <role> | revoke <id>]")}. ${lineToRun("console plugins")} lists the plugins.`;

const plugin: Command = async (args, io) => {
  const { values, words } = splitWords(args, PLUGIN_GLOBAL_FLAGS);
  const [key, verb, ...rest] = words;
  if (key === undefined || key.startsWith("-")) {
    throw misuse(`Say which plugin: ${pluginUsage()}`);
  }
  const session = await open(io, values);
  const client = session.client.plugin(key);
  switch (verb) {
    case undefined: {
      const [detail, me] = await Promise.all([client.get(), session.client.me()]);
      answer(io, session, detail, () =>
        formatPlugin(detail, readingLanguage(me), me.person?.kind === "agent"),
      );
      return EXIT.ok;
    }
    case "help": {
      if (rest.length > 1) {
        throw misuse(`Say one command: ${lineToRun(`console plugin ${key} help [<command>]`)}`);
      }
      const name = rest[0];
      const detail = await client.get();
      const operation =
        name === undefined
          ? undefined
          : detail.operations.find((candidate) => candidate.name === name);
      if (name !== undefined && operation === undefined) {
        throw misuse(
          `Not a command or a query of ${key} you may run: ${name}. ${lineToRun(`console plugin ${key}`)} lists them.`,
        );
      }
      answer(io, session, operation ?? detail.operations, () => formatPluginHelp(detail, name));
      return EXIT.ok;
    }
    case "close-notice":
      return pluginCloseNotice(io, session, client, rest);
    case "records":
      return pluginRecords(io, session, client, rest, text(values, "project"));
    case "events":
      return pluginEvents(io, session, client, rest);
    case "skills": {
      return readSkills(io, session, client, parse(rest, SKILLS_OPTIONS), {
        command: `console plugin ${key} skills`,
      });
    }
    case "skill": {
      const parsed = parse(rest, SKILL_OPTIONS);
      return readSkill(
        io,
        session,
        client,
        parsed.values,
        parsed.positionals,
        `console plugin ${key} skill`,
      );
    }
    case "enable":
      return pluginEnable(io, session, client, rest);
    case "disable": {
      parse(rest, {}, false);
      const detail = await client.disable();
      answer(
        io,
        session,
        detail,
        () =>
          `Disabled ${detail.key}: its commands are refused until it is enabled again; what the console kept of it stays.`,
      );
      return EXIT.ok;
    }
    case "capabilities":
      return pluginCapabilities(io, session, client, rest);
    case "settings":
      return pluginSettings(io, session, client, rest);
    case "secret":
      return pluginSecret(io, session, client, rest);
    case "grant":
      return pluginGrant(io, session, client, rest, text(values, "project"));
    case "revoke": {
      const { positionals } = parse(rest, {});
      const id = theOne(
        positionals,
        `Say which grant: ${lineToRun(`console plugin ${key} revoke <grant id>`)}`,
      );
      const revoked = await client.revoke(id);
      answer(io, session, revoked, () => `Revoked: ${formatPluginGrantLine(revoked)}`);
      return EXIT.ok;
    }
    default:
      return pluginInvoke(io, session, client, verb, rest);
  }
};

/**
 * Closes a notice that stands for the one who asks (ADR-0337), as the front page's button does for
 * a person: every item of it that stands now, each named by what it says, so that one that came
 * since it was read is not closed unseen.
 */
async function pluginCloseNotice(
  io: CliIo,
  session: Session,
  client: PluginClient,
  args: readonly string[],
): Promise<number> {
  const { positionals } = parse(args, {});
  const key = theOne(
    positionals,
    `Say which notice: ${lineToRun(`console plugin ${client.key} close-notice <notice>`)}`,
  );
  const [detail, me] = await Promise.all([client.get(), session.client.me()]);
  const notices = detail.notices?.filter((one) => one.key === key) ?? [];
  if (notices.length === 0) {
    throw misuse(
      `Not a notice that ${client.key} has for you now: ${key}. ${lineToRun(`console plugin ${client.key}`)} names them.`,
    );
  }
  for (const notice of notices) {
    await client.closeNotice(notice);
  }
  answer(
    io,
    session,
    own("console plugin <key> close-notice", {
      closed: key,
      items: notices.map((notice) => notice.item).filter((item) => item !== ""),
    }),
    () => [`Closed: ${key}`, ...noticeItemLines(notices, readingLanguage(me))].join("\n"),
  );
  return EXIT.ok;
}

/** A query's answer that is a file, as the console carries one: its name, its type, its bytes as base64. */
function queryFileOf(
  result: RestPluginInvocation,
): { readonly name: string; readonly type: string; readonly bytes: Uint8Array } | undefined {
  if (result.kind !== "query" || typeof result.data !== "object" || result.data === null) {
    return undefined;
  }
  const file = (result.data as { file?: unknown }).file;
  if (
    typeof file !== "object" ||
    file === null ||
    typeof (file as { name?: unknown }).name !== "string" ||
    typeof (file as { type?: unknown }).type !== "string" ||
    typeof (file as { base64?: unknown }).base64 !== "string"
  ) {
    return undefined;
  }
  const named = file as { name: string; type: string; base64: string };
  return {
    name: savedName(named.name, "answer"),
    type: named.type,
    bytes: Uint8Array.from(Buffer.from(named.base64, "base64")),
  };
}

/**
 * A command or a query of the plugin, by the words as typed: a file named with --file, or read
 * from standard input for -, is uploaded first and goes as a handle; the console parses the rest.
 */
async function pluginInvoke(
  io: CliIo,
  session: Session,
  client: PluginClient,
  name: string,
  rest: readonly string[],
): Promise<number> {
  // The run before anything is sent: a file goes up for no command that is then refused.
  const { values, words, run } = await splitPluginWords(session, client, name, rest);
  const stdin = words.includes("-");
  const filePath = text(values, "file");
  if (filePath !== undefined && stdin) {
    throw misuse("Say one file: --file <path>, or - for standard input.");
  }
  const files: string[] = [];
  if (filePath !== undefined) {
    let bytes: Uint8Array;
    try {
      bytes = await io.readBytes(filePath);
    } catch {
      throw misuse(`The file could not be read: ${filePath}`);
    }
    const fileName = basename(filePath);
    const uploaded = await client.upload({
      name: fileName,
      bytes,
      contentType: CONTENT_TYPES[extname(fileName).toLowerCase()] ?? "application/octet-stream",
    });
    files.push(uploaded.handle);
  } else if (stdin) {
    const uploaded = await client.upload({
      name: "stdin.txt",
      bytes: new TextEncoder().encode(await io.readStdin()),
      contentType: "text/plain",
    });
    files.push(uploaded.handle);
  }
  const project = session.projectNamed()?.key;
  const result = await client
    .invoke({
      argv: [name, ...words.filter((word) => word !== "-")],
      ...(files.length === 0 ? {} : { files }),
      ...(project === undefined ? {} : { project }),
      ...(run === undefined ? {} : { run }),
    })
    .catch((error: unknown) => {
      // The line that says what this very command takes, where the refusal by itself could name none.
      const help = typedAgain("console", ["plugin", client.key, "help", name]);
      throw error instanceof ApiError && error.code === "plugin.invalid_args" && help !== undefined
        ? failed(`${error.code}: ${error.message}\n${lineToRun(help)} says what it takes.`)
        : error;
    });
  // A query that answers a file: saved under its name in the working directory, as console file saves one.
  const file = queryFileOf(result);
  let saved: string | undefined;
  if (file !== undefined && !session.json) {
    try {
      saved = await io.writeBytes(file.name, file.bytes, file.name, { keep: true });
    } catch {
      throw failed(`The file could not be written at ${file.name}.`);
    }
  }
  answer(io, session, result, () =>
    file !== undefined && saved !== undefined
      ? `Saved ${file.name} (${file.bytes.byteLength} bytes, ${file.type}) at ${saved}`
      : formatInvocation(result),
  );
  return result.waiting === null ? EXIT.ok : EXIT.waiting;
}

/** A condition's value as typed: a number, true, false and null read as such; JSON where it begins as JSON; text otherwise. */
function whereValueOf(word: string): unknown {
  if (word === "true") {
    return true;
  }
  if (word === "false") {
    return false;
  }
  if (word === "null") {
    return null;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(word)) {
    return Number(word);
  }
  if (word.startsWith("{") || word.startsWith("[")) {
    try {
      return JSON.parse(word);
    } catch {
      return word;
    }
  }
  return word;
}

/** The records of a collection one may read, a page of them; or one record, or its versions. */
/**
 * A plugin's events, newest first (ADR-0128): what it did and what went wrong in it, as far as
 * the caller may read it, which the console decides (every event for an administrator; for
 * anyone else those of the projects they may see, their own commands and the console's word of
 * the plugin); the failures alone with `--kind plugin.failed`, whether or not it has a board
 * project.
 */
async function pluginEvents(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
): Promise<number> {
  const usage = lineToRun(
    `console plugin ${client.key} events [--kind <kind>] [--limit <n>] [--offset <n>]`,
  );
  const { values, positionals } = parse(rest, { kind: { type: "string" }, ...PAGE_OPTIONS });
  if (positionals.length > 0) {
    throw misuse(`Events take no word but their flags: ${usage}`);
  }
  const kind = text(values, "kind");
  if (kind !== undefined && !/^[a-z_]{1,40}\.[a-z_]{1,40}$/.test(kind)) {
    throw misuse(
      `Not a kind of event: ${kind}. A kind is two words with a dot between, as plugin.failed or plugin.command: ${usage}`,
    );
  }
  const limit = countOf(text(values, "limit"), "limit", { least: 1, most: EVENTS_PAGE_LIMIT });
  const offset = countOf(text(values, "offset"), "offset", { least: 0, most: 1_000_000 });
  const asked = { kind, limit: limit ?? DEFAULT_PAGE_LIMIT, offset: offset ?? 0 };
  const page = await client.events(asked);
  answer(io, session, page, () => formatPluginEvents(client.key, page, asked));
  return EXIT.ok;
}

async function pluginRecords(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
  project: string | undefined,
): Promise<number> {
  const { values, positionals } = parse(rest, {
    where: { type: "string", multiple: true },
    search: { type: "string" },
    order: { type: "string" },
    limit: { type: "string" },
    after: { type: "string" },
    archived: { type: "boolean" },
    versions: { type: "boolean" },
  });
  const [collection, id, ...more] = positionals;
  if (collection === undefined || more.length > 0) {
    throw misuse(
      `Say which collection: ${lineToRun(`console plugin ${client.key} records <collection> [<id>] [--where <field>=<value>]... [--search "<words>"] [--order <field>[:desc]] [--limit <n>] [--after <cursor>] [--archived] [--versions]`)}`,
    );
  }
  if (id !== undefined) {
    // A second word is a record's id, and a record is read alone: a search beside it would be
    // dropped without a line, and the second word of a search was read so (`--search annual
    // leave` read the record "leave"). Here the words of a search are one word (ADR-0179).
    if (text(values, "search") !== undefined) {
      throw misuse(
        `A record is read by its id alone, and ${id} was read as one: --search goes with a collection, its words as one word in quotes: ${lineToRun(`console plugin ${client.key} records ${collection} --search "<words>"`)}`,
      );
    }
    if (on(values, "versions")) {
      const versions = await client.recordVersions(collection, id);
      answer(io, session, versions, () => formatPluginRecordVersions(versions));
      return EXIT.ok;
    }
    const record = await client.record(collection, id);
    answer(io, session, record, () => formatPluginRecord(record));
    return EXIT.ok;
  }
  if (on(values, "versions")) {
    throw misuse(
      `--versions goes with a record's id: ${lineToRun("console plugin <key> records <collection> <id> --versions")}`,
    );
  }
  const where: Record<string, unknown> = {};
  for (const pair of texts(values, "where")) {
    const equals = pair.indexOf("=");
    if (equals <= 0) {
      throw misuse(`Not a condition, as <field>=<value>: ${pair}`);
    }
    where[pair.slice(0, equals)] = whereValueOf(pair.slice(equals + 1));
  }
  const order = text(values, "order");
  const page = await client.records(collection, {
    ...(Object.keys(where).length === 0 ? {} : { where }),
    q: text(values, "search"),
    order:
      order === undefined ? undefined : order.endsWith(":desc") ? `-${order.slice(0, -5)}` : order,
    limit: countOf(text(values, "limit"), "limit", { least: 1, most: PLUGIN_LIST_LIMIT }),
    after: text(values, "after"),
    project,
    archived: on(values, "archived") ? true : undefined,
  });
  answer(io, session, page, () => formatPluginRecords(page));
  return EXIT.ok;
}

/** The values `--set <key>=<value>` give, each read as its setting's type; an empty value clears one. */
function settingValuesOf(
  pairs: readonly string[],
  detail: RestPluginDetail,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  const read = (type: string, word: string, key: string): unknown => {
    switch (type) {
      case "number": {
        const value = Number(word);
        if (!Number.isFinite(value) || word.trim().length === 0) {
          throw misuse(`Not a number for the setting ${key}: ${word}`);
        }
        return value;
      }
      case "boolean":
        if (word !== "true" && word !== "false") {
          throw misuse(`The setting ${key} is true or false: ${word}`);
        }
        return word === "true";
      default:
        return word;
    }
  };
  for (const pair of pairs) {
    const equals = pair.indexOf("=");
    if (equals <= 0) {
      throw misuse(`Not a setting, as <key>=<value>: ${pair}`);
    }
    const key = pair.slice(0, equals);
    const word = pair.slice(equals + 1);
    const setting = detail.settings.find((candidate) => candidate.key === key);
    if (setting === undefined) {
      throw misuse(
        `Not a setting of ${detail.key}: ${key}. Its settings: ${detail.settings.map((candidate) => candidate.key).join(", ") || "none"}`,
      );
    }
    if (setting.type === "secret") {
      throw misuse(
        `${key} is a secret: ${lineToRun(`console plugin ${detail.key} secret ${key}`)} asks for it, typed unseen.`,
      );
    }
    if (word.length === 0) {
      values[key] = null;
    } else if (setting.type === "list") {
      values[key] = word
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
        .map((item) => read(setting.of ?? "text", item, key));
    } else {
      values[key] = read(setting.type, word, key);
    }
  }
  return values;
}

/** The capabilities a plugin asks, each with what it opens and what it risks, for the administrator to read before consenting. */
function capabilityLines(capabilities: readonly string[]): string[] {
  return capabilities.map((capability) => {
    const words = capabilityWords(capability);
    return words === undefined
      ? `  ${capability}: a capability this command does not know`
      : `  ${capability}: opens ${words.opens}; a malicious plugin reaches ${words.reach}`;
  });
}

/** The capabilities `--consent` names, given again or with commas between. */
function capabilitiesNamed(values: Values): string[] {
  return texts(values, "consent")
    .flatMap((value) => value.split(","))
    .map((capability) => capability.trim())
    .filter((capability) => capability.length > 0);
}

/** What a plugin requires, and which of what it can go without it holds, as `capabilities` prints it. */
function capabilitiesHeld(detail: RestPluginDetail): string {
  const held = detail.consent ?? [];
  const optional = detail.optionalCapabilities;
  const named = (capabilities: readonly string[]) =>
    capabilities.length === 0 ? "none" : capabilities.join(", ");
  return [
    `Capabilities of ${detail.key}:`,
    `  required: ${named(detail.capabilities)}`,
    `  optional, on: ${named(optional.filter((capability) => held.includes(capability)))}`,
    `  optional, off: ${named(optional.filter((capability) => !held.includes(capability)))}`,
  ].join("\n");
}

/**
 * What a plugin holds; with `--consent`, which of the optional capabilities it holds from now on,
 * `none` for none of them. An administrator's.
 */
async function pluginCapabilities(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
): Promise<number> {
  const { values, positionals } = parse(rest, { consent: { type: "string", multiple: true } });
  if (positionals.length > 0) {
    throw misuse(
      `Nothing follows capabilities but --consent: ${lineToRun(`console plugin ${client.key} capabilities [--consent <capability>,...|none]`)}`,
    );
  }
  const detail = await client.get();
  const named = capabilitiesNamed(values);
  if (named.length === 0) {
    answer(io, session, detail, () => capabilitiesHeld(detail));
    return EXIT.ok;
  }
  const chosen = named.filter((capability) => capability !== "none");
  const changed = await client.updateConsent([
    ...detail.capabilities,
    ...chosen.filter((capability) => !detail.capabilities.includes(capability)),
  ]);
  answer(io, session, changed, () => capabilitiesHeld(changed));
  return EXIT.ok;
}

/** Enables a plugin, with consent to every capability it requires, named again; an administrator's. */
async function pluginEnable(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
): Promise<number> {
  const { values, positionals } = parse(rest, {
    consent: { type: "string", multiple: true },
    board: { type: "string" },
    projects: { type: "string", multiple: true },
    set: { type: "string", multiple: true },
  });
  if (positionals.length > 0) {
    throw misuse(
      `Nothing follows enable but its flags: ${lineToRun(`console plugin ${client.key} enable [--consent <capability>,...] [--board new|<key>] [--projects all|<key>,...] [--set <key>=<value>]...`)}`,
    );
  }
  const [detail, me] = await Promise.all([client.get(), session.client.me()]);
  const asked = detail.capabilities;
  const optional = detail.optionalCapabilities;
  const consent = capabilitiesNamed(values);
  if (asked.length > 0 && !session.json) {
    io.stdout(
      `${detail.key} requires ${asked.length === 1 ? "one capability" : `${asked.length} capabilities`}:\n${capabilityLines(asked).join("\n")}\n`,
    );
  }
  if (optional.length > 0 && !session.json) {
    io.stdout(
      `It can go without these, which it holds if --consent names them too:\n${capabilityLines(optional).join("\n")}\n`,
    );
  }
  const missing = asked.filter((capability) => !consent.includes(capability));
  if (missing.length > 0) {
    throw misuse(
      `Enabling ${detail.key} needs consent to every capability it requires, named again: --consent ${asked.join(",")}. Not named: ${missing.join(", ")}.`,
    );
  }
  const boardFlag = text(values, "board");
  let board: RestPluginEnableInput["board"] = null;
  if (boardFlag === "new") {
    if (detail.boardDefaults === null) {
      throw misuse(
        `${detail.key} names no defaults for a board project: choose one with --board <key>.`,
      );
    }
    board = {
      create: {
        key: detail.boardDefaults.key,
        name: localized(detail.boardDefaults.name, readingLanguage(me)),
        description: localized(detail.boardDefaults.description, readingLanguage(me)),
        // The mark the plugin names for its project (ADR-0155); an icon of a pack this command
        // does not have is left to the console, which is whose pack it is.
        ...(detail.boardDefaults.color === null ? {} : { color: detail.boardDefaults.color }),
        ...(detail.boardDefaults.glyph === null ? {} : { glyph: detail.boardDefaults.glyph }),
      },
    };
  } else if (boardFlag !== undefined) {
    board = { project: boardFlag };
  }
  const named = texts(values, "projects")
    .flatMap((value) => value.split(","))
    .map((key) => key.trim())
    .filter((key) => key.length > 0);
  const settings = settingValuesOf(texts(values, "set"), detail);
  const enabled = await client.enable({
    consent,
    board,
    projects: named.length === 0 || named.includes("all") ? "all" : named,
    ...(Object.keys(settings).length === 0 ? {} : { settings }),
  });
  answer(io, session, enabled, () =>
    [
      `Enabled ${enabled.key}${enabled.board === null ? "" : `, with the board project ${enabled.board.key}`}; on ${enabled.projects === "all" || enabled.projects === null ? "every project" : enabled.projects.join(", ") || "no project"}.`,
      ...(enabled.needsTimeZone
        ? [
            `The workspace has no time zone: the plugin's times of day run on UTC until an administrator sets one, with ${lineToRun("console workspace edit --time-zone <zone>")}.`,
          ]
        : []),
      ...(enabled.settings.length === 0
        ? []
        : [
            "Settings:",
            ...enabled.settings.map((setting) =>
              formatPluginSettingLine(setting, readingLanguage(me)),
            ),
          ]),
      ...formatPluginAsks(enabled, readingLanguage(me)),
    ].join("\n"),
  );
  return EXIT.ok;
}

/** The settings as they stand, or changed as `--set` says; an administrator's. */
async function pluginSettings(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
): Promise<number> {
  const { values, positionals } = parse(rest, { set: { type: "string", multiple: true } });
  if (positionals.length > 0) {
    throw misuse(
      `Nothing follows settings but --set: ${lineToRun(`console plugin ${client.key} settings [--set <key>=<value>]...`)}`,
    );
  }
  const [detail, me] = await Promise.all([client.get(), session.client.me()]);
  const sets = texts(values, "set");
  if (sets.length === 0) {
    answer(io, session, detail.settings, () =>
      detail.settings.length === 0
        ? `${detail.key} has no settings.`
        : [
            `Settings of ${detail.key}:`,
            ...detail.settings.map((setting) =>
              formatPluginSettingLine(setting, readingLanguage(me)),
            ),
          ].join("\n"),
    );
    return EXIT.ok;
  }
  const changed = await client.updateSettings({ values: settingValuesOf(sets, detail) });
  answer(io, session, changed.settings, () =>
    [
      `Changed the settings of ${changed.key}:`,
      ...changed.settings.map((setting) => formatPluginSettingLine(setting, readingLanguage(me))),
    ].join("\n"),
  );
  return EXIT.ok;
}

/**
 * Seals a secret of the plugin, typed unseen at the terminal or piped in, never an argument, and
 * shown never; or takes it away.
 */
async function pluginSecret(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
): Promise<number> {
  const { values, positionals } = parse(rest, {
    remove: { type: "boolean" },
    key: { type: "string" },
  });
  const name = theOne(
    positionals,
    `Say which secret: ${lineToRun(`console plugin ${client.key} secret <name> [--key <key>] [--remove]`)}; the value is typed at the prompt, unseen, or piped in.`,
  );
  // A secret kept per key (ADR-0111) is set and removed one key at a time.
  const key = text(values, "key");
  const which = key === undefined ? `the secret ${name}` : `the secret ${name} under ${key}`;
  const data = key === undefined ? { name } : { name, key };
  if (on(values, "remove")) {
    await client.removeSecret(name, key);
    answer(
      io,
      session,
      own("console plugin <key> secret", { ...data, set: false }),
      () => `Removed ${which} of ${client.key}.`,
    );
    return EXIT.ok;
  }
  const value = await secretGiven(
    io,
    `Secret ${name}${key === undefined ? "" : ` under ${key}`} of ${client.key} (typed unseen; Enter ends it): `,
  );
  if (value.length === 0) {
    throw misuse(
      `Type the value at the prompt, or redirect a file into it: ${fromFile(io, lineToRun(`console plugin ${client.key} secret ${name}${key === undefined ? "" : ` --key ${key}`}`))}. Never give it on the command line or through echo, which a shell keeps; the console seals it and shows it never.`,
    );
  }
  await client.setSecret(name, value, key);
  answer(
    io,
    session,
    own("console plugin <key> secret", { ...data, set: true }),
    () => `Set ${which} of ${client.key}: sealed, and shown by nothing from now on.`,
  );
  return EXIT.ok;
}

/**
 * Grants a role of the plugin to a person, to the members of a project, to another plugin, to the
 * members of a team, or to everyone; an administrator's.
 */
async function pluginGrant(
  io: CliIo,
  session: Session,
  client: PluginClient,
  rest: readonly string[],
  projectKey: string | undefined,
): Promise<number> {
  const { values, positionals } = parse(rest, {
    person: { type: "string" },
    plugin: { type: "string" },
    team: { type: "string" },
    everyone: { type: "boolean" },
  });
  const usage = lineToRun(
    `console plugin ${client.key} grant <role> --person <member> | --project <key> | --plugin <key> | --team <key> | --everyone`,
  );
  const role = theOne(positionals, `Say which role: ${usage}`);
  const login = text(values, "person");
  const other = text(values, "plugin");
  const teamKey = text(values, "team");
  const everyone = on(values, "everyone");
  if (
    [
      login !== undefined,
      projectKey !== undefined,
      other !== undefined,
      teamKey !== undefined,
      everyone,
    ].filter(Boolean).length !== 1
  ) {
    throw misuse(`Say whom, one of the five: ${usage}`);
  }
  let input: RestPluginGrantInput;
  if (login !== undefined) {
    input = { role, person: (await personOf(session, login)).id };
  } else if (projectKey !== undefined) {
    input = { role, project: projectKey };
  } else if (other !== undefined) {
    input = { role, plugin: other };
  } else if (teamKey !== undefined) {
    input = { role, team: teamKey };
  } else {
    input = { role, everyone: true };
  }
  const granted = await client.grant(input);
  answer(io, session, granted, () => `Granted: ${formatPluginGrantLine(granted)}`);
  return EXIT.ok;
}

/** The version a write starts from, given as a flag, `0` where none is there yet, or nothing; anything else is not understood. */
function versionOf(given: string | undefined): number | undefined {
  if (given === undefined) {
    return undefined;
  }
  const version = given.trim() === "" ? Number.NaN : Number(given);
  if (!Number.isInteger(version) || version < 0) {
    throw misuse(`Not a version number: ${given}`);
  }
  return version;
}

// The rules of the board (ADR-0023, ADR-0120): the console's, which always hold, with what the
// organization and the project add to them; read before a task is taken, and added to by an
// owner for the project and by an administrator for the organization, on the page each keeps.
const rules: Command = async (args, io) => {
  const [verb, ...rest] = args;
  if (verb === "write") {
    const { values, positionals } = parse(rest, {
      body: { type: "string" },
      file: { type: "string" },
      workspace: { type: "boolean" },
      base: { type: "string" },
    });
    if (positionals.length > 1) {
      throw misuse(
        `Say the rules as one argument: ${lineToRun("console rules write --body <markdown>")}`,
      );
    }
    const given = positionals[0] ?? text(values, "body");
    const none = given === "none";
    const body = none ? undefined : await bodyOf(io, values, given);
    if (!none && body === undefined) {
      throw misuse(
        "Say what is added to the rules: --body <markdown>, --file <path>, - to read standard input, or none to put what was added away.",
      );
    }
    const baseVersion = versionOf(text(values, "base"));
    const session = await open(io, values);
    if (on(values, "workspace")) {
      if (none) {
        const put = await session.client.archiveRules();
        answer(
          io,
          session,
          put,
          () => "What this organization adds to the rules is put away: the console's stand alone.",
        );
        return EXIT.ok;
      }
      const written = await session.client.writeRules({
        body: body ?? "",
        ...(baseVersion === undefined ? {} : { baseVersion }),
      });
      answer(io, session, written, () =>
        written.page === null
          ? "Nothing written: that adds nothing to the console's rules, which hold as they stand."
          : `Wrote what this organization adds to the rules, version ${written.page.version}.`,
      );
      return EXIT.ok;
    }
    const project = await session.projectSaid(" What the organization adds: --workspace.");
    if (none) {
      try {
        const put = await project.archiveDocument(RULES_PATH);
        answer(
          io,
          session,
          put,
          () => "What this project adds to the rules is put away: it adds nothing now.",
        );
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "document.not_found") {
          throw error;
        }
        answer(
          io,
          session,
          null,
          () => "This project adds nothing to the rules: nothing to put away.",
        );
      }
      return EXIT.ok;
    }
    const written = await project.writeDocument(RULES_PATH, {
      title: RULES_TITLE,
      body: body ?? "",
      ...(baseVersion === undefined ? {} : { baseVersion }),
    });
    answer(
      io,
      session,
      written,
      () => `Wrote what this project adds to the rules, version ${written.version}.`,
    );
    return EXIT.ok;
  }
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const [found, me] = await Promise.all([
    session.projectNamed() === undefined
      ? session.client.rules()
      : (await session.project()).rules(),
    session.client.me(),
  ]);
  const read =
    "workspace" in found
      ? {
          workspace: forPerson(found.workspace, readingLanguage(me)),
          project: forPerson(found.project, readingLanguage(me)),
          plugins: found.plugins,
        }
      : forPerson(found, readingLanguage(me));
  // The mark of what is printed goes with --json too, for a program that takes a task next.
  const mark = rulesMark(read, readingLanguage(me));
  answer(io, session, joined("console rules", read, { mark }), () =>
    formatRules(read, readingLanguage(me)),
  );
  return EXIT.ok;
};

/**
 * The rules as they read for the person whose token the command holds: `{language}` filled
 * with the language they read in, or with the task's while they have none; in the whole and,
 * where the console says them apart (ADR-0120), in the console's own and in what is added.
 */
function forPerson(half: RestRules, language: string | null): RestRules {
  return {
    ...half,
    ...(half.body === null ? {} : { body: fillRules(half.body, language) }),
    ...(half.own === undefined ? {} : { own: fillRules(half.own, language) }),
    ...(half.added == null
      ? {}
      : { added: { ...half.added, body: fillRules(half.added.body, language) } }),
  };
}

/** The flags that set a task's fields, shared by writing one and changing one. */
const TASK_FIELDS: OptionSpec = {
  state: { type: "string" },
  priority: { type: "string" },
  category: { type: "string" },
  goal: { type: "string" },
  starts: { type: "string" },
  due: { type: "string" },
  worker: { type: "string", multiple: true },
  reviewer: { type: "string" },
  parent: { type: "string" },
};

/**
 * The people `--worker` names, each a login or `me`, given again or with commas between for
 * several, in place of those there were; `none` alone for nobody; nothing when the flag was
 * not given.
 */
async function workerIdsOf(
  session: Session,
  given: readonly string[],
): Promise<string[] | undefined> {
  if (given.length === 0) {
    return undefined;
  }
  const names = given
    .flatMap((value) => value.split(","))
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  if (names.includes("none")) {
    if (names.length > 1) {
      throw misuse("Say --worker none alone, for nobody; or the workers, a member each.");
    }
    return [];
  }
  const ids: string[] = [];
  for (const name of names) {
    const id = await personIdOf(session, name);
    if (typeof id === "string" && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

/**
 * A field of a task as a line names it, from the name the API takes it by: the word of its
 * flag, the workers in the plural since the flag is given once a worker.
 */
const fieldWord = (field: string): string =>
  field === "workerIds" ? "workers" : field.replace(/(Id|On)$/, "");

/** What the flags say of a task's fields, as the API takes them; `none` clears a field. */
async function taskFieldsOf(
  io: CliIo,
  session: Session,
  project: ProjectClient,
  values: Values,
): Promise<RestTaskPatch> {
  const state = stateOf(text(values, "state"));
  const priority = priorityOf(text(values, "priority"));
  const category = orNone(text(values, "category"));
  const goalId = orNone(text(values, "goal"));
  const startsOn = dayOf(io, text(values, "starts"), true);
  const dueOn = dayOf(io, text(values, "due"), true);
  const workerIds = await workerIdsOf(session, texts(values, "worker"));
  const reviewerId = await personIdOf(session, text(values, "reviewer"));
  const parent = text(values, "parent");
  const parentId =
    parent === undefined
      ? undefined
      : parent === "none"
        ? null
        : (await taskTyped(project, parent)).id;
  return {
    ...(state === undefined ? {} : { state }),
    ...(priority === undefined ? {} : { priority }),
    ...(category === undefined ? {} : { category }),
    ...(goalId === undefined ? {} : { goalId }),
    ...(startsOn === undefined ? {} : { startsOn }),
    ...(dueOn === undefined ? {} : { dueOn }),
    ...(workerIds === undefined ? {} : { workerIds }),
    ...(reviewerId === undefined ? {} : { reviewerId }),
    ...(parentId === undefined ? {} : { parentId }),
  };
}

const newTask: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    ...TASK_FIELDS,
    body: { type: "string" },
    file: { type: "string" },
    take: { type: "boolean" },
    agent: { type: "string" },
    rules: { type: "string" },
  });
  const title = theOne(positionals, `Say the title: ${lineToRun('console task new "<title>"')}`);
  // Written and taken in one command (--take): work given in chat is both at once, and a
  // session that sends its commands together cannot read the number between two of them,
  // on a board where another agent may have written a task in the meantime.
  const taken = on(values, "take");
  if (!taken && (text(values, "rules") !== undefined || text(values, "agent") !== undefined)) {
    throw misuse(
      `--rules and --agent go with --take, which takes the task as it is written: ${lineToRun('console task new "<title>" --take [--rules <mark>] [--agent <name>]')}`,
    );
  }
  // Refused before anything is written: a task that is done or dropped is not taken, and
  // written first it would stand on the board as the half of a command that failed.
  const said = stateOf(text(values, "state"));
  if (taken && (said === "done" || said === "dropped")) {
    throw misuse(
      `A task written as ${said} is not taken. Leave --state out, for ready; or leave --take out.`,
    );
  }
  const body = await bodyOf(io, values, text(values, "body"));
  const session = await open(io, values);
  const project = await session.project();
  const fields = await taskFieldsOf(io, session, project, values);
  const made = await project.createTask({
    title,
    ...(body === undefined ? {} : { body }),
    // An idea is not taken: what is written to be taken is ready, where no state is said.
    ...(taken && said === undefined ? { state: "ready" as const } : {}),
    ...fields,
  });
  if (!taken) {
    // The number first, then where the task stands as the console wrote it, the state among it
    // where none was said, and the address of its page, for a person told of the task; never
    // the body, which the caller has just typed (ADR-0218). A task taken at once says its head
    // in the task's own lines below, once.
    const page = await taskPage(session, made.number);
    const near = session.json ? {} : await neighboursOf(project, made);
    answer(io, session, made, () => formatTaskWritten(made, page, near));
    return EXIT.ok;
  }
  // The number first, before the take is asked for: whatever becomes of the take, the task is
  // on the board, and the session must know it by its number so as not to write it twice.
  if (!session.json) {
    io.stdout(`${formatTaskNumbered(made)}\n`);
  }
  let run: RestRun | undefined;
  let took: Taking;
  try {
    run = await runOn(project, made, values);
    took = await taking(session, project, made, made.id, run, values, "left out");
  } catch (error) {
    // Said before the console's own words for what failed, which follow as on any command:
    // which half stands, by the task's number, so that nothing is written or taken twice.
    if (session.json) {
      io.stdout(
        `${JSON.stringify(own("console task new --take, written and not taken", { written: made, ...(run === undefined ? {} : { run }) }), null, 2)}\n`,
      );
    }
    io.stderr(
      run === undefined
        ? `Task #${made.number} is written and was not taken: it stands on the board as written. Take it with ${lineToRun(`console take ${made.number}`)}, and do not write it again. What the take ended on:\n`
        : `Task #${made.number} is written and taken, run ${run.id}, and what a take prints of it was not read. Do not write it or take it again: ${lineToRun(`console task ${made.number}`)} shows the task, ${lineToRun("console rules")} the rules. What the reading ended on:\n`,
    );
    throw error;
  }
  answer(io, session, own("console task new --take", { written: made, ...took.value }), took.words);
  return EXIT.ok;
};

/** Whether an edit says nothing to change: none of its fields was typed. */
const saysNothing = (values: Values, fields: OptionSpec): boolean =>
  Object.keys(fields).every((field) => values[field] === undefined);

const EDITED_TASK: OptionSpec = {
  ...TASK_FIELDS,
  title: { type: "string" },
  body: { type: "string" },
  file: { type: "string" },
};

const editTask: Command = async (args, io) => {
  const { values, positionals } = parse(args, EDITED_TASK);
  const ref = theOne(
    positionals,
    `Say which task: ${lineToRun("console task edit <number|id> --due <day> [--category <key>] ...")}`,
  );
  if (saysNothing(values, EDITED_TASK)) {
    throw misuse(
      "Say what to change: --title, --body, --state, --priority, --category, --goal, --starts, --due, --worker, --reviewer or --parent; none clears a field.",
    );
  }
  const body = await bodyOf(io, values, text(values, "body"));
  const session = await open(io, values);
  const project = await session.project();
  const title = text(values, "title");
  const patch: RestTaskPatch = {
    ...(title === undefined ? {} : { title }),
    ...(body === undefined ? {} : { body }),
    ...(await taskFieldsOf(io, session, project, values)),
  };
  const found = await taskTyped(project, ref);
  const changed = await project.updateTask(found.id, patch);
  const page = await taskPage(session, changed.number);
  // The fields sent, and the task's head as it stands now: never its body, which is either
  // what the caller has just typed or what it did not ask to read (ADR-0218).
  const sent = Object.keys(patch);
  const near = session.json ? {} : await neighboursOf(project, changed);
  answer(io, session, changed, () => formatTaskChanged(changed, sent.map(fieldWord), page, near));
  return EXIT.ok;
};

/** Puts a task away, or every done or dropped task of a goal (ADR-0029); the task by its number or its id. */
const taskArchive: Command = async (args, io) => {
  const { values, positionals } = parse(args, { goal: { type: "string" } });
  const goal = text(values, "goal");
  if (positionals.length > 1 || (positionals.length === 0) === (goal === undefined)) {
    throw misuse(
      `Say which: ${lineToRun("console task archive <number|id>")}, or ${lineToRun("console task archive --goal <id>")} for every done or dropped task of a goal`,
    );
  }
  const session = await open(io, values);
  const project = await session.project();
  if (goal !== undefined) {
    const { archived } = await project.archiveTasksOfGoal(goal);
    answer(
      io,
      session,
      own("console task archive --goal", { archived }),
      () => `${archived} ${archived === 1 ? "task" : "tasks"} of the goal put away.`,
    );
    return EXIT.ok;
  }
  const found = await taskTyped(project, positionals[0] ?? "");
  const archived = await project.archiveTask(found.id);
  answer(io, session, archived, () => formatTaskLine(archived));
  return EXIT.ok;
};

/** Brings a task back from the archive. */
const taskRestore: Command = async (args, io) => {
  const { values, positionals } = parse(args, {});
  const ref = theOne(
    positionals,
    `Say which task: ${lineToRun("console task restore <number|id>")}`,
  );
  const session = await open(io, values);
  const project = await session.project();
  const found = await taskTyped(project, ref);
  const restored = await project.restoreTask(found.id);
  answer(io, session, restored, () => formatTaskLine(restored));
  return EXIT.ok;
};

/**
 * A verdict on a task that is up for review, in one act (ADR-0215): the words, where there are
 * any, written as a comment of the member's, and the task moved, to done for a pass and back to
 * ready for a return, in one request, so that a verdict is never half given. A task sent back
 * says what is wanted, and is refused here without it.
 */
const taskVerdict =
  (verdict: TaskVerdict): Command =>
  async (args, io) => {
    const { values, positionals } = parse(args, { file: { type: "string" } });
    const ask =
      verdict === "pass"
        ? `Say which task: ${lineToRun('console task pass <number|id> ["<markdown>"] [--file <path> | -]')}`
        : `Say which task, and what is wanted: ${lineToRun('console task back <number|id> "<markdown>" [--file <path> | -]')}`;
    if (positionals.length === 0 || positionals.length > 2) {
      throw misuse(ask);
    }
    const ref = positionals[0] ?? "";
    const words = (await bodyOf(io, values, positionals[1])) ?? "";
    const said = words.trim().length > 0;
    if (verdict === "back" && !said) {
      throw misuse(`A task sent back says what is wanted of it. ${ask}`);
    }
    const session = await open(io, values);
    const project = await session.project();
    const found = await taskTyped(project, ref);
    const given = await project.giveVerdict(found.id, { verdict, ...(said ? { words } : {}) });
    const calls = await callsOf(io, session, project, given.comment);
    // A verdict is held to no answer (ADR-0255): where a decision about the task still waits,
    // the answer says so, with the line that names it.
    answer(
      io,
      session,
      given,
      () =>
        `${formatVerdict(given, verdict, lineToRun(`console task ${given.task.number} --brief`))}${calls}`,
    );
    return EXIT.ok;
  };

/**
 * What to type, where a form of `task` was typed after the task it is of (`console task 12
 * edit --state done`), or a flag of `task edit` without the word (`console task 12 --state
 * done`): the form goes first, and the rest is as it was typed (ADR-0218). Either was answered
 * as an option the command does not know, which says nothing of what to type. Nothing where the
 * words are neither. A form is a word the help has a page for under `task`, so that one added
 * there is known here.
 */
async function formAfterTask(io: CliIo, args: readonly string[]): Promise<string | undefined> {
  const [ref, second, ...rest] = args;
  if (ref === undefined || ref.startsWith("-")) {
    return undefined;
  }
  if (second !== undefined && formTyped("task", [second]) === second) {
    if (second === "new") {
      // A task is written by its title, and no number goes with it.
      return `A task is written by its title, and the console gives it its number: ${await inPlace(io, ["task", "new", ...rest])}`;
    }
    return `The form goes before the task: ${await inPlace(io, ["task", second, ref, ...rest])}`;
  }
  // A flag that changes a task, on the form that reads one.
  const changes = (word: string): boolean => {
    const name = /^--([a-z]+)(?:=|$)/.exec(word)?.[1];
    return (
      name !== undefined &&
      (Object.hasOwn(TASK_FIELDS, name) || name === "title" || name === "body" || name === "file")
    );
  };
  if (args.slice(1).some(changes)) {
    return `console task <number|id> reads a task and changes nothing. To change one, say edit before it: ${await inPlace(io, ["task", "edit", ...args])}`;
  }
  return undefined;
}

/** How many of a task's comments `--comments` asks for, or every one; nothing where it is not said. */
function commentsAsked(said: string | undefined): number | "all" | undefined {
  if (said === undefined || said === "all") {
    return said;
  }
  if (!/^[1-9][0-9]{0,5}$/.test(said)) {
    throw misuse(`Not a number of comments, or all: ${said}`);
  }
  return Number(said);
}

/** What runs handed in on a task whose comments are printed without them, asked for where a comment has a file: one of its name may be newer. */
const handedInBeside = async (
  project: ProjectClient,
  found: RestTask,
  comments: readonly RestComment[],
): Promise<HandedIn[]> =>
  comments.some((comment) => comment.files.length > 0)
    ? handedInBy((await project.runBriefs({ task: found.id })).items)
    : [];

/**
 * What a task is part of and works towards, so that both are printed by name. One the console
 * refuses, as it does a goal that is no more, is printed by its id: it is no reason to print
 * nothing of the task.
 */
async function neighboursOf(project: ProjectClient, found: RestTask): Promise<TaskNeighbours> {
  const known = async <T>(reading: Promise<T> | undefined): Promise<T | undefined> => {
    try {
      return await reading;
    } catch (error) {
      if (error instanceof ApiError) {
        return undefined;
      }
      throw error;
    }
  };
  const [parent, goal] = await Promise.all([
    known(found.parentId === null ? undefined : project.task(found.parentId)),
    known(found.goalId === null ? undefined : project.goal(found.goalId)),
  ]);
  return { parent, goal };
}

const task: Command = async (args, io) => {
  if (args[0] === "new") {
    return newTask(args.slice(1), io);
  }
  if (args[0] === "edit") {
    return editTask(args.slice(1), io);
  }
  if (args[0] === "archive") {
    return taskArchive(args.slice(1), io);
  }
  if (args[0] === "restore") {
    return taskRestore(args.slice(1), io);
  }
  if (args[0] === "follow" || args[0] === "mute") {
    return following(args[0] === "follow")(args.slice(1), io);
  }
  if (args[0] === "pass" || args[0] === "back") {
    return taskVerdict(args[0])(args.slice(1), io);
  }
  const misplaced = await formAfterTask(io, args);
  if (misplaced !== undefined) {
    throw misuse(misplaced);
  }
  const { values, positionals } = parse(args, {
    brief: { type: "boolean" },
    comments: { type: "string" },
  });
  const ref = theOne(
    positionals,
    `Say which task: ${lineToRun("console task <number|id> [--comments <n|all>|--brief]")}`,
  );
  const most = commentsAsked(text(values, "comments"));
  if (most !== undefined && on(values, "brief")) {
    throw misuse("--brief prints no comment's words, and --comments nothing else: say one of them");
  }
  const session = await open(io, values);
  const project = await session.project();
  const found = await taskTyped(project, ref);
  // In brief (ADR-0218), for a reader whose question is where the task stands: its head, what
  // waits on it, its latest run and how much was said, within a bound. Of the words printed
  // alone: --json is the console's answer, whole with the flag as without it.
  if (on(values, "brief") && !session.json) {
    const [waiting, runs, comments, near] = await Promise.all([
      project.decisions({ task: found.id, open: true }),
      project.runBriefs({ task: found.id, limit: 1 }),
      project.comments(found.id),
      neighboursOf(project, found),
    ]);
    const page = await taskPage(session, found.number);
    const brief = formatTaskBrief(found, {
      waiting: waiting.items,
      run: runs.items[0],
      comments: comments.items,
      page,
      near,
      whole: lineToRun(`console task ${found.number}`),
    });
    io.stdout(`${brief}\n`);
    return EXIT.ok;
  }
  // Some of the comments, for a reader who holds the task: nothing else of it is read. As
  // with --brief, --json is the whole answer.
  if (most !== undefined && !session.json) {
    const { items } = await project.comments(found.id);
    const handedIn = await handedInBeside(project, found, items);
    io.stdout(`${formatTaskComments(found, items, most, handedIn)}\n`);
    return EXIT.ok;
  }
  const [decisions, runs, comments, follow, near] = await Promise.all([
    project.decisions({ task: found.id }),
    // The runs are a line each, with their reports counted: the brief form, unless --json asks
    // for the console's own answer.
    session.json ? project.runs({ task: found.id }) : project.runBriefs({ task: found.id }),
    project.comments(found.id),
    // Whether the task tells the member anything (ADR-0157).
    project.taskFollow(found.id),
    session.json ? {} : neighboursOf(project, found),
  ]);
  const page = await taskPage(session, found.number);
  answer(
    io,
    session,
    own("console task", {
      task: found,
      decisions: decisions.items,
      runs: runs.items,
      comments: comments.items,
      follow,
    }),
    () => formatTask(found, { ...near, page, follow, decisions, runs, comments: comments.items }),
  );
  return EXIT.ok;
};

const notificationsUsage = (): string =>
  formsToRun(
    "console notifications [--unread] [--limit <n>] [--offset <n>]",
    "console notifications --read <id> [<id>...]",
    "console notifications --read-all",
  );

// What the board told the member (ADR-0157), the newest first, and which of it they have read:
// their own, a person's as an agent account's, across the projects, so that no project is named.
const notifications: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    unread: { type: "boolean" },
    read: { type: "boolean" },
    "read-all": { type: "boolean" },
    ...PAGE_OPTIONS,
  });
  const some = on(values, "read");
  const all = on(values, "read-all");
  const unread = on(values, "unread");
  const limit = countOf(text(values, "limit"), "limit", { least: 1, most: MAX_NOTIFICATIONS_PAGE });
  const offset = countOf(text(values, "offset"), "offset", { least: 0 });
  if (some || all) {
    if (unread || limit !== undefined || offset !== undefined) {
      throw misuse(
        `--unread, --limit and --offset are a listing's, and go with neither --read nor --read-all: ${notificationsUsage()}`,
      );
    }
    if (some === all || (all && positionals.length > 0)) {
      throw misuse(
        `Say one: --read <id> [<id>...] for the notifications named, or --read-all alone for every one: ${notificationsUsage()}`,
      );
    }
    if (some && positionals.length === 0) {
      throw misuse(
        `Say which, by the ids the listing prints: ${lineToRun("console notifications --read <id> [<id>...]")}; or --read-all for every one`,
      );
    }
    const session = await open(io, values);
    const marked = await session.client.readNotifications(
      all ? { all: true } : { ids: [...new Set(positionals)] },
    );
    answer(io, session, marked, () => `Marked ${marked.read} read; ${marked.unread} still unread.`);
    return EXIT.ok;
  }
  if (positionals.length > 0) {
    throw misuse(
      `A listing takes no word but its flags, and an id goes with --read: ${notificationsUsage()}`,
    );
  }
  const asked = { unread, limit: limit ?? NOTIFICATIONS_PAGE, offset: offset ?? 0 };
  const session = await open(io, values);
  const [found, standing] = await Promise.all([
    session.client.notifications(asked),
    // What stands is said once, over the first page; a console of before 0.9 answers none.
    session.json || asked.offset > 0 ? undefined : answeredOrNothing(session.client.notices()),
  ]);
  answer(
    io,
    session,
    found,
    () => `${formatStandingNotices(standing)}${formatNotifications(found, asked)}`,
  );
  return EXIT.ok;
};

const notifyUsage = (): string =>
  formsToRun(
    "console notify [--on <kind>]... [--off <kind>]... [--project-off <key>]... [--project-on <key>]... [--own-agents on|off]",
    "console notify --reset",
  );

// What the member is told of (ADR-0157): each kind on or off, the projects they are told
// nothing of, and whether what an agent of their own did as them counts; read, or changed in
// what the flags say, or put back to what a member who chose nothing has.
const notify: Command = async (args, io) => {
  const { values } = parse(
    args,
    {
      on: { type: "string", multiple: true },
      off: { type: "string", multiple: true },
      "project-off": { type: "string", multiple: true },
      "project-on": { type: "string", multiple: true },
      "own-agents": { type: "string" },
      reset: { type: "boolean" },
    },
    false,
  );
  // A kind the vocabulary does not have is refused here, with the kinds there are, before the
  // console is asked anything: it would refuse the whole change for it.
  const kindOf = (value: string) => wordOf(value, NOTIFICATION_KINDS, "a kind of notification");
  const turnedOn = texts(values, "on").map(kindOf);
  const turnedOff = texts(values, "off").map(kindOf);
  const projectsOff = texts(values, "project-off");
  const projectsOn = texts(values, "project-on");
  const twice =
    turnedOn.find((kind) => turnedOff.includes(kind)) ??
    projectsOn.find((key) => projectsOff.includes(key));
  if (twice !== undefined) {
    throw misuse(`${twice} is said both on and off: say one. ${notifyUsage()}`);
  }
  const own = text(values, "own-agents");
  const ownAgents =
    own === undefined ? undefined : wordOf(own, ["on", "off"], "what --own-agents takes") === "on";
  const kinds = [
    ...turnedOn.map((kind) => [kind, true] as const),
    ...turnedOff.map((kind) => [kind, false] as const),
  ];
  const projects = projectsOff.length > 0 || projectsOn.length > 0;
  const changes = kinds.length > 0 || projects || ownAgents !== undefined;
  if (on(values, "reset") && changes) {
    throw misuse(
      `--reset stands alone: it puts everything back to what a member who chose nothing is told of. ${notifyUsage()}`,
    );
  }
  const session = await open(io, values);
  const { client } = session;
  // The settings as they are now, whatever was asked: read, changed or put back.
  const say = (settings: RestNotificationSettings): number => {
    answer(io, session, settings, () => formatNotificationSettings(settings));
    return EXIT.ok;
  };
  if (on(values, "reset")) {
    return say(await client.updateNotificationSettings({ reset: true }));
  }
  if (!changes) {
    return say(await client.notificationSettings());
  }
  // The projects turned off are sent whole: those that were, read as they stand, less the ones
  // turned on again, and the ones turned off now.
  const off = projects
    ? [
        ...new Set([
          ...(await client.notificationSettings()).projectsOff
            .map((project) => project.key)
            .filter((key) => !projectsOn.includes(key)),
          ...projectsOff,
        ]),
      ]
    : undefined;
  return say(
    await client.updateNotificationSettings({
      ...(kinds.length === 0 ? {} : { kinds: Object.fromEntries(kinds) }),
      ...(off === undefined ? {} : { projectsOff: off }),
      ...(ownAgents === undefined ? {} : { ownAgents }),
    }),
  );
};

// Whether one task tells a member anything (ADR-0157): `task follow` turns its notifications
// on, `task mute` off. A task turned on that their settings would be silent of tells them of
// everything on it; one turned to what their settings say already is told by their kinds.
const following =
  (turned: boolean): Command =>
  async (args, io) => {
    const { values, positionals } = parse(args, {});
    const ref = theOne(
      positionals,
      `Say which task: ${lineToRun(`console task ${turned ? "follow" : "mute"} <number|id>`)}`,
    );
    const session = await open(io, values);
    const project = await session.project();
    const found = await taskTyped(project, ref);
    const kept = await project.followTask(found.id, turned);
    answer(io, session, kept, () => formatTaskFollow(found, kept));
    return EXIT.ok;
  };

/**
 * What the calls of a comment just written came to (ADR-0338), as lines under the answer of the
 * command that wrote it: whom it names, whom it names past as many as are kept, and each word
 * after an `@` that names nobody, and why. The members of the project, and those of the console
 * whom the writer sees, are read only where an `@` was not kept. Nothing for `--json`, which is
 * the console's answer, nor of a console that reads no calls.
 */
async function callsOf(
  io: CliIo,
  session: Session,
  project: ProjectClient,
  comment: RestComment | null,
): Promise<string> {
  if (session.json || comment?.mentions === undefined) {
    return "";
  }
  const { mentions, author, body } = comment;
  const written = { mentions, author, body };
  if (allKept(written)) {
    return formatCalls(mentions, []);
  }
  // A help and no more: where a listing cannot be read, what is known is said without it.
  const [listed, seen] = await Promise.all([
    project.members().catch(() => undefined),
    session.client.people().catch(() => undefined),
  ]);
  const version = io.consoleVersion?.();
  const alike = io.version === undefined || version === undefined || version === io.version;
  if (listed === undefined) {
    const { uncalled } = callsCameTo(written, { within: undefined, outside: [], alike });
    return formatCalls(
      mentions,
      uncalled.map((one) => ({ ...one, near: [] })),
    );
  }
  const active = ({ status }: RestPerson): boolean => status === "active";
  // An administrator may work in every project, on its listing or not.
  const everyone = (seen?.items ?? []).filter(active);
  const within = new Map(
    [
      ...listed.items.map(({ person }) => person).filter(active),
      ...everyone.filter(({ role }) => role === "admin"),
    ].map((person) => [person.id, person]),
  );
  const { past, uncalled } = callsCameTo(written, {
    within: [...within.values()],
    outside: everyone.filter(({ id }) => !within.has(id)),
    alike,
  });
  const near = [...within.values()]
    .filter(({ id }) => id !== author.id)
    .map((person) => ({ ...person, alsoCalled: person.name }));
  return formatCalls(
    mentions,
    uncalled.map((one, nth) => ({
      ...one,
      near:
        one.why.includes("elsewhere") || one.why.includes("unread") || nth >= UNCALLED_AT_MOST
          ? []
          : nearNames(one.word, near),
    })),
    past,
  );
}

/**
 * A word in the discussion on a task (ADR-0024): what is said, as given, from a file or from
 * standard input, with the files named by --attach put in it; one request, one comment.
 */
const comment: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    file: { type: "string" },
    attach: { type: "string", multiple: true },
  });
  const ask = `Say which task, and what: ${lineToRun('console comment <number|id> "<markdown>" [--file <path> | -] [--attach <path>]...')}`;
  if (positionals.length === 0 || positionals.length > 2) {
    throw misuse(ask);
  }
  const ref = positionals[0] ?? "";
  const body = (await bodyOf(io, values, positionals[1])) ?? "";
  const paths = texts(values, "attach");
  if (body.trim().length === 0 && paths.length === 0) {
    throw misuse(`Say something, or attach a file. ${ask}`);
  }
  const files = await attachmentsOf(io, paths);
  const session = await open(io, values);
  const project = await session.project();
  const task = await taskTyped(project, ref);
  const written = await project.comment(task.id, { body, files });
  // The words are the caller's own, and are not printed back (ADR-0218): whom they name is.
  const calls = await callsOf(io, session, project, written);
  answer(io, session, written, () => `${formatCommented(task, written)}${calls}`);
  return EXIT.ok;
};

/**
 * The files named by --attach, read from this machine: each called by its name, without the
 * path, and typed by its extension where the extension says.
 */
async function attachmentsOf(io: CliIo, paths: readonly string[]): Promise<FileUpload[]> {
  const files: FileUpload[] = [];
  for (const path of paths) {
    let bytes: Uint8Array;
    try {
      bytes = await io.readBytes(path);
    } catch {
      throw failed(`No file could be read at ${path}. Name the path of a file to attach.`);
    }
    const name = basename(path);
    const contentType = CONTENT_TYPES[extname(name).toLowerCase()];
    files.push({ name, bytes, ...(contentType === undefined ? {} : { contentType }) });
  }
  return files;
}

/** How many older files of one name are said by their line. */
const NAMESAKES_AT_MOST = 5;

/** The names Windows keeps for its devices, with any ending or none: a file of one is no file there. */
const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * The name a file read from the console is saved under on this machine, which the console or a
 * plugin said and which says nothing of where it goes: its last segment by either separator,
 * with no control character and nothing a file system reads as a drive, a stream or a pattern,
 * and none of the dots and spaces Windows drops from an end; `fallback` where nothing is left of
 * it, and `_` before a name a system keeps for a device.
 */
export function savedName(name: string, fallback = "file"): string {
  const cleaned = [...(name.split(/[/\\]/).at(-1) ?? "")]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code < 0x20 || code === 0x7f || ':*?"<>|'.includes(char) ? "_" : char;
    })
    .join("")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 200);
  const named = cleaned.length === 0 ? fallback : cleaned;
  return DEVICE_NAME.test(named) ? `_${named}` : named;
}

/**
 * A file of the project, read from the console and written on this machine: one a run handed
 * in, one put in a comment or on a decision, or one attached to a page, by its id, so that an
 * agent can look at a picture a person put on the board. With `--decision`, a file of that
 * decision, read at the decision's own address (ADR-0068): wherever it is, in the project the
 * command works in or one it does not name. With `--preview <size>`, a picture's preview at that
 * size in its place (ADR-0287), and the file itself where the console draws none.
 */
/**
 * The id of a file of a task by the name it is shown under: the newest of that name, whether it
 * was put in a comment or a run handed it in, since a thing is handed in again under its name.
 * Where there are several, standard error says which this is and names the others with whose and
 * when each is and the line that reads it. A name is compared by what it says, however its
 * letters are put together: one machine keeps an accent, or a syllable of Hangul, in parts.
 */
async function fileOfTask(
  io: CliIo,
  project: ProjectClient,
  ref: string,
  name: string,
): Promise<string> {
  const found = await taskTyped(project, ref);
  const [comments, runs] = await Promise.all([
    project.comments(found.id),
    project.runBriefs({ task: found.id }),
  ]);
  // The newest first; of one moment, what was handed in, as the line under a comment has it.
  const files = [
    ...runs.items.flatMap((run) =>
      run.artifacts.toReversed().flatMap((artifact) =>
        artifact.file === null
          ? []
          : [
              {
                id: artifact.id,
                name: artifact.file.name,
                at: artifact.createdAt,
                whose: `handed in by ${calledOf(run.person)}`,
              },
            ],
      ),
    ),
    ...comments.items.toReversed().flatMap((comment) =>
      comment.files.map((attached) => ({
        id: attached.id,
        name: attached.file.name,
        at: comment.createdAt,
        whose: `in a comment of ${calledOf(comment.author)}`,
      })),
    ),
  ].sort((one, other) => Date.parse(other.at) - Date.parse(one.at));
  const [newest, ...older] = files.filter(
    (one) => one.name.normalize("NFC") === name.normalize("NFC"),
  );
  if (newest !== undefined) {
    const said = (one: typeof newest): string => `${one.whose}, ${moment(one.at)}`;
    if (older.length > 0) {
      io.stderr(
        [
          `${older.length + 1} files on #${found.number} are called ${name}. This is the newest, ${said(newest)}; before it:`,
          ...older
            .slice(0, NAMESAKES_AT_MOST)
            .map((one) => `  ${lineToRun(`console file ${one.id}`)}  ${said(one)}`),
          ...(older.length > NAMESAKES_AT_MOST
            ? [`  and ${older.length - NAMESAKES_AT_MOST} older`]
            : []),
          "",
        ].join("\n"),
      );
    }
    return newest.id;
  }
  const names = [...new Set(files.map((one) => one.name))];
  throw failed(
    `file.not_found: no file called ${name} is on #${found.number}. ${names.length === 0 ? "It has none." : `It has: ${names.join(", ")}.`}`,
  );
}

const file: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    out: { type: "string" },
    decision: { type: "string" },
    preview: { type: "string" },
  });
  const decisionId = text(values, "decision");
  const [first, called, ...rest] = positionals;
  if (
    first === undefined ||
    rest.length > 0 ||
    (called !== undefined && decisionId !== undefined)
  ) {
    throw misuse(
      `Say which file: ${formsToRun(
        "console file <id> [--decision <id>] [--preview <size>] [--out <path>]",
        "console file <task number> <name> [--preview <size>] [--out <path>]",
      )}`,
    );
  }
  const asked = text(values, "preview");
  const edge = asked === undefined ? undefined : Number(asked);
  if (edge !== undefined && !isPreviewEdge(edge)) {
    throw misuse(`--preview: one of ${PREVIEW_EDGES.join(", ")}, the longer side of the preview.`);
  }
  const session = await open(io, values);
  const project = decisionId === undefined ? await session.project() : undefined;
  const id =
    called === undefined || project === undefined
      ? first
      : await fileOfTask(io, project, first, called);
  const preview =
    edge === undefined
      ? undefined
      : project === undefined
        ? await session.client.readDecisionFilePreview(decisionId ?? "", id, edge)
        : await project.readFilePreview(id, edge);
  const read =
    preview ??
    (project === undefined
      ? await session.client.readDecisionFile(decisionId ?? "", id)
      : await project.readFile(id));
  const name = savedName(read.name);
  const target = text(values, "out") ?? name;
  let saved: string;
  try {
    saved = await io.writeBytes(target, read.bytes, name, { keep: true });
  } catch {
    throw failed(`The file could not be written at ${target}. Name a path with --out <path>.`);
  }
  answer(
    io,
    session,
    own("console file", {
      id,
      name,
      contentType: read.contentType,
      size: read.bytes.byteLength,
      path: saved,
      ...(preview === undefined
        ? {}
        : {
            preview: preview.preview,
            ...(preview.reason === undefined ? {} : { reason: preview.reason }),
          }),
    }),
    () =>
      `Saved ${name} (${read.bytes.byteLength} bytes, ${read.contentType}) at ${saved}${
        preview === undefined
          ? ""
          : preview.preview === "none"
            ? `: the file itself, no preview drawn (${preview.reason ?? "unsupported"})`
            : `: its preview, ${preview.preview} pixels on the longer side`
      }`,
  );
  return EXIT.ok;
};

/** What a take answers: the value `--json` prints, and the words otherwise. */
interface Taking {
  value: {
    run: RestRun;
    task: RestTask;
    decisions: readonly unknown[];
    comments: readonly unknown[];
    rules: Record<string, unknown>;
  };
  words: () => string;
}

/**
 * What a take says first of what to do next (ADR-0176): the job's skill, before anything is
 * made. The rules say that a job begins with its skill; a take says the two commands, at the
 * moment the work begins and at every take, a later one of a session that left the rules out
 * among them. The one the task names is loaded; where it names none, the search is the
 * agent's, by words it chooses for the job, and a take runs none itself: a title is not the
 * words a skill is found by, and every take would pay for the read. The reads are of the
 * project the take named: where the pack is read is said as it was given, since without it a
 * desk reads the organization's pack, which may be another. Those words are spelled by the
 * skillcdn command's own rule, from its entry point for the line alone, so that a take loads
 * nothing of the library that reads a pack (ADR-0186).
 */
function skillStep(): string {
  return `Begin with the job's skill: ${lineToRun("console skill <path>")} where the task names one, else the one for this kind of job, where ${lineToRun("console skills --kinds")} says the pack has any. Where none fits, go on.`;
}

/** Begins a run on a task, as the agent `--agent` names where it is said: the take itself. */
function runOn(project: ProjectClient, found: RestTask, values: Values): Promise<RestRun> {
  const agent = text(values, "agent");
  return project.startRun({
    taskId: found.id,
    ...(agent === undefined ? {} : { agent }),
  });
}

/**
 * What a take answers, once its run began: the task as it stands taken, its comments and the
 * rules under their mark, or left out by it (`--rules`, ADR-0119). `take` takes a task that
 * was read by what the person said, `task new --take` the one it has just written; `ref` is
 * what the task is read again by, now that it is taken.
 */
async function taking(
  session: Session,
  project: ProjectClient,
  found: RestTask,
  ref: string,
  run: RestRun,
  values: Values,
  /** Left out where this command has just written the task (`task new --take`, ADR-0218). */
  body: "whole" | "left out" = "whole",
  /** Whether the run began now, or was open already, begun through this sign-in, and goes on. */
  went: "began" | "goes on" = "began",
): Promise<Taking> {
  // The rules come with the run, as they read for the person: everything from here acts
  // within them (ADR-0023); the task is read again, as it stands now that it is taken.
  // What was decided about the task and how the run before this one ended are read with it: a
  // task is worked by taking it, nothing read first, so whoever goes on with what somebody
  // began meets here what they were told, or asks it again. One written just now has neither.
  const [ruling, me, taken, comments, openRuns, decided, runs] = await Promise.all([
    project.rules(),
    session.client.me(),
    taskTyped(project, ref),
    project.comments(found.id),
    project.runBriefs({ open: true, mine: true }),
    body === "whole" ? project.decisions({ task: found.id }) : { items: [], total: 0 },
    body === "whole" ? project.runBriefs({ task: found.id }) : { items: [], more: false },
  ]);
  // Taking a task with a run open on it ends that run (ADR-0020), where the take was told to
  // (`--over`): said when it happened.
  const tookOver =
    went === "began" && found.openRuns > 0 ? " The run that was open on it is over now." : "";
  // Another run of this token open in the project makes every command on a run ask which
  // (currentRun): said here, before the first report runs into it. The lines at the end name the
  // task whether or not there is another: one of them said again once this run is over, since
  // its answer was lost say, is then told so, and never ends or reports on another run.
  const others = openRuns.items.filter((item) => item.id !== run.id);
  const elsewhere =
    others.length === 0
      ? ""
      : ` Yours are open on ${others.map((item) => `#${item.taskNumber}`).join(", ")} too: each command names its task.`;
  const which = ` --task ${found.number}`;
  const rules = {
    workspace: forPerson(ruling.workspace, readingLanguage(me)),
    project: forPerson(ruling.project, readingLanguage(me)),
    plugins: ruling.plugins,
  };
  // A take gives the rules, whole, unless the session says the mark they have (ADR-0119): a
  // mark is known only from having been shown them, so a session that never was, a fresh one
  // or a subagent, gets them whatever it does. A mark that is not theirs, since they changed
  // or it is of another project's, gets them whole again, and is told so first. The line that
  // answers a mark stands directly after the run's ids, before the task: a take is cut at its
  // head by a session that holds the rules, and a rule that changed is what such a cut must
  // not lose. Without a mark nothing is said there, and the rules follow the task as before.
  const language = readingLanguage(me);
  const mark = rulesMark(rules, language);
  const held = text(values, "rules")?.trim().toLowerCase();
  const answered =
    held === undefined ? [] : [held === mark ? formatRulesLeftOut(mark) : formatRulesChanged(held)];
  const ruled = held === mark ? [] : [formatRules(rules, language), ""];
  const page = await taskPage(session, taken.number);
  const near = session.json ? {} : await neighboursOf(project, taken);
  // Those that are over: this run is said above, and none other is open on what was taken.
  const before = { ...runs, items: runs.items.filter((item) => item.endedAt !== null) };
  const first = skillStep();
  return {
    value: {
      run,
      task: taken,
      decisions: decided.items,
      comments: comments.items,
      rules: own("console take, its rules", { ...rules, mark }),
    },
    words: () =>
      [
        went === "began"
          ? `Your run on #${found.number} began, as "${run.agent}" for ${calledOf(run.person)}.${tookOver}${elsewhere}`
          : `Your run on #${found.number} goes on: it was begun through this sign-in at ${moment(run.startedAt)}, as "${run.agent}" for ${calledOf(run.person)}, and no other began.${run.waitingFor === null ? "" : ` It waits for decision ${run.waitingFor}: ${lineToRun(`console decision ${run.waitingFor}`)} reads it.`}${elsewhere}`,
        ...answered,
        "",
        formatTask(taken, {
          ...near,
          page,
          decisions: decided,
          runs: before,
          comments: comments.items,
          handedIn: handedInBy(runs.items),
          most: "all",
          body,
        }),
        "",
        ...ruled,
        first,
        "Then, as it goes:",
        `  ${lineToRun(`console report "<what you found or did>"${which}`)}`,
        `  ${lineToRun(`console hand-in <https url | file path>${which}`)}`,
        `  ${lineToRun(`console ask "<question>" --option "<a>" --option "<b>"${which}`)}  where a person must decide`,
        `  ${lineToRun(`console comment ${found.number} "<markdown>"`)}  a word for the task's people that is no report`,
        // The finish is said as what it is for and never as how a session closes (ADR-0246):
        // read as "End with", it ended the run of a session that had done one round of what a
        // person asked, and put the task up for review while they went on shaping the work.
        `  ${lineToRun(`console finish --summary "<what was done, what is left>"${which}`)}  at the end the task describes`,
        "Work a person shapes as it goes ends on their word, not when a request is done.",
      ].join("\n"),
  };
}

/**
 * The run open on a task that a take goes on with, where every run open on it was begun
 * through this sign-in; else a refusal that says whose each is, since when, and the line that
 * ends them all the same (`--over`). A take begins with nothing read, and a run open on the task
 * may be another member's agent at work, another agent of the person's, or the run an earlier
 * session of this sign-in left waiting on a decision: none is ended unasked (ADR-0020 has a take
 * end it, which the board cannot tell from a mistake). Nothing where no run is open on it.
 */
async function openRunGoesOn(
  session: Session,
  project: ProjectClient,
  found: RestTask,
  args: readonly string[],
  values: Values,
): Promise<RestRun | undefined> {
  if (found.openRuns === 0 || on(values, "over")) {
    return undefined;
  }
  const [onTask, mine, me] = await Promise.all([
    project.runBriefs({ task: found.id, open: true }),
    project.runBriefs({ task: found.id, open: true, mine: true }),
    session.client.me(),
  ]);
  if (onTask.items.length === 0) {
    return undefined;
  }
  const ours = new Set(mine.items.map((item) => item.id));
  const others = onTask.items.filter((item) => !ours.has(item.id));
  const [goesOn] = mine.items;
  if (others.length === 0 && goesOn !== undefined) {
    return project.run(goesOn.id);
  }
  const yours = others.filter((item) => item.person.id === me.person?.id);
  const over =
    typedAgain("console take", [...args, "--over"]) ??
    lineToRun(`console take ${found.number} --over`);
  throw failed(
    [
      `run.open: a run this sign-in did not begin is open on #${found.number}, and a take would end it:`,
      ...others.map((item) => `  ${formatRunLine(item)}, begun ${moment(item.startedAt)}`),
      ...yours.map(
        (item) =>
          `It is yours, begun through another of your agents or before a new sign-in: go on with it by its id, --run ${item.id} on each command on it; ${lineToRun(`console run ${item.id}`)} reads it.`,
      ),
      ...(yours.length < others.length
        ? [
            "Another member's agent may still be at it, which the board cannot tell.",
            `Without a run, words and files go on the task as a comment: ${lineToRun(`console comment ${found.number} "<words>" [--attach <path>]`)}`,
          ]
        : []),
      `To end it and begin yours all the same: ${over}`,
    ].join("\n"),
  );
}

const take: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    agent: { type: "string" },
    rules: { type: "string" },
    over: { type: "boolean" },
  });
  const ref = theOne(
    positionals,
    `Say which task: ${lineToRun("console take <number|id> [--rules <mark>]")}`,
  );
  const session = await open(io, values);
  const project = await session.project();
  const found = await taskTyped(project, ref);
  const going = await openRunGoesOn(session, project, found, args, values);
  const run = going ?? (await runOn(project, found, values));
  const took = await taking(
    session,
    project,
    found,
    ref,
    run,
    values,
    "whole",
    going === undefined ? "began" : "goes on",
  );
  answer(io, session, own("console take", took.value), took.words);
  return EXIT.ok;
};

const report: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    file: { type: "string" },
    ...RUN_OPTIONS,
  });
  if (positionals.length > 1) {
    throw misuse(`Say the report as one argument: ${lineToRun('console report "<markdown>"')}`);
  }
  const body = await bodyOf(io, values, positionals[0]);
  if (body === undefined) {
    throw misuse(
      `Say what to report: ${lineToRun('console report "<markdown>"')}, or --file <path>, or - to read standard input.`,
    );
  }
  const session = await open(io, values);
  const project = await session.project();
  const runId = await currentRun(session, project, values);
  const run = await project.report(runId, { body });
  answer(
    io,
    session,
    run,
    () =>
      `Reported on #${run.taskNumber}: ${run.reports.length} report${run.reports.length === 1 ? "" : "s"} so far.`,
  );
  return EXIT.ok;
};

/** The media types of the kinds of file an agent hands in, by extension; the rest is bytes. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".log": "text/plain",
  ".csv": "text/csv",
  ".json": "application/json",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".html": "text/html",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
};

const soFar = (count: number): string => `${count} artifact${count === 1 ? "" : "s"} so far.`;

const handIn: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    label: { type: "string" },
    ...RUN_OPTIONS,
  });
  const what = theOne(
    positionals,
    `Say what to hand in: ${lineToRun("console hand-in <https url | file path> [--label <words>]")}`,
  );
  const label = text(values, "label");
  const session = await open(io, values);
  const project = await session.project();
  const runId = await currentRun(session, project, values);
  // A URL is handed in as a link, and the console says whether it takes it; anything else
  // names a file on this machine.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(what)) {
    const run = await project.handIn(runId, {
      url: what,
      ...(label === undefined ? {} : { label }),
    });
    answer(
      io,
      session,
      run,
      () => `Handed in ${what} on #${run.taskNumber}: ${soFar(run.artifacts.length)}`,
    );
    return EXIT.ok;
  }
  let bytes: Uint8Array;
  try {
    bytes = await io.readBytes(what);
  } catch {
    throw failed(`No file could be read at ${what}. Hand in an https link, or the path of a file.`);
  }
  const name = basename(what);
  const contentType = CONTENT_TYPES[extname(name).toLowerCase()];
  const run = await project.handInFile(runId, {
    name,
    bytes,
    ...(contentType === undefined ? {} : { contentType }),
    ...(label === undefined ? {} : { label }),
  });
  answer(
    io,
    session,
    run,
    () =>
      `Handed in the file ${name} (${bytes.byteLength} bytes) on #${run.taskNumber}: ${soFar(run.artifacts.length)}`,
  );
  return EXIT.ok;
};

const ask: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    option: { type: "string", multiple: true },
    body: { type: "string" },
    file: { type: "string" },
    ...RUN_OPTIONS,
    wait: { type: "string" },
    to: { type: "string", multiple: true },
    attach: { type: "string", multiple: true },
    cost: { type: "string" },
  });
  // A decision is asked from a run, which then waits, or about a task the asker holds no run
  // on (ADR-0255), as whoever judges it does. `--task` is the task either way: by the asker's
  // run on it where there is one, as on every command of a run.
  const about = taskNamed(values);
  if (about !== undefined && text(values, "run") !== undefined) {
    throw misuse(
      "Say one of --task and --run: --task <number|id> asks by your open run on that task, or about the task where you hold none; --run <id> by a run named by its id",
    );
  }
  const question = theOne(
    positionals,
    `Say the question: ${lineToRun('console ask "<question>" --option "<label>" --option "<label>"')}`,
  );
  const tos = texts(values, "to");
  if (tos.includes("none")) {
    throw misuse("Say whom the decision is for: --to <member|me>, given again for several.");
  }
  if (tos.length > MAX_DECIDERS) {
    throw misuse(`Name up to ${MAX_DECIDERS} people with --to.`);
  }
  const options = texts(values, "option");
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    throw misuse(`Give ${MIN_OPTIONS} to ${MAX_OPTIONS} options, one --option each.`);
  }
  // Said before the console is asked, with where the rest goes: its refusal names a field.
  if (question.length > MAX_QUESTION_LENGTH) {
    throw misuse(
      `The question is ${question.length} characters, and one is at most ${MAX_QUESTION_LENGTH}: ask it in a line, and put what the person needs to know, the exact values among it, in --body or --file, which take Markdown.`,
    );
  }
  const long = options.find((label) => label.length > MAX_OPTION_LABEL_LENGTH);
  if (long !== undefined) {
    throw misuse(
      `An option is ${long.length} characters, and one is at most ${MAX_OPTION_LABEL_LENGTH}: name it in a few words, and say what it means in --body or --file.`,
    );
  }
  // What an agent account may not do on its own word (ADR-0374): the console holds who answers it.
  const cost = text(values, "cost");
  if (cost !== undefined && cost.length > MAX_OPTION_LABEL_LENGTH) {
    throw misuse(
      `--cost is ${cost.length} characters, and at most ${MAX_OPTION_LABEL_LENGTH}: say in a line how much and for what, or what cannot be undone, and the rest in --body or --file.`,
    );
  }
  const seconds = secondsOf(text(values, "wait"), DEFAULT_ASK_WAIT_SECONDS);
  const body = await bodyOf(io, values, text(values, "body"));
  // The files put on the decision (ADR-0055): a picture of what is to be chosen between, for one.
  const files = await attachmentsOf(io, texts(values, "attach"));
  const session = await open(io, values);
  const project = await session.project();
  // The task asked about, read for its id and for where it stands; else the run that asks.
  const named = about === undefined ? undefined : await project.task(about);
  const held =
    named === undefined
      ? []
      : runsOn((await project.runBriefs({ open: true, mine: true })).items, named.id);
  if (held.length > 1) {
    throw severalRuns(held);
  }
  // Asked about the task alone, a run of the asker's that another of their agents began would
  // stay open and wait for nothing.
  const theirs =
    named === undefined || held.length > 0
      ? []
      : runsOn(await openRunsOfThePerson(session, project), named.id);
  if (theirs.length > 0) {
    throw begunElsewhere(theirs, `on #${named?.number}`);
  }
  const task = held.length === 0 ? named : undefined;
  const runId =
    held[0]?.id ??
    (task === undefined
      ? await currentRun(
          session,
          project,
          values,
          " ask about a task you hold no run on, one that is up for your verdict say: --task <number|id>",
        )
      : undefined);
  // Whom the decision is for (ADR-0042, ADR-0057): the person the agent works for, unless --to
  // names others of the project, each once; several, and any of them may answer.
  const deciderIds: string[] = [];
  for (const to of tos) {
    const id = await personIdOf(session, to);
    if (typeof id === "string" && !deciderIds.includes(id)) {
      deciderIds.push(id);
    }
  }
  const raised = await project.raiseDecision(
    {
      question,
      options: options.map((label) => ({ label })),
      ...(task === undefined ? { runId } : { taskId: task.id }),
      ...(body === undefined ? {} : { body }),
      ...(deciderIds.length === 0 ? {} : { deciderIds }),
      ...(cost === undefined ? {} : { cost }),
    },
    files,
  );
  const withFiles =
    files.length === 0 ? "" : `, with ${files.length} file${files.length === 1 ? "" : "s"}`;
  // The id is printed before any waiting, so that a wait cut short loses nothing; and the
  // address of its page, which is what a person told of the decision is given to open.
  io.stdout(
    session.json
      ? `${JSON.stringify(raised, null, 2)}\n`
      : `Asked ${deciderLogins(raised)}${withFiles}, ${task === undefined ? "on your run on" : "about"} #${raised.taskNumber}: decision ${raised.id}\n${pageLine(await decisionPage(session, raised.id))}\n`,
  );
  // An agent account is attended by nobody, and the answer wakes it (ADR-0085): it waits at no
  // terminal unless it asked to, and is told to go on with other work, where an attended
  // agent is told how to keep waiting. A wait it asked for that runs out ends in the same
  // words: waiting on is not what it is told to do then either. Asked about a task, it is told
  // what the answer wakes it for: the verdict, where the task is up for review and the account
  // judges it, as its reviewer or else its owner (ADR-0215).
  const judged =
    task !== undefined &&
    task.state === "in_review" &&
    (task.reviewer ?? task.owner).id === raised.raisedBy.id;
  const wakes =
    raised.raisedBy.kind !== "agent"
      ? undefined
      : task === undefined
        ? `The answer wakes you: go on with other work meanwhile, and with #${raised.taskNumber} when it comes. The run stays open while the decision waits.`
        : `The answer wakes you: go on with other work meanwhile, and with ${judged ? `the verdict on #${task.number} when it comes. The task stays in review while the decision waits.` : `#${task.number} when it comes.`}`;
  if (wakes !== undefined && text(values, "wait") === undefined) {
    if (!session.json) {
      io.stdout(`${wakes}\n`);
    }
    return EXIT.waiting;
  }
  return settle(io, session, project, raised, seconds, true, wakes);
};

/**
 * Writes a person's answer on a decision, in their name through the agent (ADR-0021): the
 * option they chose, or their own words, and a note about it, so that a choice made in chat
 * or in passing reaches the record the run waits on.
 */
const answering: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    option: { type: "string" },
    own: { type: "string" },
    note: { type: "string" },
    file: { type: "string" },
    by: { type: "string" },
    revision: { type: "string" },
  });
  const id = theOne(
    positionals,
    `Say which decision: ${lineToRun('console answer <id> --option <n>|--own "<answer>" [--note <markdown>|--file <path>]')}`,
  );
  // Which text of the question the answer is to (ADR-0055). Whoever read it before anything of
  // it was changed was shown no number, and says none: the first.
  const revision = versionOf(text(values, "revision")) ?? 0;
  const option = text(values, "option");
  const own = text(values, "own");
  if ((option === undefined) === (own === undefined)) {
    throw misuse(
      'Say the option chosen, --option <n>, or the person\'s own answer, --own "<words>": one of the two.',
    );
  }
  const note = await bodyOf(io, values, text(values, "note"));
  const session = await open(io, values);
  // Whose answer an agent account was given elsewhere, of what it asked for a cost (ADR-0374).
  const by = await personIdOf(session, text(values, "by"));
  if (by === null) {
    throw misuse("Say whose answer it is: --by <member>.");
  }
  const { decision: answered, atItsAddress } = await answerReached(session, id, {
    ...(own === undefined ? { option } : { own }),
    ...(note === undefined ? {} : { note }),
    ...(by === undefined ? {} : { by }),
    revision,
  });
  const page = await decisionPage(session, answered.id, atItsAddress);
  // Where the decision stands now, never the note just typed (ADR-0218).
  answer(io, session, answered, () => formatDecisionStands(answered, { page }));
  return EXIT.ok;
};

/** Whether a refusal says the decision is not in the project the command works in, or the project is not the person's. */
const notInProject = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.code === "decision.not_found" || error.code === "project.not_found");

/**
 * One decision as the command reaches it (ADR-0068): in the project the command works in, as
 * before; else wherever it is, addressed to the person, raised by them, or a plugin's addressed
 * to someone they manage, through the console's own route for one decision. A plugin's decision
 * waits in the plugin's board project, which a checkout bound to another project does not name,
 * and which the person may not be in at all.
 */
async function reachDecision(
  session: Session,
  id: string,
): Promise<{
  readonly decision: RestDecision;
  readonly waiter: Waiter;
  /** Whether it was reached at its own address, outside the project the command works in. */
  readonly atItsAddress: boolean;
}> {
  if (session.projectNamed() !== undefined) {
    const project = await session.project();
    try {
      return { decision: await project.decision(id), waiter: project, atItsAddress: false };
    } catch (error) {
      if (!notInProject(error)) {
        throw error;
      }
    }
  }
  const anywhere = session.client;
  try {
    const reached = await anywhere.decision(id);
    return {
      decision: reached.decision,
      waiter: {
        awaitDecision: async (decisionId, seconds) =>
          (await anywhere.awaitDecision(decisionId, seconds)).decision,
      },
      atItsAddress: true,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ApiError(404, "decision.not_found", "The decision was not found.");
    }
    throw error;
  }
}

/**
 * The project a write on a decision goes to: the one the command works in; where none is named,
 * the decision's own, as the console says it of the decision wherever it is (ADR-0068). A desk
 * names no project, and the wake that brings an answer names the decision alone: what followed
 * is written from there as the decision was read from there. With a project named nothing is
 * looked up, and the console answers for that project as before.
 */
async function projectOfDecision(session: Session, id: string): Promise<ProjectClient> {
  if (session.projectNamed() !== undefined) {
    return session.project();
  }
  try {
    return session.client.project((await session.client.decision(id)).project.key);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ApiError(404, "decision.not_found", "The decision was not found.");
    }
    throw error;
  }
}

/** Writes an answer on a decision as the command reaches it (ADR-0068): in the project, else wherever it is. */
async function answerReached(
  session: Session,
  id: string,
  input: RestAnswerInput,
): Promise<{ readonly decision: RestDecision; readonly atItsAddress: boolean }> {
  if (session.projectNamed() !== undefined) {
    try {
      return {
        decision: await (await session.project()).answerDecision(id, input),
        atItsAddress: false,
      };
    } catch (error) {
      if (!notInProject(error)) {
        throw error;
      }
    }
  }
  try {
    return { decision: await session.client.answerDecision(id, input), atItsAddress: true };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ApiError(404, "decision.not_found", "The decision was not found.");
    }
    throw error;
  }
}

const decision: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    wait: { type: "string" },
    outcome: { type: "string" },
    file: { type: "string" },
    to: { type: "string", multiple: true },
  });
  const id = theOne(
    positionals,
    `Say which decision: ${lineToRun("console decision <id> [--wait <seconds>] [--outcome <markdown>|--file <path>] [--to <member|me>]...")}`,
  );
  const seconds = secondsOf(text(values, "wait"), 0);
  const tos = texts(values, "to");
  if (tos.includes("none")) {
    throw misuse("Say whom the decision is for: --to <member|me>, given again for several.");
  }
  if (tos.length > MAX_DECIDERS) {
    throw misuse(`Name up to ${MAX_DECIDERS} people with --to.`);
  }
  const outcome = await bodyOf(io, values, text(values, "outcome"));
  if (tos.length > 0 && outcome !== undefined) {
    throw misuse("Say one thing at a time: whom the decision is for (--to), or what followed it.");
  }
  const session = await open(io, values);
  if (tos.length > 0) {
    // Whom a decision that waits is for, said anew (ADR-0096): the people named take the place
    // of those it was for, each once in the order named.
    const project = await projectOfDecision(session, id);
    const deciderIds: string[] = [];
    for (const to of tos) {
      const named = await personIdOf(session, to);
      if (typeof named === "string" && !deciderIds.includes(named)) {
        deciderIds.push(named);
      }
    }
    const addressed = await project.addressDecision(id, deciderIds);
    const page = await decisionPage(session, addressed.id);
    answer(io, session, addressed, () => formatDecisionStands(addressed, { page }));
    return EXIT.ok;
  }
  if (outcome !== undefined) {
    // What followed the decision: the record grows, and is printed as it stands.
    const project = await projectOfDecision(session, id);
    const grown = await project.updateDecision(id, { outcome });
    const page = await decisionPage(session, grown.id);
    answer(io, session, grown, () => formatDecisionStands(grown, { page }));
    return EXIT.ok;
  }
  const { decision: found, waiter, atItsAddress } = await reachDecision(session, id);
  if (seconds === 0) {
    const page = await decisionPage(session, found.id, atItsAddress);
    answer(io, session, found, () => formatDecision(found, { atItsAddress, page }));
    return EXIT.ok;
  }
  // An agent account is attended by nobody, and the answer to a decision it raised wakes it
  // (ADR-0085): a wait of its own that runs out ends in the account's words, as ask's does, and
  // not in how an attended agent waits on. Whether the command is the account is what the
  // login kept says (`login --self`), since the decision alone does not: a person's agent may
  // wait for a decision an account raised, and is told how to keep waiting.
  const wakes =
    signedInAsItself(session) && found.raisedBy.login === session.account
      ? `Decision ${found.id} still waits for a person. The answer wakes you: go on with other work meanwhile${found.run === null ? "." : `, and with ${found.taskNumber === null ? "its run" : `#${found.taskNumber}`} when it comes. The run stays open while the decision waits.`}`
      : undefined;
  return settle(io, session, waiter, found, seconds, false, wakes);
};

const docs: Command = async (args, io) => {
  const parsed = parse(args, {
    search: { type: "string" },
    archived: { type: "boolean" },
  });
  const { values, positionals } = parsed;
  // A search is of every page of the project, and every bare word is of it (ADR-0179): a
  // folder beside the words narrowed nothing, and its word was dropped without a line.
  const search = searchTyped(parsed);
  if (search === undefined && positionals.length > 1) {
    throw misuse(
      `Say one folder, or the words of a search after --search: ${lineToRun("console docs [<folder>] [--archived]")}, or ${lineToRun('console docs --search "<words>"')}`,
    );
  }
  if (search === "") {
    throw misuse(`Say what to search for: ${lineToRun('console docs --search "<words>"')}`);
  }
  const session = await open(io, values);
  const project = await session.project();
  // A folder is taken as the listing prints it, `guides/`, and as it is named, `guides`.
  const folder =
    search === undefined && positionals[0] !== undefined ? folderTyped(positionals[0]) : undefined;
  const found = await project.documents({
    ...(folder === undefined || folder === "" ? {} : { folder }),
    ...(search === undefined ? {} : { q: search }),
    ...(on(values, "archived") ? { archived: true } : {}),
  });
  const none = found.folders.length === 0 && found.items.length === 0;
  // A page's path typed as a folder's: "no pages" would have it written a second time.
  const page =
    none && folder !== undefined && folder !== "" && !session.json
      ? await project.document(folder).catch((error: unknown) => {
          if (error instanceof ApiError && error.code === "document.not_found") {
            return undefined;
          }
          throw error;
        })
      : undefined;
  // A search that finds nothing says what it looked for, as one of the tasks does: a word
  // typed as a folder is a word of the search, and every word must be on a page.
  answer(io, session, found, () =>
    search !== undefined && none
      ? /\s/.test(search.trim())
        ? `No pages: none holds every word of "${search.trim()}". A search is of every page of the project, whatever its folder, and fewer words find more.`
        : `No pages: none holds "${search.trim()}".`
      : page !== undefined
        ? `${page.path} is a page and no folder: ${lineToRun(`console doc ${page.path}`)}`
        : none && folder !== undefined && folder !== ""
          ? `Nothing is at ${folder}, ${on(values, "archived") ? "no folder and no page" : `unless it was put away: ${lineToRun(`console docs ${folder} --archived`)}`}. ${lineToRun("console docs")} lists what there is.`
          : formatDocuments(found),
  );
  return EXIT.ok;
};

/** A path as it was typed, as the console keeps one: no slash before or behind it, and no `.md`, which none can hold. */
const folderTyped = (word: string): string => word.replace(/^\/+|\/+$/g, "").replace(/\.md$/, "");
/** The same of one page: a word that would leave nothing, the root of the folders, stays as it was typed and is refused. */
const pageTyped = (word: string): string => folderTyped(word) || word;

/** The project a page is written in: the page of its rules is everybody's, as `rules write` is. */
const projectOfPage = (session: Session, path: string): Promise<ProjectClient> =>
  path === RULES_PATH ? session.projectSaid() : session.project();

/**
 * A page read by its path; where there is none, and the path is a folder's, that is what is said,
 * with the line that lists it.
 */
async function pageAt(project: ProjectClient, path: string): Promise<RestDocument> {
  try {
    return await project.document(path);
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "document.not_found")) {
      throw error;
    }
    const inside = await project.documents({ folder: path }).catch(() => undefined);
    if (inside === undefined || inside.folders.length + inside.items.length === 0) {
      throw error;
    }
    throw failed(
      `document.not_found: ${path} is a folder and no page: ${lineToRun(`console docs ${path}`)}`,
    );
  }
}

/** What a read of one page takes beside its path. */
const DOC_READ_FLAGS: OptionSpec = {
  version: { type: "string" },
  versions: { type: "boolean" },
};

/** Whether the words are a read of one page: one path, and no flag but a read's own. */
function readsOnePage(args: readonly string[]): boolean {
  try {
    return parse(args, DOC_READ_FLAGS).positionals.length === 1;
  } catch {
    return false;
  }
}

const doc: Command = async (args, io) => {
  // A page may be called by a form's word, `write`, and is read as any page is (ADR-0167):
  // the word is the form wherever more follows it than a read of one page takes, a path or a
  // flag of the form's own, before the path as after it.
  const form = held(DOC_FORMS, args[0]);
  if (form !== undefined && !readsOnePage(args)) {
    return form(args.slice(1), io);
  }
  const { values, positionals } = parse(args, DOC_READ_FLAGS);
  const path = pageTyped(
    theOne(
      positionals,
      `Say which page: ${lineToRun("console doc <path> [--version <n>|--versions]")}`,
    ),
  );
  const session = await open(io, values);
  const project = await session.project();
  if (on(values, "versions")) {
    const found = await project.documentVersions(path);
    answer(io, session, found, () => found.items.map(formatVersionLine).join("\n"));
    return EXIT.ok;
  }
  const wanted = text(values, "version");
  if (wanted !== undefined) {
    const number = Number(wanted);
    if (!Number.isInteger(number) || number < 1) {
      throw misuse(`Not a version number: ${wanted}`);
    }
    const found = await project.documentVersion(path, number);
    answer(io, session, found, () => formatVersion(path, found));
    return EXIT.ok;
  }
  const found = await pageAt(project, path);
  answer(io, session, found, () =>
    formatDocument(found, (fileId) => project.documentFileUrl(path, fileId)),
  );
  return EXIT.ok;
};

const write: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    title: { type: "string" },
    body: { type: "string" },
    file: { type: "string" },
    base: { type: "string" },
  });
  const path = pageTyped(
    theOne(
      positionals,
      `Say which page: ${lineToRun('console doc write <path> --title "<title>" --body <markdown>|--file <path>')}`,
    ),
  );
  const body = await bodyOf(io, values, text(values, "body"));
  if (body === undefined) {
    throw misuse(
      "Say what the page is to say: --body <markdown>, --file <path>, or --body - to read standard input.",
    );
  }
  const baseVersion = versionOf(text(values, "base"));
  const session = await open(io, values);
  const project = await projectOfPage(session, path);
  let title = text(values, "title");
  if (title === undefined) {
    // Without a title, the page keeps the one it has; a new page needs one.
    try {
      title = (await project.document(path)).title;
    } catch (error) {
      if (error instanceof ApiError && error.code === "document.not_found") {
        throw misuse(`No page at ${path} yet. Say its title: --title "<title>"`);
      }
      throw error;
    }
  }
  const written = await project.writeDocument(path, {
    title,
    body,
    ...(baseVersion === undefined ? {} : { baseVersion }),
  });
  // The page's address, as a task's and a decision's: what an agent tells a person and hands in.
  const key = await session.projectKey();
  const page = key === undefined ? undefined : `${session.url}${docHref(key, written.path)}`;
  answer(
    io,
    session,
    written,
    () =>
      `Wrote ${written.path} (${written.title}), version ${written.version}${written.links.length === 0 ? "" : `; refers to ${written.links.map((link) => link.path).join(", ")}`}${page === undefined ? "" : `\n${pageLine(page)}`}`,
  );
  return EXIT.ok;
};

const attach: Command = async (args, io) => {
  const { values, positionals } = parse(args, { label: { type: "string" } });
  const [path, file] = positionals;
  if (path === undefined || file === undefined || positionals.length > 2) {
    throw misuse(
      `Say the page and the file: ${lineToRun("console doc attach <path> <file> [--label <words>]")}`,
    );
  }
  const label = text(values, "label");
  const session = await open(io, values);
  const project = await projectOfPage(session, pageTyped(path));
  let bytes: Uint8Array;
  try {
    bytes = await io.readBytes(file);
  } catch {
    throw failed(`No file could be read at ${file}.`);
  }
  const name = basename(file);
  const contentType = CONTENT_TYPES[extname(name).toLowerCase()];
  const written = await project.attachFile(pageTyped(path), {
    name,
    bytes,
    ...(contentType === undefined ? {} : { contentType }),
    ...(label === undefined ? {} : { label }),
  });
  answer(
    io,
    session,
    written,
    () =>
      `Attached ${name} (${bytes.byteLength} bytes) to ${written.path}: ${written.files.length} file${written.files.length === 1 ? "" : "s"} on the page.`,
  );
  return EXIT.ok;
};

const archive: Command = async (args, io) => {
  const { values, positionals } = parse(args, {});
  const path = pageTyped(
    theOne(positionals, `Say which page: ${lineToRun("console doc archive <path>")}`),
  );
  const session = await open(io, values);
  const project = await projectOfPage(session, path);
  const put = await project.archiveDocument(path);
  answer(
    io,
    session,
    put,
    () =>
      `Archived ${put.path} (${put.title}): out of the folders and the search, still readable here.`,
  );
  return EXIT.ok;
};

const restore: Command = async (args, io) => {
  const { values, positionals } = parse(args, {});
  const path = pageTyped(
    theOne(positionals, `Say which page: ${lineToRun("console doc restore <path>")}`),
  );
  const session = await open(io, values);
  const project = await projectOfPage(session, path);
  const back = await project.restoreDocument(path);
  answer(io, session, back, () => `Restored ${back.path} (${back.title}).`);
  return EXIT.ok;
};

/** The forms of `console doc` that change a page, by the word that picks each. */
const DOC_FORMS: Readonly<Record<string, Command>> = { write, attach, archive, restore };

const goals: Command = async (args, io) => {
  const parsed = parse(args, {
    category: { type: "string" },
    state: { type: "string" },
    search: { type: "string" },
    ...PAGE_OPTIONS,
  });
  const { values } = parsed;
  const state = goalStateOf(text(values, "state"));
  const category = text(values, "category");
  // Every bare word is of the search where --search was typed, and no word goes without it.
  const search = listingSearch(parsed, "goals");
  const page = pageOf(values);
  const session = await open(io, values);
  const project = await session.project();
  const found = await project.goals({
    ...(state === undefined ? {} : { state }),
    ...(category === undefined ? {} : { category }),
    ...(search === undefined ? {} : { q: search }),
    ...page,
  });
  answer(io, session, found, () =>
    found.items.length === 0
      ? state === undefined && category === undefined && search === undefined
        ? `No goals. An owner sets one: ${lineToRun("console goal new <title> --due <day>")}`
        : "No goal matches."
      : found.items.map(formatGoalLine).join("\n") +
        formatMore(found.more, page.limit, page.offset),
  );
  return EXIT.ok;
};

const GOAL_FIELDS: OptionSpec = {
  state: { type: "string" },
  category: { type: "string" },
  starts: { type: "string" },
  due: { type: "string" },
  body: { type: "string" },
  file: { type: "string" },
};

/** A category's key as a flag names one, or `null` for `none` where the field may be cleared. */
function categoryOf(value: string | undefined, clearable = false): string | null | undefined {
  return clearable && value === "none" ? null : value;
}

const newGoal: Command = async (args, io) => {
  const { values, positionals } = parse(args, GOAL_FIELDS);
  const title = theOne(
    positionals,
    `Say the title: ${lineToRun('console goal new "<title>" [--due <day>]')}`,
  );
  const state = goalStateOf(text(values, "state"));
  const category = categoryOf(text(values, "category"));
  const body = await bodyOf(io, values, text(values, "body"));
  const session = await open(io, values);
  // Counted from the workspace's today, which the login knows.
  const startsOn = dayOf(io, text(values, "starts"));
  const dueOn = dayOf(io, text(values, "due"));
  const project = await session.projectSaid();
  const made = await project.createGoal({
    title,
    ...(body === undefined ? {} : { body }),
    ...(state === undefined ? {} : { state }),
    ...(category === undefined ? {} : { category }),
    ...(startsOn === undefined ? {} : { startsOn }),
    ...(dueOn === undefined ? {} : { dueOn }),
  });
  answer(io, session, made, () => `Goal set: ${made.title}\ngoal id: ${made.id}`);
  return EXIT.ok;
};

const EDITED_GOAL: OptionSpec = { ...GOAL_FIELDS, title: { type: "string" } };

const editGoal: Command = async (args, io) => {
  const { values, positionals } = parse(args, EDITED_GOAL);
  const id = theOne(
    positionals,
    `Say which goal: ${lineToRun("console goal edit <id> --state <state> ...")}`,
  );
  if (saysNothing(values, EDITED_GOAL)) {
    throw misuse(
      "Say what to change: --title, --body, --state, --category, --starts or --due; none clears a category or a day.",
    );
  }
  const title = text(values, "title");
  const state = goalStateOf(text(values, "state"));
  const category = categoryOf(text(values, "category"), true);
  const session = await open(io, values);
  const startsOn = dayOf(io, text(values, "starts"), true);
  const dueOn = dayOf(io, text(values, "due"), true);
  const body = await bodyOf(io, values, text(values, "body"));
  const patch = {
    ...(title === undefined ? {} : { title }),
    ...(body === undefined ? {} : { body }),
    ...(state === undefined ? {} : { state }),
    ...(category === undefined ? {} : { category }),
    ...(startsOn === undefined ? {} : { startsOn }),
    ...(dueOn === undefined ? {} : { dueOn }),
  };
  const project = await session.projectSaid();
  const changed = await project.updateGoal(id, patch);
  // The fields sent, and the goal's head as it stands now: never its body (ADR-0218).
  answer(io, session, changed, () => formatGoalChanged(changed, Object.keys(patch).map(fieldWord)));
  return EXIT.ok;
};

const goal: Command = async (args, io) => {
  if (args[0] === "new") {
    return newGoal(args.slice(1), io);
  }
  if (args[0] === "edit") {
    return editGoal(args.slice(1), io);
  }
  const { values, positionals } = parse(args, {});
  const id = theOne(positionals, `Say which goal: ${lineToRun("console goal <id>")}`);
  const session = await open(io, values);
  const project = await session.project();
  const found = await project.goal(id);
  const towards = session.json
    ? await project.tasks({ goal: found.id })
    : await project.taskBriefs({ goal: found.id });
  answer(io, session, own("console goal", { goal: found, tasks: towards.items }), () =>
    formatGoal(found, towards.items),
  );
  return EXIT.ok;
};

const decisions: Command = async (args, io) => {
  const { values } = parse(
    args,
    {
      open: { type: "boolean" },
      mine: { type: "boolean" },
      raised: { type: "boolean" },
      task: { type: "string" },
      ...PAGE_OPTIONS,
    },
    false,
  );
  const page = pageOf(values);
  const ref = taskNamed(values);
  if (ref !== undefined && (on(values, "mine") || on(values, "raised"))) {
    throw misuse(
      `--mine and --raised are of every project, and --task is of one: ${lineToRun(`console decisions --task ${ref}`)}`,
    );
  }
  const session = await open(io, values);
  const open_ = on(values, "open") ? { open: true } : {};
  if (on(values, "mine") || on(values, "raised")) {
    // One's own across the projects (ADR-0042), addressed to the person or raised by them for
    // someone else: the waiting first, each with its project's key.
    const raised = on(values, "raised");
    const found = await session.client.myDecisions({ ...open_, raised, ...page });
    answer(io, session, found, () =>
      found.items.length === 0
        ? raised
          ? "No decisions you asked of others."
          : "No decisions of yours."
        : found.items
            .map(({ project, decision }) => `${project.key}  ${formatDecisionLine(decision)}`)
            .join("\n") + formatMore(found.more, page.limit, page.offset),
    );
    return EXIT.ok;
  }
  const project = await session.project();
  const about = ref === undefined ? {} : { task: (await project.task(ref)).id };
  const found = await project.decisions({ ...about, ...open_, ...page });
  answer(io, session, found, () =>
    found.items.length === 0
      ? "No decisions."
      : found.items.map(formatDecisionLine).join("\n") +
        formatMore(found.more, page.limit, page.offset),
  );
  return EXIT.ok;
};

/**
 * How the line of a run's end goes on, of the verdict its task waits for (ADR-0215): nothing
 * but the full stop where the task is not up for review.
 */
function verdictWaited(task: RestTask, run: RestRun): string {
  if (task.state !== "in_review") {
    return ".";
  }
  const judge = task.reviewer ?? task.owner;
  if (judge.id !== run.person.id) {
    return `, and waits for ${calledOf(judge)}'s verdict.`;
  }
  // Whether a member passes work they did is a team's own, said in its rules (ADR-0227):
  // the console asks nobody, and says where the answer is and what is done without one.
  const name = lineToRun(`console task edit ${task.number} --reviewer <member>`);
  return `. Nobody is asked for its verdict, since you judge it and did the work. Whether you pass it is your project's rules' to say; where they say nothing, name a reviewer, one they name or else your manager: ${name}`;
}

/**
 * Says how a run ended, and where that left its task (ADR-0114). The console places the task,
 * and where is not the command's to know: a finished run leaves it at work where another run is
 * open on it, and a run that failed or was given up does that too, or where a person moved it
 * meanwhile. So the task is read once the run is over, and its state said as it stands. On
 * `--json` the answer is the run as the console gave it, and nothing more is asked.
 *
 * Where the task is up for review, the same line says whose verdict it waits for (ADR-0215),
 * the reviewer where one is named and else its owner, or that nobody is asked for one because
 * the member whose run this was is its judge, with the line that names another: said here once,
 * where the run ends, so that no session has to be told beforehand whom a review goes to.
 */
async function sayEnded(
  io: CliIo,
  session: Session,
  project: ProjectClient,
  run: RestRun,
  status: "finished" | "failed" | "abandoned",
): Promise<void> {
  let words = "";
  if (!session.json) {
    try {
      const task = await project.task(run.taskId);
      words = `Run on #${task.number} ${status}; the task is ${task.state} now${verdictWaited(task, run)}`;
    } catch (error) {
      // Said before the console's own words for what failed, which follow as on any command:
      // the run is over whatever became of the reading, and is not to be ended again.
      io.stderr(
        `Run on #${run.taskNumber} ${status}, and where that left the task was not read. The run is over: do not end it again. ${lineToRun(`console task ${run.taskNumber}`)} shows the task. What the reading ended on:\n`,
      );
      throw error;
    }
  }
  answer(io, session, run, () => words);
}

const ending =
  (status: "finished" | "failed"): Command =>
  async (args, io) => {
    const { values } = parse(
      args,
      { summary: { type: "string" }, file: { type: "string" }, ...RUN_OPTIONS },
      false,
    );
    const summary = await bodyOf(io, values, text(values, "summary"));
    const session = await open(io, values);
    const project = await session.project();
    const runId = await currentRun(session, project, values);
    const run = await project.endRun(runId, {
      status,
      ...(summary === undefined ? {} : { summary }),
    });
    await sayEnded(io, session, project, run, status);
    return EXIT.ok;
  };

const abandon: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    summary: { type: "string" },
    file: { type: "string" },
    ...RUN_OPTIONS,
  });
  const flagged = text(values, "task") ?? text(values, "run");
  if (positionals.length > 1 || (positionals.length === 1 && flagged !== undefined)) {
    throw misuse(`Say which run: ${lineToRun("console abandon --task <number|id>")}, or its id`);
  }
  const summary = await bodyOf(io, values, text(values, "summary"));
  const session = await open(io, values);
  const project = await session.project();
  const runId = positionals[0] ?? (await currentRun(session, project, values));
  const run = await project.endRun(runId, {
    status: "abandoned",
    ...(summary === undefined ? {} : { summary }),
  });
  await sayEnded(io, session, project, run, "abandoned");
  return EXIT.ok;
};

const runs: Command = async (args, io) => {
  const { values } = parse(
    args,
    {
      task: { type: "string" },
      open: { type: "boolean" },
      mine: { type: "boolean" },
      ...PAGE_OPTIONS,
    },
    false,
  );
  const page = pageOf(values);
  const session = await open(io, values);
  const project = await session.project();
  const ref = taskNamed(values);
  const taskId = ref === undefined ? undefined : (await project.task(ref)).id;
  // The person's own, as `tasks --mine` has them: whichever of their agents began a run, which
  // its line names. The API's `mine` is one token's, and a new sign-in would lose the rest.
  const person = on(values, "mine") ? await personIdOf(session, "me") : undefined;
  const filter = {
    ...(taskId === undefined ? {} : { task: taskId }),
    ...(on(values, "open") ? { open: true } : {}),
    ...(typeof person === "string" ? { person } : {}),
    ...page,
  };
  // A line a run, its reports counted: the brief form, unless --json asks for the console's own.
  const found = session.json ? await project.runs(filter) : await project.runBriefs(filter);
  answer(io, session, found, () =>
    found.items.length === 0
      ? "No runs."
      : found.items.map(formatRunLine).join("\n") + formatMore(found.more, page.limit, page.offset),
  );
  return EXIT.ok;
};

const runUsage = (): string =>
  `Say which run: ${lineToRun("console run <id>")}, or ${lineToRun("console run --task <number|id>")} for the latest run on a task`;

const run: Command = async (args, io) => {
  const { values, positionals } = parse(args, { task: { type: "string" } });
  const ofTask = taskNamed(values);
  if (positionals.length > 1 || (positionals.length === 0) === (ofTask === undefined)) {
    throw misuse(runUsage());
  }
  const session = await open(io, values);
  const project = await session.project();
  let found: RestRun;
  if (ofTask === undefined) {
    found = await project.run(positionals[0] ?? "");
  } else {
    // The latest run on a task, in place of an id (ADR-0218): what a reader of the task asks
    // next, without a listing between. The runs are listed newest first, and the first is
    // whole, its reports with it.
    const task = await project.task(ofTask);
    const latest = (await project.runs({ task: task.id, limit: 1 })).items[0];
    if (latest === undefined) {
      throw failed(`No run ever began on #${task.number} ${task.title}: there is none to read.`);
    }
    found = latest;
  }
  answer(io, session, found, () => formatRun(found, (artifactId) => project.fileUrl(artifactId)));
  return EXIT.ok;
};

/** A port for `serve`: the default, or what was said; 0 for one the system picks. */
function portOf(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_SERVE_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw misuse(`Not a port: ${value}`);
  }
  return port;
}

/**
 * A console of the person's own, served from this machine (ADR-0014): the build's pages here,
 * and everything under /api/ carried to the console with the token, which the pages never see;
 * and, with --records, what a desk keeps under /records/ (ADR-0117), for the desk's pages.
 */
const serve: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    port: { type: "string" },
    records: { type: "string" },
  });
  if (positionals.length > 1) {
    throw misuse(
      `Say at most one directory: ${lineToRun("console serve [<dir>] [--port <n>] [--records <dir>]")}`,
    );
  }
  const [dir] = positionals;
  const port = portOf(text(values, "port"));
  const listen = io.listen;
  if (listen === undefined) {
    throw failed("Serving is not possible here.");
  }
  const session = await open(io, values);
  const me = await session.client.me();
  const person = me.person;
  if (person === null) {
    throw failed(`The console does not know this token. Sign in again: ${signInAgain()}`);
  }
  let web: WebRoot | undefined;
  if (dir !== undefined) {
    try {
      web = await loadWebRoot(dir);
    } catch (error) {
      if (error instanceof WebRootError) {
        throw failed(
          `Not a build to serve: ${error.message}. Build your console first, and name the directory that holds its index.html: ${lineToRun("console serve <dir>")}`,
        );
      }
      throw error;
    }
  }
  const kept = text(values, "records");
  let records: RecordsRoot | undefined;
  if (kept !== undefined) {
    try {
      records = await loadRecordsRoot(kept);
    } catch (error) {
      if (error instanceof RecordsRootError) {
        throw failed(
          `No records to serve: ${error.message}. Name the records/ of a desk: ${lineToRun("console serve <dir> --records <desk>/records")}`,
        );
      }
      throw error;
    }
  }
  // Whether the records are there is asked before anything listens: the line says what the
  // command found when it began. Asked after, a directory made in the moment between, by a
  // session that began keeping something as the pages came up, read as there all along.
  const recordsThere = records === undefined ? false : await records.there();
  const listening = await listen(
    (bound) =>
      createServeHandler({
        upstream: session.url,
        token: session.token,
        fetch: io.fetch,
        port: bound,
        web,
        records,
      }),
    port,
  );
  // A desk has its records/ once it keeps something (ADR-0122): until then the line says that
  // nothing is kept there, and that what comes to be is served with no restart.
  const served =
    kept === undefined || records === undefined
      ? ""
      : recordsThere
        ? ` The records in ${kept} are at ${listening.url}records/, read as they are when they are asked for.`
        : ` Nothing is kept in ${kept} yet: what comes to be kept there is at ${listening.url}records/ from then on, with no restart.`;
  io.stdout(
    web === undefined
      ? `Serving the API of ${me.workspace.name} (${session.url}) at ${listening.url}api/ as ${person.login}, for a development server to send its /api/ requests to.${served} Stop with Ctrl+C.\n`
      : `Serving ${dir} at ${listening.url} as ${person.login}: the pages are there, and everything under /api/ goes to ${me.workspace.name} (${session.url}) with your token, which the pages never see.${served} Stop with Ctrl+C.\n`,
  );
  await listening.closed;
  return EXIT.ok;
};

/**
 * A line a runner says of its machine, within what the console takes one in: a heartbeat is
 * refused whole for one character in the name of an OS account that hides.
 */
export const machineLine = (text: string): string => {
  const line = firstOf(
    withoutForbiddenCodePoints(text.replaceAll(/\s+/g, " "), "line").trim(),
    MAX_RUNNER_LINE_LENGTH,
  );
  return line.length === 0 ? "unknown" : line;
};

/**
 * Keeps a runner going across its `runner.json` (ADR-0144) and its account's settings (ADR-0385):
 * a runner that ended for either is followed by another in this process, begun with what the look
 * of the one before found (`next`). Neither is read again between the two, so that a file that
 * stopped reading in the turn that was under way leaves the account no moment without a runner:
 * the next one looks for itself, and says what is wrong to the agent, whose session it is the
 * only way to. Answers how the last runner ended, once one
 * ended for anything else or whoever runs the command asked it to stop.
 */
export async function keepRunning<Config>(input: {
  readonly first: Config;
  /**
   * What the runner that ended found to be changed to, as it read it, once what another runner
   * of the account left was asked for (ADR-0392); or, of an account that ran at the console from
   * then on (ADR-0380), what it is begun with once it runs here again. `stopped` where the
   * command was asked to stop while it waited for that.
   */
  readonly next: () => Config | Promise<Config | "stopped">;
  readonly start: (config: Config) => Pick<Runner, "run" | "stop">;
  /** Resolves when whoever runs the command asks it to stop. */
  readonly stopped: Promise<void>;
}): Promise<RunnerEnd> {
  let running = input.start(input.first);
  let asked = false;
  void input.stopped.then(() => {
    asked = true;
    running.stop();
  });
  for (;;) {
    const how = await running.run();
    if (how !== "changed" || asked) {
      return how;
    }
    const next = await input.next();
    if (next === "stopped") {
      return "stopped";
    }
    running = input.start(next);
    // Asked to stop while it waited: the runner just begun ends at once.
    if (asked) {
      running.stop();
    }
  }
}

/** How long a running runner lets a change of product stand that this machine could not begin, before the product is asked again. */
const PRODUCT_LOOK_AGAIN_MS = 5 * 60_000;

/** The settings a runner was begun with, by where they are from (ADR-0385). */
type SettingsBegunWith =
  | {
      readonly from: "console" | "kept";
      readonly settings: AgentSettings;
      readonly revision: number;
    }
  | { readonly from: "file" };

/** What installs a version of the package for a runner (ADR-0220). */
type Installer = NonNullable<RunnerOptions["install"]>;

/** An install of a version, from when it was asked for until it ended. */
interface UnderWay {
  readonly version: string;
  readonly ended: ReturnType<Installer>;
}

/**
 * The installs of a newer command by the runners of one command (ADR-0220), one at a time: a
 * runner that ended for its `runner.json` is followed by another in the same process, which finds
 * the console newer too, and two package managers at one folder at once spoil it for each other.
 * The version that is under way is not begun again, and another waits for its end. `underWay` is
 * the one asked for last that has not ended.
 */
export function oneInstall(install: Installer): {
  readonly install: Installer;
  underWay(): UnderWay | undefined;
} {
  let last: UnderWay | undefined;
  return {
    install: (version) => {
      if (last?.version === version) {
        return last.ended;
      }
      const before = last?.ended.catch(() => undefined) ?? Promise.resolve();
      const mine: UnderWay = {
        version,
        ended: before
          .then(() => install(version))
          .finally(() => {
            if (last === mine) {
              last = undefined;
            }
          }),
      };
      last = mine;
      return mine.ended;
    },
    underWay: () => last,
  };
}

/** What the console refused of a secret, as the relay says it to the agent: never a value. */
function relayWords(error: unknown, name: string): RelayRefusal {
  if (error instanceof ApiError) {
    return new RelayRefusal(
      error.code === "secret.not_found"
        ? RELAY_WORDS.noSecret(name)
        : `The console refused it (${error.code}: ${error.message}): nothing was done.`,
    );
  }
  if (error instanceof CliExit) {
    return new RelayRefusal(`${error.message} Nothing was done.`);
  }
  return new RelayRefusal("The console could not be asked: nothing was done.");
}

// The relay before an agent account's browser (ADR-0207): what the account's product starts in
// the place of the program that drives the browser. It starts that program, passes the protocol
// on between the two, and adds the tools that carry a secret between the account's store and a
// page, on the command signed in as the account itself. Standard output is the protocol's: not
// a word of the command's own is printed there.
async function runnerBrowser(args: readonly string[], io: CliIo): Promise<number> {
  const { values, positionals } = parse(args, { window: { type: "boolean" } });
  if (positionals.length > 0) {
    throw misuse(
      `console runner browser takes no word, and --window alone: the agent's product starts it, in the agent's desk.`,
    );
  }
  const host = io.runner;
  const stdin = io.lines?.();
  if (host === undefined || stdin === undefined) {
    throw failed("The browser's relay cannot be started here.");
  }
  const started = headlessToolCommand(
    host.platform,
    on(values, "window") ? WINDOW_WORDS : HEADLESS_WORDS,
  );
  // On a Mac the browser keeps what the system has an app keep in a home of its own, made ready
  // before it starts (ADR-0283), its downloads going to the desk's folder of them, which the
  // agent is told of in the server's instructions (ADR-0288). What could not be made, or not
  // in time, is said, and the browser is started all the same, with that home: what it writes
  // there is then Chrome's own to make.
  const own = browserHomeOf(host.platform, host.home);
  let instructions: string | undefined;
  if (own !== undefined && host.home !== undefined && host.homeFiles !== undefined) {
    const ready = await readyBrowserHome(host.home, host.cwd, host.homeFiles);
    for (const line of ready.said) {
      io.stderr(`${line}\n`);
    }
    instructions = ready.downloads === undefined ? undefined : downloadsTold(ready.downloads);
  }
  const child = host.spawn(started.command, started.args, {
    cwd: host.cwd,
    env: toolEnvironment(host.platform, host.home),
  });
  // The store is asked when a tool needs it, so that a browser is there with no sign-in too.
  let opened: Promise<Session> | undefined;
  const session = async (): Promise<Session> => {
    opened ??= open(io, values);
    try {
      return await opened;
    } catch (error) {
      opened = undefined;
      throw error;
    }
  };
  const asking = async <T>(
    name: string,
    ask: (client: ConsoleClient) => Promise<T>,
  ): Promise<T> => {
    try {
      return await ask((await session()).client);
    } catch (error) {
      throw relayWords(error, name);
    }
  };
  const store: RelayStore = {
    read: (name) =>
      asking(name, async (console) => {
        const found = await console.secret(name);
        return { value: found.value, host: found.host };
      }),
    look: (name) =>
      asking(name, async (console) => {
        const kept = (await console.secrets()).items.find((item) => item.name === name);
        return kept === undefined ? undefined : { host: kept.host };
      }),
    approved: (name) =>
      asking(name, async (console) =>
        (await console.secretApprovals()).items.filter((item) => item.name === name),
      ),
    asks: (name, { host: box, within }) =>
      asking(name, async (console) => {
        const handle = (await console.me()).person?.handle;
        if (typeof handle !== "string") {
          throw failed("This browser's account is no agent account.");
        }
        return {
          link: `${(await session()).url}${agentApprovalHref(handle, { name, host: box, within })}`,
          command: lineForAnother(approvalLine("--approve", handle, name, { host: box, within })),
        };
      }),
    keep: (name, value, expiresOn) =>
      asking(name, async (console) => {
        await console.setSecret(name, { value, ...(expiresOn === undefined ? {} : { expiresOn }) });
      }),
    bind: (name, at) =>
      asking(
        name,
        async (console) => (await console.bindSecret(name, { host: at, first: true })).host,
      ),
  };
  // A word of a hundred and fifty bits of the machine's own chance, in letters and digits.
  const nonce = (): string =>
    Array.from({ length: 5 }, () => Math.floor(host.random() * 2 ** 31).toString(36)).join("");
  const never = child.exited.then((how) => how.error);
  const code = await relayBrowser({
    input: stdin.lines,
    output: (line) => io.stdout(`${line}\n`),
    child,
    store,
    now: io.now,
    sleep: io.sleep,
    nonce,
    random: host.random,
    framing: host.framing,
    instructions,
    // The folder the product started the relay in, the desk: what the relay answers the program
    // with where the product names no working folders of its own (ADR-0296).
    desk: pathToFileURL(host.cwd, { windows: host.platform === "win32" }).href,
  });
  stdin.close();
  if (code === 0) {
    return EXIT.ok;
  }
  // The product says that its server failed, and the runner what installs the program. Nothing
  // the program wrote is said on: it is a page's as much as the program's.
  const error = await Promise.race([never, Promise.resolve(undefined)]);
  io.stderr(
    `${HEADLESS_TOOL.command} ended before the browser was let go${error === undefined ? "" : ` (${error})`}. Where it is not on the machine: ${HEADLESS_TOOL.install}. It runs on ${HEADLESS_TOOL.needs}.\n`,
  );
  return EXIT.failed;
}

// The runner of an agent account (ADR-0085, docs/specs/runner.md): started in the account's
// desk, on the command signed in as the account itself. It keeps the agent's session going,
// feeds it what the console sends and reports what it does, until it is stopped.
const runner: Command = async (args, io) => {
  if (args[0] === "browser") {
    return runnerBrowser(args.slice(1), io);
  }
  const { values, positionals } = parse(args, {});
  if (positionals.length > 0) {
    throw misuse(
      `console runner takes nothing: it is started in the agent's desk. Its one form is console runner browser, which the agent's product starts.`,
    );
  }
  const host = io.runner;
  if (host === undefined) {
    throw failed("A runner cannot be started here.");
  }
  // It goes on after every refusal, and so asks again what was one too many when the console said.
  const session = await open(patiently(io), values);
  const me = await session.client.me();
  if (me.person === null) {
    throw failed(
      `The console does not know this sign-in. Sign in again: ${lineToRun("console login --self")}`,
    );
  }
  if (me.person.kind !== "agent" || me.session?.kind !== "command") {
    throw failed(
      `A runner is an agent account's own, on the command signed in as the account itself: ${lineToRun("console login --self")}, approved in a browser signed in as the account.`,
    );
  }
  const modules = ownRunnerModules({ user: host.user });
  const settingsPath = workPath("runner-settings.json");
  /** What the runner said once of how it read the settings: a runner begun again says none of it twice. */
  const saidOfSettings = new Set<string>();
  const sayOfSettings = (line: string): void => {
    if (!saidOfSettings.has(line)) {
      saidOfSettings.add(line);
      io.stdout(`${new Date(io.now()).toISOString()} ${line}\n`);
    }
  };
  /** The settings this process last read, for a machine whose copy beside the state could not be written. */
  let settingsRead: string | undefined;
  /** Why this command cannot run with what `where` names, a driver or a wake source it does not have; nothing where it can. */
  const missingOf = (
    where: string,
    { driver, wake }: { readonly driver: string; readonly wake: readonly string[] },
  ): string | undefined => {
    if (modules.drivers.get(driver) === undefined) {
      return `${where} the driver ${driver}, which this command does not have. It has: ${modules.drivers.names().join(", ")}`;
    }
    const unknown = wake.find((name) => modules.wakeSources.get(name) === undefined);
    return unknown === undefined
      ? undefined
      : `${where} the wake source ${unknown}, which this command does not have. It has: ${modules.wakeSources.names().join(", ")}`;
  };
  /**
   * What the runner runs with as it stands (ADR-0385): of the desk's runner.json what is of this
   * machine, and the account's settings as the console keeps them, with the driver they name;
   * or what is wrong in a few words, `of` the settings where it is they that this command cannot
   * run with, and what it last read of them that it can. No file is the defaults. Where the
   * console could not be asked and none was read before, the file's own keys are the settings.
   */
  const readConfig = async (written: string | undefined) => {
    const parsed =
      written === undefined
        ? { ok: true as const, config: DEFAULT_RUNNER_CONFIG }
        : parseRunnerConfig(written);
    if (!parsed.ok) {
      return { ok: false as const, problem: parsed.problem };
    }
    const settings = await readRunnerSettings({
      client: session.client,
      file: written === undefined ? undefined : { text: written, config: parsed.config },
      kept: {
        load: async () =>
          (await host.readText(settingsPath).catch(() => undefined)) ?? settingsRead,
        save: async (text) => {
          settingsRead = text;
          await host.replacePrivate(settingsPath, text);
        },
      },
      // A product is never guessed: a driver that does not read is one this command lacks.
      problemOf: (read, notRead) =>
        notRead.includes("driver")
          ? "the account's settings name the driver in a word this command does not read"
          : missingOf("the account's settings name", runnerConfigOf(DEFAULT_RUNNER_CONFIG, read)),
    });
    for (const line of settings.said) {
      sayOfSettings(line);
    }
    if (settings.from === "nothing") {
      return {
        ok: false as const,
        of: "settings" as const,
        problem: settings.problem,
        revision: settings.revision,
        last:
          settings.last === undefined
            ? undefined
            : goodOf(written, parsed.config, { from: "kept", ...settings.last }),
      };
    }
    if (runsAtConsole(settings)) {
      return {
        ok: false as const,
        elsewhere: true as const,
        of: "settings" as const,
        problem: "the account's settings say it runs at the console",
        last: undefined,
      };
    }
    const problem =
      settings.from === "file" ? missingOf("runner.json names", parsed.config) : undefined;
    return problem === undefined
      ? goodOf(written, parsed.config, settings)
      : { ok: false as const, problem };
  };
  /** What a runner is begun with: a desk's file as it stood, what it says, and the settings beside it. */
  const goodOf = (written: string | undefined, file: RunnerConfig, settings: SettingsBegunWith) => {
    const config = settings.from === "file" ? file : runnerConfigOf(file, settings.settings);
    const words = [
      ...(file.product === undefined ? [] : ["product"]),
      ...(file.permissions === undefined ? [] : ["permissions"]),
    ];
    if (file.driver !== config.driver && words.length > 0) {
      sayOfSettings(
        `${words.join(" and ")} in runner.json ${words.length === 1 ? "is" : "are"} for the driver ${file.driver}, ${movedKeysOf(written ?? "").includes("driver") ? "which the file names" : "since the file names none"}, and the account's settings name ${config.driver}: its product is started by its ordinary command, in the permission mode of its driver. For words of this machine on that product, the file names "driver": "${config.driver}" beside them`,
      );
    }
    return { ok: true as const, config, text: written ?? "", settings };
  };
  type Good = ReturnType<typeof goodOf>;
  // What the account's sessions type goes to this console as this account, whatever the default
  // of the machine: the server's own lines say neither, and so need not the runner's.
  const handed = { defaultUrl: session.url, defaultAccount: me.person.login };
  const sessionEnv = {
    [DEFAULT_URL_VARIABLE]: handed.defaultUrl,
    [DEFAULT_ACCOUNT_VARIABLE]: handed.defaultAccount,
  };
  /** The driver a runner is begun with. The settings were held to the drivers this command has as they were read. */
  const driverFor = (config: RunnerConfig): Driver => {
    const driverOf = modules.drivers.get(config.driver);
    if (driverOf === undefined) {
      throw new Error(`no driver is called ${config.driver}`);
    }
    return driverOf({
      spawn: host.spawn,
      cwd: host.cwd,
      command: config.product?.command,
      args: config.product?.args,
      version: io.version,
      platform: host.platform,
      self: host.self,
      home: host.home,
      configHome: io.env.XDG_CONFIG_HOME,
      handed: sessionEnv,
      scratch: host.scratch,
      cloud: config.cloud,
    });
  };
  /** The change of product that was last looked at, by the settings and the file that asked for it, when, and why it was not taken. */
  let productLooked:
    | { readonly of: string; readonly at: number; readonly problem: string | undefined }
    | undefined;
  /**
   * Why a running runner takes no change to the driver `next` names, or nothing where it does
   * (ADR-0385): a driver that lacks what it needs to begin, or whose product does not answer on
   * this machine. A runner that works is worth more than one that cannot begin. The product is
   * asked for its version as at a start, once for each change and again after a while, since it
   * may be installed meanwhile.
   */
  const notTaken = async (next: Good): Promise<string | undefined> => {
    const of = `${next.settings.from === "file" ? "" : next.settings.revision} ${next.text}`;
    if (productLooked?.of === of && io.now() - productLooked.at < PRODUCT_LOOK_AGAIN_MS) {
      return productLooked.problem;
    }
    const driver = driverFor(next.config);
    const names = `the account's settings name the driver ${next.config.driver}`;
    let problem: string | undefined;
    if (driver.lacks !== undefined) {
      problem = `${names}, which lacks ${driver.lacks}`;
    } else {
      const probe = await driver.probe().catch(() => undefined);
      if (probe?.version === undefined && probe?.answered !== true) {
        problem = `${names}, and ${driver.product.name} did not say its version on this machine: it is not installed where the runner looks for programs, or does not start there`;
      }
    }
    productLooked = { of, at: io.now(), problem };
    return problem;
  };
  /** What a look at the settings read of the console: what a runner may be begun with, or why this command cannot. */
  interface Looked {
    readonly next: Good | { readonly ok: false; readonly problem: string };
  }
  /** The last look that read the console's word: the desk's file as it stood then, and how often they were said anew. */
  let looked: (Looked & { readonly text: string; readonly revision: number }) | undefined;
  /** What the runner that runs is to be followed by, as its last look found it; nothing where that found the account another runner's. */
  let found: Good | undefined;
  // A header says the hour and the minute in the workspace's zone, or the machine's where it has none.
  const zone = me.workspace.timeZone ?? undefined;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(zone === undefined ? {} : { timeZone: zone }),
    });
  } catch {
    clock = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  const statePath = workPath("runner-state.json");
  const jobsPath = workPath("runner-jobs.json");
  const person = me.person;
  // What the product's own check of an action is told is the account's (ADR-0188): this
  // console, and the accounts the account's record names elsewhere, read as a session begins.
  const own = ownReader(session.url, async () =>
    typeof person.handle === "string"
      ? (await session.client.agent(person.handle)).accounts
      : undefined,
  );
  // What keeps this process, asked of the platform's services once (ADR-0292): the runner
  // says it with every heartbeat, so that a runner a logout would end is read before one comes.
  const kept =
    host.keeper === undefined || host.platform === undefined
      ? undefined
      : await keptBy(
          modules.services.names().flatMap((name) => modules.services.get(name) ?? []),
          host.platform,
          host.keeper,
        ).catch(() => undefined);
  const typing = atHand();
  const inSessions = typing && { ...typing, env: { ...typing.env, ...handed } };
  let sharedSaid = false;
  /** Whether the account's store may have a sign-in that is not here: each time a runner takes the account over. */
  let storeUnseen = true;
  /** The consoles whose sign-in was not brought, to be tried again, and what was read of the store for them. */
  let again: ReadonlySet<string> = new Set();
  const readOfStore = new Map<string, string>();
  const unbrought = new Set<string>();
  const bring = async (): Promise<boolean> => {
    if (!storeUnseen && again.size === 0) {
      return false;
    }
    const { brought, not } = await bringConsoles(
      io,
      session,
      storeUnseen ? undefined : (url) => again.has(url),
      readOfStore,
    );
    storeUnseen = false;
    again = new Set(not.filter(({ stays }) => !stays).map(({ one }) => one.url));
    for (const { one, why, stays } of not) {
      const line = `the sign-in at ${new URL(one.url).host} in the account's secret store was not brought here: ${why}`;
      if (!unbrought.has(line)) {
        unbrought.add(line);
        io.stdout(
          `${new Date(io.now()).toISOString()} ${line}${stays ? `. Its agent signs in there again: ${lineToRun(`console login --url ${one.url}`)}` : ", and it is tried again"}\n`,
        );
      }
    }
    return brought;
  };
  const consoles: OtherConsoles = async () => {
    let others = await otherConsolesOf(io, session.url);
    if (others !== undefined && (await bring().catch(() => false))) {
      others = await otherConsolesOf(io, session.url);
    }
    if (others === undefined && !sharedSaid) {
      sharedSaid = true;
      io.stdout(
        `${new Date(io.now()).toISOString()} the sign-ins kept here are not this account's alone: the other consoles among them are not asked what they have for it\n`,
      );
    }
    return others ?? [];
  };
  /** Those there are to ask: with a product that works away, those its command finds there, in the account's store. */
  const consolesFor = (driver: string): OtherConsoles => {
    if (!worksInCloud(driver)) {
      return consoles;
    }
    return async () => {
      const others = await consoles();
      const kept = others.length === 0 ? [] : keptConsoles((await session.client.secrets()).items);
      return others.filter(({ url }) => kept.some((one) => one.url === url));
    };
  };
  const installer = installerOf(io, host);
  const installs = installer === undefined ? undefined : oneInstall(installer);
  /** The machine as this runner says it with every heartbeat, and as it leaves the account by. */
  const machine = {
    name: machineLine(io.hostname ?? ""),
    os: machineLine(host.os),
    user: machineLine(modules.boundaries.get("os-user")?.user() ?? host.user),
  };
  /** What the runner keeps between two runs, in its own files under the desk's `work/`. */
  const runnerFiles: RunnerFiles = {
    state: {
      load: async () => runnerStateOf(await host.readText(statePath)),
      text: () => host.readText(statePath),
      save: (state) => host.replacePrivate(statePath, `${JSON.stringify(state)}\n`),
    },
    sources: modules.wakeSources.names(),
    kept: {
      load: async (source) => keptBySourceOf(await host.readText(sourceKeptPath(source))),
      save: (source, kept) => host.replacePrivate(sourceKeptPath(source), keptFileOf(kept)),
    },
  };
  /** A runner for the desk's runner.json as it is read now: begun again whenever the file changed (ADR-0144). */
  const runnerOf = (read: Good) => {
    return createRunner({
      client: session.client,
      driver: driverFor(read.config),
      config: read.config,
      account: person.id,
      own,
      sessionEnv,
      reconfigured: async (said) => {
        if (said.elsewhere === true) {
          found = undefined;
          return "elsewhere";
        }
        // The file is looked at with every heartbeat, as before; the console is asked again
        // only where its last answer said the settings were said anew since this runner read
        // them, or where this runner never read them from it and it answers of them now.
        const written = await host.readText("runner.json");
        const text = written ?? "";
        const sameFile = text === read.text;
        const how = sameFile ? "settings" : "changed";
        const was = read.settings;
        const before = looked?.text === text ? looked : undefined;
        found = undefined;
        if (
          sameFile &&
          (said.settings === undefined || (was.from !== "file" && was.revision === said.settings))
        ) {
          looked = undefined;
          return "same";
        }
        /** What a look comes to that read the console's word: a change to begin again with, or why it is none. */
        const comesTo = async ({ next }: Looked) => {
          if (!next.ok) {
            return { problem: next.problem, of: "settings" as const };
          }
          const problem =
            next.config.driver === read.config.driver ? undefined : await notTaken(next);
          if (problem !== undefined) {
            return { problem, of: "settings" as const };
          }
          found = next;
          return how;
        };
        // Nobody changed them since the look before: a long turn, or settings that wait to be
        // put right, have the console asked nothing twice.
        if (
          before !== undefined &&
          (said.settings === undefined || said.settings === before.revision)
        ) {
          return comesTo(before);
        }
        const now = await readConfig(written).catch((error: unknown) => {
          sayOfSettings(
            `the console did not answer the account's settings (${error instanceof ApiError ? error.code : "it could not be read here"}): the runner goes on with those it runs with, and asks again with its next heartbeat`,
          );
          return undefined;
        });
        if (now === undefined || (now.ok && sameFile && now.settings.from !== "console")) {
          // No word of the console's was read: nothing is known to have changed but what a look
          // before this one found, which stands.
          return before === undefined ? "same" : comesTo(before);
        }
        looked = undefined;
        if ("elsewhere" in now) {
          // It ends as for any other settings, and the command waits until the account is its
          // again. Its wake sources listen until then: the console's own begins once it ended.
          return "settings";
        }
        if (!now.ok) {
          if (now.of === undefined) {
            return { problem: now.problem };
          }
          looked = { text, revision: now.revision, next: now };
          return comesTo(looked);
        }
        if (now.settings.from !== "console") {
          // The file changed, and is taken with the settings last read.
          return comesTo({ next: now });
        }
        if (sameFile && was.from !== "file" && now.settings.revision === was.revision) {
          // Read anew and no other than they were: put back meanwhile.
          return "same";
        }
        looked = { text, revision: now.settings.revision, next: now };
        return comesTo(looked);
      },
      cwd: host.cwd,
      machine,
      kept,
      load: host.load,
      version: io.version ?? "0.0.0",
      // A runner whose own version is not known has nothing to hold the package's against.
      installed: io.version === undefined ? undefined : io.installedVersion,
      // What installs the console's version here, the way this command was installed.
      updateCommand: () => updateWords(io, io.consoleVersion?.()),
      // And what installs it for the runner itself, where that way is one it takes (ADR-0220).
      install: installs?.install,
      // What the console said its version is, on the answers the runner gets anyway: where it
      // is newer than this command, the agent is told once (ADR-0182). A runner whose own
      // version is not known has nothing to hold it against.
      consoleVersion: io.version === undefined ? undefined : io.consoleVersion,
      askAgainAt: () => io.askAgainAt?.(session.url),
      // The package's own changelog, for what an update asks of the account (ADR-0187): a
      // runner whose own version is not known has no stretch of versions to read it for.
      changelog: io.version === undefined ? undefined : io.changelog,
      now: io.now,
      booted: host.booted,
      random: host.random,
      time: (iso) => clock.format(new Date(iso)),
      zone,
      // What a wake source shows of the agent at its messenger is in the workspace's language (ADR-0170).
      language: me.workspace.language ?? undefined,
      // A moment that may be on another day, a stretch the runner did not run in or when a
      // usage limit resets, is said as the command prints any moment: with its day, in the
      // workspace's zone where the login kept one.
      moment,
      files: {
        write: (path, text) => host.writePrivate(workPath(path), text),
        remove: (path) => host.remove(workPath(path)),
      },
      state: runnerFiles.state,
      log: (line) => io.stdout(`${new Date(io.now()).toISOString()} ${line}\n`),
      git: deskGit(host, deskRemoteOf(me.workspace, person.handle ?? "")),
      // The wake sources the desk names beside the console's own stream, which the runner listens to itself.
      wakes: {
        sources: read.config.wake.flatMap((name) => {
          const source = modules.wakeSources.get(name);
          return source === undefined || source.run === undefined ? [] : [source];
        }),
        consoles: consolesFor(read.config.driver),
        fetch: (url, init) => io.fetch(url, { ...init, headers: { ...init.headers } }),
        socket: (url) => host.socket(url),
        // What a source keeps of what it brought the agent, ids and moments and never a word,
        // in a file of its own beside the runner's state: a runner started again reads it.
        kept: runnerFiles.kept,
      },
      // The jobs the desk names (ADR-0295), run by the runner itself; what it keeps of them,
      // moments and counts and never a word a job wrote, in a file beside the runner's state.
      jobs:
        host.run === undefined
          ? undefined
          : {
              run: host.run,
              kept: {
                load: async () => jobsKeptOf(await host.readText(jobsPath)),
                save: (kept) => host.replacePrivate(jobsPath, jobsKeptFile(kept)),
              },
            },
    });
  };
  // The desk's file is read before anything is waited for: one that does not read starts nothing.
  const fileFirst = await host.readText("runner.json");
  const readFirst = fileFirst === undefined ? undefined : parseRunnerConfig(fileFirst);
  if (readFirst !== undefined && !readFirst.ok) {
    throw failed(
      `${readFirst.problem}. Nothing of it is used: put it right, or remove it to run with the defaults.`,
    );
  }
  const said = (line: string): void => io.stdout(`${new Date(io.now()).toISOString()} ${line}\n`);
  const stopped = host.untilStopped();
  // One runner works at a desk (ADR-0321). What keeps a runner starts it again as it ends, so
  // one that is kept waits for the other to end, as one does that cannot tell what keeps it.
  const alone = await aloneAtDesk({
    take: host.takeDesk,
    waits: kept?.by !== null,
    say: said,
    stopped,
  });
  if (alone === "stopped") {
    return EXIT.ok;
  }
  if (alone !== "alone") {
    throw failed(
      `Another runner works at this desk${processOf(alone)}, and one alone works at a desk: nothing was started. Stop that one first.`,
    );
  }
  // The account's settings are asked for once this runner is the one at its desk (ADR-0385): one
  // that waits for another, or ends beside it, hands the console nothing of its file.
  let fileKnown: { readonly text: string | undefined } | undefined = { text: fileFirst };
  /**
   * What this command begins a runner with, once the account runs on a machine (ADR-0380): what
   * a look `found` already, or what is read now. Whichever runner it is and whatever for, what
   * the console's own left is asked for before it begins (ADR-0392).
   */
  const readMine = (found?: Good) => {
    let first = found;
    // Where the console's own had the account meanwhile, it may have signed in elsewhere.
    storeUnseen = true;
    return onceAtMachine({
      read: async () => {
        if (first !== undefined) {
          const looked = first;
          first = undefined;
          return looked;
        }
        const written =
          fileKnown === undefined ? await host.readText("runner.json") : fileKnown.text;
        fileKnown = undefined;
        return await readConfig(written);
      },
      atConsole: (read) => "elsewhere" in read,
      stopped,
      say: said,
      leave: () =>
        leaveToConsole({ client: session.client, files: runnerFiles, machine, say: said }),
      // Asked only where the console answered, settings this command cannot run with among them.
      take: async (read, pause) =>
        (
          read.ok
            ? read.settings.from === "console"
            : read.of === "settings" && read.last !== undefined
        )
          ? takeFromConsole({
              client: session.client,
              files: runnerFiles,
              machine,
              say: said,
              pause,
            })
          : "ready",
    });
  };
  const mine = await readMine();
  if (mine === "stopped") {
    return EXIT.ok;
  }
  const readAtFirst = mine.read;
  let first: Good;
  if (readAtFirst.ok) {
    first = readAtFirst;
  } else if (readAtFirst.of === undefined) {
    throw failed(
      `${readAtFirst.problem}. Nothing of it is used: put it right, or remove it to run with the defaults.`,
    );
  } else if (readAtFirst.last === undefined) {
    throw failed(
      `${readAtFirst.problem}. Nothing was started: ${newerWords(io)}put them right with ${lineToRun("console agent settings")}, or on the account's page.`,
    );
  } else {
    first = readAtFirst.last;
    said(`${readAtFirst.problem}: the runner starts with the settings it last read`);
  }
  io.stdout(
    `The runner of @${person.handle ?? person.login} at ${me.workspace.name} (${session.url}) starts in ${host.cwd}. Stop with Ctrl+C.\n`,
  );
  // The machine is held awake while the runner runs, where the system has a way that needs no
  // administrator (ADR-0140): said in the runner's own lines, either way.
  void host
    .keepAwake?.()
    .then((awake) =>
      said(
        "by" in awake
          ? `the machine is kept from sleeping while the runner runs (${awake.by})`
          : `the machine is not kept from sleeping by the runner (${awake.problem}): set it never to sleep when idle`,
      ),
    );
  /** What the runner that runs was begun with. */
  let stands = first;
  const how = await keepRunning({
    first,
    // A runner ends for a change only where its last look found one, or found the account to be
    // another runner's: then it is waited for, and what stands by then is what the next is begun
    // with.
    next: async () => {
      const again = await readMine(found);
      if (again === "stopped") {
        return "stopped";
      }
      const { read } = again;
      if (read.ok) {
        stands = read;
      } else {
        said(
          `${read.problem}: the runner starts with the ${read.of === "settings" ? "settings" : "runner.json"} it last read`,
        );
        stands = (read.of === "settings" ? read.last : undefined) ?? stands;
      }
      return stands;
    },
    start: (read) => {
      const runner = runnerOf(read);
      return { run: () => withAtHand(inSessions, () => runner.run()), stop: () => runner.stop() };
    },
    stopped,
  });
  // What the runner installs itself is let end before the process is left: a package manager puts
  // the old command aside before the new one is there, and one cut in between leaves the machine
  // none, for the service to start again or for anyone to put it right with.
  const under = installs?.underWay();
  if (under !== undefined) {
    said(`the install of ${under.version} the runner began goes on: the command ends once it did`);
    const ended = await under.ended.catch(
      () => ({ ok: false, why: "it could not be begun" }) as const,
    );
    said(
      ended.ok
        ? `the runner installed ${under.version} of its command as it ended`
        : `the runner could not install ${under.version} of its command as it ended: ${ended.why}`,
    );
  }
  host.leave?.();
  if (how === "updated") {
    // The service that keeps a runner starts it again whenever it ends; one started by hand is
    // started again by hand.
    io.stdout(
      `The command was updated: the runner ended, and the service that keeps it starts it again with the new one. Started by hand: ${lineToRun("console runner")}\n`,
    );
  }
  return EXIT.ok;
};

// Configuring, as the person (ADR-0021): what an administrator or an owner does on the pages,
// their agent does here, attributed to them as the agent. The console decides on every request
// with the same roles; what the person may not, the agent may not (auth.forbidden). The tokens
// themselves have no command, by design.

const people: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const found = await session.client.people();
  const loginOf = new Map(found.items.map((person) => [person.id, calledOf(person)]));
  answer(io, session, found, () =>
    [
      ...found.items.map((person) =>
        formatPersonLine(
          person,
          person.managerId === null
            ? undefined
            : (loginOf.get(person.managerId) ?? person.managerId),
        ),
      ),
      ...found.listed.map(formatListingLine),
    ].join("\n"),
  );
  return EXIT.ok;
};

// Whom whoever asks reports to (ADR-0084), for a person as for an agent account: whom to turn to
// first where one does not know whom to ask, and the administrators where there is nobody.
const manager: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const found = await session.client.manager();
  answer(io, session, found, () => {
    const lines: string[] = [];
    if (found.manager === null) {
      lines.push("You report to nobody.");
    } else {
      lines.push(`You report to: ${formatPersonLine(found.manager)}`);
    }
    // The administrators stand in where there is no manager, or the manager is out.
    if (found.manager === null || found.manager.status !== "active") {
      lines.push(
        found.administrators.length === 0
          ? "No administrator stands in."
          : "The administrators, who stand in:",
        ...found.administrators.map((person) => `  ${formatPersonLine(person)}`),
      );
    }
    return lines.join("\n");
  });
  return EXIT.ok;
};

/** A handle as the command takes one: with the `@` people call it by, or without. */
const handleOf = (word: string): string => (word.startsWith("@") ? word.slice(1) : word);

/** The agent accounts of the workspace (ADR-0084), by handle. */
const agents: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const found = await session.client.agents();
  answer(io, session, found, () =>
    found.items.length === 0
      ? "No agent accounts that you see. An administrator makes one on the Agents page."
      : found.items.map((agent) => formatAgentLine(agent, true)).join("\n"),
  );
  return EXIT.ok;
};

const agentUsage = (): string =>
  `Say which agent account, or what to do: ${lineToRun("console agent <handle|me>")}, or ${lineToRun("console agent new|tell|interrupt|stop|restart|reset|wake|set|settings|move|signals|record|messages|secrets|secret|invite|setup ...")}`;

// An administrator makes an agent account with flags, where the pages make one from a form
// (ADR-0084): the member's row at once, its login let in. What is left out is proposed: the
// name is the handle's, capitalized, and the console rolls the avatar from the seed, or from one
// of its own. It is made in no project (ADR-0181), and the console leaves it its first message.
// One made for its product's cloud needs no login, and no machine follows (ADR-0393).
const agentNew = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    login: { type: "string" },
    name: { type: "string" },
    title: { type: "string" },
    manager: { type: "string" },
    host: { type: "string" },
    seed: { type: "string" },
    convert: { type: "boolean" },
    to: { type: "string" },
    driver: { type: "string" },
  });
  const handle = handleOf(theOne(positionals, agentUsage()));
  const where = text(values, "to");
  const driver = text(values, "driver");
  const cloud = where === "cloud";
  if (
    (where !== undefined && where !== "cloud" && where !== "machine") ||
    (cloud ? !worksInCloud(driver) : driver !== undefined)
  ) {
    throw misuse(
      `Say where it is to work: --to cloud with --driver ${HOSTED_DRIVERS.join(" or ")}, or --to machine, which is so where nothing is said and whose setup says the product.`,
    );
  }
  const session = await open(io, values);
  // The account it signs in with: said, or what the workspace's identity service makes of the
  // two handles and the domain (ADR-0089).
  // A console that does not say its workspace's services names no login: one is asked for.
  const asked =
    text(values, "login") === undefined && !cloud
      ? await answeredOrNothing(session.client.me())
      : undefined;
  const derived = asked === undefined ? undefined : agentLoginOf(asked.workspace, handle);
  const login = text(values, "login") ?? derived?.login;
  if (login === undefined && !cloud) {
    // The line as it was typed, with all it says of the account.
    const typed = typedAgain("console agent new", args);
    throw misuse(
      `Say the account it will sign in with: ${typed === undefined ? lineToRun(`console agent new ${handle} --login <login>`) : `${typed} --login <login>`}`,
    );
  }
  const chosen = text(values, "host");
  const host =
    login === undefined
      ? undefined
      : chosen === undefined
        ? (derived?.host ?? hostOfLogin(login))
        : providerOf(chosen);
  const manager = text(values, "manager");
  const seed = text(values, "seed");
  const title = text(values, "title");
  const input: RestAgentInput = {
    ...(host === undefined || login === undefined ? {} : { host, login }),
    ...(cloud ? { settings: { runs: "hosted", driver } } : {}),
    handle,
    name: text(values, "name") ?? `${handle.slice(0, 1).toUpperCase()}${handle.slice(1)}`,
    ...(title === undefined ? {} : { title }),
    ...(seed === undefined ? {} : { avatarSeed: seed }),
    ...(manager === undefined || manager === "me"
      ? {}
      : { managerId: (await personOf(session, manager)).id }),
    // A member who carries the login becomes the account only where that is said (ADR-0104).
    ...(on(values, "convert") ? { convert: true } : {}),
  };
  const made = await session.client.createAgent(input);
  answer(io, session, made, () =>
    [
      formatAgentLine(made),
      made.person.invited === true
        ? host === "gh"
          ? // A login at a git host goes to whoever registers it: what the first sign-in is held
            // to is said (ADR-0126).
            made.firstSignIn === "account"
            ? `It is a member now, and work can be assigned to it. It signs in as ${made.person.login}: confirmed at the git host, so that account alone is let in as it, whatever it is called by then.`
            : made.firstSignIn === "member"
              ? `It is a member now, and work can be assigned to it. It signs in as ${made.person.login}: not confirmed, since the organization at the git host has no member called so, or could not be asked. It is let in once it is a member there, and nobody else is under that login.`
              : `It is a member now, and work can be assigned to it. It signs in as ${made.person.login}: not confirmed, since this console reads no organization at the git host. That account has to be the organization's own at the git host already, since until its first sign-in binds it here the console lets in whoever holds that login.`
          : `It is a member now, and work can be assigned to it. It signs in as ${made.person.login}: that account is made at the provider before its machine is set up, and its first sign-in with it binds it here.`
        : hasLogin(made.person.login)
          ? `${made.person.login} is an agent account from now on, with everything it did.`
          : "It is a member now, and work can be assigned to it. It has no login of its own, since it works in its product's cloud and signs in nowhere itself.",
      // What setting it up takes: the console left it as its first message to the account,
      // made in no project (ADR-0181).
      `What setting it up takes waits on its record as the console's first message to it, which its runner hands it when it first starts. It is made in no project, and a private one lists it as any member: ${lineToRun(`console member add ${made.person.login} --project <key>`)}`,
      cloud
        ? `Next, on one page, its product's sign-in, its desk, where it works there and a first word to it: ${session.url}${agentHref(handle, "cloud")}`
        : `Next, a machine: ${lineToRun(`console agent invite ${handle}`)} makes the invitation that leads one to it.`,
    ].join("\n"),
  );
  return EXIT.ok;
};

/** A day a secret's value ends on, as the flag gives one: a calendar day, or `none`. */
function expiryOf(io: CliIo, values: Values): string | null | undefined {
  return dayOf(io, text(values, "expires"), true);
}

/**
 * The value of a secret being set: typed unseen at the terminal, or all of standard input where
 * that is a pipe, or a file's whole text with --file; never an argument, which a shell would
 * keep and a process list show.
 */
async function secretValue(io: CliIo, values: Values, prompt: string): Promise<string> {
  const file = text(values, "file");
  const value =
    file === undefined
      ? await secretGiven(io, prompt)
      : // What a file comes to as a value is said once, for the command and the pages (ADR-0184).
        secretOfText(await io.readFile(file));
  if (value.length === 0) {
    throw failed("No value was given.");
  }
  return value;
}

/**
 * The kind of git host the workspace names, where it names one: what a token for git is held to
 * the shape of. Asked for the secret that is one alone, since no other is held to a host's shape.
 */
const gitHostFor = async (client: ConsoleClient, name: string): Promise<string | undefined> =>
  name === GIT_TOKEN_SECRET
    ? ((await answeredOrNothing(client.me()))?.workspace.services?.git?.kind ?? undefined)
    : undefined;

const SECRET_FLAGS: OptionSpec = {
  set: { type: "boolean" },
  remove: { type: "boolean" },
  file: { type: "string" },
  expires: { type: "string" },
};

/** How long a secret stays on the clipboard after `secret --copy` (ADR-0207). */
const CLIPBOARD_SECONDS = 30;
/**
 * A one-time code with less than this left is not copied: the next one is waited for. More than
 * the browser's own tool leaves a code it types itself, since a turn of the agent's passes
 * between the copy and the paste.
 */
const COPIED_CODE_LEAST_MS = 15_000;

/** The system's clipboard, or the sentence that says there is none here. */
function clipboardOf(io: CliIo): Clipboard {
  if (io.clipboard === undefined) {
    throw failed("The command knows no way to this system's clipboard.");
  }
  return io.clipboard;
}

/** What the clipboard could not do, in the command's own words. */
const clipboardWords = (error: unknown): unknown =>
  error instanceof ClipboardError ? failed(error.message) : error;

/** What ends the listing of the offers that wait: the two things the account does with one. */
const offeredNext = (): string =>
  `Take one into your store: ${lineToRun("console secret --accept <offer id> [--as <name>] [--replace]")}  |  leave one: ${lineToRun("console secret --decline <offer id>")}`;

// An agent account's own secret store (ADR-0087): the names it keeps, for the account itself,
// signed in as itself; and, with --offered, what members offered it that waits (ADR-0169).
const secrets: Command = async (args, io) => {
  const { values } = parse(args, { offered: { type: "boolean" } }, false);
  const session = await openOwn(io, values);
  if (on(values, "offered")) {
    const offered = await session.client.secretOffers();
    answer(io, session, offered, () =>
      offered.items.length === 0
        ? "No offered secret waits for you."
        : [...offered.items.map((item) => formatSecretOffer(item)), offeredNext()].join("\n"),
    );
    return EXIT.ok;
  }
  const found = await session.client.secrets();
  answer(io, session, found, () =>
    found.items.length === 0
      ? `No secret is kept yet: ${lineToRun("console secret <name> --set")} keeps one.`
      : found.items.map((item) => formatSecretLine(item)).join("\n"),
  );
  return EXIT.ok;
};

const secretUsage = (): string =>
  `Say which secret: ${formsToRun(
    "console secret <name>",
    "console secret <name> --set [--file <path>|--from-clipboard] [--expires <day|none>]",
    "console secret <name> --copy [--code]",
    "console secret <name> --host <host|none>",
    "console secret <name> --remove",
  )}`;
const offerUsage = (): string =>
  `Say which offer, by its id as ${lineToRun("console secrets --offered")} lists it: ${formsToRun(
    "console secret --accept <offer id> [--as <name>] [--replace]",
    "console secret --decline <offer id>",
  )}`;

/**
 * An offer the account takes into its store or leaves (ADR-0169): named by its id, since the
 * name an offerer proposed is theirs to choose and two may propose the same.
 */
async function offeredSecret(io: CliIo, values: Values, positionals: readonly string[]) {
  const taking = on(values, "accept");
  if ((taking && on(values, "decline")) || on(values, "set") || on(values, "remove")) {
    throw misuse("Say one of --accept, --decline, --set and --remove.");
  }
  const as = text(values, "as");
  if (!taking && (as !== undefined || on(values, "replace"))) {
    throw misuse(
      "--as and --replace go with --accept: an offer that is left is kept under no name.",
    );
  }
  const id = theOne(positionals, offerUsage());
  const session = await openOwn(io, values);
  if (!taking) {
    await session.client.leaveSecretOffer(id);
    answer(
      io,
      session,
      own("console secret --decline", { left: id }),
      () => `The offer ${id} is left, and its value is gone.`,
    );
    return EXIT.ok;
  }
  let kept: Awaited<ReturnType<ConsoleClient["takeSecretOffer"]>>;
  try {
    kept = await session.client.takeSecretOffer(id, {
      ...(as === undefined ? {} : { as }),
      ...(on(values, "replace") ? { replace: true } : {}),
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === "secret.exists") {
      throw failed(
        `secret.exists: you keep a secret ${as === undefined ? "of the name it was offered under" : `named ${as}`} already, and the offer still waits. Take it under another name with --as <name>, or in the place of the one you keep with --replace.`,
      );
    }
    throw error;
  }
  answer(io, session, kept, () => `Taken into your store: ${formatSecretLine(kept)}`);
  return EXIT.ok;
}

// One secret of the account's own: its value, read and noted; or set, typed unseen; or removed.
// And one offered to it, taken or left.
const secret: Command = async (args, io) => {
  const { values, positionals } = parse(args, {
    ...SECRET_FLAGS,
    accept: { type: "boolean" },
    decline: { type: "boolean" },
    as: { type: "string" },
    replace: { type: "boolean" },
    copy: { type: "boolean" },
    code: { type: "boolean" },
    "from-clipboard": { type: "boolean" },
    host: { type: "string" },
  });
  if (on(values, "accept") || on(values, "decline")) {
    return offeredSecret(io, values, positionals);
  }
  if (text(values, "as") !== undefined || on(values, "replace")) {
    throw misuse(`--as and --replace go with --accept. ${offerUsage()}`);
  }
  const named = text(values, "host");
  const acts = [on(values, "set"), on(values, "remove"), on(values, "copy"), named !== undefined];
  if (acts.filter(Boolean).length > 1) {
    throw misuse("Say one of --set, --copy, --host and --remove.");
  }
  if (on(values, "from-clipboard") && (!on(values, "set") || text(values, "file") !== undefined)) {
    throw misuse(
      `--from-clipboard goes with --set, in the place of --file: ${lineToRun("console secret <name> --set --from-clipboard")}`,
    );
  }
  if (on(values, "code") && !on(values, "copy")) {
    throw misuse(
      `--code goes with --copy: ${lineToRun("console secret <name> --copy --code")} puts the one-time code of an authenticator key on the clipboard.`,
    );
  }
  // Without --set what is left of the line is the reading of a value, which whoever meant to
  // put a day on a secret did not ask for: refused before the console is asked for anything.
  if (
    !on(values, "set") &&
    (text(values, "expires") !== undefined || text(values, "file") !== undefined)
  ) {
    throw misuse(
      `--expires and --file go with --set: ${lineToRun("console secret <name> --set [--file <path>] [--expires <day|none>]")}. A secret kept already is given its day by being set anew. Nothing was read.`,
    );
  }
  const name = theOne(positionals, secretUsage());
  // The host a secret belongs to (ADR-0208) is the account's own to say: where its service
  // moved, or before the first use, by whoever knows where it belongs.
  const host = named === undefined || named === "none" ? null : secretHostOf(named);
  if (host === undefined) {
    throw misuse(
      "--host takes a host as a page's address has it, github.com or localhost:8080, or an address of such a page, or none.",
    );
  }
  const session = await openOwn(io, values);
  if (named !== undefined) {
    const bound = await session.client.bindSecret(name, { host });
    answer(io, session, bound, () =>
      host === null
        ? `The secret ${name} belongs to no host now: the next page your browser types it into, or keeps it from, is its host.`
        : `The secret ${name} belongs to ${host} from now on: your browser types it at no other host.`,
    );
    return EXIT.ok;
  }
  if (on(values, "copy")) {
    // Onto the system's clipboard and nowhere else: for the one browser that pastes from it.
    const clipboard = clipboardOf(io);
    const found = await session.client.secret(name);
    const coded = on(values, "code");
    let copied = found.value;
    if (coded) {
      // The code of the moment in the key's place, as the browser's own tool types one: the
      // key goes nowhere, and a code about to end is not the one that is pasted a turn later.
      const key = oneTimeKeyOf(found.value);
      if (key === undefined) {
        throw failed(
          `The secret ${name} does not read as an authenticator key: base32 letters and digits, or an otpauth://totp/ address. Nothing was copied; where it is no key, copy it without --code.`,
        );
      }
      let made = oneTimeCode(key, io.now());
      // Half the time a code of this key is good for, where that is less.
      if (made.leftMs < Math.min(COPIED_CODE_LEAST_MS, key.period * 500)) {
        await io.sleep(made.leftMs + 50);
        made = oneTimeCode(key, io.now());
      }
      copied = made.code;
    } else if (/^\s*otpauth:/i.test(found.value)) {
      // A key kept as an authenticator's address says what it is, and goes into no page.
      throw failed(
        `The secret ${name} is an authenticator's address, and its key goes into no page: ${lineToRun(`console secret ${name} --copy --code`)} copies its one-time code. Nothing was copied.`,
      );
    }
    try {
      await clipboard.copy(copied);
      await clipboard.clearLater(copied, CLIPBOARD_SECONDS);
    } catch (error) {
      throw clipboardWords(error);
    }
    // No relay stands before this browser to ask a page for its host: the host the secret
    // belongs to is said with it, for the agent to read the page's address against.
    const host = typeof found.host === "string" ? found.host : undefined;
    answer(
      io,
      session,
      own("console secret --copy", {
        copied: name,
        ...(coded ? { code: true } : {}),
        seconds: CLIPBOARD_SECONDS,
        ...(host === undefined ? {} : { host }),
      }),
      () =>
        `${coded ? `The one-time code of ${name}` : `The secret ${name}`} is on the clipboard, and is taken off in ${CLIPBOARD_SECONDS} seconds: paste it into its field now${host === undefined ? "" : `, in a page of ${host}, where it belongs, and in no other`}.`,
    );
    return EXIT.ok;
  }
  if (on(values, "remove")) {
    await session.client.removeSecret(name);
    answer(
      io,
      session,
      own("console secret --remove", { removed: name }),
      () => `The secret ${name} is removed.`,
    );
    return EXIT.ok;
  }
  if (on(values, "set")) {
    const expiresOn = expiryOf(io, values);
    let value: string;
    if (on(values, "from-clipboard")) {
      // What the clipboard holds, a line break at its end dropped; it is emptied once kept.
      try {
        value = (await clipboardOf(io).read()).replace(/\r?\n$/, "");
      } catch (error) {
        throw clipboardWords(error);
      }
      if (value.length === 0) {
        throw failed("The clipboard holds no text: nothing was kept.");
      }
    } else {
      value = await secretValue(io, values, `Value of ${name} (typed unseen; Enter ends it): `);
    }
    // What the clipboard held is taken off it whatever the console answers, a refusal among it.
    const emptied = async (): Promise<string[]> =>
      on(values, "from-clipboard")
        ? clipboardOf(io)
            .clear()
            .then(
              () => [],
              () => ["The clipboard could not be emptied: copy something else over it."],
            )
        : [];
    let host: string | undefined;
    let kept: Awaited<ReturnType<ConsoleClient["setSecret"]>>;
    try {
      host = await gitHostFor(session.client, name);
      kept = await session.client.setSecret(name, {
        value,
        ...(expiresOn === undefined ? {} : { expiresOn }),
      });
    } catch (error) {
      for (const note of await emptied()) {
        io.stderr(`${note}\n`);
      }
      throw error;
    }
    const notes = [...secretNotes(name, value, host), ...(await emptied())];
    answer(io, session, kept, () => [`Kept: ${formatSecretLine(kept)}`, ...notes].join("\n"));
    return EXIT.ok;
  }
  // The value alone, for whatever reads it next; the reading is on the account's record.
  const found = await session.client.secret(name);
  io.stdout(session.json ? `${JSON.stringify(found, null, 2)}\n` : `${found.value}\n`);
  return EXIT.ok;
};

// A supervisor's part of an agent account's store (ADR-0087): the names; a secret seeded,
// write-only, which only the account reads back; one removed; and the sign-ins one of them is
// approved for (ADR-0331). Never a value.
const agentSecrets = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    offered: { type: "boolean" },
    approved: { type: "boolean" },
  });
  const given = theOne(
    positionals,
    `Say whose: ${lineToRun("console agent secrets <handle> [--offered|--approved]")}`,
  );
  if (on(values, "offered") && on(values, "approved")) {
    throw misuse("Say one of --offered and --approved.");
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  if (on(values, "approved")) {
    const approved = await session.client.agentSecretApprovals(handle);
    answer(io, session, approved, () =>
      approved.items.length === 0
        ? `No sign-in is approved for @${handle}.`
        : approved.items.map((item) => formatSecretApproval(item)).join("\n"),
    );
    return EXIT.ok;
  }
  if (on(values, "offered")) {
    // What the account was offered (ADR-0169): its record whole for a supervisor, and for any
    // other member what they offered it themselves.
    const offered = await session.client.agentSecretOffers(handle);
    answer(io, session, offered, () =>
      offered.items.length === 0
        ? `Nothing was offered to @${handle} that is yours to read.`
        : offered.items.map((item) => formatSecretOffer(item)).join("\n"),
    );
    return EXIT.ok;
  }
  let found: Awaited<ReturnType<ConsoleClient["agentSecrets"]>>;
  try {
    found = await session.client.agentSecrets(handle);
  } catch (error) {
    // An account that asks for its own secrets by the supervisor's command is told which
    // command is its own, where the console's refusal says only whose this one is.
    if (error instanceof ApiError && error.code === "auth.forbidden") {
      const me = await answeredOrNothing(session.client.me());
      if (me?.person?.kind === "agent" && me.person.handle === handle) {
        throw failed(
          `auth.forbidden: console agent secrets is a supervisor's command, and you are @${handle} yourself. Your own store is read with ${lineToRun("console secrets")}, and one secret of it with ${lineToRun("console secret <name>")}.`,
        );
      }
    }
    throw error;
  }
  answer(io, session, found, () =>
    found.items.length === 0
      ? `@${handle} keeps no secret yet.`
      : found.items.map((item) => formatSecretLine(item)).join("\n"),
  );
  return EXIT.ok;
};

/** The line that approves a sign-in for an account (ADR-0331), or takes the approval back. */
const approvalLine = (
  does: "--approve" | "--revoke",
  handle: string,
  name: string,
  { host, within }: FramedAt,
): string =>
  commandLine("console agent secret", [handle, name, does, "--host", host, "--within", within]) ??
  `console agent secret <handle> <name> ${does} --host <host> --within <host>`;

/**
 * Approves a sign-in for a secret of an account one supervises, or takes the approval back
 * (ADR-0331): what the link its browser's tool gives asks of a person, for an agent account that
 * manages it. Both hosts are said by whoever approves, and said back whole.
 */
async function approvedSecret(
  io: CliIo,
  values: Values,
  [given, name]: readonly [string, string],
): Promise<number> {
  const [approving, revoking] = [on(values, "approve"), on(values, "revoke")];
  // Without either, what is left of the line seeds a secret, which whoever says a sign-in did
  // not ask for; and beside either, every other flag asks for something else.
  const others = ["offer", "remove"].some((flag) => on(values, flag));
  const besides = ["note", "file", "expires"].some((flag) => text(values, flag) !== undefined);
  if (approving === revoking || others || besides) {
    throw misuse(
      "--host and --within go with one of --approve and --revoke, and with nothing else.",
    );
  }
  const [host, within] = ["host", "within"].map((flag) => {
    const said = text(values, flag);
    return said === undefined ? undefined : secretHostOf(said);
  });
  if (host === undefined || within === undefined || host === within) {
    throw misuse(
      "--host takes the host of the sign-in and --within the host of the page that shows it, another one, each as an address has it, id.example.com say.",
    );
  }
  const at = { host, within };
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  const pair = `${name} into a sign-in of ${host} within pages of ${within}`;
  if (approving) {
    const kept = await session.client.approveAgentSecret(handle, { name, ...at });
    answer(io, session, kept, () =>
      [
        `Approved: @${handle}'s browser types ${pair}, and @${handle} is told.`,
        `Take it back: ${lineToRun(approvalLine("--revoke", handle, name, at))}`,
      ].join("\n"),
    );
    return EXIT.ok;
  }
  const { items } = await session.client.agentSecretApprovals(handle);
  const one = items.find(
    (item) => item.name === name && item.host === host && item.within === within,
  );
  if (one === undefined) {
    throw failed(
      `secret.approval_not_found: nothing approves ${pair}. What is approved: ${lineToRun(`console agent secrets ${handle} --approved`)}`,
    );
  }
  await session.client.revokeAgentSecret(handle, one.id);
  answer(
    io,
    session,
    own("console agent secret --revoke", { handle, revoked: one.id }),
    () => `Revoked: @${handle}'s browser types ${pair} no more, and @${handle} is told.`,
  );
  return EXIT.ok;
}

const agentSecret = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    ...SECRET_FLAGS,
    offer: { type: "boolean" },
    note: { type: "string" },
    approve: { type: "boolean" },
    revoke: { type: "boolean" },
    host: { type: "string" },
    within: { type: "string" },
  });
  const [given, name] = theTwo(
    positionals,
    `Say whose and which: ${formsToRun(
      "console agent secret <handle> <name> [--set] [--file <path>] [--expires <day|none>]",
      'console agent secret <handle> <name> --offer [--note "<what it is for>"] [--file <path>] [--expires <day|none>]',
      "console agent secret <handle> <name> --remove",
    )}`,
  );
  if (
    ["approve", "revoke"].some((flag) => on(values, flag)) ||
    ["host", "within"].some((flag) => text(values, flag) !== undefined)
  ) {
    return approvedSecret(io, values, [given, name]);
  }
  const offering = on(values, "offer");
  const said = text(values, "note")?.trim();
  if (offering && on(values, "remove")) {
    throw misuse("Say one of --offer and --remove.");
  }
  if (said !== undefined && !offering) {
    throw misuse("--note says what an offered secret is for, and goes with --offer.");
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  if (offering) {
    // Any member's (ADR-0169): the value waits, sealed, for the account to take or leave, and
    // nothing of what the account keeps changes.
    const expiresOn = expiryOf(io, values);
    const value = await secretValue(
      io,
      values,
      `Value of ${name} to offer @${handle} (typed unseen; Enter ends it): `,
    );
    const offered = await session.client.offerAgentSecret(handle, {
      name,
      value,
      ...(said === undefined || said === "" ? {} : { note: said }),
      ...(expiresOn === undefined ? {} : { expiresOn }),
    });
    answer(io, session, offered, () =>
      [
        `Offered to @${handle}, which is told and takes it into its store or leaves it: ${formatSecretOffer(offered)}`,
        `Nothing @${handle} keeps changed, and nobody is answered the value. How it stands: ${lineToRun(`console agent secrets ${handle} --offered`)}`,
      ].join("\n"),
    );
    return EXIT.ok;
  }
  if (on(values, "remove")) {
    await session.client.removeAgentSecret(handle, name);
    answer(
      io,
      session,
      own("console agent secret --remove", { handle, removed: name }),
      () => `The secret ${name} of @${handle} is removed.`,
    );
    return EXIT.ok;
  }
  const expiresOn = expiryOf(io, values);
  const value = await secretValue(
    io,
    values,
    `Value of ${name} for @${handle} (typed unseen; Enter ends it): `,
  );
  const host = await gitHostFor(session.client, name);
  let kept: Awaited<ReturnType<ConsoleClient["seedAgentSecret"]>>;
  try {
    kept = await session.client.seedAgentSecret(handle, name, {
      value,
      ...(expiresOn === undefined ? {} : { expiresOn }),
    });
  } catch (error) {
    // Whoever supervises the account not is told what is theirs to do in its place.
    if (error instanceof ApiError && error.code === "auth.forbidden") {
      throw failed(
        `auth.forbidden: only a supervisor of @${handle} sets a secret in its store. Any member may offer one, which @${handle} takes or leaves itself: say the same again with --offer, and with --note "<what it is for>".`,
      );
    }
    throw error;
  }
  const notes = secretNotes(name, value, host);
  answer(io, session, kept, () =>
    [`Seeded for @${handle}, which alone reads it back: ${formatSecretLine(kept)}`, ...notes].join(
      "\n",
    ),
  );
  return EXIT.ok;
};

const OWN_WAKE_FLAGS: OptionSpec = {
  file: { type: "string" },
  in: { type: "string" },
  at: { type: "string" },
  on: { type: "string" },
  every: { type: "string" },
  key: { type: "string" },
  cancel: { type: "boolean" },
  list: { type: "boolean" },
};

const ownWakeUsage = (): string =>
  `Say when, or nothing for now: ${formsToRun(
    'console agent wake me ["<words>"] [--in <minutes> | [--on <day>] --at <HH:MM>] [--key <name>]',
    'console agent wake me "<words>" --every <day|monday,…|month|4h> --at <HH:MM> --key <name>',
    "console agent wake me --cancel [--key <name>]",
    "console agent wake me --list",
  )}`;

/**
 * The day `--on` names, as a task's `--due` takes one, today being what the zone's clock says.
 * A moment is counted from it, so it is a day of the calendar: the thirtieth of February is
 * spelled as a day and is none.
 */
function wakeDay(value: string, zone: string | undefined, now: Date): string {
  const day = dayNamed(value, new Date(wallClockIn(zone, now)).toISOString().slice(0, 10));
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  const real = new Date(Date.UTC(year, month - 1, date));
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== day) {
    throw misuse(
      `Not a day of the calendar: ${value}. Say it as 2026-10-24, today, tomorrow, or +7`,
    );
  }
  return day;
}

/** The hour and the minute it is in a time zone, as minutes of its day; in the machine's own where the zone names none. */
function minutesOfDayIn(zone: string | undefined, now: Date): number {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(zone === undefined ? {} : { timeZone: zone }),
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  }
  const of = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return of("hour") * 60 + of("minute");
}

/**
 * When a wake for later is raised, as the flags say it: so many minutes from now, or the next
 * time the workspace's clock says an hour and a minute, or that hour of a day `--on` names
 * (ADR-0218); nothing where no flag is given.
 */
export function ownWakeMoment(
  given: {
    readonly in?: string | undefined;
    readonly at?: string | undefined;
    readonly on?: string | undefined;
  },
  zone: string | undefined,
  now: Date,
): Date | undefined {
  if (given.in !== undefined && given.at !== undefined) {
    throw misuse(ownWakeUsage());
  }
  if (given.on !== undefined && (given.at === undefined || given.in !== undefined)) {
    throw misuse(
      `A day is the day of an hour: --on goes with --at, never with --in or by itself: ${lineToRun('console agent wake me ["<words>"] --on <day> --at <HH:MM>')}`,
    );
  }
  if (given.in !== undefined) {
    const minutes = Number(given.in);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_OWN_WAKE_DAYS * 24 * 60) {
      throw misuse(
        `Not a number of minutes, from 1 to ${MAX_OWN_WAKE_DAYS * 24 * 60}: ${given.in}`,
      );
    }
    return new Date(now.getTime() + minutes * 60_000);
  }
  if (given.at !== undefined) {
    const clock = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(given.at);
    if (clock === null) {
      throw misuse(`Not an hour and a minute, as 14:30: ${given.at}`);
    }
    const wanted = Number(clock[1]) * 60 + Number(clock[2]);
    if (given.on !== undefined) {
      // That hour of the day named, by the workspace's clock: a moment to come, within the
      // days a kept wake may lie ahead, each said here before the console is asked.
      const on = wakeDay(given.on, zone, now);
      const named = momentOn(on, wanted, zone);
      if (named.getTime() <= now.getTime()) {
        const clockNow = new Date(wallClockIn(zone, now)).toISOString();
        throw misuse(
          `${on} ${given.at} has passed: the clock a wake goes by says ${clockNow.slice(0, 10)} ${clockNow.slice(11, 16)}. Say a day and an hour to come; without --on, --at is the next time that clock says the hour.`,
        );
      }
      if (named.getTime() - now.getTime() > MAX_OWN_WAKE_DAYS * 24 * 60 * 60_000) {
        throw misuse(
          `A wake is kept for ${MAX_OWN_WAKE_DAYS} days ahead at the most, and ${on} ${given.at} is further.`,
        );
      }
      return named;
    }
    // The next time the clock says so: later today, or tomorrow where that hour has passed.
    const day = 24 * 60;
    const ahead = (wanted - minutesOfDayIn(zone, now) + day) % day || day;
    const at = new Date(now.getTime() + ahead * 60_000);
    at.setSeconds(0, 0);
    // Where the zone's clock is put forward or back before then, the moment is off by that
    // much: moved by what the clock says there, once, where the clock then says the hour asked
    // for and the moment is still to come. An hour the clock skips that night is no hour of
    // that day: the moment stays the one counted, just past it.
    const off = ((wanted - minutesOfDayIn(zone, at) + day + day / 2) % day) - day / 2;
    const moved = new Date(at.getTime() + off * 60_000);
    return off !== 0 && moved.getTime() > now.getTime() && minutesOfDayIn(zone, moved) === wanted
      ? moved
      : at;
  }
  return undefined;
}

/** The command that prints the wakes an account keeps for later whole. */
const wakesInFull = (handle: string): string => lineToRun(`console agent signals ${handle} --json`);

/** The command that takes a wake of the account's own away, as its answers print it. */
const takesAway = (key: string): string =>
  lineToRun(`console agent wake me --cancel${key === OWN_WAKE_KEY ? "" : ` --key ${key}`}`);

/**
 * What is said of a wake kept for later. Of one that is raised once, that it is, and what keeps
 * one that comes again (ADR-0397): an account that keeps the next one at each raising loses its
 * duty with the first turn that is cut, and here is where it learns that it need not. Of one
 * that comes again, that nothing is kept for its next time, and what its words are for.
 */
function wakeKeptAnswer(
  kept: RestOwnWake,
  { replaced, waiting }: Pick<RestOwnWakeRaised, "replaced" | "waiting">,
): string {
  const place =
    replaced === undefined
      ? []
      : [`It took the place of: ${formatOwnWakeLine(replaced, undefined)}`];
  // A runner that has the last one already hands it over with the words it had.
  if (waiting !== undefined && replaced?.text !== kept.text) {
    place.push(
      `The last one it raised, #${waiting}, still waits for you, and may come with the old words: go by the new ones.`,
    );
  }
  return (
    kept.every === undefined
      ? [
          `Kept: ${formatOwnWakeLine(kept, wakesInFull("me"))}`,
          ...place,
          `Take it away: ${takesAway(kept.key)}`,
          "It is raised once, and a second under its name takes its place. Work that comes again is kept once: --every day --at 09:00 --key <name> (or --every monday,thursday, --every month --on 1, --every 4h).",
        ]
      : [
          `Kept: ${formatOwnWakeLine(kept, wakesInFull("me"))}`,
          ...place,
          "It comes by itself until it is taken away: keep nothing for its next time. The session it reaches may know nothing but its words: what to do, where the answer goes, and on whose word.",
          `Change it: the same command under --key ${kept.key}; said without words, its words stay. Take it away: ${takesAway(kept.key)}`,
        ]
  ).join("\n");
}

// A wake an agent account raises for itself (ADR-0145), by its own command: now, for whoever
// prepared its machine or signed something in there to say so and for the agent to go on; kept
// for a moment to come, for an agent that has something to look at again; or one that comes
// again by itself (ADR-0397), for what it was told to do each morning or each Monday.
const ownWake = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, OWN_WAKE_FLAGS);
  const [, words, ...rest] = positionals;
  if (rest.length > 0) {
    throw misuse(ownWakeUsage());
  }
  const key = text(values, "key");
  if (key !== undefined && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(key)) {
    throw misuse(
      `Not a name for a wake, which is up to 40 lowercase letters, digits and hyphens: ${key}`,
    );
  }
  const often = text(values, "every");
  const when = { in: text(values, "in"), at: text(values, "at"), on: text(values, "on") };
  const rhythm = often === undefined ? undefined : rhythmOf({ every: often, ...when });
  if (rhythm !== undefined && "problem" in rhythm) {
    throw misuse(rhythm.problem);
  }
  if (rhythm !== undefined && (key === undefined || key === OWN_WAKE_KEY)) {
    throw misuse(
      "A wake that comes again has a name of its own, by which it is changed and taken away: --key <name>, as --key morning-report",
    );
  }
  // Of one raised now nothing is kept, so that a name says a time was forgotten: words meant for
  // a wake that is kept were raised at once, and the one of that name stayed as it was.
  if (
    key !== undefined &&
    rhythm === undefined &&
    Object.values(when).every((one) => one === undefined) &&
    !on(values, "list") &&
    !on(values, "cancel")
  ) {
    throw misuse(
      "--key names a wake that is kept for later. Say when, with --in <minutes>, --at <HH:MM> or --every <rhythm>, or leave --key out to be woken now.",
    );
  }
  const session = await openOwn(io, values);
  if (on(values, "list")) {
    if (
      words !== undefined ||
      Object.keys(values).some((name) => OWN_WAKE_FLAGS[name] !== undefined && name !== "list")
    ) {
      throw misuse(ownWakeUsage());
    }
    const kept = await session.client.ownWakes("me");
    answer(io, session, kept, () =>
      kept.items.length === 0
        ? "No wake is kept for later."
        : kept.items
            .map((one) => formatOwnWakeLine(one, lineToRun("console agent wake me --list --json")))
            .join("\n"),
    );
    return EXIT.ok;
  }
  if (on(values, "cancel")) {
    const named = key ?? OWN_WAKE_KEY;
    const { waiting } = await session.client.cancelOwnWake(named);
    answer(
      io,
      session,
      own("console agent wake me --cancel", {
        cancelled: named,
        ...(waiting === undefined ? {} : { waiting }),
      }),
      () =>
        `The wake ${named} is taken away.${waiting === undefined ? "" : ` The last one it raised, #${waiting}, still waits for you: it is not to be done.`}`,
    );
    return EXIT.ok;
  }
  const said = ((await bodyOf(io, values, words)) ?? "").trim();
  const me = await session.client.me();
  // The console counts the times of one that comes again by the clock: a moment is said of one
  // that comes every so many hours, its first, and of one that is raised once.
  const at =
    rhythm !== undefined && rhythm.every.hours === undefined
      ? undefined
      : ownWakeMoment(when, me.workspace.timeZone ?? undefined, new Date(io.now()));
  const raised = await session.client.raiseOwnWake({
    ...(said.length === 0 ? {} : { text: said }),
    ...(at === undefined ? {} : { at: at.toISOString() }),
    ...(key === undefined ? {} : { key }),
    ...(rhythm === undefined ? {} : { every: rhythm.every }),
  });
  answer(io, session, raised, () =>
    raised.kept === null
      ? `Raised, as signal #${raised.signal?.number ?? "?"} of your record: your runner takes it as it takes any wake.`
      : wakeKeptAnswer(raised.kept, raised),
  );
  return EXIT.ok;
};

const ownResetUsage = (): string =>
  `Say why, which the new conversation reads first: ${lineToRun('console agent reset me "<why>" [--file <path>]')}`;

// A new conversation an agent account begins for itself (ADR-0154), by its own command, where
// its work has a break: its runner takes it when the turn it is asked in is over. The words
// say why, on the account's record, and are what the new conversation reads first.
const ownReset = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, { file: { type: "string" } });
  const [, words, ...rest] = positionals;
  if (rest.length > 0) {
    throw misuse(ownResetUsage());
  }
  const said = ((await bodyOf(io, values, words)) ?? "").trim();
  if (said.length === 0) {
    throw misuse(ownResetUsage());
  }
  const session = await openOwn(io, values);
  const sent = await session.client.sendOwnReset({ text: said });
  answer(
    io,
    session,
    sent,
    () =>
      `Asked, as signal #${sent.number} of your record: when this turn is over, your session ends and a new conversation begins with these words. Nothing else of this one goes with it: put what must be kept on the board, in your desk or in your product's memory before the turn ends.`,
  );
  return EXIT.ok;
};

/**
 * What an account is told that asks of itself what its supervisors do (ADR-0180): a tell, an
 * interruption, a stop, a start, a setting, an invitation. Said before anything is sent where it
 * names itself `me`, which no such form takes, and where the console refused it by its handle.
 */
const nobodySupervisesThemselves = (): string =>
  `Nobody supervises themselves (ADR-0180): a tell, an interruption, a stop, a start, a setting and an invitation are an account's supervisors', never its own, whatever its role. What you raise for yourself is a wake, ${lineToRun('console agent wake me ["<words>"]')}, and a new conversation, ${lineToRun('console agent reset me "<why>"')}.`;

/** Whether a word names the account itself where a supervisor's form wants a handle. */
const namesItself = (word: string | undefined): boolean => word === "me" || word === "@me";

/**
 * A supervisor's act on an agent account (ADR-0084), refused as what it is. The console's
 * refusal says that only a supervisor may, and the hint after it would say the step is an
 * administrator's: of the account's own handle, the account is told that nobody supervises
 * themselves, which an account that administers is not told otherwise; of another's, whose the
 * step is. `me` is asked only on a refusal, so that the act costs no request more.
 */
async function supervising<T>(session: Session, handle: string, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "auth.forbidden") {
      throw error;
    }
    const me = await answeredOrNothing(session.client.me());
    if (me?.person?.handle === handle) {
      throw failed(`auth.forbidden: ${nobodySupervisesThemselves()}`);
    }
    throw failed(
      `auth.forbidden: ${error.message}\nWhat a supervisor does to an agent account is its manager's, whoever is above them in the reporting line and the administrators': hand the step to one of them.`,
    );
  }
}

/** The kinds of signal a supervisor sends with words: which need them, and which take them. */
const WORDED_SIGNALS: Readonly<Record<string, { readonly needs: boolean }>> = {
  tell: { needs: true },
  // Without words it stops the turn so that what the agent was sent and has not taken is read now.
  interrupt: { needs: false },
  stop: { needs: false },
  restart: { needs: false },
  reset: { needs: false },
  wake: { needs: false },
};

/**
 * Whether the words after `agent wake` or `agent reset` are the account's own form: `me` where
 * the handle stands, wherever that is among the form's flags. Read without refusing a word, so
 * that a mistake among them is answered by the form that was typed, and not by the other's.
 */
function isOwnForm(args: readonly string[], flags: OptionSpec): boolean {
  const { positionals } = parseArgs({
    args: [...args],
    options: { ...GLOBAL_OPTIONS, ...flags },
    allowPositionals: true,
    strict: false,
  });
  return positionals[0] === "me";
}

// A wake an agent account keeps for itself, taken away by a supervisor of it (ADR-0397), as one
// that comes again is when its work is nobody's any more. Keeping one is the account's own.
const takeWakeAway = async (
  io: CliIo,
  values: Values,
  positionals: readonly string[],
): Promise<number> => {
  const key = text(values, "key");
  const [given, ...rest] = positionals;
  if (given === undefined || rest.length > 0 || key === undefined || !on(values, "cancel")) {
    throw misuse(
      `What an account keeps for itself is its own to keep, and a supervisor's to take away: ${lineToRun("console agent wake <handle> --cancel --key <name>")}. To have it keep one, tell it so: ${lineToRun('console agent tell <handle> "<words>"')}`,
    );
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  const { waiting } = await supervising(session, handle, () =>
    session.client.cancelOwnWake(key, handle),
  );
  answer(
    io,
    session,
    own("console agent wake <handle> --cancel", {
      handle,
      cancelled: key,
      ...(waiting === undefined ? {} : { waiting }),
    }),
    () =>
      `The wake ${key} of @${handle} is taken away, and it is told so with what wakes it next.${waiting === undefined ? "" : ` The last one it raised, #${waiting}, still waits for it: it is told not to do that one either.`}`,
  );
  return EXIT.ok;
};

// A supervisor's signal to an agent account (ADR-0085): a tell, an interruption, a stop, a start
// with the same conversation or with a new one, a wake; in their own name, on the account's
// record. What it says is given as words, or with --file, or on standard input as `-`.
const agentSignal = async (
  kind: "tell" | "interrupt" | "stop" | "restart" | "reset" | "wake",
  args: readonly string[],
  io: CliIo,
): Promise<number> => {
  // An account's own wake is another command under the same word: console agent wake me,
  // wherever `me` stands among its flags.
  if (kind === "wake" && isOwnForm(args, OWN_WAKE_FLAGS)) {
    return ownWake(args, io);
  }
  // And so is its own reset: console agent reset me.
  if (kind === "reset" && isOwnForm(args, { file: { type: "string" } })) {
    return ownReset(args, io);
  }
  // A tell alone may wait (ADR-0214): the flag is no other signal's, and is refused there. And
  // `wake` alone takes a wake the account keeps for itself away (ADR-0397).
  const { values, positionals } = parse(args, {
    file: { type: "string" },
    ...(kind === "tell" ? { waits: { type: "boolean" } } : {}),
    ...(kind === "wake" ? { cancel: { type: "boolean" }, key: { type: "string" } } : {}),
  });
  const [given, words, ...rest] = positionals;
  if (on(values, "cancel") || text(values, "key") !== undefined) {
    return takeWakeAway(io, values, positionals);
  }
  const needs = WORDED_SIGNALS[kind]?.needs === true;
  const usage = `Say whom${needs ? " and what" : ""}: ${lineToRun(`console agent ${kind} <handle> ${needs ? '"<words>"' : '["<words>"]'} [--file <path>]${kind === "tell" ? " [--waits]" : ""}`)}`;
  if (namesItself(given)) {
    throw misuse(nobodySupervisesThemselves());
  }
  if (given === undefined || rest.length > 0) {
    throw misuse(usage);
  }
  const said = ((await bodyOf(io, values, words)) ?? "").trim();
  if (needs && said.length === 0) {
    throw misuse(usage);
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  const sent = await supervising(session, handle, () =>
    session.client.sendSignal(handle, {
      kind,
      ...(said.length === 0 ? {} : { text: said }),
      ...(values.waits === true ? { waits: true } : {}),
    }),
  );
  answer(io, session, sent, () => `Sent to @${handle}: ${formatSignalLine(sent)}`);
  return EXIT.ok;
};

// The model and the level of effort an agent account runs with (ADR-0085): a supervisor's
// choice, kept with the account and applied by its runner.
const agentSet = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    model: { type: "string" },
    effort: { type: "string" },
  });
  const usage = `Say whom and what: ${lineToRun("console agent set <handle> [--model <name|none>] [--effort <level|none>]")}`;
  if (namesItself(positionals[0])) {
    throw misuse(nobodySupervisesThemselves());
  }
  const given = theOne(positionals, usage);
  const model = orNone(text(values, "model"));
  const effort = orNone(text(values, "effort"));
  if (model === undefined && effort === undefined) {
    throw misuse(usage);
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  const sent = await supervising(session, handle, () =>
    session.client.sendSignal(handle, {
      kind: "set",
      set: {
        ...(model === undefined ? {} : { model }),
        ...(effort === undefined ? {} : { effort }),
      },
    }),
  );
  answer(io, session, sent, () => `Sent to @${handle}: ${formatSignalLine(sent)}`);
  return EXIT.ok;
};

// The record of what an agent account was told (ADR-0085), the newest first: for its
// supervisors, and for the account itself as `console agent signals me`.
const agentSignals = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    limit: { type: "string" },
    before: { type: "string" },
    files: { type: "string" },
  });
  const given = theOne(
    positionals,
    `Say whose: ${lineToRun("console agent signals <handle|me> [--limit <n>] [--before <number>] [--files <number>]")}`,
  );
  const limit = text(values, "limit");
  const before = text(values, "before");
  const files = text(values, "files");
  if (files !== undefined) {
    if (!(Number.isSafeInteger(Number(files)) && Number(files) >= 1)) {
      throw misuse(`Not a signal's number: ${files}`);
    }
    // The console answers a signal's files to the account they were sent to and to nobody else.
    if (given !== "me" || limit !== undefined || before !== undefined) {
      throw misuse(
        `--files writes the files of one signal of your own: ${lineToRun("console agent signals me --files <number>")}`,
      );
    }
    return signalFiles(io, await openOwn(io, values), Number(files));
  }
  if (
    limit !== undefined &&
    !(
      Number.isInteger(Number(limit)) &&
      Number(limit) >= 1 &&
      Number(limit) <= MAX_SIGNALS_PAGE_LIMIT
    )
  ) {
    throw misuse(`Not a number of signals, 1 to ${MAX_SIGNALS_PAGE_LIMIT}: ${limit}`);
  }
  if (before !== undefined && !(Number.isSafeInteger(Number(before)) && Number(before) >= 1)) {
    throw misuse(`Not a signal's number: ${before}`);
  }
  const session = await openAbout(io, values, given);
  const handle = await accountOf(session, given);
  const found = await session.client.signals(handle, {
    ...(limit === undefined ? {} : { limit: Number(limit) }),
    ...(before === undefined ? {} : { before: Number(before) }),
  });
  // What the account keeps for later (ADR-0145) stands over the record's first page: it is no
  // signal yet. Where the console refuses it to who asks, the record is printed without it.
  const kept =
    before === undefined
      ? ((await answeredOrNothing(session.client.ownWakes(handle)))?.items ?? [])
      : [];
  const recorded = joined("console agent signals", found, kept.length === 0 ? {} : { kept });
  answer(io, session, recorded, () =>
    found.items.length === 0 && kept.length === 0
      ? "No signal yet."
      : [
          ...kept.map((wake) => formatOwnWakeLine(wake, wakesInFull(handle))),
          ...found.items.map((signal) => formatSignalLine(signal, found.delivered)),
          ...(found.more
            ? [
                `More before: ${lineToRun(`console agent signals ${handle} --before ${found.items.at(-1)?.number}`)}`,
              ]
            : []),
        ].join("\n"),
  );
  return EXIT.ok;
};

/**
 * The files of one signal of the account's own, written where the command runs (ADR-0381): for
 * an account whose runner is not on the machine it works on, and so wrote it none. They go
 * under `work/inbox/<number>/` of that folder, under the names a runner gives them on a desk,
 * and for the OS account alone to read; a file of that name there is written over, so that a
 * signal read twice is the same files.
 */
async function signalFiles(io: CliIo, session: Session, number: number): Promise<number> {
  const host = io.runner;
  if (host === undefined) {
    throw failed("No file is written here.");
  }
  const { items } = await session.client.signals("me", { before: number + 1, limit: 1 });
  const signal = items.find((item) => item.number === number);
  if (signal === undefined) {
    throw failed(`No signal #${number} of yours: ${lineToRun("console agent signals me")}`);
  }
  const taken = new Set<string>();
  const written: {
    id: string;
    name: string;
    contentType: string;
    size: number;
    path: string;
  }[] = [];
  for (const file of signal.attachments) {
    const read = await session.client.readSignalFile(number, file.id);
    const name = deskName(file.name, taken);
    taken.add(name);
    const path = `work/inbox/${number}/${name}`;
    try {
      await host.writePrivate(path, read.bytes);
    } catch {
      throw failed(`The file could not be written at ${path}.`);
    }
    written.push(
      own("console agent signals me --files, one of files", {
        id: file.id,
        name: file.name,
        contentType: read.contentType,
        size: read.bytes.byteLength,
        path,
      }),
    );
  }
  answer(
    io,
    session,
    own("console agent signals me --files", { signal: number, files: written }),
    () =>
      written.length === 0
        ? `Signal #${number} has no file.`
        : written
            .map((file) => `${file.path}  ${file.contentType}  ${sizeOf(file.size)}`)
            .join("\n"),
  );
  return EXIT.ok;
}

const agentTurnsUsage = (): string =>
  `Say whose: ${lineToRun("console agent turns <handle|me> [--since <day>] [--before <moment>] [--limit <n>]")}`;

/**
 * The day `--since` names, back from today on the zone's clock: a date, today, yesterday or -<n>
 * days back. A day of the calendar, as a task's `--due` takes one.
 */
function pastDay(value: string, zone: string | undefined, now: Date): string {
  const today = new Date(wallClockIn(zone, now)).toISOString().slice(0, 10);
  const back = /^-(\d{1,3})$/.exec(value);
  const day =
    value === "today"
      ? today
      : value === "yesterday"
        ? addDays(today, -1)
        : back === null
          ? value
          : addDays(today, -Number(back[1]));
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  if (!isDay(day) || new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10) !== day) {
    throw misuse(
      `Not a day: ${value}. Say it as 2026-10-24, today, yesterday, or -7 for days back`,
    );
  }
  return day;
}

// What an account's turns cost, read off its transcript without its content (ADR-0233): a line
// each, the newest first, under the day it began on in the workspace's time zone with what the
// day came to, after the conversation as it stands. For its supervisors and for the account.
const agentTurns = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    since: { type: "string" },
    before: { type: "string" },
    limit: { type: "string" },
  });
  const given = theOne(positionals, agentTurnsUsage());
  const limit = text(values, "limit");
  const before = text(values, "before");
  const since = text(values, "since") ?? "yesterday";
  if (
    limit !== undefined &&
    !(
      Number.isInteger(Number(limit)) &&
      Number(limit) >= 1 &&
      Number(limit) <= MAX_TURNS_PAGE_LIMIT
    )
  ) {
    throw misuse(`Not a number of turns, 1 to ${MAX_TURNS_PAGE_LIMIT}: ${limit}`);
  }
  if (before !== undefined && Number.isNaN(Date.parse(before))) {
    throw misuse(`Not a moment: ${before}. Say it as a More before: line names it.`);
  }
  const session = await open(io, values);
  // The days are those the moments are printed in (ADR-0035): the workspace's, as the login
  // kept its zone, and UTC's where the moments are printed as the API gives them.
  const zone =
    (session.via === "login"
      ? session.credentials?.logins.find(
          (kept) => kept.url === session.url && kept.account === session.account,
        )?.timeZone
      : undefined) ?? "UTC";
  const day = pastDay(since, zone, new Date(io.now()));
  const handle = await accountOf(session, given);
  const found = await session.client.agentTurns(handle, {
    since: momentOn(day, 0, zone).toISOString(),
    ...(before === undefined ? {} : { before }),
    ...(limit === undefined ? {} : { limit: Number(limit) }),
  });
  answer(io, session, found, () =>
    formatTurns(found, lineToRun(`console agent turns ${handle} --since ${day}`)),
  );
  return EXIT.ok;
};

const agentMessagesUsage = (): string =>
  `Say where, as a wake's header names it after messenger: ${lineToRun("console agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>] [--full]")}`;

/**
 * How much of a message is read where the command says nothing of it, of the latest few
 * (`MESSAGES_UNLESS_SAID`): the beginning of a long one. An account that looks what was said last read twenty, whole, and
 * cut the answer itself, then read again for what it had cut off. What was written after a
 * moment is asked for as all of it, and is read as far as the source reads.
 */
const MESSAGE_CUT_AT = 600;

// What was said where a wake from the messenger was raised (ADR-0163): the latest messages of the
// conversation, or of the thread, that the wake's key names, read by the wake source the key
// begins with, with a secret of the account's own store, which nobody else reads. For the
// account itself, where a wake carried less than the agent needs, and before it answers where
// others may have answered meanwhile. What a source's line says is printed as it is, and what
// someone wrote behind `>`, a line each, so that no word of a message reads as a line.
const agentMessages = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    limit: { type: "string" },
    after: { type: "string" },
    full: { type: "boolean" },
  });
  const key = theOne(positionals, agentMessagesUsage());
  const named = /^([a-z][a-z0-9-]{0,39}):(.+)$/.exec(key);
  const source =
    named?.[1] === undefined ? undefined : ownRunnerModules({ user: "" }).wakeSources.get(named[1]);
  if (named?.[2] === undefined || source?.read === undefined) {
    throw misuse(
      `No wake source of this command reads ${key.includes(":") ? `what ${key.slice(0, key.indexOf(":"))} names` : "that"}. ${agentMessagesUsage()}`,
    );
  }
  const limit = text(values, "limit");
  if (limit !== undefined && !(Number.isSafeInteger(Number(limit)) && Number(limit) >= 1)) {
    throw misuse(`Not a number of messages: ${limit}`);
  }
  const after = text(values, "after");
  const session = await openOwn(io, values);
  const read = await source.read(await messengerHost(session, io, named[1] ?? ""), named[2], {
    ...(limit !== undefined
      ? { limit: Number(limit) }
      : after === undefined
        ? { limit: MESSAGES_UNLESS_SAID }
        : {}),
    ...(after === undefined ? {} : { after }),
    ...(on(values, "full") ? {} : { most: MESSAGE_CUT_AT }),
    line: lineToRun,
    now: io.now(),
    signal: AbortSignal.timeout(30_000),
  });
  if (!read.ok) {
    throw failed(
      read.why === "no_token"
        ? `Nothing was read: this account keeps no secret the ${named[1]} wake source reads a conversation with (no_token). The skill running-an-agent says which to keep.`
        : read.why === "not_a_conversation"
          ? `Nothing was read: ${named[2]} names no conversation as a wake of the ${named[1]} wake source does (not_a_conversation). ${agentMessagesUsage()}`
          : read.why === "not_a_moment"
            ? `Nothing was read: ${after} is the moment of no message, as a wake of the ${named[1]} wake source says one (not_a_moment).`
            : read.says !== undefined
              ? // The source's own sentence for it, with what the account can do.
                `Nothing was read (${read.why}): ${read.says}`
              : `Nothing was read: the messenger did not answer the ${named[1]} wake source with the conversation (${read.why}).`,
    );
  }
  answer(io, session, own("console agent messages", { key, parts: partsOf(read.parts) }), () =>
    partLines(read.parts),
  );
  return EXIT.ok;
};

/** Where what a wake source keeps is kept under the desk (ADR-0166): a source is named as a registry spells one, which is a file's name as it stands. */
const sourceKeptPath = (source: string): string =>
  workPath(`runner-kept-${source.replaceAll(/[^a-z0-9-]/g, "_")}.json`);

/**
 * What a wake source is handed for the account's own commands at a messenger: a secret of the
 * account's own store, which nobody else reads, the network, and who wrote a message, as the
 * console says it (ADR-0164); where it says nothing, the lines are as the messenger alone has
 * them. At the account's desk and in a checkout under it, what the source keeps besides, as the
 * runner last wrote it, which a command reads and writes back nowhere: a file that is not there
 * or does not read is none.
 */
const messengerHost = async (
  session: Session,
  io: CliIo,
  messenger: string,
): Promise<Pick<WakeHost, "secret" | "fetch" | "writers"> & Partial<Pick<WakeHost, "kept">>> => {
  const path = sourceKeptPath(messenger);
  const kept = keptBySourceOf(
    await (io.runner?.readNearest?.(path) ?? io.runner?.readText(path))?.catch(() => undefined),
  );
  return {
    // A secret the account does not keep is none, and the source says what it lacks.
    secret: async (name) => {
      try {
        return (await session.client.secret(name)).value;
      } catch (error) {
        if (error instanceof ApiError && error.code === "secret.not_found") {
          return undefined;
        }
        throw error;
      }
    },
    fetch: (url, init) => io.fetch(url, { ...init, headers: { ...init.headers } }),
    // As its runner asks: its own console, and of whom that one knows nobody for the others it
    // is a member of, but for those it has asked nothing (ADR-0394).
    writers: alsoElsewhere(
      async (accounts, signal) =>
        (await session.client.writers({ messenger, accounts: [...accounts] }, signal)).items,
      messenger,
      askingElsewhere(async () => {
        const others = (await otherConsolesOf(io, session.url)) ?? [];
        // Where its own word of them cannot be read, none is asked.
        const { items } = others.length === 0 ? { items: [] } : await session.client.listens("me");
        const off = new Set(
          items.flatMap((word) => (word.source === CONSOLES && word.off ? [word.place] : [])),
        );
        return others.filter((one) => !off.has(consolePlace(one.url)));
      }, io.now),
    ),
    ...(kept === undefined ? {} : { kept: new Map(kept) }),
  };
};

/** A wake's parts as `--json` prints them, each held to its keys. */
const partsOf = (parts: readonly WakePart[]) =>
  parts.map((part) =>
    own("console agent messages and console agent say, one part of what was written", part),
  );

/** A wake's parts as a command prints them: what a source's line says as it is, and what someone wrote behind `>`, a line each. */
const partLines = (parts: readonly WakePart[]): string =>
  parts.map((part) => ("says" in part ? part.says : quotedLines(part.words).join("\n"))).join("\n");

const agentSayUsage = (): string =>
  `Say where, as a wake's header names it after messenger, with your words on standard input, or with --again for the words a refusal kept: ${lineToRun("console agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--thread <name> [--private]] [--again]")}`;

/**
 * The line that sends next to a place, `to` with what follows it, as this one was given: with the thread it was to open,
 * where that is still to open, and with where the console is. Where a word of them has no
 * spelling every shell takes, the command without them, and the flags it wants named.
 */
function sayLine(to: string, values: Values, opens = true): string {
  const command = `console agent say ${to}`;
  const thread = opens ? text(values, "thread") : undefined;
  const secret = thread !== undefined && on(values, "private");
  const where = flagsToRun(command);
  const flags = [
    // In one word with its flag where it begins with a dash: apart, it reads as a flag itself.
    ...(thread === undefined
      ? []
      : thread.startsWith("-")
        ? [`--thread=${thread}`]
        : ["--thread", thread]),
    ...(secret ? ["--private"] : []),
    ...secretsNamed(values).flatMap((name) => ["--secret", name]),
  ];
  const names = [
    ...(thread === undefined ? [] : ["--thread"]),
    ...(secret ? ["--private"] : []),
    ...(secretsNamed(values).length === 0 ? [] : ["--secret"]),
    ...where.filter((_, index) => index % 2 === 0),
  ];
  return (
    commandLine(command, [...flags, ...where]) ??
    `${command} (with ${names.join(" and ")} as this command was given, quoted for your shell)`
  );
}

/**
 * Has the console look words through for a secret before a messenger is asked to send them
 * (ADR-0398): the console does not carry them, so nothing else would. What they hold is said by
 * its name, and nothing is sent: a thread's name, which everybody reads first, with the words
 * that open it. A secret named with `--secret` is let through to one member of
 * the console alone, in a direct conversation with them, and stands on the account's record; in
 * a channel or a group it is not, since somebody else reads there, or will. Answers whether one
 * was, since such words are kept nowhere on this machine, or the refusal where they do not go.
 */
const lookedThrough = async (
  session: Session,
  source: WakeSource,
  host: Awaited<ReturnType<typeof messengerHost>>,
  goes: string,
  texts: readonly string[],
  values: Values,
): Promise<{ readonly through: boolean } | { readonly refusal: string }> => {
  const { held } = await session.client.lookThroughWords({ texts: [...texts] });
  if (held.length === 0) {
    return { through: false };
  }
  const signal = AbortSignal.timeout(30_000);
  const readers = (await source.onlyReader?.(host, goes, { signal })) ?? [];
  const asked = readers.length === 0 ? [] : ((await host.writers?.(readers, signal)) ?? []);
  const reader = asked.find(({ member }) => member !== null)?.member;
  if (reader === undefined || reader === null) {
    return {
      refusal: `Nothing was sent: your words hold ${secretsSaid(held)}, and others than one member of the console may read it there. Take it out.`,
    };
  }
  const who = reader.login === null ? "the member there" : `@${reader.login}`;
  const secrets = secretsNamed(values);
  const left = held.filter(({ name }) => !secrets.includes(name));
  if (left.length > 0) {
    return {
      refusal: `Nothing was sent: your words hold ${secretsSaid(held)}. Take it out, or, where ${who} asked for it here, send it again with ${secretFlags(held)}.`,
    };
  }
  const again = await session.client.lookThroughWords({
    texts: [...texts],
    said: {
      secrets: [...secrets],
      place: source.name,
      ...(reader.login === null ? {} : { to: reader.login }),
    },
  });
  if (again.held.length > 0) {
    // Another secret came into the store between the two.
    return {
      refusal: `Nothing was sent: your words hold ${secretsSaid(again.held)}. Take it out.`,
    };
  }
  return { through: true };
};

/**
 * The wake sources at which a reply to a message leaves what follows its first message for
 * the conversation itself, so that the command keeps it marked where the sending stops
 * (ADR-0326): Discord's, where the first message alone is the reply. Read for one sentence
 * alone, the one that says with nothing kept how such words go, when nothing is left to read a
 * mark from; every rule of the words kept goes by the mark, whichever source wrote it.
 */
const ANSWER_LEAVES_A_REST: ReadonlySet<string> = new Set(["discord"]);

// Sends the account's words where a wake from the messenger was raised, as the account itself
// (ADR-0192): by the wake source the key begins with, with a secret of the account's own store.
// Told the last message the agent read there (--seen), the source checks at the moment of
// sending: where anyone else wrote there since, nothing is sent, and what was written is
// printed, with the whole line that sends after it; the command then ends with 1, so that
// nothing that follows it takes the words for sent. The words are read from standard input and
// never from an argument, where a shell would read them first. Words so refused are kept on
// this machine (ADR-0218), for the account and the place, until words of the account are sent
// there: the line printed sends the ones kept with --again, under the same check, and nobody
// writes them out a second time.
// Where a messenger takes the words as several messages and stops among them (ADR-0326), the
// command says how many stand and keeps what is left the same way: under the thread the sending
// opened, and otherwise under the place named, marked with where it goes where that is another
// place, the conversation itself after a reply to a message of it, so that nothing kept for
// another place is replaced. Words that come to stand in the place named itself take away what
// was kept to go there, what replies to its messages left among it: sent again, it would stand
// twice. A sending at a reply's own place, a second reply or a thread from the message, takes
// away what is kept under that place, what the reply left among it. The command cannot tell
// what a reply left, sent by hand, from other words, so the line of the sending says under
// which places the words it took away were kept, and under which they are kept still where
// the machine would not take them away; never the words. A thread is opened by a name
// (--thread) where the source opens one, and the answer names the place it made; never with
// what a reply left, which goes to the conversation as plain messages.
const agentSay = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    seen: { type: "string" },
    again: { type: "boolean" },
    thread: { type: "string" },
    private: { type: "boolean" },
  });
  const key = theOne(positionals, agentSayUsage());
  const named = SAY_KEY.exec(key);
  const source =
    named?.[1] === undefined ? undefined : ownRunnerModules({ user: "" }).wakeSources.get(named[1]);
  if (named?.[1] === undefined || named[2] === undefined || source?.say === undefined) {
    throw misuse(
      `No wake source of this command sends ${key.includes(":") ? `where ${key.slice(0, key.indexOf(":"))} names` : "there"}. ${agentSayUsage()}`,
    );
  }
  const seen = text(values, "seen");
  const again = on(values, "again");
  const thread = text(values, "thread");
  const secret = on(values, "private");
  if (secret && thread === undefined) {
    throw misuse(
      `--private goes with --thread: it opens a thread only its members read, under a conversation named alone. With your words on standard input: ${lineToRun(`console agent say ${key} --thread "<name>" --private`)}`,
    );
  }
  // Kept words go only where a check refused them, and under the check again, by the moment
  // the line names (ADR-0218): without one they would go unchecked, after whatever was written
  // there since.
  if (again && seen === undefined) {
    throw misuse(
      `--again sends the words kept under the same check, by the moment of the last message you read there, as the line the refusal printed names it: ${sayLine(`${key} --seen <moment> --again`, values)}\nWhat stands there, with each message's moment: ${lineToRun(`console agent messages ${key}`)}`,
    );
  }
  const sending = `${key}${seen === undefined ? "" : ` --seen ${seen}`}`;
  /** The conversation the place named is of, named whole: the place itself where it names one alone. */
  const inside = named[2].indexOf(":");
  const conversation = `${named[1]}:${inside === -1 ? named[2] : named[2].slice(0, inside)}`;
  // With --again the words are the ones kept, and standard input is read only as far as it is
  // there already: words piped beside it are a mistake, since one of the two would go unsent
  // unseen, and a terminal or a pipe nobody writes to is not waited for.
  const typed = again ? await (io.stdinSoFar ?? io.readStdin)() : await io.readStdin();
  if (again && typed.trim() !== "") {
    throw misuse(
      `Words are on standard input, and --again sends the words kept: say one of the two. The words kept, with nothing piped: ${sayLine(`${sending} --again`, values)}\nNew words, on standard input: ${sayLine(sending, values)}`,
    );
  }
  if (!again && typed.trim() === "") {
    throw misuse(`Nothing to send: there are no words on standard input. ${agentSayUsage()}`);
  }
  const session = await openOwn(io, values);
  // Kept for the account the command knows it acts as, a login it keeps, at this console and
  // this place: where it knows none, the environment's pair, it keeps nothing, and words are
  // piped again. The pair's account is whatever --account or a binding names, which nothing
  // checked against its token, so words are never kept under it.
  const store = io.unsent;
  const account = session.via === "login" ? session.account : undefined;
  const placeOf = (at: string) =>
    store === undefined || account === undefined
      ? undefined
      : { url: session.url, account, key: at };
  const place = placeOf(key);
  const kept =
    again && store !== undefined && place !== undefined
      ? await store.load(place).catch(() => {
          // Not known to be nothing, so never said to be: held by another program for a moment,
          // the words are there when it is asked again.
          throw failed(
            "What is kept on this machine could not be read just now, so nothing was sent: run the same line again, or pipe your words to it without --again.",
          );
        })
      : undefined;
  if (again && kept === undefined) {
    // Any words of the account's sent there take away what was kept, so nothing kept is never
    // said to be sent. What a reply left is taken away by words sent to its conversation too
    // (ADR-0326): said where the key names a place inside one, at a source whose reply leaves any.
    const orThere =
      ANSWER_LEAVES_A_REST.has(named[1]) && conversation !== key
        ? ` or, for what a reply left, to ${conversation} itself`
        : "";
    throw misuse(
      `Nothing is kept to send to ${key}: words are kept where a sending there was refused because another wrote since, or stopped among its messages, until words of yours are sent there${orThere}, or another sending there is refused. With your words on standard input: ${sayLine(sending, values)}`,
    );
  }
  // What a reply left goes to the conversation itself as plain messages: a thread opened with
  // it would hang under the conversation, where the place named says a message.
  if (kept?.to !== undefined && thread !== undefined) {
    throw misuse(
      `The words kept under ${key} are what a reply left: they go to ${named[1]}:${kept.to} itself as plain messages, so --again takes neither --thread nor --private with them. As they are: ${sayLine(`${sending} --again`, values, false)}`,
    );
  }
  const words = kept?.words ?? typed;
  // What a reply left goes to the conversation itself, as the mark kept with it says, which
  // the store holds to the conversation of the place it is kept under: the reply stands, and
  // what follows it answers nobody a second time.
  const goes = kept?.to ?? named[2];
  /** The place this sending writes to, named whole. */
  const sentTo = `${named[1]}:${goes}`;
  const host = await messengerHost(session, io, named[1]);
  /**
   * That words which should be gone are kept still, where the machine would not take them away,
   * or may be, where it could not read what it keeps: that is known of the place named alone.
   */
  const staleSaid = (stale: readonly string[], unread: boolean): string =>
    stale.length === 0
      ? ""
      : unread
        ? `What is kept on this machine could not be read: words kept for ${stale.join(" and ")} may be kept still. Send none there with --again until another sending there is refused.`
        : `The words kept ${stale.length === 1 && stale[0] === key ? `for ${key}` : `under ${stale.join(" and ")}`} could not be taken away on this machine: send none there with --again until another sending there is refused.`;
  /**
   * Takes away what is kept for the place where words given with this command were refused
   * there and are not kept themselves: it is of before them, and `--again` is to send what was
   * refused last or nothing. The words `--again` was to send stay, as after every refusal.
   */
  const givenUp = async (): Promise<UnsentGone> =>
    kept !== undefined || store === undefined || place === undefined
      ? NOTHING_GONE
      : await store.sent(place, { alone: true });
  // Words that carry a secret on purpose are printed in no line and kept in no file: what the
  // machine keeps for the place is taken away as ever, and nothing takes its room.
  const texts = thread === undefined ? [words] : [words, thread];
  const looked = await lookedThrough(session, source, host, goes, texts, values);
  if ("refusal" in looked) {
    const gone = await givenUp();
    const stale = staleSaid(gone.kept, gone.unread === true);
    throw failed(`${looked.refusal}${stale === "" ? "" : ` ${stale}`}`);
  }
  const keepsWords = !looked.through;
  const said = await source.say(host, goes, {
    words,
    ...(seen === undefined ? {} : { seen }),
    ...(thread === undefined ? {} : { thread }),
    ...(secret ? { private: true } : {}),
    line: lineToRun,
    now: io.now(),
    signal: AbortSignal.timeout(60_000),
  });
  /** What the source says beside its answer, a line each. */
  const noted = (notes: readonly string[] | undefined): string =>
    (notes ?? []).map((note) => `\n${note}.`).join("");
  /**
   * The places whose kept words a sending took away though they were to go elsewhere than its
   * own words went. What a reply left goes to the conversation and not where it is kept
   * (ADR-0326), under another place or the place named itself; and where the words went
   * `elsewhere`, into a thread opened under the place, so it is of all that was kept there.
   * Never the place named where its kept words are what this sending sent.
   */
  const takenOf = (gone: UnsentGone, elsewhere: boolean): readonly string[] =>
    (elsewhere ? gone.took : gone.marked).filter((one) => kept === undefined || one !== key);
  /**
   * That such words went with this sending, by the place and never by the words: the command
   * cannot tell what a reply left, sent by hand, from other words, so it says what each comes
   * to. First what holds as a rule, that this sending was those words, as they were or, where
   * a filter refused them, written otherwise as the command asked: nothing of them is left to
   * send, or nothing `else` where this sending stopped among its messages, which the answer
   * says itself. An agent that read of other words alone took its own for such, and sent the
   * rest a second time. What is kept under the conversation itself is never what a reply left.
   */
  const takenSaid = (taken: readonly string[], stopped = false): string => {
    if (taken.length === 0) {
      return "";
    }
    const nothing = stopped ? "nothing else" : "nothing";
    const [were, what] = taken.includes(conversation)
      ? [
          "those words",
          `${nothing} of them is left to send; if it was about something else, send them`,
        ]
      : taken.length === 1
        ? [
            "the rest of that reply",
            `${nothing} of it is left to send; if it was about something else, send that rest`,
          ]
        : [
            "the rest of one of those replies",
            `${nothing} of that one is left to send; send the rest of any other`,
          ];
    return `The words kept under ${taken.join(" and ")} before this sending are taken away. If this sending was ${were}, written otherwise or not, ${what} to ${conversation} on standard input.`;
  };
  /** Both for a program: `taken` and `stale`, each where there is any. */
  const goneOf = (taken: readonly string[], stale: readonly string[]) => ({
    ...(taken.length === 0 ? {} : { taken }),
    ...(stale.length === 0 ? {} : { stale }),
  });
  if (said.sent) {
    // Sent: what was kept for the place is of before, whichever words went. Where they went
    // to the place itself, so is what replies left to go there (ADR-0326); where into a thread
    // this sending opened under it, what is kept under the place alone.
    const gone =
      store === undefined || place === undefined
        ? NOTHING_GONE
        : await store.sent(place, { alone: thread !== undefined });
    // The place the source made by opening a thread, named whole, as the next line names it.
    const opened = said.place === undefined ? undefined : `${named[1]}:${said.place}`;
    const taken = takenOf(gone, opened !== undefined && opened !== key);
    const beside = [takenSaid(taken), staleSaid(gone.kept, gone.unread === true)]
      .filter((line) => line !== "")
      .map((line) => `\n${line}`)
      .join("");
    const from =
      kept === undefined
        ? ""
        : ` the words kept at ${moment(kept.keptAt)}${sentTo === key ? "" : ` under ${key}`}`;
    const as =
      said.parts === undefined
        ? `as the message ${said.message}`
        : `as ${said.parts} messages, the last the message ${said.message}`;
    answer(
      io,
      session,
      own("console agent say, sent", {
        key,
        sent: true,
        message: said.message,
        ...(said.parts === undefined ? {} : { parts: said.parts }),
        ...(opened === undefined ? {} : { place: opened }),
        // Where the words went, where that is not the place named: after an answer.
        ...(sentTo === key ? {} : { to: sentTo }),
        ...(said.notes === undefined ? {} : { notes: said.notes }),
        ...(said.crossed === undefined ? {} : { crossed: partsOf(said.crossed) }),
        ...goneOf(taken, gone.kept),
      }),
      () =>
        `${opened === undefined ? `Sent to ${sentTo}${from}` : `Opened the thread ${opened} and sent there${from}`}, ${as}.${noted(said.notes)}${said.crossed === undefined ? "" : `\n${partLines(said.crossed)}`}${beside}`,
    );
    return EXIT.ok;
  }
  if ("since" in said) {
    // Kept in the room of what was kept for the place: words sent with --again and refused
    // again are the ones kept already.
    const keeps =
      kept !== undefined ||
      (keepsWords &&
        store !== undefined &&
        place !== undefined &&
        (await store.save(place, { words, keptAt: new Date(io.now()).toISOString() })));
    const gone = keeps ? NOTHING_GONE : await givenUp();
    const stale = staleSaid(gone.kept, gone.unread === true);
    const next = `${key} --seen ${said.seen}`;
    const held = {
      key,
      sent: false,
      since: partsOf(said.since),
      seen: said.seen,
      ...(gone.kept.length === 0 ? {} : { stale: gone.kept }),
    };
    answer(io, session, own("console agent say, not sent for what was written since", held), () =>
      keeps
        ? `${partLines(said.since)}\nJudge again whether your answer is still needed. Your words are kept on this machine until words of yours are sent there${kept?.to === undefined ? "" : ` or to ${sentTo} itself`}, or another sending there is refused. To send them after these, as they are:\n${sayLine(`${next} --again`, values)}`
        : `${partLines(said.since)}\n${stale === "" ? "" : `${stale}\n`}Judge again whether your answer is still needed. To send it after these, with your words on standard input again:\n${sayLine(next, values)}`,
    );
    return EXIT.failed;
  }
  if (said.stands !== undefined) {
    // Some of the words stand, or the thread they were to stand in does. Where the sending
    // opened a thread, what is left is kept under the thread. Otherwise it is kept under the
    // place named, marked with where it goes where that is another place, the conversation
    // itself after a reply (ADR-0326), so that nothing kept for that place is replaced.
    const stands = said.stands;
    const goesNext = stands.place ?? goes;
    const there = `${named[1]}:${goesNext}`;
    const under = thread !== undefined && stands.place !== undefined ? there : key;
    const rest = {
      key: under,
      words: stands.rest,
      keptAt: new Date(io.now()).toISOString(),
      ...(under === there ? {} : { to: goesNext }),
    };
    // In the writing that keeps what is left, what was kept to go where this sending went is
    // taken away: it is of before where words of this sending stand, what is left has its room
    // where both are kept under the place named, and the words --again sent are the ones kept
    // there. Other words kept there stay beside a thread opened under the place in which none of
    // these stands: they stand nowhere either.
    const gone =
      store === undefined || place === undefined
        ? NOTHING_GONE
        : stands.parts > 0 || kept !== undefined || under === key
          ? await store.sent(place, {
              alone: thread !== undefined,
              ...(keepsWords ? { rest } : {}),
            })
          : {
              ...NOTHING_GONE,
              saved: keepsWords && (await store.save({ ...place, key: under }, rest)),
            };
    // Neither came through and none of the words stands: what is kept under the place named is
    // kept rightly, and is not to be gone. With --again it is the one copy of the words sent.
    const stays = !gone.saved && stands.parts === 0;
    /** The words --again sent are where they were kept, and no other command took them since. */
    const asWas = stays && kept !== undefined && gone.kept.includes(key);
    /** They are kept still for the place named, where the thread it opened is another. */
    const still = asWas && under !== key;
    // What is left is kept: anew, or still, where the thread has the place named for its own
    // and the words --again sent are kept there as they were, to go into the thread now.
    const keeps = gone.saved || (asWas && !still);
    const taken = takenOf(gone, under !== key);
    const stale = stays ? [] : gone.kept;
    const beside = [takenSaid(taken, true), staleSaid(stale, gone.unread === true)]
      .filter((line) => line !== "")
      .map((line) => `${line}\n`)
      .join("");
    /** Whether what is kept goes elsewhere than the place it is kept under names. */
    const marked = keeps && under !== there;
    // No thread is opened by the next line: where one was asked for, it stands already. What
    // is kept is sent by the place it is kept under; words on standard input go where the
    // rest goes.
    const next = `${keeps ? under : there} --seen ${stands.seen}`;
    const which = stands.parts === 0 ? "first" : "next";
    const stood =
      stands.parts === 0
        ? `The thread ${there} was opened${said.unknown === true ? "" : ", and none of your words stand in it"}`
        : `Sent in part: ${stands.parts} of the ${stands.of} messages ${kept === undefined ? "your words" : "the words kept"} go as ${stands.parts === 1 ? "stands" : "stand"} at ${there}, the last the message ${stands.seen}`;
    // Where the rest is not kept, or is to be written otherwise, the agent cuts its own words,
    // which are never printed back (ADR-0218): by how many characters of them stand, where it
    // gave them with this command. The words --again sent are the ones kept, the rest of what
    // it gave before, and a count of those read as one of its own has it send words that stand
    // a second time: there the line that reads the place says it, from the moment the sending
    // was checked by, which is before the first of its messages.
    const cuts = stands.parts > 0 && (!keeps || stands.otherwise === true);
    const reads = cuts && kept !== undefined;
    // Read for how far the words went, the messages are read whole: cut, none shows its end.
    const readFrom = (after: string | undefined): string =>
      lineToRun(`console agent messages ${there} --after ${after}${reads ? " --full" : ""}`);
    const why =
      said.unknown === true
        ? `It is not known whether the ${which} was sent: the messenger gave the ${named[1]} wake source no answer to read (${said.why}), and it may stand there. Read what stands there before you send again:\n${readFrom(reads ? seen : stands.seen)}`
        : `The ${which} was not sent (${said.why})${said.says === undefined ? "." : `: ${said.says}`}`;
    // Beside a message nothing is known of, the count is of what is known to stand: the next
    // may stand too, and words cut after the count would then be sent twice. The line that
    // reads the place is printed there already.
    const cut = reads
      ? said.unknown === true
        ? ""
        : `What stands there says how far your words went:\n${readFrom(seen)}\n`
      : !cuts || stands.chars === undefined
        ? ""
        : said.unknown === true
          ? `At least the first ${stands.chars.toLocaleString("en-US")} characters of the words sent stand: whether the message after them stands too is known only once the place is read, and what is left begins after whatever stands. `
          : `The ${stands.parts === 1 ? "message that stands holds" : "messages that stand hold"} the first ${stands.chars.toLocaleString("en-US")} characters of the words sent: what is left begins after them. `;
    // Said with where --again sends them, and that they stay: the line below takes words on
    // standard input, after which --again there would send them a second time.
    const stillSaid = still
      ? `Your words are kept still under ${key}, where --again sends them to that place itself, not into the thread; sent on standard input, they stay kept there too. `
      : "";
    const then =
      said.unknown === true
        ? keeps
          ? marked
            ? `What was not known to be sent, and what follows it, goes to ${there} itself, after your reply. It is kept on this machine, under the place you named, until words of yours are sent there or to that conversation, or another sending there is refused. Where it does not stand in that conversation, the line below sends it as it is:\n${sayLine(`${next} --again`, values, false)}\nWhere it does, send what is left of your words to that conversation on standard input, by the moment of the last message that stands.`
            : `What was not known to be sent, and what follows it, is kept on this machine. Where it does not stand there, send it as it is:\n${sayLine(`${next} --again`, values, false)}\nWhere it does, send what is left of your words on standard input, by the moment of the last message that stands.`
          : `${stillSaid}${cut}Send what is left of your words on standard input, by the moment of the last message that stands:\n${sayLine(`${there} --seen <moment>`, values, false)}`
        : stands.otherwise === true
          ? // Refused for what they say: never the line that sends the same words again.
            `${keeps ? "The words not sent, kept on this machine as you sent them," : `${stillSaid}As they are, the words not sent`} would be refused again. ${cut}Write what is left otherwise, and send it on standard input:\n${sayLine(`${there} --seen ${stands.seen}`, values, false)}`
          : keeps
            ? marked
              ? `The words not sent go to ${there} itself, after your reply. They are kept on this machine, under the place you named, until words of yours are sent there or to that conversation, or another sending there is refused. The line below sends them as they are:\n${sayLine(`${next} --again`, values, false)}`
              : `The words not sent are kept on this machine until words of yours are sent there, or another sending there is refused. To send them after what stands, as they are:\n${sayLine(`${next} --again`, values, false)}`
            : `${stillSaid}${cut}To send what is left of your words after what stands, on standard input:\n${sayLine(next, values, false)}`;
    answer(
      io,
      session,
      own("console agent say, sent in part", {
        key,
        sent: false,
        why: said.why,
        ...(said.unknown === true ? { unknown: true } : {}),
        stands: own("console agent say, sent in part, its stands", {
          parts: stands.parts,
          of: stands.of,
          seen: stands.seen,
          place: there,
          // Of the words given with this command alone: a program never gave those kept.
          ...(stands.chars === undefined || kept !== undefined ? {} : { chars: stands.chars }),
          ...(stands.otherwise === true ? { otherwise: true } : {}),
          // Whether what is left is kept on this machine for --again there, under which place
          // where that is not the one it stands in, and where else the words are kept still.
          kept: keeps,
          ...(marked ? { under } : {}),
          ...(still ? { still: key } : {}),
        }),
        ...(said.notes === undefined ? {} : { notes: said.notes }),
        ...(said.crossed === undefined ? {} : { crossed: partsOf(said.crossed) }),
        ...goneOf(taken, stale),
      }),
      () =>
        `${stood}. ${why}${noted(said.notes)}${said.crossed === undefined ? "" : `\n${partLines(said.crossed)}`}\n${beside}${then}`,
    );
    return EXIT.failed;
  }
  if (said.unknown === true) {
    // Asked to send, the messenger gave no answer to read: sending again unseen sends twice.
    throw failed(
      `It is not known whether it was sent: the messenger gave the ${named[1]} wake source no answer to read (${said.why}), and your words may stand there. ${
        said.says ??
        `Read what stands there before you send again:\n${lineToRun(`console agent messages ${sentTo}${seen === undefined ? "" : ` --after ${seen}`}`)}`
      }`,
    );
  }
  // Whose words a refusal speaks of, and that they are not gone: --again took none on standard
  // input, and what is left of a reply, taken for the whole of it and said otherwise as a filter
  // asks, would have the beginning stand twice.
  const whose =
    kept === undefined
      ? ""
      : ` The words are ${kept.to === undefined ? "those" : `what is left of your reply, for ${sentTo} itself,`} kept under ${key}, and are kept there still.`;
  const nothing =
    said.why === "no_token" && said.says === undefined
      ? `Nothing was sent: this account keeps no secret the ${named[1]} wake source sends with (no_token). The skill running-an-agent says which to keep.`
      : said.why === "not_a_conversation"
        ? `Nothing was sent: ${named[2]} names no conversation as a wake of the ${named[1]} wake source does (not_a_conversation). ${agentSayUsage()}`
        : said.why === "not_a_moment"
          ? `Nothing was sent: ${seen} is the moment of no message, as a wake of the ${named[1]} wake source says one (not_a_moment).`
          : said.why === "no_words" && said.says === undefined
            ? `Nothing was sent: there are no words on standard input (no_words). ${agentSayUsage()}`
            : said.says !== undefined
              ? // The source's own sentence for it, with what the account can do.
                `Nothing was sent (${said.why}): ${said.says}`
              : said.why === "too_long"
                ? `Nothing was sent: the words are more than one message of the ${named[1]} wake source carries (too_long). Send them in parts, or as a file.`
                : `Nothing was sent: the messenger answered the ${named[1]} wake source with ${said.why}.`;
  throw failed(`${nothing}${whose}`);
};

const agentSettingsUsage = (): string =>
  `Say whose, and what to change: ${lineToRun("console agent settings [<handle>] [--set <key>=<value>]... [--default <key>]...")}  A key is driver, wake, conversation, status, gather, cloud, runs, costs or secrets, or a word under one, as gather.outsiders.day or secrets.env.<variable>.`;

/** A setting's value as a line prints it: a list with commas, a name as it is. */
const settingWord = (value: unknown): string =>
  Array.isArray(value) ? value.map(String).join(", ") : String(value);

/**
 * The settings a line a word, each under the path that changes it, and the keys left at their
 * default in one line; then what is not read of them, and that no runner took its desk's file
 * into them yet, where either is so: what stands above is then not all the account runs by.
 * The members `costs` names are said by what the command takes one by, whoever reads it.
 */
export function formatSettings(kept: RestAgentSettings): string {
  const lines: string[] = [];
  const under = (path: string, value: unknown): void => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [name, inner] of Object.entries(value)) {
        under(`${path}.${name}`, inner);
      }
    } else if (value !== undefined) {
      lines.push(`${path}: ${settingWord(value)}`);
    }
  };
  const left: string[] = [];
  for (const key of AGENT_SETTING_KEYS) {
    if (kept.settings[key] === undefined) {
      left.push(key);
    } else if (key === "costs" && Array.isArray(kept.settings.costs)) {
      const names = kept.settings.costs.map((id) => {
        const member = kept.costMembers.find((one) => one.id === id);
        return member === undefined
          ? id
          : `${calledOf(member)}${member.answers ? "" : " (answers nothing now: left, or reports to it)"}`;
      });
      lines.push(`costs: ${names.join(", ")}, beside its supervisors`);
    } else {
      under(key, kept.settings[key]);
    }
  }
  return [
    ...lines,
    ...(left.length === 0 ? [] : [`at the default: ${left.join(", ")}`]),
    ...(kept.notRead.length === 0
      ? []
      : [
          `written by a later version, not read here and kept as it stands: ${kept.notRead.join(", ")}`,
        ]),
    ...(kept.moved
      ? []
      : [
          "not handed over yet: until the account's runner starts on 0.9, the runner.json on its desk counts. What is said here by then stands, and the rest is taken over from the file",
        ]),
  ].join("\n");
}

/**
 * A change with the members it names by their ids: by a login or a handle as everywhere, a login
 * first for a bare word (`personOf`), or by an id as it is. Those `costs` names already are found
 * among them too, since whoever takes one off may see them by no other rule.
 */
async function withMembers(
  session: Session,
  said: readonly SettingSaid[],
  { costMembers }: RestAgentSettings,
): Promise<readonly SettingSaid[]> {
  const ids = new Map<string, string>();
  for (const word of said.flatMap(membersSaid)) {
    const { name, handleOnly } = nameGiven(word);
    const spelled = name.toLowerCase();
    const byLogin = costMembers.find((one) => !handleOnly && one.login.toLowerCase() === spelled);
    const byHandle = costMembers.find((one) => one.handle === spelled);
    const id = ID.test(word)
      ? word
      : byLogin !== undefined
        ? byLogin.id
        : byHandle === undefined
          ? await personIdOf(session, word)
          : ((handleOnly ? undefined : await session.client.findPerson(name)) ?? byHandle).id;
    if (typeof id === "string") {
      ids.set(word, id);
    }
  }
  return said.map((one) => withMemberIds(one, (named) => ids.get(named) ?? named));
}

/** The key a word of the settings is of. */
const keyOf = ({ path }: Pick<SettingSaid, "path">): string => path.split(".")[0] ?? path;

/** Whether a word is the account's supervisors' to say, and not its own. */
const isSupervised = (one: SettingSaid): boolean =>
  !maySetSetting("account", keyOf(one) as AgentSettingKey);

/**
 * What the account itself is answered where it changes what its supervisors alone may (ADR-0418):
 * the address of its own page with the change filled in, which a supervisor saves there. The
 * console keeps nothing of it, and the page says what it asks and nothing of who asked. What
 * comes to nothing else than holds (`changes`) is asked of nobody. `me` is asked only on this
 * refusal.
 */
async function askedOfSupervisors(
  session: Session,
  said: readonly SettingSaid[],
  changes: readonly SupervisedChange[],
): Promise<CliExit | undefined> {
  const handle = (await answeredOrNothing(session.client.me()))?.person?.handle;
  if (typeof handle !== "string") {
    return undefined;
  }
  const theirs = said.filter(isSupervised);
  const open = theirs.filter((one) => changes.some((change) => keyOf(change) === keyOf(one)));
  const own = said.filter((one) => !theirs.includes(one));
  const again =
    own.length === 0
      ? ""
      : ` What is yours of it, ${own.map((one) => one.path).join(", ")}, say again by itself.`;
  const keys = (words: readonly SettingSaid[]) => [...new Set(words.map(keyOf))].join(", ");
  return failed(
    open.length === 0
      ? `Nothing was changed. A supervisor's to say, and so already: ${keys(theirs)}.${again}`
      : `Nothing was changed. A supervisor's to say: ${keys(open)}. Send one of yours this address, whoever asked you: it opens your settings with the change filled in, and saving it there makes it.${again}\n${session.url}${agentSettingsHref(handle, open)}`,
  );
}

// An agent account's settings (ADR-0385): what the console keeps of how the account runs,
// read by the account and its supervisors and changed by either, each for the keys that are
// theirs to say, which the console decides. A change names a key, or a word under one, and
// the command sends the key whole, as it stands with that word changed.
const agentSettings = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    set: { type: "string", multiple: true },
    default: { type: "string", multiple: true },
  });
  if (positionals.length > 1) {
    throw misuse(agentSettingsUsage());
  }
  const given = positionals[0] ?? "me";
  // What is put back goes before what is set: a key put back and set in one line begins anew.
  const typed: readonly SettingSaid[] = [
    ...texts(values, "default").map((word) => ({ path: word.trim(), value: undefined })),
    ...texts(values, "set").map((word) => {
      const said = settingSaidOf(word);
      const [path = "", ...value] = word.split("=");
      if (said === undefined && (path.trim() === "" || value.join("=").trim() === "")) {
        throw misuse(
          `Not a setting: ${word}. Say the key and what it is to be, as --set driver=codex or --set gather.every=30; put one back with --default <key>.`,
        );
      }
      return said ?? { path: path.trim(), value: value.join("=") };
    }),
  ];
  for (const one of typed) {
    if (!isSettingPath(one.path)) {
      throw misuse(`No setting is called ${one.path}. ${agentSettingsUsage()}`);
    }
  }
  const session = await openAbout(io, values, given);
  const handle = await accountOf(session, given);
  let kept = await session.client.agentSettings(handle);
  if (typed.length === 0) {
    answer(io, session, kept, () => formatSettings(kept));
    return EXIT.ok;
  }
  // Members are said as everywhere, by a login or a handle, and kept by what never changes.
  const said = await withMembers(session, typed, kept);
  // One word under a key is sent as the whole key, made of what was read of it: where some of
  // it was not, that would be written over without a word. The key said whole is.
  const whole = new Set<string>();
  for (const one of said) {
    const key = one.path.split(".")[0] ?? one.path;
    const over = unreadUnder(kept, key);
    if (one.path === key) {
      whole.add(key);
    } else if (over.length > 0 && !whole.has(key)) {
      throw failed(
        `${over.join(", ")} in the settings is written by a later version and not read here, and a change of ${one.path} alone would write over it. Change it with a command of that version, or say all of ${key}, as --set ${key}=<its words as JSON>, or put it back with --default ${key} first.`,
      );
    }
  }
  // One put on a list, or taken off, is laid on what stands: where somebody else changed the
  // settings since they were read, they are read again and it is laid on that.
  let answered: RestAgentSettings;
  for (let tries = 1; ; tries += 1) {
    const laid = settingsLaid(kept, said);
    if ("refused" in laid) {
      // As it was typed, and not by the ids it was sent as.
      const { path, value } = typed[said.indexOf(laid.refused)] ?? laid.refused;
      throw misuse(
        `${path} does not take ${value ?? "that"}: ${laid.why}. console help agent settings says what each key takes.`,
      );
    }
    try {
      answered = await session.client.setAgentSettings(handle, {
        settings: laid.change,
        revision: kept.revision,
      });
      break;
    } catch (error) {
      if (error instanceof ApiError && error.code === "agent.setting_supervised") {
        // Of a setting not read here nothing is known to be so: the console's own refusal stands.
        if (said.some((one) => isSupervised(one) && unreadUnder(kept, keyOf(one)).length > 0)) {
          throw error;
        }
        const changes = supervisedChanges(kept.settings, laid.settings);
        if (changes.length === 0 && said.every(isSupervised)) {
          answered = kept;
          break;
        }
        throw (await askedOfSupervisors(session, said, changes)) ?? error;
      }
      if (
        !(error instanceof ApiError && error.code === "agent.settings_changed") ||
        tries === 3 ||
        !said.every(isLaidOnWhatStands)
      ) {
        throw error;
      }
      kept = await session.client.agentSettings(handle);
    }
  }
  answer(io, session, answered, () =>
    [
      formatSettings(answered),
      answered.revision === kept.revision
        ? "Nothing changed: they were so already."
        : `Changed. The account's runner takes them with its next heartbeat, within half a minute, and begins again with them once no turn is under way${said.some((one) => one.path === "driver") ? ": under another driver with a new conversation, and only where that product answers on its machine" : ""}.`,
    ].join("\n"),
  );
  return EXIT.ok;
};

const agentMoveUsage = (): string =>
  `Say whom and where to: ${lineToRun("console agent move <handle> --to cloud|machine")}. An account that was asked to move gets ready with ${lineToRun("console agent move me --prepare")}, at its desk.`;

/** What is missing where an account goes, and what brings it about, by what `agent-move.ts` calls it. */
const moveLackLine = (
  need: string,
  of: { readonly driver: string; readonly page: string; readonly handle: string },
): string => {
  const words: Readonly<Record<MoveNeed, string>> = {
    hosting: "no accounts run at this console itself: whoever operates it starts its runner role",
    sign_in: `no sign-in of its product is linked, or it is out: whoever supervises it links one, signed in at ${of.page}`,
    place:
      of.driver === "claude-cloud"
        ? `no session is named: begin one at the product's page, as ${of.page} says, and name it with --session where its agent does not`
        : `no environment is named: one is made at the product's page, as ${of.page} says, and its id said with --environment`,
    login: `it has no login, and a machine's command signs in with one: an administrator gives it one with ${lineToRun(`console agent ${of.handle} --login <login>`)}`,
    machine: `no runner of it stands by on a machine: ${lineToRun(`console agent invite ${of.handle}`)} leads one to it`,
  };
  return Object.hasOwn(words, need) ? words[need as MoveNeed] : need;
};

/** Where an account goes, in words. */
const MOVES_TO: Readonly<Record<AgentMoveTo, string>> = {
  cloud: "its product's cloud",
  machine: "a machine",
};

/** How it stands with a move that was asked for, for whoever supervises the account. */
function moveLines(
  handle: string,
  move: RestAgentMove | null,
  at: { readonly page: string },
): readonly string[] {
  if (move === null) {
    return [`Nobody asks @${handle} to move.`];
  }
  const listed = (title: string, lines: readonly string[]): readonly string[] =>
    lines.length === 0 ? [] : [title, ...lines.map((line) => `  - ${line}`)];
  const { stands, askedBy, to } = move;
  const there = `${MOVES_TO[to]}, with the driver ${move.driver}`;
  const asked = `Asked by ${calledOf(askedBy)} at ${moment(move.askedAt)}.`;
  const brought = [
    ...listed("It brought:", move.brought),
    ...listed("This stays behind:", move.stays),
  ];
  if (stands === "moved") {
    return [
      `@${handle} moved to ${there}${move.movedAt === null ? "" : ` at ${moment(move.movedAt)}`}. ${asked}`,
      ...listed("Asked for, and nobody saw to it before it moved:", move.needs),
      ...brought,
    ];
  }
  const word = lineToRun(`console agent move ${handle}`);
  return [
    `@${handle} is to move to ${there}. ${asked}`,
    ...(stands === "help"
      ? [
          ...listed("It cannot do this by itself:", move.needs),
          `Once that is seen to: ${word} --to ${to}`,
        ]
      : stands === "ready"
        ? [
            move.waits.length === 0
              ? "It is ready, and moves in a moment."
              : "It is ready, and moves by itself once nothing is missing there.",
          ]
        : [
            move.saidAt === null
              ? "It gets ready by itself, and says what it needs a hand with."
              : `It worked on after it said that it is ready, and looks again before it goes: nothing was looked at since ${moment(move.saidAt)}.`,
          ]),
    ...listed(
      "Missing there still:",
      move.waits.map((need) => moveLackLine(need, { driver: move.driver, handle, ...at })),
    ),
    ...brought,
    ...(stands === "ready" && move.waits.length === 0
      ? []
      : [
          `At once, without what it has not brought along: ${word} --to ${to} --now. Called off: ${word} --off`,
        ]),
  ];
}

/** What a change says other than the settings do, each by its name as they have it and what it becomes. */
const movedKeys = (
  settings: AgentSettings,
  change: NonNullable<ReturnType<typeof moveChange>>,
): readonly string[] => [
  ...(change.driver === (settings.driver ?? "claude") ? [] : [`driver ${change.driver}`]),
  ...(change.cloud === undefined
    ? []
    : (["environment", "session", "repository"] as const).flatMap((key) => {
        const [was, is] = [settings.cloud?.[key], change.cloud?.[key]];
        return was === is ? [] : [`cloud.${key} ${is ?? "of none"}`];
      })),
];

/** Where no sign-in was to be put into the account's store. */
const NOTHING_KEPT: KeptInStore = { kept: [], renewed: [], not: [] };

/** What the account itself says of its move, and nobody for it. */
const OF_ITS_MOVE = ["prepare", "ready", "needs", "brought", "stays", "anyway"] as const;

// An agent account moved between a machine and its product's cloud (ADR-0392). A supervisor asks
// once: the account gets ready by itself, at its desk and with what is beside this function, and
// the console moves it once it said so and its place there is made; or at once, with --now, by
// one change of its settings, so that no runner works by half of them.
const agentMove = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    to: { type: "string" },
    driver: { type: "string" },
    environment: { type: "string" },
    session: { type: "string" },
    repository: { type: "string" },
    now: { type: "boolean" },
    off: { type: "boolean" },
    prepare: { type: "boolean" },
    ready: { type: "boolean" },
    needs: { type: "string", multiple: true },
    brought: { type: "string", multiple: true },
    stays: { type: "string", multiple: true },
    anyway: { type: "boolean" },
  });
  const said = text(values, "to");
  const to = AGENT_MOVES.find((where) => where === said);
  const itsOwn = OF_ITS_MOVE.some((flag) => values[flag] !== undefined);
  const placed = (["driver", "environment", "session", "repository"] as const).filter(
    (flag) => text(values, flag) !== undefined,
  );
  if (
    positionals.length > 1 ||
    (said !== undefined && to === undefined) ||
    (to === undefined && (placed.length > 0 || on(values, "now"))) ||
    (on(values, "off") && (to !== undefined || itsOwn)) ||
    (on(values, "now") && itsOwn)
  ) {
    throw misuse(agentMoveUsage());
  }
  const session = await openAbout(io, values, positionals[0] ?? "me");
  const handle = await ownOrNamedAccountOf(session, positionals[0] ?? "me");
  const { person } = await session.client.me();
  const itself = person?.kind === "agent" && person.handle === handle;
  if (itsOwn) {
    if (!itself) {
      throw failed(
        `Only the account itself gets ready, at its desk, with ${OF_ITS_MOVE.map((flag) => `--${flag}`).join(", ")}. Have it asked: ${lineToRun(`console agent move ${handle} --to cloud|machine`)}`,
      );
    }
    return await movePrepared(io, session, { handle, to, values });
  }
  if (itself && (to !== undefined || on(values, "off"))) {
    throw failed(
      `Where an account runs is for a supervisor of it to say. What you get ready before a move: ${lineToRun("console agent move me --prepare")}`,
    );
  }
  const page = `${session.url}${agentHref(handle, "cloud")}`;
  const answered = (
    move: RestAgentMove | null,
    moved: boolean,
    lines: readonly string[],
  ): number => {
    answer(io, session, own("console agent move", { handle, move, moved }), () => lines.join("\n"));
    return EXIT.ok;
  };
  if (to === undefined) {
    const { move } = on(values, "off")
      ? await session.client.callOffAgentMove(handle)
      : await session.client.agentMove(handle);
    return answered(move, false, [
      ...moveLines(handle, move, { page }),
      ...(itself && move !== null && move.stands !== "moved"
        ? [`Get ready: ${lineToRun("console agent move me --prepare")}`]
        : []),
    ]);
  }
  const cloud = Object.fromEntries(
    placed.filter((flag) => flag !== "driver").map((flag) => [flag, text(values, flag) ?? ""]),
  );
  if (to === "machine" && Object.keys(cloud).length > 0) {
    throw misuse(
      "--environment, --session and --repository say where the product works in the cloud: a move to a machine takes none.",
    );
  }
  const kept = await session.client.agentSettings(handle);
  const change = moveChange(kept.settings, to, { driver: text(values, "driver"), cloud });
  if (change === undefined) {
    throw misuse(
      `${text(values, "driver") ?? kept.settings.driver ?? "The product"} works on a machine alone: say with --driver which product the account is to run in the cloud, ${HOSTED_DRIVERS.join(" or ")}.`,
    );
  }
  const read = restAgentSettingsInputSchema.safeParse({ settings: change });
  if (!read.success) {
    const issue = read.error.issues[0];
    throw misuse(`${issue?.path.slice(1).join(".") ?? "It"}: ${issue?.message ?? "does not read"}`);
  }
  const { driver } = change;
  /** Whether its runner is there as it is: another place or product is then all that changes. */
  const already = (kept.settings.runs === "hosted") === (to === "cloud");
  if (!already && !on(values, "now")) {
    // Its place is named first, where it is: the account goes there once it is ready.
    const names = Object.keys(cloud).length > 0;
    const { move: stands } = names ? await session.client.agentMove(handle) : { move: null };
    if (names) {
      await session.client.setAgentSettings(
        handle,
        settingsSaid(kept, { cloud: { ...kept.settings.cloud, ...cloud } }),
      );
    }
    // One that was asked for that very move was waited for with the place alone: it is asked
    // nothing again, and what it needs a hand with stands until somebody says that it is seen to.
    const product = text(values, "driver");
    const waited =
      stands?.to === to &&
      stands.stands !== "moved" &&
      (product === undefined || product === stands.driver);
    const { move } = waited
      ? await session.client.agentMove(handle)
      : await session.client.askAgentMove(handle, {
          to,
          ...(product === undefined ? {} : { driver: product }),
        });
    return answered(move, false, moveLines(handle, move, { page }));
  }
  const inCloud = worksInCloud(driver);
  // By where its runner is to be: one on a machine speaks to a product in the cloud by itself.
  const needs =
    to === "cloud" && inCloud
      ? await Promise.all([
          session.client.agentHosting(handle),
          session.client.productSignIns(handle),
        ]).then(([{ up }, signIns]) =>
          moveNeeds({ driver, cloud: change.cloud ?? undefined }, { up, signIns }),
        )
      : machineNeeds((await session.client.agent(handle)).person.login);
  const lacks = needs.filter((one) => !one.ready);
  if (lacks.length > 0) {
    throw failed(
      [
        `@${handle} was not moved to ${MOVES_TO[to]}: something is needed first.`,
        ...lacks.map(({ need }) => `  - ${moveLackLine(need, { driver, page, handle })}`),
      ].join("\n"),
    );
  }
  await session.client.setAgentSettings(handle, settingsSaid(kept, read.data.settings));
  const changed = movedKeys(kept.settings, change);
  const place = [
    inCloud ? "in its product's cloud" : "on a machine",
    ...(inCloud ? [`run by ${to === "cloud" ? "this console" : "the runner of a machine"}`] : []),
    `with the driver ${driver}`,
  ].join(", ");
  return answered(null, !already, [
    already
      ? `@${handle} works there already: ${place}. ${changed.length === 0 ? "Nothing of it changes." : `Changed: ${changed.join(", ")}. Its runner goes on with that between two turns, within half a minute.`}`
      : `@${handle} works ${place}. The runner it leaves ends once no turn is under way, and what the account had not brought along stays there.`,
    ...(!already && to === "machine"
      ? [`Where no machine is set up for it: ${lineToRun(`console agent invite ${handle}`)}`]
      : []),
  ]);
};

/** The sign-ins kept here beside the account's at `home`, and whether they are the account's alone. */
async function signInsBeside(
  io: CliIo,
  home: string,
): Promise<readonly (Login & { readonly shared: boolean })[]> {
  const its = await otherLoginsOf(io, home);
  const all = its ?? (await io.store.load())?.logins.filter(({ url }) => url !== home) ?? [];
  return all.map((login) => ({ ...login, shared: its === undefined }));
}

/** Puts those into the account's store, but where the folder keeps other accounts' too: whose each is then nobody knows. */
async function keepBeside(
  store: ConsoleClient,
  beside: Awaited<ReturnType<typeof signInsBeside>>,
): Promise<KeptInStore> {
  const why = "this folder keeps the sign-ins of more accounts than one";
  const shared = new Set(beside.filter((one) => one.shared).map(({ url }) => new URL(url).host));
  return shared.size > 0
    ? { ...NOTHING_KEPT, not: [...shared].map((host) => ({ host, why })) }
    : await keepConsoles(store, beside);
}

/** What the command's own lines begin with, among what the account says of its move. */
const ITS_LINES = {
  kept: "Its sign-ins at ",
  notKept: "Sign-ins that are not in its store: ",
} as const;

/** What a line is about, its words up to the first colon: said again by those, a thing takes the place of what was said of it. */
const aboutOf = (line: string): string => line.split(": ", 1)[0]?.trim().toLowerCase() ?? "";

/** Whether a line is the command's own, said beside the account's: what it found by a look. */
const ofTheCommand = (line: string): boolean =>
  [...Object.values(ITS_LINES), ...STILL_THERE].some((begins) => line.startsWith(begins));

type OfItsMove = Pick<RestAgentMovePreparedInput, "brought" | "stays">;
/**
 * What stands of what the account brings and leaves: what it says now, and whatever it said
 * before of anything else. What the command itself said beside that is found anew.
 */
const standing = (before: OfItsMove | undefined, now: OfItsMove): OfItsMove => {
  const anew = new Set([...now.brought, ...now.stays].map(aboutOf));
  const its = (line: string): boolean => !ofTheCommand(line) && !anew.has(aboutOf(line));
  return {
    brought: [...(before?.brought ?? []).filter(its), ...now.brought],
    stays: [...(before?.stays ?? []).filter(its), ...now.stays],
  };
};
const standsSo = (title: string, { brought, stays }: OfItsMove): readonly string[] =>
  brought.length + stays.length === 0
    ? []
    : [
        title,
        ...brought.map((line) => `  - brought: ${line}`),
        ...stays.map((line) => `  - stays: ${line}`),
      ];

/** What the command does by itself once somebody asked the account to move, and not before. */
function doneOnceAsked(
  repository: string | undefined,
  beside: Awaited<ReturnType<typeof signInsBeside>>,
): readonly string[] {
  const hosts = beside.filter((one) => !one.shared).map(({ url }) => new URL(url).host);
  const does = [
    ...(repository === undefined ? [] : [`${repository} is named as your desk's repository`]),
    ...(hosts.length === 0 ? [] : [`your sign-ins at ${hosts.join(", ")} go into your store`]),
  ];
  return does.length === 0
    ? []
    : [`Done by this command once you are asked: ${does.join(", and ")}.`];
}

/**
 * The account's own part of its move: a look at what it has to get ready, with what the command
 * does of it by itself; or its word that it is ready, or what it needs somebody for.
 */
async function movePrepared(
  io: CliIo,
  session: Session,
  asked: { readonly handle: string; readonly to: AgentMoveTo | undefined; readonly values: Values },
): Promise<number> {
  const { handle, values } = asked;
  const [needs, brought, stays] = (["needs", "brought", "stays"] as const).map((flag) =>
    texts(values, flag),
  ) as [string[], string[], string[]];
  const looks = on(values, "prepare");
  const ready = on(values, "ready");
  if (
    (looks ? 1 : 0) + (ready ? 1 : 0) + (needs.length > 0 ? 1 : 0) !== 1 ||
    (looks && brought.length + stays.length > 0) ||
    (!ready && on(values, "anyway")) ||
    (!looks && asked.to !== undefined)
  ) {
    throw misuse(
      `One at a time: ${lineToRun("console agent move me --prepare")} says what is left to do; --needs "<what>", as often as needed, asks for a hand with all of it at once; --ready says that nothing is left. --brought and --stays go with either of the last two.`,
    );
  }
  const many = Object.entries({ needs, brought, stays }).find(
    ([, said]) => said.length > MAX_MOVE_LINES,
  );
  if (many !== undefined) {
    throw misuse(
      `--${many[0]} is said ${MAX_MOVE_LINES} times at the most: put what belongs together in one.`,
    );
  }
  const { client } = session;
  const [{ move }, kept] = await Promise.all([
    client.agentMove(handle),
    client.agentSettings(handle),
  ]);
  const { settings } = kept;
  const pending = move !== null && move.stands !== "moved" ? move : undefined;
  const stands = standing(pending, { brought, stays });
  const over = (["brought", "stays"] as const).find((list) => stands[list].length > MAX_MOVE_LINES);
  if (over !== undefined) {
    throw failed(
      `That makes ${stands[over].length} lines of --${over} with what you said before, and ${MAX_MOVE_LINES} is the most: say several things in one, by the words before the colon of one that stands.`,
    );
  }
  const to = pending?.to ?? asked.to ?? (settings.runs === "hosted" ? "machine" : "cloud");
  const { machine, runner } = io;
  const root =
    machine === undefined || runner === undefined ? undefined : await deskAt(machine, runner.cwd);
  const desk = machine === undefined || root === undefined ? undefined : { machine, root };
  // An asking for a hand says nothing of what is there, and looks at none of it.
  const left = desk === undefined || needs.length > 0 ? undefined : await toPrepare(to, desk);
  const why = ready && !on(values, "anyway") ? notReady(left) : undefined;
  if (why !== undefined) {
    throw failed(`You are not ready: ${why}`);
  }
  // What is kept of its own beside its desk goes into its store with every look: nothing asks
  // the account to carry a sign-in by hand.
  const others =
    session.via === "login" && needs.length === 0 ? await signInsBeside(io, session.url) : [];
  const consoles = pending === undefined ? NOTHING_KEPT : await keepBeside(client, others);
  const lines: string[] = [];
  if (looks) {
    const repository =
      to === "cloud" && desk !== undefined && settings.cloud?.repository === undefined
        ? await repositoryOfDesk(desk)
        : undefined;
    if (repository !== undefined && pending !== undefined) {
      await client.setAgentSettings(
        "me",
        settingsSaid(kept, { cloud: { ...settings.cloud, repository } }),
      );
    }
    const handed = [
      ...Object.keys(settings.secrets?.env ?? {}),
      ...Object.keys(settings.secrets?.files ?? {}),
    ];
    const does = left === undefined ? [] : prepareLines(left);
    lines.push(
      pending === undefined
        ? `Nobody asks you to move. This is what you would get ready for ${MOVES_TO[to].replace("its", "your")}:`
        : `You move to ${MOVES_TO[to].replace("its", "your")}, asked by ${calledOf(pending.askedBy)}. Get ready:`,
      ...(left === undefined
        ? [
            "This folder is in no desk, and nothing was looked at: run it in the desk, the folder your runner is started in.",
          ]
        : [
            ...(does.length === 0 ? ["- Nothing of your desk is left behind."] : does),
            "- Only your desk was looked at: what you keep elsewhere is yours to see to.",
          ]),
      "- What should last of this conversation, which begins anew there: write it into the desk, and push it.",
      ...(to === "cloud"
        ? [
            "- What your browser here is signed in at: there you sign in anew, with what your store has.",
          ]
        : []),
      ...(handed.length === 0 || to !== "cloud"
        ? []
        : [
            `- Secrets handed to your sessions (${handed.join(", ")}): there you read each yourself, ${lineToRun("console secret <name>")}.`,
          ]),
      ...(pending === undefined ? doneOnceAsked(repository, others) : []),
      ...(repository === undefined || pending === undefined
        ? []
        : [`Done: ${repository} is named as your desk's repository in your settings.`]),
      ...(consoles.kept.length === 0
        ? []
        : [
            `Done: your sign-ins at ${consoles.kept.join(", ")} are in your store; your command finds them there.${consoles.renewed.length === 0 ? "" : ` Written over there, as older: ${consoles.renewed.join(", ")}.`}`,
          ]),
      ...(consoles.not.length === 0
        ? []
        : [`Not in your store, so you sign in there anew: ${notKept(consoles.not)}.`]),
    );
    lines.push(
      ...standsSo(
        "What you said before stands, and goes along with what you say next. A thing said again by its words before the colon takes the place of that:",
        stands,
      ),
    );
    if (pending !== undefined) {
      lines.push(
        `What you cannot do, ask for in one go: ${lineToRun('console agent move me --needs "<what, and why>" --needs "<what else>"')}`,
        `Then: ${lineToRun('console agent move me --ready --brought "<what>: <where it lies>" --stays "<what>: <why>"')}, each as often as needed. What lies somewhere for the move alone, name with --brought: it is the first you read there, to put it back.`,
      );
    }
    answer(
      io,
      session,
      own("console agent move --prepare", {
        to,
        asked: pending !== undefined,
        left: (left ?? []).map((one) => own("console agent move --prepare, one of left", one)),
        repository: repository ?? settings.cloud?.repository ?? null,
        consoles: {
          kept: [...consoles.kept],
          renewed: [...consoles.renewed],
          not: consoles.not.map(({ host, why }) => ({ host, why })),
        },
      }),
      () => lines.join("\n"),
    );
    return EXIT.ok;
  }
  // The command's own lines, for which the console has room beside the account's twenty: found
  // anew, or as they stand where nothing was looked at.
  const stood = (list: "brought" | "stays"): readonly string[] =>
    needs.length > 0 ? (pending?.[list] ?? []).filter(ofTheCommand) : [];
  const answered = await client.prepareAgentMove({
    needs,
    brought: [
      ...stood("brought"),
      ...(consoles.kept.length === 0
        ? []
        : [
            lineOf(
              `${ITS_LINES.kept}${consoles.kept.join(", ")}, in its secret store: the command finds them there`,
            ),
          ]),
      ...stands.brought,
    ],
    stays: [
      ...stands.stays,
      ...stood("stays"),
      ...(ready ? stillThere(left) : []),
      ...(consoles.not.length === 0
        ? []
        : [lineOf(`${ITS_LINES.notKept}${notKept(consoles.not)}`)]),
    ],
  });
  const waits = answered.move?.waits ?? [];
  answer(
    io,
    session,
    own("console agent move", { handle, move: answered.move, moved: false }),
    () =>
      [
        needs.length > 0
          ? `${pending === undefined ? "They" : calledOf(pending.askedBy)} was told. You are woken once it is seen to: go on with your work until then.`
          : waits.length === 0
            ? "You are ready, and the console moves you once this turn is over: end it now."
            : `You are ready, and move once nothing is missing there (${waits.join(", ")}): whoever asked was told. End this turn now. What you work on after that is asked about before you go: push it.`,
        ...standsSo("So it stands:", answered.move ?? { brought: [], stays: [] }),
      ].join("\n"),
  );
  return EXIT.ok;
}

const agentHearUsage = (): string =>
  `Name the writer by the account a wake names them by, or a messenger alone for whoever the console can say nothing of there: ${lineToRun("console agent hear [<source>[:<account>]] [--now | --gathered | --off | --default]")}`;

// How an agent account takes what a writer at a messenger says to it is its own to say
// (ADR-0355): at once, gathered, left with a count, or by who they are again. Kept with the
// account at the console, as where it listens is, and taken by its runner with the next
// heartbeat; with no argument, what it said and what outsiders wrote to it today. The wake
// source the key begins with says whether the rest names an account, before the console is
// asked.
const agentHear = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    now: { type: "boolean" },
    gathered: { type: "boolean" },
    off: { type: "boolean" },
    default: { type: "boolean" },
  });
  const said = (["now", "gathered", "off", "default"] as const).filter((how) => on(values, how));
  const [key] = positionals;
  if (positionals.length > 1 || said.length > 1 || (key === undefined) !== (said.length === 0)) {
    throw misuse(agentHearUsage());
  }
  const how = said[0];
  if (key === undefined || how === undefined) {
    const session = await openOwn(io, values);
    const [found, account] = await Promise.all([
      session.client.listens("me"),
      answeredOrNothing(session.client.agent("me")),
    ]);
    const counted = (account?.runner?.sources ?? []).flatMap((source) =>
      source.outside === undefined ? [] : [`${source.name}: ${formatOutside(source.outside)}`],
    );
    const words = found.writers ?? [];
    answer(
      io,
      session,
      own("console agent hear", { writers: words, revision: found.revision }),
      () =>
        [
          words.length === 0
            ? `You said nothing of any writer: who wrote decides. A member of the console wakes you at once, and so does a full member of your Slack workspace; what people outside the console say to you is handed to you gathered, every thirty minutes unless your settings say otherwise (gather.outsiders), and wakes you at once for an hour where you answered.\nTake a writer otherwise: ${lineToRun("console agent hear <source>:<account> --now | --gathered | --off")}`
            : words.map(formatWriterLine).join("\n"),
          ...counted,
        ].join("\n"),
    );
    return EXIT.ok;
  }
  const { wakeSources } = ownRunnerModules({ user: "" });
  const taken = "Your runner takes it with its next heartbeat, within half a minute.";
  const everyone = wakeSources.get(key);
  if (everyone?.writer !== undefined) {
    // Whoever the console can say nothing of at that messenger, all together.
    const at = everyone.name;
    if (how === "off") {
      throw misuse(
        `Whoever the console can say nothing of at ${at} is never left: one of them may be your supervisor. Say --gathered, or name whom you leave: ${lineToRun(`console agent hear ${at}:<account> --off`)}`,
      );
    }
    const session = await openOwn(io, values);
    const found = await session.client.listen({
      writers: [{ source: at, writer: UNKNOWN_WRITERS, how }],
    });
    const line = (rest: string): string => lineToRun(`console agent hear ${rest}`);
    answer(
      io,
      session,
      own("console agent hear", { writers: found.writers ?? [], revision: found.revision }),
      () =>
        how === "gathered"
          ? `This holds where no plugin tells the console whose the accounts at ${at} are. Where one does, say it of a writer: ${line(`${at}:<account> --gathered`)}\nFirst name your supervisors and colleagues at ${at}, each by their account: the console cannot tell them from anyone there, so what they say is gathered too until you do: ${line(`${at}:<account> --now`)}\nWhoever the console can say nothing of at ${at} is taken as someone outside it: what they say to you is handed to you gathered, and wakes you at once for an hour where you answered. ${taken}\nAt once again: ${line(`${at} --default`)}`
          : how === "now"
            ? `Whoever the console can say nothing of at ${at} wakes you at once, as they do where you said nothing. ${taken}\nGathered instead: ${line(`${at} --gathered`)}`
            : `Your word of whoever the console can say nothing of at ${at} is taken back: they wake you at once. ${taken}`,
    );
    return EXIT.ok;
  }
  const named = /^([a-z][a-z0-9-]{0,39}):(.+)$/.exec(key);
  const source = named?.[1] === undefined ? undefined : wakeSources.get(named[1]);
  if (named?.[2] === undefined || source?.writer === undefined) {
    throw misuse(
      `No wake source of this command takes a writer ${key.includes(":") ? `as ${key.slice(0, key.indexOf(":"))} names one` : "so"}. ${agentHearUsage()}`,
    );
  }
  const writer = source.writer(named[2]);
  if (writer === undefined) {
    throw misuse(
      `${named[2]} names no account as the ${source.name} wake source names one: by the id the messenger gives it, as a wake says who wrote, never by a name. ${agentHearUsage()}`,
    );
  }
  const session = await openOwn(io, values);
  const found = await session.client.listen({ writers: [{ source: source.name, writer, how }] });
  const whom = `${source.name}:${writer}`;
  const again = lineToRun(`console agent hear ${whom} --default`);
  const heard = own("console agent hear", {
    writers: found.writers ?? [],
    revision: found.revision,
  });
  answer(io, session, heard, () =>
    how === "now"
      ? `What ${whom} says to you wakes you at once, within what your settings let an outsider cause (gather.outsiders). ${taken}\nBy who they are again: ${again}`
      : how === "gathered"
        ? `What ${whom} says to you is handed to you gathered, with what others wrote, and wakes you at once nowhere. ${taken}\nBy who they are again: ${again}`
        : how === "off"
          ? `What ${whom} says to you is left: you are neither woken for it nor handed it, and it is counted. A supervisor of yours wakes you whatever you say of them. ${taken}\nHow many were left: ${lineToRun("console agent hear")}\nBy who they are again: ${again}`
          : `Your word of ${whom} is taken back: who they are decides. ${taken}`,
  );
  return EXIT.ok;
};

/** Said where an account leaves a place or lets a thread go, for one that means to hear somebody less: a place left says nothing of who writes. */
const hearLess = (): string =>
  `To hear one writer less, wherever they write: ${lineToRun("console agent hear <source>:<account> --gathered | --off")}`;

const agentListenUsage = (): string =>
  `Say where, as a wake's header names it after messenger: ${lineToRun("console agent listen [<source>:<conversation>[:<thread>]] [--off]")}`;

// Where an agent account listens at a messenger is its own to say (ADR-0190, ADR-0216,
// ADR-0323): a thread it follows or, with --off, lets go, and a conversation it leaves out of
// what is gathered for it with --off and follows without, which puts one left out back, each
// named as a wake's header names it. No word has a conversation heard whole: an account that
// asks for it is answered with what is so. Another console the account is signed in at is such
// a place too, `consoles:<host>`: asked what it has for the account, or nothing (ADR-0394).
// Kept with the account at the console, where its supervisors read it and whichever machine its
// runner is on takes it with the next heartbeat; with no argument, what it said. The wake source the key begins with says whether the rest names a
// place, before the console is asked: a name it does not spell is listened to by nobody.
const agentListen = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, { off: { type: "boolean" } });
  const off = on(values, "off");
  const [key] = positionals;
  if (positionals.length > 1 || (key === undefined && off)) {
    throw misuse(agentListenUsage());
  }
  if (key === undefined) {
    const session = await openOwn(io, values);
    const { removed: _, ...found } = await session.client.listens("me");
    answer(io, session, found, () =>
      found.items.length === 0
        ? `You said nothing of where you listen. What is said to you wakes you, a direct message, a mention, a call of everyone and a reply in a thread you follow; what else is written is handed to you gathered, once an hour unless your settings name another (gather.every): at Slack where you are a member and keep slack.user_token, at Discord in a channel you follow.\nFollow a conversation or a thread: ${lineToRun("console agent listen <source>:<conversation>[:<thread>]")}\nLeave one out of what is gathered, or let a thread go: the same with --off\nHear someone less, or not at all, wherever they write: ${lineToRun("console agent hear <source>:<account> --gathered | --off")}`
        : found.items.map(formatListenLine).join("\n"),
    );
    return EXIT.ok;
  }
  const named = /^([a-z][a-z0-9-]{0,39}):(.+)$/.exec(key);
  const source =
    named?.[1] === undefined ? undefined : ownRunnerModules({ user: "" }).wakeSources.get(named[1]);
  if (named?.[2] === undefined || source?.place === undefined) {
    throw misuse(
      `No wake source of this command listens ${key.includes(":") ? `where ${key.slice(0, key.indexOf(":"))} names` : "there"}. ${agentListenUsage()}`,
    );
  }
  const where = { source: source.name, place: named[2] };
  const place = source.place(where.place);
  if (place === undefined) {
    // Someone's account in a place's stead: whom to hear is another command's to say.
    if (source.writer?.(where.place) !== undefined) {
      throw misuse(
        `${where.place} is an account's at ${where.source}, not a conversation's: how what someone says reaches you is said with ${lineToRun(`console agent hear ${key} --now | --gathered | --off`)}. ${agentListenUsage()}`,
      );
    }
    throw misuse(
      `${where.place} names no conversation as a wake of the ${where.source} wake source does: one is named by its id there, never by its name, and a thread of it after a colon. ${agentListenUsage()}`,
    );
  }
  const session = await openOwn(io, values);
  const found = await session.client.listen({
    listens: [{ ...where, ...(off ? { off: true } : {}) }],
  });
  const taken = "Your runner takes it with its next heartbeat, within half a minute.";
  if (where.source === CONSOLES) {
    answer(io, session, found, () =>
      off
        ? `Your runner asks the console at ${where.place} nothing more: what waits for you there wakes you no longer, and stays in your notifications there. ${taken}\nHave it asked again: ${lineToRun(`console agent listen ${key}`)}`
        : `Your runner asks the console at ${where.place} what it has for you, for as long as you are signed in there: a review or a decision wakes you soon, the rest gathered. ${taken}\nHave it asked nothing: ${lineToRun(`console agent listen ${key} --off`)}`,
    );
    return EXIT.ok;
  }
  if (where.source === "discord") {
    // Discord's own kinds: a bot reads with the token it listens with, so no other is named;
    // a thread is followed by the bot being a member of it, which everyone there sees; and a
    // thread whose channel a wake did not know is named by its own id, as a channel is. A
    // wake of a channel names a message after it, by the same word as a thread: the command
    // asks Discord nothing, so the answer says what the word does of either. The source
    // brings a thread's word about at its next look after the heartbeat, and asks again of a
    // thread Discord does not take yet.
    const later =
      "An archived thread is taken once it is written in again; where Discord does not take the word, your runner's lines say why.";
    const wakes =
      "a mention, a reply to a message of yours, a call of everyone or of a role you hold, a message in a thread you follow";
    answer(io, session, found, () =>
      place.thread === undefined
        ? off
          ? `${key} is left out: what is written there to nobody by name is handed to you no more. What is said to you there wakes you as anywhere, ${wakes}. A thread named by its own id is let go as a thread. ${taken}\nPut it back: ${lineToRun(`console agent listen ${key}`)}\n${hearLess()}`
          : `You follow ${key}: what is written there outside its threads, to nobody by name, is handed to you gathered, ${gathersWhere(where.source)}, once an hour unless your settings name another interval (gather.every). No conversation is heard whole: no word makes every message of ${key} wake you. What is said to you there wakes you, ${wakes}, and whoever wants you sooner names you. A thread named by its own id is followed as a thread. ${taken}\nLeave it out of what is gathered: ${lineToRun(`console agent listen ${key} --off`)}`
        : off
          ? `The thread ${key} is let go: your bot leaves it within three quarters of a minute, and what is written there wakes you no more, until you write there, are named there, or someone adds your bot to it again. ${later}\n${hearLess()}`
          : `You follow the thread ${key}: your bot joins it within three quarters of a minute, which Discord shows everyone there, and what is written there wakes you. Where that id is a message's and no thread hangs from it yet, the word stands for a thread begun from it later. ${later}\nLet it go: ${lineToRun(`console agent listen ${key} --off`)}`,
    );
    return EXIT.ok;
  }
  answer(io, session, found, () =>
    place.thread === undefined
      ? off
        ? `${key} is left out: what is written there to nobody by name is handed to you no more. What is said to you there wakes you as anywhere, a mention, a call of everyone, a reply in a thread you follow, and in a group conversation every message. ${taken}\nPut it back: ${lineToRun(`console agent listen ${key}`)}\n${hearLess()}`
        : `You follow ${key}: what is written there to nobody by name is handed to you gathered, ${gathersWhere(where.source)}, once an hour unless your settings name another interval (gather.every). No conversation is heard whole: no word makes every message of ${key} wake you. What is said to you there wakes you, a mention, a call of everyone, a reply in a thread you follow, and whoever wants you sooner names you. ${taken}\nLeave it out of what is gathered: ${lineToRun(`console agent listen ${key} --off`)}`
      : off
        ? `The thread ${key} is let go: a reply there wakes you no more, until you write there or are named there again. ${taken}\n${hearLess()}`
        : `You follow the thread ${key}: a reply there wakes you. ${taken}\nLet it go: ${lineToRun(`console agent listen ${key} --off`)}`,
  );
  return EXIT.ok;
};

// The invitation that leads a machine to an agent account (ADR-0088): made, made again in place
// of the one before, or taken away, by a supervisor. Its code is no credential: it says which
// account a setup is for and opens the guide, and the account is entered through its own sign-in.
// What the command prints under an agent is in that agent's record from then on, and an agent
// account that supervises another has nobody reading along: with --out the line goes to a file,
// which a decision's body or a comment's attachment carries to a person, and the output names no
// code. Never the words of a comment (`comment --file`): the command prints those back.
const agentInvite = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {
    revoke: { type: "boolean" },
    out: { type: "string" },
  });
  if (namesItself(positionals[0])) {
    throw misuse(nobodySupervisesThemselves());
  }
  const given = theOne(
    positionals,
    `Say whose: ${lineToRun("console agent invite <handle> [--out <path>] | --revoke")}`,
  );
  const out = text(values, "out");
  if (on(values, "revoke") && out !== undefined) {
    throw misuse(
      "Say one of --out <path>, which writes the line of a new invitation to a file, and --revoke, which takes the invitation away.",
    );
  }
  const session = await open(io, values);
  const handle = await accountOf(session, given);
  if (on(values, "revoke")) {
    await supervising(session, handle, () => session.client.revokeAgentInvitation(handle));
    answer(
      io,
      session,
      own("console agent invite --revoke", { handle, revoked: true }),
      () => `The invitation of @${handle} is taken away: its code opens nothing now.`,
    );
    return EXIT.ok;
  }
  // The path is tried before the invitation is made: a new invitation takes the place of the
  // one before and its code comes once, so one made for a path that cannot be written would
  // leave the account with an invitation nobody holds. The file is the account's alone to read.
  // What is at the path stays until the new line is there to take its place: the line of the
  // invitation before, say, which still stands where this one cannot be made.
  const name = `${handle}-invitation.md`;
  let file: string | undefined;
  if (out !== undefined) {
    try {
      file = await io.writeBytes(out, new Uint8Array(), name, { private: true, after: true });
    } catch {
      throw failed(
        `Nothing can be written at ${out}, so no invitation was made and the one before stands. Say a path that can be written.`,
      );
    }
  }
  const made = await supervising(session, handle, () => session.client.inviteAgent(handle));
  const until = `good until ${moment(made.invitation.expiresAt, "elsewhere")} or until its command has signed in`;
  const guide = `${session.url}/setup/${made.code}`;
  if (file === undefined) {
    answer(io, session, made, () =>
      [
        `An invitation for @${handle}, ${until}. The code is shown this once. It is no credential: it says which account a setup is for, and gives nobody the account.`,
        "On the agent's machine, in its own OS account, say to its product:",
        `  ${setupSentenceOf(made.command)}`,
        `or run the command there yourself. A person reads the same guide at ${guide}`,
      ].join("\n"),
    );
    return EXIT.ok;
  }
  // Markdown, since the file is read where it is handed on: a decision's body, a comment, a
  // messenger. The line stands in a block of its own, to be copied as written.
  const words = [
    `An invitation for @${handle}, ${until}. Its code is no credential: it says which account a setup is for, and gives nobody the account.`,
    "",
    "On the agent's machine, in its own OS account, say to its product:",
    "",
    "```",
    setupSentenceOf(made.command),
    "```",
    "",
    `or run the command there yourself. A person reads the same guide at ${guide}`,
    "",
  ].join("\n");
  let written: string;
  try {
    written = await io.writeBytes(file, new TextEncoder().encode(words), name, { private: true });
  } catch {
    // The code came this once and went nowhere: the invitation stands and nobody holds its line.
    throw failed(
      `The invitation of @${handle} is made, and its line could not be written at ${file}, so nobody has it. Make the invitation again with a path that can be written: it takes the place of this one.`,
    );
  }
  // The path as every shell takes it whole, by the skillcdn command's own rule; where it has
  // no such spelling, it is named in words.
  const path = commandLine("", [written])?.trim() ?? "<the file's path, quoted for your shell>";
  const invited = { handle, invitation: made.invitation, file: written };
  answer(io, session, own("console agent invite", invited), () =>
    [
      `An invitation for @${handle}, ${until}. Its line is written to ${written} and is not shown here: it carries the code, which is shown nowhere else.`,
      `Hand the file on unread to whoever prepares the machine: as the body of a decision for them (${lineToRun(`console ask "<question>" --option "<one>" --option "<another>" --file ${path} --to <member>`)}), attached to a comment on a task (${lineToRun(`console comment <number> "<a line for them>" --attach ${path}`)}), or as a file at the messenger. Never as a comment's own words (--file there): the command prints them back. A decision read with the command afterwards shows the line. Remove the file once it is handed on: one left in a desk outside work/ is committed and pushed with it.`,
    ].join("\n"),
  );
  return EXIT.ok;
};

const setupUsage = (): string =>
  `Say which setup: ${lineToRun("console agent setup --console <origin> --code <code>")}, as the invitation's line has it. A supervisor of the account makes one: ${lineForAnother("console agent invite <handle>")}`;

/** The secret of an agent account's store that its git host is read with. */
const DESK_TOKEN = GIT_TOKEN_SECRET;
/** How often, and how many times, a setup looks whether the runner it started is heard from. */
const RUNNER_HEARD_PAUSE_MS = 2000;
const RUNNER_HEARD_TRIES = 15;
/** How long a command of the service that is tried again waits between its tries. */
const SERVICE_TRY_PAUSE_MS = 1000;

const SETUP_FLAGS: OptionSpec = {
  console: { type: "string" },
  code: { type: "string" },
  desk: { type: "string" },
  guide: { type: "boolean" },
  cloud: { type: "boolean" },
  refresh: { type: "boolean" },
  "new-desk": { type: "boolean" },
  "no-service": { type: "boolean" },
  service: { type: "string" },
  driver: { type: "string" },
  browser: { type: "string" },
  "no-browser": { type: "boolean" },
};

type Me = Awaited<ReturnType<ConsoleClient["me"]>>;

/**
 * The browsers a setup looks for where it is asked for one: the one with no window and the
 * product's own. A window for the first is a name the agent writes itself when someone is to
 * see its browser, and no setup's.
 */
const SETUP_BROWSERS = ["headless", "chrome"] as const satisfies readonly RunnerBrowser[];

/** What a setup says it found of the agent's browser, by the name a new desk gives it; nothing of none. */
const BROWSER_FOUND: Readonly<Record<SetupBrowser, string>> = {
  headless: `, Google Chrome and ${HEADLESS_TOOL.command}, which drives it with no window`,
  chrome: ", Google Chrome",
  none: "",
};

/**
 * How a product is signed in where its runner is in no login of its OS account (ADR-0189), by
 * driver: where the product keeps a sign-in that such a runner does not find, the variable it
 * reads one of its own from, the secret of the account's store a new desk hands it as, and what
 * makes it. Only what is known of a product is here: one without an entry is signed in as its
 * own documentation says.
 */
const SIGN_IN_WITHOUT_LOGIN: Readonly<
  Record<
    string,
    {
      readonly product: string;
      readonly variable: string;
      readonly secret: string;
      readonly made: string;
    }
  >
> = {
  claude: {
    product: "Claude Code",
    variable: "CLAUDE_CODE_OAUTH_TOKEN",
    secret: "claude.token",
    made: "claude setup-token",
  },
};

/** The services this command has for a machine's platform, in the order of their names. */
function servicesOf(machine: SetupMachine): readonly Service[] {
  const modules = ownRunnerModules({ user: machine.user });
  return modules.services.names().flatMap((name) => {
    const one = modules.services.get(name);
    return one?.platforms.includes(machine.platform) === true ? [one] : [];
  });
}

/**
 * The service `--service <name>` names (ADR-0189): one this command has for this machine.
 * Anything else is a mistake, said with the ones it has, before anything is set up.
 */
function serviceNamed(values: Values, machine: SetupMachine): Service | undefined {
  const named = text(values, "service");
  if (named === undefined) {
    return undefined;
  }
  if (on(values, "no-service")) {
    throw misuse("Say one of --service <name> and --no-service.");
  }
  const here = servicesOf(machine);
  const service = here.find((one) => one.name === named);
  if (service === undefined) {
    throw misuse(
      `Not a service this command has for ${machine.platform}: ${named}. ${here.length === 0 ? "It has none there" : `It has: ${here.map((one) => one.name).join(", ")}`}.`,
    );
  }
  return service;
}

/**
 * What a setup says under a service that keeps the runner in no login of its OS account
 * (ADR-0189): what such a runner is without, and how the product is signed in all the same,
 * by the secret the account's settings hand it or by the words that would (ADR-0385).
 */
function withoutLoginWords(
  machine: SetupMachine,
  url: string,
  handle: string,
  settings: AgentSettings,
): readonly string[] {
  const config = runnerConfigOf(DEFAULT_RUNNER_CONFIG, settings);
  const known = SIGN_IN_WITHOUT_LOGIN[config.driver];
  const without = `Started so, the runner is in no login of ${machine.user}: it has no screen, so nobody sees a window its browser opens, and no keychain a login unlocks, so a sign-in kept there is not found.`;
  if (known === undefined) {
    return [
      `${without} Where the agent's product keeps its sign-in there, sign it in as its own documentation says for a machine nobody is logged in at: what the account's settings name under secrets.env is handed to it from the account's store.`,
    ];
  }
  const mapped = config.secrets.env[known.variable];
  const page = `${url}${agentHref(handle, "settings")}`;
  return [
    without,
    `${known.product} keeps a subscription's sign-in there, and reads a token of its own from ${known.variable}: ${
      mapped === undefined
        ? `name a secret of the account for it in its settings, by its own command: ${lineToRun(`console agent settings --set secrets.env.${known.variable}=${known.secret}`)}`
        : `the account's settings hand it the account's secret ${mapped}`
    }. A person makes the token in a terminal of this OS account, signed in as the agent's subscription (${known.made}), and puts what it prints in as that secret on the account's settings page: ${page}. Until it is kept, the product is not signed in under this service.`,
  ];
}

/** How a service stands once a setup settled it. */
interface Settled {
  /** Where the runner's own lines are. */
  readonly log: string;
  /** Whether the runner starts only once an administrator ran the line the setup said. */
  readonly waits: boolean;
  /** Whether the runner is in no login of its OS account, started with the machine. */
  readonly withoutLogin: boolean;
  /** The service that keeps it, by its name, and the desk it was written for (ADR-0292). */
  readonly service: string;
  readonly desk: string;
}

/** What of one key of the settings is there and was not read: a change of the key as it was read would write over it. */
function unreadUnder(kept: { readonly notRead: readonly string[] }, key: string): string[] {
  return kept.notRead.filter((name) => name === key || name.startsWith(`${key}.`));
}

/**
 * What a setup found on a machine is said where the account's settings are kept (ADR-0385): at
 * the console, by the account's own command. They are the driver of the product found, and
 * under a service that keeps the runner in no login (ADR-0189) the secret the product is signed
 * in with, where the way is known for the driver. What was `found` is said only where the
 * console holds no word of its own; a driver whoever runs the setup `named` is their wish for
 * the account, and is put in place of another, said with what that means elsewhere. A desk that
 * was there before the console took its file (`before`) says its own driver there itself, and
 * what was found beside it is not said over it; nor is it said over a word that is there and
 * does not read, which a later version wrote. Answers the driver the settings then name.
 */
async function settleSettings(
  io: CliIo,
  client: ConsoleClient,
  found: {
    readonly driver: string | undefined;
    readonly named: boolean;
    readonly withoutLogin: boolean;
    /** Whether the desk is written now; one that was there may have a file to hand over still. */
    readonly fresh: boolean;
  },
): Promise<string | undefined> {
  const kept = await client.agentSettings("me");
  const before = kept.settings.driver;
  const unread = !found.named && unreadUnder(kept, "driver").length > 0;
  const says =
    found.driver !== undefined &&
    found.driver !== before &&
    (found.named || (before === undefined && !unread && (found.fresh || kept.moved)));
  const driver = says ? found.driver : before;
  const known =
    found.withoutLogin && found.fresh && !unread
      ? SIGN_IN_WITHOUT_LOGIN[driver ?? DEFAULT_RUNNER_CONFIG.driver]
      : undefined;
  const change: Record<string, unknown> = {};
  const said: string[] = [];
  if (says) {
    change.driver = found.driver;
    if (before === undefined) {
      said.push(`driver: ${found.driver}`);
    }
  }
  if (
    known !== undefined &&
    kept.settings.secrets?.env?.[known.variable] === undefined &&
    unreadUnder(kept, "secrets").length === 0
  ) {
    change.secrets = {
      ...kept.settings.secrets,
      env: { ...kept.settings.secrets?.env, [known.variable]: known.secret },
    };
    said.push(`secrets.env.${known.variable}: ${known.secret}`);
  }
  if (Object.keys(change).length > 0) {
    try {
      await client.setAgentSettings("me", { settings: change, revision: kept.revision });
    } catch (error) {
      if (error instanceof ApiError) {
        throw failed(
          `The account's settings at the console did not take ${Object.keys(change).join(" and ")} from this setup (${error.code}): ${error.message} They are as they were${before === undefined ? "" : `, with the driver ${before}`}, and nothing more was set up here.`,
        );
      }
      throw error;
    }
  }
  if (unread) {
    io.stdout(
      `The account's settings name the driver in a word this command does not read, and nothing found here was said over it. Before its runner starts here, ${newerWords(io)}name another with --driver.\n`,
    );
  }
  if (says && before !== undefined) {
    io.stdout(
      `The account's driver at the console is changed from ${before} to ${found.driver}, as --driver says: a runner of the account on another machine takes it as well.\n`,
    );
  }
  if (said.length > 0) {
    io.stdout(
      `The account's settings at the console say what was found here, where they said nothing: ${said.join(", ")}. They are read and changed with ${lineToRun("console agent settings")}.\n`,
    );
  }
  return driver;
}

/** The end of what a program said, for a refusal to carry: one line, bounded. */
function lastWords(ran: Ran): string {
  const line = ran.err.trim().split(/\r?\n/).at(-1) ?? "";
  return line.length === 0 ? "it said nothing" : line.slice(0, 300);
}

/**
 * The origin of a remote that git reaches over the web, `https://host`, which is what a
 * credential is asked for; nothing for any other address, which takes no token this way.
 */
function gitOriginOf(remote: string | undefined): string | undefined {
  if (remote === undefined) {
    return undefined;
  }
  try {
    const url = new URL(remote);
    return url.protocol === "https:" || url.protocol === "http:"
      ? `${url.protocol}//${url.host}`
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What git is handed a token by, for one command: a credential helper named in the environment,
 * which answers with the token from the environment. The token is on no command line, which a
 * process list shows, and in no file of the repository. The helper is named for one origin, the
 * remote's own: a redirect, or a repository inside the one cloned, at another host is answered
 * nothing of it.
 */
function gitTokenEnv(token: string, origin: string): Record<string, string> {
  return {
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "2",
    // An empty helper first: whatever the machine has configured for that origin is left out of this command.
    GIT_CONFIG_KEY_0: `credential.${origin}.helper`,
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: `credential.${origin}.helper`,
    GIT_CONFIG_VALUE_1:
      '!f() { test "$1" = get && printf "username=x-access-token\\npassword=%s\\n" "$CONSOLE_DESK_TOKEN"; }; f',
    CONSOLE_DESK_TOKEN: token,
  };
}

/**
 * The git of a runner's autosave: in the desk, asking nobody at a terminal, its words read and
 * let go. A step that reaches the git host is handed the account's token for it, as the clone of
 * the desk was: answered from the environment of that one command, and only to the host the
 * workspace keeps its desks at, `remote`. One that has a time to end in is run as a job is, so
 * that it is ended with what it started: git reaches a host through a program of its own, which
 * waits on for the host, with what git writes to held open, where git alone is ended.
 */
export function deskGit(
  host: Pick<RunnerHost, "cwd" | "spawn" | "run">,
  remote: string | undefined,
): NonNullable<RunnerOptions["git"]> {
  const origin = gitOriginOf(remote);
  return async (args, handed) => {
    const env: Record<string, string> =
      handed?.token === undefined || origin === undefined
        ? { GIT_TERMINAL_PROMPT: "0" }
        : gitTokenEnv(handed.token, origin);
    if (handed?.timeoutMs !== undefined && host.run !== undefined) {
      const { timeoutMs, signal } = handed;
      const ended = await host.run("git", args, { cwd: host.cwd, env, timeoutMs, signal, keep: 0 });
      return ended.timedOut ? null : ended.code;
    }
    const child = host.spawn("git", args, { cwd: host.cwd, env });
    child.end();
    for await (const _ of child.lines) {
      // Nothing of what git prints is kept.
    }
    return (await child.exited).code;
  };
}

/**
 * A word of a line a person runs in a shell, as that shell takes it whole: quoted where it holds
 * anything a shell reads as more than a word, in single quotes, which neither a POSIX shell nor
 * PowerShell reads into.
 */
function shellWord(text: string, platform: string): string {
  const plain = platform === "win32" ? /^[A-Za-z0-9_@%+=:,./\\-]+$/ : /^[A-Za-z0-9_@%+=:,./-]+$/;
  if (plain.test(text)) {
    return text;
  }
  return platform === "win32"
    ? `'${text.replaceAll("'", "''")}'`
    : `'${text.replaceAll("'", "'\\''")}'`;
}

/**
 * The line that starts the runner by hand, in the desk, for a person or an agent to run. On
 * Windows its two commands are joined by `;`: the PowerShell every Windows has takes no `&&`,
 * which came with PowerShell 7, and the words are quoted as PowerShell takes them.
 */
function runnerByHand(desk: string, url: string, login: string, platform: string): string {
  const then = platform === "win32" ? ";" : " &&";
  return `cd ${shellWord(desk, platform)}${then} ${lineToRun(`console runner --url ${shellWord(url, platform)} --account ${shellWord(login, platform)}`)}`;
}

/** The desk a setup is for: the place named, else this directory where it is a desk, else `desk` in the OS account's home. */
async function deskOf(machine: SetupMachine, values: Values): Promise<string> {
  const named = text(values, "desk");
  if (named !== undefined) {
    return machine.path(named);
  }
  const here = machine.path(".");
  return (await machine.exists(machine.path(here, "runner.json")))
    ? here
    : machine.path(machine.home, "desk");
}

/**
 * The desk on this machine (ADR-0088): left as it is where there is one; cloned from the git
 * host where the account keeps the token that reads it there, which is an account that pushed a
 * desk before; written from the template otherwise, and no file that is there is written over.
 */
async function settleDesk(
  io: CliIo,
  machine: SetupMachine,
  client: ConsoleClient,
  person: NonNullable<Me["person"]>,
  workspace: Me["workspace"],
  url: string,
  values: Values,
  /** What a look at the machine found, for a setup that looked: the driver, whether whoever runs the setup named it, and the browser a new desk names. */
  look?: (Pick<MachineLook, "driver" | "browser"> & { readonly named: boolean }) | undefined,
  /** Whether the service keeps the runner in no login (ADR-0189): a new desk then names the secret its product is signed in with. */
  withoutLogin = false,
): Promise<string> {
  const desk = await deskOf(machine, values);
  const handle = person.handle ?? "";
  const settle = async (fresh: boolean): Promise<string | undefined> =>
    look === undefined
      ? undefined
      : await settleSettings(io, client, {
          driver: look.driver,
          named: look.named,
          withoutLogin,
          fresh,
        });
  if (
    (await machine.exists(machine.path(desk, "runner.json"))) ||
    (await machine.exists(machine.path(desk, "AGENTS.md")))
  ) {
    await settle(false);
    io.stdout(`The desk at ${desk} is there already, and is left as it is.\n`);
    await settleDeskGit(
      io,
      machine,
      desk,
      url,
      person.login,
      deskRemoteOf(workspace, handle),
      true,
    );
    return desk;
  }
  const remote = on(values, "new-desk") ? undefined : deskRemoteOf(workspace, handle);
  if (
    remote !== undefined &&
    (await client.secrets()).items.some((secret) => secret.name === DESK_TOKEN)
  ) {
    if (await machine.holds(desk)) {
      throw failed(
        `${desk} holds something that is no desk, and a desk is cloned into an empty place. Name another with --desk <dir>.`,
      );
    }
    await settle(false);
    const token = (await client.secret(DESK_TOKEN)).value;
    const origin = gitOriginOf(remote);
    const cloned = await machine.run("git", ["clone", "--quiet", remote, desk], {
      env: origin === undefined ? { GIT_TERMINAL_PROMPT: "0" } : gitTokenEnv(token, origin),
    });
    if (cloned.code !== 0) {
      throw failed(
        `The desk could not be cloned from ${remote}: ${lastWords(cloned)}. Put that right and run this again; or begin a new desk here with --new-desk, where the account never pushed one.`,
      );
    }
    io.stdout(`The desk is cloned from ${remote} into ${desk}.\n`);
    await settleDeskGit(io, machine, desk, url, person.login, deskRemoteOf(workspace, handle));
    return desk;
  }
  // What was found is said at the console, where the account's settings are (ADR-0385), and the
  // desk is written for the driver they then name: one a supervisor named before stands, unless
  // whoever runs the setup named another. A driver whose product works on its provider's
  // machines is written the desk away: what holds on a machine that may be a new one, and the
  // hook a session there reports its turns by.
  const place = placeOf(await settle(true));
  const written: string[] = [];
  /** What a settings file that is there already is to be given, where it is without the desk's hook. */
  let missing: string | undefined;
  for (const [path, body] of (place === undefined ? deskFiles : awayDeskFiles)({
    agent: { name: person.name ?? handle, handle, title: person.title ?? null },
    console: { url, workspace: workspace.name },
    services: deskServicesOf(workspace, handle),
    // What is of this machine: its browser. The product found is the account's setting.
    runner:
      look === undefined
        ? undefined
        : {
            autosave: true,
            // A browser is named where the product is started with one: under a driver that
            // takes nothing of the name, a desk that named one would read as having it, and
            // under one whose product works elsewhere none on this machine is the agent's.
            ...(place !== undefined
              ? { browser: "none" as const }
              : look.browser === undefined
                ? {}
                : { browser: look.browser }),
          },
    place,
  })) {
    const file = machine.path(desk, path);
    if (!(await machine.exists(file))) {
      await machine.write(file, body, 0o644);
      written.push(path);
    } else if (path === AWAY_HOOKS_FILE) {
      missing = awayHookMissing((await machine.read(file)) ?? "");
    }
  }
  io.stdout(
    `A new desk is written at ${desk} (${written.join(", ")}). It is the agent's from now on: to edit and to push to its git host.\n`,
  );
  if (place !== undefined) {
    io.stdout(
      `Its product works on its provider's machines: push this desk to its git host. A supervisor then makes the ${place.what} there with that repository, as the account's page says, ${url}${agentHref(handle, "cloud")}, and the agent does the rest there itself.\n`,
    );
  }
  if (missing !== undefined) {
    io.stdout(
      `The desk's ${AWAY_HOOKS_FILE} is there already, and is left as it is, with no hook that reports a turn: the account's record then holds nothing of what the agent does there. Add under its "hooks": ${missing}\n`,
    );
  }
  await settleDeskGit(io, machine, desk, url, person.login, deskRemoteOf(workspace, handle));
  return desk;
}

/** A word of the helper as git's own shell runs it: in single quotes, a path with its slashes forward, which that shell takes on every system. */
const helperWord = (text: string): string =>
  `'${text.replaceAll("\\", "/").replaceAll("'", "'\\''")}'`;

/** The helper around what reads the token: all of it but the command and its words. */
const HELPER_BEFORE = `!f() { test "$1" = get && printf 'username=x-access-token\\npassword=%s\\n' "$(`;
const HELPER_AFTER = `)"; }; f`;

/** The credential helper a setup gives a desk's git: the token read from the account's store by this command, as it is started. */
function deskGitHelper(self: readonly string[], url: string, login: string): string {
  const read = [...self, "secret", GIT_TOKEN_SECRET, "--url", url, "--account", login]
    .map(helperWord)
    .join(" ");
  return `${HELPER_BEFORE}${read}${HELPER_AFTER}`;
}

/** What reads the token in a helper a setup wrote: a runtime, a file, and the words after them, each in single quotes. */
const SETUP_READS = (() => {
  const quoted = String.raw`'(?:[^']|'\\'')*'`;
  return new RegExp(
    `^${quoted} ${quoted} 'secret' '${GIT_TOKEN_SECRET.replaceAll(".", String.raw`\.`)}' '--url' ${quoted} '--account' ${quoted}$`,
  );
})();

/**
 * Whether a credential helper is one a setup wrote, to the letter but for how the command is
 * started, the console's address and the login: such a line is the setup's own, to write again.
 * Anything else is the account's, a helper of its own making or the machine's, and stays.
 */
function isSetupsHelper(line: string): boolean {
  return (
    line.startsWith(HELPER_BEFORE) &&
    line.endsWith(HELPER_AFTER) &&
    SETUP_READS.test(line.slice(HELPER_BEFORE.length, line.length - HELPER_AFTER.length))
  );
}

/**
 * The desk's own git settings (ADR-0140): a repository where it is none yet, and for the host
 * the workspace keeps its desks at, a credential helper that reads the account's token from its
 * store when git asks, in place of whatever the machine has configured. The agent then pushes
 * with nothing typed, and no copy of the token is left in a keychain or a file. A desk that was
 * there (`there`) is the agent's: no repository is begun in it and no helper added, and the
 * one thing put right is a line a setup wrote before, where the command is started by another
 * name by now, a runtime that was updated say; every other line of the key stays, in its place.
 * Nothing where the workspace names no git host, the command does not know how it was started,
 * or git is not there; what did not succeed is said and the setup goes on.
 */
async function settleDeskGit(
  io: CliIo,
  machine: SetupMachine,
  desk: string,
  url: string,
  login: string,
  remote: string | undefined,
  there = false,
): Promise<void> {
  const origin = gitOriginOf(remote);
  if (origin === undefined || machine.self === undefined) {
    return;
  }
  const git = (args: readonly string[]): Promise<Ran> => machine.run("git", ["-C", desk, ...args]);
  if (!(await machine.exists(machine.path(desk, ".git")))) {
    if (there || (await git(["init", "--quiet"])).code !== 0) {
      return;
    }
  }
  const helper = deskGitHelper(machine.self, url, login);
  const key = `credential.${origin}.helper`;
  // Each value to its end, whatever it holds: a helper of the account's own may span lines.
  const kept = await git(["config", "--local", "--null", "--get-all", key]);
  const values = kept.code === 0 ? kept.out.split("\0") : [];
  if (values.at(-1) === "") {
    values.pop();
  }
  const own = values.findIndex(isSetupsHelper);
  let next: readonly string[];
  if (own !== -1) {
    // The setup's line is written again where it stood, once, and the lines around it stay.
    next = values.flatMap((value, index) =>
      isSetupsHelper(value) ? (index === own ? [helper] : []) : [value],
    );
  } else if (there || values.some((value) => value.includes(GIT_TOKEN_SECRET))) {
    return;
  } else {
    // An empty helper first: whatever the machine has configured for that host is left out.
    next = ["", helper];
  }
  if (next.length === values.length && next.every((value, index) => value === values[index])) {
    return;
  }
  // The key holds several values, in order: the first in place of them all, then the others.
  let set = await git(["config", "--local", "--replace-all", key, next[0] ?? ""]);
  for (const value of next.slice(1)) {
    if (set.code !== 0) {
      break;
    }
    set = await git(["config", "--local", "--add", key, value]);
  }
  if (set.code !== 0) {
    io.stdout(
      `The desk's git was not set to read the account's token from its store (${lastWords(set)}); the agent hands it to git itself.\n`,
    );
    return;
  }
  io.stdout(
    own !== -1
      ? `The desk's git reads the account's ${GIT_TOKEN_SECRET} through this command as it is started now (${machine.self.join(" ")}): the line a setup wrote before is written again.\n`
      : `The desk's git reads the account's ${GIT_TOKEN_SECRET} from its store when ${origin} asks: nothing is typed, and no copy is kept elsewhere.\n`,
  );
}

/**
 * The service that keeps the runner running (ADR-0085), by the module of this platform: its
 * files written and, for a first setup, its commands run; answers how it stands once it is
 * settled. A refresh runs none of them and never unloads a service, since it may be running
 * under it: what it wrote again is read when the service is next loaded. The service is the
 * one named (ADR-0189); else the one the account is kept by, which a service written only
 * where it is named is where the machine reads its unit, in a setup as in a refresh, and on a
 * refresh where its files are there too, an account on its way to it; else the platform's own,
 * the first by name of those a setup writes without being told. What a service leaves to an
 * administrator of the machine is said as one line and never run. The `PATH` it starts the
 * runner with goes on from the one it has (ADR-0335).
 */
async function settleService(
  io: CliIo,
  machine: SetupMachine,
  desk: string,
  url: string,
  login: string,
  how: "load" | "write",
  account: {
    readonly handle: string;
    readonly named?: Service | undefined;
    /** The account's settings at the console, asked where the words are of them. */
    readonly settings: () => Promise<AgentSettings>;
  },
): Promise<Settled | undefined> {
  const byHand = runnerByHand(desk, url, login, machine.platform);
  const here = servicesOf(machine);
  const input: ServiceInput | undefined =
    machine.self === undefined
      ? undefined
      : {
          desk,
          home: machine.home,
          uid: machine.uid,
          user: machine.user,
          program: [...machine.self, "runner", "--url", url, "--account", login],
          path: undefined,
        };
  let service = account.named ?? here.find((one) => one.named !== true);
  if (account.named === undefined && input !== undefined) {
    for (const one of here.filter((each) => each.named === true)) {
      const planned = one.plan(input);
      if ("problem" in planned || planned.files.length === 0) {
        continue;
      }
      // What the machine reads says it whatever became of the account's own copy: the platform's
      // own service written beside it would start a second runner for the account.
      const read =
        planned.administrator !== undefined && (await machine.exists(planned.administrator.unit));
      const written =
        how === "write" &&
        (await Promise.all(planned.files.map((file) => machine.exists(file.path)))).every(
          (each) => each,
        );
      if (read || written) {
        service = one;
        break;
      }
    }
  }
  if (service === undefined || input === undefined) {
    io.stdout(
      `${service === undefined ? `No service keeps a runner running on ${machine.platform} yet` : "This command does not know how it was started, so it writes no service"}. Start the runner yourself and keep it running: ${byHand}\n`,
    );
    return undefined;
  }
  // The PATH the service has goes on, its own or that of the one the account is moved from.
  const { path: kept, unread: unreadable } = await keptPath(
    machine,
    [service, ...here.filter((one) => one !== service)],
    input,
  );
  const looked = await servicePath(machine, kept);
  const planned = (path: string | undefined) =>
    service.plan({
      ...input,
      program: serviceProgram(machine, input.program, path),
      path,
    });
  let plan = planned(looked.path);
  let unfit = "";
  if ("problem" in plan && kept !== undefined) {
    // What is new has the room of the folders that are gone, and where that is not enough the
    // service goes on with the PATH it has.
    const { problem } = plan;
    const short = await shortened(
      machine,
      looked.path ?? "",
      (path) => !("problem" in planned(path)),
    );
    const alone = short ?? (await servicePath({ ...machine, searchPath: undefined }, kept));
    const goesOn = planned(alone.path);
    if (!("problem" in goesOn)) {
      unfit =
        short === undefined
          ? `Not added to the PATH the runner is started with, since ${problem}: ${looked.added.join(", ")}.\n`
          : `Taken out of the PATH the runner is started with, as folders that are not there, since ${problem}: ${short.gone.join(", ")}.\n`;
      plan = goesOn;
    }
  }
  if ("problem" in plan) {
    throw failed(
      `The ${service.name} service is not written: ${plan.problem}. Start the runner yourself and keep it running: ${byHand}`,
    );
  }
  let changed = false;
  for (const file of plan.files) {
    if ((await machine.read(file.path)) !== file.text) {
      await machine.write(file.path, file.text, file.mode);
      changed = true;
    }
  }
  // Said also where nothing was written: whoever put a tool's folder into the PATH for this reads
  // why the runner is started without it.
  const its = "the PATH the runner is started with";
  const leftOut: readonly (readonly [string, readonly string[]])[] = [
    [`Left out of ${its}, as folders that do not last`, looked.left],
    [`Left out of ${its}, as folders without their whole path`, looked.relative],
    [`Not added to ${its}, as folders that are not there`, looked.absent],
    [
      `Not added to ${its}, as folders it has by another name`,
      looked.doubled.map(({ folder, as }) => `${folder} (there as ${as})`),
    ],
  ];
  for (const [why, folders] of leftOut.filter(([, some]) => some.length > 0)) {
    io.stdout(`${why}: ${folders.join(", ")}.\n`);
  }
  io.stdout(unfit);
  if (unreadable !== undefined) {
    io.stdout(
      `The PATH in ${unreadable} is written in a way this command does not read, so none of its folders was kept.\n`,
    );
  }
  const where = plan.files.map((file) => file.path).join(", ");
  // What only an administrator writes: in place once the system's file holds what was planned.
  const asks = plan.administrator;
  const there = asks === undefined ? undefined : await machine.read(asks.unit);
  const installed = asks === undefined || there === asks.text;
  // A unit there that says something else is what the runner goes on with, the program it names
  // among it: a folder taken away before the line is run takes the runner with it.
  const meanwhile =
    there === undefined
      ? ""
      : "Until that line is run, the runner goes on with the unit that is there and with what it names: where that is the folder of an older Node.js, keep the folder until then.\n";
  const theirs =
    asks === undefined
      ? ""
      : `An administrator of this machine runs this line once, in a shell of their own and never from a session of @${account.handle}'s own, which it would end; its last words say whether the runner runs:\n${asks.line}\n${meanwhile}`;
  const withoutLogin = service.withoutLogin === true;
  const without = withoutLogin
    ? withoutLoginWords(machine, url, account.handle, await account.settings())
        .map((line) => `${line}\n`)
        .join("")
    : "";
  const said = (step: ServiceCommand): string => `${step.command} ${step.args.join(" ")}`;
  // A command of the service's, tried as often as it says, a second apart.
  const run = async (step: ServiceCommand): Promise<Ran> => {
    let ran = await machine.run(step.command, step.args, { env: step.env });
    for (let tried = 1; ran.code !== 0 && tried < (step.tries ?? 1); tried += 1) {
      await io.sleep(SERVICE_TRY_PAUSE_MS);
      ran = await machine.run(step.command, step.args, { env: step.env });
    }
    return ran;
  };
  if (how === "write") {
    if (!changed && installed) {
      io.stdout(`The ${service.name} service is as it was (${where}).\n`);
      return undefined;
    }
    if (asks !== undefined) {
      io.stdout(
        installed
          ? `The ${service.name} service is written again (${where}), and what the machine reads (${asks.unit}) holds the same: nothing is left to do.\n`
          : `The ${service.name} service is written (${where}), and what the machine reads (${asks.unit}) is not that yet. ${theirs}${without}`,
      );
      return undefined;
    }
    // What has the system read the file anew ends nothing that runs: a refresh runs that much.
    const unread: string[] = [];
    for (const step of plan.reread ?? []) {
      if ((await run(step)).code !== 0) {
        unread.push(said(step));
      }
    }
    io.stdout(
      `The ${service.name} service is written again (${where}). It is read ${plan.reload}${unread.length === 0 ? "" : ` Run this first, which did not succeed here: ${unread.join("; ")}.`}\n`,
    );
    return undefined;
  }
  const left: string[] = [];
  for (const step of plan.commands) {
    const ran = await run(step);
    if (ran.code === 0) {
      continue;
    }
    if (step.mayFail !== true) {
      // Where the account has no login at the screen to load a service into, the service that
      // needs none is said with its whole line (ADR-0292): nothing of it is written unasked.
      const outlives = withoutLogin
        ? undefined
        : here.find((one) => one.withoutLogin === true && one.name !== service.name);
      const instead =
        outlives !== undefined && (await screenOf(machine)) === "none"
          ? ` ${machine.user} is not logged in at this machine's screen, and the ${outlives.name} service needs no login: in ${desk}, ${lineToRun(`console agent setup --refresh --service ${outlives.name}`)}, then the line it prints, run once by an administrator of the machine.`
          : "";
      throw failed(
        `The ${service.name} service is written (${where}) and was not loaded: ${said(step)} said: ${lastWords(ran)}. ${plan.failing}${instead} Or start the runner yourself and keep it running: ${byHand}`,
      );
    }
    if (step.otherwise !== undefined) {
      left.push(step.otherwise);
    }
  }
  const starts = withoutLogin
    ? `the machine, as the OS account ${machine.user} and with nobody logged in`
    : `the OS account ${machine.user}`;
  const rest = `${left.map((line) => `${line}\n`).join("")}${without}`;
  if (asks !== undefined && !installed) {
    io.stdout(
      `The ${service.name} service is written (${where}) and not loaded yet: that takes an administrator, once. ${theirs}From then on the runner starts with ${starts}, and is started again when it ends. Its own lines are in ${plan.log}.\n${rest}`,
    );
    return { log: plan.log, waits: true, withoutLogin, service: service.name, desk };
  }
  io.stdout(
    `The ${service.name} service is written (${where}) and ${asks === undefined ? "loaded" : `installed as it is written (${asks.unit})`}: the runner starts with ${starts}, and is started again when it ends. Its own lines are in ${plan.log}.\n${rest}`,
  );
  return { log: plan.log, waits: false, withoutLogin, service: service.name, desk };
}

/**
 * Signs the command in as the account a setup is for (ADR-0088), unless it is already:
 * a connection that asks to be the account itself, opened in the machine's browser and approved
 * there by the account. A sign-in that turns out to be anybody else's is given up at once:
 * nobody answers for the account but the account.
 */
async function signInAsAccount(
  io: CliIo,
  machine: SetupMachine,
  url: string,
  setup: RestAgentSetup,
): Promise<ConsoleClient> {
  const { handle, login } = setup.account;
  const isAccount = (me: Me): boolean =>
    me.person?.kind === "agent" && me.person.handle === handle && me.session?.kind === "command";
  const credentials = (await loadCredentials(io)) ?? EMPTY_CREDENTIALS;
  for (const kept of loginsAt(credentials, url)) {
    if (kept.self !== true) {
      continue;
    }
    const client = clientOf(io, url, kept.token);
    const me = await answeredOrNothing(client.me());
    if (me !== undefined && isAccount(me)) {
      // The default console here, as a sign-in below leaves it: what the account runs outside a
      // session of its runner goes to its own console too.
      // Read again, since another command may have kept a login while the console answered.
      const now = (await loadCredentials(io)) ?? credentials;
      if (now.default !== url) {
        await io.store.save({ ...now, default: url });
      }
      io.stdout(`This command is signed in as @${handle} here already.\n`);
      return client;
    }
  }
  const anonymous = clientOf(io, url);
  // What the account's page shows beside the session: the OS account, and the machine.
  const label = `console as ${machine.user}`;
  const begun = await anonymous.connect({
    agent: io.hostname === undefined ? label : `${label} on ${io.hostname}`,
    as: "self",
  });
  // The address is the console's own, or it is not opened: what a console answers is not run.
  const opened =
    URL.canParse(begun.url) && new URL(begun.url).origin === url
      ? await machine.open(begun.url)
      : false;
  // The end of the wait is a moment as any other the command prints (ADR-0035), as a login's
  // is: in the workspace's time zone where a login at this console kept it, as the API gave it
  // where none has.
  setMomentZone(credentials.logins.find((kept) => kept.url === url)?.timeZone);
  io.stdout(
    `${opened ? `The page is opened in this machine's browser: ${begun.url}` : `Open ${begun.url} in this machine's browser`}. Sign in there as ${login}, check that the page shows the code ${begun.code}, and say that it is you. On a machine without a screen, open the address in any browser that is signed in as the account.\nWaiting for that, until ${moment(begun.expiresAt)}.\n`,
  );
  let secret: string;
  for (;;) {
    await io.sleep(begun.interval * 1000);
    let claim: RestClaim;
    try {
      claim = await anonymous.claimConnection(begun.secret);
    } catch (error) {
      if (error instanceof ApiError && error.code === "connect.not_found") {
        throw failed(
          "Nobody said in time that this command is the account, someone said it is not theirs, or its code made way for others at a console where many asked at once. Nothing was set up. Run the line again for a new code.",
        );
      }
      throw error;
    }
    if (claim.status === "signed_in" || claim.status === "connected") {
      secret = claim.secret;
      break;
    }
  }
  const client = clientOf(io, url, secret);
  const me = await client.me();
  if (!isAccount(me)) {
    const over = await client.giveUpToken().then(
      () => "That sign-in is given up",
      () =>
        "That sign-in could not be given up, and stands among their sign-ins until it is ended there",
    );
    throw failed(
      `The page said that this command is ${me.person?.login ?? "nobody"}, who is not @${handle}. ${over}, and nothing was set up. Sign out of the console in that browser, sign in as ${login}, and run the line again.`,
    );
  }
  await keep(io, url, secret, undefined, true, true, false);
  io.stdout(
    `Signed in as @${handle}: what this command does from now on, the account does. The session is kept while it is used.\n`,
  );
  return client;
}

/** Looks for a little while whether the runner that was started is heard from, and says how it stands. */
async function awaitRunner(
  io: CliIo,
  client: ConsoleClient,
  handle: string,
  heardBefore: string | null,
  settled: Settled,
): Promise<boolean> {
  for (let tries = 0; tries < RUNNER_HEARD_TRIES; tries += 1) {
    await io.sleep(RUNNER_HEARD_PAUSE_MS);
    const found = await client.agent(handle).catch(() => undefined);
    const heard = found?.state?.heardAt ?? null;
    const said = found?.runner?.machine ?? null;
    if (heard !== null && heard !== heardBefore && said !== null) {
      io.stdout(
        `The runner is heard from: ${said.name}, ${said.os}, OS account ${said.user}. @${handle} is set up on this machine.\n`,
      );
      return true;
    }
  }
  io.stdout(
    settled.waits
      ? "The runner is not heard from yet: it starts once the line above was run, and the account's page says when it is heard from.\n"
      : `The runner is not heard from yet. Its own lines are in ${settled.log}: read them, since they say what it lacks; the account's page says when it is heard from.\n`,
  );
  return false;
}

/** How often, and how many times, a setup looks whether the agent's first session has begun. */
const FIRST_SESSION_PAUSE_MS = 2000;
const FIRST_SESSION_TRIES = 30;

/**
 * What a setup ends with (ADR-0140): whether the agent's first session has begun, where to
 * watch it, and that the machine's part ends here, since everything after is the agent's own.
 */
async function handOver(
  io: CliIo,
  machine: SetupMachine,
  client: ConsoleClient,
  url: string,
  handle: string,
  settled: Settled,
  /** Whether the runner was heard from: it is not yet where it waits for an administrator's line. */
  heard: boolean,
): Promise<void> {
  const log = settled.log;
  let began = false;
  for (let tries = 0; heard && tries < FIRST_SESSION_TRIES && !began; tries += 1) {
    const found = await client.agent(handle).catch(() => undefined);
    began = (found?.runner?.session ?? null) !== null;
    if (!began) {
      await io.sleep(FIRST_SESSION_PAUSE_MS);
    }
  }
  // The task for its setup, where its plate holds one: an account a console before 0.6.4 made
  // has the one that console wrote, and keeps it (ADR-0181).
  const plate = await client.work().catch(() => undefined);
  const first = plate?.tasks.find((one) => one.task.title === onboardingTitle(handle));
  // What a logout ends, first: it comes with nobody asking, and a restart's advice mends none of it.
  const inALogin = await inALoginWords(machine, settled.service, settled.desk);
  const inTheWay = [
    ...(inALogin === undefined ? [] : [inALogin]),
    ...(await standsInTheWay(machine, settled.withoutLogin)),
  ];
  const systemPage = systemPageWords(machine.platform);
  const lines = [
    began
      ? `@${handle}'s session has begun: the agent is at work.`
      : heard
        ? `No session has begun yet: one begins when something wakes @${handle}.`
        : `No session has begun yet: the runner starts once the line above was run, and a session begins when something wakes @${handle}.`,
    `Watch it: ${url}${agentHref(handle)}`,
    ...(first === undefined
      ? []
      : [
          `Its first task: #${first.task.number} "${first.task.title}" in ${first.project.key}, ${url}${taskHref(first.project.key, first.task.number)}`,
        ]),
    `That is the machine prepared: stop here. What comes next, its sign-ins, its tokens, its desk's repository, its profile and its messenger, is @${handle}'s own, done in its own session: do none of it for it.`,
    `What you change on this machine afterwards, say to it: ${lineToRun('console agent wake me "<what changed>"')}`,
    // What holds the machine awake is the runner's own helper: nothing to ask before it runs.
    awakeWords(machine.platform, heard ? await heldAwake(machine) : undefined, log),
    ...(inTheWay.length === 0
      ? []
      : [
          `What on this machine still leaves @${handle} unheard with nobody there, for whoever keeps the machine to change or to accept:`,
          ...inTheWay.map((line) => `- ${line}`),
        ]),
    // The one page for this machine's system, said once here and in no session (ADR-0292).
    ...(systemPage === undefined ? [] : [systemPage]),
  ];
  io.stdout(`${lines.join("\n")}\n`);
}

// Derives a machine again (ADR-0088): by the account's own command, in its desk, when the
// services or the account changed. It writes what is missing of the desk and the service where
// it changed, and says the services as they are now; what the agent wrote stays the agent's.
const agentRefresh = async (values: Values, io: CliIo): Promise<number> => {
  const machine = io.machine;
  if (machine === undefined) {
    throw failed("A machine cannot be set up from here.");
  }
  if (text(values, "driver") !== undefined) {
    throw misuse(
      `A refresh changes no product: which one the account runs in is its setting, changed with ${lineToRun("console agent settings --set driver=<name>")}.`,
    );
  }
  const named = serviceNamed(values, machine);
  const session = await open(io, values);
  const me = await session.client.me();
  const person = me.person;
  if (person === null || person.kind !== "agent" || me.session?.kind !== "command") {
    throw failed(
      `A machine is refreshed by the agent account's own command, signed in as the account. One is set up from an invitation a supervisor makes: ${lineToRun("console agent setup --console <origin> --code <code>")}.`,
    );
  }
  const handle = person.handle ?? person.login;
  const desk = await settleDesk(
    io,
    machine,
    session.client,
    person,
    me.workspace,
    session.url,
    values,
  );
  if (!on(values, "no-service")) {
    await settleService(io, machine, desk, session.url, person.login, "write", {
      handle,
      named,
      settings: async () => (await session.client.agentSettings("me")).settings,
    });
  }
  const services = deskServicesOf(me.workspace, handle);
  io.stdout(
    services.length === 0
      ? `${me.workspace.name} names no service for its agents.\n`
      : `The services ${me.workspace.name} names now, with what @${handle} is called at each:\n${services
          .map(
            (one) =>
              `  ${one.role}: ${one.name}${one.account === undefined ? "" : `, as ${one.account}`}`,
          )
          .join("\n")}\nWhere the desk says otherwise, put its AGENTS.md right: it is yours.\n`,
  );
  return EXIT.ok;
};

/** What `--cloud` is said with besides, of the setup's own words: the desk's folder, and nothing of a machine that is kept. */
const NOT_IN_CLOUD = Object.keys(SETUP_FLAGS).filter((flag) => flag !== "cloud" && flag !== "desk");

// The desk of an account whose product works on its provider's machines (ADR-0393), made by the
// one line its place there runs and its agent says again: `setup-cloud.ts` has what it does. With
// no sign-in at all it is the place's script that runs it, before the place's variables are set.
const agentSetupInCloud = async (values: Values, io: CliIo): Promise<number> => {
  const machine = io.machine;
  if (machine === undefined) {
    throw failed("A desk cannot be set up from here.");
  }
  const other = NOT_IN_CLOUD.find((flag) => values[flag] !== undefined);
  if (other !== undefined) {
    throw misuse(`--cloud goes with --desk alone, and not with --${other}.`);
  }
  const { CONSOLE_URL: at, CONSOLE_TOKEN: token } = io.env;
  if ((at === undefined) !== (token === undefined)) {
    const says = `This environment has ${at === undefined ? "CONSOLE_TOKEN and no CONSOLE_URL" : "CONSOLE_URL and no CONSOLE_TOKEN"}: the command signs in by both.`;
    throw failed(variablesAnew(says, readsAsOrigin(at), io.env));
  }
  const nobody =
    at === undefined &&
    text(values, "url") === undefined &&
    ((await loadCredentials(io))?.logins ?? []).length === 0;
  const { done, says } = await setUpInCloud(
    { machine, env: io.env, named: text(values, "desk") },
    nobody ? undefined : await openOwn(io, values),
  );
  if (!done) {
    throw failed(says);
  }
  io.stdout(`${says}\n`);
  return EXIT.ok;
};

// Sets a machine up for an agent account (ADR-0088), from the line of its invitation: prints the
// guide the code opens, which is asked of the console the line names without a sign-in, since
// the command is signed in nowhere there yet; then signs the command in as the account, settles
// the desk and the service that keeps the runner running, and says how the runner stands.
const agentSetup = async (args: readonly string[], asked: CliIo): Promise<number> => {
  // A setup is not begun again for one request too many: its code and its sign-in are used once.
  const io = patiently(asked);
  const { values } = parse(args, SETUP_FLAGS, false);
  if (on(values, "cloud")) {
    return agentSetupInCloud(values, io);
  }
  if (on(values, "refresh")) {
    return agentRefresh(values, io);
  }
  const wanted = text(values, "console") ?? text(values, "url");
  const given = text(values, "code");
  if (wanted === undefined || given === undefined) {
    throw misuse(setupUsage());
  }
  const code = normalizeConnectCode(given);
  if (code === undefined) {
    throw misuse(
      "Not a code. An invitation's code is eight letters and digits, as ABCD-EFGH; copy it from the line you were given.",
    );
  }
  const url = originOf(wanted);
  goingTo(url);
  let setup: RestAgentSetup;
  try {
    setup = await clientOf(io, url).agentSetup(code);
  } catch (error) {
    if (error instanceof ApiError && error.code === "setup.not_found") {
      throw failed(
        `No setup has that code at ${url}: it was never made, its day has passed, or the account's command has signed in already. A supervisor of the account makes a new one: ${lineForAnother("console agent invite <handle>")}.`,
      );
    }
    throw error;
  }
  const guide = setupGuideOf(setup, code);
  if (on(values, "json")) {
    const told = own("console agent setup, its guide", {
      ...guide,
      sections: guide.sections.map((section) =>
        own("console agent setup, a section of its guide", {
          ...section,
          steps: section.steps.map((step) => own("console agent setup, a step of a section", step)),
        }),
      ),
    });
    const read = own("console agent setup", { setup, guide: told });
    io.stdout(`${JSON.stringify(read, null, 2)}\n`);
    return EXIT.ok;
  }
  io.stdout(`${setupGuideText(guide, moment)}\n`);
  if (on(values, "guide")) {
    return EXIT.ok;
  }
  const machine = io.machine;
  if (machine === undefined) {
    throw failed("A machine cannot be set up from here. The guide above says what a setup takes.");
  }
  const { handle } = setup.account;
  io.stdout(
    `\nSetting this machine up for @${handle}, in the OS account ${machine.user}${io.hostname === undefined ? "" : ` on ${io.hostname}`}.\n`,
  );
  // The machine first (ADR-0140): everything that is missing is said at once, before anyone is
  // asked to sign in, and nothing is set up on a machine the runner could not work on.
  // The product is the one whoever runs this names, or the one the account's settings name
  // (ADR-0385), and the first that answers where neither does.
  const drivers = ownRunnerModules({ user: machine.user }).drivers;
  const driverNamed = text(values, "driver");
  if (driverNamed !== undefined && drivers.get(driverNamed) === undefined) {
    throw misuse(
      `Not a driver this command has: ${driverNamed}. It has: ${drivers.names().join(", ")}.`,
    );
  }
  const driver = driverNamed ?? setup.driver ?? undefined;
  if (driver !== undefined && drivers.get(driver) === undefined) {
    throw failed(
      `The account's settings name the driver ${driver}, which this command does not have. It has: ${drivers.names().join(", ")}. Nothing was set up. Install the console's version of the command (${updateWords(io, io.consoleVersion?.())}) and run the line again, or name another with --driver, which changes the account's setting.`,
    );
  }
  const service = serviceNamed(values, machine);
  // The agent's browser (ADR-0151): a Chrome with no window where nobody says another.
  const named = text(values, "browser");
  const browser = SETUP_BROWSERS.find((one) => one === named);
  if (named !== undefined && browser === undefined) {
    throw misuse(
      `Not a browser this command sets up: ${named}. It has: ${SETUP_BROWSERS.join(", ")}; --no-browser is for none.`,
    );
  }
  if (named !== undefined && on(values, "no-browser")) {
    throw misuse("Say one of --browser <name> and --no-browser.");
  }
  const look = await lookAtMachine(machine, {
    driver,
    kept: driverNamed === undefined && driver !== undefined,
    browser: on(values, "no-browser") ? "none" : (browser ?? "headless"),
  });
  if (look.missing.length > 0) {
    throw failed(
      `This machine lacks what the setup needs. Install each yourself, without asking, and run the line again:\n${look.missing.map((line) => `- ${line}`).join("\n")}`,
    );
  }
  io.stdout(
    `The machine has what the setup needs: git${look.product === undefined ? "" : `, ${look.product}`}${look.browser === undefined ? "" : BROWSER_FOUND[look.browser]}.\n${look.notes.map((line) => `${line}\n`).join("")}`,
  );
  const client = await signInAsAccount(io, machine, url, setup);
  const me = await client.me();
  if (me.person === null) {
    throw failed("The console does not know this sign-in any more. Run the line again.");
  }
  // When a runner of the account was heard last: what tells the one started here from it below.
  const heardBefore = (await answeredOrNothing(client.agent(handle)))?.state?.heardAt ?? null;
  const desk = await settleDesk(
    io,
    machine,
    client,
    me.person,
    me.workspace,
    url,
    values,
    { ...look, named: driverNamed !== undefined },
    service?.withoutLogin === true,
  );
  if (on(values, "no-service")) {
    io.stdout(
      `No service is written, as asked. Start the runner yourself and keep it running: ${runnerByHand(desk, url, me.person.login, machine.platform)}\n`,
    );
    return EXIT.ok;
  }
  const settled = await settleService(io, machine, desk, url, me.person.login, "load", {
    handle,
    named: service,
    settings: async () => (await client.agentSettings("me")).settings,
  });
  if (settled !== undefined) {
    const heard = await awaitRunner(io, client, handle, heardBefore, settled);
    // A runner that waits for an administrator's line is not heard from yet, and the machine's
    // part ends here all the same.
    if (heard || settled.waits) {
      await handOver(io, machine, client, url, handle, settled, heard);
    }
  }
  return EXIT.ok;
};

const deskUsage = (): string =>
  `Say at most one directory: ${lineToRun("console desk [<directory>] [--web]")}`;

/**
 * What is next in a new desk, in order, as a person says it to their agent there (ADR-0115,
 * ADR-0122): first the desk is set up as a repository, by the skill for that in the
 * organization's pack; then the person is asked what they want to keep and to see, and the
 * desk is shaped to it, by the skill the command ships, named with its place.
 */
function deskNext(web: boolean, skillsDir: string | undefined): [string, string] {
  return [
    `Set this desk up as a repository of mine${web ? " and bring its pages up" : ""}, with the skill for it in the organization's pack where it has one: ${lineToRun('console skills --search "desk setup" --limit 5')}`,
    `Ask me what I want to keep and to see here, and shape the desk to it, as the skill keeping-a-desk says, shipped with the console command${skillsDir === undefined ? " (in the skills folder of the package @skillcdn/console, which this build has none of beside it)" : `: ${ownSkillPath(skillsDir, "keeping-a-desk")}`}`,
  ];
}

/** The files of the shell of a desk's pages as they are written: the two words the template leaves filled in. */
function deskWebFiles(
  template: ReadonlyMap<string, string>,
  version: string,
  title: string,
): [string, string][] {
  return [...template]
    .filter(([path]) => !path.split("/").some((part) => part === ".." || part.length === 0))
    .map(([path, body]) => [
      path,
      body.replaceAll("__VERSION__", version).replaceAll("__TITLE__", title),
    ]);
}

/** A count with its word, the word in the plural where the count is not one. */
const counted = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

// The check of a desk's records (ADR-0117): every file under `records/` read as the format's
// schemas read it, and each problem said with its file. It asks nothing of the console and
// needs no sign-in: an agent that wrote a record runs it before it commits, and nobody needs
// a page to know that the records are right.
const deskCheck = async (args: readonly string[], io: CliIo): Promise<number> => {
  const { values, positionals } = parse(args, {});
  if (positionals.length > 1) {
    throw misuse(`Say at most one directory: ${lineToRun("console desk check [<directory>]")}`);
  }
  const at = io.recordsAt?.(positionals[0] ?? ".");
  if (at === undefined) {
    throw failed("A desk's records cannot be read from here.");
  }
  const found = await checkRecords(at.files);
  if (on(values, "json")) {
    const read = own("console desk check", {
      directory: at.directory,
      ...found,
      collections: found.collections.map((one) =>
        own("console desk check, one of collections", one),
      ),
      problems: found.problems.map((one) =>
        own("console desk check, one of problems or notes", one),
      ),
      notes: found.notes.map((one) => own("console desk check, one of problems or notes", one)),
    });
    io.stdout(`${JSON.stringify(read, null, 2)}\n`);
  } else if (!found.found) {
    io.stdout(
      `No collection is kept in ${at.directory}: ${RECORDS_DIR}/${RECORDS_INDEX_FILE} is not there. What else is under ${RECORDS_DIR}/ is the desk's own shape, and not this check's to read. Where a collection is wanted, the skill keeping-a-desk says how one is kept (collections.md).\n`,
    );
  } else {
    const kept = found.collections.map(
      (one) =>
        `  ${one.key}: ${counted(one.items, "item")}, ${counted(one.uses, "use")}, ${counted(one.metricRows, "row of figures", "rows of figures")}`,
    );
    io.stdout(
      [
        ...found.problems.map((one) => `${one.file}: ${one.problem}`),
        ...found.notes.map((one) => `note: ${one.file}: ${one.problem}`),
        ...(found.problems.length === 0
          ? [
              `The records in ${at.directory} read right: ${counted(found.collections.length, "collection")}.`,
            ]
          : found.collections.length === 0
            ? []
            : ["What reads:"]),
        ...kept,
        "",
      ].join("\n"),
    );
  }
  if (found.problems.length > 0) {
    throw failed(
      `${counted(found.problems.length, "problem")} in the records of ${at.directory}. Mend the files and run this again.`,
    );
  }
  return EXIT.ok;
};

// A person's desk (ADR-0115): its files, the least (ADR-0122), each only where no file of that
// name is there, in `desk` here, as an agent account's is called, or the directory named; with
// --web, the shell of the desk's pages in `web/`, where that holds nothing yet. The command
// writes and stops, and its last lines say what is next, in order, for an agent to go on with:
// making the desk a repository is a skill's, of the organization's pack, and shaping it to what
// the person asks to keep and to see is the skill keeping-a-desk's, which the command ships.
// An agent account's desk is setup's: for one, the command writes the shell alone, with --web,
// into the desk it names.
const desk: Command = async (args, io) => {
  if (args[0] === "check") {
    return deskCheck(args.slice(1), io);
  }
  const { values, positionals } = parse(args, { web: { type: "boolean" } });
  if (positionals.length > 1) {
    throw misuse(deskUsage());
  }
  const session = await open(io, values);
  const me = await session.client.me();
  const person = me.person;
  if (person === null) {
    throw failed(`The console does not know this token. Sign in again: ${signInAgain()}`);
  }
  // An agent account's desk is setup's, and none of its own files is written here (ADR-0115).
  // The shell of its pages is the one thing this command writes for it, into the desk it names
  // (ADR-0122): a desk's pages are its member's, whichever kind of member that is.
  const ofAgent = person.kind === "agent";
  if (ofAgent && !on(values, "web")) {
    throw failed(
      `${whoOf(person)} is an agent account: its desk is settled by ${lineToRun("console agent setup")}, on its own machine, and nothing is written here. In that desk, ${lineToRun("console agent setup --refresh")} derives it again, and ${lineToRun("console desk . --web")} writes the shell of its pages.`,
    );
  }
  const machine = io.machine;
  if (machine === undefined) {
    throw failed("A desk cannot be written from here.");
  }
  const [named] = positionals;
  // A desk made under a directory that works in a project would work in it too, and every
  // checkout under its work/ with it: what the folder above says, a desk must not inherit.
  const above = named === undefined || !isAbsolute(named) ? await io.directory.load() : undefined;
  if (above !== undefined) {
    throw failed(
      `This directory works in the project ${above.project} (${DIRECTORY_FILE} here or in a directory above), and a desk made inside it would work there too. A desk is bound to no project: make it elsewhere, ${lineToRun("console desk <directory>")}.`,
    );
  }
  const dir = machine.path(named ?? DESK_FOLDER);
  if (ofAgent && !(await machine.exists(machine.path(dir, "AGENTS.md")))) {
    throw failed(
      `${dir} holds no AGENTS.md, so it is no desk, and nothing is written. An agent account's desk is settled by ${lineToRun("console agent setup")}; in it: ${lineToRun("console desk . --web")}`,
    );
  }
  const input = {
    person: { name: person.name ?? person.login, login: person.login },
    console: { url: session.url, workspace: me.workspace.name },
    // What a command typed in the desk says to go to that console, where this one was made with it.
    says: flagsWhereUnbound().trim(),
    // The language to write to them in (A-F6): theirs, else the workspace's, else none is said.
    language: readingLanguage(me) ?? undefined,
  };
  // The shell of the pages is settled before anything is written, so that a command that cannot
  // write it writes nothing.
  const webDir = machine.path(dir, "web");
  const webKept = on(values, "web") && (await machine.holds(webDir));
  let shell: [string, string][] | undefined;
  if (on(values, "web") && !webKept) {
    const template = await io.deskWebTemplate?.();
    if (template === undefined || template.size === 0) {
      throw failed(
        `This command's package carries no shell of a desk's pages (template/desk-web): nothing is written.${ofAgent ? "" : " Without --web, the desk alone is written."}`,
      );
    }
    if (io.version === undefined) {
      throw failed(
        `This command does not know its version, so it cannot say which package the desk's pages are built on: nothing is written.${ofAgent ? "" : " Without --web, the desk alone is written."}`,
      );
    }
    shell = deskWebFiles(template, io.version, deskWebTitleOf(input.person));
  }
  const written: string[] = [];
  const kept: string[] = [];
  for (const [path, body] of ofAgent ? [] : personDeskFiles(input)) {
    const file = machine.path(dir, path);
    if (await machine.exists(file)) {
      kept.push(path);
    } else {
      await machine.write(file, body, 0o644);
      written.push(path);
    }
  }
  const lines = ofAgent
    ? []
    : [
        written.length === 0
          ? `The desk at ${dir} is there already, and is left as it is.`
          : kept.length === 0
            ? `A new desk is written at ${dir} (${written.join(", ")}), for ${person.login}. It is yours from now on: to edit, and to make a repository of.`
            : `The desk at ${dir} gains ${written.join(", ")}; ${kept.join(", ")} ${kept.length === 1 ? "was there and is left as it is" : "were there and are left as they are"}.`,
      ];
  const shellNames = (shell ?? []).map(([path]) => path);
  for (const [path, body] of shell ?? []) {
    await machine.write(machine.path(webDir, ...path.split("/")), body, 0o644);
  }
  if (shell !== undefined) {
    lines.push(
      `The shell of its pages is written in ${webDir} (${shellNames.join(", ")}), on @skillcdn/console ${io.version}: one empty page of your own until you say what you want to see, served from this machine by ${lineToRun("console serve")} once it is built${shellNames.includes("README.md") ? "; its README.md says how" : ""}.`,
    );
  } else if (webKept) {
    lines.push(`${webDir} holds something already, and is left as it is.`);
  }
  const web = on(values, "web")
    ? own("console desk, its web", {
        directory: webDir,
        written: shellNames,
        version: shell === undefined ? null : (io.version ?? null),
      })
    : null;
  // An agent account that asked for the shell is shaping its desk already: nothing is next.
  // So is a person who asked for the shell in a desk that was there: the two lines printed
  // again sent a fresh agent back to the repository's setup in the middle of building a page.
  const shaping = ofAgent || (web !== null && written.length === 0);
  const next: string[] = shaping ? [] : deskNext(web !== null, io.skillsDir);
  answer(io, session, own("console desk", { directory: dir, written, kept, web, next }), () =>
    (next.length === 0
      ? lines
      : [
          ...lines,
          "Next, in that folder, say these to your agent in order; an agent that ran this command goes on with them there:",
          "",
          ...next.map((line, index) => `${index + 1}. ${line}`),
        ]
    ).join("\n"),
  );
  return EXIT.ok;
};

// One agent account by its handle; with --avatar, its picture written as a file (ADR-0084): the
// parts are drawn here, by the package's own function, and the console sends no picture.
/** How much of the end of the product's record of a conversation a report is made from: a turn's lines, of a record of any length. */
const RECORD_TAIL_BYTES = 16 * 1024 * 1024;

// `agent record` (ADR-0383), run by a hook of the product where the product works on a machine
// the account's runner cannot reach, as a turn ends: it reads what the hook is handed on
// standard input, makes a report of the turn from the product's own record of it, and sends
// it as the account. It prints nothing on standard output, and never ends with 2, which the
// product reads of a hook as "do not stop, and read this": whatever fails is one line on
// standard error and the end 1, and the turn ends as it would have.
const agentRecord = async (args: readonly string[], io: CliIo): Promise<number> => {
  try {
    const { values, positionals } = parse(args, {});
    if (positionals.length > 0) {
      throw failed(
        `console agent record takes no word: a hook of the product hands it, on standard input, where the conversation's record is.`,
      );
    }
    // What the product tells a session on its provider's machines of itself. A desk's hooks run
    // in a session on any machine: one that is none there has no runner that waits for a report
    // of it, and nothing is wrong.
    const there = io.env.CLAUDE_CODE_REMOTE_SESSION_ID;
    if (there === undefined || there.length === 0) {
      return EXIT.ok;
    }
    if (claudeConversationOf(there) === undefined) {
      // It is at the provider's, and its reports would reach nobody: a hook that said nothing
      // of it would leave the desk's hooks to be looked for. The name is a word from outside.
      const name = redactorOf([])(there).replace(/[^A-Za-z0-9._:-]/g, "_");
      throw failed(
        `CLAUDE_CODE_REMOTE_SESSION_ID names no session this command can read (${name.length > 40 ? `${name.slice(0, 40)}\u2026` : name}): the turn is not reported.`,
      );
    }
    const hook = claudeHookOf(await io.readStdin(), there);
    if (hook?.transcript === undefined) {
      throw failed(
        `Standard input names no record of a conversation: console agent record is run by a hook of the product, which hands it one.`,
      );
    }
    const session = await open(io, values);
    const tail =
      io.readTail === undefined
        ? { bytes: await io.readBytes(hook.transcript), partial: false }
        : await io.readTail(hook.transcript, RECORD_TAIL_BYTES);
    const lines = new TextDecoder().decode(tail.bytes).split("\n");
    if (tail.partial) {
      // The first line of an end begins in its middle.
      lines.shift();
    }
    const report = claudeReportOf(lines, hook, tail.partial);
    if (report === undefined) {
      // No line of a turn: nothing to report, and nothing failed.
      return EXIT.ok;
    }
    await session.client.sendAgentReport(report);
    return EXIT.ok;
  } catch (error) {
    const words =
      error instanceof ApiError
        ? `${error.code}: ${error.message}`
        : error instanceof Error
          ? error.message
          : "it failed";
    io.stderr(`console agent record: ${words.split("\n")[0] ?? ""}\n`);
    return EXIT.failed;
  }
};

const agent: Command = async (args, io) => {
  if (args[0] === "new") {
    return agentNew(args.slice(1), io);
  }
  if (
    args[0] === "tell" ||
    args[0] === "interrupt" ||
    args[0] === "stop" ||
    args[0] === "restart" ||
    args[0] === "reset" ||
    args[0] === "wake"
  ) {
    return agentSignal(args[0], args.slice(1), io);
  }
  if (args[0] === "set") {
    return agentSet(args.slice(1), io);
  }
  if (args[0] === "signals") {
    return agentSignals(args.slice(1), io);
  }
  if (args[0] === "record") {
    return agentRecord(args.slice(1), io);
  }
  if (args[0] === "turns") {
    return agentTurns(args.slice(1), io);
  }
  if (args[0] === "messages") {
    return agentMessages(args.slice(1), io);
  }
  if (args[0] === "say") {
    return agentSay(args.slice(1), io);
  }
  if (args[0] === "listen") {
    return agentListen(args.slice(1), io);
  }
  if (args[0] === "hear") {
    return agentHear(args.slice(1), io);
  }
  if (args[0] === "settings") {
    return agentSettings(args.slice(1), io);
  }
  if (args[0] === "move") {
    return agentMove(args.slice(1), io);
  }
  if (args[0] === "invite") {
    return agentInvite(args.slice(1), io);
  }
  if (args[0] === "setup") {
    return agentSetup(args.slice(1), io);
  }
  if (args[0] === "secrets") {
    return agentSecrets(args.slice(1), io);
  }
  if (args[0] === "secret") {
    return agentSecret(args.slice(1), io);
  }
  const { values, positionals } = parse(args, {
    avatar: { type: "string" },
    account: { type: "string", multiple: true },
    "day-start": { type: "string" },
    "day-end": { type: "string" },
    login: { type: "string" },
    host: { type: "string" },
  });
  const given = theOne(positionals, agentUsage());
  // `--account` names a service here, with what the agent is called there; one that is a login
  // kept on this machine is, as on every command, the account the command goes as.
  const said = texts(values, "account");
  const logins = (await loadCredentials(io))?.logins ?? [];
  const as = said.find((word) => logins.some((login) => login.account === word));
  const held = said.filter((word) => word !== as);
  const session = await openAbout(io, { ...values, account: as }, given);
  // The hours of its day (ADR-0085): an hour as 09:00, or none for the usual start and no end.
  const hourOf = (flag: string): string | null | undefined => {
    const word = text(values, flag);
    if (word === undefined) {
      return undefined;
    }
    if (word === "none") {
      return null;
    }
    if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(word)) {
      throw misuse(`Not an hour: ${word}. Say one as 09:00 or 18:30, or none.`);
    }
    return word;
  };
  const dayStart = hourOf("day-start");
  const dayEnd = hourOf("day-end");
  // The login of an account that was made with none, an administrator's to give, once (ADR-0393).
  const login = text(values, "login");
  const loginAt = text(values, "host");
  if (login === undefined && loginAt !== undefined) {
    throw misuse("--host says where a --login is: say the login too.");
  }
  if (held.length > 0 || dayStart !== undefined || dayEnd !== undefined || login !== undefined) {
    // The accounts it holds elsewhere (ADR-0089), each as <service>=<name>, or =none to take
    // one away: what it is called there, and never a secret.
    const accounts: Record<string, string | null> = {};
    for (const word of held) {
      const at = word.indexOf("=");
      const service = at === -1 ? "" : word.slice(0, at).trim();
      const name = at === -1 ? "" : word.slice(at + 1).trim();
      if (service.length === 0 || name.length === 0) {
        throw misuse(
          `Not an account: ${word}. Say the service and what the agent is called there, as --account github=acme-mira, or --account github=none to take one away.`,
        );
      }
      accounts[service] = name === "none" ? null : name;
    }
    // The account is looked for once the flags are understood: a mistake in them asks nothing.
    const kept = await session.client.updateAgent(await ownOrNamedAccountOf(session, given), {
      ...(held.length === 0 ? {} : { accounts }),
      ...(dayStart === undefined ? {} : { dayStart }),
      ...(dayEnd === undefined ? {} : { dayEnd }),
      ...(login === undefined
        ? {}
        : { login, host: loginAt === undefined ? hostOfLogin(login) : providerOf(loginAt) }),
    });
    answer(io, session, kept, () => formatAgent(kept, io.now()));
    return EXIT.ok;
  }
  const handle = await ownOrNamedAccountOf(session, given);
  const found = await session.client.agent(handle);
  const file = text(values, "avatar");
  if (file === undefined) {
    // Where it listens by its own word (ADR-0190), for its supervisors and for the account:
    // nothing where the asker is neither.
    // How large its conversation is (ADR-0233), for whoever reads its transcript: read beside
    // where it listens, and left out where the asker does not.
    // And how it takes whom there (ADR-0355), which the same answer holds.
    // And its wakes that come again (ADR-0397), with how the last of each went.
    const reads = found.supervised || found.hours !== undefined;
    const [heard, turns, waking] = await Promise.all([
      answeredOrNothing(session.client.listens(handle)),
      reads
        ? answeredOrNothing(
            session.client.agentTurns(handle, {
              since: new Date(io.now()).toISOString(),
              limit: 1,
            }),
          )
        : undefined,
      reads ? answeredOrNothing(session.client.ownWakes(handle)) : undefined,
    ]);
    const said = { listens: heard?.items ?? [], writers: heard?.writers ?? [] };
    const conversation = turns?.conversation ?? undefined;
    const wakes = (waking?.items ?? []).filter((wake) => wake.every !== undefined);
    answer(
      io,
      session,
      joined("console agent <handle>", found, {
        ...(said.listens.length === 0 ? {} : { listens: said.listens }),
        ...(said.writers.length === 0 ? {} : { writers: said.writers }),
        ...(conversation === undefined ? {} : { conversation }),
        ...(wakes.length === 0 ? {} : { wakes }),
      }),
      () => formatAgent(found, io.now(), said.listens, conversation, said.writers, wakes),
    );
    return EXIT.ok;
  }
  const parts = found.person.avatarParts;
  if (parts === null || parts === undefined) {
    throw failed(`The console answered no avatar for @${handle}.`);
  }
  const png = pngFile(MAX_AVATAR_PIXELS, deflateSync(avatarScanlines(parts, MAX_AVATAR_PIXELS)));
  const written = await io.writeBytes(file, png, `${handle}.png`);
  answer(
    io,
    session,
    own("console agent <handle> --avatar", {
      handle,
      file: written,
      pixels: MAX_AVATAR_PIXELS,
      bytes: png.length,
    }),
    () =>
      `The avatar of @${handle} is written to ${written}: a PNG of ${MAX_AVATAR_PIXELS} pixels a side, for its profile elsewhere.`,
  );
  return EXIT.ok;
};

/** The teams of the workspace (ADR-0073): each with who is in it, by login. */
const teams: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const [found, everyone] = await Promise.all([session.client.teams(), session.client.people()]);
  const loginOf = new Map(everyone.items.map((person) => [person.id, calledOf(person)]));
  answer(io, session, found, () =>
    found.items.length === 0
      ? `No teams yet. ${lineToRun("console team new <key> <name>")} makes one.`
      : found.items.map((team) => formatTeamLine(team, loginOf)).join("\n"),
  );
  return EXIT.ok;
};

const teamUsage = (): string =>
  `Say which team, or what to do: ${formsToRun(
    "console team <key>",
    'console team new <key> "<name>"',
    'console team rename <key> "<new name>"',
    "console team remove <key>",
    "console team add <key> <member>",
    "console team drop <key> <member>",
  )}`;

// A team is called by its key (ADR-0074), which never changes; its name is what people read.
const team: Command = async (args, io) => {
  const what = args[0];
  if (what === "new") {
    const { values, positionals } = parse(args.slice(1), {});
    const [key, name] = theTwo(
      positionals,
      `Say the key and the name: ${lineToRun('console team new <key> "<name>"')}`,
    );
    const session = await open(io, values);
    const made = await session.client.createTeam({ key, name });
    answer(io, session, made, () => formatTeamLine(made, new Map()));
    return EXIT.ok;
  }
  if (what === "rename") {
    const { values, positionals } = parse(args.slice(1), {});
    const [key, next] = theTwo(
      positionals,
      `Say which team and its new name: ${lineToRun('console team rename <key> "<new name>"')}`,
    );
    const session = await open(io, values);
    const changed = await session.client.renameTeam(key, { name: next });
    answer(io, session, changed, () => formatTeamLine(changed, new Map()));
    return EXIT.ok;
  }
  if (what === "remove") {
    const { values, positionals } = parse(args.slice(1), {});
    const key = theOne(positionals, `Say which team: ${lineToRun("console team remove <key>")}`);
    const session = await open(io, values);
    await session.client.removeTeam(key);
    answer(
      io,
      session,
      own("console team remove", { removed: key }),
      () => `The team ${key} is no more.`,
    );
    return EXIT.ok;
  }
  if (what === "add" || what === "drop") {
    const { values, positionals } = parse(args.slice(1), {});
    const [key, login] = theTwo(
      positionals,
      `Say which team and whom: ${lineToRun(`console team ${what} <key> <member>`)}`,
    );
    const session = await open(io, values);
    const person = await personOf(session, login);
    const changed =
      what === "add"
        ? await session.client.addTeamMember(key, person.id)
        : await session.client.removeTeamMember(key, person.id);
    const everyone = await session.client.people();
    answer(io, session, changed, () =>
      formatTeamLine(changed, new Map(everyone.items.map((one) => [one.id, calledOf(one)]))),
    );
    return EXIT.ok;
  }
  // The plural lists, and the singular reads one (ADR-0167), here as everywhere.
  const { values, positionals } = parse(args, {});
  const key = theOne(positionals, teamUsage());
  const session = await open(io, values);
  const [found, everyone] = await Promise.all([session.client.teams(), session.client.people()]);
  const one = found.items.find((team) => team.key === key.toLowerCase());
  if (one === undefined) {
    throw failed(
      `team.not_found: no team has the key ${key}. ${lineToRun("console teams")} lists them.`,
    );
  }
  answer(io, session, one, () => formatTeam(one, everyone.items));
  return EXIT.ok;
};

// The workspace's settings (ADR-0035): read by everyone, changed by an administrator, themselves
// on the Settings page or through their agent here (ADR-0021).
const WORKSPACE_FLAGS =
  "--name <name>, --people-visibility <everyone|shared-projects>, --week-start <auto|monday|sunday>, --time-zone <zone|none>, --language <en|ko|none>, --handle <name|none>, --domain <domain|none>, --service <role>=<kind|none>[,<parameter>=<value>]...";

/**
 * A service as `--service` names one (ADR-0089): `git=github,organization=acme`, or `git=none`
 * to take it away. The role is one of the three; the kind and its parameters are the console's
 * to judge, read of what a person types (`serviceAsTyped`): a link is what it holds, a name and
 * a host are in small letters. A workspace names several messengers (ADR-0324): the ones named
 * in one line are its messengers, in that order (`servicesPatchOf`).
 */
function serviceOf(word: string): {
  readonly role: ServiceRole;
  readonly service: Record<string, string> | null;
} {
  const [first = "", ...rest] = word.split(",");
  const equals = first.indexOf("=");
  const role = equals === -1 ? "" : first.slice(0, equals).trim();
  const kind = equals === -1 ? "" : first.slice(equals + 1).trim();
  if (!SERVICE_ROLES.some((known) => known === role) || kind.length === 0) {
    throw misuse(
      `Not a service: ${word}. Say --service <${SERVICE_ROLES.join("|")}>=<kind|none>[,<parameter>=<value>]...`,
    );
  }
  if (kind.toLowerCase() === "none") {
    return { role: role as ServiceRole, service: null };
  }
  const service: Record<string, string> = { kind };
  for (const pair of rest) {
    const at = pair.indexOf("=");
    const name = at === -1 ? "" : pair.slice(0, at).trim();
    const value = at === -1 ? "" : pair.slice(at + 1).trim();
    if (name.length === 0 || value.length === 0 || name === "kind") {
      throw misuse(`Not a parameter of a service: ${pair}. Say <parameter>=<value>.`);
    }
    service[name] = value;
  }
  return { role: role as ServiceRole, service: serviceAsTyped(service) };
}

/**
 * What `--service`, given once or more, asks the console to keep. `identity` and `git` name
 * one service each, the last said standing. Every `messenger` of the line together is the
 * workspace's list of them (ADR-0324), `none` alone the empty one, and the first is said as
 * `messenger` too, which is all a console of before the list reads.
 */
function servicesPatchOf(
  named: readonly ReturnType<typeof serviceOf>[],
): NonNullable<RestWorkspacePatch["services"]> {
  const patch: NonNullable<RestWorkspacePatch["services"]> = {};
  const messengers: Record<string, string>[] = [];
  let none = false;
  let said = false;
  for (const { role, service } of named) {
    if (role !== "messenger") {
      patch[role] = service;
      continue;
    }
    said = true;
    if (service === null) {
      none = true;
    } else {
      messengers.push(service);
    }
  }
  if (none && messengers.length > 0) {
    throw misuse(
      "messenger=none takes every messenger away, and stands alone: say --service messenger=<kind> once for each messenger the workspace names, or --service messenger=none.",
    );
  }
  if (said) {
    patch.messengers = messengers;
    patch.messenger = messengers[0] ?? null;
  }
  return patch;
}
const packKeeperUsage = (): string =>
  `${lineToRun("console workspace pack-keeper <member|none> [--round <HH:MM|none>]")}  |  ${lineToRun("console workspace pack-keeper --round <HH:MM|none>")}`;
const WORKSPACE_PUBLIC_FLAGS =
  "--sign-in-note <line|none>, --sign-in-link <https address|none>, --contact <line|none>, --policy-link <https address|none>";
const workspaceUsage = (): string =>
  `Say what to do: ${lineToRun("console workspace")}  |  ${lineToRun(`console workspace edit [${WORKSPACE_FLAGS.replaceAll(", ", "] [")}]`)}  |  ${lineToRun(`console workspace public [${WORKSPACE_PUBLIC_FLAGS.replaceAll(", ", "] [")}]`)}  |  ${lineToRun("console workspace pack-token --connect|--stdin|--remove")}  |  ${packKeeperUsage()}`;

/**
 * What the member who keeps the organization's skills is called (ADR-0178), and whether they
 * are out, for the line that says who does: looked up among the people the asker sees, and
 * nothing where the workspace names nobody, or somebody the asker does not see.
 */
async function keeperOf(
  session: Session,
  workspace: RestWorkspace,
): Promise<KeeperCalled | undefined> {
  const id = workspace.skills.keeperId;
  if (typeof id !== "string") {
    return undefined;
  }
  const keeper = (await session.client.people()).items.find((one) => one.id === id);
  return keeper === undefined
    ? undefined
    : { called: calledOf(keeper), away: keeper.status !== "active" };
}

const workspace: Command = async (args, io) => {
  const [verb, ...rest] = args;
  if (verb === undefined || verb.startsWith("--")) {
    const { values } = parse(args, {}, false);
    const session = await open(io, values);
    const me = await session.client.me();
    await rememberZone(io, session, me.workspace.timeZone ?? undefined);
    const keeper = session.json ? undefined : await keeperOf(session, me.workspace);
    answer(io, session, me.workspace, () => formatWorkspace(me.workspace, keeper));
    return EXIT.ok;
  }
  if (verb === "usage") {
    // What the workspace holds against what it may (ADR-0365): an administrator's to read.
    const { values, positionals } = parse(rest, {});
    if (positionals.length > 0) {
      throw misuse(
        `What the workspace holds takes no name: ${lineToRun("console workspace usage")}`,
      );
    }
    const session = await open(io, values);
    const usage = await session.client.workspaceUsage();
    answer(io, session, usage, () => formatWorkspaceUsage(usage));
    return EXIT.ok;
  }
  if (verb === "pack-keeper") {
    // Who keeps the organization's skills, and the hour of their round (ADR-0178): an
    // administrator's to say, as the workspace's other settings are.
    const { values, positionals } = parse(rest, { round: { type: "string" } });
    const round = text(values, "round");
    if (positionals.length > 1 || (positionals.length === 0 && round === undefined)) {
      throw misuse(
        `Say who keeps the organization's skills, or the hour of their round: ${packKeeperUsage()}`,
      );
    }
    if (
      round !== undefined &&
      round !== "none" &&
      !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(round)
    ) {
      throw misuse(`Not an hour of the day: ${round}. Say --round <HH:MM>, as 03:00, or none.`);
    }
    const session = await open(io, values);
    const [login] = positionals;
    const keeperId =
      login === undefined
        ? undefined
        : login === "none"
          ? null
          : (await personOf(session, login)).id;
    const changed = await session.client.updateWorkspace({
      ...(keeperId === undefined ? {} : { packKeeperId: keeperId }),
      ...(round === undefined ? {} : { packRoundAt: round === "none" ? null : round }),
    });
    const keeper = session.json ? undefined : await keeperOf(session, changed);
    answer(io, session, changed, () => formatWorkspace(changed, keeper));
    return EXIT.ok;
  }
  if (verb === "edit") {
    const { values } = parse(
      rest,
      {
        name: { type: "string" },
        "people-visibility": { type: "string" },
        "week-start": { type: "string" },
        "time-zone": { type: "string" },
        language: { type: "string" },
        handle: { type: "string" },
        domain: { type: "string" },
        service: { type: "string", multiple: true },
      },
      false,
    );
    const name = text(values, "name");
    const visibility = text(values, "people-visibility");
    const weekStart = text(values, "week-start");
    const zone = text(values, "time-zone");
    const language = text(values, "language");
    const handle = text(values, "handle");
    const domain = text(values, "domain");
    const named = values.service;
    const services = (Array.isArray(named) ? named : []).map((word) => serviceOf(String(word)));
    if (
      name === undefined &&
      visibility === undefined &&
      weekStart === undefined &&
      zone === undefined &&
      language === undefined &&
      handle === undefined &&
      domain === undefined &&
      services.length === 0
    ) {
      throw misuse(`Say what to change: ${WORKSPACE_FLAGS}`);
    }
    const session = await open(io, values);
    // Every --service messenger of the line together is the workspace's list anew (ADR-0324),
    // so a line that names one takes the others away: the workspace is read first, where the
    // line names a messenger, and each kind named before and not after is said. A name is sent
    // with the one it had, which is said too.
    const names = services.some((one) => one.role === "messenger");
    const stood = names || name !== undefined ? (await session.client.me()).workspace : undefined;
    const before = names ? messengersOf(stood?.services).map((one) => one.kind) : [];
    const changed = await session.client.updateWorkspace({
      ...(name === undefined || stood === undefined
        ? {}
        : { name: { from: stood.name, to: name } }),
      ...(visibility === undefined ? {} : { peopleVisibility: peopleVisibilityOf(visibility) }),
      ...(weekStart === undefined
        ? {}
        : { weekStart: wordOf(weekStart, WEEK_STARTS, "a day the week begins on") }),
      ...(zone === undefined ? {} : { timeZone: zone === "none" ? null : zone }),
      ...(language === undefined
        ? {}
        : {
            language:
              language === "none"
                ? null
                : wordOf(language, CONSOLE_LANGUAGES, "a language the console speaks, or none"),
          }),
      ...(handle === undefined ? {} : { handle: handle === "none" ? null : handleOf(handle) }),
      ...(domain === undefined ? {} : { domain: domain === "none" ? null : domain.toLowerCase() }),
      ...(services.length === 0 ? {} : { services: servicesPatchOf(services) }),
    });
    const after = new Set(messengersOf(changed.services).map((one) => one.kind));
    const gone = before.filter((kind, index) => !after.has(kind) && before.indexOf(kind) === index);
    if (gone.length > 0) {
      io.stderr(`No longer named as a messenger: ${gone.join(", ")}.\n`);
    }
    if (stood !== undefined && stood.name !== changed.name) {
      io.stderr(`It was called ${stood.name}.\n`);
    }
    await rememberZone(io, session, changed.timeZone ?? undefined);
    answer(io, session, changed, () => formatWorkspace(changed));
    return EXIT.ok;
  }
  if (verb === "public") {
    // What the workspace says to whoever is not in (ADR-0346, ADR-0347): an administrator's to
    // write, as its other settings are, and read by anyone.
    const { values, positionals } = parse(rest, {
      "sign-in-note": { type: "string" },
      "sign-in-link": { type: "string" },
      contact: { type: "string" },
      "policy-link": { type: "string" },
    });
    // A word with no flag before it is refused here and not by the parser, which says the word
    // back: an address typed bare may hold a password.
    if (positionals.length > 0) {
      throw misuse(
        `This command takes no word beside its options. Say what to change: ${WORKSPACE_PUBLIC_FLAGS}`,
      );
    }
    const said = Object.entries(WORKSPACE_PUBLIC).flatMap(([flag, field]) => {
      const value = text(values, flag);
      // `none` takes a line away, and so does a blank, as an emptied field of the settings' form does.
      return value === undefined
        ? []
        : [[field, value === "none" || value.trim() === "" ? null : value] as const];
    });
    if (said.length === 0) {
      throw misuse(`Say what to change: ${WORKSPACE_PUBLIC_FLAGS}`);
    }
    // What no page would show is refused here as the console refuses it, by the same rule
    // (`workspaceLineProblem`), and never printed back: an address may hold a password.
    for (const [flag, field] of Object.entries(WORKSPACE_PUBLIC)) {
      const value = text(values, flag);
      const problem =
        value === undefined || value === "none" ? undefined : workspaceLineProblem(field, value);
      if (problem === "address") {
        throw misuse(
          `Not an address the pages show: say --${flag} <https address>, its host in letters, digits, hyphens and dots, with no space and no user or password in it, or none.`,
        );
      }
      if (problem === "unseen") {
        throw misuse(`Nothing a reader sees in --${flag}: say a line, or none.`);
      }
      if (problem === "hidden") {
        throw misuse(
          `A character in --${flag} does not show, as the one that joins an emoji from several does not: say a line of characters a reader sees, or none.`,
        );
      }
    }
    const session = await open(io, values);
    const changed = await session.client.updateWorkspace(Object.fromEntries(said));
    answer(io, session, changed, () => formatWorkspacePublic(changed).join("\n"));
    return EXIT.ok;
  }
  if (verb === "pack-token") {
    const { values, positionals } = parse(rest, PACK_TOKEN_FLAGS);
    if (positionals.length > 0) {
      throw misuse(
        `The workspace's token names no project: ${lineToRun("console workspace pack-token --connect")}, --stdin or --remove`,
      );
    }
    const way = wayOf(values);
    const session = await open(way === "connect" ? patiently(io) : io, values);
    const { client } = session;
    return packToken(
      io,
      session,
      way,
      {
        set: (token) => client.setWorkspacePackToken({ token }),
        remove: () => client.removeWorkspacePackToken(),
        connect: () => client.connectWorkspacePackToken(),
        async claim() {
          const state = await client.claimWorkspacePackTokenConnection();
          return state.status === "connected"
            ? { status: "connected", held: state.workspace }
            : state;
        },
      },
      formatWorkspace,
    );
  }
  throw misuse(workspaceUsage());
};

const personUsage = (): string =>
  `Say which member, or what to do: ${formsToRun(
    "console person <member>",
    "console person role <member> <admin|member>",
    "console person manager <member> <manager|none>",
    "console person email <member> <address|none>",
    'console person title <member> "<title>"|none',
    "console person add <login> [--host gh|google]",
    "console person remove <login>",
    "console person deactivate <member>",
    "console person reactivate <member>",
    "console person erase <member> --for-good",
    "console person erase <member> --call-off",
  )}`;

/**
 * The removal of what someone outside the workspace wrote (ADR-0357), asked for until nothing
 * is left to read: the console does a part at a time, and each answer says where the next goes
 * on. What was removed so far is said on the way, and where a call fails, since what went is
 * gone whatever comes after. The texts each call passed over are added up by month.
 */
async function eraseWhole(
  client: Pick<ConsoleClient, "eraseOutsider">,
  whom: { readonly source: string; readonly writer: string },
  say: (line: string) => void,
): Promise<OutsiderCounts & OutsiderNotReached> {
  let all: OutsiderCounts = { words: 0, counts: 0, signals: 0, events: 0 };
  const left = new Map<string, number>();
  let cursor: string | undefined;
  for (;;) {
    let part: RestOutsiderErased;
    try {
      part = await client.eraseOutsider({ ...whom, ...(cursor === undefined ? {} : { cursor }) });
    } catch (error) {
      if (cursor !== undefined) {
        say(
          `Not everything was read. ${formatOutsiderSoFar(all)} Ask again: what went is gone, and the rest is found.`,
        );
      }
      throw error;
    }
    all = {
      words: all.words + part.words,
      counts: all.counts + part.counts,
      signals: all.signals + part.signals,
      events: all.events + part.events,
    };
    for (const { month, texts } of part.textsLeft ?? []) {
      left.set(month, (left.get(month) ?? 0) + texts);
    }
    if (!part.more) {
      const textsLeft = [...left].map(([month, texts]) => ({ month, texts }));
      return { ...all, monthsAway: part.monthsAway, textsLeft };
    }
    if (part.cursor === undefined || part.cursor === cursor) {
      throw new ApiError(
        200,
        "invalid_response",
        "The console answered that more is left to read, and not where to go on.",
      );
    }
    cursor = part.cursor;
    say(`${formatOutsiderSoFar(all)} Reading on.`);
  }
}

/**
 * Why an administrator was refused what is of themselves or of whoever is above them in their
 * reporting line, their own manager and an erasure (ADR-0180): the hint after a refusal would
 * tell them that they do not administer. `me` is asked only on a refusal.
 */
async function anotherAdministrators(session: Session, error: unknown): Promise<never> {
  if (error instanceof ApiError && error.code === "auth.forbidden") {
    const me = await session.client.me().catch(() => undefined);
    if (me?.person?.role === "admin") {
      throw failed(
        `auth.forbidden: ${error.message}\n${lineToRun("console person role <member> <admin|member>")} gives the role and takes it back.`,
      );
    }
  }
  throw error;
}

const person: Command = async (args, io) => {
  const what = args[0];
  if (what === "role") {
    const { values, positionals } = parse(args.slice(1), {});
    const [login, role] = theTwo(
      positionals,
      `Say whom and what: ${lineToRun("console person role <member> <admin|member>")}`,
    );
    const wanted = personRoleOf(role);
    const session = await open(io, values);
    const found = await personOf(session, login);
    const changed = await session.client.updatePerson(found.id, { role: wanted });
    answer(io, session, changed, () => formatPersonLine(changed));
    return EXIT.ok;
  }
  if (what === "email") {
    const { values, positionals } = parse(args.slice(1), {});
    const [login, address] = theTwo(
      positionals,
      `Say whom and their address: ${lineToRun("console person email <member> <address|none>")}`,
    );
    const session = await open(io, values);
    const found = await personOf(session, login);
    const changed = await session.client.updatePerson(found.id, {
      email: address === "none" ? null : address,
    });
    answer(io, session, changed, () => formatPersonLine(changed));
    return EXIT.ok;
  }
  if (what === "title") {
    const { values, positionals } = parse(args.slice(1), {});
    const [login, title] = theTwo(
      positionals,
      `Say whom and what they do: ${lineToRun('console person title <member> "<title>"|none')}`,
    );
    const session = await open(io, values);
    const found = await personOf(session, login);
    const changed = await session.client.updatePerson(found.id, {
      title: title === "none" ? null : title,
    });
    answer(io, session, changed, () => formatPersonLine(changed));
    return EXIT.ok;
  }
  if (what === "manager") {
    const { values, positionals } = parse(args.slice(1), {});
    const [login, manager] = theTwo(
      positionals,
      `Say whom and whom they report to: ${lineToRun("console person manager <member> <manager|none>")}`,
    );
    const session = await open(io, values);
    const found = await personOf(session, login);
    const managerId = manager === "none" ? null : (await personOf(session, manager)).id;
    const changed = await session.client
      .updatePerson(found.id, { managerId })
      .catch((error: unknown) => anotherAdministrators(session, error));
    answer(io, session, changed, () =>
      formatPersonLine(changed, managerId === null ? undefined : manager),
    );
    return EXIT.ok;
  }
  if (what === "add") {
    const { values, positionals } = parse(args.slice(1), { host: { type: "string" } });
    const login = theOne(
      positionals,
      `Say whom: ${lineToRun("console person add <login> [--host gh|google]")}`,
    );
    const chosen = text(values, "host");
    const host = chosen === undefined ? hostOfLogin(login) : providerOf(chosen);
    const session = await open(io, values);
    const made = await session.client.createListing({ host, login });
    answer(io, session, made, () =>
      [
        formatListingLine(made),
        ...(made.erasureCalledOff === true
          ? [
              `The erasure of ${made.login} that waited is called off: signing in again, they go on where they were.`,
            ]
          : []),
      ].join("\n"),
    );
    return EXIT.ok;
  }
  if (what === "remove") {
    const { values, positionals } = parse(args.slice(1), {});
    const login = theOne(positionals, `Say whom: ${lineToRun("console person remove <login>")}`);
    const session = await open(io, values);
    const { listed } = await session.client.people();
    const found = listed.find((listing) => listing.login.toLowerCase() === login.toLowerCase());
    if (found === undefined) {
      throw misuse(
        `Nobody called ${login} is let in and not signed in yet. ${lineToRun("console people")} lists them; a person who signed in is taken out with ${lineToRun("console person deactivate <member>")}.`,
      );
    }
    await session.client.removeListing(found.id);
    answer(
      io,
      session,
      own("console person remove", { removed: found }),
      () => `${found.login} is no longer let in.`,
    );
    return EXIT.ok;
  }
  if (what === "deactivate" || what === "reactivate") {
    const { values, positionals } = parse(args.slice(1), {});
    const login = theOne(positionals, `Say whom: ${lineToRun(`console person ${what} <member>`)}`);
    const session = await open(io, values);
    const found = await personOf(session, login);
    const changed = await session.client.updatePerson(found.id, {
      status: what === "deactivate" ? "deactivated" : "active",
    });
    answer(io, session, changed, () => formatPersonLine(changed));
    return EXIT.ok;
  }
  if (what === "erase") {
    const { values, positionals } = parse(args.slice(1), {
      "for-good": { type: "boolean" },
      now: { type: "boolean" },
      "call-off": { type: "boolean" },
      writer: { type: "string" },
    });
    const callsOff = on(values, "call-off");
    const atOnce = on(values, "now");
    const outside = text(values, "writer");
    if (outside !== undefined && (callsOff || atOnce)) {
      throw misuse("--writer removes at once: it goes with neither --now nor --call-off.");
    }
    if (callsOff && (atOnce || on(values, "for-good"))) {
      throw misuse(
        `Calling an erasure off goes with nothing else: ${lineToRun("console person erase <member> --call-off")}`,
      );
    }
    if (outside !== undefined) {
      // Someone outside the workspace has no account here (ADR-0354): what the console keeps
      // of them is found by the account their messenger gives them, as a wake names who wrote.
      const form = lineToRun("console person erase --writer <source>:<account> --for-good");
      const named = /^([a-z][a-z0-9-]{0,39}):([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(outside);
      if (positionals.length > 0 || named?.[1] === undefined || named[2] === undefined) {
        throw misuse(`Name the writer by the account a wake names them by: ${form}`);
      }
      const [, source, writer] = named;
      // Held to what a writer's id is at that messenger before the console is asked: it cannot
      // be undone, and the wrong half of a wake's key is an easy slip.
      const problem = writerIdProblem(source, writer);
      if (problem !== undefined) {
        throw misuse(`${writer} ${problem}. ${form}`);
      }
      if (!on(values, "for-good")) {
        throw misuse(
          `Removing is for good: what the console keeps of what that account wrote to the agent accounts goes, and what members wrote stays. Say so: ${lineToRun("console person erase --writer <source>:<account> --for-good")}`,
        );
      }
      // Read a part at a time, for as long as it takes.
      const session = await open(patiently(io), values);
      const removed = await eraseWhole(session.client, { source, writer }, (line) =>
        io.stderr(`${line}\n`),
      );
      answer(io, session, own("console person erase --writer", removed), () =>
        formatOutsiderErased(removed),
      );
      return EXIT.ok;
    }
    const word = theOne(
      positionals,
      `Say whom: ${lineToRun("console person erase <member> --for-good")}`,
    );
    // By the id an erasure answered too, for one that is finished: nobody finds them by a name.
    const idOf = async (session: Session): Promise<string> =>
      ID.test(word) ? word : (await personOf(session, word)).id;
    if (callsOff) {
      const session = await open(io, values);
      const kept = await session.client.callOffErasure(await idOf(session));
      answer(io, session, kept, () => formatPersonLine(kept));
      return EXIT.ok;
    }
    // Nothing brings an erased member back (ADR-0352): the flag is asked for every time.
    if (!on(values, "for-good")) {
      throw misuse(
        `Erasing is for good: in ${ERASURE_WAIT_DAYS} days, or at once with --now (where the console holds several workspaces, for an administrator who operates it too), what says who the member was goes, and what they wrote stays under a member with no name. Say so: ${lineToRun("console person erase <member> --for-good")}`,
      );
    }
    const session = await open(io, values);
    const erased = await session.client
      .erasePerson(await idOf(session), atOnce ? { now: true } : {})
      .catch((error: unknown) => anotherAdministrators(session, error));
    answer(io, session, erased, () => formatErased(erased));
    return EXIT.ok;
  }
  const { values, positionals } = parse(args, {});
  const word = theOne(positionals, personUsage());
  const session = await open(io, values);
  const [id, everyone] = await Promise.all([personIdOf(session, word), session.client.people()]);
  const one = everyone.items.find((person) => person.id === id);
  if (one === undefined) {
    // An owner finds, to list them, whom the listing does not show: no more of them is theirs to read.
    throw failed(
      `person.not_found: ${word} is not a member you see. ${lineToRun("console people")} lists those you do.`,
    );
  }
  answer(io, session, one, () => formatPerson(one, everyone.items));
  return EXIT.ok;
};

/** The flags that set what a project is, shared by making one and changing one. */
const PROJECT_FIELDS: OptionSpec = {
  description: { type: "string" },
  file: { type: "string" },
  visibility: { type: "string" },
  skills: { type: "string" },
  color: { type: "string" },
  symbol: { type: "string" },
  glyph: { type: "string" },
};

/** An icon of the pack as a flag names it, `null` for `none`; a name that is none of the pack's is answered with the pack's names. */
function glyphOrNoneOf(value: string | undefined): IconName | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "none") {
    return null;
  }
  if (!isIconName(value)) {
    throw misuse(
      `No icon of the pack is called ${value}. The pack's icons: ${ICON_NAMES.join(", ")}; none takes the icon away.`,
    );
  }
  return value;
}

/** What the flags say of a project; `none` clears what may be cleared. */
async function projectFieldsOf(io: CliIo, values: Values) {
  const description = await bodyOf(io, values, text(values, "description"));
  const visibility = text(values, "visibility");
  const skills = orNone(text(values, "skills"));
  const color = colorOrNoneOf(text(values, "color"));
  const symbol = orNone(text(values, "symbol"));
  const glyph = glyphOrNoneOf(text(values, "glyph"));
  return {
    ...(description === undefined
      ? {}
      : { description: description === "none" ? "" : description }),
    ...(visibility === undefined ? {} : { visibility: visibilityOf(visibility) }),
    ...(skills === undefined ? {} : { skillsAddress: skills }),
    ...(color === undefined ? {} : { color }),
    ...(symbol === undefined ? {} : { symbol }),
    ...(glyph === undefined ? {} : { glyph }),
  };
}

const newProject: Command = async (args, io) => {
  const { values, positionals } = parse(args, PROJECT_FIELDS);
  const [key, name] = theTwo(
    positionals,
    `Say the key and the name: ${lineToRun('console project new <key> "<name>" [--visibility workspace|private]')}`,
  );
  const fields = await projectFieldsOf(io, values);
  const session = await open(io, values);
  const made = await session.client.createProject({ key, name, ...fields });
  answer(
    io,
    session,
    made,
    () =>
      `Project made: ${made.name} (${made.key}), with you as its owner.\nTo work in it from this directory: ${lineToRun(`console use ${made.key}`)}`,
  );
  return EXIT.ok;
};

const editProject: Command = async (args, io) => {
  const { values, positionals } = parse(args, { ...PROJECT_FIELDS, name: { type: "string" } });
  const key = theOne(
    positionals,
    `Say which project: ${lineToRun("console project edit <key> --name <name> ...")}`,
  );
  const name = text(values, "name");
  const patch = { ...(name === undefined ? {} : { name }), ...(await projectFieldsOf(io, values)) };
  if (Object.keys(patch).length === 0) {
    throw misuse(
      "Say what to change: --name, --description, --visibility, --skills, --color, --symbol or --glyph; none clears the description, the skills address, the colour, the symbol or the icon.",
    );
  }
  const session = await open(io, values);
  const changed = await session.client.project(key).update(patch);
  // The fields sent, by the words of their flags, and the project's head as it stands now:
  // never its description (ADR-0218).
  answer(io, session, changed, () =>
    formatProjectChanged(
      changed,
      Object.keys(patch).map((field) => (field === "skillsAddress" ? "skills" : field)),
    ),
  );
  return EXIT.ok;
};

/** How a pack's connection ended short of a token (ADR-0036), in words for the person. */
const PACK_CONNECT_ENDED = {
  expired: "The code expired before anyone approved it. Run the command again for a new one.",
  declined: "The request was declined at SkillCDN, or the code was spent.",
  refused:
    "SkillCDN refused the request: the repository is not one the person may open, the pack is public and needs no token, or they hold as many tokens as one may.",
} as const;

/** How a SkillCDN token is to change, one of the three the flags name. */
const wayOf = (values: Values): "connect" | "stdin" | "remove" => {
  const ways = (["connect", "stdin", "remove"] as const).filter((way) => on(values, way));
  const [way] = ways;
  if (way === undefined || ways.length !== 1) {
    throw misuse(
      "Say one of --connect, which asks SkillCDN for a code a person approves; --stdin, which takes a token made by hand, typed unseen at the terminal or piped in; and --remove, which takes the token away.",
    );
  }
  return way;
};

/** Whose SkillCDN token the command works: a project's, or the workspace's for the organization's pack. */
interface TokenHolder<T> {
  set(token: string): Promise<T>;
  remove(): Promise<T>;
  connect(): Promise<RestPackConnectStarted>;
  /** Asks the console to claim the token at the deployment (ADR-0046), and answers how it stands. */
  claim(): Promise<
    | { readonly status: "none" }
    | { readonly status: "pending" }
    | { readonly status: "ended"; readonly reason: keyof typeof PACK_CONNECT_ENDED }
    | { readonly status: "connected"; readonly held: T }
  >;
}

/**
 * The SkillCDN token (ADR-0028): connected with a code a person approves at SkillCDN (ADR-0036),
 * or typed unseen at the terminal or piped in, never an argument, so that no shell keeps it; or
 * taken away. The same for a project's and for the workspace's.
 */
async function packToken<T>(
  io: CliIo,
  session: Session,
  way: "connect" | "stdin" | "remove",
  holder: TokenHolder<T>,
  format: (held: T) => string,
): Promise<number> {
  if (way === "remove") {
    const changed = await holder.remove();
    answer(io, session, changed, () => format(changed));
    return EXIT.ok;
  }
  if (way === "connect") {
    const started = await holder.connect();
    io.stdout(
      `To connect the pack, a person who may open its repository opens ${started.url} signed in at SkillCDN, checks that the page shows the code ${started.code}, and approves; the console receives the SkillCDN token and keeps it sealed, shown to nobody.\nWaiting for that, until ${moment(started.expiresAt)}.\n`,
    );
    for (;;) {
      await io.sleep(started.intervalSeconds * 1000);
      const state = await holder.claim();
      if (state.status === "pending") {
        continue;
      }
      if (state.status === "connected") {
        answer(io, session, state.held, () => `Connected.\n${format(state.held)}`);
        return EXIT.ok;
      }
      if (state.status === "ended") {
        throw failed(PACK_CONNECT_ENDED[state.reason]);
      }
      throw failed(
        "The console no longer waits for the connection; run the command again for a new code.",
      );
    }
  }
  const token = (await secretGiven(io, "SkillCDN token (typed unseen; Enter ends it): ")).trim();
  if (token.length === 0) {
    throw failed("No token was given.");
  }
  const changed = await holder.set(token);
  answer(io, session, changed, () => format(changed));
  return EXIT.ok;
}

const PACK_TOKEN_FLAGS = {
  connect: { type: "boolean" },
  stdin: { type: "boolean" },
  remove: { type: "boolean" },
} as const;

const projectPackToken: Command = async (args, io) => {
  const { values, positionals } = parse(args, PACK_TOKEN_FLAGS);
  const key = theOne(
    positionals,
    `Say which project: ${lineToRun("console project pack-token <key> --connect")}, --stdin or --remove`,
  );
  const way = wayOf(values);
  const session = await open(way === "connect" ? patiently(io) : io, values);
  const project = session.client.project(key);
  return packToken(
    io,
    session,
    way,
    {
      set: (token) => project.setPackToken({ token }),
      remove: () => project.removePackToken(),
      connect: () => project.connectPackToken(),
      async claim() {
        const state = await project.claimPackTokenConnection();
        return state.status === "connected" ? { status: "connected", held: state.project } : state;
      },
    },
    formatProjectHead,
  );
};

const projectIcon: Command = async (args, io) => {
  const { values, positionals } = parse(args, { remove: { type: "boolean" } });
  const [key, file] = positionals;
  const removing = on(values, "remove");
  if (key === undefined || positionals.length > 2 || (file === undefined) !== removing) {
    throw misuse(
      `Say which project and which image: ${lineToRun("console project icon <key> <file>")}, or ${lineToRun("console project icon <key> --remove")}`,
    );
  }
  const session = await open(io, values);
  const project = session.client.project(key);
  const changed =
    file === undefined
      ? await project.removeIcon()
      : await project.setIcon({
          name: basename(file),
          bytes: await io.readBytes(file),
          contentType: CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        });
  answer(io, session, changed, () => formatProjectHead(changed));
  return EXIT.ok;
};

/** Archives a project, or restores it (ADR-0193): an administrator's, by the project's key. */
const archiveProject =
  (archived: boolean): Command =>
  async (args, io) => {
    const { values, positionals } = parse(args, {});
    const key = theOne(
      positionals,
      `Say which project: ${lineToRun(`console project ${archived ? "archive" : "restore"} <key>`)}`,
    );
    const session = await open(io, values);
    const project = session.client.project(key);
    const changed = archived ? await project.archive() : await project.restore();
    answer(io, session, changed, () =>
      archived
        ? `Archived: ${changed.name} (${changed.key}). It is out of the listings and nothing is written in it; its record is read as before, by its key. To bring it back: ${lineToRun(`console project restore ${changed.key}`)}`
        : `Restored: ${changed.name} (${changed.key}). It is in the listings and worked in again, as it was left.`,
    );
    return EXIT.ok;
  };

const project: Command = async (args, io) => {
  if (args[0] === "new") {
    return newProject(args.slice(1), io);
  }
  if (args[0] === "archive" || args[0] === "restore") {
    return archiveProject(args[0] === "archive")(args.slice(1), io);
  }
  if (args[0] === "edit") {
    return editProject(args.slice(1), io);
  }
  if (args[0] === "icon") {
    return projectIcon(args.slice(1), io);
  }
  if (args[0] === "pack-token") {
    return projectPackToken(args.slice(1), io);
  }
  const { values, positionals } = parse(args, {});
  const key = theOne(
    positionals,
    `Say which project: ${lineToRun("console project <key>")}; or ${lineToRun("console project new")}, edit, icon, pack-token, archive or restore`,
  );
  const session = await open(io, values);
  const found = await session.client.project(key).get();
  answer(io, session, found, () => formatProject(found));
  return EXIT.ok;
};

const members: Command = async (args, io) => {
  const { values } = parse(args, {}, false);
  const session = await open(io, values);
  const project = await session.project();
  const found = await project.members();
  answer(io, session, found, () =>
    found.items.length === 0
      ? "Nobody is listed in the project."
      : found.items.map(formatMemberLine).join("\n"),
  );
  return EXIT.ok;
};

/** The keys --project names with commas, each once, or nothing when it names one project or none. */
function projectKeysOf(value: string | undefined): readonly string[] | undefined {
  if (value === undefined || !value.includes(",")) {
    return undefined;
  }
  const keys = [...new Set(value.split(",").map((key) => key.trim()))].filter((key) => key !== "");
  if (keys.length === 0) {
    throw misuse("Say which projects: --project <key>[,<key>...]");
  }
  return keys;
}

const member: Command = async (args, io) => {
  const [verb, ...rest] = args;
  if (verb === "add") {
    const { values, positionals } = parse(rest, { role: { type: "string" } });
    const login = theOne(
      positionals,
      `Say whom: ${lineToRun("console member add <member> [--role owner|member] [--project <key>[,<key>...]]")}`,
    );
    const role = text(values, "role");
    const session = await open(io, values);
    const input = {
      personId: (await personOf(session, login)).id,
      ...(role === undefined ? {} : { role: projectRoleOf(role) }),
    };
    // Several projects at once, where --project names them with commas: the person is listed
    // in each in turn, one listed already is said so, and the rest go on.
    const keys = projectKeysOf(text(values, "project"));
    if (keys !== undefined) {
      const added: { readonly project: string; readonly member: RestMember | null }[] = [];
      for (const key of keys) {
        try {
          added.push({ project: key, member: await session.client.project(key).addMember(input) });
        } catch (error) {
          if (!(error instanceof ApiError && error.code === "member.exists")) {
            throw error;
          }
          added.push({ project: key, member: null });
        }
      }
      answer(io, session, added, () =>
        added
          .map(
            ({ project, member }) =>
              `${project}  ${member === null ? `${login} is listed already` : formatMemberLine(member)}`,
          )
          .join("\n"),
      );
      return EXIT.ok;
    }
    const project = await session.projectSaid();
    const added = await project.addMember(input);
    answer(io, session, added, () => formatMemberLine(added));
    return EXIT.ok;
  }
  if (verb === "role") {
    const { values, positionals } = parse(rest, {});
    const [login, role] = theTwo(
      positionals,
      `Say whom and what: ${lineToRun("console member role <member> <owner|member>")}`,
    );
    const wanted = projectRoleOf(role);
    const session = await open(io, values);
    const project = await session.projectSaid();
    const changed = await project.updateMember((await personOf(session, login)).id, {
      role: wanted,
    });
    answer(io, session, changed, () => formatMemberLine(changed));
    return EXIT.ok;
  }
  if (verb === "remove") {
    const { values, positionals } = parse(rest, {});
    const login = theOne(positionals, `Say whom: ${lineToRun("console member remove <member>")}`);
    const session = await open(io, values);
    const project = await session.projectSaid();
    const found = await personOf(session, login);
    await project.removeMember(found.id);
    answer(
      io,
      session,
      own("console member remove", { removed: found.login }),
      () => `${found.login} is no longer listed in the project.`,
    );
    return EXIT.ok;
  }
  const { values, positionals } = parse(args, {});
  const word = theOne(
    positionals,
    `Say which member, or what to do: ${lineToRun("console member <member>")}, ${lineToRun("console member add <member> [--role owner|member] [--project <key>[,<key>...]]")}, ${lineToRun("console member role <member> <owner|member>")}, or ${lineToRun("console member remove <member>")}`,
  );
  const session = await open(io, values);
  const project = await session.project();
  const [id, listed] = await Promise.all([personIdOf(session, word), project.members()]);
  const one = listed.items.find((item) => item.person.id === id);
  if (one === undefined) {
    throw failed(
      `member.not_found: ${word} is not listed in the project. ${lineToRun("console members")} lists those who are.`,
    );
  }
  answer(io, session, one, () => formatMemberLine(one));
  return EXIT.ok;
};

const category: Command = async (args, io) => {
  const [verb, ...rest] = args;
  if (verb === "new") {
    const { values, positionals } = parse(rest, { color: { type: "string" } });
    const [key, name] = theTwo(
      positionals,
      `Say the key and the name: ${lineToRun('console category new <key> "<name>" [--color <name>]')}`,
    );
    const color = text(values, "color");
    const session = await open(io, values);
    const made = await session.client.createCategory({
      key,
      name,
      ...(color === undefined ? {} : { color: colorOf(color) }),
    });
    answer(io, session, made, () => formatCategoryLine(made));
    return EXIT.ok;
  }
  if (verb === "edit") {
    const { values, positionals } = parse(rest, {
      name: { type: "string" },
      color: { type: "string" },
    });
    const key = theOne(
      positionals,
      `Say which category: ${lineToRun("console category edit <key> [--name <name>] [--color <name>]")}`,
    );
    const name = text(values, "name");
    const color = text(values, "color");
    const patch = {
      ...(name === undefined ? {} : { name }),
      ...(color === undefined ? {} : { color: colorOf(color) }),
    };
    if (Object.keys(patch).length === 0) {
      throw misuse("Say what to change: --name or --color.");
    }
    const session = await open(io, values);
    const changed = await session.client.updateCategory(key, patch);
    answer(io, session, changed, () => formatCategoryLine(changed));
    return EXIT.ok;
  }
  if (verb === "remove") {
    const { values, positionals } = parse(rest, {});
    const key = theOne(
      positionals,
      `Say which category: ${lineToRun("console category remove <key>")}`,
    );
    const session = await open(io, values);
    await session.client.removeCategory(key);
    answer(
      io,
      session,
      own("console category remove", { removed: key }),
      () => `Category ${key} removed.`,
    );
    return EXIT.ok;
  }
  const { values, positionals } = parse(args, {});
  const key = theOne(
    positionals,
    `Say which category, or what to do: ${lineToRun("console category <key>")}, ${lineToRun('console category new <key> "<name>" [--color <name>]')}, ${lineToRun("console category edit <key> [--name <name>] [--color <name>]")}, or ${lineToRun("console category remove <key>")}`,
  );
  const session = await open(io, values);
  const one = (await session.client.categories()).items.find(
    (item) => item.key === key.toLowerCase(),
  );
  if (one === undefined) {
    throw failed(
      `category.not_found: no category has the key ${key}. ${lineToRun("console categories")} lists them.`,
    );
  }
  answer(io, session, one, () => formatCategoryLine(one));
  return EXIT.ok;
};

const COMMANDS: Readonly<Record<string, Command>> = {
  login,
  logins,
  logout,
  whoami,
  serve,
  runner,
  desk,
  projects,
  use,
  work,
  notifications,
  notify,
  tasks,
  task,
  goals,
  goal,
  categories,
  skills,
  skill,
  rules,
  plugins,
  plugin,
  people,
  person,
  manager,
  agents,
  agent,
  secrets,
  secret,
  teams,
  team,
  workspace,
  project,
  members,
  member,
  category,
  take,
  report,
  "hand-in": handIn,
  comment,
  file,
  ask,
  answer: answering,
  decision,
  decisions,
  finish: ending("finished"),
  fail: ending("failed"),
  abandon,
  runs,
  run,
  docs,
  doc,
};

/** The words the dispatch takes: what a test holds to the pages of help. */
export const COMMAND_WORDS: readonly string[] = Object.keys(COMMANDS);

/**
 * What a word that is no command is answered with (ADR-0167): the forms it is the last word
 * of, `doc write` for `write`, so that a form typed without its command is typed again whole;
 * else the nearest commands there are, and where all are listed.
 */
function notCommand(
  word: string,
  forms: readonly string[] = formsEndingIn(word),
  near: readonly string[] = nearestCommands(word),
): CliExit {
  const instead = held(MEANT_BY, word);
  if (instead !== undefined) {
    return misuse(
      `Not a command: ${word}. ${instead.map((line) => lineToRun(line)).join("  or  ")}`,
    );
  }
  if (forms.length > 0) {
    return misuse(`Not a command: ${word}. It is a form: ${forms.join(", ")}.`);
  }
  const nearest = near.length > 0 ? ` Nearest: ${near.join(", ")}.` : "";
  return misuse(`Not a command: ${word}.${nearest} console help lists the commands.`);
}

/**
 * Why no console could be talked to, for the overview, which is bounded: the state and the line
 * that mends it. A command that needs the console says the rest (`wordsOf`).
 */
function missingWords(failure: Exclude<Resolution, { ok: true }>): string {
  switch (failure.reason) {
    case "nothing":
      return `Not signed in: ${lineToRun("console login --url <the console's origin>")}.`;
    case "environment_half":
      return `Of CONSOLE_URL and CONSOLE_TOKEN only ${failure.have} is set: set both, or neither.`;
    case "no_login":
      return `Not signed in at ${failure.url}${failure.account === undefined ? "" : ` as ${failure.account}`}: ${lineToRun(`console login --url ${failure.url}`)}.`;
    case "ambiguous":
      return `Several accounts are signed in at ${failure.url}: add --account <login>.`;
  }
}

/**
 * What the overview says of the folder it is asked in: as whom a command typed here acts and at
 * which console, or what is missing for that, and the project named here. It is read from what
 * the command keeps and what the folder says; the console is asked nothing.
 */
async function standingHere(io: CliIo): Promise<StandingHere> {
  const directory = boundTo(await io.directory.load().catch(() => undefined));
  const credentials = await io.store.load().catch(() => undefined);
  const found = resolveLogin({
    envUrl: readsAsOrigin(io.env.CONSOLE_URL),
    envToken: io.env.CONSOLE_TOKEN,
    directoryUrl: directory?.url,
    directoryAccount: directory?.account,
    ...handedDefault(io.env),
    credentials,
  });
  return {
    who: found.ok
      ? `You act as ${found.account ?? "whoever CONSOLE_TOKEN is of"} at ${found.url}.`
      : missingWords(found),
    project: io.env.CONSOLE_PROJECT ?? directory?.project,
  };
}

/**
 * The help the words ask for (ADR-0167): the table of the commands for none, else the page of
 * a command, or of one of its forms. Flags among the words are left unread.
 */
async function help(io: CliIo, words: readonly string[]): Promise<number> {
  const named = words.filter((word) => !word.startsWith("-"));
  // Help asked of help is the table too.
  if (named.length === 0 || (named.length === 1 && named[0] === "help")) {
    io.stdout(usage(io.version, await standingHere(io)));
    return EXIT.ok;
  }
  const found = helpFor(named, io.skillsDir);
  if ("page" in found) {
    io.stdout(found.page);
    return EXIT.ok;
  }
  if ("notCommand" in found) {
    throw notCommand(found.notCommand, found.forms, found.near);
  }
  throw noSuchForm(found.command, found.notForm);
}

/** That a word is no form of a command, with those it has: by their names where they have pages. */
function noSuchForm(name: string, word: string): CliExit {
  const forms = Object.keys(COMMAND_HELP[name]?.forms ?? {});
  return misuse(
    `Not a form of ${name}: ${word}.${forms.length === 0 ? "" : ` Its forms with a page: ${forms.join(", ")}. console help ${name} says each in a line.`}`,
  );
}

/** Whether what follows a command's name is the word `help` alone, beside the flags every command takes. */
function asksHelp(rest: readonly string[]): boolean {
  if (!rest.includes("help")) {
    return false;
  }
  try {
    const { positionals } = parse(rest, {});
    return positionals.length === 1 && positionals[0] === "help";
  } catch {
    return false;
  }
}

/** Thrown where a command that is only asked whether it takes some words would do anything. */
class WouldRun extends Error {}

/**
 * Whether a command takes the words as they stand: it reads them as it always does, with nothing
 * it could do anything by at hand, and is held where it would begin. So a line is offered in
 * place of what was typed only where typing it is no second mistake.
 */
async function takes(io: CliIo, words: readonly string[]): Promise<boolean> {
  const [name, ...rest] = words;
  const wouldRun = () => {
    throw new WouldRun();
  };
  const nothingBy = (value: unknown): unknown =>
    typeof value === "function"
      ? wouldRun
      : typeof value === "object" && value !== null
        ? new Proxy(value, { get: (own, key) => nothingBy(Reflect.get(own, key)) })
        : value;
  const still: CliIo = new Proxy(io, {
    get: (own, key) =>
      key === "stdout" || key === "stderr"
        ? () => {}
        : key === "readFile" || key === "readStdin"
          ? async () => "words"
          : key === "now" || key === "env"
            ? Reflect.get(own, key)
            : nothingBy(Reflect.get(own, key)),
  });
  try {
    await withAtHand({ ...(atHand() ?? { typed: {}, env: {} }) }, async () =>
      held(COMMANDS, name)?.(rest, still),
    );
  } catch (error) {
    return !(error instanceof CliExit && error.exit === EXIT.usage);
  }
  return true;
}

/**
 * The line to type in place of what was typed: with those very words where the command takes
 * them, and else the forms of the command that was meant.
 */
async function inPlace(io: CliIo, words: readonly string[]): Promise<string> {
  const [name = "", ...rest] = words;
  return (
    ((await takes(io, words)) ? typedAgain("console", words) : undefined) ??
    formsOf(name, formTyped(name, rest))
      .map((form) => lineToRun(form))
      .join("  or  ")
  );
}

/**
 * A word typed after the name of a thing that is no form of it, `task show 12`, `task comment
 * 12 "..."` (ADR-0167): refused before anything is asked, with the line that does what the word
 * says, filled in with what was typed. The command by itself could say no more than that it
 * wants a task, which was named.
 */
async function notAForm(io: CliIo, name: string, rest: readonly string[]): Promise<void> {
  const meant = meantAfter(name, rest);
  if (meant === undefined) {
    return;
  }
  if ("typed" in meant) {
    throw misuse(`Not a form of ${name}: ${meant.word}. ${await inPlace(io, meant.typed)}`);
  }
  if (meant.lines.length === 0) {
    throw noSuchForm(name, meant.word);
  }
  throw misuse(
    `Not a form of ${name}: ${meant.word}. ${meant.lines.map((one) => lineToRun(one)).join("  or  ")}`,
  );
}

/** Whether a sentence names a line of this command to type: `the console says` is none. */
const namesALine = (said: string): boolean =>
  [
    ...said.matchAll(
      /(?<!\b(?:the|a|an|this|that|your|other|which|each|every) )\bconsole ([a-z-]+)/gi,
    ),
  ].some(([, word = ""]) => word === "help" || held(COMMANDS, word) !== undefined);

/**
 * What follows a mistake (ADR-0167): the forms of what was typed, each a line with every flag,
 * so that the next try needs no page of help. Nothing where the sentence names the line to type.
 */
function formsAfter(name: string, rest: readonly string[], said: string): string {
  const lines = namesALine(said) ? [] : formsOf(name, formTyped(name, rest));
  return lines.map((line) => `${lineToRun(line)}\n`).join("");
}

/**
 * The sign-ins at other consoles that an agent account's own command keeps here beside the one at
 * `home` (ADR-0394). A folder that keeps more sign-ins there than the account's, or none, is not
 * known to be its own: none of what else it keeps is used, and nothing is answered.
 */
async function otherLoginsOf(io: CliIo, home: string): Promise<readonly Login[] | undefined> {
  const { logins } = (await io.store.load()) ?? EMPTY_CREDENTIALS;
  const others = logins.filter((login) => login.url !== home);
  return others.length > 0 && logins.length - others.length !== 1 ? undefined : others;
}

/** The other consoles an agent account is signed in at, each asked with the sign-in it gave alone. */
async function otherConsolesOf(
  io: CliIo,
  home: string,
): Promise<readonly OtherConsole[] | undefined> {
  return (await otherLoginsOf(io, home))?.map(({ url, account, since, self, token }) => ({
    url,
    account,
    since,
    self,
    client: clientOf(apart(io), url, token),
  }));
}

/** The command's fetch as another console is asked with it: apart from its own, and bounded. */
const apart = (io: CliIo): CliIo => ({
  ...io,
  fetch: io.fetchApart?.() ?? answeredWithin(io.fetch),
});

/**
 * The account's own console, where a command typed here is the account itself (ADR-0394): by the
 * pair of the environment, by the word of its runner, or as the one sign-in kept here that is.
 */
function homeOf(
  io: CliIo,
  credentials: Credentials | undefined,
): { readonly url: string; readonly client: ConsoleClient } | undefined {
  const { CONSOLE_URL: pair, CONSOLE_TOKEN: its } = io.env;
  if (pair !== undefined && its !== undefined) {
    const url = originOf(pair);
    return { url, client: clientOf(io, url, its) };
  }
  const { defaultUrl, defaultAccount } = handedDefault(io.env);
  const those = (credentials?.logins ?? []).filter(({ url, account, self }) =>
    defaultUrl === undefined
      ? self === true
      : url === defaultUrl && (defaultAccount === undefined || account === defaultAccount),
  );
  // Itself at several, it is at home where a command goes that names none.
  const usual = those.filter(({ url }) => url === credentials?.default);
  const [home, ...more] = those.length > 1 ? usual : those;
  return home === undefined || more.length > 0
    ? undefined
    : { url: home.url, client: clientOf(io, home.url, home.token) };
}

/** A sign-in of the account's store that was not brought here: why, and whether it stays so until it is another. */
interface NotBrought {
  readonly one: KeptConsole;
  readonly why: string;
  readonly stays: boolean;
}

/**
 * Keeps here a sign-in at another console that stands in the account's own store: the command
 * here signs in with it as it did where it was put there. Answers why not, where it did not.
 */
async function bringConsole(
  io: CliIo,
  { url, since }: KeptConsole,
  token: string,
): Promise<Omit<NotBrought, "one"> | undefined> {
  const credentials = (await loadCredentials(io)) ?? EMPTY_CREDENTIALS;
  const same = loginsAt(credentials, url).find((login) => login.token === token);
  let login: Login;
  if (same !== undefined) {
    login = { ...same, since };
  } else {
    let me: Awaited<ReturnType<ConsoleClient["me"]>>;
    try {
      me = await clientOf(apart(io), url, token).me();
    } catch (error) {
      return whyNothing(error);
    }
    if (me.person === null) {
      return whyNothing({ code: "auth.required" });
    }
    login = {
      url,
      account: me.person.login,
      token,
      agent: undefined,
      since,
      ...(me.session?.kind === "command" ? { self: true } : {}),
      timeZone: me.workspace.timeZone ?? undefined,
    };
  }
  await io.store.save(fitting(withLogin(credentials, login, io.now()), url));
  return undefined;
}

/**
 * Brings the sign-ins the account's store has and nothing here does, or an older one, of those
 * that are `asked` for: each by itself, so that one console that does not answer holds back no
 * other. `values` keeps what was read of the store for one that is tried again, since each
 * reading is a line of the account's record.
 */
async function bringConsoles(
  io: CliIo,
  home: { readonly url: string; readonly client: Pick<ConsoleClient, "secrets" | "secret"> },
  asked: (url: string) => boolean = () => true,
  values: Map<string, string> = new Map(),
): Promise<{ readonly brought: boolean; readonly not: readonly NotBrought[] }> {
  const here = (await loadCredentials(io)) ?? EMPTY_CREDENTIALS;
  let brought = false;
  const not: NotBrought[] = [];
  for (const one of keptConsoles((await home.client.secrets()).items)) {
    const newest = Math.max(...loginsAt(here, one.url).map(({ since }) => madeAt(since)), -1);
    if (one.url === home.url || !asked(one.url) || !(Date.parse(one.since) > newest)) {
      continue;
    }
    const of = `${one.name} ${one.since}`;
    try {
      const token = values.get(of) ?? (await home.client.secret(one.name)).value;
      values.set(of, token);
      const left = await bringConsole(io, one, token);
      if (left === undefined) {
        brought = true;
        values.delete(of);
      } else {
        not.push({ one, ...left });
      }
    } catch (error) {
      not.push({ one, why: reasonOf(error), stays: false });
    }
  }
  return { brought, not };
}

/**
 * A client of the console at `url`, naming the command on every request (ADR-0025). A redirect
 * is not followed: the token goes to the address the command resolved, and nowhere it is sent on to.
 */
function clientOf(
  io: CliIo,
  url: string,
  token?: string,
  secrets: readonly string[] = [],
): ConsoleClient {
  return createClient({
    secrets,
    baseUrl: url,
    fetch: (input, init) => io.fetch(input, { ...init, redirect: "manual" }),
    ...(token === undefined ? {} : { token }),
    ...(io.userAgent === undefined ? {} : { userAgent: io.userAgent }),
  });
}

/** What the console said of itself on its last answer (ADR-0025): its version, and the range of command versions it takes. */
interface ConsoleSeen {
  version?: string | undefined;
  range?: string | undefined;
  /** The key of the project the address of the last refused request named, where it named one and it reads as a key. */
  refusedIn?: string | undefined;
  /** The console the last refused request went to, by its origin. */
  refusedAt?: string | undefined;
  /** The key of the project the last request that changed something in one named. */
  changedIn?: string | undefined;
}

/** The key of the project an address of the REST API names, held to a key's shape: it goes into a line someone runs. */
const projectNamedBy = (address: string): string | undefined => {
  const key = address.split(/[?#]/)[0]?.split("/api/v1/projects/")[1]?.split("/")[0];
  return key !== undefined &&
    key.length <= MAX_PROJECT_KEY_LENGTH &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(key)
    ? key
    : undefined;
};

/** How long a runner's own install of a newer command may take before it is ended (ADR-0220). */
const INSTALL_TIMEOUT_MS = 10 * 60_000;

/**
 * What installs a version of the package the way this command was installed, for a runner that
 * installs a newer command itself (ADR-0220); nothing where that way is none it takes, a run
 * fetched for the moment or a checkout, or where how the command was installed is not known.
 * What the package manager prints is let go: why an install failed is said in the runner's own
 * words, and the rest is the machine's to look at.
 */
function installerOf(io: CliIo, host: RunnerHost): RunnerOptions["install"] {
  const install = io.install;
  if (install === undefined || installStepFor(install, "0.0.0", host.platform) === undefined) {
    return undefined;
  }
  return async (version) => {
    const step = installStepFor(install, version, host.platform);
    if (step === undefined) {
      return { ok: false, why: "the console names no version the runner installs" };
    }
    const child = host.spawn(step.command, step.args, { cwd: step.cwd, env: step.env ?? {} });
    child.end();
    const drained = (async () => {
      for await (const _ of child.lines) {
        // Nothing of what the package manager prints is kept.
      }
      return await child.exited;
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), INSTALL_TIMEOUT_MS);
    });
    const ended = await Promise.race([drained, late]);
    clearTimeout(timer);
    if (ended === "late") {
      child.kill("SIGKILL");
      return { ok: false, why: `${install.manager} did not end within ten minutes` };
    }
    if (ended.error !== undefined) {
      return { ok: false, why: `${install.manager} could not be started` };
    }
    return ended.code === 0
      ? { ok: true }
      : {
          ok: false,
          why: `${install.manager} ended in ${ended.code ?? ended.signal ?? "nothing"}`,
        };
  };
}

/** The command that puts the console's version where this command is installed. */
function updateWords(io: CliIo, version: string | undefined): string {
  // What a console says its version is goes into a line someone runs: a version, or `latest`.
  const wanted = version !== undefined && parseVersion(version) !== undefined ? version : "latest";
  if (io.install === undefined) {
    return `npm install -g @skillcdn/console@${wanted}`;
  }
  const command = updateCommandFor(io.install, wanted);
  return io.install.kind === "project" ? `${command} (in ${io.install.root})` : command;
}

/**
 * What a runner that cannot start with the account's settings says of its own version, ahead of
 * the other way on: the line that installs the console's, where that is newer and so may know
 * what this command does not.
 */
function newerWords(io: CliIo): string {
  const said = io.consoleVersion?.();
  const theirs = parseVersion(said);
  const own = parseVersion(io.version);
  return theirs !== undefined && own !== undefined && compareVersions(theirs, own) > 0
    ? `the console is ${said} and this command ${io.version}, so install that version, which may have it (${updateWords(io, said)}), or `
    : "";
}

/**
 * What the command says of the versions once the console answered: that a newer command exists,
 * or that this one is newer than the console; once a day for one pair of versions, on stderr,
 * so that the console's JSON stays what it is. What is out of the range never gets here: the
 * console refused it, and the refusal says what to do.
 */
async function noticeVersions(io: CliIo, seen: ConsoleSeen): Promise<void> {
  const command = parseVersion(io.version);
  const server = parseVersion(seen.version);
  if (
    io.version === undefined ||
    seen.version === undefined ||
    command === undefined ||
    server === undefined
  ) {
    return;
  }
  const { verdict } = judgeClient(command, server);
  if (verdict !== "behind" && verdict !== "ahead") {
    return;
  }
  const previous = await io.notices?.load();
  const now = io.now();
  if (
    previous !== undefined &&
    previous.command === io.version &&
    previous.console === seen.version &&
    now - Date.parse(previous.shownAt) < DAY_MS
  ) {
    return;
  }
  io.stderr(
    verdict === "behind"
      ? `A newer command exists: the console runs ${seen.version}, this command is ${io.version}. Update it: ${updateWords(io, seen.version)}\n`
      : `This command (${io.version}) is newer than the console (${seen.version}, which takes ${seen.range ?? "an older line"}): it works, and what the console has not got yet is refused as not found; nothing to do until then. The console's operator updates it; to match the console meanwhile: ${updateWords(io, seen.version)}\n`,
  );
  await io.notices?.save({
    command: io.version,
    console: seen.version,
    shownAt: new Date(now).toISOString(),
  });
}

/**
 * The refusal of a console older than this command works with (ADR-0038), in a console's own
 * form: a `426` the command reads as it reads the console's, before it acts on anything the
 * console answered.
 */
function consoleRefusal(io: CliIo, seen: ConsoleSeen): Response | undefined {
  const command = parseVersion(io.version);
  const server = parseVersion(seen.version);
  if (command === undefined || server === undefined) {
    return undefined;
  }
  const { verdict, range } = judgeConsole(server, command, io.consoleAtLeast ?? CONSOLE_AT_LEAST);
  if (verdict !== "outdated") {
    return undefined;
  }
  return Response.json(
    {
      error: {
        code: "console.outdated",
        message: `This console, ${seen.version}, is older than this command (${io.version}) works with (${formatRange(range)}).`,
      },
    },
    { status: 426 },
  );
}

/** What the way on after a refusal is told of it (`refusals.ts`). */
const refusedOf = (error: ApiError, io: CliIo, seen: ConsoleSeen): Refused => ({
  retryAfter: error.retryAfter,
  at: seen.refusedAt,
  project: seen.refusedIn,
  decision: error.decision,
  update: () => updateWords(io, seen.version),
});

/** An address as an origin, where it reads as one: what is typed wrong is the command's own to refuse. */
function readsAsOrigin(value: string | undefined): string | undefined {
  try {
    return value === undefined ? undefined : originOf(value);
  } catch {
    return undefined;
  }
}

/** What a word typed after a flag of every command says, wherever it stands; nothing where it was not typed. */
function flagsTyped(words: readonly string[]): AtHand["typed"] {
  const { values } = parseArgs({
    args: [...words],
    options: {
      url: { type: "string" },
      account: { type: "string", multiple: true },
      project: { type: "string" },
    },
    allowPositionals: true,
    strict: false,
  });
  const said = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;
  return {
    url: readsAsOrigin(said(values.url)),
    // `agent <handle>` takes a service with a name by the same flag, which is no login.
    account: [values.account]
      .flat()
      .map(said)
      .findLast((word) => word?.includes("=") === false),
    project: said(values.project),
  };
}

/** What a runner handed this session in the default login's place, where it is one of a runner's. */
const handedDefault = (env: CliIo["env"]): Pick<Lookup, "defaultUrl" | "defaultAccount"> => {
  const url = readsAsOrigin(env[DEFAULT_URL_VARIABLE]);
  return url === undefined
    ? {}
    : { defaultUrl: url, defaultAccount: env[DEFAULT_ACCOUNT_VARIABLE] };
};

/** What a directory says, its console as an origin, where it reads as one. */
const boundTo = (settings: DirectorySettings | undefined): DirectorySettings | undefined =>
  settings === undefined ? undefined : { ...settings, url: readsAsOrigin(settings.url) };

/**
 * What the lines this command prints are made from (to-run.ts): what was typed, and what a
 * command typed here goes by. The logins and the directory are read ahead only where a flag
 * was typed, since a line then says it or leaves it out before the command reads them itself;
 * what the command reads and keeps of them later stands here too. What does not read is the
 * command's own to say.
 */
async function atHandOf(io: CliIo, words: readonly string[]): Promise<AtHand> {
  const typed = flagsTyped(words);
  const at: AtHand = {
    typed,
    env: {
      url: readsAsOrigin(io.env.CONSOLE_URL),
      token: io.env.CONSOLE_TOKEN,
      project: io.env.CONSOLE_PROJECT,
      ...handedDefault(io.env),
    },
  };
  if (Object.values(typed).some((value) => value !== undefined)) {
    at.credentials = await io.store.load().catch(() => undefined);
    at.directory = boundTo(await io.directory.load().catch(() => undefined));
  }
  return at;
}

/** The stores of a command, whose lines go by what they hold as it reads and keeps it. */
function followed(io: CliIo, at: AtHand): Pick<CliIo, "store" | "directory"> {
  return {
    store: {
      async load() {
        at.credentials = await io.store.load();
        return at.credentials;
      },
      async save(credentials) {
        const kept = await io.store.save(credentials);
        at.credentials = credentials;
        return kept;
      },
      async clear() {
        await io.store.clear();
        at.credentials = undefined;
      },
    },
    directory: {
      async load() {
        const found = await io.directory.load();
        at.directory = boundTo(found);
        return found;
      },
      async save(settings) {
        const kept = await io.directory.save(settings);
        at.directory = boundTo(settings);
        return kept;
      },
    },
  };
}

/** Runs the command and answers with its exit code. What it prints goes through `io`. */
export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
  setMomentHere(io.now(), io.timeZone);
  setMomentZone(undefined);
  const at = await atHandOf(io, argv.slice(1));
  return withAtHand(at, () => runWith(argv, { ...io, ...followed(io, at) }));
}

/** The command, with what its lines are made from at hand. */
async function runWith(argv: readonly string[], io: CliIo): Promise<number> {
  const [name, ...rest] = argv;
  // Every answer of the console says its version and the range it takes; the command reads
  // them off the answers it gets anyway, and asks nothing more (ADR-0025).
  const seen: ConsoleSeen = {};
  // A console that refused a request as one too many said when to ask again (ADR-0366): this
  // run asks it nothing sooner. Whoever goes on after a refusal asks again then (`patiently`),
  // and a wait is said once. `serve` carries the pages' own requests, which are answered as they
  // come.
  const kept = keepingRetryAfter({ now: io.now, sleep: io.sleep });
  let saidUntil = Number.NEGATIVE_INFINITY;
  const sayWait = (moment: number | undefined): void => {
    const now = io.now();
    if (moment !== undefined && moment > now && now >= saidUntil) {
      saidUntil = moment;
      const seconds = Math.ceil((moment - now) / 1000);
      io.stderr(
        `The console lets only so many requests through in a minute: going on in ${seconds} ${seconds === 1 ? "second" : "seconds"}.\n`,
      );
    }
  };
  const asOneBy =
    (ask: FetchLike): FetchLike =>
    async (input, init) => {
      const held = name === "serve" ? undefined : kept.before(input, init?.signal);
      if (held !== undefined) {
        sayWait(kept.named(input));
        await held;
      }
      const response = await ask(input, init);
      const noting = kept.after(input, response);
      if (noting !== undefined) {
        await noting;
      }
      return response;
    };
  // Where a command changed something in the only project there is, which nobody had named, it
  // says which that is (ADR-0112), here for all of them.
  const sayOnly = (say: (text: string) => void): void => {
    const only = atHand()?.only;
    if (only !== undefined && only === seen.changedIn) {
      say(`In ${only}, the only project you may work in.\n`);
    }
  };
  const asOften = askingAgain((input, init) => io.fetch(input, init), kept, sayWait);
  const seeing =
    (ask: FetchLike, seen: ConsoleSeen): FetchLike =>
    async (input, init) => {
      const response = await ask(input, init);
      seen.version = response.headers.get(VERSION_HEADER) ?? seen.version;
      seen.range = response.headers.get(CLIENT_RANGE_HEADER) ?? seen.range;
      if (!response.ok) {
        seen.refusedIn = projectNamedBy(input);
        seen.refusedAt = new URL(input).origin;
      } else if ((init?.method ?? "GET") !== "GET") {
        seen.changedIn = projectNamedBy(input) ?? seen.changedIn;
      }
      // A console older than this command works with is refused here (ADR-0038); `serve`
      // carries the pages' own requests, which are not the command's to judge.
      // A refusal of the console's own is passed on as it is.
      return (
        (name === "serve" || response.status === 426 ? undefined : consoleRefusal(io, seen)) ??
        response
      );
    };
  const watched: CliIo = {
    ...io,
    readFile: (path) =>
      io.readFile(path).catch(() => {
        throw failed(`No file could be read at ${path}.`);
      }),
    consoleVersion: () => seen.version,
    fetch: seeing(asOneBy(io.fetch), seen),
    fetchPatiently: seeing(asOften, seen),
    // Bounded under whatever reads an answer or a copy of one, and over whatever waits before it.
    fetchApart: () => answeredWithin(seeing(asOneBy(answeredWithin(io.fetch)), {})),
    askAgainAt: (address) => kept.named(address),
  };
  try {
    if (name === "--version" || name === "-v" || name === "version") {
      io.stdout(
        `console ${io.version ?? "(version unknown)"} (@skillcdn/console)${io.install === undefined ? "" : `, ${describeInstall(io.install)}`}\n`,
      );
      // Where the documentation of this version is (ADR-0294), on standard error: what reads the
      // version from standard output reads one line, as before.
      io.stderr(documentationLine(io.version, io.skillsDir));
      return EXIT.ok;
    }
    if (name === undefined || name === "help" || name === "--help" || name === "-h") {
      return await help(io, rest);
    }
    if (rest.includes("--help") || rest.includes("-h")) {
      // The page of the form that was being typed, where it has one.
      const form = formTyped(
        name,
        rest.filter((word) => word !== "--help" && word !== "-h"),
      );
      return await help(io, form === undefined ? [name] : [name, form]);
    }
    const command = held(COMMANDS, name);
    if (command === undefined) {
      throw notCommand(name);
    }
    // One word alone after a thing asks for its page: none of them is likely to be called so.
    if (isThing(name) && asksHelp(rest)) {
      return await help(io, [name]);
    }
    await notAForm(io, name, rest);
    const exit = await command(rest, watched);
    sayOnly(rest.includes("--json") ? io.stderr : io.stdout);
    if (name !== "whoami") {
      await noticeVersions(io, seen);
    }
    return exit;
  } catch (error) {
    sayOnly(io.stderr);
    if (error instanceof CliExit) {
      // A command that was not understood says what it takes, where the sentence did not.
      const forms =
        error.exit === EXIT.usage && name !== undefined && held(COMMANDS, name) !== undefined
          ? formsAfter(name, rest, error.message)
          : "";
      io.stderr(`${error.message}\n${forms}`);
      return error.exit;
    }
    if (error instanceof UnseenProject) {
      io.stderr(`${error.words}\n`);
      return EXIT.failed;
    }
    if (error instanceof ApiError) {
      // What a refusal is followed by names the console that refused, whichever the command
      // had come to.
      if (seen.refusedAt !== undefined && seen.refusedAt !== atHand()?.going?.url) {
        goingTo(seen.refusedAt);
      }
      io.stderr(
        `${error.code}: ${error.message}\n${wayOn(error.code, refusedOf(error, io, seen))}`,
      );
      return error.code === "client.outdated" ||
        error.code === "client.too_new" ||
        error.code === "console.outdated"
        ? EXIT.incompatible
        : EXIT.failed;
    }
    throw error;
  }
}
