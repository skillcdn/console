import { describe, expect, it } from "vitest";
import { pictureSizeOf, turnsSideways } from "./picture-size.js";
import {
  joined,
  jpegSegment,
  orientationAlone,
  pngChunk,
  tinyGif,
  tinyJpeg,
} from "./testing/picture-bytes.js";
import {
  gifPicture,
  jpegOf,
  noise,
  pngHeader,
  pngOf,
  pngOfChunks,
  quarters,
  webpPicture,
} from "./testing/picture-pixels.js";

// How large a picture says it is, before a byte of its image is decoded (ADR-0287): what a
// preview is weighed by, read off the header of a PNG or a JPEG and of nothing else.

const end = pngChunk("IEND", new Uint8Array(0));
const idat = pngChunk("IDAT", Uint8Array.of(0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01));

/** A JPEG frame of a size, its components sampled as given (across, down). */
function frame(width: number, height: number, sampled: readonly (readonly [number, number])[]) {
  return jpegSegment(
    0xc0,
    joined(
      Uint8Array.of(8, height >> 8, height & 255, width >> 8, width & 255, sampled.length),
      ...sampled.map(([across, down], index) => Uint8Array.of(index + 1, (across << 4) | down, 0)),
    ),
  );
}

const jpegStart = Uint8Array.of(0xff, 0xd8);

describe("the size of a PNG", () => {
  it("is read off its header, with its depth and kind of colour", () => {
    const size = pictureSizeOf(pngOf(30, 20, noise(), { alpha: true }));
    expect(size).toEqual({
      type: "image/png",
      width: 30,
      height: 20,
      turn: 1,
      animated: false,
      depth: 8,
      colour: 6,
      interlaced: false,
    });
  });

  it("says a picture fifty thousand pixels a side is that large, from a few bytes", () => {
    const bomb = pngOfChunks(pngHeader(50_000, 50_000), idat, end);
    expect(bomb.length).toBeLessThan(100);
    expect(pictureSizeOf(bomb)).toMatchObject({ width: 50_000, height: 50_000 });
  });

  it("says how its camera turned it, and whether frames follow its default image", () => {
    const turned = pngOfChunks(
      pngHeader(4, 2),
      pngChunk("eXIf", orientationAlone(6)),
      pngChunk("acTL", Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 0)),
      idat,
      end,
    );
    expect(pictureSizeOf(turned)).toMatchObject({ turn: 6, animated: true });
  });

  it("is nothing where a chunk runs past the file, the header is not first or says what no PNG is", () => {
    const whole = pngOf(4, 4, noise());
    expect(pictureSizeOf(whole.subarray(0, whole.length - 20))).toBeUndefined();
    expect(
      pictureSizeOf(pngOfChunks(pngChunk("tEXt", Uint8Array.of(65)), pngHeader(4, 4), idat, end)),
    ).toBeUndefined();
    expect(pictureSizeOf(pngOfChunks(pngHeader(0, 4), idat, end))).toBeUndefined();
    expect(pictureSizeOf(pngOfChunks(pngHeader(4, 4, 7, 2), idat, end))).toBeUndefined();
    expect(pictureSizeOf(pngOfChunks(pngHeader(4, 4, 8, 5), idat, end))).toBeUndefined();
    // No end.
    expect(pictureSizeOf(pngOfChunks(pngHeader(4, 4), idat))).toBeUndefined();
  });
});

describe("the size of a JPEG", () => {
  it("is read off its frame, with the blocks its components are laid out in", () => {
    const size = pictureSizeOf(jpegOf(20, 12, quarters(20, 12)));
    // Three components sampled once each: three blocks a unit, three units by two.
    expect(size).toEqual({
      type: "image/jpeg",
      width: 20,
      height: 12,
      turn: 1,
      animated: false,
      blocks: 18,
    });
  });

  it("counts the blocks of a frame sampled as cameras sample it", () => {
    const picture = joined(
      jpegStart,
      frame(4032, 3024, [
        [2, 2],
        [1, 1],
        [1, 1],
      ]),
      Uint8Array.of(0xff, 0xd9),
    );
    // Units of sixteen by sixteen: 252 by 189, four blocks of brightness and two of colour each.
    expect(pictureSizeOf(picture)).toMatchObject({ blocks: 252 * 189 * 6 });
  });

  it("says how its camera turned it", () => {
    expect(pictureSizeOf(jpegOf(8, 8, quarters(8, 8), { orientation: 6 }))).toMatchObject({
      turn: 6,
    });
    expect(turnsSideways(6)).toBe(true);
    expect(turnsSideways(3)).toBe(false);
  });

  it("is nothing for a scan before any frame, a segment past the file, a height said later or a frame no decoder reads", () => {
    const scan = jpegSegment(0xda, Uint8Array.of(1, 1, 0, 0, 63, 0));
    expect(pictureSizeOf(joined(jpegStart, scan))).toBeUndefined();
    const whole = tinyJpeg();
    expect(pictureSizeOf(whole.subarray(0, 8))).toBeUndefined();
    expect(pictureSizeOf(joined(jpegStart, frame(16, 0, [[1, 1]])))).toBeUndefined();
    expect(
      pictureSizeOf(
        joined(
          jpegStart,
          frame(16, 16, [
            [1, 1],
            [1, 1],
          ]),
        ),
      ),
    ).toBeUndefined();
    expect(
      pictureSizeOf(
        joined(
          jpegStart,
          frame(16, 16, [
            [5, 1],
            [1, 1],
            [1, 1],
          ]),
        ),
      ),
    ).toBeUndefined();
    expect(
      pictureSizeOf(
        joined(
          jpegStart,
          frame(16, 16, [
            [0, 1],
            [1, 1],
            [1, 1],
          ]),
        ),
      ),
    ).toBeUndefined();
  });
});

describe("the size of anything else", () => {
  it("is nothing: a WebP, a GIF, text, nothing at all", () => {
    expect(pictureSizeOf(webpPicture())).toBeUndefined();
    expect(pictureSizeOf(gifPicture())).toBeUndefined();
    expect(pictureSizeOf(tinyGif())).toBeUndefined();
    expect(pictureSizeOf(Uint8Array.from(Buffer.from("width=10 height=10")))).toBeUndefined();
    expect(pictureSizeOf(new Uint8Array(0))).toBeUndefined();
  });

  it("is told by its leading bytes, so a PNG is one whatever it is called", () => {
    expect(pictureSizeOf(pngOf(3, 3, noise()))?.type).toBe("image/png");
    expect(pictureSizeOf(jpegOf(8, 8, noise()))?.type).toBe("image/jpeg");
  });
});
