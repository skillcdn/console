import { MAX_AGENT_SECRET_BYTES } from "./limits.js";

// A file as the value of an agent account's secret (ADR-0087, ADR-0184): the command takes one
// with --file, and the pages take one a person chose, a `.env` of several lines among them. What
// a file comes to as a value is said here once, for both: its text whole, but for the one
// newline a file ends with. The pages read a file a person chose as bytes, so they also say
// here what is no value at all: what is no text, what is empty, what is longer than a value
// may be. A file's text is a secret from the moment it is read: nothing here says any of it back.

/** Why a file a person chose is not taken as a secret's value. */
export type SecretFileRefusal = "too_large" | "not_text" | "empty";

/**
 * The most a file may be for its text to be read at all, in bytes: twice a value's bound, for a
 * text written two bytes a character, and the mark of its encoding with the newline it ends on.
 * A larger file is refused by its size, unread.
 */
export const MAX_SECRET_FILE_BYTES = 2 * MAX_AGENT_SECRET_BYTES + 4;

/** A file's text as a secret's value: whole, but for the one newline a file ends with. */
export function secretOfText(text: string): string {
  return text.replace(/\r?\n$/, "");
}

/** Whether a character is one a text does not hold: a control other than a tab and the ends of a line. */
const isControl = (code: number): boolean =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f;

/** The text the bytes are, by the mark they begin with: UTF-8 unless they say otherwise. Nothing where they are no text. */
function textOf(bytes: Uint8Array): string | undefined {
  const [first, second] = bytes;
  const encoding =
    first === 0xff && second === 0xfe
      ? "utf-16le"
      : first === 0xfe && second === 0xff
        ? "utf-16be"
        : "utf-8";
  let text: string;
  try {
    // The decoder takes the mark off, and refuses bytes that are no text in the encoding.
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  for (let at = 0; at < text.length; at += 1) {
    if (isControl(text.charCodeAt(at))) {
      return undefined;
    }
  }
  return text;
}

/**
 * The value a chosen file's bytes are, or why they are none: a file larger than is read at all,
 * bytes that are no text, a file with nothing in it, and a text longer than a value may be, in
 * the bytes the console counts it in (UTF-8).
 */
export function secretOfFile(
  bytes: Uint8Array,
): { readonly value: string } | { readonly refused: SecretFileRefusal } {
  if (bytes.byteLength > MAX_SECRET_FILE_BYTES) {
    return { refused: "too_large" };
  }
  const text = textOf(bytes);
  if (text === undefined) {
    return { refused: "not_text" };
  }
  const value = secretOfText(text);
  if (value.length === 0) {
    return { refused: "empty" };
  }
  if (new TextEncoder().encode(value).byteLength > MAX_AGENT_SECRET_BYTES) {
    return { refused: "too_large" };
  }
  return { value };
}
