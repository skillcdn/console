import { randomBytes } from "node:crypto";
import { AUTH_ROUTES, type DirectoryFailure } from "@skillcdn/console/api";
import * as z from "zod";
import type { Database } from "../db/client.js";
import type { Actor } from "../db/queries/events.js";
import {
  connectMemberDirectory,
  disconnectMemberDirectory,
  findMemberDirectory,
  syncWorkspaceDirectory,
} from "../db/queries/member-directories.js";
import type { PersonRecord } from "../db/queries/people.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import {
  DirectoryError,
  type DirectoryGrant,
  type WorkspaceDirectory,
} from "../ports/workspace-directory.js";
import { sayWhereNobodyIsLeft } from "./administrators.js";
import { readCookie, writeCookie } from "./cookies.js";
import type { LoginStep } from "./login.js";
import { configuresWorkspace } from "./policy.js";
import { openJson, pkceChallenge, type Secrets, sameSecret, sealJson } from "./secrets.js";

// Connecting the Workspace's directory at Google (ADR-0242): an administrator of the console
// sends their browser to Google's page, where an administrator of the Workspace, the same
// person or not, grants the console the reading of its users; Google sends the browser back to
// the address registered for signing in, and the answer is told apart from a sign-in by the
// cookie this flow leaves, whose state it must carry. The grant is checked, read with once, and
// kept sealed; what went wrong goes back to the settings, which say what to do about it.

const DIRECTORY_COOKIE = "console_directory";
/** How long the grant may take at Google before the attempt is forgotten. */
const CONNECT_TTL_MS = 10 * 60_000;
/** The page that connects it, and says how the attempt came back. */
const SETTINGS_PATH = "/settings";

const pendingSchema = z.object({
  for: z.literal("directory"),
  state: z.string().min(1),
  verifier: z.string().min(1),
  personId: z.string().min(1),
});

/** How an attempt to connect came back: connected, or why not, as the settings word it. */
export type DirectoryOutcome = "connected" | DirectoryFailure;

export interface DirectoryConnectOptions {
  readonly database: Database;
  readonly workspaceId: () => Promise<string>;
  readonly directory: WorkspaceDirectory;
  /** The Workspace domain the deployment names. */
  readonly domain: string;
  readonly secrets: Secrets;
  readonly clock: Clock;
  readonly logger: Logger;
  /** The origin people use: where Google sends the browser back to. */
  readonly origin: string;
  /** Whether that origin is served over TLS. */
  readonly secure: boolean;
}

export class DirectoryConnect {
  readonly #options: DirectoryConnectOptions;

  constructor(options: DirectoryConnectOptions) {
    this.#options = options;
  }

  get domain(): string {
    return this.#options.domain;
  }

  /** The address registered for signing in with Google: no other needs registering. */
  get #redirectUri(): string {
    return `${this.#options.origin}${AUTH_ROUTES.callback("google")}`;
  }

  /** As the sign-in's cookie: bound to this very host over TLS, to the sign-in paths without. */
  get #cookieName(): string {
    return this.#options.secure ? `__Host-${DIRECTORY_COOKIE}` : DIRECTORY_COOKIE;
  }

  #cookie(value: string, maxAgeSeconds: number): string {
    return writeCookie(this.#cookieName, value, {
      path: this.#options.secure ? "/" : "/auth",
      maxAgeSeconds,
      secure: this.#options.secure,
    });
  }

  #pending(cookieHeader: string | null | undefined): z.infer<typeof pendingSchema> | undefined {
    const sealed = readCookie(cookieHeader, this.#cookieName);
    if (sealed === undefined) {
      return undefined;
    }
    // Sealed as a sign-in in flight is, and told apart from one by what it is for.
    const parsed = pendingSchema.safeParse(
      openJson(this.#options.secrets, "login", sealed, this.#options.clock.now()),
    );
    return parsed.success ? parsed.data : undefined;
  }

  /** Sends an administrator's browser to Google's page, remembering who asked. */
  begin(person: PersonRecord): LoginStep {
    const { directory, secrets, clock, domain } = this.#options;
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const pending = sealJson(
      secrets,
      "login",
      { for: "directory", state, verifier, personId: person.id },
      new Date(clock.now().getTime() + CONNECT_TTL_MS),
    );
    return {
      redirect: directory.authorizationUrl({
        state,
        redirectUri: this.#redirectUri,
        codeChallenge: pkceChallenge(verifier),
        domain,
      }),
      cookies: [this.#cookie(pending, Math.floor(CONNECT_TTL_MS / 1000))],
    };
  }

  /**
   * Whether what Google sent the browser back with answers this flow: the browser carries its
   * cookie, and the state is the one it left with. Anything else is a sign-in's to finish.
   */
  claims(cookieHeader: string | null | undefined, state: string | undefined): boolean {
    const pending = this.#pending(cookieHeader);
    return pending !== undefined && state !== undefined && sameSecret(state, pending.state);
  }

  /**
   * Finishes an attempt with what Google sent the browser back with, for the person signed in
   * in that browser. Whatever happens, the browser goes back to the settings, told how it went.
   */
  async complete(
    query: { readonly code?: string; readonly state?: string; readonly error?: string },
    cookieHeader: string | null | undefined,
    person: PersonRecord | undefined,
  ): Promise<LoginStep> {
    const { directory, logger } = this.#options;
    const forget = this.#cookie("", 0);
    const back = (outcome: DirectoryOutcome, project?: string): LoginStep => {
      const search = new URLSearchParams({ directory: outcome });
      if (project !== undefined) {
        // Not `project`, which the pages read as a project of the console's own.
        search.set("google_project", project);
      }
      return { redirect: `${SETTINGS_PATH}?${search}`, cookies: [forget] };
    };
    const pending = this.#pending(cookieHeader);
    if (
      pending === undefined ||
      query.state === undefined ||
      !sameSecret(query.state, pending.state)
    ) {
      return back("expired");
    }
    // Finished by whoever began it, while they still configure the workspace: a grant is never
    // kept on another's word, nor on the word of someone who is no administrator any more.
    if (
      person === undefined ||
      person.id !== pending.personId ||
      person.status !== "active" ||
      !configuresWorkspace(person)
    ) {
      return back("expired");
    }
    if (query.code === undefined) {
      return back(query.error === "access_denied" ? "denied" : "refused");
    }
    let grant: DirectoryGrant;
    try {
      grant = await directory.exchangeCode({
        code: query.code,
        redirectUri: this.#redirectUri,
        codeVerifier: pending.verifier,
      });
    } catch (error) {
      if (!(error instanceof DirectoryError)) {
        throw error;
      }
      logger.warn(
        { err: error, kind: error.kind, person: person.id },
        "the Workspace's directory was not connected",
      );
      return back(error.kind, error.project);
    }
    const outcome = await this.#keep(grant, person);
    if (outcome.kind !== "connected") {
      logger.warn(
        { kind: outcome.kind, person: person.id },
        "the Workspace's directory was not connected",
      );
      await this.#drop(grant);
    }
    return back(outcome.kind, outcome.project);
  }

  /**
   * The grant checked, read with once, and kept: the permission ticked, the lasting part handed
   * over, the domain's users listed with somebody in, and then the people of the domain put as
   * the directory has them, at once.
   */
  async #keep(
    grant: DirectoryGrant,
    person: PersonRecord,
  ): Promise<{ readonly kind: DirectoryOutcome; readonly project?: string | undefined }> {
    const { database, directory, domain, secrets, clock, logger } = this.#options;
    if (!grant.readsUsers) {
      return { kind: "scope" };
    }
    if (grant.refreshToken === undefined) {
      return { kind: "no_refresh" };
    }
    let activeIds: string[];
    try {
      const accounts = await directory.listUsers(grant.accessToken, domain);
      activeIds = accounts.filter((account) => account.active).map((one) => one.accountId);
    } catch (error) {
      if (!(error instanceof DirectoryError)) {
        throw error;
      }
      // Refused to an account of another Workspace, or of none: the domain is not its to read.
      const kind =
        error.kind === "not_admin" && grant.accountDomain !== domain ? "domain" : error.kind;
      logger.warn({ err: error, kind }, "the Workspace's directory could not be read");
      return { kind, project: error.project };
    }
    if (activeIds.length === 0) {
      return { kind: "empty" };
    }
    const workspaceId = await this.#options.workspaceId();
    const now = clock.now();
    await connectMemberDirectory(database, {
      workspaceId,
      token: secrets.seal("directory-grant", grant.refreshToken),
      account: grant.account,
      domain,
      members: activeIds.length,
      actor: { id: person.id },
      now,
    });
    const changed = await syncWorkspaceDirectory(database, { workspaceId, domain, activeIds, now });
    logger.info(
      {
        person: person.id,
        domain,
        members: activeIds.length,
        deactivated: changed.deactivated.length,
        reactivated: changed.reactivated.length,
      },
      "the Workspace's directory was connected",
    );
    await sayWhereNobodyIsLeft(database, workspaceId, changed, logger);
    return { kind: "connected" };
  }

  /**
   * A grant that is not kept is taken back at Google, where no grant is kept already: one the
   * same account gave before is the same grant to Google, and taking this one back would take
   * that one too.
   */
  async #drop(grant: DirectoryGrant): Promise<void> {
    const kept = await findMemberDirectory(
      this.#options.database,
      await this.#options.workspaceId(),
      "google",
    );
    if (kept?.token === null || kept === undefined) {
      await this.#options.directory.revoke(grant.refreshToken ?? grant.accessToken);
    }
  }

  /**
   * Lets the Workspace's directory go, at an administrator's word, and takes the grant back at
   * Google. Answers whether it was connected.
   */
  async disconnect(actor: Actor): Promise<boolean> {
    const { database, secrets, clock, directory } = this.#options;
    const sealed = await disconnectMemberDirectory(database, {
      workspaceId: await this.#options.workspaceId(),
      actor,
      now: clock.now(),
    });
    if (sealed === undefined) {
      return false;
    }
    const grant = secrets.open("directory-grant", sealed);
    if (grant !== undefined) {
      await directory.revoke(grant);
    }
    return true;
  }
}
