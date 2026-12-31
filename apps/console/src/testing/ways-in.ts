import { PERSON_HEADER, SECRET_HEADER } from "@skillcdn/console/api";
import type { Kind } from "./workspace-seed.js";

// Test support: the ways in a request has beside its path and its body (ADR-0371): the query a
// route reads without declaring it, the headers, and what says whom a request is from. Each list
// is held equal to what the sources read by `src/http/ways-in.test.ts`, so that a new way in is
// no secret of whoever wrote it, and `src/workspaces-isolation.int.test.ts` asks one workspace for
// another's by every header that names a thing and with every kind of sign-in. Not compiled.

const A_PROVIDER = "a provider's answer to a question this very browser asked";

/**
 * What reads the query of a request, or its whole address, other than by what its route declares
 * (`http/query.ts`), and why nothing of a workspace's is named by it there: what a route declares
 * is asked for by every name in it, and what is read past that by none. Of a whole address it is
 * said what is read of it, or whom it is handed to, and how often where it is more than once.
 */
export const QUERIES_READ_BY_THEMSELVES: Readonly<Record<string, string>> = {
  "http/query.ts: c.req.query()": "the reading of what a route declares",
  "http/auth.ts: c.req.query(RETURN_TO_PARAM)": "a page of this very origin to go on to",
  "http/auth.ts: c.req.query(TICKET_PARAM)":
    "the front door's word, sealed for one workspace and read once (ADR-0362)",
  "http/auth.ts: c.req.query(TICKET_ERROR_PARAM)": "why the front door has none",
  "http/auth.ts: { code, state, error } = c.req.query()": A_PROVIDER,
  "http/directory-rest.ts: { code, state, error } = c.req.query()": A_PROVIDER,
  "http/plugins-rest.ts: url = new URL(c.req.url)":
    "a plugin's endpoint's own, read by the line below",
  "http/plugins-rest.ts: url.searchParams":
    "a plugin's endpoint is handed the whole of its query, by a host of its own workspace's",
  "tenancy/front-door.ts: c.req.query(FRONT_SIGN_IN_PARAM)": "which of its pages a sign-in is for",
  "tenancy/front-door.ts: c.req.query(INVITATION_PARAM)":
    "an invitation's code, for whoever holds it",
  "tenancy/front-door.ts: c.req.query(WORKSPACE_PARAM)":
    "the workspace a sign-in is to, which lets nobody in by being named: the workspace does",
  "tenancy/front-door.ts: c.req.query(CHALLENGE_PARAM)": "the hash of what the browser keeps",
  "tenancy/front-door.ts: { code, error } = c.req.query(), 3 times": A_PROVIDER,
  'tenancy/front-door.ts: c.req.query("state"), 2 times': A_PROVIDER,
  "tenancy/front.ts: new URL(request.url).host":
    "the workspace's host, where no header says it: by it alone the workspace is found",
  'tenancy/front.ts: new Request(new URL("/", request.url), { method: request.method })':
    "asks for the one page of the refusals, whatever the address asked for",
  "tenancy/front.ts: waitsByDesign(request.method, request.url)":
    "how long it asks to wait (`wait`), and whether its path is one that may: a number, which names nothing",
  "tenancy/front.ts: pathOf(request.url)":
    "the path, by which the front door knows what is its own and asks the workspace the rest",
  "tenancy/runner.ts: new URL(request.url).pathname":
    "the path of what an account at the console asks its own workspace, in this process",
  "adapters/https-pictures.ts: pictureUrlOf(request.url)":
    "the picture the console itself asks a server for, and no request to the console",
};

/**
 * What a header stands for, by its name: each that names a thing is asked by, and one that names
 * none is `null`, a word of the browser's or of a proxy's, or who asks, which is
 * {@link CREDENTIALS}'s to say.
 */
export const BY_HEADER: Readonly<Record<string, Kind | null>> = {
  // The person a page is shown to, which a page says of itself (ADR-0334).
  [PERSON_HEADER]: "admin",
  // The secrets whoever writes lets through in their own words (ADR-0398): looked for in their own store alone.
  [SECRET_HEADER]: null,
  accept: null,
  authorization: null,
  "content-type": null,
  cookie: null,
  // The workspace itself, by which alone one is found: `a host` in the test of the wall.
  host: null,
  // The digest of the bytes a browser holds, compared with those that are answered anyway.
  "if-none-match": null,
  // How far a stream was read, a number of the workspace's own.
  "last-event-id": null,
  origin: null,
  referer: null,
  "sec-fetch-site": null,
  "user-agent": null,
};

/** What reads a header by no name of the source's, or hands them all on, and what is read there. */
export const HEADERS_READ_OTHERWISE: Readonly<Record<string, string>> = {
  "http/auth.ts: browserSaidOf(c.req.raw.headers)":
    "what a browser says of itself, for the list of sign-ins",
  "http/plugins-rest.ts: c.req.raw.headers.forEach":
    "a plugin's endpoint is handed them, without what signs anybody in (endpoint-headers.ts)",
  "plugins/registry.ts: Object.entries(request.headers)":
    "the same, by the names the endpoint's own definition lists",
  'http/unread-body.ts: incoming.headers["content-length"]':
    "how long a body nobody read says it is, by which its connection is kept or closed",
  "http/request-context.ts: c.req.header(requestIdHeader)":
    "the number a trusted proxy gave the request",
  "http/request-context.ts: addresses.resolve(peer, c.req.raw.headers)":
    "the client's address, by the header the deployment names",
  "http/request-context.ts: readPlace(c.req.raw.headers, placeHeaders)":
    "the client's place, by the headers the deployment names",
};

/** Every kind of sign-in there is, of a workspace's or of the deployment's own: none opens another workspace. */
export const SIGN_INS = [
  "a person's session",
  "a person's token",
  "an agent account's session",
  "an agent account's token",
  "a runner's session",
  "an environment's sign-in",
  "the secret of a command that asks to be connected",
  "a visitor of the front door",
  "an operator of the deployment",
] as const;
export type SignIn = (typeof SIGN_INS)[number];

const UNDER_WAY =
  "a sign-in under way, sealed in the browser that began it: it says who asked the provider, and nobody is signed in by it";

/**
 * Where a credential is drawn, and where one is read from a request: the kinds of sign-in it is,
 * or why it signs nobody in. One that is not here is a new way of being somebody.
 */
export const CREDENTIALS: Readonly<Record<string, readonly SignIn[] | string>> = {
  "auth/tokens.ts: newToken(AGENT_TOKEN_PREFIX)": ["a person's token", "an agent account's token"],
  "auth/sessions.ts: newToken(SESSION_TOKEN_PREFIX)": [
    "a person's session",
    "an agent account's session",
  ],
  "auth/sessions.ts: newToken(COMMAND_SESSION_PREFIX)": ["a runner's session"],
  "hosting/account.ts: newToken(COMMAND_SESSION_PREFIX)": ["a runner's session"],
  "http/agent-environments-rest.ts: newToken(COMMAND_SESSION_PREFIX)": ["an environment's sign-in"],
  "auth/connect.ts: newToken(CONNECT_SECRET_PREFIX)": [
    "the secret of a command that asks to be connected",
  ],
  "operator/sessions.ts: newToken(OPERATOR_SESSION_PREFIX)": ["an operator of the deployment"],
  "operator/routes.ts: newToken(INVITATION_PREFIX)":
    "an invitation, by which a visitor of the front door makes a workspace: sent in a body there",
  "auth/tokens.ts: readBearer(authorizationHeader)": [
    "a person's token",
    "an agent account's token",
  ],
  "auth/sessions.ts: readBearer(authorizationHeader)": [
    "a runner's session",
    "an environment's sign-in",
  ],
  "auth/sessions.ts: readCookie(cookieHeader, this.#cookie)": [
    "a person's session",
    "an agent account's session",
  ],
  "operator/sessions.ts: readCookie(cookieHeader, this.#cookie)": ["an operator of the deployment"],
  "tenancy/visitors.ts: readCookie(cookieHeader, this.#name)": ["a visitor of the front door"],
  "auth/login.ts: readCookie(cookieHeader, this.#cookieName)": UNDER_WAY,
  "auth/ticket-login.ts: readCookie(cookieHeader, this.#cookie.name)": UNDER_WAY,
  "auth/workspace-directory.ts: readCookie(cookieHeader, this.#cookieName)": UNDER_WAY,
  "tenancy/attempts.ts: readCookie(header, name)": UNDER_WAY,
  'http/agent-runner-rest.ts: readBearer(c.req.header("authorization"))':
    "what a report is cleaned of, once its sender is known",
  "http/protection.ts: readBearer(authorization)": "whose requests are counted together",
  "plugins/endpoint-headers.ts: readBearer(value)": "what no plugin's endpoint is handed",
};
