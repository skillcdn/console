import { MAX_SECRET_HOST_LENGTH } from "./limits.js";

// The host a secret of an agent account's store belongs to (ADR-0208): the host of the page it
// was first typed into or kept from, as a browser says a page's host, its name in lowercase
// with the port where the address names one (`github.com`, `localhost:8080`). Said once here,
// for the console that keeps it, the command that names it and the relay that asks a page for it.

/** A name, or an address of the fourth version, with the port an address may name. */
const NAMED =
  /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?)*\.?(?::\d{1,5})?$/;
/** An address of the sixth version, in its brackets, with the port an address may name. */
const NUMBERED = /^\[[0-9a-f:.]{2,45}\](?::\d{1,5})?$/;

/**
 * The host `text` names, as a secret is held to one: `text` itself where it is a host as a
 * browser says one, in whatever case; the host of an address where `text` is one
 * (`https://github.com/login`); `undefined` for anything else.
 */
export function secretHostOf(text: string): string | undefined {
  const given = text.trim().toLowerCase();
  if (given.length === 0 || given.length > 2048) {
    return undefined;
  }
  let host = given;
  if (given.includes("://")) {
    try {
      host = new URL(given).host;
    } catch {
      return undefined;
    }
  }
  return host.length > 0 &&
    host.length <= MAX_SECRET_HOST_LENGTH &&
    (NAMED.test(host) || NUMBERED.test(host))
    ? host
    : undefined;
}

/** Whether `value` is a host as the console keeps one: spelled as `secretHostOf` answers it. */
export function isSecretHost(value: string): boolean {
  return secretHostOf(value) === value && !value.includes("://");
}
