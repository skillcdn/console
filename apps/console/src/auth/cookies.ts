/** The value of the cookie `name` in a Cookie header, or nothing. */
export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (header === null || header === undefined) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      const value = part.slice(separator + 1).trim();
      return value.length === 0 ? undefined : value;
    }
  }
  return undefined;
}

/**
 * A Set-Cookie value for a cookie only this server reads: not for scripts, not for other sites'
 * requests, and only over TLS when the deployment is served over it. A `maxAgeSeconds` of zero
 * takes the cookie away.
 */
export function writeCookie(
  name: string,
  value: string,
  options: { readonly path: string; readonly maxAgeSeconds: number; readonly secure: boolean },
): string {
  return [
    `${name}=${value}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(options.secure ? ["Secure"] : []),
  ].join("; ");
}
