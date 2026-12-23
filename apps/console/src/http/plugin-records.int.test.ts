import process from "node:process";
import { pluginPath, REST_ROUTES, restErrorSchema, restPluginsSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import type { Invoker } from "../plugins/registry.js";
import { PluginRetention } from "../plugins/retention.js";
import { apiOf } from "../testing/api.js";
import { SIGN_IN_URL } from "../testing/harness.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import {
  EVIL_PLUGIN_DIR,
  HELLO_PLUGIN_DIR,
  VAULT_CONSENT,
  VAULT_PLUGIN_DIR,
} from "../testing/plugins.js";

// The plugin's records end to end: a command run in the host writes through ctx into the store,
// a person reads through the console's routes by their roles, an administrator exports and purges.

const h = pluginsOn(process.env, {
  hello: HELLO_PLUGIN_DIR,
  evil: EVIL_PLUGIN_DIR,
  vault: VAULT_PLUGIN_DIR,
});
const { get, send, readAs } = apiOf(h);
const { callerOf, enable, grantTo, invoked } = pluginApiOf(h);
let admin: string;
let member: string;
/** Bob, through his agent. */
let bob: Invoker;

beforeAll(async () => {
  admin = await h.signIn("alice");
  member = await h.signIn("bob");
  bob = await callerOf(member, { agent: "Claude Code" });
  await enable(admin, "hello", { consent: ["people:read"] });
}, 120_000);

describe("a plugin's records", () => {
  it("are written by a command through ctx, with the writer and the search words kept", async () => {
    const result = await h.plugins.invoke("hello", "command", "greet", { to: "world" }, bob);
    expect(result.kind).toBe("command");
    expect(result.text).toContain("Hello, world!");
    const record = result.data as {
      id: string;
      owner: string | null;
      data: { to: string };
      createdBy: string | null;
    };
    // The greeter is kept by their id alone: their name is read when a greeting is shown.
    expect(record.data).toEqual({ to: "world", text: "Hello, world!", personId: bob.person.id });
    // The owner field holds the person's id: a login there leaves the record with no owner.
    expect(record.owner).toBe(bob.person.id);
    expect(record.createdBy).toBe(bob.person.id);
    await h.plugins.invoke(
      "hello",
      "command",
      "greet",
      { to: "moon", text: "Good night, moon" },
      bob,
    );
    const latest = await h.plugins.invoke("hello", "query", "latest", { limit: 1 }, bob);
    // Who greeted is read through the console, by the id, as the person is called now.
    expect(
      (latest.data as { data: { to: string }; by: string }[]).map((item) => [
        item.data.to,
        item.by,
      ]),
    ).toEqual([["moon", bob.person.name ?? bob.person.login]]);
  });

  it("are read through the console's routes by a person in a reading role", async () => {
    const listed = await get(member, pluginPath("hello", "records", "greetings"));
    expect(listed.status).toBe(200);
    const page = (await listed.json()) as {
      items: { id: string; data: { to: string } }[];
      after: string | null;
    };
    expect(page.items.map((item) => item.data.to).sort()).toEqual(["moon", "world"]);
    const first = page.items[0];
    if (first === undefined) {
      throw new Error("no record");
    }
    const one = await get(member, pluginPath("hello", "records", "greetings", first.id));
    expect(one.status).toBe(200);
    expect(((await one.json()) as { id: string }).id).toBe(first.id);
    const versions = await get(
      member,
      pluginPath("hello", "records", "greetings", first.id, "versions"),
    );
    expect(await versions.json()).toEqual({ items: [] });
    const filtered = await get(
      admin,
      `${pluginPath("hello", "records", "greetings")}?where=${encodeURIComponent(JSON.stringify({ to: "moon" }))}&order=-id`,
    );
    expect(((await filtered.json()) as { items: unknown[] }).items).toHaveLength(1);
    const searched = await get(admin, `${pluginPath("hello", "records", "greetings")}?q=night`);
    expect(
      ((await searched.json()) as { items: { data: { to: string } }[] }).items.map(
        (item) => item.data.to,
      ),
    ).toEqual(["moon"]);
    const badField = await get(
      admin,
      `${pluginPath("hello", "records", "greetings")}?where=${encodeURIComponent(JSON.stringify({ text: "x" }))}`,
    );
    expect(badField.status).toBe(400);
    expect(restErrorSchema.parse(await badField.json()).error.code).toBe("plugin.invalid_args");
    expect((await get(admin, pluginPath("hello", "records", "nothing"))).status).toBe(404);
    expect(
      (
        await get(
          admin,
          pluginPath("hello", "records", "greetings", "00000000-0000-7000-8000-000000000000"),
        )
      ).status,
    ).toBe(404);
    expect((await h.request(pluginPath("hello", "records", "greetings"))).status).toBe(401);
  });

  it("refuse an upload for a plugin without the files capability", async () => {
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array([1, 2, 3])], "a.bin", { type: "application/octet-stream" }),
    );
    const uploaded = await h.request(pluginPath("hello", "files"), {
      method: "POST",
      headers: { cookie: member, origin: SIGN_IN_URL },
      body: form,
    });
    expect(uploaded.status).toBe(403);
    expect(restErrorSchema.parse(await uploaded.json()).error.code).toBe("plugin.forbidden");
    const read = await get(
      member,
      pluginPath("hello", "files", "00000000-0000-7000-8000-000000000000"),
    );
    expect(read.status).toBe(403);
    expect(restErrorSchema.parse(await read.json()).error.code).toBe("plugin.forbidden");
  });

  it("are removed once past the days their collection keeps them, by a plugin that is enabled, and no other's with them", async () => {
    await enable(admin, "vault", { consent: VAULT_CONSENT });
    await grantTo(admin, "vault", { role: "keeper", person: bob.person.id });
    const keep = async (title: string) =>
      ((await invoked(member, "vault", ["keep", title])).data as { id: string }).id;
    const there = async (id: string) =>
      (await get(member, pluginPath("vault", "records", "papers", id))).status;
    /** The worker's pass, so many days from now, and what it said. */
    const sweep = async (days: number) => {
      const lines: object[] = [];
      await new PluginRetention({
        plugins: h.plugins,
        clock: { now: () => new Date(Date.now() + days * 86_400_000) },
        logger: pino({ level: "info" }, { write: (line: string) => lines.push(JSON.parse(line)) }),
      }).sweep();
      return lines;
    };
    // Kept for thirty days, as the collection says.
    const first = await keep("the first");
    expect(await sweep(29)).toEqual([]);
    expect(await there(first)).toBe(200);
    // A plugin that is disabled loses nothing meanwhile.
    expect((await send(admin, "POST", pluginPath("vault", "disable"), {})).status).toBe(200);
    await sweep(31);
    await enable(admin, "vault", { consent: VAULT_CONSENT });
    expect(await there(first)).toBe(200);
    await sweep(31);
    expect(await there(first)).toBe(404);
    // The greetings are kept for good: their collection names no days.
    const greetings = await get(member, pluginPath("hello", "records", "greetings"));
    expect(((await greetings.json()) as { items: unknown[] }).items).toHaveLength(2);
  });

  it("are exported and purged by an administrator, after the plugin is disabled", async () => {
    const exported = await get(admin, pluginPath("hello", "export"));
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-type")).toContain("application/x-ndjson");
    const lines = (await exported.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string });
    expect(lines.map((line) => line.type)).toEqual(["install", "record", "record"]);
    expect((await get(member, pluginPath("hello", "export"))).status).toBe(403);

    const tooSoon = await send(admin, "POST", pluginPath("hello", "purge"), { confirm: "hello" });
    expect(tooSoon.status).toBe(409);
    expect((await send(admin, "POST", pluginPath("hello", "disable"), {})).status).toBe(200);
    const wrongKey = await send(admin, "POST", pluginPath("hello", "purge"), { confirm: "evil" });
    expect(wrongKey.status).toBe(400);
    const purged = await send(admin, "POST", pluginPath("hello", "purge"), { confirm: "hello" });
    expect(purged.status).toBe(204);
    const listed = await readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    expect(listed.items.find((plugin) => plugin.key === "hello")?.state).toBe("installed");
    const events = (await (await get(admin, pluginPath("hello", "events"))).json()) as {
      items: { kind: string }[];
    };
    expect(events.items[0]?.kind).toBe("plugin.purged");
    await enable(admin, "hello", { consent: ["people:read"] });
    const empty = (await (
      await get(admin, pluginPath("hello", "records", "greetings"))
    ).json()) as { items: unknown[] };
    expect(empty.items).toEqual([]);
  });
});
