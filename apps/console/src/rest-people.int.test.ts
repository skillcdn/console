import {
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restListingSchema,
  restMemberSchema,
  restMembersSchema,
  restMeSchema,
  restPeopleSchema,
  restPersonSchema,
  restProjectSchema,
  restProjectsSchema,
  restTeamSchema,
  restTeamsSchema,
  restTokenCreatedSchema,
  restWorkspaceSchema,
  rollAvatar,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { people as peopleTable } from "./db/schema.js";
import { OrganizationSync } from "./jobs/organization-sync.js";
import { apiOf, bearer, boardOf, errorOf, lazily, workIn } from "./testing/api.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness } from "./testing/harness.js";

// The people of the workspace, over the REST API: their roles and whom they report to, who is in,
// who sees whom, and the teams, every answer parsed with the package's schemas. The describes
// share one database and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { get, send, readAs, sendAs } = apiOf(h);
let alice: string;
let bob: string;

/** The project the board's tests work in, open to the workspace, under its key. */
const IN = projectPath("web");
const { latestEventIn } = workIn(h, IN);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  // And one of Alice's alone.
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
});

describe("roles", () => {
  it("are changed by an administrator signed in, kept to at least one, and told to the workspace", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    const change = (cookie: string, id: string, body: unknown) =>
      on.send(cookie, "PATCH", `${REST_ROUTES.people}/${id}`, body);
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const aliceId = people.items.find((person) => person.login === "Alice")?.id ?? "";
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";

    // A member may not, a token may not, and nobody may from elsewhere.
    const byMember = await change(bob, aliceId, { role: "member" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const { secret } = await on.sendAs(restTokenCreatedSchema, admin, "POST", REST_ROUTES.tokens, {
      name: "an administrator's agent",
    });
    // An administrator's agent says what a person is, as the administrator does (ADR-0021),
    // and is named on it; a member's agent may not.
    expect(
      (
        await on.sendAs(
          restPersonSchema,
          bearer(secret),
          "PATCH",
          `${REST_ROUTES.people}/${bobId}`,
          { role: "admin" },
          200,
        )
      ).role,
    ).toBe("admin");
    const saidByAgent = (
      await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)
    ).items.at(-1);
    expect(saidByAgent).toMatchObject({
      kind: "person.role_changed",
      agent: "an administrator's agent",
      data: { login: "bob", role: "admin" },
    });
    expect(saidByAgent?.actor?.login).toBe("Alice");
    expect((await change(admin, bobId, { role: "member" })).status).toBe(200);
    const bobsSecret = await on.tokenOf(bob, "a member's agent");
    const byMembersToken = await on.send(
      bearer(bobsSecret),
      "PATCH",
      `${REST_ROUTES.people}/${bobId}`,
      { role: "admin" },
    );
    expect(byMembersToken.status).toBe(403);
    expect(await errorOf(byMembersToken)).toBe("auth.forbidden");

    // The last administrator stays one.
    const last = await change(admin, aliceId, { role: "member" });
    expect(last.status).toBe(409);
    expect(await errorOf(last)).toBe("person.last_admin");

    const before = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    const latest = before.items.at(-1)?.id ?? 0;
    const promoted = await change(admin, bobId, { role: "admin" });
    expect(promoted.status).toBe(200);
    expect(restPersonSchema.parse(await promoted.json())).toMatchObject({
      login: "bob",
      role: "admin",
    });
    expect(
      (await (await on.get(bob, REST_ROUTES.me)).json()) as {
        person: { role: string };
      },
    ).toMatchObject({ person: { role: "admin" } });
    // Now Alice may step down, and the workspace is told of both.
    expect((await change(admin, aliceId, { role: "member" })).status).toBe(200);
    const since = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.actor?.login, event.data])).toEqual([
      // Each says whose line it is by id beside the login, which is the provider's to give again.
      ["person.role_changed", "Alice", { login: "bob", personId: bobId, role: "admin" }],
      ["person.role_changed", "Alice", { login: "Alice", personId: aliceId, role: "member" }],
    ]);
    // Said again, nothing is written; and what is not a person is not found.
    expect((await change(bob, aliceId, { role: "member" })).status).toBe(200);
    expect(
      (await change(bob, "0199c4d8-0000-7000-8000-000000000099", { role: "admin" })).status,
    ).toBe(404);
    expect((await change(bob, "nobody", { role: "admin" })).status).toBe(404);
    expect((await change(bob, aliceId, { role: "owner" })).status).toBe(400);
    const after = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=${latest}`);
    expect(after.items).toHaveLength(2);
    // Alice, a member again, no longer owns the docs project by right of office; she is listed, so she still does.
    expect((await readAs(restProjectSchema, alice, projectPath("docs"))).role).toBe("owner");
    // Bob, an administrator now, owns every project.
    expect((await change(bob, aliceId, { role: "admin" })).status).toBe(200);
    expect((await change(admin, bobId, { role: "member" })).status).toBe(200);
  });

  it("keeps the reporting line: whom a person reports to, set by an administrator, never a loop, and told to the workspace", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    // Carol is in, whatever ran before this.
    await named.signIn("carol");
    const change = (cookie: string, id: string, body: unknown) =>
      on.send(cookie, "PATCH", `${REST_ROUTES.people}/${id}`, body);
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const aliceId = people.items.find((person) => person.login === "Alice")?.id ?? "";
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const carolId = people.items.find((person) => person.login === "carol")?.id ?? "";
    expect(people.items.every((person) => person.managerId === null)).toBe(true);
    const before = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    const latest = before.items.at(-1)?.id ?? 0;

    // A member may not; an administrator says bob reports to carol, and carol to alice.
    expect((await change(bob, bobId, { managerId: carolId })).status).toBe(403);
    const reporting = await change(admin, bobId, { managerId: carolId });
    expect(reporting.status, await reporting.clone().text()).toBe(200);
    expect(restPersonSchema.parse(await reporting.json()).managerId).toBe(carolId);
    expect((await change(admin, carolId, { managerId: aliceId })).status).toBe(200);
    // Nobody reports to themselves, to someone below them, or to nobody of the workspace.
    for (const wrong of [
      change(admin, aliceId, { managerId: aliceId }),
      change(admin, aliceId, { managerId: bobId }),
      change(admin, aliceId, { managerId: "0199c4d8-0000-7000-8000-000000000099" }),
    ]) {
      const refused = await wrong;
      expect(refused.status).toBe(409);
      expect(await errorOf(refused)).toBe("person.invalid_manager");
    }
    // The line is on every person read, and comes off again; said twice, nothing is written.
    const listed = await readAs(restPeopleSchema, bob, REST_ROUTES.people);
    expect(listed.items.find((person) => person.login === "bob")?.managerId).toBe(carolId);
    expect((await change(admin, bobId, { managerId: carolId })).status).toBe(200);
    expect((await change(admin, bobId, { managerId: null })).status).toBe(200);
    expect((await change(admin, bobId, {})).status).toBe(400);
    const since = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.actor?.login, event.data])).toEqual([
      [
        "person.manager_changed",
        "Alice",
        { login: "bob", personId: bobId, manager: "carol", managerId: carolId },
      ],
      [
        "person.manager_changed",
        "Alice",
        { login: "carol", personId: carolId, manager: "Alice", managerId: aliceId },
      ],
      ["person.manager_changed", "Alice", { login: "bob", personId: bobId, manager: null }],
    ]);
    expect((await change(admin, carolId, { managerId: null })).status).toBe(200);
  });

  it("keep a work email an administrator writes, read by an administrator and the person alone, and told as changed, never what it is (ADR-0069)", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    const carol = await named.signIn("carol");
    const change = (cookie: string, id: string, body: unknown) =>
      on.send(cookie, "PATCH", `${REST_ROUTES.people}/${id}`, body);
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const carolId = people.items.find((person) => person.login === "carol")?.id ?? "";
    const before = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    const latest = before.items.at(-1)?.id ?? 0;
    // A member may not write one, their own included; an administrator may, and it is kept lowercase.
    expect((await change(bob, bobId, { email: "bob@example.test" })).status).toBe(403);
    const written = await change(admin, bobId, { email: "Bob@Example.test" });
    expect(written.status, await written.clone().text()).toBe(200);
    expect(restPersonSchema.parse(await written.json()).email).toBe("bob@example.test");
    // One address per workspace, and an address at all.
    const taken = await change(admin, carolId, { email: "BOB@example.test" });
    expect(taken.status).toBe(409);
    expect(await errorOf(taken)).toBe("person.email_taken");
    expect((await change(admin, carolId, { email: "nonsense" })).status).toBe(400);
    // An administrator reads everyone's; a member reads their own and nobody else's, here and on me.
    const asAdmin = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(asAdmin.items.find((person) => person.id === bobId)?.email).toBe("bob@example.test");
    const asCarol = await readAs(restPeopleSchema, carol, REST_ROUTES.people);
    expect(asCarol.items.find((person) => person.id === bobId)?.email).toBeUndefined();
    expect(asCarol.items.find((person) => person.id === carolId)?.email).toBeNull();
    expect((await readAs(restMeSchema, bob, REST_ROUTES.me)).person?.email).toBe(
      "bob@example.test",
    );
    // The feed says that it changed, and never the address; cleared, it says so too.
    expect((await change(admin, bobId, { email: null })).status).toBe(200);
    expect((await change(admin, bobId, { email: null })).status).toBe(200);
    const since = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=${latest}`);
    expect(since.items.map((event) => [event.kind, event.data])).toEqual([
      ["person.email_changed", { login: "bob", personId: bobId, set: true }],
      ["person.email_changed", { login: "bob", personId: bobId, set: false }],
    ]);
    expect(JSON.stringify(since.items)).not.toContain("example.test");
  });
});

describe("what a person keeps of the pages", () => {
  it("holds that they closed the line on connecting an agent, theirs alone, until they say otherwise (ADR-0348)", async () => {
    const mine = async (as: string) =>
      (await readAs(restMeSchema, as, REST_ROUTES.me)).agentLineClosed;
    expect([await mine(alice), await mine(bob)]).toEqual([false, false]);
    const told = await sendAs(restMeSchema, bob, "PATCH", REST_ROUTES.me, {
      agentLineClosed: true,
    });
    expect(told.agentLineClosed).toBe(true);
    // Another choice of theirs leaves it, and so does whatever anybody else keeps.
    await sendAs(restMeSchema, bob, "PATCH", REST_ROUTES.me, { language: null });
    expect([await mine(alice), await mine(bob)]).toEqual([false, true]);
    await sendAs(restMeSchema, bob, "PATCH", REST_ROUTES.me, { agentLineClosed: false });
    expect(await mine(bob)).toBe(false);
    for (const body of [{}, { agentLineClosed: null }, { agentLineClosed: "yes" }]) {
      const refused = await send(bob, "PATCH", REST_ROUTES.me, body);
      expect([refused.status, await errorOf(refused)]).toEqual([400, "request.invalid"]);
    }
    // Nobody signed in is told of nobody's.
    const nobody = restMeSchema.parse(await (await get({}, REST_ROUTES.me)).json());
    expect(nobody.agentLineClosed).toBeUndefined();
  });
});

describe("who is in", () => {
  const admins = () =>
    createHarness(h.testDatabase, { providers: [createFixtureProvider()], admins: ["carol"] });
  const change = (
    h2: Harness,
    cookie: string,
    path: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: unknown,
  ) => apiOf(h2).send(cookie, method, path, body);
  const idOf = async (cookie: string, login: string) =>
    (await readAs(restPeopleSchema, cookie, REST_ROUTES.people)).items.find(
      (person) => person.login.toLowerCase() === login,
    )?.id ?? "";

  it("lets a login in by listing it, for an administrator, and takes a listing away", async () => {
    const named = admins();
    const carol = await named.signIn("carol");
    const list = (cookie: string, body: unknown) =>
      change(named, cookie, REST_ROUTES.listings, "POST", body);
    const byMember = await list(bob, { host: "gh", login: "dana" });
    expect(byMember.status).toBe(403);
    expect(await errorOf(byMember)).toBe("auth.forbidden");
    const elsewhere = await apiOf(named).send({ cookie: carol }, "POST", REST_ROUTES.listings, {
      host: "gh",
      login: "dana",
    });
    expect(elsewhere.status).toBe(403);
    // A login as the host spells one, at a provider this deployment has.
    const spelled = await list(carol, { host: "gh", login: "not a login" });
    expect(spelled.status).toBe(400);
    expect(await errorOf(spelled)).toBe("request.invalid");
    const unknownHost = await list(carol, { host: "google", login: "dana@acme.test" });
    expect(unknownHost.status).toBe(400);
    expect(await errorOf(unknownHost)).toBe("listing.unknown_host");
    const made = await list(carol, { host: "gh", login: " Dana " });
    expect(made.status).toBe(201);
    const listing = restListingSchema.parse(await made.json());
    expect(listing).toMatchObject({ host: "gh", login: "Dana" });
    // Listed once, whatever the case; a person in needs no listing.
    const again = await list(carol, { host: "gh", login: "dana" });
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toBe("listing.exists");
    const member = await list(carol, { host: "gh", login: "ALICE" });
    expect(member.status).toBe(409);
    expect(await errorOf(member)).toBe("listing.exists");
    const people = await readAs(restPeopleSchema, bob, REST_ROUTES.people);
    expect(people.listed.map((item) => item.login)).toContain("Dana");
    expect(people.items.map((person) => person.login)).not.toContain("Dana");
    const latest = (await readAs(restEventsSchema, bob, `${REST_ROUTES.events}?after=0`)).items.at(
      -1,
    );
    expect(latest).toMatchObject({ kind: "person.listed", data: { login: "Dana" } });
    expect(latest?.actor?.login).toBe("carol");

    const removal = (cookie: string) =>
      change(named, cookie, `${REST_ROUTES.listings}/${listing.id}`, "DELETE");
    expect((await removal(bob)).status).toBe(403);
    expect((await removal(carol)).status).toBe(204);
    const gone = await removal(carol);
    expect(gone.status).toBe(404);
    expect(await errorOf(gone)).toBe("listing.not_found");
    const after = await readAs(restPeopleSchema, bob, REST_ROUTES.people);
    expect(after.listed.map((item) => item.login)).not.toContain("Dana");
    expect(
      (await readAs(restEventsSchema, bob, `${REST_ROUTES.events}?after=0`)).items.at(-1),
    ).toMatchObject({ kind: "person.unlisted", data: { login: "Dana" } });
  });

  it("deactivates a person, who is out at once and everywhere, and takes them back in", async () => {
    const named = admins();
    const carol = await named.signIn("carol");
    const bobId = await idOf(carol, "bob");
    const standing = (cookie: string, id: string, status: string) =>
      change(named, cookie, `${REST_ROUTES.people}/${id}`, "PATCH", { status });
    const byMember = await standing(bob, bobId, "deactivated");
    expect(byMember.status).toBe(403);
    const out = await standing(carol, bobId, "deactivated");
    expect(out.status).toBe(200);
    const deactivated = restPersonSchema.parse(await out.json());
    expect(deactivated).toMatchObject({ login: "bob", status: "deactivated" });
    expect(deactivated.deactivatedAt).not.toBeNull();
    // Bob's session is nothing now, and nothing may be assigned to him or list him.
    expect((await get(bob, REST_ROUTES.people)).status).toBe(401);
    const assigned = await send(alice, "POST", `${IN}/tasks`, {
      title: "For nobody",
      workerIds: [bobId],
    });
    expect(assigned.status).toBe(400);
    expect(await errorOf(assigned)).toBe("task.invalid_worker");
    const project = await h.project(alice, {
      key: "closed",
      name: "Closed",
      visibility: "private",
    });
    const listed = await send(alice, "POST", `${projectPath(project.key)}/members`, {
      personId: bobId,
    });
    expect(listed.status).toBe(400);
    expect(await errorOf(listed)).toBe("member.invalid_person");
    // Still everyone's to see, as deactivated, those in first.
    const people = await readAs(restPeopleSchema, alice, REST_ROUTES.people);
    expect(people.items.map((person) => [person.login, person.status])).toEqual([
      ["Alice", "active"],
      ["carol", "active"],
      ["bob", "deactivated"],
    ]);
    // What is already so writes nothing; back in, the listing is his again.
    const before = (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items
      .length;
    expect((await standing(carol, bobId, "deactivated")).status).toBe(200);
    const back = await standing(carol, bobId, "active");
    expect(back.status).toBe(200);
    expect(restPersonSchema.parse(await back.json())).toMatchObject({
      status: "active",
      deactivatedAt: null,
    });
    const events = (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items;
    expect(events.length).toBe(before + 1);
    expect(events.at(-1)).toMatchObject({ kind: "person.reactivated", data: { login: "bob" } });
    expect((await get(bob, REST_ROUTES.people)).status).toBe(200);
    // The board keeps at least one administrator in.
    const carolId = await idOf(carol, "carol");
    const aliceId = await idOf(carol, "alice");
    expect(
      (await change(named, carol, `${REST_ROUTES.people}/${aliceId}`, "PATCH", { role: "member" }))
        .status,
    ).toBe(200);
    const last = await standing(carol, carolId, "deactivated");
    expect(last.status).toBe(409);
    expect(await errorOf(last)).toBe("person.last_admin");
    const nothing = await change(named, carol, `${REST_ROUTES.people}/${bobId}`, "PATCH", {});
    expect(nothing.status).toBe(400);
    const nobody = await standing(carol, "0199c4d8-0000-7000-8000-000000000099", "deactivated");
    expect(nobody.status).toBe(404);
  });
});

describe("who sees whom (ADR-0035)", () => {
  let named: Harness;
  let admin: string;
  let owner: string;
  let member: string;
  let ownerId: string;
  let memberId: string;
  let adminId: string;
  const on = apiOf(lazily(() => named));
  const asAdmin = (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
    on.send(admin, method, path, body);

  beforeAll(async () => {
    named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["carol"],
    });
    admin = await named.signIn("carol");
    owner = alice;
    member = bob;
    const people = await readAs(restPeopleSchema, owner, REST_ROUTES.people);
    const idOf = (login: string) => people.items.find((person) => person.login === login)?.id ?? "";
    ownerId = idOf("Alice");
    memberId = idOf("bob");
    adminId = idOf("carol");
  });

  it("lists everyone of the workspace as a member of a project open to it, and lists only owners there", async () => {
    const before = await latestEventIn(owner);
    // A person's row is dated by the database and a project by the console's clock, and the two
    // need not agree to the second: bob's joining is dated here, on either side of the project's
    // making, by the project's own date.
    const project = await readAs(restProjectSchema, owner, IN);
    const made = Date.parse(project.createdAt);
    const joined = (at: Date) =>
      drizzleOf(h.database)
        .update(peopleTable)
        .set({ createdAt: at })
        .where(eq(peopleTable.login, "bob"));
    const bobsRow = async () =>
      (await readAs(restMembersSchema, member, `${IN}/members`)).items.find(
        (item) => item.person.login === "bob",
      );
    // A member without a listing is one since the later of the project's making and their joining.
    const DAY_MS = 86_400_000;
    const afterIt = new Date(made + DAY_MS);
    await joined(afterIt);
    expect((await bobsRow())?.addedAt).toBe(afterIt.toISOString());
    await joined(new Date(made - DAY_MS));
    expect((await bobsRow())?.addedAt).toBe(project.createdAt);
    const everyone = await readAs(restMembersSchema, member, `${IN}/members`);
    expect(everyone.items.map((item) => [item.person.login, item.role, item.listed])).toEqual([
      ["Alice", "owner", true],
      ["bob", "member", false],
      ["carol", "owner", false],
    ]);
    // Everyone is a member already: only an owner is listed.
    const asMember = await send(owner, "POST", `${IN}/members`, { personId: memberId });
    expect(asMember.status).toBe(409);
    expect(await errorOf(asMember)).toBe("member.open_project");
    expect(
      await sendAs(
        restMemberSchema,
        owner,
        "PATCH",
        `${IN}/members/${memberId}`,
        { role: "owner" },
        200,
      ),
    ).toMatchObject({
      person: { login: "bob" },
      role: "owner",
      listed: true,
    });
    expect((await readAs(restProjectSchema, member, IN)).role).toBe("owner");
    // Back to a member: the listing goes, the membership stays.
    expect(
      await sendAs(
        restMemberSchema,
        owner,
        "PATCH",
        `${IN}/members/${memberId}`,
        { role: "member" },
        200,
      ),
    ).toMatchObject({
      person: { login: "bob" },
      role: "member",
      listed: false,
    });
    expect((await readAs(restProjectSchema, member, IN)).role).toBe("member");
    expect((await send(owner, "DELETE", `${IN}/members/${memberId}`)).status).toBe(404);
    // An administrator owns every project whatever is asked, and is listed by nothing.
    expect(
      await sendAs(
        restMemberSchema,
        owner,
        "PATCH",
        `${IN}/members/${adminId}`,
        { role: "member" },
        200,
      ),
    ).toMatchObject({
      role: "owner",
      listed: false,
    });
    const since = await readAs(restEventsSchema, owner, `${IN}/events?after=${before}`);
    expect(since.items.map((event) => [event.kind, event.data.login, event.data.role])).toEqual([
      ["project.member_changed", "bob", "owner"],
      ["project.member_changed", "bob", "member"],
    ]);
  });

  it("narrows the people a member sees to those they share a project with, when an administrator says so", async () => {
    const team = projectPath("team");
    // Alice is an administrator by now, after the tests of the roles; here she is a member who
    // owns her projects, and every project open to the workspace is private for the while, so
    // that Bob, listed nowhere, shares no project with her.
    expect(
      (await asAdmin("PATCH", `${REST_ROUTES.people}/${ownerId}`, { role: "member" })).status,
    ).toBe(200);
    const all = await on.readAs(restProjectsSchema, admin, REST_ROUTES.projects);
    const open = all.items
      .filter((project) => project.visibility === "workspace")
      .map((project) => project.key);
    for (const key of open) {
      expect((await asAdmin("PATCH", projectPath(key), { visibility: "private" })).status).toBe(
        200,
      );
    }
    await named.project(owner, { key: "team", name: "The team", visibility: "private" });
    try {
      // The setting is an administrator's, from the pages or through a token; a member may not.
      const byMember = await send(member, "PATCH", REST_ROUTES.workspace, {
        peopleVisibility: "shared_projects",
      });
      expect(byMember.status).toBe(403);
      expect(await errorOf(byMember)).toBe("auth.forbidden");
      expect((await asAdmin("PATCH", REST_ROUTES.workspace, {})).status).toBe(400);
      const changed = await asAdmin("PATCH", REST_ROUTES.workspace, {
        peopleVisibility: "shared_projects",
      });
      expect(changed.status).toBe(200);
      expect(restWorkspaceSchema.parse(await changed.json()).peopleVisibility).toBe(
        "shared_projects",
      );
      const me = await readAs(restMeSchema, member, REST_ROUTES.me);
      expect(me.workspace.peopleVisibility).toBe("shared_projects");

      // Bob shares no project with Alice now: he sees himself and the administrators, and
      // neither the logins let in nor the organization's reading; an administrator sees all.
      const narrowed = await readAs(restPeopleSchema, member, REST_ROUTES.people);
      expect(narrowed.items.map((person) => person.login)).toEqual(["bob", "carol"]);
      expect(narrowed.listed).toEqual([]);
      const whole = await on.readAs(restPeopleSchema, admin, REST_ROUTES.people);
      expect(whole.items.map((person) => person.login)).toEqual(["Alice", "bob", "carol"]);
      // Bob owns no project yet: Alice, whom he does not see, is nobody to him by her login too.
      const unowned = await readAs(restPeopleSchema, member, `${REST_ROUTES.people}?login=alice`);
      expect(unowned.items).toEqual([]);
      expect(unowned.found).toBeUndefined();
      await named.project(member, { key: "bobs", name: "Bob's own", visibility: "private" });
      // Alice, an owner, finds Bob by his exact login, so as to list him; Bob, who owns a project
      // of his own now, finds Alice the same way though his list does not show her; nobody is nobody.
      // Whom the asker does not see is answered apart, with what listing them needs and no more:
      // never their role, whether they are in, what let them in, their language, their title,
      // whom they report to or their teams.
      const found = await readAs(restPeopleSchema, owner, `${REST_ROUTES.people}?login=BOB`);
      expect(found.items).toEqual([]);
      const raw = (await (await get(owner, `${REST_ROUTES.people}?login=BOB`)).json()) as {
        found: Record<string, unknown>;
      };
      expect(Object.keys(raw.found).sort()).toEqual([
        "avatar",
        "avatarParts",
        "handle",
        "id",
        "kind",
        "login",
        "name",
      ]);
      expect(raw.found).toMatchObject({ id: memberId, login: "bob", kind: "person", handle: null });
      const byOwner = await readAs(restPeopleSchema, member, `${REST_ROUTES.people}?login=alice`);
      expect(byOwner.items).toEqual([]);
      expect(byOwner.found?.login).toBe("Alice");
      expect(byOwner.listed).toEqual([]);
      // Whom the asker sees by another rule comes whole, in the list, and nobody beside it.
      const seen = await readAs(restPeopleSchema, member, `${REST_ROUTES.people}?login=carol`);
      expect(seen.items.map((person) => [person.login, person.role])).toEqual([["carol", "admin"]]);
      expect(seen.found).toBeUndefined();
      const nobody = await readAs(restPeopleSchema, member, `${REST_ROUTES.people}?login=nobody`);
      expect(nobody.items).toEqual([]);
      expect(nobody.found).toBeUndefined();
      expect((await get(member, `${REST_ROUTES.people}?login=`)).status).toBe(400);
      // An agent account is found so by its handle, with what it is called and drawn by. The row
      // is written past the API, which would tell the workspace, and goes again at once.
      const avatarParts = rollAvatar("mira");
      const rows = drizzleOf(h.database);
      const [asker] = await rows
        .select({ workspaceId: peopleTable.workspaceId })
        .from(peopleTable)
        .where(eq(peopleTable.id, ownerId));
      const [mira] = await rows
        .insert(peopleTable)
        .values({
          workspaceId: asker?.workspaceId ?? "",
          kind: "agent",
          host: "gh",
          login: "mira-acme",
          handle: "mira",
          avatarParts,
          managerId: adminId,
        })
        .returning({ id: peopleTable.id });
      try {
        const agent = await readAs(restPeopleSchema, owner, `${REST_ROUTES.people}?login=@Mira`);
        expect(agent.items).toEqual([]);
        expect(agent.found).toMatchObject({
          id: mira?.id,
          login: "mira-acme",
          kind: "agent",
          handle: "mira",
          avatarParts,
        });
      } finally {
        await rows.delete(peopleTable).where(eq(peopleTable.id, mira?.id ?? ""));
      }
      // The workspace's own events say who is in: not Bob's to read while narrowed.
      const events = await get(member, `${REST_ROUTES.events}?after=0`);
      expect(events.status).toBe(403);
      expect(await errorOf(events)).toBe("auth.forbidden");
      // Listed in Alice's project, Bob sees her.
      expect((await send(owner, "POST", `${team}/members`, { personId: memberId })).status).toBe(
        201,
      );
      const shared = await readAs(restPeopleSchema, member, REST_ROUTES.people);
      expect(shared.items.map((person) => person.login)).toEqual(["Alice", "bob", "carol"]);
      // And finds her whole by her login now, as anyone he sees.
      const sharing = await readAs(restPeopleSchema, member, `${REST_ROUTES.people}?login=alice`);
      expect(sharing.items.map((person) => [person.login, person.role])).toEqual([
        ["Alice", "member"],
      ]);
      expect(sharing.found).toBeUndefined();
      // The change is told to the workspace, by its field.
      const own = await on.readAs(restEventsSchema, admin, `${REST_ROUTES.events}?after=0`);
      expect(own.items.at(-1)).toMatchObject({
        kind: "workspace.updated",
        data: { fields: ["peopleVisibility"] },
      });
    } finally {
      expect(
        (await asAdmin("PATCH", REST_ROUTES.workspace, { peopleVisibility: "everyone" })).status,
      ).toBe(200);
      for (const key of open) {
        expect((await asAdmin("PATCH", projectPath(key), { visibility: "workspace" })).status).toBe(
          200,
        );
      }
      expect(
        (await asAdmin("PATCH", `${REST_ROUTES.people}/${ownerId}`, { role: "admin" })).status,
      ).toBe(200);
    }
  });

  it("keeps the day the week begins on and the time zone, for an administrator, and knows a zone by its name", async () => {
    const changed = await asAdmin("PATCH", REST_ROUTES.workspace, {
      weekStart: "monday",
      timeZone: "Asia/Seoul",
    });
    expect(changed.status).toBe(200);
    expect(restWorkspaceSchema.parse(await changed.json())).toMatchObject({
      weekStart: "monday",
      timeZone: "Asia/Seoul",
    });
    const me = await readAs(restMeSchema, member, REST_ROUTES.me);
    expect(me.workspace).toMatchObject({ weekStart: "monday", timeZone: "Asia/Seoul" });
    const unknown = await asAdmin("PATCH", REST_ROUTES.workspace, {
      timeZone: "Mars/Olympus_Mons",
    });
    expect(unknown.status).toBe(400);
    expect(await errorOf(unknown)).toBe("request.invalid");
    expect(
      (await asAdmin("PATCH", REST_ROUTES.workspace, { timeZone: "not a zone!" })).status,
    ).toBe(400);
    expect((await asAdmin("PATCH", REST_ROUTES.workspace, { weekStart: "tuesday" })).status).toBe(
      400,
    );
    const back = await asAdmin("PATCH", REST_ROUTES.workspace, {
      weekStart: "auto",
      timeZone: null,
    });
    expect(back.status).toBe(200);
    expect(restWorkspaceSchema.parse(await back.json())).toMatchObject({
      weekStart: "auto",
      timeZone: null,
    });
  });

  it("keeps the workspace's language, one the console speaks, for whoever has none of their own (ADR-0081)", async () => {
    const before = await readAs(restMeSchema, member, REST_ROUTES.me);
    expect(before.workspace.language).toBeNull();
    const set = await asAdmin("PATCH", REST_ROUTES.workspace, { language: "ko" });
    expect(set.status, await set.clone().text()).toBe(200);
    expect(restWorkspaceSchema.parse(await set.json())).toMatchObject({ language: "ko" });
    const me = await readAs(restMeSchema, member, REST_ROUTES.me);
    expect(me.workspace.language).toBe("ko");
    // Only a language the console speaks, and a tag, not a name.
    for (const language of ["fr", "ko-KR", "Korean", ""]) {
      const refused = await asAdmin("PATCH", REST_ROUTES.workspace, { language });
      expect(refused.status, language).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    const back = await asAdmin("PATCH", REST_ROUTES.workspace, { language: null });
    expect(back.status).toBe(200);
    expect(restWorkspaceSchema.parse(await back.json())).toMatchObject({ language: null });
  });
});

describe("teams", () => {
  it("keeps teams: a key, a name and its members, made by an administrator, read by everyone with the members they see (ADR-0073, ADR-0074)", async () => {
    // An administrator keeps the teams; a member reads them. Two people no other test leans on,
    // since the harness makes one of them an administrator of the shared workspace.
    const keeping = createHarness(h.testDatabase, {
      providers: [createFixtureProvider(), createFixtureProvider("google")],
      listed: ["dave@acme.test", "erin@mail.test"],
      admins: ["erin@mail.test"],
    });
    const on = apiOf(keeping);
    const admin = await keeping.signIn("erin");
    const member = await keeping.signIn("dave");
    const read = async (cookie: string, path: string) => (await on.get(cookie, path)).json();
    const people = restPeopleSchema.parse(await read(admin, REST_ROUTES.people));
    const bobId = people.items.find((person) => person.login === "dave@acme.test")?.id ?? "";
    const team = await on.sendAs(
      restTeamSchema,
      admin,
      "POST",
      REST_ROUTES.teams,
      {
        key: "platform",
        name: "Platform",
      },
      201,
    );
    expect(team).toMatchObject({ key: "platform", name: "Platform", memberIds: [] });
    // A member keeps no team; a name is one per workspace, whatever its case; a key is one among
    // the teams' keys and the projects' keys alike, in a project key's shape.
    expect(
      (await on.send(member, "POST", REST_ROUTES.teams, { key: "ops", name: "Ops" })).status,
    ).toBe(403);
    const nameTaken = await on.send(admin, "POST", REST_ROUTES.teams, {
      key: "p2",
      name: "platform",
    });
    expect(nameTaken.status).toBe(409);
    expect(await nameTaken.json()).toMatchObject({ error: { code: "team.name_taken" } });
    const keyTaken = await on.send(admin, "POST", REST_ROUTES.teams, {
      key: "platform",
      name: "Another",
    });
    expect(await keyTaken.json()).toMatchObject({ error: { code: "team.key_taken" } });
    const project = await on.send(admin, "POST", REST_ROUTES.projects, {
      key: "atlas",
      name: "Atlas",
    });
    expect(project.status, await project.clone().text()).toBe(201);
    const projectsKey = await on.send(admin, "POST", REST_ROUTES.teams, {
      key: "atlas",
      name: "Atlas",
    });
    expect(projectsKey.status).toBe(409);
    expect(await projectsKey.json()).toMatchObject({ error: { code: "team.key_taken" } });
    const teamsKey = await on.send(admin, "POST", REST_ROUTES.projects, {
      key: "platform",
      name: "Platform",
    });
    expect(teamsKey.status).toBe(409);
    expect(await teamsKey.json()).toMatchObject({ error: { code: "project.key_taken" } });
    // A name is one line of words: a control or an invisible character is refused.
    for (const name of [
      `Ops${String.fromCodePoint(0x202e)}`,
      `Ops${String.fromCodePoint(0x1b)}[2J`,
    ]) {
      expect((await on.send(admin, "POST", REST_ROUTES.teams, { key: "odd", name })).status).toBe(
        400,
      );
    }
    for (const key of ["Platform", "-ops", "new", "a b", "x".repeat(41)]) {
      expect((await on.send(admin, "POST", REST_ROUTES.teams, { key, name: "Odd" })).status).toBe(
        400,
      );
    }
    expect((await on.send(admin, "POST", REST_ROUTES.teams, { name: "Keyless" })).status).toBe(400);
    expect(
      (
        await on.sendAs(
          restTeamSchema,
          admin,
          "POST",
          `${REST_ROUTES.teams}/platform/members`,
          {
            personId: bobId,
          },
          200,
        )
      ).memberIds,
    ).toEqual([bobId]);
    // A team is renamed, its key staying: a key sent to change it is not read.
    expect(
      await on.sendAs(
        restTeamSchema,
        admin,
        "PATCH",
        `${REST_ROUTES.teams}/platform`,
        {
          name: "Platform team",
          key: "elsewhere",
        },
        200,
      ),
    ).toMatchObject({
      key: "platform",
      name: "Platform team",
    });
    // Everyone reads the teams, and the people listing names each person's teams by key.
    const listed = restTeamsSchema.parse(await read(member, REST_ROUTES.teams));
    expect(listed.items).toEqual([
      expect.objectContaining({
        id: team.id,
        key: "platform",
        name: "Platform team",
        memberIds: [bobId],
      }),
    ]);
    const listedPeople = restPeopleSchema.parse(await read(member, REST_ROUTES.people));
    expect(listedPeople.items.find((person) => person.id === bobId)?.teams).toEqual(["platform"]);
    // A team is found by its key alone: not by its id, nor by a key no team has.
    expect((await on.send(admin, "DELETE", `${REST_ROUTES.teams}/${team.id}`)).status).toBe(404);
    expect((await on.send(admin, "DELETE", `${REST_ROUTES.teams}/elsewhere`)).status).toBe(404);
    // The person is taken out, once; the team is removed with what it held, once.
    const left = await on.send(admin, "DELETE", `${REST_ROUTES.teams}/platform/members/${bobId}`);
    expect(left.status).toBe(200);
    expect(
      (await on.send(admin, "DELETE", `${REST_ROUTES.teams}/platform/members/${bobId}`)).status,
    ).toBe(409);
    expect((await on.send(admin, "DELETE", `${REST_ROUTES.teams}/platform`)).status).toBe(204);
    expect((await on.send(admin, "DELETE", `${REST_ROUTES.teams}/platform`)).status).toBe(404);
    // The feed says each step, as the workspace's own, with the team's key.
    const events = restEventsSchema.parse(await read(admin, `${REST_ROUTES.events}?after=0`));
    expect(
      events.items
        .filter((event) => event.kind.startsWith("team."))
        .map((event) => [
          event.kind,
          event.data.team,
          event.data.key,
          event.data.login ?? event.data.name,
        ]),
    ).toEqual(
      expect.arrayContaining([
        ["team.created", "Platform", "platform", undefined],
        ["team.member_added", "Platform", "platform", "dave@acme.test"],
        ["team.renamed", "Platform team", "platform", "Platform"],
        ["team.member_removed", "Platform team", "platform", "dave@acme.test"],
        ["team.removed", "Platform team", "platform", undefined],
      ]),
    );
  });
});

// Last: whom the organization lets in is nobody at a console that names none, as the others here do.
describe("the organization at the git host", () => {
  it("says who is in, by the account's id, when the worker reads it; and nobody else may", async () => {
    const organization = createFixtureOrganization({ Alice: "1001", bob: "1002" });
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      organization,
      admins: ["carol"],
    });
    const on = apiOf(named);
    const carol = await named.signIn("carol");
    const aliceIn = await named.signIn("alice");
    const bobIn = await named.signIn("bob");
    // Everything is asked of the harness that names the organization: the base one names none.
    const latest = async () =>
      (await on.readAs(restEventsSchema, carol, `${REST_ROUTES.events}?after=0`)).items.at(-1);
    const people = await on.readAs(restPeopleSchema, carol, REST_ROUTES.people);
    expect(people.organization).toEqual({ host: "gh", name: "acme", syncedAt: null });
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    expect(people.items.find((person) => person.id === bobId)?.source).toBe("organization");
    // Not an administrator's to change.
    const out = await on.send(carol, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
      status: "deactivated",
    });
    expect(out.status).toBe(409);
    expect(await errorOf(out)).toBe("person.of_organization");

    const workspace = await ensureWorkspace(h.database, {
      name: "Acme",
      now: new Date(),
    });
    const logs: Record<string, unknown>[] = [];
    const sync = new OrganizationSync({
      database: h.database,
      organization,
      workspaceId: async () => workspace.id,
      clock: { now: () => new Date() },
      logger: pino(
        { level: "info" },
        { write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>) },
      ),
    });
    // Bob leaves the organization: out at once, and the board is told by nobody.
    organization.members.delete("bob");
    await sync.sync();
    const after = await on.readAs(restPeopleSchema, carol, REST_ROUTES.people);
    expect(after.organization?.syncedAt).not.toBeNull();
    expect(after.items.find((person) => person.id === bobId)).toMatchObject({
      status: "deactivated",
      source: "organization",
    });
    expect((await on.get(bobIn, REST_ROUTES.people)).status).toBe(401);
    expect((await on.get(aliceIn, REST_ROUTES.people)).status).toBe(200);
    expect(await latest()).toMatchObject({
      kind: "person.deactivated",
      actor: null,
      data: { login: "bob" },
    });
    // Back in the organization under a new login, Bob is back in here: the id says it is him.
    organization.members.set("robert", "1002");
    await sync.sync();
    expect((await on.get(bobIn, REST_ROUTES.people)).status).toBe(200);
    expect(await latest()).toMatchObject({ kind: "person.reactivated", data: { login: "bob" } });
    // Nobody listed, or the host away: nothing changes.
    const before = (await latest())?.id;
    organization.members.clear();
    await sync.sync();
    organization.members.set("Alice", "1001");
    organization.unreachable(true);
    await sync.sync();
    organization.unreachable(false);
    expect((await on.get(bobIn, REST_ROUTES.people)).status).toBe(200);
    expect((await latest())?.id).toBe(before);
    expect(logs.filter((line) => String(line.msg).includes("nothing changed"))).toHaveLength(2);
    // Carol, named by the operator, is nobody of the organization's: the sync leaves her be.
    expect((await on.get(carol, REST_ROUTES.people)).status).toBe(200);
    await sync.close();
  });
});
