// Where the console answers (docs/architecture.md). The REST API is for the pages and for a
// custom console; signing in and out are navigations and one form post, not part of it. The
// board is nested under the project it belongs to (ADR-0008).
import type { ProviderKey } from "./vocabulary.js";

/**
 * The header in which the pages say whom they are shown to, by the person's id (ADR-0334): a
 * request a browser's session lets in for somebody else by now is answered as nobody's. A
 * request without it is whoever's the session is.
 */
export const PERSON_HEADER = "console-person";

/**
 * The header in which an agent names the secrets it writes on purpose (ADR-0398), by name and
 * with commas between: what is written with one of them in it is taken, where only members read
 * it, and noted on the account's record. The command's `--secret`.
 */
export const SECRET_HEADER = "console-secret";

/** One prefix per resource of the workspace; an id follows where one is needed. */
export const REST_ROUTES = {
  /** Who is signed in, what the workspace is called, and whether anyone can sign in. */
  me: "/api/v1/me",
  /** The token a request is made with, for it to give itself up. */
  meToken: "/api/v1/me/token",
  /** Whom whoever asks reports to (ADR-0084), and the administrators, who stand in where there is nobody. */
  meManager: "/api/v1/me/manager",
  /** A picture from elsewhere, fetched by the console for a page (ADR-0048); `?src=` names it. */
  pictures: "/api/v1/pictures",
  /** The workspace's settings (ADR-0035), changed by an administrator; read through `me`. */
  workspace: "/api/v1/workspace",
  /** The SkillCDN token the organization's pack is read with (ADR-0036), an administrator's; `/connect` under it connects one with a code. */
  workspacePackToken: "/api/v1/workspace/pack-token",
  /**
   * How who is in is read (ADR-0242, ADR-0243), an administrator's: the organization at the git
   * host and the Workspace's directory at Google; `/read` under it reads them now, and a
   * `DELETE` lets the Workspace's go.
   */
  workspaceDirectory: "/api/v1/workspace/directory",
  /** What the workspace holds against what it may (ADR-0365), read by an administrator. */
  workspaceUsage: "/api/v1/workspace/usage",
  /** Whether the console runs agent accounts itself (ADR-0380), and how many of them wait for something: an administrator's. */
  workspaceHosting: "/api/v1/workspace/hosting",
  /** The organization's pack, read where no project is named (ADR-0113): the reads of a project's pack, under it. */
  workspaceSkills: "/api/v1/workspace/skills",
  /** The notes members leave on the pack's skills (ADR-0178): left by anyone, read and closed by whoever keeps the pack and by an administrator; `/<id>/close` under it closes one. */
  packNotes: "/api/v1/pack-notes",
  /** The people of the workspace: everyone who has signed in, and the logins let in that have not. */
  people: "/api/v1/people",
  /** The teams of the workspace (ADR-0073): a name and its members, kept by an administrator. */
  teams: "/api/v1/teams",
  /** The logins an administrator let in (ADR-0022), made and removed by one. */
  listings: "/api/v1/listings",
  /** The projects the asker may see; the board of each is under its key. */
  projects: "/api/v1/projects",
  /** The workspace's own events, the ones about no project: who joined, who was made what. */
  events: "/api/v1/events",
  /** The names of what changed that the asker may see, as it changes (ADR-0316): a stream, which a page listens to in place of asking now and then. */
  changes: "/api/v1/changes",
  /** The tokens of whoever asks: what their agents, scripts and consoles act as them with. */
  tokens: "/api/v1/tokens",
  /** The browsers whoever asks is signed in on (board #309), seen and ended by a person on the console's own pages; `/others` under it ends every other. */
  sessions: "/api/v1/sessions",
  /** Connecting an agent (ADR-0011): begun as nobody, approved by a person, claimed by the command. */
  connect: "/api/v1/connect",
  /** The categories tasks are sorted into (ADR-0019): the workspace's vocabulary, kept by an administrator. */
  categories: "/api/v1/categories",
  /** What is on the asker's plate across the projects they may see: their open tasks, the tasks up for their verdict, and the decisions waiting for them. */
  work: "/api/v1/work",
  /** The decisions addressed to the asker (ADR-0042) across the projects they may see: the waiting first, then the record. */
  decisions: "/api/v1/decisions",
  /** What the asker is told of what happens on the board (ADR-0157): their notifications, `/read` to mark them, `/settings` for what they are told of. */
  notifications: "/api/v1/notifications",
  /** What stands for the asker that broke or is about to end (ADR-0404), and `/close` to close one. */
  notices: "/api/v1/notices",
  /** The rules of the board (ADR-0120): the console's, and what the organization adds to them. */
  rules: "/api/v1/rules",
  /** The plugins (ADR-0049): the ones a member may know of, and under each key the plugin's own routes. */
  plugins: "/api/v1/plugins",
  /** The agent accounts (ADR-0084): members of their own, made by an administrator; each under its handle. */
  agents: "/api/v1/agents",
  /** What the console keeps of someone outside the workspace who wrote to its agent accounts at a messenger (ADR-0354): `/erase` removes it, for an administrator. */
  outsiders: "/api/v1/outsiders",
  /** What an invitation's code opens, for whoever holds it (ADR-0088): `/api/v1/setup/<code>`. */
  setup: "/api/v1/setup",
} as const;

/** The REST path of one agent account, by its handle, and of what is under it. */
export function agentPath(handle: string, ...parts: readonly string[]): string {
  return [REST_ROUTES.agents, encodeURIComponent(handle), ...parts.map(encodeURIComponent)].join(
    "/",
  );
}

/** The REST path of one plugin, by its key, and of what is under it. */
export function pluginPath(key: string, ...parts: readonly string[]): string {
  return [REST_ROUTES.plugins, encodeURIComponent(key), ...parts.map(encodeURIComponent)].join("/");
}

/** The REST path of the workspace's rules put away, or of their versions. */
export function rulesPath(part?: "archive" | "versions"): string {
  return part === undefined ? REST_ROUTES.rules : `${REST_ROUTES.rules}/${part}`;
}

/** The REST path of one category, by its key. */
export function categoryPath(key: string): string {
  return `${REST_ROUTES.categories}/${encodeURIComponent(key)}`;
}

/** Where the command claims the token of a connection, with its secret. */
export const CLAIM_PATH = `${REST_ROUTES.connect}/claim`;

/** The REST path of one connection, by its code, or of approving or denying it. */
export function connectPath(code: string, action?: "approve" | "deny"): string {
  const base = `${REST_ROUTES.connect}/${encodeURIComponent(code)}`;
  return action === undefined ? base : `${base}/${action}`;
}

/** The REST path of another person's plate: for an administrator, or an owner of a project they are in. */
export function personWorkPath(personId: string): string {
  return `${restPath("people", personId)}/work`;
}

/** The REST path of one decision wherever it is (ADR-0068), by its id; `/answer` under it answers. */
export function decisionPath(id: string): string {
  return `${REST_ROUTES.decisions}/${encodeURIComponent(id)}`;
}

/**
 * The REST path of a file put on a decision (ADR-0055), read at the decision's own address, for
 * whoever the decision reaches wherever it is (ADR-0068), in a project they may see or not.
 */
export function decisionFilePath(decisionId: string, fileId: string): string {
  return `${decisionPath(decisionId)}/files/${encodeURIComponent(fileId)}`;
}

/** The REST path of a person's tokens, or of one of them: for an administrator. */
export function personTokensPath(personId: string, tokenId?: string): string {
  const base = `${restPath("people", personId)}/tokens`;
  return tokenId === undefined ? base : `${base}/${encodeURIComponent(tokenId)}`;
}

/** What a project holds, each under `/api/v1/projects/<key>/<collection>`. */
export const PROJECT_COLLECTIONS = [
  "tasks",
  "decisions",
  "runs",
  "files",
  "events",
  "skills",
  "members",
  "docs",
  "goals",
  "rules",
  "glance",
] as const;

export type ProjectCollection = (typeof PROJECT_COLLECTIONS)[number];

/** Where a browser signs in and out. Signing in is per provider: `/auth/<provider>/...`. */
export const AUTH_ROUTES = {
  /** Sends the browser to the provider to sign in, and afterwards to `return_to`. */
  login: (provider: ProviderKey): string => `/auth/${provider}/login`,
  /** Where the provider sends the browser back to. */
  callback: (provider: ProviderKey): string => `/auth/${provider}/callback`,
  /** A POST from the pages that ends the session. */
  logout: "/auth/logout",
  /**
   * Sends an administrator's browser to Google to grant the reading of the Workspace's directory
   * (ADR-0242); it comes back to Google's callback, the address registered for signing in.
   */
  directory: "/auth/google/directory",
  /**
   * Where a deployment that holds several workspaces sends a browser back to the workspace it
   * signs in to, with the proof of who signed in, which is read once (ADR-0362). A single
   * console has no such path.
   */
  ticket: "/auth/ticket",
} as const;

/** The parameter of the login route naming the page to come back to: a path of this origin. */
export const RETURN_TO_PARAM = "return_to";

/**
 * The parameter by which the server tells a page that a sign-in did not complete: the person
 * said no at the provider, the attempt was not finished in time or in the browser that began
 * it, the provider did not confirm it, the account is not a member of the workspace, it is let in
 * and the workspace holds as many as it may (ADR-0365), or the workspace is suspended and the
 * account has never signed in to it (ADR-0361).
 */
export const SIGN_IN_PARAM = "sign_in";
export const SIGN_IN_FAILURES = [
  "denied",
  "expired",
  "failed",
  "full",
  "refused",
  "suspended",
] as const;
export type SignInFailure = (typeof SIGN_IN_FAILURES)[number];

export function isSignInFailure(value: string | null | undefined): value is SignInFailure {
  return (SIGN_IN_FAILURES as readonly string[]).includes(value ?? "");
}

/** Where a browser leaves for the provider to sign in and come back to `returnTo`. */
export function loginPath(provider: ProviderKey, returnTo: string): string {
  return `${AUTH_ROUTES.login(provider)}?${RETURN_TO_PARAM}=${encodeURIComponent(returnTo)}`;
}

/** A page of this origin, told why the sign-in it was waiting for did not complete. */
export function signInPath(page: string, failure: SignInFailure): string {
  return `${page}${page.includes("?") ? "&" : "?"}${SIGN_IN_PARAM}=${failure}`;
}

/** The REST path of one person, listing, token, project or team: the collection, then the id or the key. */
export function restPath(
  collection: "people" | "listings" | "tokens" | "sessions" | "projects" | "teams",
  id: string,
): string {
  return `${REST_ROUTES[collection]}/${encodeURIComponent(id)}`;
}

/**
 * The REST path of a project, of one of its collections, or of one item in it: the tasks of
 * `web` are at `projectPath("web", "tasks")`, task 7 at `projectPath("web", "tasks", "7")`.
 * A document's path is one segment of the URL, its slashes encoded: `projectPath("web",
 * "docs", "guides/onboarding")` is `/api/v1/projects/web/docs/guides%2Fonboarding`.
 */
export function projectPath(key: string, collection?: ProjectCollection, id?: string): string {
  const base = restPath("projects", key);
  if (collection === undefined) {
    return base;
  }
  return id === undefined
    ? `${base}/${collection}`
    : `${base}/${collection}/${encodeURIComponent(id)}`;
}

/**
 * Where a project's own image for its mark is read, with the hash as a version where the image
 * is known, so that a browser's copy is asked for again only when the image changes.
 */
export function projectIconPath(key: string, icon?: { readonly sha256: string } | null): string {
  const base = `${projectPath(key)}/icon`;
  return icon === undefined || icon === null ? base : `${base}?v=${icon.sha256.slice(0, 16)}`;
}
