// The runner of an agent account (ADR-0085, docs/specs/runner.md), for whoever builds on it: a
// console of one's own that registers a driver for another product, or a test that runs one
// against a console. The command's `console runner` is made of the same.

// What a runner keeps to of a console that said when to ask again (ADR-0366), for a host's `fetch`.
export {
  askingAgain,
  type KeptRetryAfter,
  keepingRetryAfter,
  type RetryAfterClock,
} from "./cli/retry-after.js";
// What a runner keeps between two runs, read back as data: for a host that keeps it itself.
export { keptBySourceOf, runnerStateOf } from "./cli/runner-files.js";
export { acpMode, createAcpDriver } from "./runner/acp.js";
export { createClaudeDriver } from "./runner/claude.js";
export { type ClaudeHook, claudeHookOf, claudeReportOf } from "./runner/claude-report.js";
export { createCodexDriver } from "./runner/codex.js";
export {
  DEFAULT_RUNNER_CONFIG,
  parseRunnerConfig,
  type RunnerConfig,
  runnerConfigOf,
  runnerConfigSchema,
} from "./runner/config.js";
// The other consoles an account is a member of (ADR-0394), for a host that keeps its sign-ins there itself.
export { answeredWithin, type OtherConsole, type OtherConsoles } from "./runner/consoles.js";
export { type KeptConsole, keptConsoleName, keptConsoles } from "./runner/consoles-kept.js";
export {
  awayDeskFiles,
  DESK_FOLDER,
  DESK_SECTIONS,
  type DeskInput,
  deskFiles,
  deskServicesOf,
  deskWebTitleOf,
  PERSON_DESK_SECTIONS,
  type PersonDeskInput,
  personDeskFiles,
} from "./runner/desk.js";
export { type JobsKept, jobsKeptFile, jobsKeptOf } from "./runner/jobs.js";
export { LAUNCHD_LABEL, launchd, launchdUnit } from "./runner/launchd.js";
export { launchdDaemon, launchdDaemonLabel } from "./runner/launchd-daemon.js";
export { withLeftBehind } from "./runner/left.js";
// A look at the machine's load (ADR-0293), for a host of one's own that hands the runner one.
export type { LastingProcess, LastingSeen, LoadLook, RunnerLoad } from "./runner/load.js";
export type { LoadMachine } from "./runner/load-look.js";
export { createLoadLook } from "./runner/load-look.js";
export {
  type Attached,
  attachedLine,
  composeSignals,
  deskName,
  fenced,
  GROUP_WINDOW_MS,
  headerOf,
  introOf,
  MAX_GROUP_LENGTH,
  MAX_GROUP_SIGNALS,
  makeMark,
  signalWaits,
  wakePartsOf,
  wakeTextOf,
} from "./runner/message.js";
export { ownRunnerModules } from "./runner/modules.js";
export { ownReader } from "./runner/own.js";
export { createRun, createSpawn } from "./runner/process.js";
export {
  cutShown,
  cutShownEnd,
  formsOf,
  MAX_CUT_WINDOW,
  type Redactor,
  redactorOf,
  WITHHELD,
} from "./runner/redact.js";
export {
  createRegistry,
  createRunnerModules,
  type DriverHost,
  type Registry,
  type RunnerModules,
  type Scratch,
} from "./runner/registry.js";
export {
  AUTOSAVE_MESSAGE,
  BATCH_MS,
  COOL_DOWN_MS,
  createRunner,
  HEARTBEAT_MS,
  HOLD_MS,
  JOBS_MS,
  type KeptBySource,
  MAX_COOL_DOWN_MS,
  MAX_HOLD_MS,
  REPORT_MS,
  type Runner,
  type RunnerClient,
  type RunnerOptions,
  type RunnerState,
  SUBAGENTS_MS,
} from "./runner/runner.js";
export { type SecretFound, secretFlags, secretsIn, secretsSaid } from "./runner/secret-forms.js";
export {
  SLACK_APP_TOKEN,
  SLACK_USER_TOKEN,
  type SlackWake,
  slack,
  slackWakeOf,
} from "./runner/slack.js";
export { openWakeSocket } from "./runner/socket.js";
export { SYSTEMD_UNIT, systemdUnit, systemdUser } from "./runner/systemd-user.js";
export {
  KEPT_LOGS,
  logKeeper,
  MAX_LOG_BYTES,
  TASK_NAME,
  taskDefinition,
  taskNameOf,
  taskScheduler,
  taskScript,
} from "./runner/task-scheduler.js";
export type {
  AgentStatus,
  Boundary,
  Child,
  CommandEnd,
  Cut,
  Driver,
  DriverEvent,
  DriverMessage,
  DriverSession,
  Fact,
  KeeperLook,
  Own,
  Picture,
  Probe,
  RaisedPart,
  RaisedWake,
  RunCommand,
  RunnerKept,
  Service,
  ServiceCommand,
  ServiceInput,
  ServicePlan,
  Spawn,
  StartOptions,
  StatusLook,
  StatusWords,
  WakeAccount,
  WakeHost,
  WakeListen,
  WakePart,
  WakePlace,
  WakeRead,
  WakeSaid,
  WakeSocket,
  WakeSource,
  WakeWriter,
} from "./runner/types.js";
export {
  errorsShown,
  KEEPER_VARIABLE,
  MAX_ERRORS_SHOWN,
  plainCut,
  plainCutEnd,
} from "./runner/types.js";
