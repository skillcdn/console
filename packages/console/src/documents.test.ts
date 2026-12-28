import { describe, expect, it } from "vitest";
import {
  documentPathsIn,
  folderOf,
  foldersAbove,
  isDocumentPath,
  isFolderPath,
  nameOf,
} from "./documents.js";
import {
  MAX_DOCUMENT_LENGTH,
  MAX_DOCUMENT_PATH_LENGTH,
  MAX_DOCUMENT_SEGMENT_LENGTH,
} from "./limits.js";

describe("a document's path", () => {
  it("is segments of lowercase letters, digits and hyphens, separated by slashes, bounded", () => {
    for (const path of ["readme", "guides/onboarding", "a/b/c-d/e1", "2026/q4"]) {
      expect(isDocumentPath(path), path).toBe(true);
    }
    for (const path of [
      "",
      "/guides",
      "guides/",
      "Guides",
      "a//b",
      "a_b",
      "-a",
      "a-",
      "a/b.md",
      "a b",
      "a/../b",
      "../a",
      `a${String.fromCodePoint(0x200b)}`,
    ]) {
      expect(isDocumentPath(path), path).toBe(false);
    }
    expect(isDocumentPath("a".repeat(MAX_DOCUMENT_PATH_LENGTH))).toBe(false);
    expect(isDocumentPath(`${"a".repeat(MAX_DOCUMENT_SEGMENT_LENGTH)}/b`)).toBe(true);
    expect(isDocumentPath(`${"a".repeat(MAX_DOCUMENT_SEGMENT_LENGTH + 1)}/b`)).toBe(false);
    expect(isFolderPath("")).toBe(true);
    expect(isFolderPath("guides")).toBe(true);
    expect(isFolderPath("/")).toBe(false);
  });

  it("knows its folder, its name and the folders above it", () => {
    expect(folderOf("guides/onboarding")).toBe("guides");
    expect(folderOf("readme")).toBe("");
    expect(nameOf("guides/onboarding")).toBe("onboarding");
    expect(nameOf("readme")).toBe("readme");
    expect(foldersAbove("guides/setup/git")).toEqual(["guides", "guides/setup"]);
    expect(foldersAbove("readme")).toEqual([]);
  });
});

describe("the links a text makes", () => {
  it("finds the pages a Markdown text links to, each once, by path, without pictures or the web", () => {
    const text = [
      'See [onboarding](guides/onboarding) and [again](guides/onboarding#setup "the setup").',
      "Also [the web](https://example.com/guides/x), ![a picture](img/pic), <guides/not-a-link>,",
      "[ref][1] and [two]( guides/two ) and [three](<guides/three>).",
      "",
      "[1]: guides/one",
      "[4]: <guides/four> 'a title'",
      "   [5]: /not/a/page",
    ].join("\n");
    expect(documentPathsIn(text)).toEqual([
      "guides/four",
      "guides/onboarding",
      "guides/one",
      "guides/three",
      "guides/two",
    ]);
  });

  it("finds nothing in text without links, and refuses what is not a path", () => {
    expect(documentPathsIn("")).toEqual([]);
    expect(documentPathsIn("guides/onboarding alone is words")).toEqual([]);
    expect(documentPathsIn("[x](a//b) [y](/root) [z](Guides/x) [w](a b)")).toEqual([]);
  });

  it("finds on any text what the patterns of a link find", () => {
    // What a link is, said as patterns: `[words](destination "title")`, not a picture, and a
    // reference definition, `[label]: destination`. The scan finds the same on every text.
    const inline = /(!?)\[[^\]]*\]\(\s*<?([^\s()<>]+)>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
    const definition = /^[ \t]{0,3}\[[^\]]+\]:[ \t]*<?([^\s<>]+)>?/gm;
    const byPatterns = (text: string) => {
      const destinations = [
        ...[...text.matchAll(inline)].filter((match) => match[1] !== "!").map((match) => match[2]),
        ...[...text.matchAll(definition)].map((match) => match[1]),
      ];
      const paths = destinations.map((destination) => (destination ?? "").split("#", 1)[0] ?? "");
      return [...new Set(paths.filter(isDocumentPath))].sort();
    };
    // The pieces a text is made of: every character the patterns name, a line separator and a
    // space that is no plain space (by their codes, so that neither stands unseen in this file),
    // and the shapes of a link whole and in parts.
    const pieces = [
      ..."[]()!<>\"' \t\n\r:#",
      String.fromCharCode(0x2028),
      String.fromCharCode(0xa0),
      "a",
      "b/c",
      "x",
      "\n",
      "](",
      "]:",
      "[x](",
      "[x](a",
      "[x](b/c)",
      "![x](",
      "\n[x]: ",
      "\n[x]: b/c",
      "(a)",
      ")",
      ' "t"',
      " (t)",
      "  ",
      "    ",
    ];
    // The same texts on every run: a generator with a fixed seed, not the machine's dice.
    let seed = 20_260_101;
    const next = (below: number) => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return Math.floor((seed / 4_294_967_296) * below);
    };
    let withLinks = 0;
    // Compared as text and said together: an assertion a text took nearly all of the test's time.
    const read: string[] = [];
    for (let round = 0; round < 30_000; round += 1) {
      const text = Array.from({ length: 1 + next(24) }, () => pieces[next(pieces.length)]).join("");
      const expected = byPatterns(text);
      withLinks += expected.length > 0 ? 1 : 0;
      const found = documentPathsIn(text);
      if (found.join(" ") !== expected.join(" ")) {
        read.push(`${JSON.stringify(text)}: ${found.join(" ")}, not ${expected.join(" ")}`);
      }
    }
    expect(read.slice(0, 5)).toEqual([]);
    // The texts are worth the comparison: a good share of them hold a link.
    expect(withLinks).toBeGreaterThan(3_000);
  });

  it("walks a text of a document's length once, whatever it is made of", () => {
    // Each of these made a pattern read on to the text's end from every bracket of it: over
    // the ten of them, at a document's length, the patterns held the process for fifty seconds.
    // Walked once, the ten are read in some tens of milliseconds. The bound below stands far
    // from both, so it says how the reading grows and not how fast the machine is.
    const length = MAX_DOCUMENT_LENGTH;
    const repeated = (piece: string, to = length) => piece.repeat(Math.floor(to / piece.length));
    const hostile = [
      repeated("["),
      `${repeated("[", length - 1)}]`,
      `${repeated("[", length / 3)}${repeated("(", length / 3)}${repeated("a/", length / 3)}`,
      repeated("[x](a ("),
      `${repeated("[x](a (", length / 2)})${repeated(" ", length / 2 - 1)}`,
      repeated('[x](a "'),
      repeated("[\n"),
      `${repeated("[\n", length / 2)}]:${repeated(" ", length / 2 - 2)}`,
      repeated("]("),
      repeated("![x]("),
    ];
    const started = Date.now();
    for (const text of hostile) {
      expect(text.length).toBeLessThanOrEqual(length);
      expect(documentPathsIn(text), text.slice(0, 24)).toEqual([]);
    }
    expect(Date.now() - started).toBeLessThan(10_000);
    // And a link after all of it is still found.
    expect(documentPathsIn(`${repeated("[", 1000)}\n[x](guides/found)\n[y]: guides/also`)).toEqual([
      "guides/also",
      "guides/found",
    ]);
  });
});
