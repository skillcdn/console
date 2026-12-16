import { PassThrough } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { linesOf } from "./lines.js";

// A stream read a line at a time keeps every line from the moment its reader is made: what
// writes to the command, or a program the command started, writes at once, before whoever
// reads it may be there.

/** Every line of a reader, read to its end. */
async function all(lines: AsyncIterable<string>): Promise<string[]> {
  const read: string[] = [];
  for await (const line of lines) {
    read.push(line);
  }
  return read;
}

describe("linesOf", () => {
  it("keeps the lines that came before anyone read them, and those after", async () => {
    const input = new PassThrough();
    const reader = linesOf(input);
    input.write('{"jsonrpc":"2.0","id":0,"method":"initialize"}\n');
    // As the relay waits for the browser's home before it reads.
    await wait(30);
    input.write("second\r\n");
    input.end("last without an end");
    expect(await all(reader.lines)).toEqual([
      '{"jsonrpc":"2.0","id":0,"method":"initialize"}',
      "second",
      "last without an end",
    ]);
  });

  it("keeps what came where the input ended before it was read", async () => {
    const input = new PassThrough();
    const reader = linesOf(input);
    input.end("one\ntwo\n");
    await wait(30);
    expect(await all(reader.lines)).toEqual(["one", "two"]);
  });

  it("ends what reads it when it is let go", async () => {
    const input = new PassThrough();
    const reader = linesOf(input);
    input.write("held\n");
    await wait(10);
    const read = all(reader.lines);
    await wait(10);
    reader.close();
    expect(await read).toEqual(["held"]);
  });
});
