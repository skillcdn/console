import type { FetchLike } from "@skillcdn/console/api";
import { isPublicAddress } from "./https-pictures.js";
import {
  type PinnedAnswer,
  type PinnedRequest,
  sendPinned,
  systemResolve,
} from "./pinned-https.js";

export interface PublicFetchOptions {
  /** The addresses of a host, as the resolver answers; the system's when left out. */
  readonly resolve?: ((host: string) => Promise<readonly string[]>) | undefined;
  readonly send?: ((input: PinnedRequest) => Promise<PinnedAnswer>) | undefined;
}

/** The answers that have no body, which `Response` takes with none. */
const BODILESS = new Set([204, 205, 304]);

/** What was asked, unless the time for it is over first: a resolver takes no signal. */
const before = async <T>(signal: AbortSignal | undefined, work: Promise<T>): Promise<T> => {
  if (signal === undefined) {
    return await work;
  }
  signal.throwIfAborted();
  const over = Promise.withResolvers<never>();
  const end = (): void => over.reject(signal.reason);
  signal.addEventListener("abort", end, { once: true });
  try {
    return await Promise.race([work, over.promise]);
  } finally {
    signal.removeEventListener("abort", end);
  }
};

/**
 * A `fetch` for an address an account named, held to what a plugin's request is (ADR-0050): over
 * https, and to a public address alone, which the host is resolved to here and the connection
 * pinned to, so that nothing on the console's own network is reached, by a name resolved again
 * neither. A redirect is answered as it is and not followed. How long an answer takes and how
 * much of it is read are for whoever asks to bound.
 */
export function publicFetch(options: PublicFetchOptions = {}): FetchLike {
  const { resolve = systemResolve, send = sendPinned } = options;
  return async (input, init) => {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
      throw new Error("the address is none that is asked from here");
    }
    const signal = init?.signal ?? undefined;
    const addresses = await before(signal, resolve(url.hostname));
    const [address] = addresses;
    if (address === undefined || !addresses.every(isPublicAddress)) {
      throw new Error("the host is at no public address");
    }
    const { body } = init ?? {};
    if (body !== undefined && body !== null && typeof body !== "string") {
      throw new Error("nothing but text is sent from here");
    }
    const answer = await send({
      url,
      address,
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers)),
      ...(typeof body === "string" ? { body: new TextEncoder().encode(body) } : {}),
      signal: signal ?? new AbortController().signal,
    });
    if (BODILESS.has(answer.status)) {
      answer.close();
      return new Response(null, { status: answer.status, headers: answer.headers });
    }
    const chunks = answer.body[Symbol.asyncIterator]();
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { done, value } = await chunks.next();
          if (done === true) {
            controller.close();
          } else {
            controller.enqueue(value);
          }
        },
        cancel: () => answer.close(),
      }),
      { status: answer.status, headers: answer.headers },
    );
  };
}
