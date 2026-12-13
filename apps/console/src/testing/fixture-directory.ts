import { createHash } from "node:crypto";
import type { DirectoryFailure } from "@skillcdn/console/api";
import {
  type DirectoryAccount,
  DirectoryError,
  type WorkspaceDirectory,
} from "../ports/workspace-directory.js";

// Test support: the Workspace's directory at Google, as Google would answer for it (ADR-0242),
// for the domain of the Google fixture's people. Who is in, what a grant holds and what Google
// refuses are changed by the test. Not compiled.

/** What the next grant given on Google's page holds. */
export interface FixtureGrant {
  readsUsers: boolean;
  /** Whether Google hands the lasting part over. */
  lasting: boolean;
  account: string | undefined;
  accountDomain: string | undefined;
}

export interface FixtureDirectory extends WorkspaceDirectory {
  /** The domain's accounts by id, as the directory has them: changed by a test as the Workspace changes. */
  readonly users: Map<string, { email: string; active: boolean }>;
  /** What the next grant holds. */
  readonly grant: FixtureGrant;
  /** The lasting parts of the grants given, and those taken back. */
  readonly given: string[];
  readonly revoked: string[];
  readonly calls: Record<"exchangeCode" | "accessFor" | "listUsers", number>;
  /** The code Google would send the browser back with, for the attempt `state` began. */
  codeFor(state: string): string;
  /** Makes reading fail as Google would, until called with nothing; `exchange` fails the code's redemption. */
  fail(
    kind?: DirectoryFailure,
    options?: { readonly project?: string; readonly at?: "exchange" | "list" | "access" },
  ): void;
}

export const FIXTURE_DIRECTORY_URL = "https://accounts.test/directory";

export function createFixtureDirectory(
  users: Readonly<Record<string, { readonly email: string; readonly active?: boolean }>> = {
    "2001": { email: "dave@acme.test" },
    "2101": { email: "admin@acme.test" },
  },
): FixtureDirectory {
  const current = new Map(
    Object.entries(users).map(([id, user]) => [
      id,
      { email: user.email, active: user.active ?? true },
    ]),
  );
  const grant: FixtureGrant = {
    readsUsers: true,
    lasting: true,
    account: "admin@acme.test",
    accountDomain: "acme.test",
  };
  const started = new Map<string, string>();
  const codes = new Map<string, string>();
  const access = new Set<string>();
  const given: string[] = [];
  const revoked: string[] = [];
  const calls = { exchangeCode: 0, accessFor: 0, listUsers: 0 };
  let failing:
    | { readonly kind: DirectoryFailure; readonly project?: string; readonly at: string }
    | undefined;
  let issued = 0;
  const failAt = (at: string): void => {
    if (failing !== undefined && failing.at === at) {
      throw new DirectoryError(failing.kind, `the directory failed (${failing.kind})`, {
        project: failing.project,
      });
    }
  };
  return {
    users: current,
    grant,
    given,
    revoked,
    calls,
    codeFor(state) {
      const challenge = started.get(state);
      if (challenge === undefined) {
        throw new Error(`no attempt was started with state ${state}`);
      }
      const code = `dir_code_${codes.size + 1}`;
      codes.set(code, challenge);
      return code;
    },
    fail(kind, options) {
      failing =
        kind === undefined
          ? undefined
          : { kind, project: options?.project, at: options?.at ?? "list" };
    },

    authorizationUrl(request) {
      started.set(request.state, request.codeChallenge);
      const query = new URLSearchParams({
        state: request.state,
        redirect_uri: request.redirectUri,
        code_challenge: request.codeChallenge,
        hd: request.domain,
      });
      return `${FIXTURE_DIRECTORY_URL}?${query}`;
    },

    async exchangeCode(request) {
      calls.exchangeCode += 1;
      failAt("exchange");
      const challenge = codes.get(request.code);
      codes.delete(request.code);
      if (
        challenge === undefined ||
        challenge !== createHash("sha256").update(request.codeVerifier).digest("base64url")
      ) {
        throw new DirectoryError("expired", "Google refused the token request (invalid_grant)");
      }
      issued += 1;
      const accessToken = `ya29.directory_${issued}`;
      access.add(accessToken);
      const refreshToken = grant.lasting ? `1//refresh_${issued}` : undefined;
      if (refreshToken !== undefined) {
        given.push(refreshToken);
      }
      return {
        refreshToken,
        accessToken,
        readsUsers: grant.readsUsers,
        account: grant.account,
        accountDomain: grant.accountDomain,
      };
    },

    async accessFor(refreshToken) {
      calls.accessFor += 1;
      failAt("access");
      if (!given.includes(refreshToken) || revoked.includes(refreshToken)) {
        throw new DirectoryError("revoked", "Google refused the grant (invalid_grant)");
      }
      issued += 1;
      const accessToken = `ya29.directory_${issued}`;
      access.add(accessToken);
      return accessToken;
    },

    async listUsers(accessToken, domain) {
      calls.listUsers += 1;
      failAt("list");
      if (!access.has(accessToken)) {
        throw new DirectoryError("refused", "Google answered 401");
      }
      const accounts: DirectoryAccount[] = [];
      for (const [accountId, user] of current) {
        if (user.email.endsWith(`@${domain}`)) {
          accounts.push({ accountId, email: user.email, active: user.active });
        }
      }
      return accounts;
    },

    async revoke(token) {
      revoked.push(token);
    },
  };
}
