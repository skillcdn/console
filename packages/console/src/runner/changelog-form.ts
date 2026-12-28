// The form of a changelog's lines, which two readers share: the runner, which hands an agent
// account what a release asks of it (changelog.ts), and the repository's own check of the
// marks a changeset carries (scripts/check-version-line.mjs, which reads this file as it is
// written). It imports nothing, and holds no syntax a runtime cannot erase.

/**
 * The line an entry begins with, without what the release writes ahead of a changeset's own
 * words: the pull request, the commit and whom it thanks, or the commit alone. No part of it
 * can be read two ways, so that a line made to look like one costs no more than its length.
 */
const WRITTEN_AHEAD =
  /^- ((?:\[#\d{1,12}\]\([^)\s]*\) )?(?:\[`[0-9a-f]{4,64}`\]\([^)\s]*\) )?(?:Thanks (?:\[@[^\]\s]*\]\([^)\s]*\)(?:, )?)+! )?)- /;
const COMMIT_AHEAD = /^- [0-9a-f]{7,64}: /;

export function firstLineOf(line: string): string {
  const ahead = WRITTEN_AHEAD.exec(line);
  if (ahead !== null && ahead[1] !== "") {
    return line.slice(ahead[0].length);
  }
  const commit = COMMIT_AHEAD.exec(line);
  return line.slice(commit === null ? 2 : commit[0].length);
}

/**
 * What opens a fenced block of code: three backticks or three tildes, or more, and after
 * backticks no backtick, which makes the line a span of code instead.
 */
export const FENCE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

/**
 * Where a fenced block of code that opens at a line ends: the line after the fence that closes
 * it, or the end of the lines where none does; nothing where no block opens there. What it holds
 * is code, whatever it looks like: a blank line, a list, a mark.
 */
export function fenceEnd(lines: readonly string[], at: number): number | undefined {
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
