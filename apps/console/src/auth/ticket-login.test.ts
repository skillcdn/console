import { randomBytes, randomUUID } from "node:crypto";
import { browserSaidOf } from "@skillcdn/core";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import type { Database } from "../db/client.js";
import { Membership } from "./membership.js";
import { createSecrets, openJson, pkceChallenge } from "./secrets.js";
import { Sessions } from "./sessions.js";
import { type SignInTicket, TicketLogin } from "./ticket-login.js";

// A workspace's side of signing in at the front door (ADR-0362), over a database that answers
// nothing: whatever is asked of it throws, so what passes here asked it nothing.

const ORIGIN = "https://one.console.example.com";
const FRONT_DOOR = "https://console.example.com";
const WORKSPACE = "0196f3a2-7c1e-7d4b-9a53-2f6c1b8e4d10";
const client = { said: browserSaidOf(new Headers()), address: undefined };

/** A pool nothing was opened for: the queries know none of it, and throw. */
const noDatabase: Database = {
  maxConnections: 1,
  ping: async () => false,
  close: async () => {},
};

function workspace(openTicket: (sealed: string) => SignInTicket | undefined) {
  const secrets = createSecrets(randomBytes(36).toString("base64url"));
  const clock = { now: () => new Date() };
  const logger = pino({ level: "silent" });
  const opened: string[] = [];
  const login = new TicketLogin({
    database: noDatabase,
    workspaceId: async () => {
      throw new Error("the workspace was asked for");
    },
    frontDoor: {
      origin: FRONT_DOOR,
      workspace: WORKSPACE,
      providers: [{ key: "gh", label: "GitHub" }],
      openTicket: (sealed) => {
        opened.push(sealed);
        return openTicket(sealed);
      },
    },
    membership: new Membership({}),
    sessions: new Sessions({
      database: noDatabase,
      clock,
      logger,
      ttlMs: 86_400_000,
      historyMs: 0,
      secure: true,
    }),
    secrets,
    clock,
    logger,
    origin: ORIGIN,
    secure: true,
  });
  return { login, secrets, opened };
}

/** The Cookie header a browser sends back after `begin`. */
const cookieOf = (set: string | undefined): string => (set ?? "").split(";")[0] ?? "";

describe("a workspace's sign-in at the front door", () => {
  it("sends the browser to the front door with the hash of what it keeps, and nothing else of it", () => {
    const { login, secrets } = workspace(() => undefined);
    const step = login.begin("gh", "/p/web?x=1");
    const to = new URL(step.redirect);
    expect(`${to.origin}${to.pathname}`).toBe(`${FRONT_DOOR}/auth/gh/login`);
    expect([...to.searchParams.keys()]).toEqual(["workspace", "challenge"]);
    expect(to.searchParams.get("workspace")).toBe(WORKSPACE);
    expect(step.cookies).toHaveLength(1);
    expect(step.cookies[0]).toMatch(
      /^__Host-console_login=v1\.[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/,
    );
    const kept = openJson(
      secrets,
      "workspace-login",
      cookieOf(step.cookies[0]).split("=")[1] ?? "",
      new Date(),
    );
    expect(kept).toEqual({
      provider: "gh",
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      returnTo: "/p/web?x=1",
    });
    const nonce = typeof kept === "object" && kept !== null && "nonce" in kept ? kept.nonce : "";
    expect(to.searchParams.get("challenge")).toBe(pkceChallenge(String(nonce)));
    expect(step.redirect).not.toContain(String(nonce));
    // A page to come back to that is not this workspace's is the front page.
    const elsewhere = login.begin("gh", "https://elsewhere.example/");
    expect(
      openJson(
        secrets,
        "workspace-login",
        cookieOf(elsewhere.cookies[0]).split("=")[1] ?? "",
        new Date(),
      ),
    ).toMatchObject({ returnTo: "/" });
    expect(login.offers("gh")).toBe(true);
    expect(login.offers("google")).toBe(false);
  });

  it("asks its database nothing of what is no ticket, however many are sent", async () => {
    const { login, opened } = workspace(() => undefined);
    const begun = cookieOf(login.begin("gh", "/p/web").cookies[0]);
    for (let n = 0; n < 100; n += 1) {
      const made = `v1.${randomBytes(48).toString("base64url")}`;
      // A stranger's browser, and one that began a sign-in here: each is told what it knows.
      expect((await login.redeem({ ticket: made }, undefined, client)).redirect).toBe(
        "/?sign_in=expired",
      );
      expect((await login.redeem({ ticket: made }, begun, client)).redirect).toBe(
        "/p/web?sign_in=failed",
      );
    }
    // Each was read once, by its seal, and that is all it cost.
    expect(opened).toHaveLength(200);
    // One too long to be a ticket is not read at all.
    const before = opened.length;
    expect((await login.redeem({ ticket: "x".repeat(8193) }, begun, client)).redirect).toBe(
      "/p/web?sign_in=failed",
    );
    expect(opened).toHaveLength(before);
    // Nor is the database asked where the front door sends word that there is no ticket.
    expect((await login.redeem({ error: "denied" }, begun, client)).redirect).toBe(
      "/p/web?sign_in=denied",
    );
    expect((await login.redeem({}, begun, client)).redirect).toBe("/p/web?sign_in=failed");
    expect((await login.redeem({}, "__Host-console_login=v1.AAAA", client)).redirect).toBe(
      "/?sign_in=expired",
    );
  });

  it("asks its database first of a ticket that opens: the spending comes before every other reading", async () => {
    const ticket: SignInTicket = {
      id: randomUUID(),
      provider: "gh",
      account: {
        accountId: "1001",
        login: "Alice",
        name: undefined,
        avatarUrl: undefined,
        email: undefined,
      },
      challenge: pkceChallenge("another browser's"),
      expiresAt: new Date(Date.now() + 60_000),
    };
    const { login } = workspace(() => ticket);
    // No cookie at all, and still the database is what answers: here, by throwing.
    await expect(login.redeem({ ticket: "v1.sealed" }, undefined, client)).rejects.toThrow();
  });
});
