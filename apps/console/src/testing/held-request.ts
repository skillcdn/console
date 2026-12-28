// A request that is under way for as long as a test wants: let in, and its body not sent yet.

/** What a request held at its body is: whether it was let in, its answer, and what sends the rest. */
export interface HeldRequest {
  /**
   * Resolves once the console reads for the body, which it does after it decided whom the
   * request is made as; or once it answered without it.
   */
  readonly letIn: Promise<unknown>;
  readonly answered: Promise<Response>;
  readonly release: () => void;
}

/**
 * Sends a write whose body goes only when told. It says its length, as a client does: a body
 * with none is read whole for its bound before anyone is asked for. Whoever changes who the
 * caller is waits for `letIn` first, or the request may be decided after that change.
 */
export function heldRequest(
  request: (path: string, init: RequestInit) => Response | Promise<Response>,
  method: string,
  path: string,
  headers: Readonly<Record<string, string>>,
  value: unknown,
): HeldRequest {
  const told = Promise.withResolvers<void>();
  const read = Promise.withResolvers<void>();
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        read.resolve();
        await told.promise;
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const answered = Promise.resolve(
    request(path, {
      method,
      headers: {
        ...headers,
        "content-type": "application/json",
        "content-length": String(bytes.byteLength),
      },
      body,
      duplex: "half",
    } as RequestInit),
  );
  return {
    letIn: Promise.race([read.promise, answered]),
    answered,
    release: () => told.resolve(),
  };
}
