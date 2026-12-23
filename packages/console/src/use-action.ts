import { useState } from "react";
import { ApiError } from "./api.js";
import { en, type Messages } from "./i18n/en.js";
import { useWords } from "./i18n/index.js";

// A change a page makes: run it, keep what went wrong for the page, and say while it is busy.
// Shared by the compositions, so that every page says the same thing the same way.

/** The pack's words for what the server answered, or nothing for a failure it has none for. */
export function wordsForFailure(error: unknown, pack: Messages): string | undefined {
  if (!(error instanceof ApiError) || !Object.hasOwn(pack.errors, error.code)) {
    return undefined;
  }
  return (pack.errors as Readonly<Record<string, string>>)[error.code];
}

/**
 * What a failure says to a person: the code the server answered read in their language, the
 * server's own message being English and for programs; `fallback` for the rest.
 */
export function errorWords(
  error: unknown,
  fallback: string = en.common.somethingWentWrong,
  pack: Messages = en,
): string {
  return wordsForFailure(error, pack) ?? fallback;
}

/**
 * Whether a read that failed says that what was asked for is not there: the console answered
 * so. Anything else, a lost connection or a console that could not answer among it, says
 * nothing of whether it is there, and a page says of it that the read failed.
 */
export function saysGone(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 404;
}

/**
 * Runs a change, keeps what went wrong for the page, and says when it is busy. `act` answers
 * whether the change went through, for a form that keeps what was written in it where it did not;
 * `code` is what the console refused the last one with, for a page that offers a way on from it.
 */
export function useAction() {
  const words = useWords();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [code, setCode] = useState<string | undefined>(undefined);
  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    setCode(undefined);
    try {
      await work();
      return true;
    } catch (failure) {
      setError(errorWords(failure, words.common.somethingWentWrong, words));
      setCode(failure instanceof ApiError ? failure.code : undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /**
   * Runs a change whose failure the form it came from says in its place, by the words typed
   * there: busy as `act` is, and the failure handed back to the form, never kept for the page.
   */
  const send = async <T>(work: () => Promise<T>): Promise<T> => {
    setBusy(true);
    setError(undefined);
    setCode(undefined);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, code, act, send };
}
