import { deflateSync } from "node:zlib";
import { encode as encodeJpeg } from "jpeg-js";
import { joined, jpegSegment, orientationAlone, pngChunk } from "./picture-bytes.js";

// Pictures with pixels in them, for the tests of previews (ADR-0287): drawn here from a function
// of each pixel, laid out as their kind is, with what a test asks for beside the image. Not
// compiled.

const ascii = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, "latin1"));

/** A pixel's red, green, blue and opacity, each 0 to 255. */
export type Rgba = readonly [number, number, number, number];

/** What colour a picture is at a place. */
export type PixelAt = (x: number, y: number) => Rgba;

/** Numbers that look random and are the same on every run, from a seed. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Noise: every pixel another colour, as a photograph's grain or a hostile picture is. */
export function noise(seed = 1): PixelAt {
  const next = seeded(seed);
  return () => [Math.floor(next() * 256), Math.floor(next() * 256), Math.floor(next() * 256), 255];
}

/** Four quarters of four colours, for telling which way a picture was turned. */
export function quarters(width: number, height: number): PixelAt {
  return (x, y) => {
    const right = x >= width / 2;
    const lower = y >= height / 2;
    if (!right && !lower) {
      return [255, 0, 0, 255];
    }
    if (right && !lower) {
      return [0, 255, 0, 255];
    }
    if (!right) {
      return [0, 0, 255, 255];
    }
    return [255, 255, 0, 255];
  };
}

function u32(value: number): Uint8Array {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

/** A PNG's header: its width, its height, its depth, its kind of colour and whether it is interlaced. */
export function pngHeader(
  width: number,
  height: number,
  depth = 8,
  colour = 6,
  interlaced = false,
): Uint8Array {
  return pngChunk(
    "IHDR",
    joined(u32(width), u32(height), Uint8Array.of(depth, colour, 0, 0, interlaced ? 1 : 0)),
  );
}

/** Rows of samples as a PNG's image data has them before it is deflated: unfiltered, each sample of `depth` bits. */
export function pngRows(rows: readonly (readonly number[])[], depth = 8): Uint8Array {
  return joined(
    ...rows.map((samples) => {
      const row = new Uint8Array(1 + Math.ceil((samples.length * depth) / 8));
      samples.forEach((sample, index) => {
        for (let bit = 0; bit < depth; bit += 1) {
          if ((sample >> (depth - 1 - bit)) & 1) {
            const at = index * depth + bit;
            row[1 + (at >> 3)] = (row[1 + (at >> 3)] ?? 0) | (0x80 >> (at & 7));
          }
        }
      });
      return row;
    }),
  );
}

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/**
 * A PNG of eight bits a channel, with or without opacity, its rows unfiltered, and the chunks
 * asked for between its header and its pixels.
 */
export function pngOf(
  width: number,
  height: number,
  pixel: PixelAt,
  options: { readonly alpha?: boolean; readonly chunks?: readonly Uint8Array[] } = {},
): Uint8Array {
  const alpha = options.alpha ?? false;
  const channels = alpha ? 4 : 3;
  const row = 1 + width * channels;
  const raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      const at = y * row + 1 + x * channels;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
      if (alpha) {
        raw[at + 3] = a;
      }
    }
  }
  return joined(
    PNG_SIGNATURE,
    pngHeader(width, height, 8, alpha ? 6 : 2),
    ...(options.chunks ?? []),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  );
}

/** A PNG made of the chunks given, after its signature: for one that lies. */
export function pngOfChunks(...chunks: readonly Uint8Array[]): Uint8Array {
  return joined(PNG_SIGNATURE, ...chunks);
}

/** An ICC profile, invented: a header that says what it is of, RGB unless told, and bytes that mark it. */
export function rgbProfile(bytes = 600, space = "RGB "): Uint8Array {
  const profile = new Uint8Array(bytes);
  new DataView(profile.buffer).setUint32(0, bytes);
  profile.set(ascii(`${space}XYZ `), 16);
  profile.set(ascii("acsp"), 36);
  profile.set(ascii("invented colours"), 128);
  return profile;
}

/** A PNG's profile chunk, its profile deflated. */
export function pngProfile(profile: Uint8Array): Uint8Array {
  return pngChunk("iCCP", joined(ascii("Invented\0\0"), deflateSync(profile)));
}

/**
 * A JPEG at a quality, with the orientation a camera writes and an ICC profile in parts of the
 * size asked for, where given, after its first segment.
 */
export function jpegOf(
  width: number,
  height: number,
  pixel: PixelAt,
  options: {
    readonly quality?: number;
    readonly orientation?: number;
    readonly profile?: Uint8Array;
    readonly profilePart?: number;
  } = {},
): Uint8Array {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      const at = (y * width + x) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = 255;
    }
  }
  const encoded = Uint8Array.from(encodeJpeg({ data, width, height }, options.quality ?? 90).data);
  const first = 4 + ((encoded[4] ?? 0) << 8) + (encoded[5] ?? 0);
  const added: Uint8Array[] = [];
  if (options.orientation !== undefined) {
    added.push(jpegSegment(0xe1, joined(ascii("Exif\0\0"), orientationAlone(options.orientation))));
  }
  if (options.profile !== undefined) {
    const part = options.profilePart ?? 60_000;
    const count = Math.ceil(options.profile.length / part);
    for (let at = 0; at < count; at += 1) {
      added.push(
        jpegSegment(
          0xe2,
          joined(
            ascii("ICC_PROFILE\0"),
            Uint8Array.of(at + 1, count),
            options.profile.subarray(at * part, (at + 1) * part),
          ),
        ),
      );
    }
  }
  return joined(encoded.subarray(0, first), ...added, encoded.subarray(first));
}

/** The start of a WebP and of a GIF, each with a size in its header: kinds no preview is drawn of. */
export function webpPicture(): Uint8Array {
  const vp8l = joined(ascii("VP8L"), Uint8Array.of(5, 0, 0, 0, 0x2f, 0, 0, 0, 0, 0));
  const out = joined(ascii("RIFF"), new Uint8Array(4), ascii("WEBP"), vp8l);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

export function gifPicture(): Uint8Array {
  return joined(
    ascii("GIF89a"),
    Uint8Array.of(1, 0, 1, 0, 0, 0, 0),
    Uint8Array.of(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0),
    Uint8Array.of(2, 2, 0x44, 0x01, 0),
    Uint8Array.of(0x3b),
  );
}

/** Where a PNG's chunk of a name starts in it, for a test that changes one. */
export function pngChunkAt(bytes: Uint8Array, name: string): number {
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);
    if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === name) {
      return at;
    }
    at += 12 + length;
  }
  return -1;
}
