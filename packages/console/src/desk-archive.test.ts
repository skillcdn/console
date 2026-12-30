import { crc32 as checked } from "node:zlib";
import { describe, expect, it } from "vitest";
import { archiveOf } from "./desk-archive.js";

// The archive of a desk's files (ADR-0393), read back as a reader of the format does: from its
// end to its directory, and from there to each file.

function read(archive: Uint8Array): Map<string, string> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const end = archive.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const files = new Map<string, string>();
  let at = view.getUint32(end + 16, true);
  expect(at + view.getUint32(end + 12, true)).toBe(end);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const [crc, stored, size] = [16, 20, 24].map((by) => view.getUint32(at + by, true));
    const length = view.getUint16(at + 28, true);
    const name = decoder.decode(archive.subarray(at + 46, at + 46 + length));
    const header = view.getUint32(at + 42, true);
    expect(view.getUint32(header, true)).toBe(0x04034b50);
    // The header says the same of the file as the directory does.
    expect([14, 18, 22].map((by) => view.getUint32(header + by, true))).toEqual([
      crc,
      stored,
      size,
    ]);
    const from = header + 30 + view.getUint16(header + 26, true);
    const body = archive.subarray(from, from + (size ?? 0));
    expect(checked(body)).toBe(crc);
    files.set(name, decoder.decode(body));
    at += 46 + length;
  }
  expect(at).toBe(end);
  return files;
}

describe("the files of a desk as one archive", () => {
  it("holds every file by its path, as it was written", () => {
    const files = new Map([
      ["README.md", "# 데스크\n"],
      [".claude/settings.json", "{}\n"],
      ["empty", ""],
    ]);
    expect([...read(archiveOf(files))]).toEqual([...files]);
  });

  it("is the same for the same files", () => {
    const files = new Map([["AGENTS.md", "x\n"]]);
    expect(archiveOf(files)).toEqual(archiveOf(new Map(files)));
  });
});
