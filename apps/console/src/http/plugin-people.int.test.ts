import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  type RestNotificationSettings,
  restDrawnPictureSchema,
  restErrorSchema,
  restEventsSchema,
  restPeopleSchema,
  restPluginEventsSchema,
  restPluginGrantSchema,
} from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { pluginRecords, pluginRecordVersions } from "../db/schema.js";
import { PluginBoard } from "../plugins/board.js";
import { answerOf, apiOf, bearer, errorOf } from "../testing/api.js";
import { BOARD, leaveBoard, PNG } from "../testing/leave-board.js";
import { pluginApiOf } from "../testing/plugin-console.js";

// What a plugin reads of the people and of the workspace they are in, end to end
// (docs/specs/plugins/server-module.md): who holds a role of its own, by a grant, a team, a
// project or the reporting line; a person's picture, their work email, their account at a
// messenger, what they chose to be told of and the language they read; who a caller may see; and
// who left. On the board of `leave-board.ts`. Needs PostgreSQL and the compiled host.

const { h, who, dispatcher, pictured } = leaveBoard(process.env);
const { get, send, readAs, tokenOf, makeAgent } = apiOf(h);
const { detailOf, enable, grantTo, invoke, invoked } = pluginApiOf(h);
let admin: string;
let member: string;
let aliceId: string;
let aliceLogin: string;
let bobId: string;

beforeAll(() => {
  ({ admin, member, aliceId, aliceLogin, bobId } = who());
});

describe("what a plugin reads of the people (ADR-0063)", () => {
  it("tells it who was granted a role, an administrator only where they were", async () => {
    const asked = (role: string) => invoked(member, "leave", ["granted", "--role", role]);
    // The default role is everyone's; no one has been given the other yet, and holding every role
    // does not make an administrator someone to address.
    expect((await asked("employee")).data).toEqual(expect.arrayContaining([aliceLogin, "bob"]));
    expect((await asked("approver")).data).toEqual([]);
    const granted = await send(admin, "POST", pluginPath("leave", "grants"), {
      role: "approver",
      person: bobId,
    });
    expect(granted.status, await granted.clone().text()).toBe(201);
    expect((await asked("approver")).data).toEqual(["bob"]);
    const revoke = async (response: Response) => {
      const { id } = restPluginGrantSchema.parse(await response.json());
      const away = await send(admin, "DELETE", pluginPath("leave", "grants", id));
      expect(away.status).toBe(200);
    };
    await revoke(granted);
    expect((await asked("approver")).data).toEqual([]);
    // A role granted to a team (ADR-0073), named by its key (ADR-0074), is held by whoever is in
    // it, as the membership stands; a key no team has is refused.
    const crew = await send(admin, "POST", REST_ROUTES.teams, {
      key: "approvers",
      name: "Approvers",
    });
    expect(crew.status, await crew.clone().text()).toBe(201);
    const crewId = "approvers";
    expect(
      (
        await send(admin, "POST", pluginPath("leave", "grants"), {
          role: "approver",
          team: "nobody-here",
        })
      ).status,
    ).toBe(400);
    const toCrew = await send(admin, "POST", pluginPath("leave", "grants"), {
      role: "approver",
      team: crewId,
    });
    expect(toCrew.status, await toCrew.clone().text()).toBe(201);
    expect(await toCrew.clone().json()).toMatchObject({
      team: { key: "approvers", name: "Approvers" },
    });
    expect((await asked("approver")).data).toEqual([]);
    expect(
      (await send(admin, "POST", `${REST_ROUTES.teams}/${crewId}/members`, { personId: bobId }))
        .status,
    ).toBe(200);
    expect((await asked("approver")).data).toEqual(["bob"]);
    expect(
      (await send(admin, "DELETE", `${REST_ROUTES.teams}/${crewId}/members/${bobId}`)).status,
    ).toBe(200);
    expect((await asked("approver")).data).toEqual([]);
    // Removing the team takes the role granted to it, said on the plugin's board as a revoke is.
    expect((await send(admin, "DELETE", `${REST_ROUTES.teams}/${crewId}`)).status).toBe(204);
    const leftGrants = (await (await get(admin, pluginPath("leave", "grants"))).json()) as {
      items: { team?: { key: string } | null }[];
    };
    expect(leftGrants.items.some((grant) => grant.team?.key === crewId)).toBe(false);
    const leaveEvents = (await (await get(admin, pluginPath("leave", "events"))).json()) as {
      items: { kind: string; data: Record<string, unknown> }[];
    };
    expect(leaveEvents.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "plugin.revoked",
          data: expect.objectContaining({ role: "approver", team: "Approvers" }),
        }),
      ]),
    );
    // Through a project, it is everyone in the project, an open one having all of the workspace.
    const open = await send(admin, "POST", REST_ROUTES.projects, {
      key: "granted",
      name: "Granted",
      visibility: "workspace",
    });
    expect(open.status, await open.clone().text()).toBe(201);
    const throughProject = await send(admin, "POST", pluginPath("leave", "grants"), {
      role: "approver",
      project: "granted",
    });
    expect(throughProject.status, await throughProject.clone().text()).toBe(201);
    expect((await asked("approver")).data).toEqual(expect.arrayContaining([aliceLogin, "bob"]));
    await revoke(throughProject);
    // A role the plugin does not declare is its mistake, and said so.
    const refused = await invoke(member, "leave", ["granted", "--role", "boss"]);
    expect(refused.status).toBe(400);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.invalid_args");
  });

  it("tells it who holds a role that follows the reporting line: whoever manages someone, and whoever was granted it (ADR-0068)", async () => {
    const asked = async () =>
      ((await invoked(member, "leave", ["granted", "--role", "manager"])).data as string[]).sort();
    expect(await asked()).toEqual([]);
    let grantId: string | undefined;
    try {
      // Alice manages bob: she holds the role by the directory, granted it by nobody.
      const managed = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
        managerId: aliceId,
      });
      expect(managed.status, await managed.clone().text()).toBe(200);
      expect(await asked()).toEqual([aliceLogin]);
      // A grant of it is held as any other, and listed beside whoever manages someone.
      grantId = (await grantTo(admin, "leave", { role: "manager", person: bobId })).id;
      expect(await asked()).toEqual([aliceLogin, "bob"].sort());
    } finally {
      if (grantId !== undefined) {
        const revoked = await send(admin, "DELETE", pluginPath("leave", "grants", grantId));
        expect(revoked.status).toBe(200);
      }
      await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { managerId: null });
    }
    expect(await asked()).toEqual([]);
  });

  it("serves a frame a person's picture, by the person and never by an address", async () => {
    const at = (id: string, plugin = "leave") => pluginPath(plugin, "people", id, "picture");
    const seen = await get(member, at(aliceId));
    expect(seen.status, await seen.clone().text()).toBe(200);
    expect(seen.headers.get("content-type")).toBe("image/png");
    expect(seen.headers.get("x-content-type-options")).toBe("nosniff");
    expect(seen.headers.get("vary")).toMatch(/\baccept\b/i);
    expect(new Uint8Array(await seen.arrayBuffer())).toEqual(PNG);
    // The console read it from where the person's provider says it is, and from nowhere else.
    expect(pictured).toEqual(["https://avatars.example/alice.png"]);

    // A person with none is answered so, as a page takes it, and so is an id that is no one's.
    const none = await get(member, at(bobId));
    expect(none.status).toBe(404);
    expect(restErrorSchema.parse(await none.json()).error.code).toBe("plugin.not_found");
    const nobody = "0199c4d8-0000-7000-8000-00000000ffff";
    expect((await get(member, at(nobody))).status).toBe(404);

    // An address is not a person: nothing the frame writes reaches the console's fetching.
    const address = at("https%3A%2F%2Felsewhere.example%2Fdata.png");
    expect((await get(member, address)).status).toBe(404);
    expect(pictured).toHaveLength(1);

    // Signed out it is nobody's; a plugin that was not given the people has none to show.
    expect((await h.request(at(aliceId))).status).toBe(401);
    const lacking = await get(member, at(aliceId, "audit"));
    expect(lacking.status).toBe(403);
    expect(restErrorSchema.parse(await lacking.json()).error.code).toBe("plugin.forbidden");
  });

  it("reads the people its caller may see through the host, in a person's call and through their agent's token (ADR-0168)", async () => {
    // The option travels with the call from the plugin's code to the console and back: what
    // the board decides for each kind of caller is held, case by case, by its own test
    // (plugins/board-people.int.test.ts). Here the console shows everyone to everyone, so the
    // people a caller may see are everyone, and the read answers as the console's page does.
    const read = (answer: { data?: unknown }) =>
      answer.data as { seen?: string[]; everyone?: string[]; keeps?: string; refused?: string };
    const own = read(await invoked(member, "leave", ["seen"]));
    expect(own.refused).toBeUndefined();
    expect(own.keeps).toBe("everyone");
    expect(own.seen).toEqual(expect.arrayContaining([aliceLogin, "bob"]));
    expect(own.seen?.toSorted()).toEqual(own.everyone?.toSorted());
    const page = await readAs(restPeopleSchema, member, REST_ROUTES.people);
    expect(own.seen?.toSorted()).toEqual(page.items.map((one) => one.login).toSorted());
    // A person's agent, with a token of theirs, is that person.
    const agent = bearer(await tokenOf(member, "an agent of bob's"));
    expect(read(await invoked(agent, "leave", ["seen"])).seen?.toSorted()).toEqual(
      own.seen?.toSorted(),
    );
  });

  it("reads a person's work email with people:read:email alone (ADR-0069)", async () => {
    // Somebody besides, who has none.
    await h.signIn("carol");
    const written = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
      email: "bob@example.test",
    });
    expect(written.status, await written.clone().text()).toBe(200);
    const detail = await detailOf(admin, "leave");
    const before = detail.consent ?? [];
    expect(before).not.toContain("people:read:email");
    const read = async () =>
      ((await invoked(member, "leave", ["people"])).data as { emails: Record<string, unknown> })
        .emails;
    expect((await read()).bob).toBeNull();
    const consented = await send(admin, "PATCH", pluginPath("leave", "consent"), {
      consent: [...before, "people:read:email"],
    });
    expect(consented.status, await consented.clone().text()).toBe(200);
    expect((await read()).bob).toBe("bob@example.test");
    expect((await read()).carol).toBeNull();
    // Withdrawn, and the address with it.
    expect(
      (await send(admin, "PATCH", pluginPath("leave", "consent"), { consent: before })).status,
    ).toBe(200);
    expect((await read()).bob).toBeNull();
    await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { email: null });
  });

  it("keeps whose an account at a messenger is with people:accounts alone, each change an event (ADR-0164)", async () => {
    const accounts = async (argv: readonly string[]) =>
      (await invoked(member, "leave", ["accounts", ...argv])).data as {
        answer?: unknown;
        refused?: string;
      };
    const put = (person: string, account: string, workspace = "T0ACME") =>
      accounts([
        "--act",
        "put",
        "--workspace",
        workspace,
        "--person",
        person,
        "--account",
        account,
      ]);
    const listed = async (workspace = "T0ACME") =>
      (
        (await accounts(["--act", "list", "--workspace", workspace])).answer as {
          items: { personId: string; account: string }[];
        }
      ).items.map((one) => [one.personId, one.account]);
    const detail = await detailOf(admin, "leave");
    const before = detail.consent ?? [];
    // Not consented to, nothing is said and nothing read: the capability is what opens it.
    expect(before).not.toContain("people:accounts");
    expect((await put(bobId, "U0BOB")).refused).toBe("plugin.forbidden");
    expect((await accounts(["--act", "list", "--workspace", "T0ACME"])).refused).toBe(
      "plugin.forbidden",
    );
    const consented = await send(admin, "PATCH", pluginPath("leave", "consent"), {
      consent: [...before, "people:accounts"],
    });
    expect(consented.status, await consented.clone().text()).toBe(200);
    expect((await put(bobId, "U0BOB")).answer).toMatchObject({
      personId: bobId,
      messenger: "slack",
      workspace: "T0ACME",
      account: "U0BOB",
    });
    // Said again as it stands, nothing changes; another account of the same person in that
    // workspace takes the first one's place, and so does another person for an account.
    await put(bobId, "U0BOB");
    await put(bobId, "U0BOB2");
    expect(await listed()).toEqual([[bobId, "U0BOB2"]]);
    await put(aliceId, "U0BOB2");
    expect(await listed()).toEqual([[aliceId, "U0BOB2"]]);
    // Another workspace of the messenger is another account, whatever its id.
    await put(bobId, "U0BOB2", "T0OTHER");
    expect(await listed("T0OTHER")).toEqual([[bobId, "U0BOB2"]]);
    // What names no person of the workspace, or is no id of a messenger's, is refused as data.
    expect((await put("00000000-0000-7000-8000-000000000000", "U0NOBODY")).refused).toBe(
      "plugin.not_found",
    );
    expect((await put("bob", "U0BOB")).refused).toBe("plugin.invalid_args");
    expect((await put(bobId, "U0BOB, a supervisor")).refused).toBe("plugin.invalid_args");
    expect((await put(bobId, "U".repeat(65))).refused).toBe("plugin.invalid_args");
    expect(
      (
        await accounts([
          "--act",
          "put",
          "--workspace",
          "T0ACME",
          "--person",
          bobId,
          "--account",
          "U0BOB",
          "--messenger",
          "Slack at Acme",
        ])
      ).refused,
    ).toBe("plugin.invalid_args");
    // Taken back once, and then there is none to take back.
    const remove = ["--act", "remove", "--workspace", "T0OTHER", "--person", bobId];
    expect((await accounts(remove)).answer).toBe(true);
    expect((await accounts(remove)).answer).toBe(false);
    // Every change is an event of the workspace under the plugin's name, with the account and
    // never a word besides: what a supervisor reads later.
    const feed = await readAs(
      restEventsSchema,
      admin,
      `${REST_ROUTES.events}?latest=true&limit=100`,
    );
    const said = feed.items
      .filter((event) => event.kind === "person.updated" && event.data.account !== undefined)
      .map((event) => [
        event.data.set,
        event.plugin,
        // A person's own call made the plugin say it, and the record names them (ADR-0056).
        event.actor?.login,
        event.data.fields,
        event.data.login,
        event.data.messenger,
        event.data.workspace,
        event.data.account,
      ])
      .toSorted((one, other) => JSON.stringify(one).localeCompare(JSON.stringify(other)));
    const change = (set: boolean, login: string, workspace: string, account: string) => [
      set,
      "leave",
      "bob",
      ["account"],
      login,
      "slack",
      workspace,
      account,
    ];
    expect(said).toEqual(
      [
        change(true, "bob", "T0ACME", "U0BOB"),
        change(false, "bob", "T0ACME", "U0BOB"),
        change(true, "bob", "T0ACME", "U0BOB2"),
        change(false, "bob", "T0ACME", "U0BOB2"),
        change(true, aliceLogin, "T0ACME", "U0BOB2"),
        change(true, "bob", "T0OTHER", "U0BOB2"),
        change(false, "bob", "T0OTHER", "U0BOB2"),
      ].toSorted((one, other) => JSON.stringify(one).localeCompare(JSON.stringify(other))),
    );
    // Withdrawn, the plugin says no more.
    expect(
      (await send(admin, "PATCH", pluginPath("leave", "consent"), { consent: before })).status,
    ).toBe(200);
    expect((await put(bobId, "U0BOB")).refused).toBe("plugin.forbidden");
    // The plugins are handed these events now, so that a later test's pass begins after them.
    await dispatcher.dispatch();
  });

  it("reads what its caller chose to be told of, in a call of their own alone (ADR-0165)", async () => {
    const notices = async (cookie: string) =>
      (await invoked(cookie, "leave", ["notices"])).data as {
        answer?: RestNotificationSettings;
        refused?: string;
      };
    const detail = await detailOf(admin, "leave");
    const before = detail.consent ?? [];
    expect(before).not.toContain("notifications:read");
    expect((await notices(admin)).refused).toBe("plugin.forbidden");
    const consent = (names: readonly string[]) =>
      send(admin, "PATCH", pluginPath("leave", "consent"), { consent: names });
    expect((await consent([...before, "notifications:read"])).status).toBe(200);
    // A project the plugin is not on, which alice turns off beside the plugin's own.
    const elsewhere = await send(admin, "POST", REST_ROUTES.projects, {
      key: "told-elsewhere",
      name: "Told elsewhere",
    });
    expect(elsewhere.status, await elsewhere.clone().text()).toBe(201);
    const settings = `${REST_ROUTES.notifications}/settings`;
    const chose = await send(admin, "PUT", settings, {
      kinds: { assigned: true, agent: false },
      projectsOff: [BOARD, "told-elsewhere"],
    });
    expect(chose.status, await chose.clone().text()).toBe(200);
    const answered = (await chose.json()) as RestNotificationSettings;
    expect(answered.projectsOff.map((one) => one.key).toSorted()).toEqual([
      BOARD,
      "told-elsewhere",
    ]);
    // Hers as the console answers them, but for the project the plugin is not on.
    expect((await notices(admin)).answer).toEqual({
      ...answered,
      projectsOff: answered.projectsOff.filter((one) => one.key === BOARD),
    });
    // Another's call reads their own, whatever alice chose.
    expect((await notices(member)).answer).toMatchObject({
      kinds: { assigned: false, agent: true },
      projectsOff: [],
    });
    // A hook, a job, a plugin as itself and a call a plugin makes for a person read nobody's.
    const workspace = await ensureWorkspace(h.database, {
      name: "Acme",
      now: new Date(),
    });
    const board = new PluginBoard({
      database: h.database,
      workspace: async () => workspace,
      clock: { now: () => new Date() },
    });
    const person = { id: aliceId, login: aliceLogin };
    const callers = [
      { kind: "console", enabler: person },
      { kind: "plugin", plugin: "audit", for: null },
      { kind: "plugin", plugin: "audit", for: person },
    ];
    for (const caller of callers) {
      await expect(
        board.call(
          {
            key: "leave",
            manifest: {},
            install: { projects: "all", boardProjectId: undefined },
            collections: [],
            caller,
            consent: ["notifications:read"],
          } as never,
          "console.notifications",
          "settings",
          [],
        ),
      ).rejects.toMatchObject({ code: "plugin.forbidden" });
    }
    expect((await send(admin, "PUT", settings, { reset: true })).status).toBe(200);
    expect((await consent(before)).status).toBe(200);
    expect((await notices(admin)).refused).toBe("plugin.forbidden");
    // The plugins are handed these events now, so that a later test's pass begins after them.
    await dispatcher.dispatch();
  });

  it("hears of the workspace's people with people:read:all: who was deactivated, by login", async () => {
    const carol = await h.signIn("carol");
    const carolId = (
      (await (await get(carol, REST_ROUTES.me)).json()) as {
        person: { id: string };
      }
    ).person.id;
    const gone = await send(admin, "PATCH", `${REST_ROUTES.people}/${carolId}`, {
      status: "deactivated",
    });
    expect(gone.status, await gone.clone().text()).toBe(200);
    // The event is the workspace's, in no project; the plugin reads the directory, so it is told.
    await dispatcher.dispatch();
    const emitted = await readAs(
      restPluginEventsSchema,
      member,
      pluginPath("leave", "plugin-events"),
    );
    // The hook asked for the people its caller may see as well (ADR-0168): a hook has no caller,
    // and is refused, where the directory it holds would otherwise have answered everyone.
    expect(emitted.items.find((event) => event.kind === "left")?.data).toEqual({
      login: "carol",
      seen: "plugin.forbidden",
    });
  });

  it("tells every plugin that a member was erased, by their id alone, whatever it may read (ADR-0352)", async () => {
    // Carol is out since the test before. Audit reads no directory: it hears of no other
    // people event, and of this one, so that it removes what it keeps of the member.
    const { items } = restPeopleSchema.parse(await (await get(admin, REST_ROUTES.people)).json());
    const carolId = items.find((person) => person.login === "carol")?.id ?? "";
    const erased = await send(admin, "POST", `${REST_ROUTES.people}/${carolId}/erase`, {
      now: true,
    });
    expect(erased.status, await erased.clone().text()).toBe(200);
    await dispatcher.dispatch();
    const emitted = await readAs(
      restPluginEventsSchema,
      admin,
      pluginPath("audit", "plugin-events"),
    );
    expect(
      emitted.items.filter((event) => event.kind === "erased").map((event) => event.data),
    ).toEqual([{ personId: carolId, login: null }]);
    expect(emitted.items.some((event) => event.kind === "left")).toBe(false);
  });

  it("leaves nothing of an erased member in a plugin that removes its records as it hears of it, their history included", async () => {
    // The account erased in the test before is let in again, and is a new member.
    const listed = await send(admin, "POST", REST_ROUTES.listings, { host: "gh", login: "carol" });
    expect(listed.status, await listed.clone().text()).toBeLessThan(300);
    const { person } = (await (await get(await h.signIn("carol"), REST_ROUTES.me)).json()) as {
      person: { id: string };
    };
    const told = "Prefers the late shift";
    const noted = async (who: string, first: string, next: string) =>
      (
        (await invoked(admin, "audit", ["note", "--who", who, "--first", first, "--next", next]))
          .data as { id: string }
      ).id;
    const put = await noted("carol", told, "Asked for March");
    const away = await noted("carol", "On leave", told);
    await invoked(admin, "audit", ["away", "--id", away]);
    const bobs = await noted("bob", "Likes mornings", "Likes evenings");
    /**
     * The rows of what the plugins keep that say a word of her, every column read as text. What a
     * plugin told others in an event is no part of it, and goes with its age.
     */
    const kept = async () => {
      const rows: string[] = [];
      for (const table of [
        "plugin_records",
        "plugin_record_versions",
        "plugin_record_files",
        "plugin_links",
      ]) {
        const found = await drizzleOf(h.testDatabase.database).execute<{ row: string }>(
          sql.raw(`select to_jsonb(kept)::text as row from ${table} as kept`),
        );
        rows.push(...found.rows.map(({ row }) => row));
      }
      return rows.filter((row) => row.includes(told) || /carol/i.test(row));
    };
    expect(await kept()).toHaveLength(4);

    const out = await send(admin, "PATCH", `${REST_ROUTES.people}/${person.id}`, {
      status: "deactivated",
    });
    expect(out.status, await out.clone().text()).toBe(200);
    const erased = await send(admin, "POST", `${REST_ROUTES.people}/${person.id}/erase`, {
      now: true,
    });
    expect(erased.status, await erased.clone().text()).toBe(200);
    await dispatcher.dispatch();

    expect(await kept()).toEqual([]);
    for (const id of [put, away]) {
      const again = await invoke(admin, "audit", ["drop", "--id", id]);
      expect(await errorOf(again)).toBe("plugin.not_found");
    }
    // Another member's note stands with its history, until the plugin takes it away by itself.
    const versions = () =>
      drizzleOf(h.testDatabase.database)
        .select({ data: pluginRecordVersions.data })
        .from(pluginRecordVersions)
        .where(eq(pluginRecordVersions.recordId, bobs));
    expect((await versions()).map(({ data }) => data.note)).toEqual(["Likes mornings"]);
    await invoked(admin, "audit", ["drop", "--id", bobs]);
    expect(await versions()).toEqual([]);
  });

  it("tells a plugin that was off of a member erased meanwhile, once it is enabled again, and of nothing else", async () => {
    const listed = await send(admin, "POST", REST_ROUTES.listings, { host: "gh", login: "carol" });
    expect(listed.status, await listed.clone().text()).toBeLessThan(300);
    const { person } = (await (await get(await h.signIn("carol"), REST_ROUTES.me)).json()) as {
      person: { id: string };
    };
    await invoked(admin, "audit", ["note", "--who", "carol", "--first", "Tall", "--next", "Kind"]);
    await dispatcher.dispatch();
    const kept = async () =>
      (
        await drizzleOf(h.testDatabase.database)
          .select({ id: pluginRecords.id })
          .from(pluginRecords)
          .where(eq(pluginRecords.ownerId, person.id))
      ).length;
    const told = async () =>
      (
        await readAs(restPluginEventsSchema, admin, pluginPath("audit", "plugin-events"))
      ).items.filter((event) => event.kind === "erased").length;
    const before = await told();
    const { consent } = await detailOf(admin, "audit");
    const off = await send(admin, "POST", pluginPath("audit", "disable"), {});
    expect(off.status, await off.clone().text()).toBe(200);

    const out = await send(admin, "PATCH", `${REST_ROUTES.people}/${person.id}`, {
      status: "deactivated",
    });
    expect(out.status, await out.clone().text()).toBe(200);
    const erased = await send(admin, "POST", `${REST_ROUTES.people}/${person.id}/erase`, {
      now: true,
    });
    expect(erased.status, await erased.clone().text()).toBe(200);
    await dispatcher.dispatch();
    expect([await kept(), await told()]).toEqual([1, before]);

    await enable(admin, "audit", {
      consent: consent ?? [],
      board: { project: BOARD },
      projects: [BOARD],
    });
    await dispatcher.dispatch();
    expect([await kept(), await told()]).toEqual([0, before + 1]);
  });

  it("tells a plugin a person's language, and keeps the one text it writes in it (ADR-0065)", async () => {
    const set = async (language: string | null) => {
      const answer = await send(admin, "PATCH", REST_ROUTES.me, { language });
      expect(answer.status, await answer.clone().text()).toBe(200);
    };
    const written = async () => {
      const made = await invoked(member, "leave", ["theirs", "--approver", aliceLogin]);
      return made.data as { language: string | null; decision: { id: string; question: string } };
    };

    // Before the pages have seen them, a plugin reads no language, and chooses for itself.
    await set(null);
    expect((await written()).language).toBeNull();

    await set("ko");
    const { language, decision } = await written();
    expect(language).toBe("ko");
    expect(decision.question).toBe("연말 휴가를 승인할까요?");

    // One text, whoever reads it, in their language or not, and nothing beside it.
    const kept = await get(member, projectPath(BOARD, "decisions", decision.id));
    const body = (await kept.json()) as Record<string, unknown>;
    expect(body.question).toBe("연말 휴가를 승인할까요?");
    expect(body).not.toHaveProperty("translations");
    await set(null);

    // A text per language is not a text.
    const refused = await invoke(member, "leave", ["several"]);
    expect(refused.status, await refused.clone().text()).toBe(400);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.invalid_args");
  });

  it("tells a plugin the workspace's language, and calls for whoever has none of their own in it (ADR-0081)", async () => {
    const setWorkspace = async (language: string | null) => {
      const answer = await send(admin, "PATCH", REST_ROUTES.workspace, { language });
      expect(answer.status, await answer.clone().text()).toBe(200);
    };
    const seen = async () =>
      ((await invoked(member, "leave", ["people"])).data as { workspace: Record<string, unknown> })
        .workspace;
    const forBob = async () =>
      (
        (await invoked(member, "audit", ["peekFor", "--person", bobId])).data as {
          language: string;
        }
      ).language;
    // bob has no language of his own: the pages have not seen him.
    const unset = await send(member, "PATCH", REST_ROUTES.me, { language: null });
    expect(unset.status, await unset.clone().text()).toBe(200);
    expect(await forBob()).toBe("en");
    await setWorkspace("ko");
    try {
      expect(await seen()).toMatchObject({
        language: "ko",
        languageSet: true,
        languages: ["ko", "en"],
      });
      // A call for him, and his own command, run in the workspace's language.
      expect(await forBob()).toBe("ko");
    } finally {
      await setWorkspace(null);
    }
    expect(await seen()).toMatchObject({ language: "en", languageSet: false });
  });

  // Last in the file, since the account is one more of the people the tests before it count.
  it("answers for an agent account's picture what the page draws it from, and to nobody it shows no person's to", async () => {
    const at = (id: string, plugin = "leave") => pluginPath(plugin, "people", id, "picture");
    const agentId = await makeAgent(admin, { login: "mira-bot", handle: "mira", name: "Mira" });
    const people = await readAs(restPeopleSchema, member, REST_ROUTES.people);
    const avatarParts = people.items.find((person) => person.id === agentId)?.avatarParts;
    const fetched = pictured.length;
    const asking = (accept: string) => get({ cookie: member, accept }, at(agentId));
    const drawn = await asking("image/*, application/json");
    expect(drawn.headers.get("vary")).toMatch(/\baccept\b/i);
    expect(await answerOf(restDrawnPictureSchema, drawn, 200)).toEqual({ avatarParts });
    // Whoever names no such type would take the parts for a picture, as the pages of 0.8.0 do,
    // whose request says nothing of what it takes: they are told of none, as they were.
    for (const other of [
      await get(member, at(agentId)),
      await asking("*/*"),
      await asking("image/*"),
      await asking("application/jsonish, */*;q=0.8"),
    ]) {
      expect(other.status).toBe(404);
      expect(await errorOf(other)).toBe("plugin.not_found");
      expect(other.headers.get("vary")).toMatch(/\baccept\b/i);
    }
    // It is drawn where it is shown: the console fetches nothing for it.
    expect(pictured).toHaveLength(fetched);

    const unsigned = await h.request(at(agentId));
    expect(unsigned.status).toBe(401);
    const nobody = await get(member, at("nobody"));
    expect(nobody.status).toBe(404);
    for (const refusal of [unsigned, nobody]) {
      expect(refusal.headers.get("vary")).toMatch(/\baccept\b/i);
    }
    const lacking = await get(member, at(agentId, "audit"));
    expect(lacking.status).toBe(403);
    expect(await errorOf(lacking)).toBe("plugin.forbidden");
  });
});
