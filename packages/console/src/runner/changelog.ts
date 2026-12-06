import { compareVersions, parseVersion, type Version } from "../compat.js";
import { quotedLines } from "../wake-text.js";

// What an update of the command asks of an agent account that was set up before it (ADR-0187),
// read from the changelog the package carries: a paragraph or a list item of a changeset that
// begins `Agent accounts:`. The changelog is the package's own, written by the release from
// the changesets, and it is read as data all the same: within bounds, by its lines, nothing
// in it run, and what is handed on said to be the changelog's and never the runner's.
//
// Of an item, what is to be done is handed on first and whole, and what explains it after, in
// the room that is left (ADR-0205): the bounds cut the explanation, and never a list of things
// to do in its middle.

/** The words a paragraph or a list item of a changeset begins with, for what an agent account does itself. */
export const AGENT_ACCOUNTS_MARK = "Agent accounts:";
/**
 * The words a paragraph begins with that explains the item it follows (ADR-0205): directly
 * after a marked paragraph, or nested under a marked list item, where it and what follows it
 * in the item explain.
 */
export const WHY_MARK = "Why:";
/** How much of a changelog is read, in characters: its newest versions, which stand first. */
export const CHANGELOG_READ_AT_MOST = 2_000_000;
/** How many marked items are handed on. */
export const ACCOUNT_NOTES_AT_MOST = 10;
/** How long one of them may be, in characters, and all of them together. */
export const ACCOUNT_NOTE_AT_MOST = 1000;
export const ACCOUNT_NOTES_LENGTH_AT_MOST = 5000;
/**
 * How much is given of what is to be done where that alone is longer than an item may be: its
 * beginning, enough to find it by in the changelog, where it is read whole.
 */
export const ACCOUNT_NOTE_HEAD_AT_MOST = 200;
/** The least room an explanation is cut to: with less, none of it is given. */
export const ACCOUNT_NOTE_WHY_AT_LEAST = 120;

/** One marked item of the changelog. */
export interface AccountNote {
  /** The version whose entry holds it. */
  readonly version: string;
  /**
   * What is to be done, without its mark and the indentation of its place in the entry: whole,
   * or its beginning alone where `cut` is `todo`.
   */
  readonly text: string;
  /** What explains it, as much as there was room for; nothing where it has none or none is given. */
  readonly why?: string | undefined;
  /**
   * What of it is not given whole, or nothing: `todo` where what is to be done is longer than
   * an item may be, so that its beginning alone is given and nothing of what explains it;
   * `why` where what explains it was cut, or left out.
   */
  readonly cut?: "todo" | "why" | undefined;
}

/** The marked items of a stretch of versions, and what of them is not among those given. */
export interface AccountNotes {
  /** The oldest version first, and within a version in the order the changelog has them. */
  readonly notes: readonly AccountNote[];
  /** How many more were found and are not given: past the count, or past the length of all. */
  readonly left: number;
  /**
   * Whether the changelog may hold more than was read: it is longer than is read, and the
   * version asked from was not met in what was.
   */
  readonly unread: boolean;
}

/**
 * The line an entry begins with, without what the release writes ahead of a changeset's own
 * words: the pull request, the commit and whom it thanks, or the commit alone. No part of it
 * can be read two ways, so that a line made to look like one costs no more than its length.
 */
const WRITTEN_AHEAD =
  /^- ((?:\[#\d{1,12}\]\([^)\s]*\) )?(?:\[`[0-9a-f]{4,64}`\]\([^)\s]*\) )?(?:Thanks (?:\[@[^\]\s]*\]\([^)\s]*\)(?:, )?)+! )?)- /;
const COMMIT_AHEAD = /^- [0-9a-f]{7,64}: /;

function firstLineOf(line: string): string {
  const ahead = WRITTEN_AHEAD.exec(line);
  if (ahead !== null && ahead[1] !== "") {
    return line.slice(ahead[0].length);
  }
  const commit = COMMIT_AHEAD.exec(line);
  return line.slice(commit === null ? 2 : commit[0].length);
}

/**
 * A line's indentation, what begins a list item on it, and the rest, whatever the rest holds:
 * a carriage return within a line is part of its words, and loses the line nothing.
 */
const SHAPE = /^([ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+)?([\s\S]*)$/;

const blank = (line: string): boolean => line.trim() === "";

/** The first `most` characters of a text, never half of a character that takes two. */
function firstOf(text: string, most: number): string {
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most);
}

/** A text's first `most` characters, to the end of a word where one ends near, with no space after. */
function wordsOf(text: string, most: number): string {
  const first = firstOf(text, most);
  if (first.length === text.length || /\s/.test(text.charAt(first.length))) {
    return first.trimEnd();
  }
  let at = first.length;
  while (at > 0 && !/\s/.test(first.charAt(at - 1))) {
    at -= 1;
  }
  // A word that takes a fifth of the room or more is cut as it is.
  return (at >= most * 0.8 ? first.slice(0, at) : first).trimEnd();
}

/** What begins a paragraph that explains, plain or in bold, with the spaces after it. */
const WHY_AHEAD = /^(?:\*\*Why:\*\*|Why:)[ \t]*/;

/** One marked item as a changeset wrote it: what is to be done, and what explains it where it says. */
interface Marked {
  readonly todo: string;
  readonly why: string | undefined;
}

/**
 * An item's lines parted into what is to be done and what explains it (ADR-0205): from the
 * first paragraph that begins `Why:` on, the item explains, and everything before it is to be
 * done.
 */
function partsOf(lines: readonly string[]): Marked {
  for (let at = 1; at < lines.length; at += 1) {
    const line = lines[at] ?? "";
    if (blank(lines[at - 1] ?? "") && WHY_AHEAD.test(line)) {
      const why = [line.replace(WHY_AHEAD, ""), ...lines.slice(at + 1)].join("\n").trim();
      return {
        todo: lines.slice(0, at).join("\n").trim(),
        why: why === "" ? undefined : why,
      };
    }
  }
  return { todo: lines.join("\n").trim(), why: undefined };
}

/**
 * The marked items of one entry, by its lines as the changeset had them. A list item is taken
 * with what is nested under it; a paragraph to the next empty line, and, where it ends on a
 * colon, with the list under it, which is how a few things to do are said; and with the
 * paragraph directly after it where that begins `Why:`, which explains it (ADR-0205).
 */
function markedIn(lines: readonly string[]): Marked[] {
  const found: Marked[] = [];
  let at = 0;
  while (at < lines.length) {
    const shape = SHAPE.exec(lines[at] ?? "");
    const indent = shape?.[1]?.length ?? 0;
    const marker = shape?.[2];
    const rest = shape?.[3] ?? "";
    const bold = `**${AGENT_ACCOUNTS_MARK}**`;
    const begun = rest.startsWith(bold)
      ? bold.length
      : rest.startsWith(AGENT_ACCOUNTS_MARK)
        ? AGENT_ACCOUNTS_MARK.length
        : 0;
    // A paragraph begins after an empty line, or the entry with it: a line that only happens
    // to start with the mark in the middle of one is none.
    const begins = begun > 0 && (marker !== undefined || at === 0 || blank(lines[at - 1] ?? ""));
    if (!begins) {
      at += 1;
      continue;
    }
    const further = (line: string): boolean => (SHAPE.exec(line)?.[1]?.length ?? 0) > indent;
    let end = at + 1;
    if (marker !== undefined) {
      while (end < lines.length && (blank(lines[end] ?? "") || further(lines[end] ?? ""))) {
        end += 1;
      }
    } else {
      while (end < lines.length && !blank(lines[end] ?? "")) {
        end += 1;
      }
      let next = end;
      while (next < lines.length && blank(lines[next] ?? "")) {
        next += 1;
      }
      const listed = (line: string): boolean => {
        const one = SHAPE.exec(line);
        return (one?.[1]?.length ?? 0) >= indent && one?.[2] !== undefined;
      };
      const led = (lines[end - 1] ?? "").trimEnd().endsWith(":");
      if (led && next < lines.length && listed(lines[next] ?? "")) {
        end = next;
        while (
          end < lines.length &&
          (blank(lines[end] ?? "") || listed(lines[end] ?? "") || further(lines[end] ?? ""))
        ) {
          end += 1;
        }
      }
    }
    while (end > at + 1 && blank(lines[end - 1] ?? "")) {
      end -= 1;
    }
    if (marker === undefined) {
      // The paragraph directly after a marked one, at its indentation, that begins `Why:`.
      let next = end;
      while (next < lines.length && blank(lines[next] ?? "")) {
        next += 1;
      }
      const one = SHAPE.exec(lines[next] ?? "");
      if (
        next > end &&
        next < lines.length &&
        one?.[2] === undefined &&
        (one?.[1]?.length ?? 0) === indent &&
        WHY_AHEAD.test(one?.[3] ?? "")
      ) {
        end = next + 1;
        while (end < lines.length && !blank(lines[end] ?? "")) {
          end += 1;
        }
      }
    }
    // Under the mark, each line without the indentation the item itself stands at.
    const inner = indent + (marker?.length ?? 0);
    const under = lines.slice(at + 1, end).map((line) => {
      const own = SHAPE.exec(line)?.[1]?.length ?? 0;
      return line.slice(Math.min(own, inner)).trimEnd();
    });
    const marked = partsOf([rest.slice(begun).trim(), ...under]);
    // An explanation of nothing to do is nothing.
    if (marked.todo !== "") {
      found.push(marked);
    }
    at = end;
  }
  return found;
}

/**
 * What the changelog says an agent account set up before does itself (ADR-0187): the marked
 * items of every version after `after` and up to `upTo`, the oldest version first. Without an
 * `after`, of every version up to `upTo`: a runner of before kept none. A version is a heading
 * of the second level at the margin that reads as one, an entry a list item at the margin
 * under it, and what a changeset said after its first line stands indented under that item,
 * so that nothing a changeset holds begins a version or an entry. Within bounds: the
 * changelog's first characters, a number of items, the length of each and of all. Within the
 * lengths, what is to be done of every item goes before what explains any (ADR-0205): an
 * explanation is cut to the room its item and all of them have left, and what is to be done
 * is never cut, so that one longer than an item may be is given by its beginning alone and
 * said to be read whole in the changelog.
 */
export function accountNotesOf(
  changelog: string,
  range: { readonly after?: string | undefined; readonly upTo: string },
): AccountNotes {
  const upTo = parseVersion(range.upTo);
  const after = parseVersion(range.after);
  if (upTo === undefined) {
    return { notes: [], left: 0, unread: false };
  }
  const whole = changelog.length <= CHANGELOG_READ_AT_MOST;
  // A line ends where the file's own line ends, and nowhere else: a carriage return within
  // one, which a changeset may hold, begins no line here, and so no version and no entry.
  const lines = (whole ? changelog : changelog.slice(0, CHANGELOG_READ_AT_MOST))
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  if (!whole) {
    // The last line read may be half of one.
    lines.pop();
  }
  const entries: { readonly version: Version; readonly said: string; lines: string[] }[] = [];
  let version: { readonly version: Version; readonly said: string } | undefined;
  let entry: (typeof entries)[number] | undefined;
  // Whether a version no newer than the one asked from was met: what is older stands after it.
  let met = false;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      const said = line.slice(3).trim();
      const read = parseVersion(said);
      entry = undefined;
      version = undefined;
      if (read === undefined) {
        continue;
      }
      if (after !== undefined && compareVersions(read, after) <= 0) {
        met = true;
      } else if (compareVersions(read, upTo) <= 0) {
        version = { version: read, said };
      }
      continue;
    }
    if (version === undefined) {
      continue;
    }
    if (line.startsWith("- ")) {
      entry = { ...version, lines: [firstLineOf(line)] };
      entries.push(entry);
    } else if (blank(line)) {
      entry?.lines.push("");
    } else if (line.startsWith("  ")) {
      entry?.lines.push(line.slice(2));
    } else if (line.startsWith(" ") || line.startsWith("\t")) {
      entry?.lines.push(line.slice(1));
    } else {
      // Anything else at the margin, a heading of the kind of change say, ends the entry.
      entry = undefined;
    }
  }
  const ordered = entries
    .map((one, index) => ({ one, index }))
    .sort((a, b) => compareVersions(a.one.version, b.one.version) || a.index - b.index);
  const taken: { readonly note: AccountNote; readonly why: string | undefined }[] = [];
  let left = 0;
  let length = 0;
  for (const { one } of ordered) {
    for (const marked of markedIn(one.lines)) {
      const long = marked.todo.length > ACCOUNT_NOTE_AT_MOST;
      const text = long ? wordsOf(marked.todo, ACCOUNT_NOTE_HEAD_AT_MOST) : marked.todo;
      // In order: once one is left out, so is every one after it.
      if (
        left > 0 ||
        taken.length >= ACCOUNT_NOTES_AT_MOST ||
        length + text.length > ACCOUNT_NOTES_LENGTH_AT_MOST
      ) {
        left += 1;
        continue;
      }
      length += text.length;
      taken.push({
        note: { version: one.said, text, ...(long ? { cut: "todo" as const } : {}) },
        // What explains something that is read whole in the changelog is read there with it.
        why: long ? undefined : marked.why,
      });
    }
  }
  // What explains them, once what is to be done of every one has its place: in order, each
  // within what its item and all of them have left.
  const notes = taken.map(({ note, why }): AccountNote => {
    if (why === undefined) {
      return note;
    }
    const room = Math.min(
      ACCOUNT_NOTE_AT_MOST - note.text.length,
      ACCOUNT_NOTES_LENGTH_AT_MOST - length,
    );
    if (why.length <= room) {
      length += why.length;
      return { ...note, why };
    }
    const part = room < ACCOUNT_NOTE_WHY_AT_LEAST ? "" : wordsOf(why, room);
    length += part.length;
    return { ...note, ...(part === "" ? {} : { why: part }), cut: "why" };
  });
  return { notes, left, unread: !whole && !met };
}

/**
 * What a runner started after an update tells its agent of it (ADR-0187), or nothing where
 * the changelog asks nothing of an account: the versions, each marked item under its version
 * with every line of it behind `>`, as what someone else wrote is said, so that no line of a
 * changelog reads as a header, and where the rest is read where not all of it is said here.
 * Of an item, what is to be done first, and what explains it after, behind `Why:` (ADR-0205).
 */
export function updateWordsOf(
  found: AccountNotes,
  update: {
    /** The version the runner before this one ran as; nothing where it kept none. */
    readonly from: string | undefined;
    readonly to: string;
    /** Where the changelog is on the machine. */
    readonly path?: string | undefined;
  },
): string | undefined {
  // More to do than is said: items left out, a changelog read in part, and what is to be done
  // of an item given by its beginning alone. An explanation that is not whole asks for no
  // reading, and is only said to stand in the changelog.
  const more = found.left > 0 || found.unread || found.notes.some((note) => note.cut === "todo");
  const explained = found.notes.some((note) => note.cut === "why");
  if (found.notes.length === 0 && !more) {
    return undefined;
  }
  // Where the file is, on one line and no longer than a path is.
  const where =
    update.path === undefined
      ? "the package's CHANGELOG.md"
      : update.path.replaceAll(/[^\S ]+/g, " ").slice(0, 400);
  const versions =
    update.from === undefined
      ? `every version up to ${update.to}`
      : `the versions after ${update.from} up to ${update.to}`;
  const updated =
    update.from === undefined
      ? `The command this runner runs from was updated to ${update.to}, from a version that did not keep which it was.`
      : `The command this runner runs from was updated, from ${update.from} to ${update.to}.`;
  const rest = `read every paragraph and list item that begins "${AGENT_ACCOUNTS_MARK}" under ${versions}, in ${where}`;
  if (found.notes.length === 0) {
    return `${updated} What an agent account set up before does itself for that may stand in the package's changelog, of which this runner read the newest part alone: ${rest}`;
  }
  const parts: string[] = [
    `${updated} What an agent account set up before does itself for that, as the package's changelog says under each version, its words behind ">":`,
  ];
  let under: string | undefined;
  for (const note of found.notes) {
    const lines = [
      ...(note.version === under ? [] : [note.version]),
      ...quotedLines(note.text),
      ...(note.cut === "todo"
        ? [
            `(what is to be done goes on: read the whole of it under ${note.version} in the changelog before you begin)`,
          ]
        : []),
      ...(note.why === undefined ? [] : quotedLines(`\n${WHY_MARK} ${note.why}`)),
      ...(note.cut === "why"
        ? [
            note.why === undefined
              ? `(why is said under ${note.version} in the changelog)`
              : `(why is cut here: the rest of it is under ${note.version} in the changelog)`,
          ]
        : []),
    ];
    under = note.version;
    parts.push(lines.join("\n"));
  }
  parts.push(
    [
      "Do each once what you are at allows, and say to whom you report to what you cannot do.",
      ...(more
        ? [`There is more than is said here: ${rest}`]
        : explained
          ? [`What is to be done is said whole here; the changelog is ${where}`]
          : []),
    ].join("\n"),
  );
  return parts.join("\n\n");
}
