import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type CollectionDescription,
  MAX_PLUGIN_RECORD_BYTES,
  type PluginRecord,
} from "@skillcdn/console/plugin";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { drizzleOf } from "../db/client.js";
import { findPerson, type PersonRecord } from "../db/queries/people.js";
import { storedBytesOf } from "../db/queries/usage.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { pluginRecords, pluginRecordVersions } from "../db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { keptBytesOf } from "../picture-bytes.js";
import { createFileRoom } from "../room-for-bytes.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness } from "../testing/harness.js";
import { PLANTED, readAsText, webpFromACamera } from "../testing/picture-bytes.js";
import { type RecordScope, RecordStore, type Writer } from "./records.js";

// The record store against a real database: the rules of a collection, the quotas, the reads by
// role and project, versions, links, files, export and purge.

let testDatabase: TestDatabase;
let h: Harness;
let store: RecordStore;
let workspaceId: string;
let alice: PersonRecord;
let bob: PersonRecord;
let privateProjectKey: string;

const requests: CollectionDescription = {
  name: "requests",
  indexes: ["personId", "state", "days"],
  search: ["reason"],
  owner: "personId",
  project: "optional",
  read: ["approver"],
  readOwn: ["employee"],
  history: true,
  retention: null,
};
const notes: CollectionDescription = {
  name: "notes",
  indexes: [],
  search: [],
  owner: null,
  project: "none",
  read: [],
  readOwn: [],
  history: false,
  retention: null,
};
/** A log-like collection: light, and forgotten after a while, by a day its records name. */
const deliveries: CollectionDescription = {
  name: "deliveries",
  indexes: ["sentOn"],
  search: [],
  owner: null,
  project: "none",
  read: [],
  readOwn: [],
  history: false,
  retention: { days: 30, by: "sentOn" },
};
const CONSOLE: Writer = { personId: undefined, agent: undefined };
let scope: RecordScope;

async function personOf(login: string): Promise<PersonRecord> {
  const cookie = await h.signIn(login);
  const me = (await (await h.request("/api/v1/me", { headers: { cookie } })).json()) as {
    person: { id: string };
  };
  const person = await findPerson(testDatabase.database, workspaceId, me.person.id);
  if (person === undefined) {
    throw new Error(`${login} is not a person`);
  }
  return person;
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, { providers: [createFixtureProvider("gh")], admins: ["alice"] });
  const workspace = await ensureWorkspace(testDatabase.database, { name: "Acme", now: new Date() });
  workspaceId = workspace.id;
  alice = await personOf("alice");
  bob = await personOf("bob");
  const cookie = await h.signIn("alice");
  const project = await h.project(cookie, {
    key: "secret-ops",
    name: "Secret",
    visibility: "private",
  });
  privateProjectKey = project.key;
  store = new RecordStore({
    database: testDatabase.database,
    blobs: createPgBlobStore(testDatabase.database),
    clock: { now: () => new Date() },
    fileBytesAtMost: 1_000,
  });
  scope = { workspaceId, plugin: "leave", collection: requests };
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

describe("the record store", () => {
  it("refuses a record the database would not keep, as the plugin's own mistake", async () => {
    const kept = await store.create(scope, { state: "requested", reason: "a trip" }, {}, CONSOLE);
    for (const data of [{ reason: "a\u0000" }, { reason: "\uD83D" }, { days: [{ "\u0000": 1 }] }]) {
      const refused = {
        code: "plugin.invalid_args",
        message: "requests: holds U+0000 or half of a character, which are not kept",
      };
      await expect(store.create(scope, data, {}, CONSOLE)).rejects.toMatchObject(refused);
      await expect(store.update(scope, kept.id, data, {}, CONSOLE)).rejects.toMatchObject(refused);
    }
    expect(await store.get(scope, kept.id)).toEqual(kept);
  });

  it("creates, reads, updates with versions, and refuses a stale baseVersion", async () => {
    const created = await store.create(
      scope,
      { personId: alice.id, state: "requested", days: 2, reason: "a trip" },
      {},
      CONSOLE,
    );
    expect(created).toMatchObject({
      collection: "requests",
      owner: alice.id,
      project: null,
      version: 1,
      createdBy: null,
    });
    expect(await store.get(scope, created.id)).toEqual(created);
    expect(await store.get(scope, "00000000-0000-7000-8000-000000000000")).toBeUndefined();
    expect(await store.get(scope, "not-an-id")).toBeUndefined();
    const updated = await store.update(
      scope,
      created.id,
      { ...created.data, state: "approved" },
      { baseVersion: 1 },
      { personId: bob.id, agent: "Claude Code" },
    );
    expect(updated).toMatchObject({
      version: 2,
      updatedBy: bob.id,
      data: { state: "approved", days: 2 },
    });
    await expect(
      store.update(scope, created.id, created.data, { baseVersion: 1 }, CONSOLE),
    ).rejects.toMatchObject({ code: "plugin.conflict" });
    expect(await store.versions(scope, created.id)).toEqual([
      { version: 1, data: created.data, at: created.updatedAt, by: null },
    ]);
    expect((await store.version(scope, created.id, 1))?.data.state).toBe("requested");
    expect((await store.version(scope, created.id, 2))?.data.state).toBe("approved");
    expect(await store.version(scope, created.id, 3)).toBeUndefined();
  });

  it("holds a record to its size, and a collection to its project rule", async () => {
    await expect(
      store.create(
        scope,
        {
          personId: alice.id,
          state: "requested",
          days: 1,
          reason: "x".repeat(MAX_PLUGIN_RECORD_BYTES),
        },
        {},
        CONSOLE,
      ),
    ).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    await expect(
      store.create(
        { ...scope, collection: notes },
        { text: "hi" },
        { project: privateProjectKey },
        CONSOLE,
      ),
    ).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    await expect(
      store.create(
        scope,
        { personId: alice.id, state: "requested", days: 1 },
        { project: "nowhere" },
        CONSOLE,
      ),
    ).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
  });

  it("lists by indexed fields, in order, a page at a time, and refuses other fields", async () => {
    const own = { ...scope, plugin: "paging" };
    for (const [state, days, reason] of [
      ["requested", 1, "dentist"],
      ["approved", 3, "holiday in the mountains"],
      ["requested", 2, "moving house"],
      ["rejected", 5, "holiday again"],
      ["approved", 4, "family"],
    ] as const) {
      await store.create(own, { personId: alice.id, state, days, reason }, {}, CONSOLE);
    }
    const approved = await store.list(own, {
      where: { state: "approved" },
      order: { field: "days", descending: true },
    });
    expect(approved.items.map((item) => item.data.days)).toEqual([4, 3]);
    expect((await store.list(own, { where: { days: { gte: 3 } } })).items).toHaveLength(3);
    expect(
      (await store.list(own, { where: { days: { gt: 3, lt: 5 } } })).items.map(
        (item) => item.data.days,
      ),
    ).toEqual([4]);
    expect(
      (await store.list(own, { where: { state: { in: ["rejected", "approved"] } } })).items,
    ).toHaveLength(3);
    expect((await store.list(own, { where: { days: { exists: true } } })).items).toHaveLength(5);
    expect((await store.list(own, { where: { owner: alice.id } })).items).toHaveLength(5);
    await expect(store.list(own, { where: { reason: "dentist" } })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
    await expect(store.list(own, { order: { field: "reason" } })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });

    const first = await store.list(own, { order: { field: "days" }, limit: 2 });
    expect(first.items.map((item) => item.data.days)).toEqual([1, 2]);
    expect(first.after).not.toBeNull();
    const second = await store.list(own, {
      order: { field: "days" },
      limit: 2,
      after: first.after ?? undefined,
    });
    expect(second.items.map((item) => item.data.days)).toEqual([3, 4]);
    const third = await store.list(own, {
      order: { field: "days" },
      limit: 2,
      after: second.after ?? undefined,
    });
    expect(third.items.map((item) => item.data.days)).toEqual([5]);
    expect(third.after).toBeNull();
    const byId = await store.list(own, { limit: 3 });
    const rest = await store.list(own, { limit: 3, after: byId.after ?? undefined });
    expect(byId.items.length + rest.items.length).toBe(5);
    await expect(store.list(own, { after: "nonsense" })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });

    const found = await store.search(own, "holiday", {});
    expect(found.items.map((item) => item.data.days).sort()).toEqual([3, 5]);
    expect(
      (await store.search(own, "holiday", { where: { state: "approved" } })).items,
    ).toHaveLength(1);

    const grouped = await store.aggregate(own, {
      groupBy: ["state"],
      count: true,
      sum: ["days"],
      min: ["days"],
      max: ["days"],
    });
    expect(
      grouped.sort((a, b) => String(a.group.state).localeCompare(String(b.group.state))),
    ).toEqual([
      {
        group: { state: "approved" },
        count: 2,
        sum: { days: 7 },
        min: { days: 3 },
        max: { days: 4 },
      },
      {
        group: { state: "rejected" },
        count: 1,
        sum: { days: 5 },
        min: { days: 5 },
        max: { days: 5 },
      },
      {
        group: { state: "requested" },
        count: 2,
        sum: { days: 3 },
        min: { days: 1 },
        max: { days: 2 },
      },
    ]);
    await expect(store.aggregate(own, { groupBy: ["a", "b", "c"] })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
  });

  it("keeps an archived record out of the lists and brings it back", async () => {
    const own = { ...scope, plugin: "archiving" };
    const record = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    await store.archive(own, record.id);
    expect((await store.list(own, {})).items).toEqual([]);
    expect((await store.list(own, { archived: true })).items).toHaveLength(1);
    await store.restore(own, record.id);
    expect((await store.list(own, {})).items).toHaveLength(1);
    await expect(store.archive(own, "00000000-0000-7000-8000-000000000000")).rejects.toMatchObject({
      code: "plugin.not_found",
    });
  });

  it("removes a record for good, with its versions, its files and the links from it and to it", async () => {
    const own = { ...scope, plugin: "removing" };
    const other = { ...scope, plugin: "beside", collection: notes };
    const asked = { personId: alice.id, state: "requested", days: 1 };
    const record = await store.create(own, { ...asked, reason: "Mira is away" }, {}, CONSOLE);
    await store.update(own, record.id, { ...asked, reason: "removed" }, {}, CONSOLE);
    const stays = await store.create(own, asked, {}, CONSOLE);
    await store.update(own, stays.id, { ...asked, days: 2 }, {}, CONSOLE);
    const handle = await store.upload(
      workspaceId,
      "removing",
      alice.id,
      new TextEncoder().encode("a note"),
      "note.txt",
      "text/plain",
    );
    const file = await store.attachFile(own, record.id, handle, {}, CONSOLE);
    const task = { kind: "task" as const, id: "00000000-0000-7000-8000-00000000a002" };
    const toIt = { kind: "record" as const, collection: "requests", id: record.id };
    await store.link(own, record.id, task);
    await store.link(own, stays.id, task);
    await store.link(own, stays.id, toIt);
    const beside = await store.create(other, { text: "x" }, {}, CONSOLE);
    await store.link(other, beside.id, { ...toIt, plugin: "removing" });

    await store.remove(own, record.id);

    expect(await store.get(own, record.id)).toBeUndefined();
    expect((await store.list(own, { archived: true })).items.map((item) => item.id)).toEqual([
      stays.id,
    ]);
    expect(await store.fileOf(workspaceId, "removing", file.id)).toBeUndefined();
    expect(await store.fileBytes(workspaceId, "removing")).toBe(0);
    expect(await store.links(own, stays.id)).toEqual([task]);
    expect(await store.links(other, beside.id)).toEqual([]);
    const lines: string[] = [];
    for await (const line of store.exportLines(workspaceId, "removing")) {
      lines.push(line);
    }
    expect(lines.map((line) => (JSON.parse(line) as { type: string }).type)).toEqual([
      "record",
      "version",
      "link",
    ]);
    expect(lines.join("")).not.toContain("Mira");
    // The bytes stay in the store, named by no row, as those of a file taken off a record do.
    expect(new TextDecoder().decode(await store.bytesOf(file.sha256))).toBe("a note");
    // What is not there is answered as an update of it is.
    const gone = { code: "plugin.not_found", message: `requests: no record ${record.id}` };
    await expect(store.update(own, record.id, asked, {}, CONSOLE)).rejects.toMatchObject(gone);
    await expect(store.remove(own, record.id)).rejects.toMatchObject(gone);
  });

  it("refuses a condition whose value is not there, which would find every record", async () => {
    const own = { ...scope, plugin: "undefined-where" };
    await store.create(own, { personId: alice.id, state: "requested", days: 1 }, {}, CONSOLE);
    for (const personId of [undefined, { in: [undefined] }]) {
      await expect(store.list(own, { where: { personId } as never })).rejects.toMatchObject({
        code: "plugin.invalid_args",
      });
    }
  });

  it("removes an archived record, and none of another plugin or collection by its id", async () => {
    const own = { ...scope, plugin: "removing-archived" };
    const asked = { personId: alice.id, state: "requested", days: 1 };
    const record = await store.create(own, asked, {}, CONSOLE);
    await store.archive(own, record.id);
    for (const elsewhere of [
      { ...own, plugin: "another" },
      { ...own, collection: { ...requests, name: "drafts" } },
    ]) {
      await expect(store.remove(elsewhere, record.id)).rejects.toMatchObject({
        code: "plugin.not_found",
      });
    }
    await expect(store.remove(own, "no id at all")).rejects.toMatchObject({
      code: "plugin.not_found",
    });
    expect(await store.get(own, record.id)).toBeDefined();
    await store.remove(own, record.id);
    expect(await store.get(own, record.id)).toBeUndefined();
  });

  it("removes a record while another it links, and that links it, is being removed", async () => {
    const own = { ...scope, plugin: "both-at-once" };
    const asked = { personId: alice.id, state: "requested", days: 1 };
    const one = await store.create(own, asked, {}, CONSOLE);
    const two = await store.create(own, asked, {}, CONSOLE);
    await store.link(own, one.id, { kind: "record", collection: "requests", id: two.id });
    await store.link(own, two.id, { kind: "record", collection: "requests", id: one.id });
    let removed: Promise<unknown> = Promise.resolve();
    await drizzleOf(testDatabase.database).transaction(async (tx) => {
      await tx.delete(pluginRecords).where(eq(pluginRecords.id, two.id));
      removed = store.remove(own, one.id).then(() => "removed");
      // Were it to wait for the other's link, the other would wait for its own in turn.
      expect(await Promise.race([removed, sleep(5_000, "waits")])).toBe("removed");
    });
    await removed;
    expect(await store.count(workspaceId, "both-at-once")).toBe(0);
  });

  it("finds no record to link or to put a file on that is removed at that moment", async () => {
    const own = { ...scope, plugin: "racing" };
    const asked = { personId: alice.id, state: "requested", days: 1 };
    const upload = () =>
      store.upload(
        workspaceId,
        "racing",
        alice.id,
        new TextEncoder().encode("late"),
        "late.txt",
        "text/plain",
      );
    for (const late of [
      async (id: string) => {
        await store.link(own, id, { kind: "task", id: "00000000-0000-7000-8000-00000000a003" });
      },
      async (id: string) => {
        await store.attachFile(own, id, await upload(), {}, CONSOLE);
      },
    ]) {
      const record = await store.create(own, asked, {}, CONSOLE);
      let met: Promise<unknown> = Promise.resolve();
      await drizzleOf(testDatabase.database).transaction(async (tx) => {
        await tx.delete(pluginRecords).where(eq(pluginRecords.id, record.id));
        met = late(record.id).then(
          () => "took it",
          (error: unknown) => error,
        );
        // Until the other waits for the row this one took away.
        await expect
          .poll(async () => {
            const waiting = await tx.execute<{ count: number }>(
              sql`select count(*)::int as count from pg_locks where not granted and pid <> pg_backend_pid()`,
            );
            return waiting.rows[0]?.count;
          })
          .toBeGreaterThan(0);
      });
      expect(await met).toMatchObject({ code: "plugin.not_found" });
    }
  });

  it("reads for a person by their roles and within the projects they see", async () => {
    const own = { ...scope, plugin: "visibility" };
    const mine = await store.create(
      own,
      { personId: bob.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    const theirs = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    const hidden = await store.create(
      own,
      { personId: bob.id, state: "requested", days: 1 },
      { project: privateProjectKey },
      CONSOLE,
    );
    expect(hidden.project).not.toBeNull();
    const everything = await store.list(own, {});
    expect(everything.items).toHaveLength(3);
    const asBobOwn = await store.list(own, {}, { ownOnly: bob.id, person: bob });
    expect(asBobOwn.items.map((item) => item.id)).toEqual([mine.id]);
    expect(await store.get(own, theirs.id, { ownOnly: bob.id, person: bob })).toBeUndefined();
    const asAlice = await store.list(own, {}, { person: alice });
    expect(asAlice.items).toHaveLength(3);
    const asBobAll = await store.list(own, {}, { person: bob });
    expect(asBobAll.items.map((item) => item.id).sort()).toEqual([mine.id, theirs.id].sort());
  });

  it("links a record to the board's items and to other records", async () => {
    const own = { ...scope, plugin: "linking" };
    const record = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    const decisionId = "00000000-0000-7000-8000-00000000d001";
    await store.link(own, record.id, { kind: "decision", id: decisionId });
    await store.link(own, record.id, { kind: "decision", id: decisionId });
    await store.link(own, record.id, {
      kind: "record",
      plugin: "crm",
      collection: "deals",
      id: "00000000-0000-7000-8000-00000000c001",
    });
    expect(await store.links(own, record.id)).toEqual([
      { kind: "decision", id: decisionId },
      {
        kind: "record",
        plugin: "crm",
        collection: "deals",
        id: "00000000-0000-7000-8000-00000000c001",
      },
    ]);
    await store.unlink(own, record.id, { kind: "decision", id: decisionId });
    expect(await store.links(own, record.id)).toHaveLength(1);
    await expect(
      store.link(own, record.id, { kind: "elsewhere", id: "x" } as never),
    ).rejects.toMatchObject({ code: "plugin.invalid_args" });
  });

  it("keeps uploaded files on records within the plugin's bound, and serves their bytes", async () => {
    const own = { ...scope, plugin: "filing" };
    const record = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    const handle = await store.upload(
      workspaceId,
      "filing",
      alice.id,
      new TextEncoder().encode("hello"),
      "note.txt",
      "text/plain",
    );
    expect(handle).toMatchObject({ name: "note.txt", type: "text/plain", bytes: 5 });
    await expect(
      store.attachFile(own, record.id, handle, {}, { personId: bob.id, agent: undefined }),
    ).rejects.toMatchObject({ code: "plugin.not_found" });
    const file = await store.attachFile(
      own,
      record.id,
      handle,
      { name: "renamed.txt" },
      { personId: alice.id, agent: undefined },
    );
    expect(file).toMatchObject({ name: "renamed.txt", type: "text/plain", bytes: 5 });
    expect(await store.listFiles(own, record.id)).toHaveLength(1);
    const found = await store.fileOf(workspaceId, "filing", file.id);
    expect(found).toMatchObject({
      name: "renamed.txt",
      recordId: record.id,
      collection: "requests",
    });
    expect(new TextDecoder().decode(await store.bytesOf(file.sha256))).toBe("hello");
    await expect(
      store.attachFile(own, record.id, handle, {}, { personId: alice.id, agent: undefined }),
    ).rejects.toMatchObject({ code: "plugin.not_found" });
    await expect(
      store.upload(
        workspaceId,
        "filing",
        alice.id,
        new Uint8Array(2_000),
        "big.bin",
        "application/octet-stream",
      ),
    ).rejects.toMatchObject({
      code: "plugin.too_many",
    });
    await store.removeFile(own, record.id, file.id);
    expect(await store.listFiles(own, record.id)).toEqual([]);
  });

  it("keeps as many of the files uploaded at once as the plugin has room for, and the workspace (ADR-0365)", async () => {
    const { database } = testDatabase;
    const upload = (to: RecordStore, plugin: string) =>
      to
        .upload(
          workspaceId,
          plugin,
          alice.id,
          new Uint8Array(400).fill(120),
          "a.bin",
          "application/octet-stream",
        )
        .then(
          () => "kept",
          (error: { readonly code?: string }) => error.code,
        );
    const ten = (each: (n: number) => Promise<unknown>) =>
      Promise.all(Array.from({ length: 10 }, (_, n) => each(n)));
    const two = (refusal: string) => ["kept", "kept", ...Array.from({ length: 8 }, () => refusal)];
    // A plugin's own thousand bytes have room for two.
    expect((await ten(() => upload(store, "at-once"))).toSorted()).toEqual(two("plugin.too_many"));
    expect(await store.fileBytes(workspaceId, "at-once")).toBe(800);
    // And a thousand more of the workspace's, whichever plugins they are for.
    const held = await storedBytesOf(database, workspaceId);
    const bounded = new RecordStore({
      database,
      blobs: createPgBlobStore(database),
      clock: { now: () => new Date() },
      fileBytesAtMost: undefined,
      room: createFileRoom({
        database,
        quotas: { storedBytes: held + 1000, fileBytesPerProject: Number.POSITIVE_INFINITY },
      }),
    });
    expect((await ten((n) => upload(bounded, `plugin-${n}`))).toSorted()).toEqual(
      two("workspace.too_many_bytes"),
    );
    expect(await storedBytesOf(database, workspaceId)).toBe(held + 800);
  });

  it("keeps an uploaded picture without what its camera wrote beside the image, and none that cannot be read to its end (ADR-0263)", async () => {
    const sent = webpFromACamera(6);
    const handle = await store.upload(
      workspaceId,
      "album",
      alice.id,
      sent,
      "door.webp",
      "image/webp",
    );
    const kept = keptBytesOf(sent);
    expect(kept.length).toBeLessThan(sent.length);
    // What the plugin is told of the file is of the bytes kept.
    expect(handle).toMatchObject({ name: "door.webp", type: "image/webp", bytes: kept.length });
    const own = { ...scope, plugin: "album" };
    const record = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    const file = await store.attachFile(
      own,
      record.id,
      handle,
      {},
      { personId: alice.id, agent: undefined },
    );
    const bytes = new Uint8Array((await store.bytesOf(file.sha256)) ?? []);
    expect(bytes).toEqual(kept);
    for (const word of PLANTED) {
      expect(readAsText(bytes)).not.toContain(word);
    }
    await expect(
      store.upload(workspaceId, "album", alice.id, sent.subarray(0, 40), "cut.webp", "image/webp"),
    ).rejects.toMatchObject({ code: "file.unreadable_picture" });
    expect(await store.fileBytes(workspaceId, "album")).toBe(kept.length);
  });

  it("forgets what is past a collection's retention, by a day its records name or by their own moment", async () => {
    const own = { ...scope, plugin: "forgetting", collection: deliveries };
    const now = new Date("2026-11-08T12:00:00.000Z");
    const old = await store.create(own, { sentOn: "2026-09-01" }, {}, CONSOLE);
    // Thirty days before noon is noon of 2026-10-09: an instant later that day stays.
    const edge = await store.create(own, { sentOn: "2026-10-09T13:00:00Z" }, {}, CONSOLE);
    const fresh = await store.create(own, { sentOn: "2026-11-01" }, {}, CONSOLE);
    await store.link(own, fresh.id, { kind: "record", collection: "deliveries", id: old.id });
    await store.link(own, fresh.id, { kind: "record", collection: "deliveries", id: edge.id });
    // What does not read as a day is kept, never guessed at.
    const odd = await store.create(own, { sentOn: "yesterday" }, {}, CONSOLE);
    expect(await store.sweepExpired(own, now)).toBe(1);
    expect(await store.get(own, old.id)).toBeUndefined();
    expect(await store.links(own, fresh.id)).toEqual([
      { kind: "record", collection: "deliveries", id: edge.id },
    ]);
    expect(await store.get(own, edge.id)).toBeDefined();
    expect(await store.get(own, fresh.id)).toBeDefined();
    expect(await store.get(own, odd.id)).toBeDefined();
    // By the record's own moment, where the collection says so; a collection without retention forgets nothing.
    const lines = {
      ...own,
      collection: { ...notes, name: "lines", retention: { days: 7, by: "createdAt" } },
    };
    const line = await store.create(lines, { text: "x" }, {}, CONSOLE);
    const kept = await store.create(lines, { text: "y" }, {}, CONSOLE);
    await drizzleOf(testDatabase.database)
      .update(pluginRecords)
      .set({ createdAt: new Date("2026-10-01T00:00:00.000Z") })
      .where(eq(pluginRecords.id, line.id));
    expect(await store.sweepExpired(lines, now)).toBe(1);
    expect(await store.get(lines, line.id)).toBeUndefined();
    expect(await store.get(lines, kept.id)).toBeDefined();
    expect(await store.sweepExpired({ ...own, collection: notes }, now)).toBe(0);
  });

  it("forgets a step at a time, in the order the records were made, until the pass's time is up", async () => {
    // One statement for a whole collection with its history could outlast the statement
    // timeout, every hour, and never finish.
    const own = {
      ...scope,
      plugin: "stepping",
      collection: {
        ...notes,
        name: "steps",
        history: true,
        retention: { days: 7, by: "createdAt" },
      },
    };
    const now = new Date("2026-11-08T12:00:00.000Z");
    const old: PluginRecord[] = [];
    for (let n = 0; n < 5; n += 1) {
      old.push(await store.create(own, { n }, {}, CONSOLE));
    }
    const kept = await store.create(own, { n: 5 }, {}, CONSOLE);
    const [first] = old;
    if (first === undefined) {
      throw new Error("no record");
    }
    await store.update(own, first.id, { n: 0, again: true }, {}, CONSOLE);
    await drizzleOf(testDatabase.database)
      .update(pluginRecords)
      .set({ createdAt: new Date("2026-10-01T00:00:00.000Z") })
      .where(
        inArray(
          pluginRecords.id,
          old.map((record) => record.id),
        ),
      );
    // A pass whose time is up after its first step removes the two made first, history and all.
    expect(await store.sweepExpired(own, now, { batch: 2, more: () => false })).toBe(2);
    expect(
      await Promise.all(old.map(async (record) => (await store.get(own, record.id)) !== undefined)),
    ).toEqual([false, false, true, true, true]);
    expect(
      await drizzleOf(testDatabase.database)
        .select()
        .from(pluginRecordVersions)
        .where(eq(pluginRecordVersions.recordId, first.id)),
    ).toEqual([]);
    // The next pass goes on to the end of the collection, a step at a time.
    expect(await store.sweepExpired(own, now, { batch: 2 })).toBe(3);
    for (const record of old) {
      expect(await store.get(own, record.id)).toBeUndefined();
    }
    expect(await store.get(own, kept.id)).toBeDefined();
  });

  it("exports everything it keeps, and purges it", async () => {
    const own = { ...scope, plugin: "exporting" };
    const record = await store.create(
      own,
      { personId: alice.id, state: "requested", days: 1 },
      {},
      CONSOLE,
    );
    await store.update(own, record.id, { ...record.data, days: 2 }, {}, CONSOLE);
    await store.link(own, record.id, { kind: "task", id: "00000000-0000-7000-8000-00000000a001" });
    const lines: string[] = [];
    for await (const line of store.exportLines(workspaceId, "exporting")) {
      lines.push(line);
    }
    const types = lines.map((line) => (JSON.parse(line) as { type: string }).type);
    expect(types).toEqual(["record", "version", "link"]);
    expect(await store.count(workspaceId, "exporting")).toBe(1);
    expect(await store.purge(workspaceId, "exporting")).toEqual({
      records: 1,
      links: 0,
      uploads: 0,
    });
    expect(await store.count(workspaceId, "exporting")).toBe(0);
    expect(await store.get(own, record.id)).toBeUndefined();
    expect(await store.count(workspaceId, "leave")).toBeGreaterThan(0);
  });
});
