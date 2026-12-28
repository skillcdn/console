// Signals by their numbers, as ranges (ADR-0384): what a runner keeps of signals it names to
// its agent stays small however many they are, since those that come together are numbered
// one after another.

/** A range of numbers: from one up to another, both among them. */
export type NumberRange = readonly [from: number, to: number];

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
