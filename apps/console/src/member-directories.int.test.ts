import {
  AUTH_ROUTES,
  REST_ROUTES,
  restMemberDirectoriesSchema,
  restMeSchema,
  restNotificationsSchema,
  SIGN_IN_PARAM,
} from "@skillcdn/console/api";
import { and, desc, eq, inArray } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSecrets } from "./auth/secrets.js";
import { drizzleOf } from "./db/client.js";
import { events, memberDirectories, notifications, people, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { WorkspaceDirectorySync } from "./jobs/directory-sync.js";
import { OrganizationSync } from "./jobs/organization-sync.js";
import { apiOf } from "./testing/api.js";
import { createFixtureDirectory, FIXTURE_DIRECTORY_URL } from "./testing/fixture-directory.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { cookieOf, createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// How who is in is read (ADR-0242, ADR-0243): the Workspace's directory at Google connected by
// an administrator through Google's page and the address registered for signing in, read on a
// schedule so that who is suspended or gone is out, and the administrators told when the
// organization or the directory is not read for hours. On a database of its own, with the
// worker's passes run by hand on a clock the test moves.

const SECRET = "a secret of the directory's tests, long enough to be one";
const HOUR = 60 * 60_000;

let testDatabase: TestDatabase;
let h: Harness;
let wakes: BoardWakes;
let sync: WorkspaceDirectorySync;
let organizationSync: OrganizationSync;
let alice: string;
let bob: string;
let dave: string;
let miraId: string;
let aliceId: string;
let daveId: string;
let workspaceId: string;
let now = new Date("2026-12-14T09:00:00.000Z");
/** What the readings run by hand warned of. */
const warned: { readonly msg: string }[] = [];
const directory = createFixtureDirectory();
const google = createFixtureProvider("google");
const organization = createFixtureOrganization({ Alice: "1001", bob: "1002" });
const db = () => drizzleOf(testDatabase.database);

const get = (cookie: string, path: string, headers: Record<string, string> = {}) =>
  h.request(path, { headers: { cookie, ...headers } });
const send = (cookie: string, method: string, path: string, headers: Record<string, string> = {}) =>
  h.request(path, { method, headers: { cookie, origin: SIGN_IN_URL, ...headers } });
const directories = async (cookie: string) =>
  restMemberDirectoriesSchema.parse(
    await (await get(cookie, REST_ROUTES.workspaceDirectory)).json(),
  );
const idOf = async (cookie: string) =>
  restMeSchema.parse(await (await get(cookie, REST_ROUTES.me)).json()).person?.id ?? "";

/** Where an attempt to connect came back to, and what it set. */
interface Attempt {
  readonly location: string;
  readonly params: URLSearchParams;
  readonly cleared: boolean;
}

/** An administrator's browser leaves for Google's page, from the settings: the state and the cookie it leaves with. */
const begin = async (cookie: string) => {
  const begun = await get(cookie, AUTH_ROUTES.directory, { "sec-fetch-site": "same-origin" });
  expect(begun.status).toBe(302);
  const location = new URL(begun.headers.get("location") ?? "");
  expect(`${location.origin}${location.pathname}`).toBe(FIXTURE_DIRECTORY_URL);
  return {
    state: location.searchParams.get("state") ?? "",
    pending: cookieOf(begun, "console_directory"),
    location,
  };
};

/** Google sends the browser back to the sign-in's address with `query`; the cookies are the browser's. */
const back = async (
  query: Record<string, string>,
  cookies: readonly string[],
): Promise<Attempt> => {
  const answered = await h.request(
    `${AUTH_ROUTES.callback("google")}?${new URLSearchParams(query)}`,
    { headers: { cookie: cookies.join("; ") } },
  );
  expect(answered.status).toBe(302);
  const location = answered.headers.get("location") ?? "";
  return {
    location,
    params: new URL(location, SIGN_IN_URL).searchParams,
    cleared: answered.headers
      .getSetCookie()
      .some((one) => one.includes("console_directory=;") && one.includes("Max-Age=0")),
  };
};

/** An attempt from the settings to Google's page and back, as `cookie`'s browser makes it. */
const attempt = async (cookie: string, finishedBy = cookie): Promise<Attempt> => {
  const { state, pending } = await begin(cookie);
  return back({ code: directory.codeFor(state), state }, [finishedBy, pending]);
};

/** The workspace's events of how who is in is read, newest first. */
const told = async () =>
  (
    await db()
      .select({ data: events.data, actorId: events.actorId })
      .from(events)
      .where(
        and(eq(events.workspaceId, workspaceId), eq(events.kind, "workspace.directory_changed")),
      )
      .orderBy(desc(events.id))
  ).map((one) => ({ ...one.data, actorId: one.actorId }));

/** The console looks at what stands and tells of it (ADR-0404), which it does every half a minute. */
const looks = async (): Promise<void> => {
  now = new Date(now.getTime() + 60_000);
  await wakes.sweep();
};

const statusOf = async (personId: string) =>
  (
    await db()
      .select({ status: people.status, out: people.outOfDirectoryAt })
      .from(people)
      .where(eq(people.id, personId))
  )[0];

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh"), google],
    domains: ["acme.test"],
    admins: ["alice"],
    listed: ["alice", "bob"],
    organization,
    directory,
    secret: SECRET,
    clock: { now: () => now },
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dave = await h.signIn("dave");
  // An agent account that administers, beside Alice.
  const { makeAgent } = apiOf(h);
  miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  await db().update(people).set({ role: "admin" }).where(eq(people.id, miraId));
  aliceId = await idOf(alice);
  daveId = await idOf(dave);
  const [workspace] = await db().select({ id: workspaces.id }).from(workspaces).limit(1);
  workspaceId = workspace?.id ?? "";
  const options = {
    database: testDatabase.database,
    workspaceId: async () => workspaceId,
    clock: { now: () => now },
    logger: pino(
      { level: "warn" },
      { write: (line: string) => void warned.push(JSON.parse(line) as { msg: string }) },
    ),
  };
  sync = new WorkspaceDirectorySync({
    ...options,
    directory,
    domain: "acme.test",
    secrets: createSecrets(SECRET),
  });
  organizationSync = new OrganizationSync({ ...options, organization });
  wakes = new BoardWakes(options);
  await wakes.sweep();
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("how who is in is read, before the Workspace's directory is connected", () => {
  it("is an administrator's to read", async () => {
    expect((await h.request(REST_ROUTES.workspaceDirectory)).status).toBe(401);
    expect((await get(bob, REST_ROUTES.workspaceDirectory)).status).toBe(403);
    expect(await directories(alice)).toEqual({
      organization: {
        name: "acme",
        readAt: null,
        members: null,
        failingSince: null,
        failure: null,
      },
      google: {
        domain: "acme.test",
        connected: false,
        account: null,
        connectedAt: null,
        connectedById: null,
        readAt: null,
        members: null,
        failingSince: null,
        failure: null,
      },
    });
  });

  it("tells the administrators once that the directory is not connected", async () => {
    await sync.sync();
    await sync.sync();
    expect(await told()).toEqual([{ host: "google", directory: "unconnected", actorId: null }]);
    expect(directory.calls.listUsers).toBe(0);
    await looks();
    const alicesBell = restNotificationsSchema.parse(
      await (await get(alice, REST_ROUTES.notifications)).json(),
    );
    expect(
      alicesBell.items
        .filter((one) => one.kind === "workspace")
        .map((one) => [one.event.kind, one.event.data.standing?.what]),
    ).toEqual([["workspace.notified", "unconnected"]]);
    const bobsBell = restNotificationsSchema.parse(
      await (await get(bob, REST_ROUTES.notifications)).json(),
    );
    expect(bobsBell.items.filter((one) => one.kind === "workspace")).toEqual([]);
    // An agent account that administers is told as any administrator is (ADR-0180).
    const kept = await db()
      .select({ kind: notifications.kind })
      .from(notifications)
      .where(and(eq(notifications.personId, miraId), eq(notifications.kind, "workspace")));
    expect(kept).toEqual([{ kind: "workspace" }]);
  });

  it("begins connecting only for an administrator's browser on the console's own pages", async () => {
    const tried = async (cookie: string, headers: Record<string, string>) => {
      const answered = await get(cookie, AUTH_ROUTES.directory, headers);
      return {
        status: answered.status,
        location: answered.headers.get("location"),
        cookie: answered.headers.getSetCookie().some((one) => one.includes("console_directory")),
      };
    };
    const refused = { status: 302, location: "/settings", cookie: false };
    expect(await tried(bob, { "sec-fetch-site": "same-origin" })).toEqual(refused);
    expect(await tried(alice, { "sec-fetch-site": "cross-site" })).toEqual(refused);
    expect(await tried(alice, { "sec-fetch-site": "same-site" })).toEqual(refused);
    expect(await tried("", { authorization: "Bearer not-a-token" })).toEqual(refused);
    const { location, pending } = await begin(alice);
    expect(location.searchParams.get("hd")).toBe("acme.test");
    expect(location.searchParams.get("redirect_uri")).toBe(
      `${SIGN_IN_URL}${AUTH_ROUTES.callback("google")}`,
    );
    expect(pending).toMatch(/^__Host-console_directory=/);
  });

  it("goes back to the settings with why, and keeps nothing, when the attempt does not hold", async () => {
    const outcome = async (cookie = alice, finishedBy = cookie) => {
      const answered = await attempt(cookie, finishedBy);
      expect(answered.cleared).toBe(true);
      expect(answered.location.startsWith("/settings?")).toBe(true);
      return Object.fromEntries(answered.params);
    };
    // Declined on Google's page.
    const { state, pending } = await begin(alice);
    expect(
      Object.fromEntries((await back({ error: "access_denied", state }, [alice, pending])).params),
    ).toEqual({ directory: "denied" });
    // The permission unticked: what was granted is taken back.
    directory.grant.readsUsers = false;
    expect(await outcome()).toEqual({ directory: "scope" });
    expect(directory.revoked).toEqual([directory.given.at(-1)]);
    directory.grant.readsUsers = true;
    // No lasting grant handed over.
    directory.grant.lasting = false;
    expect(await outcome()).toEqual({ directory: "no_refresh" });
    directory.grant.lasting = true;
    // The Admin SDK API off in the client's project, which Google named.
    directory.fail("api_off", { project: "123456789012" });
    expect(await outcome()).toEqual({ directory: "api_off", google_project: "123456789012" });
    // An account that may not read the users: of the Workspace, and of another.
    directory.fail("not_admin");
    expect(await outcome()).toEqual({ directory: "not_admin" });
    directory.grant.accountDomain = "elsewhere.test";
    expect(await outcome()).toEqual({ directory: "domain" });
    directory.grant.accountDomain = "acme.test";
    directory.fail();
    // A code Google no longer redeems.
    directory.fail("expired", { at: "exchange" });
    expect(await outcome()).toEqual({ directory: "expired" });
    directory.fail();
    // Nobody in.
    for (const user of directory.users.values()) {
      user.active = false;
    }
    expect(await outcome()).toEqual({ directory: "empty" });
    for (const user of directory.users.values()) {
      user.active = true;
    }
    // Finished by another than who began it, a member who is no administrator, or nobody.
    expect(await outcome(alice, bob)).toEqual({ directory: "expired" });
    expect(await outcome(alice, "")).toEqual({ directory: "expired" });
    expect((await directories(alice)).google?.connected).toBe(false);
    expect(await statusOf(daveId)).toEqual({ status: "active", out: null });
  });

  it("leaves to the sign-in what is not this flow's answer", async () => {
    // A sign-in begun beside an attempt: its answer is the sign-in's, and it signs Dave in.
    const { pending } = await begin(alice);
    const login = await h.request(AUTH_ROUTES.login("google"));
    const state = new URL(login.headers.get("location") ?? "").searchParams.get("state") ?? "";
    const signedIn = await h.request(
      `${AUTH_ROUTES.callback("google")}?${new URLSearchParams({ code: google.codeFor("dave", state), state })}`,
      { headers: { cookie: [pending, cookieOf(login, "console_login")].join("; ") } },
    );
    expect(
      new URL(signedIn.headers.get("location") ?? "", SIGN_IN_URL).searchParams.get(SIGN_IN_PARAM),
    ).toBeNull();
    expect(cookieOf(signedIn, "console_session")).toMatch(/console_session=.+/);
    // The directory's state without the directory's cookie is no attempt of the browser's.
    const other = await begin(alice);
    const lost = await h.request(
      `${AUTH_ROUTES.callback("google")}?${new URLSearchParams({ code: directory.codeFor(other.state), state: other.state })}`,
      { headers: { cookie: alice } },
    );
    expect(
      new URL(lost.headers.get("location") ?? "", SIGN_IN_URL).searchParams.get(SIGN_IN_PARAM),
    ).toBe("expired");
    expect((await directories(alice)).google?.connected).toBe(false);
  });
});

describe("the Workspace's directory, connected", () => {
  it("keeps the grant sealed, reads the directory at once, and tells nobody", async () => {
    directory.users.set("2001", { email: "dave@acme.test", active: false });
    const before = (await told()).length;
    const answered = await attempt(alice);
    expect(answered.location).toBe("/settings?directory=connected");
    expect(answered.cleared).toBe(true);
    expect(await directories(alice)).toMatchObject({
      google: {
        domain: "acme.test",
        connected: true,
        account: "admin@acme.test",
        connectedAt: now.toISOString(),
        connectedById: aliceId,
        readAt: now.toISOString(),
        members: 1,
        failingSince: null,
        failure: null,
      },
    });
    const [row] = await db()
      .select({ token: memberDirectories.token })
      .from(memberDirectories)
      .where(eq(memberDirectories.host, "google"));
    const grant = directory.given.at(-1) ?? "";
    expect(row?.token).not.toContain(grant);
    expect(createSecrets(SECRET).open("directory-grant", row?.token ?? "")).toBe(grant);
    expect(JSON.stringify(h.logs)).not.toContain(grant);
    // Dave, suspended in the Workspace, is out at once, by nobody.
    expect(await statusOf(daveId)).toMatchObject({ status: "deactivated" });
    expect((await get(dave, REST_ROUTES.people)).status).toBe(401);
    const said = await told();
    expect(said.length).toBe(before + 1);
    expect(said[0]).toEqual({ host: "google", directory: "connected", actorId: aliceId });
    await wakes.sweep();
    const bell = restNotificationsSchema.parse(
      await (await get(alice, REST_ROUTES.notifications)).json(),
    );
    expect(bell.items.filter((one) => one.event.data.directory === "connected")).toEqual([]);
  });

  it("lets back in whom a reading had out, and keeps out whom an administrator put out", async () => {
    directory.users.set("2001", { email: "dave@acme.test", active: true });
    await sync.sync();
    expect(await statusOf(daveId)).toEqual({ status: "active", out: null });
    // An administrator deactivates Dave: no reading lets him back in.
    const out = await h.request(`${REST_ROUTES.people}/${daveId}`, {
      method: "PATCH",
      headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
      body: JSON.stringify({ status: "deactivated" }),
    });
    expect(out.status).toBe(200);
    await sync.sync();
    expect(await statusOf(daveId)).toEqual({ status: "deactivated", out: null });
    // Let back in by the administrator, he is the directory's to put out again.
    await h.request(`${REST_ROUTES.people}/${daveId}`, {
      method: "PATCH",
      headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
      body: JSON.stringify({ status: "active" }),
    });
    directory.users.delete("2001");
    await sync.sync();
    expect(await statusOf(daveId)).toMatchObject({ status: "deactivated" });
    directory.users.set("2001", { email: "dave@acme.test", active: true });
    await sync.sync();
    expect(await statusOf(daveId)).toEqual({ status: "active", out: null });
    // Nobody in is a reading gone wrong: nothing changes, and why is kept.
    for (const user of directory.users.values()) {
      user.active = false;
    }
    await sync.sync();
    expect(await statusOf(daveId)).toEqual({ status: "active", out: null });
    expect((await directories(alice)).google).toMatchObject({
      failingSince: now.toISOString(),
      failure: "empty",
    });
    for (const user of directory.users.values()) {
      user.active = true;
    }
    await sync.sync();
    expect((await directories(alice)).google).toMatchObject({ failingSince: null, failure: null });
  });

  it("tells the administrators once when every reading has failed for three hours, and when it is read again", async () => {
    const before = (await told()).length;
    const start = now;
    directory.fail("unreachable");
    await sync.sync();
    now = new Date(start.getTime() + 2 * HOUR);
    await sync.sync();
    expect((await told()).length).toBe(before);
    now = new Date(start.getTime() + 3 * HOUR);
    await sync.sync();
    now = new Date(start.getTime() + 5 * HOUR);
    await sync.sync();
    const said = await told();
    expect(said.slice(0, said.length - before)).toEqual([
      { host: "google", directory: "failing", detail: "unreachable", actorId: null },
    ]);
    expect((await directories(alice)).google).toMatchObject({
      failingSince: start.toISOString(),
      failure: "unreachable",
    });
    await looks();
    const bell = restNotificationsSchema.parse(
      await (await get(alice, REST_ROUTES.notifications)).json(),
    );
    expect(bell.items.find((one) => one.kind === "workspace")).toMatchObject({
      event: {
        kind: "workspace.notified",
        data: { standing: { key: "directory", state: "stands", what: "failing" } },
      },
    });
    directory.fail();
    await sync.sync();
    expect((await told())[0]).toEqual({ host: "google", directory: "read", actorId: null });
    // A grant taken back at Google is told at once.
    directory.revoked.push(directory.given.at(-1) ?? "");
    await sync.sync();
    expect((await told())[0]).toEqual({
      host: "google",
      directory: "failing",
      detail: "revoked",
      actorId: null,
    });
    expect((await directories(alice)).google).toMatchObject({
      connected: true,
      failure: "revoked",
    });
  });

  it("reads again at an administrator's word, from the console's own pages", async () => {
    // Connected again after the grant was taken back.
    expect((await attempt(alice)).location).toBe("/settings?directory=connected");
    const path = `${REST_ROUTES.workspaceDirectory}/read`;
    expect((await h.request(path, { method: "POST", headers: { cookie: alice } })).status).toBe(
      403,
    );
    expect((await send(bob, "POST", path)).status).toBe(403);
    const lists = directory.calls.listUsers;
    now = new Date(now.getTime() + HOUR);
    const read = await send(alice, "POST", path);
    expect(read.status).toBe(200);
    const body = restMemberDirectoriesSchema.parse(await read.json());
    expect(body.organization).toMatchObject({ readAt: now.toISOString(), members: 2 });
    expect(body.google).toMatchObject({ readAt: now.toISOString(), members: 2, failure: null });
    expect(directory.calls.listUsers).toBe(lists + 1);
  });

  it("takes the last administrator out where it says so, and whoever runs the console is told, by each way it is read", async () => {
    const roles = (role: "admin" | "member", ...ids: string[]) =>
      db().update(people).set({ role }).where(inArray(people.id, ids));
    const NOBODY = "nobody administers the workspace any more";
    const told = (lines: readonly { readonly msg?: unknown }[]) =>
      lines.filter(({ msg }) => String(msg).startsWith(NOBODY)).length;
    const isIn = (active: boolean) =>
      directory.users.set("2001", { email: "dave@acme.test", active });
    // Dave is in by the directory, and administers alone.
    dave = await h.signIn("dave");
    await roles("admin", daveId);
    await roles("member", aliceId, miraId);
    expect([told(warned), told(h.logs)]).toEqual([0, 0]);

    // By the clock.
    isIn(false);
    await sync.sync();
    expect(await statusOf(daveId)).toMatchObject({ status: "deactivated" });
    await sync.sync();
    expect([told(warned), told(h.logs)]).toEqual([1, 0]);

    // As it is connected again, by Dave himself.
    isIn(true);
    await sync.sync();
    dave = await h.signIn("dave");
    isIn(false);
    expect((await attempt(dave)).location).toBe("/settings?directory=connected");
    expect(await statusOf(daveId)).toMatchObject({ status: "deactivated" });
    expect([told(warned), told(h.logs)]).toEqual([1, 1]);

    await roles("admin", aliceId, miraId);
    await roles("member", daveId);
    isIn(true);
    await sync.sync();
  });

  it("is let go at an administrator's word on the console's own pages, and taken back at Google", async () => {
    const path = REST_ROUTES.workspaceDirectory;
    expect(
      (
        await h.request(path, {
          method: "DELETE",
          headers: { authorization: "Bearer x", origin: SIGN_IN_URL },
        })
      ).status,
    ).toBe(403);
    expect((await h.request(path, { method: "DELETE", headers: { cookie: alice } })).status).toBe(
      403,
    );
    expect((await send(bob, "DELETE", path)).status).toBe(403);
    const kept = directory.given.at(-1) ?? "";
    const gone = await send(alice, "DELETE", path);
    expect(gone.status).toBe(200);
    expect(restMemberDirectoriesSchema.parse(await gone.json()).google).toMatchObject({
      connected: false,
      account: null,
    });
    expect(directory.revoked.at(-1)).toBe(kept);
    expect((await told())[0]).toEqual({
      host: "google",
      directory: "unconnected",
      actorId: aliceId,
    });
    // Not told again by the reading after: the administrators were told who let it go.
    const before = (await told()).length;
    await sync.sync();
    expect((await told()).length).toBe(before);
  });
});

describe("the organization at the git host, not read", () => {
  it("tells the administrators once when every reading has failed for three hours", async () => {
    const before = (await told()).length;
    const start = now;
    organization.unreachable(true);
    await organizationSync.sync();
    now = new Date(start.getTime() + 3 * HOUR);
    await organizationSync.sync();
    now = new Date(start.getTime() + 4 * HOUR);
    await organizationSync.sync();
    const said = await told();
    expect(said.slice(0, said.length - before)).toEqual([
      { host: "gh", directory: "failing", detail: "unreachable", actorId: null },
    ]);
    expect((await directories(alice)).organization).toMatchObject({
      failingSince: start.toISOString(),
      failure: "unreachable",
    });
    organization.unreachable(false);
    await organizationSync.sync();
    expect((await told())[0]).toEqual({ host: "gh", directory: "read", actorId: null });
    expect((await directories(alice)).organization).toMatchObject({
      readAt: now.toISOString(),
      failure: null,
    });
  });
});
