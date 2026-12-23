import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { imageTypeOf, keptBytesOf, UnreadablePictureError } from "./picture-bytes.js";
import {
  cameraData,
  GIF_PARTS,
  gifApplication,
  gifBlocks,
  gifFromAnEditor,
  holds,
  JPEG_PARTS,
  joined,
  jpegCameraSegment,
  jpegFromACamera,
  jpegSegment,
  orientationAlone,
  PLANTED,
  PNG_PARTS,
  pngChunk,
  pngFromACamera,
  readAsText,
  tinyGif,
  tinyJpeg,
  tinyPng,
  WEBP_PARTS,
  webpChunk,
  webpFromACamera,
  webpHeader,
  webpOf,
} from "./testing/picture-bytes.js";

// What a file is kept as (ADR-0263): a picture without what a camera or an editor wrote beside
// the image, with what it takes to show it right; a picture that cannot be read to its end not at
// all; anything else as it is.

const ascii = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, "latin1"));

/** Nothing planted beside a picture is left in the bytes. */
function expectBare(kept: Uint8Array): void {
  const text = readAsText(kept);
  for (const word of PLANTED) {
    expect(text).not.toContain(word);
  }
}

/**
 * What a file is kept as, held to what holds of every picture: nothing planted is left in it, it
 * is no larger than it was sent, and kept again it is the same.
 */
function keptOf(sent: Uint8Array): Uint8Array {
  const kept = keptBytesOf(sent);
  expectBare(kept);
  expect(kept.length).toBeLessThanOrEqual(sent.length);
  expect(keptBytesOf(kept)).toEqual(kept);
  return kept;
}

describe("a JPEG handed in", () => {
  it("is kept without the camera's data, the editor's, the press's, the thumbnail, the words and what follows its end", () => {
    const sent = jpegFromACamera();
    const kept = keptBytesOf(sent);
    expectBare(kept);
    // The image, whole and in order: its tables, its frame and both its scans.
    expect(kept).toEqual(
      joined(
        JPEG_PARTS.start,
        JPEG_PARTS.density,
        JPEG_PARTS.profile,
        JPEG_PARTS.transform,
        JPEG_PARTS.tables,
        JPEG_PARTS.frame,
        JPEG_PARTS.codes,
        JPEG_PARTS.firstScan,
        JPEG_PARTS.secondScan,
        JPEG_PARTS.end,
      ),
    );
    expect(imageTypeOf(kept)).toBe("image/jpeg");
  });

  it("keeps how it is turned, and that alone of the camera's data, whichever byte order the camera wrote in", () => {
    for (const little of [true, false]) {
      const sent = joined(
        JPEG_PARTS.start,
        jpegCameraSegment(cameraData({ orientation: 6, little })),
        JPEG_PARTS.tables,
        JPEG_PARTS.frame,
        JPEG_PARTS.codes,
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      );
      const kept = keptBytesOf(sent);
      expectBare(kept);
      expect(kept).toEqual(
        joined(
          JPEG_PARTS.start,
          jpegCameraSegment(orientationAlone(6)),
          JPEG_PARTS.tables,
          JPEG_PARTS.frame,
          JPEG_PARTS.codes,
          JPEG_PARTS.firstScan,
          JPEG_PARTS.end,
        ),
      );
    }
  });

  it("keeps no camera's data where the picture is upright, or where its turn cannot be read", () => {
    const withData = (data: Uint8Array) =>
      joined(
        JPEG_PARTS.start,
        jpegCameraSegment(data),
        JPEG_PARTS.tables,
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      );
    const bare = joined(JPEG_PARTS.start, JPEG_PARTS.tables, JPEG_PARTS.firstScan, JPEG_PARTS.end);
    expect(keptBytesOf(withData(cameraData({ orientation: 1 })))).toEqual(bare);
    expect(keptBytesOf(withData(cameraData({ orientation: 9 })))).toEqual(bare);
    // A directory said to lie past the data, one said to hold more entries than there is room
    // for, a mark that is not the camera's, and nothing at all.
    const lost = cameraData({ orientation: 6 });
    lost.set([0xff, 0xff, 0xff, 0x7f], 4);
    expect(keptBytesOf(withData(lost))).toEqual(bare);
    const crowded = cameraData({ orientation: 6 });
    crowded.set([0xff, 0xff], 8);
    expect(keptBytesOf(withData(crowded))).toEqual(bare);
    const unmarked = cameraData({ orientation: 6 });
    unmarked.set([0x00, 0x00], 2);
    expect(keptBytesOf(withData(unmarked))).toEqual(bare);
    expect(keptBytesOf(withData(new Uint8Array(0)))).toEqual(bare);
  });

  it("keeps one turn, the first, where a file carries the camera's data twice", () => {
    const kept = keptBytesOf(
      joined(
        JPEG_PARTS.start,
        jpegCameraSegment(cameraData({ orientation: 6 })),
        jpegCameraSegment(cameraData({ orientation: 3 })),
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      ),
    );
    expect(kept).toEqual(
      joined(
        JPEG_PARTS.start,
        jpegCameraSegment(orientationAlone(6)),
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      ),
    );
  });

  it("keeps the density of its pixels without the smaller copy a file carries after it", () => {
    const image = [
      JPEG_PARTS.tables,
      JPEG_PARTS.frame,
      JPEG_PARTS.codes,
      JPEG_PARTS.firstScan,
      JPEG_PARTS.end,
    ];
    // The header's fourteen bytes, the last two the size of a smaller copy, and the copy.
    const withCopy = jpegSegment(
      0xe0,
      joined(ascii("JFIF\0"), Uint8Array.of(1, 2, 0, 0, 1, 0, 1, 2, 2), ascii("Harbour Road")),
    );
    // The same header saying it carries no copy, its length saying so too.
    expect(keptOf(joined(JPEG_PARTS.start, withCopy, ...image))).toEqual(
      joined(JPEG_PARTS.start, JPEG_PARTS.density, ...image),
    );
    for (const beside of [
      // The copy in each of the three forms the header's extension gives it.
      jpegSegment(0xe0, joined(ascii("JFXX\0"), Uint8Array.of(0x10), ascii("Harbour Road"))),
      jpegSegment(0xe0, joined(ascii("JFXX\0"), Uint8Array.of(0x11, 1, 1), ascii("Harbour Road"))),
      jpegSegment(0xe0, joined(ascii("JFXX\0"), Uint8Array.of(0x13, 2, 2), ascii("Harbour Road"))),
      // A header cut short of its fourteen bytes, which says no density a reader takes.
      jpegSegment(0xe0, joined(ascii("JFIF\0"), Uint8Array.of(1, 2, 0, 0, 1, 0, 1, 9))),
    ]) {
      expect(keptOf(joined(JPEG_PARTS.start, beside, ...image))).toEqual(
        joined(JPEG_PARTS.start, ...image),
      );
    }
  });

  it("keeps how its colours are coded in the twelve bytes that say it, and nothing written after them", () => {
    const image = [JPEG_PARTS.tables, JPEG_PARTS.frame, JPEG_PARTS.firstScan, JPEG_PARTS.end];
    const long = jpegSegment(
      0xee,
      joined(ascii("Adobe"), Uint8Array.of(0, 100, 0, 0, 0, 0, 1), ascii("Harbour Road")),
    );
    expect(keptOf(joined(JPEG_PARTS.start, long, ...image))).toEqual(
      joined(JPEG_PARTS.start, JPEG_PARTS.transform, ...image),
    );
    // Shorter than the twelve, it says nothing a reader takes.
    const short = jpegSegment(0xee, joined(ascii("Adobe"), Uint8Array.of(0, 100, 0, 0)));
    expect(keptOf(joined(JPEG_PARTS.start, short, ...image))).toEqual(
      joined(JPEG_PARTS.start, ...image),
    );
  });

  it("keeps the segments its layout names as the image, and no other, known or not", () => {
    // The frames of every kind, the tables of codes among them, the tables, the count of lines,
    // the restart interval, and what a picture kept in several sizes has.
    const named = [
      0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf,
      0xdb, 0xdc, 0xdd, 0xde, 0xdf,
    ];
    const image = joined(
      JPEG_PARTS.start,
      ...named.map((marker) => jpegSegment(marker, Uint8Array.of(marker, 1, 2, 3))),
      JPEG_PARTS.firstScan,
      JPEG_PARTS.end,
    );
    expect(keptOf(image)).toEqual(image);
    // Every other marker a segment can stand under: the reserved ones, an application's under
    // each of its sixteen, the extensions and the comment.
    const others: number[] = [];
    for (let marker = 0x02; marker <= 0xfe; marker += 1) {
      // Not the ones that stand alone, the start, the end and the scan.
      if (!named.includes(marker) && (marker < 0xd0 || marker > 0xda)) {
        others.push(marker);
      }
    }
    const kept = keptOf(
      joined(
        JPEG_PARTS.start,
        ...others.map((marker) => jpegSegment(marker, ascii("Harbour Road"))),
        JPEG_PARTS.tables,
        // Markers that stand alone where no scan is: a restart, and one of no use.
        Uint8Array.of(0xff, 0xd3, 0xff, 0x01),
        JPEG_PARTS.frame,
        JPEG_PARTS.codes,
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      ),
    );
    expect(kept).toEqual(
      joined(
        JPEG_PARTS.start,
        JPEG_PARTS.tables,
        JPEG_PARTS.frame,
        JPEG_PARTS.codes,
        JPEG_PARTS.firstScan,
        JPEG_PARTS.end,
      ),
    );
  });

  it("comes through whole as it is made: in one scan or in several, in four inks, with restarts", () => {
    const frame = (...components: number[]) =>
      jpegSegment(
        0xc0,
        joined(
          Uint8Array.of(8, 0, 1, 0, 1, components.length),
          ...components.map((component) => Uint8Array.of(component, 0x11, 0)),
        ),
      );
    const scan = (...components: number[]) =>
      jpegSegment(
        0xda,
        joined(
          Uint8Array.of(components.length),
          ...components.map((component) => Uint8Array.of(component, 0)),
          Uint8Array.of(0, 63, 0),
        ),
      );
    const oneScan = joined(
      JPEG_PARTS.start,
      JPEG_PARTS.density,
      JPEG_PARTS.tables,
      frame(1),
      JPEG_PARTS.codes,
      scan(1),
      Uint8Array.of(0x12, 0x34, 0xff, 0x00, 0x56),
      JPEG_PARTS.end,
    );
    // Four inks, which the segment before the profile says how to read.
    const fourInks = joined(
      JPEG_PARTS.start,
      jpegSegment(0xee, joined(ascii("Adobe"), Uint8Array.of(0, 100, 0x80, 0, 0, 0, 2))),
      JPEG_PARTS.profile,
      JPEG_PARTS.tables,
      frame(1, 2, 3, 4),
      JPEG_PARTS.codes,
      scan(1, 2, 3, 4),
      Uint8Array.of(0x9a, 0xbc, 0xde),
      JPEG_PARTS.end,
    );
    // A restart after every block: the interval, then the marks between the blocks.
    const restarts = joined(
      JPEG_PARTS.start,
      JPEG_PARTS.density,
      JPEG_PARTS.tables,
      jpegSegment(0xdd, Uint8Array.of(0, 1)),
      frame(1),
      JPEG_PARTS.codes,
      scan(1),
      Uint8Array.of(0x12, 0xff, 0xd0, 0x34, 0xff, 0xd1, 0x56, 0xff, 0xd2, 0x78),
      JPEG_PARTS.end,
    );
    // Several scans, as a picture that sharpens as it loads has, is what `tinyJpeg` is.
    for (const sent of [oneScan, tinyJpeg(), fourInks, restarts]) {
      expect(keptOf(sent)).toEqual(sent);
    }
  });

  it("is refused where it cannot be read to its end", () => {
    const whole = tinyJpeg();
    for (const broken of [
      // Cut in its scan, cut in a segment, and without its end.
      whole.subarray(0, whole.length - 4),
      whole.subarray(0, 12),
      whole.subarray(0, whole.length - 2),
      // A segment said to be longer than the file, and one shorter than its own length.
      joined(JPEG_PARTS.start, Uint8Array.of(0xff, 0xe1, 0xff, 0xff), ascii("Exif")),
      joined(JPEG_PARTS.start, Uint8Array.of(0xff, 0xdb, 0x00, 0x01), JPEG_PARTS.end),
      // Something that is no marker where one must stand, and a second start.
      joined(JPEG_PARTS.start, JPEG_PARTS.density, ascii("Harbour Road"), JPEG_PARTS.end),
      joined(JPEG_PARTS.start, JPEG_PARTS.start, JPEG_PARTS.end),
      // Its first three bytes alone.
      Uint8Array.of(0xff, 0xd8, 0xff),
    ]) {
      expect(() => keptBytesOf(broken)).toThrow(UnreadablePictureError);
    }
  });
});

describe("a PNG handed in", () => {
  it("is kept without its words, its time, the camera's data, chunks nobody knows and what follows its end, with its colours", () => {
    const kept = keptBytesOf(pngFromACamera());
    expectBare(kept);
    expect(readAsText(kept)).not.toContain("someone");
    expect(kept).toEqual(
      joined(
        PNG_PARTS.signature,
        PNG_PARTS.header,
        PNG_PARTS.profile,
        PNG_PARTS.gamma,
        PNG_PARTS.pixels,
        PNG_PARTS.end,
      ),
    );
  });

  it("keeps how it is turned, and that alone of the camera's data, as a chunk whose check holds", () => {
    const kept = keptBytesOf(pngFromACamera(8));
    expectBare(kept);
    const turn = orientationAlone(8);
    expect(holds(kept, turn)).toBe(true);
    // The chunk as a reader checks it: its length, its name, the data, and the check over both.
    const at = Buffer.from(kept).indexOf(Buffer.from("eXIf", "latin1"));
    expect(Buffer.from(kept).readUInt32BE(at - 4)).toBe(turn.length);
    expect(keptBytesOf(kept)).toEqual(kept);
    expect(kept.length).toBeLessThan(pngFromACamera(8).length);
  });

  it("keeps its end as the twelve bytes an end is, whatever a file wrote into it", () => {
    const sent = joined(
      PNG_PARTS.signature,
      PNG_PARTS.header,
      PNG_PARTS.pixels,
      pngChunk("IEND", ascii("in the end: Harbour Road")),
    );
    expect(keptOf(sent)).toEqual(tinyPng());
  });

  it("keeps no chunk of another length than its layout gives it", () => {
    // A gamma is four bytes, a density nine, a header thirteen: more is not that chunk, nor less.
    const sent = joined(
      PNG_PARTS.signature,
      PNG_PARTS.header,
      pngChunk("gAMA", joined(Uint8Array.of(0, 0, 0xb1, 0x8f), ascii("Harbour Road"))),
      pngChunk("gAMA", Uint8Array.of(0, 0)),
      pngChunk("pHYs", joined(new Uint8Array(9), ascii("Harbour Road"))),
      pngChunk("IHDR", joined(new Uint8Array(13), ascii("Harbour Road"))),
      PNG_PARTS.pixels,
      PNG_PARTS.end,
    );
    expect(keptOf(sent)).toEqual(tinyPng());
  });

  it("comes through whole as it is made: with a palette, transparency, a colour profile and a density, moving or still", () => {
    const paletted = joined(
      PNG_PARTS.signature,
      pngChunk("IHDR", Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 3, 0, 0, 0)),
      PNG_PARTS.profile,
      pngChunk("pHYs", Uint8Array.of(0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1)),
      pngChunk("PLTE", Uint8Array.of(59, 111, 212, 0, 0, 0)),
      pngChunk("tRNS", Uint8Array.of(128, 255)),
      pngChunk("bKGD", Uint8Array.of(1)),
      pngChunk("IDAT", deflateSync(Uint8Array.of(0, 0))),
      PNG_PARTS.end,
    );
    // Two frames: how many there are, each one's place and time, and the second one's pixels.
    const frameControl = (sequence: number) =>
      pngChunk(
        "fcTL",
        joined(
          Uint8Array.of(0, 0, 0, sequence, 0, 0, 0, 1, 0, 0, 0, 1),
          new Uint8Array(8),
          Uint8Array.of(0, 1, 0, 10, 0, 0),
        ),
      );
    const moving = joined(
      PNG_PARTS.signature,
      PNG_PARTS.header,
      pngChunk("acTL", Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 0)),
      frameControl(0),
      PNG_PARTS.pixels,
      frameControl(1),
      pngChunk("fdAT", joined(Uint8Array.of(0, 0, 0, 2), deflateSync(Uint8Array.of(0, 1, 2, 3)))),
      PNG_PARTS.end,
    );
    for (const sent of [paletted, moving]) {
      expect(keptOf(sent)).toEqual(sent);
    }
  });

  it("is refused where it cannot be read to its end", () => {
    const whole = tinyPng();
    const endless = joined(PNG_PARTS.signature, PNG_PARTS.header);
    const long = joined(PNG_PARTS.signature, Uint8Array.of(0xff, 0xff, 0xff, 0xff), ascii("IDAT"));
    for (const broken of [
      whole.subarray(0, whole.length - 1),
      whole.subarray(0, 8),
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13),
      endless,
      long,
    ]) {
      expect(() => keptBytesOf(broken)).toThrow(UnreadablePictureError);
    }
  });
});

describe("a WebP handed in", () => {
  it("is kept without the camera's data, the editor's, chunks nobody knows and what follows its end, its header saying so", () => {
    const kept = keptBytesOf(webpFromACamera());
    expectBare(kept);
    // The profile is still said to follow; the camera's data and the editor's no longer.
    expect(kept).toEqual(webpOf(webpHeader(0x20), WEBP_PARTS.profile, WEBP_PARTS.image));
    expect(imageTypeOf(kept)).toBe("image/webp");
  });

  it("keeps how it is turned, and that alone of the camera's data, its header saying it is there", () => {
    const kept = keptBytesOf(webpFromACamera(3));
    expectBare(kept);
    const turn = joined(ascii("EXIF"), Uint8Array.of(26, 0, 0, 0), orientationAlone(3));
    expect(kept).toEqual(
      webpOf(webpHeader(0x20 | 0x08), WEBP_PARTS.profile, WEBP_PARTS.image, turn),
    );
    expect(keptBytesOf(kept)).toEqual(kept);
  });

  it("reads the camera's data behind the six bytes some writers put before it, and keeps none in a file without a header", () => {
    const prefixed = joined(
      ascii("EXIF"),
      Uint8Array.of(6 + cameraData({ orientation: 5 }).length, 0, 0, 0),
      ascii("Exif\0\0"),
      cameraData({ orientation: 5 }),
    );
    const kept = keptBytesOf(webpOf(webpHeader(0x08), WEBP_PARTS.image, prefixed));
    expect(holds(kept, orientationAlone(5))).toBe(true);
    expectBare(kept);
    // A plain file has no header to say the data follows: it is kept as its image alone.
    expect(keptBytesOf(webpOf(WEBP_PARTS.image, prefixed))).toEqual(webpOf(WEBP_PARTS.image));
  });

  /** A frame of a moving WebP: its place, its size and its time, then the chunks put inside it. */
  const frame = (...inside: readonly Uint8Array[]) =>
    webpChunk(
      "ANMF",
      joined(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 0, 0), ...inside),
    );
  const looping = webpChunk("ANIM", Uint8Array.of(255, 255, 255, 255, 0, 0));

  it("comes through whole where it moves: how it loops, and each frame with its place, its time and its image", () => {
    const sent = webpOf(
      webpHeader(0x02 | 0x10),
      looping,
      frame(WEBP_PARTS.image),
      frame(
        webpChunk("ALPH", Uint8Array.of(0, 255)),
        webpChunk("VP8L", Uint8Array.of(0x2f, 0, 0, 0, 0, 0)),
      ),
      // A frame whose image lacks its pad byte, the frame's size saying so.
      frame(WEBP_PARTS.image.subarray(0, WEBP_PARTS.image.length - 1)),
    );
    expect(keptOf(sent)).toEqual(sent);
  });

  it("keeps of a frame its place, its time and its image, and no other chunk put inside it", () => {
    const sent = webpOf(
      webpHeader(0x02),
      looping,
      frame(
        webpChunk("NOTE", ascii("Harbour Road")),
        WEBP_PARTS.image,
        webpChunk("EXIF", cameraData({ orientation: 6 })),
        webpChunk("XMP ", ascii("<x:xmpmeta>37.5665</x:xmpmeta>")),
      ),
      // What follows the image in this frame is odd in size and lacks its pad byte: the frame's
      // size is even once it is gone.
      frame(WEBP_PARTS.image, ascii("NOTE"), Uint8Array.of(3, 0, 0, 0, 1, 2, 3)),
    );
    expect(keptOf(sent)).toEqual(
      webpOf(webpHeader(0x02), looping, frame(WEBP_PARTS.image), frame(WEBP_PARTS.image)),
    );
    for (const broken of [
      // A frame shorter than its place, its size and its time; a chunk inside one said to be
      // longer than the frame; and a frame that ends within a chunk's name.
      webpOf(webpHeader(0x02), webpChunk("ANMF", new Uint8Array(12))),
      webpOf(webpHeader(0x02), frame(ascii("VP8 "), Uint8Array.of(200, 0, 0, 0, 1, 2, 3, 4))),
      webpOf(webpHeader(0x02), frame(WEBP_PARTS.image, ascii("VP8 "))),
    ]) {
      expect(() => keptBytesOf(broken)).toThrow(UnreadablePictureError);
    }
  });

  it("keeps its header and its looping in the bytes that say them, and nothing written after them", () => {
    const sent = webpOf(
      webpChunk(
        "VP8X",
        joined(Uint8Array.of(0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0), ascii("Harbour Road")),
      ),
      webpChunk("ANIM", joined(Uint8Array.of(255, 255, 255, 255, 0, 0), ascii("Harbour Road"))),
      frame(WEBP_PARTS.image),
    );
    expect(keptOf(sent)).toEqual(webpOf(webpHeader(0x02), looping, frame(WEBP_PARTS.image)));
    // Shorter than the bytes that say them, they say nothing: the image alone is left.
    const short = webpOf(
      webpChunk("VP8X", Uint8Array.of(0x02, 0, 0, 0)),
      webpChunk("ANIM", Uint8Array.of(255, 255)),
      WEBP_PARTS.image,
    );
    expect(keptOf(short)).toEqual(webpOf(WEBP_PARTS.image));
  });

  it("keeps a last chunk that lacks its pad byte as it is, and is refused where it cannot be read to its end", () => {
    const whole = webpOf(webpHeader(0), WEBP_PARTS.image);
    // The pad byte of the last chunk left out, the size of the file saying so.
    const unpadded = whole.slice(0, whole.length - 1);
    new DataView(unpadded.buffer).setUint32(4, unpadded.length - 8, true);
    expect(keptBytesOf(unpadded)).toEqual(unpadded);
    const beyond = whole.slice();
    new DataView(beyond.buffer).setUint32(4, whole.length, true);
    const chunkBeyond = whole.slice();
    new DataView(chunkBeyond.buffer).setUint32(16, 0xffffffff, true);
    for (const broken of [
      whole.subarray(0, whole.length - 3),
      whole.subarray(0, 12),
      beyond,
      chunkBeyond,
    ]) {
      expect(() => keptBytesOf(broken)).toThrow(UnreadablePictureError);
    }
  });
});

describe("a GIF handed in", () => {
  it("is kept without its words, the editor's data, text drawn over it and what follows its end, with its looping and its colours", () => {
    const kept = keptBytesOf(gifFromAnEditor());
    expectBare(kept);
    expect(kept).toEqual(
      joined(
        GIF_PARTS.screen,
        GIF_PARTS.looping,
        GIF_PARTS.profile,
        GIF_PARTS.timing,
        GIF_PARTS.frame,
        GIF_PARTS.end,
      ),
    );
    expect(imageTypeOf(kept)).toBe("image/gif");
  });

  it("comes through whole where it moves: how it loops, and each frame with its time", () => {
    const sent = joined(
      GIF_PARTS.screen,
      GIF_PARTS.looping,
      GIF_PARTS.profile,
      GIF_PARTS.timing,
      GIF_PARTS.frame,
      Uint8Array.of(0x21, 0xf9, 4, 9, 20, 0, 1, 0),
      GIF_PARTS.frame,
      gifApplication("ANIMEXTS1.0", Uint8Array.of(1, 3, 0)),
      GIF_PARTS.end,
    );
    expect(keptOf(sent)).toEqual(sent);
  });

  it("keeps of what times a frame and of what loops the picture the bytes that do, and no block put after them", () => {
    const words = gifBlocks(ascii("Harbour Road"));
    const sent = joined(
      GIF_PARTS.screen,
      // How it loops and how a frame is timed, each with blocks of words after its own.
      joined(Uint8Array.of(0x21, 0xff, 11), ascii("NETSCAPE2.0"), Uint8Array.of(3, 1, 0, 0), words),
      joined(Uint8Array.of(0x21, 0xf9, 4, 0, 10, 0, 0), words),
      GIF_PARTS.frame,
      // Under the same labels, blocks that are neither.
      joined(Uint8Array.of(0x21, 0xf9), words),
      gifApplication("NETSCAPE2.0", ascii("Harbour Road")),
      gifApplication("ANIMEXTS1.0", Uint8Array.of(2, 0, 0)),
      GIF_PARTS.end,
    );
    expect(keptOf(sent)).toEqual(
      joined(GIF_PARTS.screen, GIF_PARTS.looping, GIF_PARTS.timing, GIF_PARTS.frame, GIF_PARTS.end),
    );
  });

  it("is refused where it cannot be read to its end", () => {
    const whole = tinyGif();
    for (const broken of [
      // Without its end, cut in its frame, cut in its screen, and with a block nobody knows.
      whole.subarray(0, whole.length - 1),
      whole.subarray(0, whole.length - 4),
      whole.subarray(0, 10),
      joined(GIF_PARTS.screen, Uint8Array.of(0x99), GIF_PARTS.end),
      // An extension whose blocks run past the file.
      joined(GIF_PARTS.screen, Uint8Array.of(0x21, 0xfe, 200), ascii("Harbour Road")),
    ]) {
      expect(() => keptBytesOf(broken)).toThrow(UnreadablePictureError);
    }
  });
});

describe("the ways into the board's files", () => {
  it("are one: nothing keeps a file there but what keeps a picture without what is beside its image", () => {
    const source = dirname(fileURLToPath(import.meta.url));
    const files = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          // The stores themselves, and what the tests and the preview are made of.
          return entry.name === "adapters" || entry.name === "testing" ? [] : files(path);
        }
        return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
      });
    const texts = files(source).map(
      (file) => [relative(source, file).replaceAll("\\", "/"), readFileSync(file, "utf8")] as const,
    );
    const holding = (what: RegExp) =>
      texts
        .filter(([, text]) => what.test(text))
        .map(([file]) => file)
        .toSorted();
    // The transcript keeps what a session held on a shelf of its own, apart from the board's files.
    expect(holding(/\bblobs\s*\.\s*put\(/)).toEqual([
      "db/queries/transcript.ts",
      "picture-bytes.ts",
    ]);
    const transcript = readFileSync(join(source, "db/queries/transcript.ts"), "utf8");
    for (const [put] of transcript.matchAll(/\bblobs\.put\([^;]*;/g)) {
      expect(put).toMatch(/shelf|transcript:/);
    }
    // Its pictures among it, which are kept without what is beside their image as well
    // (ADR-0278): the one put of a picture there takes what keptBytesOf answered.
    const pictures = [...transcript.matchAll(/\bblobs\.put\(picture\b/g)];
    expect(pictures).toHaveLength(1);
    expect(transcript).toMatch(
      /export async function addTranscriptFile\([^)]*readonly picture: \(\) => KeptBytes;[^)]*\)/s,
    );
    // And nothing but keptBytesOf says bytes are kept so: no cast past it anywhere else.
    expect(holding(/\bas\s+KeptBytes\b/)).toEqual(["picture-bytes.ts"]);
  });
});

describe("any file handed in", () => {
  it("is kept as it is where its bytes are no picture's, whatever it is called", () => {
    for (const bytes of [
      ascii("# Notes\n\nTaken on Harbour Road.\n"),
      ascii("%PDF-1.7 Harbour Road"),
      ascii("RIFF\x10\0\0\0WAVEfmt Harbour Road"),
      ascii("GIF88a not one"),
      Uint8Array.of(0xff, 0xd8),
      new Uint8Array(0),
    ]) {
      expect(keptBytesOf(bytes)).toBe(bytes);
    }
  });

  it("is never kept larger than it was sent, and a picture kept once is kept the same again", () => {
    for (const sent of [
      jpegFromACamera(6),
      pngFromACamera(6),
      webpFromACamera(6),
      gifFromAnEditor(),
      tinyJpeg(),
      tinyPng(),
      tinyGif(),
    ]) {
      const kept = keptBytesOf(sent);
      expect(kept.length).toBeLessThanOrEqual(sent.length);
      expect(keptBytesOf(kept)).toEqual(kept);
    }
  });

  it("leaves the bytes it was sent as they are, whatever kind of array they came in", () => {
    for (const sent of [
      jpegFromACamera(6),
      pngFromACamera(6),
      webpFromACamera(6),
      gifFromAnEditor(),
    ]) {
      // What is kept is written into a copy: a `slice` of the runtime's own array of bytes is a
      // view of the same bytes, and writing into one would change what was sent.
      const buffer = Buffer.from(sent);
      const kept = keptBytesOf(buffer);
      expect(Uint8Array.from(buffer)).toEqual(sent);
      expect(Uint8Array.from(kept)).toEqual(keptBytesOf(sent));
      expect(kept.length).toBeLessThan(sent.length);
    }
  });
});

describe("what keeping a picture costs", () => {
  // A file is cut into as many parts as its sender likes, a few bytes each. Keeping it costs one
  // copy of the file, which what is kept is written into, however many parts there are. What is
  // counted here is what the call asks for, never the clock, which says another thing on a busy
  // machine: a tenth of the largest file is parts enough, a hundred thousand of them and more.
  const SIZE = 1024 * 1024;

  /** A file of about that size: its start, the same few bytes over and over, and its end. */
  function repeated(
    start: Uint8Array,
    part: Uint8Array,
    end: Uint8Array = new Uint8Array(0),
  ): Uint8Array {
    const times = Math.floor((SIZE - start.length - end.length) / part.length);
    return joined(start, Buffer.alloc(times * part.length, part), end);
  }

  /**
   * What keeping a file asks for: how many arrays of bytes are made, views of another among
   * them, and how many bytes in all.
   */
  function costOfKeeping(file: Uint8Array): {
    outcome: "kept" | "refused";
    arrays: number;
    bytes: number;
  } {
    const cost = { arrays: 0, bytes: 0 };
    class Counted extends Uint8Array {
      constructor(source: number | ArrayBuffer | Uint8Array, from?: number, length?: number) {
        if (typeof source === "number") {
          super(source);
          cost.bytes += source;
        } else if (ArrayBuffer.isView(source)) {
          super(source);
          cost.bytes += source.length;
        } else {
          // A view of bytes that are there already.
          super(source, from, length);
        }
        cost.arrays += 1;
      }
    }
    // The file as an array whose views are counted, as every array made while it is kept is.
    const sent = new Counted(file);
    cost.arrays = 0;
    cost.bytes = 0;
    vi.stubGlobal("Uint8Array", Counted);
    try {
      keptBytesOf(sent);
      return { outcome: "kept", ...cost };
    } catch (error) {
      if (!(error instanceof UnreadablePictureError)) {
        throw error;
      }
      return { outcome: "refused", ...cost };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  const empty = new Uint8Array(0);
  const files: readonly (readonly [string, "kept" | "refused", () => Uint8Array])[] = [
    [
      "a JPEG of markers that stand alone",
      "refused",
      () => repeated(JPEG_PARTS.start, Uint8Array.of(0xff, 0x01)),
    ],
    ["a JPEG of fill", "refused", () => repeated(JPEG_PARTS.start, Uint8Array.of(0xff))],
    [
      "a JPEG whose scan is fill",
      "refused",
      () => repeated(joined(JPEG_PARTS.start, jpegSegment(0xda, empty)), Uint8Array.of(0xff)),
    ],
    [
      "a JPEG of tables of nothing",
      "kept",
      () => repeated(JPEG_PARTS.start, jpegSegment(0xdb, empty), JPEG_PARTS.end),
    ],
    [
      "a JPEG of headers, a smaller copy after each",
      "kept",
      () =>
        repeated(
          JPEG_PARTS.start,
          jpegSegment(
            0xe0,
            joined(ascii("JFIF\0"), Uint8Array.of(1, 2, 0, 0, 1, 0, 1, 1, 1, 9, 9, 9)),
          ),
          JPEG_PARTS.end,
        ),
    ],
    [
      "a JPEG of a camera's data that says no turn",
      "kept",
      () => repeated(JPEG_PARTS.start, jpegCameraSegment(cameraData()), JPEG_PARTS.end),
    ],
    [
      "a PNG of chunks of no pixels, without an end",
      "refused",
      () => repeated(PNG_PARTS.signature, pngChunk("IDAT", empty)),
    ],
    [
      "a PNG of chunks of no pixels",
      "kept",
      () => repeated(PNG_PARTS.signature, pngChunk("IDAT", empty), PNG_PARTS.end),
    ],
    [
      "a PNG of chunks nobody knows, a chunk of no pixels after each",
      "kept",
      () =>
        repeated(
          PNG_PARTS.signature,
          joined(pngChunk("prVt", empty), pngChunk("IDAT", empty)),
          PNG_PARTS.end,
        ),
    ],
    [
      "a GIF of timings of no block, without an end",
      "refused",
      () => repeated(GIF_PARTS.screen, Uint8Array.of(0x21, 0xf9, 0)),
    ],
    [
      "a GIF of words in blocks of one byte, without an end",
      "refused",
      () => repeated(joined(GIF_PARTS.screen, Uint8Array.of(0x21, 0xfe)), Uint8Array.of(1)),
    ],
    ["a GIF of timings", "kept", () => repeated(GIF_PARTS.screen, GIF_PARTS.timing, GIF_PARTS.end)],
    [
      "a WebP of chunks of no bytes",
      "kept",
      () => webpOf(repeated(empty, joined(webpChunk("NOTE", empty), webpChunk("ALPH", empty)))),
    ],
    [
      "a WebP of one frame of chunks of no bytes",
      "kept",
      () =>
        webpOf(
          webpChunk(
            "ANMF",
            repeated(
              new Uint8Array(16),
              joined(webpChunk("NOTE", empty), webpChunk("ALPH", empty)),
            ),
          ),
        ),
    ],
  ];

  for (const [name, outcome, made] of files) {
    it(`is one copy of the file, however many parts it is cut into: ${name}`, () => {
      const file = made();
      const cost = costOfKeeping(file);
      expect(cost.outcome).toBe(outcome);
      // The copy that what is kept is written into, and the part of it that was written.
      expect(cost.arrays).toBeLessThanOrEqual(2);
      expect(cost.bytes).toBeLessThanOrEqual(file.length);
    });
  }
});
