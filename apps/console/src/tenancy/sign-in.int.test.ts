import { randomBytes, randomUUID } from "node:crypto";
import process from "node:process";
import { AUTH_ROUTES, REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSecrets, sealJson } from "../auth/secrets.js";
import { setWorkspaceState, type WorkspaceRow } from "../db/control/workspaces.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { openSignInTicket, TICKET_TTL_MS, ticketRowId } from "./tickets.js";

// Signing in as the image serves it (ADR-0361, ADR-0362): the `api` role of a deployment that
// holds two workspaces, asked over a socket by browsers that name the host they mean and keep
// their cookies by host. What a ticket is refused for is tried at the level of the two apps
// (`front-door.int.test.ts`); this is the wiring: the deployment's own host answers as the front
// door, each workspace's unit reads its own tickets, and a session is one workspace's.

const FRONT = "console.example.com";
const hostOf = (slug: string): string => `${slug}.${FRONT}`;
const originOf = (slug: string): string => `https://${hostOf(slug)}`;
const WAIT = { timeout: 20_000, interval: 50 };
/** For a test that has a workspace's unit built twice over, and waits to be heard in between: long beside a check that loads the server. */
const SLOW = 120_000;

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const provider = createFixtureProvider("gh");
/** Every ticket a browser was handed, to look for in what was logged. */
const tickets = new Set<string>();
let acme: WorkspaceRow;
/** The two that are suspended in their tests: one Alice has signed in to, one she is only listed in. */
let initech: WorkspaceRow;
let umbrella: WorkspaceRow;
let serving: Serving;

/** Where an answer sends the browser, read from the address it asked at. */
function whereTo(answered: Answered, from = `https://${FRONT}`): URL {
  const { location } = answered.headers;
  if (location === undefined) {
    throw new Error(`the answer sends the browser nowhere: ${answered.status} ${answered.text}`);
  }
  return new URL(location, from);
}

/**
 * A browser: the cookies each host set in it, sent back to that host and to no other. It asks
 * the process every test of the file shares, unless it is made for another.
 */
class Browser {
  readonly #jars = new Map<string, Map<string, string>>();
  #at: Serving | undefined;

  constructor(at?: Serving) {
    this.#at = at;
  }

  /** Has another process of the deployment answer from here on, as whatever stands in front does. */
  goOnAt(at: Serving): void {
    this.#at = at;
  }

  /** The Cookie header this browser sends a host. */
  cookies(host: string): string {
    return [...(this.#jars.get(host) ?? [])].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  /** One request to the server, naming the host of `url`; where it is sent on is not followed. */
  async get(url: string, headers: Record<string, string> = {}): Promise<Answered> {
    const { host, pathname, search } = new URL(url);
    const cookie = this.cookies(host);
    const answered = await (this.#at ?? serving).ask(host, `${pathname}${search}`, {
      headers: { ...(cookie === "" ? {} : { cookie }), ...headers },
    });
    const jar = this.#jars.get(host) ?? new Map<string, string>();
    this.#jars.set(host, jar);
    for (const set of answered.headers["set-cookie"] ?? []) {
      const [pair = "", ...attributes] = set.split(";").map((part) => part.trim());
      const at = pair.indexOf("=");
      if (attributes.some((attribute) => attribute.toLowerCase() === "max-age=0")) {
        jar.delete(pair.slice(0, at));
      } else {
        jar.set(pair.slice(0, at), pair.slice(at + 1));
      }
    }
    const ticket =
      answered.headers.location === undefined
        ? null
        : whereTo(answered, url).searchParams.get("ticket");
    if (ticket !== null) {
      tickets.add(ticket);
    }
    return answered;
  }
}

/**
 * A sign-in walked from a workspace's button to the front door's answer to the provider: the
 * answer that sends the browser back to the workspace, with a ticket where `person` said yes.
 */
async function toTicket(browser: Browser, slug: string, person: string, returnTo?: string) {
  const begun = await browser.get(
    `${originOf(slug)}${AUTH_ROUTES.login("gh")}${
      returnTo === undefined ? "" : `?return_to=${encodeURIComponent(returnTo)}`
    }`,
    { "sec-fetch-site": "same-origin" },
  );
  const atDoor = await browser.get(whereTo(begun, originOf(slug)).href);
  const asked = whereTo(atDoor);
  const state = asked.searchParams.get("state") ?? "";
  const back = asked.searchParams.get("redirect_uri") ?? "";
  const handed = await browser.get(
    `${back}?code=${provider.codeFor(person, state)}&state=${state}`,
  );
  return { begun, atDoor, back, handed };
}

/** A whole sign-in: the workspace's answer to the ticket. */
async function signIn(browser: Browser, slug: string, person: string, returnTo?: string) {
  const walked = await toTicket(browser, slug, person, returnTo);
  return { ...walked, done: await browser.get(whereTo(walked.handed).href) };
}

/**
 * A ticket nobody issued, as whoever holds `secret` would seal it: for Acme, for the browser's own
 * sign-in begun there a moment ago, saying the provider's own words of its administrator. With
 * `over`, a ticket the front door did issue to somebody, it claims that one's row wherever a
 * ticket could carry an id. Answers what the workspace said of it.
 */
async function forged(browser: Browser, secret: string, over?: string): Promise<Answered> {
  const alice = provider.people.alice;
  if (alice === undefined) {
    throw new Error("the provider knows no alice");
  }
  // What the workspace sends to the front door travels in an address: the challenge is no secret.
  const begun = await browser.get(
    `${originOf("acme")}${AUTH_ROUTES.login("gh")}?return_to=%2Fp%2Fweb`,
    {
      "sec-fetch-site": "same-origin",
    },
  );
  const challenge = whereTo(begun, originOf("acme")).searchParams.get("challenge") ?? "";
  expect(challenge).not.toBe("");
  const ends = new Date(Date.now() + TICKET_TTL_MS);
  const ticket = sealJson(
    createSecrets(secret),
    "workspace-ticket",
    {
      ...(over === undefined ? {} : { id: ticketRowId(over), jti: ticketRowId(over) }),
      aud: acme.id,
      provider: "gh",
      account: { accountId: alice.accountId, login: alice.login },
      challenge,
      exp: ends.getTime(),
    },
    ends,
  );
  // Perfect but for its row: whoever reads tickets under that secret opens it, and reads Alice.
  expect(openSignInTicket(createSecrets(secret), acme.id, ticket, new Date())?.account.login).toBe(
    "Alice",
  );
  tickets.add(ticket);
  return browser.get(
    `${originOf("acme")}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`,
  );
}

/** What `/api/v1/me` answers a browser at a workspace. */
const me = async (browser: Browser, slug: string, cookie?: string) =>
  restMeSchema.parse(
    (
      await browser.get(
        `${originOf(slug)}${REST_ROUTES.me}`,
        cookie === undefined ? {} : { cookie },
      )
    ).json(),
  );

beforeAll(async () => {
  acme = await deployment.make("acme", { administrator: "alice" });
  await deployment.make("globex", { administrator: "alice" });
  initech = await deployment.make("initech", { administrator: "alice" });
  umbrella = await deployment.make("umbrella", { administrator: "alice" });
  serving = await serveWorkspaces(deployment.configWith({ SHUTDOWN_GRACE_SECONDS: "5" }), {
    providers: [provider],
  });
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
  // Four workspaces are made, each a database brought to the build's schema.
}, 480_000);

afterAll(async () => {
  await serving?.stop();
});

describe("signing in to a workspace of a deployment that holds several", () => {
  it("signs a person in at their workspace's host, by way of the deployment's own", async () => {
    const browser = new Browser();
    const asked = { ...provider.calls };
    const { begun, atDoor, back, handed, done } = await signIn(
      browser,
      "acme",
      "alice",
      "/p/web/tasks",
    );

    // The workspace's unit asks no provider: it sends the browser to the deployment's own host.
    expect(begun.status).toBe(302);
    const toDoor = whereTo(begun, originOf("acme"));
    expect(`${toDoor.origin}${toDoor.pathname}`).toBe(`https://${FRONT}${AUTH_ROUTES.login("gh")}`);
    expect(toDoor.searchParams.get("workspace")).toBe(acme.id);
    // The front door answers there, and the provider is told its address and no workspace's.
    expect(atDoor.status).toBe(302);
    expect(back).toBe(`https://${FRONT}/auth/gh/callback`);
    // It hands the browser back to the workspace that asked, with a ticket nothing may keep.
    expect(handed.status).toBe(302);
    const toWorkspace = whereTo(handed);
    expect(`${toWorkspace.origin}${toWorkspace.pathname}`).toBe(
      `${originOf("acme")}${AUTH_ROUTES.ticket}`,
    );
    expect(handed.headers["cache-control"]).toBe("no-store");
    expect(handed.headers["referrer-policy"]).toBe("no-referrer");
    // The workspace reads it and the person is in, where they were going.
    expect(done.status).toBe(302);
    expect(done.headers.location).toBe("/p/web/tasks");
    expect(await me(browser, "acme")).toMatchObject({
      workspace: { name: "acme" },
      person: { login: "Alice", role: "admin" },
      signIn: [{ key: "gh" }],
    });
    // One exchange for the sign-in, the front door's.
    expect(provider.calls.exchangeCode - asked.exchangeCode).toBe(1);
    expect(provider.calls.getAccount - asked.getAccount).toBe(1);
  });

  it("keeps a session to the workspace it was made at, and signs the same person in at another apart", async () => {
    const browser = new Browser();
    expect((await signIn(browser, "acme", "alice")).done.headers.location).toBe("/");
    // Acme's cookie, carried to Globex by hand as no browser would, is nobody's there.
    const carried = browser.cookies(hostOf("acme"));
    expect(carried).not.toBe("");
    expect((await me(new Browser(), "globex", carried)).person).toBeNull();
    expect((await me(browser, "globex")).person).toBeNull();

    expect((await signIn(browser, "globex", "alice")).done.headers.location).toBe("/");
    expect(await me(browser, "globex")).toMatchObject({
      workspace: { name: "globex" },
      person: { login: "Alice" },
    });
    expect((await me(browser, "acme")).person).toMatchObject({ login: "Alice" });
    expect(browser.cookies(hostOf("globex"))).not.toBe(carried);
  });

  it("takes a ticket at the workspace it was sealed for, once, and at no other", async () => {
    const browser = new Browser();
    const { handed } = await toTicket(browser, "acme", "alice", "/p/web");
    const ticket = whereTo(handed).searchParams.get("ticket") ?? "";
    expect(ticket).not.toBe("");

    // At Globex's host the unit that reads it is Globex's, which opens no ticket of Acme's.
    const other = await browser.get(
      `${originOf("globex")}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`,
    );
    expect(other.headers.location).toBe("/?sign_in=expired");
    expect((await me(browser, "globex")).person).toBeNull();

    // At its own it signs the browser that asked in, and is spent.
    expect((await browser.get(whereTo(handed).href)).headers.location).toBe("/p/web");
    expect((await me(browser, "acme")).person).toMatchObject({ login: "Alice" });
    const again = await new Browser().get(whereTo(handed).href);
    expect(again.headers.location).toBe("/?sign_in=expired");
  });

  it("signs nobody in with a ticket the deployment's secret sealed and its front door did not issue", async () => {
    const browser = new Browser();
    const asked = { ...provider.calls };
    // Everything right but the row the front door leaves at the workspace, which no secret writes.
    const answered = await forged(browser, deployment.config.auth.secret);
    expect(answered.headers.location).toBe("/p/web?sign_in=failed");
    expect(browser.cookies(hostOf("acme"))).not.toContain("console_session");
    expect((await me(browser, "acme")).person).toBeNull();
    // No provider was asked: there was no sign-in.
    expect(provider.calls).toEqual(asked);
    // The browser itself signs in a moment later, as anyone does.
    expect((await signIn(browser, "acme", "alice", "/p/web")).done.headers.location).toBe("/p/web");
  });

  it("signs nobody in as another over the row of their own sign-in", async () => {
    // Anyone has an account at the provider, so whoever holds the secret has a ticket issued to
    // themselves whenever they like, listed at the workspace or not. Its row is no other ticket's.
    const browser = new Browser();
    const { handed } = await toTicket(browser, "acme", "bob", "/p/web");
    const own = whereTo(handed).searchParams.get("ticket") ?? "";
    expect(own).not.toBe("");
    const asked = { ...provider.calls };
    const answered = await forged(browser, deployment.config.auth.secret, own);
    expect(answered.headers.location).toBe("/p/web?sign_in=failed");
    expect(browser.cookies(hostOf("acme"))).not.toContain("console_session");
    expect((await me(browser, "acme")).person).toBeNull();
    expect(provider.calls).toEqual(asked);
  });

  it("refuses a person the workspace does not list, though the provider says who they are", async () => {
    const browser = new Browser();
    const { handed, done } = await signIn(browser, "acme", "bob", "/p/web");
    expect(whereTo(handed).searchParams.get("ticket")).not.toBeNull();
    expect(done.headers.location).toBe("/p/web?sign_in=refused");
    expect((await me(browser, "acme")).person).toBeNull();
  });

  it("answers nothing else at the deployment's own host, and no provider's answer at a workspace's", async () => {
    const nothing = { error: { code: "not_found", message: "There is nothing at this path." } };
    for (const path of ["/", REST_ROUTES.me, AUTH_ROUTES.ticket, "/auth/gh/nothing"]) {
      const answered = await serving.ask(FRONT, path);
      expect(answered.status, path).toBe(404);
      expect(answered.json(), path).toEqual(nothing);
    }
    // A sign-in nobody began at a workspace, for one that is not there and for one that is.
    const made = await serving.ask(
      FRONT,
      `/auth/gh/login?workspace=${randomUUID()}&challenge=${"a".repeat(43)}`,
    );
    expect(made.status).toBe(404);
    const callback = "/auth/gh/callback?code=made-up&state=made-up";
    // With no cookie the front door sealed, the provider is asked nothing.
    const asked = { ...provider.calls };
    expect((await serving.ask(FRONT, callback)).status).toBe(400);
    expect((await serving.ask(hostOf("acme"), callback)).status).toBe(404);
    expect(provider.calls).toEqual(asked);
  });

  it("logs no ticket and no query, and the front door says where a request came from", async () => {
    expect(tickets.size).toBeGreaterThan(3);
    const logged = JSON.stringify(serving.lines);
    for (const ticket of tickets) {
      expect(logged.includes(ticket)).toBe(false);
    }
    expect(logged).not.toContain("challenge=");
    expect(logged).not.toContain("ticket=");
    // The front door's own lines: no workspace is named on them, and the address is the socket's.
    const atDoor = serving.lines.filter(
      (line) => line.path === "/auth/gh/callback" && line.workspace === undefined,
    );
    expect(atDoor.length).toBeGreaterThan(3);
    for (const line of atDoor) {
      expect(line.clientAddress).toBe("127.0.0.1");
    }
    // What a unit says at its start as one console's operator would read it is not said here.
    expect(logged).not.toContain("admin grant");
  });
});

/**
 * What a workspace's own database keeps of who is in it, read as the server's superuser: what
 * only a test asks, to say that a sign-in wrote this and nothing else.
 */
async function keptIn(row: WorkspaceRow) {
  const sql = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await sql.connect();
  try {
    const rows = async (text: string): Promise<unknown[]> =>
      (await sql.query<{ row: unknown }>(text)).rows.map((one) => one.row);
    return {
      people: await rows("select to_jsonb(p) as row from people p order by p.id"),
      listings: await rows("select to_jsonb(l) as row from listings l order by l.id"),
      events: await rows("select to_jsonb(e.kind) as row from events e order by e.id"),
      sessions: (await rows("select to_jsonb(s.id) as row from sessions s")).length,
    };
  } finally {
    await sql.end();
  }
}

/** Writes in a workspace's own database as the server's superuser: what no request could. */
async function writtenIn(row: WorkspaceRow, text: string): Promise<void> {
  const sql = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await sql.connect();
  try {
    await sql.query(text);
  } finally {
    await sql.end();
  }
}

describe("a workspace that is suspended", () => {
  const suspended = {
    error: {
      code: "workspace.suspended",
      message: "This workspace is suspended: it can be read, and nothing in it can be changed.",
    },
  };
  const fromItsPages = (slug: string, cookie: string) => ({
    ...(cookie === "" ? {} : { cookie }),
    origin: originOf(slug),
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
  });
  const write = (slug: string, cookie: string): Promise<Answered> =>
    serving.ask(hostOf(slug), REST_ROUTES.projects, {
      method: "POST",
      headers: fromItsPages(slug, cookie),
      body: JSON.stringify({ key: "lab", name: "Laboratory" }),
    });
  /** The registry is told with the change's commit, and heard a moment after. */
  const heard = (slug: string, status: "suspended" | "active") =>
    vi.waitFor(async () => {
      const answered = (await write(slug, "")).status;
      expect(answered === 403).toBe(status === "suspended");
    }, WAIT);

  it(
    "lets in somebody it has written down, to read it, and writes nothing of them but the session",
    async () => {
      // Alice joins while the workspace takes changes: from then on it has her written down.
      expect((await signIn(new Browser(), "initech", "alice")).done.headers.location).toBe("/");
      // What the provider says of her now is not what the workspace wrote: a sign-in of a
      // workspace that takes changes would write it again.
      await writtenIn(initech, "update people set name = 'As she was', avatar_url = null");
      await setWorkspaceState(deployment.control, initech.id, "suspended");
      await heard("initech", "suspended");
      const before = await keptIn(initech);
      expect(before.people).toHaveLength(1);

      // A session ends, and a workspace nobody could sign in to would keep its board from its
      // people: the whole sign-in goes through, at the workspace and at the front door.
      const browser = new Browser();
      const { begun, handed, done } = await signIn(browser, "initech", "alice", "/p/web");
      expect(begun.status).toBe(302);
      expect(whereTo(handed).searchParams.get("ticket")).not.toBeNull();
      expect(done.headers.location).toBe("/p/web");
      expect(await me(browser, "initech")).toMatchObject({
        workspace: { name: "initech" },
        person: { login: "Alice", name: "As she was", role: "admin" },
      });
      // The session is all it wrote: her row is as it stood, the time of her last sign-in and what
      // she is called with it, and the board was told of nothing.
      const after = await keptIn(initech);
      expect(after.people).toEqual(before.people);
      expect(after.listings).toEqual(before.listings);
      expect(after.events).toEqual(before.events);
      expect(after.sessions).toBe(before.sessions + 1);

      // Signed in, she reads it.
      const read = await browser.get(`${originOf("initech")}${REST_ROUTES.projects}`);
      expect(read.status).toBe(200);
      // And changes nothing: what a page of the workspace itself sends is refused before it is the
      // workspace's to answer.
      const cookie = browser.cookies(hostOf("initech"));
      const refused = await write("initech", cookie);
      expect(refused.status).toBe(403);
      expect(refused.json()).toEqual(suspended);
      expect(
        (await browser.get(`${originOf("initech")}${REST_ROUTES.projects}`)).text,
      ).not.toContain("Laboratory");
      // No agent is woken by it: the stream a runner reads its signals from stays refused, to
      // whoever is signed in.
      const signals = await browser.get(
        `${originOf("initech")}${REST_ROUTES.agents}/me/signals/stream`,
      );
      expect(signals.status).toBe(403);
      expect(signals.json()).toEqual(suspended);
      // She signs out, as from any workspace.
      const out = await serving.ask(hostOf("initech"), AUTH_ROUTES.logout, {
        method: "POST",
        headers: fromItsPages("initech", cookie),
      });
      expect(out.status).toBe(204);
      expect((await me(new Browser(), "initech", cookie)).person).toBeNull();
    },
    SLOW,
  );

  it(
    "refuses somebody it has written down who is out, and takes nobody back in",
    async () => {
      // Initech is suspended still, and Alice was taken out of it: her listing stands, on which a
      // workspace that takes changes would take her back in at her next sign-in.
      await writtenIn(initech, "update people set status = 'deactivated', deactivated_at = now()");
      const before = await keptIn(initech);
      const browser = new Browser();
      const { done } = await signIn(browser, "initech", "alice", "/p/web");
      // Told as anyone who is out is told, and nothing was written: she is out as she was.
      expect(done.headers.location).toBe("/p/web?sign_in=refused");
      expect((await me(browser, "initech")).person).toBeNull();
      const after = await keptIn(initech);
      expect(after.people).toEqual(before.people);
      expect(after.listings).toEqual(before.listings);
      expect(after.events).toEqual(before.events);
      expect(after.sessions).toBe(before.sessions);
    },
    SLOW,
  );

  it(
    "takes nobody new: a first sign-in is refused, and leaves no person and no event behind",
    async () => {
      // Alice is listed as its administrator and has never signed in to it.
      await setWorkspaceState(deployment.control, umbrella.id, "suspended");
      await heard("umbrella", "suspended");
      const before = await keptIn(umbrella);
      expect(before.people).toEqual([]);
      expect(before.listings).toHaveLength(1);

      // Whoever the workspace lists, and whoever it does not, is told the same: that it is
      // suspended, in words of its own, and nothing of whether they are listed.
      for (const person of ["alice", "bob"]) {
        const browser = new Browser();
        const { handed, done } = await signIn(browser, "umbrella", person, "/p/web");
        expect(whereTo(handed).searchParams.get("ticket"), person).not.toBeNull();
        expect(done.headers.location, person).toBe("/p/web?sign_in=suspended");
        expect((await me(browser, "umbrella")).person, person).toBeNull();
      }
      // Nobody was written down, nobody's listing was bound, and the board was told of no joining.
      const after = await keptIn(umbrella);
      expect(after.people).toEqual([]);
      expect(after.listings).toEqual(before.listings);
      expect(after.events).toEqual(before.events);
      expect(after.sessions).toBe(0);

      // Served again, it takes her as any workspace takes its administrator's first sign-in.
      await setWorkspaceState(deployment.control, umbrella.id, "active");
      await heard("umbrella", "active");
      const browser = new Browser();
      expect((await signIn(browser, "umbrella", "alice", "/p/web")).done.headers.location).toBe(
        "/p/web",
      );
      expect((await me(browser, "umbrella")).person).toMatchObject({
        login: "Alice",
        role: "admin",
      });
      expect((await keptIn(umbrella)).events).toContain("person.joined");
    },
    SLOW,
  );
});

describe("a process that is told to stop", () => {
  it(
    "finishes a sign-in that is at the provider, and lets go of the workspace it held for it",
    async () => {
      let asked: () => void = () => undefined;
      const atProvider = new Promise<void>((resolve) => {
        asked = resolve;
      });
      let answer: () => void = () => undefined;
      const answers = new Promise<void>((resolve) => {
        answer = resolve;
      });
      // The provider says who signed in only once the process is on its way out.
      const slow = {
        ...provider,
        getAccount: async (accessToken: string) => {
          asked();
          await answers;
          return provider.getAccount(accessToken);
        },
      };
      const graceSeconds = 60;
      const leaving = await serveWorkspaces(
        deployment.configWith({ SHUTDOWN_GRACE_SECONDS: String(graceSeconds) }),
        { providers: [slow] },
      );
      await vi.waitFor(
        async () => expect((await leaving.ask("probe", "/readyz")).status).toBe(200),
        WAIT,
      );
      const browser = new Browser(leaving);
      const walking = toTicket(browser, "acme", "alice", "/p/web");
      await atProvider;
      const told = performance.now();
      const stopped = leaving.stop();
      await vi.waitFor(
        () => expect(leaving.lines.map((line) => line.msg)).toContain("shutting down"),
        WAIT,
      );
      // It is on its way out: no unit is entered from here on, and no connection taken.
      await expect(leaving.ask(hostOf("acme"), REST_ROUTES.me)).rejects.toThrow();
      answer();

      const { handed } = await walking;
      expect(whereTo(handed).searchParams.get("error")).toBeNull();
      expect(whereTo(handed).searchParams.get("ticket")).toMatch(/^v1\./);
      // Acme's unit was held for the sign-in and for no longer: one nobody left would have been
      // waited for until the grace was over.
      await stopped;
      expect(performance.now() - told).toBeLessThan((graceSeconds * 1000) / 2);
      // The process that takes its place reads the ticket, and the person is in.
      browser.goOnAt(serving);
      expect((await browser.get(whereTo(handed).href)).headers.location).toBe("/p/web");
      expect((await me(browser, "acme")).person).toMatchObject({ login: "Alice" });
    },
    SLOW,
  );
});

describe("a deployment whose secret was replaced", () => {
  // The rotation's first step (ADR-0127): a new secret, and the one before read beside it until
  // the last step, a ticket's seal among what it opens. Whoever learned the one before holds it
  // all that while.
  const current = randomBytes(36).toString("base64url");
  let rotated: Serving;

  beforeAll(async () => {
    rotated = await serveWorkspaces(
      deployment.configWith({
        AUTH_SECRET: current,
        AUTH_SECRET_PREVIOUS: deployment.config.auth.secret,
        SHUTDOWN_GRACE_SECONDS: "5",
      }),
      { providers: [provider] },
    );
    await vi.waitFor(
      async () => expect((await rotated.ask("probe", "/readyz")).status).toBe(200),
      WAIT,
    );
  }, 240_000);

  afterAll(async () => {
    await rotated?.stop();
  });

  it("signs nobody in with a ticket somebody sealed under the secret before, nor under its own", async () => {
    // The workspaces are served over what the secret before sealed of them, and people sign in.
    const signedIn = new Browser(rotated);
    expect((await signIn(signedIn, "acme", "alice", "/p/web")).done.headers.location).toBe(
      "/p/web",
    );
    expect((await me(signedIn, "acme")).person).toMatchObject({ login: "Alice", role: "admin" });

    for (const [sealedUnder, secret] of [
      ["the secret before", deployment.config.auth.secret],
      ["its own", current],
    ] as const) {
      // With no row, and over the row of the forger's own sign-in, issued a moment ago.
      for (const issued of [false, true]) {
        const said = `${sealedUnder}, ${issued ? "over an issued row" : "with no row"}`;
        const browser = new Browser(rotated);
        const own = issued
          ? whereTo((await toTicket(browser, "acme", "bob")).handed).searchParams.get("ticket")
          : undefined;
        expect(own, said).not.toBeNull();
        const asked = { ...provider.calls };
        const answered = await forged(browser, secret, own ?? undefined);
        expect(answered.headers.location, said).toBe("/p/web?sign_in=failed");
        expect(browser.cookies(hostOf("acme")), said).not.toContain("console_session");
        expect((await me(browser, "acme")).person, said).toBeNull();
        expect(provider.calls, said).toEqual(asked);
      }
    }
    // And the process said of them what it says of any ticket: nothing of the ticket.
    const logged = JSON.stringify(rotated.lines);
    for (const ticket of tickets) {
      expect(logged.includes(ticket)).toBe(false);
    }
  });
});
