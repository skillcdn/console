import { randomBytes } from "node:crypto";
import {
  AUTH_ROUTES,
  PROVIDER_KEYS,
  type ProviderKey,
  type SignInFailure,
  signInPath,
} from "@skillcdn/console/api";
import * as z from "zod";
import type { Database } from "../db/client.js";
import { spendSignInTicket } from "../db/queries/sign-in-tickets.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { type AdmissionOptions, admitAccount, admitKnownAccount } from "./admission.js";
import { readCookie } from "./cookies.js";
import { LOGIN_TTL_MS, type LoginStep, pendingCookie, safeReturnTo } from "./login.js";
import type { Membership } from "./membership.js";
import { openJson, pkceChallenge, type Secrets, sameSecret, sealJson } from "./secrets.js";
import type { SessionClient, Sessions } from "./sessions.js";

// Signing in to a workspace of a deployment that holds several (ADR-0362). The identity provider
// knows one address to send people back to, the front door's, so a workspace asks nobody who a
// person is: it sends the browser to the front door with a challenge only this browser can
// answer, and the front door sends it back with a ticket, sealed for this workspace alone, that
// says who signed in. The ticket is read once, and only in the browser that asked.

/** What the workspace's sign-in names itself and its question by, on the way to the front door. */
export const WORKSPACE_PARAM = "workspace";
export const CHALLENGE_PARAM = "challenge";
/** What the front door comes back with: the ticket, or why there is none. */
export const TICKET_PARAM = "ticket";
export const TICKET_ERROR_PARAM = "error";

/** A challenge as a workspace sends one: the SHA-256 of what its browser keeps, in base64url. */
export const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/**
 * The longest ticket read. One holds an account as a provider says it, whose values the
 * providers' adapters bound, and comes to a few kilobytes at the very most.
 */
const MAX_TICKET_LENGTH = 8192;

/** What a ticket says once the front door's seal on it was opened: the front door's own writing, and still read with a schema. */
export const signInTicketSchema = z.object({
  /** The workspace it is for, as the registry names it. */
  aud: z.string().min(1).max(64),
  provider: z.enum(PROVIDER_KEYS),
  account: z.object({
    accountId: z.string().min(1).max(255),
    login: z.string().min(1).max(320),
    name: z.string().max(200).optional(),
    avatarUrl: z.string().max(2048).optional(),
    email: z.string().max(320).optional(),
  }),
  challenge: z.string().regex(CHALLENGE_SHAPE),
  /** When it ends, in milliseconds. */
  exp: z.number().int().positive(),
});

/** A ticket opened for the workspace it was sealed for. */
export interface SignInTicket {
  /**
   * What its row at the workspace is named by, and it is spent by: a digest of the ticket as it
   * was sealed, and nothing the ticket says of itself.
   */
  readonly id: string;
  readonly provider: ProviderKey;
  /** Who signed in at the provider, as it said. Never a domain: a ticket vouches for no Workspace. */
  readonly account: {
    readonly accountId: string;
    readonly login: string;
    readonly name: string | undefined;
    readonly avatarUrl: string | undefined;
    readonly email: string | undefined;
  };
  /** The challenge the sign-in began with: the browser that keeps what answers it is the one that asked. */
  readonly challenge: string;
  readonly expiresAt: Date;
}

/**
 * What a workspace needs of the front door to sign people in (ADR-0362), made for that workspace
 * alone by whoever holds the deployment's secret. The workspace never holds that secret: it can
 * read a ticket sealed for itself, and seal none.
 */
export interface FrontDoorSignIn {
  /** The front door's origin: where a sign-in is sent. */
  readonly origin: string;
  /** What this workspace is called there: its id in the registry. */
  readonly workspace: string;
  /** The providers the front door signs people in through, as the pages offer them. */
  readonly providers: readonly { readonly key: ProviderKey; readonly label: string }[];
  /**
   * Opens a ticket: what it says, where the front door sealed it for this workspace and its time
   * is not over, and nothing otherwise, without a word of why. One that opens is not yet one the
   * front door issued: that is its row in this workspace's database, which the reading spends.
   */
  openTicket(sealed: string, now: Date): SignInTicket | undefined;
  /** Where the front door lists somebody's workspaces for them (ADR-0368); left out where it does not. */
  readonly workspacesPage?: string | undefined;
  /**
   * Told of the account whoever was just let in signs in with, for that list. It answers nothing
   * and never throws: a sign-in waits for no list.
   */
  arrived?(account: { readonly provider: ProviderKey; readonly accountId: string }): void;
}

const pendingSchema = z.object({
  provider: z.enum(PROVIDER_KEYS),
  nonce: z.string().min(1),
  returnTo: z.string().min(1),
});

export interface TicketLoginOptions {
  readonly database: Database;
  readonly workspaceId: () => Promise<string>;
  readonly frontDoor: FrontDoorSignIn;
  readonly membership: Membership;
  readonly sessions: Sessions;
  /** The workspace's own sealer: what remembers the attempt in the browser is its own. */
  readonly secrets: Secrets;
  readonly clock: Clock;
  readonly logger: Logger;
  /** The workspace's origin. */
  readonly origin: string;
  /** Whether that origin is served over TLS. */
  readonly secure: boolean;
  /**
   * Whether the workspace is suspended (ADR-0361): it is read and takes no change, so a sign-in
   * lets in whoever it has written down and writes the session alone, and nobody new joins.
   */
  readonly suspended?: boolean | undefined;
  /** How many members the workspace holds at most: what `admitAccount` reads (ADR-0365). */
  readonly atMost?: AdmissionOptions["atMost"];
}

export class TicketLogin {
  readonly #options: TicketLoginOptions;

  constructor(options: TicketLoginOptions) {
    this.#options = options;
  }

  get #cookie(): ReturnType<typeof pendingCookie> {
    return pendingCookie(this.#options.secure);
  }

  /** Where the front door lists somebody's workspaces for them, where it does (ADR-0368). */
  get workspacesPage(): string | undefined {
    return this.#options.frontDoor.workspacesPage;
  }

  /** Whether the front door signs people in through this provider. */
  offers(provider: ProviderKey): boolean {
    return this.#options.frontDoor.providers.some((one) => one.key === provider);
  }

  /**
   * Sends the browser to the front door, remembering in it where it wanted to go afterwards and
   * a value drawn for this attempt, of which the front door is told the hash alone.
   */
  begin(provider: ProviderKey, returnTo: string | undefined): LoginStep {
    const { frontDoor, secrets, clock, origin } = this.#options;
    const nonce = randomBytes(32).toString("base64url");
    const pending = sealJson(
      secrets,
      "workspace-login",
      { provider, nonce, returnTo: safeReturnTo(returnTo, origin) },
      new Date(clock.now().getTime() + LOGIN_TTL_MS),
    );
    const door = new URL(`${frontDoor.origin}${AUTH_ROUTES.login(provider)}`);
    door.searchParams.set(WORKSPACE_PARAM, frontDoor.workspace);
    door.searchParams.set(CHALLENGE_PARAM, pkceChallenge(nonce));
    return {
      redirect: door.href,
      cookies: [this.#cookie.write(pending, Math.floor(LOGIN_TTL_MS / 1000))],
    };
  }

  /**
   * Finishes a sign-in with what the front door sent the browser back with. Whatever happens, the
   * browser is sent on to the page it left for: signed in, or told that it is not, and never
   * which reading of the ticket failed.
   */
  async redeem(
    query: { readonly ticket?: string | undefined; readonly error?: string | undefined },
    cookieHeader: string | null | undefined,
    /** The browser the ticket comes in, noted on the session it begins. */
    client: SessionClient,
  ): Promise<LoginStep> {
    const { database, frontDoor, secrets, clock, logger, origin, membership } = this.#options;
    const now = clock.now();
    const forget = this.#cookie.write("", 0);
    const failed = (failure: SignInFailure, returnTo?: string): LoginStep => ({
      redirect: signInPath(safeReturnTo(returnTo, origin), failure),
      cookies: [forget],
    });

    const sealed = readCookie(cookieHeader, this.#cookie.name);
    const attempt =
      sealed === undefined
        ? undefined
        : pendingSchema.safeParse(openJson(secrets, "workspace-login", sealed, now));
    const pending = attempt?.success === true ? attempt.data : undefined;
    /**
     * One answer for every ticket that does not sign its browser in, so that the answer says
     * nothing of the ticket: what the browser itself knows, whether it began a sign-in here.
     */
    const refused = (): LoginStep =>
      pending === undefined ? failed("expired") : failed("failed", pending.returnTo);

    if (query.ticket === undefined) {
      // The front door came back with no ticket: the person said no at the provider, or the
      // provider did not answer. Only those two are taken from an address anyone can write.
      return pending === undefined
        ? failed("expired")
        : failed(query.error === "denied" ? "denied" : "failed", pending.returnTo);
    }
    const ticket =
      query.ticket.length > MAX_TICKET_LENGTH ? undefined : frontDoor.openTicket(query.ticket, now);
    if (ticket === undefined) {
      logger.info(
        "a sign-in ticket was refused: the front door did not seal it for this workspace, or its time is over",
      );
      return refused();
    }
    // Spent before anything else is asked of it, whatever comes of the rest: a ticket that
    // reached this workspace in a browser that cannot use it is of no use to another afterwards.
    // What is spent is the row the front door left here when it issued the ticket: a seal that
    // opens proves what a ticket says, and never that one was issued.
    if (!(await spendSignInTicket(database, { id: ticket.id, now }))) {
      logger.warn(
        { provider: ticket.provider },
        "a sign-in ticket was refused: it was read before, or the front door issued none such",
      );
      return refused();
    }
    // The ticket has to answer the question this browser asked, of the provider it asked for,
    // or someone else's sign-in could be finished in it.
    if (
      pending === undefined ||
      pending.provider !== ticket.provider ||
      !sameSecret(pkceChallenge(pending.nonce), ticket.challenge)
    ) {
      logger.warn(
        { provider: ticket.provider },
        "a sign-in ticket was refused: this browser did not begin the sign-in it answers",
      );
      return refused();
    }
    const { returnTo } = pending;
    const account = { ...ticket.account, domain: undefined };
    const person =
      this.#options.suspended === true
        ? await admitKnownAccount(this.#options, ticket.provider, account)
        : await admitAccount(this.#options, ticket.provider, account);
    if (person === "new") {
      // Told in words of its own: the workspace is suspended, and adds nobody while it is.
      return failed("suspended", returnTo);
    }
    if (person === "refused" || person === "full") {
      return failed(person, returnTo);
    }
    if (!membership.allows(person)) {
      // Checked before the person was written down, and again here: nobody is let in on a
      // record alone.
      return failed("refused", returnTo);
    }
    const session = await this.#options.sessions.start(person, client, ticket.provider);
    frontDoor.arrived?.({ provider: ticket.provider, accountId: ticket.account.accountId });
    return {
      // Checked when it was sealed, and again here: where a browser is sent never rests on the
      // seal alone.
      redirect: safeReturnTo(returnTo, origin),
      cookies: [forget, session],
    };
  }
}
