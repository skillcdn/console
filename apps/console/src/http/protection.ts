import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { matchedRoutes } from "hono/route";
import { hashToken } from "../auth/secrets.js";
import { readBearer } from "../auth/tokens.js";
import { eachOf, type Protect, type ProtectFigures } from "../config/limit-sets.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { errorBody } from "./app.js";
import type { Access } from "./auth.js";
import { networkOf } from "./client-address.js";
import { carriesForm } from "./form.js";
import { isEventStream, outgoingOf } from "./outgoing.js";
import { type Asked, answering, askedOf } from "./points.js";
import type { AppEnv } from "./request-context.js";

// How much of one process a workspace may take (ADR-0366): only where its set names `protect`,
// and a deployment with none builds nothing of this file. A request costs points by the route
// that answers it (`points.ts`), and is held to three figures twice over: the workspace's, and
// those of the member it is asked as, a person or an agent account, by however many sessions and
// tokens. What presents nothing the console knows is counted by its address, and never against
// the workspace, so that nobody takes from the members what is theirs.
//
// What holds of it, whoever asks from wherever (`protection-wild.test.ts` plays each for an
// hour): nobody without a sign-in, and no single member, takes the answering away from the
// others. A member's figures are less than the workspace's (`limit-sets.ts`), and what they owe
// beyond them is charged to the workspace only as far as leaves the others a part. What the
// workspace is charged with is what a route found a member for: a secret whose member was let go
// opens nothing, and takes nothing of the others' either, wherever it is presented. An address is
// always given a meter of its own; whose a secret is, is known for a day; and a secret that is
// nobody's is counted apart from the rest of its address.
//
// Counted in this process, in memory: behind several replicas a bound is that many times
// looser, which the deployment's page says where the setting is described.

const MINUTE_MS = 60_000;
/**
 * For how long a secret is counted as its member's after a request found whose it is: whoever is
 * back within a day is not a stranger again, at an address where somebody else is wild.
 */
const KNOWN_MS = 24 * 60 * MINUTE_MS;
/**
 * For how long after such a request the workspace is asked, and charged, as the next one is let
 * in. One that comes later is held to its member's own figures until its route found the member
 * again, and charged to the workspace then: the member may have been let go meanwhile, or the
 * session ended, and a body that is long on its way is let in before any route looks.
 */
const SURE_MS = 5 * MINUTE_MS;
/** How many presented secrets are remembered as somebody's, and as nobody's, by their hash; the one last seen the longest ago goes first. */
const MAX_KNOWN = 10_000;
/** How many addresses are counted at a time: one more, and the one last seen the longest ago is forgotten. */
export const MAX_ADDRESSES = 20_000;
/** What the arithmetic of the refills may be off by: a point that is there but for this is there. */
const NEARLY = 1e-9;
/** How far two moments lie apart, whichever is the later: a clock may be set back. */
const apart = (one: number, other: number): number => Math.abs(one - other);
/**
 * How many times as many files of the pages as requests in flight may be on their way to one who
 * asks. A page opens with dozens at once and an office may be one address, so it is far more than
 * anybody who reads them comes to; whoever reads none has the system hold up to a megabyte for
 * each, and one it took whole is on its way no more.
 */
const FILES_FOR_ONE_IN_FLIGHT = 10;
/** The longest wait a refusal names, in seconds. */
export const MAX_RETRY_AFTER_SECONDS = 3600;

/**
 * What one workspace, one member or one address has left of its three figures. The points
 * come back evenly over the minute, up to the burst; the time of answering is a debt paid back
 * the same way, and a request is let in while none is owed.
 */
class Meter {
  readonly #figures: ProtectFigures;
  #points: number;
  #busy: number;
  #inFlight = 0;
  /** The files of the pages that are on their way. */
  #files = 0;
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
  priceOf(cost: number): number {
    return Math.min(cost, this.#figures.burst);
  }

  /** In how many milliseconds it lets such a request in; 0 when it does now. */
  waitFor(asked: Asked, now: number): number {
    this.#refill(now);
    const { pointsPerMinute, atOnce, busyMsPerMinute } = this.#figures;
    const short = this.priceOf(asked.cost) - this.#points;
    let wait = short > NEARLY ? (short * MINUTE_MS) / pointsPerMinute : 0;
    if (asked.forAnybody && this.#files >= atOnce * FILES_FOR_ONE_IN_FLIGHT) {
      wait = Math.max(wait, 1000);
    }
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
    this.#points -= this.priceOf(asked.cost);
    this.begins(asked);
  }

  /** Has the request in flight here, until `over`; whether it is still within how many may be. */
  begins(asked: Asked): boolean {
    if (!asked.pointsOnly) {
      this.#inFlight += 1;
    } else if (asked.forAnybody) {
      this.#files += 1;
    }
    return this.#inFlight <= this.#figures.atOnce;
  }

  /** The points of a request that turned out another's, given back. */
  giveBack(asked: Asked, now: number): void {
    this.#refill(now);
    this.#points = Math.min(this.#figures.burst, this.#points + this.priceOf(asked.cost));
  }

  /** Points of a request already let in, taken without asking: the next one waits for them, and never for more than a burst's worth. */
  owe(points: number, now: number): void {
    this.#refill(now);
    this.#points = Math.max(-this.#figures.burst, this.#points - points);
  }

  over(asked: Asked): void {
    if (!asked.pointsOnly) {
      this.#inFlight = Math.max(0, this.#inFlight - 1);
    } else if (asked.forAnybody) {
      this.#files = Math.max(0, this.#files - 1);
    }
  }

  /** The time a request took to answer, owed. */
  answered(asked: Asked, ms: number, now: number): void {
    if (!asked.pointsOnly) {
      this.busyFor(ms, now);
    }
  }

  /** Time of answering, owed; never more than a minute's worth. */
  busyFor(ms: number, now: number): void {
    this.#refill(now);
    this.#busy = Math.max(-this.#figures.busyMsPerMinute, this.#busy - ms);
  }

  /** What is left of the points and of the time, which is less than nothing where some is owed. */
  left(now: number): Left {
    this.#refill(now);
    return { points: this.#points, busy: this.#busy };
  }

  /** Whether it stands as a new one would: nothing is lost by forgetting it. */
  idle(now: number): boolean {
    this.#refill(now);
    return (
      this.#inFlight === 0 &&
      this.#files === 0 &&
      this.#points >= this.#figures.burst &&
      this.#busy >= this.#figures.busyMsPerMinute
    );
  }
}

/** What a meter has left, in points and in milliseconds of answering. */
interface Left {
  readonly points: number;
  readonly busy: number;
}

/** A request let in. Each is said once. */
export interface Admitted {
  /**
   * It is answered: with the member its route found it to be asked as, by id, `null` where the
   * route looked and what is presented is nobody's, nothing where no route looked; and how many
   * milliseconds of the time went by waiting for the sender to send, which is no answering.
   */
  done(member: string | null | undefined, waitedMs?: number): void;
  /** Nothing of its answer is the process's any more: it is in flight until then, and no longer. */
  gone(): void;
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

/** The member a secret was found to be of, by id, and when that was. */
interface Known {
  readonly member: string;
  readonly at: number;
}

/** The names of the meters of an address: what presents a secret that is nobody's is counted apart from the rest there. */
const ADDRESS = "address:";
const NOBODYS = "nobody:";

/** Set again at the end, so that a map's order is the order its names were last seen in; the first go where there are more than so many. */
function seen<Value>(map: Map<string, Value>, name: string, value: Value, most: number): void {
  map.delete(name);
  map.set(name, value);
  if (map.size > most) {
    for (const oldest of map.keys()) {
      map.delete(oldest);
      break;
    }
  }
}

export class Protection {
  readonly #clock: Clock;
  readonly #logger: Logger;
  readonly #each: ProtectFigures;
  readonly #workspace: Meter;
  /**
   * How far a member's debt is the workspace's too: half of what the workspace has and the
   * member has not. The other half is the others', whatever the member goes on to owe.
   */
  readonly #shares: Left;
  /** By the member's id, however many secrets are theirs. */
  readonly #members = new Map<string, Meter>();
  /** By the address, the one last seen the longest ago first. */
  readonly #addresses = new Map<string, Meter>();
  /** Whose a presented secret is, by its hash, and when a request last found it so. */
  readonly #known = new Map<string, Known>();
  /** The secrets a route looked for and found to be nobody's, by their hash: a token that was taken back, in a loop somewhere. */
  readonly #nobodys = new Map<string, true>();
  #swept: number;
  /** The refusals no log line has said yet, and when the last line was written. */
  #unsaid = { workspace: 0, member: 0, address: 0 };
  #said: number | undefined;

  constructor(options: ProtectionOptions) {
    const { protect } = options;
    this.#clock = options.clock;
    this.#logger = options.logger;
    this.#each = eachOf(protect);
    this.#shares = {
      points: Math.max(0, protect.burst - this.#each.burst) / 2,
      busy: Math.max(0, protect.busyMsPerMinute - this.#each.busyMsPerMinute) / 2,
    };
    const now = this.now();
    this.#workspace = new Meter(protect, now);
    this.#swept = now;
  }

  /** The moment everything here is counted by. */
  readonly now = (): number => this.#clock.now().getTime();

  /** Lets the request in and counts it, or says in how many seconds to ask again and counts nothing. */
  admit(presented: Presented, asked: Asked): Admitted | Refused {
    const now = this.look();
    const known = asked.byAddress ? undefined : this.#knownOf(presented.secretHash, now);
    const own =
      known === undefined ? this.#addressOf(presented, asked, now) : this.#of(known.member, now);
    // Whether the workspace is asked too: a route found this secret's member a moment ago, and
    // what is asked for is not the same for anybody.
    const shared = known !== undefined && !asked.forAnybody && apart(now, known.at) <= SURE_MS;
    // What it takes of the workspace is what it takes of its own meter, here and once it is over.
    const ofAll = { ...asked, cost: own.priceOf(asked.cost) };
    const ownWait = own.waitFor(asked, now);
    const sharedWait = shared ? this.#workspace.waitFor(ofAll, now) : 0;
    const wait = Math.max(ownWait, sharedWait);
    if (wait > 0) {
      this.#refused(
        ownWait >= sharedWait ? (known === undefined ? "address" : "member") : "workspace",
        now,
      );
      return { retryAfter: Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, Math.ceil(wait / 1000))) };
    }
    own.take(asked);
    if (shared) {
      this.#workspace.take(ofAll);
    }
    // Whose it is in flight, and whether it is the workspace's too: as it was let in by, until
    // its route found whose it is.
    let holder = own;
    let ofWorkspace = shared;
    return {
      gone: () => {
        holder.over(asked);
        if (ofWorkspace) {
          this.#workspace.over(asked);
        }
      },
      done: (found, waitedMs = 0) => {
        const ended = this.now();
        const ms = Math.max(0, ended - now - waitedMs);
        const { secretHash } = presented;
        const member = asked.byAddress || secretHash === undefined ? undefined : found;
        if (secretHash !== undefined && member !== undefined) {
          this.#learn(secretHash, member, ended);
        }
        if (member === undefined || member === null) {
          // No route found a member in it: what was taken of the workspace is given back, and what
          // it took to answer is owed by whoever it was counted by alone.
          if (shared) {
            this.#workspace.giveBack(ofAll, ended);
            this.#workspace.over(asked);
            ofWorkspace = false;
          }
          own.answered(asked, ms, ended);
          return;
        }
        if (!shared) {
          // It may be on its way for long yet, and is theirs from here on; and the workspace's,
          // but for those of a member who has more in flight by now than they may.
          own.over(asked);
          holder = this.#of(member, ended);
          ofWorkspace = holder.begins(asked);
          if (ofWorkspace) {
            this.#workspace.begins(asked);
          }
        }
        if (known === undefined) {
          // Counted by its address until now, and a member's all along: its points move to the
          // member and the workspace, where the next request finds them taken.
          own.giveBack(asked, ended);
          this.#charge(member, ended, (meter) => meter.owe(meter.priceOf(asked.cost), ended));
        } else if (!shared) {
          this.#workspace.owe(ofAll.cost, ended);
        }
        this.#charge(member, ended, (meter) => meter.answered(asked, ms, ended));
      },
    };
  }

  /** What every request does, a probe too: forgets what is over, and says what no line of the log has said. */
  look(): number {
    const now = this.now();
    this.#sweep(now);
    this.#say(now);
    return now;
  }

  /**
   * Takes of a member's meter what a request owes after the fact, and of the workspace's what
   * that took, down to where the others' part begins: one member's debt, however deep and from
   * however many addresses, leaves the workspace that much for everybody else.
   */
  #charge(member: string, now: number, owes: (meter: Meter) => void): void {
    const meter = this.#of(member, now);
    const shared = ({ points, busy }: Left): Left => ({
      points: Math.max(-this.#shares.points, points),
      busy: Math.max(-this.#shares.busy, busy),
    });
    const before = shared(meter.left(now));
    owes(meter);
    const after = shared(meter.left(now));
    this.#workspace.owe(before.points - after.points, now);
    this.#workspace.busyFor(before.busy - after.busy, now);
  }

  #knownOf(secretHash: string | undefined, now: number): Known | undefined {
    const found = secretHash === undefined ? undefined : this.#known.get(secretHash);
    return found === undefined || apart(now, found.at) > KNOWN_MS ? undefined : found;
  }

  /** Keeps whose a secret was found to be, or that it is nobody's: a session that ended, a token taken back. */
  #learn(secretHash: string, member: string | null, now: number): void {
    if (member === null) {
      this.#known.delete(secretHash);
      seen(this.#nobodys, secretHash, true, MAX_KNOWN);
    } else {
      this.#nobodys.delete(secretHash);
      seen(this.#known, secretHash, { member, at: now }, MAX_KNOWN);
    }
  }

  /** The meter of a member: always one of their own, there are only so many. */
  #of(member: string, now: number): Meter {
    const meter = this.#members.get(member) ?? new Meter(this.#each, now);
    this.#members.set(member, meter);
    return meter;
  }

  /**
   * The meter of the address a request comes from, its own whoever else asks: where there are as
   * many as are kept, the one last seen the longest ago is forgotten, and begins anew should it
   * ask again. To share one among the addresses that came last would hand whoever holds many
   * addresses the sign-in of everybody else.
   */
  #addressOf(presented: Presented, asked: Asked, now: number): Meter {
    const nobodys =
      !asked.byAddress &&
      presented.secretHash !== undefined &&
      this.#nobodys.has(presented.secretHash);
    const from = presented.address === undefined ? "" : networkOf(presented.address);
    const name = `${nobodys ? NOBODYS : ADDRESS}${from}`;
    const meter = this.#addresses.get(name) ?? new Meter(this.#each, now);
    seen(this.#addresses, name, meter, MAX_ADDRESSES);
    return meter;
  }

  /** Once a minute, forgets the meters that stand as new ones would. */
  #sweep(now: number): void {
    if (apart(now, this.#swept) < MINUTE_MS) {
      return;
    }
    this.#swept = now;
    for (const meters of [this.#members, this.#addresses]) {
      for (const [key, meter] of meters) {
        if (meter.idle(now)) {
          meters.delete(key);
        }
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
   * refused, a process writes one line a minute, and none names a member or an address.
   */
  #refused(of: "workspace" | "member" | "address", now: number): void {
    this.#unsaid[of] += 1;
    this.#say(now);
  }

  /** Writes what is not said yet, a minute after the last line at the earliest: with the next request of any kind, so that a flood that ended is told whole. */
  #say(now: number): void {
    const refused = this.#unsaid;
    if (
      refused.workspace + refused.member + refused.address === 0 ||
      (this.#said !== undefined && apart(now, this.#said) < MINUTE_MS)
    ) {
      return;
    }
    this.#said = now;
    this.#unsaid = { workspace: 0, member: 0, address: 0 };
    this.#logger.warn(
      { refused },
      "requests were refused: more than the workspace's limits let through (request.limited)",
    );
  }

  /** How many meters and remembered secrets it holds, for a test of what it forgets. */
  get held(): { readonly meters: number; readonly known: number } {
    return { meters: this.#members.size + this.#addresses.size, known: this.#known.size };
  }
}

/**
 * The same access, which leaves on the request the member it found, a person or an agent account:
 * whom the request is counted by from then on, by whichever of their sessions and tokens; or that
 * what was presented is nobody's. A session that another person's page asks with is somebody's
 * (ADR-0334), and is left as it was.
 */
export function notingMember(access: Access): Access {
  const caller: Access["caller"] = async (c) => {
    const found = await access.caller(c);
    if (found !== undefined) {
      c.set("member", found.person.id);
    } else if (c.get("refusal")?.code !== "auth.another_person") {
      c.set("member", null);
    }
    return found;
  };
  return { ...access, caller, person: async (c) => (await caller(c))?.person };
}

/** What reads the hash of the session a cookie carries, where anybody signs in. */
export type PresentedSession = (cookieHeader: string | undefined) => string | undefined;

/**
 * Has the request say, once it is answered, how many milliseconds went by waiting for the sender
 * to send its body: a file on a slow line is minutes on its way, in which nothing here works for
 * it. The body is read as it is asked for, and no sooner, so that only that wait is counted.
 */
function waitingForBody(c: Context<AppEnv>, now: () => number): () => number {
  const { method } = c.req;
  if (method === "GET" || method === "HEAD" || c.req.raw.body === null) {
    return () => 0;
  }
  const reader = c.req.raw.body.getReader();
  let waited = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const from = now();
        const part = await reader.read().finally(() => {
          waited += Math.max(0, now() - from);
        });
        if (part.done) {
          controller.close();
        } else {
          controller.enqueue(part.value);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
  c.req.raw = new Request(c.req.raw, { body, duplex: "half" } as RequestInit);
  return () => waited;
}

/**
 * Counts every request but a probe, before its route does anything, and answers `429
 * request.limited` with `retry-after` to one that is over. What is presented is read as the
 * routes read it: a token in the authorization header is what is presented and a cookie beside it
 * is not looked at. A request is in flight until the system took the last byte of its answer, or
 * its connection is gone: an answer nobody reads is held in this process for as long as that,
 * and so it is held against whoever asked. A stream of events is in flight until it begins, and
 * then held by the bound on streams (`feed.too_many`).
 */
export function protecting(protection: Protection, session: PresentedSession | undefined) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const asked = askedOf(c.req.method, answering(matchedRoutes(c)), {
      form: carriesForm(c.req.header("content-type")),
    });
    if (asked === undefined) {
      protection.look();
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
    // It is in flight from here on, and given back whatever is thrown: nothing stands between the
    // counting and this `try`. To look at the body may throw, for it makes the request, and of an
    // address with a user in it, which the server's parser takes, none can be made.
    let answeredAfter = (): number => 0;
    try {
      answeredAfter = waitingForBody(c, protection.now);
      await next();
    } finally {
      held.done(c.get("member"), answeredAfter());
      const outgoing = outgoingOf(c.env);
      if (outgoing === undefined || outgoing.closed || isEventStream(c.res)) {
        held.gone();
      } else {
        outgoing.once("close", held.gone);
      }
    }
  });
}
