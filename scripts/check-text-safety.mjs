// Fails when a tracked file, or a new one not ignored, holds in its text or in its name a control
// character or one a reader does not see: a zero-width character, a bidirectional override, a
// byte order mark, a variation selector, a tag, a soft hyphen, a filler, any other format
// character, any character Unicode has a reader leave out. Such characters make a file read
// differently from what it holds, tools that write files sometimes decode an escape sequence
// into one, and a program that reads everything the pack serves may refuse a page with one in
// it. New files are read too, so that the check catches one before the commit that would make
// it tracked. A name is read as a text is, of every file, one whose bytes are no text among
// them: the pack lists names.
//
// What a listed name is in the working tree is asked before it is read. Gone, it is passed
// over. A link is read as its own text, which is where it points. A folder is named, and holds
// no text of its own. A file that is there and cannot be read fails the check, by its name.
//
// Where such a character is data, an emoji the product sends with its selector, a test of one,
// the source writes it as an escape ("\ufe0f"), which a reader sees. A document names it by its
// number (U+FE0F) or leaves it out.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofItsFolder } from "./git-env.mjs";

// Every binary type the repository tracks is listed here; anything else is read as text.
const BINARY = /\.(png|jpe?g|gif|ico|webp|avif|mp4|webm|pdf|woff2?|ttf|zip|gz|tgz)$/i;

/**
 * The files that may hold one of these characters as it is, each with the code points it may
 * hold and why. Kept to what cannot be written another way: a source file writes an escape.
 */
const ALLOWED = new Map([
  // What a release wrote stays as it was written: two entries of 0.8 show an emoji with its
  // selector. A new entry comes from a changeset, which is read here before it is released.
  ["packages/console/CHANGELOG.md", new Set([0xfe0f])],
]);

const FORMAT = /\p{Cf}/u;
// What Unicode has a reader leave out where no picture is drawn for it. The category of format
// characters does not hold all of it: a number not assigned yet is in no category, and the
// ranges beside the tags and the selectors are set aside for more of their kind.
const LEFT_OUT = /\p{Default_Ignorable_Code_Point}/u;

/** What a character a reader does not see is, in a word, or nothing for one that may stand. */
export function unseenKind(codePoint) {
  if (codePoint <= 0x1f && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d) {
    return "a control character";
  }
  if (codePoint >= 0x7f && codePoint <= 0x9f) {
    return "a control character";
  }
  if (codePoint === 0xfeff) {
    return "a byte order mark";
  }
  if (codePoint === 0x2028 || codePoint === 0x2029) {
    return "a line or paragraph separator";
  }
  if (
    (codePoint >= 0x202a && codePoint <= 0x202e) ||
    (codePoint >= 0x2066 && codePoint <= 0x2069) ||
    codePoint === 0x200e ||
    codePoint === 0x200f ||
    codePoint === 0x061c
  ) {
    return "a bidirectional control";
  }
  if (
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef) ||
    (codePoint >= 0x180b && codePoint <= 0x180d) ||
    codePoint === 0x180f
  ) {
    return "a variation selector";
  }
  if (codePoint >= 0xe0000 && codePoint <= 0xe007f) {
    return "a tag character";
  }
  if ((codePoint >= 0x200b && codePoint <= 0x200d) || codePoint === 0x2060) {
    return "a zero-width character";
  }
  if (codePoint === 0x00ad) {
    return "a soft hyphen";
  }
  if (
    codePoint === 0x034f || // combining grapheme joiner
    codePoint === 0x115f || // the fillers of Hangul, which stand for a letter and show nothing
    codePoint === 0x1160 ||
    codePoint === 0x3164 ||
    codePoint === 0xffa0 ||
    codePoint === 0x17b4 || // the inherent vowels of Khmer, which show nothing
    codePoint === 0x17b5 ||
    codePoint === 0x2800 // the braille pattern of no dot
  ) {
    return "a filler that shows nothing";
  }
  if (codePoint === 0xfffd) {
    return "what bytes that are no UTF-8 are read as";
  }
  // The rest of the format characters, the invisible operators and the deprecated controls of
  // U+2061 to U+206F among them, and whatever a later Unicode adds to the category.
  if (
    (codePoint >= 0x2061 && codePoint <= 0x206f) ||
    FORMAT.test(String.fromCodePoint(codePoint))
  ) {
    return "a format character";
  }
  if (LEFT_OUT.test(String.fromCodePoint(codePoint))) {
    return "a character set aside to show nothing";
  }
  return undefined;
}

/** `U+FE0F`, as a refusal names a character. */
export function nameOf(codePoint) {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Every character of a text that a reader does not see, in the order it stands: the line it is
 * on, counted from one, its code point and what it is. `allowed` are code points that stand.
 */
export function findingsOf(text, allowed = new Set()) {
  const findings = [];
  text.split("\n").forEach((line, index) => {
    for (const character of line) {
      const codePoint = character.codePointAt(0) ?? 0;
      if (allowed.has(codePoint)) {
        continue;
      }
      const kind = unseenKind(codePoint);
      if (kind !== undefined) {
        findings.push({ line: index + 1, codePoint, kind });
      }
    }
  });
  return findings;
}

/** The code points a file may hold as they are; none for every file but the few named above. */
export function allowedIn(file) {
  return ALLOWED.get(file) ?? new Set();
}

/**
 * Every character of a file's name that a reader does not see, in the order it stands. What ends
 * a line or sets a column is seen in a text and not in a name, and no name is excepted.
 */
export function nameFindingsOf(file) {
  const findings = [];
  for (const character of file) {
    const codePoint = character.codePointAt(0) ?? 0;
    const kind = codePoint <= 0x1f ? "a control character" : unseenKind(codePoint);
    if (kind !== undefined) {
      findings.push({ codePoint, kind });
    }
  }
  return findings;
}

/** A name as a refusal writes it: each character a reader does not see as its number. */
export function shownName(file) {
  const unseen = new Set(nameFindingsOf(file).map(({ codePoint }) => codePoint));
  return [...file]
    .map((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return unseen.has(codePoint) ? `<${nameOf(codePoint)}>` : character;
    })
    .join("");
}

/**
 * What git lists of the checkout this is run in, by its folder: a hook that runs the check was
 * told of a repository by git, and that one is read only where it is this folder's. Each name
 * comes as its bytes, a character a byte: a name that is no UTF-8 is found in the working tree
 * by its bytes, and never by what it is read as.
 */
const listed = (...argv) =>
  execFileSync("git", ["ls-files", "-z", ...argv], {
    env: ofItsFolder(),
    encoding: "latin1",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((name) => name.length > 0);

function main() {
  const said = [];
  const unread = [];
  const folders = [];
  let read = 0;
  for (const bytes of listed("--cached", "--others", "--exclude-standard")) {
    // The file system is asked by the bytes of the name, as git gave them.
    const path = Buffer.from(bytes, "latin1");
    const file = path.toString("utf8");
    const shown = shownName(file);
    let text;
    try {
      const state = lstatSync(path);
      for (const finding of nameFindingsOf(file)) {
        said.push(`${shown}: its name holds ${nameOf(finding.codePoint)}, ${finding.kind}`);
      }
      if (state.isDirectory()) {
        // A tracked file that became a folder, a repository inside this one, a submodule: a
        // name with no text of its own. What git lists in a folder is read by itself.
        folders.push(shown);
        continue;
      }
      if (state.isSymbolicLink()) {
        // A link's own text is where it points, which is what git keeps of it, broken or not.
        text = readlinkSync(path, "utf8");
      } else if (!state.isFile()) {
        // A pipe, a socket, a device: to read one is to wait for whoever writes to it.
        unread.push(`${shown}: no file, no folder and no link`);
        continue;
      } else if (BINARY.test(file)) {
        continue;
      } else {
        text = readFileSync(path, "utf8");
      }
    } catch (error) {
      // Listed and gone from the working tree, deleted or renamed and not committed yet, or in
      // a folder that became a file: it holds nothing, and its name is a name no longer, so
      // that a name mended by renaming passes.
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        continue;
      }
      // Anything else is a file that is there and was not read, which is never a pass.
      unread.push(`${shown}: ${error?.code ?? error}`);
      continue;
    }
    read += 1;
    for (const finding of findingsOf(text, allowedIn(file))) {
      said.push(`${shown}:${finding.line}: ${nameOf(finding.codePoint)}, ${finding.kind}`);
    }
  }

  for (const folder of folders) {
    process.stdout.write(
      `text safety: a folder under a name git lists, with no text of its own: ${folder}\n`,
    );
  }
  if (said.length > 0) {
    process.stderr.write(
      `control or invisible characters found:\n  ${said.join("\n  ")}\n` +
        "Take each out, of a text or of a name. Where one is data, write it in the source as an escape, which a reader sees; " +
        "a file whose bytes are no text is a type for the list at the head of scripts/check-text-safety.mjs.\n",
    );
  }
  if (unread.length > 0) {
    process.stderr.write(
      `listed by git and not read:\n  ${unread.join("\n  ")}\n` +
        "A file that is there and cannot be read is not passed: let the check read it, or take it out of what git lists.\n",
    );
  }
  if (said.length > 0 || unread.length > 0) {
    return 1;
  }
  process.stdout.write(`text safety: ${read} files clean\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main();
}
