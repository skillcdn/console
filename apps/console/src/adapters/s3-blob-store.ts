import { createHash, createHmac } from "node:crypto";
import { MAX_FILE_BYTES } from "@skillcdn/console/api";
import type { Logger } from "../logger.js";
import {
  type BlobShelf,
  type BlobStore,
  BlobStoreError,
  isMonth,
  monthOfShelf,
  type ShelvedFile,
  type StoredBlob,
} from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { Credentials, CredentialsSource } from "../ports/credentials.js";
import { type FetchLike, readBody } from "./upstream.js";

// The blob store in a bucket, through the S3 API (ADR-0016): one object per file, under the
// SHA-256 of its bytes, with a prefix the operator chooses. The console signs its own requests
// (Signature Version 4, the way every store with the S3 API checks them) with the credentials
// its source answers, the one pair it is configured with or the platform's own (ADR-0018), so
// that nothing here names a cloud and no SDK comes along. What the bucket answers is bounded
// and checked: the bytes read back must be the bytes of the hash they were asked by.

/** The SHA-256 of nothing, which a request without a body is signed with. */
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
/** A file is at most `MAX_FILE_BYTES`; an upload of one over a slow link may take a while. */
export const BUCKET_TIMEOUT_MS = 60_000;
/** An error from the bucket is a short XML document; this bounds what is read of one for the log. */
const MAX_ERROR_BYTES = 4096;
/** A page of a listing: a thousand keys at the most, each up to a kilobyte with what is said beside it. */
const MAX_LISTING_BYTES = 8 * 1024 * 1024;
/** How many objects are taken away at once. */
const REMOVED_AT_ONCE = 16;
/**
 * What the store writes under its prefix, and nothing else is: a hash, alone or under a month of
 * the transcript. It is also all it asks for: the hashes it is asked by are read from rows, and a
 * database that came from elsewhere may name anything in them, the files of a neighbour among it,
 * which lie in a folder under the deployment's own prefix (ADR-0370).
 */
const BOARD_KEY = /^[0-9a-f]{64}$/;
const TRANSCRIPT_KEY = /^transcript\/([0-9]{4}-[0-9]{2})\/[0-9a-f]{64}$/;

export interface S3Options {
  /** The origin of the store, such as `https://s3.us-east-1.amazonaws.com` or `http://127.0.0.1:7070`. */
  readonly endpoint: string;
  readonly bucket: string;
  /** The region the signature names; `us-east-1` where the store has none. */
  readonly region: string;
  /** Where the credentials of each request come from: asked before every request, kept by nobody here. */
  readonly credentials: CredentialsSource;
  /** What every key begins with: empty, or folders ending with a slash. */
  readonly keyPrefix: string;
  /** The bucket in the path (`endpoint/bucket/key`), or in the host (`bucket.endpoint/key`). */
  readonly pathStyle: boolean;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly userAgent: string;
  /** Where the bytes were kept before the bucket: read from there when the bucket has nothing under a hash. */
  readonly before?: BlobStore | undefined;
  /** The platform's `fetch` when left out. Tests hand in one that never leaves the process. */
  readonly fetch?: FetchLike | undefined;
  readonly timeoutMs?: number | undefined;
  /** How many keys a page of a listing is asked for, for a test: as many as a bucket ever gives, a thousand, where left out. */
  readonly listedAtOnce?: number | undefined;
}

/** What {@link S3BlobStore.empty} did. */
export interface Emptied {
  readonly removed: number;
  /** Objects of the store's own the bucket would not take away, and what it answered of the first. */
  readonly refused: number;
  readonly why: string | undefined;
}

export interface S3BlobStore extends BlobStore {
  /**
   * Every object the store wrote under its prefix, the board's files and every month of the
   * transcript, by its whole key and a page of them at a time, and nothing that lies there beside
   * them: an object is the store's by the form of its key, so that a store whose prefix is a
   * folder others share, or none, names its own alone. Rejects where the bucket does not answer,
   * or cannot be listed.
   */
  keys(): AsyncIterable<readonly string[]>;

  /** What {@link keys} names, by what a row of the database names it, a page at a time. */
  files(): AsyncIterable<readonly ShelvedFile[]>;

  /**
   * Takes away what {@link keys} names. One the bucket refuses to take away (a month held by a
   * lock of the bucket's own) is counted, and the rest go on. What a bucket keeps of an object
   * that is taken away, its older versions, is the bucket's own.
   */
  empty(): Promise<Emptied>;

  /**
   * Asks the bucket whether it is there, for boot: `bucket_not_found` and `misplaced` are
   * settings to fix; `forbidden` may be credentials that cannot list the bucket but can read
   * and write in it; `unavailable` is the store, or the way to it, not answering.
   */
  probe(): Promise<void>;
}

export interface SigningInput {
  readonly method: string;
  readonly url: URL;
  /** The headers to sign, by lowercase name, `host` among them, as they will be sent. */
  readonly headers: Readonly<Record<string, string>>;
  /** The SHA-256 of the body, in hex, as `x-amz-content-sha256` carries it. */
  readonly payloadHash: string;
  readonly now: Date;
  readonly credentials: Credentials;
  readonly region: string;
}

const sha256Hex = (data: Uint8Array | string): string =>
  createHash("sha256").update(data).digest("hex");
const hmac = (key: Uint8Array | string, data: string): Buffer =>
  createHmac("sha256", key).update(data, "utf8").digest();

/** `20130524T000000Z`, as `x-amz-date` carries the time. */
export function amzDate(now: Date): string {
  return now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** RFC 3986 unreserved characters only: what the store encodes a segment to when it checks. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** The path as the store canonicalizes it: each segment decoded, then encoded once. */
function canonicalPath(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => encodeSegment(decodeURIComponent(segment)))
    .join("/");
}

function canonicalQuery(search: URLSearchParams): string {
  return [...search.entries()]
    .map(([name, value]) => [encodeSegment(name), encodeSegment(value)] as const)
    .sort(([a, aValue], [b, bValue]) =>
      a < b ? -1 : a > b ? 1 : aValue < bValue ? -1 : aValue > bValue ? 1 : 0,
    )
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
}

/**
 * The `Authorization` header of a request, as Signature Version 4 computes it for the S3 API:
 * the canonical request hashed into a string to sign, signed with a key derived from the secret
 * for the day, the region and the service. Pure, so that the documented examples check it.
 */
export function signS3Request(input: SigningInput): string {
  const names = Object.keys(input.headers)
    .map((name) => name.toLowerCase())
    .sort();
  const canonicalHeaders = names
    .map((name) => `${name}:${(input.headers[name] ?? "").trim().replace(/ +/g, " ")}\n`)
    .join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalPath(input.url.pathname),
    canonicalQuery(input.url.searchParams),
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join("\n");
  const date = amzDate(input.now);
  const day = date.slice(0, 8);
  const scope = `${day}/${input.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", date, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${input.credentials.secretAccessKey}`, day), input.region), "s3"),
    "aws4_request",
  );
  const signature = hmac(signingKey, stringToSign).toString("hex");
  return `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

/** The text of an element of the store's XML, its entities read. */
function xmlText(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|(amp|lt|gt|quot|apos));/g,
    (whole, hex, decimal, name) => {
      if (name !== undefined) {
        return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name as "amp"];
      }
      const point = Number.parseInt(hex ?? decimal, hex === undefined ? 10 : 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    },
  );
}

/** A page of a listing as the store answers one: its keys, and where the next page begins. */
export function readListing(xml: string): {
  readonly keys: readonly string[];
  readonly next: string | undefined;
} {
  const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) => xmlText(match[1] ?? ""));
  const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/.test(xml);
  const next = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1];
  if (truncated && next === undefined) {
    // More are said to be there, and not where: never taken for the end of the listing.
    throw new BlobStoreError(
      "unavailable",
      "the bucket began a listing and did not say how it goes on",
    );
  }
  return { keys, next: truncated && next !== undefined ? xmlText(next) : undefined };
}

/** The code of an error the store answered with, out of its XML, for the log; never the rest. */
async function errorCodeOf(response: Response): Promise<string | undefined> {
  try {
    const bytes = await readBody(response, MAX_ERROR_BYTES);
    if (bytes === undefined) {
      return undefined;
    }
    const match = /<Code>([A-Za-z0-9._-]{1,64})<\/Code>/.exec(new TextDecoder().decode(bytes));
    return match?.[1];
  } catch {
    return undefined;
  }
}

export function createS3BlobStore(options: S3Options): S3BlobStore {
  const { logger, clock, region } = options;
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? BUCKET_TIMEOUT_MS;

  const urlOf = (
    key: string | undefined,
    query: Readonly<Record<string, string>> | undefined,
  ): URL => {
    const url = new URL(options.endpoint);
    const path = key === undefined ? "" : `/${key}`;
    if (options.pathStyle) {
      url.pathname = `/${options.bucket}${path}`;
    } else {
      url.hostname = `${options.bucket}.${url.hostname}`;
      url.pathname = path === "" ? "/" : path;
    }
    for (const [name, value] of Object.entries(query ?? {})) {
      url.searchParams.set(name, value);
    }
    return url;
  };

  /**
   * One signed request. What came back is the caller's to read; a refusal, a redirection or
   * no answer at all is already an error, named for what it says about the settings.
   */
  const request = async (
    method: "GET" | "PUT" | "HEAD" | "DELETE",
    key: string | undefined,
    body: Uint8Array | undefined,
    payloadHash: string,
    query?: Readonly<Record<string, string>>,
  ): Promise<Response> => {
    const url = urlOf(key, query);
    let credentials: Credentials;
    try {
      credentials = await options.credentials.credentials();
    } catch (error) {
      throw new BlobStoreError("unavailable", "the credentials for the bucket could not be read", {
        cause: error,
      });
    }
    const now = clock.now();
    const signed: Record<string, string> = {
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate(now),
    };
    if (credentials.sessionToken !== undefined) {
      signed["x-amz-security-token"] = credentials.sessionToken;
    }
    if (body !== undefined) {
      signed["content-type"] = "application/octet-stream";
    }
    const authorization = signS3Request({
      method,
      url,
      headers: signed,
      payloadHash,
      now,
      credentials,
      region,
    });
    // The platform sets `host` from the URL itself, exactly as it was signed.
    const { host: _host, ...headers } = signed;
    let response: Response;
    try {
      response = await send(url.href, {
        method,
        headers: { ...headers, authorization, "user-agent": options.userAgent },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new BlobStoreError("unavailable", "the bucket could not be reached", { cause: error });
    }
    if (response.ok || response.status === 404) {
      return response;
    }
    const code = await errorCodeOf(response);
    const status = response.status;
    if (status === 301 || status === 307 || status === 308) {
      const elsewhere = response.headers.get("x-amz-bucket-region");
      throw new BlobStoreError(
        "misplaced",
        `the bucket is served from elsewhere (${status}${elsewhere === null ? "" : `, region ${elsewhere}`}): check S3_ENDPOINT and S3_REGION`,
      );
    }
    // A key of the store's own that an object is under and that is turned off or gone is said
    // with 400, by a code of its own: it is refused as one the credentials may not read is.
    if (status === 403 || status === 401 || code?.startsWith("KMS.") === true) {
      throw new BlobStoreError(
        "forbidden",
        `the bucket refused the credentials (${status}${code === undefined ? "" : `, ${code}`})`,
      );
    }
    throw new BlobStoreError(
      "unavailable",
      `the bucket answered ${status}${code === undefined ? "" : ` (${code})`}`,
    );
  };

  /** Where the bytes of a hash are: under the prefix, and under the month of a shelf (ADR-0086). */
  const keyOf = (sha256: string, shelf: BlobShelf | undefined): string =>
    `${options.keyPrefix}${shelf === undefined ? "" : `transcript/${monthOfShelf(shelf)}/`}${sha256}`;

  /** Whether a key, read after the prefix, is one `keyOf` writes. */
  const written = (key: string): boolean => {
    const month = TRANSCRIPT_KEY.exec(key)?.[1];
    return BOARD_KEY.test(key) || (month !== undefined && isMonth(month));
  };

  /** The key to ask for what a row names, and none where the row names no hash: nothing is kept there. */
  const keyAsked = (sha256: string, shelf: BlobShelf | undefined): string | undefined => {
    const key = keyOf(sha256, shelf);
    return written(key.slice(options.keyPrefix.length)) ? key : undefined;
  };

  /** The keys under a folder of the store's, a page at a time; `alone` leaves out what lies in folders of it. */
  async function* listed(folder: string, alone: boolean): AsyncGenerator<readonly string[]> {
    const prefix = `${options.keyPrefix}${folder}`;
    let from: string | undefined;
    do {
      const response = await request("GET", undefined, undefined, EMPTY_SHA256, {
        "list-type": "2",
        "max-keys": String(options.listedAtOnce ?? 1000),
        prefix,
        ...(alone ? { delimiter: "/" } : {}),
        ...(from === undefined ? {} : { "continuation-token": from }),
      });
      if (response.status === 404) {
        await response.body?.cancel();
        throw new BlobStoreError("bucket_not_found", "there is no such bucket at the endpoint");
      }
      const bytes = await readBody(response, MAX_LISTING_BYTES);
      if (bytes === undefined) {
        throw new BlobStoreError("unavailable", "the bucket answered a listing past every bound");
      }
      const page = readListing(new TextDecoder().decode(bytes));
      yield page.keys
        .filter((key) => key.startsWith(options.keyPrefix))
        .map((key) => key.slice(options.keyPrefix.length));
      from = page.next;
    } while (from !== undefined);
  }

  /** The keys of the store's own objects, whole. */
  async function* ownKeys(): AsyncGenerator<readonly string[]> {
    // The board's files lie at the prefix itself, and only those are asked for: where the
    // prefix is none, every folder of the bucket would be listed otherwise.
    for (const [folder, alone] of [
      ["", true],
      ["transcript/", false],
    ] as const) {
      for await (const page of listed(folder, alone)) {
        yield page.filter(written).map((key) => `${options.keyPrefix}${key}`);
      }
    }
  }

  return {
    keys: ownKeys,

    async *files() {
      for await (const own of ownKeys()) {
        yield own.map((key) => {
          const name = key.slice(options.keyPrefix.length);
          return {
            sha256: name.slice(name.lastIndexOf("/") + 1),
            month: TRANSCRIPT_KEY.exec(name)?.[1],
          };
        });
      }
    },

    async empty() {
      let removed = 0;
      let refused = 0;
      let why: string | undefined;
      const take = async (key: string): Promise<void> => {
        try {
          const response = await request("DELETE", key, undefined, EMPTY_SHA256);
          await response.body?.cancel();
          removed += 1;
        } catch (error) {
          if (!(error instanceof BlobStoreError) || error.kind !== "forbidden") {
            throw error;
          }
          refused += 1;
          why ??= error.message;
        }
      };
      for await (const own of ownKeys()) {
        for (let at = 0; at < own.length; at += REMOVED_AT_ONCE) {
          await Promise.all(own.slice(at, at + REMOVED_AT_ONCE).map(take));
        }
      }
      return { removed, refused, why };
    },

    async put(bytes, _now, shelf) {
      const sha256 = sha256Hex(bytes);
      // The hash travels with the bytes, so the store keeps nothing it did not receive whole.
      const response = await request("PUT", keyOf(sha256, shelf), bytes, sha256);
      await response.body?.cancel();
      if (response.status === 404) {
        throw new BlobStoreError("bucket_not_found", "there is no such bucket at the endpoint");
      }
      const kept: StoredBlob = { sha256, size: bytes.byteLength };
      return kept;
    },

    async get(sha256, shelf) {
      const key = keyAsked(sha256, shelf);
      if (key === undefined) {
        return undefined;
      }
      const response = await request("GET", key, undefined, EMPTY_SHA256);
      if (response.status === 404) {
        await response.body?.cancel();
        return options.before?.get(sha256, shelf);
      }
      const bytes = await readBody(response, MAX_FILE_BYTES);
      if (bytes === undefined || sha256Hex(bytes) !== sha256) {
        logger.error({ sha256 }, "the bucket holds other bytes under a hash than the hash's");
        throw new BlobStoreError(
          "corrupt",
          "the bytes in the bucket are not the bytes of their hash",
        );
      }
      return bytes;
    },

    async remove(sha256, shelf) {
      // Gone from the bucket and from what was kept before it; a key that is not there is gone.
      const key = keyAsked(sha256, shelf);
      if (key === undefined) {
        return;
      }
      const response = await request("DELETE", key, undefined, EMPTY_SHA256);
      await response.body?.cancel();
      await options.before?.remove(sha256, shelf);
    },

    async letGo(sha256, before) {
      const key = keyAsked(sha256, undefined);
      if (key === undefined) {
        return true;
      }
      const there = await request("HEAD", key, undefined, EMPTY_SHA256);
      await there.body?.cancel();
      if (there.status !== 404) {
        // The bucket says to the second when bytes were last handed in, the same ones again too.
        // One that does not say is asked for nothing: they stay, and whoever asks hears it.
        const kept = Date.parse(there.headers.get("last-modified") ?? "");
        if (Number.isNaN(kept)) {
          throw new BlobStoreError(
            "unavailable",
            "the bucket did not say since when it keeps a file",
          );
        }
        if (kept >= before.getTime()) {
          return false;
        }
        const response = await request("DELETE", key, undefined, EMPTY_SHA256);
        await response.body?.cancel();
      }
      return (await options.before?.letGo(sha256, before)) ?? true;
    },

    async probe() {
      const response = await request("HEAD", undefined, undefined, EMPTY_SHA256);
      await response.body?.cancel();
      if (response.status === 404) {
        throw new BlobStoreError("bucket_not_found", "there is no such bucket at the endpoint");
      }
    },
  };
}
