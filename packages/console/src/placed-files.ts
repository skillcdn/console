// The files that come with words written on the board, as the words name them (ADR-0259): what an
// address in them names, for the pages, which read the addresses off the text they draw, and
// whether a file is named, for a plugin, which reads the pictures a run's closing words name.

/**
 * The names the address of an image or a link may say, the nearer first: as it is written, `name`
 * or `./name`, and as an address writes one (`%20` for a space).
 */
export function namesIn(address: string): readonly string[] {
  const written = address.replace(/^\.\//, "");
  try {
    return [written, decodeURIComponent(written)];
  } catch {
    return [written];
  }
}

// Where an image or a link of Markdown leads: `](name)` or `](<name>)`, with space around it and a
// title after it in any of its three quotes. Each part ends at what the next begins with, and a
// backslash takes what follows it in every one, so that none is read again from a later `](` and a
// text takes a time that grows with it, whatever it holds.
const ADDRESS = String.raw`<((?:[^<>\\\n]|\\.)+)>|((?:[^\s()<>\\]|\\.|\((?:[^\s()\\]|\\.)*\))+)`;
const TITLE = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)`;
const DESTINATION = new RegExp(String.raw`\]\(\s*(?:${ADDRESS})(?:\s+(?:${TITLE}))?\s*\)`, "gs");

/** A character Markdown would read as its own, written as it is. */
const ESCAPED = /\\([!-/:-@[-`{-~])/g;

/** Whether words name a file by its name, as an image or as a link: `![words](name)`, `[words](./name "a title")`. */
export function placesFile(text: string, name: string): boolean {
  for (const [, bracketed, bare = ""] of text.matchAll(DESTINATION)) {
    if (namesIn((bracketed ?? bare).replace(ESCAPED, "$1")).includes(name)) {
      return true;
    }
  }
  return false;
}
