import { crc32 } from "./avatar.js";

// The files of a desk as one archive, for a person to unpack and put into a repository
// (ADR-0393): the ZIP format with every file stored as it is, which every system opens and
// which needs no code of anybody else's. A handful of small texts, so nothing is compressed.

/** The day every file is of: the first the format can say, so that the same desk is the same archive. */
const DAY = 0x0021;
/** What says that the names are UTF-8. */
const UTF8 = 0x0800;
/** The version of the format a reader needs: the one with folders. */
const VERSION = 20;

const words = (fields: readonly (readonly [bytes: 2 | 4, value: number])[]): Uint8Array => {
  const out = new Uint8Array(fields.reduce((sum, [bytes]) => sum + bytes, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [bytes, value] of fields) {
    if (bytes === 2) {
      view.setUint16(at, value, true);
    } else {
      view.setUint32(at, value, true);
    }
    at += bytes;
  }
  return out;
};

/** The archive of the files, by their paths in it. */
export function archiveOf(files: ReadonlyMap<string, string>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const body = encoder.encode(text);
    // What the file's own header and its row in the directory both say of it.
    const said: readonly (readonly [2 | 4, number])[] = [
      [2, VERSION],
      [2, UTF8],
      [2, 0],
      [2, 0],
      [2, DAY],
      [4, crc32(body)],
      [4, body.length],
      [4, body.length],
      [2, name.length],
      [2, 0],
    ];
    const header = words([[4, 0x04034b50], ...said]);
    directory.push(
      words([[4, 0x02014b50], [2, VERSION], ...said, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]),
      name,
    );
    parts.push(header, name, body);
    at += header.length + name.length + body.length;
  }
  const listed = directory.reduce((sum, part) => sum + part.length, 0);
  const end = words([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.size],
    [2, files.size],
    [4, listed],
    [4, at],
    [2, 0],
  ]);
  const all = [...parts, ...directory, end];
  const out = new Uint8Array(at + listed + end.length);
  let to = 0;
  for (const part of all) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}
