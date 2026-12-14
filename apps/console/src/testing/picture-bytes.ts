import { crc32, deflateSync } from "node:zlib";

// Pictures for the tests, built byte by byte: each is laid out as its kind is, with what a camera
// or an editor writes beside the image where a test asks for it. Everything in them is invented:
// the place, the device, the words. Not compiled.

const ascii = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, "latin1"));

/** The parts one after another, as one run of bytes. */
export function joined(...parts: readonly Uint8Array[]): Uint8Array {
  return Uint8Array.from(Buffer.concat(parts));
}

function u16(value: number, little: boolean): Uint8Array {
  const out = Buffer.alloc(2);
  if (little) {
    out.writeUInt16LE(value);
  } else {
    out.writeUInt16BE(value);
  }
  return out;
}

function u32(value: number, little: boolean): Uint8Array {
  const out = Buffer.alloc(4);
  if (little) {
    out.writeUInt32LE(value);
  } else {
    out.writeUInt32BE(value);
  }
  return out;
}

/** The device a camera's data names, and the words planted beside the pictures: what must be gone. */
export const PLANTED = ["Acme Cam", "Harbour Road", "37.5665"] as const;

/**
 * A camera's data (TIFF), in the byte order asked for: the device, how the picture is turned
 * where an orientation is given, and a directory of where it was taken.
 */
export function cameraData(
  options: { readonly orientation?: number; readonly little?: boolean } = {},
): Uint8Array {
  const little = options.little ?? true;
  const make = ascii("Acme Cam\0");
  const count = options.orientation === undefined ? 2 : 3;
  const directoryEnd = 8 + 2 + count * 12 + 4;
  const place = directoryEnd + make.length;
  const entry = (tag: number, type: number, values: number, value: Uint8Array) =>
    joined(u16(tag, little), u16(type, little), u32(values, little), value);
  return joined(
    ascii(little ? "II" : "MM"),
    u16(42, little),
    u32(8, little),
    u16(count, little),
    entry(0x010f, 2, make.length, u32(directoryEnd, little)),
    ...(options.orientation === undefined
      ? []
      : [entry(0x0112, 3, 1, joined(u16(options.orientation, little), u16(0, little)))]),
    entry(0x8825, 4, 1, u32(place, little)),
    u32(0, little),
    make,
    // Where it was taken: one entry, north, and no directory after it.
    u16(1, little),
    entry(0x0001, 2, 2, ascii("N\0\0\0")),
    u32(0, little),
    ascii("37.5665 Harbour Road"),
  );
}

/** A camera's data that says how the picture is turned and nothing else, as the console writes it. */
export function orientationAlone(orientation: number): Uint8Array {
  return joined(
    // Its order and its mark, the directory's place, and one entry in it.
    Uint8Array.of(0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1),
    // The orientation: one short number.
    Uint8Array.of(0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0),
    // No directory after it.
    Uint8Array.of(0, 0, 0, 0),
  );
}

/** A chunk of a PNG: its length, its name, its data, and the check over the name and the data. */
export function pngChunk(name: string, data: Uint8Array): Uint8Array {
  const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** The parts of a PNG one pixel large: its header, its pixel and its end, each a whole chunk. */
export const PNG_PARTS = {
  signature: PNG_SIGNATURE,
  header: pngChunk("IHDR", Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0)),
  profile: pngChunk("iCCP", joined(ascii("Invented profile\0\0"), deflateSync(ascii("colours")))),
  gamma: pngChunk("gAMA", u32(45455, false)),
  pixels: pngChunk("IDAT", deflateSync(Uint8Array.of(0, 59, 111, 212))),
  end: pngChunk("IEND", new Uint8Array(0)),
} as const;

/** A PNG one pixel large with nothing beside the image: what a test hands in where any picture does. */
export function tinyPng(): Uint8Array {
  return joined(PNG_PARTS.signature, PNG_PARTS.header, PNG_PARTS.pixels, PNG_PARTS.end);
}

/** A PNG as a camera's app saves one: words, a time, the camera's data, and bytes after its end. */
export function pngFromACamera(orientation?: number): Uint8Array {
  return joined(
    PNG_PARTS.signature,
    PNG_PARTS.header,
    PNG_PARTS.profile,
    PNG_PARTS.gamma,
    pngChunk("tEXt", ascii("Comment\0taken on Harbour Road")),
    pngChunk("iTXt", ascii("XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta>37.5665</x:xmpmeta>")),
    pngChunk("zTXt", joined(ascii("Author\0\0"), deflateSync(ascii("someone")))),
    pngChunk("tIME", Uint8Array.of(0x07, 0xea, 12, 14, 9, 30, 0)),
    pngChunk("eXIf", cameraData(orientation === undefined ? {} : { orientation })),
    pngChunk("prVt", ascii("Harbour Road")),
    PNG_PARTS.pixels,
    PNG_PARTS.end,
    ascii("after the end: Harbour Road"),
  );
}

/** A segment of a JPEG: its marker, its length, which counts itself, and its data. */
export function jpegSegment(marker: number, data: Uint8Array): Uint8Array {
  return joined(Uint8Array.of(0xff, marker), u16(data.length + 2, false), data);
}

/** The parts of a JPEG's image, each a whole segment: its tables, its frame and its scans. */
export const JPEG_PARTS = {
  start: Uint8Array.of(0xff, 0xd8),
  density: jpegSegment(0xe0, joined(ascii("JFIF\0"), Uint8Array.of(1, 2, 0, 0, 1, 0, 1, 0, 0))),
  profile: jpegSegment(0xe2, joined(ascii("ICC_PROFILE\0"), Uint8Array.of(1, 1), ascii("colours"))),
  transform: jpegSegment(0xee, joined(ascii("Adobe"), Uint8Array.of(0, 100, 0, 0, 0, 0, 1))),
  tables: jpegSegment(
    0xdb,
    Uint8Array.from({ length: 65 }, (_, at) => (at === 0 ? 0 : 16)),
  ),
  frame: jpegSegment(0xc2, Uint8Array.of(8, 0, 1, 0, 1, 1, 1, 0x11, 0)),
  codes: jpegSegment(0xc4, Uint8Array.of(0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)),
  // Two scans, as a picture that sharpens as it loads has: bytes of 0xff stuffed with a zero, a
  // restart between, and fill before the marker that follows.
  firstScan: joined(
    jpegSegment(0xda, Uint8Array.of(1, 1, 0, 0, 0, 0)),
    Uint8Array.of(0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00),
  ),
  secondScan: joined(
    jpegSegment(0xda, Uint8Array.of(1, 1, 0, 1, 63, 0)),
    Uint8Array.of(0x78, 0x9a, 0xff),
  ),
  end: Uint8Array.of(0xff, 0xd9),
} as const;

/** The segment of a JPEG that carries a camera's data. */
export function jpegCameraSegment(data: Uint8Array): Uint8Array {
  return jpegSegment(0xe1, joined(ascii("Exif\0\0"), data));
}

/**
 * A JPEG as a phone's camera saves one: the camera's data and the editor's, the press's, a
 * thumbnail, words, another picture's place, and a film after its end.
 */
export function jpegFromACamera(orientation?: number): Uint8Array {
  return joined(
    JPEG_PARTS.start,
    JPEG_PARTS.density,
    jpegSegment(0xe0, joined(ascii("JFXX\0"), Uint8Array.of(0x13, 1, 1, 9, 9, 9))),
    jpegCameraSegment(cameraData(orientation === undefined ? {} : { orientation })),
    jpegSegment(
      0xe1,
      ascii("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>37.5665 Harbour Road</x:xmpmeta>"),
    ),
    JPEG_PARTS.profile,
    jpegSegment(0xe2, joined(ascii("MPF\0"), ascii("MM\0*Harbour Road"))),
    jpegSegment(0xed, ascii("Photoshop 3.0\x008BIM Harbour Road")),
    jpegSegment(0xeb, ascii("JP\0\0 signed by Acme Cam")),
    JPEG_PARTS.transform,
    jpegSegment(0xfe, ascii("taken on Harbour Road")),
    JPEG_PARTS.tables,
    JPEG_PARTS.frame,
    JPEG_PARTS.codes,
    JPEG_PARTS.firstScan,
    jpegSegment(0xfe, ascii("between the scans: Harbour Road")),
    JPEG_PARTS.secondScan,
    JPEG_PARTS.end,
    ascii("ftypmp42 a film after the end, on Harbour Road"),
  );
}

/** A JPEG with nothing beside the image. */
export function tinyJpeg(): Uint8Array {
  return joined(
    JPEG_PARTS.start,
    JPEG_PARTS.density,
    JPEG_PARTS.tables,
    JPEG_PARTS.frame,
    JPEG_PARTS.codes,
    JPEG_PARTS.firstScan,
    JPEG_PARTS.secondScan,
    JPEG_PARTS.end,
  );
}

/** A chunk of a WebP: its name, its size, its data, and a byte more where the size is odd. */
export function webpChunk(name: string, data: Uint8Array): Uint8Array {
  return joined(ascii(name), u32(data.length, true), data, new Uint8Array(data.length % 2));
}

/** The parts of a WebP's image, each a whole chunk; the image's bytes are an odd number, padded. */
export const WEBP_PARTS = {
  profile: webpChunk("ICCP", ascii("colours!")),
  image: webpChunk("VP8 ", Uint8Array.of(0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 1, 0, 1, 0, 7)),
} as const;

/** A WebP's header chunk: what follows it, by its flags, on a canvas one pixel large. */
export function webpHeader(flags: number): Uint8Array {
  return webpChunk("VP8X", Uint8Array.of(flags, 0, 0, 0, 0, 0, 0, 0, 0, 0));
}

/** The chunks as one WebP file. */
export function webpOf(...chunks: readonly Uint8Array[]): Uint8Array {
  const body = joined(ascii("WEBP"), ...chunks);
  return joined(ascii("RIFF"), u32(body.length, true), body);
}

/** A WebP as a camera's app saves one: a profile, the camera's data, the editor's, and more. */
export function webpFromACamera(orientation?: number): Uint8Array {
  return joined(
    webpOf(
      // A profile, the camera's data and the editor's follow.
      webpHeader(0x20 | 0x08 | 0x04),
      WEBP_PARTS.profile,
      WEBP_PARTS.image,
      webpChunk("EXIF", cameraData(orientation === undefined ? {} : { orientation })),
      webpChunk("XMP ", ascii("<x:xmpmeta>37.5665 Harbour Road</x:xmpmeta>")),
      webpChunk("NOTE", ascii("Harbour Road")),
    ),
    ascii("after the end: Harbour Road"),
  );
}

/** The data as a GIF carries it: in blocks of up to 255 bytes, each led by its size, and an empty one last. */
export function gifBlocks(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < data.length; at += 255) {
    const block = data.subarray(at, at + 255);
    parts.push(Uint8Array.of(block.length), block);
  }
  return joined(...parts, Uint8Array.of(0));
}

/** What an application wrote into a GIF, under its name of eleven characters. */
export function gifApplication(name: string, data: Uint8Array): Uint8Array {
  return joined(Uint8Array.of(0x21, 0xff, 11), ascii(name), gifBlocks(data));
}

/** The parts of a GIF's image: its screen with two colours, how it loops, and one frame. */
export const GIF_PARTS = {
  screen: joined(ascii("GIF89a"), Uint8Array.of(1, 0, 1, 0, 0x80, 0, 0), new Uint8Array(6)),
  looping: gifApplication("NETSCAPE2.0", Uint8Array.of(1, 0, 0)),
  profile: gifApplication("ICCRGBG1012", ascii("colours")),
  timing: Uint8Array.of(0x21, 0xf9, 4, 0, 10, 0, 0, 0),
  frame: joined(
    // Its place, a table of two colours of its own, and its pixels.
    Uint8Array.of(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80),
    new Uint8Array(6),
    Uint8Array.of(2),
    gifBlocks(Uint8Array.of(0x44, 0x01)),
  ),
  end: Uint8Array.of(0x3b),
} as const;

/** A GIF as an editor saves one: words, the editor's data, words drawn over it, and more. */
export function gifFromAnEditor(): Uint8Array {
  return joined(
    GIF_PARTS.screen,
    GIF_PARTS.looping,
    GIF_PARTS.profile,
    joined(Uint8Array.of(0x21, 0xfe), gifBlocks(ascii("made on Harbour Road"))),
    gifApplication("XMP DataXMP", ascii("<x:xmpmeta>37.5665 Harbour Road</x:xmpmeta>")),
    joined(
      Uint8Array.of(0x21, 0x01, 12, 0, 0, 0, 0, 1, 0, 1, 0, 8, 8, 1, 0),
      gifBlocks(ascii("Harbour Road")),
    ),
    GIF_PARTS.timing,
    GIF_PARTS.frame,
    GIF_PARTS.end,
    ascii("after the end: Harbour Road"),
  );
}

/** A GIF with nothing beside the image. */
export function tinyGif(): Uint8Array {
  return joined(GIF_PARTS.screen, GIF_PARTS.timing, GIF_PARTS.frame, GIF_PARTS.end);
}

/** The bytes as text, each byte a character: to look for words in. */
export function readAsText(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

/** Whether the part lies whole within the bytes. */
export function holds(bytes: Uint8Array, part: Uint8Array): boolean {
  return Buffer.from(bytes).includes(Buffer.from(part));
}
