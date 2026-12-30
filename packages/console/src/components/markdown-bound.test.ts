import { type Profiler, Session } from "node:inspector";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vitest";
import { boundWork, Work } from "./markdown-bound.js";

// Texts that would hold a page up (ADR-0359). What is measured is steps, by the engine's own count
// of how often each block of the code was run, and not the clock, which says how busy the machine
// is, nor what the bound itself counted, which is what is asked about.

const LENGTH = 20_000;
/** A sixtieth of what a page gives a text, so that the test takes a sixtieth of the time. */
const MOST = 10_000_000;
/** What may be run for that: where a character takes most, about one block for each it is counted as. */
const STEPS = 2 * MOST;

const session = new Session();
const ask = <T>(method: string, params?: object): T => {
  let answer: T | undefined;
  session.post(method, params, (error, said) => {
    if (error !== null) {
      throw error;
    }
    answer = said as T;
  });
  return answer as T;
};

/** How many blocks of code are run while a text is read and made elements, as far as the bound lets it. */
function stepsOver(source: string, work = new Work(MOST)): number {
  ask("Profiler.takePreciseCoverage");
  try {
    ReactMarkdown({ children: source, remarkPlugins: [remarkGfm, boundWork(work)] });
  } catch (error) {
    expect(String(error)).toMatch(/^RangeError: the text (takes longer|nests deeper)/);
  }
  const { result } = ask<Profiler.TakePreciseCoverageReturnType>("Profiler.takePreciseCoverage");
  return result
    .filter(({ url }) => !url.startsWith("node:"))
    .flatMap(({ functions }) => functions.flatMap(({ ranges }) => ranges))
    .reduce((sum, { count }) => sum + count, 0);
}

const long = (piece: string, length = LENGTH): string =>
  piece.repeat(Math.ceil(length / piece.length)).slice(0, length);

/** Each took between two seconds and more than a minute before there was a bound. */
const DEAR: readonly (readonly [what: string, source: string])[] = [
  ["`<?` that no `>` ends", `a ${long("<?")}`],
  ["`<!A` that no `>` ends", long("a<!A")],
  ["one bracket left open, and words", `[${long("a ")}`],
  ["brackets that close none", long("]")],
  ["marks after an address", `http://a.com/${long("!")}a`],
  ["headings that are underlined", long("a\n=\n")],
  ["items with nothing in them", long("-\n")],
  ["items", long("- a\n")],
  ["footnotes within each other", long("[^1]:>")],
  ["quotes within each other", long(">")],
  [
    "lists each deeper than the last",
    long(Array.from({ length: 90 }, (_, at) => `${"\t".repeat(at)}- - a\n`).join("")),
  ],
  [
    "lazy lines behind a deep list",
    `${Array.from({ length: 45 }, (_, at) => `${"  ".repeat(at)}- a\n`).join("")}${long("a\n")}`,
  ],
  ["pictures within each other", long(`${"![".repeat(480)}a${"](b)".repeat(480)}\n\n`)],
  ["stars that match none", long("***a")],
  ["tildes that match none", long("\n__~~ <a>")],
  ["definitions, each its own", Array.from({ length: 6000 }, (_, at) => `[a${at}]: b\n`).join("")],
  ["paragraphs of a letter", long("a\n\n")],
];

const TOKENS = [
  ..."a b * _ ~ ` [ ] ( ) < > ! | # = - + : ; & \\ @ . , \" ' / { } 1 $".split(" "),
  ..."** __ ~~ `` ``` ![ ]( ](b) </ <? <!-- --> <!A <![CDATA[ <a> <div> b=' [^1] [^1]: [a] www. http:// &amp; &#x200B; |-| a@b.c \u00e9 \ud55c".split(
    " ",
  ),
  ..." |  |\t|\n|\n\n|    |  \n|\\\n|\n=\n|\n---\n|- |\n- |1. |> |\n> |\n# |[a]: b\n|[ ] ".split(
    "|",
  ),
  "\n|-|-|\n",
];

/** Texts put together by chance and repeated to length: the same ones at each run, by their seed. */
function* chance(seed: number, many: number): Generator<string> {
  let state = seed;
  const below = (most: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % most;
  };
  const piece = (): string =>
    Array.from({ length: 1 + below(5) }, () => TOKENS[below(TOKENS.length)]).join("");
  for (let nth = 0; nth < many; nth += 1) {
    const [one, other] = [piece(), piece()];
    yield [
      () => long(one),
      () => other + long(one),
      () => long(one) + other,
      () => long(one, LENGTH / 2) + long(other, LENGTH / 2),
      () => long(`${long(one, 50 + below(4000))}\n\n`),
      () => long(Array.from({ length: 300 }, (_, at) => `${" ".repeat(at)}${one}\n`).join("")),
    ][below(6)]?.() ?? "";
  }
}

describe("what a text takes to be drawn", { timeout: 120_000 }, () => {
  session.connect();
  ask("Profiler.enable");
  ask("Profiler.startPreciseCoverage", { callCount: true, detailed: true });

  it.each(DEAR)("is bounded: %s", (_, source) => {
    expect(stepsOver(source.slice(0, LENGTH))).toBeLessThan(STEPS);
  });

  // No count of blocks says what one call of the engine's own takes: an address put in as often as
  // it is referred to, and a pattern that is tried from each place of a word.
  it.each([
    [
      "one long address, referred to often",
      `[a]: https://a.b/${long("c", 32_000)}\n\n${long("[a] ", 32_000)}`,
    ],
    ["what may be a mailbox from each of its characters", long("a.", 80_000)],
  ])("is bounded where the engine takes it: %s", (_, source) => {
    const read = () => ReactMarkdown({ children: source, remarkPlugins: [remarkGfm, boundWork()] });
    expect(read).toThrow(/^the text takes longer/);
  });

  it.each([">", "+ ", "1. ", "[^1]: ", "> - [^a]:"])(
    "is next to nothing where one line nests deeper than a text is drawn: `%s`",
    (opens) => {
      const work = new Work();
      const read = () =>
        ReactMarkdown({
          children: long(opens, 262_144),
          remarkPlugins: [remarkGfm, boundWork(work)],
        });
      expect(read).toThrow(/^the text nests deeper/);
      expect(work.spent).toBeLessThan(work.most / 100);
    },
  );

  const spentOver = (source: string): number => {
    const work = new Work(Number.POSITIVE_INFINITY);
    ReactMarkdown({ children: source, remarkPlugins: [remarkGfm, boundWork(work)] });
    return work.spent;
  };

  // Each has a part that takes four times as long over twice the text, and one cost that counts it.
  // The steps above are too few for a part of the sum to be missed in them.
  it.each<readonly [what: string, least: number, text: (many: number) => string]>([
    ["marks looked at again", 400, (many) => `[${"a ".repeat(many)}`],
    ["marks moved along", 45, (many) => "*a* ".repeat(many)],
    ["marks carried from list to list", 200, (many) => "a\n=\n".repeat(many)],
    ["neighbours passed", 10, (many) => "`a` ".repeat(many)],
    ["items that ask each other", 15, (many) => "- a\n".repeat(many)],
    [
      "an address put in at each reference",
      80,
      (many) => `[a]: https://a.b/${"c".repeat(many)}\n\n${"[a] ".repeat(many)}`,
    ],
  ])("counts what grows by the square of a text: %s", (_, least, text) => {
    const grown = spentOver(text(1000)) - 2 * spentOver(text(500));
    expect(grown / 500 ** 2).toBeGreaterThan(least);
  });

  it("counts a call of a footnote as the four elements it is drawn as", () => {
    const calls = (many: number): number => spentOver(`[^1]: a\n\n${"[^1]".repeat(many)}`);
    // Ten thousand is what one node is counted as.
    expect(calls(200) - calls(100)).toBeGreaterThan(100 * 4 * 10_000);
  });

  it("is bounded for texts put together by chance", () => {
    for (const source of chance(20_261_230, 40)) {
      expect(stepsOver(source), JSON.stringify(source.slice(0, 80))).toBeLessThan(STEPS);
    }
  });

  it("is within the bound for an ordinary text, three times as long as a comment may be", () => {
    const ordinary = long(
      "## A heading\n\nWords with *some* that `stand` out, and [a link](https://example.com/a).\n\n- an item\n- another\n\n| a | b |\n|---|---|\n| c | d |\n\n",
      60_000,
    );
    const work = new Work();
    ReactMarkdown({ children: ordinary, remarkPlugins: [remarkGfm, boundWork(work)] });
    expect(work.spent).toBeLessThan(work.most);
  });
});
