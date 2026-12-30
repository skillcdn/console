import { type NumberRange, rangesOf, rangesWithout } from "./ranges.js";

// Which of the runner's messages a turn read (ADR-0384), where the product works on a machine
// the runner cannot reach: said by the lines the runner itself wrote into each, which the
// product's own record of the turn holds. Read by one function on both sides, of the message as
// it is handed over and of the turn's record as it is reported, so that both name it alike.

/**
 * What a message of the runner's says of signals in the lines under its mark, or what a turn
 * read of such lines: those `said` under a header of their own, and those that are `named` as
 * standing above in the conversation. A signal that a header only counts, or that is left to the
 * command, is in neither.
 */
export interface TurnRead {
  readonly said: readonly NumberRange[];
  readonly named: readonly NumberRange[];
}

/** What a message that names no signal says: a word of the runner's own alone. */
export const READ_NOTHING: TurnRead = { said: [], named: [] };

/** How a message of the runner's begins: with a line under its session's mark. */
const BEGINS = /^\[console ([a-z0-9]{6})(?: #\d{1,15})? · /;
/** A line of the runner's own, past the mark: the header of a signal, with its number. */
const HEADER = /^ #(\d{1,15}) · /;
/** The line that names what stands above (`message.ts`), past the mark, and the words of a cut that do (`cut.ts`). */
const ABOVE = " · above in this conversation, handed to you before and not said again: ";
const NAMES = / not said again: ([#\d, -]+?)(?: and \d+ more)? \(console agent signals me/;
/** The section of a message in which the runner speaks for itself, past the mark. */
const RUNNER = " · runner]";

/** The ranges a line names, as `rangesNamed` writes them. */
const rangesIn = (named: string): NumberRange[] =>
  [...named.matchAll(/#(\d{1,15})(?:-#(\d{1,15}))?/g)].flatMap(([, from, to]): NumberRange[] => {
    const range = [Number(from), Number(to ?? from)] as const;
    return range[0] <= range[1] ? [range] : [];
  });

/**
 * What a text says of signals, where it is a message of the runner's: nothing for any other. Only
 * the runner's own lines count: those that carry the mark the text begins with, which nothing a
 * signal says carries (`message.ts`), and what stands under the runner's own header. A line
 * shaped as one in the words of a member, of an outsider or of the agent is words.
 */
export function turnReadIn(text: string): TurnRead | undefined {
  const mark = BEGINS.exec(text)?.[1];
  if (mark === undefined) {
    return undefined;
  }
  const said: number[] = [];
  const named: NumberRange[] = [];
  let own = false;
  for (const line of text.split("\n")) {
    const marked = line.startsWith(`[console ${mark}`) ? line.slice(9 + mark.length) : undefined;
    if (marked !== undefined) {
      own = marked === RUNNER;
      const number = HEADER.exec(marked)?.[1];
      if (number !== undefined) {
        said.push(Number(number));
      }
    }
    if (own || marked?.startsWith(ABOVE) === true) {
      named.push(...rangesIn(NAMES.exec(line)?.[1] ?? ""));
    }
  }
  return { said: rangesOf(said), named: rangesOf([], named) };
}

/** Whether a text holds what looks like a header of the runner's, wherever in it. */
export const looksHanded = (text: string): boolean => /^\[console [a-z0-9]{6} /m.test(text);

/** Whether it names a signal at all. */
export const isNumbered = ({ said, named }: TurnRead): boolean => said.length + named.length > 0;
/** Whether a turn that read these read the message whose lines say those: a message is read whole or not at all. */
const isRead = (message: TurnRead, read: TurnRead): boolean =>
  rangesWithout(message.said, read.said).length === 0 &&
  rangesWithout(message.named, read.named).length === 0;

/**
 * What a turn's end that says what the turn read comes to, for the messages whose turns are not
 * known to be over, the oldest first:
 *
 * - `ended`, those it read, and no other. Of a message that names no signal, a word of the
 *   runner's own, a later turn is told too, since the conversation holds it: it is over with the
 *   next that the turn read, or, where the turn read none that names one, the oldest is.
 * - `missed`, those before them that it did not read. A session reads what it was sent in order,
 *   so their turn was one before this one, and nobody was told how it ended.
 * - `after`, those that are to be read yet.
 */
export function endOf<T extends { readonly says: TurnRead }>(
  messages: readonly T[],
  read: TurnRead,
): { readonly ended: readonly T[]; readonly missed: readonly T[]; readonly after: readonly T[] } {
  if (!isNumbered(read)) {
    const oldest = messages.find(({ says }) => !isNumbered(says));
    return {
      ended: oldest === undefined ? [] : [oldest],
      missed: [],
      after: messages.filter((message) => message !== oldest),
    };
  }
  const isOf = ({ says }: T): boolean => isNumbered(says) && isRead(says, read);
  const last = messages.findLastIndex(isOf);
  const before = messages.slice(0, last + 1);
  const isEnded = (message: T): boolean => !isNumbered(message.says) || isOf(message);
  return {
    ended: before.filter(isEnded),
    missed: before.filter((message) => !isEnded(message)),
    after: messages.slice(last + 1),
  };
}
