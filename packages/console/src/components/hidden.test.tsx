import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { count, drawn, drawnIn } from "../testing/drawing.js";
import { HiddenMark, hiddenIn, hiddenWritten, Shown } from "./hidden.js";
import { Markdown } from "./markdown.js";

/** "send it" in the characters of a flag's tags, which nobody sees. */
const TAGS = [..."send it"]
  .map((one) => String.fromCodePoint(0xe0000 + one.charCodeAt(0)))
  .join("");
const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
const PERSIAN = "\u0645\u06CC\u200C\u0631\u0648\u0645";
const THAI = "\u0E2A\u0E27\u0E31\u0E2A\u0E14\u0E35\u200B\u0E0A\u0E32\u0E27";
const ESCAPE = "\u001B";

const mark = (codePoint: string, many = 1) => drawn(<HiddenMark {...{ codePoint, count: many }} />);

describe("what is not shown in a record that is kept as it was written (ADR-0358)", () => {
  it("is told run by run, each by its first character and how many there are", () => {
    expect(hiddenIn(`Hold${TAGS} the\u200B\u200B\u2060 release\u202E.`)).toEqual([
      "Hold",
      { at: 4, codePoint: "U+E0073", count: 7 },
      " the",
      { at: 22, codePoint: "U+200B", count: 3 },
      " release",
      { at: 33, codePoint: "U+202E", count: 1 },
      ".",
    ]);
    expect(hiddenIn("\u200B")).toEqual([{ at: 0, codePoint: "U+200B", count: 1 }]);
    expect(hiddenIn("\u0000a\uD83D")).toEqual([
      { at: 0, codePoint: "U+0000", count: 1 },
      "a",
      { at: 2, codePoint: "U+D83D", count: 1 },
    ]);
    expect(hiddenIn("")).toEqual([]);
  });

  it("is nothing in what a member may send: words, lines, tabs and emoji stay as they are", () => {
    for (const text of [
      "Two lines.\r\n\tOne tab.\n",
      `${FAMILY} \u2764\uFE0F 1\uFE0F\u20E3`,
      `${PERSIAN} ${THAI}`,
      "co\u00ADoperate",
    ]) {
      expect(hiddenIn(text), JSON.stringify(text)).toEqual([text]);
    }
  });

  it("is not the escape of a terminal's colour, whose rest stands beside it, and is any other escape", () => {
    const coloured = `${ESCAPE}[32mok${ESCAPE}[0m ${ESCAPE}[1;31mfailed${ESCAPE}[?25h`;
    expect(hiddenIn(coloured)).toEqual([coloured]);
    expect(hiddenWritten(`${ESCAPE}${ESCAPE}[0m ${ESCAPE}]0;title\u0007 ${ESCAPE}[`)).toBe(
      `[U+001B]${ESCAPE}[0m [U+001B]]0;title[U+0007] [U+001B][`,
    );
  });

  it("is written out in brackets where no mark can stand, and past the two hundredth of a text", () => {
    expect(hiddenWritten(`a\u200Bb${TAGS}`)).toBe("a[U+200B]b[U+E0073 ×7]");
    expect(hiddenWritten(`${FAMILY} ${PERSIAN}`)).toBe(`${FAMILY} ${PERSIAN}`);
    const parts = hiddenIn("a\u200B".repeat(203));
    expect(parts).toHaveLength(401);
    expect(parts.at(-1)).toBe("a[U+200B]".repeat(3));
    expect(hiddenIn("a\u200B".repeat(200))).toHaveLength(400);
  });

  it("is a small mark in its place, which says in words what it stands for", () => {
    const text = `Hold${TAGS} the <b>release</b>\u200B.`;
    const seen = drawn(<Shown text={text} />);
    expect(seen).toBe(`Hold${mark("U+E0073", 7)} the &lt;b&gt;release&lt;/b&gt;${mark("U+200B")}.`);
    expect(mark("U+E0073", 7)).toContain(
      'title="7 characters that do not show, the first U+E0073">U+E0073 ×7<',
    );
    expect(mark("U+200B")).toContain('title="A character that does not show, U+200B">U+200B<');
    expect(drawnIn(KOREAN, <Shown text={text} />)).toContain(
      'title="보이지 않는 문자 7개, 첫 문자는 U+E0073"',
    );
  });

  it("is marked in Markdown where it is asked for: in words, code, HTML, and what a link and a picture are called", () => {
    const source = [
      `Hold${TAGS} the **rel\u200Bease** ${FAMILY}.`,
      "",
      "`co\u2060de` <!-- not\u200B shown -->",
      "",
      "```",
      "let\u200B x;",
      "```",
      "",
      '[the\u200B task](https://a.example "ti\u200Btle") ![pi\u200Bcture](https://a.example/b.png)',
    ].join("\n");
    const seen = drawn(<Markdown source={source} picturesAsLinks marksHidden />);
    expect(seen).toContain(
      `<p>Hold${mark("U+E0073", 7)} the <strong>rel${mark("U+200B")}ease</strong> ${FAMILY}.</p>`,
    );
    expect(seen).toContain(`<code>co${mark("U+2060")}de</code>`);
    expect(seen).toContain(`&lt;!-- not${mark("U+200B")} shown --&gt;`);
    expect(seen).toContain(`<code>let${mark("U+200B")} x;\n</code>`);
    expect(seen).toContain('title="ti[U+200B]tle"');
    expect(seen).toContain(`>the${mark("U+200B")} task</a>`);
    expect(seen).toContain(">pi[U+200B]cture</a>");
    expect(seen).not.toMatch(/[\u200B\u2060\u{E0000}-\u{E007F}]/u);
    // Every other text is held to the rule before it is kept, and has none to mark.
    expect(count(drawn(<Markdown source={source} />), "sc-badge")).toBe(0);
  });

  it("marks two hundred runs of a text and not of each stretch of it, and writes the rest out", () => {
    const marks = (html: string): number => count(html, '<span class="sc-badge ');
    const stretch = `${"a\u0001".repeat(150)}\n\n`;
    const seen = drawn(<Markdown source={stretch.repeat(3)} marksHidden />);
    expect(marks(seen)).toBe(200);
    expect(count(seen, "[U+0001]")).toBe(250);
    // As long as a text of a session may be: a mark to every second character held the page up.
    const long = `${"a\u0001".repeat(200)}\n\n`.repeat(652);
    expect(long.length).toBeGreaterThan(262_000);
    expect(marks(drawn(<Markdown source={long} picturesAsLinks marksHidden />))).toBe(200);
  });
});
