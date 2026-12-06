import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

// What a form holds once the console answered what was sent from it. A form empties what the
// console took, and nothing before: a refusal, or a request that failed, leaves what was typed
// and chosen in its fields, to be sent again, with what went wrong said by the page or by the
// form in its own place, and the focus back on what is to be put right.

/**
 * The field to put right once the console refused what was sent: `focus` asks for it to take
 * the focus, which it does as soon as it can. A field disabled while the request was under way
 * lost the focus to the page, and a refusal that leaves it there is a press that seems to have
 * done nothing, out of sight on a phone. Where `ref` is on a block, the first field in it does.
 */
export function useRefocus<T extends HTMLElement>(): {
  readonly ref: RefObject<T | null>;
  readonly focus: () => void;
} {
  const ref = useRef<T>(null);
  const wanted = useRef(false);
  // Asking renders again, so that the field takes the focus even where nothing else changed.
  const [, setAsked] = useState(0);
  // After every render: any of them may be the one the field is free again in.
  useEffect(() => {
    const at = ref.current;
    const field = at?.matches("input, textarea, select, button")
      ? at
      : at?.querySelector<HTMLElement>("input, textarea, select, button");
    if (!wanted.current || field === null || field === undefined || field.matches(":disabled")) {
      return;
    }
    wanted.current = false;
    field.focus();
  });
  const focus = useCallback(() => {
    wanted.current = true;
    setAsked((count) => count + 1);
  }, []);
  return { ref, focus };
}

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
 * What became of what was sent, by what whoever sends answered, for a form that says a refusal
 * in its own place: taken, as `takenBy` reads it; kept by their word (`false`), whoever sends
 * having said why; or refused, a request that failed, with the failure for the form to say.
 */
export type Outcome =
  | { readonly kind: "taken" }
  | { readonly kind: "kept" }
  | { readonly kind: "refused"; readonly failure: unknown };

export async function outcomeOf(answer: unknown): Promise<Outcome> {
  try {
    return (await answer) === false ? { kind: "kept" } : { kind: "taken" };
  } catch (failure) {
    return { kind: "refused", failure };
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
