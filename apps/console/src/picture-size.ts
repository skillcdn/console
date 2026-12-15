import { imageTypeOf, turnOf } from "./picture-bytes.js";

// How large a picture says it is, read off its header before a byte of its image is decoded
// (ADR-0287): what a preview is drawn from is weighed first, so that a few bytes that claim a
// picture fifty thousand pixels wide are refused before anything is made for them. Only the two
// kinds the console draws previews of are read: a PNG by its header chunk, a JPEG by its frame.
// Nothing here believes a length that runs past the file.

/** What a picture says of itself, read off its header. */
interface SaidOfEvery {
  /** As the image is stored, before it is turned. */
  readonly width: number;
  readonly height: number;
  /** How the picture is turned to be shown, 1 upright to 8, as a camera's data says it (EXIF). */
  readonly turn: number;
  /** A PNG with frames after its first (APNG): its preview is its default image. */
  readonly animated: boolean;
}

export interface PngSize extends SaidOfEvery {
  readonly type: "image/png";
  /** Bits a sample, its kind of colour (0, 2, 3, 4 or 6), and whether its rows are interlaced. */
  readonly depth: number;
  readonly colour: number;
  readonly interlaced: boolean;
}

export interface JpegSize extends SaidOfEvery {
  readonly type: "image/jpeg";
  /** How many blocks of eight by eight samples its components hold together, as a decoder lays them out. */
  readonly blocks: number;
}

export type PictureSize = PngSize | JpegSize;

/** The depths each kind of colour of a PNG may have. */
const PNG_DEPTHS: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

const PNG_HEADER = 0x49484452; // IHDR
const PNG_END = 0x49454e44; // IEND
const PNG_FRAMES = 0x6163544c; // acTL
const PNG_CAMERA = 0x65584966; // eXIf

function pngSize(bytes: Uint8Array): PictureSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The header chunk comes first, and is thirteen bytes long.
  if (bytes.length < 33 || view.getUint32(8) !== 13 || view.getUint32(12) !== PNG_HEADER) {
    return undefined;
  }
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const depth = bytes[24] ?? 0;
  const colour = bytes[25] ?? 0;
  const interlace = bytes[28] ?? 0;
  if (width === 0 || height === 0 || !PNG_DEPTHS[colour]?.includes(depth) || interlace > 1) {
    return undefined;
  }
  let turn = 1;
  let animated = false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) {
      return undefined;
    }
    const name = view.getUint32(at + 4);
    if (name === PNG_END) {
      return {
        type: "image/png",
        width,
        height,
        turn,
        animated,
        depth,
        colour,
        interlaced: interlace === 1,
      };
    }
    if (name === PNG_FRAMES) {
      animated = true;
    } else if (name === PNG_CAMERA && turn === 1) {
      turn = turnOf(view, at + 8, at + 8 + length) ?? 1;
    }
    at = end;
  }
  return undefined;
}

const EXIF = "Exif\0\0";

function begins(bytes: Uint8Array, from: number, words: string): boolean {
  for (let at = 0; at < words.length; at += 1) {
    if (bytes[from + at] !== words.charCodeAt(at)) {
      return false;
    }
  }
  return true;
}

/** A frame's marker: 0xc0 to 0xcf, but 0xc4 and 0xcc, which are tables, and 0xc8, which is reserved. */
function isFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/**
 * How many blocks a JPEG's frame lays its components out in, each padded to whole units of the
 * largest sampling, as a decoder holds them: one, three or four components, each sampled one to
 * four times across and down. Anything else is no frame this reads.
 */
function jpegBlocks(
  bytes: Uint8Array,
  from: number,
  end: number,
  width: number,
  height: number,
): number | undefined {
  const count = bytes[from] ?? 0;
  if ((count !== 1 && count !== 3 && count !== 4) || from + 1 + count * 3 > end) {
    return undefined;
  }
  const sampled: [number, number][] = [];
  for (let index = 0; index < count; index += 1) {
    const factors = bytes[from + 1 + index * 3 + 1] ?? 0;
    const across = factors >> 4;
    const down = factors & 15;
    if (across < 1 || across > 4 || down < 1 || down > 4) {
      return undefined;
    }
    sampled.push([across, down]);
  }
  const mostAcross = Math.max(...sampled.map(([across]) => across));
  const mostDown = Math.max(...sampled.map(([, down]) => down));
  const unitsAcross = Math.ceil(width / (8 * mostAcross));
  const unitsDown = Math.ceil(height / (8 * mostDown));
  return sampled.reduce((sum, [across, down]) => sum + unitsAcross * across * unitsDown * down, 0);
}

function jpegSize(bytes: Uint8Array): PictureSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let turn = 1;
  let at = 2;
  for (;;) {
    if (bytes[at] !== 0xff) {
      return undefined;
    }
    let which = at + 1;
    while (bytes[which] === 0xff) {
      which += 1;
    }
    const marker = bytes[which];
    if (marker === undefined || marker === 0x00 || marker === 0xd8 || marker === 0xd9) {
      return undefined;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at = which + 1;
      continue;
    }
    if (which + 2 >= bytes.length) {
      return undefined;
    }
    const length = view.getUint16(which + 1);
    const data = which + 3;
    const end = which + 1 + length;
    if (length < 2 || end > bytes.length || marker === 0xda) {
      // A scan before any frame is no picture this reads.
      return undefined;
    }
    if (isFrame(marker)) {
      if (length < 8) {
        return undefined;
      }
      const height = view.getUint16(data + 1);
      const width = view.getUint16(data + 3);
      const blocks = jpegBlocks(bytes, data + 5, end, width, height);
      // A height of nought is said later, in the scan: not a size known before decoding.
      return height === 0 || width === 0 || blocks === undefined
        ? undefined
        : { type: "image/jpeg", width, height, turn, animated: false, blocks };
    }
    if (marker === 0xe1 && turn === 1 && end - data > EXIF.length && begins(bytes, data, EXIF)) {
      turn = turnOf(view, data + EXIF.length, end) ?? 1;
    }
    at = end;
  }
}

/**
 * How large a PNG or a JPEG says it is, told by its leading bytes and never by its name; nothing
 * for any other file, and nothing for one whose header cannot be read whole.
 */
export function pictureSizeOf(bytes: Uint8Array): PictureSize | undefined {
  const type = imageTypeOf(bytes);
  if (type === "image/png") {
    return pngSize(bytes);
  }
  if (type === "image/jpeg") {
    return jpegSize(bytes);
  }
  return undefined;
}

/** Whether a turn swaps the picture's width and its height (5 to 8 turn it a quarter). */
export function turnsSideways(turn: number): boolean {
  return turn >= 5 && turn <= 8;
}
