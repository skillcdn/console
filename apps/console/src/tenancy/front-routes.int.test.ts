import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { AUTH_ROUTES, REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import {
  FRONT_PAGES,
  FRONT_ROUTES,
  type FrontInvitation,
  frontInvitationSchema,
  frontLoginPath,
  frontMeSchema,
  frontWorkspacesSchema,
  OPERATOR_ROUTES,
  operatorInvitationsSchema,
  operatorMadeInvitationSchema,
  operatorOneWorkspaceSchema,
  operatorWorkspacePath,
} from "@skillcdn/console/front-door/api";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSecrets, hashToken, newToken } from "../auth/secrets.js";
import { listOperatorActs, readOperatorActs } from "../db/control/audit.js";
import { findInvitation, makeInvitation } from "../db/control/invitations.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  listWorkspaceRows,
  removeWorkspaceRow,
  setWorkspaceState,
} from "../db/control/workspaces.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { inParts, oneConnection } from "../testing/one-connection.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { runWorkspaceAdmin } from "./admin.js";
import { frontRoutes } from "./front-routes.js";
import { provisionWorkspace } from "./provision.js";
import { Visitors } from "./visitors.js";

// The front door for whoever is signed in to nothing (ADR-0368), as the image serves it: which
// workspaces it lists for whom, and the workspace an invitation makes. What a stranger learns is
// that nothing is theirs; what one invitation makes is one workspace, for whoever used it.

const FRONT = "console.example.com";
const ORIGIN = `https://${FRONT}`;
const WAIT = { timeout: 90_000, interval: 100 };
const VISITOR = "__Host-console_visitor";
const DAY_MS = 24 * 60 * 60_000;

/** A build of the pages as the image has one: a workspace's page, and the front door's own. */
const pagesAt = mkdtempSync(join(tmpdir(), "console-front-pages-"));
writeFileSync(join(pagesAt, "index.html"), "<!doctype html><title>a workspace</title>");
writeFileSync(join(pagesAt, "front.html"), "<!doctype html><title>the front door</title>");

/** The deployment's secret before the one it has now, as while it is being replaced. */
const secretBefore = randomBytes(36).toString("base64url");
const deployment = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: {
    AUTH_SECRET_PREVIOUS: secretBefore,
    WEB_ROOT: pagesAt,
    WORKSPACE_HOST_PATTERN: "{label}.console.example.com",
    WORKSPACE_LIMIT_SETS: JSON.stringify({ default: { people: 5 }, large: { people: 50 } }),
  },
});
const provider = createFixtureProvider("gh");
let serving: Serving;

const cookieOf = (answered: Answered, begins: string): string =>
  ((answered.headers["set-cookie"] ?? []).find((one) => one.startsWith(begins)) ?? "").split(
    ";",
  )[0] ?? "";
const codeOf = (answered: Answered): string =>
  (answered.json() as { error: { code: string } }).error.code;

/** A sign-in begun at an address of the front door, up to what the provider's answer led to. */
async function through(begin: string, person: string, cookies = ""): Promise<Answered> {
  const begun = await serving.ask(FRONT, begin, {
    headers: { "sec-fetch-site": "same-origin", cookie: cookies },
  });
  const state = new URL(begun.headers.location ?? "").searchParams.get("state") ?? "";
  return serving.ask(
    FRONT,
    `${AUTH_ROUTES.callback("gh")}?code=${provider.codeFor(person, state)}&state=${state}`,
    { headers: { cookie: cookieOf(begun, "__Host-console_sign_in_") } },
  );
}

/** Whoever the provider said is here, asking what the front door's pages ask. */
async function visiting(person: string) {
  const cookie = cookieOf(await through(frontLoginPath("gh", "workspaces"), person), VISITOR);
  expect(cookie).not.toBe("");
  const ask = (method: string, path: string, body?: unknown) =>
    serving.ask(FRONT, path, {
      method,
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    cookie,
    me: async () => frontMeSchema.parse((await ask("GET", FRONT_ROUTES.me)).json()),
    mine: async () =>
      frontWorkspacesSchema.parse((await ask("GET", FRONT_ROUTES.workspaces)).json()).workspaces,
    look: (code: string) => ask("POST", FRONT_ROUTES.invitation, { code }),
    make: (body: unknown) => ask("POST", FRONT_ROUTES.invitedWorkspace, body),
    leave: () => ask("POST", FRONT_ROUTES.signOut),
  };
}

/** Signs somebody in to a workspace as a browser does, and answers the cookie of their session there. */
async function signInAt(host: string, person: string): Promise<string> {
  const begun = await serving.ask(host, AUTH_ROUTES.login("gh"), {
    headers: { "sec-fetch-site": "same-origin" },
  });
  const pending = (begun.headers["set-cookie"] ?? []).map((one) => one.split(";")[0]).join("; ");
  const door = new URL(begun.headers.location ?? "");
  const handed = new URL(
    (await through(`${door.pathname}${door.search}`, person)).headers.location ?? "",
  );
  expect(handed.host).toBe(host);
  const done = await serving.ask(host, `${handed.pathname}${handed.search}`, {
    headers: { cookie: pending },
  });
  const session = cookieOf(done, "__Host-console_session");
  expect(session, done.text).not.toBe("");
  return session;
}

/** An invitation as an operator makes one, straight into the control database: its code. */
async function invited(
  over: { set?: string | null; login?: string; days?: number } = {},
): Promise<string> {
  const code = newToken("cns_w_");
  const now = new Date();
  await makeInvitation(deployment.control, {
    codeHash: hashToken(code),
    limitSet: over.set ?? null,
    meantFor: over.login === undefined ? undefined : { provider: "gh", login: over.login },
    expiresAt: new Date(now.getTime() + (over.days ?? 1) * DAY_MS),
    now,
  });
  return code;
}

/** Takes away the row of a workspace of which nothing was made at the server. */
async function deleteWorkspaceRow(id: string): Promise<void> {
  await setWorkspaceState(deployment.control, id, "deleting");
  await removeWorkspaceRow(deployment.control, id, {
    act: "workspace delete",
    workspaceId: id,
    outcome: "done",
    now: new Date(),
  });
}

beforeAll(async () => {
  await deployment.make("acme", { name: "Acme Orchards", administrator: "alice" });
  serving = await serveWorkspaces(deployment.config, { providers: [provider] });
  await vi.waitFor(async () => {
    expect((await serving.ask(FRONT, "/readyz")).status).toBe(200);
  }, WAIT);
}, 180_000);

afterAll(async () => {
  await serving?.stop();
  rmSync(pagesAt, { recursive: true, force: true });
}, 60_000);

describe("the address of no workspace", () => {
  it("shows a browser the front door's page, with the answer's own status, and a program the answer", async () => {
    const host = "nobody.console.example.com";
    const page = await serving.ask(host, "/p/orchard", { headers: { accept: "text/html" } });
    expect(page.status).toBe(404);
    expect(page.text).toContain("<title>the front door</title>");
    const told = await serving.ask(host, "/p/orchard");
    expect(told.status).toBe(404);
    expect(codeOf(told)).toBe("not_found");
    // A workspace that is served shows its own.
    const own = await serving.ask("acme.console.example.com", "/", {
      headers: { accept: "text/html" },
    });
    expect(own.status).toBe(200);
    expect(own.text).toContain("<title>a workspace</title>");
  });
});

describe("somebody's workspaces, at the front door", () => {
  it("are asked for by whoever the provider said is here, who is signed in to nothing by it", async () => {
    for (const [method, path] of [
      ["GET", FRONT_ROUTES.workspaces],
      ["POST", FRONT_ROUTES.invitation],
      ["POST", FRONT_ROUTES.invitedWorkspace],
      ["GET", "/front/v1/there-is-no-such-thing"],
    ] as const) {
      const answered = await serving.ask(FRONT, path, {
        method,
        headers: { origin: ORIGIN, cookie: `${VISITOR}=made-up` },
      });
      expect(answered.status, path).toBe(401);
      expect(codeOf(answered)).toBe("visitor.required");
    }
    const answered = await through(frontLoginPath("gh", "workspaces"), "bob");
    expect(answered.headers.location).toBe(FRONT_PAGES.workspaces);
    const set = (answered.headers["set-cookie"] ?? []).find((one) => one.startsWith(VISITOR)) ?? "";
    expect(set).toMatch(/; HttpOnly/i);
    expect(set).toMatch(/; Secure/i);
    expect(set).toMatch(/; SameSite=Lax/i);

    const bob = await visiting("bob");
    expect(await bob.me()).toMatchObject({ operator: null, visitor: { login: "bob" } });
    // Nothing is listed for whoever is in none, and not a word of why.
    expect(await bob.mine()).toEqual([]);
    // It opens nothing: not the operator's pages, and nothing at a workspace.
    const operator = await serving.ask(FRONT, OPERATOR_ROUTES.workspaces, {
      headers: { cookie: bob.cookie },
    });
    expect(operator.status).toBe(401);
    const there = await serving.ask("acme.console.example.com", REST_ROUTES.projects, {
      headers: { cookie: bob.cookie },
    });
    expect(there.status).toBe(401);
    // A workspace has no such route, whoever asks: its own page is at every address it has nothing at.
    const own = await serving.ask("acme.console.example.com", FRONT_ROUTES.workspaces, {
      headers: { cookie: bob.cookie },
    });
    expect(own.text).toContain("<title>a workspace</title>");
  });

  it("are nobody's by a word of who they are that was sealed under the secret before this one", async () => {
    // A secret is replaced where somebody else may have it: with it, anybody would be anybody.
    const askedWith = (secret: string) => {
      const visitors = new Visitors({
        secrets: createSecrets(secret),
        clock: { now: () => new Date() },
        secure: true,
      });
      const cookie = visitors.begin({ provider: "gh", accountId: "1001", login: "Alice" });
      return serving.ask(FRONT, FRONT_ROUTES.workspaces, {
        headers: { cookie: cookie.split(";")[0] ?? "" },
      });
    };
    expect((await askedWith(deployment.config.auth.secret)).status).toBe(200);
    const before = await askedWith(secretBefore);
    expect(before.status).toBe(401);
    expect(codeOf(before)).toBe("visitor.required");
  });

  it("are the ones their account signs in to, each at its own address", async () => {
    const alice = await visiting("alice");
    // Listed as its first administrator, and not signed in yet: the front door knows no login.
    expect(await alice.mine()).toEqual([]);
    const session = await signInAt("acme.console.example.com", "alice");
    const acme = {
      name: "Acme Orchards",
      host: "acme.console.example.com",
      url: "https://acme.console.example.com",
      state: "active",
    };
    await vi.waitFor(async () => expect(await alice.mine()).toEqual([acme]), WAIT);
    expect(await (await visiting("bob")).mine()).toEqual([]);
    // The workspace's own pages say where the others are.
    const me = await serving.ask("acme.console.example.com", REST_ROUTES.me, {
      headers: { cookie: session },
    });
    expect(restMeSchema.parse(me.json())).toMatchObject({
      person: { login: "Alice" },
      workspacesUrl: `${ORIGIN}${FRONT_PAGES.workspaces}`,
    });
    // One that is suspended is read still, and one that is closed is not: each is listed as what it is.
    const row = await findWorkspaceRow(deployment.control, { slug: "acme" });
    if (row === undefined) {
      throw new Error("acme has no row");
    }
    for (const state of ["suspended", "closed"] as const) {
      await setWorkspaceState(deployment.control, row.id, state);
      expect(await alice.mine()).toEqual([{ ...acme, state }]);
    }
    await setWorkspaceState(deployment.control, row.id, "active");

    expect((await alice.leave()).headers["set-cookie"]?.join()).toMatch(/max-age=0/i);
  });

  it("are asked for from the front door's own pages alone", async () => {
    const { cookie } = await visiting("bob");
    const code = await invited();
    for (const origin of [undefined, "null", "https://acme.console.example.com"]) {
      const answered = await serving.ask(FRONT, FRONT_ROUTES.invitedWorkspace, {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
          ...(origin === undefined ? {} : { origin }),
        },
        body: JSON.stringify({ code, name: "Elsewhere", label: "elsewhere" }),
      });
      expect(answered.status).toBe(403);
      expect(codeOf(answered)).toBe("auth.forbidden_origin");
    }
    expect(await findWorkspaceRow(deployment.control, { slug: "elsewhere" })).toBeUndefined();
  });
});

/** What an operator asks at the front door, signed in there as alice. */
async function operating() {
  const granted = await runWorkspaceAdmin(deployment.config, ["operator", "grant", "alice"], {});
  expect(granted).toMatchObject({ refused: false });
  const cookie = cookieOf(
    await through(frontLoginPath("gh", "operator"), "alice"),
    "__Host-console_operator",
  );
  return (method: string, path: string, body?: unknown) =>
    serving.ask(FRONT, path, {
      method,
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

describe("a connection a proxy keeps for every host", () => {
  it.each([
    [
      "of a length it said",
      (body: Uint8Array) => [{ "content-length": body.length }, body] as const,
    ],
    [
      "in parts of no length said",
      (body: Uint8Array) => [{ "transfer-encoding": "chunked" }, inParts(body)] as const,
    ],
  ])("answers the next request behind one refused with a large body %s", async (_, way) => {
    const { cookie } = await visiting("bob");
    const [length, sent] = way(new Uint8Array(1_000_000));
    const refusals: [string, string, Record<string, string>, number][] = [
      [FRONT, FRONT_ROUTES.invitation, { origin: ORIGIN }, 401],
      [FRONT, FRONT_ROUTES.invitation, { cookie, origin: "https://elsewhere.example" }, 403],
      [FRONT, FRONT_ROUTES.invitation, { cookie, origin: ORIGIN }, 413],
      [FRONT, OPERATOR_ROUTES.workspaces, { cookie, origin: ORIGIN }, 401],
      [FRONT, "/nothing/here", {}, 404],
      ["nobody.console.example.com", REST_ROUTES.projects, {}, 404],
      ["acme.console.example.com", REST_ROUTES.projects, {}, 413],
      [
        "acme.console.example.com",
        `${REST_ROUTES.projects}/none/runs/none/files`,
        { authorization: "Bearer nobody's" },
        401,
      ],
    ];
    const at = await oneConnection(serving.port);
    try {
      for (const [host, path, headers, status] of refusals) {
        at.ask("POST", path, { host, ...headers, ...length });
        const [reply] = await Promise.all([at.reply(), at.send(sent)]);
        expect([path, reply.status, reply.headers.connection]).toEqual([
          path,
          status,
          "keep-alive",
        ]);
        at.ask("GET", "/healthz", { host: "acme.console.example.com" });
        expect((await at.reply()).status).toBe(200);
      }
    } finally {
      at.destroy();
    }
  });
});

describe("an invitation", () => {
  it("is what everybody but an operator needs to make a workspace, an administrator of another among them", async () => {
    const before = (await listWorkspaceRows(deployment.control)).length;
    const over = await invited({ days: -1 });
    const notTheirs = await invited({ login: "carol" });
    // Alice administers a workspace here, and Dana is nobody at all: they are answered the same. It
    // is not Bob, who tries wrong codes enough below: ten in a minute, and he is asked to wait.
    for (const person of ["alice", "dana"]) {
      const visitor = await visiting(person);
      for (const code of [newToken("cns_w_"), over, notTheirs]) {
        const refused = await visitor.make({ code, name: "Uninvited", label: "uninvited" });
        expect([refused.status, codeOf(refused)]).toEqual([404, "invitation.unknown"]);
      }
      const none = await visitor.make({ name: "Uninvited", label: "uninvited" });
      expect(codeOf(none)).toBe("request.invalid");
    }
    // Nor is what an operator asks theirs to ask, with whatever says who they are.
    const session = await signInAt("acme.console.example.com", "alice");
    for (const cookie of [(await visiting("alice")).cookie, session]) {
      const refused = await serving.ask(FRONT, OPERATOR_ROUTES.workspaces, {
        method: "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          slug: "uninvited",
          name: "Uninvited",
          host: "uninvited.console.example.com",
          administrator: "alice",
        }),
      });
      expect([refused.status, codeOf(refused)]).toEqual([401, "operator.required"]);
    }
    expect(await listWorkspaceRows(deployment.control)).toHaveLength(before);
  });

  it("is made and taken back by an operator, who reads its link once", async () => {
    const ask = await operating();
    for (const [body, code] of [
      [{ set: "vast", days: 7 }, "workspace.set_unknown"],
      [{ set: "large", days: 7, login: "not a login" }, "workspace.login_invalid"],
      // Nobody could open it: people sign in at the git host alone here.
      [{ set: "large", days: 7, login: "bob@example.com" }, "workspace.login_git_host_only"],
      [{ set: "large", days: 0 }, "request.invalid"],
      [{ set: "large", days: 91 }, "request.invalid"],
      [{ set: "large", days: 7, note: "n".repeat(101) }, "request.invalid"],
      // A note is a line of text, in which nothing hides.
      [{ set: "large", days: 7, note: `north${String.fromCodePoint(0x202e)}` }, "request.invalid"],
      [{ set: "large", days: 7, note: "north\nsouth" }, "request.invalid"],
    ] as const) {
      const refused = await ask("POST", OPERATOR_ROUTES.invitations, body);
      expect(refused.status).toBe(400);
      expect(codeOf(refused)).toBe(code);
    }
    const answered = await ask("POST", OPERATOR_ROUTES.invitations, {
      set: "large",
      days: 7,
      login: "Bob",
      note: " The harbor team ",
    });
    expect(answered.status, answered.text).toBe(201);
    const made = operatorMadeInvitationSchema.parse(answered.json());
    const link = new URL(made.url);
    expect(`${link.origin}${link.pathname}`).toBe(`${ORIGIN}/new`);
    const code = link.searchParams.get("code") ?? "";
    expect(made.invitation).toMatchObject({
      set: "large",
      login: "Bob",
      note: "The harbor team",
      standing: "open",
      workspace: null,
    });

    // Kept as its hash: nothing read afterwards has the code in it, nor the record whom it is
    // for or what was noted on it, which goes with the invitation and the record never does.
    const listed = await ask("GET", OPERATOR_ROUTES.invitations);
    const { possible, items } = operatorInvitationsSchema.parse(listed.json());
    expect(possible).toBe(true);
    // The newest first, and what was noted on it with it.
    expect(items[0]).toMatchObject({
      id: made.invitation.id,
      note: "The harbor team",
      standing: "open",
    });
    expect(listed.text).not.toContain(code);
    expect(listed.text).not.toContain(hashToken(code));
    const [act] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(act).toMatchObject({ act: "invitation new", operator: "Alice", outcome: "done" });
    expect(JSON.stringify(act)).not.toMatch(/bob|cns_w_|harbor/i);

    // It is for one login, and answers whoever else has the link as no invitation at all.
    const bob = await visiting("bob");
    const theirs = await bob.look(code);
    expect(theirs.status).toBe(200);
    // What was noted on it is for operators, and no word of it for whoever holds the link.
    expect(theirs.text).not.toContain("harbor");
    const strangers = await (await visiting("alice")).look(code);
    const madeUp = await (await visiting("alice")).look(newToken("cns_w_"));
    expect(strangers.status).toBe(404);
    expect(strangers.text).toBe(madeUp.text);

    const back = `${OPERATOR_ROUTES.invitations}/${made.invitation.id}`;
    expect((await ask("DELETE", back)).status).toBe(204);
    const twice = await ask("DELETE", back);
    expect(twice.status).toBe(409);
    expect(codeOf(twice)).toBe("invitation.not_open");
    const none = `${OPERATOR_ROUTES.invitations}/${randomUUID()}`;
    expect((await ask("DELETE", none)).status).toBe(404);
    // It opens for nobody now, and nobody's login is kept nor said with it.
    const after = operatorInvitationsSchema.parse(
      (await ask("GET", OPERATOR_ROUTES.invitations)).json(),
    );
    expect(after.items.find(({ id }) => id === made.invitation.id)).toMatchObject({
      standing: "revoked",
      login: null,
    });
    expect((await bob.look(code)).text).toBe(madeUp.text);
    expect((await bob.make({ code, name: "Late", label: "late" })).status).toBe(404);
  });

  it("is listed with all the others that open, and once it is over no more with whom it was for", async () => {
    const ask = await operating();
    const read = async () => {
      const listed = await ask("GET", OPERATOR_ROUTES.invitations);
      const { items } = operatorInvitationsSchema.parse(listed.json());
      return { text: listed.text, open: items.filter(({ standing }) => standing === "open") };
    };
    const { open: before } = await read();
    await Promise.all(Array.from({ length: 60 }, () => invited()));
    // Over already, before the worker has looked: its row holds the login still.
    await invited({ login: "whoever-it-was-for", days: -1 });
    const after = await read();
    expect(after.open).toHaveLength(before.length + 60);
    expect(after.text).toContain('"standing":"over"');
    expect(after.text).not.toContain("whoever-it-was-for");
  });

  it("takes a name and a label nobody has, and says no more of one that is not to be had", async () => {
    const code = await invited();
    const bob = await visiting("bob");
    const taken = new Set<string>();
    for (const label of ["acme", "www", "api", "admin", "xn--80ak6aa92e", "XN--80AK6AA92E"]) {
      const refused = await bob.make({ code, name: "Bob's", label });
      expect(codeOf(refused), label).toBe("invitation.label_taken");
      taken.add(refused.text);
    }
    expect(taken.size).toBe(1);
    // Letters of another script that look like a name of ours are no host's letters.
    for (const label of ["аcme", "a.b", "-a", "a-", "", "a b", "a".repeat(41), "acme/..", "é"]) {
      expect(codeOf(await bob.make({ code, name: "Bob's", label })), label).toBe(
        "invitation.label_invalid",
      );
    }
    for (const name of ["", "   ", "n".repeat(101)]) {
      expect(codeOf(await bob.make({ code, name, label: "bobs" }))).toBe("invitation.name_invalid");
    }
    expect(codeOf(await bob.make({ code: 5, name: "Bob's", label: "bobs" }))).toBe(
      "request.invalid",
    );
    // None of it used the invitation up.
    expect((await bob.look(code)).status).toBe(200);
  });

  it("makes one workspace, whoever asks twice at once, with them as its first administrator", async () => {
    const code = await invited({ set: "large" });
    const bob = await visiting("bob");
    const looked = frontInvitationSchema.parse((await bob.look(code)).json());
    expect(looked).toEqual({ hostPattern: "{label}.console.example.com", workspace: null });
    const before = (await listWorkspaceRows(deployment.control)).length;
    const alice = await visiting("alice");
    const answers = await Promise.all([
      bob.make({ code, name: "North", label: "north" }),
      bob.make({ code, name: "South", label: "south" }),
      alice.make({ code, name: "West", label: "west" }),
    ]);
    const rows = await listWorkspaceRows(deployment.control);
    expect(rows).toHaveLength(before + 1);
    const made = rows.find((row) => ["north", "south", "west"].includes(row.slug));
    expect(made).toMatchObject({ limitSet: "large" });
    const byAlice = made?.slug === "west";
    const [winner, other] = byAlice ? [alice, bob] : [bob, alice];
    // Whoever did not make it is told that the invitation is over, and never which one it made.
    expect((await other.look(code)).status).toBe(404);
    for (const answered of byAlice ? answers.slice(2) : answers.slice(0, 2)) {
      expect(answered.status, answered.text).toBe(202);
      expect(frontInvitationSchema.parse(answered.json()).workspace?.host).toBe(made?.host);
    }

    const steps = new Set<string>();
    let standing: FrontInvitation | undefined;
    await vi.waitFor(async () => {
      standing = frontInvitationSchema.parse((await winner.look(code)).json());
      steps.add(standing.workspace?.making?.step ?? "made");
      expect(standing.workspace).toMatchObject({ state: "active", making: null });
    }, WAIT);
    // Asking again once it is made answers where it is, and makes nothing.
    const again = await winner.make({ code, name: "Another", label: "another" });
    expect(frontInvitationSchema.parse(again.json())).toEqual(standing);
    expect(await listWorkspaceRows(deployment.control)).toHaveLength(before + 1);

    // They sign in there as its first administrator, and it is on their list from then on.
    const host = made?.host ?? "";
    const person = byAlice ? "alice" : "bob";
    await vi.waitFor(async () => {
      expect((await serving.ask(host, REST_ROUTES.me)).status).toBe(200);
    }, WAIT);
    const session = await signInAt(host, person);
    const me = restMeSchema.parse(
      (await serving.ask(host, REST_ROUTES.me, { headers: { cookie: session } })).json(),
    );
    expect(me.person).toMatchObject({ role: "admin" });
    await vi.waitFor(async () => {
      expect((await winner.mine()).map((one) => one.host)).toContain(host);
    }, WAIT);
    // The record says that it was made by an invitation, and by nobody's name.
    const act = (await readOperatorActs(deployment.control, { limit: 20 })).find(
      (one) => one.act === "workspace new" && one.workspace === made?.slug,
    );
    expect(act).toMatchObject({ outcome: "done", operator: null, detail: { invited: true } });
    expect(JSON.stringify(act)).not.toMatch(/bob|alice/i);
  }, 240_000);

  it("goes on with a workspace that stopped half-way, for whoever began it alone", async () => {
    // As a process leaves it that ended right after the row was written.
    const code = await invited();
    const now = new Date();
    const secrets = createSecrets(deployment.config.auth.secret);
    const by = { provider: "gh", accountId: "1002" } as const;
    const invitation = await findInvitation(
      deployment.control,
      hashToken(code),
      { ...by, login: "bob" },
      now,
    );
    if (invitation === undefined) {
      throw new Error("the code opens no invitation");
    }
    const id = "0193f2a0-0000-7000-8000-0000000000aa";
    const databaseName = `cw_${deployment.run}00000000`;
    expect(
      await insertWorkspaceRow(
        deployment.control,
        {
          id,
          slug: "half",
          name: "Half",
          host: "half.console.example.com",
          databaseName,
          databasePasswordSealed: secrets.seal("workspace-database", newToken("")),
          secretSealed: secrets.seal("workspace-secret", newToken("")),
          blobPrefix: `w/${id}/`,
          now,
        },
        { id: invitation.id, by },
      ),
    ).toBe("inserted");
    const bob = await visiting("bob");
    expect(frontInvitationSchema.parse((await bob.look(code)).json()).workspace).toMatchObject({
      name: "Half",
      state: "making",
      making: { stopped: true },
    });
    // An operator is told that it is somebody's who was invited, and never whose.
    const read = await (await operating())("GET", operatorWorkspacePath("half"));
    expect(operatorOneWorkspaceSchema.parse(read.json()).workspace.making).toMatchObject({
      stopped: true,
      invited: true,
    });
    expect(read.text).not.toMatch(/bob|1002/i);
    // Nobody else goes on with it, by this link or by an invitation of their own.
    const alice = await visiting("alice");
    expect((await alice.make({ code })).status).toBe(404);
    const own = await invited();
    expect(codeOf(await alice.make({ code: own, name: "Half", label: "half" }))).toBe(
      "invitation.label_taken",
    );
    const goesOn = await bob.make({ code });
    expect(goesOn.status, goesOn.text).toBe(202);
    await vi.waitFor(async () => {
      expect(frontInvitationSchema.parse((await bob.look(code)).json()).workspace).toMatchObject({
        host: "half.console.example.com",
        state: "active",
      });
    }, WAIT);
    // Once it is being taken away the link leads to nothing, and makes no other.
    await setWorkspaceState(deployment.control, id, "deleting");
    expect(codeOf(await bob.look(code))).toBe("invitation.unknown");
    expect(codeOf(await bob.make({ code, name: "Again", label: "again" }))).toBe(
      "invitation.unknown",
    );
  }, 180_000);

  it("waits for another making on one connection, however often it is asked with, and leaves no line of what never began", async () => {
    const [bob, alice] = [await visiting("bob"), await visiting("alice")];
    const [code, other] = [await invited(), await invited()];
    const lastLine = async () => (await listOperatorActs(deployment.control, 1))[0]?.id;
    const connections = async (): Promise<number> => {
      const { rows } = await deployment.admin.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1 and application_name = 'console-admin'",
        [deployment.controlDatabase],
      );
      return rows[0]?.open ?? 0;
    };
    const written = await lastLine();
    const holder = new Client({ connectionString: deployment.config.control.url });
    await holder.connect();
    try {
      await holder.query("select pg_advisory_lock(5434004)");
      let answered = false;
      const asked = Promise.all([
        ...Array.from({ length: 40 }, () => bob.make({ code, name: "Hog", label: "hog" })),
        ...Array.from({ length: 5 }, () => alice.make({ code: other, name: "Fox", label: "fox" })),
      ]).finally(() => {
        answered = true;
      });
      let most = 0;
      while (!answered) {
        most = Math.max(most, await connections());
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      for (const refused of await asked) {
        expect(refused.status).toBe(503);
        expect(codeOf(refused)).toBe("invitation.not_now");
      }
      expect(most).toBe(1);
      expect(await lastLine()).toBe(written);
    } finally {
      await holder.end();
    }
    // Neither invitation is used up by it.
    expect((await bob.look(code)).status).toBe(200);
    expect((await alice.look(other)).status).toBe(200);
  }, 60_000);

  it("writes the same end of a making down once, however often whoever began it goes on with it", async () => {
    const code = await invited();
    const now = new Date();
    const secrets = createSecrets(deployment.config.auth.secret);
    const by = { provider: "gh", accountId: "1002" } as const;
    const invitation = await findInvitation(
      deployment.control,
      hashToken(code),
      { ...by, login: "bob" },
      now,
    );
    const id = "0193f2a0-0000-7000-8000-0000000000bb";
    await insertWorkspaceRow(
      deployment.control,
      {
        id,
        slug: "sealed",
        name: "Sealed",
        host: "sealed.console.example.com",
        databaseName: `cw_${deployment.run}00000001`,
        // Nothing the deployment's secret opens: every run of it stops at the same step.
        databasePasswordSealed: "v1.not-ours",
        secretSealed: secrets.seal("workspace-secret", newToken("")),
        blobPrefix: `w/${id}/`,
        now,
      },
      { id: invitation?.id ?? "", by },
    );
    const bob = await visiting("bob");
    const told = async () =>
      (await readOperatorActs(deployment.control, { workspaceId: id, limit: 20 })).map(
        ({ outcome, detail }) => [outcome, detail.step],
      );
    for (let n = 0; n < 3; n += 1) {
      expect((await bob.make({ code })).status).toBe(202);
      await vi.waitFor(async () => {
        expect(frontInvitationSchema.parse((await bob.look(code)).json()).workspace).toMatchObject({
          making: { stopped: true },
        });
        expect(await told()).toEqual([["failed", "row"]]);
      }, WAIT);
    }
    await deleteWorkspaceRow(id);
  }, 60_000);

  it("goes on with no workspace another invitation began, where both asked for one address in one moment", async () => {
    // The first has the lock and writes its row; the second looked before that, and waited.
    const [first, second] = [await invited(), await invited()];
    const now = new Date();
    const readBy = async (code: string, by: { accountId: string; login: string }) => {
      const invitation = await findInvitation(
        deployment.control,
        hashToken(code),
        { provider: "gh", ...by },
        now,
      );
      if (invitation === undefined) {
        throw new Error("the code opens no invitation");
      }
      return {
        id: invitation.id,
        by: { provider: "gh", accountId: by.accountId },
        limitSet: null,
      } as const;
    };
    const asked = { slug: "twin", name: "Twin", host: "twin.console.example.com" };
    const id = "0193f2a0-0000-7000-8000-0000000000cc";
    const secrets = createSecrets(deployment.config.auth.secret);
    const his = await readBy(first, { accountId: "1002", login: "bob" });
    expect(
      await insertWorkspaceRow(
        deployment.control,
        {
          ...asked,
          id,
          databaseName: `cw_${deployment.run}00000002`,
          databasePasswordSealed: secrets.seal("workspace-database", newToken("")),
          secretSealed: secrets.seal("workspace-secret", newToken("")),
          blobPrefix: `w/${id}/`,
          now,
        },
        his,
      ),
    ).toBe("inserted");
    expect(
      await provisionWorkspace(
        { config: deployment.config, control: deployment.control, now },
        {
          ...asked,
          administrator: "alice",
          invitation: await readBy(second, { accountId: "1001", login: "alice" }),
        },
      ),
    ).toMatchObject({ outcome: "refused", step: "row", why: "slug_taken" });
    expect(await findWorkspaceRow(deployment.control, { id })).toMatchObject({
      state: "making",
      makingStep: null,
    });
    await deleteWorkspaceRow(id);
  });

  it("is asked of a few times a minute at most by somebody who has none", async () => {
    const eve = await visiting("carol");
    // They are counted by the minute of the clock, and all of these belong to one.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) {
      await new Promise((resolve) => setTimeout(resolve, left));
    }
    const statuses: number[] = [];
    for (let n = 0; n < 11; n += 1) {
      statuses.push((await eve.look(n % 2 === 0 ? newToken("cns_w_") : "not a code")).status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 404));
    const last = await eve.look(newToken("cns_w_"));
    expect(last.status).toBe(429);
    expect(last.headers["retry-after"]).toBe("60");
    // It is theirs alone: somebody else's code opens as ever.
    expect((await (await visiting("bob")).look(await invited())).status).toBe(200);
  });
});

describe("a making the server has no room for", () => {
  it("is refused with words before anything is begun, and leaves the invitation as it was", async () => {
    const config = deployment.configWith({ WORKSPACE_CONNECTION_LIMIT: "10000" });
    const clock = { now: () => new Date() };
    const lines: Record<string, unknown>[] = [];
    const visitors = new Visitors({
      secrets: createSecrets(config.auth.secret),
      clock,
      secure: true,
    });
    const routes = frontRoutes({
      config,
      control: deployment.control,
      visitors,
      makings: { begin: () => Promise.reject(new Error("a making was begun")) },
      clock,
      logger: pino({}, { write: (line: string) => void lines.push(JSON.parse(line)) }),
    });
    const code = await invited();
    const cookie = visitors
      .begin({ provider: "gh", accountId: "1002", login: "bob" })
      .split(";")[0];
    const ask = (path: string, body: unknown) =>
      routes.request(path, {
        method: "POST",
        headers: { cookie: cookie ?? "", origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    for (let n = 0; n < 3; n += 1) {
      const refused = await ask("/invitation/workspace", { code, name: "Big", label: "big" });
      expect(refused.status).toBe(503);
      expect(await refused.json()).toMatchObject({ error: { code: "invitation.no_room" } });
    }
    // Whoever they are sent to finds why, in the log and beside the invitation.
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      msg: expect.stringMatching(/fewer connections left than one may hold/),
      needed: 10_000,
      free: expect.any(Number),
    });
    const listed = operatorInvitationsSchema.parse(
      (await (await operating())("GET", OPERATOR_ROUTES.invitations)).json(),
    );
    expect(listed.items.find(({ id }) => id === lines[0]?.invitation)).toMatchObject({
      standing: "open",
      refused: { why: "no_room" },
    });
    expect(listed.items.filter(({ refused }) => refused !== null)).toHaveLength(1);
    expect(await findWorkspaceRow(deployment.control, { slug: "big" })).toBeUndefined();
    expect((await ask("/invitation", { code })).status).toBe(200);
  });
});
