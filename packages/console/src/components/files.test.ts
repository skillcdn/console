import { describe, expect, it } from "vitest";
import { MAX_BODY_LENGTH } from "../limits.js";
import { namesIn, placesFile } from "../placed-files.js";
import { aFile } from "../testing/fixtures.js";
import { isPicture, namedPicture, placing, unusedName } from "./files.js";

describe("the files put on the board", () => {
  it("knows a picture by its type, a file a text names, the way to place one, and a name not taken", () => {
    expect(isPicture("image/png")).toBe(true);
    expect(isPicture("image/webp")).toBe(true);
    // What a browser could run is not a picture the pages show.
    expect(isPicture("image/svg+xml")).toBe(false);
    expect(isPicture("text/markdown")).toBe(false);

    expect(namesIn("./board.png")).toContain("board.png");
    expect(namesIn("board.png")).not.toContain("oard.png");
    // A name may be written as an address has it; one with a % of its own is itself first.
    expect(namesIn("%ED%99%94%EB%A9%B4%201.png")).toContain("화면 1.png");
    expect(namesIn("100%25.png")).toContain("100%.png");
    expect(namesIn("100%.png")).toEqual(["100%.png"]);
    expect(namesIn("report%20one.png")).toEqual(["report%20one.png", "report one.png"]);

    // Of two that fit, the picture whose name is the one written; of two of one name, the first.
    const spaced = [aFile(1, "a b.png"), aFile(2, "a%20b.png"), aFile(3, "a b.png")];
    expect(namedPicture(spaced, "a b.png")?.id).toBe(spaced[0]?.id);
    expect(namedPicture(spaced, "a%20b.png")?.id).toBe(spaced[1]?.id);
    expect(namedPicture(spaced.slice(2), "a%20b.png")?.id).toBe(spaced[2]?.id);
    expect(namedPicture([aFile(4, "log.txt", "text/plain")], "log.txt")).toBeUndefined();

    expect(placing("", ["a.png"])).toBe("![](a.png)");
    expect(placing("Words.\n", ["a.png", "b.png"])).toBe("Words.\n\n![](a.png)\n![](b.png)");
    // A name an address cannot hold as it is goes in angle brackets, and is found there.
    expect(placing("", ["shot 1.png"])).toBe("![](<shot 1.png>)");
    for (const name of [
      "shot <2>.png",
      "a (1.png",
      "a(1).png",
      "화면.png",
      "a[1].png",
      "a\\_b.png",
    ]) {
      expect(placesFile(placing("Words.", [name]), name)).toBe(true);
    }

    expect(unusedName("image.png", [])).toBe("image.png");
    expect(unusedName("image.png", ["image.png", "image-2.png"])).toBe("image-3.png");
    expect(unusedName("notes", ["notes"])).toBe("notes-2");
  });

  it.each([
    "![the board](board.png)",
    "![the board](./board.png)",
    "![](board.png)",
    "![the board]( board.png )",
    "![the board](<board.png>)",
    "![the board](<./board.png>)",
    '![the board](board.png "The page")',
    "![the board](board.png 'The page')",
    "![the board](board.png (The page))",
    '![the board](board.png "The \\"page\\"")',
    '![the board](\n  <./board.png>\n  "The page"\n)',
    "[![the board](board.png)](https://acme.test/)",
    "[![elsewhere](other.png)](board.png)",
    "[the board](board.png)",
  ])(
    "finds a file the words name as an image or a link, in any form Markdown has for it: %j",
    (words) => {
      expect(placesFile(`See ${words}, and so on (as said).`, "board.png")).toBe(true);
      // Nothing of another name is found there, one its name ends or begins with among them.
      for (const other of ["oard.png", "board", "a.png", "boardxpng", "the board", "The page"]) {
        expect(placesFile(`See ${words}, and so on (as said).`, other)).toBe(false);
      }
    },
  );

  it.each([
    "The file board.png is attached.",
    "(board.png)",
    "[board.png]",
    "![the board](xboard.png)",
    "![the board](board.png.png)",
    "![the board](shots/board.png)",
    "![the board](https://acme.test/board.png)",
    "![the board](other.png board.png)",
    '![the board](other.png "board.png")',
    "![the board](board.png",
    '![the board](board.png "The page)',
  ])("finds none where the words only say it, or name another: %j", (words) => {
    expect(placesFile(words, "board.png")).toBe(false);
  });

  it.each([
    ["a[1].png", "![](a[1].png)"],
    ["a(1).png", "![](a(1).png)"],
    ["a (1).png", "![](<a (1).png>)"],
    ["a$&.png", "![](a$&.png)"],
    ["a+b^c.png", "![](a+b^c.png)"],
    ["a_b.png", "![](a\\_b.png)"],
    ["화면 1.png", "![](화면%201.png)"],
  ])("finds a file called %s", (name, words) => {
    expect(placesFile(words, name)).toBe(true);
    expect(placesFile(words, name.slice(1))).toBe(false);
    expect(placesFile(words, "aXbXc.png")).toBe(false);
  });

  it("answers in a time that grows with the words, whatever they hold", () => {
    const repeated = (unit: string) => unit.repeat(Math.ceil((4 * MAX_BODY_LENGTH) / unit.length));
    const from = performance.now();
    for (const unit of [
      "](",
      "](<",
      "](a",
      "](a ",
      "](a\t",
      '](a "',
      "](a '",
      "](a (",
      "](a\\",
      '](a "\\',
      "](](x)",
      "](a(b)",
      "](a](b)](",
      "](\\)",
      "](\\)a",
      "](a(\\)",
      "(b)",
      " ",
      "\\",
      "a",
    ]) {
      expect(placesFile(repeated(unit), "board.png")).toBe(false);
      for (const opening of ["](", "](<", "](a", "](a ", '](a "', "](a '", "](a ("]) {
        expect(placesFile(`${opening}${repeated(unit)}`, "board.png")).toBe(false);
      }
    }
    // Far over what a machine at work on other things takes, and far under a time that grows with its square.
    expect(performance.now() - from).toBeLessThan(10_000);
  });
});
