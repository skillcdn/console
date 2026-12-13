import * as z from "zod";
import { ProviderError } from "../ports/identity-provider.js";
import {
  type DirectoryAccount,
  DirectoryError,
  type DirectoryGrant,
  type WorkspaceDirectory,
} from "../ports/workspace-directory.js";
import { clean, createUpstream, decodeJson, type FetchLike, readBody } from "./upstream.js";

// The Google implementation of the Workspace's directory (ADR-0242): the Admin SDK's Directory
// API, read-only, with a grant an administrator of the Workspace gives on Google's page through
// the console's own OAuth client, the one people sign in with. The code flow with PKCE, for a
// grant that lasts (`access_type=offline`, asked again every time so that Google hands the
// lasting part over); the users of the domain read a page at a time. Nothing here keeps the
// grant or logs it: it arrives as an argument and leaves in the request it is sent with.

export interface GoogleDirectoryOptions {
  /** The client id and secret of the OAuth client the operator registered for the console. */
  readonly clientId: string;
  readonly clientSecret: string;
  readonly userAgent: string;
  /** The platform's `fetch` when left out. Tests hand in one that never leaves the process. */
  readonly fetch?: FetchLike | undefined;
  readonly timeoutMs?: number | undefined;
}

const WHO = "Google";
const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const USERS_URL = "https://admin.googleapis.com/admin/directory/v1/users";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
/** The reading of the domain's users, read-only, and who granted it: nothing else of the Workspace. */
export const DIRECTORY_SCOPE = "https://www.googleapis.com/auth/admin.directory.user.readonly";
const SCOPE = `openid email ${DIRECTORY_SCOPE}`;
/** A page of users, the most the API gives, and the most pages read: a Workspace of a hundred thousand. */
const PAGE_SIZE = 500;
const MAX_PAGES = 200;
/** A page of five hundred users of four fields is tens of kilobytes; this bounds what Google may send of one. */
const MAX_PAGE_BYTES = 1024 * 1024;
/** How much of Google's own word of a problem is kept in the error. */
const MAX_MESSAGE = 300;

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});
const accessSchema = z.object({ access_token: z.string().min(1) });
const refusalSchema = z.object({ error: z.string().min(1) });
const userinfoSchema = z.object({
  email: z.string().max(320).optional(),
  hd: z.string().max(253).optional(),
});
const usersSchema = z.object({
  nextPageToken: z.string().max(4096).optional(),
  users: z
    .array(
      z.object({
        id: z.string().min(1).max(255),
        primaryEmail: z.string().min(3).max(320),
        suspended: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    )
    .optional(),
});
/** What the Admin SDK says of a refusal: its message, and the reasons of its parts. */
const apiErrorSchema = z.object({
  error: z.object({
    code: z.number().optional(),
    message: z.string().optional(),
    status: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    details: z.array(z.object({ reason: z.string().optional() })).optional(),
  }),
});

/** A refusal's code from the token endpoint: letters and underscores, short. */
async function refusalCode(response: Response): Promise<string> {
  const bytes = await readBody(response, 16 * 1024);
  if (bytes === undefined) {
    return "unknown";
  }
  try {
    const parsed = refusalSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data.error.slice(0, 64).replaceAll(/[^a-z_]/g, "") : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * What a refusal of the Directory API means for whoever acts on it: the API off in the client's
 * project, with the project's number where Google names it; the grant short of the directory's
 * permission; an account that may not read the users; a domain the account's Workspace does not
 * have; a credential refused.
 */
export async function directoryRefusal(response: Response): Promise<DirectoryError> {
  const bytes = await readBody(response, 64 * 1024);
  let message = "";
  let reasons: string[] = [];
  if (bytes !== undefined) {
    try {
      const parsed = apiErrorSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
      if (parsed.success) {
        const { error } = parsed.data;
        message = (error.message ?? "").slice(0, MAX_MESSAGE);
        reasons = [
          ...(error.errors ?? []).map((part) => part.reason ?? ""),
          ...(error.details ?? []).map((part) => part.reason ?? ""),
          error.status ?? "",
        ];
      }
    } catch {
      // A refusal that is not JSON is read by its status alone.
    }
  }
  const said = (reason: string): boolean => reasons.includes(reason);
  const status = response.status;
  const answered = `${WHO} answered ${status}${message === "" ? "" : `: ${message}`}`;
  if (
    said("accessNotConfigured") ||
    said("SERVICE_DISABLED") ||
    /has not been used in project|is disabled/i.test(message)
  ) {
    const project = /project[= ](\d{1,20})/.exec(message)?.[1];
    return new DirectoryError("api_off", answered, { project });
  }
  if (said("insufficientPermissions") || said("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) {
    return new DirectoryError("scope", answered);
  }
  if (status === 401) {
    return new DirectoryError("refused", answered);
  }
  if (status === 403) {
    return new DirectoryError("not_admin", answered);
  }
  if (status === 400 || status === 404) {
    return new DirectoryError("domain", answered);
  }
  return new DirectoryError("invalid", answered);
}

/** What went wrong on the way: Google could not be reached, or answered as an overloaded server does. */
const unreachable = (error: unknown): never => {
  if (error instanceof ProviderError) {
    throw new DirectoryError(error.kind === "invalid" ? "invalid" : "unreachable", error.message, {
      cause: error,
    });
  }
  throw error;
};

export function createGoogleDirectory(options: GoogleDirectoryOptions): WorkspaceDirectory {
  const upstream = createUpstream({ who: WHO, fetch: options.fetch, timeoutMs: options.timeoutMs });
  const send = (url: string, init: RequestInit): Promise<Response> =>
    upstream.request(url, init).catch(unreachable);
  const form = (fields: Record<string, string>): RequestInit => ({
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": options.userAgent,
    },
    body: new URLSearchParams(fields).toString(),
  });

  return {
    authorizationUrl(request) {
      const query = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: request.redirectUri,
        response_type: "code",
        scope: SCOPE,
        state: request.state,
        code_challenge: request.codeChallenge,
        code_challenge_method: "S256",
        // A grant that lasts, handed over every time it is asked for, so that connecting again
        // always yields one; and the Workspace's accounts first at the picker.
        access_type: "offline",
        prompt: "consent select_account",
        hd: request.domain,
      });
      return `${AUTHORIZATION_URL}?${query}`;
    },

    async exchangeCode(exchange) {
      const response = await send(
        TOKEN_URL,
        form({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code: exchange.code,
          code_verifier: exchange.codeVerifier,
          grant_type: "authorization_code",
          redirect_uri: exchange.redirectUri,
        }),
      );
      if (response.status === 400 || response.status === 401) {
        const code = await refusalCode(response);
        throw new DirectoryError(
          code === "invalid_grant" ? "expired" : "refused",
          `${WHO} refused the token request (${code})`,
        );
      }
      const reply = await upstream.reply(response, tokenSchema).catch(unreachable);
      const granted = (reply.scope ?? "").split(/\s+/);
      // Who granted it, as Google says to the access it gave: an address, and its Workspace.
      const info = await send(USERINFO_URL, {
        method: "GET",
        headers: {
          accept: "application/json",
          authorization: `Bearer ${reply.access_token}`,
          "user-agent": options.userAgent,
        },
      });
      let who: z.infer<typeof userinfoSchema> = {};
      if (info.ok) {
        try {
          who = await upstream.reply(info, userinfoSchema);
        } catch {
          // Who granted it is said where Google says it; the grant stands without it.
        }
      } else {
        await info.body?.cancel();
      }
      const grant: DirectoryGrant = {
        refreshToken: reply.refresh_token,
        accessToken: reply.access_token,
        readsUsers: granted.includes(DIRECTORY_SCOPE),
        account: clean(who.email)?.toLowerCase(),
        accountDomain: clean(who.hd)?.toLowerCase(),
      };
      return grant;
    },

    async accessFor(refreshToken) {
      const response = await send(
        TOKEN_URL,
        form({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
      );
      if (response.status === 400 || response.status === 401) {
        const code = await refusalCode(response);
        // A grant taken back, by the account, by an administrator or by Google, is gone for good.
        throw new DirectoryError(
          code === "invalid_grant" ? "revoked" : "refused",
          `${WHO} refused the grant (${code})`,
        );
      }
      return (await upstream.reply(response, accessSchema).catch(unreachable)).access_token;
    },

    async listUsers(accessToken, domain) {
      const accounts: DirectoryAccount[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = new URLSearchParams({
          domain,
          maxResults: String(PAGE_SIZE),
          projection: "basic",
          fields: "nextPageToken,users(id,primaryEmail,suspended,archived)",
          ...(pageToken === undefined ? {} : { pageToken }),
        });
        const response = await send(`${USERS_URL}?${query}`, {
          method: "GET",
          headers: {
            accept: "application/json",
            authorization: `Bearer ${accessToken}`,
            "user-agent": options.userAgent,
          },
        });
        if (!response.ok) {
          throw await directoryRefusal(response);
        }
        const bytes = await readBody(response, MAX_PAGE_BYTES);
        if (bytes === undefined) {
          throw new DirectoryError("invalid", `${WHO} sent a page of users that goes on too long`);
        }
        let read: z.infer<typeof usersSchema>;
        try {
          read = decodeJson(bytes, usersSchema, WHO);
        } catch (error) {
          throw new DirectoryError(
            "invalid",
            `${WHO} sent a page of users in an unexpected shape`,
            {
              cause: error,
            },
          );
        }
        for (const user of read.users ?? []) {
          accounts.push({
            accountId: user.id,
            email: user.primaryEmail.trim().toLowerCase(),
            active: user.suspended !== true && user.archived !== true,
          });
        }
        pageToken = read.nextPageToken;
        if (pageToken === undefined || pageToken === "") {
          return accounts;
        }
      }
      // More than the pages read: what was read is not the whole of it, and is no reading.
      throw new DirectoryError("invalid", `${WHO} listed more users than the console reads`);
    },

    async revoke(token) {
      try {
        const response = await upstream.request(REVOKE_URL, form({ token }));
        await response.body?.cancel();
      } catch {
        // Taken back or not, the console keeps nothing of it from here on.
      }
    },
  };
}
