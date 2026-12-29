import { createHash } from "node:crypto";
import { amzDate, readListing, signS3Request } from "../adapters/s3-blob-store.js";
import type { Credentials } from "../ports/credentials.js";

// Test support: the bucket integration tests keep files in, the one `deploy/compose.dev.yaml`
// runs, or wherever TEST_S3_URL points, as `http://<access key>:<secret>@<host>:<port>/<bucket>`.
// Requests here are the tests' own, beside the store's. Not compiled.

/** Where `deploy/compose.dev.yaml` listens, with its throwaway keys and the bucket the tests make. */
const DEV_S3_URL = "http://console:console-dev-only@127.0.0.1:7070/console";

const EMPTY = createHash("sha256").digest("hex");

export interface TestBucket {
  readonly endpoint: string;
  readonly bucket: string;
  readonly credentials: Credentials;
}

/** The bucket of a test file: `url` is TEST_S3_URL, the compose file's own when it is not set. */
export function testBucket(url: string | undefined): TestBucket {
  const parsed = new URL(url ?? DEV_S3_URL);
  return {
    endpoint: parsed.origin,
    bucket: parsed.pathname.replace(/^\//, ""),
    credentials: {
      accessKeyId: decodeURIComponent(parsed.username),
      secretAccessKey: decodeURIComponent(parsed.password),
    },
  };
}

/** The settings a role reads the bucket from, under a prefix. */
export const bucketEnvironment = (at: TestBucket, prefix: string): Record<string, string> => ({
  S3_ENDPOINT: at.endpoint,
  S3_BUCKET: at.bucket,
  S3_ACCESS_KEY_ID: at.credentials.accessKeyId,
  S3_SECRET_ACCESS_KEY: at.credentials.secretAccessKey,
  S3_KEY_PREFIX: prefix,
});

/** One signed request to the bucket: to make it, to tamper with an object, to list what is there. */
export async function sendSigned(
  at: TestBucket,
  method: "PUT" | "GET" | "DELETE",
  key: string | undefined,
  body?: Uint8Array,
  query: Readonly<Record<string, string>> = {},
): Promise<Response> {
  const url = new URL(`${at.endpoint}/${at.bucket}${key === undefined ? "" : `/${key}`}`);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }
  const now = new Date();
  const payloadHash = body === undefined ? EMPTY : createHash("sha256").update(body).digest("hex");
  const headers = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate(now),
  };
  const authorization = signS3Request({
    method,
    url,
    headers,
    payloadHash,
    now,
    credentials: at.credentials,
    region: "us-east-1",
  });
  const { host: _host, ...sent } = headers;
  try {
    return await fetch(url, { method, headers: { ...sent, authorization }, body });
  } catch (error) {
    throw new Error(
      "integration tests need a bucket with the S3 API: run `docker compose -f deploy/compose.dev.yaml up -d`, or point TEST_S3_URL at one",
      { cause: error },
    );
  }
}

/** Makes the bucket, once: a bucket that is there already is the same thing. */
export async function ensureBucket(at: TestBucket): Promise<void> {
  const response = await sendSigned(at, "PUT", undefined);
  await response.body?.cancel();
  if (response.status !== 200 && response.status !== 409) {
    throw new Error(`the bucket could not be made: ${response.status}`);
  }
}

/** The keys under a prefix, a thousand of them at the most. */
export async function keysUnder(at: TestBucket, prefix: string): Promise<readonly string[]> {
  const response = await sendSigned(at, "GET", undefined, undefined, { "list-type": "2", prefix });
  if (response.status !== 200) {
    throw new Error(`the bucket could not be listed: ${response.status}`);
  }
  return readListing(await response.text()).keys;
}
