import { createMiddleware } from "hono/factory";
import type { ZodObject } from "zod";
import type { AccessRefusal } from "../auth/membership.js";
import type { Logger } from "../logger.js";
import type { AccessCaller } from "./auth.js";
import { acceptRequestId, type ClientAddressResolver } from "./client-address.js";
import { type ClientPlace, type PlaceHeaders, readPlace } from "./client-place.js";
import type { FormParts } from "./form.js";

export interface AppEnv {
  Variables: {
    /** Taken from a trusted proxy, or made here. Returned as `x-request-id` and logged. */
    requestId: string;
    clientAddress: string | undefined;
    /** Where the client is, as a trusted proxy names it (ADR-0241); nothing when none did. */
    clientPlace: ClientPlace | undefined;
    /** Whom the request was let in as, by id: what a refusal of a writer's is told apart by (ADR-0352). */
    askedBy: string | undefined;
    /**
     * Why whoever the request names is refused: the person of the token presented is out
     * (ADR-0044), or the page asking is shown to another than who is signed in (ADR-0334).
     */
    refusal: AccessRefusal | undefined;
    /** Who asks, once a route asked, and `null` where that is nobody: whose words are looked through (ADR-0398). */
    asker: AccessCaller | null | undefined;
    /** The cookie of the session it is asked on, written anew as the session's end was moved on; nothing where it was not. */
    renewedCookie: string | undefined;
    /** What the route declares it reads of the query (`query.ts`); nothing where it reads none. */
    takes: ZodObject | undefined;
    /** The parts the route declares it reads of a form (`form.ts`); nothing where it takes none. */
    form: FormParts | undefined;
    /** The events the route declares its stream tells (`stream.ts`); nothing where it opens none. */
    tells: readonly string[] | undefined;
    /**
     * The member the request is asked as, by id, once a route found that out, and `null` where it
     * found what is presented to be nobody's, where the workspace's set names `protect`
     * (ADR-0366): whom the request is counted by. Never set elsewhere.
     */
    member: string | null | undefined;
    /** Refused as one too many (`request.limited`): the refusals of a minute are logged in one line, not each. */
    limited: boolean | undefined;
  };
}

export interface RequestContextOptions {
  readonly logger: Logger;
  readonly addresses: ClientAddressResolver;
  /** Lowercase name of the header in which a trusted proxy passes its request id. */
  readonly requestIdHeader: string;
  /** The headers in which a trusted proxy names the client's place; none read when left out. */
  readonly placeHeaders?: PlaceHeaders | undefined;
  readonly accessLog: boolean;
  readonly newRequestId: () => string;
  /** Milliseconds from a clock that never goes backwards. */
  readonly now: () => number;
}

/** Probes answer every few seconds for as long as the process lives; they would drown the log. */
const UNLOGGED_PATHS = new Set(["/healthz", "/readyz"]);
const MAX_LOGGED_USER_AGENT = 200;
/**
 * A code in a path: the connect code, on the page a person approves an agent on and the API
 * under it, and the code of an invitation, on the guide's page and the API that opens it.
 */
const CODE_IN_PATH = /^((?:\/api\/v1)?\/(?:connect|setup)\/)[^/]+/;

/**
 * The path as the access log carries it: a connect code is the credential a person approves
 * for its quarter of an hour (ADR-0240), and an invitation's code says for its week which account a setup
 * is for (ADR-0088); a path that names either is logged with the code masked.
 */
export function loggedPath(path: string): string {
  return path.replace(CODE_IN_PATH, "$1<code>");
}

/** The address of the peer on the socket. Absent when the app is called without a socket (tests). */
export function peerAddressOf(env: unknown): string | undefined {
  if (typeof env !== "object" || env === null || !("incoming" in env)) {
    return undefined;
  }
  const { incoming } = env;
  if (typeof incoming !== "object" || incoming === null || !("socket" in incoming)) {
    return undefined;
  }
  const { socket } = incoming;
  if (typeof socket !== "object" || socket === null || !("remoteAddress" in socket)) {
    return undefined;
  }
  return typeof socket.remoteAddress === "string" ? socket.remoteAddress : undefined;
}

/**
 * Gives every request an id and a client address, and writes one access-log line per request.
 * The line is written when the response starts; a streamed body may still be on its way. The
 * line never carries the query string, which is the one part of a URL that tends to grow secrets.
 */
export function requestContext(options: RequestContextOptions) {
  const { logger, addresses, requestIdHeader, placeHeaders, accessLog, newRequestId, now } =
    options;
  return createMiddleware<AppEnv>(async (c, next) => {
    const started = now();
    const peer = peerAddressOf(c.env);
    const trusted = addresses.isTrusted(peer);
    const requestId =
      (trusted ? acceptRequestId(c.req.header(requestIdHeader) ?? null) : undefined) ??
      newRequestId();
    const clientAddress = addresses.resolve(peer, c.req.raw.headers);
    c.set("requestId", requestId);
    c.set("clientAddress", clientAddress);
    // Where the client is, as the proxy says: anyone can send the headers, so from anyone else
    // they say nothing.
    c.set(
      "clientPlace",
      trusted && placeHeaders !== undefined
        ? readPlace(c.req.raw.headers, placeHeaders)
        : undefined,
    );

    await next();

    c.header("x-request-id", requestId);
    const path = c.req.path;
    if (accessLog && !UNLOGGED_PATHS.has(path) && c.get("limited") !== true) {
      logger.info(
        {
          requestId,
          method: c.req.method,
          path: loggedPath(path),
          status: c.res.status,
          durationMs: Math.round(now() - started),
          clientAddress,
          userAgent: c.req.header("user-agent")?.slice(0, MAX_LOGGED_USER_AGENT),
        },
        "request",
      );
    }
  });
}
