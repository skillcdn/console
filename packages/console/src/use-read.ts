import { useCallback, useEffect, useRef, useState } from "react";
import { type Keeper, type Kept, type KeptOptions, refusedForGood, signedOut } from "./kept.js";

/** Something a page reads itself: what the console answered last, what the last read failed with, and the way to read it now. */
export interface Read<T> {
  /** None before the first answer, and none where the console refused it since: what is no more the reader's to see goes from the page. */
  readonly value: T | undefined;
  readonly failed: unknown;
  readonly again: () => void;
  /** Reads it now as `again` does, answers once it was, and is refused where that read failed: for what waits for a change of the page's own to show. */
  readonly now: () => Promise<void>;
}

/**
 * Something a page reads itself, kept while the page shows it as everything on it is
 * (`kept.ts`, ADR-0304): `read`, stable across renders, is another piece where it changes.
 * `on` are the names that say it changed; where there are none it is read again now and then,
 * and after every write of the window.
 */
export function useRead<T>(
  keeper: Pick<Keeper, "keep">,
  read: (signal: AbortSignal) => Promise<T>,
  options: { readonly on?: string; readonly again?: KeptOptions<T>["again"] } = {},
): Read<T> {
  const { on, again = on === undefined ? "seldom" : "told" } = options;
  const [value, setValue] = useState<T | undefined>(undefined);
  const [failed, setFailed] = useState<unknown>(undefined);
  const kept = useRef<Kept | undefined>(undefined);
  useEffect(() => {
    const one = keeper.keep<T>({
      read,
      take: (answer) => {
        setValue(() => answer);
        setFailed(undefined);
      },
      failed: (failure) => {
        setFailed(failure);
        if (goneFor(failure)) {
          setValue(undefined);
        }
      },
      again,
      on: on === undefined ? undefined : [on],
    });
    kept.current = one;
    one.again().catch(() => undefined);
    return () => {
      kept.current = undefined;
      one.stop();
    };
  }, [keeper, read, on, again]);
  return {
    value,
    failed,
    again: useCallback(() => {
      kept.current?.again().catch(() => undefined);
    }, []),
    now: useCallback(async () => kept.current?.again(), []),
  };
}

/**
 * Whether the console said of something shown that it is not there, or no more the reader's to
 * see, so that it goes from the page. Not that nobody is signed in: the pages of a session that
 * ended stay as they are (`sessionEnded`), and say so in one place.
 */
export const goneFor = (failure: unknown): boolean =>
  refusedForGood(failure) && !signedOut(failure);
