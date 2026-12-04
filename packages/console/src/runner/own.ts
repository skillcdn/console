import type { Own } from "./types.js";

/**
 * What reads what is an agent account's own for its runner (ADR-0188): the host of the
 * console's address, which does not change while the runner runs, and the accounts the
 * account's record names at other services (ADR-0089), asked for again each time, since the
 * record is written while the account is set up. A read that fails, or answers no record,
 * leaves the accounts as they were read last: a session is never started knowing less than the
 * one before it for a request that failed.
 */
export function ownReader(
  url: string,
  accounts: () => Promise<Readonly<Record<string, string>> | undefined>,
): () => Promise<Own> {
  let host: string | undefined;
  try {
    host = new URL(url).host;
  } catch {
    host = undefined;
  }
  let last: Readonly<Record<string, string>> | undefined;
  return async () => {
    last = (await accounts().catch(() => undefined)) ?? last;
    return { console: host, accounts: last };
  };
}
