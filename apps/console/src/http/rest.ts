import {
  type ChosenNotifications,
  CLAIM_PATH,
  EVENTS_PAGE_LIMIT,
  GLANCE_ROWS,
  GOAL_STATES,
  isDocumentPath,
  isFolderPath,
  LIST_LIMIT,
  MAX_ARTIFACTS_PER_RUN,
  MAX_CATEGORY_KEY_LENGTH,
  MAX_COMMENTS_PER_TASK,
  MAX_DOCUMENT_PATH_LENGTH,
  MAX_FILE_BYTES,
  MAX_FILES_PER_COMMENT,
  MAX_FILES_PER_DECISION,
  MAX_FILES_PER_DOCUMENT,
  MAX_LOGIN_LENGTH,
  MAX_NOTIFICATIONS_PAGE,
  MAX_PROJECT_ICON_BYTES,
  MAX_PROJECT_KEY_LENGTH,
  MAX_REPORTS_PER_RUN,
  MAX_RULES_LENGTH,
  MAX_SEARCH_LENGTH,
  MAX_TEAM_KEY_LENGTH,
  MAX_URL_LENGTH,
  MAX_VERSIONS_PER_DOCUMENT,
  NOTIFICATION_KINDS,
  NOTIFICATIONS_PAGE,
  normalizeConnectCode,
  notificationSettingsOf,
  type ProjectIconType,
  type ProviderKey,
  projectPath,
  REST_ROUTES,
  type RestArchivedTasks,
  type RestCategories,
  type RestClaim,
  type RestComments,
  type RestConnection,
  type RestConnectRequest,
  type RestDecision,
  type RestDecisionInput,
  type RestDecisions,
  type RestDocuments,
  type RestErased,
  type RestError,
  type RestEvents,
  type RestGoals,
  type RestMembers,
  type RestMyDecisions,
  type RestNotices,
  type RestNotificationSettings,
  type RestNotifications,
  type RestNotificationsRead,
  type RestOutsiderErased,
  type RestPackConnect,
  type RestPackConnectStarted,
  type RestPeople,
  type RestPersonWorkBrief,
  type RestProjectGlance,
  type RestProjectRules,
  type RestProjects,
  type RestReachedDecision,
  type RestRules,
  type RestRunBriefs,
  type RestRuns,
  type RestSessions,
  type RestSkillBrowse,
  type RestSkillCode,
  type RestSkillFile,
  type RestSkillFind,
  type RestSkillLoad,
  type RestSkillRows,
  type RestSkills,
  type RestTaskBriefs,
  type RestTaskFollow,
  type RestTasks,
  type RestTeams,
  type RestTokenCreated,
  type RestTokens,
  type RestVerdict,
  type RestVersions,
  type RestWork,
  type RestWorkBrief,
  type RestWorkspace,
  type RestWorkspacePackConnect,
  type RestWorkspaceUsage,
  RULES_PATH,
  RULES_TITLE,
  restAnswerInputSchema,
  restArchiveTasksInputSchema,
  restArtifactInputSchema,
  restCategoryInputSchema,
  restCategoryPatchSchema,
  restClaimInputSchema,
  restCommentInputSchema,
  restConnectInputSchema,
  restDecisionDecidersSchema,
  restDecisionInputSchema,
  restDecisionPatchSchema,
  restDocumentInputSchema,
  restEraseInputSchema,
  restFileInputSchema,
  restGoalInputSchema,
  restGoalPatchSchema,
  restListingInputSchema,
  restMemberInputSchema,
  restMemberPatchSchema,
  restNoticeCloseInputSchema,
  restNotificationSettingsInputSchema,
  restNotificationsReadInputSchema,
  restOutsiderEraseInputSchema,
  restPackTokenInputSchema,
  restPersonPatchSchema,
  restProjectInputSchema,
  restProjectPatchSchema,
  restReportInputSchema,
  restRulesInputSchema,
  restRunEndInputSchema,
  restRunInputSchema,
  restTaskFollowInputSchema,
  restTaskInputSchema,
  restTaskPatchSchema,
  restTeamInputSchema,
  restTeamMemberInputSchema,
  restTeamPatchSchema,
  restTokenInputSchema,
  restVerdictInputSchema,
  rulesPath,
  SECONDS_AWAY_AT_MOST,
  TASK_STATES,
  takenText,
  taskFollowToKeep,
  taskTold,
  taskToldByDefault,
  WORKSPACE_BOUNDS,
} from "@skillcdn/console/api";
import {
  CONNECT_AGENT_MAX_LENGTH,
  DATA_CODE_MAX_LIMIT,
  DATA_ROWS_MAX_LIMIT,
  formatAddress,
  LOCAL_HOST_KEY,
  parseAddress,
  type RestConnectClaimed,
  type RestConnectStarted,
} from "@skillcdn/core";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { type Connections, connectCommandOf, mayApprove, sameAddress } from "../auth/connect.js";
import {
  archivesProjects,
  configuresPlugins,
  configuresWorkspace,
  namesManagerOf,
  personFindableBy,
  personVisibleTo,
  readsListings,
  readsWorkspaceEvents,
  supervises,
  supervisesByLine,
} from "../auth/policy.js";
import type { Secrets } from "../auth/secrets.js";
import type { Sessions } from "../auth/sessions.js";
import type { Tokens } from "../auth/tokens.js";
import type { Database } from "../db/client.js";
import {
  CategoryError,
  createCategory,
  listCategories,
  removeCategory,
  updateCategory,
} from "../db/queries/categories.js";
import {
  CommentError,
  findCommentFile,
  listComments,
  writeComment,
} from "../db/queries/comments.js";
import { ConnectError, type ConnectRequestRecord } from "../db/queries/connect.js";
import {
  addressDecision,
  answerDecision,
  answersOfCosts,
  DecisionError,
  type DecisionRecord,
  findDecisionFile,
  findDecisionReachable,
  getDecision,
  listDecisions,
  listDecisionsFor,
  listWaitingDecisionsFor,
  raiseDecision,
  updateDecision,
} from "../db/queries/decisions.js";
import {
  attachFile,
  DocumentError,
  findDocumentFile,
  findDocumentFileById,
  findDocumentId,
  getDocument,
  getVersion,
  listDocuments,
  listVersions,
  searchDocuments,
  setArchived,
  writeDocument,
} from "../db/queries/documents.js";
import { erasePerson, erasureOf, goOnWithErasure } from "../db/queries/erasure.js";
import { askForErasure, callOffErasure } from "../db/queries/erasure-waits.js";
import { highestCommitted, settledEnd } from "../db/queries/event-order.js";
import {
  type Actor,
  type EventScope,
  happenedBeyond,
  latestEventOf,
  listEventsAfter,
  listEventsByIds,
  listLatestEvents,
  type Scope,
} from "../db/queries/events.js";
import { createGoal, GoalError, getGoal, listGoals, updateGoal } from "../db/queries/goals.js";
import {
  changeChosenNotifications,
  chosenNotificationsOf,
  countUnreadNotifications,
  followOf,
  listNotificationsFor,
  markNotificationsRead,
  setFollow,
} from "../db/queries/notifications.js";
import { eraseOutsider } from "../db/queries/outsiders.js";
import {
  closeNoticeFor,
  noticesFor,
  noticesKept,
  noticesOfPlugins,
  type OwnNotice,
} from "../db/queries/own-notices.js";
import {
  endPackConnect,
  type PackConnectRecord,
  readPackConnect,
  startPackConnect,
} from "../db/queries/pack-connects.js";
import {
  createListing,
  deleteListing,
  findPerson,
  isSupervised,
  ListingError,
  listListings,
  listPeople,
  PersonError,
  type PersonRecord,
  updatePersonEmail,
  updatePersonManager,
  updatePersonRole,
  updatePersonStatus,
  updatePersonTitle,
} from "../db/queries/people.js";
import {
  addMember,
  createProject,
  findProjectFor,
  findProjectRefs,
  listMembers,
  listProjectsFor,
  ownsAProject,
  ownsProjectWith,
  ProjectError,
  type ProjectRecord,
  type ProjectView,
  removeMember,
  repositoryOf,
  setPackToken,
  setProjectArchived,
  setProjectIcon,
  updateMember,
  updateProject,
} from "../db/queries/projects.js";
import { archiveRules, readRules, writeRules } from "../db/queries/rules.js";
import {
  addArtifact,
  addReport,
  endRun,
  type FileRecord,
  findArtifact,
  getRun,
  listOpenRunsOn,
  listRuns,
  OPEN_RUN_STATUSES,
  RunError,
  startRun,
} from "../db/queries/runs.js";
import { saidByOf, supervisionOf } from "../db/queries/standing.js";
import {
  archiveTask,
  archiveTasksOfGoal,
  countTasksByState,
  createTask,
  findTaskByNumber,
  getTask,
  listClosedTasksOf,
  listGlanceTasks,
  listReviewingFor,
  listReviewsFor,
  listTasks,
  listTasksByIds,
  listTasksOf,
  restoreTask,
  TaskError,
  type TaskRecord,
  updateTask,
} from "../db/queries/tasks.js";
import {
  addTeamMember,
  createTeam,
  listTeams,
  removeTeam,
  removeTeamMember,
  renameTeam,
  TeamError,
  teamKeysByPerson,
} from "../db/queries/teams.js";
import { TokenError } from "../db/queries/tokens.js";
import { openSessionOf } from "../db/queries/transcript.js";
import { BoundError, workspaceUsageOf } from "../db/queries/usage.js";
import { giveVerdict } from "../db/queries/verdicts.js";
import {
  membersSyncedAt,
  readWorkspacePackToken,
  readWorkspaceSettings,
  setWorkspacePackToken,
  type WorkspaceRecord,
  type WorkspaceSettings,
} from "../db/queries/workspaces.js";
import { ProjectArchivedError } from "../errors.js";
import type { Logger } from "../logger.js";
import {
  type KeptBytes,
  keepHandedIn,
  keptBytesOf,
  UnreadablePictureError,
} from "../picture-bytes.js";
import type { Plugins } from "../plugins/registry.js";
import { type BlobStore, BlobStoreError } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import { pictureUrlOf } from "../ports/picture-source.js";
import { type PackConnector, PackError } from "../ports/skill-source.js";
import type { Previews } from "../previews/previews.js";
import { boundOf, nearBound, type Quotas } from "../quotas.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import type { FileRoom } from "../room-for-bytes.js";
import type { Skills } from "../skills.js";
import { errorBody } from "./app.js";
import {
  type Access,
  type AccessCaller,
  administratorRequired,
  anotherAdministratorRequired,
  clientOf,
  foreignOrigin,
  sessionRequired,
  signInRequired,
} from "./auth.js";
import { feedUnsettled, tooManyStreams } from "./feed-refusals.js";
import { carriesForm, jsonOfPart, type SentForm, takesForm } from "./form.js";
import { filenameParameters, imageTypeOf } from "./kept-pictures.js";
import type { LiveFeed } from "./live-feed.js";
import type { PictureCache } from "./pictures.js";
import { previewAsked, previewQuery, previewResponse, readOnce } from "./preview-response.js";
import { type Issue, type Problem, problemOf } from "./problem.js";
import { askedOf, takes } from "./query.js";
import type { AppEnv } from "./request-context.js";
import {
  restCategory,
  restComment,
  restDecision,
  restDecisionBrief,
  restDocument,
  restDocumentSummary,
  restEvent,
  restGlanceGoal,
  restGlanceTask,
  restGoal,
  restListing,
  restMember,
  restNotificationSettings,
  restPastSession,
  restPerson,
  restPersonAdministered,
  restPersonFound,
  restPersonWithEmail,
  restProject,
  restRules,
  restRun,
  restRunBrief,
  restSession,
  restTask,
  restTaskBrief,
  restTeam,
  restToken,
  restVersion,
  restVersionSummary,
} from "./rest-shapes.js";
import { tells } from "./stream.js";
import { restWorkspace } from "./workspace.js";

/** What a read of the pack is asked with: a path from the repository's root, bounded, and where to go on. */
const skillQuerySchema = z.object({
  path: z.string().min(1).max(500),
  cursor: z.string().max(4000).optional(),
});
const fileQuerySchema = z.object({
  path: z.string().min(1).max(500),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(100_000).optional(),
});
/** What a folder is browsed with, and what a search is asked with: the bounds the deployment states. */
const browseQuerySchema = z.object({
  path: z.string().max(500).optional(),
  cursor: z.string().max(4000).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const findQuerySchema = z.object({
  query: z.string().min(1).max(500),
  path: z.string().max(500).optional(),
  cursor: z.string().max(4000).optional(),
  limit: z.coerce.number().int().min(1).max(25).optional(),
});
/** A read of tables, or of code blocks, as data: the file or the folder, the words of a heading, where to go on, how many at most. */
const dataQuerySchema = (most: number) =>
  z.object({
    path: z.string().max(500).optional(),
    heading: z.string().max(500).optional(),
    cursor: z.string().max(4096).optional(),
    limit: z.coerce.number().int().min(1).max(most).optional(),
  });
const rowsQuerySchema = dataQuerySchema(DATA_ROWS_MAX_LIMIT);
const codeQuerySchema = dataQuerySchema(DATA_CODE_MAX_LIMIT);

export interface RestDependencies {
  readonly database: Database;
  readonly workspace: () => Promise<WorkspaceRecord>;
  readonly access: Access;
  /** The tokens people make; left out where nobody signs in, and then nobody has one. */
  readonly tokens: Tokens | undefined;
  /** The sessions people hold, for each to see and end their own (board #309); left out where nobody signs in. */
  readonly sessions: Sessions | undefined;
  /** Agents connecting with a code (ADR-0011); left out where nobody signs in. */
  readonly connections: Connections | undefined;
  readonly feed: LiveFeed;
  /** The console's version, for an open page to see that it was updated. */
  readonly version: string;
  /** How much of the board a workspace, a project, a task or a person holds at once. */
  readonly quotas: Quotas;
  /** How long the request that erases a member goes on with the steps after the member's row (ADR-0352), asked at each. */
  readonly erasingMs: () => number;
  /** Whether a member may have an erasure begin at once, without its seven days (ADR-0406). */
  readonly erasesAtOnce: (person: PersonRecord) => Promise<boolean>;
  /** The pictures from elsewhere the pages show, fetched by the console and kept a while (ADR-0048). */
  readonly pictures: PictureCache;
  /** Where the bytes of files handed in are kept. */
  readonly blobs: BlobStore;
  /** Whether there is room for them, asked before any is kept (ADR-0365). */
  readonly room: FileRoom;
  /** The previews of the pictures among them (ADR-0287). */
  readonly previews: Previews;
  /** The skills of a project, read by address. */
  readonly skills: Skills;
  /**
   * The plugins, for the ones the rules name (docs/specs/plugins/rest-and-command.md, "The
   * command").
   */
  readonly plugins: Plugins;
  /** Connecting a project's pack with a code at the deployment (ADR-0036). */
  readonly packConnector: PackConnector;
  /** Seals the pack token a project holds (ADR-0028); left out where nobody signs in, and then no project holds one. */
  readonly secrets: Secrets | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly agents: {
    /** How long a read of a decision may wait for its answer before answering that it still waits. */
    readonly waitMs: number;
  };
  /** The providers people sign in through: what a listing may name. None where nobody signs in. */
  readonly signIn: readonly ProviderKey[];
  /** The organization at the git host whose members are in (ADR-0022), when one is named. */
  readonly organization: { readonly host: ProviderKey; readonly name: string } | undefined;
  /** The origin people use (`PUBLIC_URL`): what an address of this console's own begins with. None where nobody signs in. */
  readonly origin: string | undefined;
}

/** A task or a decision is a few fields and a body of bounded Markdown; this is far above both. */
const MAX_BODY_BYTES = 256 * 1024;
/** A page of Markdown as JSON, with room for every character to take several bytes. */
const MAX_DOCUMENT_BYTES = 1024 * 1024;
/** What a form carries besides the file: a label, the names of the parts, the boundaries. */
const FORM_OVERHEAD_BYTES = 64 * 1024;
/** Media types a browser may show in place; a file of any other kind is handed over as bytes. */
const INLINE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);
const ICON_EXTENSIONS: Readonly<Record<ProjectIconType, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A file handed in: of a run, of a document, a project's icon. */
const FILE_FORM = takesForm({ file: "needed", label: "may" });
/** A comment or a decision with files in it, where its JSON would carry none. */
const COMMENT_FORM = takesForm({ body: "needed", file: "several" });
const DECISION_FORM = takesForm({ decision: "needed", file: "several" });
/** What a window is told of what changed (`live-feed.ts`). */
const CHANGES_STREAM = tells("hello", "changed", "beat", "end");
/** Whether a request carries a form, with files in it, rather than JSON. */
const isForm = (c: Context<AppEnv>): boolean => carriesForm(c.req.header("content-type"));
/** A task's number in a path: what people say out loud, where the pages say the id. */
const TASK_NUMBER = /^[1-9]\d{0,8}$/;
/** A project's key in a path, as the package's schema has it; anything else is not found. */
const PROJECT_KEY = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
/** A category's key in a path, spelled the same way. */
const CATEGORY_KEY = PROJECT_KEY;
/** A day as the plan is made in: `2026-10-20`. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A version's number in a path. */
const VERSION_NUMBER = /^[1-9]\d{0,8}$/;
/** The most a read of a decision may ask to wait, in seconds; the server's own bound is lower. */
const MAX_WAIT_SECONDS = 600;
const DAY_MS = 86_400_000;

/** The board of one project: `/api/v1/projects/:key/...`. */
const PROJECT = `${REST_ROUTES.projects}/:key`;

/** Where the newest page of events ends: at the feed's settled end, or before the number asked for (`before`), whichever is sooner. */
const endBefore = (through: number, query: { readonly before?: number | undefined }): number =>
  query.before === undefined ? through : Math.min(through, query.before - 1);

/** One page of a listing: at most `LIST_LIMIT`, the whole listing when nothing is asked. */
const page = {
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT).default(LIST_LIMIT),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
};
/** `true` for the number of the project's last event that what is listed is no older than (ADR-0317). */
const through = z.enum(["true", "false"]).optional();
const tasksQuery = z.object({
  state: z.enum(TASK_STATES).optional(),
  open: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).optional(),
  category: z.string().max(MAX_CATEGORY_KEY_LENGTH).regex(CATEGORY_KEY).optional(),
  goal: z.string().regex(UUID).optional(),
  worker: z.string().regex(UUID).optional(),
  unassigned: z.enum(["true", "false"]).optional(),
  dueBy: z.string().regex(DAY).optional(),
  q: z.string().trim().min(1).max(MAX_SEARCH_LENGTH).optional(),
  /** `true` for the tasks without their bodies, for what lists them and shows none. */
  brief: z.enum(["true", "false"]).optional(),
  /** The tasks numbered before this one: the pages after the first, for whoever reads the board whole. */
  before: z.coerce.number().int().min(1).optional(),
  through,
  ...page,
});
const decisionsQuery = z.object({
  open: z.enum(["true", "false"]).optional(),
  task: z.string().regex(UUID).optional(),
  through,
  ...page,
});
/** A picture's address elsewhere, which the console may fetch it from. */
const pictureQuery = z.object({
  src: z
    .string()
    .max(MAX_URL_LENGTH)
    .refine((src) => pictureUrlOf(src) !== undefined),
});
const peopleQuery = z.object({
  login: z
    .string()
    .max(MAX_LOGIN_LENGTH)
    .superRefine(takenText("key"))
    .refine((login) => login.trim().length > 0)
    .optional(),
});
const workQuery = z.object({
  brief: z.enum(["true", "false"]).optional(),
});
const projectsQuery = z.object({
  archived: z.enum(["true", "false"]).optional(),
});
const myDecisionsQuery = z.object({
  open: z.enum(["true", "false"]).optional(),
  raised: z.enum(["true", "false"]).optional(),
  ...page,
});
const notificationsQuery = z.object({
  unread: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_NOTIFICATIONS_PAGE).default(NOTIFICATIONS_PAGE),
  offset: page.offset,
});
const goalsQuery = z.object({
  state: z.enum(GOAL_STATES).optional(),
  open: z.enum(["true", "false"]).optional(),
  category: z.string().max(MAX_CATEGORY_KEY_LENGTH).regex(CATEGORY_KEY).optional(),
  q: z.string().trim().min(1).max(MAX_SEARCH_LENGTH).optional(),
  through,
  ...page,
});
const decisionQuery = z.object({
  wait: z.coerce.number().int().min(0).max(MAX_WAIT_SECONDS).default(0),
});
const runsQuery = z
  .object({
    task: z.string().regex(UUID).optional(),
    open: z.enum(["true", "false"]).optional(),
    mine: z.enum(["true", "false"]).optional(),
    person: z.string().regex(UUID).optional(),
    /** `true` for the runs without their reports, counted, for what lists them and shows none. */
    brief: z.enum(["true", "false"]).optional(),
    ...page,
  })
  .refine((query) => query.mine !== "true" || query.person === undefined, {
    message: "Say mine or person, not both.",
  });
const changesQuery = z.object({
  /** How many seconds ago the window last heard of anything; what changed since is named first. */
  away: z.coerce.number().int().min(0).max(SECONDS_AWAY_AT_MOST).default(0),
});
const eventsQuery = z.object({
  after: z.coerce.number().int().min(0).default(0),
  /** `true` for the newest events, oldest first, and whether there are earlier ones; `after` is not looked at then. */
  latest: z.enum(["true", "false"]).optional(),
  /** With `latest`, the newest of those before this number: the page before one read, read back a page at a time. */
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(EVENTS_PAGE_LIMIT).default(EVENTS_PAGE_LIMIT),
  task: z.string().regex(UUID).optional(),
  run: z.string().regex(UUID).optional(),
  decision: z.string().regex(UUID).optional(),
  document: z.string().regex(UUID).optional(),
  goal: z.string().regex(UUID).optional(),
  /** `true` for the tasks the events are about as well; not looked at with `latest`. */
  tasks: z.enum(["true", "false"]).optional(),
});
const documentsQuery = z.object({
  folder: z
    .string()
    .max(MAX_DOCUMENT_PATH_LENGTH)
    .refine(isFolderPath, "must be a folder's path, or empty for the root")
    .default(""),
  q: z.string().trim().min(1).max(MAX_SEARCH_LENGTH).optional(),
  archived: z.enum(["true", "false"]).optional(),
});

interface ParseResult<T> {
  readonly success: boolean;
  readonly data?: T;
  readonly error?: {
    readonly issues: readonly Issue[];
  };
}

/** Who is asking, and with what: the token when one is presented, the command's session when the command is signed in as the account itself. */
type Caller = AccessCaller;

/** Who is asking, in which project, and what they are in it. */
interface InProject extends Caller {
  readonly project: ProjectView;
  readonly scope: Scope;
  /** Who the change is attributed to: the person, as the agent when they act with a token. */
  readonly actor: Actor;
}

/** Who a change is attributed to: the person, and the agent they act as when with a token. */
const actorOf = (caller: Caller): Actor =>
  caller.token === undefined
    ? { id: caller.person.id }
    : { id: caller.person.id, agent: caller.token.name };

/**
 * The REST API of the board (docs/specs/rest.md). Every route runs in the same order: parse
 * the input, ask who is asking and whether they may, then do the work. The board is a
 * project's: every route under a project first finds the project as the asker may see it, and
 * what the asker may not see is not found. Nothing here is cached, and nothing is answered to
 * nobody.
 */
export function registerRest(app: Hono<AppEnv>, dependencies: RestDependencies): void {
  const {
    database,
    workspace,
    access,
    tokens,
    sessions,
    connections,
    feed,
    version,
    quotas,
    room,
    erasingMs,
    erasesAtOnce,
    pictures,
    blobs,
    previews,
    skills,
    plugins,
    packConnector,
    secrets,
    clock,
    logger,
    agents,
    signIn,
    organization,
  } = dependencies;

  /** Who is asking and with what, or the refusal to answer with. */
  const askingCaller = async (c: Context<AppEnv>): Promise<Caller | Response> =>
    (await access.caller(c)) ?? signInRequired(c);

  /** The person asking, or the refusal to answer with. */
  const asking = async (c: Context<AppEnv>): Promise<PersonRecord | Response> => {
    const caller = await askingCaller(c);
    return caller instanceof Response ? caller : caller.person;
  };

  /**
   * Who is asking something that changes the board, or the refusal to answer with. A session
   * cookie travels with a browser's requests on its own, so a request on a session has to come
   * from the console's own pages; a token is attached on purpose by whoever holds it.
   */
  const changingCaller = async (c: Context<AppEnv>): Promise<Caller | Response> => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    return askingCaller(c);
  };

  /**
   * The person signed in, or the refusal to answer with: what the tokens themselves are managed
   * by, and what an agent's connection is approved by, which makes one. A token cannot make,
   * list or remove tokens, so that one which leaks cannot outlive its removal through tokens of
   * its own; everything else a person may do, their agent may do with their token (ADR-0021).
   */
  const signedIn = async (c: Context<AppEnv>): Promise<PersonRecord | Response> => {
    if (access.presentsToken(c)) {
      return sessionRequired(c);
    }
    return asking(c);
  };
  const signedInOnOwnPages = async (c: Context<AppEnv>): Promise<PersonRecord | Response> => {
    if (access.presentsToken(c)) {
      return sessionRequired(c);
    }
    const caller = await changingCaller(c);
    return caller instanceof Response ? caller : caller.person;
  };

  const invalid = (c: Context<AppEnv>, problem: string | Problem): Response =>
    c.json(errorBody("request.invalid", problem), 400);

  /** Whether an address is one of this console's own: of the origin its people use, where it names one. */
  const ofThisConsole = (address: string): boolean => {
    if (dependencies.origin === undefined) {
      return false;
    }
    try {
      const url = new URL(address);
      // Its own to every reader alike: a name before an @ reads as the host to a person, and
      // a backslash ends the host for a browser where another client reads on to the @ after
      // it and asks another machine.
      return (
        url.origin === new URL(dependencies.origin).origin &&
        url.username === "" &&
        url.password === "" &&
        !address.includes("\\")
      );
    } catch {
      return false;
    }
  };

  const notFound = (c: Context<AppEnv>, code: RefusalCode, message: string): Response =>
    c.json(errorBody(code, message), statusOf(code));
  const noSuchProject = (c: Context<AppEnv>) =>
    notFound(c, "project.not_found", "The project was not found.");
  const noSuchRun = (c: Context<AppEnv>) => notFound(c, "run.not_found", "The run was not found.");
  const noSuchDecision = (c: Context<AppEnv>) =>
    notFound(c, "decision.not_found", "The decision was not found.");
  const noSuchTask = (c: Context<AppEnv>) =>
    notFound(c, "task.not_found", "The task was not found.");
  const noSuchDocument = (c: Context<AppEnv>) =>
    notFound(c, "document.not_found", "The page was not found.");
  const noSuchFile = (c: Context<AppEnv>) =>
    notFound(c, "file.not_found", "The file was not found.");
  const noSuchGoal = (c: Context<AppEnv>) =>
    notFound(c, "goal.not_found", "The goal was not found.");
  const noSuchCategory = (c: Context<AppEnv>) =>
    notFound(c, "category.not_found", "The category was not found.");
  /** The document's path in the URL, decoded: one segment, its slashes encoded. */
  const documentPathOf = (c: Context<AppEnv>): string | undefined => {
    const path = c.req.param("path") ?? "";
    return isDocumentPath(path) ? path : undefined;
  };
  const ownerRequired = (c: Context<AppEnv>): Response =>
    c.json(errorBody("auth.forbidden", "Only an owner of the project may do this."), 403);
  /** What a write in an archived project answers (ADR-0193), whoever makes it: its record is read, and nothing is written in it. */
  const projectArchived = (c: Context<AppEnv>): Response =>
    c.json(
      errorBody(
        "project.archived",
        "The project is archived, and nothing is written in it until an administrator restores it.",
      ),
      409,
    );

  /**
   * The project the path names, as the caller may see it, with what they are in it. A project
   * they may not see, and one that is not there, are the same answer, so that nothing is
   * learned either way; the key is checked first, so that nothing odd reaches the database.
   * `key` is given by whoever asks again after the handler has returned, a stream asking
   * whether its reader still reads: the framework names a path's parameters to a handler while
   * it runs, and to nothing after it.
   */
  const inProject = async (
    c: Context<AppEnv>,
    caller: Caller | Response,
    key = c.req.param("key") ?? "",
  ): Promise<InProject | Response> => {
    if (caller instanceof Response) {
      return caller;
    }
    if (key.length > MAX_PROJECT_KEY_LENGTH || !PROJECT_KEY.test(key)) {
      return noSuchProject(c);
    }
    const project = await findProjectFor(database, caller.person.workspaceId, key, caller.person);
    if (project === undefined) {
      return noSuchProject(c);
    }
    return {
      ...caller,
      project,
      scope: { workspaceId: caller.person.workspaceId, projectId: project.id },
      actor: actorOf(caller),
    };
  };

  /** Reading the project: anyone who may see it, an archived one as one in use (ADR-0193). */
  const reading = async (c: Context<AppEnv>, key?: string) =>
    inProject(c, await askingCaller(c), key);
  /**
   * Changing something in it: anyone who may see it, from the console's own pages or with a
   * token; nobody while it is archived (ADR-0193), which is said before anything is read of
   * what was sent. The board refuses the same where it is told of a change (`recordEvent`), for
   * what comes another way.
   */
  const changing = async (c: Context<AppEnv>): Promise<InProject | Response> => {
    const found = await inProject(c, await changingCaller(c));
    if (found instanceof Response) {
      return found;
    }
    return found.project.archivedAt === undefined ? found : projectArchived(c);
  };
  /**
   * Configuring it, and setting its roadmap: an owner, from the console's own pages or with a
   * token, since an owner's agent configures as its owner does (ADR-0021).
   */
  const owning = async (c: Context<AppEnv>): Promise<InProject | Response> => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    return found.project.role === "owner" ? found : ownerRequired(c);
  };

  /** What a body is, parsed once with the package's schema, or the refusal to answer with. */
  const bodyOf = async <T>(
    c: Context<AppEnv>,
    schema: { safeParse: (data: unknown) => ParseResult<T> },
  ): Promise<T | Response> => {
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = schema.safeParse(json);
    return parsed.success && parsed.data !== undefined
      ? parsed.data
      : invalid(c, problemOf(parsed.error?.issues));
  };

  /**
   * The repository a project reads its pack from by the address it names, the organization's
   * where it names none (ADR-0028): what a pack token is given for.
   */
  const packRepositoryOf = (address: string | null): string | undefined => {
    const read = skills.addressOf(address ?? undefined);
    return read === undefined ? undefined : repositoryOf(formatAddress(read));
  };

  /** A skills address as a project names one: canonical, `null` for none, or the refusal. */
  const addressOf = (
    c: Context<AppEnv>,
    value: string | null | undefined,
  ): string | null | undefined | Response => {
    if (value === undefined || value === null) {
      return value;
    }
    const parsed = parseAddress(value);
    return parsed.ok
      ? formatAddress(parsed.value)
      : c.json(errorBody("project.invalid_address", `skillsAddress: ${parsed.error.message}`), 400);
  };

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const documentTooLarge = bodyLimit({
    maxSize: MAX_DOCUMENT_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The page is too large."), 413),
  });
  const fileTooLarge = (c: Context<AppEnv>): Response =>
    c.json(errorBody("request.too_large", `The file is over ${MAX_FILE_BYTES} bytes.`), 413);
  const formTooLarge = bodyLimit({
    maxSize: MAX_FILE_BYTES + FORM_OVERHEAD_BYTES,
    onError: fileTooLarge,
  });
  // A comment comes as JSON, bounded as a body is, or as a form with its files, bounded as a
  // file is: the files of one comment are together what one file may be.
  const commentFormTooLarge = bodyLimit({
    maxSize: MAX_FILE_BYTES + FORM_OVERHEAD_BYTES,
    onError: (c) =>
      c.json(
        errorBody(
          "request.too_large",
          `The files of a comment are over ${MAX_FILE_BYTES} bytes together.`,
        ),
        413,
      ),
  });
  const commentTooLarge: MiddlewareHandler<AppEnv> = (c, next) =>
    isForm(c) ? commentFormTooLarge(c, next) : tooLarge(c, next);
  // A decision too comes as JSON, or as a form with the files put on it (ADR-0055), bounded as
  // a comment's are.
  const decisionFormTooLarge = bodyLimit({
    maxSize: MAX_FILE_BYTES + FORM_OVERHEAD_BYTES,
    onError: (c) =>
      c.json(
        errorBody(
          "request.too_large",
          `The files of a decision are over ${MAX_FILE_BYTES} bytes together.`,
        ),
        413,
      ),
  });
  const decisionTooLarge: MiddlewareHandler<AppEnv> = (c, next) =>
    isForm(c) ? decisionFormTooLarge(c, next) : tooLarge(c, next);
  const iconTooLarge = (c: Context<AppEnv>): Response =>
    c.json(
      errorBody("request.too_large", `The image is over ${MAX_PROJECT_ICON_BYTES} bytes.`),
      413,
    );
  const iconFormTooLarge = bodyLimit({
    maxSize: MAX_PROJECT_ICON_BYTES + FORM_OVERHEAD_BYTES,
    onError: iconTooLarge,
  });

  /** What a task, a decision, a run, a person or a project that could not be worked on answers with. */
  const failure = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof ProjectArchivedError) {
      return projectArchived(c);
    }
    if (error instanceof PersonError) {
      return c.json(errorBody(error.code, error.message, error.waiting), statusOf(error.code));
    }
    if (
      error instanceof TaskError ||
      error instanceof DecisionError ||
      error instanceof ListingError ||
      error instanceof TeamError ||
      error instanceof ProjectError ||
      error instanceof RunError ||
      error instanceof TokenError ||
      error instanceof ConnectError ||
      error instanceof DocumentError ||
      error instanceof CommentError ||
      error instanceof GoalError ||
      error instanceof CategoryError ||
      error instanceof UnreadablePictureError ||
      // What the workspace holds stands at a bound its deployment set (ADR-0365): only what
      // would add to it is refused, as a project too many is.
      error instanceof BoundError
    ) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    if (error instanceof BlobStoreError) {
      // The store is the deployment's to fix; a client can only try again later.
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

  /** A file as the parts of a form (`FILE_FORM`): the part `file` with its name and type, and a `label`; or the refusal. */
  const filePartOf = async (
    c: Context<AppEnv>,
  ): Promise<
    | {
        readonly part: File;
        readonly name: string;
        readonly contentType: string;
        readonly label: string | undefined;
      }
    | Response
  > => {
    const form = await FILE_FORM.read(c);
    if (form === undefined) {
      return invalid(c, "The request body is not a form with a file in it.");
    }
    const part = form.get("file");
    if (!(part instanceof File)) {
      return invalid(c, "file: the form needs a part called file.");
    }
    const label = form.get("label");
    const type = part.type.split(";")[0]?.trim() ?? "";
    const parsed = restFileInputSchema.safeParse({
      name: part.name,
      ...(type.length === 0 ? {} : { contentType: type }),
      ...(typeof label === "string" ? { label } : {}),
    });
    if (!parsed.success || parsed.data === undefined) {
      // The label is a part of its own, and the name the file's.
      const issues = parsed.error?.issues;
      return invalid(c, problemOf(issues, issues?.[0]?.path[0] === "label" ? undefined : "file"));
    }
    if (part.size === 0) {
      return invalid(c, "file: the file is empty.");
    }
    if (part.size > MAX_FILE_BYTES) {
      return fileTooLarge(c);
    }
    return {
      part,
      name: parsed.data.name,
      contentType: parsed.data.contentType ?? "application/octet-stream",
      label: parsed.data.label,
    };
  };

  /** A file among the parts of a form, checked and not yet kept. */
  type FilePart = {
    readonly part: File;
    readonly name: string;
    readonly contentType: string;
  };

  /**
   * The parts called `file` of a form, each checked as a file handed in is, at most `limit` of
   * them on one `what`; or the refusal. Read before any byte is kept, so that a form with one
   * bad file keeps nothing.
   */
  const filePartsOf = (
    c: Context<AppEnv>,
    form: SentForm<"file">,
    limit: number,
    what: "comment" | "decision",
  ): readonly FilePart[] | Response => {
    const parts = form.getAll("file");
    if (parts.length > limit) {
      const code = `${what}.too_many_files` as const;
      return c.json(errorBody(code, `At most ${limit} files on one ${what}.`), statusOf(code));
    }
    const files: FilePart[] = [];
    for (const part of parts) {
      if (!(part instanceof File)) {
        return invalid(c, "file: every part called file is a file.");
      }
      const type = part.type.split(";")[0]?.trim() ?? "";
      const parsed = restFileInputSchema.safeParse({
        name: part.name,
        ...(type.length === 0 ? {} : { contentType: type }),
      });
      if (!parsed.success || parsed.data === undefined) {
        return invalid(c, problemOf(parsed.error?.issues, "file"));
      }
      if (part.size === 0) {
        return invalid(c, `file: ${parsed.data.name} is empty.`);
      }
      if (part.size > MAX_FILE_BYTES) {
        return fileTooLarge(c);
      }
      files.push({
        part,
        name: parsed.data.name,
        contentType: parsed.data.contentType ?? "application/octet-stream",
      });
    }
    return files;
  };

  /**
   * A comment as the parts of a form: the part `body`, and a part `file` for each file put in
   * it; or the refusal.
   */
  const commentPartsOf = async (
    c: Context<AppEnv>,
  ): Promise<{ readonly body: string; readonly files: readonly FilePart[] } | Response> => {
    const form = await COMMENT_FORM.read(c);
    if (form === undefined) {
      return invalid(c, "The request body is not a form.");
    }
    const bodyPart = form.get("body");
    const parsedBody = restCommentInputSchema.safeParse({
      body: typeof bodyPart === "string" ? bodyPart : "",
    });
    if (!parsedBody.success) {
      return invalid(c, problemOf(parsedBody.error?.issues));
    }
    const files = filePartsOf(c, form, MAX_FILES_PER_COMMENT, "comment");
    if (files instanceof Response) {
      return files;
    }
    return { body: parsedBody.data.body, files };
  };

  /**
   * A decision as the parts of a form (ADR-0055): the part `decision`, what the JSON would say,
   * and a part `file` for each file put on it; or the refusal.
   */
  const decisionPartsOf = async (
    c: Context<AppEnv>,
  ): Promise<
    { readonly input: RestDecisionInput; readonly files: readonly FilePart[] } | Response
  > => {
    const form = await DECISION_FORM.read(c);
    if (form === undefined) {
      return invalid(c, "The request body is not a form.");
    }
    let json: unknown;
    try {
      json = jsonOfPart(form.get("decision"));
    } catch {
      return invalid(c, "decision: the form needs a part called decision, the decision as JSON.");
    }
    const parsed = restDecisionInputSchema.safeParse(json);
    if (!parsed.success || parsed.data === undefined) {
      return invalid(c, problemOf(parsed.error?.issues));
    }
    const files = filePartsOf(c, form, MAX_FILES_PER_DECISION, "decision");
    if (files instanceof Response) {
      return files;
    }
    return { input: parsed.data, files };
  };

  /** What is kept of a file's bytes; a picture that cannot be read to its end is refused. */
  const bytesOf = async (sent: FilePart): Promise<KeptBytes> =>
    keptBytesOf(new Uint8Array(await sent.part.arrayBuffer()));
  /** Those bytes put in the blob store, as a row names them. */
  const stored = async (sent: FilePart, bytes: KeptBytes): Promise<FileRecord> => {
    const kept = await keepHandedIn(blobs, bytes, clock.now());
    return {
      name: sent.name,
      size: kept.size,
      contentType: sent.contentType,
      sha256: kept.sha256,
    };
  };

  /**
   * The files of a form kept in the blob store, each as a row names it, for `write` to write the
   * rows; within the project's and the workspace's bounds on bytes, the files of one form as one.
   * Every one is read before any is kept: a picture that cannot be read to its end refuses them
   * all (ADR-0263).
   */
  const keepFiles = <T>(
    scope: Scope,
    sent: readonly FilePart[],
    write: (files: FileRecord[]) => Promise<T>,
  ): Promise<T> =>
    room.ofProject(
      scope,
      sent.reduce((total, file) => total + file.part.size, 0),
      async () => {
        const read = [];
        for (const file of sent) {
          read.push({ file, bytes: await bytesOf(file) });
        }
        const files = [];
        for (const { file, bytes } of read) {
          files.push(await stored(file, bytes));
        }
        return write(files);
      },
    );
  /** The same for one file by itself. */
  const keepFile = <T>(
    scope: Scope,
    sent: FilePart,
    write: (file: FileRecord) => Promise<T>,
  ): Promise<T> =>
    room.ofProject(scope, sent.part.size, async () =>
      write(await stored(sent, await bytesOf(sent))),
    );

  /**
   * The bytes of a file the console keeps, for whoever may see the project, or whoever a decision
   * reaches for a file put on it. A few kinds are shown in place; the rest are handed over as
   * bytes. Never sniffed, never run: the file is an agent's, or a person's. A picture's preview
   * where one is asked (`?preview=`, ADR-0287), drawn for `asker`, who may read the file.
   */
  const serveFile = async (
    c: Context<AppEnv>,
    file: { readonly name: string; readonly contentType: string; readonly sha256: string },
    about: Record<string, unknown>,
    asker: string,
  ): Promise<Response> => {
    const edge = previewAsked(c);
    if (edge instanceof Response) {
      return edge;
    }
    const read = readOnce(() => blobs.get(file.sha256));
    if (edge !== undefined) {
      const preview = await previewResponse(
        c,
        previews,
        file,
        async () => (await read()) ?? new Uint8Array(0),
        edge,
        asker,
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
    if (bytes === undefined) {
      logger.error(
        { ...about, requestId: c.get("requestId") },
        "the bytes of a file the console keeps are not in the blob store",
      );
      return noSuchFile(c);
    }
    const inline = INLINE_TYPES.has(file.contentType);
    const type = inline ? file.contentType : "application/octet-stream";
    c.header(
      "content-type",
      type.startsWith("text/") || type === "application/json" ? `${type}; charset=utf-8` : type,
    );
    c.header("content-length", String(bytes.byteLength));
    c.header(
      "content-disposition",
      `${inline ? "inline" : "attachment"}; ${filenameParameters(file.name)}`,
    );
    c.header("x-content-type-options", "nosniff");
    c.header("content-security-policy", "default-src 'none'; sandbox");
    c.header("cross-origin-resource-policy", "same-origin");
    // A copy of its own: what the driver hands over may be a view of a larger buffer.
    return c.body(new Uint8Array(bytes).buffer);
  };

  /**
   * The decision once answered, or as it stands when `waitMs` has passed: woken by the board's
   * own nudge, so that an answer given on a page reaches whoever waits for it at once.
   */
  const waitForAnswer = async (
    scope: Scope,
    decisionId: string,
    waitMs: number,
  ): Promise<DecisionRecord | undefined> => {
    const read = () => getDecision(database, scope, decisionId);
    const decision = await read();
    if (decision === undefined || decision.answer !== undefined || waitMs <= 0) {
      return decision;
    }
    await feed.answered(decisionId, waitMs, async () => {
      const now = await read();
      return now !== undefined && now.answer === undefined;
    });
    return read();
  };

  /**
   * One decision as it is answered to whoever reads or writes it: to an agent account with whether
   * whoever answered it and whoever wrote what followed, where that is another, supervise the
   * account (ADR-0260), since whoever may work in the project does either.
   */
  const decisionTo = async (
    person: PersonRecord,
    record: DecisionRecord,
  ): Promise<RestDecision> => {
    const mayAnswer = await answersOfCosts(database, person.id, [record]);
    const decision = restDecision(record, mayAnswer(record));
    if (person.kind !== "agent") {
      return decision;
    }
    const other = (by: { readonly id: string } | undefined | null) =>
      by?.id === person.id ? undefined : by?.id;
    const answered = other(decision.answer?.by);
    const followed = other(decision.outcomeBy);
    const supervises = await supervisionOf(database, [answered, followed], [person.id]);
    const { answer } = decision;
    return {
      ...decision,
      ...(answer === null || answered === undefined
        ? {}
        : { answer: { ...answer, supervisor: supervises(answered, person.id) } }),
      ...(followed === undefined ? {} : { outcomeSupervisor: supervises(followed, person.id) }),
    };
  };

  /** Why an answer was refused, or a new wording, or whom it is for said anew; where the decision asks something else by now, or is not theirs to answer, with the decision. */
  const notAnswered = async (
    c: Context<AppEnv>,
    person: PersonRecord,
    error: unknown,
  ): Promise<Response> => {
    if (!(error instanceof DecisionError) || error.decision === undefined) {
      return failure(c, error);
    }
    const decision = await decisionTo(person, error.decision);
    return c.json(
      {
        error: { ...errorBody(error.code, error.message).error, decision },
      } satisfies RestError,
      statusOf(error.code),
    );
  };

  // The workspace: its people, its projects, its own events, and the tokens.

  // A picture from elsewhere, for a page that shows one (ADR-0048): fetched by the console and
  // kept a while, so that the person's browser reaches nobody's server; for whoever is signed
  // in, with a session or a token. The address is in the query, which the access log leaves out.
  app.get(REST_ROUTES.pictures, takes(pictureQuery), async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const query = askedOf(c, pictureQuery);
    if (!query.success) {
      return invalid(c, "src: an https URL, on its default port and without credentials");
    }
    const answer = await pictures.get(query.data.src, person.id);
    if (answer.kind === "refused") {
      return answer.reason === "private_address" || answer.reason === "not_https"
        ? c.json(
            errorBody("picture.refused", "The console fetches no picture from that address."),
            403,
          )
        : c.json(
            errorBody(
              "picture.unavailable",
              "The picture could not be fetched from where it is named.",
            ),
            502,
          );
    }
    const etag = `"${answer.picture.sha256}"`;
    c.header("etag", etag);
    c.header("cache-control", "private, max-age=86400");
    c.header("x-content-type-options", "nosniff");
    c.header("content-security-policy", "default-src 'none'; sandbox");
    c.header("cross-origin-resource-policy", "same-origin");
    if (c.req.header("if-none-match") === etag) {
      return c.body(null, 304);
    }
    c.header("content-type", answer.picture.contentType);
    // A copy of its own: what the cache holds may be a view of a larger buffer.
    return c.body(new Uint8Array(answer.picture.bytes).buffer);
  });

  // Who sees whom is the policy's (ADR-0035): the people the asker may see, or, with `login`, the
  // one person they may find by that login, so as to list them in a project they configure. The
  // logins let in and the organization's reading say who is in beyond that, so they go with the
  // listing only, and only to whom the policy shows everyone.
  app.get(REST_ROUTES.people, takes(peopleQuery), async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const query = askedOf(c, peopleQuery);
    if (!query.success) {
      return invalid(c, "login: must be a login");
    }
    const { login } = query.data;
    const settings = await readWorkspaceSettings(database, person.workspaceId);
    const visible = personVisibleTo(person, settings);
    const whole = login === undefined && readsListings(person, settings);
    // An agent account is called by its handle too (ADR-0084): `@mira`, wherever a login is taken.
    const named = login?.trim();
    const by =
      named?.startsWith("@") === true ? { handle: named.slice(1).toLowerCase() } : { login: named };
    const [items, listed, syncedAt] = await Promise.all([
      listPeople(database, person.workspaceId, { visible, ...by }),
      whole ? listListings(database, person.workspaceId) : [],
      whole && organization !== undefined
        ? membersSyncedAt(database, person.workspaceId)
        : undefined,
    ]);
    // The work email is an administrator's to read, and one's own; nobody else's (ADR-0069).
    // The teams each is in (ADR-0073), by their keys (ADR-0074), come with every reading.
    const administrator = configuresWorkspace(person);
    const teamsOf = await teamKeysByPerson(database, person.workspaceId);
    // Whom the asker does not see, an owner of a project still finds by their exact login, so
    // as to list them (ADR-0035): answered apart, with what listing them needs and no more.
    const found =
      login !== undefined &&
      items.length === 0 &&
      (await ownsAProject(database, person.workspaceId, person.id))
        ? (
            await listPeople(database, person.workspaceId, {
              visible: personFindableBy(person, settings, true),
              ...by,
            })
          )[0]
        : undefined;
    const body: RestPeople = {
      ...(found === undefined ? {} : { found: restPersonFound(found) }),
      items: items.map((item) => ({
        ...(administrator
          ? restPersonAdministered(item)
          : item.id === person.id
            ? restPersonWithEmail(item)
            : restPerson(item)),
        teams: teamsOf.get(item.id) ?? [],
      })),
      listed: listed.map(restListing),
      organization:
        organization === undefined || !whole
          ? null
          : {
              host: organization.host,
              name: organization.name,
              syncedAt: syncedAt?.toISOString() ?? null,
            },
    };
    return c.json(body);
  });

  // What a person is, and whether they are in: said by an administrator, themselves or through
  // their agent (ADR-0021, ADR-0022). A member's title alone is said of an agent account by its
  // supervisors too (ADR-0084).
  app.patch(`${REST_ROUTES.people}/:id`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    const patch = await bodyOf(c, restPersonPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const id = c.req.param("id");
    const titleAlone =
      patch.title !== undefined &&
      patch.role === undefined &&
      patch.status === undefined &&
      patch.managerId === undefined &&
      patch.email === undefined;
    if (
      !configuresWorkspace(person) &&
      !(
        titleAlone &&
        UUID.test(id) &&
        (await isSupervised(database, person.workspaceId, id, supervises(person)))
      )
    ) {
      return administratorRequired(c);
    }
    if (!UUID.test(id)) {
      return notFound(c, "person.not_found", "The person was not found.");
    }
    // Whom an agent account reports to is another's to say (ADR-0180): refused before anything
    // of the patch is written.
    if (patch.managerId !== undefined && !namesManagerOf(person, id)) {
      return anotherAdministratorRequired(c, "An agent account does not name its own manager");
    }
    try {
      let changed: PersonRecord | undefined;
      if (patch.role !== undefined) {
        changed = await updatePersonRole(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          role: patch.role,
          now: clock.now(),
        });
      }
      if (patch.managerId !== undefined) {
        changed = await updatePersonManager(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          managerId: patch.managerId,
          now: clock.now(),
        });
      }
      if (patch.email !== undefined) {
        changed = await updatePersonEmail(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          email: patch.email,
          now: clock.now(),
        });
      }
      if (patch.title !== undefined) {
        changed = await updatePersonTitle(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          title: patch.title,
          now: clock.now(),
        });
      }
      // Last: an administrator who takes themselves out says nothing more after it.
      if (patch.status !== undefined) {
        changed = await updatePersonStatus(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          status: patch.status,
          organization,
          atMost: { people: quotas.people, agentAccounts: quotas.agentAccounts },
          now: clock.now(),
        });
      }
      if (changed === undefined) {
        return invalid(c, "The patch names nothing to change.");
      }
      logger.info(
        {
          person: person.id,
          subject: changed.id,
          role: changed.role,
          status: changed.status,
          requestId: c.get("requestId"),
        },
        "person changed",
      );
      // The work email is an administrator's to read; a supervisor who wrote a title reads none.
      return c.json(
        configuresWorkspace(person) ? restPersonAdministered(changed) : restPerson(changed),
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  // Erases a member who is out already (ADR-0352): an administrator's, never of themselves, and
  // never an agent account's of whoever is above it in the reporting line (ADR-0180).
  // The member's row and what is theirs alone first, in one transaction with its event; then
  // the feed, what the console told the accounts and an agent account's transcript, a step at a
  // time and for no longer than a request may take. What is left then, or after a store that
  // refused, is the worker's to go on with, and nobody has to ask again: the answer says how the
  // erasure stands, the same at every asking, and a member erased already gets no second event.
  // It begins at once where that was asked, and else in seven days, the member's row saying the
  // day (ADR-0406): then nothing is changed yet, and any administrator calls it off. At once is
  // for whoever runs the whole console, since nobody is left to call it off.
  app.post(`${REST_ROUTES.people}/:id/erase`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const id = c.req.param("id");
    const member = UUID.test(id) ? await findPerson(database, person.workspaceId, id) : undefined;
    if (member === undefined) {
      return notFound(c, "person.not_found", "The person was not found.");
    }
    if (
      member.id === person.id ||
      (await isSupervised(database, person.workspaceId, person.id, supervisesByLine(member.id)))
    ) {
      return anotherAdministratorRequired(
        c,
        "Nobody erases themselves, and no agent account whoever is above it in its reporting line",
      );
    }
    const input = await bodyOf(c, restEraseInputSchema);
    if (input instanceof Response) {
      return input;
    }
    // One who is erased already is answered below as they stand, whoever asks.
    if (input.now === true && member.erased !== true && !(await erasesAtOnce(person))) {
      return c.json(
        errorBody(
          "person.erase_now_forbidden",
          "Only an administrator of this workspace who also operates the whole console has a member erased at once: ask for it without that, and it begins in seven days.",
        ),
        403,
      );
    }
    try {
      if (input.now !== true) {
        const asked = await askForErasure(database, {
          workspaceId: person.workspaceId,
          actor: actorOf(caller),
          personId: id,
          now: clock.now(),
        });
        // Erased already, they are answered below as they stand.
        if (asked.erased !== true) {
          logger.info(
            {
              person: person.id,
              subject: id,
              eraseAt: asked.eraseAt?.toISOString(),
              requestId: c.get("requestId"),
            },
            "a member's erasure was asked for",
          );
          return c.json<RestErased>({
            person: restPersonAdministered(asked),
            erasedAt: null,
            stands: "waiting",
            sessionsLeft: 0,
            monthsAway: [],
            namesLeft: false,
            linesLeft: [],
          });
        }
      }
      const erased = await erasePerson(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        personId: id,
        now: clock.now(),
      });
      // The member is erased from here on, whatever the rest meets: a store that refuses or a
      // step that fails is the worker's to try again, and no failure of the request.
      const { sessions, refusal } = await goOnWithErasure(database, {
        personId: id,
        now: clock.now(),
        blobs: () => Promise.resolve(blobs),
        signal: AbortSignal.timeout(erasingMs()),
      });
      if (refusal !== undefined) {
        logger.warn(
          { err: refusal, subject: id, requestId: c.get("requestId") },
          "an erasure did not get to its end; the worker goes on with it",
        );
      }
      const stands = await erasureOf(database, id);
      // The ids, the counts and the months alone: nothing of who the member was is logged.
      logger.info(
        {
          person: person.id,
          subject: id,
          sessions,
          sessionsLeft: stands?.sessionsLeft ?? 0,
          monthsAway: stands?.monthsAway ?? [],
          namesLeft: stands?.namesLeft ?? false,
          linesLeft: stands?.linesLeft ?? [],
          going: stands?.going ?? false,
          again: !erased.now,
          requestId: c.get("requestId"),
        },
        "a member was erased",
      );
      const body: RestErased = {
        person: restPerson(erased.person),
        erasedAt: erased.erasedAt.toISOString(),
        stands: stands?.going === true ? "going" : "gone",
        sessionsLeft: stands?.sessionsLeft ?? 0,
        monthsAway: [...(stands?.monthsAway ?? [])],
        namesLeft: stands?.namesLeft ?? false,
        linesLeft: [...(stands?.linesLeft ?? [])],
      };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  // Calls an erasure off while it waits (ADR-0406): any administrator's, whoever asked for it,
  // since nothing goes by it. Where none waits nothing is changed, and an erased member is found
  // no more.
  app.delete(`${REST_ROUTES.people}/:id/erase`, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return notFound(c, "person.not_found", "The person was not found.");
    }
    try {
      const kept = await callOffErasure(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        personId: id,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, subject: id, requestId: c.get("requestId") },
        "a member's erasure was called off",
      );
      return c.json(restPersonAdministered(kept));
    } catch (error) {
      return failure(c, error);
    }
  });

  // Removes what the console keeps of someone outside the workspace who wrote to its agent
  // accounts at a messenger (ADR-0354), by the account that messenger gives them: an
  // administrator's, since nobody outside has an account here to be erased as. What members
  // wrote stays; an account the console knows a member by is refused, a conversation's id is,
  // and so is an asker whose own record it would take from. A call does a part of it, and says
  // where the next goes on (ADR-0357). The account is in the body, never in a path, and is
  // logged nowhere: the answer and the line are counts.
  app.post(`${REST_ROUTES.outsiders}/erase`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const input = await bodyOf(c, restOutsiderEraseInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const erased = await eraseOutsider(database, blobs, {
        workspaceId: person.workspaceId,
        source: input.source,
        writer: input.writer,
        by: person,
        now: clock.now(),
        cursor: input.cursor,
      });
      if ("refused" in erased) {
        switch (erased.refused) {
          case "member":
            return c.json(
              errorBody(
                "outsider.is_member",
                "That account is one a member holds at a messenger. A member is erased as a member.",
              ),
              409,
            );
          case "place":
            return c.json(
              errorBody(
                "outsider.is_place",
                "That id is a conversation's or a thread's, where wakes of agent accounts were raised, and nothing was removed. A writer's is the one a wake says after who wrote: from the account <id>.",
              ),
              409,
            );
          case "own":
            return c.json(
              errorBody(
                "auth.forbidden",
                "What was written to you is removed by another administrator: your record stays for whoever supervises you.",
              ),
              403,
            );
          default:
            return invalid(c, "cursor: is none this console answered; begin again without it");
        }
      }
      const { cursor: _, ...counted } = erased;
      logger.info(
        { person: person.id, ...counted, requestId: c.get("requestId") },
        "what someone outside the workspace wrote was removed",
      );
      const body: RestOutsiderErased = {
        ...erased,
        monthsAway: [...erased.monthsAway],
        textsLeft: [...erased.textsLeft],
      };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  // Who may sign in, by login (ADR-0022): an administrator lets a login in, and takes one away
  // that nobody signed in with; a person who did is deactivated instead.
  app.post(REST_ROUTES.listings, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const input = await bodyOf(c, restListingInputSchema);
    if (input instanceof Response) {
      return input;
    }
    if (!signIn.includes(input.host)) {
      return c.json(
        errorBody("listing.unknown_host", "Nobody signs in through that provider here."),
        400,
      );
    }
    try {
      const listing = await createListing(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        host: input.host,
        login: input.login,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, listing: listing.id, requestId: c.get("requestId") },
        "a login was let in",
      );
      return c.json(
        {
          ...restListing(listing),
          ...(listing.erasureCalledOff ? { erasureCalledOff: true } : {}),
        },
        201,
      );
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${REST_ROUTES.listings}/:id`, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return notFound(c, "listing.not_found", "The listing was not found.");
    }
    try {
      await deleteListing(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        listingId: id,
        now: clock.now(),
      });
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  // The teams (ADR-0073): read by anyone signed in, with the members they may see; kept by an administrator.
  app.get(REST_ROUTES.teams, async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const settings = await readWorkspaceSettings(database, person.workspaceId);
    const visible = new Set(
      (
        await listPeople(database, person.workspaceId, {
          visible: personVisibleTo(person, settings),
        })
      ).map((item) => item.id),
    );
    const body: RestTeams = {
      items: (await listTeams(database, person.workspaceId)).map((team) => restTeam(team, visible)),
    };
    return c.json(body);
  });

  /** The administrator a change to the teams is from, or the refusal. */
  const administeringTeams = async (c: Context<AppEnv>) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    return configuresWorkspace(caller.person) ? caller : administratorRequired(c);
  };

  /** The team's key in the path (ADR-0074), or the refusal. */
  const teamKeyOf = (c: Context<AppEnv>): string | Response => {
    const key = c.req.param("key") ?? "";
    return key.length <= MAX_TEAM_KEY_LENGTH && PROJECT_KEY.test(key)
      ? key
      : notFound(c, "team.not_found", "The team was not found.");
  };

  app.post(REST_ROUTES.teams, tooLarge, async (c) => {
    const caller = await administeringTeams(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restTeamInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const team = await createTeam(database, {
        workspaceId: caller.person.workspaceId,
        actor: actorOf(caller),
        key: input.key,
        name: input.name,
        now: clock.now(),
      });
      logger.info(
        { person: caller.person.id, team: team.key, requestId: c.get("requestId") },
        "a team was made",
      );
      return c.json(restTeam(team), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.patch(`${REST_ROUTES.teams}/:key`, tooLarge, async (c) => {
    const caller = await administeringTeams(c);
    if (caller instanceof Response) {
      return caller;
    }
    const key = teamKeyOf(c);
    if (key instanceof Response) {
      return key;
    }
    const input = await bodyOf(c, restTeamPatchSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const team = await renameTeam(database, {
        workspaceId: caller.person.workspaceId,
        actor: actorOf(caller),
        key,
        name: input.name,
        now: clock.now(),
      });
      return c.json(restTeam(team));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${REST_ROUTES.teams}/:key`, async (c) => {
    const caller = await administeringTeams(c);
    if (caller instanceof Response) {
      return caller;
    }
    const key = teamKeyOf(c);
    if (key instanceof Response) {
      return key;
    }
    try {
      await removeTeam(database, {
        workspaceId: caller.person.workspaceId,
        actor: actorOf(caller),
        key,
        now: clock.now(),
      });
      logger.info(
        { person: caller.person.id, team: key, requestId: c.get("requestId") },
        "a team was removed",
      );
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post(`${REST_ROUTES.teams}/:key/members`, tooLarge, async (c) => {
    const caller = await administeringTeams(c);
    if (caller instanceof Response) {
      return caller;
    }
    const key = teamKeyOf(c);
    if (key instanceof Response) {
      return key;
    }
    const input = await bodyOf(c, restTeamMemberInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const team = await addTeamMember(database, {
        workspaceId: caller.person.workspaceId,
        actor: actorOf(caller),
        key,
        personId: input.personId,
        now: clock.now(),
      });
      return c.json(restTeam(team));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${REST_ROUTES.teams}/:key/members/:personId`, async (c) => {
    const caller = await administeringTeams(c);
    if (caller instanceof Response) {
      return caller;
    }
    const key = teamKeyOf(c);
    if (key instanceof Response) {
      return key;
    }
    const personId = c.req.param("personId") ?? "";
    if (!UUID.test(personId)) {
      return notFound(c, "team.not_a_member", "The person is not in the team.");
    }
    try {
      const team = await removeTeamMember(database, {
        workspaceId: caller.person.workspaceId,
        actor: actorOf(caller),
        key,
        personId,
        now: clock.now(),
      });
      return c.json(restTeam(team));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The projects the asker may see that are in use; with `archived=true`, the archived ones
  // alone (ADR-0193), which whoever could see them still reads, by this list and by their key.
  app.get(REST_ROUTES.projects, takes(projectsQuery), async (c) => {
    const query = askedOf(c, projectsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const body: RestProjects = {
      items: (
        await listProjectsFor(
          database,
          person.workspaceId,
          person,
          query.data.archived === "true" ? "archived" : "in_use",
        )
      ).map(restProject),
    };
    return c.json(body);
  });

  // A project is made by an administrator (ADR-0045), themselves or through their agent, who
  // becomes its owner.
  app.post(REST_ROUTES.projects, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const input = await bodyOf(c, restProjectInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const skillsAddress = addressOf(c, input.skillsAddress);
    if (skillsAddress instanceof Response) {
      return skillsAddress;
    }
    try {
      const project = await createProject(database, {
        workspaceId: person.workspaceId,
        limit: quotas.projectsPerWorkspace,
        actor: actorOf(caller),
        person,
        project: { ...input, skillsAddress: skillsAddress ?? null },
        now: clock.now(),
      });
      logger.info(
        { person: person.id, project: project.id, key: project.key, requestId: c.get("requestId") },
        "project created",
      );
      return c.json(restProject(project), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  // What the workspace holds against what it may (ADR-0365): read by an administrator, a person
  // or an agent account alike, and by nobody else. A bound nobody set is answered as none.
  app.get(REST_ROUTES.workspaceUsage, async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const used = await workspaceUsageOf(database, person.workspaceId);
    const body: RestWorkspaceUsage = {
      items: WORKSPACE_BOUNDS.map((bound) => {
        const limit = boundOf(quotas, bound);
        return {
          bound,
          used: used[bound],
          limit: Number.isFinite(limit) ? limit : null,
          near: nearBound(used[bound], limit),
        };
      }),
    };
    return c.json(body);
  });

  // The categories tasks are sorted into (ADR-0019): read by anyone, kept by an administrator,
  // themselves or through their agent (ADR-0021).
  app.get(REST_ROUTES.categories, async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const body: RestCategories = {
      items: (await listCategories(database, person.workspaceId)).map(restCategory),
    };
    return c.json(body);
  });

  app.post(REST_ROUTES.categories, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const input = await bodyOf(c, restCategoryInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const category = await createCategory(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        category: input,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, category: category.key, requestId: c.get("requestId") },
        "category created",
      );
      return c.json(restCategory(category), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  /** The category's key in the path, or nothing for text that is not one. */
  const categoryKeyOf = (c: Context<AppEnv>): string | undefined => {
    const key = c.req.param("key") ?? "";
    return key.length <= MAX_CATEGORY_KEY_LENGTH && CATEGORY_KEY.test(key) ? key : undefined;
  };

  app.patch(`${REST_ROUTES.categories}/:key`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const patch = await bodyOf(c, restCategoryPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const key = categoryKeyOf(c);
    if (key === undefined) {
      return noSuchCategory(c);
    }
    try {
      const category = await updateCategory(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        key,
        patch,
        now: clock.now(),
      });
      return c.json(restCategory(category));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${REST_ROUTES.categories}/:key`, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { person } = caller;
    if (!configuresWorkspace(person)) {
      return administratorRequired(c);
    }
    const key = categoryKeyOf(c);
    if (key === undefined) {
      return noSuchCategory(c);
    }
    try {
      await removeCategory(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        key,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, category: key, requestId: c.get("requestId") },
        "category removed",
      );
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  /** A project as a plate names and links it: its key, its name and its mark. */
  const projectRefOf = (
    project: Pick<ProjectRecord, "key" | "name" | "color" | "symbol" | "glyph" | "icon">,
  ) => ({
    key: project.key,
    name: project.name,
    color: project.color ?? null,
    symbol: project.symbol ?? null,
    glyph: project.glyph ?? null,
    icon: project.icon ?? null,
  });
  /** The projects a plate's tasks are in, as a page says and links them; nothing for one the asker may not see. */
  const projectRefsOf = (
    found: readonly Pick<
      ProjectRecord,
      "id" | "key" | "name" | "color" | "symbol" | "glyph" | "icon"
    >[],
  ) => {
    const named = new Map(found.map((project) => [project.id, project]));
    return (projectId: string) => {
      const project = named.get(projectId);
      return project === undefined ? undefined : projectRefOf(project);
    };
  };
  /**
   * The projects a person's decisions are in, those they may see and, for a decision that
   * reaches them from elsewhere (ADR-0068), the key, the name and the mark of its project alone.
   */
  const projectsOfDecisions = async (
    person: PersonRecord,
    seen: readonly Pick<
      ProjectRecord,
      "id" | "key" | "name" | "color" | "symbol" | "glyph" | "icon"
    >[],
    found: readonly DecisionRecord[],
  ) => {
    const known = new Set(seen.map((project) => project.id));
    const elsewhere = [...new Set(found.map((decision) => decision.projectId))].filter(
      (id) => !known.has(id),
    );
    return projectRefsOf([
      ...seen,
      ...(await findProjectRefs(database, person.workspaceId, elsewhere)),
    ]);
  };

  // What is on the asker's plate, across the projects they may see: their open tasks, what of
  // theirs was done or dropped and is not put away yet, for the week on the plate, and the
  // decisions waiting for a person. Each with its project, for the page to say and link.
  // The decisions addressed to the asker (ADR-0042) across the projects they may see: a page,
  // the waiting first, each with its project, for the person's own page of them; with `open`,
  // those that wait alone or the answered alone, each a list the page counts by itself
  // (ADR-0291).
  app.get(REST_ROUTES.decisions, takes(myDecisionsQuery), async (c) => {
    const query = askedOf(c, myDecisionsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const [projects, page] = await Promise.all([
      listProjectsFor(database, person.workspaceId, person),
      listDecisionsFor(database, person.workspaceId, person, {
        open: query.data.open === undefined ? undefined : query.data.open === "true",
        raised: query.data.raised === "true",
        limit: query.data.limit,
        offset: query.data.offset,
      }),
    ]);
    const [projectOf, mayAnswer] = await Promise.all([
      projectsOfDecisions(person, projects, page.items),
      answersOfCosts(database, person.id, page.items),
    ]);
    const body: RestMyDecisions = {
      items: page.items.flatMap((decision) => {
        const project = projectOf(decision.projectId);
        return project === undefined
          ? []
          : [{ project, decision: restDecision(decision, mayAnswer(decision)) }];
      }),
      more: page.more,
      total: page.total,
    };
    return c.json(body);
  });

  // What the asker is told of what happens on the board (ADR-0157): their notifications, the
  // newest first, each with the feed's own event and its project; which of them they read; and
  // what they are told of. Each is the asker's own, a person's or an agent account's alike, and
  // their agent's with their token (ADR-0021). A notification is answered only while the asker
  // may still see the thing it is of.
  app.get(REST_ROUTES.notifications, takes(notificationsQuery), async (c) => {
    const query = askedOf(c, notificationsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const [found, unread] = await Promise.all([
      listNotificationsFor(database, person, {
        unread: query.data.unread === "true",
        limit: query.data.limit,
        offset: query.data.offset,
      }),
      countUnreadNotifications(database, person),
    ]);
    const [happened, refs] = await Promise.all([
      listEventsByIds(
        database,
        person.workspaceId,
        found.items.map((notification) => notification.eventId),
      ),
      findProjectRefs(database, person.workspaceId, [
        ...new Set(found.items.flatMap((notification) => notification.projectId ?? [])),
      ]),
    ]);
    const projectOf = projectRefsOf(refs);
    const body: RestNotifications = {
      items: found.items.flatMap((notification) => {
        const event = happened.get(notification.eventId);
        return event === undefined
          ? []
          : [
              {
                id: notification.id,
                kind: notification.kind,
                followed: notification.followed,
                readAt: notification.readAt?.toISOString() ?? null,
                createdAt: notification.createdAt.toISOString(),
                event: restEvent(event),
                project:
                  notification.projectId === undefined
                    ? null
                    : (projectOf(notification.projectId) ?? null),
              },
            ];
      }),
      more: found.more,
      total: found.total,
      unread,
    };
    return c.json(body);
  });

  app.post(`${REST_ROUTES.notifications}/read`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restNotificationsReadInputSchema);
    if (input instanceof Response) {
      return input;
    }
    // One moment for all that is marked: whoever opens their list reads it at once, and
    // what was read at this moment is what was new to them.
    const at = clock.now();
    const read = await markNotificationsRead(
      database,
      caller.person,
      input.ids === undefined ? "all" : { ids: input.ids },
      at,
    );
    const body: RestNotificationsRead = {
      read,
      unread: await countUnreadNotifications(database, caller.person),
      at: at.toISOString(),
    };
    return c.json(body);
  });

  /** What a member is told of, as the API answers it: their choices over the defaults of what they are, the projects by their keys. */
  const notificationSettingsOfPerson = async (
    person: PersonRecord,
  ): Promise<RestNotificationSettings> => {
    const chosen = await chosenNotificationsOf(database, person.id);
    const seen = await listProjectsFor(database, person.workspaceId, person);
    return restNotificationSettings(person, chosen, seen);
  };

  // What broke of what the asker looks after, or is about to end, until it is mended (ADR-0404):
  // found anew each time, so that nothing is answered that is well by now. How the plugins stand
  // is the administrators' to mend, and nobody else is told that it was asked.
  const noticesOf = async (person: PersonRecord): Promise<readonly OwnNotice[]> => {
    const { workspaceId } = person;
    const now = clock.now();
    const standing = configuresPlugins(person) ? await plugins.standing() : undefined;
    const [kept, ofPlugins] = await Promise.all([
      noticesKept(database, workspaceId, now),
      standing === undefined ? [] : noticesOfPlugins(database, workspaceId, standing, now),
    ]);
    return [...kept, ...ofPlugins];
  };

  app.get(REST_ROUTES.notices, async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const { workspaceId, id } = person;
    const body: RestNotices = await noticesFor(database, workspaceId, id, await noticesOf(person));
    return c.json(body);
  });

  // Closed as it was shown: one that is over by now, or stands for something else, is left as it is.
  app.post(`${REST_ROUTES.notices}/close`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restNoticeCloseInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const { person } = caller;
    await closeNoticeFor(database, person, await noticesOf(person), input, clock.now());
    return c.body(null, 204);
  });

  app.get(`${REST_ROUTES.notifications}/settings`, async (c) => {
    const person = await asking(c);
    return person instanceof Response ? person : c.json(await notificationSettingsOfPerson(person));
  });

  app.put(`${REST_ROUTES.notifications}/settings`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restNotificationSettingsInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const { person } = caller;
    if (input.reset === true) {
      await changeChosenNotifications(database, person.id, () => undefined, clock.now());
      return c.json(await notificationSettingsOfPerson(person));
    }
    const unknown = Object.keys(input.kinds ?? {}).find(
      (kind) => !(NOTIFICATION_KINDS as readonly string[]).includes(kind),
    );
    if (unknown !== undefined) {
      return invalid(c, `There is no kind of notification called ${unknown}.`);
    }
    // The projects named are looked up before anything is kept: one that is not there, or not
    // theirs to see, changes nothing.
    let off: { readonly ids: readonly string[]; readonly visible: ReadonlySet<string> } | undefined;
    if (input.projectsOff !== undefined) {
      const seen = await listProjectsFor(database, person.workspaceId, person);
      const ids: string[] = [];
      for (const key of new Set(input.projectsOff)) {
        const project = seen.find((one) => one.key === key);
        if (project === undefined) {
          return notFound(c, "project.not_found", "The project was not found.");
        }
        ids.push(project.id);
      }
      off = { ids, visible: new Set(seen.map((project) => project.id)) };
    }
    const turned = off;
    await changeChosenNotifications(
      database,
      person.id,
      (chosen) => {
        const before = chosen ?? {};
        // What was turned off in a project they no longer see stays as it is: it is not theirs to name.
        const projectsOff =
          turned === undefined
            ? before.projectsOff
            : [
                ...(before.projectsOff ?? []).filter((id) => !turned.visible.has(id)),
                ...turned.ids,
              ];
        return {
          kinds: { ...before.kinds, ...(input.kinds as ChosenNotifications["kinds"]) },
          ...(projectsOff === undefined ? {} : { projectsOff }),
          ...(input.ownAgents === undefined
            ? before.ownAgents === undefined
              ? {}
              : { ownAgents: before.ownAgents }
            : { ownAgents: input.ownAgents }),
        };
      },
      clock.now(),
    );
    return c.json(await notificationSettingsOfPerson(person));
  });

  // One decision by its id, wherever it is (ADR-0068): in a project the asker may see, or one
  // that reaches them from elsewhere, addressed to them, raised by them, or a plugin's addressed
  // to someone they manage, a person's own while they are in its project (ADR-0077); with
  // `wait`, held while it waits, as the project's route holds.
  app.get(`${REST_ROUTES.decisions}/:id`, takes(decisionQuery), async (c) => {
    const query = askedOf(c, decisionQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    const reached = await findDecisionReachable(database, person.workspaceId, id, person);
    if (reached === undefined) {
      return noSuchDecision(c);
    }
    const waitMs = Math.min(query.data.wait * 1000, agents.waitMs);
    let shown = reached;
    if (waitMs > 0) {
      await waitForAnswer(
        { workspaceId: person.workspaceId, projectId: reached.project.id },
        id,
        waitMs,
      );
      // Read again once the wait ends (ADR-0077), as whoever asks is now: someone taken out of
      // the project or the workspace meanwhile, or no longer an administrator, is told nothing
      // of the answer, as the stream tells them nothing.
      const now = await asking(c);
      if (now instanceof Response) {
        return now;
      }
      const still = await findDecisionReachable(database, now.workspaceId, id, now);
      if (still === undefined) {
        return noSuchDecision(c);
      }
      shown = still;
    }
    const decision = await decisionTo(person, shown.decision);
    const body: RestReachedDecision = {
      project: projectRefOf(shown.project),
      decision,
      mayAnswer: shown.mayAnswer && decision.cost?.mayAnswer !== false,
    };
    return c.json(body);
  });

  // A file put on a decision (ADR-0055), read at the decision's own address (ADR-0068): for
  // whoever the decision reaches, wherever it is, as its question and its answer are, and only a
  // file of that decision, never another of its project. A decision out of reach and a file not
  // its own are the same answer, so that neither is learned of; served as the project's files are.
  app.get(`${REST_ROUTES.decisions}/:id/files/:fileId`, takes(previewQuery), async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const id = c.req.param("id");
    const fileId = c.req.param("fileId");
    if (!UUID.test(id) || !UUID.test(fileId)) {
      return noSuchFile(c);
    }
    const reached = await findDecisionReachable(database, person.workspaceId, id, person);
    const attached = reached?.decision.files.find(
      (candidate) => candidate.id === fileId.toLowerCase(),
    );
    if (attached === undefined) {
      return noSuchFile(c);
    }
    return serveFile(c, attached.file, { decisionFile: attached.id }, person.id);
  });

  // The answer, by whoever the decision reaches with the right to answer it (ADR-0068): anyone
  // who may work in the project, as on the project's route; and from outside it, those it is
  // addressed to and, for a plugin's decision, whoever manages one of them; a person's own
  // decision reaches nobody out of its project (ADR-0077).
  app.post(`${REST_ROUTES.decisions}/:id/answer`, tooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restAnswerInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    const person = caller.person;
    const reached = await findDecisionReachable(database, person.workspaceId, id, person);
    if (reached === undefined) {
      return noSuchDecision(c);
    }
    // A decision of an archived project is read where it is and answered by nobody (ADR-0193).
    if (reached.archived) {
      return projectArchived(c);
    }
    if (!reached.mayAnswer) {
      return c.json(
        errorBody(
          "auth.forbidden",
          "Only those the decision is addressed to, whoever manages them where a plugin raised it, and the project's own people may answer it.",
        ),
        403,
      );
    }
    try {
      const decision = await answerDecision(database, {
        scope: { workspaceId: person.workspaceId, projectId: reached.project.id },
        actor: actorOf(caller),
        decisionId: id,
        option: input.option,
        own: input.own,
        note: input.note,
        by: input.by,
        revision: input.revision,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, decision: decision.id, requestId: c.get("requestId") },
        "decision answered",
      );
      return c.json(await decisionTo(person, decision));
    } catch (error) {
      return notAnswered(c, person, error);
    }
  });

  /**
   * The runs open on the tasks a plate shows, and on no other: whose each is, and what it waits
   * for.
   */
  const plateRuns = async (
    workspaceId: string,
    shown: RestWorkBrief["tasks"],
  ): Promise<NonNullable<RestWork["runs"]>> =>
    (
      await listOpenRunsOn(
        database,
        workspaceId,
        shown.flatMap(({ task }) => (task.openRuns > 0 ? [task.id] : [])),
      )
    ).map((run) => ({
      taskId: run.taskId,
      person: restPerson(run.person),
      agent: run.agent,
      waitingFor: run.waitingFor ?? null,
    }));

  app.get(REST_ROUTES.work, takes(workQuery), async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    // The pages ask for the plate brief: without the bodies, which they do not show and which
    // weigh more than the rest of the plate together; the command reads it whole. What the
    // asker reviews later is the week's on the page (ADR-0253), and the brief form's alone: the
    // command's plate is what waits now.
    const brief = askedOf(c, workQuery).data?.brief === "true";
    const [projects, tasks, closed, reviews, reviewing, decisions] = await Promise.all([
      listProjectsFor(database, person.workspaceId, person),
      listTasksOf(database, person.workspaceId, person, person, LIST_LIMIT),
      listClosedTasksOf(database, person.workspaceId, person, person, LIST_LIMIT),
      listReviewsFor(database, person.workspaceId, person, person, LIST_LIMIT),
      brief ? listReviewingFor(database, person.workspaceId, person, person, LIST_LIMIT) : [],
      listWaitingDecisionsFor(database, person.workspaceId, person, LIST_LIMIT),
    ]);
    const [projectOf, mayAnswer] = await Promise.all([
      projectsOfDecisions(person, projects, decisions),
      answersOfCosts(database, person.id, decisions),
    ]);
    const taskOf: typeof restTaskBrief = brief ? restTaskBrief : restTask;
    const decisionOf: typeof restDecisionBrief = brief ? restDecisionBrief : restDecision;
    const withProject = (task: TaskRecord) => {
      const project = projectOf(task.projectId);
      return project === undefined ? [] : [{ project, task: taskOf(task) }];
    };
    const body: Omit<RestWorkBrief, "reviewing"> = {
      tasks: tasks.flatMap(withProject),
      closed: closed.flatMap(withProject),
      reviews: reviews.flatMap(withProject),
      decisions: decisions.flatMap((decision) => {
        const project = projectOf(decision.projectId);
        return project === undefined
          ? []
          : [{ project, decision: decisionOf(decision, mayAnswer(decision)) }];
      }),
    };
    return c.json(
      brief
        ? { ...body, reviewing: reviewing.flatMap(withProject) }
        : {
            ...body,
            runs: await plateRuns(person.workspaceId, [...body.tasks, ...body.reviews]),
          },
    );
  });

  // Another person's plate, for whoever oversees them: an administrator, or an owner of a
  // project the person is in; the tasks within the projects the asker may see and no other,
  // those up for the person's verdict among them (ADR-0253). The decisions are left out, since
  // they wait for anyone.
  app.get(`${REST_ROUTES.people}/:id/work`, takes(workQuery), async (c) => {
    const asker = await asking(c);
    if (asker instanceof Response) {
      return asker;
    }
    const id = c.req.param("id") ?? "";
    const subject = UUID.test(id) ? await findPerson(database, asker.workspaceId, id) : undefined;
    if (subject === undefined) {
      return notFound(c, "person.not_found", "The person was not found.");
    }
    if (
      !configuresWorkspace(asker) &&
      !(await ownsProjectWith(database, asker.workspaceId, asker.id, subject.id))
    ) {
      return c.json(
        errorBody(
          "auth.forbidden",
          "Only an administrator, or an owner of a project the person is in, sees their work.",
        ),
        403,
      );
    }
    const brief = askedOf(c, workQuery).data?.brief === "true";
    const [projects, tasks, closed, reviews, reviewing] = await Promise.all([
      listProjectsFor(database, asker.workspaceId, asker),
      listTasksOf(database, asker.workspaceId, subject, asker, LIST_LIMIT),
      listClosedTasksOf(database, asker.workspaceId, subject, asker, LIST_LIMIT),
      listReviewsFor(database, asker.workspaceId, subject, asker, LIST_LIMIT),
      brief ? listReviewingFor(database, asker.workspaceId, subject, asker, LIST_LIMIT) : [],
    ]);
    const projectOf = projectRefsOf(projects);
    const taskOf: typeof restTaskBrief = brief ? restTaskBrief : restTask;
    const withProject = (task: TaskRecord) => {
      const project = projectOf(task.projectId);
      return project === undefined ? [] : [{ project, task: taskOf(task) }];
    };
    const body: Omit<RestPersonWorkBrief, "reviewing"> = {
      tasks: tasks.flatMap(withProject),
      closed: closed.flatMap(withProject),
      reviews: reviews.flatMap(withProject),
    };
    return c.json(
      brief
        ? { ...body, reviewing: reviewing.flatMap(withProject) }
        : {
            ...body,
            runs: await plateRuns(asker.workspaceId, [...body.tasks, ...body.reviews]),
          },
    );
  });

  /** What a page of the feed says beside its events where more of them are committed than it could tell (ADR-0125). */
  const behindOf = async (scope: EventScope, through: number): Promise<{ behind?: true }> =>
    (await happenedBeyond(database, scope, through)) ? { behind: true } : {};

  // The workspace's own events: what happened to its people, which no project holds; read by
  // whom the policy shows everyone (ADR-0035).
  app.get(REST_ROUTES.events, takes(eventsQuery), async (c) => {
    const query = askedOf(c, eventsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    if (!readsWorkspaceEvents(person, await readWorkspaceSettings(database, person.workspaceId))) {
      return administratorRequired(c);
    }
    // A plugin's events of no project are read as its own feed has them (ADR-0128).
    const scope = { workspaceId: person.workspaceId, projectId: null, readBy: person };
    // Read to the feed's settled end (ADR-0125), and refused where this process knows none:
    // an empty page would send its reader on from the beginning.
    const through = await settledEnd(database, "console");
    if (through === undefined) {
      return feedUnsettled(c);
    }
    const page =
      query.data.latest === "true"
        ? await listLatestEvents(database, scope, query.data.limit, endBefore(through, query.data))
        : await listEventsAfter(database, scope, query.data.after, query.data.limit, through);
    const body: RestEvents = {
      items: page.items.map(restEvent),
      more: page.more,
      ...(await behindOf(scope, through)),
    };
    return c.json(body);
  });

  // The names of what changed, as it changes (ADR-0316): a window holds one stream while it is
  // looked at, and reads again what it shows of what is named. What is told is decided for its
  // person at the moment it is told, and the stream ends with what let it in.
  app.get(REST_ROUTES.changes, takes(changesQuery), CHANGES_STREAM.declared, async (c) => {
    const query = askedOf(c, changesQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const caller = await askingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    // A stream is bounded per person and per process: a browser with a window too many, or a
    // script that opens streams and never closes them, is told to close one or try again later.
    const refused = tooManyStreams(c, feed, quotas, caller.person.id);
    if (refused !== undefined) {
      return refused;
    }
    const opened = await feed.openWindow(caller.person, caller.by, query.data.away * 1000);
    if (opened === undefined) {
      return feedUnsettled(c);
    }
    return CHANGES_STREAM.open(
      c,
      async (stream) => {
        stream.onAbort(() => opened.end());
        for await (const message of opened.messages()) {
          const data = message.event === "hello" ? { ...message.data, version } : message.data;
          await stream.tell({ event: message.event, data: JSON.stringify(data) });
        }
      },
      async (error) => {
        opened.end();
        logger.warn({ err: error, requestId: c.get("requestId") }, "a stream of names failed");
      },
    );
  });

  // The tokens of whoever is signed in: made and removed on the console's own pages only.
  app.get(REST_ROUTES.tokens, async (c) => {
    const person = await signedIn(c);
    if (person instanceof Response) {
      return person;
    }
    if (tokens === undefined) {
      return signInRequired(c);
    }
    const body: RestTokens = { items: (await tokens.list(person)).map(restToken) };
    return c.json(body);
  });

  app.post(REST_ROUTES.tokens, tooLarge, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    const input = await bodyOf(c, restTokenInputSchema);
    if (input instanceof Response) {
      return input;
    }
    if (tokens === undefined) {
      return signInRequired(c);
    }
    try {
      // Left out, a token is good for the default; `null` is a token that does not expire,
      // where the organization allows one.
      const days = tokens.daysOf(input.expiresInDays);
      const made = await tokens.issue(person, {
        name: input.name,
        ttlMs: days === undefined ? undefined : days * DAY_MS,
      });
      // The id and the name, never the secret.
      logger.info(
        { person: person.id, tokenId: made.token.id, requestId: c.get("requestId") },
        "token made",
      );
      const body: RestTokenCreated = { token: restToken(made.token), secret: made.secret };
      return c.json(body, 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${REST_ROUTES.tokens}/:id`, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    const id = c.req.param("id");
    if (tokens === undefined || !UUID.test(id) || !(await tokens.revoke(person, id))) {
      return notFound(c, "token.not_found", "The token was not found.");
    }
    logger.info({ person: person.id, tokenId: id, requestId: c.get("requestId") }, "token removed");
    return c.body(null, 204);
  });

  // A token gives itself up: what `console logout` does, so that a token forgotten on a machine
  // does not outlive it. The one thing a token does about the tokens; a browser's session has
  // none to give. A command signed in as the account itself gives its session up the same way
  // (ADR-0084): what it holds is good for nothing from then on.
  app.delete(REST_ROUTES.meToken, async (c) => {
    const caller = await askingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (caller.command !== undefined) {
      if (sessions === undefined || !(await sessions.endCommand(caller.command))) {
        return notFound(c, "session.not_found", "The session was not found.");
      }
      logger.info(
        {
          person: caller.person.id,
          sessionId: caller.command.id,
          requestId: c.get("requestId"),
        },
        "a command's session given up",
      );
      return c.body(null, 204);
    }
    if (caller.token === undefined) {
      return invalid(
        c,
        "A session has no token to give up: a token is removed on the Agents page.",
      );
    }
    if (tokens === undefined || !(await tokens.revoke(caller.person, caller.token.id))) {
      return notFound(c, "token.not_found", "The token was not found.");
    }
    logger.info(
      { person: caller.person.id, tokenId: caller.token.id, requestId: c.get("requestId") },
      "token given up",
    );
    return c.body(null, 204);
  });

  // The browsers whoever is signed in is signed in on (board #309), and their past sign-ins
  // (ADR-0256): seen and ended by a person on the console's own pages, never with a token, so
  // that a token which leaks reaches no browser of its person's, nor says where they sign in.
  app.get(REST_ROUTES.sessions, async (c) => {
    const person = await signedIn(c);
    if (person instanceof Response) {
      return person;
    }
    if (sessions === undefined) {
      return signInRequired(c);
    }
    const body: RestSessions = {
      items: (await sessions.list(person, c.req.header("cookie"))).map(restSession),
      idleDays: sessions.idleDays,
      past: (await sessions.past(person)).map(restPastSession),
      historyDays: sessions.historyDays,
    };
    return c.json(body);
  });

  app.delete(`${REST_ROUTES.sessions}/others`, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    if (sessions === undefined) {
      return signInRequired(c);
    }
    const ended = await sessions.endOthers(person, c.req.header("cookie"));
    logger.info(
      { person: person.id, ended, requestId: c.get("requestId") },
      "other sessions ended",
    );
    return c.body(null, 204);
  });

  app.delete(`${REST_ROUTES.sessions}/:id`, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    const id = c.req.param("id");
    const outcome =
      sessions === undefined || !UUID.test(id)
        ? undefined
        : await sessions.endOne(person, id, c.req.header("cookie"));
    if (sessions === undefined || outcome === undefined || !outcome.ended) {
      return notFound(c, "session.not_found", "The session was not found.");
    }
    if (outcome.current) {
      // The browser this request came from is signed out: its cookie goes with the answer.
      c.header("set-cookie", sessions.clear());
    }
    logger.info(
      { person: person.id, sessionId: id, requestId: c.get("requestId") },
      "session ended",
    );
    return c.body(null, 204);
  });

  // An administrator's sight of everyone's agents: another person's tokens, listed and taken
  // away on the console's own pages (ADR-0011).
  const administering = async (
    c: Context<AppEnv>,
    changing: boolean,
  ): Promise<{ readonly admin: PersonRecord; readonly subject: PersonRecord } | Response> => {
    const admin = changing ? await signedInOnOwnPages(c) : await signedIn(c);
    if (admin instanceof Response) {
      return admin;
    }
    if (!configuresWorkspace(admin)) {
      return administratorRequired(c);
    }
    const id = c.req.param("id") ?? "";
    const subject = UUID.test(id) ? await findPerson(database, admin.workspaceId, id) : undefined;
    return subject === undefined
      ? notFound(c, "person.not_found", "The person was not found.")
      : { admin, subject };
  };

  app.get(`${REST_ROUTES.people}/:id/tokens`, async (c) => {
    const found = await administering(c, false);
    if (found instanceof Response) {
      return found;
    }
    if (tokens === undefined) {
      return signInRequired(c);
    }
    const body: RestTokens = { items: (await tokens.list(found.subject)).map(restToken) };
    return c.json(body);
  });

  app.delete(`${REST_ROUTES.people}/:id/tokens/:tokenId`, async (c) => {
    const found = await administering(c, true);
    if (found instanceof Response) {
      return found;
    }
    const tokenId = c.req.param("tokenId") ?? "";
    if (
      tokens === undefined ||
      !UUID.test(tokenId) ||
      !(await tokens.revoke(found.subject, tokenId))
    ) {
      return notFound(c, "token.not_found", "The token was not found.");
    }
    logger.info(
      {
        person: found.admin.id,
        subject: found.subject.id,
        tokenId,
        requestId: c.get("requestId"),
      },
      "token removed by an administrator",
    );
    return c.body(null, 204);
  });

  // Connecting an agent (ADR-0011): the command asks as nobody, a person approves signed in on
  // the console's own pages, and the command claims the token with its secret.
  const noSuchConnection = (c: Context<AppEnv>) =>
    notFound(
      c,
      "connect.not_found",
      "No agent asks to connect under this code: it was never asked, it expired, it made way for others, the person said no, or the token was handed over already.",
    );
  // What asks to connect, for the person signed in who may approve it (ADR-0240): with where it
  // came from, the command that sent it, and whether that is the address the person asks from.
  const restConnectRequest = (
    c: Context<AppEnv>,
    request: ConnectRequestRecord,
  ): RestConnectRequest => ({
    code: request.code,
    agent: request.agent,
    createdAt: request.createdAt.toISOString(),
    expiresAt: request.expiresAt.toISOString(),
    approved: request.approvedAt !== undefined,
    as: request.as,
    from: {
      address: request.clientAddress ?? null,
      country: request.clientPlace?.country ?? null,
      region: request.clientPlace?.region ?? null,
      city: request.clientPlace?.city ?? null,
    },
    command: connectCommandOf(request.userAgent),
    sameAddress: sameAddress(request.clientAddress, c.get("clientAddress")),
  });
  /** The code in the path, as it is written, or nothing for text that is not one. */
  const codeOf = (c: Context<AppEnv>): string | undefined =>
    normalizeConnectCode(c.req.param("code") ?? "");
  /**
   * What asks to connect under the code in the path, for whoever may approve it. A command that
   * asks to be an agent account itself is told to anybody else as that, so that a person who
   * opened its page in a browser of their own reads who is to open it.
   */
  const askingToConnect = async (
    c: Context<AppEnv>,
    person: PersonRecord,
  ): Promise<ConnectRequestRecord | Response> => {
    const code = codeOf(c);
    const asked = code === undefined ? undefined : await connections?.look(code);
    if (asked === undefined) {
      return noSuchConnection(c);
    }
    return mayApprove(person, asked.as)
      ? asked
      : c.json(
          errorBody(
            "connect.agent_account_only",
            "This command asks to sign in as an agent account itself: open its page in a browser signed in as that account. A command of a person's own is run again without --self.",
          ),
          403,
        );
  };

  app.post(REST_ROUTES.connect, tooLarge, async (c) => {
    if (connections === undefined) {
      return signInRequired(c);
    }
    const input = await bodyOf(c, restConnectInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const begun = await connections.begin(input.agent, clientOf(c), input.as);
      // The code is what a person approves: a credential while it lasts, kept out of the log.
      logger.info({ requestId: c.get("requestId") }, "an agent asked to connect");
      const body: RestConnection = {
        code: begun.code,
        url: begun.url,
        secret: begun.secret,
        expiresAt: begun.expiresAt.toISOString(),
        interval: begun.interval,
      };
      return c.json(body, 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post(CLAIM_PATH, tooLarge, async (c) => {
    if (connections === undefined) {
      return signInRequired(c);
    }
    const input = await bodyOf(c, restClaimInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const claim = await connections.claim(input.secret, clientOf(c));
      if (claim === undefined) {
        return noSuchConnection(c);
      }
      if (claim.status === "pending") {
        const body: RestClaim = { status: "pending", expiresAt: claim.expiresAt.toISOString() };
        return c.json(body, 202);
      }
      if (claim.status === "signed_in") {
        // The command is signed in as the account itself (ADR-0084): its session, this once.
        const body: RestClaim = {
          status: "signed_in",
          session: restSession(claim.session),
          secret: claim.secret,
        };
        return c.json(body);
      }
      const body: RestClaim = {
        status: "connected",
        token: restToken(claim.token),
        secret: claim.secret,
      };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get(`${REST_ROUTES.connect}/:code`, async (c) => {
    const person = await signedIn(c);
    if (person instanceof Response) {
      return person;
    }
    const asked = await askingToConnect(c, person);
    return asked instanceof Response ? asked : c.json(restConnectRequest(c, asked));
  });

  app.post(`${REST_ROUTES.connect}/:code/approve`, tooLarge, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    if (connections === undefined || tokens === undefined) {
      return noSuchConnection(c);
    }
    try {
      const asked = await askingToConnect(c, person);
      if (asked instanceof Response) {
        return asked;
      }
      // A connection that asks to be the account itself (ADR-0084) takes no name and no days:
      // the account says "this is me", and the command holds a session, called what the
      // command called itself and kept while it is used.
      if (asked.as === "self") {
        const approved = await connections.approve(asked.code, person, {
          name: asked.agent,
          days: undefined,
        });
        return approved === undefined
          ? noSuchConnection(c)
          : c.json(restConnectRequest(c, approved));
      }
      const input = await bodyOf(c, restTokenInputSchema);
      if (input instanceof Response) {
        return input;
      }
      const approved = await connections.approve(asked.code, person, {
        name: input.name,
        days: tokens.daysOf(input.expiresInDays),
      });
      return approved === undefined ? noSuchConnection(c) : c.json(restConnectRequest(c, approved));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post(`${REST_ROUTES.connect}/:code/deny`, async (c) => {
    const person = await signedInOnOwnPages(c);
    if (person instanceof Response) {
      return person;
    }
    const code = codeOf(c);
    if (code === undefined || connections === undefined || !(await connections.deny(code))) {
      return noSuchConnection(c);
    }
    logger.info({ person: person.id, requestId: c.get("requestId") }, "a connection was denied");
    return c.body(null, 204);
  });

  // The project itself: what it is, and who is listed in it.

  app.get(PROJECT, async (c) => {
    const found = await reading(c);
    return found instanceof Response ? found : c.json(restProject(found.project));
  });

  // What the project's tile at a glance shows (ADR-0105), in one answer read at one moment
  // (ADR-0107): the figures at its head and the rows under them, ordered and cut here, so that
  // the first rows are the first of all and the figures never tell of another moment than the
  // rows. Read by whoever may see the project; one they may not see is not there.
  app.get(`${PROJECT}/glance`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const [taskCounts, inProgress, inReview, goals] = await Promise.all([
      countTasksByState(database, found.scope),
      listGlanceTasks(database, found.scope, "in_progress", GLANCE_ROWS),
      listGlanceTasks(database, found.scope, "in_review", GLANCE_ROWS),
      listGoals(database, found.scope, { open: true, limit: GLANCE_ROWS }),
    ]);
    const body: RestProjectGlance = {
      taskCounts,
      openDecisions: found.project.openDecisions,
      inProgress: { items: inProgress.map(restGlanceTask), total: taskCounts.in_progress },
      inReview: { items: inReview.map(restGlanceTask), total: taskCounts.in_review },
      goals: { items: goals.items.map(restGlanceGoal), total: goals.total },
    };
    return c.json(body);
  });

  app.patch(PROJECT, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const patch = await bodyOf(c, restProjectPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const skillsAddress = addressOf(c, patch.skillsAddress);
    if (skillsAddress instanceof Response) {
      return skillsAddress;
    }
    try {
      const project = await updateProject(database, {
        projectId: found.project.id,
        actor: found.actor,
        person: found.person,
        patch: { ...patch, skillsAddress },
        now: clock.now(),
        packRepositoryOf,
      });
      return c.json(restProject(project));
    } catch (error) {
      return failure(c, error);
    }
  });

  // Archiving a project and restoring it (ADR-0193): an administrator's, themselves or through
  // their agent (ADR-0021), and nobody else's, an owner's neither, since which projects a
  // workspace has is an administrator's to shape (ADR-0045). The one change an archived project
  // takes is its restoring, so neither goes through `changing`. One that stands so already is
  // answered as it is.
  for (const [action, archived] of [
    ["archive", true],
    ["restore", false],
  ] as const) {
    app.post(`${PROJECT}/${action}`, async (c) => {
      const found = await inProject(c, await changingCaller(c));
      if (found instanceof Response) {
        return found;
      }
      if (!archivesProjects(found.person)) {
        return administratorRequired(c);
      }
      try {
        const project = await setProjectArchived(database, {
          projectId: found.project.id,
          actor: found.actor,
          person: found.person,
          archived,
          now: clock.now(),
        });
        logger.info(
          {
            person: found.person.id,
            project: project.id,
            key: project.key,
            requestId: c.get("requestId"),
          },
          archived ? "project archived" : "project restored",
        );
        return c.json(restProject(project));
      } catch (error) {
        return failure(c, error);
      }
    });
  }

  // The project's own image for its mark: set and taken away by an owner; read by whoever may
  // see the project.
  app.post(`${PROJECT}/icon`, FILE_FORM.declared, iconFormTooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const sent = await filePartOf(c);
    if (sent instanceof Response) {
      return sent;
    }
    if (sent.part.size > MAX_PROJECT_ICON_BYTES) {
      return iconTooLarge(c);
    }
    const bytes = new Uint8Array(await sent.part.arrayBuffer());
    const contentType = imageTypeOf(bytes);
    if (contentType === undefined) {
      return c.json(
        errorBody(
          "project.invalid_icon",
          "file: the image must be a PNG, a JPEG, a GIF or a WebP.",
        ),
        400,
      );
    }
    try {
      const kept = await keepHandedIn(blobs, keptBytesOf(bytes), clock.now());
      const project = await setProjectIcon(database, {
        projectId: found.project.id,
        actor: found.actor,
        person: found.person,
        icon: { sha256: kept.sha256, contentType },
        now: clock.now(),
      });
      return c.json(restProject(project));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${PROJECT}/icon`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    try {
      const project = await setProjectIcon(database, {
        projectId: found.project.id,
        actor: found.actor,
        person: found.person,
        icon: undefined,
        now: clock.now(),
      });
      return c.json(restProject(project));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The image's bytes, kept by their hash: a browser keeps them for a day, and asks again by the hash.
  app.get(`${PROJECT}/icon`, takes(previewQuery), async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const { icon } = found.project;
    if (icon === undefined) {
      return notFound(c, "project.no_icon", "The project has no image.");
    }
    const tag = `"${icon.sha256}"`;
    c.header("etag", tag);
    // The address carries the hash, so a browser's copy is good as long as it is kept.
    c.header("cache-control", "private, max-age=86400, immutable");
    if (c.req.header("if-none-match") === tag) {
      return c.body(null, 304);
    }
    return serveFile(
      c,
      {
        name: `icon.${ICON_EXTENSIONS[icon.contentType]}`,
        contentType: icon.contentType,
        sha256: icon.sha256,
      },
      { project: found.project.id },
      found.person.id,
    );
  });

  app.get(`${PROJECT}/members`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const body: RestMembers = {
      items: (await listMembers(database, found.project)).map(restMember),
    };
    return c.json(body);
  });

  app.post(`${PROJECT}/members`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restMemberInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const member = await addMember(database, {
        ...found.scope,
        actor: found.actor,
        personId: input.personId,
        role: input.role ?? "member",
        now: clock.now(),
      });
      logger.info(
        {
          person: found.person.id,
          project: found.project.id,
          subject: member.person.id,
          role: member.role,
          requestId: c.get("requestId"),
        },
        "member added",
      );
      return c.json(restMember(member), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.patch(`${PROJECT}/members/:personId`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const patch = await bodyOf(c, restMemberPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const personId = c.req.param("personId");
    if (!UUID.test(personId)) {
      return notFound(c, "member.not_found", "The person is not listed in the project.");
    }
    try {
      const member = await updateMember(database, {
        ...found.scope,
        actor: found.actor,
        personId,
        role: patch.role,
        now: clock.now(),
      });
      return c.json(restMember(member));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${PROJECT}/members/:personId`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const personId = c.req.param("personId");
    if (!UUID.test(personId)) {
      return notFound(c, "member.not_found", "The person is not listed in the project.");
    }
    try {
      await removeMember(database, {
        ...found.scope,
        actor: found.actor,
        personId,
        now: clock.now(),
      });
      logger.info(
        {
          person: found.person.id,
          project: found.project.id,
          subject: personId,
          requestId: c.get("requestId"),
        },
        "member removed",
      );
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  // The board of the project.

  /**
   * The number of the project's last event that a listing is no older than, where it was asked
   * for (ADR-0317), and nothing where it was not. Taken before the listing is read: what
   * happens meanwhile is read once more, and nothing is passed over.
   */
  const currentTo = async (
    c: Context<AppEnv>,
    scope: Scope,
    asked: { readonly through?: "true" | "false" | undefined },
  ): Promise<{ readonly through?: number } | Response> => {
    if (asked.through !== "true") {
      return {};
    }
    const end = await settledEnd(database, "console");
    return end === undefined
      ? feedUnsettled(c)
      : { through: await latestEventOf(database, scope, end) };
  };

  app.get(`${PROJECT}/tasks`, takes(tasksQuery), async (c) => {
    const query = askedOf(c, tasksQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const current = await currentTo(c, found.scope, query.data);
    if (current instanceof Response) {
      return current;
    }
    const { items, more, total } = await listTasks(database, found.scope, {
      state: query.data.state,
      open: query.data.open === undefined ? undefined : query.data.open === "true",
      category: query.data.category,
      goalId: query.data.goal,
      workerId: query.data.worker,
      unassigned: query.data.unassigned === "true",
      dueBy: query.data.dueBy,
      query: query.data.q,
      archived: query.data.archived === "true",
      before: query.data.before,
      limit: query.data.limit,
      offset: query.data.offset,
    });
    const said = { more, total, ...current };
    // The brief form: without the bodies, which a listing does not show and which weigh more
    // than everything else of a page together.
    if (query.data.brief === "true") {
      const brief: RestTaskBriefs = {
        items: items.map(restTaskBrief),
        ...said,
      };
      return c.json(brief);
    }
    const body: RestTasks = { items: items.map(restTask), ...said };
    return c.json(body);
  });

  app.post(`${PROJECT}/tasks`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restTaskInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const task = await createTask(database, {
        scope: found.scope,
        limit: quotas.tasksPerProject,
        actor: found.actor,
        task: {
          ...input,
          links: input.links?.map((link) => ({ url: link.url, label: link.label ?? null })),
        },
        now: clock.now(),
      });
      logger.info(
        { person: found.person.id, task: task.id, requestId: c.get("requestId") },
        "task created",
      );
      return c.json(restTask(task), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  /** One task, by its id or by its number: the pages hold ids, people and their agents say numbers. */
  const taskOf = (scope: Scope, ref: string) =>
    UUID.test(ref)
      ? getTask(database, scope, ref)
      : TASK_NUMBER.test(ref)
        ? findTaskByNumber(database, scope, Number(ref))
        : Promise.resolve(undefined);

  app.get(`${PROJECT}/tasks/:id`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    // An agent account is told whose word the task is, and whether they supervise it (ADR-0260):
    // whoever sees the project may have written it and given it to the account.
    const { person } = found;
    const saidBy =
      person.kind === "agent"
        ? await saidByOf(
            database,
            { id: task.id, workers: task.workers.map((worker) => worker.id) },
            person.id,
            restPerson,
          )
        : undefined;
    return c.json({ ...restTask(task), ...(saidBy === undefined ? {} : { saidBy }) });
  });

  /**
   * Whether a task tells a member anything where they chose nothing of it (ADR-0157): by what
   * they are to it and what they have on, as `taskToldByDefault` reads it.
   */
  const toldByDefault = async (person: PersonRecord, task: TaskRecord): Promise<boolean> =>
    taskToldByDefault({
      settings: notificationSettingsOf(
        person.kind === "agent" ? "agent" : "person",
        await chosenNotificationsOf(database, person.id),
      ),
      owner: task.owner.id === person.id,
      worker: task.workers.some((worker) => worker.id === person.id),
      reviewer: task.reviewer?.id === person.id,
      projectId: task.projectId,
    });

  // Whether one task tells the asker anything (ADR-0157): on where their settings tell them of
  // it and they did not turn it off, or where they turned it on themselves, which tells them
  // of everything on it. Anyone who may see the task, by its id or its number.
  app.get(`${PROJECT}/tasks/:id/follow`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    const usual = await toldByDefault(found.person, task);
    const chosen = await followOf(database, task.id, found.person.id);
    const body: RestTaskFollow = {
      on: taskTold(chosen, usual),
      usual,
      all: chosen === "following",
    };
    return c.json(body);
  });

  app.put(`${PROJECT}/tasks/:id/follow`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restTaskFollowInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    // Kept only where it is not what their settings say already: a task turned off and on
    // again is told as it was before, by their kinds.
    const usual = await toldByDefault(found.person, task);
    const kept = taskFollowToKeep(input.on, usual);
    await setFollow(database, {
      taskId: task.id,
      personId: found.person.id,
      state: kept,
      now: clock.now(),
    });
    const body: RestTaskFollow = { on: input.on, usual, all: kept === "following" };
    return c.json(body);
  });

  app.patch(`${PROJECT}/tasks/:id`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const patch = await bodyOf(c, restTaskPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchTask(c);
    }
    try {
      const task = await updateTask(database, {
        scope: found.scope,
        actor: found.actor,
        taskId: id,
        patch: {
          ...patch,
          links: patch.links?.map((link) => ({ url: link.url, label: link.label ?? null })),
        },
        now: clock.now(),
      });
      return c.json(restTask(task));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The verdict on a task that is up for review (ADR-0215), by whoever may change its state:
  // the words written as a comment of theirs and the task moved, to done or back to ready, in
  // one transaction. The task by its id or its number. One request, one telling.
  app.post(`${PROJECT}/tasks/:id/verdict`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restVerdictInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    try {
      const given = await giveVerdict(database, {
        scope: found.scope,
        actor: found.actor,
        taskId: task.id,
        verdict: input.verdict,
        words: input.words,
        commentLimit: MAX_COMMENTS_PER_TASK,
        now: clock.now(),
      });
      const body: RestVerdict = {
        task: restTask(given.task),
        comment: given.comment === undefined ? null : restComment(given.comment),
      };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  // Putting a task away (ADR-0029): whatever its state, by whoever may work in the project, and
  // back again the same way; every closed task of a goal at once, by an owner. A task put away is
  // out of the listings, the board and the calendar, and open by its id or its number still.
  const archiving = async (c: Context<AppEnv>, archive: boolean): Promise<Response> => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    // The helper is not bound to a route, so the parameter may be missing to the types; it is not.
    const id = c.req.param("id") ?? "";
    if (!UUID.test(id)) {
      return noSuchTask(c);
    }
    const input = { scope: found.scope, actor: found.actor, taskId: id, now: clock.now() };
    try {
      const task = archive
        ? await archiveTask(database, input)
        : await restoreTask(database, input);
      return c.json(restTask(task));
    } catch (error) {
      return failure(c, error);
    }
  };
  app.post(`${PROJECT}/tasks/archive`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restArchiveTasksInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const archived = await archiveTasksOfGoal(database, {
        scope: found.scope,
        actor: found.actor,
        goalId: input.goalId,
        now: clock.now(),
      });
      const body: RestArchivedTasks = { archived };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });
  app.post(`${PROJECT}/tasks/:id/archive`, (c) => archiving(c, true));
  app.post(`${PROJECT}/tasks/:id/restore`, (c) => archiving(c, false));

  // The discussion on a task (ADR-0024), oldest first and whole; the task by its id or its number.
  app.get(`${PROJECT}/tasks/:id/comments`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    const items = await listComments(database, found.scope, task.id);
    const body: RestComments = { items: items.map(restComment) };
    return c.json(body);
  });

  // A word in the discussion, with the files put in it: as JSON, the body alone; as a form,
  // the part `body` and the parts `file`, whose bytes go to the blob store under their hash
  // once the whole form has been read and found good. One request, one comment, one event.
  app.post(`${PROJECT}/tasks/:id/comments`, COMMENT_FORM.declared, commentTooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const task = await taskOf(found.scope, c.req.param("id"));
    if (task === undefined) {
      return noSuchTask(c);
    }
    let body: string;
    let sent: readonly FilePart[];
    if (isForm(c)) {
      const parts = await commentPartsOf(c);
      if (parts instanceof Response) {
        return parts;
      }
      body = parts.body;
      sent = parts.files;
    } else {
      const input = await bodyOf(c, restCommentInputSchema);
      if (input instanceof Response) {
        return input;
      }
      body = input.body;
      sent = [];
    }
    try {
      const written = await keepFiles(found.scope, sent, (files) =>
        writeComment(database, {
          scope: found.scope,
          actor: found.actor,
          taskId: task.id,
          body,
          files,
          limit: MAX_COMMENTS_PER_TASK,
          fileLimit: MAX_FILES_PER_COMMENT,
          now: clock.now(),
        }),
      );
      return c.json(restComment(written), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get(`${PROJECT}/decisions`, takes(decisionsQuery), async (c) => {
    const query = askedOf(c, decisionsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const current = await currentTo(c, found.scope, query.data);
    if (current instanceof Response) {
      return current;
    }
    const page = await listDecisions(database, found.scope, {
      open: query.data.open === undefined ? undefined : query.data.open === "true",
      taskId: query.data.task,
      limit: query.data.limit,
      offset: query.data.offset,
    });
    const mayAnswer = await answersOfCosts(database, found.person.id, page.items);
    const body: RestDecisions = {
      items: page.items.map((decision) => restDecision(decision, mayAnswer(decision))),
      more: page.more,
      total: page.total,
      ...current,
    };
    return c.json(body);
  });

  // A decision as JSON, or, with the files put on it (ADR-0055), as one form: one request, one
  // decision, one event, and no byte kept before the whole form was found good.
  app.post(`${PROJECT}/decisions`, DECISION_FORM.declared, decisionTooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    let input: RestDecisionInput;
    let sent: readonly FilePart[];
    if (isForm(c)) {
      const parts = await decisionPartsOf(c);
      if (parts instanceof Response) {
        return parts;
      }
      input = parts.input;
      sent = parts.files;
    } else {
      const parsed = await bodyOf(c, restDecisionInputSchema);
      if (parsed instanceof Response) {
        return parsed;
      }
      input = parsed;
      sent = [];
    }
    if (input.cost !== undefined && found.person.kind !== "agent") {
      return invalid(
        c,
        "cost: is what an agent account may not do on its own word. What a person's own agent costs is theirs: ask it without.",
      );
    }
    const fromRun = input.runId !== undefined && input.runId !== null;
    try {
      const decision = await keepFiles(found.scope, sent, (files) =>
        raiseDecision(database, {
          scope: found.scope,
          limit: quotas.decisionsPerProject,
          actor: found.actor,
          decision: {
            question: input.question,
            body: input.body,
            options: input.options,
            // Raised from a run, the decision is about the run's task and nothing else.
            taskId: fromRun ? undefined : input.taskId,
            runId: fromRun ? (input.runId ?? undefined) : undefined,
            deciderId: input.deciderId,
            deciderIds: input.deciderIds,
            cost: input.cost,
            files,
          },
          now: clock.now(),
        }),
      );
      logger.info(
        {
          person: found.person.id,
          decision: decision.id,
          run: decision.run?.id,
          requestId: c.get("requestId"),
        },
        "decision raised",
      );
      return c.json(await decisionTo(found.person, decision), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  // One decision; with `wait`, the request is held while the decision waits, up to what the
  // server allows, so that an agent learns the answer without asking again and again.
  app.get(`${PROJECT}/decisions/:id`, takes(decisionQuery), async (c) => {
    const query = askedOf(c, decisionQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    const waitMs = Math.min(query.data.wait * 1000, agents.waitMs);
    const decision = await waitForAnswer(found.scope, id, waitMs);
    if (decision === undefined) {
      return noSuchDecision(c);
    }
    if (waitMs > 0) {
      // Asked again once the wait ends (ADR-0077), as at the decision's own address: whoever
      // was taken out of the project or out of the workspace meanwhile is told nothing of the
      // answer.
      const still = await reading(c);
      if (still instanceof Response) {
        return still;
      }
    }
    return c.json(await decisionTo(found.person, decision));
  });

  // The record of a decision grows, by anyone who works in the project: its context until it is
  // answered, but for one with a cost, and what followed.
  app.patch(`${PROJECT}/decisions/:id`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const patch = await bodyOf(c, restDecisionPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    try {
      const decision = await updateDecision(database, {
        scope: found.scope,
        actor: found.actor,
        decisionId: id,
        patch,
        now: clock.now(),
      });
      return c.json(await decisionTo(found.person, decision));
    } catch (error) {
      return notAnswered(c, found.person, error);
    }
  });

  // Whom a decision that waits is for, said anew (ADR-0096) by anyone who works in the project,
  // as its answer is: the people named take the place of those it was for.
  app.put(`${PROJECT}/decisions/:id/deciders`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restDecisionDecidersSchema);
    if (input instanceof Response) {
      return input;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    try {
      const decision = await addressDecision(database, {
        scope: found.scope,
        actor: found.actor,
        decisionId: id,
        deciderIds: input.deciderIds,
        now: clock.now(),
      });
      logger.info(
        { person: found.person.id, decision: decision.id, requestId: c.get("requestId") },
        "decision addressed anew",
      );
      return c.json(await decisionTo(found.person, decision));
    } catch (error) {
      return notAnswered(c, found.person, error);
    }
  });

  app.post(`${PROJECT}/decisions/:id/answer`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restAnswerInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchDecision(c);
    }
    try {
      const decision = await answerDecision(database, {
        scope: found.scope,
        actor: found.actor,
        decisionId: id,
        option: input.option,
        own: input.own,
        note: input.note,
        by: input.by,
        revision: input.revision,
        now: clock.now(),
      });
      logger.info(
        { person: found.person.id, decision: decision.id, requestId: c.get("requestId") },
        "decision answered",
      );
      return c.json(await decisionTo(found.person, decision));
    } catch (error) {
      return notAnswered(c, found.person, error);
    }
  });

  // The runs: agents at work, and what they did. An agent writes them as its person, with its
  // token; a person reads them, and gives up on one that will not come back.
  app.get(`${PROJECT}/runs`, takes(runsQuery), async (c) => {
    const query = askedOf(c, runsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const mine = query.data.mine === "true";
    const page = await listRuns(database, found.scope, {
      taskId: query.data.task,
      open: query.data.open === undefined ? undefined : query.data.open === "true",
      // An agent's own runs are the ones begun with its token; a person's, the ones for them.
      tokenId: mine && found.token !== undefined ? found.token.id : undefined,
      // `person` is whose they are whatever token asks: a member's across their agents.
      personId: mine && found.token === undefined ? found.person.id : query.data.person,
      brief: query.data.brief === "true",
      limit: query.data.limit,
      offset: query.data.offset,
    });
    // The brief form: without the reports, which are counted and never read.
    if (query.data.brief === "true") {
      const brief: RestRunBriefs = { items: page.items.map(restRunBrief), more: page.more };
      return c.json(brief);
    }
    const body: RestRuns = { items: page.items.map(restRun), more: page.more };
    return c.json(body);
  });

  app.post(`${PROJECT}/runs`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restRunInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const { person, token } = found;
    try {
      // An agent account's command works inside the session its runner keeps: the run names it,
      // so that what the agent did for the task is read in its transcript (ADR-0086).
      const session =
        person.kind === "agent" && found.command !== undefined
          ? await openSessionOf(database, person.id)
          : undefined;
      const run = await startRun(database, {
        scope: found.scope,
        limit: quotas.runsPerTask,
        actor: found.actor,
        tokenId: token?.id,
        sessionId: session?.id,
        taskId: input.taskId,
        // What people see at work: what the agent says it is, else what its person called the
        // token, else what the command signed in as the account called itself.
        agent: input.agent ?? token?.name ?? found.command?.name ?? person.login,
        now: clock.now(),
      });
      logger.info(
        { person: person.id, run: run.id, task: run.taskId, requestId: c.get("requestId") },
        "run started",
      );
      return c.json(restRun(run), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get(`${PROJECT}/runs/:id`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id");
    const run = UUID.test(id) ? await getRun(database, found.scope, id) : undefined;
    return run === undefined ? noSuchRun(c) : c.json(restRun(run));
  });

  app.post(`${PROJECT}/runs/:id/reports`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restReportInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchRun(c);
    }
    try {
      const run = await addReport(database, {
        scope: found.scope,
        actor: found.actor,
        runId: id,
        body: input.body,
        limit: MAX_REPORTS_PER_RUN,
        now: clock.now(),
      });
      return c.json(restRun(run), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post(`${PROJECT}/runs/:id/artifacts`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restArtifactInputSchema);
    if (input instanceof Response) {
      return input;
    }
    // A link is over https. Over plain http, only an address of this console itself: a
    // console on one machine is served so, and a page of it is as safe to open as the page
    // the link is read on. Anything else over http is refused, in words that say which.
    if (new URL(input.url).protocol !== "https:" && !ofThisConsole(input.url)) {
      return invalid(
        c,
        "url: a link is over https; over http, only an address of this console is taken",
      );
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchRun(c);
    }
    try {
      const run = await addArtifact(database, {
        scope: found.scope,
        actor: found.actor,
        runId: id,
        handedIn: { kind: "link", url: input.url },
        label: input.label,
        limit: MAX_ARTIFACTS_PER_RUN,
        now: clock.now(),
      });
      return c.json(restRun(run), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  // A file handed in, as the parts of a form: the bytes go to the blob store under their hash,
  // the rest to the run. The run is looked at before the bytes are kept, so that a file sent to
  // another's run or to one that is over costs nothing, and again under the lock.
  app.post(`${PROJECT}/runs/:id/files`, FILE_FORM.declared, formTooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchRun(c);
    }
    const sent = await filePartOf(c);
    if (sent instanceof Response) {
      return sent;
    }
    const run = await getRun(database, found.scope, id);
    if (run === undefined) {
      return noSuchRun(c);
    }
    if (run.person.id !== found.person.id) {
      return failure(c, new RunError("run.not_yours"));
    }
    if (!OPEN_RUN_STATUSES.includes(run.status)) {
      return failure(c, new RunError("run.over"));
    }
    try {
      const written = await keepFile(found.scope, sent, (file) =>
        addArtifact(database, {
          scope: found.scope,
          actor: found.actor,
          runId: id,
          handedIn: { kind: "file", file },
          label: sent.label,
          limit: MAX_ARTIFACTS_PER_RUN,
          now: clock.now(),
        }),
      );
      return c.json(restRun(written), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  // The bytes of a file of the project, whichever way it came: handed in by a run, put in a
  // comment or on a decision, or attached to a page; one address for all of them, for whoever
  // may see the project.
  app.get(`${PROJECT}/files/:id`, takes(previewQuery), async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchFile(c);
    }
    const artifact = await findArtifact(database, found.scope, id);
    if (artifact?.file !== undefined) {
      return serveFile(c, artifact.file, { artifact: artifact.id }, found.person.id);
    }
    const commented = await findCommentFile(database, found.scope, id);
    if (commented !== undefined) {
      return serveFile(c, commented.file, { commentFile: commented.id }, found.person.id);
    }
    const decided = await findDecisionFile(database, found.scope, id);
    if (decided !== undefined) {
      return serveFile(c, decided.file, { decisionFile: decided.id }, found.person.id);
    }
    const attached = await findDocumentFileById(database, found.scope, id);
    if (attached !== undefined) {
      return serveFile(c, attached.file, { documentFile: attached.id }, found.person.id);
    }
    return noSuchFile(c);
  });

  app.post(`${PROJECT}/runs/:id/end`, tooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restRunEndInputSchema);
    if (input instanceof Response) {
      return input;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchRun(c);
    }
    const { person } = found;
    try {
      const run = await endRun(database, {
        scope: found.scope,
        actor: found.actor,
        runId: id,
        status: input.status,
        summary: input.summary,
        // Giving up on anyone's run is an owner's doing, themselves or through their agent;
        // a run is finished or failed only by its own person.
        anyone: input.status === "abandoned" && found.project.role === "owner",
        now: clock.now(),
      });
      logger.info(
        { person: person.id, run: run.id, status: run.status, requestId: c.get("requestId") },
        "run ended",
      );
      return c.json(restRun(run));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The roadmap (ADR-0019): the project's goals, read by whoever may see it, set by an owner.
  app.get(`${PROJECT}/goals`, takes(goalsQuery), async (c) => {
    const query = askedOf(c, goalsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const current = await currentTo(c, found.scope, query.data);
    if (current instanceof Response) {
      return current;
    }
    const page = await listGoals(database, found.scope, {
      state: query.data.state,
      open: query.data.open === undefined ? undefined : query.data.open === "true",
      category: query.data.category,
      query: query.data.q,
      limit: query.data.limit,
      offset: query.data.offset,
    });
    const body: RestGoals = {
      items: page.items.map(restGoal),
      more: page.more,
      total: page.total,
      ...current,
    };
    return c.json(body);
  });

  app.post(`${PROJECT}/goals`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restGoalInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const goal = await createGoal(database, {
        scope: found.scope,
        limit: quotas.goalsPerProject,
        actor: found.actor,
        goal: input,
        now: clock.now(),
      });
      logger.info(
        { person: found.person.id, goal: goal.id, requestId: c.get("requestId") },
        "goal created",
      );
      return c.json(restGoal(goal), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get(`${PROJECT}/goals/:id`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const id = c.req.param("id");
    const goal = UUID.test(id) ? await getGoal(database, found.scope, id) : undefined;
    return goal === undefined ? noSuchGoal(c) : c.json(restGoal(goal));
  });

  app.patch(`${PROJECT}/goals/:id`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const patch = await bodyOf(c, restGoalPatchSchema);
    if (patch instanceof Response) {
      return patch;
    }
    const id = c.req.param("id");
    if (!UUID.test(id)) {
      return noSuchGoal(c);
    }
    try {
      const goal = await updateGoal(database, {
        scope: found.scope,
        actor: found.actor,
        goalId: id,
        patch,
        now: clock.now(),
      });
      return c.json(restGoal(goal));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The project's pack (ADR-0028): its skills as the SkillCDN deployment serves them at the
  // project's address, or the organization's; one skill whole; a file of it. A private pack is
  // read with the pack token the project holds, sealed in its row and shown to nobody; a read
  // is logged, never what it read.
  // The token a pack is read with: the project's own; else, for a project that reads the
  // organization's pack, the workspace's (ADR-0036); nothing for a pack that needs none.
  const packTokenFor = async (project: ProjectRecord): Promise<string | undefined> => {
    if (secrets === undefined) {
      return undefined;
    }
    if (project.packToken !== undefined) {
      return secrets.open("pack-token", project.packToken.sealed);
    }
    if (project.skillsAddress !== undefined) {
      return undefined;
    }
    const held = await readWorkspacePackToken(database, project.workspaceId);
    return held === undefined ? undefined : secrets.open("pack-token", held.sealed);
  };
  /**
   * A pack a request reads: whose it is to read, where it is and with what, and what the log
   * says of it. A project's pack is read by whoever may see the project; the organization's,
   * where no project is named, by every member of the workspace (ADR-0113).
   */
  interface PackAsked {
    readonly person: PersonRecord;
    /** The project's own address; nothing for the organization's pack. */
    readonly address: string | undefined;
    /** The token the pack is read with, opened; nothing for a pack that needs none. */
    readonly token: string | undefined;
    /** The project the read was asked in, for the log; nothing for the organization's pack. */
    readonly project: string | undefined;
    /** The route the reads are under, which an outline names for its tables and its code. */
    readonly root: string;
  }
  const projectPack = async (c: Context<AppEnv>): Promise<PackAsked | Response> => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    return {
      person: found.person,
      address: found.project.skillsAddress,
      token: await packTokenFor(found.project),
      project: found.project.key,
      root: projectPath(found.project.key, "skills"),
    };
  };
  // The organization's pack, for a command in a directory that names no project (ADR-0113): a
  // desk, or a folder a repository is about to be made in. Every member of the workspace reads
  // it, as every member reads the workspace's rules; someone who is out, and nobody, do not.
  const workspacePack = async (c: Context<AppEnv>): Promise<PackAsked | Response> => {
    const caller = await askingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    const held =
      secrets === undefined
        ? undefined
        : await readWorkspacePackToken(database, caller.person.workspaceId);
    return {
      person: caller.person,
      address: undefined,
      token:
        held === undefined || secrets === undefined
          ? undefined
          : secrets.open("pack-token", held.sealed),
      project: undefined,
      root: REST_ROUTES.workspaceSkills,
    };
  };
  /** The reads of a pack under `root`, one set of handlers for a project's pack and the organization's. */
  const packRoutes = (
    root: string,
    asked: (c: Context<AppEnv>) => Promise<PackAsked | Response>,
  ): void => {
    /** What every read is logged with: who read which path of which pack, never what was read. */
    const logged = (
      c: Context<AppEnv>,
      pack: PackAsked,
      body: { readonly address: string | null; readonly status: string },
      at: string,
    ) => ({
      person: pack.person.id,
      ...(pack.project === undefined ? {} : { project: pack.project }),
      address: body.address,
      path: at,
      status: body.status,
      requestId: c.get("requestId"),
    });
    app.get(root, async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const body: RestSkills = await skills.read(pack.address, pack.token);
      return c.json(body);
    });
    app.get(`${root}/one`, takes(skillQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, skillQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      const body: RestSkillLoad = await skills.load(
        pack.address,
        query.data.path,
        query.data.cursor,
        pack.token,
      );
      logger.info(logged(c, pack, body, query.data.path), "a skill of the pack was read");
      return c.json(body);
    });
    app.get(`${root}/file`, takes(fileQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, fileQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      const body: RestSkillFile = await skills.file(pack.address, query.data, pack.token);
      logger.info(logged(c, pack, body, query.data.path), "a file of the pack was read");
      return c.json(body);
    });

    app.get(`${root}/browse`, takes(browseQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, browseQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      // A document's outline names the two reads below for its tables and its code blocks.
      const body: RestSkillBrowse = await skills.browse(
        pack.address,
        query.data,
        pack.token,
        (read, at) => `${pack.root}/${read}?path=${encodeURIComponent(at)}`,
      );
      logger.info(logged(c, pack, body, query.data.path ?? ""), "a folder of the pack was browsed");
      return c.json(body);
    });
    app.get(`${root}/find`, takes(findQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, findQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      const body: RestSkillFind = await skills.find(pack.address, query.data, pack.token);
      // The words searched for are the agent's own and stay out of the log; the folder and the outcome go in.
      logger.info(logged(c, pack, body, query.data.path ?? ""), "the pack was searched");
      return c.json(body);
    });

    // The tables and the fenced code blocks of the pack's documents as data (ADR-0100): a page of
    // them as the pack answers it, read with the token the other reads are read with, so that a
    // table is taken whole by a program and never copied out of a document by a model.
    app.get(`${root}/rows`, takes(rowsQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, rowsQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      const body: RestSkillRows = await skills.rows(pack.address, query.data, pack.token);
      logger.info(
        logged(c, pack, body, query.data.path ?? ""),
        "the tables of the pack were read as data",
      );
      return c.json(body);
    });
    app.get(`${root}/code`, takes(codeQuerySchema), async (c) => {
      const pack = await asked(c);
      if (pack instanceof Response) {
        return pack;
      }
      const query = askedOf(c, codeQuerySchema);
      if (!query.success) {
        return c.json(errorBody("request.invalid", `query: ${query.error.message}`), 400);
      }
      const body: RestSkillCode = await skills.code(pack.address, query.data, pack.token);
      logger.info(
        logged(c, pack, body, query.data.path ?? ""),
        "the code blocks of the pack were read as data",
      );
      return c.json(body);
    });
  };
  packRoutes(`${PROJECT}/skills`, projectPack);
  packRoutes(REST_ROUTES.workspaceSkills, workspacePack);

  // The pack token (ADR-0028): set by an owner from a token a person made at the deployment, tried
  // there once, kept sealed, and answered as nothing but the day it was set.
  app.put(`${PROJECT}/pack-token`, tooLarge, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    const input = await bodyOf(c, restPackTokenInputSchema);
    if (input instanceof Response) {
      return input;
    }
    // Where the console has no secret nobody signs in, and no request comes this far.
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const tried = await skills.read(found.project.skillsAddress, input.token);
    if (
      tried.status === "none" ||
      tried.status === "not_found" ||
      tried.status === "token_invalid"
    ) {
      return c.json(
        errorBody(
          "project.pack_token_refused",
          tried.status === "none"
            ? "The project names no pack to read with the token."
            : "The deployment does not serve the pack to this token.",
        ),
        400,
      );
    }
    if (tried.status === "unavailable") {
      return c.json(
        errorBody(
          "skills.unavailable",
          "The SkillCDN deployment could not be reached; try again later.",
        ),
        503,
      );
    }
    try {
      const project = await setPackToken(database, {
        projectId: found.project.id,
        actor: found.actor,
        person: found.person,
        sealed: secrets.seal("pack-token", input.token),
        now: clock.now(),
        triedAt: { address: found.project.skillsAddress ?? null, repositoryOf: packRepositoryOf },
      });
      if (project === undefined) {
        return c.json(
          errorBody(
            "project.pack_token_refused",
            "The project came to name another repository while the token was tried: try it again.",
          ),
          400,
        );
      }
      return c.json(restProject(project));
    } catch (error) {
      return failure(c, error);
    }
  });
  app.delete(`${PROJECT}/pack-token`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    try {
      const project = await setPackToken(database, {
        projectId: found.project.id,
        actor: found.actor,
        person: found.person,
        sealed: undefined,
        now: clock.now(),
      });
      if (project === undefined) {
        throw new Error("a pack token taken away answered no project");
      }
      return c.json(restProject(project));
    } catch (error) {
      return failure(c, error);
    }
  });

  // A private pack connected with a code a person approves (ADR-0036): the console asks the
  // deployment to connect, as the skillcdn command does, shows the owner the code and the page,
  // and claims the pack token once the person approved there. The deployment's secret is kept
  // sealed while the request stands, the token sealed on the project once claimed, and neither
  // is answered or logged.
  const connectRefused = (c: Context<AppEnv>, message: string): Response =>
    c.json(errorBody("project.pack_connect_refused", message), 400);
  /**
   * What the console calls itself at the deployment, shown to the person who approves there:
   * the workspace's name, and Console after it once, since a workspace is conventionally
   * named `<Organization> Console` already.
   */
  const consoleAgentName = (name: string): string => {
    const trimmed = name.trim();
    const lower = trimmed.toLowerCase();
    const named =
      lower === "console" || lower.endsWith(" console") ? trimmed : `${trimmed} Console`;
    return named.slice(0, CONNECT_AGENT_MAX_LENGTH);
  };
  const deploymentAway = (c: Context<AppEnv>): Response =>
    c.json(
      errorBody(
        "skills.unavailable",
        "The SkillCDN deployment could not be reached; try again later.",
      ),
      503,
    );
  const isAway = (error: PackError): boolean =>
    error.code === "network" || error.code === "invalid_response";
  const pendingOf = (row: PackConnectRecord): Extract<RestPackConnect, { status: "pending" }> => ({
    status: "pending",
    code: row.code,
    url: row.url,
    expiresAt: row.expiresAt.toISOString(),
    intervalSeconds: row.intervalSeconds,
  });
  /** Reading how the connection stands, or giving it up, is an owner's, as beginning it is. */
  const owningRead = async (c: Context<AppEnv>): Promise<InProject | Response> => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    return found.project.role === "owner" ? found : ownerRequired(c);
  };

  app.post(`${PROJECT}/pack-token/connect`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const address = skills.addressOf(found.project.skillsAddress);
    if (address === undefined) {
      return connectRefused(c, "The project names no pack to connect.");
    }
    if (address.host === LOCAL_HOST_KEY) {
      return connectRefused(c, "A pack on the console's machine is read with no token.");
    }
    const { name } = await readWorkspaceSettings(database, (await workspace()).id);
    let started: RestConnectStarted;
    try {
      started = await packConnector.connect(address, consoleAgentName(name));
    } catch (error) {
      if (error instanceof PackError) {
        return isAway(error) ? deploymentAway(c) : connectRefused(c, error.message);
      }
      throw error;
    }
    const row = await startPackConnect(database, {
      holder: { project: found.project.id },
      address: formatAddress(address),
      code: started.code,
      url: started.url,
      sealedSecret: secrets.seal("pack-connect", started.secret),
      intervalSeconds: started.intervalSeconds,
      startedById: found.person.id,
      expiresAt: new Date(started.expiresAt),
      now: clock.now(),
    });
    logger.info(
      {
        person: found.person.id,
        project: found.project.id,
        address: row.address,
        requestId: c.get("requestId"),
      },
      "pack connect begun",
    );
    const body: RestPackConnectStarted = {
      code: row.code,
      url: row.url,
      expiresAt: row.expiresAt.toISOString(),
      intervalSeconds: row.intervalSeconds,
    };
    return c.json(body, 201);
  });

  // Reading how the connection stands changes nothing (ADR-0046): a GET the browser follows
  // from anywhere carries the session, so it is not what claims the token.
  app.get(`${PROJECT}/pack-token/connect`, async (c) => {
    const found = await owningRead(c);
    if (found instanceof Response) {
      return found;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const row = await readPackConnect(database, { project: found.project.id });
    const body: RestPackConnect =
      row === undefined
        ? { status: "none" }
        : row.expiresAt.getTime() <= clock.now().getTime()
          ? { status: "ended", reason: "expired" }
          : pendingOf(row);
    return c.json(body);
  });

  // The claim is a request of its own, from the console's own pages or with a token (ADR-0046):
  // the console asks the deployment, and keeps the token once the person approved.
  app.post(`${PROJECT}/pack-token/connect/claim`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const row = await readPackConnect(database, { project: found.project.id });
    if (row === undefined) {
      const body: RestPackConnect = { status: "none" };
      return c.json(body);
    }
    const now = clock.now();
    const ended = async (reason: "expired" | "declined" | "refused") => {
      await endPackConnect(database, { project: found.project.id });
      const body: RestPackConnect = { status: "ended", reason };
      return c.json(body);
    };
    if (row.expiresAt.getTime() <= now.getTime()) {
      return ended("expired");
    }
    const secret = secrets.open("pack-connect", row.sealedSecret);
    if (secret === undefined) {
      return ended("refused");
    }
    let claim: RestConnectClaimed;
    try {
      claim = await packConnector.claim(secret);
    } catch (error) {
      if (error instanceof PackError) {
        if (isAway(error)) {
          return deploymentAway(c);
        }
        return ended(error.code === "connect.not_found" ? "declined" : "refused");
      }
      throw error;
    }
    if (claim.status === "pending") {
      return c.json(pendingOf(row));
    }
    // Kept with the connection's end, in one step: a connection given up meanwhile, or ended
    // by an address that names another repository, keeps no token (ADR-0028).
    const project = await setPackToken(database, {
      projectId: found.project.id,
      actor: found.actor,
      person: found.person,
      sealed: secrets.seal("pack-token", claim.token),
      now,
      claimedBy: row.sealedSecret,
    });
    if (project === undefined) {
      const body: RestPackConnect = { status: "ended", reason: "refused" };
      return c.json(body);
    }
    logger.info(
      {
        person: found.person.id,
        project: found.project.id,
        address: row.address,
        requestId: c.get("requestId"),
      },
      "pack token connected",
    );
    const body: RestPackConnect = { status: "connected", project: restProject(project) };
    return c.json(body);
  });

  app.delete(`${PROJECT}/pack-token/connect`, async (c) => {
    const found = await owning(c);
    if (found instanceof Response) {
      return found;
    }
    await endPackConnect(database, { project: found.project.id });
    return c.body(null, 204);
  });

  // The workspace's SkillCDN token (ADR-0036): what reads the organization's pack for every
  // project that names no address of its own and holds no token of its own. An administrator's,
  // from the console's own pages or through their agent's token, kept sealed on the workspace's
  // row, answered as the day it was set and logged never; connected with a code as a project's is.
  const configuring = async (c: Context<AppEnv>): Promise<Caller | Response> => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    return configuresWorkspace(caller.person) ? caller : administratorRequired(c);
  };
  const configuringRead = async (c: Context<AppEnv>): Promise<Caller | Response> => {
    const caller = await askingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    return configuresWorkspace(caller.person) ? caller : administratorRequired(c);
  };
  const workspaceBody = (settings: WorkspaceSettings): RestWorkspace =>
    restWorkspace(settings, skills, tokens?.daysAtMost);
  const workspaceConnectRefused = (c: Context<AppEnv>, message: string): Response =>
    c.json(errorBody("workspace.pack_connect_refused", message), 400);
  const WORKSPACE_PACK_CONNECT = `${REST_ROUTES.workspacePackToken}/connect`;

  app.put(REST_ROUTES.workspacePackToken, tooLarge, async (c) => {
    const caller = await configuring(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(c, restPackTokenInputSchema);
    if (input instanceof Response) {
      return input;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const tried = await skills.read(undefined, input.token);
    if (
      tried.status === "none" ||
      tried.status === "not_found" ||
      tried.status === "token_invalid"
    ) {
      return c.json(
        errorBody(
          "workspace.pack_token_refused",
          tried.status === "none"
            ? "The console names no address for the organization's skills to read with the token."
            : "The deployment does not serve the organization's pack to this token.",
        ),
        400,
      );
    }
    if (tried.status === "unavailable") {
      return deploymentAway(c);
    }
    const found = await workspace();
    const settings = await setWorkspacePackToken(database, {
      workspaceId: found.id,
      actor: actorOf(caller),
      sealed: secrets.seal("pack-token", input.token),
      now: clock.now(),
    });
    return c.json(workspaceBody(settings));
  });
  app.delete(REST_ROUTES.workspacePackToken, async (c) => {
    const caller = await configuring(c);
    if (caller instanceof Response) {
      return caller;
    }
    const found = await workspace();
    const settings = await setWorkspacePackToken(database, {
      workspaceId: found.id,
      actor: actorOf(caller),
      sealed: undefined,
      now: clock.now(),
    });
    return c.json(workspaceBody(settings));
  });

  app.post(WORKSPACE_PACK_CONNECT, async (c) => {
    const caller = await configuring(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const address = skills.addressOf(undefined);
    if (address === undefined) {
      return workspaceConnectRefused(
        c,
        "The console names no address for the organization's skills.",
      );
    }
    if (address.host === LOCAL_HOST_KEY) {
      return workspaceConnectRefused(c, "A pack on the console's machine is read with no token.");
    }
    const found = await workspace();
    const { name } = await readWorkspaceSettings(database, found.id);
    let started: RestConnectStarted;
    try {
      started = await packConnector.connect(address, consoleAgentName(name));
    } catch (error) {
      if (error instanceof PackError) {
        return isAway(error) ? deploymentAway(c) : workspaceConnectRefused(c, error.message);
      }
      throw error;
    }
    const row = await startPackConnect(database, {
      holder: { workspace: found.id },
      address: formatAddress(address),
      code: started.code,
      url: started.url,
      sealedSecret: secrets.seal("pack-connect", started.secret),
      intervalSeconds: started.intervalSeconds,
      startedById: caller.person.id,
      expiresAt: new Date(started.expiresAt),
      now: clock.now(),
    });
    logger.info(
      { person: caller.person.id, address: row.address, requestId: c.get("requestId") },
      "workspace pack connect begun",
    );
    const body: RestPackConnectStarted = {
      code: row.code,
      url: row.url,
      expiresAt: row.expiresAt.toISOString(),
      intervalSeconds: row.intervalSeconds,
    };
    return c.json(body, 201);
  });
  app.get(WORKSPACE_PACK_CONNECT, async (c) => {
    const caller = await configuringRead(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const row = await readPackConnect(database, { workspace: (await workspace()).id });
    const body: RestWorkspacePackConnect =
      row === undefined
        ? { status: "none" }
        : row.expiresAt.getTime() <= clock.now().getTime()
          ? { status: "ended", reason: "expired" }
          : pendingOf(row);
    return c.json(body);
  });
  app.post(`${WORKSPACE_PACK_CONNECT}/claim`, async (c) => {
    const caller = await configuring(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (secrets === undefined) {
      return signInRequired(c);
    }
    const found = await workspace();
    const holder = { workspace: found.id };
    const row = await readPackConnect(database, holder);
    if (row === undefined) {
      const body: RestWorkspacePackConnect = { status: "none" };
      return c.json(body);
    }
    const now = clock.now();
    const ended = async (reason: "expired" | "declined" | "refused") => {
      await endPackConnect(database, holder);
      const body: RestWorkspacePackConnect = { status: "ended", reason };
      return c.json(body);
    };
    if (row.expiresAt.getTime() <= now.getTime()) {
      return ended("expired");
    }
    const secret = secrets.open("pack-connect", row.sealedSecret);
    if (secret === undefined) {
      return ended("refused");
    }
    let claim: RestConnectClaimed;
    try {
      claim = await packConnector.claim(secret);
    } catch (error) {
      if (error instanceof PackError) {
        if (isAway(error)) {
          return deploymentAway(c);
        }
        return ended(error.code === "connect.not_found" ? "declined" : "refused");
      }
      throw error;
    }
    if (claim.status === "pending") {
      const body: RestWorkspacePackConnect = pendingOf(row);
      return c.json(body);
    }
    const settings = await setWorkspacePackToken(database, {
      workspaceId: found.id,
      actor: actorOf(caller),
      sealed: secrets.seal("pack-token", claim.token),
      now,
    });
    await endPackConnect(database, holder);
    logger.info(
      { person: caller.person.id, address: row.address, requestId: c.get("requestId") },
      "workspace pack token connected",
    );
    const body: RestWorkspacePackConnect = {
      status: "connected",
      workspace: workspaceBody(settings),
    };
    return c.json(body);
  });
  app.delete(WORKSPACE_PACK_CONNECT, async (c) => {
    const caller = await configuring(c);
    if (caller instanceof Response) {
      return caller;
    }
    await endPackConnect(database, { workspace: (await workspace()).id });
    return c.body(null, 204);
  });

  // The documents of the project (ADR-0009): pages under a path, read by whoever may see the
  // project, written by whoever may work in it, a person as an agent. The path is one segment
  // of the URL, its slashes encoded.

  // The rules of the board (ADR-0023, ADR-0120): the console's, which always hold, with what the
  // organization adds to them, read by everyone of the workspace and written by an
  // administrator, signed in or through their agent; and what a project adds, read with the
  // workspace's by whoever may see the project, written as the page `rules` by an owner.
  const workspacePages = (person: PersonRecord) => ({
    workspaceId: person.workspaceId,
    projectId: null,
  });

  app.get(REST_ROUTES.rules, async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    // With the rules, the plugins the person may use: every one, since nothing narrows them here.
    const body: RestRules = {
      ...restRules(await readRules(database, workspacePages(person))),
      plugins: await plugins.forRules(person, undefined),
    };
    return c.json(body);
  });

  app.put(REST_ROUTES.rules, documentTooLarge, async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (!configuresWorkspace(caller.person)) {
      return administratorRequired(c);
    }
    const input = await bodyOf(c, restRulesInputSchema);
    if (input instanceof Response) {
      return input;
    }
    try {
      const rules = await writeRules(database, {
        scope: workspacePages(caller.person),
        actor: actorOf(caller),
        body: input.body,
        baseVersion: input.baseVersion,
        maxVersions: MAX_VERSIONS_PER_DOCUMENT,
        now: clock.now(),
      });
      return c.json(restRules(rules));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.post(rulesPath("archive"), async (c) => {
    const caller = await changingCaller(c);
    if (caller instanceof Response) {
      return caller;
    }
    if (!configuresWorkspace(caller.person)) {
      return administratorRequired(c);
    }
    const rules = await archiveRules(database, {
      scope: workspacePages(caller.person),
      actor: actorOf(caller),
      now: clock.now(),
    });
    return c.json(restRules(rules));
  });

  app.get(rulesPath("versions"), async (c) => {
    const person = await asking(c);
    if (person instanceof Response) {
      return person;
    }
    const versions = await listVersions(database, workspacePages(person), RULES_PATH, LIST_LIMIT);
    const body: RestVersions = { items: (versions ?? []).map(restVersionSummary) };
    return c.json(body);
  });

  app.get(`${PROJECT}/rules`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const [workspace, project] = await Promise.all([
      readRules(database, { workspaceId: found.scope.workspaceId, projectId: null }),
      readRules(database, found.scope),
    ]);
    // With the rules, the plugins bound to the project that the person holds a role in.
    const body: RestProjectRules = {
      workspace: restRules(workspace),
      project: restRules(project),
      plugins: await plugins.forRules(found.person, {
        id: found.project.id,
        key: found.project.key,
      }),
    };
    return c.json(body);
  });

  app.get(`${PROJECT}/docs`, takes(documentsQuery), async (c) => {
    const query = askedOf(c, documentsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const archived = query.data.archived === "true";
    if (query.data.q !== undefined) {
      const items = await searchDocuments(database, found.scope, {
        query: query.data.q,
        archived,
        limit: LIST_LIMIT,
      });
      const body: RestDocuments = {
        folder: "",
        folders: [],
        items: items.map(restDocumentSummary),
      };
      return c.json(body);
    }
    const listing = await listDocuments(database, found.scope, {
      folder: query.data.folder,
      archived,
      limit: LIST_LIMIT,
    });
    const body: RestDocuments = {
      folder: query.data.folder,
      folders: listing.folders,
      items: listing.items.map(restDocumentSummary),
    };
    return c.json(body);
  });

  app.get(`${PROJECT}/docs/:path`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    const document =
      path === undefined ? undefined : await getDocument(database, found.scope, path);
    return document === undefined ? noSuchDocument(c) : c.json(restDocument(document));
  });

  // Writing a page: the first version at a new path (201), or the next version of the page there.
  app.put(`${PROJECT}/docs/:path`, documentTooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    if (path === undefined) {
      return c.json(
        errorBody(
          "document.invalid_path",
          "The path must be segments of lowercase letters, digits and hyphens, separated by slashes.",
        ),
        400,
      );
    }
    const input = await bodyOf(c, restDocumentInputSchema);
    if (input instanceof Response) {
      return input;
    }
    // The rules are the project's configuration (ADR-0023): an owner's, kept short, with the
    // one title, and written again when they were put away.
    const rules = path === RULES_PATH;
    if (rules && found.project.role !== "owner") {
      return ownerRequired(c);
    }
    if (rules && input.body.length > MAX_RULES_LENGTH) {
      return invalid(c, `body: the rules are at most ${MAX_RULES_LENGTH} characters`);
    }
    try {
      const { document, created } = await writeDocument(database, {
        scope: found.scope,
        maxDocuments: quotas.documentsPerProject,
        actor: found.actor,
        path,
        title: rules ? RULES_TITLE : input.title,
        body: input.body,
        baseVersion: input.baseVersion,
        restoreArchived: rules,
        maxVersions: MAX_VERSIONS_PER_DOCUMENT,
        now: clock.now(),
      });
      logger.info(
        {
          person: found.person.id,
          document: document.id,
          version: document.version,
          requestId: c.get("requestId"),
        },
        "document written",
      );
      return c.json(restDocument(document), created ? 201 : 200);
    } catch (error) {
      return failure(c, error);
    }
  });

  for (const [action, archived] of [
    ["archive", true],
    ["restore", false],
  ] as const) {
    app.post(`${PROJECT}/docs/:path/${action}`, async (c) => {
      const found = await changing(c);
      if (found instanceof Response) {
        return found;
      }
      const path = documentPathOf(c);
      if (path === undefined) {
        return noSuchDocument(c);
      }
      if (path === RULES_PATH && found.project.role !== "owner") {
        return ownerRequired(c);
      }
      try {
        const document = await setArchived(database, {
          scope: found.scope,
          actor: found.actor,
          path,
          archived,
          now: clock.now(),
        });
        return c.json(restDocument(document));
      } catch (error) {
        return failure(c, error);
      }
    });
  }

  app.get(`${PROJECT}/docs/:path/versions`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    const versions =
      path === undefined ? undefined : await listVersions(database, found.scope, path, LIST_LIMIT);
    if (versions === undefined) {
      return noSuchDocument(c);
    }
    const body: RestVersions = { items: versions.map(restVersionSummary) };
    return c.json(body);
  });

  app.get(`${PROJECT}/docs/:path/versions/:number`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    const ref = c.req.param("number");
    if (path === undefined) {
      return noSuchDocument(c);
    }
    const version = VERSION_NUMBER.test(ref)
      ? await getVersion(database, found.scope, path, Number(ref))
      : undefined;
    if (version !== undefined) {
      return c.json(restVersion(version));
    }
    return (await findDocumentId(database, found.scope, path)) === undefined
      ? noSuchDocument(c)
      : notFound(c, "document.version_not_found", "The page has no such version.");
  });

  // A file attached to a page, as the parts of a form: the bytes go to the blob store under
  // their hash, the rest to the page. The page is looked at before the bytes are kept.
  app.post(`${PROJECT}/docs/:path/files`, FILE_FORM.declared, formTooLarge, async (c) => {
    const found = await changing(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    if (path === undefined) {
      return noSuchDocument(c);
    }
    if (path === RULES_PATH && found.project.role !== "owner") {
      return ownerRequired(c);
    }
    const sent = await filePartOf(c);
    if (sent instanceof Response) {
      return sent;
    }
    const document = await getDocument(database, found.scope, path);
    if (document === undefined) {
      return noSuchDocument(c);
    }
    if (document.archivedAt !== undefined) {
      return failure(c, new DocumentError("document.archived"));
    }
    if (document.files.length >= MAX_FILES_PER_DOCUMENT) {
      return failure(c, new DocumentError("document.too_many_files"));
    }
    try {
      const written = await keepFile(found.scope, sent, (file) =>
        attachFile(database, {
          scope: found.scope,
          actor: found.actor,
          path,
          file,
          label: sent.label,
          limit: MAX_FILES_PER_DOCUMENT,
          now: clock.now(),
        }),
      );
      return c.json(restDocument(written), 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.get(`${PROJECT}/docs/:path/files/:id`, takes(previewQuery), async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const path = documentPathOf(c);
    const id = c.req.param("id");
    const file =
      path === undefined || !UUID.test(id)
        ? undefined
        : await findDocumentFile(database, found.scope, path, id);
    if (file === undefined) {
      return noSuchFile(c);
    }
    return serveFile(c, file.file, { documentFile: file.id }, found.person.id);
  });

  app.get(`${PROJECT}/events`, takes(eventsQuery), async (c) => {
    const query = askedOf(c, eventsQuery);
    if (!query.success) {
      return invalid(c, problemOf(query.error?.issues));
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const scope = {
      ...found.scope,
      taskId: query.data.task,
      runId: query.data.run,
      decisionId: query.data.decision,
      documentId: query.data.document,
      goalId: query.data.goal,
    };
    // Read to the feed's settled end (ADR-0125), and refused where this process knows none:
    // an empty page would send its reader on from the beginning, the page's stream above all.
    const through = await settledEnd(database, "console");
    if (through === undefined) {
      return feedUnsettled(c);
    }
    if (query.data.latest !== "true") {
      const page = await listEventsAfter(
        database,
        scope,
        query.data.after,
        query.data.limit,
        through,
      );
      // The tasks they are about, read after the events, so that none is older than them
      // (ADR-0317). None at all where the reader is to read the board whole: further behind
      // than a page, or after a number no event was given, as over a database put back from a copy.
      const known =
        query.data.after <= through ||
        query.data.after <= (await highestCommitted(database, "console"));
      const tasks =
        query.data.tasks === "true" && !page.more && known
          ? await listTasksByIds(database, found.scope, [
              ...new Set(page.items.flatMap((event) => event.taskId ?? [])),
            ])
          : undefined;
      const body: RestEvents = {
        items: page.items.map(restEvent),
        more: page.more,
        ...(tasks === undefined ? {} : { tasks: tasks.map(restTask) }),
        ...(await behindOf(scope, through)),
      };
      return c.json(body);
    }
    const page = await listLatestEvents(
      database,
      scope,
      query.data.limit,
      endBefore(through, query.data),
    );
    // Of one thing's events, how many there are up to where the page ends (ADR-0275).
    const body: RestEvents = {
      items: page.items.map(restEvent),
      more: page.more,
      ...(page.total === undefined ? {} : { total: page.total }),
      ...(query.data.before === undefined ? await behindOf(scope, through) : {}),
    };
    return c.json(body);
  });
}
