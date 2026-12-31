import { createHash, randomBytes } from "node:crypto";
import {
  projectPath,
  REST_ROUTES,
  restErrorSchema,
  restRunSchema,
  restTaskSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import type { BlobStore, ShelvedFile } from "../ports/blob-store.js";
import { fixedCredentials } from "../ports/credentials.js";
import { ensureBucket, sendSigned, type TestBucket, testBucket } from "../testing/bucket.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "../testing/harness.js";
import { createS3BlobStore, type S3Options } from "./s3-blob-store.js";

// The store against a real bucket with the S3 API: the one `deploy/compose.dev.yaml` runs, or
// wherever TEST_S3_URL points, as `http://<access key>:<secret>@<host>:<port>/<bucket>`. The
// unit tests check the store against a bucket in memory; this checks it against one that
// computes the signatures itself, and a file handed in through the REST API, kept there and
// read back. Without a bucket these tests fail; they do not skip.

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

let at: TestBucket;
/** A folder of this run's own in the shared bucket, so that runs never see each other. */
let prefix: string;

const storeOn = (overrides: Partial<S3Options> = {}) =>
  createS3BlobStore({
    endpoint: at.endpoint,
    bucket: at.bucket,
    region: "us-east-1",
    credentials: fixedCredentials(at.credentials),
    keyPrefix: prefix,
    pathStyle: true,
    clock: { now: () => new Date() },
    logger: pino({ level: "silent" }),
    userAgent: "console-test/0",
    ...overrides,
  });

const bytes = randomBytes(300_000);
const hash = sha256(bytes);

beforeAll(async () => {
  at = testBucket(process.env.TEST_S3_URL);
  prefix = `test-${randomBytes(4).toString("hex")}/`;
  await ensureBucket(at);
});

describe("the blob store on a bucket with the S3 API", () => {
  it("keeps bytes under their hash, reads them back whole, and has nothing under a hash it never saw", async () => {
    const store = storeOn();
    await expect(store.probe()).resolves.toBeUndefined();
    expect(await store.put(bytes, new Date())).toEqual({ sha256: hash, size: bytes.byteLength });
    expect(await store.put(bytes, new Date())).toEqual({ sha256: hash, size: bytes.byteLength });
    const read = await store.get(hash);
    expect(read).toBeDefined();
    expect(Buffer.from(read ?? []).equals(bytes)).toBe(true);
    expect(await store.get(sha256("never kept"))).toBeUndefined();
  });

  it("says which files it keeps as a row names them, each in its own place, whatever its prefix", async () => {
    const file = new TextEncoder().encode("held\n");
    for (const keyPrefix of [`${prefix}w/held/`, `${prefix}transcript/2026-09/`]) {
      const store = storeOn({ keyPrefix, listedAtOnce: 1 });
      const named = async () => {
        const pages: ShelvedFile[][] = [];
        for await (const page of store.files()) {
          pages.push([...page]);
        }
        return pages.flat();
      };
      expect(await named()).toEqual([]);
      await store.put(file, new Date());
      expect(await named()).toEqual([{ sha256: sha256(file), month: undefined }]);
      await store.put(file, new Date(), { transcript: "2026-10" });
      expect(await named()).toEqual([
        { sha256: sha256(file), month: undefined },
        { sha256: sha256(file), month: "2026-10" },
      ]);
    }
  });

  it("keeps a month of the transcript under a prefix of its own, and takes bytes off it (ADR-0086)", async () => {
    const store = storeOn();
    const text = randomBytes(40_000);
    const shelf = { transcript: "2026-11" };
    const kept = await store.put(text, new Date(), shelf);
    expect(kept).toEqual({ sha256: sha256(text), size: text.byteLength });
    const read = await store.get(kept.sha256, shelf);
    expect(Buffer.from(read ?? []).equals(text)).toBe(true);
    // Apart from the board's files, and from another month's.
    expect(await store.get(kept.sha256)).toBeUndefined();
    expect(await store.get(kept.sha256, { transcript: "2026-12" })).toBeUndefined();
    await store.remove(kept.sha256, shelf);
    expect(await store.get(kept.sha256, shelf)).toBeUndefined();
    // What is gone already is gone.
    await expect(store.remove(kept.sha256, shelf)).resolves.toBeUndefined();
  });

  it("lets a file of the board's go once nobody kept it again since (ADR-0352)", async () => {
    const store = storeOn();
    const file = randomBytes(2000);
    const { sha256: name } = await store.put(file, new Date());
    const minute = 60_000;
    expect(await store.letGo(name, new Date(Date.now() - 10 * minute))).toBe(false);
    expect(await store.get(name)).toBeDefined();
    expect(await store.letGo(name, new Date(Date.now() + 10 * minute))).toBe(true);
    expect(await store.get(name)).toBeUndefined();
    expect(await store.letGo(name, new Date())).toBe(true);
  });

  it("reads what was kept before the bucket from there, and refuses bytes that are not their hash's", async () => {
    const elsewhere = new TextEncoder().encode("kept in the rows before the bucket");
    const before: BlobStore = {
      put: () => Promise.reject(new Error("not written here")),
      get: async (asked) => (asked === sha256(elsewhere) ? elsewhere : undefined),
      remove: async () => undefined,
      letGo: async () => true,
    };
    const store = storeOn({ before });
    expect(await store.get(sha256(elsewhere))).toEqual(elsewhere);
    expect(await store.get(sha256("nowhere"))).toBeUndefined();

    const tampered = new TextEncoder().encode("not the bytes of the hash");
    const key = `${prefix}${sha256("a hash with other bytes under it")}`;
    const written = await sendSigned(at, "PUT", key, tampered);
    await written.body?.cancel();
    expect(written.status).toBe(200);
    await expect(store.get(sha256("a hash with other bytes under it"))).rejects.toMatchObject({
      code: "blob_store.corrupt",
    });
  });

  it("empties a prefix of its own of all it wrote there, past one page of the bucket's, and of nothing beside it", async () => {
    const mine = `${prefix}w/one/`;
    const store = storeOn({ keyPrefix: mine, listedAtOnce: 5 });
    const shelf = { transcript: "2026-11" };
    await Promise.all(
      Array.from({ length: 18 }, (_, at) =>
        store.put(new TextEncoder().encode(`file ${at}`), new Date(), at < 7 ? shelf : undefined),
      ),
    );
    const beside = storeOn({ keyPrefix: `${prefix}w/two/` });
    const other = await beside.put(bytes, new Date());
    const strange = await sendSigned(at, "PUT", `${mine}not the console's & odd.txt`, bytes);
    await strange.body?.cancel();
    expect(strange.status).toBe(200);

    expect(await store.empty()).toEqual({ removed: 18, refused: 0, why: undefined });
    expect(await store.empty()).toEqual({ removed: 0, refused: 0, why: undefined });
    expect(await store.get(sha256("file 17"))).toBeUndefined();
    expect(await store.get(sha256("file 1"), shelf)).toBeUndefined();
    expect(await beside.get(other.sha256)).toBeDefined();
  });

  it("says what a refusal means: the keys, the bucket, or the way to it", async () => {
    const wrongKeys = storeOn({
      credentials: fixedCredentials({
        accessKeyId: at.credentials.accessKeyId,
        secretAccessKey: "not-the-secret",
      }),
    });
    await expect(wrongKeys.put(bytes, new Date())).rejects.toMatchObject({
      code: "blob_store.forbidden",
    });
    const noSuchBucket = storeOn({ bucket: `${at.bucket}-${randomBytes(3).toString("hex")}` });
    await expect(noSuchBucket.probe()).rejects.toMatchObject({
      code: "blob_store.bucket_not_found",
    });
    await expect(noSuchBucket.put(bytes, new Date())).rejects.toMatchObject({
      code: "blob_store.bucket_not_found",
    });
    const nobodyListens = storeOn({ endpoint: "http://127.0.0.1:9", timeoutMs: 2000 });
    await expect(nobodyListens.get(hash)).rejects.toMatchObject({
      code: "blob_store.unavailable",
    });
  });
});

describe("a file handed in through the REST API", () => {
  let testDatabase: TestDatabase;
  let h: Harness;
  let alice: string;
  let token: string;
  const IN = projectPath("web");
  const JSON_HEADERS = { "content-type": "application/json" };

  const tokenFor = async (on: Harness, cookie: string): Promise<string> => {
    const made = await on.request(REST_ROUTES.tokens, {
      method: "POST",
      headers: { cookie, origin: SIGN_IN_URL, ...JSON_HEADERS },
      body: JSON.stringify({ name: "An agent" }),
    });
    expect(made.status).toBe(201);
    return restTokenCreatedSchema.parse(await made.json()).secret;
  };

  const upload = (on: Harness, bearer: string, runId: string, content: Uint8Array) => {
    const form = new FormData();
    form.set("file", new File([content], "report.md", { type: "text/markdown" }), "report.md");
    return on.request(`${IN}/runs/${runId}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
      body: form,
    });
  };

  beforeAll(async () => {
    testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
    h = createHarness(testDatabase, { providers: [createFixtureProvider()], blobs: storeOn() });
    alice = await h.signIn("alice");
    token = await tokenFor(h, alice);
    await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  });

  afterAll(async () => {
    await h?.close();
    await testDatabase?.drop();
  });

  it("is kept in the bucket and read back from it, and is refused with 503 while the bucket refuses", async () => {
    const written = await h.request(`${IN}/tasks`, {
      method: "POST",
      headers: { cookie: alice, origin: SIGN_IN_URL, ...JSON_HEADERS },
      body: JSON.stringify({ title: "Write the report" }),
    });
    const task = restTaskSchema.parse(await written.json());
    const taken = await h.request(`${IN}/runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, ...JSON_HEADERS },
      body: JSON.stringify({ taskId: task.id }),
    });
    const run = restRunSchema.parse(await taken.json());
    const content = new TextEncoder().encode("# The report\n\nKept in the bucket.\n");

    const handed = await upload(h, token, run.id, content);
    expect(handed.status).toBe(201);
    const [artifact] = restRunSchema.parse(await handed.json()).artifacts;
    expect(artifact?.file).toMatchObject({ sha256: sha256(content), size: content.byteLength });
    const inBucket = await storeOn().get(sha256(content));
    expect(inBucket).toEqual(content);

    const read = await h.request(`${IN}/files/${artifact?.id ?? ""}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.status).toBe(200);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(content);

    // The same console with keys the bucket refuses: handing in and reading back both fail as
    // the bucket's unavailability, and nothing is written on the run.
    const refused = createHarness(testDatabase, {
      providers: [createFixtureProvider()],
      blobs: storeOn({
        credentials: fixedCredentials({
          accessKeyId: at.credentials.accessKeyId,
          secretAccessKey: "wrong",
        }),
      }),
    });
    const again = await refused.signIn("alice");
    const bearer = await tokenFor(refused, again);
    const failed = await upload(refused, bearer, run.id, new TextEncoder().encode("another"));
    expect(failed.status).toBe(503);
    expect(failed.headers.get("retry-after")).toBe("30");
    expect(restErrorSchema.parse(await failed.json()).error.code).toBe("file.store_unavailable");
    const unread = await refused.request(`${IN}/files/${artifact?.id ?? ""}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });
    expect(unread.status).toBe(503);
    const after = await h.request(`${IN}/runs/${run.id}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(restRunSchema.parse(await after.json()).artifacts).toHaveLength(1);
    await refused.close();
  });
});
