// What a form holds once the console answered what was sent from it. A form empties what the
// console took, and nothing before: a refusal, or a request that failed, leaves what was typed
// and chosen in its fields, to be sent again, with what went wrong said by the page.

/**
 * Whether what was sent was taken, by what whoever sends answered: `false`, or a request that
 * failed, says it was not, and the form keeps what was written; anything else, nothing among it,
 * says it was, so that a handler that answers nothing is taken at its word.
 */
export async function takenBy(answer: unknown): Promise<boolean> {
  try {
    return (await answer) !== false;
  } catch {
    return false;
  }
}

/**
 * What stands in the box once what was sent from it was taken: nothing, or what was written
 * after it while the console was asked; words changed meanwhile are another message, and stay.
 */
export function afterTold(current: string, sent: string): string {
  return current.startsWith(sent) ? current.slice(sent.length).trimStart() : current;
}

/**
 * What a field of a form holds once the console answered what was sent from it: nothing where
 * the console took it and the field still holds it; what it holds where the console refused, to
 * be sent again, and where something else was typed meanwhile.
 */
export function afterRecorded(current: string, sent: string, taken: boolean): string {
  return taken && current.trim() === sent ? "" : current;
}

/**
 * What a form still holds of what was chosen once the console answered: all of it where the
 * console refused, and where it took what was sent, only what was chosen while it was asked.
 */
export function afterSent<T>(
  current: readonly T[],
  sent: readonly T[],
  taken: boolean,
): readonly T[] {
  return taken ? current.filter((one) => !sent.includes(one)) : current;
}

/**
 * What a field sent as it was typed holds once the console answered, a secret's value say, of
 * which a space at its end is a part: nothing where the console took it and the field still
 * holds that value; the value where the console refused, to be sent again, and what was typed
 * meanwhile.
 */
export function afterSet(current: string, sent: string, taken: boolean): string {
  return taken && current === sent ? "" : current;
}
