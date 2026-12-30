import { hostOfLogin, type ProviderKey } from "@skillcdn/console/api";
import type { AuthConfig } from "../config/config.js";

// Which providers people sign in through here, and what is said of a login that is at none of
// them: whoever is let in, invited or made an administrator by it could never sign in with it.

/** The providers a configuration names, by their keys: one at least wherever anybody signs in. */
export const offeredBy = (
  auth: Pick<AuthConfig, "github" | "google"> | undefined,
): readonly ProviderKey[] => [
  ...(auth?.github === undefined ? [] : (["gh"] as const)),
  ...(auth?.google === undefined ? [] : (["google"] as const)),
];

/** The provider a login is at where nobody signs in through it here; nothing where people do, or where nobody signs in at all. */
export function unofferedAt(
  offered: readonly ProviderKey[],
  login: string,
): ProviderKey | undefined {
  const at = hostOfLogin(login);
  return offered.length === 0 || offered.includes(at) ? undefined : at;
}

/** What is said of such a login at the server, with the providers there are; nothing where it is none. */
export function unofferedSaid(
  auth: Pick<AuthConfig, "github" | "google"> | undefined,
  login: string,
): string | undefined {
  switch (unofferedAt(offeredBy(auth), login)) {
    case "google":
      return `${login} is an address at Google, and people sign in at the git host alone here (GOOGLE_CLIENT_ID is not set): say a login there`;
    case "gh":
      return `${login} is a login at the git host, and people sign in with Google alone here (GITHUB_CLIENT_ID is not set): say an address there`;
    default:
      return undefined;
  }
}
