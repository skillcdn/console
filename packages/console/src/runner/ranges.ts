// Signals by their numbers, as ranges (ADR-0384): what a runner keeps of signals it names to
// its agent stays small however many they are, since those that come together are numbered
// one after another.

/**
 * How a signal stands once a turn began with it (ADR-0384), one that was not said yet having
 * none: `unanswered`, said in the conversation the agent goes on in, and no turn that held it
 * ended well; `before`, so in a conversation let go since, or put in fewer words; `done`,
 * nothing more of it is the agent's to hear from the runner.
 */
export const STANDINGS = ["unanswered", "before", "done"] as const;
export type Standing = (typeof STANDINGS)[number];

/** A range of numbers: from one up to another, both among them. */
export type NumberRange = readonly [from: number, to: number];

/** Signals as a state file lists them: as ranges, or one by one, as a runner before 0.9 wrote them. */
export type Listed = readonly (number | NumberRange)[];

/**
 * How many ranges of signals one list of a state file is read to hold: signals that come
 * together are one range, however many. And how many turns that are not known to be over a state
 * file holds (`told.ts`): past it the oldest is said to have ended.
 */
export const MAX_RANGES = 500;
export const MAX_OPEN_TURNS = 50;

/** The fewest ranges that hold exactly these numbers and those of the ranges beside them, the lowest first. */
export function rangesOf(
  numbers: readonly number[],
  beside: readonly NumberRange[] = [],
): NumberRange[] {
  const all = [...beside, ...numbers.map((number): NumberRange => [number, number])].sort(
    (one, other) => one[0] - other[0],
  );
  const ranges: [number, number][] = [];
  for (const [from, to] of all) {
    const last = ranges.at(-1);
    if (last !== undefined && from <= last[1] + 1) {
      last[1] = Math.max(last[1], to);
    } else {
      ranges.push([from, to]);
    }
  }
  return ranges;
}

/** What a state file lists, as ranges, whichever way it lists them. */
export const rangesListed = (listed: Listed | undefined): NumberRange[] =>
  rangesOf(
    [],
    (listed ?? []).map((one): NumberRange => (typeof one === "number" ? [one, one] : one)),
  );

/** The ranges without the numbers of others. */
export function rangesWithout(
  ranges: readonly NumberRange[],
  gone: readonly NumberRange[],
): NumberRange[] {
  let left: NumberRange[] = [...ranges];
  for (const [from, to] of gone) {
    left = left.flatMap(([low, high]): NumberRange[] =>
      high < from || low > to
        ? [[low, high]]
        : [
            ...(low < from ? [[low, from - 1] as const] : []),
            ...(high > to ? [[to + 1, high] as const] : []),
          ],
    );
  }
  return left;
}

/** The numbers the ranges hold, one by one, no more of them than `most`: a file may say any range. */
export function numbersIn(ranges: readonly NumberRange[], most: number): number[] {
  const numbers: number[] = [];
  for (const [from, to] of ranges) {
    for (let number = from; number <= to && numbers.length < most; number += 1) {
      numbers.push(number);
    }
  }
  return numbers;
}

/** Whether one of the ranges holds the number. */
export const isIn = (ranges: readonly NumberRange[], number: number): boolean =>
  ranges.some(([from, to]) => from <= number && number <= to);

/** Whether one number at least is in a range of both. */
export const isShared = (one: readonly NumberRange[], other: readonly NumberRange[]): boolean =>
  one.some(([from, to]) => other.some(([low, high]) => from <= high && low <= to));

/** How many numbers the ranges hold. */
export const countIn = (ranges: readonly NumberRange[]): number =>
  ranges.reduce((sum, [from, to]) => sum + (to - from + 1), 0);

/**
 * The ranges as they are named to an agent and on a record, in no language's words: `#4` for
 * one number, `#4, #5` for two, `#4-#9` for more.
 */
export const rangesNamed = (ranges: readonly NumberRange[]): string =>
  ranges
    .map(([from, to]) =>
      from === to ? `#${from}` : to === from + 1 ? `#${from}, #${to}` : `#${from}-#${to}`,
    )
    .join(", ");

/** How many ranges of signals a line names before it counts the rest. */
const MAX_NAMED = 40;

/** Signals as a line names them to an agent, whatever their number: the first of their ranges, and how many more there are. */
export function signalsNamed(numbers: readonly number[]): string {
  const ranges = rangesOf(numbers);
  const rest = countIn(ranges.slice(MAX_NAMED));
  return `${rangesNamed(ranges.slice(0, MAX_NAMED))}${rest > 0 ? ` and ${rest} more` : ""}`;
}
