import { crc32, deflateSync, inflateSync } from "node:zlib";
import { convertIndexedToRgb, type DecodedPng, decode as decodePngImage } from "fast-png";
import { decode as decodeJpeg, encode as encodeJpeg } from "jpeg-js";
import {
  type JpegSize,
  type PictureSize,
  type PngSize,
  pictureSizeOf,
  turnsSideways,
} from "../picture-size.js";

// A preview drawn from a picture (ADR-0287), in the preview thread alone and never in a thread
// that answers requests: the picture is decoded by code written in JavaScript, whose mistakes are
// exceptions and never memory overwritten, shrunk by the average of the pixels each new pixel
// covers, turned as its camera said, and written again as a PNG or a JPEG with its colour profile
// and nothing else of what was written beside it. A picture is read only within the bounds the
// caller gives, which its header is held to before a byte of its image is decoded.

export type PreviewType = "image/png" | "image/jpeg";

/** What the thread is asked: the stored bytes, the size, and the bounds. */
export interface DrawRequest {
  readonly bytes: Uint8Array;
  /** The longer side of the preview at most. */
  readonly edge: number;
  /** The most bytes the preview may be. */
  readonly bytesAtMost: number;
  /**
   * The most bytes drawing it may hold at once, as `workOf` reckons them from its header, and
   * the longest side it may say it has, to be decoded.
   */
  readonly workAtMost: number;
  readonly sideAtMost: number;
}

/** Why no preview is drawn: no kind the console decodes, larger than the bounds, or not readable. */
export type DrawRefusal = "unsupported" | "too_large" | "failed";

export type Drawn =
  | {
      readonly kind: "drawn";
      readonly type: PreviewType;
      readonly width: number;
      readonly height: number;
      readonly bytes: Uint8Array;
    }
  | { readonly kind: "none"; readonly reason: DrawRefusal };

/** A picture's pixels: four bytes each, red, green, blue and how opaque, row after row. */
interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

// ---------------------------------------------------------------------------------------------
// PNG

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

interface PngChunk {
  readonly name: string;
  /** The whole chunk, its length, name, data and check. */
  readonly whole: Uint8Array;
  readonly data: Uint8Array;
}

function pngChunks(bytes: Uint8Array): PngChunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) {
      throw new Error("a chunk runs past the file");
    }
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    chunks.push({
      name,
      whole: bytes.subarray(at, end),
      data: bytes.subarray(at + 8, at + 8 + length),
    });
    if (name === "IEND") {
      return chunks;
    }
    at = end;
  }
  throw new Error("no end");
}

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Adam7's passes: where each begins, and how far apart its pixels are, across and down. */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** How many bytes the image data of a PNG inflates to, by its header: a byte a row more than its pixels. */
function pngDataLength(size: PngSize): number {
  const { width, height, depth } = size;
  const channels = CHANNELS[size.colour] ?? 4;
  const rowBytes = (pixels: number) => Math.ceil((pixels * depth * channels) / 8);
  if (!size.interlaced) {
    return height * (1 + rowBytes(width));
  }
  let length = 0;
  for (const [x, y, across, down] of ADAM7) {
    const passWidth = Math.ceil((width - x) / across);
    const passHeight = Math.ceil((height - y) / down);
    if (passWidth > 0 && passHeight > 0) {
      length += passHeight * (1 + rowBytes(passWidth));
    }
  }
  return length;
}

/**
 * Inflates a PNG's image data no further than its header says it runs, before the decoder does:
 * a few kilobytes of data that inflate to gigabytes are refused at the first byte too many.
 */
function holdPngData(chunks: readonly PngChunk[], size: PngSize): void {
  const expected = pngDataLength(size);
  const parts = chunks.filter((chunk) => chunk.name === "IDAT").map((chunk) => chunk.data);
  const data = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    data.set(part, at);
    at += part.length;
  }
  // Throws past `expected`: what a decoder reads of the same data stops where this did.
  const inflated = inflateSync(data, { maxOutputLength: expected });
  if (inflated.length !== expected) {
    throw new Error("the image data is not as long as its header says");
  }
}

/** The chunks the decoder is handed: what the image is made of, and nothing it would inflate beside it. */
const IMAGE_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

function pngPixels(bytes: Uint8Array, size: PngSize): Pixels {
  const chunks = pngChunks(bytes);
  holdPngData(chunks, size);
  // The image alone: the decoder inflates a colour profile it is handed whole, however far it
  // runs, and reads its words; the profile is read here, within its bound, and the words never.
  const image = chunks.filter((chunk) => IMAGE_CHUNKS.has(chunk.name)).map((chunk) => chunk.whole);
  // Its default image: the frames that may follow it (APNG) are read by another call, never this one.
  const png = decodePngImage(concat([PNG_SIGNATURE, ...image]));
  if (png.width !== size.width || png.height !== size.height) {
    throw new Error("the image is not the size its header says");
  }
  return { width: png.width, height: png.height, rgba: pngRgba(png) };
}

/** A PNG's samples as four bytes a pixel, whatever their depth and kind. */
function pngRgba(png: DecodedPng): Uint8Array {
  const { width, height, depth, channels } = png;
  const pixels = width * height;
  const rgba = new Uint8Array(pixels * 4);
  if (png.palette !== undefined) {
    const coloured = convertIndexedToRgb(png);
    const each = png.palette[0]?.length ?? 3;
    for (let pixel = 0; pixel < pixels; pixel += 1) {
      rgba[pixel * 4] = coloured[pixel * each] ?? 0;
      rgba[pixel * 4 + 1] = coloured[pixel * each + 1] ?? 0;
      rgba[pixel * 4 + 2] = coloured[pixel * each + 2] ?? 0;
      rgba[pixel * 4 + 3] = each === 4 ? (coloured[pixel * each + 3] ?? 255) : 255;
    }
    return rgba;
  }
  const data = png.data;
  if (depth === 8 && channels === 4 && data instanceof Uint8Array) {
    return data;
  }
  const keyed = png.transparency;
  const most = (1 << depth) - 1;
  // A sample at its own depth, from the row it is on: packed into bytes below eight bits.
  const stride = Math.ceil((width * channels * depth) / 8);
  const sample = (row: number, index: number): number => {
    if (depth >= 8) {
      return data[row * width * channels + index] ?? 0;
    }
    const bit = index * depth;
    const byte = data[row * stride + (bit >> 3)] ?? 0;
    return (byte >> (8 - depth - (bit & 7))) & most;
  };
  const toByte = (value: number): number =>
    depth === 16 ? value >> 8 : depth === 8 ? value : Math.round((value * 255) / most);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const first = column * channels;
      const out = (row * width + column) * 4;
      const a = sample(row, first);
      if (channels <= 2) {
        const grey = toByte(a);
        rgba[out] = grey;
        rgba[out + 1] = grey;
        rgba[out + 2] = grey;
        rgba[out + 3] =
          channels === 2
            ? toByte(sample(row, first + 1))
            : keyed !== undefined && keyed.length >= 1 && keyed[0] === a
              ? 0
              : 255;
      } else {
        const b = sample(row, first + 1);
        const c = sample(row, first + 2);
        rgba[out] = toByte(a);
        rgba[out + 1] = toByte(b);
        rgba[out + 2] = toByte(c);
        rgba[out + 3] =
          channels === 4
            ? toByte(sample(row, first + 3))
            : keyed !== undefined &&
                keyed.length >= 3 &&
                keyed[0] === a &&
                keyed[1] === b &&
                keyed[2] === c
              ? 0
              : 255;
      }
    }
  }
  return rgba;
}

// ---------------------------------------------------------------------------------------------
// JPEG

function jpegPixels(bytes: Uint8Array, size: JpegSize, request: DrawRequest): Pixels {
  const decoded = decodeJpeg(bytes, {
    useTArray: true,
    formatAsRGBA: true,
    // The decoder holds a file to its own bounds too, the size its header said and the work it
    // was let do: a frame that says another size further on is refused there.
    maxResolutionInMP: (size.width * size.height) / 1_000_000,
    maxMemoryUsageInMB: Math.ceil(request.workAtMost / (1024 * 1024)),
  });
  if (decoded.width !== size.width || decoded.height !== size.height) {
    throw new Error("the image is not the size its header says");
  }
  return { width: decoded.width, height: decoded.height, rgba: decoded.data };
}

/**
 * What drawing a preview holds at most, beside its pixels, for the preview it writes: its pixels
 * four bytes each, rows of sums, and what the writer holds (ADR-0287, measured).
 */
const writingWork = (edge: number): number => edge * edge * 16;

/** A kind of picture a preview is drawn from: its decoder, and how much its header says it takes. */
interface Kind<S extends PictureSize> {
  readonly pixels: (bytes: Uint8Array, size: S, request: DrawRequest) => Pixels;
  /** The most bytes decoding it holds at once: the inflated data and the samples, or the blocks. */
  readonly work: (size: S) => number;
}

/**
 * The kinds a preview is drawn from: the one place a kind is added, with its header in
 * `picture-size.ts`. A decoder is added only if it is kept up, cannot overwrite memory (written in
 * a language that cannot, or held in WebAssembly that imports nothing of the system), and is
 * under a permissive license (ADR-0287). GIF and WebP have none yet.
 */
const KINDS: { readonly [T in PictureSize["type"]]?: Kind<Extract<PictureSize, { type: T }>> } = {
  // The data inflated, once here and once in the decoder, and the pixels as samples and as four
  // bytes each: about eight bytes a pixel of eight bits at most, measured.
  "image/png": {
    pixels: pngPixels,
    work: (size) => pngDataLength(size) * 2 + size.width * size.height * 8,
  },
  // A block of 64 samples, in an array of its own, costs the decoder some 650 bytes, measured;
  // the pixels it answers four bytes each.
  "image/jpeg": {
    pixels: jpegPixels,
    work: (size) => size.blocks * 700 + size.width * size.height * 4,
  },
};

function kindOf<S extends PictureSize>(size: S): Kind<S> | undefined {
  return KINDS[size.type] as Kind<S> | undefined;
}

/**
 * The most bytes drawing a preview of a picture at a size holds at once, reckoned from its
 * header alone; nothing for a kind no preview is drawn of.
 */
export function workOf(size: PictureSize, edge: number): number | undefined {
  const kind = kindOf(size);
  return kind === undefined ? undefined : kind.work(size) + writingWork(edge);
}

// ---------------------------------------------------------------------------------------------
// Shrinking and turning

/** Where each new pixel of one side lies on the old: its first old pixel and the share of each it covers. */
interface Spans {
  readonly first: Int32Array;
  readonly count: Int32Array;
  readonly weights: Float32Array;
  readonly offsets: Int32Array;
}

function spansOf(from: number, to: number): Spans {
  const scale = from / to;
  const first = new Int32Array(to);
  const count = new Int32Array(to);
  const offsets = new Int32Array(to);
  const weights: number[] = [];
  for (let index = 0; index < to; index += 1) {
    const start = index * scale;
    const end = Math.min(from, start + scale);
    const firstPixel = Math.floor(start);
    const lastPixel = Math.min(from, Math.ceil(end));
    first[index] = firstPixel;
    count[index] = lastPixel - firstPixel;
    offsets[index] = weights.length;
    for (let pixel = firstPixel; pixel < lastPixel; pixel += 1) {
      weights.push(Math.min(end, pixel + 1) - Math.max(start, pixel));
    }
  }
  return { first, count, weights: Float32Array.from(weights), offsets };
}

/**
 * The picture shrunk to `width` by `height`, each new pixel the average of the old ones it
 * covers, in shares where it covers part of one. Opacity weighs the colours, so that a clear
 * pixel's colour does not bleed into its neighbours. Holds a row of the new picture at a time.
 */
function shrink(source: Pixels, width: number, height: number): Pixels {
  const across = spansOf(source.width, width);
  const down = spansOf(source.height, height);
  const rgba = new Uint8Array(width * height * 4);
  const row = new Float32Array(width * 4);
  const sum = new Float32Array(width * 4);
  const area = (source.width / width) * (source.height / height);
  const src = source.rgba;
  // The old row `y` shrunk across, its colours weighed by opacity, into `row`.
  const acrossRow = (y: number) => {
    const base = y * source.width * 4;
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      const firstPixel = across.first[x] ?? 0;
      const offset = across.offsets[x] ?? 0;
      const count = across.count[x] ?? 0;
      for (let k = 0; k < count; k += 1) {
        const weight = across.weights[offset + k] ?? 0;
        const at = base + (firstPixel + k) * 4;
        const alpha = (src[at + 3] ?? 0) * weight;
        r += (src[at] ?? 0) * alpha;
        g += (src[at + 1] ?? 0) * alpha;
        b += (src[at + 2] ?? 0) * alpha;
        a += alpha;
      }
      row[x * 4] = r;
      row[x * 4 + 1] = g;
      row[x * 4 + 2] = b;
      row[x * 4 + 3] = a;
    }
  };
  for (let y = 0; y < height; y += 1) {
    sum.fill(0);
    const firstRow = down.first[y] ?? 0;
    const offset = down.offsets[y] ?? 0;
    const count = down.count[y] ?? 0;
    for (let k = 0; k < count; k += 1) {
      const weight = down.weights[offset + k] ?? 0;
      acrossRow(firstRow + k);
      for (let i = 0; i < sum.length; i += 1) {
        sum[i] = (sum[i] ?? 0) + (row[i] ?? 0) * weight;
      }
    }
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const alpha = sum[x * 4 + 3] ?? 0;
      if (alpha > 0) {
        rgba[at] = Math.round((sum[x * 4] ?? 0) / alpha);
        rgba[at + 1] = Math.round((sum[x * 4 + 1] ?? 0) / alpha);
        rgba[at + 2] = Math.round((sum[x * 4 + 2] ?? 0) / alpha);
      }
      rgba[at + 3] = Math.round(alpha / area);
    }
  }
  return { width, height, rgba };
}

/** The picture turned as its camera said it is to be shown (EXIF orientation 2 to 8). */
function turned(source: Pixels, turn: number): Pixels {
  if (turn < 2 || turn > 8) {
    return source;
  }
  const { width, height } = source;
  const sideways = turnsSideways(turn);
  const outWidth = sideways ? height : width;
  const outHeight = sideways ? width : height;
  const rgba = new Uint8Array(source.rgba.length);
  const src = new Uint32Array(source.rgba.buffer, source.rgba.byteOffset, width * height);
  const out = new Uint32Array(rgba.buffer);
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let fromX = x;
      let fromY = y;
      switch (turn) {
        case 2:
          fromX = width - 1 - x;
          break;
        case 3:
          fromX = width - 1 - x;
          fromY = height - 1 - y;
          break;
        case 4:
          fromY = height - 1 - y;
          break;
        case 5:
          fromX = y;
          fromY = x;
          break;
        case 6:
          fromX = y;
          fromY = height - 1 - x;
          break;
        case 7:
          fromX = width - 1 - y;
          fromY = height - 1 - x;
          break;
        default:
          fromX = width - 1 - y;
          fromY = x;
      }
      out[y * outWidth + x] = src[fromY * width + fromX] ?? 0;
    }
  }
  return { width: outWidth, height: outHeight, rgba };
}

// ---------------------------------------------------------------------------------------------
// Colours

/** A colour profile is carried no larger than this; a larger one is left out. */
const PROFILE_BYTES_AT_MOST = 1024 * 1024;

/** What the preview is told of its colours: the profile, and a PNG's own chunks that say them. */
interface Colours {
  /** An RGB profile, whole, or none. */
  readonly profile?: Uint8Array | undefined;
  /** A PNG's chunks to carry into a PNG as they are: its profile, sRGB, gamma and primaries. */
  readonly pngChunks: readonly Uint8Array[];
}

/** Whether a profile is one of RGB, the space every preview is written in. */
function isRgbProfile(profile: Uint8Array): boolean {
  return (
    profile.length >= 128 &&
    profile[16] === 0x52 &&
    profile[17] === 0x47 &&
    profile[18] === 0x42 &&
    profile[19] === 0x20
  );
}

function pngColours(bytes: Uint8Array): Colours {
  let profile: Uint8Array | undefined;
  const carried: Uint8Array[] = [];
  for (const chunk of pngChunks(bytes)) {
    if (chunk.name === "iCCP") {
      const nul = chunk.data.indexOf(0);
      if (nul < 1 || nul > 79 || chunk.data[nul + 1] !== 0) {
        continue;
      }
      try {
        const inflated = inflateSync(chunk.data.subarray(nul + 2), {
          maxOutputLength: PROFILE_BYTES_AT_MOST,
        });
        if (isRgbProfile(inflated)) {
          profile = new Uint8Array(inflated);
          carried.push(chunk.whole);
        }
      } catch {
        // A profile that cannot be read is left out, and the preview's colours are the screen's.
      }
    } else if (chunk.name === "sRGB" || chunk.name === "gAMA" || chunk.name === "cHRM") {
      carried.push(chunk.whole);
    }
  }
  return { profile, pngChunks: carried };
}

const ICC = "ICC_PROFILE\0";

function jpegColours(bytes: Uint8Array): Colours {
  const parts = new Map<number, Uint8Array>();
  let count = 0;
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    let which = at + 1;
    while (bytes[which] === 0xff) {
      which += 1;
    }
    const marker = bytes[which];
    if (marker === undefined || marker === 0xda || marker === 0xd9) {
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at = which + 1;
      continue;
    }
    const length = ((bytes[which + 1] ?? 0) << 8) | (bytes[which + 2] ?? 0);
    const data = which + 3;
    const end = which + 1 + length;
    if (length < 2 || end > bytes.length) {
      break;
    }
    if (marker === 0xe2 && end - data > ICC.length + 2) {
      const named = [...ICC].every((char, index) => bytes[data + index] === char.charCodeAt(0));
      if (named) {
        const sequence = bytes[data + ICC.length] ?? 0;
        count = bytes[data + ICC.length + 1] ?? 0;
        parts.set(sequence, bytes.subarray(data + ICC.length + 2, end));
      }
    }
    at = end;
  }
  if (count === 0 || parts.size !== count) {
    return { pngChunks: [] };
  }
  let length = 0;
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const part = parts.get(sequence);
    if (part === undefined) {
      return { pngChunks: [] };
    }
    length += part.length;
  }
  if (length > PROFILE_BYTES_AT_MOST) {
    return { pngChunks: [] };
  }
  const profile = new Uint8Array(length);
  let offset = 0;
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const part = parts.get(sequence) ?? new Uint8Array(0);
    profile.set(part, offset);
    offset += part.length;
  }
  return isRgbProfile(profile) ? { profile, pngChunks: [] } : { pngChunks: [] };
}

// ---------------------------------------------------------------------------------------------
// Writing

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

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** The pixels as a PNG, eight bits a sample, with or without opacity, each row filtered as it packs best. */
function writePng(pixels: Pixels, opaque: boolean, colours: Colours): Uint8Array {
  const { width, height } = pixels;
  const channels = opaque ? 3 : 4;
  const rowBytes = width * channels;
  const raw = new Uint8Array(height * (rowBytes + 1));
  const current = new Uint8Array(rowBytes);
  const above = new Uint8Array(rowBytes);
  const trial = new Uint8Array(rowBytes);
  const best = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < channels; c += 1) {
        current[x * channels + c] = pixels.rgba[(y * width + x) * 4 + c] ?? 0;
      }
    }
    let bestFilter = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let filter = 0; filter < 5; filter += 1) {
      let score = 0;
      for (let i = 0; i < rowBytes; i += 1) {
        const value = current[i] ?? 0;
        const left = i >= channels ? (current[i - channels] ?? 0) : 0;
        const up = y > 0 ? (above[i] ?? 0) : 0;
        const upLeft = y > 0 && i >= channels ? (above[i - channels] ?? 0) : 0;
        const filtered =
          filter === 0
            ? value
            : filter === 1
              ? value - left
              : filter === 2
                ? value - up
                : filter === 3
                  ? value - ((left + up) >> 1)
                  : value - paeth(left, up, upLeft);
        const byte = filtered & 0xff;
        trial[i] = byte;
        score += byte < 128 ? byte : 256 - byte;
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = filter;
        best.set(trial);
      }
    }
    const at = y * (rowBytes + 1);
    raw[at] = bestFilter;
    raw.set(best, at + 1);
    above.set(current);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = opaque ? 2 : 6;
  const carried =
    colours.pngChunks.length > 0
      ? colours.pngChunks
      : colours.profile === undefined
        ? []
        : [
            pngChunk(
              "iCCP",
              concat([new TextEncoder().encode("icc\0\0"), deflateSync(colours.profile)]),
            ),
          ];
  return concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    ...carried,
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

/** The colour profile as a JPEG carries one: in parts of at most 65,519 bytes, numbered from one. */
function jpegProfileSegments(profile: Uint8Array): Uint8Array[] {
  const most = 65_535 - 2 - ICC.length - 2;
  const count = Math.ceil(profile.length / most);
  if (count > 255) {
    return [];
  }
  const segments: Uint8Array[] = [];
  for (let sequence = 1; sequence <= count; sequence += 1) {
    const part = profile.subarray((sequence - 1) * most, sequence * most);
    const segment = new Uint8Array(4 + ICC.length + 2 + part.length);
    segment[0] = 0xff;
    segment[1] = 0xe2;
    const length = segment.length - 2;
    segment[2] = length >> 8;
    segment[3] = length & 0xff;
    segment.set(new TextEncoder().encode(ICC), 4);
    segment[4 + ICC.length] = sequence;
    segment[5 + ICC.length] = count;
    segment.set(part, 6 + ICC.length);
    segments.push(segment);
  }
  return segments;
}

/** The pixels as a JPEG over white, at a quality, with the colour profile after its header. */
function writeJpeg(pixels: Pixels, quality: number, colours: Colours): Uint8Array {
  const flat = new Uint8Array(pixels.rgba.length);
  for (let at = 0; at < flat.length; at += 4) {
    const alpha = pixels.rgba[at + 3] ?? 255;
    const over = 255 - alpha;
    flat[at] = Math.round(((pixels.rgba[at] ?? 0) * alpha + 255 * over) / 255);
    flat[at + 1] = Math.round(((pixels.rgba[at + 1] ?? 0) * alpha + 255 * over) / 255);
    flat[at + 2] = Math.round(((pixels.rgba[at + 2] ?? 0) * alpha + 255 * over) / 255);
    flat[at + 3] = 255;
  }
  const written = new Uint8Array(
    encodeJpeg({ width: pixels.width, height: pixels.height, data: flat }, quality).data,
  );
  if (colours.profile === undefined) {
    return written;
  }
  // After the start, and after the header the encoder writes first where it writes one.
  let at = 2;
  if (written[2] === 0xff && written[3] === 0xe0) {
    at = 4 + (((written[4] ?? 0) << 8) | (written[5] ?? 0));
  }
  return concat([
    written.subarray(0, at),
    ...jpegProfileSegments(colours.profile),
    written.subarray(at),
  ]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The qualities a JPEG is written at, the first first, until one is within the bytes. */
const JPEG_QUALITIES = [82, 70, 55] as const;

// ---------------------------------------------------------------------------------------------

/**
 * The preview of a picture, or why there is none. Never throws: whatever a picture's bytes do to
 * the decoder ends as `failed`. A picture already within the size is written again at its own.
 */
export function drawPreview(request: DrawRequest): Drawn {
  const size = pictureSizeOf(request.bytes);
  if (size === undefined) {
    return { kind: "none", reason: "unsupported" };
  }
  const kind = kindOf(size);
  const work = workOf(size, request.edge);
  if (kind === undefined || work === undefined) {
    return { kind: "none", reason: "unsupported" };
  }
  if (work > request.workAtMost || Math.max(size.width, size.height) > request.sideAtMost) {
    return { kind: "none", reason: "too_large" };
  }
  try {
    const pixels = kind.pixels(request.bytes, size, request);
    const longer = Math.max(pixels.width, pixels.height);
    const scale = longer > request.edge ? request.edge / longer : 1;
    const small =
      scale < 1
        ? shrink(
            pixels,
            Math.max(1, Math.round(pixels.width * scale)),
            Math.max(1, Math.round(pixels.height * scale)),
          )
        : pixels;
    const shown = turned(small, size.turn);
    const colours =
      size.type === "image/png" ? pngColours(request.bytes) : jpegColours(request.bytes);
    let opaque = true;
    for (let at = 3; at < shown.rgba.length; at += 4) {
      if (shown.rgba[at] !== 255) {
        opaque = false;
        break;
      }
    }
    // A screenshot or a drawing is tried as a PNG first; a photograph goes to a JPEG.
    if (size.type === "image/png") {
      const png = writePng(shown, opaque, colours);
      if (png.length <= request.bytesAtMost) {
        return {
          kind: "drawn",
          type: "image/png",
          width: shown.width,
          height: shown.height,
          bytes: png,
        };
      }
    }
    for (const quality of JPEG_QUALITIES) {
      const written = writeJpeg(shown, quality, colours);
      if (written.length <= request.bytesAtMost) {
        return {
          kind: "drawn",
          type: "image/jpeg",
          width: shown.width,
          height: shown.height,
          bytes: written,
        };
      }
    }
    return { kind: "none", reason: "failed" };
  } catch {
    return { kind: "none", reason: "failed" };
  }
}
