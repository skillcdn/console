import { createHash } from "node:crypto";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { type BlobStore, BlobStoreError } from "../ports/blob-store.js";
import { CredentialsError, fixedCredentials } from "../ports/credentials.js";
import {
  amzDate,
  createS3BlobStore,
  readListing,
  type S3Options,
  signS3Request,
} from "./s3-blob-store.js";

// The signing against the examples Amazon publishes for Signature Version 4 with the S3 API
// (the API reference, "Authenticating Requests: Using the Authorization Header"), and the
// store against a bucket that never leaves the process: what is sent, what is checked of what
// comes back, and what each refusal becomes.

/** The example credentials of the documentation, which belong to nobody. */
const EXAMPLE = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};
const EXAMPLE_TIME = new Date("2013-05-24T00:00:00Z");
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

describe("signS3Request", () => {
  const signatureOf = (authorization: string) =>
    /Signature=([0-9a-f]{64})$/.exec(authorization)?.[1];

  it("signs a GET of an object as the documentation's example does", () => {
    const authorization = signS3Request({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      headers: {
        host: "examplebucket.s3.amazonaws.com",
        range: "bytes=0-9",
        "x-amz-content-sha256": EMPTY,
        "x-amz-date": "20130524T000000Z",
      },
      payloadHash: EMPTY,
      now: EXAMPLE_TIME,
      credentials: EXAMPLE,
      region: "us-east-1",
    });
    expect(authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("signs a PUT of an object, with a character to encode in its key", () => {
    const body = "Welcome to Amazon S3.";
    const authorization = signS3Request({
      method: "PUT",
      url: new URL("https://examplebucket.s3.amazonaws.com/test$file.text"),
      headers: {
        host: "examplebucket.s3.amazonaws.com",
        date: "Fri, 24 May 2013 00:00:00 GMT",
        "x-amz-content-sha256": sha256(body),
        "x-amz-date": "20130524T000000Z",
        "x-amz-storage-class": "REDUCED_REDUNDANCY",
      },
      payloadHash: sha256(body),
      now: EXAMPLE_TIME,
      credentials: EXAMPLE,
      region: "us-east-1",
    });
    expect(signatureOf(authorization)).toBe(
      "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd",
    );
  });

  it("signs a query without a value, and a query of several parameters, in canonical order", () => {
    const headers = {
      host: "examplebucket.s3.amazonaws.com",
      "x-amz-content-sha256": EMPTY,
      "x-amz-date": "20130524T000000Z",
    };
    const common = {
      method: "GET",
      headers,
      payloadHash: EMPTY,
      now: EXAMPLE_TIME,
      credentials: EXAMPLE,
      region: "us-east-1",
    };
    expect(
      signatureOf(
        signS3Request({
          ...common,
          url: new URL("https://examplebucket.s3.amazonaws.com/?lifecycle"),
        }),
      ),
    ).toBe("fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
    expect(
      signatureOf(
        signS3Request({
          ...common,
          url: new URL("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J"),
        }),
      ),
    ).toBe("34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
  });

  it("writes the time as x-amz-date carries it", () => {
    expect(amzDate(EXAMPLE_TIME)).toBe("20130524T000000Z");
    expect(amzDate(new Date("2026-10-11T09:08:07.654Z"))).toBe("20261011T090807Z");
  });
});

/** A page of the keys under a prefix, as a store with the S3 API answers one: in order, folders folded where asked. */
function listing(
  objects: ReadonlyMap<string, Uint8Array>,
  asked: URLSearchParams,
  pageOf: number,
): Response {
  const prefix = asked.get("prefix") ?? "";
  const from = asked.get("continuation-token");
  const folded = asked.get("delimiter") === "/";
  const escaped = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const there = [...objects.keys()]
    .filter((key) => key.startsWith(prefix) && !(folded && key.slice(prefix.length).includes("/")))
    .sort()
    .filter((key) => from === null || key > from);
  const page = there.slice(0, Math.min(pageOf, Number(asked.get("max-keys") ?? 1000)));
  const more = there.length > page.length;
  return new Response(
    `<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${page
      .map((key) => `<Contents><Key>${escaped(key)}</Key><Size>1</Size></Contents>`)
      .join("")}${
      more ? `<NextContinuationToken>${escaped(page.at(-1) ?? "")}</NextContinuationToken>` : ""
    }</ListBucketResult>`,
    { status: 200 },
  );
}

/** A bucket in memory that checks every request as a store with the S3 API would. */
function createBucket(options: {
  readonly bucket: string;
  readonly credentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
  readonly region?: string;
  readonly pathStyle?: boolean;
  readonly endpointHost?: string;
  /** How many keys a page of a listing holds at the most, where fewer than are asked for. */
  readonly pageOf?: number;
}) {
  const objects = new Map<string, Uint8Array>();
  /** When each object was last handed in, by the bucket's own clock, which says it to the second. */
  const since = new Map<string, Date>();
  let clock = () => new Date("2026-10-11T10:00:00Z");
  const requests: { method: string; url: string; headers: Record<string, string> }[] = [];
  let answerWith: ((request: Request) => Response | undefined) | undefined;
  const region = options.region ?? "us-east-1";
  const fetchLike = async (input: string, init: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const headers = Object.fromEntries(request.headers.entries());
    requests.push({ method: request.method, url: request.url, headers });
    const forced = answerWith?.(request);
    if (forced !== undefined) {
      return forced;
    }
    // The bucket is in the path or in the host; either way the key is the rest of the path.
    const pathStyle = options.pathStyle ?? true;
    const expectedHost = pathStyle
      ? (options.endpointHost ?? "store.test")
      : `${options.bucket}.${options.endpointHost ?? "store.test"}`;
    const inPath =
      url.pathname.startsWith(`/${options.bucket}/`) || url.pathname === `/${options.bucket}`;
    if (url.host !== expectedHost || (pathStyle && !inPath)) {
      return new Response(`<Error><Code>NoSuchBucket</Code></Error>`, { status: 404 });
    }
    const path = pathStyle ? url.pathname.slice(options.bucket.length + 1) : url.pathname;
    const key = path.replace(/^\//, "");
    // The signature is checked by signing the same request with the keys the bucket knows.
    const authorization = headers.authorization ?? "";
    const signedHeaders = /SignedHeaders=([^,]+),/.exec(authorization)?.[1]?.split(";") ?? [];
    const signed: Record<string, string> = {};
    for (const name of signedHeaders) {
      signed[name] = name === "host" ? url.host : (headers[name] ?? "");
    }
    const payloadHash = headers["x-amz-content-sha256"] ?? "";
    const expected = signS3Request({
      method: request.method,
      url,
      headers: signed,
      payloadHash,
      now: new Date(
        (headers["x-amz-date"] ?? "").replace(
          /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
          "$1-$2-$3T$4:$5:$6Z",
        ),
      ),
      credentials: options.credentials,
      region,
    });
    const token = options.credentials.sessionToken;
    if (
      authorization !== expected ||
      !signedHeaders.includes("host") ||
      !signedHeaders.includes("x-amz-date") ||
      !signedHeaders.includes("x-amz-content-sha256") ||
      (token !== undefined && headers["x-amz-security-token"] !== token)
    ) {
      return new Response(`<Error><Code>SignatureDoesNotMatch</Code></Error>`, { status: 403 });
    }
    if (request.method === "HEAD" && key === "") {
      return new Response(null, { status: 200 });
    }
    if (request.method === "PUT") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (sha256(bytes) !== payloadHash) {
        return new Response(`<Error><Code>XAmzContentSHA256Mismatch</Code></Error>`, {
          status: 400,
        });
      }
      objects.set(key, bytes);
      since.set(key, clock());
      return new Response(null, { status: 200 });
    }
    if (request.method === "GET" && url.searchParams.get("list-type") === "2") {
      return listing(objects, url.searchParams, options.pageOf ?? 1000);
    }
    if (request.method === "DELETE") {
      // As a bucket does: gone, whether or not it was there.
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const found = objects.get(key);
    if (found === undefined) {
      return new Response(`<Error><Code>NoSuchKey</Code></Error>`, { status: 404 });
    }
    const kept = since.get(key);
    return new Response(request.method === "HEAD" ? null : new Uint8Array(found), {
      status: 200,
      headers: kept === undefined ? {} : { "last-modified": kept.toUTCString() },
    });
  };
  return {
    at(now: Date) {
      clock = () => now;
    },
    objects,
    requests,
    fetch: fetchLike,
    answer(handler: ((request: Request) => Response | undefined) | undefined) {
      answerWith = handler;
    },
  };
}

const CREDENTIALS = { accessKeyId: "console", secretAccessKey: "console-dev-only" };

function storeOn(
  bucket: ReturnType<typeof createBucket>,
  overrides: Partial<S3Options> = {},
): ReturnType<typeof createS3BlobStore> {
  return createS3BlobStore({
    endpoint: "https://store.test",
    bucket: "files",
    region: "us-east-1",
    credentials: fixedCredentials(CREDENTIALS),
    keyPrefix: "console/",
    pathStyle: true,
    clock: { now: () => new Date("2026-10-11T10:00:00Z") },
    logger: pino({ level: "silent" }),
    userAgent: "console-test/0",
    fetch: bucket.fetch,
    ...overrides,
  });
}

describe("the blob store in a bucket", () => {
  const bytes = new TextEncoder().encode("# The report\n");
  const hash = sha256(bytes);

  it("keeps the bytes under their hash with the hash on the request, and reads them back as they were", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const store = storeOn(bucket);
    expect(await store.put(bytes, new Date())).toEqual({ sha256: hash, size: bytes.byteLength });
    expect(bucket.objects.get(`console/${hash}`)).toEqual(bytes);
    const [sent] = bucket.requests;
    expect(sent).toMatchObject({
      method: "PUT",
      url: `https://store.test/files/console/${hash}`,
    });
    expect(sent?.headers).toMatchObject({
      "content-type": "application/octet-stream",
      "x-amz-content-sha256": hash,
      "x-amz-date": "20261011T100000Z",
      "user-agent": "console-test/0",
    });
    expect(sent?.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=console\/20261011\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(sent?.headers).not.toHaveProperty("x-amz-security-token");
    // The same bytes again are the same object; nothing is read first.
    expect(await store.put(bytes, new Date())).toEqual({ sha256: hash, size: bytes.byteLength });
    expect(bucket.requests.map((request) => request.method)).toEqual(["PUT", "PUT"]);

    expect(await store.get(hash)).toEqual(bytes);
    expect(bucket.requests[2]).toMatchObject({ method: "GET" });
    expect(bucket.requests[2]?.headers["x-amz-content-sha256"]).toBe(EMPTY);
    expect(await store.get(sha256("something else"))).toBeUndefined();
  });

  it("puts the bucket in the host when told to, and signs a session token with the rest", async () => {
    const credentials = { ...CREDENTIALS, sessionToken: "a-temporary-token" };
    const bucket = createBucket({ bucket: "files", credentials, pathStyle: false });
    const store = storeOn(bucket, {
      credentials: fixedCredentials(credentials),
      pathStyle: false,
      keyPrefix: "",
    });
    await store.put(bytes, new Date());
    expect(bucket.requests[0]).toMatchObject({ url: `https://files.store.test/${hash}` });
    expect(bucket.requests[0]?.headers.authorization).toContain(
      "SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token,",
    );
    expect(await store.get(hash)).toEqual(bytes);
    await expect(store.probe()).resolves.toBeUndefined();
    expect(bucket.requests[2]).toMatchObject({ method: "HEAD", url: "https://files.store.test/" });
  });

  it("reads from where the bytes were kept before the bucket, when the bucket has nothing", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const before: BlobStore = {
      put: () => Promise.reject(new Error("not written")),
      get: async (sha256) => (sha256 === hash ? bytes : undefined),
      remove: async () => undefined,
      letGo: async () => true,
    };
    const store = storeOn(bucket, { before });
    expect(await store.get(hash)).toEqual(bytes);
    expect(await store.get(sha256("never kept"))).toBeUndefined();
    expect(bucket.requests).toHaveLength(2);
  });

  it("keeps a month of the transcript under a prefix of its own, and takes bytes off it alone (ADR-0086)", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const removed: string[] = [];
    const before: BlobStore = {
      put: () => Promise.reject(new Error("not written")),
      get: async () => undefined,
      remove: async (sha256, shelf) => {
        removed.push(`${shelf.transcript}/${sha256}`);
      },
      letGo: async () => true,
    };
    const store = storeOn(bucket, { before });
    const shelf = { transcript: "2026-11" };
    expect(await store.put(bytes, new Date(), shelf)).toEqual({
      sha256: hash,
      size: bytes.byteLength,
    });
    expect([...bucket.objects.keys()]).toEqual([`console/transcript/2026-11/${hash}`]);
    // A shelf is apart from the board's files, and from another month's.
    expect(await store.get(hash)).toBeUndefined();
    expect(await store.get(hash, { transcript: "2026-12" })).toBeUndefined();
    expect(await store.get(hash, shelf)).toEqual(bytes);
    await store.remove(hash, shelf);
    expect(bucket.requests.at(-1)).toMatchObject({
      method: "DELETE",
      url: `https://store.test/files/console/transcript/2026-11/${hash}`,
    });
    expect(bucket.objects.size).toBe(0);
    // And from what was kept before the bucket.
    expect(removed).toEqual([`2026-11/${hash}`]);
    // What is gone already is gone.
    await expect(store.remove(hash, shelf)).resolves.toBeUndefined();
    // A shelf is named by a month and nothing else: what names it goes into a key.
    const asked = bucket.requests.length;
    await expect(store.put(bytes, new Date(), { transcript: "../other" })).rejects.toThrow();
    await expect(store.get(hash, { transcript: "2026-13" })).rejects.toThrow();
    await expect(store.remove(hash, { transcript: "" })).rejects.toThrow();
    expect(bucket.requests).toHaveLength(asked);
  });

  it("lets a file of the board's go, but one that was kept again since, and says which (ADR-0352)", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const asked: string[] = [];
    let gone = true;
    const before: BlobStore = {
      put: () => Promise.reject(new Error("not written")),
      get: async () => undefined,
      remove: async () => undefined,
      letGo: async (sha256) => {
        asked.push(sha256);
        return gone;
      },
    };
    const store = storeOn(bucket, { before });
    const hour = new Date("2026-10-11T11:00:00Z");
    await store.put(bytes, new Date());
    await store.put(bytes, new Date(), { transcript: "2026-10" });
    // Kept again within the time that is asked about: whoever did is still to say what for.
    bucket.at(new Date("2026-10-11T11:00:00Z"));
    await store.put(bytes, new Date());
    expect(await store.letGo(hash, hour)).toBe(false);
    expect(bucket.objects.has(`console/${hash}`)).toBe(true);
    expect(asked).toEqual([]);
    expect(await store.letGo(hash, new Date("2026-10-11T11:00:01Z"))).toBe(true);
    // The file alone: the transcript's bytes under the same hash are another's to remove.
    expect([...bucket.objects.keys()]).toEqual([`console/transcript/2026-10/${hash}`]);
    // And from what was kept before the bucket, which may still hold one the bucket never had.
    expect(asked).toEqual([hash]);
    gone = false;
    expect(await store.letGo(hash, hour)).toBe(false);
    // A name that is no hash is nobody's file.
    const requests = bucket.requests.length;
    expect(await store.letGo(`../${hash}`, hour)).toBe(true);
    expect(bucket.requests).toHaveLength(requests);
    // A bucket that does not say since when it keeps one is not guessed at.
    bucket.objects.set(`console/${sha256("undated")}`, bytes);
    await expect(store.letGo(sha256("undated"), hour)).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(bucket.objects.has(`console/${sha256("undated")}`)).toBe(true);
  });

  it("asks for nothing but its own: a row that names what is no hash reaches no neighbour's file (ADR-0370)", async () => {
    // The prefix of the deployment itself, as a workspace that was taken in keeps it: the others'
    // files lie in folders under it, and what its rows name was written by whoever ran it before.
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const theirs = `w/01890a5d-ac96-774b-bcce-b302099a8057/${hash}`;
    const theirMonth = `w/01890a5d-ac96-774b-bcce-b302099a8057/transcript/2026-11/${hash}`;
    bucket.objects.set(`console/${theirs}`, bytes);
    bucket.objects.set(`console/${theirMonth}`, bytes);
    const asked: string[] = [];
    const before: BlobStore = {
      put: () => Promise.reject(new Error("not written")),
      get: async (sha256) => {
        asked.push(sha256);
        return undefined;
      },
      remove: async (sha256) => {
        asked.push(sha256);
      },
      letGo: async () => true,
    };
    const store = storeOn(bucket, { before });
    const shelf = { transcript: "2026-11" };
    for (const name of [
      theirs,
      theirMonth,
      `../${hash}`,
      `../../${theirs}`,
      `transcript/2026-11/${hash}/`,
      `${hash}?versionId=1`,
      hash.toUpperCase(),
      hash.slice(1),
      "",
    ]) {
      expect(await store.get(name), name).toBeUndefined();
      expect(await store.get(name, shelf), name).toBeUndefined();

      await store.remove(name, shelf);
    }
    expect(bucket.requests).toEqual([]);
    expect(asked).toEqual([]);
    expect(bucket.objects.size).toBe(2);
    expect(await store.empty()).toEqual({ removed: 0, refused: 0, why: undefined });
    expect(bucket.objects.size).toBe(2);
  });

  it("refuses bytes that are not the bytes of their hash, and more than a file may be", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    bucket.objects.set(`console/${hash}`, new TextEncoder().encode("tampered"));
    const store = storeOn(bucket);
    await expect(store.get(hash)).rejects.toMatchObject({ code: "blob_store.corrupt" });
    bucket.answer(() => new Response(new Uint8Array(11 * 1024 * 1024), { status: 200 }));
    await expect(store.get(hash)).rejects.toMatchObject({ code: "blob_store.corrupt" });
  });

  it("names what a refusal says about the settings, and never throws anything else", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    const wrongKeys = storeOn(bucket, {
      credentials: fixedCredentials({ accessKeyId: "console", secretAccessKey: "not-the-secret" }),
    });
    await expect(wrongKeys.put(bytes, new Date())).rejects.toMatchObject({
      code: "blob_store.forbidden",
      message: "the bucket refused the credentials (403, SignatureDoesNotMatch)",
    });
    const wrongBucket = storeOn(bucket, { bucket: "elsewhere" });
    await expect(wrongBucket.put(bytes, new Date())).rejects.toMatchObject({
      code: "blob_store.bucket_not_found",
    });
    await expect(wrongBucket.probe()).rejects.toMatchObject({
      code: "blob_store.bucket_not_found",
    });

    const store = storeOn(bucket);
    bucket.answer(
      () => new Response(null, { status: 301, headers: { "x-amz-bucket-region": "eu-west-1" } }),
    );
    await expect(store.probe()).rejects.toMatchObject({
      code: "blob_store.misplaced",
      message:
        "the bucket is served from elsewhere (301, region eu-west-1): check S3_ENDPOINT and S3_REGION",
    });
    bucket.answer(() => new Response("<Error><Code>SlowDown</Code></Error>", { status: 503 }));
    await expect(store.get(hash)).rejects.toMatchObject({
      code: "blob_store.unavailable",
      message: "the bucket answered 503 (SlowDown)",
    });
    // Refused for the one object asked for: it is in an archive class, or under a key that is off.
    for (const [status, code] of [
      [403, "InvalidObjectState"],
      [400, "KMS.DisabledException"],
    ] as const) {
      bucket.answer(() => new Response(`<Error><Code>${code}</Code></Error>`, { status }));
      await expect(store.get(hash), code).rejects.toMatchObject({
        code: "blob_store.forbidden",
        message: `the bucket refused the credentials (${status}, ${code})`,
      });
    }
    bucket.answer(() => new Response("<Error><Code>BadDigest</Code></Error>", { status: 400 }));
    await expect(store.get(hash)).rejects.toMatchObject({ code: "blob_store.unavailable" });
    bucket.answer(() => {
      throw new TypeError("fetch failed");
    });
    const unreachable = await store.put(bytes, new Date()).catch((error: unknown) => error);
    expect(unreachable).toBeInstanceOf(BlobStoreError);
    expect(unreachable).toMatchObject({ code: "blob_store.unavailable" });
    expect((unreachable as BlobStoreError).cause).toBeInstanceOf(TypeError);
  });

  /** A bucket that holds the store's own objects and others' beside and beneath them. */
  const shared = (pageOf: number) => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS, pageOf });
    const own = [
      ...Array.from({ length: 7 }, (_, at) => `console/${sha256(`file ${at}`)}`),
      ...Array.from({ length: 4 }, (_, at) => `console/transcript/2026-11/${sha256(`body ${at}`)}`),
      `console/transcript/2026-12/${hash}`,
    ];
    const others = [
      hash,
      "console/notes.txt",
      `console/${hash}.bak`,
      "console/<odd> & named",
      `console/transcript/2026-13/${hash}`,
      "console/transcript/2026-11/index.html",
      `console/w/one/${hash}`,
      `console/w/one/transcript/2026-11/${hash}`,
      `console2/${hash}`,
    ];
    for (const key of [...own, ...others]) {
      bucket.objects.set(key, bytes);
    }
    return { bucket, own, others };
  };

  it("empties its prefix of what it wrote, page after page, and of nothing else that lies there", async () => {
    const { bucket, own, others } = shared(3);
    const store = storeOn(bucket);
    // What it would take away is what it names, by the whole key, as an export writes it down.
    const named: string[] = [];
    for await (const page of store.keys()) {
      named.push(...page);
    }
    expect(named.sort()).toEqual([...own].sort());
    expect(await store.empty()).toEqual({ removed: own.length, refused: 0, why: undefined });
    expect([...bucket.objects.keys()].sort()).toEqual([...others].sort());
    expect(await store.empty()).toEqual({ removed: 0, refused: 0, why: undefined });
  });

  it("empties a store with no prefix of its own objects alone, and never walks the folders beside them", async () => {
    const { bucket } = shared(1000);
    const store = storeOn(bucket, { keyPrefix: "" });
    expect(await store.empty()).toEqual({ removed: 1, refused: 0, why: undefined });
    expect(bucket.objects.has(hash)).toBe(false);
    expect(bucket.objects.has(`console/w/one/${hash}`)).toBe(true);
    const asked = bucket.requests
      .map((request) => new URL(request.url).searchParams)
      .filter((query) => query.get("list-type") === "2")
      .map((query) => [query.get("prefix"), query.get("delimiter")]);
    expect(asked).toEqual([
      ["", "/"],
      ["transcript/", null],
    ]);
  });

  it("counts what the bucket refuses to take away and goes on with the rest, and stops where it does not answer", async () => {
    const { bucket, own } = shared(5);
    const store = storeOn(bucket);
    // A month held by a lock of the bucket's own.
    bucket.answer((request) =>
      request.method === "DELETE" && request.url.includes("/transcript/2026-11/")
        ? new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 })
        : undefined,
    );
    expect(await store.empty()).toEqual({
      removed: own.length - 4,
      refused: 4,
      why: "the bucket refused the credentials (403, AccessDenied)",
    });
    bucket.answer(() => new Response("<Error><Code>SlowDown</Code></Error>", { status: 503 }));
    await expect(store.empty()).rejects.toMatchObject({ code: "blob_store.unavailable" });
    bucket.answer(undefined);
    await expect(storeOn(bucket, { bucket: "elsewhere" }).empty()).rejects.toMatchObject({
      code: "blob_store.bucket_not_found",
    });
  });

  it("reads a page of a listing, its entities too, and never takes one cut short for the last", () => {
    expect(
      readListing(
        "<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>a &amp; b&#x21;&#33;</Key></Contents><NextContinuationToken>x&lt;y</NextContinuationToken></ListBucketResult>",
      ),
    ).toEqual({ keys: ["a & b!!"], next: "x<y" });
    expect(
      readListing("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>"),
    ).toEqual({ keys: [], next: undefined });
    expect(() =>
      readListing("<ListBucketResult><IsTruncated>true</IsTruncated></ListBucketResult>"),
    ).toThrow("did not say how it goes on");
  });

  it("signs each request with what its source answers now, and is unavailable while the source is", async () => {
    const bucket = createBucket({ bucket: "files", credentials: CREDENTIALS });
    let answer: () => Promise<typeof CREDENTIALS> = () =>
      Promise.reject(
        new CredentialsError("the platform's credentials endpoint could not be reached"),
      );
    const store = storeOn(bucket, { credentials: { credentials: () => answer() } });
    const away = await store.put(bytes, new Date()).catch((error: unknown) => error);
    expect(away).toMatchObject({
      code: "blob_store.unavailable",
      message: "the credentials for the bucket could not be read",
    });
    expect((away as BlobStoreError).cause).toBeInstanceOf(CredentialsError);
    expect(bucket.requests).toHaveLength(0);

    answer = () => Promise.resolve({ ...CREDENTIALS, sessionToken: "the-first-token" });
    await store.put(bytes, new Date());
    answer = () => Promise.resolve({ ...CREDENTIALS, sessionToken: "the-second-token" });
    expect(await store.get(hash)).toEqual(bytes);
    expect(bucket.requests.map((request) => request.headers["x-amz-security-token"])).toEqual([
      "the-first-token",
      "the-second-token",
    ]);
  });
});
