import { describe, expect, it } from "vitest";
import type { Protect } from "../config/limit-sets.js";
import type { Logger } from "../logger.js";
import type { Credential } from "./auth.js";
import type { Asked } from "./points.js";
import { MAX_RETRY_AFTER_SECONDS, Protection } from "./protection.js";

// What a workspace's `protect` lets through of one process (ADR-0366), by a clock the test
// moves: the points and the burst, the requests in flight, the time of answering, a credential
// and the workspace kept apart, what presents none counted by its address, and what is logged.

const READ: Asked = { cost: 1, pointsOnly: false, byAddress: false };
const WRITE: Asked = { cost: 5, pointsOnly: false, byAddress: false };
const HEAVY: Asked = { cost: 20, pointsOnly: false, byAddress: false };

/** A point a second, ten at once, for the workspace and for each credential alike. */
const EVEN = { pointsPerMinute: 60, burst: 10, atOnce: 3, busyMsPerMinute: 60_000 };

/** Whoever asks: what they present, by its hash, where they ask from and whose it turns out to be. */
interface Who {
  readonly secretHash: string | undefined;
  readonly address: string | undefined;
  readonly credential: Credential | undefined;
}
const ALICE: Who = {
  secretHash: "hash-of-alice",
  address: "203.0.113.5",
  credential: { kind: "session", id: "session-of-alice" },
};
const BOB: Who = {
  secretHash: "hash-of-bob",
  address: "203.0.113.6",
  credential: { kind: "token", id: "token-of-bob" },
};
/** Somebody who presents what the console does not know. */
const stranger = (secretHash: string | undefined, address: string | undefined): Who => ({
  secretHash,
  address,
  credential: undefined,
});

function protectionOf(protect: Protect) {
  let at = Date.UTC(2031, 0, 1);
  const lines: { readonly fields: unknown; readonly words: string }[] = [];
  const logger = {
    warn: (fields: unknown, words: string) => lines.push({ fields, words }),
  } as unknown as Logger;
  const protection = new Protection({ protect, clock: { now: () => new Date(at) }, logger });
  /** Asks and is answered at once: 0 when let in, or the seconds a refusal names. */
  const ask = (who: Who, asked: Asked = READ): number => {
    const held = protection.admit(who, asked);
    if ("retryAfter" in held) {
      return held.retryAfter;
    }
    held.done(who.credential);
    return 0;
  };
  /** How many of `n` such requests are let in. */
  const through = (who: Who, n: number, asked: Asked = READ): number =>
    Array.from({ length: n }, () => ask(who, asked)).filter((wait) => wait === 0).length;
  return {
    protection,
    lines,
    ask,
    through,
    pass: (ms: number) => {
      at += ms;
    },
  };
}

describe("the points of a minute", () => {
  it("lets a burst through, then as many as come back with the time", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, credential: EVEN });
    expect(through(ALICE, 10)).toBe(10);
    // The next waits for one point, which is a second away.
    expect(ask(ALICE)).toBe(1);
    pass(999);
    expect(ask(ALICE)).toBe(1);
    pass(1);
    expect(ask(ALICE)).toBe(0);
    expect(ask(ALICE)).toBe(1);
    // A pause brings the burst back, and no more than the burst.
    pass(600_000);
    expect(through(ALICE, 30)).toBe(10);
  });

  it("takes five for a write and twenty for a heavy route, and says how long that is away", () => {
    const roomy = { pointsPerMinute: 60, burst: 40, atOnce: 3, busyMsPerMinute: 60_000 };
    const { ask, through, pass } = protectionOf({ ...roomy, credential: roomy });
    expect(ask(BOB, HEAVY)).toBe(0);
    expect(ask(BOB, WRITE)).toBe(0);
    // Twenty-five are gone of forty.
    expect(through(BOB, 40)).toBe(15);
    expect(ask(BOB, WRITE)).toBe(5);
    expect(ask(BOB, HEAVY)).toBe(20);
    pass(5000);
    expect(ask(BOB, WRITE)).toBe(0);
  });

  it("asks of a request that costs more than the burst all the burst, and no more", () => {
    const { ask, pass } = protectionOf({ ...EVEN, credential: EVEN });
    expect(ask(ALICE, HEAVY)).toBe(0);
    expect(ask(ALICE, HEAVY)).toBe(10);
    pass(10_000);
    expect(ask(ALICE, HEAVY)).toBe(0);
  });

  it("goes on giving points back where the machine's clock was set back", () => {
    const { ask, through, pass, lines } = protectionOf({ ...EVEN, credential: EVEN });
    // A step within the minute a credential is remembered for.
    expect(through(ALICE, 20)).toBe(10);
    expect(lines).toHaveLength(1);
    pass(-30_000);
    expect(ask(ALICE)).toBe(1);
    pass(5000);
    expect(through(ALICE, 20)).toBe(5);
    expect(lines).toHaveLength(1);
    // And one of an hour, for whoever is counted by the address and never remembered.
    const nobody = stranger(undefined, "203.0.113.9");
    expect(through(nobody, 20)).toBe(10);
    pass(-3_600_000);
    expect(ask(nobody)).toBe(1);
    pass(5000);
    expect(through(nobody, 20)).toBe(5);
    // And the refusals are said again, as of a minute that began anew.
    expect(lines).toHaveLength(2);
  });

  it("never names a wait longer than an hour", () => {
    const { ask } = protectionOf({
      pointsPerMinute: 1,
      burst: 600,
      atOnce: 3,
      busyMsPerMinute: 60_000,
      credential: { pointsPerMinute: 1, burst: 600, atOnce: 3, busyMsPerMinute: 60_000 },
    });
    expect(ask(ALICE, { cost: 600, pointsOnly: false, byAddress: false })).toBe(0);
    expect(ask(ALICE, { cost: 600, pointsOnly: false, byAddress: false })).toBe(
      MAX_RETRY_AFTER_SECONDS,
    );
  });
});

describe("the requests in flight", () => {
  it("are as many as the set says, and one more is asked again in a second", () => {
    const { protection } = protectionOf({ ...EVEN, credential: { ...EVEN, atOnce: 2 } });
    const first = protection.admit(ALICE, READ);
    const second = protection.admit(ALICE, READ);
    expect(protection.admit(ALICE, READ)).toEqual({ retryAfter: 1 });
    if ("retryAfter" in first || "retryAfter" in second) {
      throw new Error("the first two were refused");
    }
    first.done(ALICE.credential);
    const third = protection.admit(ALICE, READ);
    expect("retryAfter" in third).toBe(false);
  });

  it("do not count a read that waits for somebody by design", () => {
    const { protection } = protectionOf({ ...EVEN, credential: { ...EVEN, atOnce: 1 } });
    const waits: Asked = { cost: 1, pointsOnly: true, byAddress: false };
    for (let n = 0; n < 5; n += 1) {
      expect("retryAfter" in protection.admit(ALICE, waits)).toBe(false);
    }
    expect("retryAfter" in protection.admit(ALICE, READ)).toBe(false);
    expect(protection.admit(ALICE, READ)).toEqual({ retryAfter: 1 });
  });
});

describe("the time of answering", () => {
  const SLOW = { ...EVEN, busyMsPerMinute: 1000 };

  it("is owed by whoever took it, and nothing more is let in until it is paid back", () => {
    const { protection, ask, pass } = protectionOf({ ...SLOW, credential: SLOW });
    const held = protection.admit(ALICE, READ);
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(1500);
    held.done(ALICE.credential);
    // Half a second is owed beyond the second a minute gives: thirty seconds of the minute.
    expect(ask(ALICE)).toBe(31);
    pass(30_000);
    expect(ask(ALICE)).toBe(1);
    pass(1000);
    expect(ask(ALICE)).toBe(0);
  });

  it("is never owed for longer than a minute's worth, however long one answer took", () => {
    const { protection, ask, pass } = protectionOf({ ...SLOW, credential: SLOW });
    const held = protection.admit(ALICE, READ);
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(3_600_000);
    held.done(ALICE.credential);
    expect(ask(ALICE)).toBe(61);
    pass(40_000);
    expect(ask(ALICE)).toBe(21);
    pass(21_000);
    expect(ask(ALICE)).toBe(0);
    expect(ask(ALICE)).toBe(0);
  });

  it("is not counted of a read that waits for somebody by design", () => {
    const { protection, ask, pass } = protectionOf({ ...SLOW, credential: SLOW });
    const held = protection.admit(ALICE, { cost: 1, pointsOnly: true, byAddress: false });
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(50_000);
    held.done(ALICE.credential);
    expect(ask(ALICE)).toBe(0);
  });
});

describe("a credential and its workspace", () => {
  it("are held apart: one credential's bound is its own, and the workspace's is everybody's", () => {
    const { through, ask } = protectionOf({ ...EVEN, credential: { ...EVEN, burst: 6 } });
    // Alice takes her six, and is refused on her own.
    expect(through(ALICE, 8)).toBe(6);
    // Bob has six of his own, and the workspace four left of its ten.
    expect(through(BOB, 8)).toBe(4);
    expect(ask(BOB)).toBe(1);
    expect(ask(ALICE)).toBe(1);
  });

  it("hold each credential to half of the workspace's figures where the set says none", () => {
    const { through } = protectionOf({
      pointsPerMinute: 60,
      burst: 9,
      atOnce: 3,
      busyMsPerMinute: 60_000,
    });
    // Half of nine, rounded up.
    expect(through(ALICE, 9)).toBe(5);
    expect(through(BOB, 9)).toBe(4);
  });

  it("count a credential as itself from its first request on", () => {
    const { protection, ask, through } = protectionOf({ ...EVEN, credential: EVEN });
    // The first is let in by the address, since nobody knows yet whose the session is; its
    // point is the session's and the workspace's once the route found that out.
    expect(ask(ALICE)).toBe(0);
    expect(through(ALICE, 20)).toBe(9);
    // The address was given its point back: somebody else there has all of theirs.
    expect(through(stranger(undefined, ALICE.address), 20)).toBe(10);
    expect(protection.held.known).toBe(1);
  });

  it("forget whose a credential is a minute after a request last found it so", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, credential: EVEN });
    expect(ask(ALICE)).toBe(0);
    pass(61_000);
    // The session ended meanwhile: what presents it is nobody's, and is counted by its address.
    const ended = stranger(ALICE.secretHash, ALICE.address);
    expect(through(ended, 20)).toBe(10);
    // Nothing of that was the workspace's: a member has all of theirs.
    expect(through(BOB, 20)).toBe(10);
  });
});

describe("what presents no credential the console knows", () => {
  it("is counted by its address, whatever it presents, and never against the workspace", () => {
    const { through } = protectionOf({ ...EVEN, credential: EVEN });
    // A secret made up for every request, from one address: one meter, the address's.
    let made = 0;
    for (let n = 0; n < 30; n += 1) {
      made += through(stranger(`made-up-${n}`, "198.51.100.9"), 1);
    }
    expect(made).toBe(10);
    // Another address has its own, and a member has all of theirs.
    expect(through(stranger(undefined, "198.51.100.10"), 20)).toBe(10);
    expect(through(ALICE, 20)).toBe(10);
  });

  it("counts the addresses of one network of the newer kind as one, since one client holds them all", () => {
    const { through } = protectionOf({ ...EVEN, credential: EVEN });
    let made = 0;
    for (let n = 0; n < 30; n += 1) {
      made += through(stranger(undefined, `2001:db8:1:2::${n.toString(16)}`), 1);
    }
    expect(made).toBe(10);
    expect(through(stranger(undefined, "2001:db8:1:3::1"), 20)).toBe(10);
  });

  it("counts what is asked before sign-in by the address, of a member too", () => {
    const { ask, through } = protectionOf({ ...EVEN, credential: EVEN });
    expect(ask(ALICE)).toBe(0);
    const before: Asked = { cost: 1, pointsOnly: false, byAddress: true };
    expect(through(ALICE, 20, before)).toBe(10);
    // Alice's own and the workspace's stand as they stood: nine more of her ten.
    expect(through(ALICE, 20)).toBe(9);
  });

  it("counts a request that has no address with the others that have none", () => {
    const { through } = protectionOf({ ...EVEN, credential: EVEN });
    expect(through(stranger(undefined, undefined), 20)).toBe(10);
    expect(through(stranger("made-up", undefined), 20)).toBe(0);
  });
});

describe("what it keeps and what it writes", () => {
  it("forgets a meter that stands as a new one would", () => {
    const { protection, through, pass } = protectionOf({ ...EVEN, credential: EVEN });
    for (let n = 0; n < 50; n += 1) {
      through(stranger(undefined, `198.51.100.${n}`), 3);
    }
    expect(protection.held.meters).toBe(50);
    pass(120_000);
    through(ALICE, 1);
    // Alice's address, which got its point back, and her session.
    expect(protection.held.meters).toBe(2);
  });

  it("writes one line a minute however many it refuses, with a count and nobody in it", () => {
    const { lines, through, pass } = protectionOf({ ...EVEN, credential: EVEN });
    expect(through(ALICE, 500)).toBe(10);
    expect(through(stranger("made-up", "198.51.100.9"), 500)).toBe(10);
    expect(lines).toHaveLength(1);
    pass(60_000);
    expect(through(ALICE, 500)).toBe(10);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.fields).toEqual({
      // What the first minute refused after its line was written, and the first of the second.
      refused: { workspace: 0, credential: 490, address: 490 },
    });
    const written = JSON.stringify(lines);
    for (const never of [ALICE.secretHash, ALICE.address, ALICE.credential?.id, "made-up"]) {
      expect(written).not.toContain(never);
    }
    expect(written).toContain("request.limited");
  });
});
