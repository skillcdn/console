import process from "node:process";
import {
  pluginPath,
  REST_ROUTES,
  restPluginEventsSchema,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import type { PluginFileHandle } from "@skillcdn/console/plugin";
import { beforeAll, describe, expect, it } from "vitest";
import { type As, apiOf, bearer, errorOf, formOf } from "../testing/api.js";
import { tinyPng } from "../testing/picture-bytes.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import {
  AUDIT_PLUGIN_DIR,
  LEAVE_PLUGIN_DIR,
  VAULT_CONSENT,
  VAULT_PLUGIN_DIR,
} from "../testing/plugins.js";

// What a role in a plugin opens, and what is shut to whoever holds none
// (docs/specs/plugins/security-and-limits.md, "Security model"): `vault` gives no role to a member
// by being one. Its records are read by a reader, and by a keeper their own alone; a file by the
// rule of the record it is on, and never shown as a page of the console's; its endpoints, its
// events, an upload and a person's picture by whoever holds a role. And whom a plugin may call
// another one for (ADR-0072): `vault` asks `audit`, which asks `leave`. Needs PostgreSQL and the
// compiled host.

const h = pluginsOn(
  process.env,
  { vault: VAULT_PLUGIN_DIR, audit: AUDIT_PLUGIN_DIR, leave: LEAVE_PLUGIN_DIR },
  { harness: { listed: ["bob", "carol", "dana", "eli"] } },
);
const { get, send, readAs, idOf, tokenOf } = apiOf(h);
const { enable, grantTo, invoke, invoked } = pluginApiOf(h);
let admin: string;
/** Two keepers, a reader, and somebody in no role. */
let bob: string;
let eli: string;
let carol: string;
let dana: string;
/** The grant Bob is a keeper by. */
let kept: string;

const PNG = tinyPng();
const upload = (as: As, name: string, type: string, bytes: Uint8Array | string) =>
  send(as, "POST", pluginPath("vault", "files"), formOf({}, [{ name, type, bytes }]));
/** A paper a keeper keeps, with a file on it: the record's id and the file's. */
const keep = async (as: string, name: string, type: string, bytes: Uint8Array | string) => {
  const uploaded = await upload(as, name, type, bytes);
  expect(uploaded.status, await uploaded.clone().text()).toBe(201);
  const { handle } = (await uploaded.json()) as PluginFileHandle;
  const { data } = await invoked(as, "vault", ["keep", name, "--paper", handle]);
  return data as { readonly id: string; readonly file: string };
};
const papers = pluginPath("vault", "records", "papers");
const listed = async (as: string) => {
  const page = await readAs({ parse: (data) => data as { items: { id: string }[] } }, as, papers);
  return page.items.map((item) => item.id).toSorted();
};
const forbidden = async (response: Response, words: string) => {
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    error: { code: "plugin.forbidden", message: expect.stringContaining(words) },
  });
};

beforeAll(async () => {
  admin = await h.signIn("alice");
  bob = await h.signIn("bob");
  carol = await h.signIn("carol");
  dana = await h.signIn("dana");
  eli = await h.signIn("eli");
  await enable(admin, "leave", {
    consent: [
      "board:read",
      "board:tasks",
      "board:decisions",
      "board:documents",
      "events:console",
      "jobs",
      "people:read",
      "people:read:all",
    ],
    board: { create: { key: "leave-board", name: "Leave", description: "" } },
  });
  await enable(admin, "audit", {
    consent: ["board:read", "board:tasks", "events:plugins", "plugins:leave", "people:act"],
  });
  await enable(admin, "vault", { consent: VAULT_CONSENT });
  kept = (await grantTo(admin, "vault", { role: "keeper", person: await idOf(bob) })).id;
  await grantTo(admin, "vault", { role: "keeper", person: await idOf(eli) });
  await grantTo(admin, "vault", { role: "reader", person: await idOf(carol) });
});

describe("a plugin's records, where being a member is no role in it", () => {
  it("are read by a reading role, by a keeper their own alone, and by nobody without a role, their own among them", async () => {
    const first = await keep(bob, "bob.txt", "text/plain", "what bob kept");
    const second = await keep(eli, "eli.txt", "text/plain", "what eli kept");
    expect(await listed(carol)).toEqual([first.id, second.id].toSorted());
    expect(await listed(bob)).toEqual([first.id]);
    expect((await get(bob, `${papers}/${second.id}`)).status).toBe(404);
    const words = "reading papers needs a role you do not hold in the plugin";
    await forbidden(await get(dana, papers), words);
    await forbidden(await get(dana, `${papers}/${first.id}`), words);
    // The role taken back, what Bob kept as a keeper is his to read no more.
    expect((await send(admin, "DELETE", pluginPath("vault", "grants", kept))).status).toBe(200);
    await forbidden(await get(bob, papers), words);
    await forbidden(await get(bob, `${papers}/${first.id}/versions`), words);
    await grantTo(admin, "vault", { role: "keeper", person: await idOf(bob) });
    expect(await listed(bob)).toEqual([first.id]);
  });
});

describe("a file on a plugin's record", () => {
  const fileAt = (id: string) => pluginPath("vault", "files", id);

  it("is read by the rule of the record it is on", async () => {
    const { file } = await keep(bob, "plan.txt", "text/plain", "for the reader and bob");
    for (const reads of [bob, carol, admin]) {
      const answer = await get(reads, fileAt(file));
      expect(answer.status).toBe(200);
      expect(await answer.text()).toBe("for the reader and bob");
    }
    // Eli keeps papers too, and this one is not his: he learns nothing of it.
    const others = await get(eli, fileAt(file));
    expect([others.status, await errorOf(others)]).toEqual([404, "plugin.not_found"]);
    await forbidden(await get(dana, fileAt(file)), "needs a role you do not hold");
    expect((await get({}, fileAt(file))).status).toBe(401);
  });

  it.each([
    ["page.html", "text/html", "<script>alert(1)</script>"],
    ["drawing.svg", "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg' onload='x()'/>"],
    ["script.js", "text/javascript", "alert(1)"],
    ["feed.xml", "application/xml", "<?xml version='1.0'?><a/>"],
    ["paper.pdf", "application/pdf", "%PDF-1.7"],
  ])(
    "is handed over as bytes and never shown, where a browser would run it: %s",
    async (name, type, content) => {
      const { file } = await keep(bob, name, type, content);
      const answer = await get(bob, fileAt(file));
      expect(Object.fromEntries(answer.headers)).toMatchObject({
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="${name}"`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "same-origin",
      });
      expect(await answer.text()).toBe(content);
    },
  );

  it("is shown in place where it is a picture or plain text, under the same policy, by a name that breaks no header", async () => {
    const { file } = await keep(bob, 'a "plan" 계획.png', "image/png", PNG);
    const answer = await get(bob, fileAt(file));
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      "content-type": "image/png",
      "content-disposition": 'inline; filename="a _plan_ __.png"',
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(PNG);
  });

  it("is uploaded by whoever holds a role in the plugin, from the console's own pages or with a token", async () => {
    await forbidden(
      await upload(dana, "a.txt", "text/plain", "a"),
      "uploading a file for the plugin needs a role in it",
    );
    // A page of another origin sends the cookie along, and may not have the file kept.
    const foreign: readonly As[] = [
      { cookie: bob },
      { cookie: bob, origin: "https://elsewhere.example" },
    ];
    for (const headers of foreign) {
      const refused = await upload(headers, "a.txt", "text/plain", "a");
      expect([refused.status, await errorOf(refused)]).toEqual([403, "auth.forbidden_origin"]);
    }
    const token = bearer(await tokenOf(bob, "his agent"));
    expect((await upload(token, "a.txt", "text/plain", "a")).status).toBe(201);
  });
});

describe("what else a role in a plugin opens", () => {
  it("is an endpoint: one that names roles to whoever holds one of them, any other to any role", async () => {
    const at = (name: string) => pluginPath("vault", "x", name);
    const words = "needs a role you do not hold in the plugin";
    const answered = await get(carol, at("readers"));
    expect([answered.status, await answered.json()]).toEqual([200, { roles: ["reader"] }]);
    await forbidden(await get(bob, at("readers")), `the endpoint readers ${words}`);
    expect((await get(bob, at("any"))).status).toBe(200);
    await forbidden(await get(dana, at("any")), `the endpoint any ${words}`);
  });

  it("is a command, the plugin's own events and the picture of a person it reads", async () => {
    const events = pluginPath("vault", "plugin-events");
    const picture = pluginPath("vault", "people", await idOf(admin), "picture");
    for (const role of [bob, carol]) {
      expect((await readAs(restPluginEventsSchema, role, events)).items).toEqual([]);
      expect((await get(role, picture)).status).not.toBe(403);
    }
    await forbidden(await get(dana, events), "read by those in a role of it");
    await forbidden(await get(dana, picture), "needs a role in it");
    await forbidden(await invoke(dana, "vault", ["keep", "x", "--paper", "x"]), "needs a role");
  });
});

describe("a plugin that calls another for a person (ADR-0072)", () => {
  const relay = (personId: string) => invoke(carol, "vault", ["relayFor", "--person", personId]);

  it("needs the capability to act for people, which the plugin it calls does not lend it", async () => {
    await forbidden(await relay(await idOf(bob)), "has not been given the capability people:act");
    const consented = await send(admin, "PATCH", pluginPath("vault", "consent"), {
      consent: ["endpoints", "files", "people:read", "plugins:audit", "people:act"],
    });
    expect(consented.status, await consented.clone().text()).toBe(200);
    expect((await relay(await idOf(bob))).status).toBe(200);
  });

  it("goes down the chain with the roles the plugin in between and the person both hold, and no more", async () => {
    const asked = async (person: string) =>
      restPluginInvocationSchema.parse(await (await relay(await idOf(person))).json()).data;
    // Audit is an employee of Leave's, as every member is, and an approver, which Bob is not.
    await grantTo(admin, "leave", { role: "approver", plugin: "audit" });
    await grantTo(admin, "leave", { role: "employee", plugin: "audit" });
    expect(await asked(bob)).toMatchObject({
      caller: "plugin",
      by: "audit",
      for: "bob",
      roles: ["employee"],
    });
    // For the administrator it is their roles as a member that count, never their administration.
    expect(await asked(admin)).toMatchObject({ for: "Alice", roles: ["employee"] });
    await grantTo(admin, "leave", { role: "approver", person: await idOf(bob) });
    expect(await asked(bob)).toMatchObject({ for: "bob", roles: ["employee", "approver"] });
    // Somebody who is of the workspace no more is nobody to act for.
    const danaId = await idOf(dana);
    expect((await relay(danaId)).status).toBe(200);
    const out = await send(admin, "PATCH", `${REST_ROUTES.people}/${danaId}`, {
      status: "deactivated",
    });
    expect(out.status).toBe(200);
    const gone = await relay(danaId);
    expect([gone.status, await errorOf(gone)]).toEqual([404, "plugin.not_found"]);
  });
});
