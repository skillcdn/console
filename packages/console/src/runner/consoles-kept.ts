import { isSecretName } from "../secret-name.js";
import { consolePlace } from "./consoles.js";

// An account's sign-in at another console, kept in its own secret store (ADR-0394,
// docs/specs/runner/other-consoles.md): a secret like any other of its own, the token alone, so
// that it is taken out of whatever a session sends the console as every value there is. Its name
// and the host it belongs to say which console it is of. Where the account works, at its
// product's cloud or on another machine, its command and its runner find it there.

/** What the name of such a secret begins with; the console's host follows, as a source's word names it. */
const KEPT = "console.";

/**
 * The name an account's sign-in at that console is kept under. Nothing for one it is of no use
 * to keep: an address in the clear is good on the machine alone, and one that spells no name
 * cannot be told by it.
 */
export function keptConsoleName(url: string): string | undefined {
  const name = `${KEPT}${consolePlace(url)}`;
  return new URL(url).protocol === "https:" && isSecretName(name) ? name : undefined;
}

/** A console an account keeps its sign-in at in its store: which secret it is, and since when. */
export interface KeptConsole {
  readonly name: string;
  readonly url: string;
  readonly since: string;
}

/**
 * The consoles an account keeps its sign-ins at, of the secrets its store lists. One a supervisor
 * put there is none: where its runner goes with a sign-in is the account's own word.
 */
export const keptConsoles = (
  secrets: readonly {
    readonly name: string;
    readonly host: string | null | undefined;
    readonly seeded: boolean;
    readonly setAt: string;
  }[],
): readonly KeptConsole[] =>
  secrets.flatMap(({ name, host, seeded, setAt }) => {
    const url = `https://${host ?? ""}`;
    return !seeded &&
      URL.canParse(url) &&
      new URL(url).host === host &&
      keptConsoleName(url) === name
      ? [{ name, url, since: setAt }]
      : [];
  });
