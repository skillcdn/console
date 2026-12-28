import { randomUUID } from "node:crypto";
import process from "node:process";
import { AUTH_ROUTES, REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";

// Signing in as the image serves it (ADR-0361, ADR-0362): the `api` role of a deployment that
// holds two workspaces, asked over a socket by browsers that name the host they mean and keep
// their cookies by host. What a ticket is refused for is tried at the level of the two apps
// (`front-door.int.test.ts`); this is the wiring: the deployment's own host answers as the front
// door, each workspace's unit reads its own tickets, and a session is one workspace's.

const FRONT = "console.example.com";
const hostOf = (slug: string): string => `${slug}.${FRONT}`;
const originOf = (slug: string): string => `https://${hostOf(slug)}`;
const WAIT = { timeout: 20_000, interval: 50 };

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const provider = createFixtureProvider("gh");
/** Every ticket a browser was handed, to look for in what was logged. */
const tickets = new Set<string>();
let acme: WorkspaceRow;
let serving: Serving;

/** Where an answer sends the browser, read from the address it asked at. */
function whereTo(answered: Answered, from = `https://${FRONT}`): URL {
  const { location } = answered.headers;
  if (location === undefined) {
    throw new Error(`the answer sends the browser nowhere: ${answered.status} ${answered.text}`);
  }
  return new URL(location, from);
}

/** A browser: the cookies each host set in it, sent back to that host and to no other. */
class Browser {
  readonly #jars = new Map<string, Map<string, string>>();

  /** The Cookie header this browser sends a host. */
  cookies(host: string): string {
    return [...(this.#jars.get(host) ?? [])].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  /** One request to the server, naming the host of `url`; where it is sent on is not followed. */
  async get(url: string, headers: Record<string, string> = {}): Promise<Answered> {
    const { host, pathname, search } = new URL(url);
    const cookie = this.cookies(host);
    const answered = await serving.ask(host, `${pathname}${search}`, {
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
  serving = await serveWorkspaces(deployment.configWith({ SHUTDOWN_GRACE_SECONDS: "5" }), {
    providers: [provider],
  });
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
}, 240_000);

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
