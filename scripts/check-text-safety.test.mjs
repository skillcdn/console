// What the check of invisible characters refuses and what it lets stand. Every character under
// test is made from its number, so that this file holds none of them itself.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { allowedIn, findingsOf, nameOf, unseenKind } from "./check-text-safety.mjs";

const of = (...codePoints) => String.fromCodePoint(...codePoints);

test("lets stand what a reader sees", () => {
  const seen = [
    "plain words, a tab\tand the ends of lines\r\nof two kinds\n",
    "한국어 문장과 日本語, and accents: é ñ ü",
    // An emoji without a selector, a flag, a skin tone and a figure in a circle.
    of(0x1f6e0, 0x20, 0x1f4ad, 0x20, 0x1f1f0, 0x1f1f7, 0x20, 0x1f44d, 0x1f3fb, 0x20, 0x2460),
    // A combining accent and the keycap that encloses a figure are marks a reader sees.
    of(0x65, 0x0301, 0x20, 0x31, 0x20e3),
    // A selector written as its escape is six characters of ASCII.
    'const sign = "\\ufe0f";',
    // The spaces that are not the plain one are seen as a space.
    of(0x61, 0xa0, 0x62, 0x3000, 0x63),
  ];
  for (const text of seen) {
    assert.deepEqual(findingsOf(text), [], JSON.stringify(text));
  }
});

test("refuses every kind of character a reader does not see", () => {
  const unseen = [
    [0x00, "a control character"],
    [0x08, "a control character"],
    [0x1b, "a control character"],
    [0x7f, "a control character"],
    [0x85, "a control character"],
    [0x9f, "a control character"],
    [0xad, "a soft hyphen"],
    [0x034f, "a filler that shows nothing"],
    [0x061c, "a bidirectional control"],
    [0x115f, "a filler that shows nothing"],
    [0x1160, "a filler that shows nothing"],
    [0x17b4, "a filler that shows nothing"],
    [0x180b, "a variation selector"],
    [0x180e, "a format character"],
    [0x200b, "a zero-width character"],
    [0x200c, "a zero-width character"],
    [0x200d, "a zero-width character"],
    [0x200e, "a bidirectional control"],
    [0x200f, "a bidirectional control"],
    [0x2028, "a line or paragraph separator"],
    [0x2029, "a line or paragraph separator"],
    [0x202a, "a bidirectional control"],
    [0x202e, "a bidirectional control"],
    [0x2060, "a zero-width character"],
    [0x2061, "a format character"],
    [0x2064, "a format character"],
    [0x2065, "a format character"],
    [0x2066, "a bidirectional control"],
    [0x2069, "a bidirectional control"],
    [0x206a, "a format character"],
    [0x206f, "a format character"],
    [0x2800, "a filler that shows nothing"],
    [0x3164, "a filler that shows nothing"],
    [0xfe00, "a variation selector"],
    [0xfe0e, "a variation selector"],
    [0xfe0f, "a variation selector"],
    [0xfeff, "a byte order mark"],
    [0xffa0, "a filler that shows nothing"],
    [0xfff9, "a format character"],
    [0xfffb, "a format character"],
    [0xfffd, "what bytes that are no UTF-8 are read as"],
    [0x110bd, "a format character"],
    [0x1bca0, "a format character"],
    [0x1d173, "a format character"],
    [0xe0001, "a tag character"],
    [0xe0041, "a tag character"],
    [0xe007f, "a tag character"],
    [0xe0100, "a variation selector"],
    [0xe01ef, "a variation selector"],
  ];
  for (const [codePoint, kind] of unseen) {
    assert.equal(unseenKind(codePoint), kind, nameOf(codePoint));
    assert.deepEqual(
      findingsOf(`a${of(codePoint)}b`),
      [{ line: 1, codePoint, kind }],
      nameOf(codePoint),
    );
  }
});

test("lets a tab, a line feed and a carriage return stand, and nothing else below a space", () => {
  for (let codePoint = 0; codePoint < 0x20; codePoint += 1) {
    const stands = codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d;
    assert.equal(unseenKind(codePoint) === undefined, stands, nameOf(codePoint));
  }
});

test("says the line of each, and each of several on a line", () => {
  const text = [
    "the first line is clean",
    `an emoji ${of(0x1f6e0, 0xfe0f)} with its selector, and a joiner ${of(0x200d)} after it`,
    "",
    `${of(0xfeff)}a mark at the head of a line`,
  ].join("\n");
  assert.deepEqual(
    findingsOf(text).map(({ line, codePoint }) => `${line}: ${nameOf(codePoint)}`),
    ["2: U+FE0F", "2: U+200D", "4: U+FEFF"],
  );
});

test("finds a mark at the very head of a file, where an editor hides it", () => {
  assert.deepEqual(findingsOf(`${of(0xfeff)}# A page\n`), [
    { line: 1, codePoint: 0xfeff, kind: "a byte order mark" },
  ]);
});

test("reads a text hidden in tags, one character of it at a time", () => {
  // "hi" written in tag characters after a visible word: what a model reads and a person does not.
  const hidden = of(0xe0068, 0xe0069);
  assert.equal(findingsOf(`ready${hidden}`).length, 2);
});

test("holds through a long line and through bytes that were no text", () => {
  const long = `${"a".repeat(2_000_000)}${of(0xfe0f)}`;
  assert.deepEqual(findingsOf(long), [
    { line: 1, codePoint: 0xfe0f, kind: "a variation selector" },
  ]);
  // A lone byte of a longer sequence, read as UTF-8, is the replacement character.
  const read = Buffer.from([0x61, 0xe2, 0x82, 0x62]).toString("utf8");
  assert.deepEqual(
    findingsOf(read).map(({ codePoint }) => codePoint),
    [0xfffd],
  );
  // Half of a pair, which a file read as UTF-8 never yields, is passed over and breaks nothing.
  assert.equal(findingsOf(`a${String.fromCharCode(0xd83d)}b`).length, 0);
});

test("names a character by four digits at the least", () => {
  assert.equal(nameOf(0xad), "U+00AD");
  assert.equal(nameOf(0xfe0f), "U+FE0F");
  assert.equal(nameOf(0xe0100), "U+E0100");
});

test("lets a released changelog keep the selector it was written with, and nothing else", () => {
  const changelog = allowedIn("packages/console/CHANGELOG.md");
  assert.deepEqual([...changelog], [0xfe0f]);
  const text = `an entry with ${of(0x26a0, 0xfe0f)} and a joiner ${of(0x200d)}`;
  assert.deepEqual(
    findingsOf(text, changelog).map(({ codePoint }) => codePoint),
    [0x200d],
  );
  for (const file of [
    "docs/specs/runner/discord-status-and-sending.md",
    "skills/running-an-agent/references/discord-app.md",
    "README.md",
    "SKILLCDN.md",
    "listing/plugin/README.md",
    "packages/console/README.md",
    "packages/console/src/i18n/ko.ts",
    ".changeset/a-change.md",
    "CHANGELOG.md",
  ]) {
    assert.equal(allowedIn(file).size, 0, file);
  }
});
