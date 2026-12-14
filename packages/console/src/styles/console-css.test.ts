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

  it("hides a calendar's stamp on a phone by more than its one class, so the glyph's own display does not bring it back (ADR-0253)", () => {
    // The stamp is a glyph of the pack: `.sc-icon`, read after the calendar's part, says a
    // `display` of its own, and a rule of one class is undone by it. A phone's day is a dot per
    // task and no more, and its legend shows the open dot in the stamp's place.
    const hidden = [...css.matchAll(/([^{}]+)\{\s*display:\s*none;\s*\}/g)].flatMap((rule) =>
      (rule[1] ?? "").split(",").map((selector) => selector.trim()),
    );
    expect(hidden).toContain(".sc-calendar-cell .sc-calendar-stamp");
    expect(hidden).toContain(".sc-calendar-legend .sc-calendar-stamp");
    expect(hidden).not.toContain(".sc-calendar-stamp");
    // The open dot is the legend's on a phone alone: left out where the items have titles.
    expect(hidden).toContain(".sc-calendar-legend .sc-calendar-review");
    // A dot's workers go whole on a phone: an empty box of them still took a step beside the
    // dot, and a day's third dot fell to a second line.
    expect(hidden).toContain(".sc-calendar-task .sc-workers");
  });

  it("draws the dot of a task shown for its review open on a phone, a day's and a bar's alike (ADR-0253)", () => {
    const open = /([^{}]+)\{\s*background:\s*none;\s*box-shadow:\s*inset 0 0 0 0\.125rem([^;]+);/g;
    const rules = [...css.matchAll(open)].map((rule) => ({
      selectors: (rule[1] ?? "").split(",").map((selector) => selector.trim()),
      colour: (rule[2] ?? "").replace(/\s+/g, " ").trim(),
    }));
    // A task on its day, the legend's key and a bar's dot: one ring, in the dot's own colour.
    expect(rules[0]?.selectors).toEqual([
      ".sc-calendar-review .sc-calendar-dot",
      ".sc-calendar-dot.sc-calendar-review",
      ".sc-calendar-bar.sc-calendar-review",
    ]);
    expect(rules[0]?.colour).toContain("--sc-category-mark");
    // A late bar's dot is filled in the danger colour by two classes: its ring takes three.
    expect(rules[1]?.selectors).toEqual([".sc-calendar-bar.sc-calendar-review.sc-calendar-late"]);
    expect(rules[1]?.colour).toBe("var(--sc-color-danger)");
    expect(rules[2]?.selectors).toEqual([".sc-calendar-bar.sc-calendar-review.sc-calendar-over"]);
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

  it("keeps a phone's three dots of a day on one row, and draws a reviewed task's mark open (ADR-0253)", () => {
    // The room after a dot is three pixels where the day has it and less where it does not:
    // on a phone three hundred and sixty wide the third dot stood under the first two.
    const gap = "clamp(0px, calc((100% - 1.5rem) / 3 - 0.5px), 3px)";
    expect(css).toContain(`.sc-calendar-task {\n    margin: 2px ${gap} 0 0;`);
    expect(css).toMatch(
      /\.sc-calendar-bar,\s*\.sc-calendar-bar-begins,\s*\.sc-calendar-bar-ends \{[^}]*margin: 2px clamp\(0px, calc\(\(100% - 1\.5rem\) \/ 3 - 0\.5px\), 3px\) 0 0;/,
    );
    // Where a project's mark stands for the dot, on the week of a member's work, the mark of a
    // task shown for its review is a ring too, and an image of the project's stands inside it.
    const mark =
      css.match(/\.sc-calendar-task\.sc-calendar-review \.sc-mark \{([^}]*)\}/)?.[1] ?? "";
    expect(mark).toContain("background: none");
    expect(mark).toMatch(/box-shadow: inset 0 0 0 0\.125rem\s+var\(--sc-category-mark/);
    expect(css).toMatch(
      /\.sc-calendar-task\.sc-calendar-review \.sc-mark-image \{\s*inset: 0\.25rem;/,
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
