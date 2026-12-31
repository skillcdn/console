import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf } from "./db/client.js";
import { administratorsWaiting, anybodyAdministers } from "./db/queries/administering.js";
import {
  grantAdministrator,
  listAdministratorAlone,
  listAdministrators,
  listFormerAdmins,
  revokeAdministrator,
} from "./db/queries/admins.js";
import { beginHosted } from "./db/queries/hosting.js";
import { createListing, savePerson } from "./db/queries/people.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { agentSettings, events, listings, people, workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { adminStep } from "./roles/admin.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// Who administers the workspace, kept by the operator from the image in place of `ADMINS`
// (ADR-0244): a grant makes a member an administrator, or lists a login nobody signed in with
// so that its first sign-in, and that one alone, makes its person one, whatever else admits
// them; a revocation keeps the last administrator; and the logins `ADMINS` still names are
// listed once. On a database of its own, every harness on it seeing what the others did.

let testDatabase: TestDatabase;
let workspaceId: string;
const now = () => new Date();

/** A harness whose listings are made, so that what is granted after stays. */
const harness = async (options: Parameters<typeof createHarness>[1] = {}): Promise<Harness> => {
  const h = createHarness(testDatabase, { providers: [createFixtureProvider("gh")], ...options });
  await h.request(REST_ROUTES.me);
  return h;
};
const roleOf = async (h: Harness, cookie: string) =>
  restMeSchema.parse(await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json()).person
    ?.role;
const idOf = async (h: Harness, cookie: string) =>
  restMeSchema.parse(await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json()).person
    ?.id ?? "";
const grant = (login: string) =>
  grantAdministrator(testDatabase.database, { workspaceId, host: "gh", login, now: now() });
const revoke = (login: string) =>
  revokeAdministrator(testDatabase.database, { workspaceId, host: "gh", login, now: now() });
const send = (h: Harness, cookie: string, method: string, path: string, body: object) =>
  h.request(path, {
    method,
    headers: { cookie, origin: SIGN_IN_URL, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
/** Makes an agent account of the login, called by what follows its `acme-`; answers its id. */
const accountOf = async (h: Harness, cookie: string, login: string): Promise<string> => {
  const handle = login.replace("acme-", "");
  const made = await send(h, cookie, "POST", REST_ROUTES.agents, {
    host: "gh",
    login,
    handle,
    name: handle,
    avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
  });
  expect(made.status, login).toBe(201);
  const [row] = await drizzleOf(testDatabase.database)
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.login, login)));
  return row?.id ?? "";
};

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  workspaceId = (await ensureWorkspace(testDatabase.database, { name: "Acme", now: now() })).id;
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("the words of admin", () => {
  it("reads list, grant and revoke, and nothing else", () => {
    expect(adminStep(["list"])).toEqual({ step: "list" });
    expect(adminStep(["grant", "Dana"])).toEqual({ step: "grant", login: "Dana" });
    expect(adminStep(["revoke", "erin@acme.test"])).toEqual({
      step: "revoke",
      login: "erin@acme.test",
    });
    expect(adminStep([])).toHaveProperty("usage");
    expect(adminStep(["grant"])).toHaveProperty("usage");
    expect(adminStep(["grant", "a", "b"])).toHaveProperty("usage");
    expect(adminStep(["list", "all"])).toHaveProperty("usage");
    expect(adminStep(["grant", "not a login"])).toHaveProperty("usage");
  });
});

describe("granting from the image (ADR-0244)", () => {
  it("makes the first administrator before anyone signed in, at that first sign-in alone", async () => {
    const h = await harness({ listed: [] });
    // Nobody is let in yet: the configuration names neither an organization nor a domain.
    expect((await listAdministrators(testDatabase.database, workspaceId)).people).toEqual([]);
    expect(await grant("Alice")).toBe("listed");
    expect(await anybodyAdministers(testDatabase.database, workspaceId)).toBe(false);
    expect((await listAdministrators(testDatabase.database, workspaceId)).waiting).toEqual([
      { host: "gh", login: "Alice" },
    ]);
    const alice = await h.signIn("alice");
    expect(await roleOf(h, alice)).toBe("admin");
    // The grant is the listing she came in on now, and carries the role no more.
    const [listed] = await drizzleOf(testDatabase.database).select().from(listings);
    expect(listed).toMatchObject({ login: "Alice", role: null });
    expect(listed?.personId).not.toBeNull();
    expect((await listAdministrators(testDatabase.database, workspaceId)).waiting).toEqual([]);

    // Bob, granted before his first sign-in, is made one then; Alice makes him a member, and
    // he stays one when he signs in again: the role is the board's record from then on.
    expect(await grant("bob")).toBe("listed");
    const bob = await h.signIn("bob");
    expect(await roleOf(h, bob)).toBe("admin");
    const changed = await h.request(`${REST_ROUTES.people}/${await idOf(h, bob)}`, {
      method: "PATCH",
      headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
      body: JSON.stringify({ role: "member" }),
    });
    expect(changed.status).toBe(200);
    expect(await roleOf(h, await h.signIn("bob"))).toBe("member");
  });

  it("grants a member, and keeps the last administrator", async () => {
    const h = await harness({ listed: [] });
    expect(await grant("BOB")).toBe("granted");
    expect(await roleOf(h, await h.signIn("bob"))).toBe("admin");
    expect(await grant("bob")).toBe("already");
    expect(await revoke("bob")).toBe("revoked");
    // Alice is the last who administers: she stays one.
    expect(await revoke("alice")).toBe("last");
    expect(await revoke("bob")).toBe("none");
    expect((await listAdministrators(testDatabase.database, workspaceId)).people).toEqual([
      { host: "gh", login: "Alice", kind: "person", status: "active", came: true },
    ]);
  });

  it("takes back a grant nobody signed in with, and its login is let in no more", async () => {
    const h = await harness({ listed: [] });
    expect(await grant("carol")).toBe("listed");
    expect(await revoke("carol")).toBe("unlisted");
    await expect(h.signIn("carol")).rejects.toThrow();
  });

  it("gives the role of a grant to a login the organization admits, and gives the grant up", async () => {
    const organization = createFixtureOrganization({ Alice: "1001", dana: "1004" });
    const h = await harness({ listed: [], organization });
    expect(await grant("dana")).toBe("listed");
    expect(await roleOf(h, await h.signIn("dana"))).toBe("admin");
    const left = await drizzleOf(testDatabase.database).select().from(listings);
    expect(left.some((one) => one.login === "dana")).toBe(false);
  });

  it("lists the logins ADMINS still names that nobody signed in with, once", async () => {
    const h = await harness({ listed: [] });
    expect(
      await listFormerAdmins(testDatabase.database, {
        workspaceId,
        logins: ["alice", "eli"],
        now: now(),
      }),
    ).toBe(1);
    expect(
      await listFormerAdmins(testDatabase.database, {
        workspaceId,
        logins: ["alice", "eli", "gus"],
        now: now(),
      }),
    ).toBeUndefined();
    expect(await roleOf(h, await h.signIn("eli"))).toBe("admin");
    await expect(h.signIn("gus")).rejects.toThrow();
  });

  it("gives no role a grant taken back while its login signs in", async () => {
    const h = await harness({ listed: [] });
    expect(await grant("acme-mira")).toBe("listed");
    const handle = drizzleOf(testDatabase.database);
    // The operator's revocation holds the workspace's row, as `admin revoke` does, while the
    // sign-in reads the grant and comes to write its person; the grant is gone when it may.
    let signing: Promise<string> | undefined;
    await handle.transaction(async (tx) => {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for("update");
      signing = h.signIn("acme-mira");
      const waited = Date.now();
      for (;;) {
        const { rows } = await handle.execute<{ waiting: number }>(
          sql`select count(*)::int as waiting from pg_locks where not granted and locktype in ('tuple', 'transactionid')`,
        );
        const [row] = rows;
        if ((row?.waiting ?? 0) > 0) {
          break;
        }
        if (Date.now() - waited > 10_000) {
          throw new Error("the sign-in never came to the workspace's row");
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await tx
        .delete(listings)
        .where(and(eq(listings.workspaceId, workspaceId), eq(listings.login, "acme-mira")));
    });
    const role = await (signing ?? Promise.reject(new Error("no sign-in"))).then(
      (cookie) => roleOf(h, cookie),
      () => "refused",
    );
    expect(role).not.toBe("admin");
  });
});

describe("a grant an agent account took over (ADR-0244)", () => {
  it("waits for the account's first sign-in, and is taken back as one bound to nobody is", async () => {
    const h = await harness({ listed: [] });
    expect(await grant("acme-juno")).toBe("listed");
    // An administrator makes an agent account of the login: its listing is the account's now.
    await accountOf(h, await h.signIn("alice"), "acme-juno");
    expect((await listAdministrators(testDatabase.database, workspaceId)).waiting).toContainEqual({
      host: "gh",
      login: "acme-juno",
    });
    expect(await revoke("acme-juno")).toBe("unlisted");
    expect(
      (await listAdministrators(testDatabase.database, workspaceId)).waiting,
    ).not.toContainEqual({ host: "gh", login: "acme-juno" });
    // The account's own listing stays: it is what lets it in.
    const [kept] = await drizzleOf(testDatabase.database)
      .select({ role: listings.role, personId: listings.personId })
      .from(listings)
      .where(and(eq(listings.workspaceId, workspaceId), eq(listings.login, "acme-juno")));
    expect(kept?.role).toBeNull();
    expect(kept?.personId).not.toBeNull();
    // The board is told whose role it was, by which the account's page hears of it.
    const [told] = await drizzleOf(testDatabase.database)
      .select({ data: events.data })
      .from(events)
      .where(and(eq(events.workspaceId, workspaceId), eq(events.kind, "person.role_changed")))
      .orderBy(desc(events.id))
      .limit(1);
    expect(told?.data).toEqual({
      login: "acme-juno",
      personId: kept?.personId,
      role: "member",
      by: "operator",
    });
    // Granted again, the account that has not signed in is made one at once, as any member is.
    expect(await grant("acme-juno")).toBe("granted");
  });

  it("is kept as the last administrator, as a person is (ADR-0180)", async () => {
    const administrators = async () =>
      (await listAdministrators(testDatabase.database, workspaceId)).people.map((one) => one.login);
    const others = (await administrators()).filter(
      (login) => login !== "acme-juno" && login !== "Alice",
    );
    for (const login of others) {
      expect(await revoke(login), login).toBe("revoked");
    }
    // The account was never signed in as: it is no other administrator than Alice, and taking
    // its role back leaves the workspace with what it had.
    expect(await revoke("alice")).toBe("last");
    expect(await revoke("acme-juno")).toBe("revoked");
    expect(await grant("acme-juno")).toBe("granted");
    // From its first sign-in on it is one as a person is.
    await savePerson(testDatabase.database, {
      workspaceId,
      host: "gh",
      account: {
        hostAccountId: "9100",
        login: "acme-juno",
        name: undefined,
        avatarUrl: undefined,
      },
      source: "listed",
      now: now(),
    });
    expect(await revoke("alice")).toBe("revoked");
    expect(await revoke("acme-juno")).toBe("last");
    expect(await administrators()).toEqual(["acme-juno"]);
    // Nobody is missing: neither a start nor an adoption asks for another.
    expect(await anybodyAdministers(testDatabase.database, workspaceId)).toBe(true);
    // The way back where its sign-in is lost: the operator grants anybody, a member or not.
    expect(await grant("alice")).toBe("granted");
    expect(await revoke("acme-juno")).toBe("revoked");
    expect(await revoke("alice")).toBe("last");
  });

  it("is named once where the account came without a sign-in: as who administers, once it does", async () => {
    const { database } = testDatabase;
    const h = await harness({ listed: [] });
    const alice = await h.signIn("alice");
    expect(await grant("acme-otis")).toBe("listed");
    const otis = await accountOf(h, alice, "acme-otis");
    expect(await administratorsWaiting(database, workspaceId)).toEqual(["otis"]);
    // The console runs it: it is here from then on, and nobody will ever sign in as it.
    await drizzleOf(database)
      .insert(agentSettings)
      .values({ personId: otis, settings: { runs: "hosted", driver: "codex-cloud" } })
      .onConflictDoUpdate({
        target: agentSettings.personId,
        set: { settings: { runs: "hosted", driver: "codex-cloud" } },
      });
    await beginHosted(database, {
      personId: otis,
      instance: otis,
      now: now(),
      tokenHash: "of-its-run",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await administratorsWaiting(database, workspaceId)).toEqual([]);
    const role = async (id: string, role: string) =>
      (await send(h, alice, "PATCH", `${REST_ROUTES.people}/${id}`, { role })).status;
    expect(await role(otis, "admin")).toBe(200);
    expect(await role(await idOf(h, alice), "member")).toBe(200);
    // It is the last who administers, and not one who never came.
    expect(await revoke("acme-otis")).toBe("last");
    expect(await administratorsWaiting(database, workspaceId)).toEqual([]);
    const { people: administers, waiting } = await listAdministrators(database, workspaceId);
    expect(administers.map(({ login, came }) => [login, came])).toEqual([["acme-otis", true]]);
    expect(waiting).toEqual([]);
    expect(await grant("alice")).toBe("granted");
    expect(await revoke("acme-otis")).toBe("revoked");
  });

  it.each([
    ["acme-wren", "by the operator"],
    ["acme-pax", "on the People page"],
    ["acme-nell", "on the People page, of an account that was given no role yet"],
  ])(
    "gives %s nothing back at its first sign-in once the role is taken away %s",
    async (login, how) => {
      const h = await harness({ listed: [] });
      const alice = await h.signIn("alice");
      expect(await grant(login)).toBe("listed");
      const id = await accountOf(h, alice, login);
      const role = async (role: string) =>
        (await send(h, alice, "PATCH", `${REST_ROUTES.people}/${id}`, { role })).status;
      if (login !== "acme-nell") {
        expect(await role("admin")).toBe(200);
      }
      const told = async () =>
        (
          await drizzleOf(testDatabase.database)
            .select({ data: events.data })
            .from(events)
            .where(and(eq(events.workspaceId, workspaceId), eq(events.kind, "person.role_changed")))
        ).filter(({ data }) => data.login === login && data.role === "member").length;
      if (how === "by the operator") {
        expect(await revoke(login)).toBe("revoked");
      } else {
        expect(await role("member")).toBe(200);
        // What is so already is written and told no second time.
        expect(await role("member")).toBe(200);
      }
      expect(await told()).toBe(1);
      expect((await listAdministrators(testDatabase.database, workspaceId)).waiting).toEqual([]);
      expect(await revoke(login)).toBe("none");
      await savePerson(testDatabase.database, {
        workspaceId,
        host: "gh",
        account: { hostAccountId: `of-${login}`, login, name: undefined, avatarUrl: undefined },
        source: "listed",
        now: now(),
      });
      const [came] = await drizzleOf(testDatabase.database)
        .select({ role: people.role, lastLoginAt: people.lastLoginAt })
        .from(people)
        .where(eq(people.id, id));
      expect(came).toEqual({ role: "member", lastLoginAt: expect.any(Date) });
    },
  );
});

describe("a login two members carry (ADR-0244)", () => {
  it("is refused by grant and revoke, and the active one is granted once alone", async () => {
    await harness({ listed: [] });
    // A person renamed at the host is renamed here at their next sign-in: until then, whoever
    // took up the name meanwhile carries it too.
    for (const hostAccountId of ["9001", "9002"]) {
      await savePerson(testDatabase.database, {
        workspaceId,
        host: "gh",
        account: {
          hostAccountId,
          login: hostAccountId === "9001" ? "zed" : "Zed",
          name: undefined,
          avatarUrl: undefined,
        },
        source: "listed",
        now: now(),
      });
    }
    expect(await grant("zed")).toBe("ambiguous");
    const handle = drizzleOf(testDatabase.database);
    await handle
      .update(people)
      .set({ role: "admin" })
      .where(and(eq(people.workspaceId, workspaceId), sql`lower(${people.login}) = 'zed'`));
    expect(await revoke("zed")).toBe("ambiguous");
    await handle
      .update(people)
      .set({ role: "member", status: "deactivated", deactivatedAt: now() })
      .where(and(eq(people.workspaceId, workspaceId), eq(people.hostAccountId, "9001")));
    expect(await grant("zed")).toBe("already");
    expect(await revoke("zed")).toBe("revoked");
    expect(await grant("zed")).toBe("granted");
    const [granted] = await handle
      .select({ role: people.role })
      .from(people)
      .where(and(eq(people.workspaceId, workspaceId), eq(people.hostAccountId, "9002")));
    expect(granted?.role).toBe("admin");
  });

  it("tells the board of the role a listing an administrator made is given and loses", async () => {
    await harness({ listed: [] });
    const handle = drizzleOf(testDatabase.database);
    const [alice] = await handle
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.workspaceId, workspaceId), eq(people.login, "Alice")));
    await createListing(testDatabase.database, {
      workspaceId,
      actor: { id: alice?.id ?? "" },
      host: "gh",
      login: "gina",
      now: now(),
    });
    expect(await grant("gina")).toBe("listed");
    expect(await revoke("gina")).toBe("unlisted");
    const told = await handle
      .select({ data: events.data })
      .from(events)
      .where(and(eq(events.workspaceId, workspaceId), eq(events.kind, "person.role_changed")))
      .orderBy(asc(events.id));
    const gina = told.map((one) => one.data).filter((data) => data.login === "gina");
    expect(gina).toEqual([
      { login: "gina", role: "admin", by: "operator" },
      { login: "gina", role: "member", by: "operator" },
    ]);
    // The listing an administrator made stays, as it was.
    const [kept] = await handle
      .select({ role: listings.role })
      .from(listings)
      .where(and(eq(listings.workspaceId, workspaceId), eq(listings.login, "gina")));
    expect(kept).toEqual({ role: null });
  });
});

describe("the administrator of a workspace still being made (ADR-0364)", () => {
  it("is the login asked for alone, whatever a run before listed, and is left as it is once somebody is in it", async () => {
    const fresh = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
    try {
      const { database } = fresh;
      const id = (await ensureWorkspace(database, { name: "Acme", now: now() })).id;
      // A harness whose own listings are made, so that what is listed after stays.
      const h = createHarness(fresh, { providers: [createFixtureProvider("gh")], listed: [] });
      await h.request(REST_ROUTES.me);
      const at = new Date("2026-01-02T03:04:05.678Z");
      const alone = (login: string) =>
        listAdministratorAlone(database, { workspaceId: id, host: "gh", login, now: at });
      expect(await alone("alcie")).toEqual({ outcome: "listed", unlisted: [] });
      // The same login again, however it is spelled, changes nothing.
      expect(await alone("Alcie")).toEqual({ outcome: "listed", unlisted: [] });
      // A login somebody let in without the role stays let in: only the role's listings go.
      await drizzleOf(database)
        .insert(listings)
        .values({ workspaceId: id, host: "gh", login: "carol", personId: null, listedById: null });
      expect(await alone("alice")).toEqual({ outcome: "listed", unlisted: ["alcie"] });
      expect(await listAdministrators(database, id)).toEqual({
        people: [],
        waiting: [{ host: "gh", login: "alice" }],
      });
      const kept = await drizzleOf(database)
        .select({ login: listings.login, role: listings.role })
        .from(listings)
        .orderBy(asc(listings.login));
      expect(kept).toEqual([
        { login: "alice", role: "admin" },
        { login: "carol", role: null },
      ]);
      // One let in already without the role is given it, and nothing else of it changes.
      expect(await alone("Carol")).toEqual({ outcome: "listed", unlisted: ["alice"] });
      expect(await listAdministrators(database, id)).toEqual({
        people: [],
        waiting: [{ host: "gh", login: "carol" }],
      });
      expect(await alone("alice")).toEqual({ outcome: "listed", unlisted: ["carol"] });
      // Dated by the console's clock, which an erasure compares it with, and not by the server's.
      const [dated] = await drizzleOf(database)
        .select({ createdAt: listings.createdAt })
        .from(listings)
        .where(eq(listings.login, "alice"));
      expect(dated?.createdAt).toEqual(at);
      // The board is told of each, as the operator's, whom no member is.
      const told = await drizzleOf(database)
        .select({ kind: events.kind, data: events.data })
        .from(events)
        .where(and(eq(events.workspaceId, id), sql`${events.kind} like 'person.%'`))
        .orderBy(asc(events.id));
      expect(told).toEqual([
        { kind: "person.listed", data: { login: "alcie", by: "operator" } },
        { kind: "person.unlisted", data: { login: "alcie", by: "operator" } },
        { kind: "person.listed", data: { login: "alice", by: "operator" } },
        { kind: "person.unlisted", data: { login: "alice", by: "operator" } },
        { kind: "person.role_changed", data: { login: "carol", role: "admin", by: "operator" } },
        { kind: "person.unlisted", data: { login: "carol", by: "operator" } },
        { kind: "person.listed", data: { login: "alice", by: "operator" } },
      ]);

      // Once somebody is in it, who administers it is theirs: nothing is listed or taken away.
      await h.signIn("alice");
      expect(await alone("mallory")).toEqual({ outcome: "peopled" });
      expect(await listAdministrators(database, id)).toMatchObject({
        people: [{ host: "gh", login: "Alice" }],
        waiting: [],
      });
    } finally {
      await fresh.drop();
    }
  });

  it("waits for whoever is changing the directory, and finds somebody who came in meanwhile", async () => {
    const fresh = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
    try {
      const { database } = fresh;
      const db = drizzleOf(database);
      const id = (await ensureWorkspace(database, { name: "Acme", now: now() })).id;
      // A sign-in halfway, under the lock every change to the directory takes.
      const asked = await db.transaction(async (tx) => {
        await tx
          .select({ id: workspaces.id })
          .from(workspaces)
          .where(eq(workspaces.id, id))
          .for("no key update");
        await tx.insert(people).values({
          workspaceId: id,
          host: "gh",
          hostAccountId: "77",
          login: "grace",
          lastLoginAt: now(),
        });
        const answer = listAdministratorAlone(database, {
          workspaceId: id,
          host: "gh",
          login: "mallory",
          now: now(),
        });
        await vi.waitFor(
          async () => {
            const { rows } = await db.execute<{ waiting: number }>(
              sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
            );
            expect(rows).toEqual([{ waiting: 1 }]);
          },
          { timeout: 4000, interval: 25 },
        );
        // In an object: a promise answered from here would be waited for before the commit.
        return { answer };
      });
      expect(await asked.answer).toEqual({ outcome: "peopled" });
      expect(await listAdministrators(database, id)).toMatchObject({ waiting: [] });
    } finally {
      await fresh.drop();
    }
  });
});
