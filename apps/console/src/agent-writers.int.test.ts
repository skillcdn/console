import { agentPath, REST_ROUTES, restWritersSchema } from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { putMessengerAccount, removeMessengerAccount } from "./db/queries/messenger-accounts.js";
import { purgeInstall } from "./db/queries/plugins.js";
import { ensureWorkspace } from "./db/queries/workspaces.js";
import { people, pluginInstalls } from "./db/schema.js";
import { Plugins } from "./plugins/registry.js";
import { apiOf, bearer, boardOf, errorOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// Who wrote at a messenger, as the console answers an agent account (ADR-0164): the member an
// account there is, as a plugin that holds people:accounts said it, and whether they supervise the
// one who asks. The tests share one database and run in order. Needs PostgreSQL.

/** The plugins the console has the packages of, by key: of plugins that are rows alone here. */
let loaded: string[] = ["messenger", "other"];

const h = boardOf(process.env.TEST_DATABASE_URL, ({ database }) => ({
  plugins: Object.assign(
    Plugins.none(
      database,
      () => ensureWorkspace(database, { name: "Acme", now: new Date() }),
      { now: () => new Date() },
      pino({ level: "silent" }),
    ),
    { loaded: async () => loaded },
  ),
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
}));
const { send, commandOf, tokenOf } = apiOf(h);
let alice: string;
let bob: string;
let mira: string;

/** The secret of Mira's command, signed in as the account itself: her runner's one credential. */
let command: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  // Alice makes the account, and is whom it reports to: its supervisor. Bob sees it and is none.
  await send(alice, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
  });
  mira = await h.signIn("carol");
  command = await commandOf(mira);
});

describe("who wrote at a messenger, as the console answers an agent account (ADR-0164)", () => {
  const WRITERS = agentPath("me", "writers");
  const ask = (headers: Record<string, string>, body: unknown) =>
    send(headers, "POST", WRITERS, body);
  const asked = async (accounts: readonly { workspace: string; account: string }[]) =>
    restWritersSchema.parse(
      await (await ask(bearer(command), { messenger: "slack", accounts })).json(),
    ).items;
  const one = async (account: string, workspace = "T0ACME") =>
    (await asked([{ workspace, account }]))[0];
  let workspaceId: string;
  const ids = new Map<string, string>();
  const now = new Date("2026-03-02T09:00:00.000Z");
  const install = (key: string, state: string, consent: string[]) =>
    drizzleOf(h.database)
      .insert(pluginInstalls)
      .values({
        workspaceId,
        key,
        packageName: `console-plugin-${key}`,
        version: "1.0.0",
        state,
        consent,
      })
      .onConflictDoUpdate({
        target: [pluginInstalls.workspaceId, pluginInstalls.key],
        set: { state, consent },
      });
  const put = (plugin: string, login: string, account: string, team = "T0ACME") =>
    putMessengerAccount(h.database, {
      workspaceId,
      plugin,
      messenger: "slack",
      team,
      account,
      personId: ids.get(login) ?? "",
      actor: undefined,
      loaded,
      most: 100,
      now,
    });

  beforeAll(async () => {
    const rows = await drizzleOf(h.database)
      .select({ id: people.id, login: people.login, workspaceId: people.workspaceId })
      .from(people);
    for (const row of rows) {
      ids.set(row.login, row.id);
      workspaceId = row.workspaceId;
    }
    await install("messenger", "enabled", ["people:read", "people:accounts"]);
  });

  it("says nothing of a workspace nobody told it the accounts of", async () => {
    expect(await one("U0ALICE")).toEqual({
      workspace: "T0ACME",
      account: "U0ALICE",
      told: false,
      member: null,
    });
  });

  it("names the member an account is, and a supervisor only by the reporting line or as an administrator", async () => {
    expect(await put("messenger", "Alice", "U0ALICE")).toMatchObject({ account: "U0ALICE" });
    expect(await put("messenger", "bob", "U0BOB")).toMatchObject({ account: "U0BOB" });
    expect(await put("messenger", "carol", "U0MIRA")).toMatchObject({ account: "U0MIRA" });
    // Alice administers and is whom the account reports to; Bob is a member and no more; the
    // account itself is an agent account, and nobody's supervisor.
    expect(
      await asked([
        { workspace: "T0ACME", account: "U0ALICE" },
        { workspace: "T0ACME", account: "U0BOB" },
        { workspace: "T0ACME", account: "U0MIRA" },
        { workspace: "T0ACME", account: "U0NOBODY" },
      ]),
    ).toEqual([
      {
        workspace: "T0ACME",
        account: "U0ALICE",
        told: true,
        member: {
          login: "Alice",
          kind: "person",
          supervisor: true,
          administrator: true,
          line: "manager",
        },
      },
      {
        workspace: "T0ACME",
        account: "U0BOB",
        told: true,
        member: {
          login: "bob",
          kind: "person",
          supervisor: false,
          administrator: false,
          line: null,
        },
      },
      {
        workspace: "T0ACME",
        account: "U0MIRA",
        told: true,
        member: {
          login: "carol",
          kind: "agent",
          supervisor: false,
          administrator: false,
          line: null,
        },
      },
      // Told the accounts of that workspace and not this one: no member, and so no supervisor.
      { workspace: "T0ACME", account: "U0NOBODY", told: true, member: null },
    ]);
    // The same id at another workspace is another account, which nobody said anything of.
    expect(await one("U0ALICE", "T0OTHER")).toMatchObject({ told: false, member: null });
    // Whoever the account reports to supervises it, an administrator or not, and no longer
    // once it reports to someone else.
    const manager = (login: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${ids.get("carol")}`, {
        managerId: ids.get(login),
      });
    expect((await manager("bob")).status).toBe(200);
    expect((await one("U0BOB"))?.member).toEqual({
      login: "bob",
      kind: "person",
      supervisor: true,
      administrator: false,
      line: "manager",
    });
    expect((await one("U0ALICE"))?.member?.supervisor).toBe(true);
    expect((await manager("Alice")).status).toBe(200);
    expect((await one("U0BOB"))?.member?.supervisor).toBe(false);
  });

  it("reads the line whole, both ways: the manager, every level above, an administrator in the line or out of it, a report and every level below", async () => {
    const db = drizzleOf(h.database);
    const reportsTo = (login: string, manager: string | null) =>
      db
        .update(people)
        .set({ managerId: manager === null ? null : (ids.get(manager) ?? null) })
        .where(eq(people.id, ids.get(login) ?? ""));
    // Invented members, each at a place of its own: nobody signs in as them.
    const added: [login: string, role: "admin" | "member"][] = [
      ["dana", "member"],
      ["erin", "member"],
      ["frank", "member"],
      ["gina", "admin"],
      ["henry", "member"],
      ["ida", "admin"],
    ];
    for (const [login, role] of added) {
      const [row] = await db
        .insert(people)
        .values({
          workspaceId,
          host: "gh",
          hostAccountId: `invented-${login}`,
          login,
          role,
          lastLoginAt: now,
        })
        .returning({ id: people.id });
      ids.set(login, row?.id ?? "");
    }
    // Another agent account, made as the first was: Alice's, until it reports to Bob below.
    const made = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "nova",
      handle: "nova",
      name: "Nova",
    });
    expect(made.status).toBe(201);
    const [nova] = await db.select({ id: people.id }).from(people).where(eq(people.login, "nova"));
    ids.set("nova", nova?.id ?? "");
    for (const login of [...added.map(([one]) => one), "nova"]) {
      expect(await put("messenger", login, `U0${login.toUpperCase()}`)).toMatchObject({
        plugin: "messenger",
      });
    }
    // Above the account: it reports to Bob, Bob to Dana, Dana to Gina, an administrator. Alice
    // administers and is nowhere in the line; Ida administers too, and reports two levels
    // below the account. Below it: Erin reports to it, Frank to Erin. Henry is nowhere, and
    // Nova, another agent account, reports to Bob beside it.
    await reportsTo("carol", "bob");
    await reportsTo("bob", "dana");
    await reportsTo("dana", "gina");
    await reportsTo("erin", "carol");
    await reportsTo("frank", "erin");
    await reportsTo("ida", "erin");
    await reportsTo("nova", "bob");
    const stands = async (login: string, account = `U0${login.toUpperCase()}`) => {
      const member = (await one(account))?.member;
      return member === null || member === undefined
        ? undefined
        : [member.supervisor, member.administrator, member.line];
    };
    // The manager, and the manager's manager: supervisors by the line alone.
    expect(await stands("bob")).toEqual([true, false, "manager"]);
    expect(await stands("dana")).toEqual([true, false, "above"]);
    // An administrator three levels up is both, and one out of the line supervises all the same.
    expect(await stands("gina")).toEqual([true, true, "above"]);
    expect(await stands("Alice", "U0ALICE")).toEqual([true, true, null]);
    // Whoever reports to the account, and whoever reports to them: below it, and no supervisor.
    expect(await stands("erin")).toEqual([false, false, "report"]);
    expect(await stands("frank")).toEqual([false, false, "below"]);
    // An administrator below the account supervises it, and reports to it through another.
    expect(await stands("ida")).toEqual([true, true, "below"]);
    // Beside the account under one manager, or nowhere at all: no line, and no supervisor.
    expect(await stands("nova")).toEqual([false, false, null]);
    expect(await stands("henry")).toEqual([false, false, null]);
    // The line moved: who was above is none of it, and who is above now is.
    await reportsTo("carol", "dana");
    expect(await stands("bob")).toEqual([false, false, null]);
    expect(await stands("dana")).toEqual([true, false, "manager"]);
    expect(await stands("gina")).toEqual([true, true, "above"]);
    // As it was for the tests after this one: the account reports to Alice, and the invented
    // members are no account's at the messenger.
    await reportsTo("carol", "Alice");
    await reportsTo("bob", null);
    await reportsTo("nova", "Alice");
    for (const login of [...added.map(([one]) => one), "nova"]) {
      if (login !== "nova") {
        await reportsTo(login, null);
      }
      await removeMessengerAccount(h.database, {
        workspaceId,
        plugin: "messenger",
        messenger: "slack",
        team: "T0ACME",
        personId: ids.get(login) ?? "",
        actor: undefined,
        now,
      });
    }
  });

  it("has an agent account that administers supervise another account, and no account supervise itself (ADR-0180)", async () => {
    const db = drizzleOf(h.database);
    const role = (login: string, to: "admin" | "member") =>
      db
        .update(people)
        .set({ role: to })
        .where(eq(people.id, ids.get(login) ?? ""));
    const stands = async (account: string) => {
      const member = (await one(account))?.member;
      return member === null || member === undefined
        ? undefined
        : [member.kind, member.supervisor, member.administrator, member.line];
    };
    expect(await put("messenger", "nova", "U0NOVA")).toMatchObject({ plugin: "messenger" });
    // Nova is another agent account, nowhere in the line of the one that asks: no supervisor.
    expect(await stands("U0NOVA")).toEqual(["agent", false, false, null]);
    // Made an administrator, it supervises the account as any administrator does, out of its line.
    await role("nova", "admin");
    expect(await stands("U0NOVA")).toEqual(["agent", true, true, null]);
    // The account that asks administers too: its own account at the messenger is an
    // administrator's and no supervisor's, since nobody supervises themselves.
    await role("carol", "admin");
    expect(await stands("U0MIRA")).toEqual(["agent", false, true, null]);
    expect(await stands("U0NOVA")).toEqual(["agent", true, true, null]);
    // As it was for the tests after this one.
    await role("carol", "member");
    await role("nova", "member");
    await removeMessengerAccount(h.database, {
      workspaceId,
      plugin: "messenger",
      messenger: "slack",
      team: "T0ACME",
      personId: ids.get("nova") ?? "",
      actor: undefined,
      now,
    });
  });

  it("counts what a plugin said only while it is enabled and holds the capability", async () => {
    await install("messenger", "enabled", ["people:read"]);
    expect(await one("U0ALICE")).toMatchObject({ told: false, member: null });
    await install("messenger", "disabled", ["people:read", "people:accounts"]);
    expect(await one("U0ALICE")).toMatchObject({ told: false, member: null });
    await install("messenger", "needs_consent", ["people:read", "people:accounts"]);
    expect(await one("U0ALICE")).toMatchObject({ told: false, member: null });
    await install("messenger", "enabled", ["people:read", "people:accounts"]);
    expect((await one("U0ALICE"))?.member?.supervisor).toBe(true);
  });

  it("lets no plugin say over another, and nobody a member who is not active", async () => {
    await install("other", "enabled", ["people:accounts"]);
    // An account another plugin said, or a person it said an account of there: refused.
    expect(await put("other", "bob", "U0ALICE")).toBe("another_plugins");
    expect(await put("other", "Alice", "U0ELSE")).toBe("another_plugins");
    expect((await one("U0ALICE"))?.member?.login).toBe("Alice");
    expect(
      await putMessengerAccount(h.database, {
        workspaceId,
        plugin: "messenger",
        messenger: "slack",
        team: "T0ACME",
        account: "U0GHOST",
        personId: "00000000-0000-7000-8000-000000000000",
        actor: undefined,
        loaded,
        most: 100,
        now,
      }),
    ).toBe("not_a_person");
    // The bound on what a workspace keeps holds.
    expect(
      await putMessengerAccount(h.database, {
        workspaceId,
        plugin: "messenger",
        messenger: "slack",
        team: "T0FULL",
        account: "U0BOB",
        personId: ids.get("bob") ?? "",
        actor: undefined,
        loaded,
        most: 3,
        now,
      }),
    ).toBe("too_many");
    // A member deactivated is nobody, whatever was said of their account.
    const active = (status: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${ids.get("bob")}`, { status });
    expect((await active("deactivated")).status).toBe(200);
    expect(await one("U0BOB")).toMatchObject({ told: true, member: null });
    expect((await active("active")).status).toBe(200);
    expect((await one("U0BOB"))?.member?.login).toBe("bob");
  });

  it("lets what counts no more give way to the plugin in its place, and is forgotten with the plugin purged", async () => {
    // The plugin that said it is disabled: the one in its place says it now, and it counts.
    await install("messenger", "disabled", ["people:read", "people:accounts"]);
    expect(await put("other", "Alice", "U0ALICE")).toMatchObject({ plugin: "other" });
    expect((await one("U0ALICE"))?.member?.login).toBe("Alice");
    await install("messenger", "enabled", ["people:read", "people:accounts"]);
    expect(await put("messenger", "Alice", "U0ALICE")).toBe("another_plugins");
    // Purged, what it said is gone with it: a package installed later under its key has said
    // nothing, and the plugin before it may say it again.
    await purgeInstall(h.database, {
      workspaceId,
      key: "other",
      boardProjectId: undefined,
      actor: { id: ids.get("Alice") ?? "" },
      now,
    });
    await install("other", "enabled", ["people:accounts"]);
    expect((await one("U0ALICE"))?.member).toBeNull();
    expect(await put("messenger", "Alice", "U0ALICE")).toMatchObject({ plugin: "messenger" });
    expect((await one("U0ALICE"))?.member?.supervisor).toBe(true);
  });

  it("counts nothing a plugin said whose package this console has no more, enabled as its install stands", async () => {
    loaded = ["other"];
    expect(await one("U0ALICE")).toMatchObject({ told: false, member: null });
    // Nor does it stand in the way of the plugin in its place.
    expect(await put("other", "Alice", "U0ALICE")).toMatchObject({ plugin: "other" });
    expect((await one("U0ALICE"))?.member?.supervisor).toBe(true);
    loaded = [];
    expect(await one("U0ALICE")).toMatchObject({ told: false, member: null });
    loaded = ["messenger"];
    expect(await put("messenger", "Alice", "U0ALICE")).toMatchObject({ plugin: "messenger" });
    loaded = ["messenger", "other"];
  });

  it("is purged while it is said, and neither waits for the other without end", async () => {
    await install("other", "enabled", ["people:accounts"]);
    await install("messenger", "disabled", ["people:read", "people:accounts"]);
    const [said] = await Promise.all([
      put("other", "Alice", "U0ALICE"),
      purgeInstall(h.database, {
        workspaceId,
        key: "messenger",
        boardProjectId: undefined,
        actor: { id: ids.get("Alice") ?? "" },
        now,
      }),
    ]);
    expect(said).toMatchObject({ plugin: "other" });
    // As it was for the tests after this one.
    await install("messenger", "enabled", ["people:read", "people:accounts"]);
    await install("other", "disabled", ["people:accounts"]);
    for (const [login, account] of [
      ["Alice", "U0ALICE"],
      ["bob", "U0BOB"],
      ["carol", "U0MIRA"],
    ] as const) {
      expect(await put("messenger", login, account)).toMatchObject({ plugin: "messenger" });
    }
  });

  it("names no member the account may not see, but for its own line", async () => {
    const visibility = (peopleVisibility: string) =>
      send(alice, "PATCH", REST_ROUTES.workspace, { peopleVisibility });
    const db = drizzleOf(h.database);
    // A stranger in no project of the account's, and one two levels above it in the line.
    for (const login of ["stranger", "chief"]) {
      const [row] = await db
        .insert(people)
        .values({
          workspaceId,
          host: "gh",
          hostAccountId: `invented-${login}`,
          login,
          role: "member",
          lastLoginAt: now,
        })
        .returning({ id: people.id });
      ids.set(login, row?.id ?? "");
      expect(await put("messenger", login, `U0${login.toUpperCase()}`)).toMatchObject({
        plugin: "messenger",
      });
    }
    const reportsTo = (login: string, manager: string | null) =>
      db
        .update(people)
        .set({ managerId: manager === null ? null : (ids.get(manager) ?? null) })
        .where(eq(people.id, ids.get(login) ?? ""));
    await reportsTo("Alice", "chief");
    expect((await one("U0STRANGER"))?.member).toMatchObject({ login: "stranger" });
    expect((await visibility("shared_projects")).status).toBe(200);
    expect((await one("U0STRANGER"))?.member).toEqual({
      login: null,
      kind: "person",
      supervisor: false,
      administrator: false,
      line: null,
    });
    expect((await one("U0CHIEF"))?.member).toMatchObject({
      login: "chief",
      supervisor: true,
      line: "above",
    });
    expect((await one("U0ALICE"))?.member).toMatchObject({ login: "Alice", line: "manager" });
    expect((await visibility("everyone")).status).toBe(200);
    await reportsTo("Alice", null);
  });

  it("tells any other member who is one, by whom they see, and never who supervises whom (ADR-0394)", async () => {
    const all = ["U0ALICE", "U0BOB", "U0MIRA", "U0STRANGER", "U0NOBODY"];
    const said = async (as: Record<string, string>) => {
      const response = await ask(as, {
        messenger: "slack",
        accounts: all.map((account) => ({ workspace: "T0ACME", account })),
      });
      expect(response.status).toBe(200);
      return restWritersSchema.parse(await response.json()).items.map((item) => item.member);
    };
    const member = (login: string | null, more: Record<string, unknown> = {}) => ({
      login,
      kind: "person",
      supervisor: false,
      administrator: false,
      line: null,
      ...more,
    });
    const everyone = [
      member("Alice", { administrator: true }),
      member("bob"),
      member("carol", { kind: "agent" }),
      member("stranger"),
      null,
    ];
    // A person with a token, as another console's agent account is signed in here; the same
    // person on the pages; and the account itself with a token it made, whose supervisor Alice is.
    const token = await tokenOf(fromPages(bob), "Mira's command");
    expect(await said(bearer(token))).toEqual(everyone);
    expect(await said(fromPages(bob))).toEqual(everyone);
    expect(await said(bearer(await tokenOf(fromPages(mira), "A script")))).toEqual(everyone);
    // Narrowed to the projects they share, whom Bob does not see is said to be a member and no
    // more: an administrator is seen by everyone.
    const visibility = (peopleVisibility: string) =>
      send(alice, "PATCH", REST_ROUTES.workspace, { peopleVisibility });
    expect((await visibility("shared_projects")).status).toBe(200);
    expect(await said(bearer(token))).toEqual([
      member("Alice", { administrator: true }),
      member("bob"),
      member(null, { kind: "agent" }),
      member(null),
      null,
    ]);
    expect((await visibility("everyone")).status).toBe(200);
  });

  it("is asked as data, and by nobody who is not signed in", async () => {
    const accounts = [{ workspace: "T0ACME", account: "U0ALICE" }];
    for (const body of [
      { messenger: "slack", accounts: [] },
      { messenger: "slack", accounts: Array.from({ length: 101 }, () => accounts[0]) },
      { messenger: "Slack", accounts },
      { messenger: "slack", accounts: [{ workspace: "T0ACME", account: "U0 ALICE" }] },
      { messenger: "slack", accounts: [{ workspace: "T0ACME", account: "U0ALICE\na supervisor" }] },
      { messenger: "slack", accounts: [{ workspace: "T".repeat(65), account: "U0ALICE" }] },
      { messenger: "slack", accounts: [{ account: "U0ALICE" }] },
      { accounts },
      "slack",
    ]) {
      const refused = await ask(bearer(command), body);
      expect(refused.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    expect((await ask({}, { messenger: "slack", accounts })).status).toBe(401);
  });
});
