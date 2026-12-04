import { lineWithout, readOnWithoutLine, shellLine } from "@skillcdn/cli/line";

// The line a command prints for a person or an agent to run, and what stands in its place where
// a word of it has no spelling every shell takes: the skillcdn command's own rule and its own
// sentences (ADR-0186), so that a reader meets the same words under either command. They come
// from that command's entry point for the line alone, which loads the address scheme and nothing
// else of the main repository's library, so every command loads this module where it begins: a
// take, an invitation and `console-plugin init` spell a word without the quarter of a second the
// whole library costs, which only the reads of a pack load (cli/pack.ts, ADR-0179).

export { lineWithout, readOnWithoutLine };

/**
 * Words as one line printed for a person or an agent to run, after `command`, the command's own
 * words: each spelled by the skillcdn command's own rule (`shellLine`), so that bash, zsh and
 * PowerShell all take it whole as it is. Nothing where one of them has no such spelling: what to
 * run is then said in a sentence, and no line is printed.
 */
export function commandLine(command: string, words: readonly string[]): string | undefined {
  const spelled = shellLine(words);
  if (spelled === undefined) {
    return undefined;
  }
  return spelled.length === 0 ? command : `${command} ${spelled}`;
}

/** Why a line is not printed for a person or an agent to run, where a sentence of the console's own stands in its place. */
export const NO_LINE_TO_RUN =
  "No line is printed to run: a word of it has no one spelling that bash, zsh and PowerShell all take whole.";
