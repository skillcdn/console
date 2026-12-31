import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  type ClientWrite,
  type CommentInput,
  type ConsoleClient,
  type DocumentFilter,
  type FileUpload,
  LIST_LIMIT,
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
  type RestErased,
  type RestEraseInput,
  type RestEvent,
  type RestEvents,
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
  type RestPeople,
  type RestPerson,
  type RestPersonFound,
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
  type RestWorkspaceUsage,
} from "./api.js";
import { followChanges } from "./changes-stream.js";
import { compareVersions, parseVersion } from "./compat.js";
import { PAGE_SIZE, RECORD_PAGE_SIZE, restOf } from "./components/paged.js";
import { whileFeedSettles } from "./feed-settles.js";
import { KEPT_AGAIN_MS, type Keeper, type Kept, type KeptOptions, keeperOf } from "./kept.js";
import { type OtherWindows, otherWindows } from "./other-windows.js";
import { BOARDS_OWN, keepProject, type ProjectKept } from "./project-data.js";

// What the console shows, and how it stays current. Everything a page shows of the console is
// kept by one keeper under one rule (`kept.ts`, ADR-0304): read again after every write this
// window made, whichever page or action sent it, when the one stream the window holds names it
// (ADR-0316), when the window comes back into view, and with a beat while it is in view, one read
// at a time, a failed one tried again. So are who is signed in with what waits for them, the
// workspace's lists (the projects, the people, the teams, the categories, the plugins, the agent
// accounts, the person's tokens), the project the page is on (`project-data.ts`) and a page's own
// lists.

/** How many pages of a task's own events are read for its thread, which is read from the beginning. */
const FEED_MAX_PAGES = 20;
/** How many pages of the decisions about one task are read by its page. */
const DECISIONS_MAX_PAGES = 20;

/** The lists of the workspace the console keeps (ADR-0304), by what a page says it shows. */
export type KeptList =
  "projects" | "people" | "teams" | "categories" | "plugins" | "agents" | "tokens";

export interface ConsoleActions {
  /**
   * Keeps something a page reads itself as the console's own data is kept (ADR-0304): read when
   * asked for (`again`), then after every write of the window, when it comes back into view
   * and with the beat, until it is ended (`stop`).
   */
  keep<T>(options: KeptOptions<T>): Kept;
  /**
   * A page says which list of the workspace it shows: read again now where it was not told of
   * all along, and every half a minute while it does where nothing tells of it. What is
   * answered ends it.
   */
  shows(list: KeptList): () => void;
  /** Reads the projects again and nothing else of the workspace, now. */
  refreshProjects(): Promise<void>;
  /** Reads the agent accounts again, now. */
  refreshAgents(): Promise<void>;
  /** Reads who is signed in again, now: the number beside My decisions and the mark on the bell with it. */
  refreshMe(): Promise<void>;
  /** Makes a project, whose owner the person becomes, with an image for its mark when one is given. */
  createProject(input: RestProjectInput, icon?: FileUpload): Promise<RestProject>;
  /** Changes the settings of the project the page is on, and its mark with them: `null` takes it away; for an owner. */
  updateProject(patch: RestProjectPatch, icon?: FileUpload | null): Promise<RestProject>;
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
  /** What the person made of a task of the project the page is on (ADR-0157): told of everything on it, of nothing but a comment that names them, or as their settings say. */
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
  /** Grows a decision's record: its context until it is answered, or what followed. */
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
  /** Erases a member who is out already (ADR-0352), in seven days or `now` (ADR-0406); for an administrator. The people are read again. */
  erasePerson(id: string, input?: RestEraseInput): Promise<RestErased>;
  /** Calls off an erasure that waits; for an administrator. The people are read again. */
  callOffErasure(id: string): Promise<RestPerson>;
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
  /** Keeps the person's language (ADR-0065), their front page, or that they closed the board's line on connecting an agent (ADR-0348). */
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
  /** What the workspace holds against what it may (ADR-0365), for an administrator. */
  workspaceUsage(signal?: AbortSignal): Promise<RestWorkspaceUsage>;
  /** How who is in is read (ADR-0242, ADR-0243), for an administrator: read as it stands, read again now, or the Workspace's directory let go of. */
  memberDirectories(signal?: AbortSignal): Promise<RestMemberDirectories>;
  readMemberDirectories(): Promise<RestMemberDirectories>;
  disconnectWorkspaceDirectory(): Promise<RestMemberDirectories>;
  /** One person of the workspace by their exact login, or nobody: what an owner lists someone the People page does not show by. */
  findPerson(login: string, signal?: AbortSignal): Promise<RestPersonFound | undefined>;
  /** Marks a run that will not come back as abandoned. */
  abandonRun(id: string): Promise<RestRun>;
  /**
   * What happened to one task of the project, a page of it `PAGE_SIZE` long, oldest first: the
   * newest page, or the newest before an event's number (`before`), and how many events happened
   * before it (ADR-0275); `undefined` where some did and how many is not known (`restOf`).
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
  /**
   * Leaves the pages of a session that ended (`sessionEnded`) for the sign-in, and asks once
   * more who is signed in: whoever signed in again in another window meanwhile is let in.
   */
  signInAgain(): void;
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
  /**
   * True once the session ended elsewhere while the pages were shown: signed out in another
   * window, ended from the list of sessions, run out. `me` and everything else stay as they
   * were and nothing is read any more, so that what a person was typing stays on the page to
   * be copied; whatever is sent is refused. `actions.signInAgain` leaves for the sign-in.
   */
  readonly sessionEnded?: boolean | undefined;
  /** The console's version as it was said last, with who is signed in or as the window's stream was opened. */
  readonly consoleVersion?: string | undefined;
  /** The latest version the window heard, where it is later than the one the page was opened on: the console moved, and the page is the one before. */
  readonly newVersion?: string | undefined;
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
  /** Whether the window hears of what changes as it changes: the stream it holds is there. */
  readonly live: boolean;
  readonly tasks: readonly RestTask[];
  /** The decisions of the project that wait for their answer: the answered are read a page at a time, `decisionRecord`. */
  readonly decisions: readonly RestDecision[];
  /** The roadmap of the project: its goals, the active first. */
  readonly goals: readonly RestGoal[];
  /** The project's events, oldest first. */
  readonly events: readonly RestEvent[];
  /**
   * How many times the events were begun anew, from the newest page, where the page was further
   * behind than it could catch up with: what lies between is not among them.
   */
  readonly eventsBegun?: number | undefined;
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

/** The words of a search as the API takes them: none for a blank. */
const searchWordsOf = (query: string): { readonly q?: string } =>
  query.trim() === "" ? {} : { q: query.trim() };

const wordsOf = (failure: unknown, fallback: string): string =>
  failure instanceof ApiError ? failure.message : fallback;

const isBehind = (page: RestEvents): boolean => page.behind === true;

/**
 * What a page that reads by itself reads again on: another value whenever something of interest,
 * as `about` says, happened in the project, or may have where the feed was begun anew.
 */
export const lastEventOf = (
  data: Pick<ConsoleData, "events" | "eventsBegun">,
  about: (event: RestEvent) => boolean,
): string => `${data.eventsBegun ?? 0}:${data.events.findLast(about)?.id ?? 0}`;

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

const PERSONS_OWN = /^\/api\/v1\/(?:me|notifications)(?:\/|$)/;
const SAID_TO_AN_AGENT = /^\/api\/v1\/agents\/[^/]+\/signals$/;
const PLUGINS_DOING = /^\/api\/v1\/plugins\/[^/]+\/(?:commands|invoke|files)(?:\/|$)/;

/**
 * Whether a write may have changed a list of the workspace: every write but those made often
 * that change none, to a board's own things (a task, a decision, a run, a goal, a page, a
 * file), to the person's own marks, a word said to an agent account, and what a plugin does
 * when its page asks it to, a command of its own, which writes to a board and to its own
 * records and to no list. A path this does not know is taken to change them: a list is read
 * once too often, never left stale. Who is signed in, with what waits for them, is read again
 * after every write.
 */
export function changesWorkspaceLists(write: ClientWrite): boolean {
  return (
    !BOARDS_OWN.test(write.path) &&
    !PERSONS_OWN.test(write.path) &&
    !SAID_TO_AN_AGENT.test(write.path) &&
    !PLUGINS_DOING.test(write.path)
  );
}

/** What a window left open heard of the console's version. */
export interface HeardVersions {
  /** The one the page was opened on: the first the console said. */
  readonly openedOn: string;
  /** The latest it said since, which is that one until a later one is said. */
  readonly latest: string;
}

/**
 * What a window holds of the console's version once it is said again: a later one, and nothing of
 * an older. While an update goes over the servers behind one address two versions answer in turn,
 * and an image may be put back: neither is news to the page a second time.
 */
export function heardVersion(held: HeardVersions | undefined, said: string): HeardVersions {
  if (held === undefined) {
    return { openedOn: said, latest: said };
  }
  const latest = parseVersion(held.latest);
  const heard = parseVersion(said);
  return latest !== undefined && heard !== undefined && compareVersions(heard, latest) > 0
    ? { ...held, latest: said }
    : held;
}

/** Where the answers of what is kept of the workspace go. */
export interface WorkspaceTaken {
  /** Who is signed in, to show: a person, or nobody where nobody was signed in before. */
  me(answer: RestMe): void;
  /**
   * Nobody answers where a person did: their session ended elsewhere. Everything kept was let
   * be, and whoever is told leaves the pages as they are, with what a person was typing.
   */
  ended(answer: RestMe): void;
  /**
   * Another person answers than the one before, signed in over them in another window of the
   * browser: everything kept was let be, the pages' own pieces among it, and every list was
   * taken as empty. Whoever is told shows nothing of the person before and opens the console
   * anew.
   */
  another(answer: RestMe): void;
  projects(items: readonly RestProject[]): void;
  people(answer: RestPeople): void;
  teams(items: readonly RestTeam[]): void;
  categories(items: readonly RestCategory[]): void;
  plugins(items: readonly RestPlugin[]): void;
  agents(items: readonly RestAgent[]): void;
  tokens(items: readonly RestToken[]): void;
  /**
   * Told once who is signed in and every list of theirs answered: the workspace stands,
   * whichever read was the last and however many tries of the keeper's it took.
   */
  loaded(): void;
}

export interface WorkspaceKept {
  /** Who is signed in, with what waits for them: read when it is told of and after every write. */
  readonly me: Kept;
  /** The workspace's lists: read when they are told of and after a write that may have changed them, and where nothing tells of them every few minutes, with every beat while a page shows one. */
  readonly lists: Readonly<Record<KeptList, Kept>>;
  /** Reads the lists again, now: all but the person's tokens, which are asked for by themselves. */
  again(): Promise<void>;
  /**
   * Told whom another window of the browser says is signed in, or that nobody is (`null`): asks
   * at once who it is, where the pages are shown to somebody else.
   */
  heard(personId: string | null): void;
  /**
   * Told that a request was refused because whoever the pages are shown to is signed in no more:
   * asks at once who is, and once, until that is answered. A read that fails is the keeper's to
   * try again, after its own pause, however many more are refused meanwhile.
   */
  doubted(): void;
  /** Lets everything be, until it is asked for again: the console is left, or is read anew. */
  rest(): void;
  /** The person went, by themselves or from a page whose session had ended: the pages are shown to nobody, and to whoever is signed in next. */
  leave(): void;
}

/**
 * What the console keeps of the workspace (ADR-0304), each piece under the keeper's one rule:
 * who is signed in, with the decisions that wait for them and what they have not read, and the
 * lists every page draws from. No React here: the hook hands in where an answer goes, and a
 * test keeps a workspace with a client and a clock of its own.
 */
export function keepWorkspace(
  keeper: Keeper,
  client: ConsoleClient,
  taken: WorkspaceTaken,
): WorkspaceKept {
  /** The lists that answered since everything was last let be. */
  const answered = new Set<KeptList>();
  /** Who is signed in, as last answered, by id; and whether a token asks, which lists no tokens. */
  let person: string | undefined;
  let byToken = false;
  /**
   * Whom the pages are shown to, by id: who is signed in, and still who was once the session
   * ended elsewhere (`over`), since what they were shown and what they typed is on the page yet.
   */
  let shownTo: string | undefined;
  let over = false;
  /** When a request that was refused last had who is signed in asked, where no answer came since. */
  let askedAt: number | undefined;
  const show = (to: string | undefined): void => {
    shownTo = to;
    over = false;
    client.shownTo?.(to);
  };
  let stood = false;
  /** Says that the workspace stands, once: who is signed in and every list of theirs answered. */
  const stand = (): void => {
    if (stood || person === undefined) {
      return;
    }
    for (const name of Object.keys(lists) as KeptList[]) {
      if (!answered.has(name) && !(name === "tokens" && byToken)) {
        return;
      }
    }
    stood = true;
    taken.loaded();
  };
  const list = <T>(
    name: KeptList,
    read: (signal: AbortSignal) => Promise<T>,
    take: (answer: T) => void,
    shownOn?: readonly string[],
  ): Kept =>
    keeper.keep({
      read,
      take: (answer) => {
        take(answer);
        answered.add(name);
        stand();
      },
      again: "seldom",
      on: [name],
      shownOn,
      after: changesWorkspaceLists,
    });
  const lists: Record<KeptList, Kept> = {
    projects: list(
      "projects",
      (signal) => client.projects(signal),
      (answer) => taken.projects(answer.items),
      // The decisions that wait in each are counted on it, for a page that shows them.
      ["project:"],
    ),
    people: list(
      "people",
      (signal) => client.people(signal),
      (answer) => taken.people(answer),
    ),
    teams: list(
      "teams",
      (signal) => client.teams(signal),
      (answer) => taken.teams(answer.items),
    ),
    categories: list(
      "categories",
      (signal) => client.categories(signal),
      (answer) => taken.categories(answer.items),
    ),
    plugins: list(
      "plugins",
      (signal) => client.plugins(signal),
      (answer) => taken.plugins(answer.items),
    ),
    agents: list(
      "agents",
      (signal) => client.agents(signal),
      (answer) => taken.agents(answer.items),
      // How each stands, which its runner says many times a day, for a page that shows them.
      ["agent:"],
    ),
    tokens: list(
      "tokens",
      (signal) => client.tokens(signal),
      (answer) => taken.tokens(answer.items),
    ),
  };
  const withMe = [
    lists.projects,
    lists.people,
    lists.categories,
    lists.plugins,
    lists.teams,
    lists.agents,
  ];
  const rest = (): void => {
    me.rest();
    for (const one of Object.values(lists)) {
      one.rest();
    }
    answered.clear();
    person = undefined;
    byToken = false;
    stood = false;
    askedAt = undefined;
  };
  const me = keeper.keep({
    again: "told",
    on: ["me"],
    read: (signal) => client.me(signal),
    take: (answer) => {
      askedAt = undefined;
      if (answer.person !== null && shownTo !== undefined && shownTo !== answer.person.id) {
        // Another person than the one every piece was read for, whose session may have ended
        // before: nothing of it is theirs. All of it is let be, what the pages keep by
        // themselves too, and the console opens anew.
        keeper.rest();
        rest();
        show(answer.person.id);
        taken.projects([]);
        taken.people({ items: [], listed: [], organization: null });
        taken.teams([]);
        taken.categories([]);
        taken.plugins([]);
        taken.agents([]);
        taken.tokens([]);
        taken.another(answer);
        return;
      }
      if (answer.person === null) {
        // Nobody is signed in, here or any more: nothing is theirs to read, of the workspace
        // or of a page, and every answer would be a refusal.
        keeper.rest();
        rest();
        if (shownTo === undefined) {
          taken.me(answer);
        } else {
          over = true;
          taken.ended(answer);
        }
        return;
      }
      if (over) {
        // The same person, back in another window: the page says that the session ended and how
        // to go on, which opens it anew. Taken here, it would look current and be read no more.
        rest();
        return;
      }
      show(answer.person.id);
      taken.me(answer);
      person = answer.person.id;
      byToken = answer.agent !== null;
      if (byToken) {
        // A token cannot list tokens: a console that holds one has none to show, and the
        // workspace stands without them.
        lists.tokens.rest();
        answered.delete("tokens");
        taken.tokens([]);
      }
      stand();
    },
  });
  /** Asks who is signed in, where the pages are shown to somebody: a read that fails is tried again by the keeper. */
  const ask = (): void => {
    if (shownTo !== undefined) {
      me.again().catch(() => undefined);
    }
  };
  return {
    me,
    lists,
    again: async () => {
      await Promise.all(withMe.map((one) => one.again()));
    },
    heard(personId) {
      // That nobody is, where the session is known to have ended, says nothing new.
      if (personId !== shownTo && !(over && personId === null)) {
        ask();
      }
    },
    doubted() {
      if (shownTo === undefined) {
        return;
      }
      // Once a beat, where nothing answers: what stands in front of the console may refuse that
      // question too, for a moment, and the session end after it. Said of a clock set back too.
      const at = keeper.now();
      if (askedAt === undefined || Math.abs(at - askedAt) >= KEPT_AGAIN_MS) {
        askedAt = at;
        ask();
      }
    },
    // Whom the pages are shown to stays: read anew, they are still that person's, and whoever
    // else answers by then has them begun anew.
    rest,
    leave() {
      rest();
      show(undefined);
    },
  };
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
  const [consoleVersion, setConsoleVersion] = useState<string | undefined>(undefined);
  const [versions, setVersions] = useState<HeardVersions | undefined>(undefined);
  const hearVersion = useCallback((said: string) => {
    setConsoleVersion(said);
    setVersions((held) => heardVersion(held, said));
  }, []);
  const [tasks, setTasks] = useState<readonly RestTask[]>([]);
  const [decisions, setDecisions] = useState<readonly RestDecision[]>([]);
  const [goals, setGoals] = useState<readonly RestGoal[]>([]);
  const [events, setEvents] = useState<readonly RestEvent[]>([]);
  const [eventsBegun, setEventsBegun] = useState(0);
  const [members, setMembers] = useState<readonly RestMember[]>([]);
  const [skills, setSkills] = useState<RestSkills | undefined>(undefined);
  const [projectPlugins, setProjectPlugins] = useState<readonly RestRulesPlugin[]>([]);
  const [generation, setGeneration] = useState(0);
  /** The answer that nobody is signed in any more, while the pages of the session that ended stay. */
  const [ended, setEnded] = useState<RestMe | undefined>(undefined);
  const endedAs = useRef<RestMe | undefined>(undefined);
  const signedIn = me?.person !== null && me !== undefined;

  const reload = useCallback(() => setGeneration((current) => current + 1), []);

  // One keeper for everything the pages of this client show (ADR-0304), told of every write
  // the client makes, whichever page or action sent it.
  const keeper = keeperOf(client);
  useEffect(() => client.onWrite?.((write) => keeper.wrote(write)), [client, keeper]);
  /** Who is signed in as last answered, for the load that waits for it. */
  const answered = useRef<RestMe | undefined>(undefined);
  /** Whether the workspace stands, for a read that failed to be said only while it does not. */
  const stands = useRef(false);
  const kept = useMemo(
    () =>
      keepWorkspace(keeper, client, {
        me: (answer) => {
          hearVersion(answer.console.version);
          answered.current = answer;
          endedAs.current = undefined;
          setEnded(undefined);
          setMe(answer);
          if (answer.person === null) {
            stands.current = false;
            setLoaded(false);
          }
        },
        ended: (answer) => {
          // The pages stay as they are, a form with what was typed into it among them: the
          // sign-in page in their place would take it with them. Nothing is read behind
          // them, and a page says where to go.
          endedAs.current = answer;
          setEnded(answer);
        },
        another: (answer) => {
          // Nothing of the person before stays on the page: the pages go, as they do while
          // the workspace loads, and everything is asked for anew, the project the page is on
          // with it.
          answered.current = answer;
          stands.current = false;
          endedAs.current = undefined;
          setEnded(undefined);
          setMe(answer);
          setLoaded(false);
          reload();
        },
        loaded: () => {
          // Every list answered, at once or at a later try of the keeper's: what was said of
          // a read that failed as the console opened is said no more.
          stands.current = true;
          setLoaded(true);
          setError(undefined);
          setFailure(undefined);
        },
        projects: setProjects,
        people: (answer) => {
          setPeople(answer.items);
          setListed(answer.listed);
          setOrganization(answer.organization);
        },
        teams: setTeams,
        categories: setCategories,
        plugins: setPlugins,
        agents: setAgents,
        tokens: setTokens,
      }),
    [keeper, client, reload, hearVersion],
  );

  /** The project the page is on, as it is kept; none where it is on no project. */
  const onProject = useRef<ProjectKept | undefined>(undefined);
  /** Whether the window hears of everything it is told by name, for a project opened from now on. */
  const hearing = useRef(false);

  // Who is signed in, then the workspace: the projects, the people, the person's tokens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` is the trigger
  useEffect(() => {
    let over = false;
    stands.current = false;
    setError(undefined);
    setFailure(undefined);
    /**
     * A read that failed as the console opened is said, and is no end: the keeper tries it
     * again, and the workspace stands once everything answered (`loaded`), which takes the
     * words away. Said only while it does not stand.
     */
    const say = (failure: unknown, words: string): void => {
      if (!over && !stands.current) {
        setFailure(failure);
        setError(wordsOf(failure, words));
      }
    };
    const run = async () => {
      // The workspace's lists and the person's tokens are asked for along with who is signed
      // in, rather than once that answer has come: a round trip fewer before a page stands.
      // Where nobody is signed in they are given up unheard, and so are the tokens where an
      // agent's token asks, since a token cannot list tokens: a console that holds one has none
      // to show.
      const lists = kept.again();
      const mine = kept.lists.tokens.again();
      lists.catch(() => undefined);
      mine.catch(() => undefined);
      try {
        await kept.me.again();
      } catch (failure) {
        say(failure, "The server could not be reached.");
        return;
      }
      const answer = answered.current;
      if (over || answer === undefined || answer.person === null) {
        // Nobody: everything was let be as the answer was taken.
        return;
      }
      try {
        await lists;
        if (answer.agent === null) {
          await mine;
        }
      } catch (failure) {
        say(failure, "The workspace could not be loaded.");
      }
    };
    void run();
    return () => {
      over = true;
      kept.rest();
    };
  }, [client, generation, kept]);

  // One browser holds one session for all of its windows: another window that signs somebody
  // else in, or out, says so to this one, and a request that is refused for it says it too, where
  // no window did (ADR-0334). Who is signed in is asked at either.
  useEffect(() => client.onSignedOut?.(kept.doubted), [client, kept]);
  const windows = useRef<OtherWindows | undefined>(undefined);
  useEffect(() => {
    if (client.streams === false) {
      // A token's own console: whoever signs in at a browser changes nothing here.
      return;
    }
    const others = otherWindows(kept.heard);
    windows.current = others;
    return () => {
      windows.current = undefined;
      others?.close();
    };
  }, [client, kept]);
  const listener = ended === undefined ? me?.person?.id : undefined;
  const nobody = me !== undefined && listener === undefined;
  useEffect(() => {
    if (listener !== undefined || nobody) {
      windows.current?.say(listener ?? null);
    }
  }, [listener, nobody]);

  // What changed, by name, for as long as somebody is signed in and the window is looked at: the
  // one stream the window holds (ADR-0316), whose say the keeper reads after.
  useEffect(() => {
    if (listener === undefined || client.streams === false) {
      return;
    }
    return followChanges({
      url: (away) => client.changesUrl(away),
      onNames: (names, all) => keeper.told(names, all),
      onVersion: hearVersion,
      onLive: (hears, untold) => {
        keeper.live(hears, untold);
        hearing.current = hears && !untold.includes("people");
        onProject.current?.live(hearing.current);
        setLive(hears);
      },
    });
  }, [client, keeper, listener, hearVersion]);

  // The project the page is on, kept for as long as the page is on it. Another project, or none,
  // starts over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` is the trigger
  useEffect(() => {
    const nothing = (): void => {
      setProject(undefined);
      setProjectLoaded(false);
      setTasks([]);
      setDecisions([]);
      setGoals([]);
      setEvents([]);
      setMembers([]);
      setSkills(undefined);
      setProjectPlugins([]);
    };
    const say = (failure: unknown): void => {
      setProjectFailure(failure);
      setProjectError(wordsOf(failure, "The project could not be loaded."));
    };
    nothing();
    setProjectError(undefined);
    setProjectFailure(undefined);
    if (projectKey === undefined || !signedIn) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    /** The skills are someone else's to serve: asked for on their own, so that the board stands without them. */
    const readSkills = async (): Promise<void> => {
      let answer: RestSkills;
      try {
        answer = await client.project(projectKey).skills(signal);
      } catch {
        // No answer at all is said on the page as the deployment being out of reach, rather
        // than waited for.
        answer = {
          address: null,
          source: "",
          page: null,
          status: "unavailable",
          refusal: null,
          items: [],
          mount: null,
        };
      }
      if (!signal.aborted) {
        setSkills(answer);
      }
    };
    let stood = false;
    const held = keepProject(keeper, client, projectKey, {
      project: setProject,
      members: setMembers,
      plugins: setProjectPlugins,
      tasks: setTasks,
      events: (items, anew) => {
        setEvents(items);
        if (anew) {
          setEventsBegun((times) => times + 1);
        }
      },
      decisions: setDecisions,
      goals: setGoals,
      loaded: () => {
        // At once or at a later try of the keeper's: what was said of a read that failed is
        // said no more.
        stood = true;
        setProjectLoaded(true);
        setProjectError(undefined);
        setProjectFailure(undefined);
        void readSkills();
      },
      gone: (failure) => {
        nothing();
        say(failure);
      },
    });
    held.live(hearing.current);
    onProject.current = held;
    held.again().catch((failure: unknown) => {
      if (!signal.aborted && !stood) {
        say(failure);
      }
    });
    return () => {
      controller.abort();
      held.stop();
      onProject.current = undefined;
    };
  }, [client, projectKey, signedIn, generation, keeper]);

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
        await kept.lists.categories.again();
      } catch {
        setCategories((current) => withCategory(current, category));
      }
    };
    const refreshWorkspace = kept.again;
    /**
     * A piece of the project read again after a write whose answer does not say what the page
     * shows of it. Where that fails the write stands all the same, and the keeper tries again.
     */
    const readAgain = async (piece: "about" | "board"): Promise<void> => {
      await onProject.current?.[piece].again().catch(() => undefined);
    };
    return {
      keep: keeper.keep,
      shows: (list) => kept.lists[list].shown(),
      refreshProjects: () => kept.lists.projects.again(),
      refreshAgents: () => kept.lists.agents.again(),
      refreshMe: () => kept.me.again(),
      async createProject(input, icon) {
        const made = await client.createProject(input);
        const marked = icon === undefined ? made : await client.project(made.key).setIcon(icon);
        await refreshWorkspace();
        return marked;
      },
      async updateProject(patch, icon) {
        // Both are written before the lists are read again: while they are, somebody else may
        // sign in at another window, and what is sent then goes in their name.
        const project = scope();
        let changed = await project.update(patch);
        onProject.current?.wrote.project(changed);
        if (icon !== undefined) {
          changed = await (icon === null ? project.removeIcon() : project.setIcon(icon));
          onProject.current?.wrote.project(changed);
        }
        await refreshWorkspace();
        return changed;
      },
      async archiveProject() {
        const changed = await scope().archive();
        onProject.current?.wrote.project(changed);
        await refreshWorkspace();
        return changed;
      },
      async restoreProject() {
        const changed = await scope().restore();
        onProject.current?.wrote.project(changed);
        await refreshWorkspace();
        return changed;
      },
      archivedProjects: async (signal) => (await client.archivedProjects(signal)).items,
      async setProjectIcon(input) {
        const changed = await scope().setIcon(input);
        onProject.current?.wrote.project(changed);
        await refreshWorkspace();
        return changed;
      },
      async removeProjectIcon() {
        const changed = await scope().removeIcon();
        onProject.current?.wrote.project(changed);
        await refreshWorkspace();
        return changed;
      },
      async setPackToken(token) {
        const changed = await scope().setPackToken({ token });
        onProject.current?.wrote.project(changed);
        return changed;
      },
      async removePackToken() {
        const changed = await scope().removePackToken();
        onProject.current?.wrote.project(changed);
        return changed;
      },
      connectPackToken: () => scope().connectPackToken(),
      packTokenConnection: (signal) => scope().packTokenConnection(signal),
      async claimPackTokenConnection(signal) {
        const state = await scope().claimPackTokenConnection(signal);
        if (state.status === "connected") {
          onProject.current?.wrote.project(state.project);
        }
        return state;
      },
      cancelPackTokenConnection: () => scope().cancelPackTokenConnection(),
      async addMember(input) {
        const member = await scope().addMember(input);
        await readAgain("about");
        return member;
      },
      async updateMember(personId, patch) {
        const member = await scope().updateMember(personId, patch);
        await readAgain("about");
        return member;
      },
      async removeMember(personId) {
        await scope().removeMember(personId);
        await readAgain("about");
      },
      async createTask(input) {
        const task = await scope().createTask(input);
        onProject.current?.wrote.task(task);
        return task;
      },
      async updateTask(id, patch) {
        const task = await scope().updateTask(id, patch);
        onProject.current?.wrote.task(task);
        return task;
      },
      async giveVerdict(id, input) {
        const given = await scope().giveVerdict(id, input);
        onProject.current?.wrote.task(given.task);
        return given;
      },
      fetchTask: (ref, signal) => scope().task(ref, signal),
      taskFollow: (ref, signal) => scope().taskFollow(ref, signal),
      followTask: (ref, on) => scope().followTask(ref, on),
      notifications: (filter, signal) => client.notifications(filter, signal),
      // The mark on the bell goes by itself: who is signed in is read again after every write.
      readNotifications: (input) => client.readNotifications(input),
      notificationSettings: (signal) => client.notificationSettings(signal),
      updateNotificationSettings: (input) => client.updateNotificationSettings(input),
      async archiveTask(id) {
        const task = await scope().archiveTask(id);
        onProject.current?.wrote.task(task);
        return task;
      },
      async restoreTask(id) {
        const task = await scope().restoreTask(id);
        onProject.current?.wrote.task(task);
        return task;
      },
      async archiveGoalTasks(goalId) {
        const { archived } = await scope().archiveTasksOfGoal(goalId);
        await readAgain("board");
        return archived;
      },
      archivedTasks: (page, signal) => scope().tasks({ archived: true, ...page }, signal),
      findTasks: (query, page, signal) =>
        scope().tasks({ archived: false, ...searchWordsOf(query), ...page }, signal),
      findGoals: (query, page, signal) =>
        scope().goals({ open: true, ...searchWordsOf(query), ...page }, signal),
      // What waits for the person, the count beside My decisions, follows a decision raised,
      // answered or handed on as it follows every write: no action names it.
      async raiseDecision(input, files) {
        const decision = await scope().raiseDecision(input, files);
        onProject.current?.wrote.decision(decision);
        return decision;
      },
      answerDecisionIn: (projectKey, id, input) =>
        client.project(projectKey).answerDecision(id, input),
      async answerDecision(id, input) {
        try {
          const decision = await scope().answerDecision(id, input);
          onProject.current?.wrote.decision(decision);
          return decision;
        } catch (failure) {
          // Refused, since it asks something else by now: the pages show what, to be answered anew.
          if (failure instanceof ApiError && failure.decision !== undefined) {
            onProject.current?.wrote.decision(failure.decision);
          }
          throw failure;
        }
      },
      async updateDecision(id, patch) {
        const decision = await scope().updateDecision(id, patch);
        onProject.current?.wrote.decision(decision);
        return decision;
      },
      async addressDecision(id, deciderIds) {
        const decision = await scope().addressDecision(id, deciderIds);
        onProject.current?.wrote.decision(decision);
        return decision;
      },
      addressDecisionIn: (projectKey, id, deciderIds) =>
        client.project(projectKey).addressDecision(id, deciderIds),
      membersOf: async (projectKey, signal) =>
        (await client.project(projectKey).members(signal)).items.map((member) => member.person),
      async createGoal(input) {
        const goal = await scope().createGoal(input);
        onProject.current?.wrote.goal(goal);
        return goal;
      },
      async updateGoal(id, patch) {
        const goal = await scope().updateGoal(id, patch);
        onProject.current?.wrote.goal(goal);
        return goal;
      },
      work: (signal) => client.work(signal),
      plate: (signal) => client.plate(signal),
      myDecisions: (filter, signal) => client.myDecisions(filter, signal),
      reachDecision: (id, signal) => client.decision(id, signal),
      answerReachedDecision: (id, input) => client.answerDecision(id, input),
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
      async erasePerson(id, input) {
        const erased = await client.erasePerson(id, input);
        await refreshWorkspace();
        return erased;
      },
      async callOffErasure(id) {
        const person = await client.callOffErasure(id);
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
      workspaceUsage: (signal) => client.workspaceUsage(signal),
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
      refreshPlugins: () => kept.lists.plugins.again(),
      async abandonRun(id) {
        const run = await scope().endRun(id, { status: "abandoned" });
        await readAgain("board");
        return run;
      },
      async taskHistory(taskId, before, signal) {
        const page = await whileFeedSettles(
          () => scope().events(0, { task: taskId, latest: true, before, limit: PAGE_SIZE }, signal),
          { signal, behind: isBehind },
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
            { signal, behind: isBehind },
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
        return { items: read.items, total: read.total };
      },
      fetchDecision: (id, signal) => scope().decision(id, signal),
      comment: (taskId, input) => scope().comment(taskId, input),
      async createToken(input) {
        const made = await client.createToken(input);
        await kept.lists.tokens.again();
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
        // Nobody is signed in: nothing of the workspace is read again.
        kept.leave();
        stands.current = false;
        setMe((current) => (current === undefined ? undefined : { ...current, person: null }));
        setLoaded(false);
      },
      signInAgain() {
        const nobody = endedAs.current;
        if (nobody === undefined) {
          return;
        }
        kept.leave();
        endedAs.current = undefined;
        stands.current = false;
        answered.current = nobody;
        setEnded(undefined);
        setMe(nobody);
        setLoaded(false);
        // Asked once more: whoever signed in again in another window meanwhile is let in.
        reload();
      },
    };
  }, [client, projectKey, keeper, kept, reload]);

  return {
    me,
    error,
    failure,
    loaded,
    sessionEnded: ended !== undefined,
    consoleVersion,
    newVersion: versions?.latest === versions?.openedOn ? undefined : versions?.latest,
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
    eventsBegun,
    members,
    skills,
    projectPlugins,
    actions,
    reload,
  };
}
