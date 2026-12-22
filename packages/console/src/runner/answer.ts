import { MAX_FILE_BYTES } from "../limits.js";
import { TRANSCRIPT_PICTURE_TYPES } from "../vocabulary.js";
import type { Picture } from "./types.js";

// What a tool of a server answered, as the Model Context Protocol has it: blocks of content. The
// Agent Client Protocol took the same blocks for what a call holds, so the drivers for Codex and
// for an agent behind that protocol read both here.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

const PICTURE_TYPES: ReadonlySet<string> = new Set(TRANSCRIPT_PICTURE_TYPES);
const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/** What was read of an answer: its words, and its pictures, named after the call. */
export interface Answer {
  readonly text: string;
  readonly pictures: readonly Picture[];
}

/** The words and the pictures of blocks of content. */
export function blocksOf(blocks: readonly unknown[], name: string): Answer {
  const texts: string[] = [];
  const pictures: Picture[] = [];
  for (const block of blocks) {
    if (!isObject(block)) {
      continue;
    }
    if (block.type === "text") {
      texts.push(textOf(block.text) ?? "");
    } else if (block.type === "image") {
      const type = textOf(block.mimeType) ?? "";
      const data = textOf(block.data);
      // A picture of a kind a transcript keeps, within the bound on a file; anything else is said and left.
      if (
        data !== undefined &&
        PICTURE_TYPES.has(type) &&
        data.length <= Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4
      ) {
        const bytes = Buffer.from(data, "base64");
        if (bytes.byteLength > 0 && bytes.byteLength <= MAX_FILE_BYTES) {
          pictures.push({
            name: `${name}-${pictures.length + 1}.${EXTENSIONS[type] ?? "png"}`,
            contentType: type,
            bytes,
          });
          continue;
        }
      }
      texts.push("[a picture the transcript does not keep]");
    } else if (block.type === "resource_link") {
      texts.push(textOf(block.uri) ?? "");
    } else if (block.type === "resource" && isObject(block.resource)) {
      texts.push(textOf(block.resource.text) ?? textOf(block.resource.uri) ?? "");
    }
  }
  return { text: texts.filter((text) => text.length > 0).join("\n"), pictures };
}

/**
 * What a tool of a server answered, where a product hands the answer on as it came: under
 * `result`, or by itself. Why a tool did not answer is its words.
 */
export function answerOf(raw: unknown, name: string): Answer {
  if (!isObject(raw)) {
    return { text: "", pictures: [] };
  }
  const { content } = isObject(raw.result) ? raw.result : raw;
  const why = isObject(raw.error) ? [{ type: "text", text: raw.error.message }] : [];
  return blocksOf([...(Array.isArray(content) ? content : []), ...why], name);
}
