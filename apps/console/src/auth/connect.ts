import { randomInt } from "node:crypto";
import {
  CONNECT_CODE_ALPHABET,
  CONNECT_CODE_LENGTH,
  type ConnectAs,
  clientVersionOf,
  formatVersion,
} from "@skillcdn/console/api";
import type { Database } from "../db/client.js";
import { revokeInvitation } from "../db/queries/agent-invitations.js";
import {
  approveConnectRequest,
  type ConnectRequestRecord,
  claimConnectRequest,
  createConnectRequest,
  deleteConnectRequest,
  findConnectRequest,
} from "../db/queries/connect.js";
import { findPerson, type PersonRecord } from "../db/queries/people.js";
import type { TokenRecord } from "../db/queries/tokens.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { hashToken, newToken } from "./secrets.js";
import type { SessionClient, Sessions, SessionView } from "./sessions.js";
import type { Tokens } from "./tokens.js";

// Connecting an agent without a token to copy (ADR-0011): the command asks as nobody and gets
// a code for a person and a secret for itself; the person approves on the console's own pages;
// the command claims the token with its secret, and the token is made then and handed over
// once. The database holds the hash of the secret and never a token. A connection that asks to
// be the account itself (ADR-0084) goes the same way, for an agent account alone, and what its
// claim hands over is a session of the command's in place of a token: the account says "this is
// me".

/** What the command's secret begins with, so that whoever finds one knows what it found. */
export const CONNECT_SECRET_PREFIX = "cns_c_";
/**
 * How long a person has to approve (ADR-0240): enough for a page that reaches its person through
 * an agent's message, and no longer, since a code stays good for saying yes for as long.
 */
export const REQUEST_TTL_MS = 15 * 60_000;
/** How much of what the client called itself a request keeps: a line, whatever a header may carry. */
const MAX_REQUEST_USER_AGENT_LENGTH = 200;
/** How many seconds the command waits between claims. */
const CLAIM_INTERVAL_SECONDS = 3;
/**
 * How many requests nobody approved yet a workspace holds at once: an unauthenticated route is
 * bounded. Past it the oldest of the network that holds most makes way (`makingWay`).
 */
export const MAX_WAITING = 100;
/**
 * How many requests one person approved that no command took up yet: each is claimed within
 * seconds, by a command that asks every few, and nothing else makes one go before its time.
 */
export const MAX_APPROVED_PER_PERSON = 10;
const DAY_MS = 86_400_000;
const GROUP = CONNECT_CODE_LENGTH / 2;

/** A code as the alphabet spells one: two groups, from the system's randomness. */
function newCode(): string {
  const letters = Array.from(
    { length: CONNECT_CODE_LENGTH },
    () => CONNECT_CODE_ALPHABET[randomInt(CONNECT_CODE_ALPHABET.length)] ?? "A",
  ).join("");
  return `${letters.slice(0, GROUP)}-${letters.slice(GROUP)}`;
}

/**
 * PostgreSQL's word for a row that would repeat a unique key. The ORM throws an error of its own
 * for a statement that failed, with the driver's as its cause: the code is looked for down the
 * causes, a few deep.
 */
const isUniqueViolation = (error: unknown): boolean => {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return false;
    }
    if ("code" in at && at.code === "23505") {
      return true;
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return false;
};

/** The systems the console command names where it runs, by what Node calls them. */
const COMMAND_PLATFORMS: Readonly<Record<string, string>> = {
  win32: "Windows",
  darwin: "macOS",
  linux: "Linux",
  freebsd: "FreeBSD",
  openbsd: "OpenBSD",
  android: "Android",
};

/** The console command a request to connect came from, as its user agent names it. */
export interface ConnectCommand {
  readonly version: string | null;
  readonly platform: string | null;
}

/**
 * The console command a user agent names (ADR-0240): its version, and the system it says it
 * runs on where that is one of the known ones; nothing for anything else that asked. The
 * command's own word, as the name it gives itself is: it names a row and decides nothing.
 */
export function connectCommandOf(userAgent: string | undefined): ConnectCommand | null {
  const version = clientVersionOf(userAgent);
  if (userAgent === undefined || version === undefined) {
    return null;
  }
  // The command says where it runs last in its comment: `(cli; node 24.11.0; linux)`.
  const comment = /\(([^)]*)\)/.exec(userAgent)?.[1];
  const system = comment?.split(";").at(-1)?.trim().toLowerCase() ?? "";
  return { version: formatVersion(version), platform: COMMAND_PLATFORMS[system] ?? null };
}

/**
 * Whether two addresses are the same one, as the console saw each: `null` when either is not
 * known. Compared as written, without their case: two machines behind one router are the same
 * address, and one machine at two addresses is not, which is why it is shown and never decides.
 */
export function sameAddress(one: string | undefined, other: string | undefined): boolean | null {
  return one === undefined || other === undefined
    ? null
    : one.toLowerCase() === other.toLowerCase();
}

/**
 * Whether a member may approve what asks to connect (ADR-0084): anybody an agent of their own,
 * which gets a token they and the administrators see and end; and only an agent account a command
 * that is to be the account itself, whose session its supervisors see and end.
 */
export const mayApprove = (person: PersonRecord, as: ConnectAs): boolean =>
  as === "agent" || person.kind === "agent";

/** What the command is answered when it begins. */
export interface Connection {
  readonly code: string;
  /** The console's own page for the code, for a person to open. */
  readonly url: string;
  readonly secret: string;
  readonly expiresAt: Date;
  readonly interval: number;
}

/** What the command is answered when it claims: wait, the token this once, or the command's session this once. */
export type ClaimAnswer =
  | { readonly status: "pending"; readonly expiresAt: Date }
  | { readonly status: "connected"; readonly token: TokenRecord; readonly secret: string }
  | { readonly status: "signed_in"; readonly session: SessionView; readonly secret: string };

export interface ConnectionsOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tokens: Tokens;
  /** Where a connection that asked to be the account itself is signed in. */
  readonly sessions: Sessions;
  readonly workspaceId: () => Promise<string>;
  /** The console's own page for a code: what the command shows and a person opens. */
  readonly pageFor: (code: string) => string;
  /** Where a code comes from: the system's randomness unless said, which a test says. */
  readonly newCode?: (() => string) | undefined;
}

export class Connections {
  readonly #options: ConnectionsOptions;

  constructor(options: ConnectionsOptions) {
    this.#options = options;
  }

  /**
   * Begins a connection for an agent that says what it calls itself and where it runs, from the
   * client the request came from, its address, the place of it and what it called itself, as
   * far as the console could tell (ADR-0240); and what it asks to be, an agent of whoever
   * approves it unless it says the account itself.
   */
  async begin(
    agent: string,
    from: SessionClient | undefined,
    as: ConnectAs = "agent",
  ): Promise<Connection> {
    const { database, clock, pageFor } = this.#options;
    const now = clock.now();
    const expiresAt = new Date(now.getTime() + REQUEST_TTL_MS);
    const secret = newToken(CONNECT_SECRET_PREFIX);
    const workspaceId = await this.#options.workspaceId();
    // A code a live request holds already fails the insert; the space is large, so another try is enough.
    const draw = this.#options.newCode ?? newCode;
    for (let attempt = 0; ; attempt += 1) {
      const code = draw();
      try {
        const made = await createConnectRequest(database, {
          workspaceId,
          code,
          secretHash: hashToken(secret),
          agent,
          as,
          clientAddress: from?.address,
          clientPlace: from?.place,
          userAgent: from?.said.userAgent?.slice(0, MAX_REQUEST_USER_AGENT_LENGTH),
          expiresAt,
          now,
          atMost: MAX_WAITING,
        });
        return {
          code: made.code,
          url: pageFor(made.code),
          secret,
          expiresAt: made.expiresAt,
          interval: CLAIM_INTERVAL_SECONDS,
        };
      } catch (error) {
        if (attempt < 2 && isUniqueViolation(error)) {
          continue;
        }
        throw error;
      }
    }
  }

  /** What asks to connect under a code, for the person who approves it, or nothing. */
  async look(code: string): Promise<ConnectRequestRecord | undefined> {
    const { database, clock } = this.#options;
    return findConnectRequest(database, await this.#options.workspaceId(), code, clock.now());
  }

  /**
   * Notes that the person approves: the agent will act as them, under the name given, for the
   * days given or without end. Nothing for a code no live request has; refused where as many of
   * theirs are approved and not yet claimed as may be.
   */
  async approve(
    code: string,
    person: PersonRecord,
    input: { readonly name: string; readonly days: number | undefined },
  ): Promise<ConnectRequestRecord | undefined> {
    const { database, clock, logger } = this.#options;
    const approved = await approveConnectRequest(database, {
      workspaceId: person.workspaceId,
      code,
      personId: person.id,
      name: input.name,
      tokenDays: input.days,
      now: clock.now(),
      limit: MAX_APPROVED_PER_PERSON,
    });
    if (approved !== undefined) {
      // The code stays out of the log: it is the credential a person approves, while it lasts.
      logger.info({ person: person.id, request: approved.id }, "a connection was approved");
    }
    return approved;
  }

  /** The person says the request is not theirs: it goes. True when there was one. */
  async deny(code: string): Promise<boolean> {
    const { database, clock } = this.#options;
    return deleteConnectRequest(database, await this.#options.workspaceId(), code, clock.now());
  }

  /**
   * What the command gets for its secret: wait while nobody approved; the token this once, made
   * now for the approver as any token is; for a connection that asked to be the account itself,
   * a session of the command's, begun now from where the claim comes, where it was an agent
   * account that approved it; nothing for a secret no live request has.
   */
  async claim(secret: string, client: SessionClient): Promise<ClaimAnswer | undefined> {
    if (!secret.startsWith(CONNECT_SECRET_PREFIX)) {
      return undefined;
    }
    const { database, clock, logger, tokens, sessions } = this.#options;
    const claim = await claimConnectRequest(database, hashToken(secret), clock.now());
    if (claim === undefined || claim.status === "pending") {
      return claim;
    }
    const person = await findPerson(database, await this.#options.workspaceId(), claim.personId);
    if (person === undefined || !mayApprove(person, claim.as)) {
      return undefined;
    }
    if (claim.as === "self") {
      const signedIn = await sessions.startCommand(person, claim.name, client);
      // The invitation that led a machine to an agent account ends when its command has signed in.
      await revokeInvitation(database, person.id);
      logger.info(
        { person: person.id, sessionId: signedIn.session.id },
        "a command signed in as its account",
      );
      return { status: "signed_in", session: signedIn.session, secret: signedIn.secret };
    }
    const made = await tokens.issue(person, {
      name: claim.name,
      ttlMs: claim.tokenDays === undefined ? undefined : claim.tokenDays * DAY_MS,
    });
    logger.info({ person: person.id, tokenId: made.token.id }, "an agent connected");
    return { status: "connected", token: made.token, secret: made.secret };
  }
}
