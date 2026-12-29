import { describe, expect, it } from "vitest";
import {
  behindAs,
  clockAheadOf,
  clocksApart,
  GAP_AGAIN_MS,
  GAP_CLOCKS_MOST_MS,
  GAP_COOL_MS,
  GAP_HEARD,
  GAP_HELD_MS,
  GAP_LEAST_MS,
  GAP_LIMITED_MOST_MS,
  GAP_MARGIN_MS,
  GAP_MARKS,
  GAP_MISSED,
  GAP_MOST_MS,
  GAP_OWED,
  GAP_PASSES,
  GAP_SAID,
  GAP_UNHEARD,
  type GapPass,
  type GapTold,
  gapKept,
  gapKeptFits,
  gapMark,
  gapMarkTold,
  gapPaced,
  gapSince,
  gapSpan,
  gapTold,
  gapWatch,
  gapWoke,
  KEPT_BEHIND,
  KEPT_LISTENED,
  LISTENED_EVERY_MS,
  lateLine,
  raisedInTurn,
  saidLatest,
  saidTooAlone,
  saidTooOf,
  saidTooUnfit,
  sharedOut,
} from "./messenger-gap.js";
import { MAX_WAITING, wakeQueue } from "./messenger-queue.js";
import { READ_WAIT_MS } from "./messenger-reads.js";

// What was written while nothing listened (ADR-0325), as every messenger's source keeps to it
// (`messenger-gap.ts`), by its own branches. What the `slack` source reads of a gap, and what
// its wake says, is held by the tests of that source.

/** What settles once every promise that could settle by now has. */
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) {
    await Promise.resolve();
  }
};

const T0 = 1_762_800_000_000;
const MINUTE_MS = 60_000;
const DAY = 24 * 60 * MINUTE_MS;

/**
 * A source's listening as the test watches it: a clock it moves, what is kept, and each pass of
 * a read, ended by the test with what it left. One map kept is one runner: a watch made anew
 * over the same map is the source run again in it, and over a copy, a runner started again.
 */
function watched(
  over: { readonly kept?: Map<string, string>; readonly at?: number; readonly alone?: true } = {},
) {
  let now = over.at ?? T0;
  const kept = over.kept ?? new Map<string, string>();
  const log: string[] = [];
  /** What is waited for, each over when the clock reaches its moment, or when it is given up. */
  const waits: { readonly due: number; readonly over: () => void }[] = [];
  const sweeps: {
    readonly pass: GapPass<string>;
    readonly until: AbortSignal;
    readonly told: GapTold;
    readonly through: (left?: string) => void;
    readonly fails: (error: Error) => void;
  }[] = [];
  const watch = gapWatch<string>(
    {
      now: () => now,
      kept,
      log: (line) => log.push(line),
      wait: (ms, signal) =>
        new Promise<void>((resolve) => {
          waits.push({ due: now + ms, over: resolve });
          signal.addEventListener("abort", () => resolve(), { once: true });
        }),
    },
    {
      name: "slack",
      alone: over.alone,
      keep: (name, value) => {
        kept.set(name, value);
      },
      sweep: (pass, until, told) =>
        new Promise<string | undefined>((resolve, reject) => {
          sweeps.push({ pass, until, told, through: resolve, fails: reject });
        }),
    },
  );
  /** Every wait that is over by the clock ends, at once. */
  const wakes = async (): Promise<void> => {
    for (const one of waits.filter((wait) => wait.due <= now)) {
      waits.splice(waits.indexOf(one), 1);
      one.over();
    }
    await settled();
  };
  return {
    watch,
    kept,
    log,
    sweeps,
    /** Time passes, each wait over at its own moment. */
    pass: async (ms: number): Promise<void> => {
      // What was begun before this moment waits from this moment.
      await settled();
      const until = now + ms;
      for (;;) {
        const next = waits
          .filter((wait) => wait.due <= until)
          .sort((one, other) => one.due - other.due)[0];
        if (next === undefined) {
          break;
        }
        now = Math.max(now, next.due);
        waits.splice(waits.indexOf(next), 1);
        next.over();
        await settled();
      }
      now = until;
      await settled();
    },
    /** The machine sleeps: the clock moves and nothing that waits is over yet. */
    sleeps: (ms: number): void => {
      now += ms;
    },
    /** The machine wakes: what was waited for is over, late. */
    wakes,
    /** The machine slept and woke: so long passes at once. */
    slept: async (ms: number): Promise<void> => {
      now += ms;
      await wakes();
    },
  };
}

describe("the moment a messenger's source last knew itself to listen", () => {
  it("keeps none at first, sweeps nothing then, and keeps one from the first connection that stands", async () => {
    const at = watched();
    at.watch.stands();
    await settled();
    expect(Object.fromEntries(at.kept)).toEqual({ [KEPT_LISTENED]: String(T0) });
    expect(at.sweeps).toEqual([]);
  });

  it("keeps it once a minute while a connection stands, and no longer once it ended", async () => {
    const at = watched();
    at.watch.stands();
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS));
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 2 * LISTENED_EVERY_MS));
    at.watch.ended(false);
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 2 * LISTENED_EVERY_MS));
  });

  it("keeps it as a connection ends where the source heard until then, and leaves the last where the connection broke", async () => {
    const heard = watched();
    heard.watch.stands();
    await heard.pass(30_000);
    heard.watch.ended(true);
    expect(heard.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000));
    // Ended already: said again, it keeps nothing anew.
    await heard.pass(30_000);
    heard.watch.ended(true);
    expect(heard.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000));

    const broke = watched();
    broke.watch.stands();
    await broke.pass(30_000);
    broke.watch.ended(false);
    expect(broke.kept.get(KEPT_LISTENED)).toBe(String(T0));
  });

  it("keeps none for a host that says no moment", async () => {
    const kept = new Map<string, string>([[KEPT_LISTENED, String(T0 - DAY)]]);
    let swept = 0;
    const watch = gapWatch(
      { kept, log: () => undefined, wait: async () => undefined },
      {
        name: "slack",
        keep: (name, value) => {
          kept.set(name, value);
        },
        sweep: async () => {
          swept += 1;
          return undefined;
        },
      },
    );
    watch.stands();
    expect(watch.reads()).toBe(false);
    watch.ended(true);
    await watch.end();
    expect(Object.fromEntries(kept)).toEqual({ [KEPT_LISTENED]: String(T0 - DAY) });
    expect(swept).toBe(0);
  });

  it("says which names are its own, and holds what stands under one to its shape", () => {
    expect(
      [
        KEPT_LISTENED,
        KEPT_BEHIND,
        "late:C0OPS:1762800000.000100",
        "gathered",
        "listened:C0OPS",
      ].map(gapKept),
    ).toEqual([true, true, true, false, false]);
    expect(gapKeptFits(KEPT_LISTENED, String(T0))).toBe(true);
    expect(gapKeptFits(KEPT_BEHIND, "0")).toBe(true);
    for (const hostile of ["", "soon", "1e99", "-1", "1762800000.000100", "9".repeat(16), " 1"]) {
      expect(gapKeptFits(KEPT_LISTENED, hostile)).toBe(false);
      expect(gapKeptFits(KEPT_BEHIND, hostile)).toBe(false);
    }
    expect(gapKeptFits("late:C0OPS:1762800000.000100", "woke")).toBe(true);
    for (const [name, value] of [
      ["late:C0OPS:1762800000.000100", "said"],
      ["late:C0OPS:1762800000.000100", ""],
      ["late:", "woke"],
      ["late:C0OPS 1", "woke"],
      ["late:C0OPS\n1", "woke"],
      [`late:${"1".repeat(81)}`, "woke"],
    ] as const) {
      expect(gapKeptFits(name, value)).toBe(false);
    }
    // Another name is none of this part's to say.
    expect(gapKeptFits("gathered", String(T0))).toBeUndefined();
  });
});

describe("a gap in a messenger's source's listening", () => {
  const since = (kept: Record<string, string>, at = T0) =>
    watched({ kept: new Map(Object.entries(kept)), at });

  it("is ten seconds or more between the moment kept and the one a connection stands at", async () => {
    const short = since({ [KEPT_LISTENED]: String(T0 - GAP_LEAST_MS + 1) });
    short.watch.stands();
    await settled();
    expect(short.sweeps).toEqual([]);
    expect(short.kept.has(KEPT_BEHIND)).toBe(false);
    expect(short.kept.get(KEPT_LISTENED)).toBe(String(T0));

    const gap = since({ [KEPT_LISTENED]: String(T0 - GAP_LEAST_MS) });
    gap.watch.stands();
    await settled();
    // Read from a minute before its beginning: the machine's clock is not the messenger's. And
    // for the connection that stood at this moment: what is written from here on is its own.
    expect(gap.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - GAP_LEAST_MS - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
    ]);
    expect(gap.kept.get(KEPT_BEHIND)).toBe(String(T0 - GAP_LEAST_MS));
    expect(gap.kept.get(KEPT_LISTENED)).toBe(String(T0));
  });

  it("is never read further back than seven days", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 30 * DAY) });
    at.watch.stands();
    await settled();
    expect(at.sweeps.map((one) => one.pass.since)).toEqual([T0 - GAP_MOST_MS]);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - 30 * DAY));
    expect(gapSince(at.kept, T0)).toBe(T0 - GAP_MOST_MS);
    expect(gapSince(new Map(), T0)).toBeUndefined();
  });

  it("keeps its beginning until the read is through, and lets it go then", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.sweeps[0]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    // Through, and nothing is read again where the next connection stands at once.
    at.watch.ended(true);
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(1);
  });

  it("is read after a connection that broke, however soon the next stands, and not after one ended in order", async () => {
    const broke = watched();
    broke.watch.stands();
    await broke.pass(LISTENED_EVERY_MS + 5000);
    broke.watch.ended(false);
    await broke.pass(2000);
    broke.watch.stands();
    await settled();
    // Seven seconds after the moment kept: nothing says for how many of them it heard nothing.
    expect(broke.kept.get(KEPT_BEHIND)).toBe(String(T0 + LISTENED_EVERY_MS));
    expect(broke.sweeps.map((one) => one.pass.since)).toEqual([T0]);
    broke.sweeps[0]?.through();
    await settled();
    // The next, ended in order and back within ten seconds, reads nothing.
    broke.watch.ended(true);
    await broke.pass(GAP_LEAST_MS - 1);
    broke.watch.stands();
    await settled();
    expect(broke.sweeps).toHaveLength(1);
    expect(broke.kept.has(KEPT_BEHIND)).toBe(false);
  });

  it("is read after a connection that broke as the source's run ended with it, by the run after", async () => {
    const first = watched();
    first.watch.stands();
    await first.pass(3000);
    first.watch.ended(false);
    await first.watch.end();
    const next = watched({ kept: first.kept, at: T0 + 8000 });
    next.watch.stands();
    await settled();
    expect(next.sweeps.map((one) => one.pass.since)).toEqual([T0 - GAP_MARGIN_MS]);
    // A runner started again knows of no break: under ten seconds, it reads nothing.
    const started = watched({ kept: new Map([[KEPT_LISTENED, String(T0)]]), at: T0 + 8000 });
    started.watch.stands();
    await settled();
    expect(started.sweeps).toEqual([]);
  });

  it("is taken up again where a pass left something: five minutes on, from what was left, and let go once a pass leaves nothing", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through("two conversations");
    await at.pass(GAP_AGAIN_MS - 1);
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    await at.pass(1);
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: "two conversations", last: false },
    ]);
    at.sweeps[1]?.through();
    await at.pass(GAP_AGAIN_MS);
    expect(at.sweeps).toHaveLength(2);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    // The connection stood all the while, and kept its moment by the minute.
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 2 * GAP_AGAIN_MS));
  });

  it("takes so many passes at the most, says of the last that it is, and lets the gap go after it whatever is left", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    for (let pass = 0; pass < GAP_PASSES; pass += 1) {
      expect(at.sweeps).toHaveLength(pass + 1);
      expect(at.sweeps[pass]?.pass.last).toBe(pass === GAP_PASSES - 1);
      expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
      at.sweeps[pass]?.through(`left by pass ${pass + 1}`);
      await at.pass(GAP_AGAIN_MS);
    }
    expect(at.sweeps.map((one) => one.pass.left)).toEqual([
      undefined,
      "left by pass 1",
      "left by pass 2",
      "left by pass 3",
    ]);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(GAP_PASSES);
  });

  it("leaves the beginning kept where the source's end cut a pass short: the source's next run goes on from what it left, and a runner started again reads anew", async () => {
    const cut = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    cut.watch.stands();
    await settled();
    const ending = cut.watch.end();
    expect(cut.sweeps[0]?.until.aborted).toBe(true);
    cut.sweeps[0]?.through("stopped at the third conversation");
    await ending;
    expect(cut.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));

    // The source run again a moment on: no gap by itself, and read on from where it stopped.
    const again = watched({ kept: cut.kept, at: T0 + 2000 });
    again.watch.stands();
    await settled();
    expect(again.sweeps.map((one) => one.pass)).toEqual([
      {
        since: T0 - DAY - GAP_MARGIN_MS,
        // For the connection the gap was found at, as before the source ended.
        stood: T0,
        left: "stopped at the third conversation",
        last: false,
      },
    ]);
    // A pass cut short counted for none: as many still follow as a read takes.
    for (let pass = 0; pass < GAP_PASSES - 1; pass += 1) {
      again.sweeps[pass]?.through("still one");
      await again.pass(GAP_AGAIN_MS);
    }
    expect(again.sweeps.map((one) => one.pass.last)).toEqual([false, false, false, true]);
    again.sweeps[3]?.through("still one");
    await settled();
    expect(again.kept.has(KEPT_BEHIND)).toBe(false);
    await again.watch.end();

    // A runner started again in the middle: nothing is held of where a read stopped.
    const started = watched({
      kept: new Map([
        [KEPT_LISTENED, String(T0)],
        [KEPT_BEHIND, String(T0 - DAY)],
      ]),
      at: T0 + 2000,
    });
    started.watch.stands();
    await settled();
    expect(started.sweeps.map((one) => one.pass.left)).toEqual([undefined]);
    started.sweeps[0]?.through();
    await settled();
    expect(started.kept.has(KEPT_BEHIND)).toBe(false);
  });

  it("keeps the earlier beginning at a second gap while a read runs, and reads the second from its own once that read is through and ten minutes passed since it began", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.watch.ended(false);
    await at.pass(20_000);
    at.watch.stands();
    await settled();
    // One read at a time, and a runner started again now would read from the first beginning.
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.sweeps[0]?.through();
    await at.pass(GAP_COOL_MS - 20_000 - 1);
    expect(at.sweeps).toHaveLength(1);
    // The first gap is read: what is kept is where the second began.
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0));
    await at.pass(1);
    // What was written in the second gap, where the first read had read already, is read, for
    // the connection that stood last.
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
      { since: T0 - GAP_MARGIN_MS, stood: T0 + 20_000, left: undefined, last: false },
    ]);
    at.sweeps[1]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("waits out what is left of the five minutes where the source's run ended between two passes, and goes on at the connection that stands then", async () => {
    const first = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    first.watch.stands();
    await settled();
    first.sweeps[0]?.through("one conversation");
    await first.pass(LISTENED_EVERY_MS);
    first.watch.ended(false);
    await first.watch.end();
    // A connection that breaks and stands every few seconds costs the read no pass of its four.
    for (const at of [70_000, 80_000, 90_000]) {
      const flapping = watched({ kept: first.kept, at: T0 + at });
      flapping.watch.stands();
      await settled();
      expect(flapping.sweeps).toEqual([]);
      flapping.watch.ended(false);
      await flapping.watch.end();
    }
    const next = watched({ kept: first.kept, at: T0 + 100_000 });
    next.watch.stands();
    await next.pass(GAP_AGAIN_MS - 100_000 - 1);
    expect(next.sweeps).toEqual([]);
    await next.pass(1);
    // The read goes on for the connection its gap was found at, whichever stands by now.
    expect(next.sweeps.map((one) => one.pass)).toEqual([
      {
        since: T0 - DAY - GAP_MARGIN_MS,
        stood: T0,
        left: "one conversation",
        last: false,
      },
    ]);
    next.sweeps[0]?.through();
    await next.watch.end();
  });

  it("reads for the connection its gap was found at through all its passes, whichever connection stands by then", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through("one conversation");
    // The messenger asks for a new connection, which stands two seconds on: no gap.
    await at.pass(LISTENED_EVERY_MS);
    at.watch.ended(true);
    await at.pass(2000);
    at.watch.stands();
    await at.pass(GAP_AGAIN_MS);
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: "one conversation", last: false },
    ]);
    at.sweeps[1]?.through();
    await at.watch.end();
  });

  it("begins no pass while no connection stands and counts none: the read goes on at the connection that stands next", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through("one conversation");
    await settled();
    at.watch.ended(true);
    // No connection for a day: nothing can be read for one, and no pass of the four is spent.
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.watch.stands();
    await settled();
    expect(at.sweeps.map((one) => one.pass.left)).toEqual([undefined, "one conversation"]);
    for (let pass = 1; pass < GAP_PASSES; pass += 1) {
      expect(at.sweeps[pass]?.pass.last).toBe(pass === GAP_PASSES - 1);
      at.sweeps[pass]?.through("one conversation");
      await at.pass(GAP_AGAIN_MS);
    }
    // The day with no connection was a gap of its own, read once the first read is over, for
    // the connection that found it.
    expect(at.sweeps.slice(GAP_PASSES).map((one) => one.pass)).toEqual([
      {
        since: T0 - GAP_MARGIN_MS,
        stood: T0 + DAY,
        left: undefined,
        last: false,
      },
    ]);
    at.sweeps.at(-1)?.through();
    await at.watch.end();
  });

  it("counts no pass that could ask nothing for want of a token, keeps what it held at the last pass too, and looks again five minutes on while the connection stands", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    for (let pass = 0; pass < GAP_PASSES - 1; pass += 1) {
      at.sweeps[pass]?.through("one conversation");
      await at.pass(GAP_AGAIN_MS);
    }
    // The last pass, and the account keeps no token: nothing is let go, and no pass is spent.
    for (let look = 0; look < 3; look += 1) {
      const sweep = at.sweeps.at(-1);
      expect(sweep?.pass).toMatchObject({ left: "one conversation", last: true });
      sweep?.told.unasked();
      // Held by the watch itself, whatever such a pass answers: the last look answers nothing.
      sweep?.through(look === 2 ? undefined : "one conversation");
      await settled();
      expect(at.sweeps).toHaveLength(GAP_PASSES + look);
      expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
      expect(at.watch.left()).toBe("one conversation");
      await at.pass(GAP_AGAIN_MS - 1);
      expect(at.sweeps).toHaveLength(GAP_PASSES + look);
      await at.pass(1);
      expect(at.sweeps).toHaveLength(GAP_PASSES + look + 1);
    }
    // A token again: the last pass is the last, and the gap is let go after it.
    at.sweeps.at(-1)?.through("one conversation");
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    expect(at.log).toEqual([]);
  });

  it("goes on from a pass that could ask nothing with the connection that stands next, at once, whether it stands after the pass or while it read or while it waits to look again", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    // The connection ended under the pass, and nothing stands as it says that it could ask nothing.
    at.watch.ended(true);
    at.sweeps[0]?.told.unasked();
    at.sweeps[0]?.through("held");
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(1);
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(2);
    expect(at.sweeps[1]?.pass).toMatchObject({ left: "held", last: false });
    // A connection that stood while the pass read: the pass after it begins at once.
    at.watch.ended(true);
    at.watch.stands();
    at.sweeps[1]?.told.unasked();
    at.sweeps[1]?.through("held");
    await settled();
    expect(at.sweeps).toHaveLength(3);
    expect(at.sweeps[2]?.pass).toMatchObject({ left: "held", last: false });
    // And one that stands while the read waits to look again.
    at.sweeps[2]?.told.unasked();
    at.sweeps[2]?.through("held");
    await at.pass(1000);
    expect(at.sweeps).toHaveLength(3);
    at.watch.ended(true);
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(4);
    // None of them was one of the read's passes.
    expect(at.sweeps[3]?.pass).toMatchObject({ left: "held", last: false });
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
  });

  it("lets go of a read held for want of a token once nothing of its gap lies within what a read goes back for, in one line, and begins no pass after", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    // The first pass ends half a minute after the connection stood, so every look comes that
    // long after a round five minutes: one of them inside the margin.
    await at.pass(30_000);
    at.sweeps[0]?.through("held");
    await at.pass(GAP_AGAIN_MS);
    // The account keeps no token from here on, and the connection stands: a look every five
    // minutes that asks nothing, for as long as a pass could still read something of the gap.
    let looks = 0;
    for (let passes = 0; passes !== at.sweeps.length && looks < 3000; looks += 1) {
      passes = at.sweeps.length;
      const sweep = at.sweeps.at(-1);
      expect(sweep?.pass).toMatchObject({ left: "held", stood: T0 });
      // What a pass is asked to read from never lies past the connection the read is for.
      expect(sweep?.pass.since).toBeLessThanOrEqual(T0 + GAP_MARGIN_MS);
      sweep?.told.unasked();
      sweep?.through("held");
      await at.pass(GAP_AGAIN_MS);
    }
    // Seven days after the connection stood, a margin on, and not a look longer: the last pass
    // that began would have read from half a minute past that moment, within the margin.
    expect(GAP_MARGIN_MS).toBeGreaterThan(30_000);
    expect(at.sweeps.at(-1)?.pass.since).toBe(T0 + 30_000);
    expect(looks).toBe(GAP_MOST_MS / GAP_AGAIN_MS);
    expect(at.log).toEqual([
      "what was written at slack while nothing listened was not read through: what is left of it lies further back than a read goes",
    ]);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    expect(at.watch.left()).toBeUndefined();
    const passes = at.sweeps.length;
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(passes);
    await at.watch.end();
  });

  it("reads a gap found while a read was held for want of a token anew from its own beginning, once the held read is let go", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through("held");
    await at.pass(GAP_AGAIN_MS);
    const look = async (): Promise<void> => {
      at.sweeps.at(-1)?.told.unasked();
      at.sweeps.at(-1)?.through("held");
      await at.pass(GAP_AGAIN_MS);
    };
    await look();
    // The connection breaks and another stands twenty seconds on: a gap of its own, found
    // while the read is held, which goes on with that connection at once.
    at.watch.ended(false);
    await at.pass(20_000);
    const broke = Number(at.kept.get(KEPT_LISTENED));
    at.watch.stands();
    await settled();
    const stood = Number(at.kept.get(KEPT_LISTENED));
    expect(stood - broke).toBeGreaterThan(0);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    for (let looks = 0; at.sweeps.at(-1)?.pass.left === "held" && looks < 3000; looks += 1) {
      await look();
    }
    // The held read is let go, and the gap found meanwhile is read from where it began, for the
    // connection that found it: a first pass that holds nothing.
    expect(at.log).toEqual([
      "what was written at slack while nothing listened was not read through: what is left of it lies further back than a read goes",
    ]);
    expect(at.sweeps.at(-1)?.pass).toEqual({
      since: broke - GAP_MARGIN_MS,
      stood,
      left: undefined,
      last: false,
    });
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(broke));
    at.sweeps.at(-1)?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("counts the passes of a read begun anew for another account from the pass that began it", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    for (let pass = 0; pass < GAP_PASSES - 1; pass += 1) {
      at.sweeps[pass]?.through("the first account's");
      await at.pass(GAP_AGAIN_MS);
    }
    // The last pass of the first account's read finds another's token: that one's read begins here.
    expect(at.sweeps[GAP_PASSES - 1]?.pass.last).toBe(true);
    at.sweeps[GAP_PASSES - 1]?.told.anew();
    at.sweeps[GAP_PASSES - 1]?.through("the second account's");
    await at.pass(GAP_AGAIN_MS);
    for (let pass = GAP_PASSES; pass < 2 * GAP_PASSES - 1; pass += 1) {
      expect(at.sweeps).toHaveLength(pass + 1);
      expect(at.sweeps[pass]?.pass).toMatchObject({
        left: "the second account's",
        last: pass === 2 * GAP_PASSES - 2,
      });
      at.sweeps[pass]?.through("the second account's");
      await at.pass(GAP_AGAIN_MS);
    }
    expect(at.sweeps).toHaveLength(2 * GAP_PASSES - 1);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
  });

  it("begins the next pass no sooner than the moment the messenger named, thirty minutes on at the most, and five as ever for a shorter wait", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    // Ten minutes named: the pass is told how long it is until the next.
    expect(at.sweeps[0]?.told.limited(600)).toBe(600_000);
    at.sweeps[0]?.through("one conversation");
    await at.pass(600_000 - 1);
    expect(at.sweeps).toHaveLength(1);
    await at.pass(1);
    expect(at.sweeps).toHaveLength(2);
    // A day named: thirty minutes, and the pass that did not begin meanwhile was none.
    expect(at.sweeps[1]?.told.limited(86_400)).toBe(GAP_LIMITED_MOST_MS);
    at.sweeps[1]?.through("one conversation");
    await at.pass(GAP_LIMITED_MOST_MS - 1);
    expect(at.sweeps).toHaveLength(2);
    await at.pass(1);
    expect(at.sweeps).toHaveLength(3);
    // Ten seconds named, which a pass holds for itself: five minutes, as after any pass.
    expect(at.sweeps[2]?.told.limited(10)).toBe(GAP_AGAIN_MS);
    at.sweeps[2]?.through("one conversation");
    await at.pass(GAP_AGAIN_MS);
    expect(at.sweeps).toHaveLength(GAP_PASSES);
    expect(at.sweeps.at(-1)?.pass.last).toBe(true);
    at.sweeps.at(-1)?.through();
    await at.watch.end();
  });

  it("tells a pass between which moments nothing listened, a minute either side, and nothing of a read that only a wake not taken began", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    const told = at.sweeps[0]?.told;
    expect(told?.unheard(T0 - DAY)).toBe(true);
    expect(told?.unheard(T0 - 1000)).toBe(true);
    expect(told?.unheard(T0 + GAP_MARGIN_MS)).toBe(true);
    expect(told?.unheard(T0 - DAY - GAP_MARGIN_MS)).toBe(true);
    expect(told?.unheard(T0 - DAY - GAP_MARGIN_MS - 1)).toBe(false);
    expect(told?.unheard(T0 + GAP_MARGIN_MS + 1)).toBe(false);
    expect(told?.unheard(Number.NaN)).toBe(false);
    // By the machine's clock: a messenger's clock two minutes ahead says a moment two minutes on.
    expect(told?.unheard(T0 + 3 * GAP_MARGIN_MS, 2 * GAP_MARGIN_MS)).toBe(true);
    expect(told?.unheard(T0 + 3 * GAP_MARGIN_MS)).toBe(false);
    // A clock said to be further from the machine's than any is, is none known.
    expect(told?.unheard(T0 + GAP_CLOCKS_MOST_MS, GAP_CLOCKS_MOST_MS)).toBe(true);
    expect(told?.unheard(T0 + GAP_CLOCKS_MOST_MS + 1, GAP_CLOCKS_MOST_MS + 1)).toBe(false);
    at.sweeps[0]?.through();
    await settled();
    // Let go with the gap.
    expect(told?.unheard(T0 - DAY)).toBe(false);
    // A wake of a message heard on the connection that the console did not take: the source
    // listened as it was written.
    await at.pass(GAP_COOL_MS);
    at.watch.missed(T0 + 1000);
    await settled();
    expect(at.sweeps).toHaveLength(2);
    expect(at.sweeps[1]?.told.unheard(T0 + 1000)).toBe(false);
  });

  it("says of no message heard whose wake was not taken that nothing listened as it was written", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    const told = at.sweeps[0]?.told;
    // Heard just before the connection was lost, within the minute given the messenger's
    // clock, and its wake not taken: written while the source listened.
    expect(told?.unheard(T0 - DAY - 1000)).toBe(true);
    at.watch.missed(T0 - DAY - 1000);
    expect(told?.unheard(T0 - DAY - 1000)).toBe(false);
    expect(told?.unheard(T0 - DAY - 999)).toBe(true);
    at.sweeps[0]?.through();
    await settled();
  });

  it("names every gap of listening one read is for, the latest so many, and the earliest no more past them: the while a connection stood between two is none", async () => {
    const HOUR = 60 * 60_000;
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    const told = at.sweeps[0]?.told;
    /** The connection listens for an hour, breaks, and the next stands an hour on, while the read runs. */
    const again = async (): Promise<void> => {
      await at.pass(HOUR);
      at.watch.ended(false);
      await at.pass(HOUR);
      at.watch.stands();
      await settled();
    };
    await again();
    // Two gaps, both named: the day before the first connection, and the second hour after it.
    expect(told?.unheard(T0 - HOUR)).toBe(true);
    expect(told?.unheard(T0 + HOUR + HOUR / 2)).toBe(true);
    // The first hour, in which the connection stood, is none.
    expect(told?.unheard(T0 + HOUR / 2)).toBe(false);
    for (let gap = 2; gap < GAP_UNHEARD; gap += 1) {
      await again();
    }
    // As many gaps as a read remembers, the first among them still.
    expect(told?.unheard(T0 - HOUR)).toBe(true);
    expect(told?.unheard(T0 + (2 * GAP_UNHEARD - 3) * HOUR + HOUR / 2)).toBe(true);
    await again();
    // One more: the first is named no more, the second and the latest are.
    expect(told?.unheard(T0 - HOUR)).toBe(false);
    expect(told?.unheard(T0 + HOUR + HOUR / 2)).toBe(true);
    expect(told?.unheard(T0 + (2 * GAP_UNHEARD - 1) * HOUR + HOUR / 2)).toBe(true);
    expect(at.sweeps).toHaveLength(1);
    at.sweeps[0]?.through();
    await at.watch.end();
  });

  it("remembers of so many messages heard whose wake was not taken, the latest, that each was written while the source listened", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    const told = at.sweeps[0]?.told;
    // Heard within the minute before the gap, a millisecond apart, and none of their wakes taken.
    const first = T0 - DAY - 1000;
    for (let n = 0; n < GAP_HEARD; n += 1) {
      at.watch.missed(first + n);
    }
    expect(told?.unheard(first)).toBe(false);
    expect(told?.unheard(first + GAP_HEARD - 1)).toBe(false);
    expect(told?.unheard(first + GAP_HEARD)).toBe(true);
    // One more than a read remembers: of the first of them nothing is known any more.
    at.watch.missed(first + GAP_HEARD);
    expect(told?.unheard(first + GAP_HEARD)).toBe(false);
    expect(told?.unheard(first + 1)).toBe(false);
    expect(told?.unheard(first)).toBe(true);
    at.sweeps[0]?.through();
    await at.watch.end();
  });

  it("lets go, with the read, of what it remembered of the messages heard: a gap found after it says of such a moment what it says of any", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(0);
    // Heard from a messenger whose clock is ahead of the machine's by more than a minute, which
    // nothing says here, and its wake not taken: read from its moment, and the read is through.
    const heard = T0 + GAP_MARGIN_MS + 20_000;
    at.watch.missed(heard);
    await settled();
    expect(at.sweeps).toHaveLength(1);
    const told = at.sweeps[0]?.told;
    expect(told?.unheard(heard)).toBe(false);
    at.sweeps[0]?.through();
    await settled();
    // The connection breaks, and the next stands half a minute on: a gap whose minute after
    // holds that moment.
    at.watch.ended(false);
    await at.pass(30_000);
    at.watch.stands();
    await settled();
    expect(told?.unheard(heard)).toBe(true);
    expect(told?.unheard(heard + GAP_MARGIN_MS)).toBe(false);
    await at.watch.end();
  });

  it("takes a connection that stands again with no gap for no while in which nothing listened", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    const told = at.sweeps[0]?.told;
    // The connection ends as one that heard to its end, and the next stands five seconds on.
    await at.pass(10 * 60_000);
    at.watch.ended(true);
    await at.pass(GAP_LEAST_MS / 2);
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 10 * 60_000 + GAP_LEAST_MS / 2));
    // Of a moment between the two connections it says nothing, and of the gap it reads, as before.
    expect(told?.unheard(T0 + 10 * 60_000 + GAP_LEAST_MS / 4)).toBe(false);
    expect(told?.unheard(T0 - 1000)).toBe(true);
    at.sweeps[0]?.through();
    await at.watch.end();
  });

  it("knows of no while in which nothing listened in a read that a wake not taken began, for that message or for another written about then", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(0);
    await at.pass(10 * 60_000);
    // Heard a minute ago, and the console did not take its wake: read from its moment on.
    const heard = T0 + 9 * 60_000;
    at.watch.missed(heard);
    await settled();
    expect(at.sweeps).toHaveLength(1);
    const told = at.sweeps[0]?.told;
    expect(told?.unheard(heard)).toBe(false);
    // Nor of another message, written between that moment and this one: the source listened.
    expect(told?.unheard(heard + 1)).toBe(false);
    expect(told?.unheard(heard + 30_000)).toBe(false);
    expect(told?.unheard(T0 + 10 * 60_000)).toBe(false);
    at.sweeps[0]?.through();
    await at.watch.end();
  });

  it("holds what the last pass left for whoever asks, and nothing once the read is through", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    expect(at.watch.left()).toBeUndefined();
    at.watch.stands();
    await settled();
    expect(at.watch.left()).toBeUndefined();
    at.sweeps[0]?.through("one conversation");
    await settled();
    expect(at.watch.left()).toBe("one conversation");
    await at.pass(GAP_AGAIN_MS);
    at.sweeps[1]?.through();
    await settled();
    expect(at.watch.left()).toBeUndefined();
  });

  it("answers what the pass under way holds from when that says it, in place of what the pass before left", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.told.holds("a direct conversation so far");
    expect(at.watch.left()).toBe("a direct conversation so far");
    at.sweeps[0]?.through("one conversation");
    await settled();
    expect(at.watch.left()).toBe("one conversation");
    await at.pass(GAP_AGAIN_MS);
    // The next pass goes on from that, until it says another: begun anew for another account.
    expect(at.watch.left()).toBe("one conversation");
    at.sweeps[1]?.told.holds("another account's");
    expect(at.watch.left()).toBe("another account's");
    at.sweeps[1]?.through();
    await settled();
    expect(at.watch.left()).toBeUndefined();
  });

  it("holds nothing more of a pass that failed in a way of its own", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.told.holds("one conversation");
    at.sweeps[0]?.fails(new Error("one of its own"));
    await settled();
    expect(at.watch.left()).toBeUndefined();
  });

  it("begins a gap at the moment of a message whose wake the console did not take, and reads it as any gap", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    at.watch.stands();
    await at.pass(30_000);
    expect(at.sweeps).toEqual([]);
    at.watch.missed(T0 + 20_000);
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 + 20_000));
    // Read from a minute before the message, for the moment its wake was not taken at.
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 + 20_000 - GAP_MARGIN_MS, stood: T0 + 30_000, left: undefined, last: false },
    ]);
    // Another while that read runs: read again once it is through, ten minutes after it began.
    await at.pass(5000);
    at.watch.missed(T0 + 33_000);
    at.sweeps[0]?.through();
    await settled();
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 + 33_000));
    await at.pass(GAP_COOL_MS);
    expect(at.sweeps[1]?.pass).toEqual({
      since: T0 + 33_000 - GAP_MARGIN_MS,
      stood: T0 + 35_000,
      left: undefined,
      last: false,
    });
    at.sweeps[1]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();

    // With no connection standing, the read begins at the one that stands next; and a moment
    // still to come, of a messenger's clock ahead, is this moment.
    const down = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    down.watch.stands();
    await settled();
    down.watch.ended(true);
    down.watch.missed(T0 + DAY);
    await settled();
    expect(down.sweeps).toEqual([]);
    expect(down.kept.get(KEPT_BEHIND)).toBe(String(T0));
    await down.pass(2000);
    down.watch.stands();
    await settled();
    expect(down.sweeps.map((one) => one.pass.since)).toEqual([T0 - GAP_MARGIN_MS]);
    down.sweeps[0]?.through();
    await down.watch.end();

    // A host that says no moment keeps none.
    const kept = new Map<string, string>();
    const clockless = gapWatch<string>(
      { kept, log: () => undefined, wait: async () => undefined },
      { name: "slack", keep: (name, value) => kept.set(name, value), sweep: async () => undefined },
    );
    clockless.missed(T0);
    expect([...kept]).toEqual([]);
  });

  it("hands the read the places of the wakes the console did not take, each once, and says that nothing else began it", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    at.watch.stands();
    await at.pass(30_000);
    at.watch.missed(T0 + 20_000, "brought:C0OPS:");
    await settled();
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      {
        since: T0 + 20_000 - GAP_MARGIN_MS,
        stood: T0 + 30_000,
        left: undefined,
        last: false,
        missed: { places: ["brought:C0OPS:"], only: true },
      },
    ]);
    // The same through all the passes of the read, whatever is said meanwhile.
    at.watch.missed(T0 + 25_000, "brought:D0MIRA:");
    at.watch.missed(T0 + 26_000, "brought:D0MIRA:");
    at.sweeps[0]?.through("one place");
    await at.pass(GAP_AGAIN_MS);
    expect(at.sweeps[1]?.pass.missed).toEqual({ places: ["brought:C0OPS:"], only: true });
    // And what was said meanwhile is the next read's.
    at.sweeps[1]?.through();
    await at.pass(GAP_COOL_MS);
    expect(at.sweeps[2]?.pass.missed).toEqual({ places: ["brought:D0MIRA:"], only: true });
    at.sweeps[2]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("has everything read where a gap was found beside such a wake, where one names no place or none that reads as one, or more than so many do", async () => {
    // A connection that broke and stood again while the wake's read was still to begin.
    const beside = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    beside.watch.stands();
    await settled();
    beside.watch.ended(false);
    beside.watch.missed(T0 - 1000, "brought:C0OPS:");
    await beside.pass(1000);
    beside.watch.stands();
    await settled();
    expect(beside.sweeps[0]?.pass.missed).toEqual({ places: ["brought:C0OPS:"], only: false });
    // A read that was for everything leaves the next to what begins it: a wake not taken
    // after it, and nothing beside, begins one for its place alone.
    beside.sweeps[0]?.through();
    await settled();
    beside.watch.missed(T0 + 500, "brought:D0MIRA:");
    await beside.pass(GAP_COOL_MS);
    expect(beside.sweeps[1]?.pass.missed).toEqual({ places: ["brought:D0MIRA:"], only: true });
    beside.sweeps[1]?.through();
    await beside.watch.end();

    // A wake that names no place, alone and beside one that does.
    const unnamed = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    unnamed.watch.stands();
    await settled();
    unnamed.watch.missed(T0 - 1000);
    await settled();
    expect(unnamed.sweeps[0]?.pass.missed).toBeUndefined();
    unnamed.watch.missed(T0 - 900, "brought:C0OPS:");
    unnamed.watch.missed(T0 - 800);
    unnamed.sweeps[0]?.through();
    await unnamed.pass(GAP_COOL_MS);
    expect(unnamed.sweeps[1]?.pass.missed).toEqual({ places: ["brought:C0OPS:"], only: false });
    // One that does not read as a place is none: nothing of it is handed on.
    unnamed.watch.missed(T0, "a place\nwith a line of its own");
    unnamed.watch.missed(T0, "x".repeat(201));
    unnamed.sweeps[1]?.through();
    await unnamed.pass(GAP_COOL_MS);
    expect(unnamed.sweeps[2]?.pass.missed).toBeUndefined();
    unnamed.sweeps[2]?.through();
    await unnamed.watch.end();

    // More places than a read is handed: the first so many, and everything is read.
    const many = since({ [KEPT_LISTENED]: String(T0 - 5000) });
    many.watch.stands();
    await settled();
    many.watch.ended(true);
    for (let place = 0; place <= GAP_MISSED; place += 1) {
      many.watch.missed(T0, `brought:C0N${place}:`);
    }
    many.watch.stands();
    await settled();
    expect(many.sweeps[0]?.pass.missed?.only).toBe(false);
    expect(many.sweeps[0]?.pass.missed?.places).toHaveLength(GAP_MISSED);
    many.sweeps[0]?.through();
    await many.watch.end();
  });

  it("keeps the beginning of a wake not taken once the source's listening ended, and begins nothing: the source's next run reads it, for that place", async () => {
    const kept = new Map([[KEPT_LISTENED, String(T0 - 5000)]]);
    const at = watched({ kept });
    at.watch.stands();
    await at.pass(30_000);
    at.watch.ended(true);
    await at.watch.end();
    // What was heard before the end is raised still, and the console does not take it.
    at.watch.missed(T0 + 20_000, "brought:C0OPS:");
    await settled();
    expect(at.sweeps).toEqual([]);
    expect(kept.get(KEPT_BEHIND)).toBe(String(T0 + 20_000));
    // The source's next run in the same runner, on a connection that stands at once.
    const next = watched({ kept, at: T0 + 32_000 });
    next.watch.stands();
    await settled();
    expect(next.sweeps.map((one) => one.pass)).toEqual([
      {
        since: T0 + 20_000 - GAP_MARGIN_MS,
        stood: T0 + 30_000,
        left: undefined,
        last: false,
        missed: { places: ["brought:C0OPS:"], only: true },
      },
    ]);
    next.sweeps[0]?.through();
    await next.watch.end();
    // A runner started again knows the beginning alone, and reads everything.
    const again = watched({
      kept: new Map([
        [KEPT_LISTENED, String(T0 + 30_000)],
        [KEPT_BEHIND, String(T0 + 20_000)],
      ]),
      at: T0 + 32_000,
    });
    again.watch.stands();
    await settled();
    expect(again.sweeps.map((one) => one.pass.missed)).toEqual([undefined]);
    again.sweeps[0]?.through();
    await again.watch.end();
  });

  describe("of a source that reads such places alone", () => {
    const HERE = "710000000000000001";
    const THERE = "710000000000000002";
    const only = (...places: string[]) => ({ places, only: true });
    const begins = (at: { readonly kept: ReadonlyMap<string, string> }) =>
      Object.fromEntries([...at.kept].filter(([name]) => name.startsWith(KEPT_BEHIND)));
    const standing = async (kept: Record<string, string> = {}, at = T0) => {
      const one = watched({
        alone: true,
        at,
        kept: new Map(Object.entries({ [KEPT_LISTENED]: String(T0 - 5000), ...kept })),
      });
      one.watch.stands();
      await settled();
      return one;
    };

    it("keeps the beginning of each under its own name, and none of a gap", async () => {
      const at = await standing();
      await at.pass(30_000);
      at.watch.missed(T0 - DAY, HERE);
      await settled();
      expect(begins(at)).toEqual({ [behindAs(HERE)]: String(T0 - DAY) });
      expect(at.sweeps[0]?.pass).toMatchObject({
        since: T0 - DAY - GAP_MARGIN_MS,
        missed: only(HERE),
      });
      expect(gapSince(at.kept, T0, HERE)).toBe(T0 - DAY - GAP_MARGIN_MS);
      expect(gapSince(at.kept, T0, THERE)).toBeUndefined();
      expect(gapSince(at.kept, T0)).toBeUndefined();
      // A read of a place or two holds no gathering back.
      expect(at.watch.reads()).toBe(false);
      // What wakes meanwhile is marked, and the marks go with the read.
      gapMark(at.kept, "710000000000000009");
      expect(gapWoke(at.kept, "710000000000000009")).toBe(true);
      at.sweeps[0]?.through();
      await settled();
      expect([...at.kept.keys()]).toEqual([KEPT_LISTENED]);
      await at.watch.end();
    });

    it("waits with a read of one for no read before it but one of the same place, and puts no gap off", async () => {
      const at = await standing({ [KEPT_LISTENED]: String(T0 - DAY) });
      expect(at.sweeps).toHaveLength(1);
      at.sweeps[0]?.through();
      await at.pass(1000);
      at.watch.missed(T0 + 500, HERE);
      await settled();
      expect(at.sweeps[1]?.pass.missed).toEqual(only(HERE));
      // Not taken again as that read raised it: the place waits, and another does not.
      at.watch.missed(T0 + 900, HERE);
      at.watch.missed(T0 + 800, HERE);
      at.watch.missed(T0 + 950, HERE);
      at.sweeps[1]?.through();
      await at.pass(GAP_COOL_MS - 2000);
      expect(at.sweeps).toHaveLength(2);
      expect(begins(at)).toEqual({ [behindAs(HERE)]: String(T0 + 800) });
      at.watch.missed(T0 + 90_000, THERE);
      await settled();
      expect(at.sweeps[2]?.pass.missed).toEqual(only(THERE));
      at.sweeps[2]?.through();
      await settled();
      expect(begins(at)).toEqual({ [behindAs(HERE)]: String(T0 + 800) });
      expect(at.sweeps).toHaveLength(3);
      await at.pass(2000);
      expect(at.sweeps[3]?.pass.missed).toEqual(only(HERE));
      at.sweeps[3]?.through();
      await settled();
      expect(begins(at)).toEqual({});
      // A connection that broke: everything is read, however soon after the places.
      at.watch.ended(false);
      await at.pass(1000);
      at.watch.stands();
      await settled();
      expect(at.sweeps[4]?.pass.missed).toBeUndefined();
      at.sweeps[4]?.through();
      await at.watch.end();
    });

    it("reads everything at once where a gap is found while a place waits, and that place with it", async () => {
      const at = await standing();
      at.watch.missed(T0, HERE);
      await settled();
      at.watch.missed(T0, HERE);
      at.sweeps[0]?.through();
      await at.pass(MINUTE_MS);
      expect(at.sweeps).toHaveLength(1);
      at.watch.ended(false);
      await at.pass(1000);
      at.watch.stands();
      await settled();
      expect(at.sweeps[1]?.pass.missed).toEqual({ places: [HERE], only: false });
      at.sweeps[1]?.through();
      await settled();
      expect(begins(at)).toEqual({});
      await at.watch.end();
    });

    it("waits after a read of everything as the next one of everything does, with a place found while that read ran", async () => {
      const at = await standing({ [KEPT_LISTENED]: String(T0 - DAY) });
      at.watch.missed(T0 - 1000, HERE);
      at.sweeps[0]?.through();
      await at.pass(GAP_COOL_MS - 1000);
      expect(at.sweeps).toHaveLength(1);
      expect(begins(at)).toEqual({ [behindAs(HERE)]: String(T0 - 1000) });
      await at.pass(1000);
      expect(at.sweeps[1]?.pass.missed).toEqual(only(HERE));
      at.sweeps[1]?.through();
      await at.watch.end();
    });

    it("goes on with those alone in a runner started again, each from its own beginning, and beside a gap with everything", async () => {
      const kept = { [behindAs(HERE)]: String(T0 - DAY), [behindAs(THERE)]: String(T0 - 9000) };
      const before = watched({ alone: true, kept: new Map(Object.entries(kept)) });
      expect(before.watch.reads()).toBe(false);
      const at = await standing(kept);
      expect(at.sweeps.map((one) => one.pass)).toEqual([
        {
          since: T0 - DAY - GAP_MARGIN_MS,
          stood: T0,
          left: undefined,
          last: false,
          missed: only(HERE, THERE),
        },
      ]);
      expect(gapSince(at.kept, T0, THERE)).toBe(T0 - 9000 - GAP_MARGIN_MS);
      at.sweeps[0]?.through();
      await settled();
      expect(begins(at)).toEqual({});
      await at.watch.end();
      const beside = await standing({ ...kept, [KEPT_BEHIND]: String(T0 - 20_000) });
      expect(beside.sweeps[0]?.pass).toMatchObject({
        since: T0 - 20_000 - GAP_MARGIN_MS,
        missed: { places: [HERE, THERE], only: false },
      });
      // Of a place the earlier of the two beginnings counts.
      expect(gapSince(beside.kept, T0, HERE)).toBe(T0 - DAY - GAP_MARGIN_MS);
      expect(gapSince(beside.kept, T0, THERE)).toBe(T0 - 20_000 - GAP_MARGIN_MS);
      beside.sweeps[0]?.through();
      await settled();
      expect(begins(beside)).toEqual({});
      await beside.watch.end();
    });

    it("says of one that failed what was not read, and not that nothing listened", async () => {
      const at = await standing();
      at.watch.missed(T0, HERE);
      await settled();
      at.sweeps[0]?.fails(new TypeError("of its own"));
      await settled();
      expect(at.log).toEqual([
        "what the agent may have missed at slack was not read through (TypeError)",
      ]);
      await at.watch.end();
    });
  });

  it("reads a gap found while a read ran though that read then fails in a way of its own", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.watch.ended(false);
    await at.pass(20_000);
    at.watch.stands();
    await settled();
    at.sweeps[0]?.fails(new TypeError("xoxp-not-a-real-token refused"));
    await settled();
    // The read that failed is not taken up again, and the gap found since is still to be read.
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0));
    await at.pass(GAP_COOL_MS);
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
      { since: T0 - GAP_MARGIN_MS, stood: T0 + 20_000, left: undefined, last: false },
    ]);
    // Failing again, with no gap found since, it is let go as any read that fails.
    at.sweeps[1]?.fails(new TypeError("xoxp-not-a-real-token refused"));
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(2);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("begins one read at most every ten minutes, whatever is found meanwhile, and reads it all then", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through();
    await settled();
    // A connection that breaks and stands every minute.
    for (let minute = 1; minute <= 9; minute += 1) {
      at.watch.ended(false);
      await at.pass(LISTENED_EVERY_MS);
      at.watch.stands();
      await settled();
      expect(at.sweeps).toHaveLength(1);
    }
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0));
    await at.pass(LISTENED_EVERY_MS);
    expect(at.sweeps.map((one) => one.pass)).toEqual([
      { since: T0 - DAY - GAP_MARGIN_MS, stood: T0, left: undefined, last: false },
      {
        since: T0 - GAP_MARGIN_MS,
        stood: T0 + 9 * LISTENED_EVERY_MS,
        left: undefined,
        last: false,
      },
    ]);
    at.sweeps[1]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("reads once where a connection is opened anew at once while a read runs", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.watch.ended(true);
    await at.pass(1000);
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through();
    await at.pass(DAY);
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
  });

  it("is none where the moment kept is still to come, of a clock set back, or is no moment at all", async () => {
    const ahead = since({ [KEPT_LISTENED]: String(T0 + DAY) });
    ahead.watch.stands();
    await settled();
    expect(ahead.sweeps).toEqual([]);
    expect(Object.fromEntries(ahead.kept)).toEqual({ [KEPT_LISTENED]: String(T0) });

    const hostile = since({ [KEPT_LISTENED]: "soon", [KEPT_BEHIND]: "1e99" });
    hostile.watch.stands();
    await settled();
    expect(hostile.sweeps).toEqual([]);
    expect(Object.fromEntries(hostile.kept)).toEqual({ [KEPT_LISTENED]: String(T0) });

    // A beginning kept that is still to come: nothing was written between it and now.
    const later = since({
      [KEPT_LISTENED]: String(T0 - 1000),
      [KEPT_BEHIND]: String(T0 + 30 * DAY),
      "late:C0OPS:1762800000.000100": "woke",
    });
    later.watch.stands();
    await settled();
    expect(later.sweeps).toEqual([]);
    expect(Object.fromEntries(later.kept)).toEqual({ [KEPT_LISTENED]: String(T0) });

    // One of the beginning of time is read from seven days back, as any long gap is.
    const epoch = since({ [KEPT_LISTENED]: String(T0 - 1000), [KEPT_BEHIND]: "0" });
    epoch.watch.stands();
    await settled();
    expect(epoch.sweeps.map((one) => one.pass.since)).toEqual([T0 - GAP_MOST_MS]);
  });

  it("lets go of marks that stand with no gap being read, whatever file they came from", () => {
    const stray = since({
      [KEPT_LISTENED]: String(T0 - 1000),
      "late:C0OPS:1762800000.000100": "woke",
    });
    expect(Object.fromEntries(stray.kept)).toEqual({ [KEPT_LISTENED]: String(T0 - 1000) });
  });

  it("is none where the messenger itself sends again what was written since the connection before, and a read that was not through is still taken up", async () => {
    const caught = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    caught.watch.stands(true);
    await settled();
    expect(caught.sweeps).toEqual([]);
    expect(Object.fromEntries(caught.kept)).toEqual({ [KEPT_LISTENED]: String(T0) });

    const behind = since({
      [KEPT_LISTENED]: String(T0 - DAY),
      [KEPT_BEHIND]: String(T0 - 2 * DAY),
    });
    behind.watch.stands(true);
    await settled();
    expect(behind.sweeps.map((one) => one.pass.since)).toEqual([T0 - 2 * DAY - GAP_MARGIN_MS]);
    expect(behind.kept.get(KEPT_BEHIND)).toBe(String(T0 - 2 * DAY));
  });

  it("says in a line that a read failed, and does not take it up again", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.fails(new TypeError("xoxp-not-a-real-token refused"));
    await at.pass(DAY);
    expect(at.log).toEqual([
      "what was written at slack while nothing listened was not read through (TypeError)",
    ]);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    expect(at.sweeps).toHaveLength(1);
  });
});

describe("whether a read of a gap is under way, for whoever reads the same messenger for what can wait", () => {
  it("says so from before the first connection stands, where the moment kept is a gap ago, until the pass is over", async () => {
    const at = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - DAY)]]) });
    expect(at.watch.reads()).toBe(true);
    at.watch.stands();
    await settled();
    expect(at.watch.reads()).toBe(true);
    at.sweeps[0]?.through("one conversation");
    await settled();
    // Between two passes nothing is asked of the messenger.
    expect(at.watch.reads()).toBe(false);
    await at.pass(GAP_AGAIN_MS);
    expect(at.watch.reads()).toBe(true);
    at.sweeps[1]?.through();
    await settled();
    expect(at.watch.reads()).toBe(false);
  });

  it("says so of a read kept from before, and of none where nothing is a gap ago", async () => {
    const behind = watched({
      kept: new Map([
        [KEPT_LISTENED, String(T0 - 1000)],
        [KEPT_BEHIND, String(T0 - DAY)],
      ]),
    });
    expect(behind.watch.reads()).toBe(true);

    const near = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - 1000)]]) });
    expect(near.watch.reads()).toBe(false);
    near.watch.stands();
    await settled();
    expect(near.watch.reads()).toBe(false);

    const first = watched();
    expect(first.watch.reads()).toBe(false);
  });

  it("holds nobody for longer than a quarter of an hour: neither for a connection that does not stand nor for a pass that does not end", async () => {
    const down = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - DAY)]]) });
    await down.pass(GAP_HELD_MS - 1);
    expect(down.watch.reads()).toBe(true);
    await down.pass(1);
    expect(down.watch.reads()).toBe(false);

    const long = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - DAY)]]) });
    long.watch.stands();
    await long.pass(GAP_HELD_MS - 1);
    expect(long.watch.reads()).toBe(true);
    await long.pass(1);
    expect(long.watch.reads()).toBe(false);
  });
});

describe("a minute that comes late, of a machine that slept", () => {
  const HOUR = 60 * 60_000;

  it("keeps the moment no more on that connection, however it ends, and the next that stands finds the gap from before the sleep", async () => {
    const at = watched();
    at.watch.stands();
    await at.pass(LISTENED_EVERY_MS);
    // Three hours pass at once: the wait of a minute is over only as the machine wakes.
    await at.slept(3 * HOUR);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS));
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS));
    // Asked for a new connection in so many words: still nothing says that this one heard
    // through the sleep.
    at.watch.ended(true);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS));
    expect(at.sweeps).toEqual([]);
    await at.pass(2000);
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 + LISTENED_EVERY_MS));
    expect(at.sweeps.map((one) => one.pass.since)).toEqual([
      T0 + LISTENED_EVERY_MS - GAP_MARGIN_MS,
    ]);
  });

  it("keeps no moment as a connection ends in order after a sleep, before the minute came due", async () => {
    const at = watched();
    at.watch.stands();
    await at.pass(LISTENED_EVERY_MS + 20_000);
    // The machine wakes to a connection the messenger closes in so many words, and the wait of
    // a minute has not come round yet.
    at.sleeps(3 * HOUR);
    at.watch.ended(true);
    await at.wakes();
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS));
    await at.pass(2000);
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 + LISTENED_EVERY_MS));
    expect(at.sweeps.map((one) => one.pass.since)).toEqual([T0]);

    // No sleep, and the same end keeps the moment: up to a minute and ten seconds after the last.
    const awake = watched();
    awake.watch.stands();
    awake.sleeps(LISTENED_EVERY_MS + GAP_LEAST_MS - 1);
    awake.watch.ended(true);
    expect(awake.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS + GAP_LEAST_MS - 1));
  });

  it("finds the gap on the same connection where the messenger says a word on it after all, and keeps the moment again", async () => {
    const at = watched();
    at.watch.stands();
    // A word on a connection that stands and is not doubted says nothing new.
    await at.pass(30_000);
    at.watch.stands();
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0));
    await at.slept(3 * HOUR);
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0));
    expect(at.sweeps.map((one) => one.pass.since)).toEqual([T0 - GAP_MARGIN_MS]);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000 + 3 * HOUR));
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000 + 3 * HOUR + LISTENED_EVERY_MS));
  });

  it("takes a minute that comes less than ten seconds late for none", async () => {
    const at = watched();
    at.watch.stands();
    await at.slept(LISTENED_EVERY_MS + GAP_LEAST_MS - 1);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS + GAP_LEAST_MS - 1));
    await at.slept(LISTENED_EVERY_MS + GAP_LEAST_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS + GAP_LEAST_MS - 1));
  });
});

describe("the marks of what woke while a gap is read", () => {
  it("are kept only while a gap is read, and let go with it", async () => {
    const none = new Map<string, string>([[KEPT_LISTENED, String(T0)]]);
    gapMark(none, "C0OPS:1762800000.000100");
    expect(gapWoke(none, "C0OPS:1762800000.000100")).toBe(false);
    expect([...none.keys()]).toEqual([KEPT_LISTENED]);

    const at = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - DAY)]]) });
    at.watch.stands();
    await settled();
    gapMark(at.kept, "C0OPS:1762800000.000100");
    gapMark(at.kept, "D0DIRECT:1762800000.000200");
    expect(gapWoke(at.kept, "C0OPS:1762800000.000100")).toBe(true);
    expect(gapWoke(at.kept, "C0OPS:1762800000.000300")).toBe(false);
    // A pass that leaves something keeps them for the next.
    at.sweeps[0]?.through("one conversation");
    await at.pass(GAP_AGAIN_MS);
    expect(gapWoke(at.kept, "D0DIRECT:1762800000.000200")).toBe(true);
    at.sweeps[1]?.through();
    await settled();
    expect(Object.fromEntries(at.kept)).toEqual({
      [KEPT_LISTENED]: String(T0 + GAP_AGAIN_MS),
    });
  });

  it("are the latest two hundred, whatever else is kept, and of an id held to a shape", () => {
    const kept = new Map<string, string>([
      [KEPT_BEHIND, String(T0 - DAY)],
      ["carried:C0OPS:1", "woke"],
    ]);
    for (let at = 0; at < GAP_MARKS + 5; at += 1) {
      gapMark(kept, `C0OPS:${at}`);
    }
    expect([...kept.keys()].filter((name) => name.startsWith("late:"))).toHaveLength(GAP_MARKS);
    expect(gapWoke(kept, "C0OPS:4")).toBe(false);
    expect(gapWoke(kept, "C0OPS:5")).toBe(true);
    // Marked again, a message is among the latest again: the next one lets go of another.
    gapMark(kept, "C0OPS:5");
    gapMark(kept, "C0OPS:new");
    expect([...kept.keys()].filter((name) => name.startsWith("late:"))).toHaveLength(GAP_MARKS);
    expect(gapWoke(kept, "C0OPS:5")).toBe(true);
    expect(gapWoke(kept, "C0OPS:6")).toBe(false);
    expect(gapWoke(kept, `C0OPS:${GAP_MARKS + 4}`)).toBe(true);
    expect(kept.get("carried:C0OPS:1")).toBe("woke");
    const before = kept.size;
    for (const hostile of ["", "C0OPS 1", "C0OPS\n1", "../x", "1".repeat(81)]) {
      gapMark(kept, hostile);
      expect(gapWoke(kept, hostile)).toBe(false);
    }
    expect(kept.size).toBe(before);
  });

  it("hold what a place was told of in one mark of its own, whatever it stands for: only while a gap is read, among the latest, and held to a shape", async () => {
    const told = "1762800000.000100-1762800060.000200";
    const none = new Map<string, string>([[KEPT_LISTENED, String(T0)]]);
    gapMarkTold(none, "C0OPS:", told);
    expect(gapTold(none, "C0OPS:")).toBeUndefined();
    expect([...none.keys()]).toEqual([KEPT_LISTENED]);

    const at = watched({ kept: new Map([[KEPT_LISTENED, String(T0 - DAY)]]) });
    at.watch.stands();
    await settled();
    gapMarkTold(at.kept, "C0OPS:", told);
    gapMark(at.kept, "C0OPS:1762800120.000300");
    expect(gapTold(at.kept, "C0OPS:")).toBe(told);
    expect(gapTold(at.kept, "D0DIRECT:")).toBeUndefined();
    // Told of again, the place has its one mark still, with what stands now, as the latest.
    const more = "1762800000.000100-1762800180.000400";
    gapMarkTold(at.kept, "C0OPS:", more);
    expect([...at.kept.keys()].filter((name) => name.startsWith("late:"))).toEqual([
      "late:C0OPS:1762800120.000300",
      "late:told:C0OPS:",
    ]);
    expect(gapTold(at.kept, "C0OPS:")).toBe(more);
    // No message is taken for one that woke by it.
    expect(gapWoke(at.kept, "told:C0OPS:")).toBe(false);
    // A pass that leaves something keeps it for the next, and it is let go with the gap.
    at.sweeps[0]?.through("one conversation");
    await at.pass(GAP_AGAIN_MS);
    expect(gapTold(at.kept, "C0OPS:")).toBe(more);
    at.sweeps[1]?.through();
    await settled();
    expect(Object.fromEntries(at.kept)).toEqual({
      [KEPT_LISTENED]: String(T0 + GAP_AGAIN_MS),
    });

    // Read back from a file, the name is this part's own and holds such a value alone.
    expect(gapKept("late:told:C0OPS:")).toBe(true);
    expect(gapKeptFits("late:told:C0OPS:", more)).toBe(true);
    expect(gapKeptFits("late:told:C0OPS:", `${told},${more}`)).toBe(true);
    for (const hostile of ["woke", "", "1 2", "1-2\n3-4", "soon", "1".repeat(201)]) {
      expect(gapKeptFits("late:told:C0OPS:", hostile)).toBe(false);
    }
    expect(gapKeptFits("late:C0OPS:1762800120.000300", more)).toBe(false);

    // Among the latest two hundred with the marks of what woke, and nothing else marked by it.
    const kept = new Map<string, string>([[KEPT_BEHIND, String(T0 - DAY)]]);
    gapMarkTold(kept, "C0OPS:", told);
    const before = kept.size;
    for (const [place, value] of [
      ["C0OPS:", "woke"],
      ["C0OPS:", ""],
      ["C0OPS:", "1".repeat(201)],
      ["C0OPS 1", told],
      ["C0OPS\n1", told],
      ["1".repeat(76), told],
    ] as const) {
      gapMarkTold(kept, place, value);
      expect(gapTold(kept, place)).toBe(place === "C0OPS:" ? told : undefined);
    }
    expect(kept.size).toBe(before);
    // What stands under the name in another shape is nothing told.
    kept.set("late:told:D0DIRECT:", "woke");
    expect(gapTold(kept, "D0DIRECT:")).toBeUndefined();
    kept.delete("late:told:D0DIRECT:");
    for (let one = 0; one < GAP_MARKS - 1; one += 1) {
      gapMark(kept, `C0OPS:${one}`);
    }
    expect(gapTold(kept, "C0OPS:")).toBe(told);
    gapMark(kept, "C0OPS:last");
    expect(gapTold(kept, "C0OPS:")).toBeUndefined();
    expect([...kept.keys()].filter((name) => name.startsWith("late:"))).toHaveLength(GAP_MARKS);
    // And one more of its own lets go of the oldest mark there is, as a message's does.
    gapMarkTold(kept, "D0DIRECT:", told);
    expect([...kept.keys()].filter((name) => name.startsWith("late:"))).toHaveLength(GAP_MARKS);
    expect(gapWoke(kept, "C0OPS:0")).toBe(false);
    expect(gapWoke(kept, "C0OPS:1")).toBe(true);
    expect(gapTold(kept, "D0DIRECT:")).toBe(told);
  });
});

describe("the one wake a place of what a read of a gap read", () => {
  const before = (one: string, other: string): boolean => Number(one) < Number(other);

  it("is the latest said to the agent in each place, the places in the order they were first said in", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "first in ops");
    places.said("dev", "11", "only in dev");
    places.said("ops", "30", "latest in ops");
    places.said("ops", "20", "between in ops");
    expect(places.places()).toEqual(["ops", "dev"]);
    expect(places.places().map((place) => places.of(place))).toEqual([
      "latest in ops",
      "only in dev",
    ]);
    expect(places.of("elsewhere")).toBeUndefined();
  });

  it("is the latest that would have woken at once, whatever was written after it that would only have waited", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "a mention", false);
    places.said("ops", "20", "a reply to others", true);
    places.said("ops", "30", "another to others", true);
    expect(places.of("ops")).toBe("a mention");
    // Where every one of them would only have waited, the latest of those.
    places.said("dev", "10", "a reply to others", true);
    places.said("dev", "20", "the latest to others", true);
    expect(places.of("dev")).toBe("the latest to others");
  });

  it("raises nothing where the account itself wrote there after it, and still where it wrote before", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "asked in ops");
    places.own("ops", "5");
    places.own("ops", "20");
    places.own("ops", "15");
    places.said("dev", "10", "asked in dev");
    places.own("dev", "5");
    places.own("elsewhere", "99");
    expect(places.places().map((place) => places.of(place))).toEqual([undefined, "asked in dev"]);
  });

  it("is what waited where the account answered what was said to it and others wrote on", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "a mention", false);
    places.own("ops", "15");
    places.said("ops", "20", "a reply to others", true);
    expect(places.of("ops")).toBe("a reply to others");
  });

  it("is the latest that is owed a wake still, by a test the caller hands it: one that woke already leaves the wake to the latest before it that did not", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "20", "second");
    places.said("ops", "10", "first");
    places.said("ops", "30", "third");
    const woke = new Set(["third"]);
    const owed = (one: string): boolean => !woke.has(one);
    expect(places.of("ops", owed)).toBe("second");
    woke.add("second");
    expect(places.of("ops", owed)).toBe("first");
    // None is owed one: the place is done.
    woke.add("first");
    expect(places.of("ops", owed)).toBeUndefined();
    // With no test, the latest as ever.
    expect(places.of("ops")).toBe("third");
    expect(places.of("elsewhere", owed)).toBeUndefined();
    // Whichever order they were told in: the oldest first too, as a read answers them.
    places.said("dev", "10", "dev first");
    places.said("dev", "20", "dev second");
    places.said("dev", "30", "dev third");
    woke.add("dev third");
    expect(places.of("dev", owed)).toBe("dev second");
  });

  it("answers nothing owed of before the account's own last word there, and what would only have waited where nothing else was said", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "asked first");
    places.own("ops", "15");
    places.said("ops", "20", "asked again");
    // The later one woke: the earlier stands before the account's own word, and is let go.
    expect(places.of("ops", (one) => one !== "asked again")).toBeUndefined();
    expect(places.of("ops", () => true)).toBe("asked again");
    // What would only have waited is never the wake behind one said so as to wake, owed or not.
    places.said("dev", "10", "a mention");
    places.said("dev", "20", "a reply to others", true);
    expect(places.of("dev", (one) => one !== "a mention")).toBeUndefined();
    // Where nothing else was said there it is the wake, and owed by the same test.
    places.said("web", "10", "a reply to others", true);
    expect(places.of("web", () => true)).toBe("a reply to others");
    expect(places.of("web", () => false)).toBeUndefined();
  });

  it("holds every message a read tells of a place, as many as one reads, and the words of the latest few alone, whichever order they are told in", () => {
    const bare = (one: string): string => (one.endsWith(", bare") ? one : `${one}, bare`);
    const all = Array.from({ length: GAP_OWED + 5 }, (_, at) => at + 1);
    const below =
      (least: number) =>
      (one: string): boolean =>
        Number.parseInt(one.slice("message ".length), 10) < least;
    for (const told of [all, all.toReversed(), [...all.slice(9), ...all.slice(0, 9)]]) {
      const places = saidLatest<string>(before, undefined, undefined, bare);
      for (const moment of told) {
        places.said("ops", String(moment), `message ${moment}`);
      }
      expect(places.of("ops", below(GAP_OWED + 5))).toBe(`message ${GAP_OWED + 4}`);
      expect(places.of("ops", below(7))).toBe("message 6");
      // Past the latest few it is known that something was said, by whom and when.
      expect(places.of("ops", below(6))).toBe("message 5, bare");
      expect(places.owed("ops", () => true)).toEqual(
        all.map((moment) => (moment <= 5 ? `message ${moment}, bare` : `message ${moment}`)),
      );
      expect(places.more("ops")).toBe(false);
    }
    // Past what a read reads of one, the oldest goes, and the place says that there was more.
    const places = saidLatest<string>(before);
    for (let moment = 1; moment <= GAP_SAID + 3; moment += 1) {
      places.said("ops", String(moment), `message ${moment}`);
    }
    expect(places.owed("ops", () => true)).toHaveLength(GAP_SAID);
    expect(places.owed("ops", () => true)[0]).toBe("message 4");
    expect([places.more("ops"), places.more("dev")]).toEqual([true, false]);
    // As it does where the source read less than was written there.
    places.longer("dev");
    expect(places.more("dev")).toBe(true);
  });

  it("answers every message held of a place that is owed a wake, the oldest first, and holds the latest of each writer whoever wrote last, and however much", () => {
    const writer = (one: string): string | undefined => one.split(" ")[0];
    const places = saidLatest<string>(
      before,
      () => false,
      writer,
      (one) => (one.endsWith(", bare") ? one : `${one}, bare`),
    );
    places.said("ops", "1", "tom 1");
    places.said("ops", "2", "kim 2");
    // Someone writes more after them than a read holds the words of.
    for (let moment = 3; moment < 3 + GAP_OWED + 5; moment += 1) {
      places.said("ops", String(moment), `guest ${moment}`);
    }
    const all = places.owed("ops", () => true);
    expect(all).toHaveLength(GAP_OWED + 7);
    // Every one of them is there, and with its words the latest few and each writer's latest.
    expect(all.filter((one) => one.endsWith(", bare"))).toEqual(
      [3, 4, 5, 6, 7].map((moment) => `guest ${moment}, bare`),
    );
    expect(all.slice(0, 2)).toEqual(["tom 1", "kim 2"]);
    expect(all.at(-1)).toBe(`guest ${GAP_OWED + 7}`);
    // Only what is owed a wake still, and the place's one wake chosen among the same.
    expect(places.owed("ops", (one) => !one.startsWith("guest"))).toEqual(["tom 1", "kim 2"]);
    expect(places.of("ops", (one) => !one.startsWith("guest"))).toBe("kim 2");
    // None of before the account's own last message there.
    places.own("ops", "2");
    expect(places.owed("ops", () => true)[0]).toBe("kim 2");
    // Nobody's message goes for how many others wrote after it, each once.
    for (let other = 0; other < GAP_OWED * 2; other += 1) {
      places.said("ops", String(100 + other), `w${other} ${100 + other}`);
    }
    expect(places.owed("ops", (one) => !one.startsWith("w")).slice(0, 1)).toEqual(["kim 2"]);
    expect(places.owed("ops", (one) => one.startsWith("w"))).toHaveLength(GAP_OWED * 2);
    expect(places.owed("ops", (one) => one.startsWith("w"))[0]).toBe("w0 100");
    // Past as many as a read reads of a place, what goes first is not a writer's latest.
    for (let other = 0; other < GAP_SAID - GAP_OWED * 2 - 2; other += 1) {
      places.said("ops", String(1000 + other), `x${other} ${1000 + other}`);
    }
    expect(places.owed("ops", (one) => !/^[wx]/.test(one))).toEqual([
      "kim 2",
      `guest ${GAP_OWED + 7}`,
    ]);
    expect(places.more("ops")).toBe(true);
  });

  it("passes over what the agent has by the time it is told, and holds of the rest the latest so many: its place alone is kept", () => {
    const has = (one: string): boolean => Number(one.slice("message ".length)) > 100;
    const places = saidLatest<string>(before, has);
    for (let moment = 1; moment <= 100 + GAP_OWED + 5; moment += 1) {
      places.said("ops", String(moment), `message ${moment}`);
    }
    // However many later ones it has, the wake is owed for the latest it has not.
    expect(places.of("ops", (one) => !has(one))).toBe("message 100");
    expect(places.woke("ops")).toHaveLength(100);
    // A place of which it has everything is one something was said in, and owed nothing.
    places.said("dev", "101", "message 101");
    expect(places.places()).toEqual(["ops", "dev"]);
    expect(places.of("dev")).toBeUndefined();
    expect(places.woke("dev")).toEqual([]);
    // What would only have waited is held as ever: no count tells of it.
    places.said("dev", "102", "message 102", true);
    expect(places.of("dev")).toBe("message 102");
  });

  it("owes nothing to what would only have waited and stands before what the agent has there, whichever order they are told in", () => {
    const has = (one: string): boolean => one.startsWith("had");
    const any = (): boolean => true;
    const places = saidLatest<string>(before, has);
    places.said("ops", "10", "to others", true);
    expect(places.of("ops", any)).toBe("to others");
    places.said("ops", "20", "had, the later", false);
    places.said("ops", "15", "had, the earlier", false);
    expect(places.of("ops")).toBeUndefined();
    expect(places.of("ops", any)).toBeUndefined();
    places.said("ops", "17", "to others too", true);
    expect(places.of("ops", any)).toBeUndefined();
    // What was said to the agent there and it has not is owed its wake as ever, however early.
    places.said("ops", "5", "a mention");
    expect(places.of("ops", any)).toBe("a mention");
    // And what waits after it is the one wake of its place.
    places.said("dev", "20", "had", false);
    places.said("dev", "30", "to others since", true);
    expect(places.of("dev", any)).toBe("to others since");
  });

  it("says nothing of a read that read nothing said to the agent", () => {
    const places = saidLatest<string>(before);
    places.own("ops", "20");
    expect(places.places()).toEqual([]);
    expect(places.of("ops")).toBeUndefined();
  });

  it("holds the moments of all that was said so as to wake in a place, each once, after the account's own last word there, the latest so many", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "a mention");
    places.said("ops", "30", "another");
    places.said("ops", "30", "another, read again");
    places.said("ops", "20", "a reply to others", true);
    places.said("ops", "40", "the latest");
    expect(places.woke("ops")).toEqual(["10", "30", "40"]);
    places.own("ops", "15");
    expect(places.woke("ops")).toEqual(["30", "40"]);
    expect(places.woke("elsewhere")).toEqual([]);
    for (let moment = 100; moment < 100 + GAP_SAID + 5; moment += 1) {
      places.said("dev", String(moment), "one of many");
    }
    expect(places.woke("dev")).toHaveLength(GAP_SAID);
    expect(places.woke("dev")[0]).toBe("105");
  });

  it("counts a moment nobody holds the message of any more, and wakes by none such", () => {
    const places = saidLatest<string>(before);
    places.counts("ops", "10");
    expect(places.places()).toEqual([]);
    expect(places.of("ops", () => true)).toBeUndefined();
    places.said("ops", "20", "a mention");
    places.counts("ops", "30");
    expect(places.of("ops", () => true)).toBe("a mention");
    expect(places.woke("ops")).toEqual(["10", "20", "30"]);
    places.own("ops", "15");
    expect(places.woke("ops")).toEqual(["20", "30"]);
  });
});

describe("the turn of a late wake among the wakes", () => {
  const quiet = { log: (): void => undefined };

  it("raises it behind what was heard before it, and answers once it was raised that it was", async () => {
    const order: string[] = [];
    const queue = wakeQueue({});
    let first = (): void => undefined;
    queue.hear(async () => {
      await new Promise<void>((resolve) => {
        first = resolve;
      });
      order.push("heard before");
    }, false);
    let over: boolean | undefined;
    const raised = raisedInTurn(
      quiet,
      queue,
      new AbortController().signal,
      async (reading) => {
        order.push(reading.aborted ? "of the read, nothing read" : "of the read");
        return true;
      },
      () => false,
    ).then((taken) => {
      over = taken;
    });
    await settled();
    expect(over).toBeUndefined();
    first();
    await raised;
    expect(over).toBe(true);
    expect(order).toEqual(["heard before", "of the read"]);
    await queue.end();
  });

  it("answers that it was not raised where whoever raises says so", async () => {
    const queue = wakeQueue({});
    expect(
      await raisedInTurn(
        quiet,
        queue,
        new AbortController().signal,
        async () => false,
        () => false,
      ),
    ).toBe(false);
    await queue.end();
  });

  it("counts for nothing among what waits: no event behind it goes with nothing read, nor does it behind them", async () => {
    const read: string[] = [];
    const how = (reading: AbortSignal): string => (reading.aborted ? "nothing read" : "read");
    const queue = wakeQueue({});
    let begin = (): void => undefined;
    queue.hear(async (reading) => {
      read.push(`first ${how(reading)}`);
      await new Promise<void>((resolve) => {
        begin = resolve;
      });
    }, false);
    const raised = raisedInTurn(
      quiet,
      queue,
      new AbortController().signal,
      async (reading) => {
        read.push(`late ${how(reading)}`);
        return true;
      },
      () => false,
    );
    // As many events behind the first as may wait behind one whose conversation is read: one
    // more that counted, and the first would go with nothing read.
    for (let at = 0; at < MAX_WAITING; at += 1) {
      queue.hear(async (reading) => {
        read.push(`event ${how(reading)}`);
      }, false);
    }
    await settled();
    begin();
    await raised;
    await settled();
    await queue.end();
    expect(read).toEqual([
      "first read",
      "late read",
      ...Array.from({ length: MAX_WAITING }, () => "event read"),
    ]);
  });

  it("shows whoever wrote that the agent has the message for as long as it is raised, where it is shown", async () => {
    const shown: string[] = [];
    const host = {
      ...quiet,
      heard: () => {
        shown.push("shown");
        return () => {
          shown.push("over");
        };
      },
    };
    const queue = wakeQueue(host);
    const control = new AbortController();
    await raisedInTurn(
      host,
      queue,
      control.signal,
      async () => {
        shown.push("raised");
        return true;
      },
      () => true,
    );
    await raisedInTurn(
      host,
      queue,
      control.signal,
      async () => {
        shown.push("raised, not shown");
        return true;
      },
      () => false,
    );
    expect(shown).toEqual(["shown", "raised", "over", "raised, not shown"]);
    await queue.end();
  });

  it("raises nothing where the pass ended, or the source did, before its turn, and answers that", async () => {
    const raised: string[] = [];
    const shown: string[] = [];
    const host = {
      ...quiet,
      heard: () => {
        shown.push("shown");
        return () => undefined;
      },
    };
    const queue = wakeQueue(host);
    let first = (): void => undefined;
    queue.hear(
      () =>
        new Promise<void>((resolve) => {
          first = resolve;
        }),
      false,
    );
    const control = new AbortController();
    const cut = raisedInTurn(
      host,
      queue,
      control.signal,
      async () => {
        raised.push("after the pass ended");
        return true;
      },
      () => true,
    );
    control.abort("stopped");
    // Answered at once: a pass that ended waits for no turn.
    expect(await cut).toBe(false);
    const ended = raisedInTurn(
      host,
      queue,
      new AbortController().signal,
      async () => {
        raised.push("after the source ended");
        return true;
      },
      () => true,
    );
    const ending = queue.end();
    first();
    await ending;
    expect(await ended).toBe(false);
    expect(raised).toEqual([]);
    expect(shown).toEqual([]);
  });

  it("says in a line that a wake failed, answers that it was not raised, and the wakes behind it are raised still", async () => {
    const log: string[] = [];
    const raised: string[] = [];
    const queue = wakeQueue({});
    const control = new AbortController();
    expect(
      await raisedInTurn(
        { log: (line) => log.push(line) },
        queue,
        control.signal,
        async () => {
          throw new RangeError("xoxp-hunter2");
        },
        () => false,
      ),
    ).toBe(false);
    queue.hear(async () => {
      raised.push("behind it");
    }, false);
    await queue.end();
    expect(log).toEqual([
      "a wake of what was written while nothing listened was not raised (RangeError)",
    ]);
    expect(raised).toEqual(["behind it"]);
  });
});

describe("the line a late wake carries", () => {
  it("says how long ago the message was written, and that it comes late", () => {
    expect(lateLine(3 * 3600, "Slack")).toBe(
      "Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you",
    );
    expect(lateLine(90, "Discord")).toBe(
      "Written 1 minute ago: it reaches you late, after a while in which nothing listened at Discord for you",
    );
    // Where nothing says why, it says that the message comes late and no more.
    expect(lateLine(3 * 3600)).toBe("Written 3 hours ago: it reaches you late");
    // A clock behind the messenger's says no time still to come.
    expect(lateLine(-40, "Slack")).toBe(
      "Written 1 second ago: it reaches you late, after a while in which nothing listened at Slack for you",
    );
  });
});

describe("the reads of one pass, kept apart and to a messenger's limit on requests", () => {
  type Unread = { readonly ok: false; readonly why: string; readonly after?: number };
  type Read = { readonly ok: true; readonly n: number };
  /** A pass whose waits are over at once, each written down but the one a read is waited for. */
  function pass(until: AbortSignal = new AbortController().signal) {
    const waits: number[] = [];
    const named: number[] = [];
    const paced = gapPaced<Unread>(
      {
        wait: async (ms) => {
          if (ms !== READ_WAIT_MS) {
            waits.push(ms);
          }
        },
      },
      until,
      {
        apart: 500,
        holds: 2,
        held: 100,
        unanswered: 3,
        silent: (why) => why === "failed",
        unasked: (why) => ({ ok: false, why }),
        limited: (seconds) => {
          named.push(seconds);
        },
      },
    );
    let asked = 0;
    /** Asks once more, answered by the next of the answers, the last of them from then on. */
    const answers = (...all: (Read | Unread)[]): (() => Promise<Read | Unread>) => {
      let nth = 0;
      return () =>
        paced<Read>(async () => {
          asked += 1;
          const answer = all[Math.min(nth, all.length - 1)] ?? { ok: false, why: "failed" };
          nth += 1;
          return answer;
        });
    };
    return { waits, named, answers, asked: () => asked };
  }
  const read: Read = { ok: true, n: 1 };
  const limited = (after?: number): Unread => ({
    ok: false,
    why: "ratelimited",
    ...(after === undefined ? {} : { after }),
  });

  it("asks the first at once and each after it so long after the one before", async () => {
    const one = pass();
    const ask = one.answers(read);
    expect([await ask(), await ask(), await ask()]).toEqual([read, read, read]);
    expect(one.waits).toEqual([500, 500]);
  });

  it("holds for as long as the messenger says and asks again, and for half a minute where it names no time", async () => {
    const one = pass();
    expect(await one.answers(limited(20), read)()).toEqual(read);
    expect(one.waits).toEqual([20_000, 500]);
    expect(await one.answers(limited(), read)()).toEqual(read);
    expect(one.waits).toEqual([20_000, 500, 500, 30_000, 500]);
    expect(one.asked()).toBe(4);
  });

  it("is not held for longer than a minute at a time: the pass asks no more, and every read after it is answered as limited at no request", async () => {
    const one = pass();
    expect(await one.answers(limited(86_400), read)()).toEqual(limited(86_400));
    expect(one.waits).toEqual([]);
    expect(await one.answers(read)()).toEqual({ ok: false, why: "ratelimited" });
    expect(one.asked()).toBe(1);
    // Whoever paces the passes is told the wait named, once: the next pass is put off by it.
    expect(one.named).toEqual([86_400]);
  });

  it("holds one read so many times and a pass for so long in all, and asks no more past either", async () => {
    const often = pass();
    expect(await often.answers(limited(7))()).toEqual(limited(7));
    // Asked, held and asked again twice, and no more.
    expect(often.asked()).toBe(3);
    expect(often.waits).toEqual([7000, 500, 7000, 500]);
    expect(await often.answers(read)()).toEqual({ ok: false, why: "ratelimited" });
    const long = pass();
    expect(await long.answers(limited(60), read)()).toEqual(read);
    // A hundred seconds a pass: sixty were held, and fifty more are past that.
    expect(await long.answers(limited(50), read)()).toEqual(limited(50));
    expect(await long.answers(read)()).toEqual({ ok: false, why: "ratelimited" });
    expect(long.asked()).toBe(3);
    // Waits a pass holds for itself are told nobody.
    expect([...often.named, ...long.named]).toEqual([]);
  });

  it("asks no more once so many reads in a row went unanswered, and counts anew after one that was answered", async () => {
    const one = pass();
    const failed: Unread = { ok: false, why: "failed" };
    const refused: Unread = { ok: false, why: "not_in_channel" };
    const fails = one.answers(failed);
    expect([await fails(), await fails()]).toEqual([failed, failed]);
    // A refusal is an answer.
    expect(await one.answers(refused)()).toEqual(refused);
    expect([await fails(), await fails(), await fails()]).toEqual([failed, failed, failed]);
    expect(one.asked()).toBe(6);
    expect(await one.answers(read)()).toEqual({ ok: false, why: "no_answer" });
    expect(one.asked()).toBe(6);
  });

  it("asks nothing once the pass ended", async () => {
    const ending = new AbortController();
    const one = pass(ending.signal);
    const ask = one.answers(read);
    expect(await ask()).toEqual(read);
    ending.abort("stopped");
    expect(await ask()).toEqual({ ok: false, why: "stopped" });
    expect(one.asked()).toBe(1);
  });
});

describe("so many of several kinds together", () => {
  it("gives each kind its share at the most, and what the shares leave to the first kinds first", () => {
    expect(
      sharedOut(
        [
          [1, 2, 3, 4],
          [5, 6, 7],
        ],
        [2, 1],
        5,
      ),
    ).toEqual([[1, 2, 3, 4], [5]]);
    expect(sharedOut([[1], [5, 6, 7]], [2, 1], 3)).toEqual([[1], [5, 6]]);
    expect(
      sharedOut(
        [
          [1, 2, 3],
          [5, 6, 7],
        ],
        [2, 1],
        3,
      ),
    ).toEqual([[1, 2], [5]]);
    expect(sharedOut([[1, 2, 3]], [-1], 2)).toEqual([[1, 2]]);
    expect(sharedOut([[1, 2, 3], [4]], [0, 0], 0)).toEqual([[], []]);
    expect(sharedOut<number>([], [], 5)).toEqual([]);
  });

  it("gives no more than so many in all, whatever the shares sum to", () => {
    expect(
      sharedOut(
        [
          [1, 2, 3],
          [4, 5, 6],
        ],
        [3, 3],
        4,
      ),
    ).toEqual([[1, 2, 3], [4]]);
    expect(sharedOut([[1, 2, 3], [4, 5, 6], [7]], [5, 5, 5], 2)).toEqual([[1, 2], [], []]);
  });
});

describe("what the heading of what was said before a message says while a gap is read", () => {
  const TOO =
    ', unless its line says "said to you too": such a message was said to you as the one that woke you was, and no wake of its own brings it';

  it("says once what the words on a line mean, and how many such messages the wake does not carry", () => {
    expect(saidTooOf(0, 0)).toBe("");
    expect(saidTooOf(1, 0)).toBe(TOO);
    expect(saidTooOf(4, 0)).toBe(TOO);
    expect(saidTooOf(2, 1)).toBe(`${TOO}. Of the rest, 1 was said to you too`);
    expect(saidTooOf(2, 3)).toBe(`${TOO}. Of the rest, 3 were said to you too`);
    // Of a message the wake does not carry it claims nothing of a wake to come: one may bring it.
    expect(saidTooOf(0, 1)).toBe(". Of the rest, 1 was said to you as the one that woke you was");
    expect(saidTooOf(0, 3)).toBe(". Of the rest, 3 were said to you as the one that woke you was");
  });

  it("says how many were said to the agent where the wake carries none of them", () => {
    expect(saidTooUnfit(0)).toBe("");
    expect(saidTooUnfit(1)).toBe(
      ", and 1 of those messages was said to you as the one that woke you was",
    );
    expect(saidTooUnfit(4)).toBe(
      ", and 4 of those messages were said to you as the one that woke you was",
    );
  });

  it("says in a line of its own how many were said to the agent where the wake carries nothing of what was said before", () => {
    expect(saidTooAlone(1)).toBe(
      "Of what was said there before it, 1 message was said to you as the one that woke you was",
    );
    expect(saidTooAlone(4)).toBe(
      "Of what was said there before it, 4 messages were said to you as the one that woke you was",
    );
  });
});

describe("how far a messenger's clock is from the machine's, and between which moments a pass reads", () => {
  const dated = (value: string | null) => ({
    get: (name: string) => (name === "date" ? value : null),
  });
  const SAID = "Mon, 10 Nov 2025 18:40:00 GMT";
  const AT = Date.parse(SAID);

  it("reads the moment an answer says it was sent at, to the second, and takes anything else for none", () => {
    expect(clockAheadOf(dated(SAID), AT)).toBe(0);
    // Two minutes behind the messenger, and two ahead of it.
    expect(clockAheadOf(dated(SAID), AT - 120_000)).toBe(120_000);
    expect(clockAheadOf(dated(SAID), AT + 120_000)).toBe(-120_000);
    // An answer names a second that has begun: part of a second is none behind.
    expect(clockAheadOf(dated(SAID), AT + 400)).toBe(0);
    expect(clockAheadOf(dated(SAID), AT - 400)).toBe(1000);
    for (const none of [null, "", "yesterday", "2025-11-10T18:40:00Z", `${SAID} `, "0"]) {
      expect(clockAheadOf(dated(none), AT)).toBeUndefined();
    }
    expect(clockAheadOf(undefined, AT)).toBeUndefined();
    // Further apart than a day is no clock's difference.
    expect(clockAheadOf(dated(SAID), AT - GAP_CLOCKS_MOST_MS)).toBe(GAP_CLOCKS_MOST_MS);
    expect(clockAheadOf(dated(SAID), AT - GAP_CLOCKS_MOST_MS - 1000)).toBeUndefined();
    expect(clockAheadOf(dated(SAID), AT + GAP_CLOCKS_MOST_MS + 1000)).toBeUndefined();
  });

  it("says that the clocks are further apart than a read corrects for exactly where a moment was read and is taken for none", () => {
    expect(clocksApart(dated(SAID), AT)).toBe(false);
    expect(clocksApart(dated(SAID), AT - GAP_CLOCKS_MOST_MS)).toBe(false);
    expect(clocksApart(dated(SAID), AT - GAP_CLOCKS_MOST_MS - 1000)).toBe(true);
    expect(clocksApart(dated(SAID), AT + GAP_CLOCKS_MOST_MS + 1000)).toBe(true);
    // To the second, as the difference is read: part of a second past the bound is within it.
    expect(clocksApart(dated(SAID), AT + GAP_CLOCKS_MOST_MS + 400)).toBe(false);
    expect(clockAheadOf(dated(SAID), AT + GAP_CLOCKS_MOST_MS + 400)).toBe(-GAP_CLOCKS_MOST_MS);
    // An answer that names no moment says nothing of the clocks.
    for (const none of [null, "", "yesterday"]) {
      expect(clocksApart(dated(none), AT)).toBe(false);
    }
    expect(clocksApart(undefined, AT)).toBe(false);
    expect(clocksApart(dated(SAID), Number.NaN)).toBe(false);
  });

  it("widens the read by the difference and never narrows it, and puts no upper moment where none was read", () => {
    const pass = { since: T0 - DAY, stood: T0 };
    expect(gapSpan(pass, 0)).toEqual({ from: T0 - DAY, upTo: T0 + GAP_MARGIN_MS });
    // The messenger's clock two minutes ahead: its messages of the gap's end are later by that.
    expect(gapSpan(pass, 120_000)).toEqual({
      from: T0 - DAY,
      upTo: T0 + 120_000 + GAP_MARGIN_MS,
    });
    // Two minutes behind: its messages of the gap's beginning are earlier by that.
    expect(gapSpan(pass, -120_000)).toEqual({
      from: T0 - DAY - 120_000,
      upTo: T0 + GAP_MARGIN_MS,
    });
    expect(gapSpan(pass, undefined)).toEqual({ from: T0 - DAY, upTo: undefined });
    expect(gapSpan({ since: 5, stood: T0 }, -120_000).from).toBe(0);
  });
});
