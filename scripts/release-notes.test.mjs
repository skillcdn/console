// Holds the notes of a release (scripts/release-notes.mjs) to what the git host takes, and to
// whole changes. Run with Node's own runner, as part of `pnpm check`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { entryOf, NOTES_AT_MOST, notesOf } from "./release-notes.mjs";

const change = (words) => `- ${words}\n  A second line of it.\n`;
const CHANGELOG = [
  "# @skillcdn/console",
  "",
  "## 0.9.0",
  "",
  "### Minor Changes",
  "",
  change("The line."),
  "### Patch Changes",
  "",
  change("One."),
  change("Two."),
  "## 0.8.3",
  "",
  "### Patch Changes",
  "",
  change("Before."),
].join("\n");
const WHOLE = "https://host.example/changelog";

describe("the notes of a release", () => {
  it("are the entry of that version alone", () => {
    const entry = entryOf(CHANGELOG, "0.9.0");
    assert.match(entry, /^### Minor Changes\n/);
    assert.match(entry, /- Two\.\n {2}A second line of it\.$/);
    assert.doesNotMatch(entry, /Before/);
    assert.match(entryOf(CHANGELOG, "0.8.3"), /- Before\./);
    assert.equal(entryOf(CHANGELOG, "0.9"), undefined);
    assert.equal(notesOf(entry, WHOLE), entry);
  });

  it("are cut after a whole change where the host would refuse them, and say where the rest is", () => {
    const entry = entryOf(CHANGELOG, "0.9.0");
    const rest = `\n\nThe other changes of this release are in [the changelog](${WHOLE}).`;
    for (let most = Buffer.byteLength(rest) + 60; most < Buffer.byteLength(entry); most += 1) {
      const notes = notesOf(entry, WHOLE, most);
      assert.ok(Buffer.byteLength(notes) <= most, `${most}`);
      assert.ok(notes.endsWith(rest), `${most}`);
      // Whole changes, and no heading with nothing under it.
      assert.match(notes.slice(0, -rest.length), /A second line of it\.$/, `${most}`);
    }
    // Characters of more than a byte are counted as the more they are.
    const long = `### Patch Changes\n\n${change("말".repeat(1_000)).repeat(60)}`;
    assert.ok(notesOf(long, WHOLE).length < NOTES_AT_MOST);
    assert.ok(Buffer.byteLength(notesOf(long, WHOLE)) <= NOTES_AT_MOST);
  });
});
