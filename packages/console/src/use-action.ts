import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ApiError } from "./api.js";
import { en, type Messages } from "./i18n/en.js";
import { useWords } from "./i18n/index.js";
import { wordsForPluginEnd } from "./plugin-end.js";

// A change a page makes: run it, keep what went wrong for the page, and say while it is busy.
// Shared by the compositions, so that every page says the same thing the same way.

/** What the pages call the field a text was refused in, or nothing where they have no word for it: never its path. */
function wordsForField(field: string | undefined, { fields }: Messages["common"]) {
  const option = /^options\.(\d+)\.label$/.exec(field ?? "");
  if (option !== null) {
    return fields.option(Number(option[1]) + 1);
  }
  const name = (field ?? "").replace(/^links\.\d+\./, "link.");
  const word = Object.hasOwn(fields, name) ? fields[name as keyof typeof fields] : undefined;
  return typeof word === "string" ? word : undefined;
}

/** The pack's words for what the server answered, or nothing for a failure it has none for. */
export function wordsForFailure(error: unknown, pack: Messages): string | undefined {
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  if (error.character !== undefined) {
    const { codePoint, line, at, field } = error.character;
    return pack.common.unseenCharacter(codePoint, line, at, wordsForField(field, pack.common));
  }
  const why = error.ended === undefined ? undefined : wordsForPluginEnd(error.ended, pack);
  if (why !== undefined) {
    return pack.common.pluginEnded(why);
  }
  if (error.waiting.length > 0) {
    return pack.common.administratorsWaiting(error.waiting);
  }
  if (!Object.hasOwn(pack.errors, error.code)) {
    return undefined;
  }
  return (pack.errors as Readonly<Record<string, string>>)[error.code];
}

/** For a change of a member's title, the one of their job, which the pages call by another word than a page's. */
export function ofJobTitle(failure: unknown): never {
  if (failure instanceof ApiError && failure.character?.field === "title") {
    const { status, code, message, character } = failure;
    throw new ApiError(status, code, message, { ...character, field: "jobTitle" });
  }
  throw failure;
}

/** A change a page finds it cannot send, as it is about to: its message is for the person, in the words of the page's own pack. */
export class NotSent extends Error {}

/**
 * What a failure says to a person: the code the server answered read in their language, the
 * server's own message being English and for programs, or what the page itself held the change
 * back for; `fallback` for the rest.
 */
export function errorWords(
  error: unknown,
  fallback: string = en.common.somethingWentWrong,
  pack: Messages = en,
): string {
  return error instanceof NotSent ? error.message : (wordsForFailure(error, pack) ?? fallback);
}

/**
 * Whether a read that failed says that what was asked for is not there: the console answered
 * so. Anything else, a lost connection or a console that could not answer among it, says
 * nothing of whether it is there, and a page says of it that the read failed.
 */
export function saysGone(failure: unknown): boolean {
  return failure instanceof ApiError && failure.status === 404;
}

/** The address the pages are at, the path with its query: what a page says of a change belongs to it. */
export const AddressContext = createContext("");
/**
 * Which visit the pages are on: another number each time the person goes to another address, so
 * that a page gone back to is told from the same page never left. Left out by a composition of
 * its own, a page is known by its address alone.
 */
export const VisitContext = createContext(0);

/** What a change was refused with, or failed with: the words for the page, the console's code, and the address it was done at. */
interface Failed {
  readonly at: string;
  readonly words: string;
  readonly code: string | undefined;
}

/**
 * Runs a change, and answers whether it went through. `then` is what the page does with the
 * answer, going on to what was made among it: left out where the person went on by themselves
 * before the answer came, whom it would take back to a page they left, or whose form, opened
 * again since, it would close over what they typed.
 */
export type Act = <T>(work: () => Promise<T>, then?: (answer: T) => void) => Promise<boolean>;

/**
 * Runs a change, keeps what went wrong for the page, and says when it is busy. `act` answers
 * whether the change went through, for a form that keeps what was written in it where it did not;
 * `code` is what the console refused the last one with, for a page that offers a way on from it.
 * What went wrong is said at the address it was done at and gone once the person leaves it: under
 * another page it would say something of what it is not about, and a form opened again would say
 * what was refused in it before. Where the person had left before the answer came, it waits for
 * them to come back.
 */
export function useAction() {
  const words = useWords();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Failed | undefined>(undefined);
  const address = useContext(AddressContext);
  const [shownAt, setShownAt] = useState(address);
  if (shownAt !== address) {
    setShownAt(address);
    setFailed((last) => (last?.at === address ? last : undefined));
  }
  const said = failed?.at === address ? failed : undefined;
  const visit = useContext(VisitContext);
  /** The page as it is visited now: its address, and which visit; nothing once it is gone. */
  const now = `${visit} ${address}`;
  const here = useRef<string | undefined>(now);
  useEffect(() => {
    here.current = now;
    return () => {
      here.current = undefined;
    };
  }, [now]);
  const act: Act = async (work, then) => {
    setBusy(true);
    setFailed(undefined);
    try {
      const answer = await work();
      if (here.current === now) {
        then?.(answer);
      }
      return true;
    } catch (failure) {
      setFailed({
        at: address,
        words: errorWords(failure, words.common.somethingWentWrong, words),
        code: failure instanceof ApiError ? failure.code : undefined,
      });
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
    setFailed(undefined);
    try {
      return await work();
    } finally {
      setBusy(false);
    }
  };
  return { busy, error: said?.words, code: said?.code, act, send };
}
