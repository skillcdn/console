// How the parent and a plugin host speak (ADR-0238): over two pipes, the parent's to the host's
// standard input and the host's to its fourth descriptor, in frames of a length and a value in
// the serialization of V8, the one Node's own channel uses, so that what crosses is what crossed
// before. Not Node's channel: its parser runs in the parent on bytes a plugin's thread can write
// into its host's descriptors, and throws out of the parent's event loop on a frame it cannot
// read and holds whatever length a frame claims. Here a frame is read under a bound and in a
// `try`, and what is not one ends the host that sent it, and only it.
import { deserialize, serialize } from "node:v8";
import type { FromHost } from "./protocol.js";
import { MESSAGE_BYTES_AT_MOST } from "./protocol.js";

/** The length of a frame's length. */
const HEAD_BYTES = 4;

/**
 * The bytes one frame may hold: twice the bound of a message, which is measured as JSON, and a
 * mebibyte, since V8 writes some values longer than JSON does. A frame longer than this is no
 * message of the console's.
 */
export const FRAME_BYTES_AT_MOST = 2 * MESSAGE_BYTES_AT_MOST + 1024 * 1024;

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
    : value.ok === false && isString(value.error) && Array.isArray(value.problems));

const isCallResult = (value: unknown): boolean =>
  isRecord(value) &&
  (value.ok === true ? "value" in value : value.ok === false && isWireError(value.error));

/**
 * A value read from a host, as a message of a host, or nothing when it is none: the parent acts
 * only on what has the shape of one, and a host that sends anything else is ended.
 */
export function fromHostOf(value: unknown): FromHost | undefined {
  if (!isRecord(value)) {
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
        Array.isArray(value.args)
        ? (value as unknown as FromHost)
        : undefined;
    case "log":
      return (value.level === "info" || value.level === "warn" || value.level === "error") &&
        isString(value.message) &&
        (value.fields === undefined || isRecord(value.fields))
        ? (value as unknown as FromHost)
        : undefined;
    case "thread":
      return value.event === "ended" && isString(value.reason)
        ? (value as unknown as FromHost)
        : undefined;
    default:
      return undefined;
  }
}
