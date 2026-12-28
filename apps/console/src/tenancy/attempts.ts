import { createHash } from "node:crypto";
import { readCookie, writeCookie } from "../auth/cookies.js";

// What the front door remembers a sign-in by, in the browser that began it, while that browser is
// away at the provider (ADR-0368): a cookie a sign-in, named by the state the provider hands
// back, so that two tabs that sign in to two workspaces at once each come back to their own. A
// browser keeps a few at most, and one more takes the place of the oldest: a page that sends a
// browser here over and over fills no request's headers.

const NAME = "console_sign_in_";
/** How many sign-ins one browser may have under way at once. */
export const ATTEMPTS_AT_MOST = 5;
/** What a browser may hold of these that is still looked at: more is nobody's browser. */
const NAMES_READ_AT_MOST = 50;

export interface Attempts {
  /** The cookie an attempt is kept in, by its state. */
  nameOf(state: string): string;
  /** The Set-Cookie values that keep an attempt by its state, and forget the oldest past the bound. */
  keep(cookieHeader: string | undefined, state: string, value: string, seconds: number): string[];
  /** What was kept for the state a provider handed back, and the Set-Cookie value that forgets it. */
  take(
    cookieHeader: string | undefined,
    state: string | undefined,
  ): { readonly value: string; readonly forget: string } | undefined;
}

export function attemptCookies(secure: boolean): Attempts {
  // The `__Host-` prefix asks for the whole origin as its path; without TLS, which is
  // development, only the sign-in paths get the cookie.
  const prefix = secure ? `__Host-${NAME}` : NAME;
  const path = secure ? "/" : "/auth";
  const nameOf = (state: string): string =>
    `${prefix}${createHash("sha256").update(state).digest("hex").slice(0, 16)}`;
  const write = (name: string, value: string, maxAgeSeconds: number): string =>
    writeCookie(name, value, { path, maxAgeSeconds, secure });
  /** The names a request carries, in the order the browser sends them: the oldest first. */
  const standing = (header: string | undefined): string[] =>
    (header ?? "")
      .split(";")
      .map((part) => part.trim().split("=")[0] ?? "")
      .filter((name) => name.startsWith(prefix) && /^[0-9a-f]{16}$/.test(name.slice(prefix.length)))
      .slice(0, NAMES_READ_AT_MOST);

  return {
    nameOf,
    keep(header, state, value, seconds) {
      const before = standing(header);
      const over = before.slice(0, Math.max(0, before.length - (ATTEMPTS_AT_MOST - 1)));
      return [...over.map((name) => write(name, "", 0)), write(nameOf(state), value, seconds)];
    },
    take(header, state) {
      if (state === undefined || state.length === 0) {
        return undefined;
      }
      const name = nameOf(state);
      const value = readCookie(header, name);
      return value === undefined ? undefined : { value, forget: write(name, "", 0) };
    },
  };
}
