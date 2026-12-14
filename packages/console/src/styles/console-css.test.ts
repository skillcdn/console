import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The stylesheet is part of the package's surface: a custom console re-skins it through the
// tokens, so a rule that reads a token nobody defines, or spells out a value a token holds,
// is a place where re-skinning silently stops working.
// console.css names the files in the order they are read; the build joins them (ADR-0106), and
// so does this, to read the stylesheet as a console loads it.
const read = (name: string): string => readFileSync(new URL(name, import.meta.url), "utf8");
const css = read("./console.css")
  .replace(/@import "(\.\/[\w/-]+\.css)";/g, (_line, name: string) => read(name))
  .replace(/\/\*[\s\S]*?\*\//g, "");

// Set by the components on an element's style, not in the stylesheet: a glance's heights are
// the ones its rows are fitted by (`GLANCE_REM`, ADR-0105).
const SET_INLINE = new Set([
  "--sc-span",
  "--sc-glance-heading",
  "--sc-glance-task",
  "--sc-glance-goal",
  "--sc-glance-more",
  "--sc-glance-between",
]);

describe("console.css", () => {
  it("draws a select's chevron itself, inset from the edge", () => {
    const rule = css.match(/select\.sc-input\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("appearance: none");
    expect(rule).toMatch(/background-position:[^;]*right var\(--sc-space-3\) center/);
  });

  it("is every file its manifest names, joined", () => {
    expect(css).not.toContain("@import");
    expect(css).toMatch(/\.sc-button\s*\{/);
    expect(css).toMatch(/\.sc-tile\s*\{/);
  });

  it("is light by default (ADR-0040)", () => {
    expect(css).toMatch(/:root\s*\{\s*color-scheme:\s*light;/);
  });

  it("reads only the custom properties it defines", () => {
    const defined = new Set([...css.matchAll(/(--sc-[\w-]+)\s*:/g)].map((match) => match[1] ?? ""));
    const read = new Set(
      [...css.matchAll(/var\(\s*(--sc-[\w-]+)/g)].map((match) => match[1] ?? ""),
    );
    const undefinedReads = [...read].filter((name) => !defined.has(name) && !SET_INLINE.has(name));
    expect(undefinedReads).toEqual([]);
  });

  it("draws every focus ring with the focus ring token", () => {
    const outlines = [...css.matchAll(/(?<![\w-])outline\s*:\s*([^;]+);/g)].map((match) =>
      match[1]?.trim(),
    );
    const handDrawn = outlines.filter(
      (value) => value !== "none" && value !== "var(--sc-focus-ring)",
    );
    expect(handDrawn).toEqual([]);
  });

  it("shows a calendar's stamp on a phone in its dot's place, by more than its one class, so the glyph's own display does not take it away (ADR-0274)", () => {
    // The stamp is a glyph of the pack: `.sc-icon`, read after the calendar's part, says a
    // `display` of its own, and a rule of one class is undone by it.
    const hidden = [...css.matchAll(/([^{}]+)\{\s*display:\s*none;\s*\}/g)].flatMap((rule) =>
      (rule[1] ?? "").split(",").map((selector) => selector.trim()),
    );
    expect(hidden).not.toContain(".sc-calendar-stamp");
    expect(hidden).not.toContain(".sc-calendar-cell .sc-calendar-stamp");
    expect(hidden).not.toContain(".sc-calendar-legend .sc-calendar-stamp");
    // The stamp a bar wears again on its later days is a phone's: a wide month shows it once.
    expect(hidden).toContain(".sc-calendar-bar .sc-calendar-stamp-again");
    // On a phone the stamp stands where the dot was, and the dot goes.
    expect(hidden).toContain(".sc-calendar-review > .sc-calendar-dot");
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-review \.sc-calendar-stamp \{\s*display: block;\s*width: 100%;/,
    );
    // A dot's workers go whole on a phone: an empty box of them still took a step beside the
    // dot, and a day's third dot fell to a second line.
    expect(hidden).toContain(".sc-calendar-task .sc-workers");
  });

  it("draws a task shown for its review as its stamp on a phone, a day's and a bar's alike, in its dot's colour (ADR-0274)", () => {
    // A day shows three marks and no more, by a rule of two classes and an element: the slot's
    // condition weighs nothing, or a day's fourth task showed as a stamp under the three.
    expect(css).toMatch(
      /\.sc-calendar-cell > a:nth-of-type\(n \+ 4\),\s*\.sc-calendar-cell > \.sc-calendar-more \{\s*display: none;/,
    );
    const slot =
      css.match(
        /\.sc-calendar-bar\.sc-calendar-review,\s*\.sc-calendar-task\.sc-calendar-review:where\(:has\(> \.sc-calendar-dot\)\) \{([^}]*)\}/,
      )?.[1] ?? "";
    expect(slot).toContain("width: min(0.6875rem, calc(100% / 3 - 1px))");
    expect(slot).toContain("height: 0.6875rem");
    expect(slot).toContain("background: none");
    expect(slot).toContain("color: var(--sc-category-mark");
    // A late bar's dot is filled in the danger colour by two classes: its stamp takes three.
    expect(css).toMatch(
      /\.sc-calendar-bar\.sc-calendar-review\.sc-calendar-late \{\s*background: none;\s*color: var\(--sc-color-danger\);/,
    );
    expect(css).toMatch(/\.sc-calendar-bar\.sc-calendar-review\.sc-calendar-over \{/);
    // No ring is left of the open dot it replaces, a dot's or a project's mark's.
    expect(css).not.toMatch(/sc-calendar-review[^{}]*\{[^}]*box-shadow/);
    // Where a project's mark stands for the dot, the mark stays and the stamp stands after it.
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-task\.sc-calendar-review:has\(> \.sc-mark\) \.sc-calendar-stamp \{\s*width: 0\.6875rem;/,
    );
  });

  it("draws a goal's mark as the pack's flag with its cloth filled in its category's colour (ADR-0274)", () => {
    expect(css).toMatch(
      /\.sc-calendar-flag \{\s*color: var\(--sc-category-mark, var\(--sc-category-line, var\(--sc-color-text-faint\)\)\);\s*\}/,
    );
    // The glyph's part takes a tint away at the smallest size by two classes; the flag's cloth
    // stays by three.
    expect(css).toMatch(
      /\.sc-calendar-goal \.sc-icon\.sc-calendar-flag \.sc-icon-tint,\s*\.sc-calendar-legend \.sc-icon\.sc-calendar-flag \.sc-icon-tint \{\s*display: inline;\s*fill: currentColor;\s*fill-opacity: 1;/,
    );
    expect(css).not.toContain("rotate(45deg);\n  background: var(--sc-category-mark");
  });

  it("keeps a row's title wide enough to read, and a name of who has what whole (ADR-0253)", () => {
    // A row's people and badges wrap within their column before the title is squeezed to a
    // letter a line, which it was where the lists stand two abreast.
    expect(css).toMatch(
      /\.sc-task-row \{[^}]*grid-template-columns: minmax\(12rem, 1fr\) minmax\(0, max-content\);/,
    );
    // A language that breaks anywhere says so of every element: the name's own elements are
    // told otherwise, not their cell alone.
    expect(css).toMatch(
      /\.sc-workload tbody th,\s*\.sc-workload tbody th \* \{\s*overflow-wrap: normal;/,
    );
  });

  it("gives a name of who has what its line before a number's column its width (ADR-0253)", () => {
    // The names' column says a width and the numbers' say none: a table short of room gives the
    // column that says one its width first, so a heading of several words wraps for a name. A
    // width on the numbers' columns took the names' room, and a name stood on two lines beside
    // headings with room to spare.
    expect(css).toMatch(/\.sc-workload th:first-child \{\s*width: 11rem;/);
    const numbers =
      css.match(/\.sc-workload th:not\(:first-child\),\s*\.sc-workload td \{([^}]*)\}/)?.[1] ?? "";
    expect(numbers).toContain("text-align: right");
    expect(numbers).not.toContain("width");
    // The table stands beside the list of what has no day only where half a window holds its
    // six columns in every language: from seventy-two rem, not sixty-four.
    expect(css).toMatch(
      /@media \(min-width: 72rem\) \{\s*\.sc-calendar-below \{\s*grid-template-columns: 1fr 1fr;/,
    );
  });

  it("keeps a phone's three marks of a day on one row and on one line, dots and stamps alike (ADR-0274)", () => {
    // The room after a dot is three pixels where the day has it and less where it does not:
    // on a phone three hundred and sixty wide the third dot stood under the first two.
    const gap = "clamp(0px, calc((100% - 1.5rem) / 3 - 0.5px), 3px)";
    // A dot stands centred in a row as tall as a stamp, so that a dot and a stamp beside it
    // are on one line: a task's by its height, a bar's by its margins.
    expect(css).toContain(
      `.sc-calendar-task {\n    min-height: 0.6875rem;\n    margin: 2px ${gap} 0 0;`,
    );
    expect(css).toMatch(
      /\.sc-calendar-bar,\s*\.sc-calendar-bar-begins,\s*\.sc-calendar-bar-ends \{[^}]*margin: calc\(2px \+ 0\.09375rem\) clamp\(0px, calc\(\(100% - 1\.5rem\) \/ 3 - 0\.5px\), 3px\) 0\.09375rem 0;/,
    );
    // A stamp is as wide as a third of the day allows, and the room after it shrinks to fit.
    expect(css).toContain(
      "clamp(0px, calc((100% - 3 * min(0.6875rem, calc(100% / 3 - 1px))) / 3 - 0.5px), 3px)",
    );
  });

  it("keeps a chart's name at an end inside the chart where the names stand a step apart, in a wide box too", () => {
    // A name a step apart is wider than its point's share: centred under the last point it ran
    // past the plot's edge, and out of the card.
    expect(css).toMatch(
      /\.sc-chart-labels-stepped \.sc-chart-label-start\s*\{\s*justify-self:\s*start;/,
    );
    expect(css).toMatch(
      /\.sc-chart-labels-stepped \.sc-chart-label-end\s*\{\s*justify-self:\s*end;/,
    );
  });

  it("gives a table of figures' headings a second line, between words, before its last column is cut", () => {
    const head = css.match(/\.sc-figures thead th\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(head).toContain("white-space: normal");
    expect(head).toContain("word-break: keep-all");
  });
});
