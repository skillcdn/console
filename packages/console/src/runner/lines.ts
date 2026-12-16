import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

// The one way a stream is read a line at a time, by the command and by what it started.

/**
 * A stream a line at a time, every line kept from the moment this is made until it is read,
 * and the way to let go of it. A reader of node:readline lets go of every line that comes before
 * it is iterated: in 0.7.2 the relay of the agent's browser lost the first line its product
 * wrote, which came while the browser's home was made ready, and the browser never answered.
 * Iterated here at once, it holds them, pausing the stream where many wait.
 */
export function linesOf(input: Readable): { readonly lines: AsyncIterable<string>; close(): void } {
  const reader = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  const held = reader[Symbol.asyncIterator]();
  return {
    lines: { [Symbol.asyncIterator]: () => held },
    close: () => reader.close(),
  };
}
