import { AUTH_ROUTES, REST_ROUTES } from "@skillcdn/console/api";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { errorBody } from "../http/app.js";
import type { ClientAddressResolver } from "../http/client-address.js";
import { peerAddressOf } from "../http/request-context.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import { normalizeHost } from "./host.js";
import { type Units, WorkspaceUnserved } from "./units.js";

// What answers every request of a process that serves several workspaces (ADR-0361): the host a
// request names says whose it is, and nothing else of the request does. A workspace is an origin
// of its own, so a cookie, a page's storage and a link belong to one workspace by the browser's
// own rule; the deployment's own origin is the front door, and any other name is nobody's.

/** The header a proxy the deployment trusts says in which host the request named, where it sends its own in `Host`. */
const FORWARDED_HOST = "x-forwarded-host";

/** A request that asks for nothing to change. */
const READS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/** The read that hands an agent's runner what wakes it: refused in a workspace that is suspended, where no agent is woken. */
const WAKING_READS: ReadonlySet<string> = new Set([`${REST_ROUTES.agents}/me/signals/stream`]);

/**
 * The host a request is for, as the registry keeps one, or nothing where it names none. From a
 * peer the deployment trusts as its proxy, the header the proxy forwards the name in decides
 * where it is there, and one written badly names nothing: the other header is never read in its
 * place. From anyone else that header is noise, and `Host` decides; a request that carries none
 * is read by the address it was sent to.
 */
export function hostOfRequest(
  request: { readonly headers: Headers; readonly url: string },
  trusted: boolean,
): string | undefined {
  if (trusted) {
    const forwarded = request.headers.get(FORWARDED_HOST);
    if (forwarded !== null) {
      return normalizeHost(forwarded);
    }
  }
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
 * but signing out, and the read that would wake an agent. What is left reads the board and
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
    return WAKING_READS.has(path);
  }
  try {
    return WAKING_READS.has(decodeURIComponent(path));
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

/** A refusal in the API's form, with the status its code has. */
const refused = (code: RefusalCode, message: string, headers?: Record<string, string>): Response =>
  answer(statusOf(code), errorBody(code, message), headers);

/** What every name that is no workspace's is answered, in the words the API has for a path with nothing at it. */
const nothingHere = (): Response => refused("not_found", "There is nothing at this path.");

/** What tells the connection a request came on that its answer has ended, where there is one. */
function whenEnded(env: unknown, ended: () => void): boolean {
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
  outgoing.once("close", ended);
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
  /** Says which peers are the deployment's proxies, whose word on the host is taken. */
  readonly addresses: Pick<ClientAddressResolver, "isTrusted">;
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
  const { units } = options;
  let draining = false;

  const serve = async (request: Request, env: unknown, host: string, path: string) => {
    let entered: Awaited<ReturnType<Units["enter"]>>;
    try {
      const row = await options.workspaceOf(host);
      if (row === undefined || row.state === "making" || row.state === "deleting") {
        // A stranger's name costs nothing: no query, and no line of the log.
        return nothingHere();
      }
      if (row.state === "suspended" && refusedWhileSuspended(request.method, path)) {
        return refused(
          "workspace.suspended",
          "This workspace is suspended: it can be read, and nothing in it can be changed.",
        );
      }
      entered = await units.enter(row);
    } catch (error) {
      if (error instanceof WorkspaceUnserved) {
        return refused(error.code, "This workspace cannot be reached for now. Try again shortly.", {
          "retry-after": String(error.retryAfterSeconds),
        });
      }
      throw error;
    }
    // The request is the unit's until its answer has been sent whole or its connection is gone,
    // a stream as long as it stays open; with no connection to ask, until the answer is made.
    const waits = whenEnded(env, entered.leave);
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
      const host = hostOfRequest(request, options.addresses.isTrusted(peerAddressOf(env)));
      if (host === undefined) {
        return nothingHere();
      }
      if (host === options.host) {
        return options.frontDoor === undefined ? nothingHere() : options.frontDoor(request, env);
      }
      return serve(request, env, host, path);
    },
    drain() {
      draining = true;
    },
  };
}
