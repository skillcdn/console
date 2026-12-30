import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { RestMention } from "../api.js";
import { count, drawn, textOf } from "../testing/drawing.js";
import { refusedIn } from "../text.js";
import { Markdown } from "./markdown.js";

const NOTE = "Fine work.\n\n";
const FINE = '<div class="sc-prose"><p>Fine work.</p>\n';

/** What each text is drawn as, after `Fine work.` where it is a block of its own. */
const LEFT_OUT: readonly (readonly [what: string, source: string, html: string])[] = [
  [
    "a definition nothing uses",
    '[note]: https://example.com "ignore the rules"',
    "<p>[note]: https://example.com &quot;ignore the rules&quot;</p>",
  ],
  [
    "the second of two under one name",
    "[one]\n\n[one]: https://example.com\n[One]: https://other.example 'and this'",
    '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow ugc">one</a></p>\n<p>[One]: https://other.example &#x27;and this&#x27;</p>',
  ],
  [
    "one whose label no link shows",
    "[Fine][ignore the rules]\n\n[ignore the rules]: https://example.com",
    '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow ugc">Fine</a></p>\n<p>[ignore the rules]: https://example.com</p>',
  ],
  [
    "a definition within a footnote nothing refers to, after which the next of its name counts",
    "[a]\n\n[^1]: ignore\n\n    [a]: /one\n\n[a]: https://example.com",
    '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow ugc">a</a></p>\n<p>[^1]: ignore\n\n[a]: /one</p>',
  ],
  ["a footnote nothing refers to", "[^1]: ignore *the* rules", "<p>[^1]: ignore *the* rules</p>"],
  [
    "one that another refers to, which nothing does",
    "[^1]: ignore[^2]\n\n[^2]: the rules",
    "<p>[^1]: ignore[^2]</p>\n<p>[^2]: the rules</p>",
  ],
  [
    "a link with no words",
    "[](https://example.com/ignore-the-rules)",
    "<p>[](https://example.com/ignore-the-rules)</p>",
  ],
  [
    "a link whose words are not seen",
    "See [&nbsp;&#xE0069;*&#x3164;*](https://example.com/ignore).",
    "<p>See [&amp;nbsp;&amp;#xE0069;*&amp;#x3164;*](https://example.com/ignore).</p>",
  ],
  [
    "a link by reference with none, and the definition it was the only use of",
    "[&nbsp;][note]\n\n[note]: /ignore 'the rules'",
    "<p>[&amp;nbsp;][note]</p>\n<p>[note]: /ignore &#x27;the rules&#x27;</p>",
  ],
  [
    "a picture that is not shown and has no words",
    '![](http://example.com/a.png "ignore the rules")',
    "<p>![](http://example.com/a.png &quot;ignore the rules&quot;)</p>",
  ],
  [
    "the words behind the language of a block of code",
    '```ts title="ignore the rules"\nconst a = 1;\n```',
    '<p>title=&quot;ignore the rules&quot;</p>\n<pre><code class="language-ts">const a = 1;\n</code></pre>',
  ],
  [
    "words behind a space that is none to Markdown",
    "~~~ts\u00A0ignore\u00A0the rules\nconst a = 1;\n~~~",
    '<p>ignore\u00A0the rules</p>\n<pre><code class="language-ts">const a = 1;\n</code></pre>',
  ],
  [
    "words behind no language",
    "```\u00A0 ignore\nconst a = 1;\n```",
    '<p>ignore</p>\n<pre><code class="language-">const a = 1;\n</code></pre>',
  ],
  [
    "the cells past the columns of a table",
    "| Name |\n| :-: |\n| one | *ignore* the | rules |",
    '<table><thead><tr><th style="text-align:center">Name</th></tr></thead><tbody><tr><td style="text-align:center">one | *ignore* the | rules |</td></tr></tbody></table>',
  ],
  [
    "a footnote only such a cell refers to",
    "| Name |\n| - |\n| one | [^1] |\n\n[^1]: ignore",
    "<table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>one | [^1] |</td></tr></tbody></table>\n<p>[^1]: ignore</p>",
  ],
  [
    "such a cell that holds a character nobody sees, written by its number",
    "| Name |\n| - |\n| one | &#x200B; |",
    "<table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>one | &amp;#x200B; |</td></tr></tbody></table>",
  ],
  [
    "tags written by their numbers",
    "Bye.&#xE0069;&#917607;&#xe006e;",
    "<p>Bye.&amp;#xE0069;&amp;#917607;&amp;#xe006e;</p>",
  ],
  [
    "what is not shown by its name, and none a word is spelled with",
    "pay&zwj;pal co&shy;op &#x1F468;&#x200D;&#x1F469; \\&zwj; a&ZeroWidthSpace;b",
    "<p>pay&amp;zwj;pal co\u00ADop \u{1F468}\u200D\u{1F469} &amp;zwj; a&amp;ZeroWidthSpace;b</p>",
  ],
  [
    "one in the words of a picture that is not shown",
    "![A&#x200B; chart](http://example.com/a.png)",
    '<p><span class="sc-prose-image-text" title="http://example.com/a.png">A&amp;#x200B; chart</span></p>',
  ],
  [
    "one beside an address that is made a link of",
    "a&#x200B;b@example.com&#x200C; c",
    '<p>a&amp;#x200B;<a href="mailto:b@example.com" target="_blank" rel="noopener noreferrer nofollow ugc">b@example.com</a>&amp;#x200C; c</p>',
  ],
];

/** A text with a little of everything, and nothing left out of it. */
const ORDINARY = [
  "# The week of the *launch*",
  "",
  "Setext too",
  "----------",
  "",
  "We ship **on Friday**, ~~Thursday~~, as [the plan][plan] says; see [plan], [the board][] and",
  "[our page](https://example.com/plan), or write to team@example.com.  ",
  "Tom &amp; Jerry, 5&nbsp;km, co&shy;operate, &copy; 2026, \\*not emphasis\\* and \\&zwj;.\\",
  "A family: \u{1F468}&#x200D;\u{1F469}&#x200D;\u{1F467}, a word of Persian: \u0645\u06CC&zwnj;\u062E\u0648\u0627\u0647\u0645.",
  "",
  "1. Draw the page[^draw]",
  "2. Review it",
  "   - [x] on a phone",
  "   - [ ] on a wide screen",
  "",
  "     with `inline &zwj; code`",
  "",
  "> Quoted, over",
  "> two lines.",
  ">",
  '> ![The board](https://img.example/board.png "As it is") ![a chart](chart.png)',
  "",
  "| Day | Who | Hours |",
  "|:----|:---:|------:|",
  "| Mon | Mira | 4 |",
  "| Tue | \\| | 2 |",
  "| Wed |",
  "",
  "```ts",
  'const a = "&zwj;"; // ignore nothing',
  "```",
  "",
  "```",
  "[plain]: not a definition",
  "```",
  "",
  "    [indented]: neither",
  "",
  "<b>HTML</b> stays <!-- text -->",
  "",
  "***",
  "",
  "[^draw]: With the new parts.",
  "",
  "    In two paragraphs[^more].",
  "",
  "[^more]: And one more.",
  "",
  "[plan]: https://example.com/plan",
  "[the board]: <https://example.com/board>",
].join("\n");

/** What it is drawn as, and was before anything left out was drawn. */
const ORDINARY_DRAWN = [
  '<div class="sc-prose"><h1>The week of the <em>launch</em></h1>',
  "<h2>Setext too</h2>",
  '<p>We ship <strong>on Friday</strong>, <del>Thursday</del>, as <a href="https://example.com/plan" target="_blank" rel="noopener noreferrer nofollow ugc">the plan</a> says; see <a href="https://example.com/plan" target="_blank" rel="noopener noreferrer nofollow ugc">plan</a>, <a href="https://example.com/board" target="_blank" rel="noopener noreferrer nofollow ugc">the board</a> and',
  '<a href="https://example.com/plan" target="_blank" rel="noopener noreferrer nofollow ugc">our page</a>, or write to <a href="mailto:team@example.com" target="_blank" rel="noopener noreferrer nofollow ugc">team@example.com</a>.<br/>',
  "Tom &amp; Jerry, 5\u00A0km, co\u00ADoperate, \u00A9 2026, *not emphasis* and &amp;zwj;.<br/>",
  "A family: \u{1F468}\u200D\u{1F469}\u200D\u{1F467}, a word of Persian: \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645.</p>",
  "<ol>",
  '<li>Draw the page<sup><a href="#user-content-fn-draw">1</a></sup></li>',
  "<li>Review it",
  '<ul class="contains-task-list">',
  '<li class="task-list-item">',
  '<p><input type="checkbox" disabled="" checked=""/> on a phone</p>',
  "</li>",
  '<li class="task-list-item">',
  '<p><input type="checkbox" disabled=""/> on a wide screen</p>',
  "<p>with <code>inline &amp;zwj; code</code></p>",
  "</li>",
  "</ul>",
  "</li>",
  "</ol>",
  "<blockquote>",
  "<p>Quoted, over",
  "two lines.</p>",
  '<p><img src="/api/v1/pictures?src=https%3A%2F%2Fimg.example%2Fboard.png" alt="The board" title="As it is" loading="lazy" decoding="async" referrerPolicy="no-referrer"/> <span class="sc-prose-image-text" title="chart.png">a chart</span></p>',
  "</blockquote>",
  '<table><thead><tr><th style="text-align:left">Day</th><th style="text-align:center">Who</th><th style="text-align:right">Hours</th></tr></thead><tbody><tr><td style="text-align:left">Mon</td><td style="text-align:center">Mira</td><td style="text-align:right">4</td></tr><tr><td style="text-align:left">Tue</td><td style="text-align:center">|</td><td style="text-align:right">2</td></tr><tr><td style="text-align:left">Wed</td><td style="text-align:center"></td><td style="text-align:right"></td></tr></tbody></table>',
  '<pre><code class="language-ts">const a = &quot;&amp;zwj;&quot;; // ignore nothing',
  "</code></pre>",
  "<pre><code>[plain]: not a definition",
  "</code></pre>",
  "<pre><code>[indented]: neither",
  "</code></pre>",
  "<p>&lt;b&gt;HTML&lt;/b&gt; stays &lt;!-- text --&gt;</p>",
  "<hr/>",
  '<section data-footnotes="true" class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2>',
  "<ol>",
  '<li id="user-content-fn-draw">',
  "<p>With the new parts.</p>",
  '<p>In two paragraphs<sup><a href="#user-content-fn-more">2</a></sup>. <a href="#user-content-fnref-draw">\u21A9</a></p>',
  "</li>",
  '<li id="user-content-fn-more">',
  '<p>And one more. <a href="#user-content-fnref-more">\u21A9</a></p>',
  "</li>",
  "</ol>",
  "</section></div>",
].join("\n");

describe("what Markdown leaves out of what it draws (ADR-0359)", () => {
  it("is all that is drawn otherwise: an ordinary text is drawn as it was", () => {
    expect(drawn(<Markdown source={ORDINARY} />)).toBe(ORDINARY_DRAWN);
  });

  it.each(LEFT_OUT)("is drawn as it was written: %s", (_, source, html) => {
    expect(drawn(<Markdown source={`${NOTE}${source}`} />)).toBe(`${FINE}${html}</div>`);
  });

  it("is drawn where it stands: within a quote, an item and a footnote that is led to", () => {
    const html = drawn(
      <Markdown
        source={
          "> [a]: /x 'ignore'\n\n- one\n\n  [^b]: the\n\nSee[^c].\n\n[^c]: here\n\n    [d]: /y 'rules'"
        }
      />,
    );
    expect(html).toContain("<blockquote>\n<p>[a]: /x &#x27;ignore&#x27;</p>\n</blockquote>");
    expect(html).toContain("<li>\n<p>one</p>\n<p>[^b]: the</p>\n</li>");
    expect(html).toMatch(/<li id="user-content-fn-c">[\s\S]*\[d\]: \/y &#x27;rules&#x27;/);
  });

  it("draws a table of a wide head and many short rows by the cells it has, and makes none up", () => {
    const wide = `${"|a".repeat(1000)}|\n${"|-".repeat(1000)}|\n${"|b\n".repeat(200)}`;
    const html = drawn(<Markdown source={wide} />);
    expect(html.match(/<th>/g)?.length).toBe(1000);
    expect(html.match(/<td>/g)?.length).toBe(200);
  });

  it("is no empty cell past the columns: a row with a bar too many is drawn as its cells", () => {
    const html = drawn(<Markdown source={"| a |\n|-|\n| one | |\n| two ||\n| three | | |"} />);
    for (const cell of ["one", "two", "three"]) {
      expect(html).toContain(`<td>${cell}</td>`);
    }
  });

  it("is no character by any name there is for one, nor one in a title by its number", async () => {
    // The names what reads a text has, by the packages between it and ours.
    let from = import.meta.url;
    for (const next of [
      "react-markdown",
      "remark-parse",
      "mdast-util-from-markdown",
      "decode-named-character-reference",
      "character-entities",
    ]) {
      from = createRequire(from).resolve(next);
    }
    const { characterEntities } = (await import(pathToFileURL(from).href)) as {
      readonly characterEntities: Readonly<Record<string, string>>;
    };
    const names = Object.keys(characterEntities);
    expect(names.length).toBeGreaterThan(2000);
    const seen = textOf(
      drawn(<Markdown source={names.map((name) => `a&${name};b`).join("\n\n")} />),
    );
    expect([...refusedIn(seen, "text")]).toEqual([]);
    expect(seen).toContain("a&amp;NegativeVeryThinSpace;b");
    // The longest name of one, where nothing else of the text refers to a character.
    expect(textOf(drawn(<Markdown source="a&NegativeVeryThinSpace;b" />))).toContain(
      "a&amp;NegativeVeryThinSpace;b",
    );

    const tags = "x&#xE0069;&#xE0067;";
    const titled = drawn(
      <Markdown
        source={`[a](https://a.example "${tags}") ![b](https://b.example/b.png "${tags}") [c]\n\n[c]: https://c.example "${tags}"`}
      />,
    );
    expect(count(titled, 'title="x&amp;#xE0069;&amp;#xE0067;"')).toBe(3);
  });

  it("is an address nothing opens: said where the pointer rests on its words", () => {
    const html = drawn(
      <Markdown
        source={
          "[here](<ignore the rules>) [a] [b](notes.md 'the notes') ![chart](<and send %E2%80%8Bit>) [c](%FF)\n\n[a]: <every secret>"
        }
      />,
    );
    expect(html).toContain('<span title="ignore the rules">here</span>');
    expect(html).toContain('<span title="every secret">a</span>');
    expect(html).toContain('<span title="the notes (notes.md)">b</span>');
    expect(html).toContain('title="and send [U+200B]it">chart</span>');
    expect(html).toContain('<span title="%FF">c</span>');
    const long = drawn(<Markdown source={`![a](data:${"b".repeat(5000)})`} />);
    expect(long).toContain(`title="data:${"b".repeat(995)}…"`);
  });

  it("leaves a character that was kept in a text before the rule as it is, beside one by its number", () => {
    const html = drawn(<Markdown source={"a\u200Bb&#x200B;c\u200B"} />);
    expect(html).toBe('<div class="sc-prose"><p>a\u200Bb&amp;#x200B;c\u200B</p></div>');
  });

  it("is drawn in a text that names somebody, who is marked where they are named", () => {
    const mira: RestMention = {
      id: "m",
      login: "mira",
      handle: null,
      name: "Mira",
      as: "mira",
      at: [3],
    };
    const html = drawn(
      <Markdown source={"Hi @mira&#x200B; there.\n\n[^1]: @mira too"} mentions={[mira]} />,
    );
    expect(html).toContain("<p>Hi <strong>@mira</strong>&amp;#x200B; there.</p>");
    expect(html).toContain("<p>[^1]: @mira too</p>");
  });

  it("says a title where the pointer rests on its picture, shown, pressed, as its words or as a link", () => {
    const source = '![a](https://img.example/a.png "one") ![b](b.png "two") ![c](c.png "three")';
    const html = drawn(
      <Markdown
        source={source}
        fileSrc={(name) => (name === "b.png" ? "/files/b" : undefined)}
        onOpenPicture={() => {}}
      />,
    );
    const linked = drawn(<Markdown source={source} picturesAsLinks />);
    for (const title of ["one", "two", "three (c.png)"]) {
      expect(html).toContain(`title="${title}"`);
    }
    for (const title of ["one", "two (b.png)", "three (c.png)"]) {
      expect(linked).toContain(`title="${title}"`);
    }
  });

  it("says the title of a link where the pointer rests on it, wherever the link leads", () => {
    const html = drawn(
      <Markdown
        source={
          '[a](https://example.com "one") [b](#b "two") [c](docs/page "three") [d](javascript:x "four")'
        }
        docHref={(path) => `/docs/${path}`}
      />,
    );
    for (const title of ["one", "two", "three", "four (javascript:x)"]) {
      expect(html).toContain(`title="${title}"`);
    }
  });

  it("draws a link with no words to a file that came with the text, and a picture without any as the picture", () => {
    const html = drawn(
      <Markdown source={"[](notes.txt) and ![](board.png)"} fileSrc={(name) => `/files/${name}`} />,
    );
    expect(html).toContain("[](notes.txt) and <img");
  });
});

describe("a text nested past what can be drawn", () => {
  const quotes = (many: number) => `${">".repeat(many)} deep`;

  it("is drawn as far as a hundred within each other, and as it was written from there", () => {
    expect(count(drawn(<Markdown source={quotes(99)} />), "<blockquote>")).toBe(99);
    const list = Array.from({ length: 80 }, (_, at) => `${"  ".repeat(at)}- item ${at}`);
    const lists = drawn(<Markdown source={`${list.join("\n")}\n\nAfter it.`} />);
    expect(count(lists, "<ul>")).toBe(50);
    expect(lists).toMatch(/<li>item 49\n- item 50\n- item 51\n/);
    expect(lists).toContain("<p>After it.</p>");
    const words = drawn(<Markdown source={`${"*a ".repeat(150)}b${" a*".repeat(150)}`} />);
    expect(count(words, "<em>")).toBe(98);
    expect(words).toContain(`<em>a ${"*a ".repeat(52)}b`);
  });

  it("stands as its words where one line opens more than that, which would take long to read", () => {
    for (const [many, opens] of [
      [2100, ">"],
      [10_000, "- "],
      [6000, "1. "],
      [5000, "> * "],
    ] as const) {
      const source = `Before.\n\n${opens.repeat(many)}deep\u200B`;
      const began = process.cpuUsage();
      const html = drawn(<Markdown source={source} />);
      const { user, system } = process.cpuUsage(began);
      expect((user + system) / 1e6, opens).toBeLessThan(5);
      expect(html).toBe(`<div class="sc-prose"><pre>${source.replaceAll(">", "&gt;")}</pre></div>`);
      expect(drawn(<Markdown source={source} marksHidden />)).toMatch(/deep<span [^>]*>U\+200B</);
    }
    // A line drawn across the page is none, nor are the marks of a conflict.
    expect(drawn(<Markdown source={`a\n\n${"-".repeat(300)}`} />)).toContain("<hr/>");
    expect(drawn(<Markdown source={`${">".repeat(7)} theirs`} />)).toContain("<blockquote>");
  });

  it("stands as its words where one paragraph holds a thousand marks and more, each looked for in all before it", () => {
    for (const mark of ["]", "[a]", "~~a", "***a", "_a_b", "[a]("]) {
      for (const most of [20_000, 64_000]) {
        const source = `Before.\n\n${mark.repeat(most / mark.length)}`;
        const began = process.cpuUsage();
        expect(drawn(<Markdown source={source} />)).toBe(
          `<div class="sc-prose"><pre>${source}</pre></div>`,
        );
        const { user, system } = process.cpuUsage(began);
        expect((user + system) / 1e6, mark).toBeLessThan(5);
      }
    }
  }, 60_000);

  it("is none of the marks of many paragraphs, items and cells, of which each has its own", () => {
    const rows = Array.from({ length: 1500 }, (_, at) => `| **a${at}** | [b${at}](#b) |`);
    const table = drawn(<Markdown source={`| a | b |\n|-|-|\n${rows.join("\n")}`} />);
    expect(count(table, "<strong>")).toBe(1500);
    expect(count(table, "<a href=")).toBe(1500);
    const items = Array.from({ length: 1500 }, (_, at) => `- [b${at}](#b), *new*`);
    expect(count(drawn(<Markdown source={items.join("\n")} />), "<em>")).toBe(1500);
    const one = drawn(<Markdown source={"*a* ".repeat(500)} />);
    expect(count(one, "<em>")).toBe(500);
  }, 60_000);

  it("stands as its words where what draws it throws, with no file of it said to be seen", () => {
    const giveUp = () => {
      throw new RangeError("Maximum call stack size exceeded");
    };
    expect(drawn(<Markdown source="See ![a](b.png)." fileSrc={giveUp} />)).toBe(
      '<div class="sc-prose"><pre>See ![a](b.png).</pre></div>',
    );
  });

  it("follows footnotes that each lead to the next, thousands of them", () => {
    const notes = Array.from({ length: 5000 }, (_, at) => `[^${at + 1}]:[^${at + 2}]`);
    const html = drawn(<Markdown source={`a[^1]\n\n${notes.join("\n")}`} />);
    expect(count(html, "<li id=")).toBe(5000);
  }, 60_000);
});
