import { AUTH_ROUTES, REST_ROUTES } from "@skillcdn/console/api";
import type { AnsweredInPlace } from "@skillcdn/console/front-door/api";
import type { WebRoot } from "@skillcdn/console/web";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { errorBody } from "../http/error-body.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import { normalizeHost } from "./host.js";
import { type Entered, type Units, WorkspaceUnserved } from "./units.js";

// What answers every request of a process that serves several workspaces (ADR-0361): the host a
// request names says whose it is, and nothing else of the request does. A workspace is an origin
// of its own, so a cookie, a page's storage and a link belong to one workspace by the browser's
// own rule; the deployment's own origin is the front door, and any other name is nobody's.

/** A request that asks for nothing to change. */
const READS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/** The read that hands an agent's runner what wakes it. */
const OWN_SIGNALS = `${REST_ROUTES.agents}/me/signals/stream`;
/** Before the name of a secret an agent account keeps, whose reading hands it out and is written down. */
const OWN_SECRETS = `${REST_ROUTES.agents}/me/secrets/`;

/**
 * Whether a read sets an agent to work, which none does in a workspace that is suspended: what
 * wakes it, and the secrets it works with elsewhere.
 */
const setsToWork = (path: string): boolean => path === OWN_SIGNALS || path.startsWith(OWN_SECRETS);

/**
 * The host a request is for, as the registry keeps one, or nothing where it names none. `Host`
 * says it and no other header does, a trusted proxy's `X-Forwarded-Host` neither: a proxy that
 * passes on what a client wrote there would have the client choose the workspace, past whatever
 * the proxy itself holds by name. More than one names nothing. A request that carries none is
 * read by the address it was sent to.
 */
export function hostOfRequest(request: {
  readonly headers: Headers;
  readonly url: string;
}): string | undefined {
  const named = request.headers.get("host");
  if (named !== null) {
    return normalizeHost(named);
  }
  try {
    return normalizeHost(new URL(request.url).host);
  } catch {
    return undefined;
  }
}

/**
 * Whether a workspace that is suspended refuses the request: every one that asks for a change,
 * but signing out, and the reads that set an agent to work. What is left reads the board and
 * takes it away, which a suspended workspace still gives, and lets its people in to do so: the
 * steps of a sign-in in the workspace are reads by their method, its `login` and the reading of
 * the ticket the front door hands back (ADR-0362). What they write there is the workspace's to
 * hold to: the ticket spent, and the session of somebody it has written down (`TicketLogin`).
 * A path is compared as the routes read one, its escapes undone; one whose escapes do not read
 * is refused.
 */
export function refusedWhileSuspended(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (!READS.has(verb)) {
    return !(verb === "POST" && path === AUTH_ROUTES.logout);
  }
  if (!path.includes("%")) {
    return setsToWork(path);
  }
  try {
    return setsToWork(decodeURIComponent(path));
  } catch {
    return true;
  }
}

/** The path of a request's address, without reading the rest of it. */
function pathOf(url: string): string {
  const start = url.indexOf("/", url.indexOf("//") + 2);
  if (start === -1) {
    return "/";
  }
  const end = url.slice(start).search(/[?#]/);
  return end === -1 ? url.slice(start) : url.slice(start, start + end);
}

function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

/** A refusal in the API's form, with the status its code has, and what is said beside it. */
const refused = (
  code: RefusalCode,
  message: string,
  headers?: Record<string, string>,
  beside?: Partial<AnsweredInPlace>,
): Response => answer(statusOf(code), { ...errorBody(code, message), ...beside }, headers);

/** Why a request is answered in a workspace's place, as far as whoever asked is told. */
export type InPlace =
  /** Nobody's name, or a workspace being made or taken away: one answer, so that none says there is one. */
  | { readonly is: "nothing" }
  /** The workspace is suspended, and the request asks for what that refuses. */
  | { readonly is: "suspended" }
  /** The workspace cannot be served for now; why is in the log alone. */
  | { readonly is: "unavailable"; readonly retryAfterSeconds: number };

/**
 * What is answered in a workspace's place: the one place that writes it, whichever of the cases
 * it is and whoever asked. With the front door's list of workspaces where there are pages to
 * read it: whoever opened an address nobody answers at has a way on from there (ADR-0368). The
 * same of every such name, so that it says of none of them that there was a workspace.
 */
export function answerInPlace(why: InPlace, workspacesUrl?: string): Response {
  const away = workspacesUrl === undefined ? {} : { workspacesUrl };
  switch (why.is) {
    case "nothing":
      // In the words the API has for a path with nothing at it.
      return refused("not_found", "There is nothing at this path.", {}, away);
    case "suspended":
      return refused(
        "workspace.suspended",
        "This workspace is suspended: it can be read, and nothing in it can be changed.",
      );
    case "unavailable":
      return refused(
        "workspace.unavailable",
        "This workspace cannot be reached for now. Try again shortly.",
        { "retry-after": String(why.retryAfterSeconds) },
        away,
      );
  }
}

/**
 * What a browser is shown where no workspace answers it: the front door's page in place of the
 * answer, which reads that answer itself and says it in the reader's language (ADR-0368), with
 * the answer's own status and headers; and the files that page is made of. Whoever asks for
 * anything but a page, a command, a runner, a script of a page, is given the answer.
 */
async function shown(
  request: Request,
  refusal: Response,
  pages: Pick<WebRoot, "respond"> | undefined,
): Promise<Response> {
  if (pages === undefined || (request.method !== "GET" && request.method !== "HEAD")) {
    return refusal;
  }
  if (request.headers.get("accept")?.includes("text/html") !== true) {
    const file = await pages.respond(request);
    return file?.headers.get("content-type")?.startsWith("text/html") === false ? file : refusal;
  }
  // The one page whatever the address asked for, a step of a sign-in among them.
  const page = await pages.respond(
    new Request(new URL("/", request.url), { method: request.method }),
  );
  if (page === undefined) {
    return refusal;
  }
  const headers = new Headers(page.headers);
  // Never kept: the same address has a workspace's own page once it is served.
  headers.delete("etag");
  headers.delete("content-length");
  headers.set("cache-control", "no-store");
  const again = refusal.headers.get("retry-after");
  if (again !== null) {
    headers.set("retry-after", again);
  }
  return new Response(page.body, { status: refusal.status, headers });
}

/**
 * How long nothing may go over a request's connection, neither way, before the request no longer
 * keeps its workspace's place from another. Bytes taken a few at a time are bytes taken: a slow
 * reader of a large file is none of these.
 */
const STILL_AFTER_MS = 60_000;

/**
 * Has the connection a request came on say when its answer has ended, and when it has stood still
 * for `stillAfterMs`; nothing where there is none to ask. The second is Node's own clock of a
 * connection, begun again by every byte: with someone to tell, it cuts nothing, and the server
 * sets it anew behind each answer.
 *
 * Node tells it to the answer it is sending and to no other. What was asked behind that one, on
 * the same connection, is taken up as soon as it came and has nothing go over until its turn,
 * whatever goes for those before it: it is timed here while it waits, or one connection that asks
 * something of every workspace at once would keep every place for as long as it stands.
 */
function followed(
  env: unknown,
  stillAfterMs: number,
  { leave, still }: Pick<Entered, "leave" | "still">,
): boolean {
  if (typeof env !== "object" || env === null || !("outgoing" in env)) {
    return false;
  }
  const { outgoing } = env;
  if (
    typeof outgoing !== "object" ||
    outgoing === null ||
    !("once" in outgoing) ||
    typeof outgoing.once !== "function"
  ) {
    return false;
  }
  if ("closed" in outgoing && outgoing.closed === true) {
    return false;
  }
  outgoing.once("close", leave);
  if ("setTimeout" in outgoing && typeof outgoing.setTimeout === "function") {
    outgoing.setTimeout(stillAfterMs, still);
  }
  if ("socket" in outgoing && outgoing.socket === null) {
    const waits = setTimeout(() => {
      // One whose turn has come has Node's clock from there on.
      if (outgoing.socket === null) {
        still();
      }
    }, stillAfterMs);
    outgoing.once("close", () => clearTimeout(waits));
  }
  return true;
}

export interface FrontOptions {
  /** The host of the deployment's own origin (`PUBLIC_URL`), as `normalizeHost` writes one. */
  readonly host: string;
  /**
   * Finds the workspace a host names, in whatever state it is. Rejects with
   * {@link WorkspaceUnserved} where the process cannot say yet whose a host is.
   */
  readonly workspaceOf: (host: string) => Promise<WorkspaceRow | undefined>;
  readonly units: Units;
  /**
   * Whether the process is ready to serve: its registry read and the control database's schema
   * this build's. Asked on every readiness probe; never throws.
   */
  readonly ready: () => Promise<
    { readonly ready: true } | { readonly ready: false; readonly status: string }
  >;
  /**
   * What answers at the deployment's own origin: where people sign in and choose a workspace,
   * handed the request and the connection it came on. Left out, nothing is there.
   */
  readonly frontDoor?:
    | ((request: Request, env?: unknown) => Response | Promise<Response>)
    | undefined;
  /** {@link STILL_AFTER_MS}, for tests. */
  readonly stillAfterMs?: number | undefined;
  /** The front door's own pages, shown to a browser at a host no workspace answers at; left out, it is answered as a program is. */
  readonly pages?: Pick<WebRoot, "respond"> | undefined;
  /** Where those pages list the workspaces of whoever asks there; left out, nothing says so. */
  readonly workspacesUrl?: string | undefined;
}

export interface Front {
  /** Answers a request, with what the server hands over beside it: the connection it came on. */
  fetch(request: Request, env?: unknown): Promise<Response>;
  /** Begins the end: readiness fails from here on. */
  drain(): void;
}

/**
 * Routes by host. The probes a platform watches are the process's own and answered at every
 * name, without asking anything of a workspace: one that is asleep stays asleep. A workspace
 * that is being made or taken away is answered as a name that is nobody's; one that cannot be
 * served for now, as unavailable, with when to ask again and nothing of why.
 */
export function createFront(options: FrontOptions): Front {
  const { units, pages, stillAfterMs = STILL_AFTER_MS } = options;
  let draining = false;

  /** Lets a request into the unit of the workspace its host names, or says why it is not. */
  const admitted = async (
    method: string,
    host: string,
    path: string,
  ): Promise<{ readonly entered: Entered } | { readonly why: InPlace }> => {
    try {
      const row = await options.workspaceOf(host);
      if (row === undefined || row.state === "making" || row.state === "deleting") {
        // A stranger's name costs nothing: no query, and no line of the log.
        return { why: { is: "nothing" } };
      }
      if (row.state === "suspended" && refusedWhileSuspended(method, path)) {
        return { why: { is: "suspended" } };
      }
      return { entered: await units.enter(row) };
    } catch (error) {
      if (error instanceof WorkspaceUnserved) {
        return { why: { is: "unavailable", retryAfterSeconds: error.retryAfterSeconds } };
      }
      throw error;
    }
  };

  const serve = async (request: Request, env: unknown, host: string, path: string) => {
    const admittance = await admitted(request.method, host, path);
    if ("why" in admittance) {
      const { why } = admittance;
      const answered = answerInPlace(why, options.workspacesUrl);
      // One that is suspended has pages of its own, which say what they are refused.
      return why.is === "suspended" ? answered : shown(request, answered, pages);
    }
    const { entered } = admittance;
    // The request is the unit's until its answer has been sent whole or its connection is gone,
    // a stream as long as it stays open; with no connection to ask, until the answer is made.
    const waits = followed(env, stillAfterMs, entered);
    try {
      const answered = await entered.unit.fetch(request, env as never);
      if (answered.headers.get("content-type")?.startsWith("text/event-stream") === true) {
        entered.streams();
      }
      return answered;
    } catch (error) {
      entered.leave();
      throw error;
    } finally {
      if (!waits) {
        entered.leave();
      }
    }
  };

  return {
    async fetch(request, env) {
      const path = pathOf(request.url);
      if (path === "/healthz") {
        return answer(200, { status: "ok" });
      }
      if (path === "/readyz") {
        if (draining) {
          return answer(503, { status: "shutting_down" });
        }
        const state = await options.ready();
        return state.ready
          ? answer(200, { status: "ready" })
          : answer(503, { status: state.status });
      }
      const host = hostOfRequest(request);
      if (host === undefined) {
        return answerInPlace({ is: "nothing" });
      }
      if (host === options.host) {
        return options.frontDoor === undefined
          ? answerInPlace({ is: "nothing" })
          : options.frontDoor(request, env);
      }
      return serve(request, env, host, path);
    },
    drain() {
      draining = true;
    },
  };
}
