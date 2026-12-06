import { compareVersions, parseVersion, type Version } from "../compat.js";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { quotedLines } from "../wake-text.js";

// What an update of the command asks of an agent account that was set up before it (ADR-0187),
// read from the changelog the package carries: a paragraph or a list item of a changeset that
// begins `Agent accounts:`. The changelog is the package's own, written by the release from
// the changesets, and it is read as data all the same: within bounds, by its lines, nothing
// in it run, and what is handed on said to be the changelog's and never the runner's.
//
// Every item of every version between is handed on whole, what is to be done first and what
// explains it after (ADR-0205), and nothing is cut or left out (ADR-0221): where all of it comes
// to more than a message carries, the runner writes it to a file of its own and the message
// names that file. A bound decides where the words are, never what of them is lost.

/** The words a paragraph or a list item of a changeset begins with, for what an agent account does itself. */
export const AGENT_ACCOUNTS_MARK = "Agent accounts:";
/**
 * The words a paragraph begins with that explains the item it follows (ADR-0205): directly
 * after a marked paragraph, or nested under a marked list item, where it and what follows it
 * in the item explain.
 */
export const WHY_MARK = "Why:";
/**
 * How much of a changelog is read, in characters: its newest versions, which stand first. A
 * bound for a changelog no release writes, and said where it applies.
 */
export const CHANGELOG_READ_AT_MOST = 2_000_000;
/**
 * How long what is to be done of one item is written, in characters, as `.changeset/README.md`
 * asks its writer (ADR-0205) and a test holds of the pending changesets: so that a release's
 * items stay within what a message carries. The runner hands on whatever it finds, whole.
 */
export const ACCOUNT_NOTE_TODO_AT_MOST = 1000;
/**
 * The most the words of an update come to in the message that carries them, in characters
 * (ADR-0221): what a wake carries. Where they come to more, the runner writes them whole to a
 * file of its own, and the message names it.
 */
export const UPDATE_WORDS_IN_MESSAGE_AT_MOST = MAX_SIGNAL_LENGTH;
/**
 * Where the package's changelog is read when the copy on the machine cannot be: the file the
 * release writes, in the package's repository.
 */
export const CHANGELOG_URL =
  "https://github.com/skillcdn/console/blob/main/packages/console/CHANGELOG.md";

/** One marked item of the changelog, whole. */
export interface AccountNote {
  /** The version whose entry holds it. */
  readonly version: string;
  /** What is to be done, without its mark and the indentation of its place in the entry. */
  readonly text: string;
  /** What explains it, where it says; without its mark. */
  readonly why?: string | undefined;
}

/** The marked items of a stretch of versions. */
export interface AccountNotes {
  /** The oldest version first, and within a version in the order the changelog has them. */
  readonly notes: readonly AccountNote[];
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

/**
 * What opens a fenced block of code: three backticks or three tildes, or more, and after
 * backticks no backtick, which makes the line a span of code instead.
 */
const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

/**
 * Where a fenced block of code that opens at a line ends: the line after the fence that closes
 * it, or the end of the lines where none does; nothing where no block opens there. What it holds
 * is code, whatever it looks like: a blank line, a list, a mark.
 */
function fenceEnd(lines: readonly string[], at: number): number | undefined {
  const mark = FENCE.exec(lines[at] ?? "")?.[1];
  if (mark === undefined) {
    return undefined;
  }
  const closes = new RegExp(
    `^[ \\t]*${mark.charAt(0) === "`" ? "`" : "~"}{${mark.length},}[ \\t]*$`,
  );
  for (let next = at + 1; next < lines.length; next += 1) {
    if (closes.test(lines[next] ?? "")) {
      return next + 1;
    }
  }
  return lines.length;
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
 * first paragraph outside a block of code that begins `Why:` on, the item explains, and
 * everything before it is to be done.
 */
function partsOf(lines: readonly string[]): Marked {
  let at = 1;
  while (at < lines.length) {
    const fence = fenceEnd(lines, at);
    if (fence !== undefined) {
      at = fence;
      continue;
    }
    const line = lines[at] ?? "";
    if (blank(lines[at - 1] ?? "") && WHY_AHEAD.test(line)) {
      const why = [line.replace(WHY_AHEAD, ""), ...lines.slice(at + 1)].join("\n").trim();
      return {
        todo: lines.slice(0, at).join("\n").trim(),
        why: why === "" ? undefined : why,
      };
    }
    at += 1;
  }
  return { todo: lines.join("\n").trim(), why: undefined };
}

/**
 * Where a paragraph that begins at a line ends: at the next empty line, a block of code within
 * it taken to its end; and where it ends on a colon, with what is under it that it leads to,
 * the lists at its indentation or deeper with what is nested under them and the blocks of
 * code, which is how a few things to do, or a line to run, are said.
 */
function paragraphEnd(lines: readonly string[], at: number, indent: number): number {
  let end = at;
  while (end < lines.length && !blank(lines[end] ?? "")) {
    end = fenceEnd(lines, end) ?? end + 1;
  }
  if (!(lines[end - 1] ?? "").trimEnd().endsWith(":")) {
    return end;
  }
  const deeper = (line: string): boolean => (SHAPE.exec(line)?.[1]?.length ?? 0) > indent;
  const listed = (line: string): boolean => {
    const one = SHAPE.exec(line);
    return (one?.[1]?.length ?? 0) >= indent && one?.[2] !== undefined;
  };
  const fenced = (line: string): boolean =>
    (SHAPE.exec(line)?.[1]?.length ?? 0) >= indent && FENCE.test(line);
  let next = end;
  while (next < lines.length && blank(lines[next] ?? "")) {
    next += 1;
  }
  if (next >= lines.length || !(listed(lines[next] ?? "") || fenced(lines[next] ?? ""))) {
    return end;
  }
  end = next;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    if (fenced(line)) {
      end = fenceEnd(lines, end) ?? end + 1;
    } else if (blank(line) || listed(line) || deeper(line)) {
      end += 1;
    } else {
      break;
    }
  }
  return end;
}

/**
 * The marked items of one entry, by its lines as the changeset had them. A list item is taken
 * with what is nested under it; a paragraph to the next empty line, and, where it ends on a
 * colon, with the lists and the blocks of code under it; and with the paragraph directly after
 * it where that begins `Why:`, which explains it (ADR-0205). Nothing within a block of code is a
 * mark.
 */
function markedIn(lines: readonly string[]): Marked[] {
  const found: Marked[] = [];
  let at = 0;
  while (at < lines.length) {
    const fence = fenceEnd(lines, at);
    if (fence !== undefined) {
      at = fence;
      continue;
    }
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
      while (end < lines.length) {
        const line = lines[end] ?? "";
        if (!blank(line) && !further(line)) {
          break;
        }
        end = (further(line) ? fenceEnd(lines, end) : undefined) ?? end + 1;
      }
    } else {
      end = paragraphEnd(lines, at, indent);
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
        end = paragraphEnd(lines, next, indent);
        while (end > next + 1 && blank(lines[end - 1] ?? "")) {
          end -= 1;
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
 * items of every version after `after` and up to `upTo`, the oldest version first, each whole
 * (ADR-0221). Without an `after`, of every version up to `upTo`: a runner of before kept none. A
 * version is a heading of the second level at the margin that reads as one, an entry a list
 * item at the margin under it, and what a changeset said after its first line stands indented
 * under that item, so that nothing a changeset holds begins a version or an entry. The
 * changelog's first characters alone are read.
 */
export function accountNotesOf(
  changelog: string,
  range: { readonly after?: string | undefined; readonly upTo: string },
): AccountNotes {
  const upTo = parseVersion(range.upTo);
  const after = parseVersion(range.after);
  if (upTo === undefined) {
    return { notes: [], unread: false };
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
  const notes = entries
    .map((one, index) => ({ one, index }))
    .sort((a, b) => compareVersions(a.one.version, b.one.version) || a.index - b.index)
    .flatMap(({ one }) =>
      markedIn(one.lines).map(
        (marked): AccountNote => ({
          version: one.said,
          text: marked.todo,
          ...(marked.why === undefined ? {} : { why: marked.why }),
        }),
      ),
    );
  return { notes, unread: !whole && !met };
}

/** The update a runner tells its agent of: the versions it went across, and where the changelog is. */
export interface UpdateAcross {
  /** The version the runner before this one ran as; nothing where it kept none. */
  readonly from: string | undefined;
  readonly to: string;
  /** Where the changelog is on the machine. */
  readonly path?: string | undefined;
}

/** Where the changelog is, on one line and no longer than a path is. */
const whereOf = (path: string | undefined): string =>
  path === undefined
    ? "the package's CHANGELOG.md"
    : path.replaceAll(/[^\S ]+/g, " ").slice(0, 400);

const updatedOf = (update: UpdateAcross): string =>
  update.from === undefined
    ? `The command this runner runs from was updated to ${update.to}, from a version that did not keep which it was.`
    : `The command this runner runs from was updated, from ${update.from} to ${update.to}.`;

const versionsOf = (update: UpdateAcross): string =>
  update.from === undefined
    ? `every version up to ${update.to}`
    : `the versions after ${update.from} up to ${update.to}`;

const SEARCH = `read every paragraph and list item that begins "${AGENT_ACCOUNTS_MARK}"`;
const DO_EACH =
  "Do each once what you are at allows, and say to whom you report to what you cannot do.";

/**
 * What a runner started after an update tells its agent of it (ADR-0187), all of it, or nothing
 * where the changelog asks nothing of an account: the versions, each marked item under its
 * version with every line of it behind `>`, as what someone else wrote is said, so that no line
 * of a changelog reads as a header; of an item, what is to be done first, and what explains it
 * after, behind `Why:` (ADR-0205). Every item whole (ADR-0221): said in the message where it is
 * within `UPDATE_WORDS_IN_MESSAGE_AT_MOST`, and else written to a file the message names
 * (`updateFileWordsOf`). Where the changelog is longer than is read and what was read does not
 * reach the version updated from, the last line says where the rest is read.
 */
export function updateWordsOf(found: AccountNotes, update: UpdateAcross): string | undefined {
  if (found.notes.length === 0 && !found.unread) {
    return undefined;
  }
  const where = whereOf(update.path);
  if (found.notes.length === 0) {
    return `${updatedOf(update)} What an agent account set up before does itself for that may stand in the package's changelog, of which this runner read the newest part alone: ${SEARCH} under ${versionsOf(update)}, in ${where}`;
  }
  const parts: string[] = [
    `${updatedOf(update)} What an agent account set up before does itself for that, as the package's changelog says under each version, its words behind ">":`,
  ];
  let under: string | undefined;
  for (const note of found.notes) {
    parts.push(
      [
        ...(note.version === under ? [] : [note.version]),
        ...quotedLines(note.text),
        ...(note.why === undefined ? [] : quotedLines(`\n${WHY_MARK} ${note.why}`)),
      ].join("\n"),
    );
    under = note.version;
  }
  parts.push(
    [
      DO_EACH,
      ...(found.unread
        ? [
            `The changelog is longer than this runner reads of it, its first ${CHANGELOG_READ_AT_MOST.toLocaleString("en-US")} characters, and what it read does not reach ${update.from ?? "its oldest version"}: of the versions older than those above, ${SEARCH}, in ${where}`,
          ]
        : []),
    ].join("\n"),
  );
  return parts.join("\n\n");
}

/** The name of the file an update's words are written to under the runner's own folder (ADR-0221). */
export const updateFileName = (update: UpdateAcross): string =>
  `update-${update.from ?? "before"}-to-${update.to}.md`.replaceAll(/[^0-9A-Za-z._-]/g, "_");

/**
 * What the message says where the words of an update come to more than it carries (ADR-0221):
 * the update, how many items of which versions, and the file the runner wrote all of them to,
 * whole, to be read before anything else.
 */
export function updateFileWordsOf(
  found: AccountNotes,
  update: UpdateAcross & {
    /** The file, as the agent reads it from the desk. */
    readonly file: string;
  },
): string {
  const counted = new Map<string, number>();
  for (const note of found.notes) {
    counted.set(note.version, (counted.get(note.version) ?? 0) + 1);
  }
  const each = [...counted].map(([version, count]) => `${count} of ${version}`);
  const items = `${found.notes.length} ${found.notes.length === 1 ? "item" : "items"} of the package's changelog`;
  const which =
    each.length === 1
      ? `${items}, of ${[...counted.keys()][0]}`
      : `${items}, ${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
  return `${updatedOf(update)} What that asks of an agent account set up before comes to more than a message carries: ${which}, which the runner wrote whole to ${whereOf(update.file)}. Read that file whole before anything else; then ${DO_EACH.charAt(0).toLowerCase()}${DO_EACH.slice(1)}`;
}

/**
 * What a runner tells its agent after an update where it could not read the package's changelog
 * (ADR-0221): that the command was updated, and where what that asks of an agent account is
 * read, on the machine and in the package's repository.
 */
export function updateUnreadWordsOf(update: UpdateAcross): string {
  return `${updatedOf(update)} This runner could not read the package's changelog, at ${whereOf(update.path)}, to say what that asks of an agent account set up before: ${SEARCH} under ${versionsOf(update)}, there or at ${CHANGELOG_URL}. ${DO_EACH}`;
}
