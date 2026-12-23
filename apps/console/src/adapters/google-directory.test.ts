import { describe, expect, it } from "vitest";
import { DirectoryError } from "../ports/workspace-directory.js";
import { createGoogleDirectory, DIRECTORY_SCOPE } from "./google-directory.js";
import type { FetchLike } from "./upstream.js";

// The Workspace's directory at Google (ADR-0242), against answers made here: nothing leaves the
// process. The grants in it are invented.

function directory(answer: FetchLike) {
  return createGoogleDirectory({
    clientId: "example-client-id.apps.test",
    clientSecret: "client-secret-for-tests",
    userAgent: "console-test",
    fetch: answer,
    timeoutMs: 1000,
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const exchange = {
  code: "code-1",
  redirectUri: "https://console.test/auth/google/callback",
  codeVerifier: "verifier",
};

/** What a call failed with, as the settings word it. */
const failure = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    if (error instanceof DirectoryError) {
      return { kind: error.kind, project: error.project };
    }
    throw error;
  }
  throw new Error("the call did not fail");
};

describe("the Workspace's directory at Google", () => {
  it("asks for a lasting grant to read the domain's users, asked again every time", () => {
    const url = new URL(
      directory(async () => json({})).authorizationUrl({
        state: "st",
        redirectUri: "https://console.test/auth/google/callback",
        codeChallenge: "ch",
        domain: "acme.test",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "example-client-id.apps.test",
      redirect_uri: "https://console.test/auth/google/callback",
      response_type: "code",
      scope: `openid email ${DIRECTORY_SCOPE}`,
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent select_account",
      hd: "acme.test",
    });
  });

  it("reads what was granted, and who granted it", async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const google = directory(async (url, init) => {
      sent.push({ url, init });
      return url.startsWith("https://oauth2.googleapis.com/token")
        ? json({
            access_token: "ya29.access",
            refresh_token: "1//lasting",
            scope: `openid ${DIRECTORY_SCOPE} https://www.googleapis.com/auth/userinfo.email`,
          })
        : json({ email: "Admin@Acme.test", hd: "acme.test" });
    });
    expect(await google.exchangeCode(exchange)).toEqual({
      refreshToken: "1//lasting",
      accessToken: "ya29.access",
      readsUsers: true,
      account: "admin@acme.test",
      accountDomain: "acme.test",
    });
    const form = new URLSearchParams(String(sent[0]?.init.body));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code_verifier")).toBe("verifier");
    expect(new Headers(sent[1]?.init.headers).get("authorization")).toBe("Bearer ya29.access");
  });

  it("says when the permission was unticked, or no lasting grant handed over", async () => {
    const google = directory(async (url) =>
      url.startsWith("https://oauth2.googleapis.com/token")
        ? json({ access_token: "ya29.access", scope: "openid email" })
        : json({}, 401),
    );
    expect(await google.exchangeCode(exchange)).toEqual({
      refreshToken: undefined,
      accessToken: "ya29.access",
      readsUsers: false,
      account: undefined,
      accountDomain: undefined,
    });
  });

  it("tells a code no longer redeemed and a grant taken back from a refusal", async () => {
    const refused = (error: string) => directory(async () => json({ error }, 400));
    expect(await failure(refused("invalid_grant").exchangeCode(exchange))).toMatchObject({
      kind: "expired",
    });
    expect(await failure(refused("invalid_client").exchangeCode(exchange))).toMatchObject({
      kind: "refused",
    });
    expect(await failure(refused("invalid_grant").accessFor("1//lasting"))).toMatchObject({
      kind: "revoked",
    });
    const away = directory(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await failure(away.accessFor("1//lasting"))).toMatchObject({ kind: "unreachable" });
  });

  it("reads the domain's users a page at a time, suspended and archived ones as out", async () => {
    const asked: URL[] = [];
    const google = directory(async (url) => {
      const at = new URL(url);
      asked.push(at);
      return at.searchParams.has("pageToken")
        ? json({ users: [{ id: "3", primaryEmail: "Carol@acme.test", archived: true }] })
        : json({
            nextPageToken: "next",
            users: [
              { id: "1", primaryEmail: "ann@acme.test", suspended: false },
              { id: "2", primaryEmail: "ben@acme.test", suspended: true },
            ],
          });
    });
    expect(await google.listUsers("ya29.access", "acme.test")).toEqual([
      { accountId: "1", email: "ann@acme.test", active: true },
      { accountId: "2", email: "ben@acme.test", active: false },
      { accountId: "3", email: "carol@acme.test", active: false },
    ]);
    expect(asked[0]?.origin + (asked[0]?.pathname ?? "")).toBe(
      "https://admin.googleapis.com/admin/directory/v1/users",
    );
    expect(Object.fromEntries(asked[0]?.searchParams ?? [])).toEqual({
      domain: "acme.test",
      maxResults: "500",
      projection: "basic",
      fields: "nextPageToken,users(id,primaryEmail,suspended,archived)",
    });
    expect(asked[1]?.searchParams.get("pageToken")).toBe("next");
  });

  it("takes a directory longer than it reads for no reading, not for a shorter one", async () => {
    // Whoever is past the last page read would count as gone, and be let out of the console.
    let pages = 0;
    const google = directory(async () => {
      pages += 1;
      return json({
        users: [{ id: String(pages), primaryEmail: `${pages}@acme.test` }],
        nextPageToken: "more",
      });
    });
    expect(await failure(google.listUsers("ya29.access", "acme.test"))).toMatchObject({
      kind: "invalid",
    });
    expect(pages).toBe(200);
  });

  it("says what a refusal of the Directory API means for whoever acts on it", async () => {
    const answering = (body: unknown, status: number) =>
      failure(directory(async () => json(body, status)).listUsers("ya29.access", "acme.test"));
    expect(
      await answering(
        {
          error: {
            code: 403,
            message:
              "Admin SDK API has not been used in project 123456789012 before or it is disabled.",
            errors: [{ reason: "accessNotConfigured" }],
            status: "PERMISSION_DENIED",
          },
        },
        403,
      ),
    ).toEqual({ kind: "api_off", project: "123456789012" });
    expect(
      await answering(
        { error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } },
        403,
      ),
    ).toMatchObject({ kind: "scope" });
    expect(
      await answering(
        { error: { code: 403, message: "Not Authorized to access this resource/api" } },
        403,
      ),
    ).toMatchObject({ kind: "not_admin" });
    expect(
      await answering({ error: { code: 404, message: "Domain not found." } }, 404),
    ).toMatchObject({ kind: "domain" });
    expect(await answering({}, 401)).toMatchObject({ kind: "refused" });
  });

  it("takes a grant back, and keeps nothing of a failure to", async () => {
    const sent: string[] = [];
    await directory(async (url, init) => {
      sent.push(`${url} ${String(init?.body)}`);
      return json({}, 200);
    }).revoke("1//lasting");
    expect(sent).toEqual(["https://oauth2.googleapis.com/revoke token=1%2F%2Flasting"]);
    await directory(async () => {
      throw new TypeError("fetch failed");
    }).revoke("1//lasting");
  });
});
