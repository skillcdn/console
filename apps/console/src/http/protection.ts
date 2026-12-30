import { createMiddleware } from "hono/factory";
import { matchedRoutes } from "hono/route";
import { hashToken } from "../auth/secrets.js";
import { readBearer } from "../auth/tokens.js";
import { eachOf, type Protect, type ProtectFigures } from "../config/limit-sets.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { errorBody } from "./app.js";
import type { Access, Credential } from "./auth.js";
import { networkOf } from "./client-address.js";
import { carriesForm } from "./form.js";
import { type Asked, answering, askedOf } from "./points.js";
import type { AppEnv } from "./request-context.js";

// How much of one process a workspace may take (ADR-0366): only where its set names `protect`,
// and a deployment with none builds nothing of this file. A request costs points by the route
// that answers it (`points.ts`), and is held to three figures twice over: the workspace's, and
// those of the credential it presents (a session, a token, a command's session), each credential
// by itself. What presents no credential the console knows is counted by its address, and
// never against the workspace, so that nobody takes from the members what is theirs.
//
// Counted in this process, in memory: behind several replicas a bound is that many times
// looser, which the deployment's page says where the setting is described.

const MINUTE_MS = 60_000;
/** For how long a credential is counted as itself after a request found whose it is. */
const KNOWN_MS = MINUTE_MS;
/** How many presented secrets are remembered as somebody's, by their hash; the oldest goes first. */
const MAX_KNOWN = 10_000;
/** How many meters stand beside the workspace's; an address beyond them shares one with the rest. */
const MAX_METERS = 20_000;
/** The address of whoever came when the table was full, and of a request that has none. */
const THE_REST = "address:";
/** What the arithmetic of the refills may be off by: a point that is there but for this is there. */
const NEARLY = 1e-9;
/** How far two moments lie apart, whichever is the later: a clock may be set back. */
const apart = (one: number, other: number): number => Math.abs(one - other);
/** The longest wait a refusal names, in seconds. */
export const MAX_RETRY_AFTER_SECONDS = 3600;

/**
 * What one workspace, one credential or one address has left of its three figures. The points
 * come back evenly over the minute, up to the burst; the time of answering is a debt paid back
 * the same way, and a request is let in while none is owed.
 */
class Meter {
  readonly #figures: ProtectFigures;
  #points: number;
  #busy: number;
  #inFlight = 0;
  #at: number;

  constructor(figures: ProtectFigures, now: number) {
    this.#figures = figures;
    this.#points = figures.burst;
    this.#busy = figures.busyMsPerMinute;
    this.#at = now;
  }

  #refill(now: number): void {
    // A clock that was set back gives nothing back for the step, and counts on from where it is.
    const passed = Math.max(0, now - this.#at);
    this.#at = now;
    const { pointsPerMinute, burst, busyMsPerMinute } = this.#figures;
    this.#points = Math.min(burst, this.#points + (passed * pointsPerMinute) / MINUTE_MS);
    this.#busy = Math.min(busyMsPerMinute, this.#busy + (passed * busyMsPerMinute) / MINUTE_MS);
  }

  /** What one request takes of the points: its cost, or all there ever are at once. */
  #priceOf(cost: number): number {
    return Math.min(cost, this.#figures.burst);
  }

  /** In how many milliseconds it lets such a request in; 0 when it does now. */
  waitFor(asked: Asked, now: number): number {
    this.#refill(now);
    const { pointsPerMinute, atOnce, busyMsPerMinute } = this.#figures;
    const short = this.#priceOf(asked.cost) - this.#points;
    let wait = short > NEARLY ? (short * MINUTE_MS) / pointsPerMinute : 0;
    if (!asked.pointsOnly) {
      if (this.#busy <= 0) {
        wait = Math.max(wait, ((1 - this.#busy) * MINUTE_MS) / busyMsPerMinute);
      }
      if (this.#inFlight >= atOnce) {
        // When one of them ends is not known: asked again in a second.
        wait = Math.max(wait, 1000);
      }
    }
    return wait;
  }

  take(asked: Asked): void {
    this.#points -= this.#priceOf(asked.cost);
    if (!asked.pointsOnly) {
      this.#inFlight += 1;
    }
  }

  /** The points of a request that turned out another's, given back. */
  giveBack(asked: Asked, now: number): void {
    this.#refill(now);
    this.#points = Math.min(this.#figures.burst, this.#points + this.#priceOf(asked.cost));
  }

  /** The points of a request already let in, taken without asking: the next one waits for them. */
  owe(asked: Asked, now: number): void {
    this.#refill(now);
    this.#points -= this.#priceOf(asked.cost);
  }

  left(asked: Asked): void {
    if (!asked.pointsOnly) {
      this.#inFlight = Math.max(0, this.#inFlight - 1);
    }
  }

  /** The time a request took to answer, owed; never more than a minute's worth. */
  answered(asked: Asked, ms: number, now: number): void {
    if (asked.pointsOnly) {
      return;
    }
    this.#refill(now);
    this.#busy = Math.max(-this.#figures.busyMsPerMinute, this.#busy - Math.max(0, ms));
  }

  /** Whether it stands as a new one would: nothing is lost by forgetting it. */
  idle(now: number): boolean {
    this.#refill(now);
    return (
      this.#inFlight === 0 &&
      this.#points >= this.#figures.burst &&
      this.#busy >= this.#figures.busyMsPerMinute
    );
  }
}

/** A request let in: `done` once it is answered, with whose the credential turned out to be. */
export interface Admitted {
  done(credential: Credential | undefined): void;
}

/** A request refused, and in how many seconds to ask again. */
export interface Refused {
  readonly retryAfter: number;
}

/**
 * What a request is counted by: the hash of what it presents, never the secret, and its address,
 * which is counted by the network one client holds (`networkOf`).
 */
export interface Presented {
  readonly secretHash: string | undefined;
  readonly address: string | undefined;
}

export interface ProtectionOptions {
  readonly protect: Protect;
  readonly clock: Clock;
  readonly logger: Logger;
}

export class Protection {
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #each: ProtectFigures;
  readonly #workspace: Meter;
  readonly #meters = new Map<string, Meter>();
  /** Whose a presented secret is, by its hash, and when a request last found it so. */
  readonly #known = new Map<string, { readonly key: string; readonly at: number }>();
  #swept: number;
  /** The refusals no log line has said yet, and when the last line was written. */
  #unsaid = { workspace: 0, credential: 0, address: 0 };
  #said: number | undefined;

  constructor(options: ProtectionOptions) {
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#each = eachOf(options.protect);
    const now = this.#now();
    this.#workspace = new Meter(options.protect, now);
    this.#swept = now;
  }

  #now(): number {
    return this.#clock.now().getTime();
  }

  /** Lets the request in and counts it, or says in how many seconds to ask again and counts nothing. */
  admit(presented: Presented, asked: Asked): Admitted | Refused {
    const now = this.#now();
    this.#sweep(now);
    const known = asked.byAddress ? undefined : this.#knownOf(presented.secretHash, now);
    const from = presented.address === undefined ? "" : networkOf(presented.address);
    const own = this.#meterOf(known ?? `${THE_REST}${from}`, now);
    const ownWait = own.waitFor(asked, now);
    const sharedWait = known === undefined ? 0 : this.#workspace.waitFor(asked, now);
    const wait = Math.max(ownWait, sharedWait);
    if (wait > 0) {
      this.#refused(
        ownWait >= sharedWait ? (known === undefined ? "address" : "credential") : "workspace",
        now,
      );
      return { retryAfter: Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, Math.ceil(wait / 1000))) };
    }
    own.take(asked);
    if (known !== undefined) {
      this.#workspace.take(asked);
    }
    return {
      done: (credential) => {
        const ended = this.#now();
        const key = credential === undefined ? undefined : `${credential.kind}:${credential.id}`;
        own.left(asked);
        if (known !== undefined) {
          this.#workspace.left(asked);
        }
        let counted = known;
        if (key !== undefined && !asked.byAddress && presented.secretHash !== undefined) {
          this.#learn(presented.secretHash, key, ended);
          if (known === undefined) {
            // Counted by its address until now, and a member's all along: its points move to
            // the credential and the workspace, where the next request finds them taken.
            own.giveBack(asked, ended);
            this.#meterOf(key, ended).owe(asked, ended);
            this.#workspace.owe(asked, ended);
            counted = key;
          }
        }
        const ms = ended - now;
        if (counted === undefined) {
          own.answered(asked, ms, ended);
        } else {
          this.#meterOf(counted, ended).answered(asked, ms, ended);
          this.#workspace.answered(asked, ms, ended);
        }
      },
    };
  }

  #knownOf(secretHash: string | undefined, now: number): string | undefined {
    if (secretHash === undefined) {
      return undefined;
    }
    const found = this.#known.get(secretHash);
    if (found === undefined) {
      return undefined;
    }
    if (apart(now, found.at) > KNOWN_MS) {
      this.#known.delete(secretHash);
      return undefined;
    }
    return found.key;
  }

  #learn(secretHash: string, key: string, now: number): void {
    // Set again, so that the map's order is the order they were last found in.
    this.#known.delete(secretHash);
    this.#known.set(secretHash, { key, at: now });
    if (this.#known.size > MAX_KNOWN) {
      const oldest = this.#known.keys().next();
      if (!oldest.done) {
        this.#known.delete(oldest.value);
      }
    }
  }

  #meterOf(key: string, now: number): Meter {
    const found = this.#meters.get(key);
    if (found !== undefined) {
      return found;
    }
    // A table that is full takes no new address: those share one meter, and are still counted.
    // A credential the console knows is always given its own; there are only so many.
    const named =
      this.#meters.size >= MAX_METERS && key.startsWith(THE_REST) && key !== THE_REST
        ? THE_REST
        : key;
    const meter = this.#meters.get(named) ?? new Meter(this.#each, now);
    this.#meters.set(named, meter);
    return meter;
  }

  /** Once a minute, forgets the meters that stand as new ones would. */
  #sweep(now: number): void {
    if (apart(now, this.#swept) < MINUTE_MS) {
      return;
    }
    this.#swept = now;
    for (const [key, meter] of this.#meters) {
      if (meter.idle(now)) {
        this.#meters.delete(key);
      }
    }
    for (const [secretHash, found] of this.#known) {
      if (apart(now, found.at) > KNOWN_MS) {
        this.#known.delete(secretHash);
      }
    }
  }

  /**
   * A refusal is counted, and said with the others of its minute in one line: however many are
   * refused, a process writes one line a minute, and none names a credential or an address.
   */
  #refused(of: "workspace" | "credential" | "address", now: number): void {
    this.#unsaid[of] += 1;
    if (this.#said !== undefined && apart(now, this.#said) < MINUTE_MS) {
      return;
    }
    this.#said = now;
    const refused = this.#unsaid;
    this.#unsaid = { workspace: 0, credential: 0, address: 0 };
    this.#logger.warn(
      { refused },
      "requests were refused: more than the workspace's limits let through (request.limited)",
    );
  }

  /** How many meters and remembered credentials it holds, for a test of what it forgets. */
  get held(): { readonly meters: number; readonly known: number } {
    return { meters: this.#meters.size, known: this.#known.size };
  }
}

/**
 * The same access, which leaves on the request whose credential it found: what the request is
 * counted by from then on. The credential's kind and id, which no secret is read from.
 */
export function notingCredential(access: Access): Access {
  const caller: Access["caller"] = async (c) => {
    const found = await access.caller(c);
    if (found !== undefined) {
      c.set("credential", found.by);
    }
    return found;
  };
  return { ...access, caller, person: async (c) => (await caller(c))?.person };
}

/** What reads the hash of the session a cookie carries, where anybody signs in. */
export type PresentedSession = (cookieHeader: string | undefined) => string | undefined;

/**
 * Counts every request but a probe, before its route does anything, and answers `429
 * request.limited` with `retry-after` to one that is over. What is presented is read as the
 * routes read it: a token in the authorization header is the credential and a cookie beside it
 * is not looked at. A request is in flight until its answer begins: a stream that then stays
 * open is held by the bound on streams (`feed.too_many`), and by none of these.
 */
export function protecting(protection: Protection, session: PresentedSession | undefined) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const asked = askedOf(c.req.method, answering(matchedRoutes(c)), {
      form: carriesForm(c.req.header("content-type")),
    });
    if (asked === undefined) {
      return next();
    }
    const authorization = c.req.header("authorization");
    const bearer = authorization === undefined ? undefined : readBearer(authorization);
    const secretHash =
      authorization === undefined
        ? session?.(c.req.header("cookie"))
        : bearer === undefined
          ? undefined
          : hashToken(bearer);
    const held = protection.admit({ secretHash, address: c.get("clientAddress") }, asked);
    if ("retryAfter" in held) {
      // Not a line of the access log each: the refusals of a minute are said in one.
      c.set("limited", true);
      c.header("retry-after", String(held.retryAfter));
      c.header("cache-control", "no-store");
      return c.json(
        errorBody(
          "request.limited",
          `Too many requests in a short time: ask again in ${held.retryAfter} ${held.retryAfter === 1 ? "second" : "seconds"}.`,
        ),
        429,
      );
    }
    try {
      await next();
    } finally {
      held.done(c.get("credential"));
    }
  });
}
