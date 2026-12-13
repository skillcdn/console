import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import {
  grantAdministrator,
  listAdministrators,
  listFormerAdmins,
  revokeAdministrator,
} from "./db/queries/admins.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { listings } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { adminStep } from "./roles/admin.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// Who administers the workspace, kept by the operator from the image in place of `ADMINS`
// (ADR-0244): a grant makes a member an administrator, or lists a login nobody signed in with
// so that its first sign-in, and that one alone, makes its person one, whatever else admits
// them; a revocation keeps a person who administers; and the logins `ADMINS` still names are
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

  it("grants a member, and keeps a person who administers", async () => {
    const h = await harness({ listed: [] });
    expect(await grant("BOB")).toBe("granted");
    expect(await roleOf(h, await h.signIn("bob"))).toBe("admin");
    expect(await grant("bob")).toBe("already");
    expect(await revoke("bob")).toBe("revoked");
    // Alice is the last person who administers: she stays one.
    expect(await revoke("alice")).toBe("last");
    expect(await revoke("bob")).toBe("none");
    expect((await listAdministrators(testDatabase.database, workspaceId)).people).toEqual([
      { host: "gh", login: "Alice", kind: "person", status: "active" },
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
});
