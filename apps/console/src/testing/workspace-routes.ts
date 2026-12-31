import type { Hono } from "hono";
import { declaredBy } from "../http/query.js";
import { bearer, formOf } from "./api.js";
import { tinyPng } from "./picture-bytes.js";
import {
  eventOf,
  formBody,
  heartbeatOf,
  KINDS,
  type Kind,
  type Refs,
  RUNNING,
  type Seeded,
} from "./workspace-seed.js";
import type { Answered } from "./workspaces-api.js";

// Test support: how every route of the API is asked for a thing of a workspace's (ADR-0371): what
// each parameter of a path stands for, by its place in it, what each of a query does, by its name,
// and what the routes that need more are asked with. A new route needs nothing here where its path says it all and it changes nothing;
// `src/workspaces-isolation.int.test.ts` fails on one that does need it. Not compiled.

/** Who asks for what is their own: the administrator and the agent account on the pages, the account's runner, and nobody. */
export type Asker = "ada" | "mira" | "runner" | "nobody";

export interface Given {
  /** Who is answered at their own workspace; the administrator's session where left out. */
  readonly as?: Asker;
  /** What a parameter of the path stands for, where its place in the path does not say it. */
  readonly params?: Readonly<Record<string, Kind>>;
  readonly query?: (refs: Refs) => Readonly<Record<string, string>>;
  /** What the request carries: JSON, or a form. Every route that changes something says it, and one that reads none says so. */
  readonly body?: "none" | ((refs: Refs, of: Seeded) => unknown);
  /** What its own asker is answered where that is no success, as `status code`, with why beside it. */
  readonly own?: string;
  /** Why it answers whoever asks, with nothing that is a member's: every other route refuses nobody. */
  readonly open?: string;
  /** Whether what it writes is the asker's own whoever asks: it is not asked for nobody. */
  readonly leaves?: true;
  /**
   * Why its answer has no word of the workspace that gives it, so that another's in its place
   * would not be known: every other route's says something of its own, but for one that is
   * `open`.
   */
  readonly anyones?: string;
  /** Whether its answer is a stream, which does not end by itself. */
  readonly stream?: true;
  /** When it is asked for its own, where what it does would take from the others: the higher, the later. */
  readonly turn?: number;
}

/**
 * What a parameter stands for, by the words before it: the longest that fits decides. A number is
 * a workspace's own as little as a page is, so it is asked as it is.
 */
export const BY_PLACE: Readonly<Record<string, Kind | { readonly is: string }>> = {
  "/projects/": "project",
  "/projects/:key/members/": "person",
  "/projects/:key/tasks/": "task",
  "/projects/:key/goals/": "goal",
  "/projects/:key/runs/": "run",
  "/projects/:key/decisions/": "openDecision",
  "/projects/:key/files/": "file",
  "/projects/:key/docs/": "doc",
  "/projects/:key/docs/:path/versions/": { is: "1" },
  "/projects/:key/docs/:path/files/": "docFile",
  "/decisions/": "decision",
  "/decisions/:id/files/": "decisionFile",
  "/people/": "person",
  "/people/:id/tokens/": "token",
  "/teams/": "team",
  "/teams/:key/members/": "person",
  "/categories/": "category",
  "/listings/": "listing",
  "/tokens/": "token",
  "/api/v1/sessions/": "session",
  "/connect/": "connectCode",
  "/setup/": "setupCode",
  "/pack-notes/": "note",
  "/agents/": "agent",
  "/secrets/": "secret",
  "/secret-offers/": "offer",
  "/secret-approvals/": "approval",
  "/sign-ins/": "agentSession",
  "/product-sign-ins/": { is: "codex-cloud" },
  "/environments/": "environment",
  "/wakes/": "wake",
  "/signals/": { is: "2" },
  "/signals/:number/files/": "signalFile",
  "/agents/:handle/sessions/": "transcript",
  "/agents/me/sessions/": "transcript",
  "/sessions/:id/events/": { is: "2" },
  "/sessions/:id/files/": "transcriptFile",
  "/plugin-runtime/assets/": { is: "none.woff2" },
  "/auth/": { is: "gh" },
  "/operator/v1/workspaces/": { is: "acme" },
  "/operator/v1/invitations/": { is: "00000000-0000-4000-8000-000000000000" },
};

/**
 * What a parameter of a query stands for, by its name, taken from what each route declares
 * (`http/query.ts`): each that names a thing is asked by itself, and one that names none is
 * `null`, a number, a moment, or a word that is the same at every workspace.
 */
export const BY_QUERY: Readonly<Record<string, Kind | null>> = {
  category: "category",
  decision: "decision",
  document: "docId",
  folder: "doc",
  goal: "goal",
  login: "login",
  person: "person",
  // A search: what is found by a word only one of them has.
  q: "doc",
  run: "run",
  task: "task",
  worker: "person",
  after: null,
  archived: null,
  away: null,
  before: null,
  brief: null,
  count: null,
  cursor: null,
  dueBy: null,
  heading: null,
  lang: null,
  latest: null,
  limit: null,
  mine: null,
  offset: null,
  open: null,
  // A file's path in a pack, which is the machine's.
  path: null,
  preview: null,
  query: null,
  raised: null,
  since: null,
  src: null,
  state: null,
  tasks: null,
  through: null,
  unassigned: null,
  unread: null,
  wait: null,
  // A workspace's short name, which the deployment's operators alone ask by.
  workspace: null,
};

/**
 * What a plugin's routes are answered with: the deployment this list is asked of names no
 * `PLUGINS_DIR`, so nobody has one. `src/tenancy/plugins.int.test.ts` asks one plugin in two
 * workspaces what it keeps of each (ADR-0372).
 */
export const OF_A_PLUGIN = /^\/api\/v1\/plugins\/:key(?:\/|$)/;

const png = () => ({ name: "a.png", type: "image/png", bytes: tinyPng() });
const text = () => ({ name: "a.txt", type: "text/plain", bytes: "a line" });
const PREVIEW = { query: () => ({ preview: "1024" }) } as const;
const SKILL = { query: () => ({ path: "review/SKILL.md" }) } as const;
const DOCUMENT = { query: () => ({ path: "docs/how.md" }) } as const;
const FOUND = { query: () => ({ query: "diff" }) } as const;
const STREAM = { stream: true } as const;
const NO_BODY = { body: "none" } as const;
const OPEN_PAGE = "the workspace says who it is and how to come in";
const THE_MACHINES = "the machine's pack, which every workspace reads";
/** A workspace as an operator's page showed it, by an id: these are asked by nobody who operates anything. */
const SHOWN = { workspace: "00000000-0000-4000-8000-000000000000" } as const;
const NO_DIRECTORY =
  "that nothing but the workspace itself says who is in it: a directory is a deployment's of one";
const NO_CODE = "whether a code is out: a pack of the machine is read with none";

/** The arguments of the routes that need any, by method and path. */
export const GIVEN: Readonly<Record<string, Given>> = {
  // --- The way in.
  "GET /auth/:provider/login": { as: "nobody", open: "where a sign-in begins" },
  "GET /auth/ticket": { as: "nobody", open: "where a sign-in comes back to" },
  "GET /auth/:provider/callback": {
    as: "nobody",
    open: "a provider sends nobody back to a workspace",
    own: "404 not_found",
  },
  "POST /auth/logout": { ...NO_BODY, open: "ends a session where there is one", turn: 10 },
  "POST /api/v1/connect": {
    as: "nobody",
    body: () => ({ agent: "a laptop" }),
    open: "asks for a code, which a member of the workspace approves",
    leaves: true,
  },
  "POST /api/v1/connect/claim": {
    as: "nobody",
    body: (r) => ({ secret: r.claimSecret }),
    open: "asks after a code by the secret given with it",
  },
  "POST /api/v1/connect/:code/approve": { body: () => ({ name: "a laptop" }) },
  "POST /api/v1/connect/:code/deny": { ...NO_BODY, params: { code: "denyCode" } },
  "GET /api/v1/setup/:code": { as: "nobody", open: "what an invitation opens, for who holds it" },
  "GET /api/v1/me": { open: OPEN_PAGE },
  "PATCH /api/v1/me": { body: () => ({ language: "en" }) },
  "DELETE /api/v1/me/token": {
    ...NO_BODY,
    own: "400 request.invalid",
    turn: 9,
  },
  "GET /api/v1/me/manager": { as: "mira" },
  "GET /healthz": { as: "nobody", open: "the process's own" },
  "GET /readyz": { as: "nobody", open: "the process's own" },
  // --- The front door, for whoever operates the deployment, which nobody of a workspace does by it.
  "POST /operator/v1/sign-out": NO_BODY,
  "POST /operator/v1/workspaces": {
    body: () => ({ slug: "later", name: "Later", administrator: "ada" }),
  },
  "PUT /operator/v1/workspaces/:slug/limits": {
    body: () => ({
      ...SHOWN,
      from: "as-it-was",
      set: "default",
      bounds: { projects: 1 },
      until: null,
    }),
  },
  "PUT /operator/v1/workspaces/:slug/name": {
    body: () => ({ ...SHOWN, from: "acme", name: "Later" }),
  },
  "PUT /operator/v1/workspaces/:slug/host": {
    body: () => ({
      ...SHOWN,
      from: "acme.console.example.com",
      host: "later.console.example.com",
    }),
  },
  "PUT /operator/v1/workspaces/:slug/standing": {
    body: () => ({ ...SHOWN, from: "active", state: "suspended" }),
  },
  "POST /operator/v1/workspaces/:slug/administrators": {
    body: () => ({ ...SHOWN, administrator: "bob" }),
  },
  "POST /operator/v1/invitations": { body: () => ({ set: "default", days: 7 }) },
  "DELETE /operator/v1/invitations/:id": NO_BODY,
  "POST /operator/v1/*": NO_BODY,
  // --- And for whoever is signed in to nothing there, which a sign-in to a workspace is not.
  "POST /front/v1/sign-out": NO_BODY,
  "POST /front/v1/invitation": { body: () => ({ code: "none" }) },
  "POST /front/v1/invitation/workspace": {
    body: () => ({ code: "none", name: "Later", label: "later" }),
  },
  "POST /front/v1/*": NO_BODY,
  // --- What everyone's pages are made of.
  "GET /api/v1/changes": STREAM,
  "GET /api/v1/pictures": {
    query: () => ({ src: "https://127.0.0.1/a.png" }),
    own: "403 picture.refused",
  },
  "GET /api/v1/plugin-runtime/console.css": { open: "the console's own style" },
  "GET /api/v1/plugin-runtime/fonts.css": { open: "the console's own fonts" },
  "GET /api/v1/plugin-runtime/assets/:file": {
    open: "the console's own fonts",
    own: "404 not_found",
  },
  "GET /api/v1/plugins": { anyones: "no plugin is installed where these are asked" },
  // --- The workspace.
  "GET /api/v1/workspace/hosting": {
    anyones: "whether agent accounts are run at the console, and how many: numbers alone",
  },
  "GET /api/v1/workspace/usage": {
    anyones: "numbers alone, held by a test of their own: what is written at one of them",
  },
  "GET /api/v1/workspace/directory": { anyones: NO_DIRECTORY },
  "POST /api/v1/workspace/directory/read": { ...NO_BODY, anyones: NO_DIRECTORY },
  "PATCH /api/v1/workspace": {
    body: (r) => ({ contact: "the front desk", packKeeperId: r.person }),
  },
  "PUT /api/v1/rules": { body: () => ({ body: "The rules.", baseVersion: 1 }) },
  "POST /api/v1/rules/archive": { ...NO_BODY, turn: 5 },
  "PUT /api/v1/workspace/pack-token": { body: () => ({ token: "scdn_repo_invented" }) },
  "DELETE /api/v1/workspace/pack-token": { ...NO_BODY, turn: 5 },
  "POST /api/v1/workspace/pack-token/connect": {
    ...NO_BODY,
    own: "400 workspace.pack_connect_refused",
  },
  "GET /api/v1/workspace/pack-token/connect": { anyones: NO_CODE },
  "DELETE /api/v1/workspace/pack-token/connect": { ...NO_BODY, turn: 5 },
  "POST /api/v1/workspace/pack-token/connect/claim": { ...NO_BODY, turn: 1 },
  "POST /api/v1/categories": { body: () => ({ key: "later", name: "Later" }) },
  "PATCH /api/v1/categories/:key": { body: () => ({ name: "Launches" }) },
  "DELETE /api/v1/categories/:key": { ...NO_BODY, params: { key: "ownCategory" } },
  "POST /api/v1/teams": { body: () => ({ key: "later", name: "Later" }) },
  "PATCH /api/v1/teams/:key": { body: () => ({ name: "The crew" }) },
  "DELETE /api/v1/teams/:key": { ...NO_BODY, turn: 8 },
  "POST /api/v1/teams/:key/members": { body: (r) => ({ personId: r.member }) },
  "DELETE /api/v1/teams/:key/members/:personId": { ...NO_BODY, turn: 5 },
  "POST /api/v1/listings": { body: () => ({ host: "gh", login: "somebody-else" }) },
  "DELETE /api/v1/listings/:id": NO_BODY,
  "PATCH /api/v1/people/:id": {
    params: { id: "member" },
    body: (r) => ({ title: "Designer", managerId: r.admin }),
  },
  "POST /api/v1/people/:id/erase": { params: { id: "leaver" }, body: () => ({}), turn: 8 },
  "DELETE /api/v1/people/:id/erase": { ...NO_BODY, params: { id: "leaver" }, turn: 9 },
  "GET /api/v1/people/:id/tokens": { params: { id: "admin" } },
  "DELETE /api/v1/people/:id/tokens/:tokenId": {
    ...NO_BODY,
    params: { id: "admin", tokenId: "otherToken" },
  },
  "POST /api/v1/outsiders/erase": { body: () => ({ source: "messenger", writer: "U12345678" }) },
  "POST /api/v1/tokens": { body: () => ({ name: "another" }) },
  "DELETE /api/v1/tokens/:id": { ...NO_BODY, turn: 5 },
  "DELETE /api/v1/sessions/:id": { ...NO_BODY, turn: 5 },
  "DELETE /api/v1/sessions/others": { ...NO_BODY, turn: 8 },
  "PUT /api/v1/notifications/settings": {
    body: (r) => ({ kinds: {}, projectsOff: [r.project] }),
  },
  "POST /api/v1/notifications/read": { body: (r) => ({ ids: [r.notification] }) },
  "POST /api/v1/notices/close": {
    body: () => ({ key: "bound", item: "people", occasion: "near" }),
  },
  "POST /api/v1/pack-notes": { body: (r) => ({ body: "A note.", project: r.project }) },
  "POST /api/v1/pack-notes/:id/close": { body: () => ({ state: "done", outcome: "Written." }) },
  // --- The skills: a workspace's from a pack both read, a project's from one it alone names.
  "GET /api/v1/workspace/skills": { anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/browse": { anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/one": { ...SKILL, anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/file": { ...DOCUMENT, anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/find": { ...FOUND, anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/rows": { ...DOCUMENT, anyones: THE_MACHINES },
  "GET /api/v1/workspace/skills/code": { ...DOCUMENT, anyones: THE_MACHINES },
  "GET /api/v1/projects/:key/skills/one": SKILL,
  "GET /api/v1/projects/:key/skills/file": DOCUMENT,
  "GET /api/v1/projects/:key/skills/find": FOUND,
  "GET /api/v1/projects/:key/skills/rows": DOCUMENT,
  "GET /api/v1/projects/:key/skills/code": DOCUMENT,
  // --- A project and its board.
  "POST /api/v1/projects": { body: () => ({ key: "lab", name: "Laboratory" }) },
  "PATCH /api/v1/projects/:key": { body: () => ({ description: "What we work on." }) },
  "POST /api/v1/projects/:key/archive": { ...NO_BODY, turn: 7 },
  "POST /api/v1/projects/:key/restore": { ...NO_BODY, turn: 8 },
  "POST /api/v1/projects/:key/icon": { body: () => formOf({}, [png()]) },
  "DELETE /api/v1/projects/:key/icon": { ...NO_BODY, turn: 5 },
  "POST /api/v1/projects/:key/members": { body: (r) => ({ personId: r.newcomer }) },
  "PATCH /api/v1/projects/:key/members/:personId": { body: () => ({ role: "owner" }) },
  "DELETE /api/v1/projects/:key/members/:personId": { ...NO_BODY, turn: 6 },
  "PUT /api/v1/projects/:key/pack-token": { body: () => ({ token: "scdn_repo_invented" }) },
  "DELETE /api/v1/projects/:key/pack-token": { ...NO_BODY, turn: 5 },
  "POST /api/v1/projects/:key/pack-token/connect": {
    ...NO_BODY,
    // A pack of the machine is read with no token: nothing is asked of a deployment here.
    own: "400 project.pack_connect_refused",
  },
  "GET /api/v1/projects/:key/pack-token/connect": { anyones: NO_CODE },
  "DELETE /api/v1/projects/:key/pack-token/connect": { ...NO_BODY, turn: 5 },
  "POST /api/v1/projects/:key/pack-token/connect/claim": { ...NO_BODY, turn: 1 },
  "POST /api/v1/projects/:key/tasks": {
    body: (r) => ({
      title: "Another",
      goalId: r.goal,
      parentId: r.task,
      category: r.category,
      workerIds: [r.person],
      reviewerId: r.person,
    }),
  },
  "PATCH /api/v1/projects/:key/tasks/:id": {
    params: { id: "reviewTask" },
    body: (r) => ({
      goalId: r.goal,
      parentId: r.task,
      category: r.category,
      workerIds: [r.person],
      reviewerId: r.admin,
    }),
  },
  "POST /api/v1/projects/:key/tasks/:id/comments": { body: () => ({ body: "Said." }) },
  "POST /api/v1/projects/:key/tasks/:id/verdict": {
    params: { id: "reviewTask" },
    body: () => ({ verdict: "pass" }),
    turn: 5,
  },
  "GET /api/v1/projects/:key/tasks/:id/follow": { anyones: "whether one follows it, and why" },
  "PUT /api/v1/projects/:key/tasks/:id/follow": { body: () => ({ on: true }) },
  "POST /api/v1/projects/:key/tasks/:id/archive": {
    ...NO_BODY,
    params: { id: "doneTask" },
    turn: 1,
  },
  "POST /api/v1/projects/:key/tasks/:id/restore": {
    ...NO_BODY,
    params: { id: "doneTask" },
    turn: 2,
  },
  "POST /api/v1/projects/:key/tasks/archive": { body: (r) => ({ goalId: r.goal }), turn: 6 },
  "POST /api/v1/projects/:key/goals": {
    body: (r) => ({ title: "Another", category: r.category }),
  },
  "PATCH /api/v1/projects/:key/goals/:id": { body: (r) => ({ category: r.category }) },
  "POST /api/v1/projects/:key/runs": {
    body: (r) => ({ taskId: r.task, agent: "console" }),
    turn: 4,
  },
  "POST /api/v1/projects/:key/runs/:id/reports": {
    params: { id: "openRun" },
    body: () => ({ body: "A report." }),
  },
  "POST /api/v1/projects/:key/runs/:id/artifacts": {
    params: { id: "openRun" },
    body: () => ({ url: "https://example.com/a" }),
  },
  "POST /api/v1/projects/:key/runs/:id/files": {
    params: { id: "openRun" },
    body: () => formOf({}, [png()]),
  },
  "POST /api/v1/projects/:key/runs/:id/end": {
    params: { id: "openRun" },
    body: () => ({ status: "finished" }),
    turn: 3,
  },
  "GET /api/v1/projects/:key/files/:id": PREVIEW,
  "GET /api/v1/projects/:key/icon": PREVIEW,
  "GET /api/v1/projects/:key/docs/:path/files/:id": PREVIEW,
  "PUT /api/v1/projects/:key/docs/:path": {
    body: () => ({ title: "Guide", body: "How.", baseVersion: 1 }),
  },
  "POST /api/v1/projects/:key/docs/:path/files": { body: () => formOf({}, [png()]) },
  "POST /api/v1/projects/:key/docs/:path/archive": { ...NO_BODY, turn: 4 },
  "POST /api/v1/projects/:key/docs/:path/restore": { ...NO_BODY, turn: 5 },
  "POST /api/v1/projects/:key/decisions": {
    body: (r) => ({
      question: "Shall we?",
      options: [{ label: "Yes" }, { label: "No" }],
      taskId: r.task,
      runId: r.openRun,
      deciderIds: [r.person],
    }),
  },
  "PATCH /api/v1/projects/:key/decisions/:id": { as: "runner", body: () => ({ body: "More." }) },
  "PUT /api/v1/projects/:key/decisions/:id/deciders": {
    body: (r, of) => ({ deciderIds: [of.ada.id, r.person] }),
  },
  "POST /api/v1/projects/:key/decisions/:id/answer": {
    as: "runner",
    params: { id: "costDecision" },
    body: (r) => ({ option: "1", by: r.admin }),
    turn: 4,
  },
  "POST /api/v1/decisions/:id/answer": { body: () => ({ own: "Tomorrow." }), turn: 4 },
  "GET /api/v1/decisions/:id/files/:fileId": PREVIEW,
  // --- The agent accounts, by whoever supervises them.
  "GET /api/v1/agents/:handle/hosting": { anyones: "whether the console runs the account" },
  "GET /api/v1/agents/proposals": { anyones: "names drawn for an account nobody has yet" },
  "POST /api/v1/agents": {
    body: (r) => ({
      host: "gh",
      login: "another-bot",
      handle: "another",
      name: "Another",
      managerId: r.person,
    }),
  },
  "PATCH /api/v1/agents/:handle/settings": {
    body: (r) => ({ settings: { conversation: "daily", costs: [r.person] } }),
  },
  // No role that runs accounts is up by now, and none is asked to move: neither is said of another's.
  "PUT /api/v1/agents/:handle/move": {
    body: () => ({ to: "cloud", driver: "claude-cloud" }),
    own: "409 agent.no_hosting",
  },
  "GET /api/v1/agents/:handle/move": { anyones: "that no move of the account is asked for" },
  "DELETE /api/v1/agents/:handle/move": {
    ...NO_BODY,
    anyones: "that no move of the account is asked for",
  },
  "PUT /api/v1/agents/me/move/prepared": {
    as: "runner",
    body: () => ({ brought: [], stays: [], needs: [] }),
    own: "404 agent.no_move",
  },
  "PATCH /api/v1/agents/:handle": { body: () => ({ title: "Writer" }) },
  "POST /api/v1/agents/:handle/invitation": NO_BODY,
  "DELETE /api/v1/agents/:handle/invitation": { ...NO_BODY, turn: 5 },
  "POST /api/v1/agents/:handle/signals": {
    body: () => formOf({ signal: { kind: "tell", text: "Hello." } }, [text()]),
  },
  "GET /api/v1/agents/:handle/signals/:number/files/:file": {},
  "PUT /api/v1/agents/:handle/secrets/:name": { body: () => ({ value: "invented" }) },
  "DELETE /api/v1/agents/:handle/secrets/:name": {
    ...NO_BODY,
    params: { name: "ownSecret" },
  },
  "POST /api/v1/agents/:handle/secret-offers": {
    body: () => ({ name: "another.key", value: "invented" }),
  },
  "POST /api/v1/agents/:handle/secret-approvals": {
    body: (r) => ({ name: r.secret, host: "two.example.com", within: "store.example.com" }),
  },
  "DELETE /api/v1/agents/:handle/secret-approvals/:id": { ...NO_BODY, turn: 5 },
  "DELETE /api/v1/agents/:handle/sign-ins/:id": { ...NO_BODY, turn: 8 },
  "POST /api/v1/agents/:handle/environments": { body: () => ({ name: "Nightly" }) },
  "DELETE /api/v1/agents/:handle/environments/:id": { ...NO_BODY, turn: 8 },
  // No role that runs accounts is up by now, without which no product's sign-in is taken.
  "POST /api/v1/agents/:handle/product-sign-ins": {
    body: () => ({ driver: "codex-cloud", text: "{}" }),
    own: "409 agent.no_hosting",
  },
  "POST /api/v1/agents/:handle/product-sign-ins/linking": {
    body: () => ({ driver: "codex-cloud" }),
    own: "409 agent.no_hosting",
  },
  "POST /api/v1/agents/:handle/product-sign-ins/linking/code": {
    body: () => ({ code: "a-code" }),
    own: "409 agent.sign_in_not_begun",
  },
  "DELETE /api/v1/agents/:handle/product-sign-ins/linking": NO_BODY,
  "DELETE /api/v1/agents/:handle/product-sign-ins/:driver": { ...NO_BODY, turn: 8 },
  "GET /api/v1/agents/:handle/sessions/:id/events/stream": STREAM,
  "GET /api/v1/agents/:handle/sessions/:id/files/:file": PREVIEW,
  "POST /api/v1/agents/:handle/sessions/:id/events/:n/seal": {
    body: () => ({ reason: "It named somebody." }),
    turn: 5,
  },
  // --- The agent account itself, and its runner.
  "GET /api/v1/agents/me/secrets": { as: "mira" },
  "GET /api/v1/agents/me/secrets/:name": { as: "runner" },
  "PUT /api/v1/agents/me/secrets/:name": { as: "runner", body: () => ({ value: "invented" }) },
  "PUT /api/v1/agents/me/secrets/:name/host": {
    as: "runner",
    body: () => ({ host: "id.example.com" }),
  },
  "DELETE /api/v1/agents/me/secrets/:name": { ...NO_BODY, as: "runner", turn: 6 },
  "GET /api/v1/agents/me/secret-offers": { as: "mira" },
  "POST /api/v1/agents/me/secret-offers/:id/take": { as: "runner", body: () => ({}) },
  "DELETE /api/v1/agents/me/secret-offers/:id": {
    ...NO_BODY,
    as: "runner",
    own: "404 secret.offer_not_found",
    turn: 5,
  },
  "GET /api/v1/agents/me/secret-approvals": { as: "mira" },
  "GET /api/v1/agents/me/wakes": { as: "runner" },
  "POST /api/v1/agents/me/wakes": {
    as: "runner",
    body: () => ({
      key: "later",
      at: new Date(Date.now() + 86_400_000).toISOString(),
      text: "Look.",
    }),
  },
  "DELETE /api/v1/agents/me/wakes/:key": {
    ...NO_BODY,
    as: "runner",
    own: "404 wake.not_found",
    turn: 5,
  },
  "DELETE /api/v1/agents/:handle/wakes/:key": { ...NO_BODY, turn: 4 },
  "GET /api/v1/agents/me/signals": { as: "runner" },
  "GET /api/v1/agents/me/signals/stream": { as: "runner", stream: true },
  "GET /api/v1/agents/me/signals/:number/files/:file": { as: "runner" },
  "POST /api/v1/agents/me/signals": {
    as: "runner",
    body: () => ({ kind: "wake", source: "messenger", key: "channel:C1", text: "Hello." }),
  },
  "POST /api/v1/agents/me/writers": {
    as: "runner",
    body: () => ({ messenger: "slack", accounts: [{ workspace: "T1", account: "U1" }] }),
  },
  "POST /api/v1/agents/me/listens": {
    as: "runner",
    body: () => ({ listens: [{ source: "messenger", place: "C1" }] }),
  },
  "POST /api/v1/agents/me/words": {
    as: "runner",
    body: () => ({ texts: ["Good morning."] }),
    anyones: "what words hold of the account's own secrets, by name: none here",
  },
  "POST /api/v1/agents/me/settings/moved": {
    as: "runner",
    body: () => ({ settings: { driver: "claude" } }),
  },
  "POST /api/v1/agents/me/reports": {
    as: "runner",
    body: () => ({
      session: "session-1",
      key: "turn-1",
      over: true,
      events: [{ kind: "assistant", text: "Done." }],
    }),
  },
  "POST /api/v1/agents/me/reset": { as: "runner", body: () => ({ text: "Begin again." }) },
  "PUT /api/v1/agents/me/runner": { as: "runner", body: (r) => heartbeatOf(r.transcript) },
  "GET /api/v1/agents/me/runner/left": {
    as: "runner",
    anyones: "nothing is left here; what is, numbers and ids alone, is held by a test of its own",
  },
  "PUT /api/v1/agents/me/runner/left": {
    as: "runner",
    body: () => ({
      machine: { name: "invented-host", os: "Linux", user: "mira" },
      state: null,
      kept: {},
    }),
  },
  "POST /api/v1/agents/me/sessions": {
    as: "runner",
    body: () => ({ ...RUNNING, model: "opus", effort: null, resumed: false }),
    turn: 7,
  },
  "POST /api/v1/agents/me/sessions/:id/events": {
    as: "runner",
    body: (r) => ({ events: [{ ...eventOf(3, "Shown."), files: [r.transcriptFile] }] }),
  },
  "POST /api/v1/agents/me/sessions/:id/files": { as: "runner", body: () => formOf({}, [png()]) },
  "POST /api/v1/agents/me/sessions/:id/end": {
    as: "runner",
    body: () => ({ how: "stopped" }),
    turn: 6,
  },
};

/** The parameters a path names, in order, with the words before each. */
export const paramsOf = (path: string) =>
  [...path.matchAll(/:(\w+)(?:\{[^}]*\})?/g)].map((match) => ({
    name: match[1] ?? "",
    before: path.slice(0, match.index),
  }));

/** What a parameter stands for: what the route says, or its place; nothing of a plugin stands for anything where none is installed. */
export const standsFor = (route: Route, name: string, before: string) =>
  GIVEN[route.key]?.params?.[name] ??
  (OF_A_PLUGIN.test(route.path)
    ? { is: "none" }
    : Object.entries(BY_PLACE)
        .filter(([place]) => before.endsWith(place))
        .sort(([a], [b]) => b.length - a.length)[0]?.[1]);

export interface Route {
  readonly key: string;
  readonly method: string;
  readonly path: string;
  /** The names of what it reads of its query, as it declares them. */
  readonly query: readonly string[];
}
export const CHANGES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** The routes of an app that answer something, each once: what stands before them all is none. */
export function routesOf(app: Pick<Hono, "routes">): Route[] {
  const found = new Map<string, Route>();
  for (const { method, path, handler } of app.routes) {
    if (method === "ALL" && /^\/(?:api\/)?\*$/.test(path)) {
      continue;
    }
    const query = Object.keys(declaredBy(handler)?.shape ?? {});
    // One that takes every method is asked as one that reads and as one that writes.
    for (const verb of method === "ALL" ? ["GET", "POST"] : [method]) {
      const key = `${verb} ${path}`;
      found.set(key, {
        key,
        method: verb,
        path,
        query: [...(found.get(key)?.query ?? []), ...query],
      });
    }
  }
  return [...found.values()];
}
/** The parameters of its query a route is asked by, each by itself; none of a plugin's while no plugin runs. */
export const namingOf = (route: Route): { readonly name: string; readonly kind: Kind }[] =>
  OF_A_PLUGIN.test(route.path)
    ? []
    : route.query.flatMap((name) => {
        const kind = BY_QUERY[name];
        return kind ? [{ name, kind }] : [];
      });

export interface Asking {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array | string | undefined;
}

/** A route asked for what `refs` stand for, and by one parameter of its query where one is named, with the kinds of thing it named. */
export async function askingFor(
  route: Route,
  refs: Refs,
  of: Seeded,
  by?: { readonly name: string; readonly kind: Kind },
): Promise<{ readonly asking: Asking; readonly used: readonly Kind[] }> {
  const given = GIVEN[route.key] ?? {};
  const used = new Set<Kind>();
  const seen = new Proxy(refs, {
    get: (target, kind) => {
      if (KINDS.includes(kind as Kind)) {
        used.add(kind as Kind);
      }
      return Reflect.get(target, kind) as unknown;
    },
  });
  let path = route.path.replace(/\/\*$/, "/none");
  for (const { name, before } of paramsOf(route.path)) {
    const stands = standsFor(route, name, before);
    const value = typeof stands === "string" ? seen[stands] : (stands?.is ?? "none");
    path = path.replace(new RegExp(`:${name}(?:\\{[^}]*\\})?`), encodeURIComponent(value));
  }
  const query = new URLSearchParams(given.query?.(seen));
  if (by !== undefined) {
    query.set(by.name, seen[by.kind]);
  }
  if (query.size > 0) {
    path += `?${query}`;
  }
  const said = given.body === "none" ? undefined : given.body?.(seen, of);
  if (said === undefined) {
    return {
      asking: { method: route.method, path, headers: {}, body: undefined },
      used: [...used],
    };
  }
  const sent =
    said instanceof FormData
      ? await formBody(said)
      : { body: JSON.stringify(said), type: "application/json" };
  return {
    asking: {
      method: route.method,
      path,
      headers: { "content-type": sent.type },
      body: sent.body,
    },
    used: [...used],
  };
}

/** What a request of somebody carries, as a page or a command of theirs sends it. */
export const carriedBy = (of: Seeded, asker: Asker): Readonly<Record<string, string>> =>
  ({
    ada: { cookie: of.ada.cookie, origin: of.origin },
    mira: { cookie: of.mira.cookie, origin: of.origin },
    runner: bearer(of.mira.command),
    nobody: { origin: of.origin },
  })[asker];

/** What it says shortly, for a failure to be read by. */
export const shortly = ({ status, text: body }: Answered): string => {
  const code = /"code":"([^"]+)"/.exec(body)?.[1];
  return code === undefined ? `${status}` : `${status} ${code}`;
};

/** What a unit's own asker is to be answered: its success, or the refusal this file names. */
const ownOf = (route: Route): string | undefined =>
  GIVEN[route.key]?.own ?? (OF_A_PLUGIN.test(route.path) ? "404 plugin.not_found" : undefined);
export const isServed = (route: Route, answered: Answered): boolean => {
  const own = ownOf(route);
  return own === undefined ? answered.status < 400 : shortly(answered) === own;
};
