import type { IncomingMessage } from "node:http";
import type { TLSSocket } from "node:tls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serveTls, type TlsServer } from "../testing/tls-server.js";
import { type PinnedRequest, readUpTo, sendPinned } from "./pinned-https.js";

// The connection itself, against a server of the test's own over TLS: it goes to the address that
// was checked, whatever the host's name resolves to, and proves the host's name there. A picture's
// fetch and a plugin's request both go out this way, and their own tests answer the wire
// themselves.

const HOST = "files.example.test";
const LOOPBACK = "127.0.0.1";
const asked: { host: string | undefined; name: string | false | undefined; request: string }[] = [];
let server: TlsServer;

const bodyOf = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString();
};

beforeAll(async () => {
  server = await serveTls(HOST, async (request, response) => {
    asked.push({
      host: request.headers.host,
      name: (request.socket as TLSSocket & { servername?: string | false }).servername,
      request: `${request.method} ${request.url} ${await bodyOf(request)}`.trim(),
    });
    response.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": ["a=1", "b=2"] });
    response.write("the answer");
    if (request.url !== "/endless") {
      response.end();
    }
  });
});
afterAll(() => server.close());

const send = (path: string, over: Partial<PinnedRequest> = {}) =>
  sendPinned({
    url: server.url(path),
    address: LOOPBACK,
    method: "GET",
    headers: {},
    signal: AbortSignal.timeout(10_000),
    ca: server.ca,
    ...over,
  });
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);

describe("a request to an address that was checked", () => {
  it("goes to that address under the host's name, which nothing resolves again", async () => {
    // The name has no address anywhere: a connection that asked for one would reach nothing.
    const answer = await send("/file?a=1");
    expect(answer.status).toBe(200);
    expect(answer.headers).toMatchObject({
      "content-type": "text/plain",
      "set-cookie": "a=1, b=2",
    });
    expect(text(await readUpTo(answer.body, 1024))).toBe("the answer");
    expect(asked.at(-1)).toEqual({
      host: server.url("/").host,
      name: HOST,
      request: "GET /file?a=1",
    });
  });

  it("carries a body with its length", async () => {
    const body = new TextEncoder().encode("what is sent");
    const answer = await send("/file", { method: "POST", body });
    expect(await readUpTo(answer.body, 1024)).toHaveLength(10);
    expect(asked.at(-1)?.request).toBe("POST /file what is sent");
  });

  it("is refused by a server whose certificate is not the host's, or is no authority's the console trusts", async () => {
    const before = asked.length;
    const elsewhere = new URL(server.url("/file"));
    elsewhere.hostname = "other.example.test";
    await expect(send("/file", { url: elsewhere })).rejects.toMatchObject({
      code: "ERR_TLS_CERT_ALTNAME_INVALID",
    });
    await expect(send("/file", { ca: undefined })).rejects.toMatchObject({
      code: "DEPTH_ZERO_SELF_SIGNED_CERT",
    });
    expect(asked).toHaveLength(before);
  });

  it("is given up while the answer still arrives, once whoever sent it does", async () => {
    const giving = new AbortController();
    const answer = await send("/endless", { signal: giving.signal });
    const read = readUpTo(answer.body, 1024);
    giving.abort();
    await expect(read).rejects.toThrow();
  });
});

describe("a body read to its bound", () => {
  it("is whole at the bound, and nothing a byte past it, however few parts it came in", async () => {
    async function* parts(...sizes: readonly number[]) {
      for (const size of sizes) {
        yield new Uint8Array(size).fill(size);
      }
    }
    expect(await readUpTo(parts(3, 5), 8)).toEqual(new Uint8Array([3, 3, 3, 5, 5, 5, 5, 5]));
    expect(await readUpTo(parts(9), 8)).toBeUndefined();
    expect(await readUpTo(parts(4, 4, 1), 8)).toBeUndefined();
  });
});
