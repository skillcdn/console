import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { imageTypeOf, keptBytesOf, UnreadablePictureError } from "./picture-bytes.js";
import {
  cameraData,
  GIF_PARTS,
  gifFromAnEditor,
  holds,
  JPEG_PARTS,
  joined,
  jpegCameraSegment,
  jpegFromACamera,
  orientationAlone,
  PLANTED,
  PNG_PARTS,
  pngFromACamera,
  readAsText,
  tinyGif,
  tinyJpeg,
  tinyPng,
  WEBP_PARTS,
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
    const keeping = files(source)
      .filter((file) => /\bblobs\s*\.\s*put\(/.test(readFileSync(file, "utf8")))
      .map((file) => relative(source, file).replaceAll("\\", "/"));
    // The transcript keeps what a session held on a shelf of its own, apart from the board's files.
    expect(keeping.sort()).toEqual(["db/queries/transcript.ts", "picture-bytes.ts"]);
    const transcript = readFileSync(join(source, "db/queries/transcript.ts"), "utf8");
    for (const [put] of transcript.matchAll(/\bblobs\.put\([^;]*;/g)) {
      expect(put).toMatch(/shelf|transcript:/);
    }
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

  it("is read in one pass, however it is made up: a file of the largest size that is nothing but markers", () => {
    const fill = new Uint8Array(10 * 1024 * 1024).fill(0xff);
    fill.set([0xff, 0xd8], 0);
    const scan = fill.slice();
    scan.set([0xff, 0xda, 0x00, 0x02], 2);
    const started = performance.now();
    expect(() => keptBytesOf(fill)).toThrow(UnreadablePictureError);
    expect(() => keptBytesOf(scan)).toThrow(UnreadablePictureError);
    // Blocks of a GIF one byte each, to the end of the file.
    const blocks = new Uint8Array(10 * 1024 * 1024).fill(1);
    blocks.set(joined(GIF_PARTS.screen, Uint8Array.of(0x21, 0xfe)), 0);
    expect(() => keptBytesOf(blocks)).toThrow(UnreadablePictureError);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
