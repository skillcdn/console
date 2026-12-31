import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import {
  AUTH_ROUTES,
  REST_ROUTES,
  restMeSchema,
  WORKSPACE_CLOSED_DAYS,
} from "@skillcdn/console/api";
import {
  FRONT_PAGES,
  FRONT_ROUTES,
  frontLoginPath,
  frontMeSchema,
  OPERATOR_ROUTES,
  operatorFiguresSchema,
  operatorOneWorkspaceSchema,
  operatorRecordSchema,
  operatorWorkspacePath,
  operatorWorkspacesSchema,
} from "@skillcdn/console/front-door/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readOperatorActs } from "../db/control/audit.js";
import { controlDrizzleOf } from "../db/control/client.js";
import { holdMakingLock } from "../db/control/making.js";
import { findOperatorSession, signOperatorIn } from "../db/control/operators.js";
import { controlWorkspaces, operatorSessions, operators } from "../db/control/schema.js";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  newWorkspaceId,
  setWorkspaceLimits,
  setWorkspaceState,
} from "../db/control/workspaces.js";
import { runWorkspaceAdmin } from "../tenancy/admin.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { tokenIn } from "../testing/workspace-people.js";
import { workspacesOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { OPERATOR_SESSION_MS, OperatorSessions } from "./sessions.js";

// What an operator of a deployment does at its front door (ADR-0367), as the image serves it:
// who gets in, what nobody learns, what no answer ever holds, and that what is changed is
// written down. The `api` role of a deployment that holds one workspace with a board in it, and
// makes a second from the operator's pages.

const FRONT = "console.example.com";
const ORIGIN = `https://${FRONT}`;
const WAIT = { timeout: 60_000, interval: 100 };
const COOKIE = "__Host-console_operator";
/** Where a sign-in ends whose account operates nothing. */
const REFUSED = `${FRONT_PAGES.operator}?sign_in=refused`;

/** A build with the console's page and the front door's, so that a sign-in ends on one. */
const pages = mkdtempSync(join(tmpdir(), "console-front-pages-"));
const PAGE = { workspace: "<!doctype html><p>a board</p>", front: "<!doctype html><p>a door</p>" };
writeFileSync(join(pages, "index.html"), PAGE.workspace);
writeFileSync(join(pages, "front.html"), PAGE.front);

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme"], {
  environment: {
    WEB_ROOT: pages,
    WORKSPACE_HOST_PATTERN: "{label}.console.example.com",
    WORKSPACE_LIMIT_SETS: JSON.stringify({ default: { people: 5 }, large: { people: 50 } }),
  },
});
const provider = createFixtureProvider("gh");
let serving: Serving;
/** A token of the workspace's own administrator, and what they wrote in it. */
let ada: string;
const WRITTEN = [
  "Orchard relocation",
  "orchard-key",
  "Move the hives before Friday",
  "The keeper is allergic",
  "honey-ledger",
  "Honey, by the jar",
  "ada",
];

const admin = (...words: string[]) => runWorkspaceAdmin(deployment.config, words, {});

/** The name and value of the cookie an answer sets under a name that begins so. */
const cookieOf = (answered: Answered, begins: string): string =>
  ((answered.headers["set-cookie"] ?? []).find((one) => one.startsWith(begins)) ?? "").split(
    ";",
  )[0] ?? "";

/** A sign-in at the front door's own pages, up to what the provider's answer led to. */
async function signIn(person: string): Promise<Answered> {
  const begun = await serving.ask(FRONT, frontLoginPath("gh", "operator"), {
    headers: { "sec-fetch-site": "same-origin" },
  });
  const state = new URL(begun.headers.location ?? "").searchParams.get("state") ?? "";
  return serving.ask(
    FRONT,
    `${AUTH_ROUTES.callback("gh")}?code=${provider.codeFor(person, state)}&state=${state}`,
    { headers: { cookie: cookieOf(begun, "__Host-console_sign_in_") } },
  );
}

/** The operator's own requests, once they are signed in. */
function asOperator(cookie: string) {
  const ask = (method: string, path: string, body?: unknown) =>
    serving.ask(FRONT, path, {
      method,
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    get: (path: string) => ask("GET", path),
    put: (path: string, body: unknown) => ask("PUT", path, body),
    post: (path: string, body?: unknown) => ask("POST", path, body),
  };
}
const codeOf = (answered: Answered): string =>
  (answered.json() as { error: { code: string } }).error.code;

/** A workspace as alice's page reads it now. */
const shownAt = async (slug: string) =>
  operatorOneWorkspaceSchema.parse((await alice.get(operatorWorkspacePath(slug))).json()).workspace;

let alice: ReturnType<typeof asOperator>;
let aliceCookie: string;

beforeAll(async () => {
  const [acme] = deployment.workspaces;
  if (acme === undefined) {
    throw new Error("the deployment holds no workspace");
  }
  ada = await tokenIn(deployment, acme);
  serving = await serveWorkspaces(deployment.config, { providers: [provider] });
  await vi.waitFor(async () => {
    expect((await serving.ask(FRONT, "/readyz")).status).toBe(200);
  }, WAIT);
  const board = (path: string, body: unknown, method = "POST") =>
    serving.ask(acme.host, path, {
      method,
      headers: { authorization: `Bearer ${ada}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  await vi.waitFor(async () => {
    const made = await board(REST_ROUTES.projects, {
      key: "orchard-key",
      name: "Orchard relocation",
    });
    expect(made.status, made.text).toBe(201);
  }, WAIT);
  const task = await board(`${REST_ROUTES.projects}/orchard-key/tasks`, {
    title: "Move the hives before Friday",
    body: "The keeper is allergic",
  });
  expect(task.status, task.text).toBe(201);
  const page = await board(
    `${REST_ROUTES.projects}/orchard-key/docs/honey-ledger`,
    { title: "Honey, by the jar", body: "The keeper is allergic" },
    "PUT",
  );
  expect(page.status, page.text).toBeLessThan(300);

  expect(await admin("operator", "grant", "alice")).toMatchObject({ refused: false });
  const signedIn = await signIn("alice");
  aliceCookie = cookieOf(signedIn, COOKIE);
  alice = asOperator(aliceCookie);
}, 180_000);

afterAll(async () => {
  await serving?.stop();
  rmSync(pages, { recursive: true, force: true });
}, 60_000);

describe("signing in as an operator", () => {
  it("is for whoever the image's words granted it to, and says so of nobody else", async () => {
    const listed = await admin("operator", "list");
    // The login as the provider writes it, from the first sign-in on.
    expect("said" in listed ? listed.said : "").toContain("Alice (gh), last signed in ");
    expect(await admin("operator", "grant", "alice")).toMatchObject({
      said: "alice operates the deployment already",
    });
    expect(await admin("operator", "revoke", "nobody-here")).toMatchObject({ refused: true });

    // Bob has an account at the provider and no grant here: refused, and no cookie is his.
    const refused = await signIn("bob");
    expect(refused.headers.location).toBe(REFUSED);
    expect(cookieOf(refused, COOKIE)).toBe("");
    // Nor may a page elsewhere begin one: following its link leads to the page with the button.
    const lured = await serving.ask(FRONT, frontLoginPath("gh", "operator"), {
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(lured.headers.location).toBe(FRONT_PAGES.operator);
    expect(lured.headers["set-cookie"]).toBeUndefined();
  });

  it("gives a session of the front door's own, for twelve hours and no longer", async () => {
    const signedIn = await signIn("alice");
    expect(signedIn.headers.location).toBe(FRONT_PAGES.operator);
    const set = (signedIn.headers["set-cookie"] ?? []).find((one) => one.startsWith(COOKIE)) ?? "";
    expect(set).toMatch(/; Path=\/(;|$)/i);
    expect(set).toMatch(/; HttpOnly/i);
    expect(set).toMatch(/; Secure/i);
    expect(set).toMatch(/; SameSite=Lax/i);
    expect(set).toMatch(new RegExp(`; Max-Age=${OPERATOR_SESSION_MS / 1000}(;|$)`, "i"));
    const me = await serving.ask(FRONT, FRONT_ROUTES.me, { headers: { cookie: aliceCookie } });
    expect(frontMeSchema.parse(me.json()).operator?.login).toBe("Alice");
    expect(
      frontMeSchema.parse((await serving.ask(FRONT, FRONT_ROUTES.me)).json()).operator,
    ).toBeNull();

    // By a clock a test moves: used all day long, it ends when it ends. It begins at this moment,
    // since a sign-in sweeps what had ended by its own.
    const began = new Date();
    let at = began;
    const sessions = new OperatorSessions({
      control: deployment.control,
      clock: { now: () => at },
      secure: true,
    });
    const account = { provider: "gh", accountId: "1001", login: "Alice" } as const;
    const cookie = (await sessions.start(account))?.split(";")[0];
    at = new Date(began.getTime() + OPERATOR_SESSION_MS - 1000);
    expect(await sessions.resolve(cookie)).toMatchObject({ operator: { login: "Alice" } });
    at = new Date(began.getTime() + OPERATOR_SESSION_MS);
    expect(await sessions.resolve(cookie)).toBeUndefined();
  });

  it("keeps the session's hash alone, and binds a grant to the account that first took it", async () => {
    const token = aliceCookie.slice(aliceCookie.indexOf("=") + 1);
    expect(token).toMatch(/^cns_o_/);
    expect(
      await findOperatorSession(deployment.control, token, new Date()),
      "found by the token itself",
    ).toBeUndefined();
    // The login changed hands at the provider: another account under it operates nothing.
    expect(
      await signOperatorIn(deployment.control, {
        provider: "gh",
        accountId: "9999",
        login: "alice",
        tokenHash: "f".repeat(64),
        expiresAt: new Date(Date.now() + 60_000),
        now: new Date(),
      }),
    ).toBeUndefined();
  });

  it("ends at once when the grant is taken away", async () => {
    expect(await admin("operator", "grant", "bob")).toMatchObject({ refused: false });
    const bob = asOperator(cookieOf(await signIn("bob"), COOKIE));
    expect((await bob.get(OPERATOR_ROUTES.workspaces)).status).toBe(200);
    expect(await admin("operator", "revoke", "bob")).toMatchObject({ refused: false });
    expect((await bob.get(OPERATOR_ROUTES.workspaces)).status).toBe(401);
    expect((await signIn("bob")).headers.location).toBe(REFUSED);
    // Nor does a session open anything that is there beside a grant that is not: one written as
    // the grant was being taken away.
    const db = controlDrizzleOf(deployment.control);
    const [revoked] = await db
      .select({ id: operators.id })
      .from(operators)
      .where(eq(operators.login, "bob"));
    const now = new Date();
    await db.insert(operatorSessions).values({
      operatorId: revoked?.id ?? "",
      tokenHash: "e".repeat(64),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60_000),
    });
    expect(await findOperatorSession(deployment.control, "e".repeat(64), now)).toBeUndefined();
    // And one who signs out is out, with the same cookie still in their hands.
    const again = await signIn("alice");
    const out = asOperator(cookieOf(again, COOKIE));
    expect((await out.post(OPERATOR_ROUTES.signOut)).status).toBe(204);
    expect((await out.get(OPERATOR_ROUTES.workspaces)).status).toBe(401);
    expect((await alice.get(OPERATOR_ROUTES.workspaces)).status).toBe(200);
  });
});

describe("the operator's routes, for anybody else", () => {
  const paths = [
    OPERATOR_ROUTES.workspaces,
    OPERATOR_ROUTES.invitations,
    OPERATOR_ROUTES.record,
    operatorWorkspacePath("acme"),
    operatorWorkspacePath("acme", "figures"),
    operatorWorkspacePath("nobody-has-this"),
    "/operator/v1/there-is-no-such-thing",
  ];

  it("answer nobody, a member's token and an administrator of a workspace the same", async () => {
    const [acme] = deployment.workspaces;
    const nobody: readonly Readonly<Record<string, string>>[] = [
      {},
      { cookie: `${COOKIE}=cns_o_${"x".repeat(43)}` },
      { cookie: "__Host-console_session=cns_s_made-up" },
      // The workspace's own administrator, by a token and by the cookie its session would be.
      { authorization: `Bearer ${ada}` },
      { cookie: `${COOKIE}=${ada}` },
    ];
    for (const path of paths) {
      const answers = new Set<string>();
      for (const headers of nobody) {
        const answered = await serving.ask(FRONT, path, { headers });
        answers.add(`${answered.status} ${answered.text}`);
      }
      expect([...answers], path).toEqual([
        '401 {"error":{"code":"operator.required","message":"Sign in as an operator of the deployment."}}',
      ]);
    }
    // At a workspace's own host there is no such route, whoever asks: its own page is at every
    // address it has nothing else at.
    const known: readonly Readonly<Record<string, string>>[] = [
      { authorization: `Bearer ${ada}` },
      { cookie: aliceCookie },
    ];
    for (const headers of known) {
      const there = await serving.ask(acme?.host ?? "", OPERATOR_ROUTES.workspaces, { headers });
      expect(there.text).toBe(PAGE.workspace);
    }
  });

  it("take no change that did not come from the front door's own pages", async () => {
    for (const origin of [
      undefined,
      "null",
      "https://acme.console.example.com",
      `${ORIGIN}.evil`,
    ]) {
      const answered = await serving.ask(FRONT, operatorWorkspacePath("acme", "limits"), {
        method: "PUT",
        headers: {
          cookie: aliceCookie,
          "content-type": "application/json",
          ...(origin === undefined ? {} : { origin }),
        },
        body: JSON.stringify({
          workspace: deployment.workspaces[0]?.id,
          set: "large",
          bounds: {},
          until: null,
        }),
      });
      expect(answered.status).toBe(403);
      expect(codeOf(answered)).toBe("auth.forbidden_origin");
    }
  });

  it("and an operator is nobody at a workspace", async () => {
    const host = deployment.workspaces[0]?.host ?? "";
    const me = await serving.ask(host, REST_ROUTES.me, { headers: { cookie: aliceCookie } });
    expect(me.json()).toMatchObject({ person: null });
    // Not even with the operator's token in the place of the workspace's own session.
    const token = aliceCookie.slice(aliceCookie.indexOf("=") + 1);
    const taken: readonly Readonly<Record<string, string>>[] = [
      { cookie: `__Host-console_session=${token}` },
      { authorization: `Bearer ${token}` },
    ];
    for (const headers of taken) {
      const projects = await serving.ask(host, REST_ROUTES.projects, { headers });
      expect(projects.status).toBe(401);
    }
  });
});

describe("what an operator is answered", () => {
  it("is how a workspace stands and its numbers, and no word anybody wrote in it", async () => {
    const list = operatorWorkspacesSchema.parse(
      (await alice.get(OPERATOR_ROUTES.workspaces)).json(),
    );
    expect(list).toMatchObject({
      total: list.items.length,
      hostPattern: "{label}.console.example.com",
      sets: [
        { name: "default", bounds: { people: 5 } },
        { name: "large", bounds: { people: 50 } },
      ],
    });
    expect(list.items.find((one) => one.slug === "acme")).toMatchObject({
      host: "acme.console.example.com",
      url: "https://acme.console.example.com",
      state: "active",
      making: null,
      limits: { set: "default", known: true, held: { people: 5 }, own: null },
      schema: { current: true },
    });
    const figures = operatorFiguresSchema.parse(
      (await alice.get(operatorWorkspacePath("acme", "figures"))).json(),
    );
    expect(figures).toMatchObject({
      served: "served",
      held: { projects: 1, people: 1, agentAccounts: 0, plugins: 0 },
      runners: [],
      troubles: [],
    });

    const read = [
      OPERATOR_ROUTES.workspaces,
      `${OPERATOR_ROUTES.workspaces}?q=acme`,
      operatorWorkspacePath("acme"),
      operatorWorkspacePath("acme", "figures"),
      OPERATOR_ROUTES.invitations,
      OPERATOR_ROUTES.record,
      `${OPERATOR_ROUTES.record}?workspace=acme`,
    ];
    /** The answer in whole, its headers too: what nobody reads on a page is read all the same. */
    const wordless = (path: string, { headers, text }: Answered): void => {
      const said = `${JSON.stringify(headers)} ${text}`;
      for (const word of WRITTEN) {
        // The workspace's first administrator is the operator's own word, written by none of these.
        // A word by itself: the hexadecimal digits of an id may spell a short one.
        expect(new RegExp(`\\b${word}\\b`).test(said), `${path} says ${word}`).toBe(false);
      }
      expect(said, path).not.toMatch(/sealed|postgres:|cns_[a-z]_/i);
    };
    for (const path of read) {
      const answered = await alice.get(path);
      expect(answered.status, path).toBe(200);
      wordless(path, answered);
    }
    // Nor does what answers a change, one that changes nothing here and one that is refused.
    const { id: workspace, name, host } = await shownAt("acme");
    for (const [part, body] of [
      ["name", { workspace, from: name, name }],
      ["host", { workspace, from: host, host }],
      ["standing", { workspace, from: "active", state: "active" }],
      ["limits", { workspace, set: "vast", bounds: {}, until: null }],
      ["administrators", { workspace, administrator: "not a login" }],
    ] as const) {
      const path = operatorWorkspacePath("acme", part);
      wordless(path, await (part === "administrators" ? alice.post : alice.put)(path, body));
    }
    // Nor what the process says of itself, which an operator reads as well.
    const logged = JSON.stringify(serving.lines);
    for (const word of WRITTEN.filter((one) => one.includes(" "))) {
      expect(logged.includes(word), `the log says ${word}`).toBe(false);
    }
    for (const path of [
      `${OPERATOR_ROUTES.workspaces}?offset=-1`,
      `${OPERATOR_ROUTES.workspaces}?q=${"a".repeat(101)}`,
      `${OPERATOR_ROUTES.record}?before=1`,
      `${OPERATOR_ROUTES.record}?workspace=No%20Such`,
    ]) {
      expect(codeOf(await alice.get(path)), path).toBe("request.invalid");
    }
  });
});

describe("what an operator changes", () => {
  it("is a workspace's limits, said whole and written down with what they were", async () => {
    const path = operatorWorkspacePath("acme", "limits");
    const { id: workspace, limits } = await shownAt("acme");
    const set = await alice.put(path, {
      workspace,
      from: limits.mark,
      set: "large",
      bounds: { people: 80 },
      until: "2031-03-31",
    });
    expect(set.status, set.text).toBe(200);
    const held = operatorOneWorkspaceSchema.parse(set.json()).workspace.limits;
    expect(held).toEqual({
      mark: expect.stringMatching(/^[0-9a-f]{32}$/),
      set: "large",
      known: true,
      held: expect.objectContaining({ people: 80 }),
      own: {
        bounds: { people: 80 },
        until: "2031-04-01T00:00:00.000Z",
        ended: false,
        unread: [],
      },
    });
    expect(held.mark).not.toBe(limits.mark);
    const [act] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(act).toMatchObject({
      act: "workspace limits",
      operator: "Alice",
      workspace: "acme",
      outcome: "done",
      detail: { before: "default", after: "large people=80 until 2031-04-01T00:00:00.000Z" },
    });
    for (const [body, code] of [
      [{ set: "vast", bounds: {}, until: null }, "workspace.set_unknown"],
      [{ set: "large", bounds: { hives: 3 }, until: null }, "workspace.bound_invalid"],
      [{ set: "large", bounds: { people: 3 }, until: "2020-01-01" }, "workspace.end_past"],
      [{ set: "large", bounds: {}, until: "2031-03-31" }, "workspace.end_of_nothing"],
      [{ set: "large", bounds: {}, until: 5 }, "request.invalid"],
    ] as const) {
      const refused = await alice.put(path, { workspace, from: held.mark, ...body });
      expect(refused.status).toBe(400);
      expect(codeOf(refused)).toBe(code);
    }
    const back = await alice.put(path, {
      workspace,
      from: held.mark,
      set: "default",
      bounds: {},
      until: null,
    });
    expect(operatorOneWorkspaceSchema.parse(back.json()).workspace.limits).toMatchObject({
      set: "default",
      own: null,
    });
  });

  it("is no workspace's limits over those a colleague gave it since the page was drawn", async () => {
    const path = operatorWorkspacePath("acme", "limits");
    const { id: workspace, limits } = await shownAt("acme");
    const asked = (people: number, from = limits.mark) =>
      alice.put(path, { workspace, from, set: "default", bounds: { people }, until: null });
    // Three of the same page at once: one is done, and the other two were of what is no more.
    const answers = await Promise.all([20, 30, 10].map((people) => asked(people)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    for (const answer of answers.filter(({ status }) => status === 409)) {
      expect(codeOf(answer)).toBe("workspace.changed_meanwhile");
    }
    const after = (await shownAt("acme")).limits;
    expect(
      answers.flatMap((answer) =>
        answer.status === 200
          ? [operatorOneWorkspaceSchema.parse(answer.json()).workspace.limits]
          : [],
      ),
    ).toEqual([after]);
    expect(
      codeOf(await alice.put(path, { workspace, set: "default", bounds: {}, until: null })),
    ).toBe("request.invalid");
    expect((await asked(12, after.mark)).status).toBe(200);
    await setWorkspaceLimits(deployment.control, workspace, { limits: null });
  });

  it("is limits said whole of what the page was shown, and of nothing it was not", async () => {
    const path = operatorWorkspacePath("acme", "limits");
    const { id: workspace } = await shownAt("acme");
    const { control } = deployment;
    const until = new Date("2099-04-01T00:00:00.000Z");
    const rowOf = async () => await findWorkspaceRow(control, { slug: "acme" });
    const save = async (over: object) => {
      const { limits } = await shownAt("acme");
      const answered = await alice.put(path, {
        workspace,
        from: limits.mark,
        set: limits.set,
        bounds: limits.own?.ended === false ? limits.own.bounds : {},
        until: limits.own?.ended === false ? limits.own.until : null,
        ...over,
      });
      expect(answered.status, answered.text).toBe(200);
    };
    // A bound of a later image outlives a save of an earlier one, which says that there is one.
    await setWorkspaceLimits(control, workspace, {
      limits: { people: 80, laterBound: 3 },
      limitsUntil: until,
    });
    expect((await shownAt("acme")).limits.own).toEqual({
      bounds: { people: 80 },
      until: until.toISOString(),
      ended: false,
      unread: ["laterBound"],
    });
    await save({ set: "large" });
    expect(await rowOf()).toMatchObject({
      limitSet: "large",
      limits: { people: 80, laterBound: 3 },
      limitsUntil: until,
    });
    // Where it is all there is, the end is of it.
    await save({ bounds: {} });
    expect((await shownAt("acme")).limits.own).toMatchObject({
      bounds: {},
      unread: ["laterBound"],
    });
    await save({ set: "default" });
    expect(await rowOf()).toMatchObject({
      limitSet: null,
      limits: { laterBound: 3 },
      limitsUntil: until,
    });
    // A set the deployment names no more is no word against what else is changed.
    await setWorkspaceLimits(control, workspace, { limitSet: "gone", limits: null });
    await setWorkspaceLimits(control, workspace, { limitsUntil: null });
    await save({ bounds: { people: 9 } });
    expect(await rowOf()).toMatchObject({ limitSet: "gone", limits: { people: 9 } });
    // Bounds that are over are said to be, and a save of anything else leaves none of them behind.
    await setWorkspaceLimits(control, workspace, {
      limits: { people: 80, laterBound: 3 },
      limitsUntil: new Date("2020-01-01T00:00:00.000Z"),
    });
    expect((await shownAt("acme")).limits.own).toMatchObject({ ended: true });
    await save({ set: "default" });
    expect(await rowOf()).toMatchObject({ limitSet: null, limits: null, limitsUntil: null });
  });

  it("is who administers one, by a login said in no record", async () => {
    const path = operatorWorkspacePath("acme", "administrators");
    const { id: workspace } = await shownAt("acme");
    expect(
      (await alice.post(path, { workspace, administrator: "grace-of-the-orchard" })).status,
    ).toBe(204);
    const record = await alice.get(OPERATOR_ROUTES.record);
    expect(operatorRecordSchema.parse(record.json()).items[0]).toMatchObject({
      act: "admin grant",
      operator: "Alice",
      workspace: "acme",
      outcome: "done",
    });
    expect(record.text).not.toContain("grace-of-the-orchard");
    const listed = await admin("list", "--workspace", "acme");
    expect(JSON.stringify(listed)).toContain("grace-of-the-orchard");
    expect(codeOf(await alice.post(path, { workspace, administrator: "not a login" }))).toBe(
      "workspace.login_invalid",
    );
    expect(codeOf(await alice.post(path, { workspace, administrator: "grace@example.com" }))).toBe(
      "workspace.login_git_host_only",
    );
    expect((await alice.post(operatorWorkspacePath("nobody"), { administrator: "x" })).status).toBe(
      404,
    );
  });

  it("is at the server, too, nobody by a login at a provider people do not sign in through", async () => {
    const said =
      "grace@example.com is an address at Google, and people sign in at the git host alone here (GOOGLE_CLIENT_ID is not set): say a login there";
    for (const words of [
      ["grant", "grace@example.com", "--workspace", "acme"],
      ["workspace", "new", "nobodys", "grace@example.com"],
      ["operator", "grant", "grace@example.com"],
    ]) {
      expect(await admin(...words), words.join(" ")).toEqual({ said, refused: true });
    }
    expect((await alice.get(operatorWorkspacePath("nobodys"))).status).toBe(404);
    expect(JSON.stringify(await admin("operator", "list"))).not.toContain("grace");
    expect(JSON.stringify(await admin("list", "--workspace", "acme"))).not.toContain(
      "grace@example.com",
    );
    // What was granted before the deployment stopped offering a provider can still be taken back.
    for (const words of [
      ["revoke", "grace@example.com", "--workspace", "acme"],
      ["operator", "revoke", "grace@example.com"],
    ]) {
      expect(JSON.stringify(await admin(...words)), words.join(" ")).not.toContain(
        "GOOGLE_CLIENT_ID",
      );
    }
  });

  it("is a new workspace, made while they watch, and its address", async () => {
    const asked = { slug: "globex", name: "Globex", administrator: "bob" };
    for (const [over, code] of [
      [{ slug: "Not A Slug" }, "workspace.slug_invalid"],
      [{ slug: "acme" }, "workspace.slug_taken"],
      [{ administrator: "a b" }, "workspace.login_invalid"],
      [{ administrator: "bob@example.com" }, "workspace.login_git_host_only"],
      [{ host: "acme.console.example.com" }, "workspace.host_taken"],
      [{ host: FRONT }, "workspace.host_front"],
      [{ host: "203.0.113.7" }, "workspace.host_invalid"],
    ] as const) {
      const refused = await alice.post(OPERATOR_ROUTES.workspaces, { ...asked, ...over });
      expect(codeOf(refused)).toBe(code);
    }
    const begun = await alice.post(OPERATOR_ROUTES.workspaces, asked);
    expect(begun.status, begun.text).toBe(202);
    expect(operatorOneWorkspaceSchema.parse(begun.json()).workspace).toMatchObject({
      slug: "globex",
      host: "globex.console.example.com",
      state: "making",
      making: { stopped: false },
    });
    // A second asking while it goes on makes no second one.
    expect((await alice.get(operatorWorkspacePath("globex", "figures"))).status).toBe(404);
    const steps = new Set<string>();
    await vi.waitFor(async () => {
      const { workspace } = operatorOneWorkspaceSchema.parse(
        (await alice.get(operatorWorkspacePath("globex"))).json(),
      );
      steps.add(workspace.making?.step ?? "made");
      expect(workspace.making?.stopped ?? false).toBe(false);
      expect(workspace).toMatchObject({ state: "active", making: null });
    }, WAIT);
    expect([...steps].at(-1)).toBe("made");
    const [act] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(act).toMatchObject({ act: "workspace new", operator: "Alice", outcome: "done" });
    expect(JSON.stringify(act)).not.toContain("bob");
    // Its numbers are its own, though another's were read a moment ago and are kept for a while.
    const heldAt = async (slug: string) =>
      operatorFiguresSchema.parse((await alice.get(operatorWorkspacePath(slug, "figures"))).json())
        .held;
    expect(await heldAt("acme")).toMatchObject({ projects: 1 });
    expect(await heldAt("globex")).toMatchObject({ projects: 0 });
    // It is served at its address, and at its next one once that is changed.
    await vi.waitFor(async () => {
      const there = await serving.ask("globex.console.example.com", REST_ROUTES.me);
      expect(there.status).toBe(200);
    }, WAIT);
    const path = operatorWorkspacePath("globex", "host");
    const { id: workspace, name: was, host: from } = await shownAt("globex");
    expect(
      codeOf(await alice.put(path, { workspace, from, host: "acme.console.example.com" })),
    ).toBe("workspace.host_taken");
    const moved = await alice.put(path, { workspace, from, host: "team.example.org" });
    expect(operatorOneWorkspaceSchema.parse(moved.json()).workspace.host).toBe("team.example.org");
    await vi.waitFor(async () => {
      expect((await serving.ask("team.example.org", REST_ROUTES.me)).status).toBe(200);
      expect((await serving.ask("globex.console.example.com", REST_ROUTES.me)).status).toBe(404);
    }, WAIT);
    const [host] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(host).toMatchObject({
      act: "workspace host",
      detail: { before: "globex.console.example.com", after: "team.example.org" },
    });
    // And is called what its operator says, on its own pages too.
    const called = operatorWorkspacePath("globex", "name");
    expect(codeOf(await alice.put(called, { workspace, from: was, name: " " }))).toBe(
      "request.invalid",
    );
    const renamed = await alice.put(called, { workspace, from: was, name: " Globex Works " });
    expect(operatorOneWorkspaceSchema.parse(renamed.json()).workspace.name).toBe("Globex Works");
    await vi.waitFor(async () => {
      const there = await serving.ask("team.example.org", REST_ROUTES.me);
      expect(restMeSchema.parse(there.json()).workspace.name).toBe("Globex Works");
    }, WAIT);
    const [name] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(name).toMatchObject({
      act: "workspace name",
      detail: { slug: "globex", after: "Globex Works" },
    });
    // A page that shows what it was before writes over neither: somebody else changed it since.
    for (const [part, body] of [
      ["name", { workspace, from: was, name: "Globex Again" }],
      ["host", { workspace, from, host: "again.example.org" }],
    ] as const) {
      expect(codeOf(await alice.put(operatorWorkspacePath("globex", part), body)), part).toBe(
        "workspace.changed_meanwhile",
      );
    }
    expect(await shownAt("globex")).toMatchObject({
      name: "Globex Works",
      host: "team.example.org",
    });
  }, 180_000);

  it("is called something else by its own administrator too, which the record says of nobody by name", async () => {
    const row = await findWorkspaceRow(deployment.control, { slug: "globex" });
    if (row === undefined) {
      throw new Error("globex was not made");
    }
    const theirs = await tokenIn(deployment, row, "bob");
    const call = (from: string, to: string) =>
      serving.ask(row.host, REST_ROUTES.workspace, {
        method: "PATCH",
        headers: { authorization: `Bearer ${theirs}`, "content-type": "application/json" },
        body: JSON.stringify({ name: { from, to } }),
      });
    const built = () =>
      serving.lines.filter(
        (line) => line.workspace === row.id && line.msg === "a workspace's unit is built",
      ).length;
    await serving.ask(row.host, REST_ROUTES.me);
    const before = built();
    expect((await call("Globex Works", "Globex Harbor")).status).toBe(200);
    // The deployment's own list follows, and the workspace is served under it from then on.
    expect((await shownAt("globex")).name).toBe("Globex Harbor");
    await vi.waitFor(async () => {
      const there = await serving.ask(row.host, REST_ROUTES.me);
      expect(restMeSchema.parse(there.json()).workspace.name).toBe("Globex Harbor");
      expect(built()).toBeGreaterThan(before);
    }, WAIT);
    const [act] = await readOperatorActs(deployment.control, { limit: 1 });
    expect(act).toMatchObject({
      operator: null,
      act: "workspace name",
      workspace: "globex",
      detail: {
        slug: "globex",
        before: "Globex Works",
        after: "Globex Harbor",
        administrator: true,
      },
    });
    expect(JSON.stringify(act)).not.toContain("bob");

    // An operator and an administrator who change it at once are told as two operators are: a
    // name the operator gave a moment ago is not overwritten by one who read the name before.
    const { id: workspace } = await shownAt("globex");
    const operators = operatorWorkspacePath("globex", "name");
    expect(
      codeOf(await alice.put(operators, { workspace, from: "Globex Works", name: "Globex One" })),
    ).toBe("workspace.changed_meanwhile");
    expect(
      (await alice.put(operators, { workspace, from: "Globex Harbor", name: "Globex One" })).status,
    ).toBe(200);
    expect(codeOf(await call("Globex Harbor", "Globex Two"))).toBe("workspace.changed_meanwhile");
    expect((await shownAt("globex")).name).toBe("Globex One");
    await vi.waitFor(async () => {
      const there = await serving.ask(row.host, REST_ROUTES.me);
      expect(restMeSchema.parse(there.json()).workspace.name).toBe("Globex One");
    }, WAIT);
  }, 180_000);

  it("is the workspace the page showed, and never the next one of its short name", async () => {
    await deployment.make("fig", { name: "The first Fig" });
    const first = await shownAt("fig");
    // It is deleted at the server, and somebody else makes theirs under the short name that is free again.
    await admin("workspace", "close", "fig");
    expect(await admin("workspace", "delete", "fig", "--confirm", "fig", "--now")).toMatchObject({
      refused: false,
    });
    expect(await findWorkspaceRow(deployment.control, { slug: "fig" })).toBeUndefined();
    await deployment.make("fig", { name: "Somebody else's Fig" });
    const second = await shownAt("fig");
    expect(second.id).not.toBe(first.id);

    // Alice's page shows the first one still: whatever it asks is of that one, and is refused.
    const { id: workspace, name, host } = first;
    for (const [part, body] of [
      ["administrators", { workspace, administrator: "carol" }],
      ["limits", { workspace, from: first.limits.mark, set: "large", bounds: {}, until: null }],
      ["standing", { workspace, from: "active", state: "suspended" }],
      ["standing", { workspace, from: "active", state: "closed" }],
      ["name", { workspace, from: name, name: "Alice's Fig" }],
      // Nor where both are called the same: it is the id that says which one is meant.
      ["name", { workspace, from: second.name, name: "Alice's Fig" }],
      ["host", { workspace, from: host, host: "figs.example.org" }],
    ] as const) {
      const path = operatorWorkspacePath("fig", part);
      const ask = part === "administrators" ? alice.post : alice.put;
      const answered = await ask(path, body);
      expect(answered.status, part).toBe(409);
      expect(codeOf(answered), part).toBe("workspace.changed_meanwhile");
      const { workspace: _left, ...unnamed } = body;
      const nameless = await ask(path, unnamed);
      expect(codeOf(nameless), `${part}, of no workspace`).toBe("request.invalid");
    }
    expect(await shownAt("fig")).toEqual(second);
    expect(JSON.stringify(await admin("list", "--workspace", "fig"))).not.toContain("carol");
    // Nor is one that somebody closed meanwhile opened by a page that shows it suspended.
    const standing = operatorWorkspacePath("fig", "standing");
    await admin("workspace", "close", "fig");
    expect(
      codeOf(
        await alice.put(standing, { workspace: second.id, from: "suspended", state: "active" }),
      ),
    ).toBe("workspace.changed_meanwhile");
    expect(await shownAt("fig")).toMatchObject({ state: "closed" });
  }, 180_000);

  it("waits a while for another making, says that there is one, and leaves no line of what never began", async () => {
    const { control, config } = deployment;
    const lastLine = async () => (await readOperatorActs(control, { limit: 1 }))[0]?.id;
    const written = await lastLine();
    const held = await holdMakingLock(config.control.url, { waitMs: 60_000 });
    if ("holder" in held) {
      throw new Error("the lock was not free");
    }
    try {
      const made = await alice.post(OPERATOR_ROUTES.workspaces, {
        slug: "ivy",
        administrator: "bob",
      });
      expect(made.status).toBe(409);
      expect(codeOf(made)).toBe("workspace.another_under_way");
    } finally {
      await held.release();
    }
    expect(await lastLine()).toBe(written);
  }, 60_000);

  it("is not said to go on while the work that goes on is another workspace's", async () => {
    const { control, config } = deployment;
    await deployment.make("oak", { name: "Oak" });
    await deployment.make("ash", { name: "Ash" });
    const [oak, ash, acme] = [await shownAt("oak"), await shownAt("ash"), await shownAt("acme")];
    // One whose making, and one whose taking away, ended with the process that was at it.
    await setWorkspaceState(control, oak.id, "making");
    await setWorkspaceState(control, ash.id, "deleting");
    const stand = async () => {
      const list = operatorWorkspacesSchema.parse(
        (await alice.get(OPERATOR_ROUTES.workspaces)).json(),
      );
      const [one, other] = [oak, ash].map(({ slug }) =>
        list.items.find((item) => item.slug === slug),
      );
      const alone = {
        making: (await shownAt("oak")).making,
        removing: (await shownAt("ash")).removing,
      };
      expect({ making: one?.making, removing: other?.removing }).toEqual(alone);
      return [alone.making?.stopped, alone.removing?.stopped];
    };
    expect(await stand()).toEqual([true, true]);
    const held = await holdMakingLock(config.control.url, { waitMs: 60_000 });
    if ("holder" in held) {
      throw new Error("the lock was not free");
    }
    try {
      // It has not said at which it is, as one of a version before this never does: it may be either.
      expect(await stand()).toEqual([false, false]);
      await held.isAt(acme.id);
      expect(await stand()).toEqual([true, true]);
      await held.isAt(ash.id);
      expect(await stand()).toEqual([true, false]);
    } finally {
      await held.release();
    }
    expect(await stand()).toEqual([true, true]);
    await setWorkspaceState(control, oak.id, "active");
    await setWorkspaceState(control, ash.id, "active");
  }, 180_000);

  it("goes on with a workspace half made only where the page showed that one", async () => {
    await deployment.make("elm", { name: "Elm" });
    const { id } = await shownAt("elm");
    await setWorkspaceState(deployment.control, id, "making");
    const asked = { slug: "elm", name: "Elm", administrator: "bob" };
    // A new one of that short name is none to go on with, whoever began the one that has it.
    expect(codeOf(await alice.post(OPERATOR_ROUTES.workspaces, asked))).toBe(
      "workspace.slug_taken",
    );
    const another = await newWorkspaceId(deployment.control);
    expect(
      codeOf(await alice.post(OPERATOR_ROUTES.workspaces, { ...asked, goesOnWith: another })),
    ).toBe("workspace.changed_meanwhile");
    expect(await shownAt("elm")).toMatchObject({ id, making: { stopped: true } });
    const goesOn = await alice.post(OPERATOR_ROUTES.workspaces, { ...asked, goesOnWith: id });
    expect(goesOn.status, goesOn.text).toBe(202);
    await vi.waitFor(async () => {
      expect(await shownAt("elm")).toMatchObject({ id, state: "active" });
    }, WAIT);
    // Made meanwhile, there is nothing to go on with.
    expect(codeOf(await alice.post(OPERATOR_ROUTES.workspaces, { ...asked, goesOnWith: id }))).toBe(
      "workspace.changed_meanwhile",
    );
  }, 180_000);

  it("is suspended, closed and opened again as it was, and deleted by nothing here", async () => {
    await deployment.make("birch", { name: "Birch Studio" });
    const { id: workspace } = await shownAt("birch");
    const at = "birch.console.example.com";
    const path = operatorWorkspacePath("birch", "standing");
    const standing = async (from: string, state: string) =>
      operatorOneWorkspaceSchema.parse((await alice.put(path, { workspace, from, state })).json())
        .workspace;
    expect(await standing("active", "suspended")).toMatchObject({
      state: "suspended",
      closed: null,
    });
    // What it already is refuses nothing: two operators who press at once are both right.
    expect(await standing("active", "suspended")).toMatchObject({ state: "suspended" });
    expect(await standing("suspended", "active")).toMatchObject({ state: "active" });
    for (const state of ["deleting", "making"]) {
      expect(codeOf(await alice.put(path, { workspace, from: "active", state }))).toBe(
        "request.invalid",
      );
    }
    await vi.waitFor(async () => {
      expect((await serving.ask(at, REST_ROUTES.me)).status).toBe(200);
    }, WAIT);

    // Closed: since now, and to be deleted in thirty days at the earliest.
    const { state, closed } = await standing("active", "closed");
    expect(state).toBe("closed");
    const [since, deletableAt] = [closed?.since, closed?.deletableAt].map((one) =>
      Date.parse(one ?? ""),
    );
    expect(Math.abs(Date.now() - (since ?? 0))).toBeLessThan(60_000);
    expect((deletableAt ?? 0) - (since ?? 0)).toBe(WORKSPACE_CLOSED_DAYS * 86_400_000);
    expect(closed?.deletable).toBe(false);
    // Said again it is closed since then, and not since now.
    expect((await standing("active", "closed")).closed).toEqual(closed);
    await vi.waitFor(async () => {
      const there = await serving.ask(at, REST_ROUTES.me);
      expect([there.status, codeOf(there)]).toEqual([403, "workspace.closed"]);
    }, WAIT);
    // It keeps its numbers for whoever looks after it, its name and its host; nobody is named in it.
    expect(
      operatorFiguresSchema.parse(
        (await alice.get(operatorWorkspacePath("birch", "figures"))).json(),
      ).held,
    ).toMatchObject({ projects: 0 });
    for (const [part, body] of [
      ["name", { workspace, from: "Birch Studio", name: "Another" }],
      ["host", { workspace, from: at, host: "birch.example.org" }],
      ["administrators", { workspace, administrator: "carol" }],
    ] as const) {
      const ask = part === "administrators" ? alice.post : alice.put;
      expect(codeOf(await ask(operatorWorkspacePath("birch", part), body)), part).toBe(
        "workspace.not_served",
      );
    }
    // No page and no route deletes one, closed or not, however it is asked.
    const asShown = { workspace, from: "closed", confirm: "birch" };
    for (const ask of [
      alice.post(`${operatorWorkspacePath("birch")}/removal`, asShown),
      alice.post(operatorWorkspacePath("birch"), asShown),
      serving.ask(FRONT, operatorWorkspacePath("birch"), {
        method: "DELETE",
        headers: { cookie: aliceCookie, origin: ORIGIN },
      }),
    ]) {
      expect((await ask).status).toBe(404);
    }
    // Its time is taken out of its own database before it is served (ADR-0407): not while that is away.
    const { databaseName } = (await findWorkspaceRow(deployment.control, { slug: "birch" })) ?? {};
    await deployment.admin.query(`alter role "${databaseName}" nologin`);
    try {
      const kept = await alice.put(path, { workspace, from: "closed", state: "active" });
      expect([kept.status, codeOf(kept)]).toEqual([503, "workspace.unavailable"]);
    } finally {
      await deployment.admin.query(`alter role "${databaseName}" login`);
    }
    expect(await shownAt("birch")).toMatchObject({ state: "closed", closed });
    // Nor by a second word while the first is at it, which holds the row until it is through.
    await controlDrizzleOf(deployment.control).transaction(async (tx) => {
      await tx
        .select({ id: controlWorkspaces.id })
        .from(controlWorkspaces)
        .where(eq(controlWorkspaces.id, workspace))
        .for("update");
      const second = await alice.put(path, { workspace, from: "closed", state: "active" });
      expect([second.status, codeOf(second)]).toEqual([409, "workspace.being_opened"]);
    });
    expect(await standing("closed", "active")).toMatchObject({
      state: "active",
      closed: null,
      name: "Birch Studio",
      host: at,
    });
    await vi.waitFor(async () => {
      expect((await serving.ask(at, REST_ROUTES.me)).status).toBe(200);
    }, WAIT);

    const acts = await readOperatorActs(deployment.control, { limit: 8 });
    expect(acts.map(({ act, operator, outcome }) => [act, operator, outcome])).toEqual([
      ["workspace resume", "Alice", "done"],
      ["workspace resume", "Alice", "refused"],
      ["workspace resume", "Alice", "refused"],
      ["workspace close", "Alice", "done"],
      ["workspace close", "Alice", "done"],
      ["workspace resume", "Alice", "done"],
      ["workspace suspend", "Alice", "done"],
      ["workspace suspend", "Alice", "done"],
    ]);
  }, 180_000);

  it("leaves a console that is taken in to the words at the server, and gives it up when asked", async () => {
    const { control } = deployment;
    // Its database is not at the server, as before anything of it was handed over.
    const dogwood = async () => {
      const id = await newWorkspaceId(control);
      return {
        id,
        slug: "dogwood",
        name: "Dogwood",
        host: "dogwood.example.org",
        databaseName: `cw_${randomBytes(8).toString("hex")}`,
        databasePasswordSealed: "v1.fixture",
        secretSealed: "v1.fixture",
        blobPrefix: `w/${id}/`,
        adopted: { from: "a_console_of_its_own", secretPreviousSealed: "v1.fixture" },
        now: new Date(),
      };
    };
    expect(await insertWorkspaceRow(control, await dogwood())).toBe("inserted");
    const one = operatorOneWorkspaceSchema.parse(
      (await alice.get(operatorWorkspacePath("dogwood"))).json(),
    ).workspace;
    expect(one).toMatchObject({
      state: "making",
      making: null,
      takingIn: "admin workspace adopt dogwood --host dogwood.example.org",
    });
    // A making from a page would give it a database beside the one it came with.
    const made = await alice.post(OPERATOR_ROUTES.workspaces, {
      goesOnWith: one.id,
      slug: "dogwood",
      host: "dogwood.example.org",
      administrator: "alice",
    });
    expect(codeOf(made)).toBe("workspace.not_made");
    // The page says that the log has why, and the log has.
    expect(serving.lines.map((line) => String(line.said))).toContainEqual(
      expect.stringContaining("dogwood is half taken in"),
    );
    const giveUp = async () => {
      expect(await admin("workspace", "delete", "dogwood", "--confirm", "dogwood")).toMatchObject({
        refused: false,
      });
      expect((await alice.get(operatorWorkspacePath("dogwood"))).status).toBe(404);
    };
    await giveUp();

    // What was done to it is said of it still, and of no other that is called so afterwards.
    const ofDogwood = async () =>
      operatorRecordSchema
        .parse((await alice.get(OPERATOR_ROUTES.record)).json())
        .items.filter((act) => act.workspace === "dogwood")
        .map((act) => [act.act, act.stands]);
    const acts = [
      ["workspace delete", false],
      ["workspace new", false],
    ];
    expect(await ofDogwood()).toEqual(acts);
    expect(await insertWorkspaceRow(control, await dogwood())).toBe("inserted");
    expect(await ofDogwood()).toEqual(acts);
    await giveUp();
  }, 60_000);

  it("says that a taking away stopped, which the words at the server go on with", async () => {
    await deployment.make("cedar", { name: "Cedar Works" });
    const row = await findWorkspaceRow(deployment.control, { slug: "cedar" });
    await setWorkspaceState(deployment.control, row?.id ?? "", "deleting");
    const one = operatorOneWorkspaceSchema.parse(
      (await alice.get(operatorWorkspacePath("cedar"))).json(),
    ).workspace;
    expect(one).toMatchObject({ state: "deleting", removing: { stopped: true, why: null } });
    expect(await admin("workspace", "delete", "cedar", "--confirm", "cedar")).toMatchObject({
      refused: false,
    });
    expect((await alice.get(operatorWorkspacePath("cedar"))).status).toBe(404);
  }, 180_000);
});
