import { describe, expect, it } from "vitest";
import { lineDiff } from "./line-diff.js";

const WIDE = { length: 1_000_000, line: 1_000_000 };

/** A diff put back on the text it was made from, each head held to the lines it stands at. */
function applied(before: string, diff: string): string {
  const old = before.split("\n");
  const out: string[] = [];
  let at = 0;
  for (const line of diff === "" ? [] : diff.split("\n")) {
    const head = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(line);
    if (head !== null) {
      const [, oldLine, oldCount, newLine, newCount] = head.map(Number) as [
        number,
        number,
        number,
        number,
        number,
      ];
      const start = oldCount === 0 ? oldLine : oldLine - 1;
      expect(start).toBeGreaterThanOrEqual(at);
      out.push(...old.slice(at, start));
      at = start;
      expect(out.length).toBe(newCount === 0 ? newLine : newLine - 1);
      continue;
    }
    const text = line.slice(1);
    if (line.startsWith("+")) {
      out.push(text);
      continue;
    }
    expect(old[at]).toBe(text);
    at += 1;
    if (line.startsWith(" ")) {
      out.push(text);
    }
  }
  out.push(...old.slice(at));
  return out.join("\n");
}

describe("what changed between two texts, by line", () => {
  it("says the line that changed, with a line around it and where it stands", () => {
    const before = "# Plan\n\nShip on Monday.\n\nThen rest.";
    const after = "# Plan\n\nShip on Thursday.\n\nThen rest.";
    expect(lineDiff(before, after, WIDE)).toEqual({
      text: "@@ -2,3 +2,3 @@\n \n-Ship on Monday.\n+Ship on Thursday.\n ",
      added: 1,
      removed: 1,
      cut: false,
    });
  });

  it("counts a side that holds no line by the line before it, as a unified diff does", () => {
    expect(lineDiff("one\ntwo", "one\ntwo\nthree", WIDE).text).toBe(
      "@@ -2,1 +2,2 @@\n two\n+three",
    );
    expect(lineDiff("one\ntwo", "two", WIDE).text).toBe("@@ -1,2 +1,1 @@\n-one\n two");
    expect(lineDiff("one", "one\ntwo", { ...WIDE, context: 0 }).text).toBe("@@ -1,0 +2,1 @@\n+two");
    expect(lineDiff("one\ntwo", "one", { ...WIDE, context: 0 }).text).toBe("@@ -2,1 +1,0 @@\n-two");
    expect(lineDiff("", "all new", WIDE)).toMatchObject({
      text: "@@ -1,1 +1,1 @@\n-\n+all new",
      added: 1,
      removed: 1,
    });
  });

  it("keeps two changes apart where lines that tell of neither stand between them, and one where none does", () => {
    const lines = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const far = lineDiff(lines.join("\n"), ["A", ...lines.slice(1, 7), "H"].join("\n"), WIDE);
    expect(far.text).toBe("@@ -1,2 +1,2 @@\n-a\n+A\n b\n@@ -7,2 +7,2 @@\n g\n-h\n+H");
    const near = lineDiff("a\nb\nc\nd", "A\nb\nc\nD", WIDE);
    expect(near.text).toBe("@@ -1,4 +1,4 @@\n-a\n+A\n b\n c\n-d\n+D");
  });

  it("is no change where the ends of lines alone changed", () => {
    expect(lineDiff("one\r\ntwo\r\n", "one\ntwo\n", WIDE)).toEqual({
      text: "",
      added: 0,
      removed: 0,
      cut: false,
    });
    expect(lineDiff("one\r\ntwo", "one\nthree", WIDE).text).toBe(
      "@@ -1,2 +1,2 @@\n one\n-two\n+three",
    );
  });

  it("ends within its bound at the end of a line, says it was cut, and counts the whole change", () => {
    const before = Array.from({ length: 400 }, (_, n) => `line ${n} as it was`).join("\n");
    const after = Array.from({ length: 400 }, (_, n) => `line ${n} as it is now`).join("\n");
    const diff = lineDiff(before, after, { length: 2_000, line: 200 });
    expect(diff.cut).toBe(true);
    expect(diff.added).toBe(400);
    expect(diff.removed).toBe(400);
    expect(diff.text.length).toBeLessThanOrEqual(2_000);
    expect(diff.text.length).toBeGreaterThan(1_900);
    const lines = diff.text.split("\n");
    // Its head counts the lines it holds, and each of them is a whole line of the text.
    expect(lines[0]).toBe(`@@ -1,${lines.length - 1} +0,0 @@`);
    for (const [n, line] of lines.slice(1).entries()) {
      expect(line).toBe(`-line ${n} as it was`);
    }
  });

  it("leaves out a hunk that would hold no change, and says nothing where nothing fits", () => {
    const before = "a\nb\nc\nd\ne\nf\ng\nh";
    const after = "A\nb\nc\nd\ne\nf\ng\nH";
    const first = "@@ -1,2 +1,2 @@\n-a\n+A\n b";
    // Room for the first hunk and for the context of the second alone.
    const diff = lineDiff(before, after, { length: first.length + 20, line: 200 });
    expect(diff).toEqual({ text: first, added: 2, removed: 2, cut: true });
    expect(lineDiff(before, after, { length: 10, line: 200 })).toEqual({
      text: "",
      added: 2,
      removed: 2,
      cut: true,
    });
  });

  it("shortens a long line at a whole character, and says it was cut", () => {
    const before = `${"a".repeat(9)}😀${"b".repeat(20_000)}`;
    const diff = lineDiff(before, "short", { length: 2_000, line: 10 });
    // The tenth unit is the first half of the face: the line ends before it.
    expect(diff.text).toBe(`@@ -1,1 +1,1 @@\n-${"a".repeat(9)}…\n+short`);
    expect(diff.cut).toBe(true);
    expect(lineDiff(`${"a".repeat(8)}😀tail`, "short", { length: 2_000, line: 10 }).text).toBe(
      `@@ -1,1 +1,1 @@\n-${"a".repeat(8)}😀…\n+short`,
    );
  });

  it("answers within its bounds whatever it is given: every line another, more lines than it compares", () => {
    // Twenty thousand lines a side, none in common: past the pairs it compares, so the middle
    // is told as taken out and put in, and the answer is as bounded as any.
    const before = Array.from({ length: 20_000 }, (_, n) => `a${n}`).join("\n");
    const after = Array.from({ length: 20_000 }, (_, n) => `b${n}`).join("\n");
    const startedAt = performance.now();
    const diff = lineDiff(before, after, { length: 2_000, line: 200 });
    expect(performance.now() - startedAt).toBeLessThan(10_000);
    expect(diff).toMatchObject({ added: 20_000, removed: 20_000, cut: true });
    expect(diff.text.length).toBeLessThanOrEqual(2_000);
    // A thousand lines a side is compared whole: one line moved from the top to the bottom.
    const many = Array.from({ length: 1_000 }, (_, n) => `row ${n}`);
    const moved = lineDiff(many.join("\n"), [...many.slice(1), many[0]].join("\n"), WIDE);
    expect(moved).toMatchObject({ added: 1, removed: 1, cut: false });
    // Lines that are the same line a thousand times over, and the names every object has.
    expect(lineDiff("x\n".repeat(999), "x\n".repeat(1_000), WIDE)).toMatchObject({
      added: 1,
      removed: 0,
    });
    expect(lineDiff("constructor\n__proto__", "__proto__\nconstructor", WIDE)).toMatchObject({
      added: 1,
      removed: 1,
    });
  });

  it("puts back to the text after, for any two texts, where no bound cut it", () => {
    // A generator with a seed, so that a failure is the same failure every time.
    let seed = 20_261_214;
    const random = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % below;
    };
    const text = () =>
      Array.from({ length: random(12) }, () => ["a", "b", "c", "", "d"][random(5)]).join("\n");
    for (let round = 0; round < 500; round += 1) {
      const before = text();
      const after = text();
      for (const context of [0, 1, 3]) {
        const diff = lineDiff(before, after, { ...WIDE, context });
        expect(diff.cut).toBe(false);
        expect(applied(before, diff.text), JSON.stringify({ before, after, context })).toBe(after);
        // The comparison too small to hold them, the same: taken out and put in whole.
        const whole = lineDiff(before, after, { ...WIDE, context, pairs: 0 });
        expect(applied(before, whole.text), JSON.stringify({ before, after, context })).toBe(after);
      }
    }
  });
});
