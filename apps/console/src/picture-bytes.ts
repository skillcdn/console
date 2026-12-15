import { crc32 } from "node:zlib";
import { DomainError } from "./errors.js";
import type { BlobStore, StoredBlob } from "./ports/blob-store.js";

// What a camera, a phone or an editor writes into a picture beside the image: where it was taken
// and when, on what, by whom, words, a smaller copy of it, and now and then a film after its end.
// A picture handed in is read by everyone its place on the board reaches, so the console keeps the
// image and what it takes to show it right, its colours and how it is turned, and nothing else
// (ADR-0263). It is told by its bytes and taken apart by the layout of its kind; nothing is drawn
// again, so every pixel stays as it was sent. What a kind's layout does not name as part of the
// image is left out, whatever it is: a list of what is kept, never of what is dropped; and a part
// the layout gives a length is kept no longer than that, so that nothing rides behind it.
//
// A file is cut into as many parts as its sender likes, a few bytes each. Nothing here is made
// per part: no view of its bytes, no word of its name. What is kept is written into one copy of
// the file, and the file is read once.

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

/**
 * What is kept of a picture so far: a copy of the file, in which each part kept is moved down to
 * follow the one kept before it. A part is never kept longer than it was read, so what is kept
 * never reaches the bytes still to be read, and the copy is never short.
 */
interface Kept {
  readonly room: Uint8Array;
  /** How many bytes are kept. */
  length: number;
}

/** Keeps the bytes of the file from `from` up to `to`, as they are. */
function keep(kept: Kept, from: number, to: number): void {
  const { room } = kept;
  if (kept.length === from) {
    // Nothing was left out before them: they lie where they are kept.
    kept.length = to;
  } else if (to - from < 16) {
    let length = kept.length;
    for (let at = from; at < to; at += 1) {
      room[length] = room[at] as number;
      length += 1;
    }
    kept.length = length;
  } else {
    room.copyWithin(kept.length, from, to);
    kept.length += to - from;
  }
}

/** Keeps bytes written here, in the place of a part of the file at least as long. */
function write(kept: Kept, bytes: Uint8Array): void {
  kept.room.set(bytes, kept.length);
  kept.length += bytes.length;
}

/** Whether the bytes from `from`, up to `to`, begin with the words: a segment's name, an application's. */
function begins(bytes: Uint8Array, from: number, to: number, words: string): boolean {
  if (from + words.length > to) {
    return false;
  }
  for (let at = 0; at < words.length; at += 1) {
    if (bytes[from + at] !== words.charCodeAt(at)) {
      return false;
    }
  }
  return true;
}

/**
 * How a camera's data (TIFF), which lies in the file from `from` up to `to`, says the picture is
 * turned to be shown, 2 to 8; nothing where it is upright, where the data does not say, or where
 * the data cannot be read: an entry is believed only within a directory that lies whole in the
 * data.
 */
export function turnOf(view: DataView, from: number, to: number): number | undefined {
  const length = to - from;
  if (length < 8) {
    return undefined;
  }
  const order = view.getUint16(from);
  const little = order === 0x4949;
  if (!little && order !== 0x4d4d) {
    return undefined;
  }
  if (view.getUint16(from + 2, little) !== 42) {
    return undefined;
  }
  const directory = view.getUint32(from + 4, little);
  if (directory + 2 > length) {
    return undefined;
  }
  const entries = view.getUint16(from + directory, little);
  if (directory + 2 + entries * 12 + 4 > length) {
    return undefined;
  }
  for (let entry = 0; entry < entries; entry += 1) {
    const at = from + directory + 2 + entry * 12;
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

/** How long a camera's data that says the turn alone is. */
const TURN_LENGTH = 26;
const EXIF = "Exif\0\0";

/**
 * Whether a segment of a JPEG is part of the image, by its marker: its frame, of whichever kind
 * (0xc0 to 0xcf, but 0xc8, which is no frame), the tables of its codes among them (0xc4, 0xcc);
 * its tables, the count of its lines, its restart interval, and what a picture kept in several
 * sizes has (0xdb to 0xdf). A scan, the start and the end are read where they stand. Every other
 * segment is beside the image, the reserved ones and the ones nobody knows with the comment.
 */
function jpegSegmentKept(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) || (marker >= 0xdb && marker <= 0xdf)
  );
}

/**
 * How many bytes say the density of a JPEG's pixels: the header's name, its version, the
 * density, and the size of a smaller copy, which follows them.
 */
const JPEG_DENSITY_LENGTH = 14;
/** How many bytes say how a JPEG's colours are coded: the name, a version, two flags and the transform. */
const JPEG_TRANSFORM_LENGTH = 12;

/**
 * Keeps a segment of a JPEG, which begins at `at` with its marker at `which`, as the first
 * `length` bytes of its data, its length saying so.
 */
function keepJpegSegmentShort(kept: Kept, at: number, which: number, length: number): void {
  keep(kept, at, which + 3 + length);
  kept.room[kept.length - length - 2] = (length + 2) >> 8;
  kept.room[kept.length - length - 1] = (length + 2) & 0xff;
}

/** The segment that carries a camera's data that says the turn alone, up to the data. */
const JPEG_TURN_START = Uint8Array.of(
  0xff,
  0xe1,
  0,
  2 + EXIF.length + TURN_LENGTH,
  0x45,
  0x78,
  0x69,
  0x66,
  0,
  0,
);
const JPEG_END = Uint8Array.of(0xff, 0xd9);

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

function jpeg(bytes: Uint8Array, kept: Kept): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  keep(kept, 0, 2);
  let turned = false;
  let at = 2;
  for (;;) {
    // A marker: 0xff, any more of them as fill, then which one it is.
    if (bytes[at] !== 0xff) {
      return false;
    }
    let which = at + 1;
    while (bytes[which] === 0xff) {
      which += 1;
    }
    const marker = bytes[which];
    if (marker === undefined || marker === 0x00 || marker === 0xd8) {
      return false;
    }
    if (marker === 0xd9) {
      // The end of the image. What follows it, another picture or a film, is not the image.
      write(kept, JPEG_END);
      return true;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      // A marker that stands alone. A restart is the image's within a scan, where the scan is
      // read; here, where no scan is, neither is.
      at = which + 1;
      continue;
    }
    const high = bytes[which + 1];
    const low = bytes[which + 2];
    if (high === undefined || low === undefined) {
      return false;
    }
    const length = (high << 8) | low;
    const data = which + 3;
    const end = which + 1 + length;
    if (length < 2 || end > bytes.length) {
      return false;
    }
    if (marker === 0xda) {
      // A scan: its header, then the picture's own bytes to the next marker.
      const scanEnd = jpegScanEnd(bytes, end);
      if (scanEnd < 0) {
        return false;
      }
      keep(kept, at, scanEnd);
      at = scanEnd;
      continue;
    }
    // Of what applications wrote: the colour profile; the density of the pixels, without the
    // smaller copy that may follow it; how the colours are coded; and how the picture is turned.
    if (jpegSegmentKept(marker) || (marker === 0xe2 && begins(bytes, data, end, "ICC_PROFILE\0"))) {
      keep(kept, at, end);
    } else if (
      marker === 0xe0 &&
      end - data >= JPEG_DENSITY_LENGTH &&
      begins(bytes, data, end, "JFIF\0")
    ) {
      keepJpegSegmentShort(kept, at, which, JPEG_DENSITY_LENGTH);
      // A smaller copy no pixels wide and none high: there is none.
      kept.room[kept.length - 2] = 0;
      kept.room[kept.length - 1] = 0;
    } else if (
      marker === 0xee &&
      end - data >= JPEG_TRANSFORM_LENGTH &&
      begins(bytes, data, end, "Adobe")
    ) {
      keepJpegSegmentShort(kept, at, which, JPEG_TRANSFORM_LENGTH);
    } else if (marker === 0xe1 && !turned && begins(bytes, data, end, EXIF)) {
      const turn = turnOf(view, data + EXIF.length, end);
      if (turn !== undefined) {
        write(kept, JPEG_TURN_START);
        write(kept, turnAlone(turn));
        turned = true;
      }
    }
    at = end;
  }
}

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

/** A chunk's name as the number its four bytes are. */
function pngName(name: string): number {
  return (
    ((name.charCodeAt(0) << 24) |
      (name.charCodeAt(1) << 16) |
      (name.charCodeAt(2) << 8) |
      name.charCodeAt(3)) >>>
    0
  );
}

/**
 * The chunks of a PNG that are the image, moving or still, its colours and its density, each
 * with the fewest and the most bytes its layout gives it: a chunk of another length is not the
 * chunk the layout names, and goes like one nobody knows. The pixels and the colour profile are
 * as long as they are.
 */
const PNG_KEPT = new Map<number, readonly [least: number, most: number]>(
  (
    [
      ["IHDR", 13, 13],
      ["PLTE", 3, 768],
      ["IDAT", 0, Number.POSITIVE_INFINITY],
      ["tRNS", 1, 256],
      ["gAMA", 4, 4],
      ["cHRM", 32, 32],
      ["sRGB", 1, 1],
      ["iCCP", 0, Number.POSITIVE_INFINITY],
      ["cICP", 4, 4],
      ["mDCv", 24, 24],
      ["cLLi", 8, 8],
      ["sBIT", 1, 4],
      ["bKGD", 1, 6],
      ["pHYs", 9, 9],
      ["acTL", 8, 8],
      ["fcTL", 26, 26],
      ["fdAT", 4, Number.POSITIVE_INFINITY],
    ] as const
  ).map(([name, least, most]) => [pngName(name), [least, most]]),
);
const PNG_END_NAME = pngName("IEND");
const PNG_CAMERA_NAME = pngName("eXIf");
/** The end of a PNG, which carries nothing. */
const PNG_END = pngChunk("IEND", new Uint8Array(0));

function png(bytes: Uint8Array, kept: Kept): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  keep(kept, 0, 8);
  let turned = false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) {
      return false;
    }
    const name = view.getUint32(at + 4);
    if (name === PNG_END_NAME) {
      // The end of the image: what a file wrote into it, and what follows it, is not the image.
      write(kept, PNG_END);
      return true;
    }
    const lengths = PNG_KEPT.get(name);
    if (lengths !== undefined && length >= lengths[0] && length <= lengths[1]) {
      keep(kept, at, end);
    } else if (name === PNG_CAMERA_NAME && !turned) {
      const turn = turnOf(view, at + 8, at + 8 + length);
      if (turn !== undefined) {
        write(kept, pngChunk("eXIf", turnAlone(turn)));
        turned = true;
      }
    }
    at = end;
  }
  return false;
}

/** A chunk's name as the number its four bytes are, as a WebP writes numbers. */
function webpName(name: string): number {
  return (
    (name.charCodeAt(0) |
      (name.charCodeAt(1) << 8) |
      (name.charCodeAt(2) << 16) |
      (name.charCodeAt(3) << 24)) >>>
    0
  );
}

/** The chunks of a WebP that are the image and its colour profile, each as long as it is. */
const WEBP_KEPT = new Set(["VP8 ", "VP8L", "ALPH", "ICCP"].map(webpName));
/** The chunks inside a frame of a moving WebP that are the frame's image. */
const WEBP_FRAME_KEPT = new Set(["VP8 ", "VP8L", "ALPH"].map(webpName));
const WEBP_HEADER_NAME = webpName("VP8X");
const WEBP_LOOPING_NAME = webpName("ANIM");
const WEBP_FRAME_NAME = webpName("ANMF");
const WEBP_CAMERA_NAME = webpName("EXIF");
/** How many bytes a WebP's header is: its flags and the size of its canvas. */
const WEBP_HEADER_LENGTH = 10;
/** How many bytes say how a moving WebP loops: the colour behind it, and how often. */
const WEBP_LOOPING_LENGTH = 6;
/** How many bytes say where a frame lies, how large it is, how long it stays and how it is laid. */
const WEBP_FRAME_LENGTH = 16;
/** In the header's flags: the camera's data follows, and the editor's does. */
const WEBP_CAMERA = 0x08;
const WEBP_EDITOR = 0x04;
/** The chunk that carries a camera's data that says the turn alone, up to the data. */
const WEBP_TURN_START = Uint8Array.of(0x45, 0x58, 0x49, 0x46, TURN_LENGTH, 0, 0, 0);

/** Writes a size into what is kept, at `at`, as a WebP writes numbers. */
function webpSizeWritten(kept: Kept, at: number, size: number): void {
  kept.room[at] = size & 0xff;
  kept.room[at + 1] = (size >>> 8) & 0xff;
  kept.room[at + 2] = (size >>> 16) & 0xff;
  kept.room[at + 3] = size >>> 24;
}

/**
 * Keeps a chunk of a WebP, which begins at `at`, as the first `length` bytes of its data, an
 * even number, its size saying so.
 */
function keepWebpChunkShort(kept: Kept, at: number, length: number): void {
  keep(kept, at, at + 8 + length);
  webpSizeWritten(kept, kept.length - length - 4, length);
}

/**
 * Keeps a frame of a moving WebP, the chunk at `at` whose data is `size` bytes and which ends,
 * with its pad byte where it has one, at `end`: where it lies and how long it stays, and of the
 * chunks inside it the ones that are its image. False where the frame cannot be read.
 */
function keepWebpFrame(view: DataView, kept: Kept, at: number, size: number, end: number): boolean {
  if (size < WEBP_FRAME_LENGTH) {
    return false;
  }
  const dataEnd = at + 8 + size;
  const start = kept.length;
  keep(kept, at, at + 8 + WEBP_FRAME_LENGTH);
  let inside = at + 8 + WEBP_FRAME_LENGTH;
  while (inside < dataEnd) {
    if (inside + 8 > dataEnd) {
      return false;
    }
    const insideSize = view.getUint32(inside + 4, true);
    if (inside + 8 + insideSize > dataEnd) {
      return false;
    }
    // Padded as a chunk of the file is, which the last one of a frame sometimes is not.
    const insideEnd = Math.min(inside + 8 + insideSize + (insideSize % 2), dataEnd);
    if (WEBP_FRAME_KEPT.has(view.getUint32(inside, true))) {
      keep(kept, inside, insideEnd);
    }
    inside = insideEnd;
  }
  const keptSize = kept.length - start - 8;
  webpSizeWritten(kept, start + 4, keptSize);
  // A frame is of an odd size only where its last chunk lacks its pad byte and was kept: the
  // frame was of an odd size as it was sent, and its own pad byte is kept where the file had it.
  if (keptSize % 2 === 1 && end > dataEnd) {
    keep(kept, dataEnd, end);
  }
  return true;
}

function webp(bytes: Uint8Array, kept: Kept): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The file says how long it is: what lies past that is not the picture.
  const fileEnd = 8 + view.getUint32(4, true);
  if (fileEnd < 12 || fileEnd > bytes.length) {
    return false;
  }
  keep(kept, 0, 12);
  // Where the header's flags are kept, once a header is.
  let flagsAt: number | undefined;
  let turned = false;
  let at = 12;
  while (at < fileEnd) {
    if (at + 8 > fileEnd) {
      return false;
    }
    const size = view.getUint32(at + 4, true);
    const dataEnd = at + 8 + size;
    if (dataEnd > fileEnd) {
      return false;
    }
    // A chunk of an odd size is padded by a byte, which the last one sometimes lacks.
    const end = Math.min(dataEnd + (size % 2), fileEnd);
    const name = view.getUint32(at, true);
    if (name === WEBP_HEADER_NAME) {
      // The header says what follows it, and stands first: one that stands elsewhere, or is
      // shorter than a header is, says nothing. Its flags are written again once what follows
      // is known.
      if (at === 12 && size >= WEBP_HEADER_LENGTH) {
        keepWebpChunkShort(kept, at, WEBP_HEADER_LENGTH);
        flagsAt = kept.length - WEBP_HEADER_LENGTH;
      }
    } else if (name === WEBP_LOOPING_NAME) {
      if (size >= WEBP_LOOPING_LENGTH) {
        keepWebpChunkShort(kept, at, WEBP_LOOPING_LENGTH);
      }
    } else if (name === WEBP_FRAME_NAME) {
      if (!keepWebpFrame(view, kept, at, size, end)) {
        return false;
      }
    } else if (WEBP_KEPT.has(name)) {
      keep(kept, at, end);
    } else if (name === WEBP_CAMERA_NAME && flagsAt !== undefined && !turned) {
      // Some writers put the six bytes a JPEG has before the camera's data here too.
      const from = begins(bytes, at + 8, dataEnd, EXIF) ? at + 8 + EXIF.length : at + 8;
      const turn = turnOf(view, from, dataEnd);
      if (turn !== undefined) {
        write(kept, WEBP_TURN_START);
        write(kept, turnAlone(turn));
        turned = true;
      }
    }
    at = end;
  }
  if (flagsAt !== undefined) {
    const flags = (kept.room[flagsAt] ?? 0) & ~(WEBP_CAMERA | WEBP_EDITOR);
    kept.room[flagsAt] = turned ? flags | WEBP_CAMERA : flags;
  }
  // How long the file is now, as it says of itself.
  webpSizeWritten(kept, 4, kept.length - 8);
  return true;
}

/**
 * Whether what an application wrote into a GIF, its name at `from`, says how often the picture
 * loops: under either of the two names that do, a block of three bytes that begins with 1.
 */
function gifLooping(bytes: Uint8Array, from: number, to: number): boolean {
  return (
    (begins(bytes, from, to, "NETSCAPE2.0") || begins(bytes, from, to, "ANIMEXTS1.0")) &&
    bytes[from + 11] === 3 &&
    bytes[from + 12] === 1
  );
}

/** The application whose blocks in a GIF are its colour profile, as long as they are. */
const GIF_PROFILE = "ICCRGBG1012";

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

/**
 * Keeps the bytes of the file from `from` up to `to`, the last of them a block, and closes the
 * run of blocks after it.
 */
function keepGifBlock(kept: Kept, from: number, to: number): void {
  keep(kept, from, to);
  kept.room[kept.length] = 0;
  kept.length += 1;
}

function gif(bytes: Uint8Array, kept: Kept): boolean {
  let at = 13 + gifColours(bytes[10]);
  if (bytes.length < 13 || at > bytes.length) {
    return false;
  }
  keep(kept, 0, at);
  while (at < bytes.length) {
    const introducer = bytes[at];
    if (introducer === 0x3b) {
      // The end of the picture.
      keep(kept, at, at + 1);
      return true;
    }
    if (introducer === 0x2c) {
      // A frame: its place, its own colours where it has them, and its pixels.
      if (at + 10 > bytes.length) {
        return false;
      }
      const end = gifBlocksEnd(bytes, at + 10 + gifColours(bytes[at + 9]) + 1);
      if (end < 0) {
        return false;
      }
      keep(kept, at, end);
      at = end;
      continue;
    }
    if (introducer !== 0x21) {
      return false;
    }
    const label = bytes[at + 1];
    const end = gifBlocksEnd(bytes, at + 2);
    if (label === undefined || end < 0) {
      return false;
    }
    // How a frame is timed and laid over the last is the image; of what applications wrote, the
    // looping and the colours. Words, an editor's data and text to draw are not, nor is a block
    // put after the one that times a frame or the one that says the looping.
    if (label === 0xf9) {
      // One block of four bytes.
      if (bytes[at + 2] === 4) {
        keepGifBlock(kept, at, at + 7);
      }
    } else if (label === 0xff && bytes[at + 2] === 11) {
      if (begins(bytes, at + 3, end, GIF_PROFILE)) {
        keep(kept, at, end);
      } else if (gifLooping(bytes, at + 3, end)) {
        keepGifBlock(kept, at, at + 18);
      }
    }
    at = end;
  }
  return false;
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
 * Never larger than what was sent, and what was kept once is kept the same again. The bytes
 * sent are left as they are; a picture costs one copy of them, however many parts it is cut
 * into.
 */
export function keptBytesOf(bytes: Uint8Array): KeptBytes {
  const type = imageTypeOf(bytes);
  if (type === undefined) {
    return bytes as KeptBytes;
  }
  const image: Kept = { room: new Uint8Array(bytes), length: 0 };
  const whole =
    type === "image/jpeg"
      ? jpeg(bytes, image)
      : type === "image/png"
        ? png(bytes, image)
        : type === "image/webp"
          ? webp(bytes, image)
          : gif(bytes, image);
  if (!whole) {
    throw new UnreadablePictureError();
  }
  return image.room.subarray(0, image.length) as KeptBytes;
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
