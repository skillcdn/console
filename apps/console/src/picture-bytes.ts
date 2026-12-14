import { crc32 } from "node:zlib";
import { DomainError } from "./errors.js";
import type { BlobStore, StoredBlob } from "./ports/blob-store.js";

// What a camera, a phone or an editor writes into a picture beside the image: where it was taken
// and when, on what, by whom, words, a smaller copy of it, and now and then a film after its end.
// A picture handed in is read by everyone its place on the board reaches, so the console keeps the
// image and what it takes to show it right, its colours and how it is turned, and nothing else
// (ADR-0263). It is told by its bytes and taken apart by the layout of its kind; nothing is drawn
// again, so every pixel stays as it was sent. What a kind's layout does not name as part of the
// image is left out, whatever it is: a list of what is kept, never of what is dropped.

export type KeptPictureType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** What kind of picture the bytes are, by how they begin: a PNG, a JPEG, a GIF or a WebP; or nothing. */
export function imageTypeOf(bytes: Uint8Array): KeptPictureType | undefined {
  const at = (index: number, ...expected: number[]) =>
    expected.every((byte, offset) => bytes[index + offset] === byte);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return "image/png";
  }
  if (at(0, 0xff, 0xd8, 0xff)) {
    return "image/jpeg";
  }
  if (
    at(0, 0x47, 0x49, 0x46, 0x38) &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) {
    return "image/webp";
  }
  return undefined;
}

/**
 * A file that begins as a picture and cannot be read to its end: what is beside its image cannot
 * be told from the image, so nothing of it is kept.
 */
export class UnreadablePictureError extends DomainError {
  constructor() {
    super(
      "file.unreadable_picture",
      "The file begins as a picture and cannot be read to its end, so what is written beside its image cannot be taken out. Save the picture again and send that.",
    );
  }
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The bytes as text, each a character: a chunk's name, a segment's first words. */
function named(bytes: Uint8Array, from: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(from, Math.min(bytes.length, from + length)));
}

/**
 * How a camera's data (TIFF) says the picture is turned to be shown, 2 to 8; nothing where it is
 * upright, where the data does not say, or where the data cannot be read: an entry is believed
 * only within a directory that lies whole in the data.
 */
function turnOf(data: Uint8Array): number | undefined {
  if (data.length < 8) {
    return undefined;
  }
  const little = data[0] === 0x49 && data[1] === 0x49;
  if (!little && !(data[0] === 0x4d && data[1] === 0x4d)) {
    return undefined;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint16(2, little) !== 42) {
    return undefined;
  }
  const directory = view.getUint32(4, little);
  if (directory + 2 > data.length) {
    return undefined;
  }
  const entries = view.getUint16(directory, little);
  if (directory + 2 + entries * 12 + 4 > data.length) {
    return undefined;
  }
  for (let entry = 0; entry < entries; entry += 1) {
    const at = directory + 2 + entry * 12;
    if (view.getUint16(at, little) !== 0x0112) {
      continue;
    }
    // One short number, as the orientation is written; anything else is not it.
    if (view.getUint16(at + 2, little) !== 3 || view.getUint32(at + 4, little) !== 1) {
      return undefined;
    }
    const turn = view.getUint16(at + 8, little);
    return turn >= 2 && turn <= 8 ? turn : undefined;
  }
  return undefined;
}

/**
 * A camera's data that says how the picture is turned and nothing else: one directory of one
 * entry. Never longer than the data the turn was read from.
 */
function turnAlone(turn: number): Uint8Array {
  // Its byte order and its mark, and the directory at 8; one entry, the orientation (0x0112): a
  // short number (3), one of them, its value; and no directory after it.
  return Uint8Array.from([
    0x4d,
    0x4d,
    0,
    42,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    turn,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}

const EXIF = "Exif\0\0";

/**
 * Whether a segment of a JPEG that an application wrote is part of the image: the density of
 * its pixels, its colour profile, and how its colours are coded. Every other one is beside it.
 */
function jpegApplicationKept(marker: number, data: Uint8Array): boolean {
  return (
    (marker === 0xe0 && named(data, 0, 5) === "JFIF\0") ||
    (marker === 0xe2 && named(data, 0, 12) === "ICC_PROFILE\0") ||
    (marker === 0xee && named(data, 0, 5) === "Adobe")
  );
}

/** Where the scan that begins at `from` ends: at the first marker that is none of its own; -1 if cut. */
function jpegScanEnd(bytes: Uint8Array, from: number): number {
  let cursor = from;
  for (;;) {
    const at = bytes.indexOf(0xff, cursor);
    const next = at < 0 ? undefined : bytes[at + 1];
    if (next === undefined) {
      return -1;
    }
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
      // A byte of the picture that happens to be 0xff, or a restart within the scan.
      cursor = at + 2;
    } else if (next === 0xff) {
      // Fill before a marker.
      cursor = at + 1;
    } else {
      return at;
    }
  }
}

function jpeg(bytes: Uint8Array): Uint8Array | undefined {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let turned = false;
  let at = 2;
  for (;;) {
    // A marker: 0xff, any more of them as fill, then which one it is.
    if (bytes[at] !== 0xff) {
      return undefined;
    }
    let which = at + 1;
    while (bytes[which] === 0xff) {
      which += 1;
    }
    const marker = bytes[which];
    if (marker === undefined || marker === 0x00 || marker === 0xd8) {
      return undefined;
    }
    if (marker === 0xd9) {
      // The end of the image. What follows it, another picture or a film, is not the image.
      kept.push(Uint8Array.of(0xff, 0xd9));
      return joined(kept);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      // A marker that stands alone.
      kept.push(bytes.subarray(at, which + 1));
      at = which + 1;
      continue;
    }
    const high = bytes[which + 1];
    const low = bytes[which + 2];
    if (high === undefined || low === undefined) {
      return undefined;
    }
    const length = (high << 8) | low;
    const end = which + 1 + length;
    if (length < 2 || end > bytes.length) {
      return undefined;
    }
    const data = bytes.subarray(which + 3, end);
    if (marker === 0xda) {
      // A scan: its header, then the picture's own bytes to the next marker.
      const scanEnd = jpegScanEnd(bytes, end);
      if (scanEnd < 0) {
        return undefined;
      }
      kept.push(bytes.subarray(at, scanEnd));
      at = scanEnd;
      continue;
    }
    const application = marker >= 0xe0 && marker <= 0xef;
    if (application ? jpegApplicationKept(marker, data) : marker !== 0xfe) {
      kept.push(bytes.subarray(at, end));
    } else if (marker === 0xe1 && !turned && named(data, 0, EXIF.length) === EXIF) {
      const turn = turnOf(data.subarray(EXIF.length));
      if (turn !== undefined) {
        const alone = turnAlone(turn);
        const size = EXIF.length + alone.length + 2;
        kept.push(Uint8Array.of(0xff, 0xe1, size >> 8, size & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0));
        kept.push(alone);
        turned = true;
      }
    }
    at = end;
  }
}

/** The chunks of a PNG that are the image, moving or still, its colours and its density. */
const PNG_KEPT = new Set(
  "IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCv cLLi sBIT bKGD pHYs acTL fcTL fdAT".split(
    " ",
  ),
);

/** A chunk of a PNG: its length, its name, its data, and the check over the name and the data. */
function pngChunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let at = 0; at < 4; at += 1) {
    out[4 + at] = name.charCodeAt(at);
  }
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function png(bytes: Uint8Array): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let turned = false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) {
      return undefined;
    }
    const name = named(bytes, at + 4, 4);
    if (PNG_KEPT.has(name)) {
      kept.push(bytes.subarray(at, end));
    } else if (name === "eXIf" && !turned) {
      const turn = turnOf(bytes.subarray(at + 8, at + 8 + length));
      if (turn !== undefined) {
        kept.push(pngChunk("eXIf", turnAlone(turn)));
        turned = true;
      }
    }
    at = end;
    if (name === "IEND") {
      return joined(kept);
    }
  }
  return undefined;
}

/** The chunks of a WebP that are the image, moving or still, and its colour profile. */
const WEBP_KEPT = new Set(["VP8 ", "VP8L", "ICCP", "ANIM", "ANMF", "ALPH"]);
/** In the header's flags: the camera's data follows, and the editor's does. */
const WEBP_CAMERA = 0x08;
const WEBP_EDITOR = 0x04;

function webp(bytes: Uint8Array): Uint8Array | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The file says how long it is: what lies past that is not the picture.
  const fileEnd = 8 + view.getUint32(4, true);
  if (fileEnd < 12 || fileEnd > bytes.length) {
    return undefined;
  }
  const kept: Uint8Array[] = [];
  let header: Uint8Array | undefined;
  let turned = false;
  let at = 12;
  while (at < fileEnd) {
    if (at + 8 > fileEnd) {
      return undefined;
    }
    const size = view.getUint32(at + 4, true);
    if (at + 8 + size > fileEnd) {
      return undefined;
    }
    // A chunk of an odd size is padded by a byte, which the last one sometimes lacks.
    const end = Math.min(at + 8 + size + (size % 2), fileEnd);
    const name = named(bytes, at, 4);
    if (name === "VP8X") {
      // The header says what follows it, and stands first: one that stands elsewhere says
      // nothing. A copy, since its flags are written again once what follows is known.
      if (at === 12 && size > 0) {
        header = bytes.slice(at, end);
        kept.push(header);
      }
    } else if (WEBP_KEPT.has(name)) {
      kept.push(bytes.subarray(at, end));
    } else if (name === "EXIF" && header !== undefined && !turned) {
      const data = bytes.subarray(at + 8, at + 8 + size);
      // Some writers put the six bytes a JPEG has before the camera's data here too.
      const turn = turnOf(named(data, 0, EXIF.length) === EXIF ? data.subarray(EXIF.length) : data);
      if (turn !== undefined) {
        const alone = turnAlone(turn);
        kept.push(Uint8Array.of(0x45, 0x58, 0x49, 0x46, alone.length, 0, 0, 0));
        kept.push(alone);
        turned = true;
      }
    }
    at = end;
  }
  if (header !== undefined) {
    const flags = (header[8] ?? 0) & ~(WEBP_CAMERA | WEBP_EDITOR);
    header[8] = turned ? flags | WEBP_CAMERA : flags;
  }
  const body = joined(kept);
  const start = bytes.slice(0, 12);
  new DataView(start.buffer).setUint32(4, body.length + 4, true);
  return joined([start, body]);
}

/** The application blocks of a GIF that draw: how often it loops, and its colour profile. */
const GIF_KEPT = new Set(["NETSCAPE2.0", "ANIMEXTS1.0", "ICCRGBG1012"]);

/** How many bytes the table of colours takes that the packed byte announces; none where it announces none. */
function gifColours(packed: number | undefined): number {
  return packed === undefined || (packed & 0x80) === 0 ? 0 : 3 * 2 ** ((packed & 0x07) + 1);
}

/** The end of the run of blocks that begins at `from`, past the empty one that closes it; -1 if cut. */
function gifBlocksEnd(bytes: Uint8Array, from: number): number {
  let cursor = from;
  for (;;) {
    const size = bytes[cursor];
    if (size === undefined) {
      return -1;
    }
    cursor += 1 + size;
    if (size === 0) {
      return cursor;
    }
  }
}

function gif(bytes: Uint8Array): Uint8Array | undefined {
  let at = 13 + gifColours(bytes[10]);
  if (bytes.length < 13 || at > bytes.length) {
    return undefined;
  }
  const kept: Uint8Array[] = [bytes.subarray(0, at)];
  while (at < bytes.length) {
    const introducer = bytes[at];
    if (introducer === 0x3b) {
      // The end of the picture.
      kept.push(bytes.subarray(at, at + 1));
      return joined(kept);
    }
    if (introducer === 0x2c) {
      // A frame: its place, its own colours where it has them, and its pixels.
      if (at + 10 > bytes.length) {
        return undefined;
      }
      const end = gifBlocksEnd(bytes, at + 10 + gifColours(bytes[at + 9]) + 1);
      if (end < 0) {
        return undefined;
      }
      kept.push(bytes.subarray(at, end));
      at = end;
      continue;
    }
    if (introducer !== 0x21) {
      return undefined;
    }
    const label = bytes[at + 1];
    const end = gifBlocksEnd(bytes, at + 2);
    if (label === undefined || end < 0) {
      return undefined;
    }
    // How a frame is timed and laid over the last is the image; of what applications wrote, the
    // looping and the colours. Words, an editor's data and text to draw are not.
    if (
      label === 0xf9 ||
      (label === 0xff && bytes[at + 2] === 11 && GIF_KEPT.has(named(bytes, at + 3, 11)))
    ) {
      kept.push(bytes.subarray(at, end));
    }
    at = end;
  }
  return undefined;
}

declare const kept: unique symbol;

/** The bytes of a file as the board keeps them: what `keptBytesOf` answered, and nothing else. */
export type KeptBytes = Uint8Array & { readonly [kept]: true };

/**
 * The bytes a file handed in is kept as: a PNG, a JPEG, a GIF or a WebP, told by how its bytes
 * begin and never by its name, without what is written in it beside the image, where it was
 * taken, when, on what and by whom, its words, a smaller copy of it, and whatever follows its
 * end; with its colour profile and how it is turned. Any other file is answered as it is, the
 * same bytes. A file that begins as one of the four and cannot be read to its end throws
 * `UnreadablePictureError`: what is beside its image cannot be told from it.
 *
 * Never larger than what was sent, and what was kept once is kept the same again.
 */
export function keptBytesOf(bytes: Uint8Array): KeptBytes {
  const type = imageTypeOf(bytes);
  if (type === undefined) {
    return bytes as KeptBytes;
  }
  const image =
    type === "image/jpeg"
      ? jpeg(bytes)
      : type === "image/png"
        ? png(bytes)
        : type === "image/webp"
          ? webp(bytes)
          : gif(bytes);
  if (image === undefined) {
    throw new UnreadablePictureError();
  }
  return image as KeptBytes;
}

/**
 * Keeps a file a member handed in among the board's files: the bytes `keptBytesOf` answered, and
 * no others, which the type holds. The hash and the size answered are those of the bytes kept.
 * Every file that reaches the board's files goes through here, which `picture-bytes.test.ts`
 * holds: a new way in keeps no picture as its camera wrote it.
 */
export async function keepHandedIn(
  blobs: BlobStore,
  bytes: KeptBytes,
  now: Date,
): Promise<StoredBlob> {
  return blobs.put(bytes, now);
}
