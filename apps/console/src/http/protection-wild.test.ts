import { describe, expect, it } from "vitest";
import { eachOf, type Protect } from "../config/limit-sets.js";
import type { Logger } from "../logger.js";
import type { Asked } from "./points.js";
import { type Admitted, MAX_ADDRESSES, Protection } from "./protection.js";

// What a workspace is promised of `protect` (ADR-0366), each played for an hour of the test's
// clock with somebody wild beside somebody calm: nobody without a sign-in, and no single member,
// takes the answering away from the others, by however many sessions, tokens and addresses; and
// nobody who was a member once.

const HOUR_MS = 3_600_000;

const READ: Asked = { cost: 1, pointsOnly: false, byAddress: false, forAnybody: false };
const WRITE: Asked = { cost: 5, pointsOnly: false, byAddress: false, forAnybody: false };
const HEAVY: Asked = { cost: 20, pointsOnly: false, byAddress: false, forAnybody: false };
/** A file of the pages, which no route looks for anybody for. */
const FILE: Asked = { cost: 1, pointsOnly: true, byAddress: false, forAnybody: true };
const SIGN_IN: Asked = { cost: 1, pointsOnly: false, byAddress: true, forAnybody: false };

/** The figures of the example in `deploy/README.md`, and the same with a member's left to be half. */
const SAID: Protect = {
  pointsPerMinute: 6000,
  burst: 6000,
  atOnce: 60,
  busyMsPerMinute: 120_000,
  member: { pointsPerMinute: 2000, burst: 2000, atOnce: 30, busyMsPerMinute: 40_000 },
};
const HALVES: Protect = { ...SAID, member: undefined };
const SETS = [
  { name: "a member's figures said", protect: SAID },
  { name: "a member's figures left to be half", protect: HALVES },
];

interface Who {
  readonly secretHash: string | undefined;
  readonly address: string;
  /** The member it is; `null` where a route looks and it is nobody, nothing where none looks. */
  readonly member: string | null | undefined;
}
/** A member with one of their secrets, a session or a token. */
const member = (name: string, address: string, secret = 0): Who => ({
  secretHash: `hash-${secret}-of-${name}`,
  address,
  member: `id-of-${name}`,
});
const nobody = (address: string): Who => ({ secretHash: undefined, address, member: undefined });
/** An address in the nth network of 64 bits of one of 48, which one client may hold whole. */
const network = (n: number): string => `2001:db8:77:${(n % 65_536).toString(16)}::1`;

function anHour(protect: Protect) {
  const from = Date.UTC(2031, 0, 1);
  let at = from;
  const protection = new Protection({
    protect,
    clock: { now: () => new Date(at) },
    logger: { warn: () => undefined } as unknown as Logger,
  });
  const refused: string[] = [];
  /** Lets a request in and leaves it unanswered, or answers nothing where it is refused. */
  const begin = (who: Who, asked: Asked): Admitted | undefined => {
    const held = protection.admit(who, asked);
    return "retryAfter" in held ? undefined : held;
  };
  return {
    begin,
    /** Asks and is answered at once: whether it was let in. */
    ask: (who: Who, asked: Asked = READ): boolean => {
      const held = begin(who, asked);
      held?.done(who.member);
      held?.gone();
      return held !== undefined;
    },
    /** Asks as somebody calm does, who is to be let in whatever goes on: written down where not. */
    calmly: (who: string, asks: Who, asked: Asked = READ): void => {
      const held = protection.admit(asks, asked);
      if ("retryAfter" in held) {
        refused.push(`${who} after ${(at - from) / 1000} s: wait ${held.retryAfter} s`);
        return;
      }
      held.done(asks.member);
      held.gone();
    },
    refused,
    pass: (ms: number) => {
      at += ms;
    },
    /** Whether an hour is over yet. */
    over: () => at - from >= HOUR_MS,
    /** How many seconds went by. */
    seconds: () => (at - from) / 1000,
  };
}

const BOB = member("bob", "203.0.113.6");

describe.each(SETS)("beside a member who takes all they can, with $name", ({ protect }) => {
  // A person makes as many tokens as they like, and signs in wherever they like.
  const SECRETS = [1, 3, 25];
  const mallorys = (secrets: number): readonly Who[] =>
    Array.from({ length: secrets }, (_, n) => member("mallory", "203.0.113.7", n));

  it.each(SECRETS)(
    "the others are answered while %i tokens of one ask all the points they get",
    (secrets) => {
      const { ask, calmly, refused, pass, over, seconds } = anHour(protect);
      calmly("bob", BOB);
      let through = 0;
      while (!over()) {
        for (const mallory of mallorys(secrets)) {
          while (ask(mallory, WRITE)) {
            through += 1;
          }
        }
        if (seconds() % 5 === 0) {
          calmly("bob", BOB, seconds() % 60 === 0 ? HEAVY : WRITE);
        }
        pass(1000);
      }
      expect(refused).toEqual([]);
      // What one member may ask in an hour, and no more for having more tokens.
      const most = eachOf(protect).pointsPerMinute / WRITE.cost;
      expect(through).toBeGreaterThan(59 * most);
      expect(through).toBeLessThan(62 * most);
    },
  );

  it.each(SECRETS)(
    "the others are answered while files on a slow line fill all that %i tokens of one may send at once",
    (secrets) => {
      const { begin, ask, calmly, refused, pass, over, seconds } = anHour(protect);
      calmly("bob", BOB);
      for (const mallory of mallorys(secrets)) {
        ask(mallory);
      }
      let open: { readonly ends: number; readonly held: Admitted }[] = [];
      let most = 0;
      while (!over()) {
        for (const one of open.filter(({ ends }) => ends <= seconds())) {
          // All of the two minutes was a wait for the sender.
          one.held.done("id-of-mallory", 120_000);
          one.held.gone();
        }
        open = open.filter(({ ends }) => ends > seconds());
        for (const mallory of mallorys(secrets)) {
          for (let held = begin(mallory, HEAVY); held !== undefined; held = begin(mallory, HEAVY)) {
            open.push({ ends: seconds() + 120, held });
          }
        }
        most = Math.max(most, open.length);
        calmly("bob", BOB, seconds() % 60 === 0 ? HEAVY : READ);
        pass(1000);
      }
      expect(refused).toEqual([]);
      expect(most).toBe(30);
    },
  );

  it.each(SECRETS)(
    "the others are answered while %i tokens of one leave every answer unread for as long as it stands",
    (secrets) => {
      const { begin, calmly, refused, pass, over, seconds } = anHour(protect);
      calmly("bob", BOB);
      let unread: { readonly ends: number; readonly held: Admitted }[] = [];
      let most = 0;
      while (!over()) {
        for (const one of unread.filter(({ ends }) => ends <= seconds())) {
          one.held.gone();
        }
        unread = unread.filter(({ ends }) => ends > seconds());
        for (const mallory of mallorys(secrets)) {
          for (let held = begin(mallory, READ); held !== undefined; held = begin(mallory, READ)) {
            held.done("id-of-mallory");
            unread.push({ ends: seconds() + 60, held });
          }
        }
        most = Math.max(most, unread.length);
        calmly("bob", BOB, seconds() % 60 === 0 ? HEAVY : READ);
        pass(1000);
      }
      expect(refused).toEqual([]);
      // What each token asks first is let in before anybody knows whose it is.
      expect(most).toBe(30 + secrets - 1);
    },
  );

  it("the others are answered while requests of ten seconds each fill the member's own share", () => {
    const { begin, calmly, refused, pass, over, seconds } = anHour(protect);
    const mallory = member("mallory", "203.0.113.7");
    calmly("bob", BOB);
    let open: { readonly ends: number; readonly held: Admitted }[] = [];
    let let_in = 0;
    let kept_out = 0;
    while (!over()) {
      for (const one of open.filter(({ ends }) => ends <= seconds())) {
        one.held.done(mallory.member);
        one.held.gone();
      }
      open = open.filter(({ ends }) => ends > seconds());
      for (let held = begin(mallory, READ); held !== undefined; held = begin(mallory, READ)) {
        open.push({ ends: seconds() + 10, held });
        let_in += 1;
      }
      kept_out += 1;
      if (seconds() % 5 === 0) {
        calmly("bob", BOB, seconds() % 60 === 0 ? HEAVY : READ);
      }
      pass(1000);
    }
    expect(refused).toEqual([]);
    // And the wild one was held back all the while, or nothing was shown.
    expect(let_in).toBeGreaterThan(60);
    expect(kept_out).toBeGreaterThan(3000);
  });

  it("the others are answered though its first requests came from a thousand networks at once", () => {
    const { begin, calmly, refused, pass, over, seconds } = anHour(protect);
    calmly("bob", BOB);
    const from = (n: number) => member("mallory", network(n));
    let open: Admitted[] = [];
    while (!over()) {
      if (seconds() % 10 === 0) {
        // Nobody knows yet whose the secret is while the first of them is not over.
        for (let n = 0; n < 1000; n += 1) {
          for (let held = begin(from(n), HEAVY); held !== undefined; held = begin(from(n), HEAVY)) {
            open.push(held);
          }
        }
      }
      pass(1000);
      for (const held of open) {
        held.done(from(0).member);
        held.gone();
      }
      open = [];
      calmly("bob", BOB, seconds() % 60 === 0 ? HEAVY : WRITE);
    }
    expect(refused).toEqual([]);
  });
});

describe("beside a stranger who holds a network of 48 bits", () => {
  it("members are answered after any pause, and people sign in from elsewhere", () => {
    const { begin, ask, calmly, refused, pass, over, seconds } = anHour(SAID);
    calmly("bob", BOB);
    // As many requests as addresses are counted at a time, each from a network of its own, and
    // none of them ever answered: no meter of theirs stands as a new one would.
    for (let n = 0; n < MAX_ADDRESSES; n += 1) {
      begin(nobody(network(n)), READ);
    }
    let n = MAX_ADDRESSES;
    let round = 0;
    while (!over()) {
      // And as many again as one member may ask in a minute, each from yet another.
      for (let more = 0; more < 2500; more += 1) {
        ask(nobody(network(n)));
        n += 1;
      }
      round += 1;
      if (round % 7 === 0) {
        calmly("bob, back after minutes", BOB);
      }
      const place = `203.0.113.${100 + (round % 100)}`;
      calmly("somebody who signs in", nobody(place), SIGN_IN);
      calmly("a member new here", member(`new-${round}`, place));
      pass(30_000);
    }
    expect(refused).toEqual([]);
    expect(seconds()).toBe(3600);
  });
});

describe("beside a token that was taken back, in a loop at the same address", () => {
  it("members there are answered after any pause, and people there sign in", () => {
    const { ask, calmly, refused, pass, over, seconds } = anHour(SAID);
    calmly("bob", BOB);
    const script = member("script", BOB.address);
    expect(ask(script)).toBe(true);
    const takenBack: Who = { ...script, member: null };
    let keptOut = 0;
    while (!over()) {
      for (let n = 0; n < 50; n += 1) {
        keptOut += ask(takenBack) ? 0 : 1;
      }
      if (seconds() % 90 === 0) {
        calmly("bob, back after a minute and a half", BOB);
      }
      if (seconds() % 600 === 0) {
        calmly("somebody who signs in", nobody(BOB.address), SIGN_IN);
        calmly("a member new here", member(`new-${seconds()}`, BOB.address));
      }
      pass(1000);
    }
    expect(refused).toEqual([]);
    expect(keptOut).toBeGreaterThan(50_000);
  });
});

describe.each(SETS)("beside three who were members once, with $name", ({ protect }) => {
  const DAY_MS = 24 * HOUR_MS;
  /** The three, by a secret each that the console knows, and asking for what looks for nobody. */
  const letGo = ["ann", "ben", "cem"].map((name, n) => member(name, `198.51.100.${n}`));
  const asks = letGo.map((one): Who => ({ ...one, member: undefined }));

  it.each([
    { what: "files of the pages", asked: FILE },
    { what: "what is not there", asked: WRITE },
  ])(
    "members are answered for all the day their secrets are remembered, whatever they ask of $what",
    ({ asked }) => {
      const { ask, calmly, refused, pass, seconds } = anHour(protect);
      calmly("bob", BOB);
      for (const one of letGo) {
        expect(ask(one)).toBe(true);
      }
      let through = 0;
      while (seconds() * 1000 < DAY_MS) {
        for (const one of asks) {
          while (ask(one, asked)) {
            through += 1;
          }
        }
        calmly("bob", BOB, WRITE);
        // Every second at first, while a route found them a moment ago, then every ten minutes.
        pass(seconds() < 600 ? 1000 : 600_000);
      }
      expect(refused).toEqual([]);
      expect(through).toBeGreaterThan(100_000);
    },
  );

  it.each([
    { what: "on their way", waited: 120_000 },
    { what: "being answered", waited: 0 },
  ])("members are answered while requests of theirs are two minutes $what", ({ waited }) => {
    const { begin, ask, calmly, refused, pass, over, seconds } = anHour(protect);
    calmly("bob", BOB);
    for (const one of letGo) {
      expect(ask(one)).toBe(true);
    }
    // From five minutes after a route last found them; until then they are who they were.
    pass(300_001);
    let open: { readonly ends: number; readonly held: Admitted }[] = [];
    let most = 0;
    while (!over()) {
      for (const one of open.filter(({ ends }) => ends <= seconds())) {
        one.held.done(undefined, waited);
        one.held.gone();
      }
      open = open.filter(({ ends }) => ends > seconds());
      for (const one of asks) {
        for (let held = begin(one, WRITE); held !== undefined; held = begin(one, WRITE)) {
          open.push({ ends: seconds() + 120, held });
        }
      }
      most = Math.max(most, open.length);
      calmly("bob", BOB);
      pass(1000);
    }
    expect(refused).toEqual([]);
    // More than the workspace has for everybody.
    expect(most).toBe(90);
  });
});
