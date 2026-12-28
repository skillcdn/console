import { randomBytes, randomUUID } from "node:crypto";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { pendingCookie } from "../auth/login.js";
import { createSecrets, pkceChallenge, sealJson } from "../auth/secrets.js";
import { holdsWorkspaces, loadDeployment, type WorkspacesConfig } from "../config/config.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { createFixtureProvider, type FixtureProvider } from "../testing/fixture-provider.js";
import { createFrontDoor } from "./front-door.js";
import { openSignInTicket } from "./tickets.js";
import { workspaceConfigOf } from "./unit-config.js";

// The front door by itself, with no database anywhere (ADR-0362): what a stranger's request
// costs it, whom it sends nowhere, and when it has a ticket's row written.

const FRONT_DOOR = "https://console.example.com";
const drawn = (): string => randomBytes(36).toString("base64url");

function deployment(publicUrl: string, more: Readonly<Record<string, string>> = {}) {
  const loaded = loadDeployment({
    CONTROL_DATABASE_URL: `postgres://control:${drawn()}@db.example.com/control`,
    PUBLIC_URL: publicUrl,
    AUTH_SECRET: drawn(),
    GITHUB_CLIENT_ID: "fixture-client",
    GITHUB_CLIENT_SECRET: drawn(),
    ...more,
  });
  if (!holdsWorkspaces(loaded)) {
    throw new Error("the test's configuration names no control database");
  }
  return loaded;
}

/** What a workspace's row keeps sealed under the deployment's secret, drawn for the test. */
const sealedFor = (config: WorkspacesConfig) => {
  const secrets = createSecrets(config.auth.secret);
  return {
    secretSealed: secrets.seal("workspace-secret", drawn()),
    databasePasswordSealed: secrets.seal("workspace-database", drawn()),
  };
};

const rowOf = (over: Partial<WorkspaceRow>): WorkspaceRow => ({
  id: randomUUID(),
  slug: "one",
  name: "One",
  host: "one.console.example.com",
  databaseName: "cw_0000000000000000",
  databasePasswordSealed: null,
  databaseUrlSealed: null,
  secretSealed: "v1.sealed",
  secretPreviousSealed: null,
  blobPrefix: "w/one/",
  state: "active",
  schemaVersion: null,
  migratedAt: null,
  createdAt: new Date(),
  lastActiveAt: null,
  ...over,
});

const challenge = pkceChallenge("what a browser would keep");

interface DoorOptions {
  readonly publicUrl?: string;
  /** More of the environment, over what every test's deployment names. */
  readonly environment?: Readonly<Record<string, string>>;
  /** The providers it signs people in through; one of the git host's where left out. */
  readonly providers?: readonly FixtureProvider[];
  /** The time it goes by, which a test moves. */
  readonly now?: () => Date;
  /** What a workspace does when handed a ticket's row; left out, it takes it. */
  readonly take?: () => Promise<void>;
}

/**
 * A front door over workspaces kept in a map, which counts every look it is asked for and
 * every row of a ticket it has written.
 */
function door(rows: readonly WorkspaceRow[], options: DoorOptions = {}) {
  const publicUrl = options.publicUrl ?? FRONT_DOOR;
  const config = deployment(publicUrl, options.environment);
  const providers = options.providers ?? [createFixtureProvider("gh")];
  const [provider] = providers;
  if (provider === undefined) {
    throw new Error("a front door of the test has a provider");
  }
  const registry = new Map(rows.map((row) => [row.id, row]));
  const looked = { times: 0 };
  const issued: { workspace: string; id: string; expiresAt: Date }[] = [];
  const lines: Record<string, unknown>[] = [];
  const { now } = options;
  const front = createFrontDoor({
    config,
    // All the front door is given of the workspaces: a look in memory, and no database.
    registry: {
      byId: (id) => {
        looked.times += 1;
        return registry.get(id);
      },
    },
    // And the one thing it asks of a workspace: to write the row of a ticket it issues.
    issue: async (workspace, ticket) => {
      issued.push({ workspace, ...ticket });
      await options.take?.();
    },
    providers,
    clock: now === undefined ? undefined : { now },
    logger: pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  });
  const get = (path: string, cookie?: string): Promise<Response> =>
    Promise.resolve(
      front.fetch(
        new Request(`${publicUrl}${path}`, { headers: cookie === undefined ? {} : { cookie } }),
      ),
    );
  return { config, provider, looked, issued, lines, get, front };
}

/** A sign-in begun at a front door: the state it asked the provider with, and the cookie it set. */
async function begun(get: ReturnType<typeof door>["get"], workspace: string, key = "gh") {
  const answered = await get(`/auth/${key}/login?${new URLSearchParams({ workspace, challenge })}`);
  const asked = new URL(answered.headers.get("location") ?? "");
  return {
    state: asked.searchParams.get("state") ?? "",
    cookie: (answered.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "",
  };
}

const ticketOf = (handed: Response): string | null =>
  new URL(handed.headers.get("location") ?? "").searchParams.get("ticket");

const login = (workspace: string): string =>
  `/auth/gh/login?${new URLSearchParams({ workspace, challenge })}`;

describe("the front door, of a stranger's request", () => {
  it("asks no database anything, and its memory once at most", async () => {
    const one = rowOf({});
    const { looked, issued, provider, get, config } = door([one]);
    // A workspace nobody has, named as one would be: one look in memory, and nothing.
    for (let n = 0; n < 50; n += 1) {
      expect((await get(login(randomUUID()))).status).toBe(404);
    }
    expect(looked.times).toBe(50);
    // What is not shaped as a workspace's id is refused before memory is asked.
    for (const made of [
      "one",
      "",
      "'; drop table workspaces; --",
      "x".repeat(4000),
      `${one.id}0`,
    ]) {
      expect((await get(login(made))).status).toBe(404);
    }
    expect((await get("/auth/gh/login")).status).toBe(404);
    expect(looked.times).toBe(50);

    // An answer nobody asked for: no cookie, one that is no seal, one another secret sealed,
    // and one of this deployment's own for another purpose. None is looked up, none asks the
    // provider, and none is sent anywhere.
    const name = pendingCookie(true).name;
    const words = {
      provider: "gh",
      state: "a state",
      verifier: "a verifier",
      workspace: one.id,
      challenge,
    };
    const until = new Date(Date.now() + 60_000);
    const own = createSecrets(config.auth.secret);
    for (const cookie of [
      undefined,
      `${name}=v1.AAAA`,
      `${name}=${"x".repeat(6000)}`,
      `${name}=${sealJson(createSecrets(drawn()), "front-door-login", words, until)}`,
      `${name}=${sealJson(own, "login", words, until)}`,
      `${name}=${sealJson(own, "workspace-login", words, until)}`,
      `${name}=${sealJson(own, "front-door-login", { ...words, workspace: "one" }, until)}`,
      `${name}=${sealJson(own, "front-door-login", words, new Date(Date.now() - 1))}`,
    ]) {
      const answer = await get("/auth/gh/callback?code=made-up&state=a%20state", cookie);
      expect(answer.status).toBe(400);
      expect(answer.headers.get("location")).toBeNull();
    }
    expect(looked.times).toBe(50);
    expect(provider.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
    // And no workspace was asked to write anything.
    expect(issued).toEqual([]);
  });

  it("takes an answer with its own cookie as far as the provider's word, and no further on a made-up code", async () => {
    const one = rowOf({});
    const { looked, issued, provider, get, config, lines } = door([one]);
    const name = pendingCookie(true).name;
    const sealed = sealJson(
      createSecrets(config.auth.secret),
      "front-door-login",
      { provider: "gh", state: "a state", verifier: "a verifier", workspace: one.id, challenge },
      new Date(Date.now() + 60_000),
    );
    // Another state than the cookie's: back to the workspace with no ticket, the provider not asked.
    const crossed = await get("/auth/gh/callback?code=made-up&state=another", `${name}=${sealed}`);
    expect(crossed.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(provider.calls.exchangeCode).toBe(0);
    // The cookie's own state and a code the provider never gave: asked once, refused, no ticket.
    const refused = await get(
      "/auth/gh/callback?code=made-up&state=a%20state",
      `${name}=${sealed}`,
    );
    expect(refused.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(provider.calls).toEqual({ exchangeCode: 1, getAccount: 0 });
    expect(looked.times).toBe(2);
    // A ticket's row is written for no answer the provider did not stand behind.
    expect(issued).toEqual([]);
    expect(JSON.stringify(lines)).not.toMatch(/made-up|a verifier|a state/);
  });

  it("sends nobody to a workspace that names the front door's own host", async () => {
    const own = rowOf({ host: "console.example.com" });
    const other = rowOf({ slug: "two", host: "two.console.example.com" });
    const { get } = door([own, other]);
    const refused = await get(login(own.id));
    expect(refused.status).toBe(404);
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect((await get(login(other.id))).status).toBe(302);
  });
});

describe("the front door, of where a workspace answers", () => {
  it("sends a browser back to the workspace's host at the deployment's own scheme and port", async () => {
    const one = rowOf({});
    const at = "https://console.example.com:8443";
    const { get, config, provider } = door([one], { publicUrl: at });
    // What the workspace's own unit takes for its origin, by the same reading.
    expect(workspaceConfigOf(config, { ...one, ...sealedFor(config) })?.auth).toMatchObject({
      publicUrl: "https://one.console.example.com:8443",
    });
    const begun = await get(login(one.id));
    const asked = new URL(begun.headers.get("location") ?? "");
    expect(asked.searchParams.get("redirect_uri")).toBe(`${at}/auth/gh/callback`);
    const state = asked.searchParams.get("state") ?? "";
    const cookie = (begun.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";
    const handed = await get(
      `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
      cookie,
    );
    const to = new URL(handed.headers.get("location") ?? "");
    expect(to.origin).toBe("https://one.console.example.com:8443");
    expect(to.pathname).toBe("/auth/ticket");
    expect(to.searchParams.get("ticket")).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
  });
});

describe("the front door, of the tickets it issues", () => {
  it("has a ticket's row written at its workspace once the provider said who signed in, and hands out that ticket", async () => {
    const one = rowOf({});
    const { issued, provider, get, config } = door([one]);
    const { state, cookie } = await begun(get, one.id);
    // Nothing is written for a sign-in that only began.
    expect(issued).toEqual([]);
    const handed = await get(
      `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
      cookie,
    );
    expect(provider.calls).toEqual({ exchangeCode: 1, getAccount: 1 });
    expect(issued).toHaveLength(1);
    // The row is the handed ticket's own: what names it, its end, and the workspace it is for.
    const opened = openSignInTicket(
      createSecrets(config.auth.secret),
      one.id,
      ticketOf(handed) ?? "",
      new Date(),
    );
    expect(opened).toBeDefined();
    expect(issued[0]).toEqual({ workspace: one.id, id: opened?.id, expiresAt: opened?.expiresAt });
  });

  it("hands out no ticket where its workspace did not take the row", async () => {
    const one = rowOf({});
    const { issued, provider, get, lines } = door([one], {
      take: async () => {
        throw new Error("the workspace's database is away");
      },
    });
    const { state, cookie } = await begun(get, one.id);
    const handed = await get(
      `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
      cookie,
    );
    expect(issued).toHaveLength(1);
    expect(handed.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(lines.map((line) => line.msg)).toContain(
      "a sign-in did not complete: its workspace could not be handed the ticket",
    );
  });
});
