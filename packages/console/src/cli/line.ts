import { lineWithout, readOnWithoutLine, shellLine, shownAtTerminal } from "@skillcdn/cli/line";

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

/** A stream of the process as the command writes to it: whether a terminal shows it, and its write. */
export interface PrintedTo {
  readonly isTTY?: boolean | undefined;
  write(text: string): unknown;
}

/**
 * What writes the command's words to a stream of the process. Much of what the command prints is
 * not its own: the text of a pack, a task, a comment, a message of a console, written by whoever
 * may write there. A terminal takes a control character in it as a command of its own: it can set
 * the window's title, erase a line, or move back over what was printed, a line to run among it.
 * So at a terminal such a character is shown as U+FFFD, by the skillcdn command's own rule
 * (`shownAtTerminal`, the main repository's ADR-0150 and ADR-0184), the two commands showing a
 * pack's text alike; through a pipe or into a file the text goes on byte for byte, since an agent
 * or a script reads it as data. Each stream is judged alone: standard output piped leaves
 * standard error at the terminal.
 */
export function printerTo(stream: PrintedTo): (text: string) => void {
  return stream.isTTY === true
    ? (text) => {
        stream.write(shownAtTerminal(text));
      }
    : (text) => {
        stream.write(text);
      };
}

/** Why a line is not printed for a person or an agent to run, where a sentence of the console's own stands in its place. */
export const NO_LINE_TO_RUN =
  "No line is printed to run: a word of it has no one spelling that bash, zsh and PowerShell all take whole.";
