import { useState } from "react";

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
    const at = left.findIndex((one) => sameValue(one, item));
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

/** What was changed on a form, by its field: what stood when it was first changed, and what it was changed to. */
type Changes<T> = { readonly [K in keyof T]?: { readonly from: T[K]; readonly to: T[K] } };

/** The changes laid on what stands, those of them alone that do not stand already; of a list what was put on it and taken off it. */
function laidOf<T extends object>(changes: Changes<T>, stands: T): Partial<T> {
  const laid: Partial<T> = {};
  for (const name of Object.keys(changes) as (keyof T)[]) {
    const change = changes[name];
    if (change !== undefined) {
      const { from, to } = change;
      const value =
        Array.isArray(from) && Array.isArray(to)
          ? (listLaid(from, to, stands[name] as readonly unknown[]) as T[keyof T])
          : to;
      if (!sameValue(value, stands[name])) {
        laid[name] = value;
      }
    }
  }
  return laid;
}

/** A form over what stands: what it shows, and what was changed on it. */
export interface Changing<T extends object> {
  /** Its fields: one changed here as it was changed, and every other as it stands now, whoever changed it. */
  readonly here: T;
  /** Gives some of the fields a value. */
  readonly change: (values: Partial<T>) => void;
  /** What was changed here laid on what stands, and nothing else: what is to be sent. */
  readonly laidOn: (stands: T) => Partial<T>;
}

/**
 * The fields of a form over `stands`, which the page reads again while the form is open. A change
 * made here ends once it stands, saved here or by somebody else: what is made of the field after
 * that is shown, and nothing is left to send. One taken back by hand ends too: what somebody else
 * made of the field meanwhile is shown then, and is not undone.
 */
export function useChanging<T extends object>(stands: T): Changing<T> {
  const [changes, setChanges] = useState<Changes<T>>({});
  const laid = laidOf(changes, stands);
  const names = Object.keys(changes) as (keyof T)[];
  const left = names.filter((name) => name in laid);
  if (left.length < names.length) {
    setChanges(Object.fromEntries(left.map((name) => [name, changes[name]])) as Changes<T>);
  }
  const here = { ...stands };
  for (const name of left) {
    here[name] = changes[name]?.to as T[keyof T];
  }
  return {
    here,
    change: (values) =>
      setChanges((current) => {
        const next: { -readonly [K in keyof T]?: Changes<T>[K] } = { ...current };
        for (const name of Object.keys(values) as (keyof T)[]) {
          const to = values[name] as T[keyof T];
          const { from } = current[name] ?? { from: stands[name] };
          if (sameValue(to, stands[name]) || sameValue(to, from)) {
            delete next[name];
          } else {
            next[name] = { from, to };
          }
        }
        return next;
      }),
    laidOn: (now) => laidOf(changes, now),
  };
}
