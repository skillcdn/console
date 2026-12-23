import { deflateSync, inflateSync } from "node:zlib";
import { decode as decodePng } from "fast-png";
import { decode as decodeJpeg } from "jpeg-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pictureSizeOf } from "../picture-size.js";
import { joined, pngChunk } from "../testing/picture-bytes.js";
import {
  gifPicture,
  jpegOf,
  noise,
  type PixelAt,
  pngChunkAt,
  pngHeader,
  pngOf,
  pngOfChunks,
  pngProfile,
  quarters,
  rgbProfile,
  webpPicture,
} from "../testing/picture-pixels.js";
import { type Drawn, type DrawRequest, drawPreview, workOf } from "./draw.js";

// A preview drawn from a picture (ADR-0287): decoded within the bounds its header is weighed by,
// shrunk, turned upright, and written again with its colours and nothing else beside it.

// The decoders, counted: a picture refused by its header is never handed to one.
const decoded = vi.hoisted(() => ({ png: 0, jpeg: 0 }));
vi.mock("fast-png", async (original) => {
  const real = await original<typeof import("fast-png")>();
  return {
    ...real,
    decode: (...args: Parameters<typeof real.decode>) => {
      decoded.png += 1;
      return real.decode(...args);
    },
  };
});
vi.mock("jpeg-js", async (original) => {
  const real = await original<typeof import("jpeg-js")>();
  return {
    ...real,
    decode: (...args: Parameters<typeof real.decode>) => {
      decoded.jpeg += 1;
      return real.decode(...args);
    },
  };
});

beforeEach(() => {
  decoded.png = 0;
  decoded.jpeg = 0;
});

// One picture here is a screenful, as they come; the others are small, and drawn smaller still.
const SMALL = 128;
const bounds = (edge: number): Omit<DrawRequest, "bytes"> => ({
  edge,
  bytesAtMost: edge * edge,
  workAtMost: 320 * 1024 * 1024,
  sideAtMost: 16_384,
});

function drawn(
  bytes: Uint8Array,
  edge = 512,
  more: Partial<DrawRequest> = {},
): Drawn & { kind: "drawn" } {
  const answer = drawPreview({ bytes, ...bounds(edge), ...more });
  if (answer.kind !== "drawn") {
    throw new Error(`no preview: ${answer.reason}`);
  }
  // What it says it is, its bytes say: its kind, its size, upright, within the bytes.
  const size = pictureSizeOf(answer.bytes);
  expect(size).toMatchObject({
    type: answer.type,
    width: answer.width,
    height: answer.height,
    turn: 1,
  });
  expect(Math.max(answer.width, answer.height)).toBeLessThanOrEqual(edge);
  expect(answer.bytes.length).toBeLessThanOrEqual(more.bytesAtMost ?? edge * edge);
  return answer;
}

/** The colour of a preview at a place, read back with the decoders. */
function colourAt(answer: Drawn & { kind: "drawn" }, x: number, y: number): number[] {
  if (answer.type === "image/png") {
    const png = decodePng(answer.bytes);
    const channels = png.channels;
    const at = (y * png.width + x) * channels;
    return [...png.data.subarray(at, at + channels)];
  }
  const jpeg = decodeJpeg(answer.bytes, { useTArray: true, formatAsRGBA: true });
  const at = (y * jpeg.width + x) * 4;
  return [...jpeg.data.subarray(at, at + 4)];
}

function near(colour: readonly number[], expected: readonly number[], within = 24): void {
  expected.forEach((value, index) => {
    expect(Math.abs((colour[index] ?? -999) - value)).toBeLessThanOrEqual(within);
  });
}

/** What a PNG's chunk of a name holds, or nothing. */
function chunkData(bytes: Uint8Array, name: string): Uint8Array | undefined {
  const at = pngChunkAt(bytes, name);
  if (at < 0) {
    return undefined;
  }
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);
  return bytes.subarray(at + 8, at + 8 + length);
}

/** The ICC profile a JPEG carries, its parts put together, or nothing. */
function jpegProfile(bytes: Uint8Array): Uint8Array | undefined {
  const parts: Uint8Array[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda) {
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
    const data = bytes.subarray(at + 4, at + 2 + length);
    if (
      bytes[at + 1] === 0xe2 &&
      Buffer.from(data.subarray(0, 12)).toString("latin1") === "ICC_PROFILE\0"
    ) {
      parts.push(data.subarray(14));
    }
    at += 2 + length;
  }
  return parts.length === 0 ? undefined : joined(...parts);
}

describe("a preview of a PNG", () => {
  it("of a screenful is shrunk to the size, and goes to a JPEG where a PNG of it is past the bytes", () => {
    const answer = drawn(pngOf(1200, 800, noise()));
    expect(answer).toMatchObject({ type: "image/jpeg", width: 512, height: 341 });
  });

  it("of a drawing stays a PNG, its colours averaged over the pixels each new one covers", () => {
    const answer = drawn(pngOf(200, 150, quarters(200, 150)), SMALL);
    expect(answer).toMatchObject({ type: "image/png", width: 128, height: 96 });
    near(colourAt(answer, 3, 3), [255, 0, 0]);
    near(colourAt(answer, 124, 3), [0, 255, 0]);
    near(colourAt(answer, 3, 92), [0, 0, 255]);
    near(colourAt(answer, 124, 92), [255, 255, 0]);
    // Black and white columns, two to each new pixel: grey.
    const stripes: PixelAt = (x) => (x % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]);
    near(colourAt(drawn(pngOf(1024, 4, stripes)), 100, 1), [128, 128, 128], 2);
  });

  it("keeps its transparency, and carries its colour profile and nothing else written beside it", () => {
    const profile = rgbProfile();
    const clear: PixelAt = (x) => (x < 100 ? [200, 30, 30, 255] : [0, 0, 0, 0]);
    const picture = pngOf(200, 100, clear, {
      alpha: true,
      chunks: [
        pngProfile(profile),
        pngChunk("tEXt", Uint8Array.from(Buffer.from("Comment\0taken on Harbour Road"))),
        pngChunk("gAMA", Uint8Array.of(0, 0, 0xb1, 0x8f)),
      ],
    });
    const answer = drawn(picture, SMALL);
    expect(answer.type).toBe("image/png");
    near(colourAt(answer, 12, 12), [200, 30, 30, 255]);
    expect(colourAt(answer, 112, 12)[3]).toBe(0);
    const carried = chunkData(answer.bytes, "iCCP");
    expect(carried).toBeDefined();
    const nul = carried?.indexOf(0) ?? 0;
    expect(new Uint8Array(inflateSync(carried?.subarray(nul + 2) ?? new Uint8Array(0)))).toEqual(
      profile,
    );
    expect(chunkData(answer.bytes, "gAMA")).toBeDefined();
    expect(Buffer.from(answer.bytes).includes("Harbour Road")).toBe(false);
  });

  it("written as a JPEG, is laid over white where it was clear", () => {
    const grainy = noise(3);
    const half: PixelAt = (x, y) => (x < 150 ? grainy(x, y) : [10, 10, 10, 0]);
    const answer = drawn(pngOf(300, 200, half, { alpha: true }), SMALL, { bytesAtMost: 10_000 });
    expect(answer.type).toBe("image/jpeg");
    near(colourAt(answer, 120, 50), [255, 255, 255]);
  });

  it("of a palette with a transparent entry, and of sixteen bits a sample, is in its colours", () => {
    const palette = pngOfChunks(
      pngHeader(2, 1, 8, 3),
      pngChunk("PLTE", Uint8Array.of(0, 0, 255, 255, 0, 0)),
      pngChunk("tRNS", Uint8Array.of(0)),
      pngChunk("IDAT", deflateSync(Uint8Array.of(0, 0, 1))),
      pngChunk("IEND", new Uint8Array(0)),
    );
    const small = drawn(palette);
    expect(colourAt(small, 0, 0)[3]).toBe(0);
    near(colourAt(small, 1, 0), [255, 0, 0, 255], 0);
    const deep = pngOfChunks(
      pngHeader(1, 1, 16, 2),
      pngChunk("IDAT", deflateSync(Uint8Array.of(0, 0xff, 0xff, 0x80, 0x00, 0x00, 0x10))),
      pngChunk("IEND", new Uint8Array(0)),
    );
    near(colourAt(drawn(deep), 0, 0), [255, 128, 0], 0);
  });

  it("of an animated PNG is its default image", () => {
    const red: PixelAt = () => [255, 0, 0, 255];
    const still = pngOf(4, 4, red);
    const frameData = deflateSync(new Uint8Array(4 * (1 + 4 * 3)).fill(0x40));
    const animated = pngOfChunks(
      pngHeader(4, 4, 8, 2),
      pngChunk("acTL", Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 0)),
      still.subarray(pngChunkAt(still, "IDAT"), pngChunkAt(still, "IEND")),
      pngChunk("fcTL", new Uint8Array(26)),
      pngChunk("fdAT", joined(Uint8Array.of(0, 0, 0, 2), frameData)),
      pngChunk("IEND", new Uint8Array(0)),
    );
    expect(pictureSizeOf(animated)?.animated).toBe(true);
    near(colourAt(drawn(animated), 2, 2), [255, 0, 0], 0);
  });
});

describe("a preview of a JPEG", () => {
  it("is turned as its camera said, and says no turn of its own", () => {
    const answer = drawn(jpegOf(200, 150, quarters(200, 150), { orientation: 6 }), SMALL);
    expect(answer).toMatchObject({ width: 96, height: 128 });
    // A quarter turn clockwise: what was at the bottom left is at the top left.
    near(colourAt(answer, 5, 5), [0, 0, 255], 40);
    near(colourAt(answer, 90, 5), [255, 0, 0], 40);
    near(colourAt(answer, 5, 122), [255, 255, 0], 40);
    near(colourAt(answer, 90, 122), [0, 255, 0], 40);
  });

  it("carries its colour profile, whole across the parts it came in", () => {
    const profile = rgbProfile(150_000);
    const answer = drawn(jpegOf(140, 60, quarters(140, 60), { profile, profilePart: 60_000 }));
    expect(jpegProfile(answer.bytes)).toEqual(profile);
  });

  it("leaves out a profile it did not get whole", () => {
    const profile = rgbProfile(150_000);
    const picture = jpegOf(140, 60, quarters(140, 60), { profile, profilePart: 60_000 });
    // The second of three parts, its name spoiled.
    const second = Buffer.from(picture).indexOf("ICC_PROFILE\0\u0002", 0, "latin1");
    const spoiled = Uint8Array.from(picture);
    spoiled[second] = 0x58;
    expect(jpegProfile(drawn(spoiled).bytes)).toBeUndefined();
  });
});

describe("a picture refused", () => {
  it("that says it is fifty thousand pixels a side is too large, and no decoder sees it", () => {
    const bomb = pngOfChunks(
      pngHeader(50_000, 50_000),
      pngChunk("IDAT", deflateSync(new Uint8Array(64))),
      pngChunk("IEND", new Uint8Array(0)),
    );
    expect(drawPreview({ bytes: bomb, ...bounds(512) })).toEqual({
      kind: "none",
      reason: "too_large",
    });
    expect(decoded.png).toBe(0);
  });

  it("that would take more than the work it is let do, or a side past the longest, is too large", () => {
    const picture = pngOf(64, 64, noise());
    const size = pictureSizeOf(picture);
    const work = size === undefined ? 0 : (workOf(size, 512) ?? 0);
    expect(drawPreview({ bytes: picture, ...bounds(512), workAtMost: work - 1 }).kind).toBe("none");
    expect(drawPreview({ bytes: picture, ...bounds(512), workAtMost: work }).kind).toBe("drawn");
    // The one drawn, and only it, was decoded.
    expect(decoded.png).toBe(1);
    expect(drawPreview({ bytes: picture, ...bounds(512), sideAtMost: 63 })).toEqual({
      kind: "none",
      reason: "too_large",
    });
    expect(
      drawPreview({ bytes: jpegOf(16, 16, noise()), ...bounds(512), sideAtMost: 15 }).kind,
    ).toBe("none");
    expect(decoded.jpeg).toBe(0);
  });

  it("whose data inflates past what its header says is not drawn, nor inflated further", () => {
    // A hundred pixels by a hundred, and fifty megabytes of data deflated to a few dozen kilobytes.
    const bomb = pngOfChunks(
      pngHeader(100, 100),
      pngChunk("IDAT", deflateSync(new Uint8Array(50 * 1024 * 1024))),
      pngChunk("IEND", new Uint8Array(0)),
    );
    expect(drawPreview({ bytes: bomb, ...bounds(512) })).toEqual({
      kind: "none",
      reason: "failed",
    });
    expect(decoded.png).toBe(0);
  });

  it("whose colour profile inflates past its bound is drawn without it, the decoder never handed it", () => {
    const bomb = pngChunk(
      "iCCP",
      joined(Uint8Array.from(Buffer.from("x\0\0")), deflateSync(new Uint8Array(64 * 1024 * 1024))),
    );
    const answer = drawn(pngOf(40, 40, quarters(40, 40), { chunks: [bomb] }));
    expect(chunkData(answer.bytes, "iCCP")).toBeUndefined();
  });

  it("whose image is not the size its header says is not drawn", () => {
    // The header says a hundred rows, the data holds fifty.
    const real = pngOf(100, 50, noise());
    const lying = pngOfChunks(
      pngHeader(100, 100, 8, 2),
      real.subarray(pngChunkAt(real, "IDAT"), pngChunkAt(real, "IEND")),
      pngChunk("IEND", new Uint8Array(0)),
    );
    expect(drawPreview({ bytes: lying, ...bounds(512) })).toEqual({
      kind: "none",
      reason: "failed",
    });
    // A JPEG whose frame says one size and whose second frame another.
    const jpeg = jpegOf(64, 64, noise());
    const frameAt = Buffer.from(jpeg).indexOf(Uint8Array.of(0xff, 0xc0));
    const frame = Uint8Array.from(
      jpeg.subarray(
        frameAt,
        frameAt + 2 + ((jpeg[frameAt + 2] ?? 0) << 8) + (jpeg[frameAt + 3] ?? 0),
      ),
    );
    frame[6] = 16;
    frame[8] = 16;
    const twice = joined(jpeg.subarray(0, frameAt), frame, jpeg.subarray(frameAt));
    expect(pictureSizeOf(twice)).toMatchObject({ width: 16, height: 16 });
    expect(drawPreview({ bytes: twice, ...bounds(512) })).toEqual({
      kind: "none",
      reason: "failed",
    });
  });

  it("of bytes that are no image past their header is not drawn", () => {
    const png = pngOf(64, 64, noise());
    const broken = Uint8Array.from(png);
    broken.fill(0x55, pngChunkAt(png, "IDAT") + 10, pngChunkAt(png, "IDAT") + 200);
    expect(drawPreview({ bytes: broken, ...bounds(512) }).kind).toBe("none");
  });

  it("of a kind no preview is drawn of, a WebP or a GIF, is not one", () => {
    expect(drawPreview({ bytes: webpPicture(), ...bounds(512) })).toEqual({
      kind: "none",
      reason: "unsupported",
    });
    expect(drawPreview({ bytes: gifPicture(), ...bounds(512) })).toEqual({
      kind: "none",
      reason: "unsupported",
    });
    expect(
      drawPreview({ bytes: Uint8Array.from(Buffer.from("not a picture")), ...bounds(512) }),
    ).toEqual({
      kind: "none",
      reason: "unsupported",
    });
  });

  it("that cannot be written within the bytes is not one", () => {
    expect(
      drawPreview({ bytes: pngOf(150, 150, noise()), ...bounds(SMALL), bytesAtMost: 500 }),
    ).toEqual({
      kind: "none",
      reason: "failed",
    });
  });
});
