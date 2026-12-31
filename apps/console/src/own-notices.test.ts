import { describe, expect, it } from "vitest";
import {
  type AccountKept,
  type DirectoryKept,
  type Found,
  type HostingKept,
  isOff,
  type Kept,
  keptAfter,
  noticeToCarry,
  type PluginKept,
  type Seen,
  saysIdle,
  seenOfAccount,
  seenOfBounds,
  seenOfDirectory,
  seenOfHosting,
  seenOfPlugin,
  settled,
} from "./own-notices.js";

const NOW = new Date("2026-12-14T03:00:00.000Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const at = (ms: number): Date => new Date(NOW.getTime() + ms);
const days = (count: number): Date => at(count * DAY);
const minutesAgo = (count: number): Date => at(-count * MINUTE);

const account = (over: Partial<AccountKept> = {}): AccountKept => ({
  id: "kite",
  state: "running",
  reason: "completed",
  stateAt: days(-1),
  stateUntil: null,
  heardAt: NOW,
  stopped: false,
  sources: [],
  usage: null,
  signInEndsAt: undefined,
  hosted: false,
  waits: null,
  hostedAt: null,
  resting: false,
  linked: undefined,
  environments: [],
  ...over,
});

/** How what is seen stands at the first look at it, with nothing kept from one before; or where one before saw it broken already. */
const first = (seen: readonly Seen[], before?: Date): Found[] =>
  seen.map((one) =>
    settled(one, before === undefined ? undefined : keptAfter(one, undefined, before), NOW),
  );
const foundOfAccount = (one: AccountKept, hosting: Omit<HostingKept, "up"> = {}): Found[] =>
  first(seenOfAccount(one, { up: true, ...hosting }, NOW));

const linked = (
  over: Partial<NonNullable<AccountKept["linked"]>> = {},
): NonNullable<AccountKept["linked"]> => ({
  version: 7,
  by: "alice",
  at: days(-20),
  endsAt: null,
  outAt: null,
  good: true,
  ...over,
});

/** What is found of one key, as far as the tests below tell notices apart. */
const of = (found: readonly Found[], key: string) =>
  found
    .filter((one) => one.key === key)
    .map(({ state, standing, occasion, whom }) => ({ state, what: standing.what, occasion, whom }));

const runs = (over: Partial<AccountKept>) => {
  const [one] = of(foundOfAccount(account(over)), "account");
  return one?.state === "stands" ? `stands ${one.what}` : one?.state;
};
const signedIn = (over: Partial<AccountKept>) => {
  const [one] = of(foundOfAccount(account(over)), "sign_in");
  return one?.state === "stands" ? `stands ${one.what}` : one?.state;
};

describe("for how long a thing is so", () => {
  const seen = (over: Partial<Seen> = {}): Seen => ({
    key: "account",
    item: "kite",
    state: "broken",
    settlesMs: 10 * MINUTE,
    standing: { what: "waits", tone: "warning" },
    closes: true,
    whom: "answering",
    ...over,
  });
  /** Looks at a thing at each of these minutes, as it says it is by then: how it stands at each. */
  const looks = (all: readonly (readonly [number, Partial<Seen>])[]) => {
    let kept: Kept | undefined;
    return all.map(([minute, over]) => {
      const now = at(minute * MINUTE);
      kept = keptAfter(seen(over), kept, now);
      return settled(seen(over), kept, now).state;
    });
  };
  const from = (minute: number) => ({ since: at(minute * MINUTE) });
  const well = { state: "well", standing: { what: "over", tone: "warning" } } as const;

  it("counts from the first look that saw it broken, whatever later moment it says each time", () => {
    expect(
      looks([
        [0, from(0)],
        [5, from(5)],
        [9, from(9)],
        [10, from(10)],
        [30, from(30)],
      ]),
    ).toEqual(["unsure", "unsure", "unsure", "stands", "stands"]);
    // And from its own word where that is from before the console looked.
    expect(looks([[0, from(-10)]])).toEqual(["stands"]);
    // Nothing that is said to begin later than now.
    expect(looks([[0, { ...from(500), settlesMs: undefined }]])).toEqual(["stands"]);
  });

  it("is missed by nobody who has not run for as long, whenever it was found to be", () => {
    const silent = (what: string) => ({
      ...from(-60),
      standing: { what, tone: "warning" } as const,
    });
    const tells = (what: string, upForMs: number) => {
      const kept = keptAfter(seen(silent(what)), undefined, at(-30 * MINUTE));
      return settled(seen(silent(what)), kept, NOW, upForMs).state;
    };
    for (const what of ["unheard", "away"]) {
      expect(tells(what, 9 * MINUTE)).toBe("unsure");
      expect(tells(what, 10 * MINUTE)).toBe("stands");
    }
    // What says of itself that it is broken needs nobody to have listened.
    expect(tells("waits", 0)).toBe("stands");
  });

  it("counts from now where a clock that was ahead kept a moment that is still to come", () => {
    const hours = 9 * 60;
    expect(
      looks([
        [hours, {}],
        [0, {}],
        [9, {}],
        [10, {}],
      ]),
    ).toEqual(["unsure", "unsure", "unsure", "stands"]);
    expect(
      looks([
        [-20, {}],
        [-10, {}],
        [hours, well],
        [0, well],
        [9, well],
        [10, well],
      ]),
    ).toEqual(["unsure", "stands", "unsure", "unsure", "unsure", "well"]);
  });

  it("begins to count anew for another reason, and for none that is only not known", () => {
    const refused = { standing: { what: "crashed", tone: "warning" } };
    expect(
      looks([
        [0, {}],
        [10, refused],
        [20, refused],
      ]),
    ).toEqual(["unsure", "unsure", "stands"]);
    expect(
      looks([
        [0, {}],
        [5, { state: "unsure" }],
        [10, {}],
      ]),
    ).toEqual(["unsure", "unsure", "stands"]);
  });

  it("goes on counting where what is tried again fails for another reason", () => {
    const tried = (what: string) => ({ standing: { what, tone: "warning" } }) as const;
    expect(
      looks([
        [0, tried("start")],
        [5, tried("crashed")],
        [10, tried("other")],
      ]),
    ).toEqual(["unsure", "unsure", "stands"]);
    // What is kept, and what it is about, is the last one's.
    const kept: Kept = { what: "start", brokenAt: minutesAgo(9), goneAt: null, wellAt: null };
    expect(keptAfter(seen(tried("crashed")), kept, NOW)).toEqual({ ...kept, what: "crashed" });
    expect(settled(seen(tried("crashed")), kept, NOW).occasion).toBe("crashed");
    // Not where it stands for what nobody but a member mends.
    expect(keptAfter(seen(tried("model_refused")), kept, NOW)?.brokenAt).toEqual(NOW);
  });

  it("begins to count anew once it was not seen broken for ten minutes, though never seen well", () => {
    const unsure = { state: "unsure" } as const;
    expect(
      looks([
        [0, {}],
        [10, {}],
        [11, unsure],
        [20, {}],
      ]),
    ).toEqual(["unsure", "stands", "unsure", "stands"]);
    expect(
      looks([
        [0, {}],
        [10, {}],
        [11, unsure],
        [21, {}],
        [31, {}],
      ]),
    ).toEqual(["unsure", "stands", "unsure", "unsure", "stands"]);
    // Nor is it well at once after it was not to be told for however long.
    const well = { state: "well" } as const;
    expect(
      looks([
        [0, {}],
        [10, {}],
        [11, unsure],
        [500, well],
        [509, well],
        [510, well],
      ]),
    ).toEqual(["unsure", "stands", "unsure", "unsure", "unsure", "well"]);
  });

  it("is well only once that lasted, and broken the same way again within it", () => {
    expect(
      looks([
        [0, from(-60)],
        [1, well],
        [10, well],
        [11, well],
        [12, well],
      ]),
    ).toEqual(["stands", "unsure", "unsure", "well", "well"]);
    // Well for nine minutes and broken again: it is still the first time.
    expect(
      looks([
        [0, from(-60)],
        [1, well],
        [10, from(10)],
        [11, well],
        [20, well],
      ]),
    ).toEqual(["stands", "unsure", "stands", "unsure", "unsure"]);
    // A moment of being well counts no more once it was not known how it is.
    expect(
      looks([
        [0, from(-60)],
        [1, well],
        [2, { state: "unsure" }],
        [12, well],
        [21, well],
        [22, well],
      ]),
    ).toEqual(["stands", "unsure", "unsure", "unsure", "unsure", "well"]);
    // What was never broken is well.
    expect(looks([[0, well]])).toEqual(["well"]);
  });

  it("says since when by the earlier of the two, and only of what says so itself", () => {
    const kept: Kept = { what: "waits", brokenAt: minutesAgo(30), goneAt: null, wellAt: null };
    const since = (over: Partial<Seen>) => settled(seen(over), kept, NOW).standing.since;
    expect(since({ since: minutesAgo(1) })).toBe(minutesAgo(30).toISOString());
    expect(since({ since: minutesAgo(90) })).toBe(minutesAgo(90).toISOString());
    expect(since({})).toBeUndefined();
  });

  it("has an occasion with no moment in it", () => {
    const occasionOf = (over: Partial<AccountKept>) =>
      foundOfAccount(account(over)).map((one) => one.occasion);
    const slack = (ago: number) => ({
      sources: [
        {
          name: "slack",
          state: "waiting",
          since: minutesAgo(ago).toISOString(),
          reason: "no_token",
        },
      ],
    });
    const failed = (ago: number) => ({
      state: "failed",
      reason: "sign_in",
      stateAt: minutesAgo(ago),
    });
    expect(occasionOf(slack(30))).toEqual(occasionOf(slack(90)));
    expect(occasionOf(failed(30))).toEqual(occasionOf(failed(90)));
    // One that ends about midnight, whose moment is reckoned anew by some seconds.
    const ends = (ms: number) => ({
      signInEndsAt: at(21 * 3_600_000 + DAY + ms).toISOString(),
    });
    expect(occasionOf(ends(-1000))).toEqual(occasionOf(ends(1000)));
  });
});

describe("whether an account runs", () => {
  it("is not heard from once that lasted, and is not known before", () => {
    // Counted from when the console found it so, and said since its last word.
    const silent = (found: number) =>
      ({ state: "unheard", stateAt: minutesAgo(found), heardAt: minutesAgo(60) }) as const;
    expect(runs(silent(9))).toBe("unsure");
    expect(runs(silent(10))).toBe("stands unheard");
    expect(foundOfAccount(account(silent(10)))[0]?.standing.since).toBe(
      minutesAgo(60).toISOString(),
    );
    expect(runs({})).toBe("well");
    // Before the board has found that it is silent, it is not said to run.
    expect(runs({ heardAt: minutesAgo(1) })).toBe("well");
    expect(runs({ heardAt: minutesAgo(3) })).toBe("unsure");
  });

  it("says why it was refused or failed, and waits where its runner tries again by itself", () => {
    const failed = (reason: string, ago: number, state = "failed") =>
      runs({ state, reason, stateAt: minutesAgo(ago) });
    expect(failed("model_refused", 0, "refused")).toBe("stands model_refused");
    expect(failed("cut_again", 0)).toBe("stands cut_again");
    expect(failed("crashed", 5)).toBe("unsure");
    expect(failed("crashed", 10)).toBe("stands crashed");
    expect(failed("start", 10)).toBe("stands start");
    // A word of a runner newer than this console, or none, has no sentence of its own.
    expect(failed("on_fire", 10)).toBe("stands other");
    expect(failed("constructor", 10)).toBe("stands other");
    // Its sign-in says it better.
    expect(failed("sign_in", 10)).toBe("unsure");
  });

  it("says of a usage limit when it ends and in which window, and asks nothing by it", () => {
    const until = at(3 * 3_600_000);
    const [limit] = foundOfAccount(
      account({
        state: "failed",
        reason: "usage_limit",
        stateAt: NOW,
        stateUntil: until,
        usage: [{ name: "week", used: 1, resetsAt: until.toISOString() }],
      }),
    );
    expect(limit?.standing).toMatchObject({
      what: "usage_limit",
      tone: "info",
      until: until.toISOString(),
      window: "week",
    });
  });

  it("says nothing of one that was stopped on purpose, or that no runner was ever heard of", () => {
    expect(runs({ state: "stopped", reason: "stop" })).toBeUndefined();
    expect(runs({ state: "failed", reason: "crashed", stopped: true })).toBeUndefined();
    expect(runs({ state: null, reason: null, heardAt: null })).toBeUndefined();
    // Nor whether its sign-in ends: it needs none while it is stopped.
    expect(
      foundOfAccount(account({ state: "stopped", signInEndsAt: days(1).toISOString() })),
    ).toEqual([]);
  });

  it("does not know of one whose work was cut and that waits to go on with it", () => {
    expect(runs({ reason: "was_cut" })).toBe("unsure");
  });

  it("says that one does not start at the console, but where it waits its turn", () => {
    const waits = (why: string, ago = 10) =>
      runs({ hosted: true, waits: why, hostedAt: minutesAgo(ago), state: null });
    expect(waits("volume")).toBe("stands waits");
    expect(waits("sign_in")).toBe("stands waits");
    expect(waits("volume", 9)).toBe("unsure");
    // Begun again and not heard from yet, it says nothing of itself; nor for ten minutes after.
    const silent = { state: null, stateAt: null, heardAt: null };
    const begun = (ago: number, over: Partial<AccountKept> = {}) =>
      runs({ hosted: true, hostedAt: minutesAgo(ago), ...silent, ...over });
    expect(begun(1)).toBe("unsure");
    expect(begun(10)).toBe("stands unheard");
    const before = { state: "unheard", stateAt: days(-1), heardAt: days(-1) };
    expect(begun(1, before)).toBe("unsure");
    expect(begun(1, { ...before, state: "failed", reason: "model_refused" })).toBe("unsure");
    expect(begun(1, { ...silent, state: "failed", reason: "model_refused", stateAt: NOW })).toBe(
      "stands model_refused",
    );
    // What is kept of a run under way moves that moment as well, and hides nothing it says since.
    const limited = { state: "failed", reason: "usage_limit", stateAt: minutesAgo(30) };
    expect(begun(10, { ...limited, heardAt: NOW })).toBe("stands usage_limit");
    expect(begun(1, { ...limited, heardAt: minutesAgo(2) })).toBe("unsure");
    // While nothing ran accounts there none could begin: that counts from when something does again.
    const back = (ago: number, over: Partial<AccountKept>) =>
      foundOfAccount(account({ hosted: true, hostedAt: minutesAgo(60), state: null, ...over }), {
        since: minutesAgo(ago),
      })[0];
    for (const over of [{ waits: "volume" }, silent]) {
      expect(back(9, over)?.state).toBe("unsure");
      expect(back(10, over)?.state).toBe("stands");
    }
    expect(back(10, silent)?.standing.since).toBe(minutesAgo(60).toISOString());
    expect(waits("room")).toBe("unsure");
    expect(waits("machine")).toBe("unsure");
    // A sign-in that is good and only ends soon keeps nobody from starting, and hides nothing.
    const ends = linked({ endsAt: days(6) });
    const broken = { hosted: true, hostedAt: minutesAgo(10), linked: ends } as const;
    expect(runs({ ...broken, waits: "volume" })).toBe("stands waits");
    expect(signedIn({ ...broken, waits: "volume" })).toBe("stands ending");
    expect(runs({ ...broken, waits: "sign_in" })).toBe("stands waits");
    // Nor does one that ended where it is not why.
    expect(runs({ ...broken, waits: "place", linked: linked({ outAt: NOW }) })).toBe(
      "stands waits",
    );
    expect(runs({ ...broken, waits: "sign_in", linked: linked({ good: false }) })).toBe("unsure");
    // What its sign-in says already is not said twice.
    expect(
      runs({
        hosted: true,
        waits: "sign_in",
        hostedAt: minutesAgo(10),
        linked: linked({ outAt: minutesAgo(10) }),
      }),
    ).toBe("unsure");
  });

  it("misses none that rests at the console with nothing to do", () => {
    expect(runs({ hosted: true, resting: true, state: "unheard", heardAt: days(-3) })).toBe("well");
  });
});

describe("whether an account reads what it is told", () => {
  it("is not so of one that runs nowhere, by nobody's fault", () => {
    const ended = { id: "e1", name: "cloud", by: "alice", at: days(-80), endsAt: NOW, good: true };
    expect(isOff(account())).toBe(false);
    expect(isOff(account({ stopped: true }))).toBe(true);
    expect(isOff(account({ state: "stopped" }))).toBe(true);
    // Begun by nobody yet: neither on a machine, nor at the console, nor in an environment.
    expect(isOff(account({ state: null }))).toBe(true);
    expect(isOff(account({ state: null, hosted: true }))).toBe(false);
    expect(isOff(account({ state: null, environments: [ended] }))).toBe(false);
  });

  it("is not so while it does not run, nor in the minutes it is back for, and is where its sign-in only ends soon", () => {
    const kept = (what: string, ago = 60): Kept => ({
      what,
      brokenAt: minutesAgo(ago),
      goneAt: NOW,
      wellAt: null,
    });
    const idle = (key: string, over: Partial<AccountKept>, before?: Kept) =>
      seenOfAccount(account(over), { up: true }, NOW)
        .filter((one) => one.key === key)
        .map((one) => saysIdle(settled(one, before, NOW), before, NOW));
    const crashed = { state: "failed", reason: "crashed" } as const;
    expect(idle("account", {})).toEqual([false]);
    expect(idle("account", crashed)).toEqual([true]);
    expect(idle("sign_in", { signInEndsAt: NOW.toISOString() })).toEqual([true]);
    expect(idle("sign_in", { signInEndsAt: days(2).toISOString() })).toEqual([false]);
    // Back for less than ten minutes, or not known, of what lasted and of what never did.
    const back = { heardAt: minutesAgo(3) };
    expect(idle("account", {}, kept("unheard"))).toEqual([true]);
    expect(idle("account", back, kept("unheard"))).toEqual([true]);
    expect(idle("account", back, kept("unheard", 9))).toEqual([false]);
    expect(idle("sign_in", { state: "unheard" }, kept("ending"))).toEqual([false]);
    // A messenger that does not listen keeps nobody from their work.
    const slack = { name: "slack", state: "waiting", since: days(-1).toISOString() };
    expect(idle("wake_source", { sources: [slack] })).toEqual([false]);
  });
});

describe("what runs accounts at the console", () => {
  const there = (over: Partial<AccountKept>[], up: boolean) =>
    first(
      seenOfHosting(
        over.map((one) => account({ hosted: true, ...one })),
        { up, heardAt: minutesAgo(10) },
      ),
      minutesAgo(10),
    ).map((one) => `${one.state} ${one.standing.what}`);

  it("is missed where an account is to run there, and by nobody else", () => {
    expect(there([{}], true)).toEqual(["well over"]);
    // One that rests is woken by it, and by nothing else.
    expect(there([{ resting: true }, {}], false)).toEqual(["stands away"]);
    expect(there([{ hosted: false }, { stopped: true }], false)).toEqual([]);
    expect(there([], false)).toEqual([]);
  });

  it("is counted from the look that missed it, and said since its last word", () => {
    const [away] = seenOfHosting([account({ hosted: true })], { up: false, heardAt: days(-1) });
    expect(first(away === undefined ? [] : [away])).toMatchObject([
      { state: "unsure", standing: { since: days(-1).toISOString() } },
    ]);
  });
});

describe("the sign-in of an account's product", () => {
  it("is said to end 3 and 1 days ahead on a machine, to whoever answers for the account", () => {
    const ends = (end: Date) => signedIn({ signInEndsAt: end.toISOString() });
    expect(ends(days(3.1))).toBe("well");
    expect(ends(days(3))).toBe("stands ending");
    expect(ends(NOW)).toBe("stands ended");
    const occasions = [2.9, 1.1, 1, 0.2].map((left) =>
      of(foundOfAccount(account({ signInEndsAt: days(left).toISOString() })), "sign_in")[0]
        ?.occasion.split(":")
        .at(-1),
    );
    expect(occasions).toEqual(["3", "3", "1", "1"]);
    expect(
      of(foundOfAccount(account({ signInEndsAt: days(1).toISOString() })), "sign_in"),
    ).toMatchObject([{ whom: "answering" }]);
  });

  it("has ended where the runner says that its product is not signed in", () => {
    expect(signedIn({ state: "failed", reason: "sign_in", stateAt: minutesAgo(1) })).toBe(
      "stands ended",
    );
    // Not to be seen from here.
    expect(signedIn({ state: "unheard", signInEndsAt: days(-1).toISOString() })).toBe("unsure");
    // A moment that does not read is none.
    expect(signedIn({ signInEndsAt: "soon" })).toBe("well");
  });

  it("is said to end 7, 3 and 1 days ahead at the console, to whoever linked it", () => {
    const found = (over: Parameters<typeof linked>[0]) =>
      of(foundOfAccount(account({ hosted: true, linked: linked(over) })), "sign_in")[0];
    expect(found({ endsAt: days(7.1) })?.state).toBe("well");
    expect(found({ endsAt: days(7) })).toEqual({
      state: "stands",
      what: "ending",
      occasion: "ending:7:7",
      whom: { member: "alice" },
    });
    expect(found({ endsAt: days(3) })?.occasion).toBe("ending:7:3");
    // One that is linked for a week is not said to end as it is linked.
    expect(found({ at: NOW, endsAt: days(7) })?.state).toBe("well");
    expect(found({ at: days(-4), endsAt: days(3) })?.occasion).toBe("ending:7:3");
    expect(found({ endsAt: days(0.5) })?.occasion).toBe("ending:7:1");
    // By its day or by the product's word it is the same end, told once.
    expect(found({ endsAt: days(-1) })).toEqual(found({ endsAt: days(-1), outAt: NOW }));
    expect(found({ outAt: NOW })).toMatchObject({ what: "ended", whom: { member: "alice" } });
    // Its runner may say so before anything else does, of this sign-in and of none before it.
    const refused = { hosted: true, state: "failed", reason: "sign_in" } as const;
    expect(signedIn({ ...refused, linked: linked(), stateAt: NOW })).toBe("stands ended");
    expect(signedIn({ ...refused, linked: linked({ at: NOW }), stateAt: minutesAgo(1) })).toBe(
      "well",
    );
  });

  it("is good no more once whoever linked it supervises the account no more, which another mends", () => {
    const [left] = of(
      foundOfAccount(account({ hosted: true, linked: linked({ good: false }) })),
      "sign_in",
    );
    expect(left).toEqual({
      state: "stands",
      what: "left",
      occasion: "left:7",
      whom: "answering",
    });
  });
});

describe("the sign-ins of its environments", () => {
  const one = { id: "e1", name: "cloud", by: "alice", at: days(-80), endsAt: days(20), good: true };
  const environments = (...all: (typeof one)[]) =>
    of(foundOfAccount(account({ environments: all })), "environment");

  it("are said to end 7, 3 and 1 days ahead and once they ended, to whoever made each", () => {
    expect(environments(one)).toMatchObject([{ state: "well" }]);
    expect(environments({ ...one, endsAt: days(6) })).toMatchObject([
      { what: "ending", occasion: "ending:7", whom: { member: "alice" } },
    ]);
    expect(environments({ ...one, at: NOW, endsAt: days(7) })).toMatchObject([{ state: "well" }]);
    expect(environments({ ...one, endsAt: NOW })).toMatchObject([{ what: "ended" }]);
    expect(environments({ ...one, good: false })).toMatchObject([
      { what: "left", whom: "answering" },
    ]);
  });

  it("are well once another was made of the same name", () => {
    const old = { ...one, endsAt: days(-1) };
    const next = { ...one, id: "e2", at: days(-2), endsAt: days(88) };
    expect(environments(old, next).map(({ state }) => state)).toEqual(["well", "well"]);
    expect(environments(old, { ...next, name: "another" })[0]?.state).toBe("stands");
    // Whatever becomes of that one, it is the one that is said of.
    expect(environments(old, { ...next, good: false }).map(({ state }) => state)).toEqual([
      "well",
      "stands",
    ]);
  });

  it("stand for an account that is stopped as well: they work without its runner", () => {
    const found = foundOfAccount(
      account({ state: "stopped", environments: [{ ...one, endsAt: NOW }] }),
    );
    expect(found.map(({ key }) => key)).toEqual(["environment"]);
  });
});

describe("where its runner listens", () => {
  const listens = (source: Partial<AccountKept["sources"][number]>, over = {}) => {
    const found = foundOfAccount(
      account({
        sources: [
          { name: "slack", state: "waiting", since: minutesAgo(30).toISOString(), ...source },
        ],
        ...over,
      }),
    );
    const one = found.find(({ key }) => key === "wake_source" || key === "console_sign_in");
    return one === undefined ? undefined : `${one.key} ${one.state} ${one.standing.what}`;
  };

  it("says of a messenger what somebody has to do, and of one out of reach only after an hour", () => {
    expect(listens({ state: "connected" })).toBe("wake_source well over");
    expect(listens({ reason: "no_token" })).toBe("wake_source stands no_token");
    expect(listens({ reason: "token_refused" })).toBe("wake_source stands token_refused");
    expect(listens({ reason: "token_refused", since: minutesAgo(9).toISOString() })).toBe(
      "wake_source unsure token_refused",
    );
    expect(listens({ reason: "unreachable" })).toBe("wake_source unsure other");
    expect(listens({ reason: "unreachable", since: minutesAgo(60).toISOString() })).toBe(
      "wake_source stands other",
    );
  });

  it("says of its other consoles that one refuses it, and nothing of one that is away", () => {
    const consoles = { name: "consoles" };
    expect(listens({ ...consoles, reason: "signed_out" })).toBe(
      "console_sign_in stands signed_out",
    );
    // One that refuses for a moment, as while it is updated, is none that somebody signs in at.
    const places = [{ name: "a.example", state: "waiting", reason: "signed_out" }];
    for (const over of [{ reason: "signed_out" }, { places }]) {
      const lasted = (ago: number) =>
        listens({ ...consoles, ...over, since: minutesAgo(ago).toISOString() });
      expect(lasted(9)).toBe("console_sign_in unsure signed_out");
      expect(lasted(10)).toBe("console_sign_in stands signed_out");
    }
    expect(listens({ ...consoles, since: days(-3).toISOString() })).toBe(
      "console_sign_in unsure other",
    );
    expect(listens({ ...consoles, state: "connected" })).toBe("console_sign_in well over");
  });

  it("says it of each of its other consoles, where its runner says how each is", () => {
    const places = [
      { name: "a.example", state: "waiting", reason: "signed_out" },
      { name: "b.example:8443", state: "connected" },
      { name: "c.example", state: "waiting" },
    ];
    const found = (over: Partial<AccountKept> = {}) =>
      foundOfAccount(
        account({
          sources: [
            { name: "consoles", state: "waiting", since: minutesAgo(30).toISOString(), places },
          ],
          ...over,
        }),
      ).filter((one) => one.key === "console_sign_in");
    expect(found().map((one) => `${one.standing.name} ${one.state} ${one.standing.what}`)).toEqual([
      "a.example stands signed_out",
      "b.example:8443 well over",
      "c.example unsure other",
    ]);
    // Told apart by what is no address: what tells of it stays, and a messenger makes a link of one.
    const items = found().map((one) => one.item);
    expect(new Set(items).size).toBe(3);
    expect(items.join()).not.toContain("example");
    expect(found({ state: "unheard" }).map((one) => one.state)).toEqual([
      "unsure",
      "unsure",
      "unsure",
    ]);
  });

  it("says nothing of a source it knows no word for, nor of what a silent runner said last", () => {
    expect(listens({ name: "</b>", reason: "no_token" })).toBeUndefined();
    expect(listens({ reason: "no_token" }, { state: "unheard" })).toBe(
      "wake_source unsure no_token",
    );
  });
});

describe("the workspace's own", () => {
  const directory = (over: Partial<DirectoryKept> = {}) =>
    first(
      seenOfDirectory(
        {
          host: "google",
          connected: true,
          connectedById: "alice",
          connectedAt: days(-9),
          failingSince: null,
          failure: null,
          toldAt: null,
          updatedAt: minutesAgo(5),
          ...over,
        },
        NOW,
      ),
    ).map((one) => `${one.state} ${one.standing.what}${one.closes ? " closes" : ""}`);

  it("says that who is in is not read once the console found it worth telling", () => {
    expect(directory()).toEqual(["well over"]);
    const failing = { failingSince: minutesAgo(200), failure: "unreachable" };
    expect(directory(failing)).toEqual(["unsure over"]);
    expect(directory({ ...failing, toldAt: NOW })).toEqual(["stands failing"]);
    expect(directory({ ...failing, failure: "revoked", toldAt: NOW })).toEqual(["stands revoked"]);
    expect(directory({ connected: false })).toEqual([]);
    expect(directory({ connected: false, toldAt: NOW })).toEqual(["stands unconnected closes"]);
    // One the deployment names no more is looked at by nobody.
    expect(directory({ connected: false, toldAt: days(-9), updatedAt: days(-2) })).toEqual([
      "unsure over",
    ]);
  });

  it("says each bound that is near", () => {
    expect(seenOfBounds([])).toEqual([]);
    expect(seenOfBounds(["people"])).toMatchObject([
      { key: "bound", item: "people", whom: "administrators" },
    ]);
  });

  it("says of a plugin what is wrong with it, and tells the same of another version again", () => {
    const plugin = (over: Partial<PluginKept> = {}) =>
      settled(
        seenOfPlugin({
          key: "club",
          name: { en: "Club" },
          version: "1.2.0",
          what: "failed",
          problems: [{ words: "no host", reason: { why: "host" } }],
          since: undefined,
          unsure: false,
          ...over,
        }),
        undefined,
        NOW,
      );
    expect(plugin()).toMatchObject({
      state: "stands",
      standing: { problems: ["no host"], reasons: [{ why: "host" }] },
    });
    expect(plugin({ unsure: true }).state).toBe("unsure");
    expect(plugin({ what: undefined, problems: [] }).state).toBe("well");
    expect(plugin({ version: "1.3.0" }).occasion).not.toBe(plugin().occasion);
  });
});

describe("a notice as whoever carries it is handed it", () => {
  const event = {
    kind: "workspace.notified",
    actor: undefined,
    data: {
      standing: {
        key: "sign_in",
        item: "kite",
        state: "stands",
        what: "ending",
        tone: "todo",
        place: "console",
        until: "2026-12-20T09:30:00.000Z",
      },
      personId: "kite",
      login: "agent.kite",
      handle: "kite",
      members: 1,
    },
  } as const;

  it("is said whole in every language, its moments in the workspace's time zone", () => {
    const seoul = noticeToCarry(event, "Asia/Seoul");
    expect(seoul).toMatchObject({
      key: "sign_in",
      item: "kite",
      state: "stands",
      tone: "todo",
      page: "/agents/kite/settings",
    });
    expect(seoul?.description.en).toMatch(/^@kite: the sign-in you linked .* Dec 20, 2026.*6:30/);
    expect(seoul?.description.ko).toMatch(
      /^@kite에 연결한 .*2026\. 12\. 20\. 오후 6:30에 끝납니다/,
    );
    // In no time zone, and in one nobody knows, it is said which it is.
    for (const zone of [null, "Mars/Olympus"]) {
      expect(noticeToCarry(event, zone)?.description.en).toMatch(/9:30.*UTC/);
    }
  });

  it("is nothing for another event, or for a notice this console has no words for", () => {
    expect(noticeToCarry({ ...event, kind: "person.joined" }, null)).toBeUndefined();
    const { standing } = event.data;
    for (const key of ["later", "constructor", "list"]) {
      expect(
        noticeToCarry({ ...event, data: { ...event.data, standing: { ...standing, key } } }, null),
      ).toBeUndefined();
    }
  });
});
