import { ApiError, type ConsoleClient } from "../client.js";
import { keptConsoleName } from "../runner/consoles-kept.js";
import { readsAsSignIn } from "../runner/secret-forms.js";
import type { Login } from "./credentials.js";

// The sign-ins an agent account keeps at other consoles, between the command's own file on a
// machine and the account's secret store (ADR-0394, docs/specs/runner/other-consoles.md): put
// into the store as the account gets ready to move, or signs in where nothing it keeps lasts,
// and found there wherever it works next.

export type SecretStore = Pick<
  ConsoleClient,
  "secrets" | "secret" | "setSecret" | "bindSecret" | "removeSecret"
>;

/** A console whose sign-in is not in the store, and why. */
export interface NotKept {
  readonly host: string;
  readonly why: string;
}

/** What became of the sign-ins that were to be put into the store, each by its console's host. */
export interface KeptInStore {
  readonly kept: readonly string[];
  /** Those of `kept` that took the place of an older sign-in there. */
  readonly renewed: readonly string[];
  readonly not: readonly NotKept[];
}

/** What a console answers whoever has no store of their own, which is nothing to say of a sign-in. */
const NO_STORE: readonly string[] = ["agent.not_found", "secret.own_session"];

/** When a sign-in was made, for which of two is the newer: one that does not say is of before any that does. */
export const madeAt = (since: string | undefined): number => Date.parse(since ?? "") || 0;

/** Why the account's own console did not do it, in its words, for the middle of a line. */
export const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\.$/, "").slice(0, 160);

/**
 * Puts each sign-in into the account's store, by itself: one that cannot be put there is named
 * with its reason, and holds back no other. What stands under its name decides: the same sign-in
 * is left as it is, of two the newer is kept, and what is no sign-in, or a supervisor's, is
 * never written over.
 */
export async function keepConsoles(
  store: SecretStore,
  logins: readonly Pick<Login, "url" | "token" | "since">[],
): Promise<KeptInStore> {
  const done = { kept: [] as string[], renewed: [] as string[], not: [] as NotKept[] };
  // One console, one sign-in: the last of several there.
  const each = [...new Map(logins.map((login) => [login.url, login])).values()];
  if (each.length === 0) {
    return done;
  }
  let there: Awaited<ReturnType<SecretStore["secrets"]>>["items"];
  try {
    there = (await store.secrets()).items;
  } catch (error) {
    if (!(error instanceof ApiError && NO_STORE.includes(error.code))) {
      const why = reasonOf(error);
      done.not.push(...each.map(({ url }) => ({ host: new URL(url).host, why })));
    }
    return done;
  }
  for (const { url, token, since } of each) {
    const { host, protocol } = new URL(url);
    const name = keptConsoleName(url);
    if (name === undefined) {
      const why =
        protocol === "https:"
          ? "its address makes no name of a secret"
          : "its address is not https";
      done.not.push({ host, why });
      continue;
    }
    try {
      const before = there.find((one) => one.name === name);
      const value = before === undefined ? undefined : (await store.secret(name)).value;
      const bound = before?.host ?? undefined;
      if (before !== undefined && value !== token) {
        if (before.seeded || (bound ?? host) !== host || !readsAsSignIn(value ?? "")) {
          done.not.push({ host, why: `the store has something else as ${name}` });
          continue;
        }
        if (Date.parse(before.setAt) > madeAt(since)) {
          // The one there is the newer: the account signed in anew where it worked since.
          if (bound === undefined) {
            await store.bindSecret(name, { host });
          }
          done.kept.push(host);
          continue;
        }
      }
      if (before === undefined || value !== token || before.seeded || bound !== host) {
        await store.setSecret(name, { value: token });
        await store.bindSecret(name, { host });
      }
      done.kept.push(host);
      if (before !== undefined && value !== token) {
        done.renewed.push(host);
      }
    } catch (error) {
      done.not.push({ host, why: reasonOf(error) });
    }
  }
  return done;
}

/** The consoles whose sign-in is not in the store, each with the reason once: `a.example, b.example (why); c.example (why)`. */
export function notKept(not: readonly NotKept[]): string {
  const reasons = [...new Set(not.map(({ why }) => why))];
  return reasons
    .map(
      (why) =>
        `${not
          .filter((one) => one.why === why)
          .map(({ host }) => host)
          .join(", ")} (${why})`,
    )
    .join("; ");
}
