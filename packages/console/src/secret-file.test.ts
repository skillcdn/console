import { describe, expect, it } from "vitest";
import { MAX_AGENT_SECRET_BYTES } from "./limits.js";
import { MAX_SECRET_FILE_BYTES, secretOfFile, secretOfText } from "./secret-file.js";

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A text as UTF-16, little end first or big end first, with the mark it begins with. */
function utf16(text: string, little: boolean): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xfeff, little);
  for (let at = 0; at < text.length; at += 1) {
    view.setUint16(2 + at * 2, text.charCodeAt(at), little);
  }
  return bytes;
}

describe("a file as a secret's value (ADR-0184)", () => {
  it("takes a file's text whole, but for the one newline it ends with", () => {
    expect(secretOfText("abc\n")).toBe("abc");
    expect(secretOfText("abc\r\n")).toBe("abc");
    expect(secretOfText("abc\n\n")).toBe("abc\n");
    expect(secretOfText("abc")).toBe("abc");
    // A file of several lines, as a .env is, keeps every line and what stands between them.
    const env = "API_URL=https://example.test\nAPI_KEY=not-a-real-key\n\n# a note\tkept\n";
    expect(secretOfFile(bytesOf(env))).toEqual({ value: env.slice(0, -1) });
    expect(secretOfFile(bytesOf("one\r\ntwo\r\n"))).toEqual({ value: "one\r\ntwo" });
  });

  it("reads the text by the mark its bytes begin with", () => {
    const withMark = new Uint8Array([0xef, 0xbb, 0xbf, ...bytesOf("KEY=value\n")]);
    expect(secretOfFile(withMark)).toEqual({ value: "KEY=value" });
    const korean = `NAME=${String.fromCodePoint(0xac00, 0xb098)}\n`;
    expect(secretOfFile(bytesOf(korean))).toEqual({ value: korean.slice(0, -1) });
    expect(secretOfFile(utf16(korean, true))).toEqual({ value: korean.slice(0, -1) });
    expect(secretOfFile(utf16(korean, false))).toEqual({ value: korean.slice(0, -1) });
  });

  it("refuses what is no text", () => {
    // A picture's first bytes, a key in a binary form, a text with a character that is none.
    expect(secretOfFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({
      refused: "not_text",
    });
    expect(secretOfFile(new Uint8Array([0x30, 0x82, 0x04, 0xa4, 0x02, 0x01, 0x00]))).toEqual({
      refused: "not_text",
    });
    expect(secretOfFile(new Uint8Array([0x61, 0x00, 0x62]))).toEqual({ refused: "not_text" });
    expect(secretOfFile(bytesOf(`a${String.fromCodePoint(0x1b)}[31m`))).toEqual({
      refused: "not_text",
    });
    expect(secretOfFile(bytesOf(`a${String.fromCodePoint(0x7f)}`))).toEqual({
      refused: "not_text",
    });
    // Bytes cut in the middle of a character, and a mark that promises two bytes a character
    // before an odd count of them.
    expect(secretOfFile(new Uint8Array([0x61, 0xea, 0xb0]))).toEqual({ refused: "not_text" });
    expect(secretOfFile(new Uint8Array([0xff, 0xfe, 0x61]))).toEqual({ refused: "not_text" });
    // A lone half of a pair, which is no character.
    expect(secretOfFile(new Uint8Array([0xff, 0xfe, 0x00, 0xd8]))).toEqual({ refused: "not_text" });
  });

  it("refuses a file with nothing in it", () => {
    expect(secretOfFile(new Uint8Array())).toEqual({ refused: "empty" });
    expect(secretOfFile(bytesOf("\n"))).toEqual({ refused: "empty" });
    expect(secretOfFile(new Uint8Array([0xef, 0xbb, 0xbf]))).toEqual({ refused: "empty" });
    // Blank lines are a text: the console keeps what it was given.
    expect(secretOfFile(bytesOf("\n\n"))).toEqual({ value: "\n" });
  });

  it("bounds the value in the bytes the console counts, and never reads a file past twice that", () => {
    const fits = "x".repeat(MAX_AGENT_SECRET_BYTES);
    expect(secretOfFile(bytesOf(`${fits}\n`))).toEqual({ value: fits });
    expect(secretOfFile(bytesOf(`${fits}y`))).toEqual({ refused: "too_large" });
    // Three bytes a character in UTF-8: a file within what is read whose text is past the bound.
    const wide = String.fromCodePoint(0xac00).repeat(MAX_AGENT_SECRET_BYTES / 2);
    expect(utf16(wide, true).byteLength).toBeLessThanOrEqual(MAX_SECRET_FILE_BYTES);
    expect(secretOfFile(utf16(wide, true))).toEqual({ refused: "too_large" });
    // Two bytes a character in the file, one in the value: it fits to the byte.
    expect(secretOfFile(utf16(fits, true))).toEqual({ value: fits });
    expect(secretOfFile(new Uint8Array(MAX_SECRET_FILE_BYTES + 1))).toEqual({
      refused: "too_large",
    });
    // What a refusal says is why, and nothing of the file.
    expect(JSON.stringify(secretOfFile(bytesOf(`${fits}SECRET`)))).not.toContain("SECRET");
  });
});
