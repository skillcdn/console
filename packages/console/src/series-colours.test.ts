import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CHART_SERIES, seriesClass } from "./charts.js";
import { CONSOLE_TOKENS } from "./tokens.js";

// The colours a series of a chart is drawn in (ADR-0123), as the stylesheet's tokens have them.
// They were chosen by checks and not by eye, and are changed by the same (ADR-0134): that any
// two stand apart, also to a reader who does not tell red from green, that each stands out on
// the console's light grounds and on a dark one, and that none is a colour the console already
// means something by.

const read = (name: string): Promise<string> =>
  readFile(fileURLToPath(new URL(`./styles/${name}`, import.meta.url)), "utf8");

/** A token's value as the stylesheet's root sets it. */
function colourOf(tokens: string, name: string): string {
  const found = new RegExp(`^  ${name}: (#[0-9a-f]{6});$`, "m").exec(tokens);
  if (found?.[1] === undefined) {
    throw new Error(`${name} is not a colour of the tokens`);
  }
  return found[1];
}

/** The six, in their order. */
const sixOf = (tokens: string): string[] =>
  Array.from({ length: CHART_SERIES }, (_, index) => colourOf(tokens, `--sc-series-${index + 1}`));

/** How much light of red, green and blue a colour is. */
const lightOf = (hex: string): number[] =>
  [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

type Matrix = readonly (readonly number[])[];

const times = (matrix: Matrix, vector: readonly number[]): number[] =>
  matrix.map((row) => row.reduce((sum, share, at) => sum + share * (vector[at] ?? 0), 0));

/** What a reader sees of a colour's light: all of it, or by the simulation of Machado and others (2009). */
const SIGHTS: Readonly<Record<"full" | "protanopia" | "deuteranopia", Matrix>> = {
  full: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
};

/** A colour in OKLab as a reader sees it, a hundredfold: two of them stand apart by their distance. */
function seen(hex: string, sight: Matrix): number[] {
  const light = times(sight, lightOf(hex)).map((channel) => Math.min(1, Math.max(0, channel)));
  const cones = times(
    [
      [0.4122214708, 0.5363325363, 0.0514459929],
      [0.2119034982, 0.6806995451, 0.1073969566],
      [0.0883024619, 0.2817188376, 0.6299787005],
    ],
    light,
  ).map(Math.cbrt);
  return times(
    [
      [0.2104542553, 0.793617785, -0.0040720468],
      [1.9779984951, -2.428592205, 0.4505937099],
      [0.0259040371, 0.7827717662, -0.808675766],
    ],
    cones,
  ).map((part) => part * 100);
}

/** How bright a colour is, as the contrast of two colours counts it. */
const luminance = (hex: string): number => times([[0.2126, 0.7152, 0.0722]], lightOf(hex))[0] ?? 0;

/** The contrast of two colours, from 1 to 21. */
function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

describe("the colours of a series", () => {
  it("are six that stand apart, any two, also where red is not told from green", async () => {
    const tokens = await read("tokens.css");
    expect(tokens).not.toContain(`--sc-series-${CHART_SERIES + 1}`);
    const six = sixOf(tokens);
    for (const [sight, least, leastOfTwo] of [
      ["full", 15, 30],
      ["protanopia", 8, 20],
      ["deuteranopia", 8, 20],
    ] as const) {
      const places = six.map((colour) => seen(colour, SIGHTS[sight]));
      for (const [index, one] of places.entries()) {
        for (const [before, other] of places.slice(0, index).entries()) {
          // The first two stand well apart: most charts have no more.
          expect(
            Math.hypot(...one.map((part, at) => part - (other[at] ?? 0))),
            `--sc-series-${before + 1} and --sc-series-${index + 1}, ${sight}`,
          ).toBeGreaterThanOrEqual(index === 1 ? leastOfTwo : least);
        }
      }
    }
  });

  it("stand out, 3:1 or better, on the console's light grounds and on a dark one", async () => {
    const tokens = await read("tokens.css");
    const grounds = [
      colourOf(tokens, "--sc-color-bg-raised"),
      colourOf(tokens, "--sc-color-bg"),
      colourOf(tokens, "--sc-color-bg-inset"),
      // A dark ground, as a console re-skinned by its tokens may have: the ink of this one.
      colourOf(tokens, "--sc-color-text"),
    ];
    for (const colour of sixOf(tokens)) {
      for (const ground of grounds) {
        expect(contrast(colour, ground), `${colour} on ${ground}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("are none of the colours the console means something by", async () => {
    const tokens = await read("tokens.css");
    const meant = ["accent", "point", "success", "warning", "danger", "info", "neutral"].map(
      (name) => colourOf(tokens, `--sc-color-${name}`),
    );
    for (const colour of sixOf(tokens)) {
      expect(meant).not.toContain(colour);
    }
  });

  it("each reach a plugin's frame as a token, and are drawn in by a class of their own", async () => {
    const part = await read("parts/series.css");
    for (let index = 0; index < CHART_SERIES; index += 1) {
      expect(CONSOLE_TOKENS).toContain(`--sc-series-${index + 1}`);
      expect(part).toContain(
        `.${seriesClass(index)} {\n  color: var(--sc-series-${index + 1});\n}`,
      );
    }
    // What is past the sixth wears the neutral, never a seventh hue.
    expect(part).toContain(".sc-series-rest {\n  color: var(--sc-color-neutral);\n}");
  });
});
