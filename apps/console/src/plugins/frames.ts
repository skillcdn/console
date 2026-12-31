// How the parent and a plugin host speak (ADR-0238): over two pipes, the parent's to the host's
// standard input and the host's to its fourth descriptor, in frames of a length and a value in
// the serialization of V8, the one Node's own channel uses, so that what crosses is what crossed
// before. Not Node's channel: its parser runs in the parent on bytes a plugin's thread can write
// into its host's descriptors, and throws out of the parent's event loop on a frame it cannot
// read and holds whatever length a frame claims. Here a frame is read under a bound and in a
// `try`, and what is not one ends the host that sent it, and only it. A frame's bytes bound what
// is read, not what a value comes to: a sparse array of a length in the thousands of millions, or
// objects that share one reference forty levels deep, are a few bytes of V8's and take the
// parent's memory or its event loop once spread, copied or written as JSON. So every value is
// walked under a bound before anything uses it, counting each place a value stands, a shared
// reference and a cycle each time they are met, and one over it is no message.
import { deserialize, serialize } from "node:v8";
import type { FromHost } from "./protocol.js";
import {
  ANSWER_BYTES_AT_MOST,
  CALL_BYTES_AT_MOST,
  LOAD_FAILURES,
  MESSAGE_BYTES_AT_MOST,
  THREAD_ENDS,
} from "./protocol.js";

/** The length of a frame's length. */
const HEAD_BYTES = 4;

/**
 * The bytes one frame may hold: the longest of twice the bound of a message, which is measured as
 * JSON, the longest answer the console hands a plugin whole, a file or an outbound answer
 * (ADR-0266), and the bytes a call on `ctx` carries, a request's body (ADR-0284); and a mebibyte,
 * since V8 writes some values longer than JSON does and an answer or a call carries its name or
 * its headers beside its bytes. A frame longer than this is no message of the console's, and the
 * host writes none: a call or an answer that no frame holds is refused in its place.
 */
export const FRAME_BYTES_AT_MOST =
  Math.max(2 * MESSAGE_BYTES_AT_MOST, ANSWER_BYTES_AT_MOST, CALL_BYTES_AT_MOST) + 1024 * 1024;

/** The places a value may stand in one message, each element, entry and key counted where it is met. */
export const VALUE_PLACES_AT_MOST = 1_000_000;
/** How deep a value may nest. */
export const VALUE_DEPTH_AT_MOST = 256;
/**
 * What a value may come to, in characters of its strings and keys and bytes of its binary
 * parts, counted at every place they stand: twice what a frame holds, so that a value read
 * from one frame is bounded however it shares its parts.
 */
export const VALUE_SIZE_AT_MOST = 2 * FRAME_BYTES_AT_MOST;

/**
 * What a value comes to, in characters and bytes counted at every place they stand, or nothing
 * when it is over a bound or holds what no message of a host's holds: a function, a symbol, an
 * object of a class V8 does not serialize, an array or a map longer than the places left. The
 * kinds V8 reads back are the ones taken: plain objects and arrays, maps and sets, dates,
 * regular expressions, errors, binary buffers and views, and primitives, boxed or not.
 */
export function sizeOfValue(value: unknown): number | undefined {
  let places = 0;
  let size = 0;
  const walk = (current: unknown, depth: number): boolean => {
    places += 1;
    if (places > VALUE_PLACES_AT_MOST || depth > VALUE_DEPTH_AT_MOST || size > VALUE_SIZE_AT_MOST) {
      return false;
    }
    switch (typeof current) {
      case "string":
        size += current.length;
        return true;
      case "number":
      case "boolean":
      case "undefined":
      case "bigint":
        size += 8;
        return true;
      case "object":
        break;
      default:
        return false;
    }
    if (current === null) {
      size += 4;
      return true;
    }
    const left = VALUE_PLACES_AT_MOST - places;
    if (Array.isArray(current)) {
      // The length first: a sparse array claims what it does not hold.
      if (current.length > left) {
        return false;
      }
      for (let index = 0; index < current.length; index += 1) {
        if (!walk(current[index], depth + 1)) {
          return false;
        }
      }
      return true;
    }
    if (ArrayBuffer.isView(current) || current instanceof ArrayBuffer) {
      size += current.byteLength;
      return true;
    }
    if (current instanceof Date) {
      size += 8;
      return true;
    }
    if (current instanceof RegExp) {
      size += current.source.length;
      return true;
    }
    if (current instanceof String) {
      size += current.length;
      return true;
    }
    if (current instanceof Number || current instanceof Boolean || current instanceof BigInt) {
      size += 8;
      return true;
    }
    if (current instanceof Map) {
      if (current.size * 2 > left) {
        return false;
      }
      for (const [key, entry] of current) {
        if (!walk(key, depth + 1) || !walk(entry, depth + 1)) {
          return false;
        }
      }
      return true;
    }
    if (current instanceof Set) {
      if (current.size > left) {
        return false;
      }
      for (const entry of current) {
        if (!walk(entry, depth + 1)) {
          return false;
        }
      }
      return true;
    }
    if (current instanceof Error) {
      size += String(current.message).length + String(current.stack ?? "").length;
      return current.cause === undefined || walk(current.cause, depth + 1);
    }
    const prototype: unknown = Object.getPrototypeOf(current);
    if (prototype !== Object.prototype && prototype !== null) {
      return false;
    }
    const keys = Object.keys(current);
    if (keys.length > left) {
      return false;
    }
    for (const key of keys) {
      size += key.length;
      if (!walk((current as Record<string, unknown>)[key], depth + 1)) {
        return false;
      }
    }
    return true;
  };
  return walk(value, 0) && size <= VALUE_SIZE_AT_MOST ? size : undefined;
}

/** How much of the message of a line a plugin logs is kept, in characters, and of what it failed with. */
export const LOG_MESSAGE_CHARS_AT_MOST = 2_000;
/** What the fields of a line a plugin logs may come to; past it the line is kept without them. */
const LOG_FIELDS_SIZE_AT_MOST = 16 * 1024;

/** The beginning of what a plugin says, as much as a line keeps of it. */
export const beginningOf = (words: string): string =>
  words.length > LOG_MESSAGE_CHARS_AT_MOST
    ? `${words.slice(0, LOG_MESSAGE_CHARS_AT_MOST)}…`
    : words;

/**
 * What is kept of a line a plugin logs: its message cut, and fields that come to more than a
 * line holds, or are none, left out. The thread cuts every line as it hands it over, so that none
 * waits anywhere as long as the plugin made it, and the parent cuts what it reads once more: a
 * plugin's code can post to its host, and write past it, by itself. The host does not cut: what is
 * posted to it that no frame holds it leaves out, and anything shorter is the parent's to cut.
 */
export function lineKept(
  message: string,
  fields: unknown,
): { readonly message: string; readonly fields: Readonly<Record<string, unknown>> } {
  const kept = fields ?? {};
  const size = isRecord(kept) ? sizeOfValue(kept) : undefined;
  return {
    message: beginningOf(message),
    fields:
      isRecord(kept) && size !== undefined && size <= LOG_FIELDS_SIZE_AT_MOST
        ? kept
        : { fieldsLeftOut: true },
  };
}

/** The arguments a call on `ctx` may carry: no method of it takes more. */
export const CONTEXT_ARGS_AT_MOST = 32;

/** A frame that cannot be one: too long, or bytes V8 does not read as a value. */
export class FrameError extends Error {
  override readonly name = "FrameError";
}

/** A value as one frame. */
export function encodeFrame(value: unknown): Buffer {
  const body = serialize(value);
  const head = Buffer.allocUnsafe(HEAD_BYTES);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

/**
 * A value as one frame, or nothing where the frame would be longer than its reader takes: a host
 * that reads a frame over the bound ends (ADR-0238), so the console writes none (ADR-0266).
 */
export function frameWithin(
  value: unknown,
  bytesAtMost: number = FRAME_BYTES_AT_MOST,
): Buffer | undefined {
  const frame = encodeFrame(value);
  return frame.length - HEAD_BYTES > bytesAtMost ? undefined : frame;
}

/** Reads frames out of a stream's chunks, holding no more than one frame's worth at a time. */
export class FrameReader {
  private chunks: Buffer[] = [];
  private held = 0;
  /** The bytes the frame under way takes with its length, once its length is read. */
  private needed: number | undefined;
  private readonly bytesAtMost: number;

  constructor(bytesAtMost: number = FRAME_BYTES_AT_MOST) {
    this.bytesAtMost = bytesAtMost;
  }

  /** The values the chunk completes, in order. Throws a `FrameError` for what is no frame. */
  push(chunk: Buffer): unknown[] {
    this.chunks.push(chunk);
    this.held += chunk.length;
    const values: unknown[] = [];
    while (this.held >= HEAD_BYTES) {
      if (this.needed === undefined) {
        const first = this.chunks[0];
        const head =
          first !== undefined && first.length >= HEAD_BYTES ? first : Buffer.concat(this.chunks);
        const length = head.readUInt32BE(0);
        if (length > this.bytesAtMost) {
          throw new FrameError(`a frame of ${length} bytes is over ${this.bytesAtMost}`);
        }
        this.needed = HEAD_BYTES + length;
      }
      if (this.held < this.needed) {
        break;
      }
      // Joined once, when the frame is whole: a long frame arrives in many chunks.
      const buffer =
        this.chunks.length === 1 ? (this.chunks[0] as Buffer) : Buffer.concat(this.chunks);
      const body = buffer.subarray(HEAD_BYTES, this.needed);
      const rest = buffer.subarray(this.needed);
      this.chunks = rest.length > 0 ? [rest] : [];
      this.held = rest.length;
      this.needed = undefined;
      try {
        values.push(deserialize(body));
      } catch (error) {
        throw new FrameError(
          `a frame could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return values;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === "string";

/** Whether a value is an error as it crosses: a code and a message. */
const isWireError = (value: unknown): boolean =>
  isRecord(value) && isString(value.code) && isString(value.message);

const isLoadReply = (value: unknown): boolean =>
  isRecord(value) &&
  (value.ok === true
    ? isRecord(value.description)
    : value.ok === false &&
      isString(value.error) &&
      Array.isArray(value.problems) &&
      value.problems.every(isString) &&
      (value.why === undefined || LOAD_FAILURES.some((why) => why === value.why)));

const isCallResult = (value: unknown): boolean =>
  isRecord(value) &&
  (value.ok === true ? "value" in value : value.ok === false && isWireError(value.error));

/**
 * A value read from a host, as a message of a host, or nothing when it is none: the parent acts
 * only on what has the shape of one, and a host that sends anything else is ended.
 */
export function fromHostOf(value: unknown): FromHost | undefined {
  if (!isRecord(value) || sizeOfValue(value) === undefined) {
    return undefined;
  }
  switch (value.t) {
    case "ready":
      return { t: "ready" };
    case "loaded":
      return isLoadReply(value.reply) ? (value as unknown as FromHost) : undefined;
    case "result":
      return isString(value.id) && isCallResult(value.result)
        ? (value as unknown as FromHost)
        : undefined;
    case "ctx":
      return isString(value.id) &&
        isString(value.callId) &&
        isString(value.member) &&
        isString(value.method) &&
        Array.isArray(value.args) &&
        value.args.length <= CONTEXT_ARGS_AT_MOST
        ? (value as unknown as FromHost)
        : undefined;
    case "log":
      return (value.level === "info" || value.level === "warn" || value.level === "error") &&
        isString(value.message) &&
        (value.fields === undefined || isRecord(value.fields))
        ? (value as unknown as FromHost)
        : undefined;
    case "ended":
      return THREAD_ENDS.some((why) => why === value.why) &&
        isString(value.reason) &&
        (value.late === undefined || isString(value.late))
        ? (value as unknown as FromHost)
        : undefined;
    default:
      return undefined;
  }
}
