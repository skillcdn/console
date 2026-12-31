import { createClient, type FetchLike } from "@skillcdn/console/api";
import { answeredWithin, keptConsoles, type OtherConsoles } from "@skillcdn/console/runner";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import { keptSignInsOf } from "../db/queries/agent-secrets.js";
import { APP_NAME, APP_VERSION } from "../version.js";

// The other consoles an account at the console is a member of (ADR-0394,
// docs/specs/runner/other-consoles.md): those it keeps a sign-in at in its own secret store, by
// its own word, asked by the runner as one on a machine asks them. Each is asked with what it
// gave and with nothing of this console's, over a `fetch` that reaches public addresses alone,
// and held to the package's bounds of time and of size.

/**
 * How many of them an account is asked for, one at each host: every five minutes this console
 * goes to each address the account named, and one talked into many would look at the ports of
 * somebody's host from here, and keep those it works at waiting behind the ones that never answer.
 */
const CONSOLES_AT_MOST = 10;
const NOT_ASKED = "ten are, one at a host";

export function consolesOf(of: {
  readonly database: Database;
  readonly secrets: Secrets;
  readonly accountId: string;
  readonly fetch: FetchLike;
}): OtherConsoles {
  const { database, secrets, accountId } = of;
  const fetch = answeredWithin(of.fetch);
  // Read anew at each asking: a sign-in is kept, taken away and changed while a runner runs.
  return async () => {
    const kept = await keptSignInsOf(database, secrets, accountId);
    const values = new Map(kept.map(({ name, value }) => [name, value]));
    const all = keptConsoles(
      kept.map(({ name, host, seeded, setAt }) => ({
        name,
        host,
        seeded,
        setAt: setAt.toISOString(),
      })),
    ).toSorted((a, b) => Date.parse(a.since) - Date.parse(b.since));
    const hosts = new Set<string>();
    return all.map(({ name, url, since }) => {
      const { hostname } = new URL(url);
      const asked = hosts.size < CONSOLES_AT_MOST && !hosts.has(hostname);
      if (asked) {
        hosts.add(hostname);
      }
      return {
        url,
        account: undefined,
        since,
        ...(asked ? {} : { unasked: NOT_ASKED }),
        client: createClient({
          baseUrl: url,
          token: values.get(name) ?? "",
          fetch,
          userAgent: `${APP_NAME}-runner/${APP_VERSION}`,
        }),
      };
    });
  };
}
