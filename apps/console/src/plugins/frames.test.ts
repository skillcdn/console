import { deserialize, serialize } from "node:v8";
import { MAX_FILE_BYTES } from "@skillcdn/console/api";
import {
  MAX_PLUGIN_MESSAGE_BYTES,
  MAX_PLUGIN_OUTBOUND_BYTES,
  PLUGIN_LOG_LINES_PER_MINUTE,
} from "@skillcdn/console/plugin";
import { describe, expect, it } from "vitest";
import {
  CONTEXT_ARGS_AT_MOST,
  encodeFrame,
  FRAME_BYTES_AT_MOST,
  FrameError,
  FrameReader,
  frameWithin,
  fromHostOf,
  LOG_MESSAGE_CHARS_AT_MOST,
  lineKept,
  sizeOfValue,
  VALUE_PLACES_AT_MOST,
} from "./frames.js";
import {
  ANSWER_BYTES_AT_MOST,
  CALL_BYTES_AT_MOST,
  LOG_LINES_A_MINUTE,
  MESSAGE_BYTES_AT_MOST,
  tooLarge,
  weigh,
} from "./protocol.js";

/** A value as the parent reads it back from a host's frame. */
const across = (value: unknown): unknown => deserialize(serialize(value));

/** Objects that share one reference `levels` deep: a few hundred bytes, 2^levels leaves spread. */
function shared(levels: number): unknown {
  let value: unknown = { leaf: "x" };
  for (let level = 0; level < levels; level += 1) {
    value = { a: value, b: value };
  }
  return value;
}

/** An array that claims a length it does not hold. */
function sparse(length: number): unknown[] {
  const value: unknown[] = [];
  value.length = length;
  return value;
}

describe("a line a plugin logs", () => {
  it("is kept as it is within its bounds, and cut once however often it is asked", () => {
    expect(lineKept("read", { rows: 3 })).toEqual({ message: "read", fields: { rows: 3 } });
    expect(lineKept("read", undefined)).toEqual({ message: "read", fields: {} });
    const cut = lineKept("x".repeat(1024 * 1024), { page: "y".repeat(20_000) });
    expect(cut.message).toHaveLength(LOG_MESSAGE_CHARS_AT_MOST + 1);
    expect(cut.fields).toEqual({ fieldsLeftOut: true });
    expect(lineKept(cut.message, cut.fields)).toEqual(cut);
  });

  it("is kept without fields that are none, and those the parent takes for none of a host's messages", () => {
    for (const fields of ["a text", 7, ["a", "list"], shared(40), sparse(2 ** 31)]) {
      const kept = lineKept("read", fields);
      expect(kept.fields).toEqual({ fieldsLeftOut: true });
      expect(fromHostOf({ t: "log", level: "info", ...kept })).toBeDefined();
    }
  });

  it("is one of as many a minute as the package says", () => {
    expect(LOG_LINES_A_MINUTE).toBe(PLUGIN_LOG_LINES_PER_MINUTE);
  });
});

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
    expect(fromHostOf({ t: "ended", why: "memory", reason: "x" })).toMatchObject({ t: "ended" });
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
      { t: "ended", why: "forged", reason: "x" },
      { t: "ended", why: "memory" },
      { t: "ended", why: "time", reason: "x", late: 7 },
    ]) {
      expect(fromHostOf(value), JSON.stringify(value)).toBeUndefined();
    }
  });

  it("measures a value at every place it stands, and refuses one that spreads past the bound", () => {
    // What a message holds, binary parts and the kinds V8 carries among it, is measured.
    expect(
      sizeOfValue(
        across({ text: "abc", bytes: new Uint8Array(10), when: new Date(0), list: [1, "de"] }),
      ),
    ).toBeGreaterThan(0);
    expect(sizeOfValue(across(new Map([["k", new Set([1, 2])]])))).toBeGreaterThan(0);
    // A few hundred bytes of V8's that spread to 2^40 places, a cycle, a sparse array, depth.
    const dag = across(shared(40));
    expect(serialize(dag).length).toBeLessThan(2_000);
    const started = Date.now();
    expect(sizeOfValue(dag)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(10_000);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(sizeOfValue(across(cycle))).toBeUndefined();
    expect(sizeOfValue(across(sparse(2 ** 32 - 1)))).toBeUndefined();
    expect(sizeOfValue(across(sparse(VALUE_PLACES_AT_MOST + 1)))).toBeUndefined();
    let deep: unknown = 1;
    for (let level = 0; level < 300; level += 1) {
      deep = [deep];
    }
    expect(sizeOfValue(across(deep))).toBeUndefined();
    // What no host sends: a function or an object of a class.
    expect(sizeOfValue(() => 1)).toBeUndefined();
    expect(sizeOfValue(new (class Thing {})())).toBeUndefined();
  });

  it("takes no message whose value spreads past the bound, nor a call on ctx with more arguments than any method takes", () => {
    expect(
      fromHostOf(
        across({
          t: "ctx",
          id: "x1",
          callId: "c1",
          member: "records",
          method: "get",
          args: sparse(2 ** 32 - 1),
        }),
      ),
    ).toBeUndefined();
    expect(
      fromHostOf(across({ t: "log", level: "warn", message: "m", fields: shared(40) })),
    ).toBeUndefined();
    expect(
      fromHostOf(across({ t: "result", id: "c1", result: { ok: true, value: shared(40) } })),
    ).toBeUndefined();
    const args = (count: number) =>
      across({
        t: "ctx",
        id: "x1",
        callId: "c1",
        member: "records",
        method: "get",
        args: Array.from({ length: count }, () => 1),
      });
    expect(fromHostOf(args(CONTEXT_ARGS_AT_MOST))).toBeDefined();
    expect(fromHostOf(args(CONTEXT_ARGS_AT_MOST + 1))).toBeUndefined();
  });
});

describe("what a frame holds of the console's answers (ADR-0266)", () => {
  it("follows the package's bounds: a message, and the longest answer handed over whole", () => {
    expect(MESSAGE_BYTES_AT_MOST).toBe(MAX_PLUGIN_MESSAGE_BYTES);
    expect(ANSWER_BYTES_AT_MOST).toBe(Math.max(MAX_FILE_BYTES, MAX_PLUGIN_OUTBOUND_BYTES));
    expect(FRAME_BYTES_AT_MOST).toBeGreaterThan(ANSWER_BYTES_AT_MOST);
    // A request's body is as long as an answer of one may be (ADR-0284).
    expect(CALL_BYTES_AT_MOST).toBe(MAX_PLUGIN_OUTBOUND_BYTES);
    expect(FRAME_BYTES_AT_MOST).toBeGreaterThan(CALL_BYTES_AT_MOST);
  });

  it("holds a call on ctx with a body of the longest a request's may be (ADR-0284)", () => {
    const call = {
      t: "ctx",
      id: "call:1:1",
      callId: "call:1",
      member: "fetch",
      method: "fetch",
      args: [
        "https://files.example.test/upload/v1/abcdefghijklmnopqrstuvwxyz0123456789",
        {
          method: "POST",
          headers: { "content-type": "image/png", "x-request-id": "0".repeat(64) },
          body: new Uint8Array(CALL_BYTES_AT_MOST),
          secret: { name: "botToken", as: "bearer" },
        },
      ],
    };
    expect(tooLarge(call.args, "the arguments", CALL_BYTES_AT_MOST)).toBeUndefined();
    const frame = frameWithin(call);
    expect(frame === undefined ? [] : new FrameReader().push(frame)).toHaveLength(1);
  });

  it("holds a file and an outbound answer of the longest the console promises, and is not written past its bound", () => {
    const answers = [
      {
        id: "f",
        name: "whole.bin",
        contentType: "application/octet-stream",
        size: MAX_FILE_BYTES,
        sha256: "0".repeat(64),
        bytes: new Uint8Array(MAX_FILE_BYTES),
      },
      {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
        bytes: new Uint8Array(MAX_PLUGIN_OUTBOUND_BYTES),
      },
    ];
    for (const value of answers) {
      const frame = frameWithin({ t: "ctx-result", id: "call:1", ok: true, value });
      // The host reads it as one message, under the same bound.
      expect(frame === undefined ? [] : new FrameReader().push(frame)).toHaveLength(1);
    }
    const over = { bytes: new Uint8Array(FRAME_BYTES_AT_MOST) };
    expect(frameWithin({ t: "ctx-result", id: "call:1", ok: true, value: over })).toBeUndefined();
    // A bound of its own, as a reader may be given one.
    expect(frameWithin("abcdef", 4)).toBeUndefined();
    expect(frameWithin("ab", 16)).toBeDefined();
  });
});

describe("what a value weighs as it crosses (ADR-0284)", () => {
  it("counts a binary part by its bytes, wherever it stands and whatever its kind", () => {
    const bytes = new Uint8Array(1000).fill(255);
    expect(weigh(bytes)).toEqual({ json: 1, binary: 1000 });
    expect(weigh({ body: bytes, name: "a" })).toEqual({
      json: JSON.stringify({ body: 0, name: "a" }).length,
      binary: 1000,
    });
    // A Buffer's toJSON would spell it as a list of numbers.
    expect(weigh([Buffer.alloc(10), new DataView(new ArrayBuffer(3)), new ArrayBuffer(4)])).toEqual(
      {
        json: 7,
        binary: 17,
      },
    );
    // A view counts the bytes it shows, not the buffer under it, as V8 writes it.
    expect(weigh(new Uint8Array(new ArrayBuffer(64), 8, 4))?.binary).toBe(4);
    expect(weigh({ text: "é" })).toEqual({ json: Buffer.byteLength('{"text":"é"}'), binary: 0 });
    expect(weigh(1n)).toBeUndefined();
  });

  it("holds a call's bytes beside its JSON, and an answer's bytes with it", () => {
    const mebibyte = new Uint8Array(1024 * 1024);
    // As JSON a mebibyte was over twelve: refused.
    expect(JSON.stringify(mebibyte).length).toBeGreaterThan(MESSAGE_BYTES_AT_MOST);
    expect(tooLarge(["https://a.test/", { body: mebibyte }], "a call", CALL_BYTES_AT_MOST)).toBe(
      undefined,
    );
    expect(
      tooLarge([{ body: new Uint8Array(CALL_BYTES_AT_MOST + 1) }], "a call", CALL_BYTES_AT_MOST),
    ).toEqual({
      code: "plugin.too_many",
      message: `the bytes of a call are over ${CALL_BYTES_AT_MOST}`,
    });
    expect(
      tooLarge(["x".repeat(MESSAGE_BYTES_AT_MOST)], "a call", CALL_BYTES_AT_MOST),
    ).toMatchObject({ code: "plugin.too_many" });
    // An answer: a file of an export counts with its JSON within a message.
    expect(tooLarge({ file: { name: "a", type: "b", bytes: mebibyte } }, "the answer")).toBe(
      undefined,
    );
    expect(
      tooLarge({ file: { bytes: new Uint8Array(MESSAGE_BYTES_AT_MOST) } }, "the answer"),
    ).toEqual({
      code: "plugin.too_many",
      message: `the answer is over ${MESSAGE_BYTES_AT_MOST} bytes`,
    });
    expect(tooLarge({ a: 1n }, "the answer")).toMatchObject({ code: "plugin.failed" });
  });
});
