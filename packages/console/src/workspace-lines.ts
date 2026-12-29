import {
  hasForbiddenCodePoint,
  hasHiddenCharacter,
  hasUnseenCharacter,
  hasVisibleCharacter,
} from "./text.js";

// What a workspace says to whoever is not in (ADR-0346, ADR-0347): the line of the sign-in page
// and the address it leads to, whom to ask about what the console keeps, and the address of a
// policy of its own. Anyone reads them, nobody signed in among them, so one rule says what the
// console takes of each and what its pages show: the schema of the API, the settings' form, the
// command and the pages ask the functions here, and what is kept is what is shown.

/** The four lines, by the fields of the workspace that hold them. */
export const WORKSPACE_LINES = ["signInNote", "signInLink", "contact", "policyLink"] as const;
export type WorkspaceLine = (typeof WORKSPACE_LINES)[number];

/** Those of them that are an address, and not words. */
export const WORKSPACE_ADDRESSES: readonly WorkspaceLine[] = ["signInLink", "policyLink"];

/**
 * An address as it is written: `https:`, two slashes and no third, what stands where the host
 * does, and the rest. No space and no backslash anywhere, which a browser reads as a slash and
 * other readers as part of a name.
 */
const WRITTEN = /^https:\/\/([^/?#\s\\]+)(?:[/?#][^\s\\]*)?$/i;
/**
 * A host written plainly, with a port or none: letters, digits and the marks that join them,
 * hyphens and dots. So no `%`, which a browser reads as another character; no `@`, which makes
 * what stands before it a user; and no other sign or punctuation. A letter is one of any script,
 * whatever it looks like: one that looks like a slash, as some do, is a letter and is taken.
 */
const HOST = /^[\p{L}\p{N}\p{M}.-]+(?::\d{1,5})?$/u;

/**
 * The address as a link's, where it is one the console takes and its pages show; nothing for
 * anything else. What is refused: any scheme but `https`; more or fewer than two slashes after
 * it; a host with a character that is no letter, digit, joining mark, hyphen or dot, a `%` and
 * the signs drawn like a slash or a dot among them; a user or a password before the host, which
 * would be shown to anyone; a space, a backslash, and a character a reader does not see. It
 * tells no look-alike: a letter of any script is taken, one that looks like a slash or like
 * another letter too, so a host may read as a name it is not.
 */
export function outsideHref(address: string | null | undefined): string | undefined {
  if (
    typeof address !== "string" ||
    !HOST.test(WRITTEN.exec(address)?.[1] ?? "") ||
    hasForbiddenCodePoint(address) ||
    hasUnseenCharacter(address)
  ) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  return url.protocol === "https:" &&
    url.hostname !== "" &&
    url.username === "" &&
    url.password === ""
    ? address
    : undefined;
}

/**
 * What is wrong with a line: an address the pages would not show; words with nothing in them a
 * reader sees; or words with a character in them that hides.
 */
export type WorkspaceLineProblem = "address" | "unseen" | "hidden";

/**
 * What is wrong with words anyone is shown, as they are kept: nothing where they hold something
 * a reader sees and no character that hides (`hasHiddenCharacter`), nor one the console takes
 * nowhere. The schema of the API asks this, and so do the form and the command through
 * `workspaceLineProblem`: what one takes the others take.
 */
export function publicWordsProblem(words: string): "unseen" | "hidden" | undefined {
  if (!hasVisibleCharacter(words)) {
    return "unseen";
  }
  return hasForbiddenCodePoint(words, "line") || hasHiddenCharacter(words) ? "hidden" : undefined;
}

/**
 * What is wrong with a line as someone wrote it, before it is sent: nothing for one the console
 * takes, and nothing for an empty one, which takes the line away. Read trimmed, as it is kept.
 * How long a line may be is the schema's to say.
 */
export function workspaceLineProblem(
  line: WorkspaceLine,
  value: string,
): WorkspaceLineProblem | undefined {
  const written = value.trim();
  if (written === "") {
    return undefined;
  }
  if (WORKSPACE_ADDRESSES.includes(line)) {
    return outsideHref(written) === undefined ? "address" : undefined;
  }
  return publicWordsProblem(written);
}
