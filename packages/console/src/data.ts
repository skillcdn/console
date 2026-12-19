import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  type CommentInput,
  type ConsoleClient,
  type DocumentFilter,
  type FileUpload,
  LIST_LIMIT,
  type ProjectClient,
  type RestAgent,
  type RestAgentInput,
  type RestAgentProposals,
  type RestAnswerInput,
  type RestCategory,
  type RestCategoryInput,
  type RestCategoryPatch,
  type RestComment,
  type RestConnectRequest,
  type RestDecision,
  type RestDecisionInput,
  type RestDecisionPatch,
  type RestDocument,
  type RestDocumentInput,
  type RestDocuments,
  type RestEvent,
  type RestGoal,
  type RestGoalInput,
  type RestGoalPatch,
  type RestGoals,
  type RestListing,
  type RestListingInput,
  type RestMe,
  type RestMember,
  type RestMemberDirectories,
  type RestMemberInput,
  type RestMemberPatch,
  type RestMePatch,
  type RestMyDecisions,
  type RestNotificationSettings,
  type RestNotificationSettingsInput,
  type RestNotifications,
  type RestNotificationsRead,
  type RestNotificationsReadInput,
  type RestOrganization,
  type RestPackConnect,
  type RestPackConnectStarted,
  type RestPackNote,
  type RestPackNoteCloseInput,
  type RestPackNotes,
  type RestPerson,
  type RestPersonPatch,
  type RestPersonWork,
  type RestPersonWorkBrief,
  type RestPlugin,
  type RestProject,
  type RestProjectInput,
  type RestProjectPatch,
  type RestProjectRules,
  type RestReachedDecision,
  type RestRules,
  type RestRulesInput,
  type RestRulesPlugin,
  type RestRun,
  type RestSessions,
  type RestSkills,
  type RestTask,
  type RestTaskFollow,
  type RestTaskInput,
  type RestTaskPatch,
  type RestTasks,
  type RestTeam,
  type RestTeamInput,
  type RestTeamPatch,
  type RestToken,
  type RestTokenCreated,
  type RestTokenInput,
  type RestTokens,
  type RestVerdict,
  type RestVerdictInput,
  type RestVersion,
  type RestVersions,
  type RestWork,
  type RestWorkBrief,
  type RestWorkspace,
  type RestWorkspacePackConnect,
  type RestWorkspacePatch,
} from "./api.js";
import { PAGE_SIZE, RECORD_PAGE_SIZE, restOf } from "./components/paged.js";
import { followFeed, whileFeedSettles } from "./feed-stream.js";

// What the console shows, and how it stays current: the workspace (who is signed in, the
// projects, the people, the tokens) is loaded once; the project the page is on is loaded whole
// in what it has in hand, its tasks, the decisions that wait and its goals, with its feed as it
// stands, the newest page, and from then on the project's stream says when something changed: on
// every event those lists are loaded again, which is the boring way to be right. What grows with
// every day the project lives, its runs, its record of decisions, what happened to a task, is read
// by the page that shows it, a page at a time.

/** How many events the feed keeps on the page. */
const FEED_KEEP = 200;
/** How many pages of a task's own events are read for its thread, which is read from the beginning. */
const FEED_MAX_PAGES = 20;
/** How long changes that arrive together are gathered before the lists are loaded once. */
const RELOAD_DELAY_MS = 150;
/**
 * How long after something happened on a task or a decision the mark on the bell is
 * asked for again: the console makes a member's notifications a few seconds after the event,
 * as its worker reads the feed (ADR-0157).
 */
const TOLD_DELAY_MS = 7000;

export interface ConsoleActions {
  /**
   * Reads the projects again and nothing else of the workspace: what the front page asks each
   * time it is shown, so that what waits in each project is what waits now (ADR-0107).
   */
  refreshProjects(): Promise<void>;
  /** Reads the agent accounts again, for a page that says how they stand: what fails stays as it was. */
  refreshAgents(): Promise<void>;
  /** Makes a project, whose owner the person becomes, with an image for its mark when one is given. */
  createProject(input: RestProjectInput, icon?: FileUpload): Promise<RestProject>;
  /** Changes the settings of the project the page is on; for an owner. */
  updateProject(patch: RestProjectPatch): Promise<RestProject>;
  /** Archives the project the page is on, or restores it (ADR-0193); for an administrator. */
  archiveProject(): Promise<RestProject>;
  restoreProject(): Promise<RestProject>;
  /** The archived projects the person may see, read when a page asks. */
  archivedProjects(signal?: AbortSignal): Promise<readonly RestProject[]>;
  /** Sets the image for the mark of the project the page is on, or takes it away; for an owner. */
  setProjectIcon(input: FileUpload): Promise<RestProject>;
  removeProjectIcon(): Promise<RestProject>;
  /** Sets the pack token of the project the page is on, or takes it away; for an owner (ADR-0028). */
  setPackToken(token: string): Promise<RestProject>;
  removePackToken(): Promise<RestProject>;
  /** Asks the deployment to connect the project's pack with a code a person approves (ADR-0036); for an owner. */
  connectPackToken(): Promise<RestPackConnectStarted>;
  /** How that connection stands, read and changed nothing. */
  packTokenConnection(signal?: AbortSignal): Promise<RestPackConnect>;
  /** Asks the console to claim the token at the deployment (ADR-0046); once connected, the project is the one answered. */
  claimPackTokenConnection(signal?: AbortSignal): Promise<RestPackConnect>;
  cancelPackTokenConnection(): Promise<void>;
  addMember(input: RestMemberInput): Promise<RestMember>;
  updateMember(personId: string, patch: RestMemberPatch): Promise<RestMember>;
  removeMember(personId: string): Promise<void>;
  createTask(input: RestTaskInput): Promise<RestTask>;
  updateTask(id: string, patch: RestTaskPatch): Promise<RestTask>;
  /**
   * Gives the verdict on a task that is up for review (ADR-0215): its words written as a comment
   * and the task moved, in one act. The task of the board is the one answered, as it now stands.
   */
  giveVerdict(id: string, input: RestVerdictInput): Promise<RestVerdict>;
  /** One task by its id or its number, asked for by itself: a task put away is not among the board's. */
  fetchTask(ref: string, signal?: AbortSignal): Promise<RestTask>;
  /** What the person made of a task of the project the page is on (ADR-0157): told of everything on it, of nothing, or as their settings say. */
  taskFollow(ref: string, signal?: AbortSignal): Promise<RestTaskFollow>;
  followTask(ref: string, on: boolean): Promise<RestTaskFollow>;
  /** A page of what the person is told of (ADR-0157), the newest first, read when the page asks. */
  notifications(
    filter: { readonly unread?: boolean; readonly limit: number; readonly offset: number },
    signal?: AbortSignal,
  ): Promise<RestNotifications>;
  /** Marks notifications as read, those named or all; the mark on the bell follows. */
  readNotifications(input: RestNotificationsReadInput): Promise<RestNotificationsRead>;
  /** What the person is told of, and changing it. */
  notificationSettings(signal?: AbortSignal): Promise<RestNotificationSettings>;
  updateNotificationSettings(
    input: RestNotificationSettingsInput,
  ): Promise<RestNotificationSettings>;
  /** Puts a done or dropped task away, or brings one back (ADR-0029). */
  archiveTask(id: string): Promise<RestTask>;
  restoreTask(id: string): Promise<RestTask>;
  /** Puts every done or dropped task of a goal away; for an owner. Answers how many went. */
  archiveGoalTasks(goalId: string): Promise<number>;
  /** A page of the tasks put away, newest first. */
  archivedTasks(
    page: { readonly limit: number; readonly offset: number },
    signal?: AbortSignal,
  ): Promise<RestTasks>;
  /** What words find among the current tasks of the project, a page at a time, for a picker (ADR-0037); the first page of them for no words. */
  findTasks(
    query: string,
    page: { readonly limit: number; readonly offset: number },
    signal?: AbortSignal,
  ): Promise<RestTasks>;
  /** What words find among the open goals of the project, a page at a time, for a picker. */
  findGoals(
    query: string,
    page: { readonly limit: number; readonly offset: number },
    signal?: AbortSignal,
  ): Promise<RestGoals>;
  /** Raises a decision in the project; with `files`, the files put on it (ADR-0055). */
  raiseDecision(input: RestDecisionInput, files?: readonly FileUpload[]): Promise<RestDecision>;
  answerDecision(id: string, input: RestAnswerInput): Promise<RestDecision>;
  /** Answers a decision of any project the person may see, by its project's key: for the person's own page of decisions (ADR-0042). */
  answerDecisionIn(projectKey: string, id: string, input: RestAnswerInput): Promise<RestDecision>;
  /** Grows a decision's record: its context, or what followed. */
  updateDecision(id: string, patch: RestDecisionPatch): Promise<RestDecision>;
  /** Addresses a decision that waits anew (ADR-0096): the people named, by id, take the place of those it was for. */
  addressDecision(id: string, deciderIds: readonly string[]): Promise<RestDecision>;
  /** The same for a decision of any project the person may work in, by its project's key: for the person's own page of decisions. */
  addressDecisionIn(
    projectKey: string,
    id: string,
    deciderIds: readonly string[],
  ): Promise<RestDecision>;
  /** Who may be named on a decision of a project, by its key: its members, read when a page of several projects asks. */
  membersOf(projectKey: string, signal?: AbortSignal): Promise<readonly RestPerson[]>;
  /** Sets a goal on the roadmap of the project the page is on; for an owner. */
  createGoal(input: RestGoalInput): Promise<RestGoal>;
  updateGoal(id: string, patch: RestGoalPatch): Promise<RestGoal>;
  /** What is on the person's plate across their projects, read when the page asks. */
  work(signal?: AbortSignal): Promise<RestWork>;
  /** The plate as its page shows it: without the bodies of the tasks and the decisions. */
  plate(signal?: AbortSignal): Promise<RestWorkBrief>;
  /** The decisions addressed to the person (ADR-0042) across their projects, a page at a time, read when the page asks. */
  myDecisions(
    filter: {
      /** Only those that wait, or (`false`) only the answered (ADR-0291); left out, both, the waiting first. */
      readonly open?: boolean;
      /** Those the person raised for someone else, in place of those addressed to them. */
      readonly raised?: boolean;
      readonly limit: number;
      readonly offset: number;
    },
    signal?: AbortSignal,
  ): Promise<RestMyDecisions>;
  /** One decision wherever it is (ADR-0068), with its project and whether the person may answer it, read when the page asks. */
  reachDecision(id: string, signal?: AbortSignal): Promise<RestReachedDecision>;
  /** Answers a decision wherever it is, as whoever it reaches (ADR-0068). */
  answerReachedDecision(id: string, input: RestAnswerInput): Promise<RestDecision>;
  /** The categories tasks are sorted into: kept by an administrator. */
  createCategory(input: RestCategoryInput): Promise<RestCategory>;
  updateCategory(key: string, patch: RestCategoryPatch): Promise<RestCategory>;
  removeCategory(key: string): Promise<void>;
  /** The workspace's rules (ADR-0023), read when the page asks; written and put away by an administrator. */
  rules(signal?: AbortSignal): Promise<RestRules>;
  writeRules(input: RestRulesInput): Promise<RestRules>;
  archiveRules(): Promise<RestRules>;
  /** The rules that hold in the project the page is on: the workspace's, and what the project adds. */
  projectRules(signal?: AbortSignal): Promise<RestProjectRules>;
  /** A folder's pages and folders, or the pages a search finds, in the project the page is on. */
  documents(filter?: DocumentFilter, signal?: AbortSignal): Promise<RestDocuments>;
  document(path: string, signal?: AbortSignal): Promise<RestDocument>;
  writeDocument(path: string, input: RestDocumentInput): Promise<RestDocument>;
  archiveDocument(path: string): Promise<RestDocument>;
  restoreDocument(path: string): Promise<RestDocument>;
  documentVersions(path: string, signal?: AbortSignal): Promise<RestVersions>;
  documentVersion(path: string, number: number, signal?: AbortSignal): Promise<RestVersion>;
  attachDocumentFile(path: string, input: FileUpload): Promise<RestDocument>;
  /** Changes what a person is, or whether they are in; for an administrator. */
  updatePerson(id: string, patch: RestPersonPatch): Promise<RestPerson>;
  /** Lets a login in (ADR-0022); for an administrator. */
  createListing(input: RestListingInput): Promise<RestListing>;
  /** Makes an agent account (ADR-0084); for an administrator. The people and the accounts are read again. */
  createAgent(input: RestAgentInput): Promise<RestAgent>;
  /** A few personas to choose from, a name in `lang` each; for an administrator. */
  agentProposals(count: number, lang: string, signal?: AbortSignal): Promise<RestAgentProposals>;
  /** Takes a listing away that nobody signed in with; for an administrator. */
  removeListing(id: string): Promise<void>;
  /** The teams (ADR-0073): made, renamed and removed, a person put in or taken out; for an administrator. */
  createTeam(input: RestTeamInput): Promise<RestTeam>;
  /** A team is called by its key (ADR-0074), which never changes. */
  renameTeam(key: string, patch: RestTeamPatch): Promise<RestTeam>;
  removeTeam(key: string): Promise<void>;
  addTeamMember(key: string, personId: string): Promise<RestTeam>;
  removeTeamMember(key: string, personId: string): Promise<RestTeam>;
  /** Keeps the person's language (ADR-0065) or their front page. */
  updateMe(patch: RestMePatch): Promise<RestMe>;
  /** Changes the workspace's settings (ADR-0035); for an administrator. `me` says them from then on. */
  updateWorkspace(patch: RestWorkspacePatch): Promise<RestWorkspace>;
  /** The workspace's SkillCDN token (ADR-0036), for an administrator: set, taken away, or connected with a code. */
  setWorkspacePackToken(token: string): Promise<RestWorkspace>;
  removeWorkspacePackToken(): Promise<RestWorkspace>;
  connectWorkspacePackToken(): Promise<RestPackConnectStarted>;
  workspacePackTokenConnection(signal?: AbortSignal): Promise<RestWorkspacePackConnect>;
  claimWorkspacePackTokenConnection(signal?: AbortSignal): Promise<RestWorkspacePackConnect>;
  cancelWorkspacePackTokenConnection(): Promise<void>;
  /** How who is in is read (ADR-0242, ADR-0243), for an administrator: read as it stands, read again now, or the Workspace's directory let go of. */
  memberDirectories(signal?: AbortSignal): Promise<RestMemberDirectories>;
  readMemberDirectories(): Promise<RestMemberDirectories>;
  disconnectWorkspaceDirectory(): Promise<RestMemberDirectories>;
  /** One person of the workspace by their exact login, or nobody: what an owner lists someone the People page does not show by. */
  findPerson(login: string, signal?: AbortSignal): Promise<RestPerson | undefined>;
  /** Marks a run that will not come back as abandoned. */
  abandonRun(id: string): Promise<RestRun>;
  /**
   * What happened to one task of the project, a page of it `PAGE_SIZE` long, oldest first: the
   * newest page, or the newest before an event's number (`before`), and how many events happened
   * before it (ADR-0275); `undefined` where some did and a console from before counted none.
   */
  taskHistory(
    taskId: string,
    before: number | undefined,
    signal?: AbortSignal,
  ): Promise<{ readonly items: readonly RestEvent[]; readonly earlier: number | undefined }>;
  /** What happened to one task of the project after an event's number, oldest first: what its page has not heard of yet. */
  taskHistoryAfter(taskId: string, after: number, signal?: AbortSignal): Promise<RestEvent[]>;
  /** The discussion on one task of the project, oldest first (ADR-0024). */
  taskComments(taskId: string, signal?: AbortSignal): Promise<RestComment[]>;
  /** The runs on one task of the project, newest first, with their reports: read by its page, as its discussion is. */
  taskRuns(taskId: string, signal?: AbortSignal): Promise<RestRun[]>;
  /** The decisions about one task of the project, the waiting first: read by its page, as its discussion is. */
  taskDecisions(taskId: string, signal?: AbortSignal): Promise<RestDecision[]>;
  /**
   * A page of the record of the project's decisions, those answered, newest first, counted from
   * one and `RECORD_PAGE_SIZE` long, with how many the record holds: read by its page.
   */
  decisionRecord(
    page: number,
    signal?: AbortSignal,
  ): Promise<{ readonly items: readonly RestDecision[]; readonly total: number }>;
  /** One decision of the project, waiting or answered, by its id: the page of one asks for it. */
  fetchDecision(id: string, signal?: AbortSignal): Promise<RestDecision>;
  /** A word in the discussion on a task, with the files put in it. */
  comment(taskId: string, input: CommentInput): Promise<RestComment>;
  /** Makes a token for whoever is signed in; the answer carries the secret, this once. */
  createToken(input: RestTokenInput): Promise<RestTokenCreated>;
  revokeToken(id: string): Promise<void>;
  /** The browsers whoever is signed in is signed in on (board #309), the current first: read by the page that shows them. */
  sessions(signal?: AbortSignal): Promise<RestSessions>;
  /** Ends one of the person's other sessions. */
  endSession(id: string): Promise<void>;
  /** Ends every session of the person but this browser's. */
  endOtherSessions(): Promise<void>;
  /**
   * The notes on the pack the person reads (ADR-0178), a page of them: everyone's for whoever
   * keeps the skills and for an administrator, their own for anyone else; with who keeps the
   * skills and the hour of their round.
   */
  packNotes(
    query: { readonly state: "open" | "all"; readonly limit: number; readonly offset?: number },
    signal?: AbortSignal,
  ): Promise<RestPackNotes>;
  /** Closes a note with what became of it; the answer is the note as it stands then. */
  closePackNote(id: string, input: RestPackNoteCloseInput): Promise<RestPackNote>;
  /** What asks to connect under a code (ADR-0011), for the person who approves it. */
  connectRequest(code: string, signal?: AbortSignal): Promise<RestConnectRequest>;
  approveConnection(code: string, input: RestTokenInput): Promise<RestConnectRequest>;
  denyConnection(code: string): Promise<void>;
  /** Reads the plugins again: after one was enabled, configured or disabled on the settings. */
  refreshPlugins(): Promise<void>;
  /** Another person's plate: for an administrator, or an owner of a project they are in. */
  personWork(personId: string, signal?: AbortSignal): Promise<RestPersonWork>;
  /** Another person's plate as its page shows it: without the tasks' bodies. */
  personPlate(personId: string, signal?: AbortSignal): Promise<RestPersonWorkBrief>;
  /** The tokens of another person, and the way to take one away: for an administrator. */
  personTokens(personId: string, signal?: AbortSignal): Promise<RestTokens>;
  revokePersonToken(personId: string, tokenId: string): Promise<void>;
  signOut(): Promise<void>;
}

export interface ConsoleData {
  /** Who is signed in and what the board is called; `undefined` until the server has answered. */
  readonly me: RestMe | undefined;
  /** What went wrong asking who is signed in, for a person, in English. */
  readonly error: string | undefined;
  /** The failure itself, for a page to say in the person's language (`errorWords`). */
  readonly failure?: unknown;
  /** True once the workspace has been loaded for the first time: the projects, the people, the tokens. */
  readonly loaded: boolean;
  /** The projects the person may see, by name. */
  readonly projects: readonly RestProject[];
  /** Everyone of the workspace, those in first, the deactivated last (ADR-0022). */
  readonly people: readonly RestPerson[];
  /** The logins let in that nobody has signed in with yet. */
  readonly listed: readonly RestListing[];
  /** The teams of the workspace (ADR-0073), by name, each with the members the person may see. */
  readonly teams: readonly RestTeam[];
  /** The agent accounts the person sees or supervises (ADR-0084), by handle. */
  readonly agents: readonly RestAgent[];
  /** The organization at the git host that says who is in, where the deployment names one. */
  readonly organization: RestOrganization | null;
  /** The categories tasks are sorted into, by name. */
  readonly categories: readonly RestCategory[];
  /** The plugins the person may know of (docs/specs/plugins.md), by key: the enabled ones, every one for an administrator. */
  readonly plugins: readonly RestPlugin[];
  /** The tokens of whoever is signed in, newest first. */
  readonly tokens: readonly RestToken[];
  /** The project the page is on, once loaded; `undefined` while loading, or when the page is on none. */
  readonly project: RestProject | undefined;
  /** True once the project the page is on has been loaded; false while it loads, or when there is none. */
  readonly projectLoaded: boolean;
  /** Why the project could not be loaded: not one the person may see, for instance. */
  readonly projectError: string | undefined;
  /**
   * The failure itself, for a page to tell a project that is not there, or not the person's to
   * see, which the console answers as none (`saysGone`), from one that could not be read.
   */
  readonly projectFailure?: unknown;
  /** Whether the project's stream of events is connected. */
  readonly live: boolean;
  readonly tasks: readonly RestTask[];
  /** The decisions of the project that wait for their answer: the answered are read a page at a time, `decisionRecord`. */
  readonly decisions: readonly RestDecision[];
  /** The roadmap of the project: its goals, the active first. */
  readonly goals: readonly RestGoal[];
  /** The project's events, oldest first. */
  readonly events: readonly RestEvent[];
  /** Those listed in the project, by login. */
  readonly members: readonly RestMember[];
  /** The project's skills, as the console answered; `undefined` until it has. */
  readonly skills: RestSkills | undefined;
  /** The plugins bound to the project that the person holds a role in, as the rules name them. */
  readonly projectPlugins: readonly RestRulesPlugin[];
  readonly actions: ConsoleActions;
  /** Asks everything again, from who is signed in on. */
  reload(): void;
}

/**
 * The feed of a project as it stands: its newest page, oldest first, from which the stream
 * goes on. Read in one request, where reading it from the beginning was a round trip per
 * hundred events, each waited for before the board was shown.
 */
async function readFeed(
  client: ConsoleClient,
  key: string,
  signal: AbortSignal,
): Promise<RestEvent[]> {
  // Asked again where the console cannot say yet where the feed stands: never begun from nothing.
  const result = await whileFeedSettles(
    () => client.project(key).events(0, { latest: true }, signal),
    { signal },
  );
  return result.items.slice(-FEED_KEEP);
}

/** How many pages of the current tasks are read before the board is shown as it stands. */
const TASKS_MAX_PAGES = 20;

/**
 * The current tasks of a project, whole: page after page while the server says there is more,
 * so that a board past one page loses nothing without a word; the tasks put away are not among
 * them (ADR-0029).
 */
async function readTasks(
  scope: ProjectClient,
  signal: AbortSignal | undefined,
): Promise<{ readonly items: RestTask[] }> {
  const items: RestTask[] = [];
  for (let page = 0; page < TASKS_MAX_PAGES; page += 1) {
    const result = await scope.tasks(
      { archived: false, limit: LIST_LIMIT, offset: page * LIST_LIMIT },
      signal,
    );
    items.push(...result.items);
    if (!result.more) {
      break;
    }
  }
  return { items };
}

/** How many pages of the roadmap are read before it is shown as it stands. */
const GOALS_MAX_PAGES = 20;

/**
 * The goals of a project, whole: page after page while the server says there is more, since
 * the roadmap, the calendar and the filters draw them all.
 */
async function readGoals(
  scope: ProjectClient,
  signal: AbortSignal | undefined,
): Promise<{ readonly items: RestGoal[] }> {
  const items: RestGoal[] = [];
  for (let page = 0; page < GOALS_MAX_PAGES; page += 1) {
    const result = await scope.goals({ limit: LIST_LIMIT, offset: page * LIST_LIMIT }, signal);
    items.push(...result.items);
    if (!result.more) {
      break;
    }
  }
  return { items };
}

/** The words of a search as the API takes them: none for a blank. */
const searchWordsOf = (query: string): { readonly q?: string } =>
  query.trim() === "" ? {} : { q: query.trim() };

/** How many pages of the decisions that wait are read before the page is shown as it stands. */
const DECISIONS_MAX_PAGES = 20;

/**
 * The decisions of a project that wait for their answer, whole: page after page while the server
 * says there is more. The answered, the record, grow with every decision ever made: the page of
 * the record reads them a page at a time, and a task's page those about it.
 */
async function readDecisions(
  scope: ProjectClient,
  signal: AbortSignal | undefined,
): Promise<{ readonly items: RestDecision[] }> {
  const items: RestDecision[] = [];
  for (let page = 0; page < DECISIONS_MAX_PAGES; page += 1) {
    const result = await scope.decisions(
      { open: true, limit: LIST_LIMIT, offset: page * LIST_LIMIT },
      signal,
    );
    items.push(...result.items);
    if (!result.more) {
      break;
    }
  }
  return { items };
}

const wordsOf = (failure: unknown, fallback: string): string =>
  failure instanceof ApiError ? failure.message : fallback;

/**
 * The categories with one the console answered put in: in the place of the one of its key, or
 * among them by its name as the console orders them, where the list did not have it yet.
 */
export function withCategory(
  categories: readonly RestCategory[],
  category: RestCategory,
): readonly RestCategory[] {
  const others = categories.filter((candidate) => candidate.key !== category.key);
  const named = (one: RestCategory) => one.name.toLowerCase();
  return [...others, category].sort((a, b) =>
    named(a) === named(b) ? (a.key < b.key ? -1 : 1) : named(a) < named(b) ? -1 : 1,
  );
}

/**
 * The data of the console: the workspace, and the project `projectKey` names, kept current.
 * A composition of its own calls this with the key of the project its page is on, or none.
 */
export function useConsoleData(client: ConsoleClient, projectKey: string | undefined): ConsoleData {
  const [me, setMe] = useState<RestMe | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<unknown>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [projects, setProjects] = useState<readonly RestProject[]>([]);
  const [people, setPeople] = useState<readonly RestPerson[]>([]);
  const [listed, setListed] = useState<readonly RestListing[]>([]);
  const [teams, setTeams] = useState<readonly RestTeam[]>([]);
  const [agents, setAgents] = useState<readonly RestAgent[]>([]);
  const [organization, setOrganization] = useState<RestOrganization | null>(null);
  const [categories, setCategories] = useState<readonly RestCategory[]>([]);
  const [plugins, setPlugins] = useState<readonly RestPlugin[]>([]);
  const [tokens, setTokens] = useState<readonly RestToken[]>([]);
  const [project, setProject] = useState<RestProject | undefined>(undefined);
  const [projectLoaded, setProjectLoaded] = useState(false);
  const [projectError, setProjectError] = useState<string | undefined>(undefined);
  const [projectFailure, setProjectFailure] = useState<unknown>(undefined);
  const [live, setLive] = useState(false);
  const [tasks, setTasks] = useState<readonly RestTask[]>([]);
  const [decisions, setDecisions] = useState<readonly RestDecision[]>([]);
  const [goals, setGoals] = useState<readonly RestGoal[]>([]);
  const [events, setEvents] = useState<readonly RestEvent[]>([]);
  const [members, setMembers] = useState<readonly RestMember[]>([]);
  const [skills, setSkills] = useState<RestSkills | undefined>(undefined);
  const [projectPlugins, setProjectPlugins] = useState<readonly RestRulesPlugin[]>([]);
  const [generation, setGeneration] = useState(0);
  const lastEvent = useRef(0);
  const signedIn = me?.person !== null && me !== undefined;

  const reload = useCallback(() => setGeneration((current) => current + 1), []);

  /**
   * Asks again who is signed in, for what moves with the board: the decisions waiting for the
   * person, said beside My decisions. What fails stays as it was.
   */
  const refreshMe = useCallback(
    async (signal?: AbortSignal) => {
      const answer = await client.me(signal);
      if (signal?.aborted !== true) {
        setMe(answer);
      }
    },
    [client],
  );

  /** Loads the workspace's lists again. What fails stays as it was. */
  const refreshWorkspace = useCallback(
    async (signal?: AbortSignal) => {
      const [nextProjects, nextPeople, nextCategories, nextPlugins, nextTeams, nextAgents] =
        await Promise.all([
          client.projects(signal),
          client.people(signal),
          client.categories(signal),
          // A console without plugins answers none; one older than them answers nothing, which is none too.
          client.plugins(signal).catch(() => ({ items: [], sql: false })),
          // A console older than teams (ADR-0073) answers nothing, which is no team.
          client.teams(signal).catch(() => ({ items: [] })),
          // And one older than agent accounts (ADR-0084), no agent account.
          client.agents(signal).catch(() => ({ items: [] })),
        ]);
      if (signal?.aborted === true) {
        return;
      }
      setProjects(nextProjects.items);
      setPeople(nextPeople.items);
      setListed(nextPeople.listed);
      setTeams(nextTeams.items);
      setAgents(nextAgents.items);
      setOrganization(nextPeople.organization);
      setCategories(nextCategories.items);
      setPlugins(nextPlugins.items);
    },
    [client],
  );

  /** Loads the project's lists again. What fails stays as it was; the next event asks again. */
  const refreshProject = useCallback(
    async (signal?: AbortSignal) => {
      if (projectKey === undefined) {
        return;
      }
      const scope = client.project(projectKey);
      // The runs are read by the page of their task, with its discussion: the project's are
      // never read at once, since every run ever made is among them, with its reports.
      const [nextProject, nextTasks, nextDecisions, nextGoals, nextMembers, nextPlugins] =
        await Promise.all([
          scope.get(signal),
          readTasks(scope, signal),
          readDecisions(scope, signal),
          readGoals(scope, signal),
          scope.members(signal),
          // The plugins bound to the project come with its rules; a console older than them names none.
          scope
            .rules(signal)
            .then((rules) => rules.plugins ?? [])
            .catch((): readonly RestRulesPlugin[] => []),
        ]);
      if (signal?.aborted === true) {
        return;
      }
      setProject(nextProject);
      setTasks(nextTasks.items);
      setDecisions(nextDecisions.items);
      setGoals(nextGoals.items);
      setMembers(nextMembers.items);
      setProjectPlugins(nextPlugins);
    },
    [client, projectKey],
  );

  // Who is signed in, then the workspace: the projects, the people, the person's tokens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` is the trigger
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(undefined);
    setFailure(undefined);
    const run = async () => {
      // The workspace's lists and the person's tokens are asked for along with who is signed
      // in, rather than once that answer has come: a round trip fewer before a page stands.
      // Where nobody is signed in they are given up unheard, and so are the tokens where an
      // agent's token asks, since a token cannot list tokens: a console that holds one has none
      // to show.
      const asked = new AbortController();
      const askedTokens = new AbortController();
      const giveUp = () => {
        asked.abort();
        askedTokens.abort();
      };
      signal.addEventListener("abort", giveUp);
      const lists = refreshWorkspace(asked.signal);
      const tokens = client.tokens(askedTokens.signal);
      lists.catch(() => undefined);
      tokens.catch(() => undefined);
      let answer: RestMe;
      try {
        answer = await client.me(signal);
      } catch (failure) {
        giveUp();
        if (!signal.aborted) {
          setFailure(failure);
          setError(wordsOf(failure, "The server could not be reached."));
        }
        return;
      }
      if (signal.aborted) {
        return;
      }
      setMe(answer);
      if (answer.person === null) {
        giveUp();
        setLoaded(false);
        return;
      }
      if (answer.agent !== null) {
        askedTokens.abort();
      }
      try {
        await lists;
        const mine = answer.agent === null ? await tokens : { items: [] };
        if (signal.aborted) {
          return;
        }
        setTokens(mine.items);
        setLoaded(true);
      } catch (failure) {
        if (!signal.aborted) {
          setFailure(failure);
          setError(wordsOf(failure, "The workspace could not be loaded."));
        }
      }
    };
    void run();
    return () => controller.abort();
  }, [client, generation, refreshWorkspace]);

  // The project the page is on: its lists, its feed as it stands, the newest page, and its stream from
  // where the feed ends. Another project, or none, starts over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` is the trigger
  useEffect(() => {
    setProject(undefined);
    setProjectLoaded(false);
    setProjectError(undefined);
    setProjectFailure(undefined);
    setTasks([]);
    setDecisions([]);
    setGoals([]);
    setEvents([]);
    setMembers([]);
    setSkills(undefined);
    setProjectPlugins([]);
    setLive(false);
    if (projectKey === undefined || !signedIn) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let unfollow: (() => void) | undefined;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    let toldTimer: ReturnType<typeof setTimeout> | undefined;
    const scope = client.project(projectKey);
    const run = async () => {
      try {
        const [, feed] = await Promise.all([
          refreshProject(signal),
          readFeed(client, projectKey, signal),
        ]);
        if (signal.aborted) {
          return;
        }
        setEvents(feed);
        lastEvent.current = feed.at(-1)?.id ?? 0;
        setProjectLoaded(true);
      } catch (failure) {
        if (!signal.aborted) {
          setProjectFailure(failure);
          setProjectError(wordsOf(failure, "The project could not be loaded."));
        }
        return;
      }
      // The skills are someone else's to serve: asked for on their own, so that the board
      // stands without them.
      scope
        .skills(signal)
        .then((answer) => {
          if (!signal.aborted) {
            setSkills(answer);
          }
        })
        .catch(() => {
          // No answer at all is said on the page as the deployment being out of reach,
          // rather than waited for.
          if (!signal.aborted) {
            setSkills({
              address: null,
              source: "",
              page: null,
              status: "unavailable",
              refusal: null,
              items: [],
              mount: null,
            });
          }
        });
      // The stream begins after the feed read, and is opened again from the last event that
      // arrived when the browser gives it up, while the console restarts say (`feed-stream.ts`).
      if (signal.aborted) {
        return;
      }
      unfollow = followFeed({
        url: (after) => scope.eventStreamUrl(after),
        after: lastEvent.current,
        onLive: setLive,
        onEvent: (event) => {
          lastEvent.current = event.id;
          setEvents((current) => [...current, event].slice(-FEED_KEEP));
          clearTimeout(reloadTimer);
          reloadTimer = setTimeout(() => {
            refreshProject(signal).catch(() => undefined);
            if (event.kind.startsWith("project.")) {
              refreshWorkspace(signal).catch(() => undefined);
            }
            // A decision raised or answered here may be one of the person's own: the count
            // beside My decisions follows it.
            if (event.kind.startsWith("decision.")) {
              refreshMe(signal).catch(() => undefined);
            }
          }, RELOAD_DELAY_MS);
          // What happened may be told to the person: the mark on the bell follows,
          // once the console has had the time to make the notification.
          if (event.kind.startsWith("task.") || event.kind.startsWith("decision.")) {
            clearTimeout(toldTimer);
            toldTimer = setTimeout(() => {
              refreshMe(signal).catch(() => undefined);
            }, TOLD_DELAY_MS);
          }
        },
      });
    };
    void run();
    return () => {
      controller.abort();
      clearTimeout(reloadTimer);
      clearTimeout(toldTimer);
      unfollow?.();
      setLive(false);
    };
  }, [client, projectKey, signedIn, generation, refreshProject, refreshWorkspace, refreshMe]);

  const actions = useMemo<ConsoleActions>(() => {
    /** The project the page is on, for an action that needs one. */
    const scope = () => {
      if (projectKey === undefined) {
        throw new ApiError(0, "no_project", "The page is on no project.");
      }
      return client.project(projectKey);
    };
    /**
     * The categories read again after one was made or changed. That is another request: where it
     * fails, the one the console answered stands in the list as it was read, and what was sent
     * stands taken all the same, so that its form is emptied and it is never sent twice.
     */
    const readCategoriesWith = async (category: RestCategory): Promise<void> => {
      try {
        setCategories((await client.categories()).items);
      } catch {
        setCategories((current) => withCategory(current, category));
      }
    };
    return {
      async refreshProjects() {
        const answer = await client.projects();
        setProjects(answer.items);
      },
      async refreshAgents() {
        const answer = await client.agents();
        setAgents(answer.items);
      },
      async createProject(input, icon) {
        const made = await client.createProject(input);
        const marked = icon === undefined ? made : await client.project(made.key).setIcon(icon);
        await refreshWorkspace();
        return marked;
      },
      async updateProject(patch) {
        const changed = await scope().update(patch);
        setProject(changed);
        await refreshWorkspace();
        return changed;
      },
      async archiveProject() {
        const changed = await scope().archive();
        setProject(changed);
        await refreshWorkspace();
        return changed;
      },
      async restoreProject() {
        const changed = await scope().restore();
        setProject(changed);
        await refreshWorkspace();
        return changed;
      },
      archivedProjects: async (signal) => (await client.archivedProjects(signal)).items,
      async setProjectIcon(input) {
        const changed = await scope().setIcon(input);
        setProject(changed);
        await refreshWorkspace();
        return changed;
      },
      async removeProjectIcon() {
        const changed = await scope().removeIcon();
        setProject(changed);
        await refreshWorkspace();
        return changed;
      },
      async setPackToken(token) {
        const changed = await scope().setPackToken({ token });
        setProject(changed);
        return changed;
      },
      async removePackToken() {
        const changed = await scope().removePackToken();
        setProject(changed);
        return changed;
      },
      connectPackToken: () => scope().connectPackToken(),
      packTokenConnection: (signal) => scope().packTokenConnection(signal),
      async claimPackTokenConnection(signal) {
        const state = await scope().claimPackTokenConnection(signal);
        if (state.status === "connected") {
          setProject(state.project);
        }
        return state;
      },
      cancelPackTokenConnection: () => scope().cancelPackTokenConnection(),
      async addMember(input) {
        const member = await scope().addMember(input);
        await refreshProject();
        return member;
      },
      async updateMember(personId, patch) {
        const member = await scope().updateMember(personId, patch);
        await refreshProject();
        return member;
      },
      async removeMember(personId) {
        await scope().removeMember(personId);
        await refreshProject();
      },
      async createTask(input) {
        const task = await scope().createTask(input);
        await refreshProject();
        return task;
      },
      async updateTask(id, patch) {
        const task = await scope().updateTask(id, patch);
        setTasks((current) => current.map((candidate) => (candidate.id === id ? task : candidate)));
        return task;
      },
      async giveVerdict(id, input) {
        const given = await scope().giveVerdict(id, input);
        setTasks((current) =>
          current.map((candidate) => (candidate.id === id ? given.task : candidate)),
        );
        return given;
      },
      fetchTask: (ref, signal) => scope().task(ref, signal),
      taskFollow: (ref, signal) => scope().taskFollow(ref, signal),
      followTask: (ref, on) => scope().followTask(ref, on),
      notifications: (filter, signal) => client.notifications(filter, signal),
      async readNotifications(input) {
        const read = await client.readNotifications(input);
        // Not waited for: the list that opens is read meanwhile, and the mark goes when this answers.
        void refreshMe().catch(() => undefined);
        return read;
      },
      notificationSettings: (signal) => client.notificationSettings(signal),
      updateNotificationSettings: (input) => client.updateNotificationSettings(input),
      async archiveTask(id) {
        const task = await scope().archiveTask(id);
        setTasks((current) => current.filter((candidate) => candidate.id !== id));
        return task;
      },
      async restoreTask(id) {
        const task = await scope().restoreTask(id);
        setTasks((current) => [task, ...current.filter((candidate) => candidate.id !== id)]);
        return task;
      },
      async archiveGoalTasks(goalId) {
        const { archived } = await scope().archiveTasksOfGoal(goalId);
        await refreshProject();
        return archived;
      },
      archivedTasks: (page, signal) => scope().tasks({ archived: true, ...page }, signal),
      findTasks: (query, page, signal) =>
        scope().tasks({ archived: false, ...searchWordsOf(query), ...page }, signal),
      findGoals: (query, page, signal) =>
        scope().goals({ open: true, ...searchWordsOf(query), ...page }, signal),
      async raiseDecision(input, files) {
        const decision = await scope().raiseDecision(input, files);
        await Promise.all([refreshProject(), refreshMe().catch(() => undefined)]);
        return decision;
      },
      async answerDecisionIn(projectKey, id, input) {
        const decision = await client.project(projectKey).answerDecision(id, input);
        await refreshMe().catch(() => undefined);
        return decision;
      },
      async answerDecision(id, input) {
        const decision = await scope().answerDecision(id, input);
        await Promise.all([refreshProject(), refreshMe().catch(() => undefined)]);
        return decision;
      },
      async updateDecision(id, patch) {
        const decision = await scope().updateDecision(id, patch);
        setDecisions((current) =>
          current.map((candidate) => (candidate.id === id ? decision : candidate)),
        );
        return decision;
      },
      async addressDecision(id, deciderIds) {
        const decision = await scope().addressDecision(id, deciderIds);
        setDecisions((current) =>
          current.map((candidate) => (candidate.id === id ? decision : candidate)),
        );
        await refreshMe().catch(() => undefined);
        return decision;
      },
      async addressDecisionIn(projectKey, id, deciderIds) {
        const decision = await client.project(projectKey).addressDecision(id, deciderIds);
        await refreshMe().catch(() => undefined);
        return decision;
      },
      membersOf: async (projectKey, signal) =>
        (await client.project(projectKey).members(signal)).items.map((member) => member.person),
      async createGoal(input) {
        const goal = await scope().createGoal(input);
        await refreshProject();
        return goal;
      },
      async updateGoal(id, patch) {
        const goal = await scope().updateGoal(id, patch);
        setGoals((current) => current.map((candidate) => (candidate.id === id ? goal : candidate)));
        return goal;
      },
      work: (signal) => client.work(signal),
      plate: (signal) => client.plate(signal),
      myDecisions: (filter, signal) => client.myDecisions(filter, signal),
      reachDecision: (id, signal) => client.decision(id, signal),
      async answerReachedDecision(id, input) {
        const decision = await client.answerDecision(id, input);
        await refreshMe().catch(() => undefined);
        return decision;
      },
      async createCategory(input) {
        const category = await client.createCategory(input);
        await readCategoriesWith(category);
        return category;
      },
      async updateCategory(key, patch) {
        const category = await client.updateCategory(key, patch);
        await readCategoriesWith(category);
        return category;
      },
      async removeCategory(key) {
        await client.removeCategory(key);
        setCategories((current) => current.filter((category) => category.key !== key));
      },
      documents: (filter, signal) => scope().documents(filter, signal),
      document: (path, signal) => scope().document(path, signal),
      writeDocument: (path, input) => scope().writeDocument(path, input),
      archiveDocument: (path) => scope().archiveDocument(path),
      restoreDocument: (path) => scope().restoreDocument(path),
      documentVersions: (path, signal) => scope().documentVersions(path, signal),
      documentVersion: (path, number, signal) => scope().documentVersion(path, number, signal),
      attachDocumentFile: (path, input) => scope().attachFile(path, input),
      async updatePerson(id, patch) {
        const person = await client.updatePerson(id, patch);
        setMe((current) => (current?.person?.id === id ? { ...current, person } : current));
        await refreshWorkspace();
        return person;
      },
      async createAgent(input) {
        const agent = await client.createAgent(input);
        await refreshWorkspace();
        return agent;
      },
      agentProposals: (count, lang, signal) => client.agentProposals({ count, lang }, signal),
      async createListing(input) {
        const listing = await client.createListing(input);
        await refreshWorkspace();
        return listing;
      },
      async removeListing(id) {
        await client.removeListing(id);
        await refreshWorkspace();
      },
      async createTeam(input) {
        const team = await client.createTeam(input);
        await refreshWorkspace();
        return team;
      },
      async renameTeam(key, patch) {
        const team = await client.renameTeam(key, patch);
        await refreshWorkspace();
        return team;
      },
      async removeTeam(key) {
        await client.removeTeam(key);
        await refreshWorkspace();
      },
      async addTeamMember(key, personId) {
        const team = await client.addTeamMember(key, personId);
        await refreshWorkspace();
        return team;
      },
      async removeTeamMember(key, personId) {
        const team = await client.removeTeamMember(key, personId);
        await refreshWorkspace();
        return team;
      },
      async updateMe(patch) {
        const answer = await client.updateMe(patch);
        setMe(answer);
        return answer;
      },
      async updateWorkspace(patch) {
        const workspace = await client.updateWorkspace(patch);
        setMe((current) => (current === undefined ? undefined : { ...current, workspace }));
        // The member visibility may have changed: the people are read again under the new setting.
        await refreshWorkspace();
        return workspace;
      },
      async setWorkspacePackToken(token) {
        const workspace = await client.setWorkspacePackToken({ token });
        setMe((current) => (current === undefined ? undefined : { ...current, workspace }));
        return workspace;
      },
      async removeWorkspacePackToken() {
        const workspace = await client.removeWorkspacePackToken();
        setMe((current) => (current === undefined ? undefined : { ...current, workspace }));
        return workspace;
      },
      connectWorkspacePackToken: () => client.connectWorkspacePackToken(),
      memberDirectories: (signal) => client.memberDirectories(signal),
      readMemberDirectories: () => client.readMemberDirectories(),
      disconnectWorkspaceDirectory: () => client.disconnectWorkspaceDirectory(),
      workspacePackTokenConnection: (signal) => client.workspacePackTokenConnection(signal),
      async claimWorkspacePackTokenConnection(signal) {
        const state = await client.claimWorkspacePackTokenConnection(signal);
        if (state.status === "connected") {
          const { workspace } = state;
          setMe((current) => (current === undefined ? undefined : { ...current, workspace }));
        }
        return state;
      },
      cancelWorkspacePackTokenConnection: () => client.cancelWorkspacePackTokenConnection(),
      findPerson: (login, signal) => client.findPerson(login, signal),
      async refreshPlugins() {
        setPlugins((await client.plugins()).items);
      },
      async abandonRun(id) {
        const run = await scope().endRun(id, { status: "abandoned" });
        await refreshProject();
        return run;
      },
      async taskHistory(taskId, before, signal) {
        const page = await whileFeedSettles(
          () => scope().events(0, { task: taskId, latest: true, before, limit: PAGE_SIZE }, signal),
          { signal },
        );
        return {
          items: page.items,
          earlier: restOf({ total: page.total, more: page.more, held: page.items.length }),
        };
      },
      async taskHistoryAfter(taskId, from, signal) {
        const history: RestEvent[] = [];
        let after = from;
        for (let page = 0; page < FEED_MAX_PAGES; page += 1) {
          const from = after;
          const result = await whileFeedSettles(
            () => scope().events(from, { task: taskId }, signal),
            { signal },
          );
          history.push(...result.items);
          after = result.items.at(-1)?.id ?? after;
          if (!result.more) {
            break;
          }
        }
        return history;
      },
      taskComments: async (taskId, signal) => (await scope().comments(taskId, signal)).items,
      // A task has a bounded many runs (`MAX_RUNS_PER_TASK`), one page's worth.
      taskRuns: async (taskId, signal) =>
        (await scope().runs({ task: taskId, limit: LIST_LIMIT }, signal)).items,
      async taskDecisions(taskId, signal) {
        const items: RestDecision[] = [];
        for (let page = 0; page < DECISIONS_MAX_PAGES; page += 1) {
          const result = await scope().decisions(
            { task: taskId, limit: LIST_LIMIT, offset: page * LIST_LIMIT },
            signal,
          );
          items.push(...result.items);
          if (!result.more) {
            break;
          }
        }
        return items;
      },
      async decisionRecord(page, signal) {
        const offset = (Math.max(page, 1) - 1) * RECORD_PAGE_SIZE;
        const read = await scope().decisions(
          { open: false, limit: RECORD_PAGE_SIZE, offset },
          signal,
        );
        // A console from before `total` is counted as far as it was read.
        return {
          items: read.items,
          total: read.total ?? offset + read.items.length + (read.more ? 1 : 0),
        };
      },
      fetchDecision: (id, signal) => scope().decision(id, signal),
      comment: (taskId, input) => scope().comment(taskId, input),
      async createToken(input) {
        const made = await client.createToken(input);
        setTokens((await client.tokens()).items);
        return made;
      },
      async revokeToken(id) {
        await client.revokeToken(id);
        setTokens((current) => current.filter((token) => token.id !== id));
      },
      sessions: (signal) => client.sessions(signal),
      endSession: (id) => client.endSession(id),
      endOtherSessions: () => client.endOtherSessions(),
      packNotes: (query, signal) => client.packNotes(query, signal),
      closePackNote: (id, input) => client.closePackNote(id, input),
      rules: (signal) => client.rules(signal),
      writeRules: (input) => client.writeRules(input),
      archiveRules: () => client.archiveRules(),
      projectRules: (signal) => scope().rules(signal),
      connectRequest: (code, signal) => client.connectRequest(code, signal),
      approveConnection: (code, input) => client.approveConnection(code, input),
      denyConnection: (code) => client.denyConnection(code),
      personWork: (personId, signal) => client.personWork(personId, signal),
      personPlate: (personId, signal) => client.personPlate(personId, signal),
      personTokens: (personId, signal) => client.personTokens(personId, signal),
      revokePersonToken: (personId, tokenId) => client.revokePersonToken(personId, tokenId),
      async signOut() {
        await client.signOut();
        setMe((current) => (current === undefined ? undefined : { ...current, person: null }));
        setLoaded(false);
      },
    };
  }, [client, projectKey, refreshProject, refreshWorkspace, refreshMe]);

  return {
    me,
    error,
    failure,
    loaded,
    projects,
    people,
    listed,
    teams,
    agents,
    organization,
    categories,
    plugins,
    tokens,
    project,
    projectLoaded,
    projectError,
    projectFailure,
    live,
    tasks,
    decisions,
    goals,
    events,
    members,
    skills,
    projectPlugins,
    actions,
    reload,
  };
}
