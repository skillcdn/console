import { describe, expect, it } from "vitest";
import * as z from "zod";
import { defineCollection } from "./define.js";
import { createTestContext } from "./testing.js";

const requests = defineCollection("requests", {
  schema: z.object({
    personId: z.string(),
    state: z.enum(["requested", "approved"]),
    days: z.number().int().min(0),
  }),
  indexes: ["personId", "state", "days"],
  search: ["personId"],
  owner: "personId",
  read: ["approver"],
});

describe("createTestContext", () => {
  it("keeps records in memory, checked against the schema, owned by the owner field", async () => {
    const ctx = createTestContext({
      collections: [requests],
      now: () => new Date("2026-11-01T10:00:00Z"),
    });
    const record = await ctx
      .records(requests)
      .create({ personId: "p1", state: "requested", days: 2 });
    expect(record).toMatchObject({
      collection: "requests",
      owner: "p1",
      version: 1,
      createdBy: "person-1",
      createdAt: "2026-11-01T10:00:00.000Z",
      archivedAt: null,
    });
    expect(await ctx.records(requests).get(record.id)).toEqual(record);
    expect(await ctx.records("requests").get("nothing")).toBeNull();
    await expect(
      ctx.records(requests).create({ personId: "p1", state: "requested", days: -1 }),
    ).rejects.toMatchObject({
      code: "plugin.invalid_args",
      message: expect.stringContaining("days"),
    });
    await expect(
      ctx.records(requests).create({ personId: "p1", state: "lost" } as never),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
  });

  it("updates with versions and refuses a stale baseVersion", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const created = await ctx
      .records(requests)
      .create({ personId: "p1", state: "requested", days: 2 });
    const updated = await ctx
      .records(requests)
      .update(created.id, { state: "approved" }, { baseVersion: 1 });
    expect(updated.version).toBe(2);
    expect(updated.data).toEqual({ personId: "p1", state: "approved", days: 2 });
    await expect(
      ctx.records(requests).update(created.id, { days: 3 }, { baseVersion: 1 }),
    ).rejects.toMatchObject({ code: "plugin.conflict" });
    expect(await ctx.records(requests).versions(created.id)).toEqual([
      {
        version: 1,
        data: { personId: "p1", state: "requested", days: 2 },
        at: created.createdAt,
        by: "person-1",
      },
    ]);
    await ctx.records(requests).archive(created.id);
    expect((await ctx.records(requests).list()).items).toEqual([]);
    expect((await ctx.records(requests).list({ archived: true })).items).toHaveLength(1);
    await ctx.records(requests).restore(created.id);
    expect((await ctx.records(requests).list()).items).toHaveLength(1);
  });

  it("removes a record for good, as the console does: its versions, its files and the links from and to it", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const records = ctx.records(requests);
    const asked = { personId: "p1", state: "requested", days: 2 } as const;
    const { id } = await records.create(asked);
    await records.update(id, { days: 3 });
    await records.files(id).attach("handle-1");
    const stays = await records.create(asked);
    await records.link(stays.id, { kind: "record", collection: "requests", id });
    await records.link(stays.id, { kind: "task", id: "t1" });
    await records.archive(id);

    await records.remove(id);

    expect(await records.get(id)).toBeNull();
    expect((await records.list({ archived: true })).items.map((item) => item.id)).toEqual([
      stays.id,
    ]);
    expect(await records.links(stays.id)).toEqual([{ kind: "task", id: "t1" }]);
    const gone = { code: "plugin.not_found" };
    await expect(records.versions(id)).rejects.toMatchObject(gone);
    await expect(records.files(id).list()).rejects.toMatchObject(gone);
    await expect(records.update(id, { days: 4 })).rejects.toMatchObject(gone);
    await expect(records.remove(id)).rejects.toMatchObject(gone);
  });

  it("goes on after the last page though its last record was removed meanwhile, as the console does", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const records = ctx.records(requests);
    for (const days of [4, 3, 2, 1]) {
      await records.create({ personId: "p1", state: "requested", days });
    }
    for (const order of [undefined, { field: "days", descending: true }]) {
      const first = await records.list({ limit: 2, order });
      const last = first.items.at(-1);
      await records.remove(last?.id ?? "");
      const next = await records.list({ limit: 2, order, after: first.after ?? "" });
      expect(next.items.map((item) => item.data.days)).toEqual(order === undefined ? [2, 1] : [1]);
      expect(next.after).toBeNull();
    }
  });

  it.each([
    ["on one version", { baseVersion: 1 }],
    ["on no version, as each read the record it changes", undefined],
  ])(
    "takes one of two updates made at once %s, and refuses the other as the console does",
    async (_, options) => {
      const ctx = createTestContext({ collections: [requests] });
      const records = ctx.records(requests);
      const { id } = await records.create({ personId: "p1", state: "requested", days: 2 });
      const [first, second] = await Promise.allSettled([
        records.update(id, { state: "approved" }, options),
        records.update(id, { days: 3 }, options),
      ]);
      expect(first).toMatchObject({ status: "fulfilled", value: { version: 2 } });
      expect(second).toMatchObject({ status: "rejected", reason: { code: "plugin.conflict" } });
      // What was refused left nothing: neither its words nor a version of the record.
      expect((await records.get(id))?.data).toEqual({ personId: "p1", state: "approved", days: 2 });
      expect(await records.versions(id)).toHaveLength(1);
    },
  );

  it("finds no record to write onto that was removed while its schema was asked, as the console does", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const records = ctx.records(requests);
    const { id } = await records.create({ personId: "p1", state: "requested", days: 2 });
    const [updated, removed] = await Promise.allSettled([
      records.update(id, { days: 3 }),
      records.remove(id),
    ]);
    expect(updated).toMatchObject({ status: "rejected", reason: { code: "plugin.not_found" } });
    expect(removed.status).toBe("fulfilled");
  });

  it("refuses a condition whose value is not there, as the console does", async () => {
    const ctx = createTestContext({ collections: [requests] });
    await ctx.records(requests).create({ personId: "p1", state: "requested", days: 2 });
    await expect(
      ctx.records(requests).list({ where: { personId: undefined } as never }),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
  });

  it("refuses a cursor no list answered with, as the console does", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const { id } = await ctx
      .records(requests)
      .create({ personId: "p1", state: "requested", days: 2 });
    for (const after of [id, "", "null", "7"]) {
      await expect(ctx.records(requests).list({ after })).rejects.toMatchObject({
        code: "plugin.invalid_args",
      });
    }
  });

  it("lists by where, order and pages, on indexed fields only", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const records = ctx.records(requests);
    for (const [personId, state, days] of [
      ["p1", "requested", 1],
      ["p2", "approved", 3],
      ["p1", "approved", 2],
    ] as const) {
      await records.create({ personId, state, days });
    }
    const approved = await records.list({
      where: { state: "approved" },
      order: { field: "days", descending: true },
    });
    expect(approved.items.map((item) => item.data.days)).toEqual([3, 2]);
    expect((await records.list({ where: { days: { gte: 2 } } })).items).toHaveLength(2);
    expect((await records.list({ where: { personId: { in: ["p2"] } } })).items).toHaveLength(1);
    expect((await records.list({ where: { state: { exists: true } } })).items).toHaveLength(3);
    const first = await records.list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.after).not.toBeNull();
    const second = await records.list({ limit: 2, after: first.after ?? undefined });
    expect(second.items).toHaveLength(1);
    expect(second.after).toBeNull();
    await expect(records.list({ where: { reason: "x" } })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    expect((await records.search("p2")).items).toHaveLength(1);
    expect(
      await records.aggregate({ groupBy: ["state"], count: true, sum: ["days"], max: ["days"] }),
    ).toEqual([
      { group: { state: "requested" }, count: 1, sum: { days: 1 }, max: { days: 1 } },
      { group: { state: "approved" }, count: 2, sum: { days: 5 }, max: { days: 3 } },
    ]);
  });

  it("links records and keeps their files", async () => {
    const ctx = createTestContext({ collections: [requests] });
    const record = await ctx
      .records(requests)
      .create({ personId: "p1", state: "requested", days: 1 });
    await ctx.records(requests).link(record.id, { kind: "decision", id: "d1" });
    await ctx.records(requests).link(record.id, { kind: "decision", id: "d1" });
    expect(await ctx.records(requests).links(record.id)).toEqual([{ kind: "decision", id: "d1" }]);
    await ctx.records(requests).unlink(record.id, { kind: "decision", id: "d1" });
    expect(await ctx.records(requests).links(record.id)).toEqual([]);
    const file = await ctx
      .records(requests)
      .files(record.id)
      .attach({ handle: "h1", name: "note.txt", type: "text/plain", bytes: 4 });
    expect(file).toMatchObject({ name: "note.txt", type: "text/plain", bytes: 4 });
    expect(await ctx.records(requests).files(record.id).list()).toHaveLength(1);
    await ctx.records(requests).files(record.id).remove(file.id);
    expect(await ctx.records(requests).files(record.id).list()).toEqual([]);
  });

  it("acts as another plugin's caller, for a person or as itself (ADR-0072)", async () => {
    const ctx = createTestContext({
      plugins: {
        hr: {
          version: "1.0.0",
          api: { who: async () => "anyone" },
          for: (personId) => ({ version: "1.0.0", api: { who: async () => personId } }),
        },
      },
    });
    const hr = await ctx.plugins.get("hr");
    expect(await hr.api.who?.({})).toBe("anyone");
    expect(await hr.for("person-2").api.who?.({})).toBe("person-2");
    const forBob = ctx.as({
      kind: "plugin",
      plugin: "messenger",
      roles: ["employee"],
      for: { id: "person-2", login: "bob", name: "Bob", language: "ko", admin: false },
      project: null,
    });
    expect(forBob.language).toBe("ko");
    expect(forBob.caller.kind).toBe("plugin");
    const itself = ctx.as({
      kind: "plugin",
      plugin: "messenger",
      roles: [],
      for: null,
      project: null,
    });
    expect(itself.language).toBe("en");
    expect(itself.plugin.grants).toEqual([]);
  });

  it("answers a decision for a person where the test gives the answer, and refuses it where not (ADR-0072)", async () => {
    const answered: unknown[] = [];
    const ctx = createTestContext({
      console: {
        decisions: {
          answer: async (id, answer, as) => {
            answered.push({ id, answer, as });
            return { id } as never;
          },
        },
      },
    });
    expect(
      await ctx.console.decisions.answer("d1", { optionKey: "approve" }, { for: "person-2" }),
    ).toEqual({ id: "d1" });
    expect(answered).toEqual([
      { id: "d1", answer: { optionKey: "approve" }, as: { for: "person-2" } },
    ]);
    await expect(
      createTestContext().console.decisions.answer("d1", { option: "Approve" }, { for: "p" }),
    ).rejects.toMatchObject({ code: "plugin.forbidden" });
  });

  it("refuses a write in a project the test says is archived, as a console refuses it (ADR-0193)", async () => {
    const asked: string[] = [];
    const ctx = createTestContext({
      console: {
        archived: ["leave"],
        decisions: {
          list: async () => [],
          ask: async (project) => {
            asked.push(project);
            return { id: "d1" } as never;
          },
        },
      },
    });
    const ask = {
      question: "Leave on the 30th?",
      options: [{ label: "Approve" }, { label: "Reject" }],
      about: { collection: "requests", id: "r1" },
    };
    // The console's own code on a `PluginRefusal`, with the status every route answers it with,
    // whether the test gave the call or left it out.
    const refused = {
      name: "PluginRefusal",
      code: "project.archived",
      status: 409,
      message: "the project is archived, and nothing is written in it",
    };
    await expect(ctx.console.decisions.ask("leave", ask)).rejects.toMatchObject(refused);
    await expect(ctx.console.tasks.create("leave", { title: "Late" })).rejects.toMatchObject(
      refused,
    );
    await expect(ctx.console.tasks.update("leave", 1, {})).rejects.toMatchObject(refused);
    await expect(ctx.console.tasks.comment("leave", 1, "Late")).rejects.toMatchObject(refused);
    await expect(
      ctx.console.documents.write("leave", "plugins/test/late", { title: "Late", body: "" }),
    ).rejects.toMatchObject(refused);
    expect(asked).toEqual([]);
    // It is read as before, and a project in use is written in.
    expect(await ctx.console.decisions.list("leave")).toEqual([]);
    expect(await ctx.console.decisions.ask("web", ask)).toEqual({ id: "d1" });
    expect(asked).toEqual(["web"]);
  });

  it("refuses the console where nothing was given, and answers where it was", async () => {
    const ctx = createTestContext({
      console: {
        tasks: { create: async (project, task) => ({ project, title: task.title }) as never },
      },
      secrets: { token: "s3cret" },
      plugin: { settings: { daysPerYear: 15 } },
    });
    await expect(ctx.console.people.list()).rejects.toMatchObject({ code: "plugin.forbidden" });
    await expect(ctx.console.notifications.settings()).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    await expect(ctx.console.tasks.update("web", 1, {})).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    expect(await ctx.console.tasks.create("web", { title: "Hello" })).toEqual({
      project: "web",
      title: "Hello",
    });
    await expect(ctx.fetch("https://api.example.com/")).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    await expect(ctx.sql.query("select 1")).rejects.toMatchObject({ code: "plugin.forbidden" });
    await expect(ctx.plugins.get("crm")).rejects.toMatchObject({ code: "plugin.forbidden" });
    expect(ctx.plugin.settings.daysPerYear).toBe(15);
    expect(await ctx.secrets.has("token")).toBe(true);
    expect(await ctx.secrets.has("other")).toBe(false);
    expect(await ctx.secrets.status("token")).toMatchObject({
      set: true,
      expiresAt: null,
      source: "administrator",
    });
    expect(await ctx.secrets.status("other")).toEqual({
      set: false,
      setAt: null,
      expiresAt: null,
      source: null,
    });
    const signature = await ctx.secrets.sign("token", "payload", "hmac-sha256");
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(await ctx.secrets.verify("token", "payload", signature, "hmac-sha256")).toBe(true);
    expect(await ctx.secrets.verify("token", "other", signature, "hmac-sha256")).toBe(false);
  });

  it("keeps a keyed secret's values by key, forgets one and moves one kept from before (ADR-0111)", async () => {
    const given = { botToken: { T2: "xoxb-2", T1: "xoxb-1" } };
    const ctx = createTestContext({ secrets: { ...given, legacy: "xoxb-0" } });
    expect(await ctx.secrets.has("botToken", "T1")).toBe(true);
    expect(await ctx.secrets.has("botToken")).toBe(false);
    expect(await ctx.secrets.has("botToken", "T9")).toBe(false);
    expect((await ctx.secrets.keys("botToken")).map((one) => [one.key, one.set])).toEqual([
      ["T1", true],
      ["T2", true],
    ]);
    expect(await ctx.secrets.forget("botToken", "T2")).toBe(true);
    expect(await ctx.secrets.forget("botToken", "T2")).toBe(false);
    expect(await ctx.secrets.status("botToken", "T2")).toMatchObject({ set: false });
    expect(given.botToken).toEqual({ T2: "xoxb-2", T1: "xoxb-1" });
    await expect(ctx.secrets.sign("botToken", "payload", "hmac-sha256")).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    // A secret with no value signs nothing either, and that refusal is told apart by its code.
    await expect(ctx.secrets.sign("nobodySet", "payload", "hmac-sha256")).rejects.toMatchObject({
      code: "plugin.secret_unset",
      data: { secret: "nobodySet" },
    });
    expect(await ctx.secrets.move("legacy", "T0")).toBe(true);
    expect(await ctx.secrets.has("legacy")).toBe(false);
    expect(await ctx.secrets.has("legacy", "T0")).toBe(true);
    expect(await ctx.secrets.move("legacy", "T0")).toBe(false);
  });

  it("answers an endpoint's address from the public origin given, and refuses without one", async () => {
    const ctx = createTestContext({
      plugin: { key: "leave" },
      publicUrl: "https://console.example",
      endpoints: ["slack"],
    });
    await expect(ctx.endpoints.url("slack")).resolves.toBe(
      "https://console.example/api/v1/plugins/leave/x/slack",
    );
    await expect(ctx.endpoints.url("nope")).rejects.toMatchObject({ code: "plugin.not_found" });
    await expect(createTestContext().endpoints.url("slack")).rejects.toMatchObject({
      code: "plugin.unavailable",
    });
  });

  it("keeps what was emitted and logged, and acts as another caller on the same store", async () => {
    const ctx = createTestContext({ collections: [requests] });
    await ctx.events.emit("requested", { id: "r1" });
    ctx.log.info("hello", { n: 1 });
    ctx.log.error("failed");
    expect(ctx.emitted).toEqual([{ kind: "requested", data: { id: "r1" } }]);
    expect(ctx.logged).toEqual([
      { level: "info", message: "hello", fields: { n: 1 } },
      { level: "error", message: "failed", fields: undefined },
    ]);
    const asConsole = ctx.as({ kind: "console", roles: ["approver"], project: null });
    const record = await asConsole
      .records(requests)
      .create({ personId: "p1", state: "requested", days: 1 });
    expect(record.createdBy).toBeNull();
    expect(asConsole.language).toBe("en");
    expect(ctx.all("requests")).toHaveLength(1);
  });
});

describe("the test context's fetch, where a request names what to withhold (ADR-0264)", () => {
  const answered = (body: string, headers: Record<string, string> = {}) => {
    const bytes = new TextEncoder().encode(body);
    const text = () => new TextDecoder().decode(bytes);
    return { status: 200, headers, bytes, text, json: () => JSON.parse(text()) as unknown };
  };

  it("takes the values out of the test's answer before the plugin's code reads it, as the console does", async () => {
    const ctx = createTestContext({
      fetch: async () =>
        answered(
          JSON.stringify({
            credentials: { verification_token: 'v3r1fy"t0k3n' },
            again: 'said v3r1fy"t0k3n twice',
            ok: true,
          }),
          { "x-token": 'v3r1fy"t0k3n' },
        ),
    });
    const answer = await ctx.fetch("https://api.example.com/apps", {
      method: "POST",
      withhold: ["$.credentials.verification_token", "$.credentials.none"],
    });
    expect(answer.json()).toEqual({
      credentials: { verification_token: "[withheld]" },
      again: "said [withheld] twice",
      ok: true,
    });
    expect(answer.text()).not.toContain("v3r1fy");
    expect(new TextDecoder().decode(answer.bytes)).toBe(answer.text());
    expect(answer.headers["x-token"]).toBe("[withheld]");
    expect(answer.status).toBe(200);
    expect(answer.withheld).toEqual({
      "$.credentials.verification_token": "withheld",
      "$.credentials.none": "absent",
    });
    // A request that names nothing to withhold reads the answer as the test gave it.
    const whole = await ctx.fetch("https://api.example.com/apps");
    expect(whole.json()).toMatchObject({ credentials: { verification_token: 'v3r1fy"t0k3n' } });
    expect(whole.withheld).toBeUndefined();
  });

  it("looks in no mark for a value, as the console looks in none: a short value is taken out where the answer held it, once", async () => {
    const ctx = createTestContext({
      fetch: async () =>
        answered(JSON.stringify({ id: "d", team: "held", note: "held and d" }), {
          "x-id": "held d",
        }),
    });
    const answer = await ctx.fetch("https://api.example.com/apps", {
      withhold: ["$.id", "$.team"],
    });
    // Each value is part of the mark's own words, and no mark is written over for it.
    expect(answer.json()).toEqual({
      "i[withheld]": "[withheld]",
      team: "[withheld]",
      note: "[withheld] an[withheld] [withheld]",
    });
    expect(answer.headers).toEqual({ "x-i[withheld]": "[withheld] [withheld]" });
  });

  it("replaces a string longer than a secret may be where it stood, and looks for it nowhere else, as the console does", async () => {
    const over = "c".repeat(4097);
    const ctx = createTestContext({
      fetch: async () => answered(JSON.stringify({ blob: over, again: over }), { "x-blob": over }),
    });
    const answer = await ctx.fetch("https://api.example.com/apps", { withhold: ["$.blob"] });
    expect(answer.json()).toEqual({ blob: "[withheld]", again: over });
    expect(answer.headers).toEqual({ "x-blob": over });
    expect(answer.withheld).toEqual({ "$.blob": "too_long" });
  });

  it("refuses what the console refuses before the test's fetch is asked, and withholds a body that is no JSON whole", async () => {
    let asked = 0;
    const ctx = createTestContext({
      fetch: async () => {
        asked += 1;
        return answered("verification_token=v3r1fy");
      },
    });
    const refused: readonly Parameters<typeof ctx.fetch>[1][] = [
      { seal: { token: "$.access_token" }, withhold: ["$.access_token"] },
      { withhold: ["verification_token"] },
      { withhold: ["$.a", "$.b", "$.c", "$.d", "$.e", "$.f"] },
    ];
    for (const init of refused) {
      await expect(ctx.fetch("https://api.example.com/apps", init)).rejects.toMatchObject({
        code: "plugin.invalid_args",
      });
    }
    expect(asked).toBe(0);
    const answer = await ctx.fetch("https://api.example.com/apps", {
      withhold: ["$.verification_token"],
    });
    expect(asked).toBe(1);
    expect(answer.bytes.byteLength).toBe(0);
    expect(answer.text()).toBe("");
    expect(answer.withheld).toEqual({ "$.verification_token": "not_json" });
  });
});
