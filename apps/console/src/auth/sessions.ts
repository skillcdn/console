import {
  PAST_SIGN_INS_LISTED,
  type ProviderKey,
  type SessionKind,
  type SignInEnd,
} from "@skillcdn/console/api";
import type { BrowserSaid } from "@skillcdn/core";
import type { Database } from "../db/client.js";
import { noteCame } from "../db/queries/administering.js";
import type { PersonRecord } from "../db/queries/people.js";
import {
  createSession,
  endOtherSessionsOf,
  endSession,
  endSessionById,
  endSessionOf,
  findSession,
  findSessionsStanding,
  listPastSessionsOf,
  listSessionsOf,
  type PastSessionRow,
  type SessionEnding,
  type SessionHints,
  type SessionPlace,
  type SessionRow,
  touchSession,
} from "../db/queries/sessions.js";
import type { SessionMadeFor } from "../db/schema.js";
import type { ClientPlace } from "../http/client-place.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { readCookie, writeCookie } from "./cookies.js";
import { hashToken, newToken } from "./secrets.js";
import { readBearer } from "./tokens.js";

// Where a member is signed in. A browser's cookie holds a random token and the database its
// hash, so the `api` role keeps no session of its own and any replica answers any request. The
// member sees each of theirs, what it is, where it last came from and when it was last used,
// and ends any of them (board #309). The command signed in as the account itself (ADR-0084)
// holds a session too: kept while it is used and ended when left unused, as a browser's is, and
// presented in the authorization header as a token is, so that it is held to what a token may
// ask. Neither kind is ever read as the other. A session that ended is kept for a while as a
// past sign-in, with how it ended and without its hash (ADR-0256), where the deployment keeps a
// history; where it keeps none, a session is removed the moment it ends.

/** How often a session in use is noted as used, and its end moved: not on every request. */
const TOUCH_INTERVAL_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
const COOKIE_NAME = "console_session";
/** What a session token begins with, so that whoever finds one knows what it found. */
export const SESSION_TOKEN_PREFIX = "cns_s_";
/** What the secret of a command's session begins with: the account's own sign-in on a machine. */
export const COMMAND_SESSION_PREFIX = "cns_a_";

/** What a request says of the browser it comes from, noted on the session it begins or uses. */
export interface SessionClient {
  /**
   * What the browser said of itself, its user agent and the hints it sends unasked, each cut to
   * a line by SkillCDN's `browserSaidOf`, whatever a header may carry (ADR-0290): kept with the
   * session it begins, as it was said.
   */
  readonly said: BrowserSaid;
  /** The client's address as the server saw it, behind a trusted proxy or not (deploy/README.md). */
  readonly address: string | undefined;
  /** Where the client is, as a trusted proxy named it (ADR-0241); nothing when none did. */
  readonly place?: ClientPlace | undefined;
}

/** What a client said of itself, as a session keeps it: null for each thing it did not say. */
const keptOf = (
  client: SessionClient,
): { readonly userAgent: string | null; readonly hints: SessionHints } => ({
  userAgent: client.said.userAgent ?? null,
  hints: {
    brands: client.said.brands ?? null,
    mobile: client.said.mobile ?? null,
    platform: client.said.platform ?? null,
  },
});

/** Where a client is, as a session keeps it: its address and the place of it. */
export function placeOf(client: SessionClient): SessionPlace {
  return {
    address: client.address ?? null,
    country: client.place?.country ?? null,
    region: client.place?.region ?? null,
    city: client.place?.city ?? null,
  };
}

/** One of a person's sessions as they see it: never the token, nor its hash. */
export interface SessionView {
  readonly id: string;
  /** Whether it is the session the request was made on. */
  readonly current: boolean;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly userAgent: string | null;
  /** The hints the browser sent with what it called itself (ADR-0290). */
  readonly hints: SessionHints;
  readonly address: string | null;
  /** What holds it: a browser, or the command signed in as the account itself. */
  readonly kind: SessionKind;
  /** For the command's: what it called itself when it signed in; null for a browser's. */
  readonly name: string | null;
  /** Where it was last seen: the address above, with its place (ADR-0241). */
  readonly seen: SessionPlace;
  /** Where it signed in from; every part null for a session begun before this was kept. */
  readonly signedIn: SessionPlace;
  /** The provider its person signed in through; null for the command's, and where it was not kept. */
  readonly signedInWith: ProviderKey | null;
}

/** A session that ended, as its person reads it among their past sign-ins (ADR-0256). */
export interface PastSessionView extends Omit<SessionView, "current" | "expiresAt"> {
  readonly endedAt: Date;
  readonly endedBy: SignInEnd;
}

/** The command's session a request was made on: what the request is attributed by, and what it gives up when it signs out. */
export interface CommandSession {
  readonly id: string;
  /** What the command called itself when it signed in, and where it runs. */
  readonly name: string;
  /** What somebody else made it for (ADR-0390); null where the account signed its command in itself. */
  readonly madeFor: SessionMadeFor | null;
}

const viewOf = (row: SessionRow, current: boolean): SessionView => ({
  id: row.id,
  current,
  createdAt: row.createdAt,
  lastSeenAt: row.lastSeenAt,
  expiresAt: row.expiresAt,
  userAgent: row.userAgent,
  hints: row.hints,
  address: row.address,
  kind: row.kind,
  name: row.name,
  seen: row.seen,
  signedIn: row.signedIn,
  signedInWith: row.signedInWith,
});

const pastViewOf = (row: PastSessionRow): PastSessionView => ({
  id: row.id,
  createdAt: row.createdAt,
  lastSeenAt: row.lastSeenAt,
  endedAt: row.endedAt,
  endedBy: row.endedBy,
  userAgent: row.userAgent,
  hints: row.hints,
  address: row.address,
  kind: row.kind,
  name: row.name,
  seen: row.seen,
  signedIn: row.signedIn,
  signedInWith: row.signedInWith,
});

export interface SessionsOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly logger: Logger;
  /** How long a session lasts without being used. */
  readonly ttlMs: number;
  /** How long a session that ended is kept as a past sign-in (ADR-0256); nothing keeps none. */
  readonly historyMs: number;
  /** Whether the deployment is served over TLS, which is what the cookie is then bound to. */
  readonly secure: boolean;
  /**
   * Whether the workspace is suspended (ADR-0361): a request reads it, and its session is not
   * noted as used, so that it ends when it would have ended and is begun again by signing in.
   */
  readonly suspended?: boolean | undefined;
}

export class Sessions {
  readonly #options: SessionsOptions;
  /** With the `__Host-` prefix a browser only accepts the cookie from this very host, over TLS. */
  readonly #cookie: string;

  constructor(options: SessionsOptions) {
    this.#options = options;
    this.#cookie = options.secure ? `__Host-${COOKIE_NAME}` : COOKIE_NAME;
  }

  /** How many days a session lasts without being used, for the person's page to say. */
  get idleDays(): number {
    return Math.max(1, Math.round(this.#options.ttlMs / DAY_MS));
  }

  /** How many days a session that ended is kept as a past sign-in; 0 where none is. */
  get historyDays(): number {
    return Math.max(0, Math.round(this.#options.historyMs / DAY_MS));
  }

  /** How a session ends now: kept as a past sign-in where the deployment keeps a history. */
  #ending(): SessionEnding {
    return { now: this.#options.clock.now(), keep: this.#options.historyMs > 0 };
  }

  /**
   * Starts a session for the person, from the browser the request names, signed in through the
   * provider named, and answers with the cookie that carries it.
   */
  async start(
    person: PersonRecord,
    client: SessionClient,
    signedInWith?: ProviderKey,
  ): Promise<string> {
    const { database, clock, ttlMs } = this.#options;
    const token = newToken(SESSION_TOKEN_PREFIX);
    const now = clock.now();
    await createSession(database, {
      personId: person.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + ttlMs),
      now,
      ...keptOf(client),
      from: placeOf(client),
      signedInWith,
    });
    return this.#carrying(token);
  }

  /** The cookie that carries a browser's session, for as long as the session lasts unused from here. */
  #carrying(token: string): string {
    const { ttlMs, secure } = this.#options;
    return writeCookie(this.#cookie, token, {
      path: "/",
      maxAgeSeconds: Math.floor(ttlMs / 1000),
      secure,
    });
  }

  /**
   * Signs the command in as the account itself (ADR-0084): a session of the command's, which it
   * presents as a token is presented, and its secret, this once. Kept while it is used and ended
   * when left unused, as a browser's is.
   */
  async startCommand(
    person: PersonRecord,
    name: string,
    client: SessionClient,
  ): Promise<{ readonly session: SessionView; readonly secret: string }> {
    const { database, clock, ttlMs } = this.#options;
    const secret = newToken(COMMAND_SESSION_PREFIX);
    const now = clock.now();
    const row = await createSession(database, {
      personId: person.id,
      tokenHash: hashToken(secret),
      expiresAt: new Date(now.getTime() + ttlMs),
      now,
      ...keptOf(client),
      from: placeOf(client),
      kind: "command",
      name,
    });
    return { session: viewOf(row, false), secret };
  }

  /**
   * Who the request's authorization header says is signed in with a command's session, or
   * nobody: the account, and the session, by which the command gives it up when it signs out.
   * `stillIn` says whether the member is let in now: asked by one who is out, the session is
   * answered as it is, for the refusal to name its reason, and is not noted as used.
   */
  async resolveCommand(
    authorizationHeader: string | null | undefined,
    client: SessionClient,
    stillIn?: (person: PersonRecord) => boolean,
  ): Promise<{ readonly person: PersonRecord; readonly command: CommandSession } | undefined> {
    const secret = readBearer(authorizationHeader);
    if (secret === undefined || !secret.startsWith(COMMAND_SESSION_PREFIX)) {
      return undefined;
    }
    const session = await this.#find(hashToken(secret), "command", client, stillIn);
    return session === undefined
      ? undefined
      : {
          person: session.person,
          command: { id: session.id, name: session.name ?? "", madeFor: session.madeFor },
        };
  }

  /**
   * Who the request's cookie says is signed in, with the session's id, or nobody; `stillIn` as for
   * a command's session. Where the session's end is moved on for this use of it, `renewed` is its
   * cookie written anew: the browser lets go of the one it has by the day that one says, however
   * much the session is used.
   */
  async resolve(
    cookieHeader: string | null | undefined,
    client: SessionClient,
    stillIn?: (person: PersonRecord) => boolean,
  ): Promise<
    | {
        readonly id: string;
        readonly person: PersonRecord;
        readonly renewed?: string | undefined;
      }
    | undefined
  > {
    const token = readCookie(cookieHeader, this.#cookie);
    if (token === undefined) {
      return undefined;
    }
    const session = await this.#find(hashToken(token), "browser", client, stillIn);
    return session === undefined
      ? undefined
      : {
          id: session.id,
          person: session.person,
          ...(session.movedOn ? { renewed: this.#carrying(token) } : {}),
        };
  }

  /** Of some sessions, by their ids, those that still stand, with whose each is: what a stream that outlives its request is held to (ADR-0316). */
  standing(
    ids: readonly string[],
  ): Promise<{ readonly id: string; readonly person: PersonRecord }[]> {
    return findSessionsStanding(this.#options.database, ids, this.#options.clock.now());
  }

  /**
   * The live session of one kind a token's hash names, noted as used when it has not been for a
   * while, and whether its end is moved on for that. A request that is refused is no use of it: a
   * session lives as long as its member is answered, so that a runner which goes on asking while
   * its account is out does not carry the session past the day it would have ended, to be the
   * account again the moment it is back.
   */
  async #find(
    tokenHash: string,
    kind: SessionKind,
    client: SessionClient,
    stillIn?: (person: PersonRecord) => boolean,
  ) {
    const { database, clock, ttlMs, logger } = this.#options;
    const now = clock.now();
    const session = await findSession(database, tokenHash, now, kind);
    if (session === undefined) {
      return undefined;
    }
    if (stillIn !== undefined && !stillIn(session.person)) {
      return { ...session, movedOn: false };
    }
    // One made for the console's own runner ends when it was made to, unless whoever runs it
    // says a later moment (ADR-0390): what is asked with it moves nothing.
    if (session.madeFor === "runner") {
      return { ...session, movedOn: false };
    }
    const movedOn =
      this.#options.suspended !== true &&
      now.getTime() - session.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS;
    if (movedOn) {
      // A session lives as long as it is used, and is noted as used from where; one made for an
      // environment ends on the day it was made with, however much it is used, and by it its
      // account came (`noteCame`). The answer does not wait for the note.
      const environment = session.madeFor === "environment";
      const came = environment ? noteCame(database, session.person.id, now) : Promise.resolve();
      const touched = touchSession(database, session.id, {
        now,
        expiresAt: environment ? session.expiresAt : new Date(now.getTime() + ttlMs),
        // A request whose address is not known leaves where the session was seen as it was.
        from: client.address === undefined ? undefined : placeOf(client),
      });
      Promise.all([came, touched]).catch((error: unknown) => {
        logger.warn({ err: error }, "a session could not be noted as used");
      });
    }
    return { ...session, movedOn };
  }

  /** The command's session ends: what `console logout` does of one. True when it was there. */
  endCommand(command: CommandSession): Promise<boolean> {
    return endSessionById(this.#options.database, command.id, this.#ending());
  }

  /** The person's live sessions: the one the request was made on first, then the last used first. */
  async list(
    person: PersonRecord,
    cookieHeader: string | null | undefined,
  ): Promise<SessionView[]> {
    const current = this.#hashOf(cookieHeader);
    const rows = await listSessionsOf(this.#options.database, person.id, this.#options.clock.now());
    return rows
      .map((row) => viewOf(row, row.tokenHash === current))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          b.lastSeenAt.getTime() - a.lastSeenAt.getTime() ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );
  }

  /** A member's live sessions as another reads them, the last used first: none is the reader's own. */
  async listOf(person: PersonRecord): Promise<SessionView[]> {
    const rows = await listSessionsOf(this.#options.database, person.id, this.#options.clock.now());
    return rows.map((row) => viewOf(row, false));
  }

  /**
   * The person's past sign-ins (ADR-0256), the last ended first: the sessions of theirs that
   * ended within the history the deployment keeps, a bounded many; none where it keeps none.
   */
  async past(person: PersonRecord): Promise<PastSessionView[]> {
    const { database, clock, historyMs } = this.#options;
    if (historyMs <= 0) {
      return [];
    }
    const now = clock.now();
    const rows = await listPastSessionsOf(database, person.id, {
      now,
      since: new Date(now.getTime() - historyMs),
      limit: PAST_SIGN_INS_LISTED,
    });
    return rows.map(pastViewOf);
  }

  /**
   * Ends one of the person's sessions by its id: whether it was there, and whether it was the
   * one the request was made on, whose cookie the caller then takes away. `by` says who ends
   * another than that one: its member from elsewhere, or a supervisor of an agent account.
   */
  async endOne(
    person: PersonRecord,
    sessionId: string,
    cookieHeader: string | null | undefined,
    by: Extract<SignInEnd, "ended" | "supervisor"> = "ended",
  ): Promise<{ readonly ended: boolean; readonly current: boolean }> {
    const ended = await endSessionOf(
      this.#options.database,
      {
        personId: person.id,
        sessionId,
        currentTokenHash: this.#hashOf(cookieHeader),
        by,
      },
      this.#ending(),
    );
    return { ended: ended !== undefined, current: ended?.current === true };
  }

  /** Ends every session of the person but the one the request was made on; how many went. */
  async endOthers(person: PersonRecord, cookieHeader: string | null | undefined): Promise<number> {
    return endOtherSessionsOf(
      this.#options.database,
      person.id,
      this.#hashOf(cookieHeader),
      this.#ending(),
    );
  }

  /** Ends the session the cookie names, and answers with the cookie that takes it away. */
  async end(cookieHeader: string | null | undefined): Promise<string> {
    const token = readCookie(cookieHeader, this.#cookie);
    if (token !== undefined) {
      await endSession(this.#options.database, hashToken(token), this.#ending());
    }
    return this.clear();
  }

  /** The cookie that takes a session away from the browser, whatever it was. */
  clear(): string {
    return writeCookie(this.#cookie, "", {
      path: "/",
      maxAgeSeconds: 0,
      secure: this.#options.secure,
    });
  }

  /**
   * What the request's cookie is told apart by where requests are counted (ADR-0366): the hash
   * the table knows a session by, whether or not one stands for it. Never the token.
   */
  presented(cookieHeader: string | null | undefined): string | undefined {
    return this.#hashOf(cookieHeader);
  }

  /** The hash of the token the request's cookie carries, which is what the table knows a session by. */
  #hashOf(cookieHeader: string | null | undefined): string | undefined {
    const token = readCookie(cookieHeader, this.#cookie);
    return token === undefined ? undefined : hashToken(token);
  }
}
