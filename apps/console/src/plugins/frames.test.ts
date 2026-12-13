import { describe, expect, it } from "vitest";
import { encodeFrame, FRAME_BYTES_AT_MOST, FrameError, FrameReader, fromHostOf } from "./frames.js";

describe("frames between the console and a plugin's host", () => {
  it("reads values back across any split of the bytes, with what V8 carries that JSON does not", () => {
    const values = [
      { t: "ready" },
      { t: "result", id: "c1", result: { ok: true, value: { bytes: new Uint8Array([1, 2, 3]) } } },
      { t: "log", level: "info", message: "x".repeat(70_000) },
    ];
    const bytes = Buffer.concat(values.map((value) => encodeFrame(value)));
    for (const size of [1, 3, 4, 5, 1024, bytes.length]) {
      const reader = new FrameReader();
      const read: unknown[] = [];
      for (let at = 0; at < bytes.length; at += size) {
        read.push(...reader.push(bytes.subarray(at, at + size)));
      }
      expect(read, String(size)).toEqual(values);
    }
  });

  it("refuses a frame longer than the bound before holding it, and bytes that are no value", () => {
    const long = Buffer.alloc(4);
    long.writeUInt32BE(FRAME_BYTES_AT_MOST + 1);
    expect(() => new FrameReader().push(long)).toThrow(FrameError);
    expect(() => new FrameReader().push(Buffer.from([0, 0, 0, 3, 1, 2, 3]))).toThrow(FrameError);
    expect(() => new FrameReader(10).push(encodeFrame("x".repeat(20)))).toThrow(FrameError);
  });

  it("takes from a host only what has the shape of a host's message", () => {
    expect(fromHostOf({ t: "ready", plugin: "other" })).toEqual({ t: "ready" });
    expect(
      fromHostOf({
        t: "ctx",
        id: "c1:1",
        callId: "c1",
        member: "records",
        method: "list",
        args: [],
      }),
    ).toMatchObject({ t: "ctx" });
    expect(fromHostOf({ t: "log", level: "info", message: "hi" })).toMatchObject({ t: "log" });
    expect(
      fromHostOf({
        t: "result",
        id: "c1",
        result: { ok: false, error: { code: "a", message: "b" } },
      }),
    ).toMatchObject({ t: "result" });
    for (const value of [
      null,
      "ready",
      [],
      { t: "call" },
      { t: "ctx", id: "c1:1", callId: 1, member: "records", method: "list", args: [] },
      { t: "ctx", id: "c1:1", callId: "c1", member: "records", method: "list", args: "no" },
      { t: "log", level: "fatal", message: "hi" },
      { t: "log", level: "info", message: "hi", fields: [] },
      { t: "result", id: "c1", result: { ok: false } },
      { t: "loaded", reply: { ok: true } },
      { t: "thread", event: "started", reason: "x" },
    ]) {
      expect(fromHostOf(value), JSON.stringify(value)).toBeUndefined();
    }
  });
});
