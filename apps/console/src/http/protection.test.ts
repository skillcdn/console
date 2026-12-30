import { describe, expect, it } from "vitest";
import type { Protect } from "../config/limit-sets.js";
import type { Logger } from "../logger.js";
import type { Asked } from "./points.js";
import { MAX_ADDRESSES, MAX_RETRY_AFTER_SECONDS, Protection } from "./protection.js";

// What a workspace's `protect` lets through of one process (ADR-0366), by a clock the test
// moves: the points and the burst, the requests in flight, the time of answering, a member and
// the workspace kept apart, whoever is no member counted by their address, and what is logged.

const READ: Asked = { cost: 1, pointsOnly: false, byAddress: false, forAnybody: false };
const WRITE: Asked = { cost: 5, pointsOnly: false, byAddress: false, forAnybody: false };
const HEAVY: Asked = { cost: 20, pointsOnly: false, byAddress: false, forAnybody: false };
/** A file of the pages, which no route looks for anybody for. */
const FILE: Asked = { cost: 1, pointsOnly: true, byAddress: false, forAnybody: true };

/** A point a second, ten at once, for the workspace and for each member alike. */
const EVEN = { pointsPerMinute: 60, burst: 10, atOnce: 3, busyMsPerMinute: 60_000 };

/**
 * Whoever asks: what they present, by its hash, where they ask from and the member a route finds
 * them to be, `null` for nobody and nothing where no route looks.
 */
interface Who {
  readonly secretHash: string | undefined;
  readonly address: string | undefined;
  readonly member: string | null | undefined;
}
const ALICE: Who = {
  secretHash: "hash-of-alice",
  address: "203.0.113.5",
  member: "id-of-alice",
};
const BOB: Who = {
  secretHash: "hash-of-bob",
  address: "203.0.113.6",
  member: "id-of-bob",
};
const CAROL: Who = {
  secretHash: "hash-of-carol",
  address: "203.0.113.7",
  member: "id-of-carol",
};
/** The same member with another of their secrets, a session or a token. */
const another = (who: Who, n: number): Who => ({ ...who, secretHash: `${who.secretHash}-${n}` });
/** Somebody who presents what the console does not know. */
const stranger = (secretHash: string | undefined, address: string | undefined): Who => ({
  secretHash,
  address,
  member: null,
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
    held.done(who.member);
    held.gone();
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
    const { ask, through, pass } = protectionOf({ ...EVEN, member: EVEN });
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
    const { ask, through, pass } = protectionOf({ ...roomy, member: roomy });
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
    const { ask, pass } = protectionOf({ ...EVEN, member: EVEN });
    expect(ask(ALICE, HEAVY)).toBe(0);
    expect(ask(ALICE, HEAVY)).toBe(10);
    pass(10_000);
    expect(ask(ALICE, HEAVY)).toBe(0);
  });

  it("goes on giving points back where the machine's clock was set back", () => {
    const { ask, through, pass, lines } = protectionOf({ ...EVEN, member: EVEN });
    // A step within the day a secret is remembered for.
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
      member: { pointsPerMinute: 1, burst: 600, atOnce: 3, busyMsPerMinute: 60_000 },
    });
    expect(ask(ALICE, { cost: 600, pointsOnly: false, byAddress: false, forAnybody: false })).toBe(
      0,
    );
    expect(ask(ALICE, { cost: 600, pointsOnly: false, byAddress: false, forAnybody: false })).toBe(
      MAX_RETRY_AFTER_SECONDS,
    );
  });
});

describe("the requests in flight", () => {
  it("are as many as the set says, and one more is asked again in a second", () => {
    const { protection } = protectionOf({ ...EVEN, member: { ...EVEN, atOnce: 2 } });
    const first = protection.admit(ALICE, READ);
    const second = protection.admit(ALICE, READ);
    expect(protection.admit(ALICE, READ)).toEqual({ retryAfter: 1 });
    if ("retryAfter" in first || "retryAfter" in second) {
      throw new Error("the first two were refused");
    }
    first.done(ALICE.member);
    first.gone();
    const third = protection.admit(ALICE, READ);
    expect("retryAfter" in third).toBe(false);
  });

  it("are those whose answers are not taken yet, however long ago they were made", () => {
    const { protection, ask, pass } = protectionOf({ ...EVEN, member: { ...EVEN, atOnce: 2 } });
    const unread = [protection.admit(ALICE, READ), protection.admit(ALICE, READ)];
    for (const held of unread) {
      if ("retryAfter" in held) {
        throw new Error("one of the first two was refused");
      }
      held.done(ALICE.member);
    }
    pass(3_600_000);
    expect(ask(ALICE)).toBe(1);
    // Of the three the workspace has in flight, one is left for whoever else asks.
    expect([ask(BOB), ask(BOB)]).toEqual([0, 0]);
    const bobs = protection.admit(BOB, READ);
    expect([ask(CAROL), ask(CAROL)]).toEqual([0, 1]);
    for (const held of [...unread, bobs]) {
      if (!("retryAfter" in held)) {
        held.gone();
      }
    }
    expect([ask(ALICE), ask(CAROL)]).toEqual([0, 0]);
  });

  it("are the member's from when a route found them, by a secret and from an address nobody saw before, and no more of the workspace's than one member may have", () => {
    const { protection, ask } = protectionOf({ ...EVEN, member: { ...EVEN, atOnce: 2 } });
    for (let n = 0; n < 6; n += 1) {
      const held = protection.admit({ ...another(ALICE, n), address: `198.51.100.${n}` }, READ);
      if ("retryAfter" in held) {
        throw new Error("the first request of a secret was refused");
      }
      held.done(ALICE.member);
    }
    expect(ask(another(ALICE, 0))).toBe(1);
    expect([ask(BOB), ask(BOB)]).toEqual([0, 0]);
  });

  it("are none of the workspace's once a route found that what is presented is nobody's any more", () => {
    const { protection, ask } = protectionOf({ ...EVEN, member: { ...EVEN, atOnce: 2 } });
    expect(ask(ALICE)).toBe(0);
    for (let n = 0; n < 2; n += 1) {
      const held = protection.admit(ALICE, READ);
      if ("retryAfter" in held) {
        throw new Error("a member was refused");
      }
      held.done(null);
    }
    expect([ask(BOB), ask(BOB)]).toEqual([0, 0]);
    protection.admit(BOB, READ);
    protection.admit(BOB, READ);
    expect([ask(CAROL), ask(CAROL)]).toEqual([0, 0]);
  });

  it("are none of a page's files, of which ten times as many may be on their way to one who asks", () => {
    const wide = { pointsPerMinute: 6000, burst: 6000, atOnce: 4, busyMsPerMinute: 60_000 };
    const { protection, ask, pass } = protectionOf({ ...wide, member: { ...wide, atOnce: 2 } });
    const files = Array.from({ length: 20 }, () => protection.admit(ALICE, FILE));
    for (const held of files) {
      if ("retryAfter" in held) {
        throw new Error("one of a page's files was refused");
      }
      held.done(undefined);
    }
    pass(3_600_000);
    expect(ask(ALICE, FILE)).toBe(1);
    expect(ask(ALICE)).toBe(0);
    expect(ask(BOB, FILE)).toBe(0);
    const [first] = files;
    if (first !== undefined && !("retryAfter" in first)) {
      first.gone();
    }
    expect(ask(another(ALICE, 1), FILE)).toBe(0);
  });

  it("do not count a read that waits for somebody by design", () => {
    const { protection } = protectionOf({ ...EVEN, member: { ...EVEN, atOnce: 1 } });
    const waits: Asked = { cost: 1, pointsOnly: true, byAddress: false, forAnybody: false };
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
    const { protection, ask, pass } = protectionOf({ ...SLOW, member: SLOW });
    const held = protection.admit(ALICE, READ);
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(1500);
    held.done(ALICE.member);
    held.gone();
    // Half a second is owed beyond the second a minute gives: thirty seconds of the minute.
    expect(ask(ALICE)).toBe(31);
    pass(30_000);
    expect(ask(ALICE)).toBe(1);
    pass(1000);
    expect(ask(ALICE)).toBe(0);
  });

  it("is never owed for longer than a minute's worth, however long one answer took", () => {
    const { protection, ask, pass } = protectionOf({ ...SLOW, member: SLOW });
    const held = protection.admit(ALICE, READ);
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(3_600_000);
    held.done(ALICE.member);
    held.gone();
    expect(ask(ALICE)).toBe(61);
    pass(40_000);
    expect(ask(ALICE)).toBe(21);
    pass(21_000);
    expect(ask(ALICE)).toBe(0);
    expect(ask(ALICE)).toBe(0);
  });

  it("is not counted of a read that waits for somebody by design", () => {
    const { protection, ask, pass } = protectionOf({ ...SLOW, member: SLOW });
    const held = protection.admit(ALICE, {
      cost: 1,
      pointsOnly: true,
      byAddress: false,
      forAnybody: false,
    });
    if ("retryAfter" in held) {
      throw new Error("the first was refused");
    }
    pass(50_000);
    held.done(ALICE.member);
    held.gone();
    expect(ask(ALICE)).toBe(0);
  });
});

describe("a member and their workspace", () => {
  it("are held apart: one member's bound is their own, and the workspace's is everybody's", () => {
    const { through, ask } = protectionOf({ ...EVEN, member: { ...EVEN, burst: 6 } });
    // Alice takes her six, and is refused on her own.
    expect(through(ALICE, 8)).toBe(6);
    // Bob has six of his own, and the workspace four left of its ten.
    expect(through(BOB, 8)).toBe(4);
    expect(ask(BOB)).toBe(1);
    expect(ask(ALICE)).toBe(1);
  });

  it("hold a member to one share, by however many sessions and tokens", () => {
    const { through, ask, pass } = protectionOf({ ...EVEN, member: { ...EVEN, burst: 4 } });
    const theirs = Array.from({ length: 25 }, (_, n) => another(ALICE, n));
    // Four of hers with the first. Each of the others is let in once, before the console knows
    // whose it is, and that is a debt of hers.
    expect(theirs.map((one) => through(one, 8))).toEqual([4, ...Array(24).fill(1)]);
    expect(theirs.map((one) => through(one, 8))).toEqual(Array(25).fill(0));
    // Of the ten of the workspace her four are gone, and half of the six she never had.
    expect(through(BOB, 8)).toBe(3);
    // A minute and more later she has four again, and not four for each.
    pass(120_000);
    expect(theirs.map((one) => ask(one)).filter((wait) => wait === 0)).toHaveLength(4);
    expect(through(BOB, 8)).toBe(4);
  });

  it("count nothing of the workspace's for a file of the pages, and refuse none for what others took", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, member: { ...EVEN, burst: 6 } });
    expect(ask(ALICE)).toBe(0);
    expect(ask(BOB)).toBe(0);
    pass(60_000);
    // Six files are Alice's six points, and none of the ten.
    expect(through({ ...ALICE, member: undefined }, 8, FILE)).toBe(6);
    const carol: Who = { ...another(BOB, 1), member: "id-of-carol" };
    expect(through(BOB, 8)).toBe(6);
    expect(through(carol, 8)).toBe(4);
    // The workspace has nothing left: what is asked of it waits, and a page still opens.
    const dave: Who = { ...another(BOB, 2), member: "id-of-dave" };
    expect(ask(dave)).toBe(0);
    expect(ask(dave)).toBe(2);
    expect(through({ ...dave, member: undefined }, 8, FILE)).toBe(5);
  });

  it("give the workspace back what was taken for a secret no route found a member in", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, member: { ...EVEN, burst: 9 } });
    expect(ask(ALICE)).toBe(0);
    pass(60_000);
    // Alice was let go meanwhile, and asks for what no route looks for anybody for.
    const out: Who = { ...ALICE, member: undefined };
    expect(through(out, 20, WRITE)).toBe(1);
    expect(through(out, 20)).toBe(4);
    // The nine points are hers alone, and none of the ten that Bob has his nine of.
    expect(through(BOB, 20)).toBe(9);
  });

  it("ask nothing of the workspace for a secret no route found a member in for a while, until one does", () => {
    const { protection, ask, through, pass } = protectionOf({
      ...EVEN,
      member: { ...EVEN, burst: 9 },
    });
    expect(ask(ALICE)).toBe(0);
    pass(300_001);
    // As many bodies on their way as the workspace answers at once, of a secret that may be
    // nobody's by now.
    const slow = Array.from({ length: 3 }, () => protection.admit(ALICE, READ));
    expect(slow.filter((held) => "retryAfter" in held)).toEqual([]);
    expect(protection.admit(ALICE, READ)).toEqual({ retryAfter: 1 });
    expect(through(BOB, 2)).toBe(2);
    // The route found her: what they cost is the workspace's too, and it is asked from here on.
    for (const held of slow) {
      if (!("retryAfter" in held)) {
        held.done(ALICE.member);
        held.gone();
      }
    }
    expect(through(BOB, 20)).toBe(5);
    expect(ask(ALICE)).toBe(1);
  });

  it("hold each member to half of the workspace's figures where the set says none", () => {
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

  it("count a member as themselves from their first request on", () => {
    const { protection, ask, through } = protectionOf({ ...EVEN, member: EVEN });
    // The first is let in by the address, since nobody knows yet whose the session is; its
    // point is Alice's and the workspace's once the route found that out.
    expect(ask(ALICE)).toBe(0);
    expect(through(ALICE, 20)).toBe(9);
    // The address was given its point back: somebody else there has all of theirs.
    expect(through(stranger(undefined, ALICE.address), 20)).toBe(10);
    expect(protection.held.known).toBe(1);
  });

  it("know whose a secret is for a day after a request last found it so, and no longer", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    // Somebody else has taken all there is at Alice's address.
    const wild = stranger(undefined, ALICE.address);
    expect(ask(ALICE)).toBe(0);
    pass(86_400_000);
    expect(through(wild, 20)).toBe(10);
    expect(ask(ALICE)).toBe(0);
    pass(86_400_001);
    expect(through(wild, 20)).toBe(10);
    expect(ask(ALICE)).toBe(1);
  });

  it("open a page of a member's after a night, whoever is wild at their address", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    expect(ask(ALICE)).toBe(0);
    pass(12 * 3_600_000);
    expect(through(stranger(undefined, ALICE.address), 20)).toBe(10);
    expect(through({ ...ALICE, member: undefined }, 8, FILE)).toBe(8);
    expect(ask(ALICE)).toBe(0);
  });

  it("forget whose it is with the request that finds it nobody's", () => {
    const { ask, through } = protectionOf({ ...EVEN, member: EVEN });
    expect(ask(ALICE)).toBe(0);
    // The session ended meanwhile: what presents it is nobody's, and is counted by its address.
    const ended = stranger(ALICE.secretHash, ALICE.address);
    expect(ask(ended)).toBe(0);
    expect(through(ended, 20)).toBe(10);
    // Only the one a route found to be Alice's was the workspace's.
    expect(through(BOB, 20)).toBe(9);
  });

  it("share a member's debt only as far as leaves the others a part, points and time alike", () => {
    const { protection, ask, through, pass } = protectionOf({
      pointsPerMinute: 60,
      burst: 10,
      atOnce: 100,
      busyMsPerMinute: 10_000,
      member: { pointsPerMinute: 60, burst: 4, atOnce: 100, busyMsPerMinute: 4000 },
    });
    // Forty requests of Alice's at once, each from a network where nobody knows her yet, and
    // each a minute on its way: a hundred and sixty points and forty minutes of answering.
    const sent = Array.from({ length: 40 }, (_, n) =>
      Array.from({ length: 4 }, () =>
        protection.admit({ secretHash: ALICE.secretHash, address: `2001:db8:1:${n}::1` }, READ),
      ),
    ).flat();
    pass(60_000);
    for (const held of sent) {
      if ("retryAfter" in held) {
        throw new Error("one was refused at an address of its own");
      }
      held.done(ALICE.member);
      held.gone();
    }
    // Hers is a debt of a burst, and of a minute's time; the workspace has what lies between
    // hers and its own, halved: three points of ten, and three seconds of ten.
    expect(ask(ALICE)).toBeGreaterThan(60);
    expect(through(BOB, 20)).toBe(3);
  });

  it("take of the workspace no more than the member's own burst for one request", () => {
    const { ask, through, pass } = protectionOf({ ...EVEN, member: { ...EVEN, burst: 6 } });
    expect(ask(ALICE)).toBe(0);
    pass(1000);
    // Twenty points of a route, of which a member's whole burst is asked and no more: six of
    // hers, and six of the workspace's ten.
    expect(ask(ALICE, HEAVY)).toBe(0);
    expect(through(BOB, 20)).toBe(4);
  });
});

describe("what presents nothing the console knows", () => {
  it("is counted by its address, whatever it presents, and never against the workspace", () => {
    const { through } = protectionOf({ ...EVEN, member: EVEN });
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
    const { through } = protectionOf({ ...EVEN, member: EVEN });
    let made = 0;
    for (let n = 0; n < 30; n += 1) {
      made += through(stranger(undefined, `2001:db8:1:2::${n.toString(16)}`), 1);
    }
    expect(made).toBe(10);
    expect(through(stranger(undefined, "2001:db8:1:3::1"), 20)).toBe(10);
  });

  it("counts a secret found to be nobody's apart from the rest of its address", () => {
    const { ask, through } = protectionOf({ ...EVEN, member: EVEN });
    const takenBack = stranger("hash-of-a-token-taken-back", ALICE.address);
    expect(ask(takenBack)).toBe(0);
    // From the second on it is known to be nobody's: ten of its own, and nobody else's.
    expect(through(takenBack, 500)).toBe(10);
    expect(through(stranger(undefined, ALICE.address), 20)).toBe(9);
  });

  it("gives the address that comes once as many are counted as may be a meter of its own, and forgets the one last seen the longest ago", () => {
    const { protection, ask, through } = protectionOf({ ...EVEN, member: EVEN });
    const at = (n: number) =>
      stranger(undefined, `2001:db8:${n >> 16}:${(n % 65_536).toString(16)}::1`);
    expect(through(at(0), 20)).toBe(10);
    expect(through(at(1), 20)).toBe(10);
    for (let n = 2; n < MAX_ADDRESSES; n += 1) {
      ask(at(n));
    }
    expect(protection.held.meters).toBe(MAX_ADDRESSES);
    // The first is seen again, so that the second is the one unseen the longest.
    expect(ask(at(0))).toBe(1);
    expect(through(at(MAX_ADDRESSES), 20)).toBe(10);
    expect(protection.held.meters).toBe(MAX_ADDRESSES);
    expect(ask(at(0))).toBe(1);
    expect(through(at(1), 20)).toBe(10);
  });

  it("counts what is asked before sign-in by the address, of a member too", () => {
    const { ask, through } = protectionOf({ ...EVEN, member: EVEN });
    expect(ask(ALICE)).toBe(0);
    const before: Asked = { cost: 1, pointsOnly: false, byAddress: true, forAnybody: false };
    expect(through(ALICE, 20, before)).toBe(10);
    // Alice's own and the workspace's stand as they stood: nine more of her ten.
    expect(through(ALICE, 20)).toBe(9);
  });

  it("counts a request that has no address with the others that have none", () => {
    const { through } = protectionOf({ ...EVEN, member: EVEN });
    expect(through(stranger(undefined, undefined), 20)).toBe(10);
    expect(through(stranger("made-up", undefined), 20)).toBe(0);
  });
});

describe("what it keeps and what it writes", () => {
  it("forgets a meter that stands as a new one would", () => {
    const { protection, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    for (let n = 0; n < 50; n += 1) {
      through(stranger(undefined, `198.51.100.${n}`), 3);
    }
    expect(protection.held.meters).toBe(50);
    pass(120_000);
    through(ALICE, 1);
    // Alice's address, which got its point back, and her own.
    expect(protection.held.meters).toBe(2);
  });

  it("forgets whose a secret is a day after a route last found it so", () => {
    const { protection, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    for (let n = 0; n < 50; n += 1) {
      through(another(ALICE, n), 1);
    }
    expect(protection.held.known).toBe(50);
    pass(86_400_000);
    through(BOB, 1);
    expect(protection.held.known).toBe(51);
    pass(60_000);
    protection.look();
    expect(protection.held.known).toBe(1);
  });

  it("writes one line a minute however many it refuses, with a count and nobody in it", () => {
    const { lines, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    expect(through(ALICE, 500)).toBe(10);
    expect(through(stranger(undefined, "198.51.100.9"), 500)).toBe(10);
    expect(through(stranger("made-up", "198.51.100.10"), 1)).toBe(1);
    expect(lines).toHaveLength(1);
    pass(60_000);
    expect(through(ALICE, 500)).toBe(10);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.fields).toEqual({
      // What the first minute refused after its line was written, which said one.
      refused: { workspace: 0, member: 489, address: 490 },
    });
    const written = JSON.stringify(lines);
    for (const never of [ALICE.secretHash, ALICE.address, ALICE.member, "made-up"]) {
      expect(written).not.toContain(never);
    }
    expect(written).toContain("request.limited");
  });

  it("says the whole of a flood that ended with the next request of any kind, a probe among them", () => {
    const { protection, lines, through, pass } = protectionOf({ ...EVEN, member: EVEN });
    expect(through(stranger(undefined, "198.51.100.9"), 3000)).toBe(10);
    pass(59_999);
    protection.look();
    expect(lines).toHaveLength(1);
    pass(1);
    protection.look();
    expect(lines.map((line) => line.fields)).toEqual([
      { refused: { workspace: 0, member: 0, address: 1 } },
      { refused: { workspace: 0, member: 0, address: 2989 } },
    ]);
    // And nothing is said of a minute in which nothing was refused.
    pass(3_600_000);
    protection.look();
    expect(lines).toHaveLength(2);
  });
});
