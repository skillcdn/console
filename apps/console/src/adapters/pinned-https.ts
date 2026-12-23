import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

// One request over https to an address the caller has checked, for whatever the console fetches at
// somebody's word: a picture's address (ADR-0048), a plugin's request elsewhere (ADR-0050). The
// connection is made to that address under the host's name, on the certificate and in the request,
// so that a name resolved again cannot lead elsewhere. Whom it may reach, and how much of the
// answer is read, are the caller's to say.

export interface PinnedRequest {
  readonly url: URL;
  /** The address the host resolved to, which is where the connection goes. */
  readonly address: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Uint8Array | undefined;
  /** How long the connection may stand idle, where that is less than `signal` lets it. */
  readonly idleMs?: number | undefined;
  /** Ends the exchange, wherever it is: before the answer, or while its body arrives. */
  readonly signal: AbortSignal;
  /** The authority the host's certificate is checked against, as PEM; the platform's when left out. */
  readonly ca?: string | undefined;
}

/** What one exchange answered: the status, the headers (lowercase names) and the body as it arrives. */
export interface PinnedAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: AsyncIterable<Uint8Array>;
  /** Ends the exchange before the body is read whole. */
  readonly close: () => void;
}

/** The addresses a host resolves to, as the system's resolver answers. */
export const systemResolve = async (host: string): Promise<readonly string[]> =>
  (await lookup(host, { all: true })).map((found) => found.address);

export const sendPinned = (input: PinnedRequest): Promise<PinnedAnswer> =>
  new Promise((resolve, reject) => {
    const { url, address, method, headers, body, idleMs, signal, ca } = input;
    const family = isIP(address) === 6 ? 6 : 4;
    const request = httpsRequest(
      url,
      {
        method,
        headers: {
          ...headers,
          ...(body === undefined ? {} : { "content-length": body.byteLength }),
        },
        servername: url.hostname,
        signal,
        ...(idleMs === undefined ? {} : { timeout: idleMs }),
        ...(ca === undefined ? {} : { ca }),
        // The address was checked; a name resolved again could lead elsewhere.
        lookup: (_host, options, callback) => {
          if (options.all === true) {
            (callback as (err: null, addresses: { address: string; family: number }[]) => void)(
              null,
              [{ address, family }],
            );
          } else {
            (callback as (err: null, address: string, family: number) => void)(
              null,
              address,
              family,
            );
          }
        },
      },
      (response) => {
        const flat: Record<string, string> = {};
        for (const [name, value] of Object.entries(response.headers)) {
          if (value !== undefined) {
            flat[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
          }
        }
        resolve({
          status: response.statusCode ?? 0,
          headers: flat,
          body: response as AsyncIterable<Uint8Array>,
          close: () => response.destroy(),
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("the host did not answer in time")));
    request.on("error", reject);
    request.end(body);
  });

/** A body whole, up to `maxBytes`; nothing once it is over, and the exchange is ended there. */
export async function readUpTo(
  body: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      return undefined;
    }
    chunks.push(chunk);
  }
  const whole = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return whole;
}
