// The files that come with words written on the board, as the words name them (ADR-0259): one
// reading for the pages, which show a picture where the words name it and list the rest after
// them, and for a plugin, which reads the pictures a run's closing words name.

/** The name in the address of an image or a link, written `name` or `./name`. */
const written = (address: string): string => address.replace(/^\.\//, "");

/** The file name an address says, read back from how an address writes one (`%20` for a space). */
export function nameIn(address: string): string {
  try {
    return decodeURIComponent(written(address));
  } catch {
    return written(address);
  }
}

/** Whether the address of an image or a link in the words is a file's name. */
export function namesFile(address: string, name: string): boolean {
  return written(address) === name || nameIn(address) === name;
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
    if (namesFile((bracketed ?? bare).replace(ESCAPED, "$1"), name)) {
      return true;
    }
  }
  return false;
}
