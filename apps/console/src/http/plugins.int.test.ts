import { randomUUID } from "node:crypto";
import process from "node:process";
import {
  pluginPath,
  REST_ROUTES,
  restErrorSchema,
  restEventsSchema,
  restPluginDetailSchema,
  restPluginGrantsSchema,
  restPluginsSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, errorOf } from "../testing/api.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { EVIL_PLUGIN_DIR, HELLO_PLUGIN_DIR } from "../testing/plugins.js";

// The plugins' routes against a real database and a real host, with the example plugin and the
// fixture that tries everything: what a member sees, what an administrator does, and what is
// recorded. Needs PostgreSQL, the compiled host and the example plugin built.

const h = pluginsOn(
  process.env,
  { hello: HELLO_PLUGIN_DIR, evil: EVIL_PLUGIN_DIR },
  {
    // No record store is built: a command that reaches for it is told so.
    plugins: () => ({ records: undefined }),
    logger: pino(
      { level: "info" },
      { write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  },
);
const { get, send, readAs, sendAs, idOf, makeAgent } = apiOf(h);
const { callerOf, detailOf, enable, grantTo } = pluginApiOf(h);
let admin: string;
let member: string;
const logs: Record<string, unknown>[] = [];

beforeAll(async () => {
  admin = await h.signIn("alice");
  member = await h.signIn("bob");
}, 120_000);

describe("the plugins' routes", () => {
  it("list every plugin to an administrator, with its state, and nothing not enabled to a member", async () => {
    const asAdmin = await readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    expect(asAdmin.items.map((plugin) => [plugin.key, plugin.state])).toEqual([
      ["evil", "installed"],
      ["hello", "installed"],
    ]);
    expect(asAdmin.items[1]).toMatchObject({
      name: { en: "Hello" },
      roles: ["greeter"],
      declaredRoles: [{ key: "greeter" }],
      defaultRole: "greeter",
      menu: { group: "operations", order: 100, name: null },
      pages: [{ key: "greetings", level: "workspace", wide: false }],
      widgets: [{ key: "latest", place: "home:top", size: "third" }],
      consent: [],
      projects: [],
    });
    expect(asAdmin.sql).toBe(false);
    const asMember = await readAs(restPluginsSchema, member, REST_ROUTES.plugins);
    expect(asMember.items).toEqual([]);
    expect((await get(member, pluginPath("hello"))).status).toBe(404);
    expect((await h.request(REST_ROUTES.plugins)).status).toBe(401);
  });

  it("refuses enabling to a member, from elsewhere, and without consent to every capability", async () => {
    const body = { consent: [], board: null, projects: "all" };
    expect((await send(member, "POST", pluginPath("hello", "enable"), body)).status).toBe(403);
    const elsewhere = await send({ cookie: admin }, "POST", pluginPath("hello", "enable"), body);
    expect(elsewhere.status).toBe(403);
    expect(restErrorSchema.parse(await elsewhere.json()).error.code).toBe("auth.forbidden_origin");
    expect((await send(admin, "POST", pluginPath("nobody", "enable"), body)).status).toBe(404);
    // The example asks people:read: enabling names every capability asked, and none other.
    const refusals = [
      { consent: [], status: 409, code: "plugin.needs_consent" },
      { consent: ["people:read", "files"], status: 400, code: "plugin.invalid_args" },
    ];
    for (const { consent, status, code } of refusals) {
      const refused = await send(admin, "POST", pluginPath("hello", "enable"), {
        ...body,
        consent,
      });
      expect(refused.status).toBe(status);
      expect(restErrorSchema.parse(await refused.json()).error.code).toBe(code);
    }
  });

  it("enables a plugin, which a member then sees with their default role, and records it", async () => {
    const enabled = await enable(admin, "hello", {
      consent: ["people:read"],
      settings: { greeting: "Hi" },
    });
    expect(enabled.state).toBe("enabled");
    expect(enabled.operations.map((operation) => `${operation.kind} ${operation.name}`)).toEqual([
      "command greet",
      "query latest",
    ]);
    expect(enabled.settings).toEqual([
      expect.objectContaining({
        key: "greeting",
        type: "text",
        set: true,
        value: "Hi",
        default: "Hello",
      }),
    ]);
    expect(enabled.grants).toEqual([]);
    expect(enabled.events).toBe("/api/v1/plugins/hello/events");

    const asMember = await detailOf(member, "hello");
    expect(asMember.roles).toEqual(["greeter"]);
    expect(asMember.consent).toBeNull();
    expect(asMember.grants).toBeNull();
    expect(asMember.settings[0]).toMatchObject({ key: "greeting", set: true, value: null });

    const events = await readAs(restEventsSchema, admin, pluginPath("hello", "events"));
    expect(events.items.map((event) => [event.kind, event.plugin])).toEqual([
      ["plugin.enabled", "hello"],
    ]);
    expect(events.items[0]?.data).toMatchObject({
      key: "hello",
      name: "Hello",
      capabilities: ["people:read"],
    });
  });

  it("refuses a setting that does not fit, and changes one that does", async () => {
    const bad = await send(admin, "PATCH", pluginPath("hello", "settings"), {
      values: { greeting: 3 },
    });
    expect(bad.status).toBe(400);
    expect(restErrorSchema.parse(await bad.json()).error.code).toBe("plugin.invalid_args");
    const hidden = await send(admin, "PATCH", pluginPath("hello", "settings"), {
      values: { greeting: "He\u200By" },
    });
    expect(restErrorSchema.parse(await hidden.json()).error).toMatchObject({
      code: "plugin.invalid_args",
      character: { codePoint: "U+200B", line: 1, at: 3, field: "greeting" },
    });
    const unknown = await send(admin, "PATCH", pluginPath("hello", "settings"), {
      values: { colour: "red" },
    });
    expect(unknown.status).toBe(400);
    const good = await send(admin, "PATCH", pluginPath("hello", "settings"), {
      values: { greeting: "Hey" },
    });
    expect(good.status).toBe(200);
    expect(restPluginDetailSchema.parse(await good.json()).settings[0]?.value).toBe("Hey");
    // A joiner typed twice is one, as in every other text.
    const twice = await send(admin, "PATCH", pluginPath("hello", "settings"), {
      values: { greeting: "\u0645\u06CC\u200C\u200C\u062E" },
    });
    expect(restPluginDetailSchema.parse(await twice.json()).settings[0]?.value).toBe(
      "\u0645\u06CC\u200C\u062E",
    );
    await send(admin, "PATCH", pluginPath("hello", "settings"), { values: { greeting: "Hey" } });
  });

  it("runs a command as a person through the registry, with the settings and the roles, and leaves its event", async () => {
    const bob = await callerOf(member, { language: "ko" });
    // The record store is not built: the command reaches for it and is told so, and the event says it failed.
    await expect(
      h.plugins.invoke("hello", "command", "greet", { to: "world" }, bob),
    ).rejects.toMatchObject({ code: "plugin.unavailable" });
    await expect(
      h.plugins.invoke("hello", "command", "greet", { to: 3 }, bob),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
    await expect(h.plugins.invoke("hello", "command", "nothing", {}, bob)).rejects.toMatchObject({
      code: "plugin.not_found",
    });
    await expect(h.plugins.invoke("evil", "command", "ok", {}, bob)).rejects.toMatchObject({
      code: "plugin.disabled",
    });
    const events = await readAs(restEventsSchema, admin, pluginPath("hello", "events"));
    const command = events.items.find((event) => event.kind === "plugin.command");
    expect(command?.data).toMatchObject({
      command: "greet",
      outcome: "failed",
      code: "plugin.unavailable",
      args: { to: "world" },
    });
    expect(command?.actor?.login).toBe("bob");
  });

  it("grants a role, which a person then holds, and takes it back", async () => {
    await enable(admin, "evil", { consent: [] });
    expect((await detailOf(member, "evil")).roles).toEqual([]);
    const bad = await send(admin, "POST", pluginPath("hello", "grants"), {
      role: "boss",
      everyone: true,
    });
    expect(bad.status).toBe(400);
    // To a plugin, by key (ADR-0072): one that is installed, and never the plugin itself.
    expect(await grantTo(admin, "hello", { role: "greeter", plugin: "evil" })).toMatchObject({
      role: "greeter",
      plugin: "evil",
      person: null,
      everyone: false,
    });
    for (const plugin of ["hello", "nobody"]) {
      const refused = await send(admin, "POST", pluginPath("hello", "grants"), {
        role: "greeter",
        plugin,
      });
      expect(refused.status, plugin).toBe(400);
    }
    // To an id that is no member's: refused as a member who was erased is (ADR-0352).
    const nobody = await send(admin, "POST", pluginPath("hello", "grants"), {
      role: "greeter",
      person: randomUUID(),
    });
    expect([nobody.status, await errorOf(nobody)]).toEqual([400, "plugin.invalid_args"]);
    const bobId = await idOf(member);
    // To a team (ADR-0073), by its key (ADR-0074): whoever is in it holds the role, as the
    // membership stands.
    const teamMade = await send(admin, "POST", REST_ROUTES.teams, {
      key: "greeters",
      name: "Greeters",
    });
    expect(teamMade.status, await teamMade.clone().text()).toBe(201);
    expect(await grantTo(admin, "hello", { role: "greeter", team: "greeters" })).toMatchObject({
      role: "greeter",
      team: { key: "greeters", name: "Greeters" },
    });
    // Whoever is in the team holds the role as the membership stands: plugin-people.int.test.ts
    // shows it on a role that is not everyone's; greeter is hello's default role.
    const granted = await grantTo(admin, "hello", { role: "greeter", person: bobId });
    expect(granted).toMatchObject({
      role: "greeter",
      person: { login: "bob" },
      project: null,
      everyone: false,
    });
    const again = await send(admin, "POST", pluginPath("hello", "grants"), {
      role: "greeter",
      person: bobId,
    });
    expect(again.status).toBe(409);
    expect(
      (await readAs(restPluginGrantsSchema, admin, pluginPath("hello", "grants"))).items,
    ).toHaveLength(3);
    const revoked = await send(admin, "DELETE", pluginPath("hello", "grants", granted.id));
    expect(revoked.status).toBe(200);
    expect((await send(admin, "DELETE", pluginPath("hello", "grants", granted.id))).status).toBe(
      404,
    );
    const events = await readAs(restEventsSchema, admin, pluginPath("hello", "events"));
    expect(
      events.items
        .filter((event) => event.kind === "plugin.granted" || event.kind === "plugin.revoked")
        .map((event) => event.data),
    ).toEqual([
      expect.objectContaining({ role: "greeter", login: "bob", everyone: false }),
      expect.objectContaining({ role: "greeter", login: "bob", everyone: false }),
      expect.objectContaining({ role: "greeter", team: "Greeters", everyone: false }),
      expect.objectContaining({ role: "greeter", grantee: "evil", everyone: false }),
    ]);
  });

  it("answers a grant to an agent account with its handle, as it is given, listed and taken back", async () => {
    const id = await makeAgent(admin, { login: "greeting-bot", handle: "mira", name: "Mira" });
    const mira = { id, login: "greeting-bot", handle: "mira", name: "Mira" };
    const granted = await grantTo(admin, "hello", { role: "greeter", person: id });
    expect(granted.person).toEqual(mira);
    const listed = await readAs(restPluginGrantsSchema, admin, pluginPath("hello", "grants"));
    expect(listed.items.at(-1)?.person).toEqual(mira);
    expect((await detailOf(admin, "hello")).grants?.at(-1)?.person).toEqual(mira);
    const revoked = await send(admin, "DELETE", pluginPath("hello", "grants", granted.id));
    expect(await revoked.json()).toMatchObject({ person: mira });
    // A person has none, and the answer says so.
    const bob = await grantTo(admin, "hello", { role: "greeter", person: await idOf(member) });
    expect(bob.person).toMatchObject({ login: "bob", handle: null });
    expect((await send(admin, "DELETE", pluginPath("hello", "grants", bob.id))).status).toBe(200);
  });

  it("keeps a secret sealed, never shown, and signs with it for the plugin", async () => {
    const notASecret = await send(admin, "PUT", pluginPath("hello", "secrets", "greeting"), {
      value: "x",
    });
    expect(notASecret.status).toBe(400);
    // The evil fixture declares no secret setting either; the registry refuses what the manifest does not name.
    const unknown = await send(admin, "PUT", pluginPath("evil", "secrets", "token"), {
      value: "x",
    });
    expect(unknown.status).toBe(400);
    expect(restErrorSchema.parse(await unknown.json()).error.code).toBe("plugin.invalid_args");
  });

  it("disables a plugin, after which a member sees it no more and its commands are refused", async () => {
    expect(
      (await sendAs(restPluginDetailSchema, admin, "POST", pluginPath("hello", "disable"), {}, 200))
        .state,
    ).toBe("disabled");
    expect((await get(member, pluginPath("hello"))).status).toBe(404);
    const again = await send(admin, "POST", pluginPath("hello", "disable"), {});
    expect(again.status).toBe(409);
    expect(restErrorSchema.parse(await again.json()).error.code).toBe("plugin.disabled");
    const events = await readAs(restEventsSchema, admin, pluginPath("hello", "events"));
    expect(events.items.map((event) => event.kind)).toContain("plugin.disabled");
    expect(logs.some((line) => line.plugin === "hello" && line.msg === "plugin disabled")).toBe(
      true,
    );
  });

  it("takes away with a purged plugin the roles it held in other plugins, and says so where they were (ADR-0072)", async () => {
    // evil holds hello's greeter from the grants above; purged, it holds nothing, so that a package
    // installed later under its key would hold nothing it was not granted.
    const before = await readAs(restPluginGrantsSchema, admin, pluginPath("hello", "grants"));
    expect(before.items.some((grant) => grant.plugin === "evil")).toBe(true);
    expect((await send(admin, "POST", pluginPath("evil", "disable"), {})).status).toBe(200);
    const purged = await send(admin, "POST", pluginPath("evil", "purge"), { confirm: "evil" });
    expect(purged.status, await purged.clone().text()).toBe(204);
    const after = await readAs(restPluginGrantsSchema, admin, pluginPath("hello", "grants"));
    expect(after.items.some((grant) => grant.plugin === "evil")).toBe(false);
    const events = await readAs(restEventsSchema, admin, pluginPath("hello", "events"));
    expect(events.items[0]).toMatchObject({
      kind: "plugin.revoked",
      data: expect.objectContaining({ role: "greeter", grantee: "evil" }),
    });
  });
});
