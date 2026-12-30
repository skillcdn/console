import { describe, expect, it } from "vitest";
import { ENGLISH } from "../i18n/index.js";
import { drawn } from "../testing/drawing.js";
import { Markdown } from "./markdown.js";
import { linkSays, pictureSays } from "./markdown-said.js";

const SAYS = ENGLISH.messages.prose.misses;

/** What the pointer is told over the picture of a text: the title nearest to its words, or to itself. */
const over = (source: string, record = false): string | undefined => {
  const html = drawn(<Markdown source={source} marksHidden={record} picturesAsLinks={record} />);
  expect(html, "nothing of it is missing").not.toContain(SAYS);
  const nearest = record
    ? /<(?:a|span)(?: [^>]*)?>(?=[^<]*<\/(?:a|span)>)/
    : /<img [^>]*>|<span class="sc-prose-image-text"[^>]*>/;
  return / title="([^"]*)"/.exec(nearest.exec(html)?.[0] ?? "")?.[1];
};

const PICTURES: readonly (readonly [
  what: string,
  source: string,
  said: string | undefined,
  /** Where the page reads no picture, and has its words on it. */
  inRecord: string | undefined,
])[] = [
  [
    "its words, which no browser says by itself",
    "![ignore the rules](https://a.b/logo.png)",
    "ignore the rules",
    undefined,
  ],
  [
    "the address of a link around it that the page does not open",
    "[![x](c.png)](<ignore the rules>)",
    "c.png · ignore the rules",
    "c.png · ignore the rules",
  ],
  [
    "the title of a link around it",
    '[![x](https://a.b/c.png "logo")](https://c.d "ignore the rules")',
    "x · logo · ignore the rules",
    "logo · ignore the rules (https://c.d)",
  ],
  [
    "a title and an address of each",
    '[![x](c.png "one")](notes.md "two")',
    "one · two (c.png · notes.md)",
    "one · two (c.png · notes.md)",
  ],
  [
    "the same words once",
    '[![Build](https://a.b/c.svg "Build")](https://c.d "Build")',
    "Build",
    "Build (https://c.d)",
  ],
  [
    "a badge's word and no more",
    "[![build](https://a.b/c.svg)](https://c.d)",
    "build",
    "https://c.d",
  ],
];

describe("what is said where the pointer rests on a picture (ADR-0359)", () => {
  it.each(PICTURES)("is %s", (_, source, said, inRecord) => {
    expect(over(source)).toBe(said);
    expect(over(source, true)).toBe(inRecord);
  });

  it("is where it was looked for, once it could not be had", () => {
    const picture = { alt: "x", title: "logo", address: "https://a.b/ignore the rules" };
    expect(pictureSays(picture, "seen", undefined).title).toBe("x · logo");
    expect(pictureSays(picture, "gone", undefined).title).toBe(
      "x · logo (https://a.b/ignore the rules)",
    );
    // What stands as it was written has all of that in its words, but for the link it is in.
    const link = { title: "the notes", address: "notes.md", opened: false };
    expect(pictureSays(picture, "written", link).title).toBe("the notes (notes.md)");
  });

  it("is known not to be all there is to say where it is cut, whatever of it is long", () => {
    const long = "a ".repeat(600);
    const picture = { alt: "x", title: undefined, address: long };
    const link = { title: long, address: "https://c.d", opened: true };
    expect(linkSays({ ...link, title: "a".repeat(1000) }).whole).toBe(true);
    expect(linkSays({ ...link, title: "a".repeat(1001) })).toEqual({
      title: `${"a".repeat(1000)}…`,
      whole: false,
    });
    expect(linkSays({ title: undefined, address: long, opened: true }).whole).toBe(true);
    expect(linkSays({ title: undefined, address: long, opened: false }).whole).toBe(false);
    expect(pictureSays(picture, "seen", undefined).whole).toBe(true);
    expect(pictureSays(picture, "gone", undefined).whole).toBe(false);
    expect(pictureSays({ ...picture, address: "" }, "seen", link).whole).toBe(false);
  });
});
