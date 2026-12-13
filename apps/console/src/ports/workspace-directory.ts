import type { DirectoryFailure } from "@skillcdn/console/api";

/**
 * An account of the Workspace's directory (ADR-0242): by Google's id of it, the `sub` its sign-in
 * carries, so that a renamed account is the same member; its address; and whether it is in,
 * neither suspended nor archived. An account deleted from the Workspace is not listed at all.
 */
export interface DirectoryAccount {
  readonly accountId: string;
  readonly email: string;
  readonly active: boolean;
}

/** What Google hands over for a grant an administrator gave on its page. */
export interface DirectoryGrant {
  /** The lasting part, what the directory is read with from then on; nothing where Google gave none. */
  readonly refreshToken: string | undefined;
  /** The access it gives now, for the first reading. */
  readonly accessToken: string;
  /** Whether the directory's permission is among what was granted: the person may untick it. */
  readonly readsUsers: boolean;
  /** The address of the Google account that gave it, and the Workspace domain it belongs to, as Google says. */
  readonly account: string | undefined;
  readonly accountDomain: string | undefined;
}

/**
 * What went wrong with Google, by what the settings say to do about it (`DIRECTORY_FAILURES`),
 * with the project of the console's OAuth client where Google named one for an API that is off.
 * Never carries a token: the message is Google's word of the problem, cut.
 */
export class DirectoryError extends Error {
  readonly kind: DirectoryFailure;
  readonly project: string | undefined;

  constructor(
    kind: DirectoryFailure,
    message: string,
    options?: { readonly project?: string | undefined; readonly cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DirectoryError";
    this.kind = kind;
    this.project = options?.project;
  }
}

/**
 * The Workspace's directory at Google (ADR-0242), read with a grant an administrator of the
 * Workspace gave the console on Google's own page: the reading of its users, read-only, through
 * the console's OAuth client and the address registered for signing in. An adapter of Google;
 * the grant arrives as an argument and is kept, sealed, by whoever called. What Google cannot
 * or will not answer is a `DirectoryError`, and changes nothing.
 */
export interface WorkspaceDirectory {
  /** Google's page that asks for the grant, for one Workspace domain. */
  authorizationUrl(request: {
    readonly state: string;
    readonly redirectUri: string;
    readonly codeChallenge: string;
    readonly domain: string;
  }): string;
  /** The grant the code the browser came back with stands for. */
  exchangeCode(exchange: {
    readonly code: string;
    readonly redirectUri: string;
    readonly codeVerifier: string;
  }): Promise<DirectoryGrant>;
  /** Access for now, from the lasting part of a grant. */
  accessFor(refreshToken: string): Promise<string>;
  /** Every account of the domain, suspended and archived ones among them. */
  listUsers(accessToken: string, domain: string): Promise<readonly DirectoryAccount[]>;
  /** Takes a grant back at Google; what Google answers is not waited on past the attempt. */
  revoke(token: string): Promise<void>;
}
