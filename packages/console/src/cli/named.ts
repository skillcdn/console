import { isHandle, type RestPerson } from "../schemas.js";
import { editsBetween } from "./help.js";

/**
 * A member as a command names one, a person or an agent account alike: by login, by `@handle`,
 * which is an agent account's, or by a handle alone. `console help everywhere` says the forms
 * once, and every place that takes a member reads the word with this.
 *
 * A bare word that could be either is read as the place always read one, and the other way only
 * where that names nobody: a login first where a member is named, a handle first in an agent
 * command. So no line that worked changes whom it names, and a word is never read as one of two
 * members by a guess: the `@` says the handle where a login is spelled the same.
 */
export interface NameGiven {
  /** The word without the `@` it may begin with. */
  readonly name: string;
  /** Written with the `@`: a handle, and never a login. */
  readonly handleOnly: boolean;
  /** Spelled as a handle is, whatever its case, so that it may be one. */
  readonly handleLike: boolean;
}

/** Reads a word that names a member. */
export function nameGiven(word: string): NameGiven {
  const handleOnly = word.startsWith("@");
  const name = handleOnly ? word.slice(1) : word;
  return { name, handleOnly, handleLike: isHandle(name.toLowerCase()) };
}

/** What a refusal needs of a member to offer their name. */
export type NamedMember = Pick<RestPerson, "login" | "handle"> & {
  /** The name people know them by, where the word may have been meant for it, as in a comment (ADR-0338). */
  readonly alsoCalled?: string | null | undefined;
};

/** What a member is offered as where a word was near their name: an agent account by `@handle`, a person by login. */
const calledBy = (member: NamedMember): string =>
  typeof member.handle === "string" ? `@${member.handle}` : member.login;

/** How many near names a refusal offers at the most. */
export const NEAR_NAMES_AT_MOST = 5;

/**
 * The members a word that names nobody may have been meant for, the nearest first, a handful at
 * the most: one whose login, the part of an address before its `@`, handle, or name where it is
 * given, begins with the word or begins it, then one a single letter away. `members` is whom the console shows the
 * asker and nobody else, so that a name offered says nothing their listing does not (ADR-0035).
 */
export function nearNames(word: string, members: readonly NamedMember[]): string[] {
  const given = nameGiven(word).name.toLowerCase();
  if (given.length < 2) {
    return [];
  }
  const farFrom = (name: string): number => {
    const other = name.toLowerCase();
    if (other.startsWith(given) || (other.length >= 2 && given.startsWith(other))) {
      return 0;
    }
    // A single letter is most of a word of two: one edit counts from three letters on.
    return given.length >= 3 ? editsBetween(given, other, 1) : 2;
  };
  return members
    .map((member) => ({
      called: calledBy(member),
      far: Math.min(
        ...[
          member.login,
          member.login.split("@")[0] ?? "",
          member.handle ?? "",
          member.alsoCalled ?? "",
        ]
          .filter((name) => name.length > 0)
          .map(farFrom),
      ),
    }))
    .filter((one) => one.far <= 1)
    .sort((one, other) => one.far - other.far || one.called.localeCompare(other.called))
    .map((one) => one.called)
    .filter((called, at, all) => all.indexOf(called) === at)
    .slice(0, NEAR_NAMES_AT_MOST);
}

/** The near names as the line under a refusal, or nothing where none is near. */
export const nearLine = (names: readonly string[]): string =>
  names.length === 0 ? "" : `\nNear it: ${names.join(", ")}`;
