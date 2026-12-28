import { PROVIDER_KEYS } from "@skillcdn/console/api";
import * as z from "zod";
import { readCookie, writeCookie } from "../auth/cookies.js";
import { openJson, type Secrets, sealJson } from "../auth/secrets.js";
import type { SignedInAccount } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";

// Somebody at the front door who is signed in to nothing (ADR-0368): the provider said which
// account theirs is, and that is all there is of them here, sealed in their own browser for half
// an hour and kept nowhere. It lists the workspaces of that account and makes one by an
// invitation; it opens no workspace, where they sign in as ever.

/** How long the front door takes a browser's word for whose it is before it asks the provider again. */
export const VISIT_MS = 30 * 60_000;

const visitorSchema = z.object({
  provider: z.enum(PROVIDER_KEYS),
  accountId: z.string().min(1),
  login: z.string().min(1),
});

export class Visitors {
  readonly #secrets: Secrets;
  readonly #clock: Clock;
  readonly #secure: boolean;

  constructor(options: {
    /**
     * What seals who somebody is: the deployment's current secret and no other. With one that was
     * replaced for having leaked, nobody then says of themselves that they are somebody else.
     */
    readonly secrets: Secrets;
    readonly clock: Clock;
    /** Whether the front door is served over TLS, which its cookie is then bound to. */
    readonly secure: boolean;
  }) {
    this.#secrets = options.secrets;
    this.#clock = options.clock;
    this.#secure = options.secure;
  }

  /** Over TLS the prefix has the browser take the cookie from this very host alone. */
  get #name(): string {
    return this.#secure ? "__Host-console_visitor" : "console_visitor";
  }

  /** The cookie that remembers who the provider said is here. */
  begin(account: SignedInAccount): string {
    const until = new Date(this.#clock.now().getTime() + VISIT_MS);
    const { provider, accountId, login } = account;
    const sealed = sealJson(this.#secrets, "front-visitor", { provider, accountId, login }, until);
    return writeCookie(this.#name, sealed, {
      path: "/",
      maxAgeSeconds: Math.floor(VISIT_MS / 1000),
      secure: this.#secure,
    });
  }

  /** The cookie that forgets them. */
  end(): string {
    return writeCookie(this.#name, "", { path: "/", maxAgeSeconds: 0, secure: this.#secure });
  }

  /** Who is here, by the cookie of a request, or nobody. Asks no database. */
  resolve(cookieHeader: string | undefined): SignedInAccount | undefined {
    const sealed = readCookie(cookieHeader, this.#name);
    const opened =
      sealed === undefined
        ? undefined
        : visitorSchema.safeParse(
            openJson(this.#secrets, "front-visitor", sealed, this.#clock.now()),
          );
    return opened?.success === true ? opened.data : undefined;
  }
}

/** How many codes that open nothing somebody may ask of in a minute. */
export const WRONG_CODES_A_MINUTE = 10;

/**
 * Counts the codes somebody asked of that open nothing, a minute at a time. In this process
 * alone, so that several bound each on its own: a code is too long to be found by asking, and
 * what is bounded is the asking.
 */
export function countWrongCodes(clock: Clock, atMost = WRONG_CODES_A_MINUTE) {
  const counted = new Map<string, { readonly minute: number; wrong: number }>();
  const minuteNow = (): number => Math.floor(clock.now().getTime() / 60_000);
  return {
    isOver: (who: string): boolean => {
      const one = counted.get(who);
      return one !== undefined && one.minute === minuteNow() && one.wrong >= atMost;
    },
    add: (who: string): void => {
      const minute = minuteNow();
      const one = counted.get(who);
      if (one?.minute === minute) {
        one.wrong += 1;
        return;
      }
      for (const [other, { minute: at }] of counted) {
        if (at !== minute) {
          counted.delete(other);
        }
      }
      counted.set(who, { minute, wrong: 1 });
    },
  };
}
