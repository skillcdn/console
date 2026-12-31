import {
  type RestAgentEnvironmentInput,
  type RestAgentEnvironmentMade,
  type RestAgentEnvironments,
  restAgentEnvironmentMadeSchema,
  restAgentEnvironmentsSchema,
} from "./agent-environment.js";
import {
  type RestAgentMoveInput,
  type RestAgentMovePreparedInput,
  type RestAgentMoveRead,
  restAgentMoveReadSchema,
} from "./agent-move.js";
import type { PreviewEdge } from "./limits.js";
import { isPathStep } from "./plugin/bridge.js";
import {
  type RestProductSignInCodeInput,
  type RestProductSignInFileInput,
  type RestProductSignInLinkInput,
  type RestProductSignIns,
  restProductSignInsSchema,
} from "./product-sign-in.js";
import {
  AUTH_ROUTES,
  agentPath,
  CLAIM_PATH,
  categoryPath,
  connectPath,
  decisionFilePath,
  decisionPath,
  PERSON_HEADER,
  personTokensPath,
  personWorkPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restPath,
  rulesPath,
  SECRET_HEADER,
} from "./routes.js";
import {
  type RestAgent,
  type RestAgentHosting,
  type RestAgentInput,
  type RestAgentInvitationMade,
  type RestAgentInvitationState,
  type RestAgentPatch,
  type RestAgentProposals,
  type RestAgentReportInput,
  type RestAgentReportKept,
  type RestAgentSecret,
  type RestAgentSecretAccesses,
  type RestAgentSecretApproval,
  type RestAgentSecretApprovalInput,
  type RestAgentSecretApprovals,
  type RestAgentSecretHostInput,
  type RestAgentSecretInput,
  type RestAgentSecretOffer,
  type RestAgentSecretOfferInput,
  type RestAgentSecretOffers,
  type RestAgentSecretOfferTakeInput,
  type RestAgentSecrets,
  type RestAgentSecretValue,
  type RestAgentSession,
  type RestAgentSessionEndInput,
  type RestAgentSessionInput,
  type RestAgentSessions,
  type RestAgentSettings,
  type RestAgentSettingsInput,
  type RestAgentSettingsMovedInput,
  type RestAgentSetup,
  type RestAgentSignIns,
  type RestAgents,
  type RestAgentTurns,
  type RestAgentWords,
  type RestAgentWordsInput,
  type RestAnswerInput,
  type RestArchivedTasks,
  type RestArtifactInput,
  type RestCategories,
  type RestCategory,
  type RestCategoryInput,
  type RestCategoryPatch,
  type RestClaim,
  type RestComment,
  type RestComments,
  type RestConnectInput,
  type RestConnection,
  type RestConnectRequest,
  type RestDecision,
  type RestDecisionDeciders,
  type RestDecisionInput,
  type RestDecisionPatch,
  type RestDecisions,
  type RestDocument,
  type RestDocumentInput,
  type RestDocuments,
  type RestDrawnPicture,
  type RestErased,
  type RestEraseInput,
  type RestEvents,
  type RestGoal,
  type RestGoalInput,
  type RestGoalPatch,
  type RestGoals,
  type RestHosting,
  type RestListens,
  type RestListensInput,
  type RestListing,
  type RestListingInput,
  type RestManager,
  type RestMe,
  type RestMember,
  type RestMemberDirectories,
  type RestMemberInput,
  type RestMemberPatch,
  type RestMembers,
  type RestMePatch,
  type RestMyDecisions,
  type RestNoticeCloseInput,
  type RestNotices,
  type RestNotificationSettings,
  type RestNotificationSettingsInput,
  type RestNotifications,
  type RestNotificationsRead,
  type RestNotificationsReadInput,
  type RestOutsiderErased,
  type RestOutsiderEraseInput,
  type RestOwnResetInput,
  type RestOwnWakeInput,
  type RestOwnWakeRaised,
  type RestOwnWakes,
  type RestPackConnect,
  type RestPackConnectStarted,
  type RestPackNote,
  type RestPackNoteCloseInput,
  type RestPackNoteInput,
  type RestPackNoteLeft,
  type RestPackNotes,
  type RestPackTokenInput,
  type RestPeople,
  type RestPerson,
  type RestPersonFound,
  type RestPersonPatch,
  type RestPersonWork,
  type RestPersonWorkBrief,
  type RestPluginCommandInput,
  type RestPluginDetail,
  type RestPluginEnableInput,
  type RestPluginEnd,
  type RestPluginEvents,
  type RestPluginFileHandle,
  type RestPluginGrant,
  type RestPluginGrantInput,
  type RestPluginGrants,
  type RestPluginInvocation,
  type RestPluginInvokeInput,
  type RestPluginNotice,
  type RestPluginNoticeCloseInput,
  type RestPluginRecordPage,
  type RestPluginRecordRead,
  type RestPluginRecordVersions,
  type RestPluginSettingsPatch,
  type RestPlugins,
  type RestProject,
  type RestProjectGlance,
  type RestProjectInput,
  type RestProjectPatch,
  type RestProjectRules,
  type RestProjects,
  type RestReachedDecision,
  type RestReportInput,
  type RestRules,
  type RestRulesInput,
  type RestRun,
  type RestRunBriefs,
  type RestRunEndInput,
  type RestRunInput,
  type RestRunnerHeartbeat,
  type RestRunnerHeartbeatInput,
  type RestRunnerLeave,
  type RestRunnerLeft,
  type RestRunnerLeftInput,
  type RestRunnerWake,
  type RestRuns,
  type RestSessions,
  type RestSignal,
  type RestSignalInput,
  type RestSignals,
  type RestSkillBrowse,
  type RestSkillCode,
  type RestSkillFile,
  type RestSkillFind,
  type RestSkillLoad,
  type RestSkillRows,
  type RestSkills,
  type RestTask,
  type RestTaskBriefs,
  type RestTaskFollow,
  type RestTaskInput,
  type RestTaskPatch,
  type RestTasks,
  type RestTeam,
  type RestTeamInput,
  type RestTeamPatch,
  type RestTeams,
  type RestTokenCreated,
  type RestTokenInput,
  type RestTokens,
  type RestTranscriptBatch,
  type RestTranscriptBatchInput,
  type RestTranscriptEvent,
  type RestTranscriptEvents,
  type RestTranscriptFile,
  type RestTranscriptSealInput,
  type RestTranscriptText,
  type RestVerdict,
  type RestVerdictInput,
  type RestVersion,
  type RestVersions,
  type RestWork,
  type RestWorkBrief,
  type RestWorkspace,
  type RestWorkspacePackConnect,
  type RestWorkspacePatch,
  type RestWorkspaceUsage,
  type RestWriters,
  type RestWritersInput,
  restAgentHostingSchema,
  restAgentInvitationMadeSchema,
  restAgentInvitationStateSchema,
  restAgentProposalsSchema,
  restAgentReportKeptSchema,
  restAgentSchema,
  restAgentSecretAccessesSchema,
  restAgentSecretApprovalSchema,
  restAgentSecretApprovalsSchema,
  restAgentSecretOfferSchema,
  restAgentSecretOffersSchema,
  restAgentSecretSchema,
  restAgentSecretsSchema,
  restAgentSecretValueSchema,
  restAgentSessionSchema,
  restAgentSessionsSchema,
  restAgentSettingsSchema,
  restAgentSetupSchema,
  restAgentSignInsSchema,
  restAgentsSchema,
  restAgentTurnsSchema,
  restAgentWordsSchema,
  restArchivedTasksSchema,
  restCategoriesSchema,
  restCategorySchema,
  restClaimSchema,
  restCommentSchema,
  restCommentsSchema,
  restConnectionSchema,
  restConnectRequestSchema,
  restDecisionSchema,
  restDecisionsSchema,
  restDocumentSchema,
  restDocumentsSchema,
  restDrawnPictureSchema,
  restErasedSchema,
  restErrorSchema,
  restEventsSchema,
  restGoalSchema,
  restGoalsSchema,
  restHostingSchema,
  restListensSchema,
  restListingSchema,
  restManagerSchema,
  restMemberDirectoriesSchema,
  restMemberSchema,
  restMembersSchema,
  restMeSchema,
  restMyDecisionsSchema,
  restNoticesSchema,
  restNotificationSettingsSchema,
  restNotificationsReadSchema,
  restNotificationsSchema,
  restOutsiderErasedSchema,
  restOwnWakeRaisedSchema,
  restOwnWakesSchema,
  restPackConnectSchema,
  restPackConnectStartedSchema,
  restPackNoteLeftSchema,
  restPackNoteSchema,
  restPackNotesSchema,
  restPeopleSchema,
  restPersonSchema,
  restPersonWorkBriefSchema,
  restPersonWorkSchema,
  restPluginDetailSchema,
  restPluginEventsSchema,
  restPluginFileHandleSchema,
  restPluginGrantSchema,
  restPluginGrantsSchema,
  restPluginInvocationSchema,
  restPluginRecordPageSchema,
  restPluginRecordReadSchema,
  restPluginRecordVersionsSchema,
  restPluginsSchema,
  restProjectGlanceSchema,
  restProjectRulesSchema,
  restProjectSchema,
  restProjectsSchema,
  restReachedDecisionSchema,
  restRulesSchema,
  restRunBriefsSchema,
  restRunnerHeartbeatSchema,
  restRunnerLeaveSchema,
  restRunnerLeftSchema,
  restRunSchema,
  restRunsSchema,
  restSessionsSchema,
  restSignalSchema,
  restSignalsSchema,
  restSkillBrowseSchema,
  restSkillCodeSchema,
  restSkillFileSchema,
  restSkillFindSchema,
  restSkillLoadSchema,
  restSkillRowsSchema,
  restSkillsSchema,
  restTaskBriefsSchema,
  restTaskFollowSchema,
  restTaskSchema,
  restTasksSchema,
  restTeamSchema,
  restTeamsSchema,
  restTokenCreatedSchema,
  restTokensSchema,
  restTranscriptBatchSchema,
  restTranscriptEventSchema,
  restTranscriptEventsSchema,
  restTranscriptFileSchema,
  restTranscriptTextSchema,
  restVerdictSchema,
  restVersionSchema,
  restVersionsSchema,
  restWorkBriefSchema,
  restWorkSchema,
  restWorkspacePackConnectSchema,
  restWorkspaceSchema,
  restWorkspaceUsageSchema,
  restWritersSchema,
} from "./schemas.js";
import { readSse } from "./sse.js";
import type { TextProblem } from "./text.js";
import type { GoalState, TaskState } from "./vocabulary.js";

// The client of the console's REST API: what the default console and a custom one talk to the
// server with, and what the command line, a script or a console of a person's own talks to it
// with, holding a token of theirs. It takes a `fetch` and a base URL and reads nothing else;
// every answer is parsed with the schemas the server is tested against. The board is a
// project's (ADR-0008): `client.project(key)` is the client of one project.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** A file to hand in: its bytes, what to call it, and what it is. */
export interface FileUpload {
  /** The file's name, without a path. */
  readonly name: string;
  readonly bytes: Uint8Array | Blob;
  /** The media type; `application/octet-stream` when left out. */
  readonly contentType?: string | undefined;
  readonly label?: string | undefined;
}

/** A comment to write on a task: the word, and the files put in it, which go in the one request. */
export interface CommentInput {
  /** Markdown; may be blank when a file comes with it. */
  readonly body: string;
  readonly files?: readonly FileUpload[] | undefined;
}

/** The bytes of a file of the project, as the console hands them back, with what it calls them. */
export interface FileRead {
  /** The file's name, as the console says it; the id when it says none. */
  readonly name: string;
  /** The media type the console answered with, without its parameters. */
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

/**
 * A picture's preview, read in place of its file (ADR-0287): the preview, under its own name and
 * kind, or the file itself where none is drawn, with why.
 */
export interface FilePreviewRead extends FileRead {
  /** The size it was drawn at, or `none` for the file itself. */
  readonly preview: PreviewEdge | "none";
  /** Where it is the file itself: `unsupported`, `too_large`, `busy` or `failed`. */
  readonly reason?: string | undefined;
}

/** Where a picture's preview is read: the address of its file, asking for the preview at a size (ADR-0287). */
export function previewUrl(fileUrl: string, edge: PreviewEdge): string {
  return `${fileUrl}${fileUrl.includes("?") ? "&" : "?"}preview=${edge}`;
}

export interface ClientOptions {
  /** The origin of the console, without a path. Empty: the origin of the page. */
  readonly baseUrl?: string;
  /** The platform's `fetch` when left out. Tests hand in one that never leaves the process. */
  readonly fetch?: FetchLike;
  /**
   * A token a person made, for an agent, a script or a console of their own: sent as
   * `Authorization: Bearer`, and the browser's cookies left out. Left out, the session cookie of
   * the page's own origin is what the console answers to.
   */
  readonly token?: string;
  /**
   * What the client calls itself, sent as `user-agent` where the platform lets a client say
   * (Node; a browser keeps its own): the command sends its product token, by which the console
   * holds it to the versions it takes (ADR-0025).
   */
  readonly userAgent?: string;
  /** The secrets whoever writes with this client lets through in what is written, by name (ADR-0398): the command's `--secret`. */
  readonly secrets?: readonly string[];
}

/** A request of a client that changed something: any other than a read, and than a claim that still waits. */
export interface ClientWrite {
  /** The path it was sent to, without the console's address and without a query: `/api/v1/…`. */
  readonly path: string;
}

export class ApiError extends Error {
  /** HTTP status, or 0 when there was no response at all. */
  readonly status: number;
  /** The stable code from the error body, `network` or `invalid_response`. */
  readonly code: string;
  /** Where a text was refused for a character that does not show (ADR-0358): which, and where it stands. */
  readonly character: TextProblem | undefined;
  /**
   * In how many seconds the console says to ask again, where it refused the request as one too
   * many (`429`, its `retry-after`); nothing where it named no time.
   */
  readonly retryAfter: number | undefined;
  /** Why the plugin the call was made into was ended, and the call with it. */
  readonly ended: RestPluginEnd | undefined;
  /** The decision as it asks now, where it refused an answer to what it asked before. */
  readonly decision: RestDecision | undefined;
  /** Who is named an administrator and never signed in, where the last one who did stays. */
  readonly waiting: readonly string[];

  constructor(
    status: number,
    code: string,
    message: string,
    character?: TextProblem | undefined,
    retryAfter?: number | undefined,
    ended?: RestPluginEnd | undefined,
    decision?: RestDecision | undefined,
    waiting: readonly string[] = [],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.character = character;
    this.retryAfter = retryAfter;
    this.ended = ended;
    this.decision = decision;
    this.waiting = waiting;
  }
}

/** The longest wait a `retry-after` is read as, in seconds: what the console names at most. */
const RETRY_AFTER_SECONDS_AT_MOST = 3600;

/** The seconds a `retry-after` header names: digits and nothing else, and an hour at most. */
export function retryAfterOf(headers: Pick<Headers, "get"> | null | undefined): number | undefined {
  const said = headers?.get("retry-after") ?? "";
  return /^[0-9]{1,9}$/.test(said)
    ? Math.min(Number(said), RETRY_AFTER_SECONDS_AT_MOST)
    : undefined;
}

interface Schema<T> {
  readonly safeParse: (data: unknown) => { success: true; data: T } | { success: false };
}

/** What the events of a project are filtered by: those about one task, one run, one decision or one document. */
export interface EventFilter {
  readonly task?: string | undefined;
  readonly run?: string | undefined;
  readonly decision?: string | undefined;
  readonly document?: string | undefined;
  /** True for the newest events, oldest first, and whether there are earlier ones; `after` is not looked at then. */
  readonly latest?: boolean | undefined;
  /** With `latest`, the newest of those before this event's number: the page before one read. */
  readonly before?: number | undefined;
  /** How many a page holds at most; the console's most when left out. */
  readonly limit?: number | undefined;
  /** True for the tasks the events are about as well, as they are now: what whoever keeps a project's tasks reads in place of all of them (ADR-0317). */
  readonly tasks?: boolean | undefined;
}

/** One page of a listing: how many items, from which one on; the server's bounds apply. */
export interface Page {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

/** For a reader that keeps a list of a project (ADR-0317). */
export interface Through {
  /** True to be told the number of the project's last event that what is listed is no older than. */
  readonly through?: boolean | undefined;
}

/** What the roadmap is narrowed by: the goals in one state, the open ones, those sorted into one category (ADR-0026), or those whose title has some words; and which page of it. */
export interface GoalFilter extends Page, Through {
  readonly state?: GoalState | undefined;
  /** True for the goals planned or active; false for the reached and the dropped. */
  readonly open?: boolean | undefined;
  /** The key of a category of the workspace. */
  readonly category?: string | undefined;
  /** Words of the title, each found in it whatever the case. */
  readonly q?: string | undefined;
}

/** What the board is narrowed to: one state, the open ones, a category, a goal, a worker, what is due by a day, or words of the title; and which page of it. */
export interface TaskFilter extends Page, Through {
  readonly state?: TaskState | undefined;
  /** True for the tasks not done or dropped; false for the rest. */
  readonly open?: boolean | undefined;
  /** The key of a category. */
  readonly category?: string | undefined;
  /** The id of a goal. */
  readonly goal?: string | undefined;
  /** The id of a person among the workers of the tasks. */
  readonly worker?: string | undefined;
  /** True for the tasks with no worker. */
  readonly unassigned?: boolean | undefined;
  /** Words of the title, each found in it whatever the case; `#12` or `12` finds the task of that number too. */
  readonly q?: string | undefined;
  /** A day (`2026-10-20`): the tasks due on it or before it. */
  readonly dueBy?: string | undefined;
  /** True for the tasks put away alone (ADR-0029); false, or left out, for the current ones. */
  readonly archived?: boolean | undefined;
  /** The tasks numbered before this one: the page after one that ended with it, however the board changed between the two (ADR-0317). */
  readonly before?: number | undefined;
}

/** What the runs of a project are narrowed to: those on one task, open or over, the asker's own, or one person's; and which page of them. */
export interface RunFilter extends Page {
  /** The id of a task. */
  readonly task?: string | undefined;
  /** True for the runs not over; false for those over. */
  readonly open?: boolean | undefined;
  /** True for the asker's own: with a token, those begun with that token alone. Not with `person`. */
  readonly mine?: boolean | undefined;
  /** The id of the member the runs are for, whichever of their agents began them. */
  readonly person?: string | undefined;
}

/** What a folder's listing, or a search, of the documents is narrowed to. */
export interface DocumentFilter {
  /** The folder to list, `""` or left out for the root. */
  readonly folder?: string | undefined;
  /** Words to find pages by; given, the folder is not looked at. */
  readonly q?: string | undefined;
  /** Whether archived pages are listed too. */
  readonly archived?: boolean | undefined;
}

/**
 * The reads of a pack: the listing, one skill, a file, a folder, what words find, and the tables
 * and the code blocks as data. A project's client has them for the project's pack, a plugin's
 * for its own, and the console's client for the organization's (`organizationPack()`).
 */
export type PackClient = Pick<
  ProjectClient,
  "skills" | "skill" | "skillFile" | "skillBrowse" | "skillFind" | "skillRows" | "skillCode"
>;

/** The board of one project, as the asker may see and change it. */
export interface ProjectClient {
  /** The key the project is reached by. */
  readonly key: string;
  /** The project, with what the asker is in it. */
  get(signal?: AbortSignal): Promise<RestProject>;
  /**
   * What the project's tile at a glance shows (ADR-0105), in one answer read at one moment
   * (ADR-0107): its tasks counted by state, the decisions waiting, and its tasks in progress,
   * its tasks in review and its goals ahead, each ordered and cut by the console with how many
   * there are in all.
   */
  glance(signal?: AbortSignal): Promise<RestProjectGlance>;
  /** Changes the project's settings; for an owner. */
  update(patch: RestProjectPatch): Promise<RestProject>;
  /**
   * Archives the project (ADR-0193), for an administrator: out of the listings, of every plate
   * and of what anyone is told, its record read as before and nothing written in it, its key
   * kept. Answered as it is where it is archived already.
   */
  archive(): Promise<RestProject>;
  /** Restores an archived project, for an administrator: in the listings and written in again. */
  restore(): Promise<RestProject>;
  /** Sets the project's own image for its mark, sent as a form; for an owner on the console's own pages. */
  setIcon(input: FileUpload): Promise<RestProject>;
  /** Takes the image away: the mark is the symbol on the colour again. */
  removeIcon(): Promise<RestProject>;
  /** Those listed in the project, by login. */
  members(signal?: AbortSignal): Promise<RestMembers>;
  /** Lists a person of the workspace in the project; for an owner. */
  addMember(input: RestMemberInput): Promise<RestMember>;
  updateMember(personId: string, patch: RestMemberPatch): Promise<RestMember>;
  removeMember(personId: string): Promise<void>;
  tasks(filter?: TaskFilter, signal?: AbortSignal): Promise<RestTasks>;
  /**
   * The same page of the board without the tasks' bodies (`?brief=true`), for what lists tasks
   * and shows no body.
   */
  taskBriefs(filter?: TaskFilter, signal?: AbortSignal): Promise<RestTaskBriefs>;
  /** One task, by its id or by its number. */
  task(ref: string, signal?: AbortSignal): Promise<RestTask>;
  /** Whether a task tells the asker anything (ADR-0157), and whether their settings alone would have it so. By its id or its number. */
  taskFollow(ref: string, signal?: AbortSignal): Promise<RestTaskFollow>;
  /** Turns a task's notifications on or off for the asker. */
  followTask(ref: string, on: boolean): Promise<RestTaskFollow>;
  createTask(input: RestTaskInput): Promise<RestTask>;
  updateTask(id: string, patch: RestTaskPatch): Promise<RestTask>;
  /**
   * Gives the verdict on a task that is up for review (ADR-0215), the task by its id or its
   * number: its words written as a comment and the task moved, to done or back to ready, in
   * one act. `task.not_in_review` where it is not up for review.
   */
  giveVerdict(ref: string, input: RestVerdictInput): Promise<RestVerdict>;
  /** Puts a task away, whatever its state (ADR-0029), or brings one back. */
  archiveTask(id: string): Promise<RestTask>;
  restoreTask(id: string): Promise<RestTask>;
  /** Puts every done or dropped task of a goal away at once; for an owner. Answers how many. */
  archiveTasksOfGoal(goalId: string): Promise<RestArchivedTasks>;
  /** The decisions, or only those that wait (`open: true`) or the answered (`open: false`), or only those about one task; a page of them, with how many over all its pages. */
  decisions(
    filter?: { readonly open?: boolean; readonly task?: string } & Page & Through,
    signal?: AbortSignal,
  ): Promise<RestDecisions>;
  decision(id: string, signal?: AbortSignal): Promise<RestDecision>;
  /**
   * One decision, after waiting up to `waitSeconds` for its answer: the server holds the request
   * while the decision waits, for as long as it allows, and answers the decision as it stands.
   */
  awaitDecision(id: string, waitSeconds: number, signal?: AbortSignal): Promise<RestDecision>;
  /** Raises a decision; with `files`, the files put on it (ADR-0055) go in the one request. */
  raiseDecision(input: RestDecisionInput, files?: readonly FileUpload[]): Promise<RestDecision>;
  answerDecision(id: string, input: RestAnswerInput): Promise<RestDecision>;
  /** Grows a decision's record: its context until it is answered, or what followed. */
  updateDecision(id: string, patch: RestDecisionPatch): Promise<RestDecision>;
  /** Addresses a decision that waits anew (ADR-0096): the people named, by id, take the place of those it was for. */
  addressDecision(id: string, deciderIds: readonly string[]): Promise<RestDecision>;
  /** The runs, newest first, narrowed by `filter`; a page of them. */
  runs(filter?: RunFilter, signal?: AbortSignal): Promise<RestRuns>;
  /**
   * The same page of the runs without their reports, counted (`?brief=true`), for what lists
   * runs and shows no report: `reportCount` says how many reports a run has.
   */
  runBriefs(filter?: RunFilter, signal?: AbortSignal): Promise<RestRunBriefs>;
  run(id: string, signal?: AbortSignal): Promise<RestRun>;
  /** Takes a task: a run begins, for the person the asker is or acts for. */
  startRun(input: RestRunInput): Promise<RestRun>;
  /** Says how the work goes, on a run of the asker's. */
  report(runId: string, input: RestReportInput): Promise<RestRun>;
  /** Hands in a link, on a run of the asker's. */
  handIn(runId: string, input: RestArtifactInput): Promise<RestRun>;
  /** Hands in a file, on a run of the asker's: the console keeps the bytes. */
  handInFile(runId: string, input: FileUpload): Promise<RestRun>;
  /** Where the bytes of a file of the project are read, by its id: handed in by a run, put in a comment or on a decision, or attached to a page. */
  fileUrl(fileId: string): string;
  /** The bytes of a file of the project, by its id, with the name and the type the console says. */
  readFile(fileId: string, signal?: AbortSignal): Promise<FileRead>;
  /** A picture's preview at a size, in place of its file: the file itself where none is drawn (ADR-0287). */
  readFilePreview(
    fileId: string,
    edge: PreviewEdge,
    signal?: AbortSignal,
  ): Promise<FilePreviewRead>;
  /** The discussion on a task: its comments, oldest first, whole. */
  comments(taskId: string, signal?: AbortSignal): Promise<RestComments>;
  /** Writes a comment on a task, with its files when given, in one request. */
  comment(taskId: string, input: CommentInput): Promise<RestComment>;
  /** Ends a run: finished or failed by the agent; abandoned by the person it is for, or an administrator. */
  endRun(runId: string, input: RestRunEndInput): Promise<RestRun>;
  /** What happened in the project after event number `after`; `0` for the beginning. Narrowed by `filter`. */
  events(after: number, filter?: EventFilter, signal?: AbortSignal): Promise<RestEvents>;
  /** The project's skills, as SkillCDN serves them at its address, or the organization's. */
  skills(signal?: AbortSignal): Promise<RestSkills>;
  /** One skill of the pack, a page of it (`load_skill`), read by the console with the pack token the project holds (ADR-0028). */
  skill(path: string, cursor?: string, signal?: AbortSignal): Promise<RestSkillLoad>;
  /** A file of the pack, a page of it, or what a folder holds (`read_repo_file`). */
  skillFile(
    path: string,
    page?: { readonly offset?: number | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestSkillFile>;
  /** What a folder of the pack holds, a page of it (`browse_repo`): the mounted folder when `path` is left out. */
  skillBrowse(
    page?: {
      readonly path?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillBrowse>;
  /** The skills and the documents of the pack that words find, a page of them in relevance order (`search_repo`), within `path` when given. */
  skillFind(
    query: string,
    options?: {
      readonly path?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillFind>;
  /**
   * The tables of a document of the pack, or of every document under a folder, as data: a page
   * of them by whole files, under a heading that holds the words of `heading` when given; the
   * mounted folder when `path` is left out (ADR-0100).
   */
  skillRows(
    page?: {
      readonly path?: string | undefined;
      readonly heading?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillRows>;
  /** The fenced code blocks of a document of the pack, or of every document under a folder, as data: a page of them, as `skillRows` answers the tables. */
  skillCode(
    page?: {
      readonly path?: string | undefined;
      readonly heading?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillCode>;
  /** Sets the pack token the project reads a private pack with; for an owner. The token travels once and is answered never. */
  setPackToken(input: RestPackTokenInput): Promise<RestProject>;
  /** Takes the pack token away; for an owner. */
  removePackToken(): Promise<RestProject>;
  /** Asks the deployment to connect the project's pack with a code a person approves (ADR-0036); for an owner. */
  connectPackToken(): Promise<RestPackConnectStarted>;
  /** How that connection stands, read and changed nothing: pending, ended, or none; for an owner. */
  packTokenConnection(signal?: AbortSignal): Promise<RestPackConnect>;
  /**
   * Asks the console to claim the token at the deployment (ADR-0046): pending while the person
   * has not approved, connected once, the token kept and the project as it stands, or ended;
   * for an owner.
   */
  claimPackTokenConnection(signal?: AbortSignal): Promise<RestPackConnect>;
  /** Gives the connection up; for an owner. */
  cancelPackTokenConnection(): Promise<void>;
  /** The rules that hold in the project (ADR-0023): the workspace's, and what the project adds. */
  rules(signal?: AbortSignal): Promise<RestProjectRules>;
  /** A folder's pages and folders, or the pages a search finds. */
  documents(filter?: DocumentFilter, signal?: AbortSignal): Promise<RestDocuments>;
  /** One document, by its path: its latest version, its links both ways, its files. */
  document(path: string, signal?: AbortSignal): Promise<RestDocument>;
  /** Writes a document at its path, as a new version, or the first one. */
  writeDocument(path: string, input: RestDocumentInput): Promise<RestDocument>;
  /** Puts a document away: kept out of the folders and the search, readable, not written to. */
  archiveDocument(path: string): Promise<RestDocument>;
  /** Brings an archived document back. */
  restoreDocument(path: string): Promise<RestDocument>;
  /** The versions of a document, newest first, each with who wrote it and when. */
  documentVersions(path: string, signal?: AbortSignal): Promise<RestVersions>;
  /** One version of a document, with its body as it was. */
  documentVersion(path: string, number: number, signal?: AbortSignal): Promise<RestVersion>;
  /** Attaches a file to a document: the console keeps the bytes. */
  attachFile(path: string, input: FileUpload): Promise<RestDocument>;
  /** Where the bytes of a file attached to a document are read, by the file's id. */
  documentFileUrl(path: string, fileId: string): string;
  /** The roadmap (ADR-0019), or what the filter keeps of it, a page at a time: the active goals first, each with its tasks counted by state. */
  goals(filter?: GoalFilter, signal?: AbortSignal): Promise<RestGoals>;
  goal(id: string, signal?: AbortSignal): Promise<RestGoal>;
  /** Sets a goal; for an owner, with a session or a token. */
  createGoal(input: RestGoalInput): Promise<RestGoal>;
  updateGoal(id: string, patch: RestGoalPatch): Promise<RestGoal>;
}

/**
 * What a read of a plugin's collection is narrowed by (docs/specs/plugins/records-and-sql.md,
 * "Records").
 */
export interface RecordFilter {
  /** Conditions on indexed fields, as `ctx.records().list` takes them. */
  readonly where?: Readonly<Record<string, unknown>> | undefined;
  /** A field, with `-` before it for descending. */
  readonly order?: string | undefined;
  readonly limit?: number | undefined;
  /** The cursor the last page answered with. */
  readonly after?: string | undefined;
  /** Words to search the collection's search fields for. */
  readonly q?: string | undefined;
  /** The key of a project, for the records linked to it. */
  readonly project?: string | undefined;
  readonly archived?: boolean | undefined;
}

/**
 * The client of one plugin (docs/specs/plugins/rest-and-command.md, "REST"): its commands and
 * queries run as the person the client acts as, its records read within their roles, its skills,
 * its events; and, for an administrator, enabling, configuring and granting. Every answer is in the
 * console's generic shapes; what a command or a query itself answers is the plugin's own.
 */
export interface PluginClient {
  readonly key: string;
  /** The plugin whole: its commands and queries with their arguments, its skills, its settings. */
  get(signal?: AbortSignal): Promise<RestPluginDetail>;
  /** Runs a command or a query by the words as typed, which the console parses against the definition. */
  invoke(input: RestPluginInvokeInput): Promise<RestPluginInvocation>;
  /** Runs a command with its arguments as JSON, by name, for a page. */
  command(name: string, input: RestPluginCommandInput): Promise<RestPluginInvocation>;
  /** Runs a query with its arguments as JSON; the answer is the query's own JSON. */
  query(
    name: string,
    args: Readonly<Record<string, unknown>>,
    options?: { readonly project?: string | undefined },
    signal?: AbortSignal,
  ): Promise<unknown>;
  /** Where a query's answer is read as bytes, for one that answers a file. */
  queryUrl(
    name: string,
    args: Readonly<Record<string, unknown>>,
    options?: { readonly project?: string | undefined },
  ): string;
  /** Uploads a file for a command, with the `files` capability: the handle a `file` argument takes, good for an hour. */
  upload(input: FileUpload): Promise<RestPluginFileHandle>;
  /** A page of a collection's records, as the person may read them. */
  records(
    collection: string,
    filter?: RecordFilter,
    signal?: AbortSignal,
  ): Promise<RestPluginRecordPage>;
  /** One record, or one version of it. */
  record(
    collection: string,
    id: string,
    version?: number,
    signal?: AbortSignal,
  ): Promise<RestPluginRecordRead>;
  recordVersions(
    collection: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<RestPluginRecordVersions>;
  /** Where a record's file is read, by its id. */
  fileUrl(fileId: string): string;
  /** The bytes of a record's file, with the name and the type the console says. */
  readFile(fileId: string, signal?: AbortSignal): Promise<FileRead>;
  /**
   * A member's picture, for a frame, which names the member and never an address (ADR-0063): the
   * bytes of a person's, or the parts an agent account's is drawn from.
   */
  personPicture(personId: string, signal?: AbortSignal): Promise<FileRead | RestDrawnPicture>;
  /** Where the frame of a page or a widget is (ADR-0054), on a project when its key is given. */
  frameUrl(options: {
    readonly page?: string | undefined;
    readonly widget?: string | undefined;
    readonly project?: string | undefined;
  }): string;
  /** The events the plugin emitted after number `after`, oldest first: what a frame hears. */
  pluginEvents(
    page: { readonly after: number; readonly limit: number },
    signal?: AbortSignal,
  ): Promise<RestPluginEvents>;
  /**
   * Closes a notice of the plugin (ADR-0337) for the asker, as they were shown it: it is not shown
   * to them again for that occasion, and one that stands for another by now, or for another item,
   * stays.
   */
  closeNotice(notice: Pick<RestPluginNotice, "key" | "item" | "occasion">): Promise<void>;
  /** Removes everything the console keeps of a disabled plugin, the key named again; for an administrator. */
  purge(confirm: string): Promise<void>;
  /** The plugin's skills, a pack of its own read from its package, as a project's reads. */
  skills(signal?: AbortSignal): Promise<RestSkills>;
  skill(path: string, cursor?: string, signal?: AbortSignal): Promise<RestSkillLoad>;
  skillFile(
    path: string,
    page?: { readonly offset?: number | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestSkillFile>;
  skillBrowse(
    page?: {
      readonly path?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillBrowse>;
  skillFind(
    query: string,
    options?: {
      readonly path?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillFind>;
  /** The tables and the code blocks of the plugin's documents as data, as a project's pack answers them. */
  skillRows(
    page?: {
      readonly path?: string | undefined;
      readonly heading?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillRows>;
  skillCode(
    page?: {
      readonly path?: string | undefined;
      readonly heading?: string | undefined;
      readonly cursor?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestSkillCode>;
  /**
   * The plugin's events the asker may read, newest first, a page at a time: every one for an
   * administrator; for anyone else those of the projects they may see, their own doing, and the
   * console's word of the plugin, the rest left out with no word that it is there. Of one kind
   * where one is named (ADR-0128).
   */
  events(
    page?: Page & { readonly kind?: string | undefined },
    signal?: AbortSignal,
  ): Promise<RestEvents>;
  /** Enables the plugin, with consent to every capability it asks; for an administrator. */
  enable(input: RestPluginEnableInput): Promise<RestPluginDetail>;
  disable(): Promise<RestPluginDetail>;
  /** Changes the settings' values, without secrets; `null` clears one. */
  updateSettings(patch: RestPluginSettingsPatch): Promise<RestPluginDetail>;
  /**
   * Says what an enabled plugin holds: as a list all of it, those it requires named again and the
   * optional ones to turn on; by name the optional ones that change alone, `true` for on, which
   * takes back nothing another administrator turned meanwhile.
   */
  updateConsent(
    consent: readonly string[] | Readonly<Record<string, boolean>>,
  ): Promise<RestPluginDetail>;
  /**
   * Seals a secret for the plugin; it is answered by nothing from then on. A keyed secret
   * (ADR-0111) is set and removed under a key, one value at a time.
   */
  setSecret(name: string, value: string, key?: string): Promise<void>;
  removeSecret(name: string, key?: string): Promise<void>;
  grants(signal?: AbortSignal): Promise<RestPluginGrants>;
  grant(input: RestPluginGrantInput): Promise<RestPluginGrant>;
  revoke(grantId: string): Promise<RestPluginGrant>;
}

export interface ConsoleClient {
  /**
   * Hears of every request of this client that changed something, once the console answered it
   * or could not be reached, until what is answered is called. The pages read again after each
   * what it may have changed (ADR-0304), whichever page or action sent it. Without it, a client
   * of another making, what its writes changed is read again with the beat alone. A claim a page
   * repeats while a person approves elsewhere (`claimPackTokenConnection`, the workspace's, and
   * `claimConnection`) is heard of once it waits no more, and not while it answers that it
   * still waits, is refused or is not answered. What a listener throws is dropped.
   */
  readonly onWrite?: ((hear: (write: ClientWrite) => void) => () => void) | undefined;
  /**
   * Says whom what is asked from here on is shown to, by their id, or nobody yet (ADR-0334). A
   * browser holds one session for all of its windows, so another may sign somebody else in: what
   * this client asks for the person before is then refused (`auth.another_person`) and never
   * done or answered as the other. What was asked in time and is answered once the pages are
   * shown to somebody else, or to nobody, is refused here in the same way, though it may have
   * been done. Who is signed in (`me`) is asked as whoever it is. A client
   * that speaks with a token is that token's, and says nothing.
   */
  readonly shownTo?: ((personId: string | undefined) => void) | undefined;
  /**
   * Hears of every request that was refused because whoever it was for is signed in no more, by
   * nobody or by another person than it was asked for, until what is answered is called. Not of
   * who is signed in (`me`), whose refusal is the answer to that.
   */
  readonly onSignedOut?: ((hear: () => void) => () => void) | undefined;
  me(signal?: AbortSignal): Promise<RestMe>;
  /** Gives up the token this client acts with, so that it is good for nothing from now on: what `console logout` does. For a token; a session has none. */
  giveUpToken(): Promise<void>;
  /** Keeps the person's choice of language, or none; for a person signed in. */
  updateMe(patch: RestMePatch): Promise<RestMe>;
  /** Changes the workspace's settings (ADR-0035); for an administrator, with a session or a token. */
  updateWorkspace(patch: RestWorkspacePatch): Promise<RestWorkspace>;
  /**
   * The workspace's SkillCDN token (ADR-0036), which reads the organization's pack for every
   * project that names no address and holds no token of its own; an administrator's. Set from
   * a token made by hand, taken away, or connected with a code a person approves at SkillCDN,
   * asked after until the token is kept or the request ended.
   */
  setWorkspacePackToken(input: RestPackTokenInput): Promise<RestWorkspace>;
  removeWorkspacePackToken(): Promise<RestWorkspace>;
  connectWorkspacePackToken(): Promise<RestPackConnectStarted>;
  workspacePackTokenConnection(signal?: AbortSignal): Promise<RestWorkspacePackConnect>;
  claimWorkspacePackTokenConnection(signal?: AbortSignal): Promise<RestWorkspacePackConnect>;
  cancelWorkspacePackTokenConnection(): Promise<void>;
  /**
   * How who is in is read (ADR-0242, ADR-0243), an administrator's: the organization at the git
   * host and the Workspace's directory at Google, each as it was last read; read again now, or
   * the Workspace's let go of, with a session from the console's own pages. Connecting it is a
   * navigation to `AUTH_ROUTES.directory`, through Google's own page.
   */
  workspaceUsage(signal?: AbortSignal): Promise<RestWorkspaceUsage>;
  memberDirectories(signal?: AbortSignal): Promise<RestMemberDirectories>;
  readMemberDirectories(): Promise<RestMemberDirectories>;
  disconnectWorkspaceDirectory(): Promise<RestMemberDirectories>;
  /**
   * The organization's pack, read where no project is named (ADR-0113): the workspace's skills
   * address, with the workspace's SkillCDN token where the pack is private; for every member
   * of the workspace, as the workspace's rules are.
   */
  organizationPack(): PackClient;
  /** The people the asker may see: everyone, or those they share a project with (ADR-0035). */
  people(signal?: AbortSignal): Promise<RestPeople>;
  /**
   * One person of the workspace by their exact login, compared without regard to case, or
   * nobody: what an owner lists someone by when the People page does not show them.
   */
  findPerson(login: string, signal?: AbortSignal): Promise<RestPersonFound | undefined>;
  /** Changes what a person is, or whether they are in; for an administrator. */
  updatePerson(id: string, patch: RestPersonPatch): Promise<RestPerson>;
  /**
   * Erases a member who is out already (ADR-0352), for an administrator: what says who they
   * were goes, an agent account's conversation records with it, and what they wrote stays. It
   * begins in seven days and is called off until then (ADR-0406); with `now` it begins at once,
   * and cannot be undone.
   */
  erasePerson(id: string, input?: RestEraseInput): Promise<RestErased>;
  /** Calls off an erasure that waits (ADR-0406), for an administrator: the member stays out, with all that is kept. */
  callOffErasure(id: string): Promise<RestPerson>;
  /**
   * Removes what the console keeps of someone outside the workspace who wrote to its agent
   * accounts at a messenger (ADR-0354), by the account that messenger gives them, for an
   * administrator: the accounts' words of the writer, what the wakes that name them carried,
   * and the events of a transcript that name them, sealed. It cannot be undone. A call does a
   * part (ADR-0357): while it answers `more`, ask again with the `cursor` it answered.
   */
  eraseOutsider(input: RestOutsiderEraseInput): Promise<RestOutsiderErased>;
  /** Whom whoever asks reports to, and the administrators, who stand in where there is nobody (ADR-0084). */
  manager(signal?: AbortSignal): Promise<RestManager>;
  /**
   * An agent account's secret store (ADR-0087), for the account itself on a session of its own:
   * the names; one with its value; one set; one removed. Every reading of a value is noted.
   */
  secrets(signal?: AbortSignal): Promise<RestAgentSecrets>;
  secret(name: string, signal?: AbortSignal): Promise<RestAgentSecretValue>;
  setSecret(name: string, input: RestAgentSecretInput): Promise<RestAgentSecret>;
  removeSecret(name: string): Promise<void>;
  /** Says the host a secret of the account's own belongs to (ADR-0208), or none with `null`. */
  bindSecret(name: string, input: RestAgentSecretHostInput): Promise<RestAgentSecret>;
  /** An agent account's secrets for a supervisor: the names, one seeded write-only, one removed; never a value. */
  agentSecrets(handle: string, signal?: AbortSignal): Promise<RestAgentSecrets>;
  seedAgentSecret(
    handle: string,
    name: string,
    input: RestAgentSecretInput,
  ): Promise<RestAgentSecret>;
  removeAgentSecret(handle: string, name: string): Promise<void>;
  /**
   * A secret offered to an agent account (ADR-0169), by any member who sees it: kept sealed
   * apart from its store until the account takes it or leaves it, and answered to nobody. The
   * answer is the offer as its listing says it, never the value.
   */
  offerAgentSecret(handle: string, input: RestAgentSecretOfferInput): Promise<RestAgentSecretOffer>;
  /** The account's record of what it was offered, the newest first, for a supervisor: never a value. */
  agentSecretOffers(handle: string, signal?: AbortSignal): Promise<RestAgentSecretOffers>;
  /**
   * What the account itself was offered and has not taken or left, on a session of its own; one
   * taken into its store, under the name offered or another; one left.
   */
  secretOffers(signal?: AbortSignal): Promise<RestAgentSecretOffers>;
  takeSecretOffer(id: string, input?: RestAgentSecretOfferTakeInput): Promise<RestAgentSecret>;
  leaveSecretOffer(id: string): Promise<void>;
  /**
   * The notes on the pack (ADR-0178). One left, by any member, for whoever keeps the pack: on a
   * skill or a page by its path, or with no path for a job no skill fit. The notes the asker
   * reads: everyone's for the keeper and an administrator, their own for anyone else. One
   * closed, with what became of it: by the keeper or an administrator, or by its author, who
   * takes it back.
   */
  leavePackNote(input: RestPackNoteInput): Promise<RestPackNoteLeft>;
  packNotes(
    query?: {
      readonly state?: "open" | "all" | undefined;
      readonly mine?: boolean | undefined;
      readonly path?: string | undefined;
      readonly limit?: number | undefined;
      readonly offset?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestPackNotes>;
  closePackNote(id: string, input: RestPackNoteCloseInput): Promise<RestPackNote>;
  /** The invitation that leads a machine to an agent account (ADR-0088), as it stands; for a supervisor. */
  agentInvitation(handle: string, signal?: AbortSignal): Promise<RestAgentInvitationState>;
  /** Makes the invitation, in place of the one there was: the code this once, and the command to run with it. */
  inviteAgent(handle: string): Promise<RestAgentInvitationMade>;
  /** Takes the invitation away. */
  revokeAgentInvitation(handle: string): Promise<void>;
  /** What an invitation's code opens, for whoever holds it, signed in or not. */
  agentSetup(code: string, signal?: AbortSignal): Promise<RestAgentSetup>;
  /**
   * The sign-ins approved for an agent account (ADR-0331), for a supervisor: a secret of the
   * account's, typed into a frame of one host within a page of another. One approved, which
   * answers the one there is where it stood already; one taken back, by its id.
   */
  agentSecretApprovals(handle: string, signal?: AbortSignal): Promise<RestAgentSecretApprovals>;
  approveAgentSecret(
    handle: string,
    input: RestAgentSecretApprovalInput,
  ): Promise<RestAgentSecretApproval>;
  revokeAgentSecret(handle: string, id: string): Promise<void>;
  /** The sign-ins approved for the account itself, on a session of its own. */
  secretApprovals(signal?: AbortSignal): Promise<RestAgentSecretApprovals>;
  /**
   * Has the console look words through for a secret before the account says them where the
   * console does not carry them (ADR-0398), on a session of its own: what they hold, by name.
   */
  lookThroughWords(input: RestAgentWordsInput, signal?: AbortSignal): Promise<RestAgentWords>;
  /** The account's record of its store, the newest first, for a supervisor. */
  agentSecretAccesses(
    handle: string,
    query?: { readonly before?: number | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestAgentSecretAccesses>;
  /**
   * The signals of an agent account (ADR-0085): one sent, by a supervisor; and the record of
   * them, the newest first, for its supervisors, or with `me` for the account itself.
   */
  sendSignal(
    handle: string,
    input: RestSignalInput,
    /** The pictures a tell or an interrupt carries: sent with it, as the parts of a form. */
    pictures?: readonly FileUpload[],
  ): Promise<RestSignal>;
  /** Where the bytes of a picture sent with a signal are read, for a supervisor of the account. */
  signalFileUrl(handle: string, number: number, fileId: string): string;
  /** The bytes of a picture sent with a signal of the account's own, for its runner to hand to the product. */
  readSignalFile(number: number, fileId: string, signal?: AbortSignal): Promise<FileRead>;
  signals(
    handle: string,
    query?: { readonly before?: number | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestSignals>;
  /** The runner's heartbeat, on the command signed in as the account itself. */
  runnerHeartbeat(input: RestRunnerHeartbeatInput): Promise<RestRunnerHeartbeat>;
  /**
   * The runner's stream of the account's signals after number `after`, in order, as they are
   * sent, until the console ends it or `signal` says to stop. What does not read as a signal is
   * left out. What the product's own session reported through the console (ADR-0383) comes on
   * the same stream, each report once: `reports` is handed its words as they were sent, which
   * are untrusted data and parsed by whoever reads them.
   */
  signalStream(
    after: number,
    signal: AbortSignal,
    reports?: (text: string) => void,
  ): AsyncIterable<RestSignal>;
  /**
   * What a session of the account's product reports of one turn (ADR-0383), by the account's
   * own command where the product works: `known` where the console had the report already.
   */
  sendAgentReport(input: RestAgentReportInput): Promise<RestAgentReportKept>;
  /** Raises a wake of the runner's own, from a wake source on its machine: it comes back in order on the stream. */
  raiseWake(input: Omit<RestRunnerWake, "kind">): Promise<RestSignal>;
  /**
   * Who accounts at a messenger are to the agent account that asks (ADR-0164): the member each
   * is, as a plugin that holds `people:accounts` said it, and whether they supervise the
   * account.
   */
  writers(input: RestWritersInput, signal?: AbortSignal): Promise<RestWriters>;
  /** An agent account raises a wake for itself (ADR-0145), by its own command: now, kept for a moment to come, or one that comes again (ADR-0397). */
  raiseOwnWake(input: RestOwnWakeInput): Promise<RestOwnWakeRaised>;
  /** The wakes an agent account keeps for later, the soonest first; for its supervisors, and as `me` for the account. */
  ownWakes(handle: string, signal?: AbortSignal): Promise<RestOwnWakes>;
  /** Takes a wake kept for later away, by what it is called: the account's own, or, by its handle, by a supervisor of it, which the account is told. What is left, and what of it still waits. */
  cancelOwnWake(key: string, handle?: string): Promise<RestOwnWakes>;
  /** Where an agent account listens at a messenger by its own word (ADR-0190); for its supervisors, and as `me` for the account and its runner. */
  listens(handle: string, signal?: AbortSignal): Promise<RestListens>;
  /**
   * An agent account's settings as the console keeps them (ADR-0385); for its supervisors, and
   * as `me` for the account and its runner.
   */
  agentSettings(handle: string, signal?: AbortSignal): Promise<RestAgentSettings>;
  /**
   * Changes settings of an agent account, each key named whole, `null` for one put back to its
   * default: by the account itself, as `me`, or by a supervisor of it, each for the keys that
   * are theirs to say. Answers them as they are then.
   */
  setAgentSettings(
    handle: string,
    input: RestAgentSettingsInput,
    signal?: AbortSignal,
  ): Promise<RestAgentSettings>;
  /**
   * The account's runner hands over what a desk's `runner.json` said of the settings, once:
   * each key fills what the console holds no word of. Answers them as they are then.
   */
  moveAgentSettings(
    input: RestAgentSettingsMovedInput,
    signal?: AbortSignal,
  ): Promise<RestAgentSettings>;
  /**
   * Whether the console runs accounts itself, and how this one stands there (ADR-0380); for its
   * supervisors, and as `me` for the account.
   */
  agentHosting(handle: string, signal?: AbortSignal): Promise<RestAgentHosting>;
  /**
   * What the console's own runner left to the one of a machine that is to begin, and whether it
   * has the account still (ADR-0392); for the account's runner.
   */
  runnerLeft(signal?: AbortSignal): Promise<RestRunnerLeft>;
  /**
   * The runner of a machine leaves what it keeps to the console's own, and lets the account go.
   * Answers whether it was taken.
   */
  leaveRunner(input: RestRunnerLeftInput, signal?: AbortSignal): Promise<RestRunnerLeave>;
  /** The last move asked for of an account, how far it is and what it waits for (ADR-0392); for its supervisors, and as `me` for the account. */
  agentMove(handle: string, signal?: AbortSignal): Promise<RestAgentMoveRead>;
  /** Asks an account to get ready and to move, which it then does by itself; for a supervisor. Asked again, it looks anew. */
  askAgentMove(handle: string, input: RestAgentMoveInput): Promise<RestAgentMoveRead>;
  /** Calls off a move that is not made yet; for a supervisor. */
  callOffAgentMove(handle: string): Promise<RestAgentMoveRead>;
  /** The account says how it stands with its move: what it brought, what stays, and what it needs a person for. */
  prepareAgentMove(input: RestAgentMovePreparedInput): Promise<RestAgentMoveRead>;
  /** Whether the console runs accounts itself, when that was last heard of, and how many of them wait for something; for an administrator. */
  hosting(signal?: AbortSignal): Promise<RestHosting>;
  /**
   * The sign-ins of its products an account at the console works with (ADR-0387), and the one
   * that is being linked: that they are there, by whose hand and until when, and never one.
   */
  productSignIns(handle: string, signal?: AbortSignal): Promise<RestProductSignIns>;
  /**
   * Begins a sign-in at the product's own page for the account; its link stands in what is read
   * of the sign-ins once the product gave it. For whoever supervises it, on the console's
   * own pages, as everything that changes one.
   */
  linkProductSignIn(handle: string, input: RestProductSignInLinkInput): Promise<RestProductSignIns>;
  /** Hands over the code the product's page gave whoever began the sign-in. */
  answerProductSignIn(
    handle: string,
    input: RestProductSignInCodeInput,
  ): Promise<RestProductSignIns>;
  /** Lets go of a sign-in that was begun. */
  stopProductSignIn(handle: string): Promise<RestProductSignIns>;
  /** Links the file a machine keeps the product's sign-in in. */
  keepProductSignIn(handle: string, input: RestProductSignInFileInput): Promise<RestProductSignIns>;
  /** Takes the account's sign-in of a product away. */
  unlinkProductSignIn(handle: string, driver: string): Promise<RestProductSignIns>;
  /** The environments an account's command is signed in at, away from every machine (ADR-0390): what each is called, until when, and when it was last used. */
  agentEnvironments(handle: string, signal?: AbortSignal): Promise<RestAgentEnvironments>;
  /**
   * Makes the account's sign-in for one environment, and answers it this once: whoever holds it
   * is the account. For whoever supervises it, on the console's own pages, as is its end.
   */
  makeAgentEnvironment(
    handle: string,
    input: RestAgentEnvironmentInput,
  ): Promise<RestAgentEnvironmentMade>;
  /** Ends the sign-in of an environment: from the next request on nothing there is the account. */
  endAgentEnvironment(handle: string, id: string): Promise<void>;
  /** An agent account says where it listens from now on, by its own command; answers the places as they are then. */
  listen(input: RestListensInput, signal?: AbortSignal): Promise<RestListens>;
  /**
   * An agent account begins a new conversation for itself (ADR-0154), by its own command: a
   * `reset` of its record, sent by the account, which its runner takes when the turn under way
   * is over, with the words that say why.
   */
  sendOwnReset(input: RestOwnResetInput): Promise<RestSignal>;
  /** The runner begins a session (ADR-0086): the one that was open is taken over. */
  beginAgentSession(input: RestAgentSessionInput): Promise<RestAgentSession>;
  /** The runner reports a batch of a session's events, in order; the same number sent again changes nothing. */
  sendTranscript(sessionId: string, input: RestTranscriptBatchInput): Promise<RestTranscriptBatch>;
  /** The runner hands in a picture of a session, and is answered the id an event names it by. */
  uploadTranscriptFile(
    sessionId: string,
    input: FileUpload,
    signal?: AbortSignal,
  ): Promise<RestTranscriptFile>;
  /** The runner ends a session, and says how. */
  endAgentSession(sessionId: string, input: RestAgentSessionEndInput): Promise<RestAgentSession>;
  /** The sessions of an agent account, the newest first; for its supervisors, and as `me` for the account itself. */
  agentSessions(
    handle: string,
    query?: { readonly before?: string | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestAgentSessions>;
  agentSession(handle: string, sessionId: string, signal?: AbortSignal): Promise<RestAgentSession>;
  /**
   * The turns of an agent account that began from a moment on, the newest first, read off its
   * transcript without its content, and its conversation as it stands (ADR-0233); for whoever
   * reads its transcript, and as `me` for the account itself.
   */
  agentTurns(
    handle: string,
    query?: {
      readonly since?: string | undefined;
      readonly before?: string | undefined;
      readonly limit?: number | undefined;
    },
    signal?: AbortSignal,
  ): Promise<RestAgentTurns>;
  /** The events of a session after a number, in order, a page at a time. */
  transcript(
    handle: string,
    sessionId: string,
    query?: { readonly after?: number | undefined; readonly limit?: number | undefined },
    signal?: AbortSignal,
  ): Promise<RestTranscriptEvents>;
  /**
   * Whether a page may open the streams of this client with an `EventSource`, which carries no
   * header: `false` where the client speaks with a token, whose pages are kept by the beat.
   */
  readonly streams?: boolean | undefined;
  /**
   * Where the names of what changed are told as it changes (ADR-0316), for an `EventSource`;
   * with how many seconds ago its reader last heard of anything, whatever changed since is
   * named first.
   */
  changesUrl(away?: number): string;
  /** Where an `EventSource` subscribes to a session's events after number `after`, as they happen. */
  transcriptStreamUrl(handle: string, sessionId: string, after: number): string;
  /** The whole text of one event, where its row keeps the beginning alone. */
  transcriptText(
    handle: string,
    sessionId: string,
    n: number,
    signal?: AbortSignal,
  ): Promise<RestTranscriptText>;
  /** Where the bytes of a picture of a session are read. */
  transcriptFileUrl(handle: string, sessionId: string, fileId: string): string;
  /** Seals an event: what it held is replaced by who sealed it, when and why; for an administrator. */
  sealTranscriptEvent(
    handle: string,
    sessionId: string,
    n: number,
    input: RestTranscriptSealInput,
  ): Promise<RestTranscriptEvent>;
  /** Where an agent account is signed in, its browsers and its command; for a supervisor, on the console's own pages. */
  agentSignIns(handle: string, signal?: AbortSignal): Promise<RestAgentSignIns>;
  /** Ends one of an agent account's sessions; for a supervisor, on the console's own pages. */
  endAgentSignIn(handle: string, sessionId: string): Promise<void>;
  /** Lets a login in (ADR-0022): whoever signs in with that account becomes a person; for an administrator. */
  createListing(input: RestListingInput): Promise<RestListing>;
  /** The agent accounts the asker may see, and the ones they supervise (ADR-0084), by handle. */
  agents(signal?: AbortSignal): Promise<RestAgents>;
  /** One agent account by its handle. */
  agent(handle: string, signal?: AbortSignal): Promise<RestAgent>;
  /** Makes an agent account: the member's row at once, its login let in; for an administrator. */
  createAgent(input: RestAgentInput): Promise<RestAgent>;
  /** Keeps an agent account's persona, its name, its title, its avatar; for a supervisor. */
  updateAgent(handle: string, patch: RestAgentPatch): Promise<RestAgent>;
  /** A few personas to choose from, a name in `lang`, a handle nobody has and an avatar each; for an administrator. */
  agentProposals(
    query?: { readonly count?: number | undefined; readonly lang?: string | undefined },
    signal?: AbortSignal,
  ): Promise<RestAgentProposals>;
  /** Takes a listing away before anyone signed in with it; for an administrator. */
  removeListing(id: string): Promise<void>;
  /** The teams of the workspace (ADR-0073), each with the members the asker may see. */
  teams(signal?: AbortSignal): Promise<RestTeams>;
  /**
   * Makes, renames and removes a team, and puts a person in one or takes them out; for an
   * administrator. A team is called by its key (ADR-0074), which never changes.
   */
  createTeam(input: RestTeamInput): Promise<RestTeam>;
  renameTeam(key: string, patch: RestTeamPatch): Promise<RestTeam>;
  removeTeam(key: string): Promise<void>;
  addTeamMember(key: string, personId: string): Promise<RestTeam>;
  removeTeamMember(key: string, personId: string): Promise<RestTeam>;
  /** The projects the asker may see that are in use, with what they are in each. */
  projects(signal?: AbortSignal): Promise<RestProjects>;
  /** The archived projects the asker may see (ADR-0193), each read by its key as before. */
  archivedProjects(signal?: AbortSignal): Promise<RestProjects>;
  /** Makes a project, whose owner the asker becomes. */
  createProject(input: RestProjectInput): Promise<RestProject>;
  /** The board of one project. */
  project(key: string): ProjectClient;
  /** The plugins the asker may know of: the enabled ones, every one for an administrator. */
  plugins(signal?: AbortSignal): Promise<RestPlugins>;
  /** One plugin, by its key. */
  plugin(key: string): PluginClient;
  /** The workspace's own events, the ones about no project, after event number `after`. */
  events(after: number, signal?: AbortSignal): Promise<RestEvents>;
  /** Where a picture from elsewhere is read through the console (ADR-0048), given the https URL that names it. */
  pictureUrl(url: string): string;
  /** The categories tasks are sorted into (ADR-0019), by name. */
  categories(signal?: AbortSignal): Promise<RestCategories>;
  /** The workspace's rules (ADR-0120): the console's, which always hold, and what the organization adds to them. */
  rules(signal?: AbortSignal): Promise<RestRules>;
  /** Writes what the organization adds to the console's rules; for an administrator. */
  writeRules(input: RestRulesInput): Promise<RestRules>;
  /** Puts what the organization adds away, so that the console's rules stand alone; for an administrator. */
  archiveRules(): Promise<RestRules>;
  /** The versions of the organization's rules, newest first; none while the console's own hold. */
  rulesVersions(signal?: AbortSignal): Promise<RestVersions>;
  /** Makes a category; for an administrator signed in. */
  createCategory(input: RestCategoryInput): Promise<RestCategory>;
  updateCategory(key: string, patch: RestCategoryPatch): Promise<RestCategory>;
  /** Removes a category no task uses; for an administrator signed in. */
  removeCategory(key: string): Promise<void>;
  /** What is on the asker's plate across the projects they may see: their open tasks, the tasks up for their verdict, and the decisions waiting for them. */
  work(signal?: AbortSignal): Promise<RestWork>;
  /** The plate as its page shows it: the same without the bodies of the tasks and the decisions, which weigh more than the rest of the plate together. */
  plate(signal?: AbortSignal): Promise<RestWorkBrief>;
  /** The decisions addressed to the asker (ADR-0042) across the projects they may see, or with `raised` those they raised for someone else: a page, the waiting first; with `open: true` only those that wait, and with `open: false` only the answered, the last answered first (ADR-0291; a console of before 0.7.4 answers both for it). */
  myDecisions(
    filter?: { readonly open?: boolean; readonly raised?: boolean } & Page,
    signal?: AbortSignal,
  ): Promise<RestMyDecisions>;
  /** What the asker is told of (ADR-0157): a page of their notifications, the newest first, with `unread` those they have not read alone. */
  notifications(
    filter?: { readonly unread?: boolean } & Page,
    signal?: AbortSignal,
  ): Promise<RestNotifications>;
  /** What stands for the asker that broke or is about to end (ADR-0404), the gravest first, and how many more there are. */
  notices(signal?: AbortSignal): Promise<RestNotices>;
  /** Closes one of them for the asker, until its next occasion. */
  closeNotice(notice: RestNoticeCloseInput): Promise<void>;
  /** Marks notifications as read: those named, or all of the asker's. */
  readNotifications(input: RestNotificationsReadInput): Promise<RestNotificationsRead>;
  /** What the asker is told of: each kind on or off, the projects turned off, whether their own agents count. */
  notificationSettings(signal?: AbortSignal): Promise<RestNotificationSettings>;
  /** Changes what the asker is told of, or puts it back to what a member who chose nothing has. */
  updateNotificationSettings(
    input: RestNotificationSettingsInput,
  ): Promise<RestNotificationSettings>;
  /**
   * One decision by its id, wherever it is (ADR-0068): in a project the asker may see, or one
   * that reaches them from elsewhere, addressed to them, raised by them, or a plugin's addressed
   * to someone they manage; with its project and whether they may answer it.
   */
  decision(id: string, signal?: AbortSignal): Promise<RestReachedDecision>;
  /** The same, after waiting up to `waitSeconds` for its answer, as a project's `awaitDecision` waits. */
  awaitDecision(
    id: string,
    waitSeconds: number,
    signal?: AbortSignal,
  ): Promise<RestReachedDecision>;
  /** Answers a decision wherever it is, as whoever it reaches with the right to answer (ADR-0068). */
  answerDecision(id: string, input: RestAnswerInput): Promise<RestDecision>;
  /**
   * Where the bytes of a file put on a decision (ADR-0055) are read at the decision's own address,
   * by the decision's id and the file's: for whoever the decision reaches, in a project they may
   * see or not (ADR-0068), as the project's `fileUrl` is for whoever may see the project.
   */
  decisionFileUrl(decisionId: string, fileId: string): string;
  /** The bytes of a file put on a decision, read at the decision's own address: wherever the decision is, as `decisionFileUrl` names it. */
  readDecisionFile(decisionId: string, fileId: string, signal?: AbortSignal): Promise<FileRead>;
  /** The preview of a picture put on a decision, at a size, as `readFilePreview` reads one of a project. */
  readDecisionFilePreview(
    decisionId: string,
    fileId: string,
    edge: PreviewEdge,
    signal?: AbortSignal,
  ): Promise<FilePreviewRead>;
  /** Another person's plate, within what the asker may see: for an administrator, or an owner of a project they are in. */
  personWork(personId: string, signal?: AbortSignal): Promise<RestPersonWork>;
  /** Another person's plate as its page shows it: without the tasks' bodies. */
  personPlate(personId: string, signal?: AbortSignal): Promise<RestPersonWorkBrief>;
  /** The tokens of whoever asks. */
  tokens(signal?: AbortSignal): Promise<RestTokens>;
  /** The browsers whoever asks is signed in on (board #309): the current first, then the last used first. */
  sessions(signal?: AbortSignal): Promise<RestSessions>;
  /** Ends one of the asker's sessions; the current one ends with the cookie. */
  endSession(id: string): Promise<void>;
  /** Ends every session of the asker but the one the request is made on. */
  endOtherSessions(): Promise<void>;
  /** The tokens of another person: for an administrator. */
  personTokens(personId: string, signal?: AbortSignal): Promise<RestTokens>;
  /** Takes another person's token away: for an administrator. */
  revokePersonToken(personId: string, tokenId: string): Promise<void>;
  /**
   * Begins connecting an agent (ADR-0011), as nobody: answered with a code for a person to
   * approve and a secret for the command to claim the token with.
   */
  connect(input: RestConnectInput): Promise<RestConnection>;
  /** What asks to connect under a code, for the person who approves it. */
  connectRequest(code: string, signal?: AbortSignal): Promise<RestConnectRequest>;
  /** Approves a connection as oneself: the agent's name, and for how long its token is good. */
  approveConnection(code: string, input: RestTokenInput): Promise<RestConnectRequest>;
  /** Says the connection is not one's own: it goes. */
  denyConnection(code: string): Promise<void>;
  /** Claims the token of a connection with its secret: pending until approved, then the token this once. */
  claimConnection(secret: string): Promise<RestClaim>;
  /** Makes a token; the answer carries the secret, this once. */
  createToken(input: RestTokenInput): Promise<RestTokenCreated>;
  /** Takes a token away, whoever holds it. */
  revokeToken(id: string): Promise<void>;
  /** Ends the session on this browser. */
  signOut(): Promise<void>;
}

const INVALID = "The server answered unexpectedly.";

export function createClient(options: ClientOptions = {}): ConsoleClient {
  const base = (options.baseUrl ?? "").replace(/\/+$/, "");
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const { token, userAgent } = options;
  const named: Record<string, string> = {
    ...(userAgent === undefined ? {} : { "user-agent": userAgent }),
    ...(options.secrets === undefined || options.secrets.length === 0
      ? {}
      : { [SECRET_HEADER]: options.secrets.join(", ") }),
  };
  /** Whom the pages are shown to, which a request says that a session lets in: nobody until it is told. */
  let person: string | undefined;
  /** Whether a request asks who is signed in, which it does as whoever it is. */
  const asksWho = (method: string, url: string): boolean =>
    method === "GET" && url === `${base}${REST_ROUTES.me}`;
  /** Whom a request is made for: nobody where a token says it, nor where who is signed in is asked. */
  const askedFor = (method: string, url: string): string | undefined =>
    token !== undefined || asksWho(method, url) ? undefined : person;
  /** What every request carries, with whom it is made for. */
  const said = (whom: string | undefined): Record<string, string> =>
    whom === undefined ? named : { ...named, [PERSON_HEADER]: whom };
  /**
   * Refuses an answer that comes once the pages are shown to somebody else than when it was
   * asked for, as the console refuses what is asked for them by then: it would lay what is the
   * one's on the pages of the other.
   */
  const refuseLate = (whom: string | undefined): void => {
    if (whom !== undefined && whom !== person) {
      throw new ApiError(
        401,
        "auth.another_person",
        "The pages are shown to somebody else than when this was asked.",
      );
    }
  };

  const withQuery = (path: string, params: Record<string, string | undefined>): string => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) {
        query.set(name, value);
      }
    }
    return query.size === 0 ? `${base}${path}` : `${base}${path}?${query}`;
  };

  /**
   * Refuses an address that a name in it leads out of, before anything is asked at it. A name of
   * `.` or `..` stays as it is when it is encoded, and whatever sends the request reads it as a
   * step along the path: the document `..` of a project, archived, archived the project.
   */
  const refuseStep = (url: string): void => {
    const path = url.slice(base.length).split("?")[0] ?? "";
    const step = path.split("/").find(isPathStep);
    if (step !== undefined) {
      throw new ApiError(
        400,
        "request.invalid",
        `Nothing is named "${step}", which an address reads as a step along its path.`,
      );
    }
  };

  /** Who hears of this client's writes (`onWrite`), and of a refusal to nobody (`onSignedOut`). */
  const hearers: Set<(write: ClientWrite) => void> = new Set();
  const signedOut: Set<() => void> = new Set();
  const tell = <T>(whom: ReadonlySet<(of: T) => void>, of: T): void => {
    for (const hear of [...whom]) {
      try {
        hear(of);
      } catch {
        // What a listener throws is the listener's: the console answered, and a write refused
        // to the page for it would be sent a second time.
      }
    }
  };
  const until = <T>(whom: Set<T>, hear: T): (() => void) => {
    whom.add(hear);
    return () => {
      whom.delete(hear);
    };
  };

  /**
   * What a response says when it is not what was asked for. `ofWho` where it was who is signed
   * in: refused, by something in front of the console, it is the answer to that, and heard of
   * as a reason to ask it, it would be asked again without end.
   */
  const failure = (response: Response, answer: unknown, ofWho = false): ApiError => {
    const { status } = response;
    const parsed = restErrorSchema.safeParse(answer);
    if (status === 401 && !ofWho) {
      tell(signedOut, undefined);
    }
    // One too many (ADR-0366): when to ask again is in a header, and goes with the error.
    const after = status === 429 ? retryAfterOf(response.headers) : undefined;
    if (!parsed.success) {
      return new ApiError(status, "invalid_response", INVALID, undefined, after);
    }
    const { code, message, character, ended, decision, waiting } = parsed.data.error;
    return new ApiError(status, code, message, character, after, ended, decision, waiting);
  };
  /** What a response holds as JSON; nothing where that is not what it holds. */
  const bodyOf = (response: Response): Promise<unknown> => response.json().catch(() => undefined);

  const wrote = (method: string, url: string): void => {
    if (method === "GET" || hearers.size === 0) {
      return;
    }
    tell(hearers, { path: url.slice(base.length).split("?")[0] ?? "" });
  };

  const request = async <T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    body: unknown,
    schema: Schema<T> | undefined,
    signal?: AbortSignal,
    /**
     * For a request a page repeats until something is done elsewhere, a claim while a person
     * approves: whether its answer says that it still waits. Such an answer changed nothing,
     * and neither did an asking the console refused or did not answer, which the page
     * repeats: it is heard of as a write (`onWrite`) once it waits no more.
     */
    waits?: (answer: T) => boolean,
  ): Promise<T> => {
    refuseStep(url);
    const whom = askedFor(method, url);
    const form = body instanceof FormData;
    let response: Response;
    try {
      response = await send(url, {
        method,
        ...(signal === undefined ? {} : { signal }),
        // Same origin, so the session cookie goes with it; the browser names the origin of a
        // request that changes something, which the server checks. With a token, the token is
        // the credential and no cookie travels.
        credentials: token === undefined ? "same-origin" : "omit",
        headers: {
          accept: "application/json",
          // A form names its own type, boundary included; everything else is JSON.
          ...(body === undefined || form ? {} : { "content-type": "application/json" }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...said(whom),
        },
        ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
      });
    } catch (error) {
      // A write that was not answered may have been taken all the same.
      if (waits === undefined) {
        wrote(method, url);
      }
      if (signal?.aborted === true) {
        throw error;
      }
      throw new ApiError(0, "network", "The server could not be reached.");
    }
    if (waits === undefined) {
      wrote(method, url);
    }
    // Read whatever becomes of it: an answer whose body nobody reads keeps its connection.
    const answer = await bodyOf(response);
    refuseLate(whom);
    if (!response.ok) {
      throw failure(response, answer, asksWho(method, url));
    }
    if (schema === undefined) {
      return undefined as T;
    }
    const parsed = schema.safeParse(answer);
    if (!parsed.success) {
      throw new ApiError(response.status, "invalid_response", INVALID);
    }
    if (waits !== undefined && !waits(parsed.data)) {
      wrote(method, url);
    }
    return parsed.data;
  };

  /**
   * A file's bytes at `url`, with the name and the type the console says, and what it said of a
   * preview asked in its place. `accept` names the types taken, where the answer goes by them.
   */
  const readSaid = async (
    url: string,
    fallbackName: string,
    signal?: AbortSignal,
    accept?: string,
  ): Promise<{
    readonly file: FileRead;
    readonly previewed: string | null;
    readonly reason: string | undefined;
  }> => {
    refuseStep(url);
    const whom = askedFor("GET", url);
    let response: Response;
    try {
      response = await send(url, {
        method: "GET",
        ...(signal === undefined ? {} : { signal }),
        credentials: token === undefined ? "same-origin" : "omit",
        headers: {
          ...(accept === undefined ? {} : { accept }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...said(whom),
        },
      });
    } catch (error) {
      if (signal?.aborted === true) {
        throw error;
      }
      throw new ApiError(0, "network", "The server could not be reached.");
    }
    if (!response.ok) {
      throw failure(response, await bodyOf(response));
    }
    const type = response.headers.get("content-type") ?? "application/octet-stream";
    const bytes = new Uint8Array(await response.arrayBuffer());
    refuseLate(whom);
    return {
      file: {
        name: fileNameOf(response.headers.get("content-disposition") ?? "") ?? fallbackName,
        contentType: type.split(";")[0]?.trim() ?? "application/octet-stream",
        bytes,
      },
      previewed: response.headers.get("x-preview"),
      reason: response.headers.get("x-preview-reason") ?? undefined,
    };
  };
  const read = async (url: string, fallbackName: string, signal?: AbortSignal): Promise<FileRead> =>
    (await readSaid(url, fallbackName, signal)).file;
  /** A picture's preview, or its file where the console draws none, as the console said. */
  const readPreview = async (
    url: string,
    fallbackName: string,
    edge: PreviewEdge,
    signal?: AbortSignal,
  ): Promise<FilePreviewRead> => {
    const { file, previewed, reason } = await readSaid(previewUrl(url, edge), fallbackName, signal);
    return previewed === String(edge)
      ? { ...file, preview: edge }
      : { ...file, preview: "none", reason: reason ?? "unsupported" };
  };

  const flag = (value: boolean | undefined): string | undefined =>
    value === undefined ? undefined : String(value);
  const number = (value: number | undefined): string | undefined =>
    value === undefined ? undefined : String(value);
  /** What narrows a page of the board, as the query of its address. */
  const tasksQuery = (filter: TaskFilter): Record<string, string | undefined> => ({
    state: filter.state,
    archived: flag(filter.archived),
    open: flag(filter.open),
    category: filter.category,
    goal: filter.goal,
    worker: filter.worker,
    unassigned: flag(filter.unassigned),
    dueBy: filter.dueBy,
    q: filter.q,
    before: number(filter.before),
    through: flag(filter.through),
    limit: number(filter.limit),
    offset: number(filter.offset),
  });
  /** What narrows a page of the runs, as the query of its address. */
  const runsQuery = (filter: RunFilter): Record<string, string | undefined> => ({
    task: filter.task,
    open: flag(filter.open),
    mine: flag(filter.mine),
    person: filter.person,
    limit: number(filter.limit),
    offset: number(filter.offset),
  });

  /** A file as the parts of a form: the bytes with their name and type, and the label. */
  const formOf = (input: FileUpload): FormData => {
    const form = new FormData();
    const bytes =
      input.bytes instanceof Blob ? input.bytes : new Blob([Uint8Array.from(input.bytes)]);
    form.set(
      "file",
      new File([bytes], input.name, { type: input.contentType ?? "application/octet-stream" }),
      input.name,
    );
    if (input.label !== undefined) {
      form.set("label", input.label);
    }
    return form;
  };

  /** The files appended to a form, a part `file` each, with its name and its type. */
  const appendFiles = (form: FormData, files: readonly FileUpload[]): void => {
    for (const file of files) {
      const bytes =
        file.bytes instanceof Blob ? file.bytes : new Blob([Uint8Array.from(file.bytes)]);
      form.append(
        "file",
        new File([bytes], file.name, { type: file.contentType ?? "application/octet-stream" }),
        file.name,
      );
    }
  };

  /** A comment with files as the parts of a form: the part `body`, and a part `file` for each file. */
  const commentFormOf = (input: CommentInput): FormData => {
    const form = new FormData();
    form.set("body", input.body);
    appendFiles(form, input.files ?? []);
    return form;
  };

  /** A decision with files as the parts of a form (ADR-0055): the part `decision`, what the JSON would say, and a part `file` for each file. */
  const decisionFormOf = (input: RestDecisionInput, files: readonly FileUpload[]): FormData => {
    const form = new FormData();
    form.set("decision", JSON.stringify(input));
    appendFiles(form, files);
    return form;
  };

  /**
   * The reads of a pack under `root`: a project's, a plugin's own, and the organization's where
   * no project is named (ADR-0113) are read by the same seven routes, each under its own root.
   */
  const packAt = (root: string): PackClient => ({
    skills: (signal) => request("GET", `${base}${root}`, undefined, restSkillsSchema, signal),
    skill: (path, cursor, signal) =>
      request(
        "GET",
        withQuery(`${root}/one`, { path, cursor }),
        undefined,
        restSkillLoadSchema,
        signal,
      ),
    skillFile: (path, page = {}, signal) =>
      request(
        "GET",
        withQuery(`${root}/file`, {
          path,
          offset: number(page.offset),
          limit: number(page.limit),
        }),
        undefined,
        restSkillFileSchema,
        signal,
      ),
    skillBrowse: (page = {}, signal) =>
      request(
        "GET",
        withQuery(`${root}/browse`, {
          path: page.path,
          cursor: page.cursor,
          limit: number(page.limit),
        }),
        undefined,
        restSkillBrowseSchema,
        signal,
      ),
    skillFind: (query, options = {}, signal) =>
      request(
        "GET",
        withQuery(`${root}/find`, {
          query,
          path: options.path,
          cursor: options.cursor,
          limit: number(options.limit),
        }),
        undefined,
        restSkillFindSchema,
        signal,
      ),
    skillRows: (page = {}, signal) =>
      request(
        "GET",
        withQuery(`${root}/rows`, {
          path: page.path,
          heading: page.heading,
          cursor: page.cursor,
          limit: number(page.limit),
        }),
        undefined,
        restSkillRowsSchema,
        signal,
      ),
    skillCode: (page = {}, signal) =>
      request(
        "GET",
        withQuery(`${root}/code`, {
          path: page.path,
          heading: page.heading,
          cursor: page.cursor,
          limit: number(page.limit),
        }),
        undefined,
        restSkillCodeSchema,
        signal,
      ),
  });

  const projectClient = (key: string): ProjectClient => {
    const at = (collection?: Parameters<typeof projectPath>[1], id?: string) =>
      projectPath(key, collection, id);
    return {
      key,
      get: (signal) => request("GET", `${base}${at()}`, undefined, restProjectSchema, signal),
      glance: (signal) =>
        request("GET", `${base}${at("glance")}`, undefined, restProjectGlanceSchema, signal),
      update: (patch) => request("PATCH", `${base}${at()}`, patch, restProjectSchema),
      archive: () => request("POST", `${base}${at()}/archive`, undefined, restProjectSchema),
      restore: () => request("POST", `${base}${at()}/restore`, undefined, restProjectSchema),
      setIcon: (input) => request("POST", `${base}${at()}/icon`, formOf(input), restProjectSchema),
      removeIcon: () => request("DELETE", `${base}${at()}/icon`, undefined, restProjectSchema),
      members: (signal) =>
        request("GET", `${base}${at("members")}`, undefined, restMembersSchema, signal),
      addMember: (input) => request("POST", `${base}${at("members")}`, input, restMemberSchema),
      updateMember: (personId, patch) =>
        request("PATCH", `${base}${at("members", personId)}`, patch, restMemberSchema),
      removeMember: (personId) =>
        request("DELETE", `${base}${at("members", personId)}`, undefined, undefined),
      tasks: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("tasks"), tasksQuery(filter)),
          undefined,
          restTasksSchema,
          signal,
        ),
      taskBriefs: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("tasks"), { ...tasksQuery(filter), brief: "true" }),
          undefined,
          restTaskBriefsSchema,
          signal,
        ),
      task: (ref, signal) =>
        request("GET", `${base}${at("tasks", ref)}`, undefined, restTaskSchema, signal),
      taskFollow: (ref, signal) =>
        request(
          "GET",
          `${base}${at("tasks", ref)}/follow`,
          undefined,
          restTaskFollowSchema,
          signal,
        ),
      followTask: (ref, on) =>
        request("PUT", `${base}${at("tasks", ref)}/follow`, { on }, restTaskFollowSchema),
      createTask: (input) => request("POST", `${base}${at("tasks")}`, input, restTaskSchema),
      updateTask: (id, patch) =>
        request("PATCH", `${base}${at("tasks", id)}`, patch, restTaskSchema),
      giveVerdict: (ref, input) =>
        request("POST", `${base}${at("tasks", ref)}/verdict`, input, restVerdictSchema),
      archiveTask: (id) =>
        request("POST", `${base}${at("tasks", id)}/archive`, undefined, restTaskSchema),
      restoreTask: (id) =>
        request("POST", `${base}${at("tasks", id)}/restore`, undefined, restTaskSchema),
      archiveTasksOfGoal: (goalId) =>
        request("POST", `${base}${at("tasks")}/archive`, { goalId }, restArchivedTasksSchema),
      decisions: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("decisions"), {
            open: flag(filter.open),
            task: filter.task,
            through: flag(filter.through),
            limit: number(filter.limit),
            offset: number(filter.offset),
          }),
          undefined,
          restDecisionsSchema,
          signal,
        ),
      decision: (id, signal) =>
        request("GET", `${base}${at("decisions", id)}`, undefined, restDecisionSchema, signal),
      awaitDecision: (id, waitSeconds, signal) =>
        request(
          "GET",
          withQuery(at("decisions", id), { wait: String(waitSeconds) }),
          undefined,
          restDecisionSchema,
          signal,
        ),
      raiseDecision: (input, files = []) =>
        request(
          "POST",
          `${base}${at("decisions")}`,
          files.length > 0 ? decisionFormOf(input, files) : input,
          restDecisionSchema,
        ),
      answerDecision: (id, input) =>
        request("POST", `${base}${at("decisions", id)}/answer`, input, restDecisionSchema),
      updateDecision: (id, patch) =>
        request("PATCH", `${base}${at("decisions", id)}`, patch, restDecisionSchema),
      addressDecision: (id, deciderIds) =>
        request(
          "PUT",
          `${base}${at("decisions", id)}/deciders`,
          { deciderIds: [...deciderIds] } satisfies RestDecisionDeciders,
          restDecisionSchema,
        ),
      runs: (filter = {}, signal) =>
        request("GET", withQuery(at("runs"), runsQuery(filter)), undefined, restRunsSchema, signal),
      runBriefs: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("runs"), { ...runsQuery(filter), brief: "true" }),
          undefined,
          restRunBriefsSchema,
          signal,
        ),
      run: (id, signal) =>
        request("GET", `${base}${at("runs", id)}`, undefined, restRunSchema, signal),
      startRun: (input) => request("POST", `${base}${at("runs")}`, input, restRunSchema),
      report: (runId, input) =>
        request("POST", `${base}${at("runs", runId)}/reports`, input, restRunSchema),
      handIn: (runId, input) =>
        request("POST", `${base}${at("runs", runId)}/artifacts`, input, restRunSchema),
      handInFile: (runId, input) =>
        request("POST", `${base}${at("runs", runId)}/files`, formOf(input), restRunSchema),
      fileUrl: (fileId) => `${base}${at("files", fileId)}`,
      readFile: (fileId, signal) => read(`${base}${at("files", fileId)}`, fileId, signal),
      readFilePreview: (fileId, edge, signal) =>
        readPreview(`${base}${at("files", fileId)}`, fileId, edge, signal),
      comments: (taskId, signal) =>
        request(
          "GET",
          `${base}${at("tasks", taskId)}/comments`,
          undefined,
          restCommentsSchema,
          signal,
        ),
      comment: (taskId, input) =>
        request(
          "POST",
          `${base}${at("tasks", taskId)}/comments`,
          (input.files?.length ?? 0) > 0 ? commentFormOf(input) : { body: input.body },
          restCommentSchema,
        ),
      endRun: (runId, input) =>
        request("POST", `${base}${at("runs", runId)}/end`, input, restRunSchema),
      events: (after, filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("events"), {
            after: String(after),
            latest: filter.latest === true ? "true" : undefined,
            before: filter.before === undefined ? undefined : String(filter.before),
            limit: filter.limit === undefined ? undefined : String(filter.limit),
            task: filter.task,
            run: filter.run,
            decision: filter.decision,
            document: filter.document,
            tasks: filter.tasks === true ? "true" : undefined,
          }),
          undefined,
          restEventsSchema,
          signal,
        ),
      ...packAt(at("skills")),
      setPackToken: (input) =>
        request("PUT", `${base}${at()}/pack-token`, input, restProjectSchema),
      removePackToken: () =>
        request("DELETE", `${base}${at()}/pack-token`, undefined, restProjectSchema),
      connectPackToken: () =>
        request(
          "POST",
          `${base}${at()}/pack-token/connect`,
          undefined,
          restPackConnectStartedSchema,
        ),
      packTokenConnection: (signal) =>
        request(
          "GET",
          `${base}${at()}/pack-token/connect`,
          undefined,
          restPackConnectSchema,
          signal,
        ),
      claimPackTokenConnection: (signal) =>
        request(
          "POST",
          `${base}${at()}/pack-token/connect/claim`,
          undefined,
          restPackConnectSchema,
          signal,
          (answer) => answer.status === "pending",
        ),
      cancelPackTokenConnection: () =>
        request("DELETE", `${base}${at()}/pack-token/connect`, undefined, undefined),
      rules: (signal) =>
        request("GET", `${base}${at("rules")}`, undefined, restProjectRulesSchema, signal),
      documents: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("docs"), {
            folder: filter.q === undefined ? filter.folder : undefined,
            q: filter.q,
            archived: flag(filter.archived),
          }),
          undefined,
          restDocumentsSchema,
          signal,
        ),
      document: (path, signal) =>
        request("GET", `${base}${at("docs", path)}`, undefined, restDocumentSchema, signal),
      writeDocument: (path, input) =>
        request("PUT", `${base}${at("docs", path)}`, input, restDocumentSchema),
      archiveDocument: (path) =>
        request("POST", `${base}${at("docs", path)}/archive`, undefined, restDocumentSchema),
      restoreDocument: (path) =>
        request("POST", `${base}${at("docs", path)}/restore`, undefined, restDocumentSchema),
      documentVersions: (path, signal) =>
        request(
          "GET",
          `${base}${at("docs", path)}/versions`,
          undefined,
          restVersionsSchema,
          signal,
        ),
      documentVersion: (path, number, signal) =>
        request(
          "GET",
          `${base}${at("docs", path)}/versions/${number}`,
          undefined,
          restVersionSchema,
          signal,
        ),
      attachFile: (path, input) =>
        request("POST", `${base}${at("docs", path)}/files`, formOf(input), restDocumentSchema),
      documentFileUrl: (path, fileId) =>
        `${base}${at("docs", path)}/files/${encodeURIComponent(fileId)}`,
      goals: (filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("goals"), {
            state: filter.state,
            open: flag(filter.open),
            category: filter.category,
            q: filter.q,
            through: flag(filter.through),
            limit: number(filter.limit),
            offset: number(filter.offset),
          }),
          undefined,
          restGoalsSchema,
          signal,
        ),
      goal: (id, signal) =>
        request("GET", `${base}${at("goals", id)}`, undefined, restGoalSchema, signal),
      createGoal: (input) => request("POST", `${base}${at("goals")}`, input, restGoalSchema),
      updateGoal: (id, patch) =>
        request("PATCH", `${base}${at("goals", id)}`, patch, restGoalSchema),
    };
  };

  /** A schema that takes whatever JSON came: a query's own answer. */
  const anything: Schema<unknown> = { safeParse: (data) => ({ success: true, data }) };

  const pluginClient = (key: string): PluginClient => {
    const at = (...parts: readonly string[]) => pluginPath(key, ...parts);
    const queryUrl = (
      name: string,
      args: Readonly<Record<string, unknown>>,
      options: { readonly project?: string | undefined } = {},
    ): string =>
      withQuery(at("queries", name), { args: JSON.stringify(args), project: options.project });
    return {
      key,
      get: (signal) => request("GET", `${base}${at()}`, undefined, restPluginDetailSchema, signal),
      invoke: (input) =>
        request("POST", `${base}${at("invoke")}`, input, restPluginInvocationSchema),
      command: (name, input) =>
        request("POST", `${base}${at("commands", name)}`, input, restPluginInvocationSchema),
      query: (name, args, options = {}, signal) =>
        request("GET", queryUrl(name, args, options), undefined, anything, signal),
      queryUrl,
      upload: (input) =>
        request("POST", `${base}${at("files")}`, formOf(input), restPluginFileHandleSchema),
      records: (collection, filter = {}, signal) =>
        request(
          "GET",
          withQuery(at("records", collection), {
            where: filter.where === undefined ? undefined : JSON.stringify(filter.where),
            order: filter.order,
            limit: number(filter.limit),
            after: filter.after,
            q: filter.q,
            project: filter.project,
            archived: flag(filter.archived),
          }),
          undefined,
          restPluginRecordPageSchema,
          signal,
        ),
      record: (collection, id, version, signal) =>
        request(
          "GET",
          withQuery(at("records", collection, id), { version: number(version) }),
          undefined,
          restPluginRecordReadSchema,
          signal,
        ),
      recordVersions: (collection, id, signal) =>
        request(
          "GET",
          `${base}${at("records", collection, id, "versions")}`,
          undefined,
          restPluginRecordVersionsSchema,
          signal,
        ),
      fileUrl: (fileId) => `${base}${at("files", fileId)}`,
      readFile: (fileId, signal) => read(`${base}${at("files", fileId)}`, fileId, signal),
      personPicture: async (personId, signal) => {
        const { file } = await readSaid(
          `${base}${at("people", personId, "picture")}`,
          personId,
          signal,
          // The parts of an agent account's are answered only to who names their type.
          "image/*, application/json",
        );
        return file.contentType === "application/json"
          ? restDrawnPictureSchema.parse(JSON.parse(new TextDecoder().decode(file.bytes)))
          : file;
      },
      frameUrl: (options) =>
        withQuery(at("frame"), {
          page: options.page,
          widget: options.widget,
          project: options.project,
        }),
      pluginEvents: (page, signal) =>
        request(
          "GET",
          withQuery(at("plugin-events"), { after: String(page.after), limit: String(page.limit) }),
          undefined,
          restPluginEventsSchema,
          signal,
        ),
      closeNotice: (notice) =>
        request(
          "POST",
          `${base}${at("notices", notice.key, "close")}`,
          { item: notice.item, occasion: notice.occasion } satisfies RestPluginNoticeCloseInput,
          undefined,
        ),
      purge: (confirm) => request("POST", `${base}${at("purge")}`, { confirm }, undefined),
      ...packAt(at("skills")),
      events: (page = {}, signal) =>
        request(
          "GET",
          withQuery(at("events"), {
            limit: number(page.limit),
            offset: number(page.offset),
            kind: page.kind,
          }),
          undefined,
          restEventsSchema,
          signal,
        ),
      enable: (input) => request("POST", `${base}${at("enable")}`, input, restPluginDetailSchema),
      disable: () => request("POST", `${base}${at("disable")}`, undefined, restPluginDetailSchema),
      updateSettings: (patch) =>
        request("PATCH", `${base}${at("settings")}`, patch, restPluginDetailSchema),
      updateConsent: (consent) =>
        request(
          "PATCH",
          `${base}${at("consent")}`,
          Array.isArray(consent) ? { consent } : { optional: consent },
          restPluginDetailSchema,
        ),
      setSecret: (name, value, under) =>
        request(
          "PUT",
          `${base}${under === undefined ? at("secrets", name) : at("secrets", name, "keys", under)}`,
          { value },
          undefined,
        ),
      removeSecret: (name, under) =>
        request(
          "DELETE",
          `${base}${under === undefined ? at("secrets", name) : at("secrets", name, "keys", under)}`,
          undefined,
          undefined,
        ),
      grants: (signal) =>
        request("GET", `${base}${at("grants")}`, undefined, restPluginGrantsSchema, signal),
      grant: (input) => request("POST", `${base}${at("grants")}`, input, restPluginGrantSchema),
      revoke: (grantId) =>
        request("DELETE", `${base}${at("grants", grantId)}`, undefined, restPluginGrantSchema),
    };
  };

  return {
    onWrite: (hear) => until(hearers, hear),
    onSignedOut: (hear) => until(signedOut, hear),
    shownTo(personId) {
      person = personId;
    },
    me: (signal) => request("GET", `${base}${REST_ROUTES.me}`, undefined, restMeSchema, signal),
    giveUpToken: () => request("DELETE", `${base}${REST_ROUTES.meToken}`, undefined, undefined),
    people: (signal) =>
      request("GET", `${base}${REST_ROUTES.people}`, undefined, restPeopleSchema, signal),
    findPerson: async (login, signal) => {
      const found = await request(
        "GET",
        withQuery(REST_ROUTES.people, { login }),
        undefined,
        restPeopleSchema,
        signal,
      );
      // Whom the asker sees comes whole; whom an owner of a project finds by login alone, with
      // what listing them needs (ADR-0035).
      return found.items[0] ?? found.found;
    },
    organizationPack: () => packAt(REST_ROUTES.workspaceSkills),
    updateWorkspace: (patch) =>
      request("PATCH", `${base}${REST_ROUTES.workspace}`, patch, restWorkspaceSchema),
    setWorkspacePackToken: (input) =>
      request("PUT", `${base}${REST_ROUTES.workspacePackToken}`, input, restWorkspaceSchema),
    removeWorkspacePackToken: () =>
      request("DELETE", `${base}${REST_ROUTES.workspacePackToken}`, undefined, restWorkspaceSchema),
    connectWorkspacePackToken: () =>
      request(
        "POST",
        `${base}${REST_ROUTES.workspacePackToken}/connect`,
        undefined,
        restPackConnectStartedSchema,
      ),
    workspacePackTokenConnection: (signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.workspacePackToken}/connect`,
        undefined,
        restWorkspacePackConnectSchema,
        signal,
      ),
    claimWorkspacePackTokenConnection: (signal) =>
      request(
        "POST",
        `${base}${REST_ROUTES.workspacePackToken}/connect/claim`,
        undefined,
        restWorkspacePackConnectSchema,
        signal,
        (answer) => answer.status === "pending",
      ),
    cancelWorkspacePackTokenConnection: () =>
      request("DELETE", `${base}${REST_ROUTES.workspacePackToken}/connect`, undefined, undefined),
    workspaceUsage: (signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.workspaceUsage}`,
        undefined,
        restWorkspaceUsageSchema,
        signal,
      ),
    memberDirectories: (signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.workspaceDirectory}`,
        undefined,
        restMemberDirectoriesSchema,
        signal,
      ),
    readMemberDirectories: () =>
      request(
        "POST",
        `${base}${REST_ROUTES.workspaceDirectory}/read`,
        undefined,
        restMemberDirectoriesSchema,
      ),
    disconnectWorkspaceDirectory: () =>
      request(
        "DELETE",
        `${base}${REST_ROUTES.workspaceDirectory}`,
        undefined,
        restMemberDirectoriesSchema,
      ),
    updatePerson: (id, patch) =>
      request("PATCH", `${base}${restPath("people", id)}`, patch, restPersonSchema),
    erasePerson: (id, input = {}) =>
      request("POST", `${base}${restPath("people", id)}/erase`, input, restErasedSchema),
    callOffErasure: (id) =>
      request("DELETE", `${base}${restPath("people", id)}/erase`, undefined, restPersonSchema),
    eraseOutsider: (input) =>
      request("POST", `${base}${REST_ROUTES.outsiders}/erase`, input, restOutsiderErasedSchema),
    manager: (signal) =>
      request("GET", `${base}${REST_ROUTES.meManager}`, undefined, restManagerSchema, signal),
    secrets: (signal) =>
      request(
        "GET",
        `${base}${agentPath("me", "secrets")}`,
        undefined,
        restAgentSecretsSchema,
        signal,
      ),
    secret: (name, signal) =>
      request(
        "GET",
        `${base}${agentPath("me", "secrets", name)}`,
        undefined,
        restAgentSecretValueSchema,
        signal,
      ),
    setSecret: (name, input) =>
      request("PUT", `${base}${agentPath("me", "secrets", name)}`, input, restAgentSecretSchema),
    removeSecret: (name) =>
      request("DELETE", `${base}${agentPath("me", "secrets", name)}`, undefined, undefined),
    bindSecret: (name, input) =>
      request(
        "PUT",
        `${base}${agentPath("me", "secrets", name, "host")}`,
        input,
        restAgentSecretSchema,
      ),
    agentSecrets: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "secrets")}`,
        undefined,
        restAgentSecretsSchema,
        signal,
      ),
    seedAgentSecret: (handle, name, input) =>
      request("PUT", `${base}${agentPath(handle, "secrets", name)}`, input, restAgentSecretSchema),
    removeAgentSecret: (handle, name) =>
      request("DELETE", `${base}${agentPath(handle, "secrets", name)}`, undefined, undefined),
    offerAgentSecret: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "secret-offers")}`,
        input,
        restAgentSecretOfferSchema,
      ),
    agentSecretOffers: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "secret-offers")}`,
        undefined,
        restAgentSecretOffersSchema,
        signal,
      ),
    secretOffers: (signal) =>
      request(
        "GET",
        `${base}${agentPath("me", "secret-offers")}`,
        undefined,
        restAgentSecretOffersSchema,
        signal,
      ),
    takeSecretOffer: (id, input) =>
      request(
        "POST",
        `${base}${agentPath("me", "secret-offers", id, "take")}`,
        input ?? {},
        restAgentSecretSchema,
      ),
    leaveSecretOffer: (id) =>
      request("DELETE", `${base}${agentPath("me", "secret-offers", id)}`, undefined, undefined),
    agentSecretApprovals: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "secret-approvals")}`,
        undefined,
        restAgentSecretApprovalsSchema,
        signal,
      ),
    approveAgentSecret: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "secret-approvals")}`,
        input,
        restAgentSecretApprovalSchema,
      ),
    revokeAgentSecret: (handle, id) =>
      request(
        "DELETE",
        `${base}${agentPath(handle, "secret-approvals", id)}`,
        undefined,
        undefined,
      ),
    secretApprovals: (signal) =>
      request(
        "GET",
        `${base}${agentPath("me", "secret-approvals")}`,
        undefined,
        restAgentSecretApprovalsSchema,
        signal,
      ),
    lookThroughWords: (input, signal) =>
      request("POST", `${base}${agentPath("me", "words")}`, input, restAgentWordsSchema, signal),
    leavePackNote: (input) =>
      request("POST", `${base}${REST_ROUTES.packNotes}`, input, restPackNoteLeftSchema),
    packNotes: (query, signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.packNotes, {
          state: query?.state,
          mine: query?.mine === true ? "true" : undefined,
          path: query?.path,
          limit: query?.limit === undefined ? undefined : String(query.limit),
          offset: query?.offset === undefined ? undefined : String(query.offset),
        }),
        undefined,
        restPackNotesSchema,
        signal,
      ),
    closePackNote: (id, input) =>
      request(
        "POST",
        `${base}${REST_ROUTES.packNotes}/${encodeURIComponent(id)}/close`,
        input,
        restPackNoteSchema,
      ),
    agentSecretAccesses: (handle, query, signal) =>
      request(
        "GET",
        withQuery(agentPath(handle, "secret-accesses"), {
          before: query?.before === undefined ? undefined : String(query.before),
          limit: query?.limit === undefined ? undefined : String(query.limit),
        }),
        undefined,
        restAgentSecretAccessesSchema,
        signal,
      ),
    agentInvitation: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "invitation")}`,
        undefined,
        restAgentInvitationStateSchema,
        signal,
      ),
    inviteAgent: (handle) =>
      request(
        "POST",
        `${base}${agentPath(handle, "invitation")}`,
        undefined,
        restAgentInvitationMadeSchema,
      ),
    revokeAgentInvitation: (handle) =>
      request("DELETE", `${base}${agentPath(handle, "invitation")}`, undefined, undefined),
    agentSetup: (code, signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.setup}/${encodeURIComponent(code)}`,
        undefined,
        restAgentSetupSchema,
        signal,
      ),
    sendSignal: (handle, input, pictures = []) => {
      let body: unknown = input;
      if (pictures.length > 0) {
        const form = new FormData();
        form.set("signal", JSON.stringify(input));
        appendFiles(form, pictures);
        body = form;
      }
      return request("POST", `${base}${agentPath(handle, "signals")}`, body, restSignalSchema);
    },
    signalFileUrl: (handle, number, fileId) =>
      `${base}${agentPath(handle, "signals", String(number), "files", fileId)}`,
    readSignalFile: (number, fileId, signal) =>
      read(`${base}${agentPath("me", "signals", String(number), "files", fileId)}`, fileId, signal),
    signals: (handle, query, signal) =>
      request(
        "GET",
        withQuery(agentPath(handle, "signals"), {
          before: query?.before === undefined ? undefined : String(query.before),
          limit: query?.limit === undefined ? undefined : String(query.limit),
        }),
        undefined,
        restSignalsSchema,
        signal,
      ),
    runnerHeartbeat: (input) =>
      request("PUT", `${base}${agentPath("me", "runner")}`, input, restRunnerHeartbeatSchema),
    raiseWake: (input) =>
      request(
        "POST",
        `${base}${agentPath("me", "signals")}`,
        { kind: "wake", ...input },
        restSignalSchema,
      ),
    writers: (input, signal) =>
      request("POST", `${base}${agentPath("me", "writers")}`, input, restWritersSchema, signal),
    raiseOwnWake: (input) =>
      request("POST", `${base}${agentPath("me", "wakes")}`, input, restOwnWakeRaisedSchema),
    ownWakes: (handle, signal) =>
      request("GET", `${base}${agentPath(handle, "wakes")}`, undefined, restOwnWakesSchema, signal),
    cancelOwnWake: (key, handle = "me") =>
      request("DELETE", `${base}${agentPath(handle, "wakes", key)}`, undefined, restOwnWakesSchema),
    listens: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "listens")}`,
        undefined,
        restListensSchema,
        signal,
      ),
    listen: (input, signal) =>
      request("POST", `${base}${agentPath("me", "listens")}`, input, restListensSchema, signal),
    agentSettings: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "settings")}`,
        undefined,
        restAgentSettingsSchema,
        signal,
      ),
    runnerLeft: (signal) =>
      request(
        "GET",
        `${base}${agentPath("me", "runner", "left")}`,
        undefined,
        restRunnerLeftSchema,
        signal,
      ),
    leaveRunner: (input, signal) =>
      request(
        "PUT",
        `${base}${agentPath("me", "runner", "left")}`,
        input,
        restRunnerLeaveSchema,
        signal,
      ),
    agentHosting: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "hosting")}`,
        undefined,
        restAgentHostingSchema,
        signal,
      ),
    agentMove: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "move")}`,
        undefined,
        restAgentMoveReadSchema,
        signal,
      ),
    askAgentMove: (handle, input) =>
      request("PUT", `${base}${agentPath(handle, "move")}`, input, restAgentMoveReadSchema),
    callOffAgentMove: (handle) =>
      request("DELETE", `${base}${agentPath(handle, "move")}`, undefined, restAgentMoveReadSchema),
    prepareAgentMove: (input) =>
      request(
        "PUT",
        `${base}${agentPath("me", "move", "prepared")}`,
        input,
        restAgentMoveReadSchema,
      ),
    hosting: (signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.workspaceHosting}`,
        undefined,
        restHostingSchema,
        signal,
      ),
    productSignIns: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "product-sign-ins")}`,
        undefined,
        restProductSignInsSchema,
        signal,
      ),
    linkProductSignIn: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "product-sign-ins", "linking")}`,
        input,
        restProductSignInsSchema,
      ),
    answerProductSignIn: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "product-sign-ins", "linking", "code")}`,
        input,
        restProductSignInsSchema,
      ),
    stopProductSignIn: (handle) =>
      request(
        "DELETE",
        `${base}${agentPath(handle, "product-sign-ins", "linking")}`,
        undefined,
        restProductSignInsSchema,
      ),
    keepProductSignIn: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "product-sign-ins")}`,
        input,
        restProductSignInsSchema,
      ),
    unlinkProductSignIn: (handle, driver) =>
      request(
        "DELETE",
        `${base}${agentPath(handle, "product-sign-ins", driver)}`,
        undefined,
        restProductSignInsSchema,
      ),
    agentEnvironments: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "environments")}`,
        undefined,
        restAgentEnvironmentsSchema,
        signal,
      ),
    makeAgentEnvironment: (handle, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "environments")}`,
        input,
        restAgentEnvironmentMadeSchema,
      ),
    endAgentEnvironment: (handle, id) =>
      request("DELETE", `${base}${agentPath(handle, "environments", id)}`, undefined, undefined),
    setAgentSettings: (handle, input, signal) =>
      request(
        "PATCH",
        `${base}${agentPath(handle, "settings")}`,
        input,
        restAgentSettingsSchema,
        signal,
      ),
    moveAgentSettings: (input, signal) =>
      request(
        "POST",
        `${base}${agentPath("me", "settings", "moved")}`,
        input,
        restAgentSettingsSchema,
        signal,
      ),
    sendOwnReset: (input) =>
      request("POST", `${base}${agentPath("me", "reset")}`, input, restSignalSchema),
    sendAgentReport: (input) =>
      request("POST", `${base}${agentPath("me", "reports")}`, input, restAgentReportKeptSchema),
    async *signalStream(after, signal, reports) {
      let response: Response;
      try {
        response = await send(`${base}${agentPath("me", "signals", "stream")}?after=${after}`, {
          method: "GET",
          signal,
          credentials: token === undefined ? "same-origin" : "omit",
          headers: {
            accept: "text/event-stream",
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
            ...named,
          },
        });
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        throw error instanceof ApiError
          ? error
          : new ApiError(0, "network", "The server could not be reached.");
      }
      if (!response.ok) {
        throw failure(response, await bodyOf(response));
      }
      if (response.body === null) {
        return;
      }
      try {
        for await (const block of readSse(response.body, signal)) {
          if (block.event === "report") {
            reports?.(block.data);
            continue;
          }
          if (block.event !== "signal") {
            continue;
          }
          let json: unknown;
          try {
            json = JSON.parse(block.data);
          } catch {
            continue;
          }
          const parsed = restSignalSchema.safeParse(json);
          if (parsed.success) {
            yield parsed.data;
          }
        }
      } catch (error) {
        if (!signal.aborted) {
          throw new ApiError(0, "network", "The stream of signals ended before its end.");
        }
        void error;
      }
    },
    beginAgentSession: (input) =>
      request("POST", `${base}${agentPath("me", "sessions")}`, input, restAgentSessionSchema),
    sendTranscript: (sessionId, input) =>
      request(
        "POST",
        `${base}${agentPath("me", "sessions", sessionId, "events")}`,
        input,
        restTranscriptBatchSchema,
      ),
    uploadTranscriptFile: (sessionId, input, signal) =>
      request(
        "POST",
        `${base}${agentPath("me", "sessions", sessionId, "files")}`,
        formOf(input),
        restTranscriptFileSchema,
        signal,
      ),
    endAgentSession: (sessionId, input) =>
      request(
        "POST",
        `${base}${agentPath("me", "sessions", sessionId, "end")}`,
        input,
        restAgentSessionSchema,
      ),
    agentSessions: (handle, query, signal) =>
      request(
        "GET",
        withQuery(agentPath(handle, "sessions"), {
          before: query?.before,
          limit: query?.limit === undefined ? undefined : String(query.limit),
        }),
        undefined,
        restAgentSessionsSchema,
        signal,
      ),
    agentSession: (handle, sessionId, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "sessions", sessionId)}`,
        undefined,
        restAgentSessionSchema,
        signal,
      ),
    agentTurns: (handle, query, signal) =>
      request(
        "GET",
        withQuery(agentPath(handle, "turns"), {
          since: query?.since,
          before: query?.before,
          limit: query?.limit === undefined ? undefined : String(query.limit),
        }),
        undefined,
        restAgentTurnsSchema,
        signal,
      ),
    transcript: (handle, sessionId, query, signal) =>
      request(
        "GET",
        withQuery(agentPath(handle, "sessions", sessionId, "events"), {
          after: query?.after === undefined ? undefined : String(query.after),
          limit: query?.limit === undefined ? undefined : String(query.limit),
        }),
        undefined,
        restTranscriptEventsSchema,
        signal,
      ),
    streams: token === undefined,
    changesUrl: (away) =>
      withQuery(REST_ROUTES.changes, { away: away === undefined ? undefined : String(away) }),
    transcriptStreamUrl: (handle, sessionId, after) =>
      `${base}${agentPath(handle, "sessions", sessionId, "events", "stream")}?after=${after}`,
    transcriptText: (handle, sessionId, n, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "sessions", sessionId, "events", String(n), "text")}`,
        undefined,
        restTranscriptTextSchema,
        signal,
      ),
    transcriptFileUrl: (handle, sessionId, fileId) =>
      `${base}${agentPath(handle, "sessions", sessionId, "files", fileId)}`,
    sealTranscriptEvent: (handle, sessionId, n, input) =>
      request(
        "POST",
        `${base}${agentPath(handle, "sessions", sessionId, "events", String(n), "seal")}`,
        input,
        restTranscriptEventSchema,
      ),
    agentSignIns: (handle, signal) =>
      request(
        "GET",
        `${base}${agentPath(handle, "sign-ins")}`,
        undefined,
        restAgentSignInsSchema,
        signal,
      ),
    endAgentSignIn: (handle, sessionId) =>
      request("DELETE", `${base}${agentPath(handle, "sign-ins", sessionId)}`, undefined, undefined),
    createListing: (input) =>
      request("POST", `${base}${REST_ROUTES.listings}`, input, restListingSchema),
    agents: (signal) =>
      request("GET", `${base}${REST_ROUTES.agents}`, undefined, restAgentsSchema, signal),
    agent: (handle, signal) =>
      request("GET", `${base}${agentPath(handle)}`, undefined, restAgentSchema, signal),
    createAgent: (input) => request("POST", `${base}${REST_ROUTES.agents}`, input, restAgentSchema),
    updateAgent: (handle, patch) =>
      request("PATCH", `${base}${agentPath(handle)}`, patch, restAgentSchema),
    agentProposals: (query, signal) =>
      request(
        "GET",
        withQuery(`${REST_ROUTES.agents}/proposals`, {
          count: query?.count === undefined ? undefined : String(query.count),
          lang: query?.lang,
        }),
        undefined,
        restAgentProposalsSchema,
        signal,
      ),
    removeListing: (id) =>
      request("DELETE", `${base}${restPath("listings", id)}`, undefined, undefined),
    teams: (signal) =>
      request("GET", `${base}${REST_ROUTES.teams}`, undefined, restTeamsSchema, signal),
    createTeam: (input) => request("POST", `${base}${REST_ROUTES.teams}`, input, restTeamSchema),
    renameTeam: (key, patch) =>
      request("PATCH", `${base}${restPath("teams", key)}`, patch, restTeamSchema),
    removeTeam: (key) =>
      request("DELETE", `${base}${restPath("teams", key)}`, undefined, undefined),
    addTeamMember: (key, personId) =>
      request("POST", `${base}${restPath("teams", key)}/members`, { personId }, restTeamSchema),
    removeTeamMember: (key, personId) =>
      request(
        "DELETE",
        `${base}${restPath("teams", key)}/members/${encodeURIComponent(personId)}`,
        undefined,
        restTeamSchema,
      ),
    projects: (signal) =>
      request("GET", `${base}${REST_ROUTES.projects}`, undefined, restProjectsSchema, signal),
    archivedProjects: (signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.projects, { archived: "true" }),
        undefined,
        restProjectsSchema,
        signal,
      ),
    createProject: (input) =>
      request("POST", `${base}${REST_ROUTES.projects}`, input, restProjectSchema),
    project: projectClient,
    plugins: (signal) =>
      request("GET", `${base}${REST_ROUTES.plugins}`, undefined, restPluginsSchema, signal),
    plugin: pluginClient,
    events: (after, signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.events, { after: String(after) }),
        undefined,
        restEventsSchema,
        signal,
      ),
    pictureUrl: (url) => withQuery(REST_ROUTES.pictures, { src: url }),
    categories: (signal) =>
      request("GET", `${base}${REST_ROUTES.categories}`, undefined, restCategoriesSchema, signal),
    rules: (signal) =>
      request("GET", `${base}${REST_ROUTES.rules}`, undefined, restRulesSchema, signal),
    writeRules: (input) => request("PUT", `${base}${REST_ROUTES.rules}`, input, restRulesSchema),
    archiveRules: () =>
      request("POST", `${base}${rulesPath("archive")}`, undefined, restRulesSchema),
    rulesVersions: (signal) =>
      request("GET", `${base}${rulesPath("versions")}`, undefined, restVersionsSchema, signal),
    createCategory: (input) =>
      request("POST", `${base}${REST_ROUTES.categories}`, input, restCategorySchema),
    updateCategory: (key, patch) =>
      request("PATCH", `${base}${categoryPath(key)}`, patch, restCategorySchema),
    removeCategory: (key) => request("DELETE", `${base}${categoryPath(key)}`, undefined, undefined),
    work: (signal) =>
      request("GET", `${base}${REST_ROUTES.work}`, undefined, restWorkSchema, signal),
    plate: (signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.work, { brief: "true" }),
        undefined,
        restWorkBriefSchema,
        signal,
      ),
    myDecisions: (filter = {}, signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.decisions, {
          open: flag(filter.open),
          raised: filter.raised === true ? "true" : undefined,
          limit: number(filter.limit),
          offset: number(filter.offset),
        }),
        undefined,
        restMyDecisionsSchema,
        signal,
      ),
    notifications: (filter = {}, signal) =>
      request(
        "GET",
        withQuery(REST_ROUTES.notifications, {
          unread: filter.unread === true ? "true" : undefined,
          limit: number(filter.limit),
          offset: number(filter.offset),
        }),
        undefined,
        restNotificationsSchema,
        signal,
      ),
    notices: (signal) =>
      request("GET", `${base}${REST_ROUTES.notices}`, undefined, restNoticesSchema, signal),
    closeNotice: ({ key, item, occasion }) =>
      request(
        "POST",
        `${base}${REST_ROUTES.notices}/close`,
        { key, item, occasion } satisfies RestNoticeCloseInput,
        undefined,
      ),
    readNotifications: (input) =>
      request(
        "POST",
        `${base}${REST_ROUTES.notifications}/read`,
        input,
        restNotificationsReadSchema,
      ),
    notificationSettings: (signal) =>
      request(
        "GET",
        `${base}${REST_ROUTES.notifications}/settings`,
        undefined,
        restNotificationSettingsSchema,
        signal,
      ),
    updateNotificationSettings: (input) =>
      request(
        "PUT",
        `${base}${REST_ROUTES.notifications}/settings`,
        input,
        restNotificationSettingsSchema,
      ),
    decision: (id, signal) =>
      request("GET", `${base}${decisionPath(id)}`, undefined, restReachedDecisionSchema, signal),
    awaitDecision: (id, waitSeconds, signal) =>
      request(
        "GET",
        withQuery(decisionPath(id), { wait: String(waitSeconds) }),
        undefined,
        restReachedDecisionSchema,
        signal,
      ),
    answerDecision: (id, input) =>
      request("POST", `${base}${decisionPath(id)}/answer`, input, restDecisionSchema),
    decisionFileUrl: (decisionId, fileId) => `${base}${decisionFilePath(decisionId, fileId)}`,
    readDecisionFile: (decisionId, fileId, signal) =>
      read(`${base}${decisionFilePath(decisionId, fileId)}`, fileId, signal),
    readDecisionFilePreview: (decisionId, fileId, edge, signal) =>
      readPreview(`${base}${decisionFilePath(decisionId, fileId)}`, fileId, edge, signal),
    personWork: (personId, signal) =>
      request("GET", `${base}${personWorkPath(personId)}`, undefined, restPersonWorkSchema, signal),
    personPlate: (personId, signal) =>
      request(
        "GET",
        withQuery(personWorkPath(personId), { brief: "true" }),
        undefined,
        restPersonWorkBriefSchema,
        signal,
      ),
    tokens: (signal) =>
      request("GET", `${base}${REST_ROUTES.tokens}`, undefined, restTokensSchema, signal),
    sessions: (signal) =>
      request("GET", `${base}${REST_ROUTES.sessions}`, undefined, restSessionsSchema, signal),
    endSession: (id) =>
      request("DELETE", `${base}${restPath("sessions", id)}`, undefined, undefined),
    endOtherSessions: () =>
      request("DELETE", `${base}${REST_ROUTES.sessions}/others`, undefined, undefined),
    createToken: (input) =>
      request("POST", `${base}${REST_ROUTES.tokens}`, input, restTokenCreatedSchema),
    revokeToken: (id) =>
      request("DELETE", `${base}${restPath("tokens", id)}`, undefined, undefined),
    updateMe: (patch) => request("PATCH", `${base}${REST_ROUTES.me}`, patch, restMeSchema),
    personTokens: (personId, signal) =>
      request("GET", `${base}${personTokensPath(personId)}`, undefined, restTokensSchema, signal),
    revokePersonToken: (personId, tokenId) =>
      request("DELETE", `${base}${personTokensPath(personId, tokenId)}`, undefined, undefined),
    connect: (input) =>
      request("POST", `${base}${REST_ROUTES.connect}`, input, restConnectionSchema),
    connectRequest: (code, signal) =>
      request("GET", `${base}${connectPath(code)}`, undefined, restConnectRequestSchema, signal),
    approveConnection: (code, input) =>
      request("POST", `${base}${connectPath(code, "approve")}`, input, restConnectRequestSchema),
    denyConnection: (code) =>
      request("POST", `${base}${connectPath(code, "deny")}`, undefined, undefined),
    claimConnection: (secret) =>
      request(
        "POST",
        `${base}${CLAIM_PATH}`,
        { secret },
        restClaimSchema,
        undefined,
        (answer) => answer.status === "pending",
      ),
    signOut: () => request("POST", `${base}${AUTH_ROUTES.logout}`, undefined, undefined),
  };
}

/**
 * The file's name as a `content-disposition` header says it: the exact one (`filename*`, UTF-8,
 * percent-encoded) when it is readable, else the plain one in quotes; nothing when neither is.
 */
export function fileNameOf(disposition: string): string | undefined {
  const exact = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (exact?.[1] !== undefined) {
    try {
      const decoded = decodeURIComponent(exact[1].trim());
      if (decoded.length > 0) {
        return decoded;
      }
    } catch {
      // Not percent-encoded as it should be: the plain name below is what there is.
    }
  }
  const plain = /filename="([^"]*)"/i.exec(disposition);
  return plain?.[1] === undefined || plain[1].length === 0 ? undefined : plain[1];
}
