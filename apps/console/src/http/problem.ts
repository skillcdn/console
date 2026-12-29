import type { TextProblem } from "@skillcdn/console/api";

// What a request is refused with where what was sent does not read, said in one way by every
// route.

/** What is wrong with what was sent: in words, and the character it is about where it is one that does not show. */
export interface Problem {
  readonly message: string;
  /** Which character of a text was not taken, and where it stands (ADR-0358). */
  readonly character?: TextProblem | undefined;
}

/** What a schema found wrong, as either flavor of zod says it: `params` is what a check of ours hands over. */
export interface Issue {
  readonly path?: readonly PropertyKey[] | undefined;
  readonly message: string;
  readonly params?: { readonly [key: string]: unknown } | undefined;
}

/**
 * The first thing wrong with what was sent, for a person: the field, and what is wrong with it.
 * `part` is what the field is of, where what was sent is a form: `file`, whose name was read.
 */
export function problemOf(issues: readonly Issue[] | undefined, part?: string): Problem {
  const issue = issues?.[0];
  if (issue === undefined) {
    return { message: "The request is not readable." };
  }
  const path = [...(part === undefined ? [] : [part]), ...(issue.path ?? [])].map(String).join(".");
  // `takenText` alone gives a check of ours this name.
  const character = issue.params?.character as TextProblem | undefined;
  return {
    message: path.length === 0 ? issue.message : `${path}: ${issue.message}`,
    character:
      character === undefined || path.length === 0 ? character : { ...character, field: path },
  };
}
