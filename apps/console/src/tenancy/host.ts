// The host a request names, as the registry of workspaces keeps one (ADR-0363). A request is
// routed by it, so it is read strictly: what is not plainly one name is no workspace's.

/** The longest a name may be, and a label of it (RFC 1035). */
const MAX_HOST_LENGTH = 253;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A last label a URL reads as part of an address in numbers: decimal, or hexadecimal. */
const NUMERIC_LABEL = /^(?:[0-9]+|0x[0-9a-f]*)$/;
const PORT = /^[0-9]{1,5}$/;

/**
 * A `Host` header as the key a workspace is found by: the name in lowercase, without its port
 * and without the dot a name may end with. Nothing for what is not one name: no header, several
 * values, an address in numbers or in brackets, a name or a label too long, an empty label, a
 * character no name has. An international name is kept as a header carries it, in its ASCII form
 * (`xn--`), and is never decoded, so that two spellings are never one key.
 */
export function normalizeHost(header: string | undefined): string | undefined {
  if (header === undefined || header.length === 0 || header.length > MAX_HOST_LENGTH + 7) {
    return undefined;
  }
  let name = header.toLowerCase();
  const colon = name.indexOf(":");
  if (colon !== -1) {
    // One colon, and a port after it: an address in brackets has several, and is none.
    if (!PORT.test(name.slice(colon + 1)) || Number(name.slice(colon + 1)) > 65_535) {
      return undefined;
    }
    name = name.slice(0, colon);
  }
  if (name.endsWith(".")) {
    name = name.slice(0, -1);
  }
  if (name.length === 0 || name.length > MAX_HOST_LENGTH) {
    return undefined;
  }
  const labels = name.split(".");
  if (!labels.every((label) => LABEL.test(label))) {
    return undefined;
  }
  return NUMERIC_LABEL.test(labels.at(-1) ?? "") ? undefined : name;
}

/**
 * The host of the deployment's own address (`PUBLIC_URL`), as a workspace's is kept: the one its
 * front door answers at, where people sign in and are sent on to their workspace, and so no
 * workspace's. Nothing where the address has no name: an address in numbers is no workspace's
 * either.
 */
export function frontDoorHostOf(publicUrl: string): string | undefined {
  try {
    return normalizeHost(new URL(publicUrl).host);
  } catch {
    return undefined;
  }
}

/**
 * A host as an operator names one for a workspace: a name as `normalizeHost` keeps it, written
 * as it is kept, and so without a port. Nothing for anything else.
 */
export function workspaceHostOf(typed: string): string | undefined {
  const host = normalizeHost(typed);
  return host !== undefined && host === typed.toLowerCase() ? host : undefined;
}

/**
 * The origin a workspace is served at: the deployment's own (`PUBLIC_URL`), at the host the
 * workspace answers at. One reading for the workspace itself, which takes what changes
 * something only from that origin, and for the front door, which sends a browser there with the
 * proof of a sign-in (ADR-0362): were the two ever to differ, nobody would sign in.
 */
export function workspaceOriginOf(publicUrl: string, host: string): string {
  const origin = new URL(publicUrl);
  origin.hostname = host;
  return origin.origin;
}
