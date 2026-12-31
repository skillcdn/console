import { randomBytes, randomUUID } from "node:crypto";
import { frontLoginPath } from "@skillcdn/console/front-door/api";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { createSecrets, newToken, pkceChallenge, sealJson } from "../auth/secrets.js";
import { holdsWorkspaces, loadDeployment, type WorkspacesConfig } from "../config/config.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { createFixtureProvider, type FixtureProvider } from "../testing/fixture-provider.js";
import { ATTEMPTS_AT_MOST, attemptCookies } from "./attempts.js";
import { createFrontDoor, type FrontDoorOptions } from "./front-door.js";
import { openSignInTicket } from "./tickets.js";
import { workspaceConfigOf } from "./unit-config.js";
import { Visitors } from "./visitors.js";

// The front door by itself, with no database anywhere (ADR-0362): what a stranger's request
// costs it, whom it sends nowhere, how long it holds a workspace and when it has a ticket's row
// written there, and whose answer and whose seal it takes.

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
  adoptedFrom: null,
  blobPrefix: "w/one/",
  state: "active",
  closedAt: null,
  stillSince: null,
  schemaVersion: null,
  migratedAt: null,
  createdAt: new Date(),
  lastActiveAt: null,
  limitSet: null,
  limits: null,
  limitsUntil: null,
  makingStep: null,
  makingAt: null,
  makingStoppedAt: null,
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
  /** What a workspace does when a sign-in asks to be let in; left out, it lets it in. */
  readonly admit?: () => Promise<void>;
  /** What a workspace does when handed a ticket's row; left out, it takes it. */
  readonly take?: () => Promise<void>;
  /** The front door's own pages, where the image has them; left out, it has none. */
  readonly web?: FrontDoorOptions["web"];
  /** Whether it lists somebody's workspaces for them; left out, it does not. */
  readonly visited?: boolean;
}

/**
 * A front door over workspaces kept in a map, which counts every look it is asked for, who is
 * let into a workspace and who is in one still, and every row of a ticket it has written.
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
  const inside = { now: 0, ever: 0 };
  const issued: { workspace: string; id: string; expiresAt: Date }[] = [];
  const lines: Record<string, unknown>[] = [];
  const { now } = options;
  const visitors = new Visitors({
    secrets: createSecrets(config.auth.secret),
    clock: { now: now ?? (() => new Date()) },
    secure: true,
  });
  const front = createFrontDoor({
    config,
    visitors: options.visited === true ? { visitors, mount: () => undefined } : undefined,
    // All the front door is given of the workspaces: a look in memory, and no database.
    registry: {
      byId: (id) => {
        looked.times += 1;
        return registry.get(id);
      },
    },
    // And the one thing it asks of a workspace it is let into: to write a ticket's row.
    enter: async (workspace) => {
      await options.admit?.();
      inside.now += 1;
      inside.ever += 1;
      return {
        unit: {
          issueSignInTicket: async (ticket) => {
            issued.push({ workspace, ...ticket });
            await options.take?.();
          },
        },
        leave: () => {
          inside.now -= 1;
        },
      };
    },
    providers,
    web: options.web,
    clock: now === undefined ? undefined : { now },
    logger: pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  });
  const get = (path: string, cookie?: string, peer?: string): Promise<Response> =>
    Promise.resolve(
      front.fetch(
        new Request(`${publicUrl}${path}`, { headers: cookie === undefined ? {} : { cookie } }),
        peer === undefined ? undefined : { incoming: { socket: { remoteAddress: peer } } },
      ),
    );
  return { config, provider, looked, inside, issued, lines, get, front, visitors };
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

describe("the front door, where the deployment's default set names protect (ADR-0366)", () => {
  const figures = { pointsPerMinute: 1, burst: 3, atOnce: 9, busyMsPerMinute: 60_000 };
  const whole = { pointsPerMinute: 2, burst: 6, atOnce: 18, busyMsPerMinute: 120_000 };
  const setsOf = (sets: object) => ({ WORKSPACE_LIMIT_SETS: JSON.stringify(sets) });
  const statuses = async (get: ReturnType<typeof door>["get"], path: string, peer: string) => {
    const found: number[] = [];
    for (let n = 0; n < 5; n += 1) {
      found.push((await get(path, undefined, peer)).status);
    }
    return found;
  };

  it("counts whoever comes by the address they ask from, at the start of a sign-in and at its return", async () => {
    const one = rowOf({});
    const { get, looked, lines } = door([one], {
      environment: setsOf({ default: { protect: { ...whole, member: figures } } }),
    });
    expect(await statuses(get, login(one.id), "203.0.113.1")).toEqual([302, 302, 302, 429, 429]);
    // Refused before anything is done for it: no look in memory.
    expect(looked.times).toBe(3);
    const refused = await get("/auth/gh/callback?code=made-up", undefined, "203.0.113.1");
    expect(refused.status).toBe(429);
    // A minute, less what the asking itself took.
    const wait = Number(refused.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(30);
    expect(wait).toBeLessThanOrEqual(60);
    expect(await refused.json()).toMatchObject({ error: { code: "request.limited" } });
    // Another address has its own, and an address is not made another by a header it sends.
    expect((await get(login(one.id), undefined, "203.0.113.2")).status).toBe(302);
    // The refusals are one line, which names nobody.
    const said = lines.filter((line) => String(line.msg).includes("request.limited"));
    expect(said).toHaveLength(1);
    expect(JSON.stringify(said)).not.toContain("203.0.113.1");
  });

  it("counts nobody where that set names none, whatever another set says", async () => {
    const one = rowOf({});
    for (const sets of [{}, { default: { people: 5 }, small: { protect: whole } }]) {
      const { get } = door([one], { environment: setsOf(sets) });
      expect(await statuses(get, login(one.id), "203.0.113.1")).toEqual(Array(5).fill(302));
    }
  });
});

describe("the front door, of a stranger's request", () => {
  it("asks no database anything, and its memory once at most", async () => {
    const one = rowOf({});
    const { looked, inside, issued, provider, get, config } = door([one]);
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
    const name = attemptCookies(true).nameOf("a state");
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
    // And no workspace was entered, or asked to write anything.
    expect(inside.ever).toBe(0);
    expect(issued).toEqual([]);
  });

  it("takes an answer with its own cookie as far as the provider's word, and no further on a made-up code", async () => {
    const one = rowOf({});
    const { looked, inside, issued, provider, get, config, lines } = door([one]);
    const { nameOf } = attemptCookies(true);
    const name = nameOf("a state");
    const sealed = sealJson(
      createSecrets(config.auth.secret),
      "front-door-login",
      { provider: "gh", state: "a state", verifier: "a verifier", workspace: one.id, challenge },
      new Date(Date.now() + 60_000),
    );
    // A state no cookie of this browser is kept by: a question it never asked, and over.
    const unknown = await get("/auth/gh/callback?code=made-up&state=another", `${name}=${sealed}`);
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: { code: "sign_in.expired" } });
    expect(looked.times).toBe(0);
    // One put under another state's name: back to the workspace with no ticket, the provider not asked.
    const crossed = await get(
      "/auth/gh/callback?code=made-up&state=another",
      `${nameOf("another")}=${sealed}`,
    );
    expect(crossed.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(provider.calls.exchangeCode).toBe(0);
    expect(inside.ever).toBe(0);
    // The cookie's own state and a code the provider never gave: asked once, refused, no ticket.
    const refused = await get(
      "/auth/gh/callback?code=made-up&state=a%20state",
      `${name}=${sealed}`,
    );
    expect(refused.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(provider.calls).toEqual({ exchangeCode: 1, getAccount: 0 });
    expect(looked.times).toBe(2);
    // The workspace was entered for it, as a request to its own host enters it, and left again.
    expect(inside).toEqual({ now: 0, ever: 1 });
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

describe("the front door, of the workspace it holds for a sign-in", () => {
  it("enters it before the provider is asked anything, and has left it once the browser is answered, however that ends", async () => {
    const fixture = createFixtureProvider("gh");
    for (const [ends, how, status] of [
      ["with a ticket", {}, 302],
      ["with a code the provider refuses", { code: "made-up" }, 302],
      ["with a fault that is nobody's answer", { fault: true }, 500],
      ["with a row the workspace did not take", { away: true }, 302],
    ] as const) {
      const one = rowOf({});
      const during: number[] = [];
      const watched: FixtureProvider = {
        ...fixture,
        exchangeCode: (request) => {
          during.push(inside.now);
          return fixture.exchangeCode(request);
        },
        getAccount: async (accessToken) => {
          during.push(inside.now);
          if ("fault" in how) {
            throw new Error("a fault of the test's own");
          }
          return fixture.getAccount(accessToken);
        },
      };
      const { inside, issued, get } = door([one], {
        providers: [watched],
        take: async () => {
          during.push(inside.now);
          if ("away" in how) {
            throw new Error("the workspace's database is away");
          }
        },
      });
      const { state, cookie } = await begun(get, one.id);
      expect(inside, ends).toEqual({ now: 0, ever: 0 });
      const code = "code" in how ? how.code : fixture.codeFor("alice", state);
      const answered = await get(`/auth/gh/callback?code=${code}&state=${state}`, cookie);
      expect(answered.status, ends).toBe(status);
      // One was inside whenever anything was asked, and nobody is once it is over.
      expect(new Set(during), ends).toEqual(new Set([1]));
      expect(during, ends).toHaveLength("code" in how ? 1 : "fault" in how ? 2 : 3);
      expect(issued, ends).toHaveLength("code" in how || "fault" in how ? 0 : 1);
      expect(inside, ends).toEqual({ now: 0, ever: 1 });
    }
  });

  it("asks the provider nothing where the workspace lets nobody in, and hands out no ticket", async () => {
    const one = rowOf({});
    const { inside, issued, provider, get, lines } = door([one], {
      admit: async () => {
        throw new Error("the process is shutting down");
      },
    });
    const { state, cookie } = await begun(get, one.id);
    const handed = await get(
      `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
      cookie,
    );
    expect(handed.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(provider.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
    expect(inside.ever).toBe(0);
    expect(issued).toEqual([]);
    expect(lines.map((line) => line.msg)).toContain(
      "a sign-in did not complete: its workspace could not be entered",
    );
  });
});

describe("the front door, of whose answer it takes", () => {
  it("takes one provider's answer at no other's address, and asks neither", async () => {
    const one = rowOf({});
    const gh = createFixtureProvider("gh");
    const google = createFixtureProvider("google");
    const { issued, get } = door([one], { providers: [gh, google] });
    // Begun at the git host; the answer arrives where Google's would.
    const { state, cookie } = await begun(get, one.id);
    const crossed = await get(`/auth/google/callback?code=made-up&state=${state}`, cookie);
    expect(crossed.headers.get("location")).toBe(`https://${one.host}/auth/ticket?error=failed`);
    expect(gh.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
    expect(google.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
    expect(issued).toEqual([]);
    // Each at its own address is taken: Google's sign-in, begun and answered there.
    const other = await begun(get, one.id, "google");
    const handed = await get(
      `/auth/google/callback?code=${google.codeFor("dave", other.state)}&state=${other.state}`,
      other.cookie,
    );
    expect(ticketOf(handed)).toMatch(/^v1\./);
    expect(google.calls).toEqual({ exchangeCode: 1, getAccount: 1 });
    expect(gh.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
  });

  it("takes no answer once the ten minutes it sealed are over, whatever a browser kept of its cookie", async () => {
    const one = rowOf({});
    let at = Date.now();
    const { issued, provider, get } = door([one], { now: () => new Date(at) });
    const first = await begun(get, one.id);
    const answer = (sign: { state: string; cookie: string }) =>
      get(
        `/auth/gh/callback?code=${provider.codeFor("alice", sign.state)}&state=${sign.state}`,
        sign.cookie,
      );
    // A browser that ignored the cookie's own age and sends it back at the very end.
    at += 10 * 60_000;
    const late = await answer(first);
    expect(late.status).toBe(400);
    expect(await late.json()).toMatchObject({ error: { code: "sign_in.expired" } });
    expect(provider.calls).toEqual({ exchangeCode: 0, getAccount: 0 });
    expect(issued).toEqual([]);
    // A moment before its end, it is taken.
    const second = await begun(get, one.id);
    at += 10 * 60_000 - 1;
    expect(ticketOf(await answer(second))).toMatch(/^v1\./);
  });
});

describe("the front door, of several sign-ins in one browser (ADR-0368)", () => {
  /** A browser at the front door: every cookie it was given and not told to forget, in their order. */
  const browser = () => {
    const jar = new Map<string, string>();
    return {
      jar,
      header: (): string => [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
      take: (answered: Response): void => {
        for (const cookie of answered.headers.getSetCookie()) {
          const [name, value] = [
            cookie.slice(0, cookie.indexOf("=")),
            (cookie.split(";")[0] ?? "").slice(cookie.indexOf("=") + 1),
          ];
          jar.delete(name);
          if (!/max-age=0/i.test(cookie)) {
            jar.set(name, value);
          }
        }
      },
    };
  };

  it("brings two tabs that sign in to two workspaces at once each to its own", async () => {
    const one = rowOf({});
    const two = rowOf({ slug: "two", host: "two.console.example.com" });
    const { get, provider } = door([one, two]);
    const tabs = browser();
    const begin = async (workspace: string): Promise<string> => {
      const answered = await get(login(workspace), tabs.header());
      tabs.take(answered);
      return new URL(answered.headers.get("location") ?? "").searchParams.get("state") ?? "";
    };
    const first = await begin(one.id);
    const second = await begin(two.id);
    expect(tabs.jar.size).toBe(2);
    const arrive = async (state: string): Promise<URL> => {
      const answered = await get(
        `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
        tabs.header(),
      );
      tabs.take(answered);
      return new URL(answered.headers.get("location") ?? "");
    };
    // The one begun last arrives first, and takes nothing of the other's along.
    const there = await arrive(second);
    expect(there.host).toBe(two.host);
    expect(there.searchParams.get("ticket")).toMatch(/^v1\./);
    expect(tabs.jar.size).toBe(1);
    const here = await arrive(first);
    expect(here.host).toBe(one.host);
    expect(here.searchParams.get("ticket")).toMatch(/^v1\./);
    expect(tabs.jar.size).toBe(0);
  });

  it("keeps a few at most, and one more in place of the oldest", async () => {
    const one = rowOf({});
    const { get } = door([one]);
    const tabs = browser();
    const names: string[] = [];
    for (let n = 0; n < ATTEMPTS_AT_MOST + 3; n += 1) {
      tabs.take(await get(login(one.id), tabs.header()));
      names.push([...tabs.jar.keys()].at(-1) ?? "");
      expect(tabs.jar.size).toBe(Math.min(n + 1, ATTEMPTS_AT_MOST));
    }
    expect([...tabs.jar.keys()]).toEqual(names.slice(-ATTEMPTS_AT_MOST));
  });
});

/** A build with one page, which answers what a console's does: every path but the API's. */
const web: FrontDoorOptions["web"] = {
  files: 1,
  respond: (request) =>
    Promise.resolve(
      new URL(request.url).pathname.startsWith("/auth/")
        ? undefined
        : new Response("<!doctype html>", { headers: { "content-type": "text/html" } }),
    ),
};

describe("the front door, where it has pages (ADR-0368)", () => {
  /** Where a browser ends that was sent on from here, and that a page answers it there. */
  const endOf = async (get: ReturnType<typeof door>["get"], answered: Response) => {
    expect(answered.status).toBe(302);
    const to = answered.headers.get("location") ?? "";
    expect(to).toMatch(/^\//);
    expect((await get(to)).headers.get("content-type")).toBe("text/html");
    return to;
  };

  it("leaves nobody on an answer for programs, wherever a sign-in led nowhere", async () => {
    const one = rowOf({});
    const { get, provider } = door([one], { web });
    // A workspace nobody serves, a provider the deployment has not, and a path that is none.
    for (const path of [
      login(randomUUID()),
      "/auth/gh/login",
      login(one.id).replace("/gh/", "/google/"),
      "/auth/google/callback?code=made-up&state=made-up",
      "/auth/ticket?ticket=made-up",
    ]) {
      expect(await endOf(get, await get(path)), path).toBe("/?sign_in=failed");
    }
    // An answer to nothing this browser asked, as one that comes a second time is.
    const { state } = await begun(get, one.id);
    const code = provider.codeFor("alice", state);
    expect(await endOf(get, await get(`/auth/gh/callback?code=${code}&state=${state}`))).toBe(
      "/?sign_in=expired",
    );
  });

  it("says a sign-in that failed on the way on a page, and the failure in the log alone", async () => {
    const one = rowOf({});
    const provider = createFixtureProvider("gh");
    const broken: FixtureProvider = {
      ...provider,
      exchangeCode: () => Promise.reject(new Error("a socket closed")),
    };
    const { get, lines } = door([one], { web, providers: [broken] });
    const { state, cookie } = await begun(get, one.id);
    const answered = await get(`/auth/gh/callback?code=made-up&state=${state}`, cookie);
    expect(await endOf(get, answered)).toBe("/?sign_in=failed");
    expect(lines.filter((line) => line.msg === "unhandled request error")).toHaveLength(1);
  });

  it("answers a program as before: a path of its own API that is none", async () => {
    const { front } = door([], { web });
    const answered = await front.fetch(
      new Request(`${FRONT_DOOR}/auth/gh/login`, { method: "POST" }),
    );
    expect(answered.status).toBe(404);
    expect(await answered.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("the front door, for somebody signed in to nothing (ADR-0368)", () => {
  const code = newToken("cns_w_");
  /** A sign-in begun at an address, as a browser on the front door's own page follows it. */
  const beginAt = async (front: ReturnType<typeof door>["front"], path: string, site?: string) => {
    const answered = await front.fetch(
      new Request(`${FRONT_DOOR}${path}`, {
        headers: { "sec-fetch-site": site ?? "same-origin" },
      }),
    );
    const to = answered.headers.get("location") ?? "";
    return {
      to,
      state: to.startsWith("/") ? "" : (new URL(to).searchParams.get("state") ?? ""),
      cookie: (answered.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "",
    };
  };

  it("asks the provider who they are, and brings them back to the page they came from", async () => {
    const { front, get, provider, visitors, issued } = door([], { visited: true, web });
    for (const [begin, page] of [
      [frontLoginPath("gh", "workspaces"), "/workspaces"],
      [frontLoginPath("gh", "invitation", code), `/new?code=${code}`],
    ] as const) {
      const { state, cookie } = await beginAt(front, begin);
      const back = `/auth/gh/callback?code=${provider.codeFor("bob", state)}&state=${state}`;
      const answered = await get(back, cookie);
      expect(answered.headers.get("location")).toBe(page);
      const kept = answered.headers
        .getSetCookie()
        .find((one) => one.startsWith("__Host-console_visitor="));
      expect(visitors.resolve(kept?.split(";")[0])).toEqual({
        provider: "gh",
        accountId: "1002",
        login: "bob",
      });
      // Somebody who said no, or whose sign-in led nowhere, is back at the same page, as nobody.
      for (const [query, said] of [
        ["error=access_denied", "denied"],
        ["error=server_error", "failed"],
        ["code=made-up", "failed"],
      ] as const) {
        const again = await beginAt(front, begin);
        const refused = await get(`/auth/gh/callback?${query}&state=${again.state}`, again.cookie);
        const to = new URL(refused.headers.get("location") ?? "", FRONT_DOOR);
        expect(to.searchParams.get("sign_in"), `${begin} ${query}`).toBe(said);
        expect(to.pathname).toBe(new URL(page, FRONT_DOOR).pathname);
        expect(to.searchParams.get("code")).toBe(page.includes("code=") ? code : null);
        expect(refused.headers.getSetCookie().join()).not.toContain("console_visitor=v1");
      }
    }
    expect(issued).toEqual([]);
  });

  it("begins none for another site's page, and carries along no code that has not a code's shape", async () => {
    const { front } = door([], { visited: true });
    const lured = await beginAt(front, frontLoginPath("gh", "invitation", code), "cross-site");
    expect(lured).toEqual({ to: `/new?code=${code}`, state: "", cookie: "" });
    const odd = "//evil.example/?x=1\r\nset-cookie: a=b";
    const led = await beginAt(front, frontLoginPath("gh", "invitation", odd), "cross-site");
    expect(led.to).toBe("/new");
  });

  it("has nothing of it where the deployment lists nobody's workspaces", async () => {
    const { front } = door([]);
    const answered = await front.fetch(
      new Request(`${FRONT_DOOR}${frontLoginPath("gh", "workspaces")}`),
    );
    expect(answered.status).toBe(404);
  });
});

describe("the front door, while its secret is being replaced", () => {
  /**
   * Every way a sign-in passes between processes on two configurations, over one workspace: the
   * one it is begun at, the one the provider's answer comes to and the one that reads the ticket,
   * with who is signed in at the end, or how it is told to begin again.
   */
  async function walks(
    replicas: Readonly<Record<string, Readonly<Record<string, string>>>>,
  ): Promise<Record<string, string>> {
    const one = rowOf({});
    const provider = createFixtureProvider("gh");
    const doors = Object.entries(replicas).map(
      ([name, environment]) => [name, door([one], { providers: [provider], environment })] as const,
    );
    const ends: Record<string, string> = {};
    for (const [begunAt, first] of doors) {
      for (const [answeredAt, second] of doors) {
        for (const [readAt, third] of doors) {
          const { state, cookie } = await begun(first.get, one.id);
          const handed = await second.get(
            `/auth/gh/callback?code=${provider.codeFor("alice", state)}&state=${state}`,
            cookie,
          );
          const read =
            handed.status === 302
              ? third.front.signInFor(one.id).openTicket(ticketOf(handed) ?? "", new Date())
              : undefined;
          // The row is the workspace's, one database whichever process wrote it.
          const rows = doors.flatMap(([, { issued }]) => issued.map(({ id }) => id));
          ends[`${begunAt}, ${answeredAt}, ${readAt}`] =
            handed.status === 400
              ? "expired"
              : read !== undefined && rows.includes(read.id)
                ? read.account.login
                : "failed";
        }
      }
    }
    return ends;
  }
  const [old, fresh] = [drawn(), drawn()];

  // What `deploy/README.md` ("Rotating the secret") says of these minutes.
  it("signs in wherever no process still on the old configuration takes a sign-in up after a new one", async () => {
    expect(
      await walks({
        old: { AUTH_SECRET: old },
        new: { AUTH_SECRET: fresh, AUTH_SECRET_PREVIOUS: old },
      }),
    ).toEqual({
      "old, old, old": "Alice",
      "old, old, new": "Alice",
      "old, new, old": "failed",
      "old, new, new": "Alice",
      "new, old, old": "expired",
      "new, old, new": "expired",
      "new, new, old": "failed",
      "new, new, new": "Alice",
    });
  });

  it("signs in every way where the new secret was rolled out to be read before it is sealed with", async () => {
    const read = { AUTH_SECRET: old, AUTH_SECRET_PREVIOUS: fresh };
    for (const replicas of [
      { old: { AUTH_SECRET: old }, new: read },
      { old: read, new: { AUTH_SECRET: fresh, AUTH_SECRET_PREVIOUS: old } },
    ]) {
      const ends = Object.values(await walks(replicas));
      expect(ends).toEqual(Array(8).fill("Alice"));
    }
  });
});
