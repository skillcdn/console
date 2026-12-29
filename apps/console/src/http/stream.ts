import type { Context, MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "./request-context.js";

// The events a stream tells are declared where its route is registered, `tells("...")`, and
// told by those names alone. So they stand in the record of what a release keeps
// (`surface/routes.txt`, ADR-0340), as what a route reads of its query does (`query.ts`): a
// runner and a window listen for an event by its name, and pass over one they do not know.

/** One event as it goes out: its name, its data as text, and the number a stream goes on from. */
export interface ToldEvent<Name extends string> {
  readonly event: Name;
  readonly data: string;
  readonly id?: string;
}

/** A stream that is open. An event beside those declared does not compile. */
export interface OpenStream<Name extends string> {
  readonly tell: (event: ToldEvent<Name>) => Promise<void>;
  /** A line that is no event, which keeps the connection from being taken for dead. */
  readonly beat: () => Promise<void>;
  readonly onAbort: (listener: () => void) => void;
}

/** What a route tells as a stream: `declared` goes ahead of its handler, which answers with `open`. */
export interface ToldStream<Name extends string> {
  readonly declared: MiddlewareHandler<AppEnv>;
  /** Answers with the stream `run` writes; `failed` hears what `run` threw, once the answer has begun. */
  readonly open: (
    c: Context<AppEnv>,
    run: (stream: OpenStream<Name>) => Promise<void>,
    failed: (error: Error) => Promise<void>,
  ) => Response;
}

const DECLARED = new WeakMap<object, readonly string[]>();

export function tells<const Name extends string>(...events: readonly Name[]): ToldStream<Name> {
  const declared: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.set("tells", events);
    await next();
  };
  DECLARED.set(declared, events);
  return {
    declared,
    open: (c, run, failed) => {
      if (c.get("tells") !== events) {
        throw new Error(`${c.req.method} ${c.req.path} opens a stream its route does not declare`);
      }
      // A proxy that buffers would hold the events back; this header asks it not to.
      c.header("x-accel-buffering", "no");
      return streamSSE(
        c,
        (stream) =>
          run({
            tell: async ({ event, data, id }) => {
              await stream.writeSSE({ event, data, ...(id === undefined ? {} : { id }) });
            },
            beat: async () => {
              await stream.write(": ping\n\n");
            },
            onAbort: (listener) => stream.onAbort(listener),
          }),
        failed,
      );
    },
  };
}

/** The events a handler registered on a route declares, for the record; nothing for one that declares none. */
export const eventsDeclaredBy = (handler: object): readonly string[] | undefined =>
  DECLARED.get(handler);
