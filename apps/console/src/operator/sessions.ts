import { readCookie, writeCookie } from "../auth/cookies.js";
import { hashToken, newToken } from "../auth/secrets.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  endOperatorSession,
  findOperatorSession,
  type OperatorSaid,
  signOperatorIn,
} from "../db/control/operators.js";
import type { Clock } from "../ports/clock.js";
import type { SignedInAccount } from "./ports.js";

// Where an operator is signed in at the front door (ADR-0367): a cookie of the deployment's own
// origin, whose token the control database keeps the hash of. It is no session of any
// workspace's and is read by none; a workspace's cookies are never sent here. It lasts twelve
// hours whatever is done with it, and ends at once with the operator's grant, which is asked for
// at every request.

/** How long an operator stays signed in, used or not. */
export const OPERATOR_SESSION_MS = 12 * 60 * 60_000;
/** What an operator's token begins with, so that whoever finds one knows what it found. */
export const OPERATOR_SESSION_PREFIX = "cns_o_";
const COOKIE_NAME = "console_operator";

/** An operator signed in, and until when. */
export interface SignedInOperator {
  readonly operator: OperatorSaid;
  readonly expiresAt: Date;
}

export interface OperatorSessionsOptions {
  readonly control: ControlDatabase;
  readonly clock: Clock;
  /** Whether the deployment is served over TLS, which the cookie is then bound to. */
  readonly secure: boolean;
}

export class OperatorSessions {
  readonly #options: OperatorSessionsOptions;
  readonly #cookie: string;

  constructor(options: OperatorSessionsOptions) {
    this.#options = options;
    this.#cookie = options.secure ? `__Host-${COOKIE_NAME}` : COOKIE_NAME;
  }

  #write(value: string, maxAgeSeconds: number): string {
    return writeCookie(this.#cookie, value, {
      path: "/",
      maxAgeSeconds,
      secure: this.#options.secure,
    });
  }

  /** Signs an account in and answers the cookie that carries it, or nothing where no grant is its. */
  async start(account: SignedInAccount): Promise<string | undefined> {
    const { control, clock } = this.#options;
    const token = newToken(OPERATOR_SESSION_PREFIX);
    const now = clock.now();
    const operator = await signOperatorIn(control, {
      ...account,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + OPERATOR_SESSION_MS),
      now,
    });
    return operator === undefined
      ? undefined
      : this.#write(token, Math.floor(OPERATOR_SESSION_MS / 1000));
  }

  /** Who the request's cookie says is signed in, or nobody. A request without the cookie asks no database. */
  async resolve(cookieHeader: string | undefined): Promise<SignedInOperator | undefined> {
    const token = readCookie(cookieHeader, this.#cookie);
    return token === undefined || !token.startsWith(OPERATOR_SESSION_PREFIX)
      ? undefined
      : findOperatorSession(this.#options.control, hashToken(token), this.#options.clock.now());
  }

  /** Ends the sign-in the request's cookie carries, and answers the cookie that forgets it. */
  async end(cookieHeader: string | undefined): Promise<string> {
    const token = readCookie(cookieHeader, this.#cookie);
    if (token !== undefined) {
      await endOperatorSession(this.#options.control, hashToken(token));
    }
    return this.#write("", 0);
  }
}
