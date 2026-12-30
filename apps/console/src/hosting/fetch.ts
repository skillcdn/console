import type { FetchLike } from "@skillcdn/console/api";
import {
  askingAgain,
  keepingRetryAfter,
  type RetryAfterClock,
  type RunnerOptions,
} from "@skillcdn/console/runner";

/**
 * A `fetch` that never leaves the process (ADR-0380): what a runner at the console asks of the
 * console is handed to the console's own API here, with no listener between. What the API answers
 * is let go of as the asker lets go of it: a stream it stopped reading ends at its source, as
 * it does where a connection closes.
 */
export function inProcessFetch(handle: (request: Request) => Promise<Response>): FetchLike {
  return async (input, init) => {
    const request = new Request(input, init as RequestInit);
    const { signal } = request;
    signal.throwIfAborted();
    const response = await handle(request);
    if (response.body === null) {
      return response;
    }
    // A pipe that is told to stop lets go of what it reads from.
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), {
      signal,
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}

/**
 * The same `fetch` for one run of an account, which asks the console nothing sooner than the
 * console said, and asks again then: what an account asks here is counted where its workspace's
 * set names `protect` (ADR-0366), as what a machine's runner asks is, and a run goes on after a
 * refusal. `named` is the moment the console last said to wait until, for what the runner counts
 * by the clock while it waits.
 */
export function noSooner(
  ask: FetchLike,
  clock: RetryAfterClock,
): { readonly fetch: FetchLike; readonly named: (address: string) => number | undefined } {
  const kept = keepingRetryAfter(clock);
  return { fetch: askingAgain(ask, kept), named: (address) => kept.named(address) };
}

/**
 * An answer that says when it is over: read to its end, let go of, or failed, whichever comes
 * first, and at once for one with no body. What answered it is held until then.
 */
export function whenOver(response: Response, over: () => void): Response {
  if (response.body === null) {
    over();
    return response;
  }
  const reader = response.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          over();
          controller.close();
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        over();
        controller.error(error);
      }
    },
    async cancel(reason) {
      over();
      await reader.cancel(reason);
    },
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/** The messengers' own hosts, which are all a wake source at the console asks and listens to. */
const ASKED = new Set(["slack.com", "discord.com"]);
const LISTENED = [".slack.com", ".discord.gg"];

const refused = (what: string): Error =>
  new Error(`a wake source at the console reaches its messenger alone, and not ${what}`);

type Ask = NonNullable<RunnerOptions["wakes"]>["fetch"];

/**
 * What a wake source asks its messenger through at the console: over TLS, at the messenger's own
 * host, and following no word that sends it elsewhere. The address a source asks is its own and
 * no message's; held here all the same, since what asks here stands inside the deployment.
 */
export const messengerFetch =
  (send: typeof fetch = fetch): Ask =>
  async (address, init) => {
    const url = new URL(address);
    if (url.protocol !== "https:" || url.port !== "" || !ASKED.has(url.hostname)) {
      throw refused(url.hostname);
    }
    return send(address, {
      method: init.method,
      headers: { ...init.headers },
      signal: init.signal,
      ...(init.body === undefined ? {} : { body: init.body }),
      redirect: "error",
    });
  };

/** Whether an address is one of a messenger's own sockets. */
export function messengerSocket<T>(open: (url: string) => T): (url: string) => T {
  return (address) => {
    const url = new URL(address);
    if (
      url.protocol !== "wss:" ||
      url.port !== "" ||
      !LISTENED.some((host) => url.hostname.endsWith(host))
    ) {
      throw refused(url.hostname);
    }
    return open(address);
  };
}
