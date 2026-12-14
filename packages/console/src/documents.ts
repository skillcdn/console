import { MAX_DOCUMENT_PATH_LENGTH, MAX_DOCUMENT_SEGMENT_LENGTH } from "./limits.js";

// A document's address (ADR-0009): a path of lowercase segments, as a repository keeps files,
// and the way a link in Markdown names one. The server records the links a text makes with
// these, and the pages turn them into links to the document's page; both read the same rule.

/** One segment of a path: lowercase letters, digits and hyphens, beginning and ending with a letter or a digit. */
const SEGMENT = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";

/** A document's path: segments separated by `/`, with no slash at either end. */
export const DOCUMENT_PATH = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*$`);

/** True when `value` is a document's path, within the bounds. */
export function isDocumentPath(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_DOCUMENT_PATH_LENGTH &&
    DOCUMENT_PATH.test(value) &&
    value.split("/").every((segment) => segment.length <= MAX_DOCUMENT_SEGMENT_LENGTH)
  );
}

/** True when `value` names a folder: the root (`""`), or a path by the same rule. */
export function isFolderPath(value: string): boolean {
  return value === "" || isDocumentPath(value);
}

/** The folder a path is in: `guides` for `guides/onboarding`, `""` for a page at the root. */
export function folderOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** The last segment of a path: what the page is called in its folder. */
export function nameOf(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? path : path.slice(at + 1);
}

/** The folders above a path, from the root down: `["guides", "guides/setup"]` for `guides/setup/git`. */
export function foldersAbove(path: string): string[] {
  const segments = path.split("/").slice(0, -1);
  return segments.map((_, index) => segments.slice(0, index + 1).join("/"));
}

// A link in Markdown: `[words](destination "title")`, and a reference definition,
// `[label]: destination`, at the start of a line. A picture (`![alt](source)`) is not a link
// to a page.
//
// No one pattern finds a link from every `[` of a text: tried so, it reads on from each `[` to
// the first `]` after it, or to the text's end, and a text of a document's length made of
// brackets held the process for most of a minute. A text is what a member wrote, an agent
// account among them, so it is walked once: the places where a link can begin and end are
// found going forward, each asked for once, and a pattern reads only on from the place it is
// put at, over what no other reads again.

/** At the `(` after a link's words: the destination, bare or in angle brackets. */
const LINK_DESTINATION = /\(\s*<?([^\s()<>]+)>?/y;
/** After a link's destination, or its title: the `)` that ends the link. */
const LINK_END = /\s*\)/y;
const SPACE = /\s*/y;
/** After the `]:` of a definition: its destination. */
const DEFINITION_DESTINATION = /[ \t]*<?([^\s<>]+)>?/y;
const LINE_START = /^/gm;

/** `pattern` at one place of `text`: there for a sticky pattern, from there on for another. */
function tried(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/**
 * Where `char` next stands in `text` at or after a place, kept from one asking to the next:
 * asked ever further on, as a walk asks, the text is read once.
 */
function finder(text: string, char: string): (from: number) => number {
  let asked = 0;
  let found = text.indexOf(char);
  return (from) => {
    if (from < asked || (found !== -1 && from > found)) {
      asked = from;
      found = text.indexOf(char, from);
    }
    return found;
  };
}

/** The destinations of the links a text writes where they stand, `[words](destination)`, pictures left out. */
function inlineDestinations(text: string): string[] {
  const destinations: string[] = [];
  const nextLabel = finder(text, "[");
  // What ends a title, by what opens it: `"title"`, `'title'`, `(title)`.
  const titleEnds = new Map([
    ['"', finder(text, '"')],
    ["'", finder(text, "'")],
    ["(", finder(text, ")")],
  ]);
  // Where a link ends whose destination or title ends at a place, or -1: read once a place,
  // since many links may open a title that the same far `)` closes.
  const ends = new Map<number, number>();
  const endFrom = (at: number): number => {
    let end = ends.get(at);
    if (end === undefined) {
      end = tried(LINK_END, text, at) === null ? -1 : LINK_END.lastIndex;
      ends.set(at, end);
    }
    return end;
  };
  const linkAt = (paren: number): { destination: string; end: number } | undefined => {
    const head = tried(LINK_DESTINATION, text, paren);
    if (head === null) {
      return undefined;
    }
    const rest = LINK_DESTINATION.lastIndex;
    tried(SPACE, text, rest);
    const title = SPACE.lastIndex;
    // A title stands after space; one that never ends leaves no link.
    const titleEnd = title > rest ? titleEnds.get(text.charAt(title)) : undefined;
    const closed = titleEnd === undefined ? rest - 1 : titleEnd(title + 1);
    const end = closed === -1 ? -1 : endFrom(closed + 1);
    return end === -1 ? undefined : { destination: head[1] ?? "", end };
  };

  // The link before ended at `from`. Words begin at the first `[` not yet passed and end at
  // the first `]` after it: a `[` between the two begins the same words, and a `]` whose link
  // fails takes with it every `[` before it.
  let from = 0;
  let label = nextLabel(0);
  while (label !== -1) {
    const close = text.indexOf("]", label + 1);
    if (close === -1) {
      break;
    }
    const link = text.charAt(close + 1) === "(" ? linkAt(close + 1) : undefined;
    if (link === undefined) {
      label = nextLabel(close + 1);
      continue;
    }
    if (!(label > from && text.charAt(label - 1) === "!")) {
      destinations.push(link.destination);
    }
    from = link.end;
    label = nextLabel(from);
  }
  return destinations;
}

/** The destinations of the reference definitions of a text. */
function definedDestinations(text: string): string[] {
  const destinations: string[] = [];
  const nextClose = finder(text, "]");
  const lineFrom = (at: number): number => tried(LINE_START, text, at)?.index ?? -1;
  let line = 0;
  while (line !== -1) {
    let label = line;
    while (label < line + 3 && (text.charAt(label) === " " || text.charAt(label) === "\t")) {
      label += 1;
    }
    if (text.charAt(label) !== "[") {
      line = lineFrom(line + 1);
      continue;
    }
    // A label ends at the first `]` after its `[`, on whatever line. Where none follows, no
    // line further on defines anything; where what follows it is no definition, none is
    // defined by a line that begins before it either, for its label would end there too.
    const close = nextClose(label + 1);
    if (close === -1) {
      break;
    }
    const found =
      close > label + 1 && text.charAt(close + 1) === ":"
        ? tried(DEFINITION_DESTINATION, text, close + 2)
        : null;
    if (found !== null) {
      destinations.push(found[1] ?? "");
    }
    line = lineFrom(found === null ? close + 1 : DEFINITION_DESTINATION.lastIndex);
  }
  return destinations;
}

/**
 * The documents a Markdown text links to, by path, each once and in order: every link whose
 * destination is a document path, read from the project's root wherever the text is. A
 * fragment (`#heading`) names a place in the page and is left off. Linear in the text.
 */
export function documentPathsIn(markdown: string): string[] {
  const found = new Set<string>();
  for (const destination of [...inlineDestinations(markdown), ...definedDestinations(markdown)]) {
    const path = destination.split("#", 1)[0] ?? "";
    if (isDocumentPath(path)) {
      found.add(path);
    }
  }
  return [...found].sort();
}
