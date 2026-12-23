import { describe, expect, it } from "vitest";
import {
  GAP_LEAST_MS,
  GAP_MARGIN_MS,
  GAP_MOST_MS,
  gapKept,
  gapKeptFits,
  gapWatch,
  KEPT_BEHIND,
  KEPT_LISTENED,
  LISTENED_EVERY_MS,
  lateLine,
  raisedInTurn,
  saidLatest,
} from "./messenger-gap.js";
import { MAX_WAITING, wakeQueue } from "./messenger-queue.js";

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
const DAY = 24 * 60 * 60_000;

/** A source's listening as the test watches it: a clock it moves, what is kept, and each sweep, ended by the test. */
function watched(over: { readonly kept?: Map<string, string>; readonly at?: number } = {}) {
  let now = over.at ?? T0;
  const kept = over.kept ?? new Map<string, string>();
  const log: string[] = [];
  /** The waits of a minute, each over when the test says a minute passed, or when it is given up. */
  const minutes: (() => void)[] = [];
  const sweeps: {
    readonly since: number;
    readonly until: AbortSignal;
    readonly through: () => void;
    readonly fails: (error: Error) => void;
  }[] = [];
  const watch = gapWatch(
    {
      now: () => now,
      kept,
      log: (line) => log.push(line),
      wait: (ms, signal) =>
        new Promise<void>((resolve) => {
          expect(ms).toBe(LISTENED_EVERY_MS);
          minutes.push(resolve);
          signal.addEventListener("abort", () => resolve(), { once: true });
        }),
    },
    {
      name: "slack",
      keep: (name, value) => {
        kept.set(name, value);
      },
      sweep: (since, until) =>
        new Promise<void>((resolve, reject) => {
          sweeps.push({ since, until, through: resolve, fails: reject });
        }),
    },
  );
  return {
    watch,
    kept,
    log,
    sweeps,
    /** Time passes, and with it every wait of a minute that is over by then. */
    pass: async (ms: number): Promise<void> => {
      now += ms;
      if (ms >= LISTENED_EVERY_MS) {
        for (const over of minutes.splice(0)) {
          over();
        }
      }
      await settled();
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
        },
      },
    );
    watch.stands();
    watch.ended(true);
    await watch.end();
    expect(Object.fromEntries(kept)).toEqual({ [KEPT_LISTENED]: String(T0 - DAY) });
    expect(swept).toBe(0);
  });

  it("says which names are its own, and holds what stands under one to a moment in digits", () => {
    expect([KEPT_LISTENED, KEPT_BEHIND, "gathered", "listened:C0OPS"].map(gapKept)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(gapKeptFits(KEPT_LISTENED, String(T0))).toBe(true);
    expect(gapKeptFits(KEPT_BEHIND, "0")).toBe(true);
    for (const hostile of ["", "soon", "1e99", "-1", "1762800000.000100", "9".repeat(16), " 1"]) {
      expect(gapKeptFits(KEPT_LISTENED, hostile)).toBe(false);
      expect(gapKeptFits(KEPT_BEHIND, hostile)).toBe(false);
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
    // Read from a minute before its beginning: the machine's clock is not the messenger's.
    expect(gap.sweeps.map((one) => one.since)).toEqual([T0 - GAP_LEAST_MS - GAP_MARGIN_MS]);
    expect(gap.kept.get(KEPT_BEHIND)).toBe(String(T0 - GAP_LEAST_MS));
    expect(gap.kept.get(KEPT_LISTENED)).toBe(String(T0));
  });

  it("is never read further back than seven days", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - 30 * DAY) });
    at.watch.stands();
    await settled();
    expect(at.sweeps.map((one) => one.since)).toEqual([T0 - GAP_MOST_MS]);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - 30 * DAY));
  });

  it("keeps its beginning until the sweep is through, and lets it go then", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.sweeps[0]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    // Through, and nothing is swept again where the next connection stands at once.
    at.watch.ended(true);
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(1);
  });

  it("leaves the beginning kept where the source's end cut the sweep short, and the next goes on from it", async () => {
    const cut = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    cut.watch.stands();
    await settled();
    const ending = cut.watch.end();
    expect(cut.sweeps[0]?.until.aborted).toBe(true);
    cut.sweeps[0]?.through();
    await ending;
    expect(cut.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));

    // The runner started again a moment on: no gap by itself, and swept from the same moment.
    const again = watched({ kept: cut.kept, at: T0 + 2000 });
    again.watch.stands();
    await settled();
    expect(again.sweeps.map((one) => one.since)).toEqual([T0 - DAY - GAP_MARGIN_MS]);
    again.sweeps[0]?.through();
    await settled();
    expect(again.kept.has(KEPT_BEHIND)).toBe(false);
  });

  it("keeps the earlier beginning at a second gap while a sweep runs, and sweeps again from it, one sweep at a time", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.watch.ended(false);
    await at.pass(20_000);
    at.watch.stands();
    await settled();
    expect(at.sweeps).toHaveLength(1);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.sweeps[0]?.through();
    await settled();
    // What was written in the second gap, where the first sweep had read already, is read again.
    expect(at.sweeps.map((one) => one.since)).toEqual([
      T0 - DAY - GAP_MARGIN_MS,
      T0 - DAY - GAP_MARGIN_MS,
    ]);
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0 - DAY));
    at.sweeps[1]?.through();
    await settled();
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
    await at.watch.end();
  });

  it("sweeps once where a connection is opened anew at once while a sweep runs", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.watch.ended(true);
    await at.pass(1000);
    at.watch.stands();
    await settled();
    at.sweeps[0]?.through();
    await settled();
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
    expect(hostile.kept.get(KEPT_LISTENED)).toBe(String(T0));
  });

  it("is none where the messenger itself sends again what was written since the connection before, and a sweep that was not through is still taken up", async () => {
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
    expect(behind.sweeps.map((one) => one.since)).toEqual([T0 - 2 * DAY - GAP_MARGIN_MS]);
    expect(behind.kept.get(KEPT_BEHIND)).toBe(String(T0 - 2 * DAY));
  });

  it("says in a line that a sweep failed, and does not take it up again", async () => {
    const at = since({ [KEPT_LISTENED]: String(T0 - DAY) });
    at.watch.stands();
    await settled();
    at.sweeps[0]?.fails(new TypeError("xoxp-not-a-real-token refused"));
    await settled();
    expect(at.log).toEqual([
      "what was written at slack while nothing listened was not read through (TypeError)",
    ]);
    expect(at.kept.has(KEPT_BEHIND)).toBe(false);
  });
});

describe("a minute that comes late, of a machine that slept", () => {
  const HOUR = 60 * 60_000;

  it("keeps the moment no more on that connection, however it ends, and the next that stands finds the gap from before the sleep", async () => {
    const at = watched();
    at.watch.stands();
    await at.pass(LISTENED_EVERY_MS);
    // Three hours pass at once: the wait of a minute is over only as the machine wakes.
    await at.pass(3 * HOUR);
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
    expect(at.sweeps.map((one) => one.since)).toEqual([T0 + LISTENED_EVERY_MS - GAP_MARGIN_MS]);
  });

  it("finds the gap on the same connection where the messenger says a word on it after all, and keeps the moment again", async () => {
    const at = watched();
    at.watch.stands();
    // A word on a connection that stands and is not doubted says nothing new.
    await at.pass(30_000);
    at.watch.stands();
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0));
    await at.pass(3 * HOUR);
    at.watch.stands();
    await settled();
    expect(at.kept.get(KEPT_BEHIND)).toBe(String(T0));
    expect(at.sweeps.map((one) => one.since)).toEqual([T0 - GAP_MARGIN_MS]);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000 + 3 * HOUR));
    await at.pass(LISTENED_EVERY_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + 30_000 + 3 * HOUR + LISTENED_EVERY_MS));
  });

  it("takes a minute that comes less than ten seconds late for none", async () => {
    const at = watched();
    at.watch.stands();
    await at.pass(LISTENED_EVERY_MS + GAP_LEAST_MS - 1);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS + GAP_LEAST_MS - 1));
    await at.pass(LISTENED_EVERY_MS + GAP_LEAST_MS);
    expect(at.kept.get(KEPT_LISTENED)).toBe(String(T0 + LISTENED_EVERY_MS + GAP_LEAST_MS - 1));
  });
});

describe("the one wake a place of what a sweep read", () => {
  const before = (one: string, other: string): boolean => Number(one) < Number(other);

  it("is the latest said to the agent in each place, the places in the order they were first said in", () => {
    const places = saidLatest<string>(before);
    places.said("ops", "10", "first in ops");
    places.said("dev", "11", "only in dev");
    places.said("ops", "30", "latest in ops");
    places.said("ops", "20", "between in ops");
    expect(places.latest()).toEqual(["latest in ops", "only in dev"]);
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
    expect(places.latest()).toEqual(["asked in dev"]);
  });

  it("says nothing of a sweep that read nothing said to the agent", () => {
    const places = saidLatest<string>(before);
    places.own("ops", "20");
    expect(places.latest()).toEqual([]);
  });
});

describe("the turn of a sweep's wake among the wakes", () => {
  const quiet = { log: (): void => undefined };

  it("raises it behind what was heard before it, and answers once it was raised", async () => {
    const order: string[] = [];
    const queue = wakeQueue({});
    let first = (): void => undefined;
    queue.hear(async () => {
      await new Promise<void>((resolve) => {
        first = resolve;
      });
      order.push("heard before");
    }, false);
    let over = false;
    const raised = raisedInTurn(
      quiet,
      queue,
      new AbortController().signal,
      async (reading) => {
        order.push(reading.aborted ? "of the sweep, nothing read" : "of the sweep");
      },
      () => false,
    ).then(() => {
      over = true;
    });
    await settled();
    expect(over).toBe(false);
    first();
    await raised;
    expect(order).toEqual(["heard before", "of the sweep"]);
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
        read.push(`sweep ${how(reading)}`);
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
      "sweep read",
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
      },
      () => true,
    );
    await raisedInTurn(
      host,
      queue,
      control.signal,
      async () => {
        shown.push("raised, not shown");
      },
      () => false,
    );
    expect(shown).toEqual(["shown", "raised", "over", "raised, not shown"]);
    await queue.end();
  });

  it("raises nothing where the sweep ended, or the source did, before its turn", async () => {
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
        raised.push("after the sweep ended");
      },
      () => true,
    );
    control.abort("stopped");
    // Answered at once: a sweep that ended waits for no turn.
    await cut;
    const ended = raisedInTurn(
      host,
      queue,
      new AbortController().signal,
      async () => {
        raised.push("after the source ended");
      },
      () => true,
    );
    const ending = queue.end();
    first();
    await ending;
    await ended;
    expect(raised).toEqual([]);
    expect(shown).toEqual([]);
  });

  it("says in a line that a wake failed, and the wakes behind it are raised still", async () => {
    const log: string[] = [];
    const raised: string[] = [];
    const queue = wakeQueue({});
    const control = new AbortController();
    await raisedInTurn(
      { log: (line) => log.push(line) },
      queue,
      control.signal,
      async () => {
        throw new RangeError("xoxp-hunter2");
      },
      () => false,
    );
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

describe("the line a wake of a sweep carries", () => {
  it("says how long ago the message was written, and that it comes late", () => {
    expect(lateLine(3 * 3600, "Slack")).toBe(
      "Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you",
    );
    expect(lateLine(90, "Discord")).toBe(
      "Written 1 minute ago: it reaches you late, after a while in which nothing listened at Discord for you",
    );
    // A clock behind the messenger's says no time still to come.
    expect(lateLine(-40, "Slack")).toBe(
      "Written 1 second ago: it reaches you late, after a while in which nothing listened at Slack for you",
    );
  });
});
