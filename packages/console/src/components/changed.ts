// What a form sends of what two people may have open at once: what this person changed on it,
// laid on what stands when they save it. A form that sends all it holds takes back whatever
// somebody else saved while it was open, without a word to either of them.

/**
 * Saves what was changed on a form: what stands is read within the save, since a page hears of
 * what somebody else saved a moment later, and much later after a lost line, and `laidOn` says
 * what is to be sent on top of it. Where that read fails the save does, as it would have failed
 * itself; and where nothing is left to change, as where they made the same change, nothing is sent.
 */
export async function saveLaid<Stands, Patch extends object>(
  read: () => Promise<Stands>,
  laidOn: (stands: Stands) => Patch,
  send: (patch: Patch) => Promise<unknown>,
): Promise<void> {
  const patch = laidOn(await read());
  if (Object.keys(patch).length > 0) {
    await send(patch);
  }
}

/** Whether two values a form holds are one: a text, a number, nothing, or a list of them. */
export const sameValue = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

/**
 * The values changed on a form since it opened, and not so already: `opened` are those it opened
 * on, `here` those it holds, and `stands` those that stand at the press.
 */
export function changedOf<T extends object>(opened: T, here: T, stands: T): Partial<T> {
  const names = Object.keys(here) as (keyof T & string)[];
  return Object.fromEntries(
    names
      .filter((name) => !sameValue(here[name], opened[name]))
      .filter((name) => !sameValue(here[name], stands[name]))
      .map((name) => [name, here[name]]),
  ) as Partial<T>;
}

/** The items without those of another list, one for one: an item may stand twice. */
function without<T>(items: readonly T[], taken: readonly T[]): readonly T[] {
  const left = [...taken];
  return items.filter((item) => {
    const at = left.indexOf(item);
    if (at === -1) {
      return true;
    }
    left.splice(at, 1);
    return false;
  });
}

/**
 * A list changed on a form, laid on the one that stands: `from` is the list as it stood when it
 * was changed, `to` what it was changed to. What was taken off here is off it, what was put on
 * here comes last, and what somebody else did to it meanwhile stays done; what both put on is
 * on it once.
 */
export function listLaid<T>(
  from: readonly T[],
  to: readonly T[],
  stands: readonly T[],
): readonly T[] {
  if (sameValue(from, stands)) {
    return to;
  }
  const theirs = without(stands, from);
  return [...without(stands, without(from, to)), ...without(without(to, from), theirs)];
}
