import { randomUUID } from "node:crypto";
import process from "node:process";
import {
  AUTH_ROUTES,
  CLAIM_PATH,
  connectPath,
  REST_ROUTES,
  restClaimSchema,
  restConnectionSchema,
  restMeSchema,
} from "@skillcdn/console/api";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSecrets, pkceChallenge, sealJson } from "../auth/secrets.js";
import { createDatabase, type Database } from "../db/client.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { issueSignInTicket, spendSignInTicket } from "../db/queries/sign-in-tickets.js";
import { Previews } from "../previews/previews.js";
import { createApi } from "../roles/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { PREVIEW_THREAD } from "../testing/harness.js";
import { deploymentOf } from "../testing/workspaces.js";
import { createFrontDoor, type FrontDoor } from "./front-door.js";
import { openSignInTicket, sealSignInTicket, ticketRowId } from "./tickets.js";
import { workspaceConfigOf } from "./unit-config.js";

// Signing in where a deployment holds several workspaces (ADR-0362): the front door and two
// workspaces, each over a database of its own as provisioning makes one, a provider that knows
// the front door's address alone, and browsers that carry their cookies from hop to hop. The
// refusals are the point: a ticket for another workspace, one read before, one without the
// cookie of the browser that asked, one past its minute, and one a workspace sealed itself.

const FRONT_DOOR = "https://console.example.com";

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const provider = createFixtureProvider("gh");
const logs: Record<string, unknown>[] = [];
const logger = pino(
  { level: "info" },
  { write: (line: string) => void logs.push(JSON.parse(line) as Record<string, unknown>) },
);
/** How far the test moved the time, which the front door and both workspaces read. */
let ahead = 0;
const clock = { now: () => new Date(Date.now() + ahead) };
/** The registry, as a process has it in memory: the rows the test put there. */
const registry = new Map<string, WorkspaceRow>();
/** Every ticket a browser was handed, to look for in what was logged. */
const tickets = new Set<string>();
/** The workspaces the front door had a ticket's row written at, in order. */
const issued: string[] = [];

interface Served {
  readonly row: WorkspaceRow;
  readonly origin: string;
  readonly secret: string;
  readonly database: Database;
  /** A session of the server's superuser at the workspace's database: for what only a test reads. */
  readonly sql: Client;
  fetch(request: Request): Response | Promise<Response>;
  close(): Promise<void>;
}

let door: FrontDoor;
let previews: Previews;
let one: Served;
let two: Served;

/**
 * The unit of a workspace, as a process that holds several builds one: over the configuration
 * the image's roles read of a workspace, its origin among it, and with no provider of its own.
 */
async function serve(row: WorkspaceRow): Promise<Served> {
  const config = workspaceConfigOf(deployment.config, row);
  if (config?.auth === undefined) {
    throw new Error(`the keys of ${row.slug} do not open`);
  }
  const database = createDatabase({
    connectionString: config.database.url,
    maxConnections: 4,
    applicationName: "front-door-test",
  });
  const origin = config.auth.publicUrl;
  const sql = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await sql.connect();
  const { app, feed } = createApi(
    { workspace: config.workspace, auth: config.auth },
    {
      database,
      // Given beside the front door, and never asked: the count of its calls says so.
      providers: [provider],
      frontDoor: door.signInFor(row.id),
      clock,
      logger,
      isShuttingDown: () => false,
      previews,
    },
  );
  return {
    row,
    origin,
    secret: config.auth.secret,
    database,
    sql,
    fetch: (request) => app.fetch(request),
    async close() {
      feed.close();
      await sql.end();
      await database.close();
    },
  };
}

/** A browser: the cookies each origin set in it, sent back to that origin and to no other. */
class Browser {
  readonly #jars = new Map<string, Map<string, string>>();

  /** The Cookie header this browser sends an origin. */
  cookies(origin: string): string {
    return [...(this.#jars.get(origin) ?? [])]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  /** One request, without following where it is sent on. */
  async get(url: string, headers: Record<string, string> = {}): Promise<Response> {
    const { origin } = new URL(url);
    const site =
      origin === FRONT_DOOR ? door : [one, two].find((workspace) => workspace.origin === origin);
    if (site === undefined) {
      throw new Error(`nothing is served at ${origin}`);
    }
    const cookie = this.cookies(origin);
    const response = await site.fetch(
      new Request(url, { headers: { ...(cookie === "" ? {} : { cookie }), ...headers } }),
    );
    const jar = this.#jars.get(origin) ?? new Map<string, string>();
    this.#jars.set(origin, jar);
    for (const set of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = set.split(";").map((part) => part.trim());
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      if (attributes.some((attribute) => attribute.toLowerCase() === "max-age=0")) {
        jar.delete(name);
      } else {
        jar.set(name, pair.slice(at + 1));
      }
    }
    const ticket = locationOf(response)?.searchParams.get("ticket");
    if (ticket !== null && ticket !== undefined) {
      tickets.add(ticket);
    }
    return response;
  }

  /** Goes where a response sent this browser. */
  follow(response: Response, from: string): Promise<Response> {
    const to = locationOf(response, from);
    if (to === undefined) {
      throw new Error(`the response sends the browser nowhere: ${response.status}`);
    }
    return this.get(to.href);
  }
}

function locationOf(response: Response, from = FRONT_DOOR): URL | undefined {
  const location = response.headers.get("location");
  return location === null ? undefined : new URL(location, from);
}

/** Where a response sends the browser, as written. */
const sentTo = (response: Response): string => response.headers.get("location") ?? "";

/** The workspace's button pressed: the browser is sent to the front door. */
const begin = (browser: Browser, workspace: Served, returnTo?: string): Promise<Response> =>
  browser.get(
    `${workspace.origin}${AUTH_ROUTES.login("gh")}${
      returnTo === undefined ? "" : `?return_to=${encodeURIComponent(returnTo)}`
    }`,
    { "sec-fetch-site": "same-origin" },
  );

/** The provider's page, where `person` says yes: the browser comes back to the front door. */
function answered(atProvider: Response, person: string): string {
  const asked = locationOf(atProvider);
  const state = asked?.searchParams.get("state") ?? "";
  const back = asked?.searchParams.get("redirect_uri") ?? "";
  return `${back}?code=${provider.codeFor(person, state)}&state=${state}`;
}

/**
 * A sign-in walked from the workspace's button to the front door's answer: the response that
 * sends the browser back to the workspace, with a ticket where the provider gave one.
 */
async function toTicket(browser: Browser, workspace: Served, person: string, returnTo?: string) {
  const begun = await begin(browser, workspace, returnTo);
  const atDoor = await browser.follow(begun, workspace.origin);
  const handed = await browser.get(answered(atDoor, person));
  return { begun, atDoor, handed, ticket: locationOf(handed)?.searchParams.get("ticket") ?? "" };
}

/** A whole sign-in: the workspace's answer to the ticket. */
async function signIn(browser: Browser, workspace: Served, person: string, returnTo?: string) {
  const walked = await toTicket(browser, workspace, person, returnTo);
  return { ...walked, done: await browser.follow(walked.handed, FRONT_DOOR) };
}

const me = async (workspace: Served, headers: Record<string, string>) => {
  const response = await workspace.fetch(
    new Request(`${workspace.origin}${REST_ROUTES.me}`, { headers }),
  );
  return {
    status: response.status,
    body: response.ok ? restMeSchema.parse(await response.json()) : undefined,
  };
};

const count = async (workspace: Served, sql: string, values: unknown[] = []): Promise<number> => {
  const found = await workspace.sql.query<{ n: string }>(sql, values);
  return Number(found.rows[0]?.n);
};
/**
 * Whether a ticket's row waits at a workspace: 1 while the front door issued it there and nobody
 * read it, 0 otherwise. The ticket has to open for the workspace `of`, as the deployment opens it.
 */
const waiting = (workspace: Served, ticket: string, of: Served = workspace): Promise<number> => {
  const opened = openSignInTicket(
    createSecrets(deployment.config.auth.secret),
    of.row.id,
    ticket,
    clock.now(),
  );
  if (opened === undefined) {
    throw new Error("the ticket does not open for that workspace");
  }
  return count(workspace, "select count(*) as n from sign_in_tickets where id = $1", [opened.id]);
};
const sessionsOf = (workspace: Served) =>
  count(workspace, "select count(*) as n from sessions where ended_at is null");

beforeAll(async () => {
  for (const slug of ["one", "two"]) {
    const row = await deployment.make(slug, { administrator: "alice" });
    registry.set(row.id, row);
  }
  previews = new Previews({ worker: PREVIEW_THREAD, logger });
  door = createFrontDoor({
    config: deployment.config,
    registry: { byId: (id) => registry.get(id) },
    enter: async (workspace) => {
      const served = [one, two].find((each) => each.row.id === workspace);
      if (served === undefined) {
        throw new Error("no unit of that workspace");
      }
      return {
        unit: {
          issueSignInTicket: async (ticket) => {
            issued.push(workspace);
            await issueSignInTicket(served.database, { ...ticket, now: clock.now() });
          },
        },
        leave: () => undefined,
      };
    },
    providers: [provider],
    logger,
    clock,
  });
  const [first, second] = [...registry.values()];
  if (first === undefined || second === undefined) {
    throw new Error("the two workspaces were not made");
  }
  one = await serve(first);
  two = await serve(second);
}, 240_000);

afterAll(async () => {
  await one?.close();
  await two?.close();
  await previews?.close();
});

describe("signing in through the front door", () => {
  it("signs a listed person in to the workspace they asked at, by way of the front door and the provider", async () => {
    const browser = new Browser();
    const asked = { ...provider.calls };
    const { begun, atDoor, handed, ticket, done } = await signIn(
      browser,
      one,
      "alice",
      "/p/web/tasks?state=open",
    );

    // The workspace asks nobody: it sends the browser to the front door, with its own name
    // there and a challenge, and keeps the answer to it in the browser.
    const toDoor = locationOf(begun);
    expect(begun.status).toBe(302);
    expect(toDoor?.origin).toBe(FRONT_DOOR);
    expect(toDoor?.pathname).toBe("/auth/gh/login");
    expect(Object.fromEntries(toDoor?.searchParams ?? [])).toEqual({
      workspace: one.row.id,
      challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(begun.headers.get("cache-control")).toBe("no-store");
    expect(begun.headers.getSetCookie()).toEqual([
      expect.stringMatching(
        /^__Host-console_login=v1\.[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/,
      ),
    ]);

    // The front door sends it to the provider, which is told the front door's address alone.
    const toProvider = locationOf(atDoor);
    expect(atDoor.status).toBe(302);
    expect(toProvider?.origin).toBe("https://git.test");
    expect(toProvider?.searchParams.get("redirect_uri")).toBe(`${FRONT_DOOR}/auth/gh/callback`);
    expect(toProvider?.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(atDoor.headers.get("cache-control")).toBe("no-store");
    expect(atDoor.headers.getSetCookie()).toEqual([
      expect.stringMatching(
        /^__Host-console_sign_in_[0-9a-f]{16}=v1\.[A-Za-z0-9_-]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/,
      ),
    ]);

    // The provider's answer becomes a ticket for that workspace, and the front door forgets.
    const toWorkspace = locationOf(handed);
    expect(handed.status).toBe(302);
    expect(toWorkspace?.origin).toBe(one.origin);
    expect(toWorkspace?.pathname).toBe(AUTH_ROUTES.ticket);
    expect([...(toWorkspace?.searchParams.keys() ?? [])]).toEqual(["ticket"]);
    expect(ticket).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(handed.headers.get("cache-control")).toBe("no-store");
    expect(handed.headers.get("referrer-policy")).toBe("no-referrer");
    expect(handed.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-console_sign_in_[0-9a-f]{16}=; Path=\/; Max-Age=0; /),
    ]);
    expect(browser.cookies(FRONT_DOOR)).toBe("");
    expect(provider.calls).toEqual({
      exchangeCode: asked.exchangeCode + 1,
      getAccount: asked.getAccount + 1,
    });

    // The workspace reads the ticket, signs the person in and sends them to the page they left for.
    expect(done.status).toBe(302);
    expect(sentTo(done)).toBe("/p/web/tasks?state=open");
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect(done.headers.get("referrer-policy")).toBe("no-referrer");
    expect(browser.cookies(one.origin)).toMatch(/^__Host-console_session=[^;]+$/);
    const mine = await me(one, { cookie: browser.cookies(one.origin) });
    expect(mine.body?.person).toMatchObject({
      login: "Alice",
      name: "Alice Example",
      role: "admin",
    });
    expect(mine.body?.signIn).toEqual([
      { key: "gh", label: "GitHub", admits: { organization: null, domains: [] } },
    ]);
    // The ticket was issued at her workspace and nowhere else, and its row went with the reading.
    expect(issued.at(-1)).toBe(one.row.id);
    expect(await waiting(one, ticket)).toBe(0);

    // What signs her in at one workspace is nothing at the other.
    expect((await me(two, { cookie: browser.cookies(one.origin) })).body?.person).toBeNull();
    expect(await waiting(two, ticket, one)).toBe(0);
  });

  it("has no address a provider could send anyone back to at a workspace", async () => {
    const browser = new Browser();
    const asked = { ...provider.calls };
    const response = await browser.get(`${one.origin}${AUTH_ROUTES.callback("gh")}?code=x&state=y`);
    expect(response.status).toBe(404);
    expect(provider.calls).toEqual(asked);
    // Nor a provider the front door does not have.
    expect((await begin(browser, one)).status).toBe(302);
    expect(
      (
        await browser.get(`${one.origin}${AUTH_ROUTES.login("google")}`, {
          "sec-fetch-site": "same-origin",
        })
      ).status,
    ).toBe(404);
  });

  it("begins nothing for a browser its own pages did not send", async () => {
    // Another site's page; a sibling's, which a browser calls the same site, every workspace
    // being a name under the deployment's; and an address typed, or followed from a message.
    for (const from of ["cross-site", "same-site", "none"]) {
      const browser = new Browser();
      const response = await browser.get(
        `${one.origin}${AUTH_ROUTES.login("gh")}?return_to=${encodeURIComponent("/p/web")}`,
        { "sec-fetch-site": from },
      );
      expect(response.status, from).toBe(302);
      expect(sentTo(response), from).toBe("/p/web");
      expect(response.headers.getSetCookie(), from).toEqual([]);
    }
  });

  it("refuses at one workspace a ticket sealed for another", async () => {
    const browser = new Browser();
    // The browser asks at `two`, and what it carries to the front door is changed on the way to
    // name `one`: the front door seals for `one` a ticket that answers this browser's challenge.
    const begun = await begin(browser, two);
    const changed = locationOf(begun);
    changed?.searchParams.set("workspace", one.row.id);
    const atDoor = await browser.get(changed?.href ?? "");
    const handed = await browser.get(answered(atDoor, "alice"));
    const ticket = locationOf(handed)?.searchParams.get("ticket") ?? "";
    expect(locationOf(handed)?.origin).toBe(one.origin);

    const before = await sessionsOf(two);
    const refused = await browser.get(
      `${two.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`,
    );
    expect(refused.status).toBe(302);
    expect(sentTo(refused)).toBe("/?sign_in=failed");
    expect(browser.cookies(two.origin)).toBe("");
    expect(await sessionsOf(two)).toBe(before);
    // Not one of its own: nothing was looked for there, and its row waits where it was issued.
    expect(await waiting(two, ticket, one)).toBe(0);
    expect(await waiting(one, ticket)).toBe(1);
  });

  it("reads a ticket once", async () => {
    const browser = new Browser();
    const { handed, ticket } = await toTicket(browser, one, "alice");
    // What a thief would need beside the ticket: the cookie of the browser that asked.
    const cookie = browser.cookies(one.origin);
    expect(await waiting(one, ticket)).toBe(1);
    const done = await browser.follow(handed, FRONT_DOOR);
    expect(sentTo(done)).toBe("/");
    const before = await sessionsOf(one);
    expect(await waiting(one, ticket)).toBe(0);

    const again = await new Browser().get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`,
      { cookie },
    );
    expect(again.status).toBe(302);
    expect(sentTo(again)).toBe("/?sign_in=failed");
    expect(again.headers.getSetCookie().some((set) => set.includes("console_session"))).toBe(false);
    expect(await sessionsOf(one)).toBe(before);
  });

  it("refuses a ticket in a browser that did not ask, and spends it by the asking", async () => {
    const browser = new Browser();
    const { ticket } = await toTicket(browser, one, "alice");
    const address = `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`;
    const before = await sessionsOf(one);

    // A browser with no sign-in begun here.
    const stranger = new Browser();
    const refused = await stranger.get(address);
    expect(sentTo(refused)).toBe("/?sign_in=expired");
    expect(stranger.cookies(one.origin)).toBe("");
    // The ticket reached the workspace, so it is over, for the browser that asked too.
    const late = await browser.get(address);
    expect(sentTo(late)).toBe("/?sign_in=failed");
    expect(browser.cookies(one.origin)).toBe("");

    // A browser that began a sign-in of its own here, whose cookie answers another challenge.
    const { ticket: second } = await toTicket(browser, one, "alice");
    const other = new Browser();
    await begin(other, one, "/p/web");
    const mismatched = await other.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(second)}`,
    );
    expect(sentTo(mismatched)).toBe("/p/web?sign_in=failed");
    expect(other.cookies(one.origin)).toBe("");
    expect(await sessionsOf(one)).toBe(before);
  });

  it("refuses a ticket past its minute", async () => {
    const browser = new Browser();
    const { handed } = await toTicket(browser, one, "alice");
    ahead += 61_000;
    try {
      const done = await browser.follow(handed, FRONT_DOOR);
      expect(sentTo(done)).toBe("/?sign_in=failed");
      expect(browser.cookies(one.origin)).toBe("");
    } finally {
      ahead -= 61_000;
    }
    // Within the minute, the same walk signs her in.
    const fresh = new Browser();
    ahead += 59_000;
    try {
      const walked = await toTicket(fresh, one, "alice");
      ahead += 59_000;
      expect(sentTo(await fresh.follow(walked.handed, FRONT_DOOR))).toBe("/");
    } finally {
      ahead -= 118_000;
    }
  });

  it("signs nobody in with a ticket the front door did not issue, though the deployment's secret sealed it", async () => {
    // Whoever learned the deployment's secret can seal everything a ticket says: the workspace's
    // id and the challenge travel in an address, and an account's id and login are the
    // provider's to show. Nothing of it makes the row the front door leaves at the workspace.
    const alice = provider.people.alice;
    if (alice === undefined) {
      throw new Error("the provider knows no alice");
    }
    const forge = (challenge: string): string =>
      sealSignInTicket(
        createSecrets(deployment.config.auth.secret),
        { workspace: one.row.id, provider: "gh", account: alice, challenge },
        clock.now(),
      ).sealed;
    const browser = new Browser();
    const begun = await begin(browser, one, "/p/web");
    const challenge = locationOf(begun, one.origin)?.searchParams.get("challenge") ?? "";
    const sessions = await sessionsOf(one);
    const asked = { ...provider.calls };

    const refused = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(forge(challenge))}`,
    );
    // As every ticket that signs nobody in is answered, by what the browser itself holds.
    expect(sentTo(refused)).toBe("/p/web?sign_in=failed");
    expect(refused.headers.getSetCookie().some((set) => set.includes("console_session"))).toBe(
      false,
    );
    expect(browser.cookies(one.origin)).toBe("");
    expect(
      sentTo(
        await new Browser().get(
          `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(forge(challenge))}`,
        ),
      ),
    ).toBe("/?sign_in=expired");
    expect(await sessionsOf(one)).toBe(sessions);
    expect(provider.calls).toEqual(asked);

    // The same ticket with its row is one: the row alone was missing.
    const again = locationOf(await begin(browser, one, "/p/web"), one.origin);
    const real = sealSignInTicket(
      createSecrets(deployment.config.auth.secret),
      {
        workspace: one.row.id,
        provider: "gh",
        account: alice,
        challenge: again?.searchParams.get("challenge") ?? "",
      },
      clock.now(),
    );
    await issueSignInTicket(one.database, {
      id: real.id,
      expiresAt: real.expiresAt,
      now: clock.now(),
    });
    const taken = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(real.sealed)}`,
    );
    expect(sentTo(taken)).toBe("/p/web");
    expect(browser.cookies(one.origin)).toMatch(/^__Host-console_session=/);
  });

  it("signs nobody in with a ticket sealed over the row of one the front door issued", async () => {
    // Whoever learned the deployment's secret has an account at the provider too, as anyone may:
    // the front door issues them a ticket, row and all, and they read everything it says. What
    // they seal next, to say another person in answer to their own browser's question, is not
    // the ticket that row was written for.
    const alice = provider.people.alice;
    if (alice === undefined) {
      throw new Error("the provider knows no alice");
    }
    const secrets = createSecrets(deployment.config.auth.secret);
    const browser = new Browser();
    const own = await toTicket(browser, one, "bob", "/p/web");
    const issuedOne = openSignInTicket(secrets, one.row.id, own.ticket, clock.now());
    if (issuedOne === undefined) {
      throw new Error("the ticket the front door issued does not open");
    }
    expect(await waiting(one, own.ticket)).toBe(1);
    // The same browser asks again, and holds what answers the new challenge.
    const begun = await begin(browser, one, "/p/web");
    const forged = sealJson(
      secrets,
      "workspace-ticket",
      {
        // What names the issued ticket's row, carried wherever a ticket could carry an id.
        jti: issuedOne.id,
        id: issuedOne.id,
        aud: one.row.id,
        provider: "gh",
        account: { accountId: alice.accountId, login: alice.login },
        challenge: locationOf(begun, one.origin)?.searchParams.get("challenge") ?? "",
        exp: issuedOne.expiresAt.getTime(),
      },
      issuedOne.expiresAt,
    );
    const sessions = await sessionsOf(one);
    const refused = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(forged)}`,
    );
    expect(sentTo(refused)).toBe("/p/web?sign_in=failed");
    expect(browser.cookies(one.origin)).toBe("");
    expect(await sessionsOf(one)).toBe(sessions);
    // The issued ticket's row was not touched: nothing but that very ticket spends it.
    expect(await waiting(one, own.ticket)).toBe(1);
    // Nor does the issued ticket spelled another way, which a lenient reader of its letters
    // would take for the same: its row is named by the ticket as it was sealed.
    for (const spelled of [
      `${own.ticket}=`,
      own.ticket.replaceAll("-", "+").replaceAll("_", "/"),
    ]) {
      if (spelled === own.ticket) {
        continue;
      }
      await begin(browser, one, "/p/web");
      const again = await browser.get(
        `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(spelled)}`,
      );
      expect(sentTo(again)).toBe("/p/web?sign_in=failed");
    }
    expect(await waiting(one, own.ticket)).toBe(1);
  });

  it("refuses a ticket sealed with the workspace's own secret, and not the deployment's", async () => {
    const browser = new Browser();
    const challenge = locationOf(await begin(browser, one))?.searchParams.get("challenge") ?? "";
    const alice = provider.people.alice;
    if (alice === undefined) {
      throw new Error("the provider knows no alice");
    }
    const exp = clock.now().getTime() + 60_000;
    const held = (ticket: string) =>
      count(one, "select count(*) as n from sign_in_tickets where id = $1", [ticketRowId(ticket)]);
    // Everything a ticket says, said for this workspace and this browser, under the one secret
    // a workspace holds; and its row, which a workspace can write in its own database.
    const forged = sealJson(
      createSecrets(one.secret),
      "workspace-ticket",
      {
        aud: one.row.id,
        provider: "gh",
        account: { accountId: alice.accountId, login: alice.login },
        challenge,
        exp,
      },
      new Date(exp),
    );
    await issueSignInTicket(one.database, {
      id: ticketRowId(forged),
      expiresAt: new Date(exp),
      now: clock.now(),
    });
    const refused = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(forged)}`,
    );
    expect(sentTo(refused)).toBe("/?sign_in=failed");
    expect(browser.cookies(one.origin)).toBe("");
    // Its row was not even looked for: what does not open under the deployment's secret is read
    // no further.
    expect(await held(forged)).toBe(1);

    // The same words under the deployment's secret, with their own row, are a ticket: the seal
    // alone was the fault.
    const again = locationOf(await begin(browser, one))?.searchParams.get("challenge") ?? "";
    const real = sealJson(
      createSecrets(deployment.config.auth.secret),
      "workspace-ticket",
      {
        aud: one.row.id,
        provider: "gh",
        account: { accountId: alice.accountId, login: alice.login },
        challenge: again,
        exp,
      },
      new Date(exp),
    );
    await issueSignInTicket(one.database, {
      id: ticketRowId(real),
      expiresAt: new Date(exp),
      now: clock.now(),
    });
    const taken = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(real)}`,
    );
    expect(sentTo(taken)).toBe("/");
    expect(browser.cookies(one.origin)).toMatch(/^__Host-console_session=/);
    expect(await held(real)).toBe(0);
    expect(await held(forged)).toBe(1);
  });

  it("refuses a ticket of another provider than the one its browser asked for", async () => {
    // The front door of another deployment's shape could offer two providers; a ticket says which
    // one answered, and the workspace's cookie which one this browser went to. Here the ticket is
    // made by hand, issued and all, for the very question the browser asked.
    const dave = createFixtureProvider("google").people.dave;
    if (dave === undefined) {
      throw new Error("the provider knows no dave");
    }
    const browser = new Browser();
    const begun = await begin(browser, one, "/p/web");
    const ticket = sealSignInTicket(
      createSecrets(deployment.config.auth.secret),
      {
        workspace: one.row.id,
        provider: "google",
        account: dave,
        challenge: locationOf(begun, one.origin)?.searchParams.get("challenge") ?? "",
      },
      clock.now(),
    );
    await issueSignInTicket(one.database, {
      id: ticket.id,
      expiresAt: ticket.expiresAt,
      now: clock.now(),
    });
    const sessions = await sessionsOf(one);
    const people = await count(one, "select count(*) as n from people");
    const refused = await browser.get(
      `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket.sealed)}`,
    );
    // As any ticket that signs nobody in: not as a person the workspace does not list.
    expect(sentTo(refused)).toBe("/p/web?sign_in=failed");
    expect(browser.cookies(one.origin)).toBe("");
    expect(await sessionsOf(one)).toBe(sessions);
    expect(await count(one, "select count(*) as n from people")).toBe(people);
    // Read once, it is spent, whatever came of it.
    expect(await waiting(one, ticket.sealed)).toBe(0);
  });

  it("refuses what is no ticket at all, whatever it is", async () => {
    for (const ticket of ["", "v1.", "v1.AAAA", "x".repeat(9000), "%00", "../../etc"]) {
      const browser = new Browser();
      await begin(browser, one, "/p/web");
      const refused = await browser.get(
        `${one.origin}${AUTH_ROUTES.ticket}?ticket=${encodeURIComponent(ticket)}`,
      );
      expect(refused.status).toBe(302);
      expect(sentTo(refused)).toBe("/p/web?sign_in=failed");
      expect(browser.cookies(one.origin)).toBe("");
    }
    // The front door's word that there is no ticket: only that the person said no, or that it failed.
    for (const [said, shown] of [
      ["denied", "denied"],
      ["failed", "failed"],
      ["refused", "failed"],
      ["https://elsewhere.example/", "failed"],
    ]) {
      const browser = new Browser();
      await begin(browser, one);
      const told = await browser.get(
        `${one.origin}${AUTH_ROUTES.ticket}?error=${encodeURIComponent(said ?? "")}`,
      );
      expect(sentTo(told)).toBe(`/?sign_in=${shown}`);
    }
    expect(sentTo(await new Browser().get(`${one.origin}${AUTH_ROUTES.ticket}`))).toBe(
      "/?sign_in=expired",
    );
  });

  it("sends nobody to the provider for a workspace that is not served", async () => {
    const browser = new Browser();
    const challenge = pkceChallenge("what a browser would keep");
    const login = (query: Record<string, string>, key = "gh"): Promise<Response> =>
      browser.get(`${FRONT_DOOR}/auth/${key}/login?${new URLSearchParams(query)}`);
    const suspended = { ...one.row, id: randomUUID(), state: "suspended" as const };
    const making = { ...one.row, id: randomUUID(), state: "making" as const };
    const deleting = { ...one.row, id: randomUUID(), state: "deleting" as const };
    registry.set(suspended.id, suspended);
    registry.set(making.id, making);
    registry.set(deleting.id, deleting);
    try {
      for (const response of [
        await login({ workspace: randomUUID(), challenge }),
        await login({ workspace: deleting.id, challenge }),
        await login({ workspace: making.id, challenge }),
        await login({ workspace: "one", challenge }),
        await login({ challenge }),
        await login({ workspace: one.row.id }),
        await login({ workspace: one.row.id, challenge: "short" }),
        await login({ workspace: one.row.id, challenge: `${challenge}=` }),
        await login({ workspace: one.row.id, challenge }, "google"),
        await login({ workspace: one.row.id, challenge }, "nobody"),
      ]) {
        expect(response.status).toBe(404);
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(response.headers.get("location")).toBeNull();
      }
      expect((await login({ workspace: one.row.id, challenge })).status).toBe(302);
      // A suspended workspace is read and taken away by its people, who must get in to do it.
      expect((await login({ workspace: suspended.id, challenge })).status).toBe(302);
    } finally {
      registry.delete(suspended.id);
      registry.delete(making.id);
      registry.delete(deleting.id);
    }
  });

  it("hands no ticket to a workspace that stopped being served while the person was at the provider", async () => {
    const browser = new Browser();
    const atDoor = await browser.follow(await begin(browser, one), one.origin);
    const asked = { ...provider.calls };
    registry.set(one.row.id, { ...one.row, state: "deleting" });
    try {
      const response = await browser.get(answered(atDoor, "alice"));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: {
          code: "sign_in.expired",
          message: "This sign-in is over. Go back to your workspace and sign in again.",
        },
      });
      expect(response.headers.get("location")).toBeNull();
      expect(provider.calls).toEqual(asked);
    } finally {
      registry.set(one.row.id, one.row);
    }
  });

  it("takes the provider's answer only in the browser that asked the front door", async () => {
    const asked = { ...provider.calls };
    const first = new Browser();
    const atDoor = await first.follow(await begin(first, one), one.origin);
    const answer = answered(atDoor, "alice");

    // A browser the front door sent nowhere: there is no workspace to send it back to.
    const stranger = await new Browser().get(answer);
    expect(stranger.status).toBe(400);
    expect(stranger.headers.get("location")).toBeNull();

    // A browser that asked for a sign-in of its own, at another workspace: the answer is not to
    // its question either, and its own goes on to where it asked (ADR-0368).
    const second = new Browser();
    const own = await second.follow(await begin(second, two, "/p/web"), two.origin);
    const crossed = await second.get(answer);
    expect(crossed.status).toBe(400);
    expect(crossed.headers.get("location")).toBeNull();
    expect(provider.calls).toEqual(asked);
    const said = locationOf(own)?.searchParams.get("state") ?? "";
    const refused = await second.get(
      `${FRONT_DOOR}/auth/gh/callback?error=server_error&state=${said}`,
    );
    expect(sentTo(refused)).toBe(`${two.origin}${AUTH_ROUTES.ticket}?error=failed`);
    expect(sentTo(await second.follow(refused, FRONT_DOOR))).toBe("/p/web?sign_in=failed");
    expect(provider.calls).toEqual(asked);

    // The person who says no at the provider is told so at the workspace.
    const third = new Browser();
    const theirs = await third.follow(await begin(third, one), one.origin);
    const state = locationOf(theirs)?.searchParams.get("state") ?? "";
    const denied = await third.get(
      `${FRONT_DOOR}/auth/gh/callback?error=access_denied&state=${state}`,
    );
    expect(sentTo(denied)).toBe(`${one.origin}${AUTH_ROUTES.ticket}?error=denied`);
    expect(sentTo(await third.follow(denied, FRONT_DOOR))).toBe("/?sign_in=denied");
    expect(provider.calls).toEqual(asked);

    // A provider that does not answer: no ticket, and the workspace says it failed.
    const fourth = new Browser();
    const waiting = await fourth.follow(await begin(fourth, one), one.origin);
    provider.unreachable(true);
    try {
      const failed = await fourth.get(answered(waiting, "alice"));
      expect(sentTo(failed)).toBe(`${one.origin}${AUTH_ROUTES.ticket}?error=failed`);
    } finally {
      provider.unreachable(false);
    }
  });

  it("never sends a browser off the workspace it signed in to", async () => {
    for (const returnTo of [
      "https://elsewhere.example/x",
      "//elsewhere.example/x",
      "/\\elsewhere",
    ]) {
      const browser = new Browser();
      const { done } = await signIn(browser, one, "alice", returnTo);
      expect(sentTo(done)).toBe("/");
      expect(browser.cookies(one.origin)).toMatch(/^__Host-console_session=/);
    }
  });

  it("refuses at the workspace a person it does not list, and writes nothing of them", async () => {
    const browser = new Browser();
    const { handed, ticket, done } = await signIn(browser, one, "bob", "/p/web");
    // The front door decides nothing: it hands the ticket over, and the workspace says no.
    expect(locationOf(handed)?.searchParams.has("ticket")).toBe(true);
    expect(sentTo(done)).toBe("/p/web?sign_in=refused");
    expect(browser.cookies(one.origin)).toBe("");
    expect(await waiting(one, ticket)).toBe(0);
    expect(await count(one, "select count(*) as n from people where lower(login) = 'bob'")).toBe(0);
  });

  it("knows the same person at two workspaces as a person of each, and links nothing", async () => {
    const browser = new Browser();
    const control = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await control.connect();
    /** How many rows each table of the control database holds. */
    const kept = async (): Promise<Record<string, number>> => {
      const tables = await control.query<{ name: string }>(
        "select table_name as name from information_schema.tables where table_schema = 'public' order by 1",
      );
      const counts: Record<string, number> = {};
      for (const { name } of tables.rows) {
        const found = await control.query<{ n: string }>(
          `select count(*) as n from ${control.escapeIdentifier(name)}`,
        );
        counts[name] = Number(found.rows[0]?.n);
      }
      return counts;
    };
    const before = await kept();
    expect(sentTo((await signIn(browser, one, "alice")).done)).toBe("/");
    expect(sentTo((await signIn(browser, two, "alice")).done)).toBe("/");
    const [atOne, atTwo] = [
      await me(one, { cookie: browser.cookies(one.origin) }),
      await me(two, { cookie: browser.cookies(two.origin) }),
    ];
    expect(atOne.body?.person).toMatchObject({ login: "Alice" });
    expect(atTwo.body?.person).toMatchObject({ login: "Alice" });
    expect(atOne.body?.person?.id).not.toBe(atTwo.body?.person?.id);
    for (const workspace of [one, two]) {
      expect(
        await count(
          workspace,
          "select count(*) as n from people where host = 'gh' and host_account_id = $1",
          [provider.people.alice?.accountId],
        ),
      ).toBe(1);
    }
    // The front door remembers nobody: the control database holds a row more for neither sign-in.
    try {
      expect(Object.keys(before)).toContain("workspaces");
      expect(await kept()).toEqual(before);
    } finally {
      await control.end();
    }
  });

  it("signs the command in at the workspace's own origin, as a single console does", async () => {
    const browser = new Browser();
    await signIn(browser, one, "alice");
    const cookie = browser.cookies(one.origin);
    const post = (
      workspace: Served,
      path: string,
      headers: Record<string, string>,
      body?: unknown,
    ) =>
      workspace.fetch(
        new Request(`${workspace.origin}${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(body ?? {}),
        }),
      );
    const asked = await post(one, REST_ROUTES.connect, {}, { agent: "a command" });
    expect(asked.status).toBe(201);
    const connection = restConnectionSchema.parse(await asked.json());
    // The page a person approves it on is the workspace's, never the front door's.
    expect(connection.url).toBe(`${one.origin}/connect/${connection.code}`);
    const approved = await post(
      one,
      connectPath(connection.code, "approve"),
      { cookie, origin: one.origin },
      { name: "a command" },
    );
    expect(approved.status).toBe(200);
    const claimed = await post(one, CLAIM_PATH, {}, { secret: connection.secret });
    const claim = restClaimSchema.parse(await claimed.json());
    if (claim.status !== "connected") {
      throw new Error(`the claim answered ${claim.status}`);
    }
    const held = { authorization: `Bearer ${claim.secret}` };
    expect((await me(one, held)).body?.person).toMatchObject({ login: "Alice" });
    // What the command holds is the workspace's own: the other does not know it.
    expect((await me(two, held)).body?.person).toBeNull();
    // And a page of the front door's origin approves nothing at the workspace.
    const second = restConnectionSchema.parse(
      await (await post(one, REST_ROUTES.connect, {}, { agent: "another" })).json(),
    );
    expect(
      (await post(one, connectPath(second.code, "approve"), { cookie, origin: FRONT_DOOR })).status,
    ).toBe(403);
  });

  it("answers nothing else at the front door", async () => {
    const browser = new Browser();
    for (const path of [
      "/",
      "/api/v1/me",
      "/auth/ticket",
      "/auth/logout",
      "/workspaces",
      "/readyz",
    ]) {
      const response = await browser.get(`${FRONT_DOOR}${path}`);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "not_found", message: "There is nothing at this path." },
      });
    }
  });

  it("logged no ticket, no challenge and no query string, whatever came of each sign-in", () => {
    const requests = logs.filter((line) => line.msg === "request");
    // Every hop was logged, the ticket's among them, and each by its path alone.
    expect(requests.filter((line) => line.path === AUTH_ROUTES.ticket).length).toBeGreaterThan(10);
    expect(requests.filter((line) => line.path === "/auth/gh/callback").length).toBeGreaterThan(10);
    for (const line of requests) {
      expect(String(line.path)).not.toMatch(/[?&=]/);
    }
    expect(tickets.size).toBeGreaterThan(10);
    const written = logs.map((line) => JSON.stringify(line)).join("\n");
    for (const ticket of tickets) {
      expect(written.includes(ticket)).toBe(false);
    }
    expect(written).not.toMatch(/ticket=|challenge=|code=|state=|v1\.[A-Za-z0-9_-]{20}/);
  });

  it("says nothing at a workspace's start of a way in that is not this deployment's", () => {
    // A single console names `admin grant` where nothing lets anyone in; here the first
    // administrator is made with the workspace, and each unit would say it for nothing.
    expect(logs.filter((line) => String(line.msg).includes("admin grant"))).toEqual([]);
  });
});

describe("the tickets issued for a workspace", () => {
  const soon = (now: Date): Date => new Date(now.getTime() + 60_000);

  it("spends one once, among presentations at once, and none the front door did not issue", async () => {
    const id = randomUUID();
    const now = new Date();
    await issueSignInTicket(one.database, { id, expiresAt: soon(now), now });
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => spendSignInTicket(one.database, { id, now })),
    );
    expect(answers.filter(Boolean)).toHaveLength(1);
    expect(await spendSignInTicket(one.database, { id, now })).toBe(false);
    // Each workspace keeps its own: the other was issued none.
    expect(await spendSignInTicket(two.database, { id, now })).toBe(false);
    // And an id nobody issued is nobody's, however often it is presented.
    expect(await spendSignInTicket(one.database, { id: randomUUID(), now })).toBe(false);
  });

  it("spends none whose time is over, though its row is there", async () => {
    const id = randomUUID();
    const now = new Date();
    await issueSignInTicket(two.database, { id, expiresAt: soon(now), now });
    const held = () => count(two, "select count(*) as n from sign_in_tickets where id = $1", [id]);
    expect(await held()).toBe(1);
    // At its very end it is over, as its seal is.
    expect(await spendSignInTicket(two.database, { id, now: soon(now) })).toBe(false);
    // And the reading that found it over took its row along.
    expect(await held()).toBe(0);
  });

  it("lets go of the ones nobody read once their time is over, a hundred a call, and of no other", async () => {
    const now = new Date();
    const over = new Date(now.getTime() - 1);
    const left = (when: Date) =>
      count(two, "select count(*) as n from sign_in_tickets where expires_at = $1", [when]);
    await two.sql.query("delete from sign_in_tickets");
    await two.sql.query(
      "insert into sign_in_tickets (id, expires_at) select gen_random_uuid(), $1 from generate_series(1, 150)",
      [over],
    );
    const live = randomUUID();
    // An issue takes a hundred of them along, and a reading the rest.
    await issueSignInTicket(two.database, { id: live, expiresAt: soon(now), now });
    expect(await left(over)).toBe(50);
    expect(await spendSignInTicket(two.database, { id: randomUUID(), now })).toBe(false);
    expect(await left(over)).toBe(0);
    // The one still good is there until it is read.
    expect(await left(soon(now))).toBe(1);
    expect(await spendSignInTicket(two.database, { id: live, now })).toBe(true);
    expect(await left(soon(now))).toBe(0);
  });
});
