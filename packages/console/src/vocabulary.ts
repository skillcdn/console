// The concepts the schema, the API and the UI are named after (docs/architecture.md,
// "Vocabulary"). A list here is a check constraint in the database, an enum in the schemas, and
// a column or a badge on the board: one source for all three.

/** The states a task moves through, in the order it usually does. */
export const TASK_STATES = [
  "idea",
  "ready",
  "in_progress",
  "in_review",
  "done",
  "dropped",
] as const;

export type TaskState = (typeof TASK_STATES)[number];

/** The states a task is still open in: not done, not dropped. */
export const OPEN_TASK_STATES: readonly TaskState[] = ["idea", "ready", "in_progress", "in_review"];

/**
 * A verdict on a task that is up for review (ADR-0215): `pass` moves it to `done`, `back` to
 * `ready`, with what is wanted.
 */
export const TASK_VERDICTS = ["pass", "back"] as const;

export type TaskVerdict = (typeof TASK_VERDICTS)[number];

/** How much a task matters next to the others, in rising order. */
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/**
 * The states of a goal on the roadmap (ADR-0019): planned for later, being worked towards,
 * reached, or let go. A person says which; the tasks under it say how far it is.
 */
export const GOAL_STATES = ["planned", "active", "done", "dropped"] as const;

export type GoalState = (typeof GOAL_STATES)[number];

/** The states a goal is still open in: planned, or being worked towards. */
export const OPEN_GOAL_STATES: readonly GoalState[] = ["planned", "active"];

/**
 * The colours a category, or a project's mark, may be shown in: names, so that a custom console
 * paints them in its own tokens and no value a person typed reaches a stylesheet.
 */
export const COLOR_NAMES = [
  "gray",
  "blue",
  "green",
  "orange",
  "pink",
  "purple",
  "teal",
  "yellow",
] as const;

export type ColorName = (typeof COLOR_NAMES)[number];

/** The colours of the categories: the same names. */
export const CATEGORY_COLORS = COLOR_NAMES;

export type CategoryColor = ColorName;

/** The kinds of image a project's own mark may be: what a browser shows in place, and nothing that can run. */
export const PROJECT_ICON_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type ProjectIconType = (typeof PROJECT_ICON_TYPES)[number];

/** The identity providers people may sign in through: the git host, and Google (Workspace). */
/** The languages the console's pages speak, and a plugin's words are given in. */
export const CONSOLE_LANGUAGES = ["en", "ko"] as const;
export type ConsoleLanguage = (typeof CONSOLE_LANGUAGES)[number];

/**
 * The languages the console speaks with one of them first: the workspace's (ADR-0081), so that
 * the first of what a plugin reads as `languages` is the language for whoever has none of their own.
 */
export function languagesFirst(first: string): string[] {
  return [first, ...CONSOLE_LANGUAGES.filter((tag) => tag !== first)];
}

export const PROVIDER_KEYS = ["gh", "google"] as const;

export type ProviderKey = (typeof PROVIDER_KEYS)[number];

export function isProviderKey(value: string | null | undefined): value is ProviderKey {
  return (PROVIDER_KEYS as readonly string[]).includes(value ?? "");
}

/**
 * How the reading of who is in stands (ADR-0242, ADR-0243), as `workspace.directory_changed`
 * says it: the Workspace's directory at Google not connected, so that its accounts are vouched
 * for at sign-in alone; connected by an administrator; a directory, the Workspace's or the
 * organization at the git host, that has not been read for hours or whose grant was taken
 * back; and read again after.
 */
export const DIRECTORY_STATES = ["unconnected", "connected", "failing", "read"] as const;

export type DirectoryState = (typeof DIRECTORY_STATES)[number];

/**
 * What a workspace holds that its deployment may bound (ADR-0365), each counted over the whole
 * workspace: its projects, those put away included; the people who are in; the agent accounts
 * that are in; the bytes of the files it keeps; and the plugins that are on. A
 * console of a later version may name more: a reader takes a name it does not know as a name.
 */
export const WORKSPACE_BOUNDS = [
  "projects",
  "people",
  "agentAccounts",
  "storedBytes",
  "plugins",
] as const;

export type WorkspaceBound = (typeof WORKSPACE_BOUNDS)[number];

/**
 * Why a directory was not read, or could not be connected (ADR-0242), which the settings say
 * what to do about. What each word means is a table of `docs/specs/rest.md`, under
 * `GET /api/v1/workspace/directory`.
 */
export const DIRECTORY_FAILURES = [
  "unreachable",
  "refused",
  "revoked",
  "api_off",
  "not_admin",
  "domain",
  "empty",
  "invalid",
  "denied",
  "scope",
  "no_refresh",
  "expired",
] as const;

export type DirectoryFailure = (typeof DIRECTORY_FAILURES)[number];

export function isDirectoryFailure(value: string | null | undefined): value is DirectoryFailure {
  return (DIRECTORY_FAILURES as readonly string[]).includes(value ?? "");
}

/** What a person may do: an administrator configures the board, a member works on it. */
export const PERSON_ROLES = ["admin", "member"] as const;

export type PersonRole = (typeof PERSON_ROLES)[number];

/**
 * What a member is (ADR-0084): a person, as every member has been, or an agent account, an
 * agent that is a member of its own. The rules make no difference between them in what a
 * member may do: an agent account is an administrator where it is made one (ADR-0180).
 */
export const PERSON_KINDS = ["person", "agent"] as const;

export type PersonKind = (typeof PERSON_KINDS)[number];

/**
 * What the first sign-in of an agent account is held to, under a sign-in at a git host, where
 * a login is whoever's registers it (ADR-0126): `account`, the host said which account the
 * login is when the account was added, and that account alone is let in as it, whatever it is
 * called by then; `member`, the host did not say, and the account is let in where the
 * organization at the host has the login as a member at that sign-in; `login`, the host did not
 * say and the console reads no organization there, so whoever holds the login is let in.
 */
export const FIRST_SIGN_INS = ["account", "member", "login"] as const;

export type FirstSignIn = (typeof FIRST_SIGN_INS)[number];

/**
 * What holds a session (ADR-0084): a browser a member is signed in on, or the command signed in
 * as the account itself, which presents its session as a token is presented and is held to what
 * a token may ask.
 */
export const SESSION_KINDS = ["browser", "command"] as const;

export type SessionKind = (typeof SESSION_KINDS)[number];

/** What a session's browser runs on, as what it calls itself says (ADR-0241). */
export const SESSION_DEVICES = ["desktop", "phone", "tablet"] as const;

export type SessionDevice = (typeof SESSION_DEVICES)[number];

/**
 * How a member's sign-in ended (ADR-0256): its holder signed out there, a browser or the command;
 * its member ended it from another session of theirs; a supervisor of an agent account ended it;
 * or it was left unused for the idle time.
 */
export const SIGN_IN_ENDS = ["sign_out", "ended", "supervisor", "expired"] as const;

export type SignInEnd = (typeof SIGN_IN_ENDS)[number];

/**
 * Why an agent account stands as it does (ADR-0085), one of a short list and never what was
 * said: the runner's word for what it reports, `stop` for a supervisor's, `no_heartbeat` for an
 * account the console has not heard from. `usage_limit` is the product's subscription used up
 * until a window of it resets (ADR-0150), which the runner brings the agent back from by
 * itself. `was_cut` is work that was cut by the end of the machine, the runner or the product,
 * and that the runner goes on with later by itself, and `cut_again` the same cut each time the
 * runner went on with it (ADR-0321).
 */
export const AGENT_STATE_REASONS = [
  "started",
  "resumed",
  "reset",
  "completed",
  "stop",
  "model_refused",
  "sign_in",
  "start",
  "crashed",
  "usage_limit",
  "was_cut",
  "cut_again",
  "no_heartbeat",
] as const;

export type AgentStateReason = (typeof AGENT_STATE_REASONS)[number];

/**
 * What the console sends an agent account's runner (ADR-0085): a wake, a supervisor's words, an
 * interruption with words, a stop, a start with the same conversation or with a new one, and
 * the model and the level of effort to run with.
 */
export const SIGNAL_KINDS = [
  "wake",
  "tell",
  "interrupt",
  "stop",
  "restart",
  "reset",
  "set",
] as const;

export type SignalKind = (typeof SIGNAL_KINDS)[number];

/**
 * What a service is to a workspace's agents (ADR-0089): the one their accounts sign in through,
 * the git host, the messenger.
 */
export const SERVICE_ROLES = ["identity", "git", "messenger"] as const;

export type ServiceRole = (typeof SERVICE_ROLES)[number];

/** Where a signal came from: a member's own word (`SIGNAL_SENDERS`), the board, the schedule, a messenger, or the console's own housekeeping. */
export const SIGNAL_SOURCES = ["person", "board", "schedule", "messenger", "console"] as const;

export type SignalSource = (typeof SIGNAL_SOURCES)[number];

/**
 * Whose word a signal from a `person` is, to the account it was sent to: a `person`'s, that of
 * another `agent` account, or the account's `own`, a wake or a reset it sent itself.
 */
export const SIGNAL_SENDERS = ["person", "agent", "own"] as const;

export type SignalSender = (typeof SIGNAL_SENDERS)[number];

/**
 * How a wake source a runner keeps beside the console's own stands (ADR-0144): `connected`,
 * listening; `waiting`, not listening yet, for what it needs or for its turn to connect;
 * `failing`, ended and started again.
 */
export const WAKE_SOURCE_STATES = ["connected", "waiting", "failing"] as const;

export type WakeSourceState = (typeof WAKE_SOURCE_STATES)[number];

/**
 * How an agent account takes what a writer at a messenger says to it, by its own word
 * (ADR-0355): `now`, it wakes at once; `gathered`, it is handed over at an interval with what
 * others wrote; `off`, it is neither, and counted. With no word, who the writer is decides.
 */
export const WRITER_HOWS = ["now", "gathered", "off"] as const;

export type WriterHow = (typeof WRITER_HOWS)[number];

/**
 * What stands where a writer does in an account's word of everyone at a messenger the console
 * can say nothing of (ADR-0355), each of them it said no word of by name: no account of a
 * messenger is spelled so. Such a word is `now` or `gathered`, never `off`, since a supervisor
 * nobody named may be among them.
 */
export const UNKNOWN_WRITERS = "*";

/**
 * Why a wake source does not listen, by the names the account's page has words for in its reader's
 * language: `no_token`, the account's store keeps none for it; `not_a_token`, what it keeps is
 * none by its shape; `token_refused`, the messenger does not take the one kept; `intent_off`, the app may not be sent what messages say;
 * `unreachable`, no connection stands and it tries again; `holds_back`, it waits before it
 * connects again, by the messenger's limits; `signed_out`, another console the account is a member
 * of takes its sign-in no more (ADR-0394). A source of any other reason says it in its own words
 * alone, which the page then shows.
 */
export const WAKE_SOURCE_REASONS = [
  "no_token",
  "not_a_token",
  "token_refused",
  "intent_off",
  "unreachable",
  "holds_back",
  "signed_out",
] as const;

export type WakeSourceReason = (typeof WAKE_SOURCE_REASONS)[number];

/** How a place a wake source listens at is called (ADR-0404), a host with its port where it has one: no word anybody wrote. */
export const WAKE_PLACE = /^[A-Za-z0-9[][A-Za-z0-9.:_[\]-]{0,119}$/;

/**
 * What a job of a runner wakes its agent for (ADR-0295): `failure`, a run that failed; `output`,
 * a run that wrote something on its standard output; `either`, the one or the other.
 */
export const RUNNER_JOB_WAKES = ["failure", "output", "either"] as const;

export type RunnerJobWake = (typeof RUNNER_JOB_WAKES)[number];

/**
 * How a run of a runner's job ended (ADR-0295): `ok`, by itself with nothing wrong; `failed`,
 * by itself with another exit code than zero, or by a signal; `timeout`, ended by the runner
 * at the time the job is given; `unstarted`, its command was not there to start.
 */
export const RUNNER_JOB_ENDS = ["ok", "failed", "timeout", "unstarted"] as const;

export type RunnerJobEnd = (typeof RUNNER_JOB_ENDS)[number];

/** The days of the week, as a wake that comes again names those it comes on (ADR-0397). */
export const WAKE_DAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type WakeDay = (typeof WAKE_DAYS)[number];

/**
 * How a runner's session ended (ADR-0085, ADR-0086): a supervisor stopped the agent, restarted
 * it or reset it; the product's process died, or exited by itself; or a session begun after it
 * took it over, which is the console's word and never the runner's.
 */
export const SESSION_ENDS = [
  "stopped",
  "restarted",
  "reset",
  "crashed",
  "exited",
  "taken_over",
] as const;

export type SessionEnd = (typeof SESSION_ENDS)[number];

/**
 * What an event of a session's transcript is (ADR-0086): what the agent was sent, `wake` by the
 * console and `person` by a supervisor; what it said and what it thought; a tool it called and
 * what came back; a permission asked and how it was answered; a status of the product or of the
 * session; an error.
 */
export const TRANSCRIPT_KINDS = [
  "wake",
  "person",
  "assistant",
  "thinking",
  "tool_call",
  "tool_result",
  "permission",
  "status",
  "error",
] as const;

export type TranscriptKind = (typeof TRANSCRIPT_KINDS)[number];

/**
 * The words of the `status` event a runner writes where its product compacted the conversation
 * (ADR-0166). From 0.6.7 the event says so in a fact as well, `compacted: true`; a runner of
 * before said it in these words alone, which the console reads a turn's conversation by
 * (ADR-0233).
 */
export const TRANSCRIPT_COMPACTED_WORDS = "The product compacted the conversation.";

/**
 * The lines a runner and its drivers write on a session's record in words of their own
 * (ADR-0012), each named by the fact `line` of its event beside the values it carries, so that a
 * page says it in its reader's language; the event's text says it in English. What a product says
 * is no such line, and is shown as it came: beside one, it stands under the text's first line.
 */
export const RUNNER_LINES = [
  // The product, as its driver reads it.
  "not_started",
  "no_session",
  "not_signed_in",
  "started",
  "goes_on",
  "conversation_anew",
  "compacted",
  "not_compacted",
  "asking_again",
  "model_refused",
  "turn_refused",
  "turn_failed",
  "process_ended",
  "turn_stopped",
  "turn_stopped_for_message",
  "turn_without_leave",
  "turn_at_length",
  "turn_at_requests",
  "turn_waits",
  "turn_goes_on",
  "call_interrupted",
  "pictures_refused",
  "model_kept",
  "session_kept",
  "session_not_used",
  "turn_unheard",
  "report_cut",
  "report_elsewhere",
  "subagent_over",
  "subagent_again",
  "no_browser",
  "other_browser_off",
  "own_mode",
  "leave_allowed",
  "leave_denied",
  "leave_unanswered",
  "plan",
  // The session, and what ends it.
  "session_ended",
  "waits_for_subagents",
  "waited_for_subagents",
  "product_updated",
  "signed_anew",
  "runner_updated",
  "runner_changed",
  "settings_changed",
  // What the runner told the agent, or woke it for.
  "woken",
  "update_told",
  "usage_near",
  "limit_met",
  "limit_reached",
  "limit_back",
  "cut",
  "cut_back",
  // What was sent and not read, and what the record lacks.
  "sent_again",
  "never_taken",
  "outcome_unknown",
  "let_go_after_reset",
  "own_reset_stopped",
  "own_reset_replaced",
  "unsent",
  // What may be why the agent is not heard as it should be.
  "unknown_output",
  "version_untried",
  "product_changed",
] as const;

export type RunnerLine = (typeof RUNNER_LINES)[number];

/**
 * Of those, the ones by which a turn is over with no word that it completed: the agent is not
 * done, since the product, a stop or a limit ended the turn, and the next begins, with what
 * waited, where one does. What the turn had called and not seen answered was cut there, and so
 * were the sub-agents it started, but for one that goes on in the background. Whoever reads a
 * record as it grows, the page and the console's own account of who is at work alike, reads it
 * by these; the session's own end and a cut say so in a fact each, `ended` and `cut`.
 */
export const TURN_OVER_LINES = [
  "model_refused",
  "turn_refused",
  "turn_failed",
  "process_ended",
  "turn_stopped",
  "turn_stopped_for_message",
  "turn_without_leave",
  "turn_at_length",
  "turn_at_requests",
  "turn_unheard",
  "limit_met",
  "limit_reached",
  "outcome_unknown",
] as const satisfies readonly RunnerLine[];

const TURN_OVER: ReadonlySet<unknown> = new Set(TURN_OVER_LINES);

/** Whether an event of a session's record is a line of the runner's by which a turn is over (`TURN_OVER_LINES`). */
export const saysTurnOver = (event: {
  readonly kind: TranscriptKind;
  readonly data: Readonly<Record<string, unknown>>;
}): boolean =>
  (event.kind === "status" || event.kind === "error") && TURN_OVER.has(event.data.line);

/**
 * Of the lines by which a turn is over, the ones that say that nobody heard how (ADR-0391):
 * nothing told the end of a turn of a product that works elsewhere, or whether one began at all.
 */
export const TURN_UNHEARD_LINES = [
  "turn_unheard",
  "outcome_unknown",
] as const satisfies readonly (typeof TURN_OVER_LINES)[number][];

const TURN_UNHEARD: ReadonlySet<unknown> = new Set(TURN_UNHEARD_LINES);

/** Whether an event of a session's record lets a turn go whose end nobody heard (`TURN_UNHEARD_LINES`). */
export const saysTurnUnheard = (event: {
  readonly kind: TranscriptKind;
  readonly data: Readonly<Record<string, unknown>>;
}): boolean => saysTurnOver(event) && TURN_UNHEARD.has(event.data.line);

/**
 * How a turn of an agent account ended, as its transcript says (ADR-0233): `completed`, the
 * agent done with what it was handed; `failed`, ended by an error of the product's with no word
 * that it completed, a refusal or a usage limit say; `ended`, its session ended first;
 * `under_way`, not over yet. One let go with nobody having heard how it ended is `ended` too,
 * with `end` among what is not known of it (`TURN_UNKNOWNS`).
 */
export const TURN_ENDS = ["completed", "failed", "ended", "under_way"] as const;

export type TurnEnd = (typeof TURN_ENDS)[number];

/**
 * How it went with the last time a wake that comes again was raised (ADR-0397): `waiting`, no
 * turn has taken it; or how the turn that took it ended, as its transcript says.
 */
export const WAKE_ENDS = ["waiting", ...TURN_ENDS] as const;

export type WakeEnd = (typeof WAKE_ENDS)[number];

/**
 * What may be not known of a turn (ADR-0391), said beside its figures in a word each, so that a
 * reader of before goes on reading them: `tools` and `subagentTools`, the calls of the account
 * and of its sub-agents, of which the figure says those that were heard of, none most often;
 * `end`, how and when it ended, and so how long it took.
 */
export const TURN_UNKNOWNS = ["tools", "subagentTools", "end"] as const;

export type TurnUnknown = (typeof TURN_UNKNOWNS)[number];

/**
 * What a driver says of the tools its product calls where it does not say each as it is called
 * (ADR-0391): `reported`, the product's own session says them with the end of its turn, and
 * before that nothing is known of them; `unsaid`, the product tells none, ever. A session whose
 * product says neither says each call as it comes.
 */
export const TOOL_CALLS_SAID = ["reported", "unsaid"] as const;

export type ToolCallsSaid = (typeof TOOL_CALLS_SAID)[number];

/**
 * What an agent account's runner began a turn for with a word of its own, where no signal began
 * it (ADR-0237): `newer`, a newer command (ADR-0204); `product`, to keep its product current
 * (ADR-0206); `back`, the end of a usage limit; `cut`, the way back to what was cut
 * (ADR-0321); `sign_in`, ahead of the end of its product's sign-in (ADR-0261). The runner's
 * `status` says which, as the fact `woken`, as `limit: "back"` or as `cut: "back"`, and the
 * turn names it among what woke it, from `RUNNER_SOURCE`.
 */
export const RUNNER_WAKES = ["newer", "product", "back", "cut", "sign_in"] as const;

export type RunnerWake = (typeof RUNNER_WAKES)[number];

/** The source a turn names its runner's own word by (ADR-0237): no signal comes from it. */
export const RUNNER_SOURCE = "runner";

/** The kinds of picture a transcript keeps: what an agent's tools returned, shown in place and never run. */
export const TRANSCRIPT_PICTURE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export type TranscriptPictureType = (typeof TRANSCRIPT_PICTURE_TYPES)[number];

/**
 * What was done to a secret of an agent account's store (ADR-0087), as the account's record
 * says it: set, by the account or seeded by a supervisor; read, by the account; or removed; a
 * sign-in it is typed into approved by a supervisor, or that approval taken back (ADR-0331); and
 * said, by the account, which named it to let its value through in words of its own (ADR-0398).
 */
export const SECRET_ACCESSES = ["set", "read", "removed", "approved", "revoked", "said"] as const;

export type SecretAccess = (typeof SECRET_ACCESSES)[number];

/**
 * How a secret offered to an agent account stands (ADR-0169): it waits for the account; the
 * account took it into its store; the account left it; or its days ran out. Only one that waits
 * holds a value.
 */
export const SECRET_OFFER_STATES = ["waiting", "taken", "left", "lapsed"] as const;

export type SecretOfferState = (typeof SECRET_OFFER_STATES)[number];

/**
 * How a note on the pack stands (ADR-0178): `open`, it waits for whoever keeps the pack; `done`,
 * what it asked for is in the pack, was there already, or is before a person as a proposal;
 * `dropped`, nothing follows from it, or its author took it back. A note that is closed says what
 * became of it.
 */
export const PACK_NOTE_STATES = ["open", "done", "dropped"] as const;

export type PackNoteState = (typeof PACK_NOTE_STATES)[number];

/**
 * How an agent account stands, in one word (ADR-0085): `running`, its runner heard from and the
 * agent at work or ready for it; `stopped`, by a supervisor, until one starts it again; `refused`,
 * the model would not answer; `failed`, it cannot go on, by a reason said beside it; `unheard`, its
 * runner not heard from for a while. `null` where no runner has ever said.
 */
export const AGENT_STATES = ["running", "stopped", "refused", "failed", "unheard"] as const;

export type AgentState = (typeof AGENT_STATES)[number];

/**
 * Whether a person is in: `active`, or `deactivated`, which is kept rather than deleted so that
 * what they did stays theirs (ADR-0022). A deactivated person is refused on every request.
 */
export const PERSON_STATUSES = ["active", "deactivated"] as const;

export type PersonStatus = (typeof PERSON_STATUSES)[number];

/**
 * What stands where the login of a member stood whom an administrator erased (ADR-0352): no
 * login of any provider, which spells none with a space, and what a reader that knows nothing
 * of `erased` shows in its place. The pages say it in the reader's language.
 */
export const ERASED_LOGIN = "removed member";

/**
 * What stands where the name of an agent stood that a member acted through, once that member
 * was erased (ADR-0352): the name of a token or of a run is words the member typed, often their
 * own name or their machine's. That the act came through an agent stays said; which one does
 * not. The pages say it in the reader's language.
 */
export const ERASED_AGENT = "an agent";

/**
 * What let a person in (ADR-0022): the organization at the git host the deployment names,
 * whose members come and go with it; the Workspace domain the deployment names; or an
 * administrator, who listed their login on the People page.
 */
export const MEMBERSHIP_SOURCES = ["organization", "domain", "listed"] as const;

export type MembershipSource = (typeof MEMBERSHIP_SOURCES)[number];

/** What a person is within a project: an owner configures it, a member works on it. */
export const PROJECT_ROLES = ["owner", "member"] as const;

export type ProjectRole = (typeof PROJECT_ROLES)[number];

/** Who is a member of a project: every member of the workspace, or only those listed. */
export const PROJECT_VISIBILITIES = ["workspace", "private"] as const;

export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

/**
 * Who sees whom on the People page and in the pickers (ADR-0035): everyone of the workspace,
 * or only the people one shares a project with; an administrator always sees everyone.
 */
export const PEOPLE_VISIBILITIES = ["everyone", "shared_projects"] as const;

export type PeopleVisibility = (typeof PEOPLE_VISIBILITIES)[number];

/**
 * The day the calendars begin a week on (ADR-0035): as the language of the pages has it, or
 * Monday, or Sunday, for the whole workspace.
 */
export const WEEK_STARTS = ["auto", "monday", "sunday"] as const;

export type WeekStart = (typeof WEEK_STARTS)[number];

/**
 * How a private pack's connection ended short of a token (ADR-0036): the code expired before
 * anyone approved, the person declined at the deployment, or the deployment refused the request.
 */
export const PACK_CONNECT_ENDINGS = ["expired", "declined", "refused"] as const;

export type PackConnectEnding = (typeof PACK_CONNECT_ENDINGS)[number];

/** What a run is doing: at work, waiting for a person's decision, or over in one of three ways. */
export const RUN_STATUSES = ["running", "waiting", "finished", "failed", "abandoned"] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

/** How a run is over, as the agent says: the work is done, it could not be, or it was left. */
export const RUN_ENDINGS = ["finished", "failed", "abandoned"] as const;

export type RunEnding = (typeof RUN_ENDINGS)[number];

/** What links to a document by its path: another document, a task, or a decision. */
export const LINK_SOURCES = ["document", "task", "decision"] as const;

export type LinkSource = (typeof LINK_SOURCES)[number];

/** What a run hands in: a link to the web, or a file the console keeps. */
export const ARTIFACT_KINDS = ["link", "file"] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/**
 * What the console says of the organization's skills: that it has no address for them, or what
 * the SkillCDN deployment answered for the address.
 */
export const SKILLS_STATUSES = [
  "none",
  "ready",
  "indexing",
  "failed",
  "not_found",
  "token_invalid",
  "unavailable",
] as const;

export type SkillsStatus = (typeof SKILLS_STATUSES)[number];

/**
 * What stands beside the console's rules (ADR-0023, ADR-0120), in the words the API has had
 * from the start: `reference`, the console's rules alone, since the organization adds
 * nothing; `written`, a page the organization or the project wrote, which adds to them; or
 * `none`, for a project that adds nothing to the workspace's.
 */
export const RULES_SOURCES = ["reference", "written", "none"] as const;

export type RulesSource = (typeof RULES_SOURCES)[number];

/**
 * What can happen to the board. Every change of state is one of these, written down once with
 * who did it: the live feed shows them as they happen, and the audit trail keeps them.
 */
export const EVENT_KINDS = [
  "person.joined",
  "person.role_changed",
  "person.listed",
  "person.unlisted",
  "person.deactivated",
  "person.reactivated",
  "person.erasure_asked",
  "person.erasure_called_off",
  "person.erased",
  "person.manager_changed",
  "person.email_changed",
  "person.updated",
  "agent.state_changed",
  "agent.sign_in_ending",
  "agent.move_changed",
  "team.created",
  "team.renamed",
  "team.removed",
  "team.member_added",
  "team.member_removed",
  "workspace.updated",
  "workspace.directory_changed",
  "workspace.bound_near",
  "workspace.notes_waiting",
  "workspace.notified",
  "category.created",
  "category.updated",
  "category.removed",
  "project.created",
  "project.updated",
  "project.member_added",
  "project.member_changed",
  "project.member_removed",
  "goal.created",
  "goal.updated",
  "task.created",
  "task.updated",
  "task.moved",
  "task.commented",
  "task.archived",
  "task.restored",
  "decision.raised",
  "decision.answered",
  "decision.addressed",
  "decision.updated",
  "run.started",
  "run.reported",
  "run.handed_in",
  "run.taken_over",
  "run.ended",
  "document.written",
  "document.archived",
  "document.restored",
  "document.file_attached",
  "plugin.enabled",
  "plugin.disabled",
  "plugin.configured",
  "plugin.granted",
  "plugin.revoked",
  "plugin.upgraded",
  "plugin.command",
  "plugin.notified",
  "plugin.failed",
  "plugin.recovered",
  "plugin.purged",
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

/**
 * What a notice of the console's own is of (ADR-0404), the gravest of a tone first: what runs
 * agent accounts at the console, which is not there; an agent account that does not run; its
 * product's sign-in; the sign-in given to an environment of it; a token a member made; its
 * sign-in at another console; its messenger; how who is in is read; a plugin; what the workspace
 * holds of what it may; and who came in, which is news and stands nowhere.
 */
export const NOTICE_KEYS = [
  "hosting",
  "account",
  "sign_in",
  "environment",
  "token",
  "console_sign_in",
  "wake_source",
  "directory",
  "plugin",
  "bound",
  "joined",
] as const;

export type NoticeKey = (typeof NOTICE_KEYS)[number];

/**
 * What the stream of names (`GET /api/v1/changes`, ADR-0316) says changed, for a page to read
 * again: who is signed in with what waits for them, one of the workspace's lists or the person's
 * tokens. What there are many of is named with its key, `project:web`: a project's board, an
 * agent account's page, a plugin's own events.
 */
export const CHANGE_NAMES = [
  "me",
  "tokens",
  "projects",
  "people",
  "teams",
  "categories",
  "plugins",
  "agents",
] as const;

export type ChangeName =
  (typeof CHANGE_NAMES)[number] | `project:${string}` | `agent:${string}` | `plugin:${string}`;

/**
 * The states of a plugin (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"): in the directory
 * and loading; failed to read or load; enabled by an administrator; a new version waiting for
 * consent to what it asks; disabled; the install kept while the package left the directory.
 */
export const PLUGIN_STATES = [
  "installed",
  "failed",
  "enabled",
  "needs_consent",
  "disabled",
  "orphaned",
] as const;

export type PluginState = (typeof PLUGIN_STATES)[number];

/** How a plugin's command ended, as its event records it. */
export const PLUGIN_COMMAND_OUTCOMES = ["ok", "refused", "waiting", "failed"] as const;

export type PluginCommandOutcome = (typeof PLUGIN_COMMAND_OUTCOMES)[number];
