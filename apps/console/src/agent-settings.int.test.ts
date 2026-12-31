import { randomUUID } from "node:crypto";
import {
  agentPath,
  MAX_AGENT_SETTINGS_LENGTH,
  REST_ROUTES,
  restAgentSchema,
  restAgentSettingsSchema,
  restEventsSchema,
  restPeopleSchema,
  restRunnerHeartbeatSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { drizzleOf } from "./db/client.js";
import { sayRole } from "./db/queries/hosting.js";
import { accountsTold } from "./testing/accounts-told.js";
import { type As, apiOf, bearer, boardOf, errorOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { SIGN_IN_URL } from "./testing/harness.js";

// An agent account's settings (ADR-0385): kept by the console, read by the account, its runner
// and its supervisors, changed by the account or a supervisor for the keys that are theirs to
// say, filled once from a desk's file, and counted for the heartbeat.
// On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice", "dana"],
  listed: ["alice", "bob", "dana", "acme-pax"],
});
const { get, send, readAs, sendAs, commandOf, idOf } = apiOf(h);

let alice: string;
let bob: string;
let dana: string;
let mira: string;
let otis: string;
/** The secret of Mira's command, signed in as the account itself: her runner's one credential. */
let command: string;

const RUNNER = agentPath("me", "runner");
const MOVED = `${agentPath("me", "settings")}/moved`;
const at = (handle: string) => agentPath(handle, "settings");
const kept = async (as: As, handle = "me") => await readAs(restAgentSettingsSchema, as, at(handle));
const change = (as: As, handle: string, body: unknown) => send(as, "PATCH", at(handle), body);
const changed = async (as: As, handle: string, settings: unknown) =>
  restAgentSettingsSchema.parse(await (await change(as, handle, { settings })).json());
const heartbeat = async (secret = command) =>
  await sendAs(restRunnerHeartbeatSchema, bearer(secret), "PUT", RUNNER, {
    state: "running",
    reason: "started",
    delivered: 0,
    session: null,
    machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
    runner: "0.9.0",
    product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
    offers: { models: [], efforts: [], steer: true, images: true, resume: true },
    running: { model: null, effort: null },
    sources: [],
    usage: [],
    reasonAt: new Date().toISOString(),
    signIn: null,
  });
/** An account as one made before the console kept settings: with no row, and a file to hand over. */
const madeBefore = async (handle: string): Promise<void> => {
  await drizzleOf(h.database).execute(
    sql`delete from agent_settings where person_id = (select id from people where handle = ${handle})`,
  );
};

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  dana = await h.signIn("dana");
  // Alice makes the accounts, and is whom they report to. Dana administers and stands outside
  // their line: a supervisor too (ADR-0084). Bob sees them and supervises neither, and neither
  // account supervises the other.
  for (const [login, handle, name] of [
    ["carol", "mira", "Mira"],
    ["acme-otis", "otis", "Otis"],
  ]) {
    await send(alice, "POST", REST_ROUTES.agents, { host: "gh", login, handle, name });
  }
  mira = await h.signIn("carol");
  otis = await h.signIn("acme-otis");
  command = await commandOf(mira);
});

describe("an agent account's settings are the console's (ADR-0385)", () => {
  it("are every default until somebody says one, with nothing counted", async () => {
    const none = {
      settings: {},
      costMembers: [],
      revision: 0,
      moved: true,
      updatedAt: null,
      notRead: [],
    };
    expect(await kept(bearer(command))).toEqual(none);
    expect(await kept(alice, "mira")).toEqual(none);
    expect((await heartbeat()).settingsRevision).toBe(0);
    // One made before the console kept any has a desk's file to hand over still.
    await madeBefore("mira");
    expect(await kept(alice, "mira")).toEqual({ ...none, moved: false });
    expect((await heartbeat()).settingsRevision).toBe(0);
  });

  it("take nothing from a desk's file for an account made since the console keeps them", async () => {
    // Its file is no way round a supervisor's word: what outsiders may cost is not the
    // account's to say, by its page, its command or the file of its first desk. Made anew,
    // or of a member who was here before, alike.
    await h.signIn("acme-pax");
    for (const made of [
      { login: "acme-wren", handle: "wren", name: "Wren" },
      { login: "acme-pax", handle: "pax", name: "Pax", convert: true },
    ]) {
      expect((await send(alice, "POST", REST_ROUTES.agents, { host: "gh", ...made })).status).toBe(
        201,
      );
      const runner = await commandOf(await h.signIn(made.login));
      const answer = await send(bearer(runner), "POST", MOVED, {
        settings: { driver: "codex", gather: { outsiders: { day: 10000 } } },
      });
      expect(answer.status).toBe(200);
      const none = {
        settings: {},
        costMembers: [],
        revision: 0,
        moved: true,
        updatedAt: null,
        notRead: [],
      };
      expect(restAgentSettingsSchema.parse(await answer.json())).toEqual(none);
      expect(await kept(alice, made.handle)).toEqual(none);
    }
  });

  it("are read by the account, as me or by its handle, and by its supervisors, and by nobody else", async () => {
    for (const [headers, handle] of [
      [bearer(command), "me"],
      [mira, "me"],
      [mira, "mira"],
      [alice, "mira"],
      [dana, "mira"],
    ] as const) {
      expect((await get(headers, at(handle))).status).toBe(200);
    }
    // Another member who sees the account, and another agent account: not theirs to read.
    for (const headers of [bob, otis]) {
      const refused = await get(headers, at("mira"));
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    // A person has no settings of an account of their own; nobody signed out reads any.
    const person = await get(alice, at("me"));
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    expect((await get({}, at("mira"))).status).toBe(401);
    expect((await get(alice, at("nobody"))).status).toBe(404);
    // A token the account made stands in for it nowhere.
    const helper = bearer(
      (await sendAs(restTokenCreatedSchema, mira, "POST", REST_ROUTES.tokens, { name: "a helper" }))
        .secret,
    );
    const own = await get(helper, at("me"));
    expect(own.status).toBe(403);
    expect(await errorOf(own)).toBe("agent.own_command");
    expect((await get(helper, at("mira"))).status).toBe(403);
    expect((await change(helper, "me", { settings: { driver: "codex" } })).status).toBe(403);
    expect((await change(helper, "mira", { settings: { driver: "codex" } })).status).toBe(403);
    expect((await kept(alice, "mira")).revision).toBe(0);
  });

  it("takes a change from the account itself, on its command or from the console's own pages, and counts each", async () => {
    const first = await changed(bearer(command), "me", { driver: "codex", wake: ["slack"] });
    expect(first.settings).toEqual({ driver: "codex", wake: ["slack"] });
    expect(first.revision).toBe(1);
    expect(first.moved).toBe(false);
    expect(first.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await heartbeat()).settingsRevision).toBe(1);
    // From its own pages, by its handle: a key named is taken whole, and the rest stays.
    const pages = await changed(fromPages(mira), "mira", {
      conversation: "daily",
      secrets: { env: { GH_TOKEN: "github.token" } },
      status: { after: 45, thinking: { emoji: ":thought_balloon:" } },
      cloud: { environment: "env-1", repository: "acme/desk-mira" },
    });
    expect(pages.settings).toEqual({
      driver: "codex",
      wake: ["slack"],
      conversation: "daily",
      secrets: { env: { GH_TOKEN: "github.token" } },
      status: { after: 45, thinking: { emoji: ":thought_balloon:" } },
      cloud: { environment: "env-1", repository: "acme/desk-mira" },
    });
    expect(pages.revision).toBe(2);
    // Said again the same, nothing changed: not counted, and no runner begins again for it.
    const same = await changed(bearer(command), "me", { driver: "codex" });
    expect(same.revision).toBe(2);
    expect(same.updatedAt).toBe(pages.updatedAt);
    // Put back with null, or emptied: left out from then on, which is the default.
    const back = await changed(bearer(command), "me", {
      wake: null,
      status: {},
      secrets: { env: {} },
    });
    expect(back.settings).toEqual({
      driver: "codex",
      conversation: "daily",
      cloud: { environment: "env-1", repository: "acme/desk-mira" },
    });
    expect(back.revision).toBe(3);
    expect((await heartbeat()).settingsRevision).toBe(3);
    // Otis's are his own: nothing of Mira's is his.
    expect((await kept(otis)).settings).toEqual({});
  });

  it("takes a change from a supervisor, the manager and an administrator outside the line alike, with a session from the pages or a token", async () => {
    const byManager = await changed(fromPages(alice), "mira", { gather: { every: 30 } });
    expect(byManager.settings.gather).toEqual({ every: 30 });
    // An account runs at the console only where a role is up that runs it (ADR-0380).
    const { id: workspaceId } = z
      .object({ id: z.string() })
      .parse((await drizzleOf(h.database).execute(sql`select id from workspaces`)).rows[0]);
    const now = new Date();
    await sayRole(h.database, {
      workspaceId,
      instance: randomUUID(),
      version: "0.9.0",
      now,
      until: new Date(now.getTime() + 3_600_000),
    });
    const byAdministrator = await changed(fromPages(dana), "mira", {
      gather: { every: 30, outsiders: { hour: 5, day: 40 } },
      runs: "hosted",
      driver: "claude",
    });
    expect(byAdministrator.settings).toMatchObject({
      driver: "claude",
      gather: { every: 30, outsiders: { hour: 5, day: 40 } },
      runs: "hosted",
    });
    const token = bearer(
      (
        await sendAs(restTokenCreatedSchema, alice, "POST", REST_ROUTES.tokens, {
          name: "alice's agent",
        })
      ).secret,
    );
    const byToken = await changed(token, "mira", { runs: "machine" });
    expect(byToken.settings.runs).toBe("machine");
    // A session that does not come from the console's own pages changes nothing.
    const foreign = await change({ cookie: alice, origin: "https://elsewhere.example" }, "mira", {
      settings: { driver: "codex" },
    });
    expect(foreign.status).toBe(403);
    expect((await change({ origin: SIGN_IN_URL }, "mira", { settings: {} })).status).toBe(401);
    // Who changed them is on the feed, by name, with the agent a token acted as.
    const feed = await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`);
    const last = feed.items.findLast((event) => event.kind === "person.updated");
    expect(last?.data.fields).toEqual(["settings"]);
    expect(last?.data.handle).toBe("mira");
    expect(last?.agent).toBe("alice's agent");
  });

  it("refuses whole a change that names a key which is not the asker's to say", async () => {
    const before = await kept(alice, "mira");
    // What bounds cost and where it runs are its supervisors' alone (ADR-0354).
    for (const settings of [
      { gather: { every: 15 } },
      { gather: null },
      { runs: "hosted" },
      { driver: "acp", gather: { outsiders: { day: 10000 } } },
    ]) {
      for (const [headers, handle] of [
        [bearer(command), "me"],
        [fromPages(mira), "mira"],
      ] as const) {
        const refused = await change(headers, handle, { settings });
        expect(refused.status).toBe(403);
        expect(await errorOf(refused)).toBe("agent.setting_supervised");
      }
    }
    // Which secrets a session is handed is the account's alone (ADR-0087): a supervisor reads
    // the names and changes none, its manager and an administrator alike.
    for (const headers of [fromPages(alice), fromPages(dana)]) {
      for (const settings of [
        { secrets: { env: { NODE_OPTIONS: "anything" } } },
        { secrets: null },
        { driver: "codex", secrets: { files: { "x.txt": "a.b" } } },
      ]) {
        const refused = await change(headers, "mira", { settings });
        expect(refused.status).toBe(403);
        expect(await errorOf(refused)).toBe("agent.setting_own");
      }
    }
    // Neither a member who supervises nobody, nor another account, changes anything.
    for (const headers of [fromPages(bob), fromPages(otis)]) {
      const refused = await change(headers, "mira", { settings: { driver: "codex" } });
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    expect(await kept(alice, "mira")).toEqual(before);
  });

  it("refuses whoever read them at another revision than they stand at", async () => {
    const read = await kept(alice, "mira");
    await changed(bearer(command), "me", { conversation: "weekly" });
    const stale = await change(fromPages(alice), "mira", {
      settings: { driver: "codex" },
      revision: read.revision,
    });
    expect(stale.status).toBe(409);
    expect(await errorOf(stale)).toBe("agent.settings_changed");
    const fresh = await change(fromPages(alice), "mira", {
      settings: { driver: "codex" },
      revision: read.revision + 1,
    });
    expect(fresh.status).toBe(200);
  });

  it("keeps both of two changes made at one moment, each of a key of its own, and counts both", async () => {
    let { revision } = await kept(alice, "mira");
    // Drawn at one moment again and again: one written over would be gone for good.
    for (let round = 0; round < 8; round += 1) {
      const cloud = { environment: `env-${round}` };
      const gather = { every: 20 + round };
      await Promise.all([
        changed(bearer(command), "me", { cloud }),
        changed(fromPages(alice), "mira", { gather }),
      ]);
      const stands = await kept(alice, "mira");
      expect(stands.settings).toMatchObject({ cloud, gather });
      revision += 2;
      expect(stands.revision).toBe(revision);
    }
    await changed(bearer(command), "me", { cloud: null });
    await changed(fromPages(alice), "mira", { gather: null });
  });

  it("say who each member is whom costs names, to whoever reads them and sees that member by no other rule (ADR-0418)", async () => {
    const people = async (as: As) => (await readAs(restPeopleSchema, as, REST_ROUTES.people)).items;
    const patch = async (path: string, body: unknown) =>
      expect((await send(alice, "PATCH", path, body)).status).toBe(200);
    const person = (id: string, body: unknown) => patch(`${REST_ROUTES.people}/${id}`, body);
    const [bobId, danaId, miraId, otisId] = await Promise.all([
      idOf(bob),
      idOf(dana),
      idOf(mira),
      idOf(otis),
    ]);
    await patch(REST_ROUTES.workspace, { peopleVisibility: "shared_projects" });
    await changed(fromPages(alice), "mira", { costs: [bobId, otisId] });
    // Mira shares no project with either, and no list of hers has them.
    expect((await people(mira)).map((one) => one.id)).not.toContain(bobId);
    const named = async (as: As) =>
      (await kept(as, "mira")).costMembers.map(({ login, answers }) => [login, answers]);
    for (const as of [mira, bearer(command), alice, dana]) {
      expect(await named(as)).toEqual([
        ["bob", true],
        ["acme-otis", true],
      ]);
    }
    // As a member found by their login is answered, and no more of them.
    expect((await kept(mira, "mira")).costMembers[1]).toEqual({
      id: otisId,
      login: "acme-otis",
      name: "Otis",
      avatar: null,
      kind: "agent",
      handle: "otis",
      avatarParts: expect.anything(),
      answers: true,
    });
    // One who reports to her by now, and one who left, are named still, and answer nothing.
    await person(otisId, { managerId: miraId });
    await person(bobId, { status: "deactivated" });
    expect(await named(mira)).toEqual([
      ["bob", false],
      ["acme-otis", false],
    ]);
    await person(bobId, { status: "active" });
    bob = await h.signIn("bob");
    // Any single one is taken off, and a change is answered with who is left.
    const left = await changed(fromPages(alice), "mira", { costs: [bobId] });
    expect(left.costMembers.map((one) => one.login)).toEqual(["bob"]);

    // A manager who sees not everybody names whom they see: an id of anybody else is answered
    // as an id of nobody's is, and tells nothing of whose it is.
    await person(otisId, { managerId: bobId });
    const refusals = await Promise.all(
      [miraId, randomUUID()].map(async (id) => {
        const refused = await change(fromPages(bob), "otis", { settings: { costs: [id] } });
        return [refused.status, await refused.json()];
      }),
    );
    expect(refusals[0]).toEqual(refusals[1]);
    expect(refusals[0]?.[0]).toBe(400);
    // One an administrator named there stays, while the manager says who is named beside them.
    await changed(fromPages(alice), "otis", { costs: [miraId] });
    const beside = await changed(fromPages(bob), "otis", { costs: [miraId, danaId] });
    expect(beside.costMembers.map((one) => one.login)).toEqual(["carol", "dana"]);

    await changed(fromPages(alice), "otis", { costs: null });
    await changed(fromPages(alice), "mira", { costs: null });
    await person(otisId, { managerId: await idOf(alice) });
    await patch(REST_ROUTES.workspace, { peopleVisibility: "everyone" });
  });

  it("tells whoever has the account's page open of a change, and of none that changes nothing", async () => {
    const { id } = (await readAs(restAgentSchema, alice, agentPath("mira"))).person;
    const toldBy = (as: As, handle: string, settings: unknown) =>
      accountsTold(h.testDatabase.connectionString, () => changed(as, handle, settings));
    // As the test before left it, said again: nothing changed, and nobody is told.
    expect((await kept(alice, "mira")).settings.conversation).toBe("weekly");
    expect(await toldBy(alice, "mira", { conversation: "weekly" })).toEqual([]);
    expect(await toldBy(alice, "mira", { conversation: "daily" })).toEqual([id]);
    expect(await toldBy(bearer(command), "me", { conversation: "weekly" })).toEqual([id]);
  });

  it("refuses what does not read, and keeps nothing of it", async () => {
    const before = await kept(alice, "mira");
    const names = Object.fromEntries(
      Array.from({ length: 51 }, (_, index) => [`V${index}`, "a.b"]),
    );
    for (const body of [
      null,
      [],
      "driver",
      {},
      { settings: null },
      { settings: [] },
      { driver: "codex" },
      { settings: { driver: "codex" }, more: 1 },
      { settings: { driver: "codex" }, revision: -1 },
      { settings: { driver: "codex" }, revision: "3" },
      { settings: { unknown: 1 } },
      { settings: { driver: "Claude" } },
      { settings: { driver: "--help" } },
      { settings: { driver: ["claude"] } },
      { settings: { driver: "a".repeat(41) } },
      { settings: { wake: "slack" } },
      { settings: { wake: Array.from({ length: 11 }, () => "slack") } },
      { settings: { wake: ["../slack"] } },
      { settings: { conversation: "hourly" } },
      { settings: { status: true } },
      { settings: { status: { after: 4 } } },
      { settings: { status: { thinking: { emoji: "hourglass" } } } },
      { settings: { status: { working: { text: "<b>busy</b>\u202e" } } } },
      { settings: { status: { limited: { back: "back soon" } } } },
      { settings: { status: { more: 1 } } },
      { settings: { cloud: { environment: "--env" } } },
      { settings: { cloud: { session: "a b" } } },
      { settings: { cloud: { repository: "desk" } } },
      { settings: { cloud: { repository: "../../etc/passwd" } } },
      { settings: { cloud: { token: "x" } } },
      { settings: { cloud: { environment: "e".repeat(201) } } },
      { settings: { cloud: { session: "e".repeat(101) } } },
    ]) {
      const refused = await change(bearer(command), "me", body);
      expect([body, refused.status]).toEqual([body, 400]);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    for (const settings of [
      { secrets: { env: { "1BAD": "a.b" } } },
      { secrets: { env: { GOOD: "Not A Name" } } },
      { secrets: { env: names } },
      { secrets: { files: { "../out": "a.b" } } },
      { secrets: { files: { "/etc/passwd": "a.b" } } },
      { secrets: { files: { "a/./b": "a.b" } } },
      { secrets: { value: "hunter2" } },
    ]) {
      const refused = await change(bearer(command), "me", { settings });
      expect([settings, refused.status]).toEqual([settings, 400]);
    }
    for (const settings of [
      { gather: { every: 14 } },
      { gather: { every: 1441 } },
      { gather: { every: 30.5 } },
      { gather: { outsiders: { hour: -1 } } },
      { gather: { outsiders: { day: 10001 } } },
      { gather: { outsiders: { more: 1 } } },
      { runs: "cloud" },
    ]) {
      const refused = await change(fromPages(alice), "mira", { settings });
      expect([settings, refused.status]).toEqual([settings, 400]);
    }
    const large = await send(bearer(command), "PATCH", at("me"), {
      settings: { driver: "codex" },
      pad: "x".repeat(70_000),
    });
    expect(large.status).toBe(413);
    expect(await kept(alice, "mira")).toEqual(before);
    expect(JSON.stringify(before.settings).length).toBeLessThan(MAX_AGENT_SETTINGS_LENGTH);
  });

  it("takes a desk's file once: it fills what the console holds no word of, and no desk's file counts after it", async () => {
    // Otis is of before, and has no settings yet but what a supervisor said before any runner
    // of his started.
    await madeBefore("otis");
    await changed(fromPages(alice), "otis", { gather: { every: 20 } });
    await changed(fromPages(alice), "otis", { driver: "codex" });
    const runner = await commandOf(otis);
    const moved = (secret: string, settings: unknown) =>
      send(bearer(secret), "POST", MOVED, { settings });
    const first = restAgentSettingsSchema.parse(
      await (
        await moved(runner, {
          driver: "claude",
          wake: ["console", "slack"],
          conversation: "daily",
          secrets: { env: { CLAUDE_CODE_OAUTH_TOKEN: "claude.token" }, files: {} },
          gather: { every: 60, outsiders: { day: 50 } },
        })
      ).json(),
    );
    // What the console held stays, the driver and the whole of `gather`; the rest is the file's.
    expect(first.settings).toEqual({
      driver: "codex",
      gather: { every: 20 },
      wake: ["console", "slack"],
      conversation: "daily",
      secrets: { env: { CLAUDE_CODE_OAUTH_TOKEN: "claude.token" } },
    });
    expect(first.moved).toBe(true);
    expect(first.revision).toBe(3);
    expect((await heartbeat(runner)).settingsRevision).toBe(3);
    // A second desk of the same account, with another file: nothing of it is taken.
    const second = restAgentSettingsSchema.parse(
      await (await moved(runner, { status: false, cloud: { session: "s-1" } })).json(),
    );
    expect(second).toEqual(first);
    // An account with nothing said, whose desk names none of them: marked, and nothing counted.
    const empty = restAgentSettingsSchema.parse(await (await moved(command, {})).json());
    expect(empty.moved).toBe(true);
    expect(empty.revision).toBe((await kept(alice, "mira")).revision);
    // Only the account's own runner hands a file over: its command, never a browser, a token,
    // a supervisor or a person.
    for (const headers of [fromPages(otis), fromPages(alice), bob]) {
      const refused = await send(headers, "POST", MOVED, { settings: {} });
      expect([403, 404]).toContain(refused.status);
    }
    expect((await send({}, "POST", MOVED, { settings: {} })).status).toBe(401);
    // Where it runs is no key of a desk's file, and a key the file never had is refused.
    for (const settings of [{ runs: "hosted" }, { browser: "none" }, { driver: "Bad Name" }]) {
      expect((await moved(runner, settings)).status).toBe(400);
    }
    expect((await moved(runner, null)).status).toBe(400);
  });

  // A release run again after a newer one wrote (ADR-0385): what it cannot read stays, is named,
  // and costs the account nothing else of what it is.
  describe("after a newer release wrote words this one does not read", () => {
    /** The document as the newer release left it: a key, a word in a key and a word under one that are its own. */
    const LATER = {
      driver: "codex",
      wake: ["slack"],
      conversation: "monthly",
      tone: { calm: true },
      gather: { every: 20, quiet: { from: 22 } },
      secrets: { env: { GH_TOKEN: "github.token" } },
    };
    const wrote = async (handle: string, document: unknown): Promise<void> => {
      await drizzleOf(h.database).execute(
        sql`update agent_settings set settings = ${JSON.stringify(document)}::jsonb
            where person_id = (select id from people where handle = ${handle})`,
      );
    };
    const stored = async (handle: string): Promise<unknown> =>
      (
        await drizzleOf(h.database).execute(
          sql`select settings from agent_settings
              where person_id = (select id from people where handle = ${handle})`,
        )
      ).rows[0]?.settings;
    const NOT_READ = ["conversation", "gather.quiet", "tone"];

    it("passes over each word alone, and names it", async () => {
      await wrote("mira", LATER);
      for (const [as, handle] of [
        [bearer(command), "me"],
        [alice, "mira"],
      ] as const) {
        // As it is answered, before the package's own schema reads it.
        const answer = (await (await get(as, at(handle))).json()) as Record<string, unknown>;
        expect(answer.settings).toEqual({
          driver: "codex",
          wake: ["slack"],
          gather: { every: 20 },
          secrets: { env: { GH_TOKEN: "github.token" } },
        });
        expect([...(answer.notRead as string[])].sort()).toEqual(NOT_READ);
        expect(JSON.stringify(answer)).not.toContain("monthly");
      }
    });

    it("writes a change beside them, and leaves them as they stand for the release that knows them", async () => {
      await wrote("mira", LATER);
      const before = await kept(alice, "mira");
      await changed(bearer(command), "me", { driver: "claude", wake: null });
      const after = await changed(fromPages(alice), "mira", { gather: { every: 45 } });
      expect(after.settings).toEqual({
        driver: "claude",
        gather: { every: 45 },
        secrets: { env: { GH_TOKEN: "github.token" } },
      });
      expect(after.revision).toBe(before.revision + 2);
      expect([...after.notRead].sort()).toEqual(NOT_READ);
      // The way back up: the later release finds every word of its own again.
      expect(await stored("mira")).toEqual({
        driver: "claude",
        conversation: "monthly",
        tone: { calm: true },
        gather: { every: 45, quiet: { from: 22 } },
        secrets: { env: { GH_TOKEN: "github.token" } },
      });
    });

    it("takes a word of its own over one it does not read, and puts such a key back to its default", async () => {
      await wrote("mira", LATER);
      expect((await changed(bearer(command), "me", { conversation: "daily" })).notRead).toEqual(
        expect.not.arrayContaining(["conversation"]),
      );
      expect(await stored("mira")).toEqual({ ...LATER, conversation: "daily" });
      await wrote("mira", LATER);
      await changed(bearer(command), "me", { conversation: null });
      await changed(fromPages(alice), "mira", { gather: null });
      const { conversation, gather, ...rest } = LATER;
      expect([conversation, gather.every]).toEqual(["monthly", 20]);
      expect(await stored("mira")).toEqual(rest);
    });

    it("keeps each of them where the word beside it is cleared, and a group for as long as it holds one", async () => {
      const gather = { every: 20, burst: 9, outsiders: { day: 40, alone: 1 } };
      const cloud = { session: "s-1", region: "somewhere" };
      const cleared = async (settings: unknown) => {
        await wrote("mira", { gather, cloud });
        const after = await changed(fromPages(alice), "mira", settings);
        expect([...after.notRead].sort()).toEqual([
          "cloud.region",
          "gather.burst",
          "gather.outsiders.alone",
        ]);
        return { answered: after.settings, stored: await stored("mira") };
      };
      // As the account's page says it: the day of outsiders, both numbers, the session there.
      expect(await cleared({ gather: { every: 20, outsiders: {} } })).toEqual({
        answered: { gather: { every: 20 }, cloud: { session: "s-1" } },
        stored: { gather: { every: 20, burst: 9, outsiders: { alone: 1 } }, cloud },
      });
      expect(await cleared({ gather: { outsiders: {} } })).toEqual({
        answered: { cloud: { session: "s-1" } },
        stored: { gather: { burst: 9, outsiders: { alone: 1 } }, cloud },
      });
      expect(await cleared({ cloud: {} })).toEqual({
        answered: { gather: { every: 20, outsiders: { day: 40 } } },
        stored: { gather, cloud: { region: "somewhere" } },
      });
    });

    it("clears one word after another, each that can be, until the later release's are all there is", async () => {
      const held = {
        gather: { every: 20, burst: 9, outsiders: { every: 15, hour: 5, day: 40, alone: 1 } },
        cloud: { environment: "env_1", session: "s-1", repository: "acme/web", region: "north" },
      };
      await wrote("mira", held);
      const { revision } = await kept(alice, "mira");
      const said = {
        gather: { every: 20, outsiders: { every: 15, hour: 5, day: 40 } },
        cloud: { environment: "env_1", session: "s-1", repository: "acme/web" },
      };
      const steps: readonly [keyof typeof said, (from: typeof said) => boolean][] = [
        ["gather", (from) => Reflect.deleteProperty(from.gather.outsiders, "every")],
        ["gather", (from) => Reflect.deleteProperty(from.gather, "every")],
        ["gather", (from) => Reflect.deleteProperty(from.gather.outsiders, "hour")],
        ["gather", (from) => Reflect.deleteProperty(from.gather.outsiders, "day")],
        ["cloud", (from) => Reflect.deleteProperty(from.cloud, "environment")],
        ["cloud", (from) => Reflect.deleteProperty(from.cloud, "repository")],
        ["cloud", (from) => Reflect.deleteProperty(from.cloud, "session")],
      ];
      for (const [at, [key, clear]] of steps.entries()) {
        clear(said);
        clear(held);
        const after = await changed(fromPages(alice), "mira", { [key]: said[key] });
        expect(after.revision).toBe(revision + at + 1);
        expect(await stored("mira")).toEqual(held);
      }
      expect(held).toEqual({
        gather: { burst: 9, outsiders: { alone: 1 } },
        cloud: { region: "north" },
      });
      expect((await kept(alice, "mira")).settings).toEqual({});
      // The default takes the whole of a key, as it says.
      await changed(fromPages(alice), "mira", { gather: null, cloud: null });
      expect(await stored("mira")).toEqual({});
    });

    it("keeps what a page older than the console did not read, and names, beside what it clears", async () => {
      const gather = { every: 20, burst: 9, outsiders: { hour: 5, day: 40, alone: 1 } };
      const said = async (notRead: unknown) => {
        await wrote("mira", { gather });
        const { revision } = await kept(alice, "mira");
        const answer = await change(fromPages(alice), "mira", {
          settings: { gather: { outsiders: { hour: 5 } } },
          revision,
          notRead,
        });
        return { status: answer.status, stored: await stored("mira") };
      };
      // How often was cleared there, and the day it does not know.
      expect(
        await said(["gather.burst", "gather.outsiders.alone", "gather.outsiders.day"]),
      ).toEqual({
        status: 200,
        stored: { gather: { burst: 9, outsiders: { hour: 5, day: 40, alone: 1 } } },
      });
      // One that names nothing read all there is, and is taken at its word.
      expect(await said([])).toEqual({
        status: 200,
        stored: { gather: { burst: 9, outsiders: { hour: 5, alone: 1 } } },
      });
      for (const wrong of ["gather.every", [1], ["a".repeat(513)], Array(1001).fill("tone")]) {
        expect(await said(wrong)).toEqual({ status: 400, stored: { gather } });
      }
    });

    it("lets a desk's file fill nothing the console holds a word of, read or not", async () => {
      await madeBefore("mira");
      await changed(bearer(command), "me", { driver: "codex" });
      await wrote("mira", LATER);
      const answer = await send(bearer(command), "POST", MOVED, {
        settings: {
          driver: "claude",
          conversation: "weekly",
          gather: { every: 60 },
          status: { after: 45 },
        },
      });
      expect(answer.status).toBe(200);
      expect(await stored("mira")).toEqual({ ...LATER, status: { after: 45 } });
    });
  });

  it("counts no change where the same is said again, in whatever order its words are", async () => {
    // The store keeps an order of its own for the keys of a document.
    const status = {
      working: { text: "At work", emoji: ":hammer_and_wrench:" },
      after: 45,
      thinking: { emoji: ":eyes:", text: "Reading" },
    };
    const secrets = { files: { ".netrc": "netrc" }, env: { ZED_TOKEN: "a.b", A_TOKEN: "c.d" } };
    const first = await changed(fromPages(otis), "otis", { status, secrets });
    const again = await changed(fromPages(otis), "otis", { status, secrets });
    expect(again).toEqual(first);
    const turned = await changed(fromPages(otis), "otis", {
      status: { thinking: status.thinking, after: 45, working: status.working },
    });
    expect(turned.revision).toBe(first.revision);
  });

  it("reads whole what was kept with a character no text takes any more, and refuses it said anew by its name and its place (ADR-0358)", async () => {
    // Each was let through before the rule grew stricter, or could have been.
    const hides = [
      ...["\u2713\uFE0E", "a\uFE0F", "\u845B\u{E0120}", "a\u180B", " \u00AD", "a\u034F", "a\u061C"],
      ...["\u1780\u17B4", "\u1780\u17B5", "a\u180E", "a\u206A", "a\u206F", "a\uFFF0", "a\uFFF9"],
      ...["a\uFFFB", "a\u{1D173}", "a\u{E0061}", "a\u{E0080}"],
    ];
    for (const one of hides) {
      const settings = {
        driver: "codex",
        wake: ["slack"],
        secrets: { env: { GH_TOKEN: "github.token" } },
        status: {
          thinking: { text: `Ready ${one}!` },
          limited: { text: `Out ${one}!`, back: `at ${one}{time}` },
        },
      };
      await drizzleOf(h.database).execute(
        sql`update agent_settings set settings = ${JSON.stringify(settings)}::jsonb
            where person_id = (select id from people where handle = 'otis')`,
      );
      expect((await kept(alice, "otis")).settings, JSON.stringify(one)).toEqual(settings);
      const again = await change(alice, "otis", { settings: { status: settings.status } });
      expect(again.status, JSON.stringify(one)).toBe(400);
      expect(await again.json()).toMatchObject({
        error: {
          message: expect.stringMatching(/^settings\.status\.thinking\.text: holds a character/),
          character: { line: 1 },
        },
      });
    }
    // Another key is changed beside it, and the words stay as they were kept.
    const words = (await kept(alice, "otis")).settings.status;
    expect((await changed(alice, "otis", { driver: "claude" })).settings).toMatchObject({
      driver: "claude",
      wake: ["slack"],
      status: words,
    });
  });
});
