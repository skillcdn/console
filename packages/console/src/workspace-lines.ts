import { hasForbiddenCodePoint, hasUnseenCharacter, hasVisibleCharacter } from "./text.js";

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
 * The address as a link's, where it is one the console takes and its pages show; nothing for
 * anything else. One over `https` that a browser reads as it is written: `https://` and a host,
 * no space and no character a reader does not see, no backslash, which a browser reads as a
 * slash and other readers as part of a name, and no user or password before the host, which
 * would be shown to anyone and makes an address read as another host's.
 */
export function outsideHref(address: string | null | undefined): string | undefined {
  if (
    typeof address !== "string" ||
    !/^https:\/\/[^\s\\]+$/i.test(address) ||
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

/** What is wrong with a line: an address the pages would not show, or words with nothing in them a reader sees. */
export type WorkspaceLineProblem = "address" | "unseen";

/**
 * What is wrong with a line as someone wrote it, before it is sent: nothing for one the console
 * takes, and nothing for an empty one, which takes the line away. Read trimmed, as it is kept.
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
  return hasVisibleCharacter(written) ? undefined : "unseen";
}
