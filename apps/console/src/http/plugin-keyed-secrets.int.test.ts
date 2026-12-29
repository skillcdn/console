import process from "node:process";
import { pluginPath, REST_ROUTES, restErrorSchema, restEventsSchema } from "@skillcdn/console/api";
import { and, desc, eq } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { drizzleOf } from "../db/client.js";
import { setSecret } from "../db/queries/plugins.js";
import { events, pluginInstalls, pluginKeyedSecrets } from "../db/schema.js";
import { Outbound, type OutboundSend } from "../plugins/outbound.js";
import { apiOf } from "../testing/api.js";
import { CONSOLE } from "../testing/plugin-callers.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { CHAT_PLUGIN_DIR } from "../testing/plugins.js";

// A secret kept per key (ADR-0111), against a real database and a real host, the chat service
// answered from here: a token sealed under the workspace the service's answer names, put into a
// request by its key, listed, held to its bound, forgotten, set and removed by an administrator
// one key at a time, and moved from before the setting was keyed; never a value handed to the
// plugin, shown on a page or written in the feed. Needs PostgreSQL and the compiled host.

const SECRET = "a secret for tests, long enough to be one";
const NOW = new Date("2026-11-15T10:00:00.000Z");

const h = pluginsOn(
  process.env,
  { chat: CHAT_PLUGIN_DIR },
  {
    clock: { now: () => NOW },
    logger: pino({ level: "info" }, { write: (line: string) => logged.push(line) }),
    plugins: ({ clock, logger }) => ({
      secrets: createSecrets(SECRET),
      outbound: new Outbound({
        clock,
        logger,
        resolve: async () => ["93.184.216.34"],
        send: service,
      }),
    }),
  },
);
const { send, readAs, idOf } = apiOf(h);
const { detailOf, enable, invoked } = pluginApiOf(h);
let admin: string;
const sent: Parameters<OutboundSend>[0][] = [];
const logged: string[] = [];

const answered = (status: number, body: unknown) => ({
  status,
  headers: { "content-type": "application/json" },
  bytes: new TextEncoder().encode(JSON.stringify(body)),
});

/**
 * The chat service: an installation's code answered with its token and the workspace it was
 * installed in, `bad` with a workspace that is no key; and a request sent back as it came.
 */
const service: OutboundSend = async (input) => {
  sent.push(input);
  if (input.url.pathname === "/oauth.access") {
    const code = String(
      (JSON.parse(new TextDecoder().decode(input.body ?? new Uint8Array())) as { code?: unknown })
        .code,
    );
    return answered(200, {
      ok: true,
      access_token: `xoxb-${code}-s3cret`,
      team: { id: code === "bad" ? 42 : `T-${code}` },
      expires_in: 3600,
      // A credential the plugin has no use for, which it names to withhold (ADR-0264).
      verification_token: `v3r1fy-${code}-s3cret`,
    });
  }
  return answered(200, { authorization: input.headers.authorization ?? null });
};

const run = (argv: readonly string[]) => invoked(admin, "chat", argv);

const settingOf = async (name: string) =>
  (await detailOf(admin, "chat")).settings.find((setting) => setting.key === name);

beforeAll(async () => {
  admin = await h.signIn("alice");
  await enable(admin, "chat", { consent: ["outbound:chat.example.test"] });
}, 120_000);

describe("a secret kept per key", () => {
  it("is sealed under the workspace the answer names, and put into a request by that key alone", async () => {
    const installed = await run(["install", "one"]);
    expect(installed.text).toBe("sealed");
    expect(installed.data).toEqual({
      ok: true,
      access_token: "[sealed]",
      team: { id: "T-one" },
      expires_in: 3600,
      // Taken out before the plugin's thread read the answer, with what became of it.
      verification_token: "[withheld]",
      withheld: { "$.verification_token": "withheld" },
    });
    const posted = await run(["post", "T-one"]);
    expect(sent.at(-1)?.headers.authorization).toBe("Bearer xoxb-one-s3cret");
    // The service sent the token back; the plugin reads it withheld.
    expect(posted.data).toEqual({ authorization: "Bearer [withheld]" });
    const standing = await run(["standing", "T-one"]);
    expect(standing.data).toEqual({
      has: true,
      status: {
        set: true,
        setAt: NOW.toISOString(),
        expiresAt: new Date(NOW.getTime() + 3600_000).toISOString(),
        source: "chat.example.test",
      },
      unkeyed: false,
    });
    expect((await run(["standing", "T-nobody"])).data).toMatchObject({ has: false });
    const nobody = await send(admin, "POST", pluginPath("chat", "invoke"), {
      argv: ["post", "T-nobody"],
    });
    expect(restErrorSchema.parse(await nobody.json()).error.code).toBe("plugin.secret_unset");
  });

  it("keeps as many keys as its bound, and seals none where the answer names no key", async () => {
    expect((await run(["install", "two"])).text).toBe("sealed");
    const past = await run(["install", "three"]);
    expect(past.text).toBe("too_many");
    expect(past.data).toMatchObject({ access_token: "[withheld]" });
    // A key it keeps already takes a value again.
    expect((await run(["install", "one"])).text).toBe("sealed");
    const bad = await run(["install", "bad"]);
    expect(bad.text).toBe("no_key");
    expect(bad.data).toMatchObject({ access_token: "[withheld]" });
    const keys = await run(["keys"]);
    expect(keys.data).toEqual([
      expect.objectContaining({ key: "T-one", set: true, source: "chat.example.test" }),
      expect.objectContaining({ key: "T-two", set: true, source: "chat.example.test" }),
    ]);
  });

  it("refuses a key where it keeps one value, no key where it keeps one per key, and signing", async () => {
    const tried = await run(["misuse"]);
    expect(tried.data).toEqual({
      fetchWithoutKey: "plugin.invalid_args",
      fetchWithKeyOfOne: "plugin.invalid_args",
      fetchWithBadKey: "plugin.invalid_args",
      sealWithoutKey: "plugin.invalid_args",
      sealOneUnderKey: "plugin.invalid_args",
      keysOfOne: "plugin.invalid_args",
      forgetWithoutKey: "plugin.invalid_args",
      sign: "plugin.forbidden",
    });
  });

  it("signs with the one value a setting keeps until its day, and says which setting has none to sign with", async () => {
    const sign = async (name = "apiKey") => (await run(["sign", name])).text;
    const keep = async (expiresAt: Date) =>
      setSecret(h.database, {
        workspaceId: h.workspace.id,
        key: "chat",
        name: "apiKey",
        sealed: createSecrets(SECRET).seal("plugin-secret", "one-s3cret"),
        actor: { id: await idOf(admin) },
        now: NOW,
        boardProjectId: undefined,
        expiresAt,
      });
    expect(await sign()).toBe("plugin.secret_unset apiKey");
    await keep(new Date(NOW.getTime() + 1000));
    expect(await sign()).toBe("signed");
    await keep(NOW);
    expect(await sign()).toBe("plugin.secret_unset apiKey");
    // A setting the manifest does not have is the plugin's mistake, and no secret to set.
    expect(await sign("apikey")).toBe("plugin.invalid_args undefined");
    const removed = await send(admin, "DELETE", pluginPath("chat", "secrets", "apiKey"));
    expect(removed.status).toBe(204);
  });

  it("shows an administrator its keys and never a value, and is set and removed one key at a time", async () => {
    const shown = await settingOf("tokens");
    expect(shown).toMatchObject({
      set: true,
      keyed: { max: 2 },
      keys: [
        { key: "T-one", source: "chat.example.test" },
        { key: "T-two", source: "chat.example.test" },
      ],
    });
    expect(JSON.stringify(shown)).not.toContain("s3cret");
    expect((await settingOf("apiKey"))?.keys).toBeNull();
    const put = (path: readonly string[], value = "by-hand-s3cret") =>
      send(admin, "PUT", pluginPath("chat", "secrets", ...path), { value });
    const full = await put(["tokens", "keys", "T-three"]);
    expect(restErrorSchema.parse(await full.json()).error.code).toBe("plugin.too_many");
    const unkeyed = await put(["tokens"]);
    expect(restErrorSchema.parse(await unkeyed.json()).error.code).toBe("plugin.invalid_args");
    const badKey = await put(["tokens", "keys", "a b"]);
    expect(restErrorSchema.parse(await badKey.json()).error.code).toBe("plugin.invalid_args");
    const ofOne = await put(["apiKey", "keys", "T-one"]);
    expect(restErrorSchema.parse(await ofOne.json()).error.code).toBe("plugin.invalid_args");
    const removed = await send(
      admin,
      "DELETE",
      pluginPath("chat", "secrets", "tokens", "keys", "T-two"),
    );
    expect(removed.status).toBe(204);
    const again = await send(
      admin,
      "DELETE",
      pluginPath("chat", "secrets", "tokens", "keys", "T-two"),
    );
    expect(restErrorSchema.parse(await again.json()).error.code).toBe("plugin.not_found");
    expect((await put(["tokens", "keys", "T-three"])).status).toBe(204);
    expect((await settingOf("tokens"))?.keys).toEqual([
      expect.objectContaining({ key: "T-one", source: "chat.example.test" }),
      expect.objectContaining({ key: "T-three", source: "administrator", expiresAt: null }),
    ]);
    await run(["post", "T-three"]);
    expect(sent.at(-1)?.headers.authorization).toBe("Bearer by-hand-s3cret");
  });

  it("forgets a key where what it stood for is gone", async () => {
    expect((await run(["forget", "T-three"])).data).toBe(true);
    expect((await run(["forget", "T-three"])).data).toBe(false);
    expect((await run(["standing", "T-three"])).data).toMatchObject({ has: false });
  });

  it("moves the value kept from before the setting was keyed under a key, as it was sealed", async () => {
    // What a release before this one sealed as the setting's one value.
    const before = async (value: string) =>
      setSecret(h.database, {
        workspaceId: h.workspace.id,
        key: "chat",
        name: "tokens",
        sealed: createSecrets(SECRET).seal("plugin-secret", value),
        actor: { id: await idOf(admin) },
        now: new Date("2026-11-01T09:00:00.000Z"),
        boardProjectId: undefined,
        source: "chat.example.test",
      });
    await before("xoxb-before-s3cret");
    expect((await run(["standing", "T-old"])).data).toMatchObject({ has: false, unkeyed: true });
    expect((await run(["move", "T-old"])).data).toBe(true);
    expect((await run(["move", "T-old"])).data).toBe(false);
    expect((await run(["standing", "T-old"])).data).toEqual({
      has: true,
      status: {
        set: true,
        setAt: "2026-11-01T09:00:00.000Z",
        expiresAt: null,
        source: "chat.example.test",
      },
      unkeyed: false,
    });
    await run(["post", "T-old"]);
    expect(sent.at(-1)?.headers.authorization).toBe("Bearer xoxb-before-s3cret");
    // The bound holds: a key it does not keep, where it keeps two, takes nothing, and the value
    // stays where it was; a key it keeps takes it in place of its own.
    await before("xoxb-again-s3cret");
    const past = await send(admin, "POST", pluginPath("chat", "invoke"), {
      argv: ["move", "T-new"],
    });
    expect(restErrorSchema.parse(await past.json()).error.code).toBe("plugin.too_many");
    expect((await run(["standing", "T-new"])).data).toMatchObject({ has: false, unkeyed: true });
    expect((await run(["move", "T-one"])).data).toBe(true);
    await run(["post", "T-one"]);
    expect(sent.at(-1)?.headers.authorization).toBe("Bearer xoxb-again-s3cret");
  });

  it("is the plugin's to renew, to forget and to move in a hook or a job, once the administrator who enabled it is out", async () => {
    // Enabled by somebody who was let go since: what the plugin does by itself is recorded under them.
    const bobId = await idOf(await h.signIn("bob"));
    const db = drizzleOf(h.database);
    const by = async (enabledBy: string) => {
      await db.update(pluginInstalls).set({ enabledBy }).where(eq(pluginInstalls.key, "chat"));
    };
    const inJob = (member: string, method: string, args: readonly unknown[]) =>
      h.plugins.contextHandler({
        plugin: "chat",
        call: { kind: "job", name: "tidy", caller: CONSOLE },
        member,
        method,
        args,
      } as never);
    const asJob = (method: string, team: string) => inJob("secrets", method, ["tokens", team]);
    const [before] = await db.select().from(pluginInstalls).where(eq(pluginInstalls.key, "chat"));
    await by(bobId);
    const out = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
      status: "deactivated",
    });
    expect(out.status, await out.clone().text()).toBe(200);
    const lineIsTheirs = async () => {
      const [line] = await db.select().from(events).orderBy(desc(events.id)).limit(1);
      expect(line).toMatchObject({ kind: "plugin.configured", actorId: bobId, plugin: "chat" });
    };
    // A token the service gives once: not kept, the installation would be lost with it.
    const renewed = await inJob("fetch", "fetch", [
      "https://chat.example.test/oauth.access",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "one" }),
        seal: { tokens: { path: "$.access_token", key: "$.team.id", expiresIn: "$.expires_in" } },
        withhold: ["$.verification_token"],
      },
    ]);
    expect(renewed).toMatchObject({ sealed: { tokens: "sealed" } });
    await lineIsTheirs();
    await run(["post", "T-one"]);
    expect(sent.at(-1)?.headers.authorization).toBe("Bearer xoxb-one-s3cret");
    expect(await asJob("move", "T-old")).toBe(false);
    expect(await asJob("forget", "T-old")).toBe(true);
    await lineIsTheirs();
    await by(before?.enabledBy ?? "");
  });

  it("is said in the feed with its key, and its value is in no event, no answer and no log line", async () => {
    const events = await readAs(restEventsSchema, admin, pluginPath("chat", "events"));
    const configured = events.items
      .filter((event) => event.kind === "plugin.configured" && event.data.fields !== undefined)
      .map((event) => [event.data.under, event.data.source ?? null]);
    expect(configured).toEqual(
      expect.arrayContaining([
        ["T-one", "chat.example.test"],
        ["T-three", "administrator"],
        ["T-two", null],
        ["T-old", null],
      ]),
    );
    expect(JSON.stringify(events)).not.toContain("s3cret");
    expect(logged.join("\n")).not.toContain("s3cret");
  });

  it("goes with the plugin's purge", async () => {
    expect((await send(admin, "POST", pluginPath("chat", "disable"), {})).status).toBe(200);
    const purged = await send(admin, "POST", pluginPath("chat", "purge"), { confirm: "chat" });
    expect(purged.status, await purged.clone().text()).toBe(204);
    const left = await drizzleOf(h.database)
      .select({ key: pluginKeyedSecrets.key })
      .from(pluginKeyedSecrets)
      .where(
        and(
          eq(pluginKeyedSecrets.workspaceId, h.workspace.id),
          eq(pluginKeyedSecrets.pluginKey, "chat"),
        ),
      );
    expect(left).toEqual([]);
  });
});
