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
/** The rules that hold at every width: the stylesheet without its blocks of `@media`. */
const everyWidth = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");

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
    // The stamp stands where the dot was, and the dot goes, at every width (ADR-0282).
    expect(hidden).toContain(".sc-calendar-review > .sc-calendar-dot");
    expect(everyWidth).toMatch(/\.sc-calendar-review > \.sc-calendar-dot \{\s*display: none;/);
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-review \.sc-calendar-stamp \{\s*display: block;\s*width: 100%;/,
    );
    // A dot's workers go whole on a phone: an empty box of them still took a step beside the
    // dot, and a day's third dot fell to a second line.
    expect(hidden).toContain(".sc-calendar-task .sc-workers");
  });

  it("draws a task shown for its review as its stamp on a phone, a day's and a bar's alike, in its dot's colour (ADR-0274)", () => {
    // A day shows three of its tasks and no more, counted among its tasks alone: a goal's flag,
    // counted with them, hid a third task and said nothing of it. The rule weighs three classes
    // and the slot's condition nothing, or a day's fourth task showed as a stamp under the three.
    expect(css).toMatch(
      /\.sc-calendar-cell > :nth-child\(n \+ 4 of \.sc-calendar-bar, \.sc-calendar-task\),\s*\.sc-calendar-cell > \.sc-calendar-more \{\s*display: none;/,
    );
    expect(css).not.toContain("a:nth-of-type(n + 4)");
    const slot =
      css.match(
        /\.sc-calendar-bar\.sc-calendar-review,\s*\.sc-calendar-task\.sc-calendar-review:where\(:has\(> \.sc-calendar-dot\)\) \{([^}]*)\}/,
      )?.[1] ?? "";
    expect(slot).toContain("width: min(0.6875rem, calc(100% / 3 - 1px))");
    expect(slot).toContain("height: 0.6875rem");
    expect(slot).toContain("background: none");
    expect(slot).toContain("color: var(--sc-category-mark");
    // A late stamp is the danger colour and one that is over paler, a bar's and a day's own
    // alike: a day's own stayed in its category's colour on a phone, where it has no title to
    // say so. A late bar's dot is filled in the danger colour, and its stamp takes none.
    expect(css).toMatch(
      /\.sc-calendar-review\.sc-calendar-late \{\s*background: none;\s*color: var\(--sc-color-danger\);/,
    );
    expect(css).toMatch(/\.sc-calendar-review\.sc-calendar-over \{\s*background: none;/);
    expect(css).toMatch(
      /\.sc-calendar-late > \.sc-calendar-dot \{\s*background: var\(--sc-color-danger\);/,
    );
    expect(css).toMatch(/\.sc-calendar-over > \.sc-calendar-dot \{\s*background: color-mix\(/);
    // A bar's day that is over is paler and still seen: the bar's own fill was all but white.
    expect(css).toMatch(
      /\.sc-calendar-bar\.sc-calendar-over \{\s*background: color-mix\(\s*in srgb,\s*var\(--sc-category-mark, var\(--sc-category-line\)\) 45%,/,
    );
    // No ring is left of the open dot it replaces, a dot's or a project's mark's: a ring is
    // drawn only where a task is not shown for its review (ADR-0276).
    const ringed = [...css.matchAll(/([^{}]*sc-calendar-review[^{}]*)\{[^}]*box-shadow/g)];
    expect(ringed.length).toBeGreaterThan(0);
    for (const [, selector] of ringed) {
      expect(selector?.replaceAll(":not(.sc-calendar-review)", "")).not.toContain(
        "sc-calendar-review",
      );
    }
    // Where a project's mark stands for the dot, the mark stays and the stamp stands right after
    // it, under it on a day narrower than both.
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-task\.sc-calendar-review:has\(> \.sc-mark\) \{\s*flex-wrap: wrap;\s*gap: 0;\s*max-width: 100%;/,
    );
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-task\.sc-calendar-review:has\(> \.sc-mark\) \.sc-calendar-stamp \{\s*width: 0\.625rem;/,
    );
  });

  it("says by a mark's fill whose turn a task up for review is (ADR-0276)", () => {
    // Off its workers' hands: the dot open, a ring in its own colour, a project's mark the same.
    expect(css).toMatch(
      /\.sc-calendar-in-review:not\(\.sc-calendar-review\) > \.sc-calendar-dot \{\s*background: transparent;\s*box-shadow: inset 0 0 0 0\.125rem/,
    );
    // The legend's open mark is drawn by the same rule as the week's (ADR-0282). Its ring lies
    // over the mark, so that a project's image stays whole and as large, its edge under the ring.
    expect(css).toMatch(
      /\.sc-calendar-task\.sc-calendar-in-review:not\(\.sc-calendar-review\) > \.sc-mark,\s*\.sc-calendar-legend \.sc-calendar-in-review > \.sc-mark \{\s*background: transparent;\s*\}/,
    );
    expect(css).toMatch(
      /\.sc-calendar-task\.sc-calendar-in-review:not\(\.sc-calendar-review\) > \.sc-mark::after,\s*\.sc-calendar-legend \.sc-calendar-in-review > \.sc-mark::after \{\s*position: absolute;\s*inset: 0;\s*border-radius: inherit;\s*box-shadow: inset 0 0 0 0\.125rem/,
    );
    expect(css).not.toContain(".sc-mark .sc-mark-image {\n  inset: 0.25rem;");
    // A bar the same: its line in its own colour and its fill the day's, whatever the day, a
    // picked one or one of another month; a ring on a phone.
    expect(css).toMatch(
      /\.sc-calendar-bar\.sc-calendar-in-review:not\(\.sc-calendar-review\) \{\s*border-color: var\(--sc-category-mark, var\(--sc-category-line\)\);\s*background: transparent;/,
    );
    expect(css).not.toContain("color-mix(in srgb, var(--sc-color-sheet), var(--sc-category-line)");
    expect(css).toMatch(
      /\.sc-calendar-bar\.sc-calendar-in-review:not\(\.sc-calendar-review\),\s*\.sc-calendar-bar-pointed\.sc-calendar-in-review:not\(\.sc-calendar-review\) \{\s*background: transparent;\s*box-shadow: inset 0 0 0 0\.09375rem/,
    );
    // The verdict its judge's now: the stamp inked, its body filled, grip and plate, and not its
    // plate's tint alone, which a phone's narrowest day drew a pixel tall (ADR-0282).
    expect(everyWidth).toMatch(
      /\.sc-calendar-review\.sc-calendar-in-review \.sc-calendar-stamp > path:first-of-type \{\s*fill: currentColor;/,
    );
    expect(css).not.toContain(
      ".sc-calendar-review.sc-calendar-in-review .sc-calendar-stamp .sc-icon-tint",
    );
    // A stamp shown in a dot's place takes the dot's colour at every width (ADR-0282).
    expect(everyWidth).toMatch(
      /\.sc-calendar-task\.sc-calendar-review:where\(:has\(> \.sc-calendar-dot\)\) > \.sc-calendar-stamp \{\s*color: var\(--sc-category-mark/,
    );
    expect(everyWidth).toMatch(
      /\.sc-calendar-task\.sc-calendar-review\.sc-calendar-late:where\(:has\(> \.sc-calendar-dot\)\)\s*> \.sc-calendar-stamp \{\s*color: var\(--sc-color-danger\);/,
    );
    // Over, a bar's title is struck through as a day's own is: the bar's rule took it away.
    expect(css).toMatch(
      /\.sc-calendar-bar\.sc-calendar-over \{[^}]*text-decoration: line-through;/,
    );
  });

  it("draws a project's mark that stands for a dot as the dot is, and the legend's open marks as the items are (ADR-0282)", () => {
    // Over, the mark is paler at every width, as a dot is; on a phone, whose day has no title,
    // a late one is in the danger colour, and an open one's ring the same, as a dot's are.
    expect(everyWidth).toMatch(/\.sc-calendar-over > \.sc-mark \{\s*opacity: 0\.45;/);
    const phone = css.slice(css.indexOf(".sc-calendar-late > .sc-mark"));
    expect(everyWidth).not.toContain(".sc-calendar-late > .sc-mark");
    expect(phone).toMatch(
      /^\.sc-calendar-late > \.sc-mark \{\s*background: var\(--sc-color-danger-subtle\);\s*color: var\(--sc-color-danger\);/,
    );
    expect(css).toMatch(
      /\.sc-calendar-task\.sc-calendar-late\.sc-calendar-in-review:not\(\.sc-calendar-review\)\s*> \.sc-mark::after \{\s*box-shadow: inset 0 0 0 0\.125rem var\(--sc-color-danger\);/,
    );
    // The legend's open bar is a short piece of a bar, and on a phone a ring said once beside
    // an open dot; its mark stands without the step a mark keeps before a title.
    expect(everyWidth).toMatch(
      /\.sc-calendar-legend \.sc-calendar-bar \{\s*width: 1\.5rem;\s*height: 0\.75rem;\s*margin: 0;\s*padding: 0;/,
    );
    expect(css).toMatch(
      /\.sc-calendar-legend \.sc-calendar-dot ~ \.sc-calendar-bar \{\s*display: none;/,
    );
    expect(css).toMatch(
      /\.sc-calendar-task \.sc-mark,\s*\.sc-calendar-legend \.sc-mark \{\s*margin-right: 0;/,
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

  it("keeps a phone's three marks of a day on one row and on one line, at even steps, dots and stamps alike (ADR-0274)", () => {
    // Every mark stands in a slot of one width, a stamp's or a third of the day, with the same
    // room after it: a dot's room after it was three pixels and a stamp's half of one, and a
    // day's three stood unevenly. Where they stand is measured in a browser
    // (apps/console/src/http/calendar-marks.browser.test.ts); here, the rules that say it.
    const slot = "min(0.6875rem, calc(100% / 3 - 1px))";
    const gap = `clamp(0px, calc((100% - 3 * ${slot}) / 3 - 0.5px), 3px)`;
    // A task on its day is its slot, its dot in the middle of it; a bar's day is its own dot,
    // in the middle of its slot by its margins.
    expect(css).toContain(
      `.sc-calendar-task {\n    min-height: 0.6875rem;\n    margin: 2px ${gap}\n      0 0;`,
    );
    expect(css).toMatch(
      /\.sc-calendar-task:where\(:has\(> \.sc-calendar-dot\)\) \{\s*justify-content: center;\s*width: min\(0\.6875rem, calc\(100% \/ 3 - 1px\)\);/,
    );
    const bar =
      css.match(
        /\.sc-calendar-bar,\s*\.sc-calendar-bar-begins,\s*\.sc-calendar-bar-ends \{([^}]*margin-inline[^}]*)\}/,
      )?.[1] ?? "";
    expect(bar).toContain("width: min(0.5rem, calc(100% / 3 - 1px))");
    expect(bar).toContain(gap);
    // A stamp on a bar's day stands in the middle of its slot: the step a bar keeps before its
    // title, which a phone does not show, pushed it two pixels aside.
    expect(css).toMatch(
      /\.sc-calendar-cell \.sc-calendar-review \.sc-calendar-stamp \{[^}]*margin-right: 0;/,
    );
    // A goal's flag stands over the first slot, centred on it, at a stamp's largest.
    expect(css).toMatch(
      /\.sc-calendar-goal \.sc-calendar-flag \{\s*width: 0\.6875rem;\s*height: 0\.6875rem;\s*margin-left: calc\(\(min\(0\.6875rem, calc\(100% \/ 3 - 1px\)\) - 0\.6875rem\) \/ 2\);/,
    );
    // The room above the marks is kept for a number laid over the day, a month's: a week's
    // stood that room lower than its day's top.
    expect(css).toMatch(
      /\.sc-calendar-cell:has\(> \.sc-calendar-day\[type="button"\]\) \{\s*padding-top: 1\.375rem;/,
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
