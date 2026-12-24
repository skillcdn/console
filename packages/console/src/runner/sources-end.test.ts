import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sourcesEnd } from "./sources-end.js";

// How long the runner's end waits for its wake sources, by a clock the test moves.

const TIMES = { quietMs: 3000, answerMs: 15_000, markMs: 500 };
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Sources at their end, each by what it does then, and when the wait for them was over. */
const ends = async (
  sources: Record<string, (end: ReturnType<typeof sourcesEnd>) => Promise<void>>,
  /** How long the rest of the runner's end took before the sources were told to end. */
  beforeMs = 0,
) => {
  const end = sourcesEnd(TIMES);
  end.begin();
  await vi.advanceTimersByTimeAsync(beforeMs);
  const from = Date.now();
  const going = new Map<string, Promise<void>>();
  for (const [name, does] of Object.entries(sources)) {
    going.set(
      name,
      does(end).finally(() => going.delete(name)),
    );
  }
  let took: number | undefined;
  let timers: number | undefined;
  const waited = end.wait(going).then((left) => {
    took = Date.now() - from;
    timers = vi.getTimerCount();
    return left;
  });
  await vi.advanceTimersByTimeAsync(60_000);
  const left = await waited;
  return { end, took, timers, untaken: [...left.untaken], going: left.going };
};

/** A source that has so many messages to raise, one after another, with a console that takes so long for each. */
const raises =
  (count: number, ms: number, took: (boolean | "failed")[] = [], pauseMs = 0) =>
  async (end: ReturnType<typeof sourcesEnd>): Promise<void> => {
    for (let n = 0; n < count; n += 1) {
      if (pauseMs > 0) {
        await sleep(pauseMs);
      }
      const taken = await end.taking("chat", () => sleep(ms).then(() => n)).catch(() => "failed");
      took.push(taken === "failed" ? "failed" : taken !== undefined);
    }
  };
const never = (): Promise<never> => new Promise(() => undefined);

describe("the wait for the wake sources of a runner that ends", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is over as the last source is", async () => {
    expect(await ends({})).toMatchObject({ took: 0, untaken: [], going: [] });
    const both = await ends({ chat: () => sleep(10), mail: () => sleep(2000) });
    // And nothing of the wait is left, which would hold the process.
    expect(both).toMatchObject({ took: 2000, timers: 0, untaken: [], going: [] });
  });

  it("gives a source with nothing on its way three seconds, and a moment more", async () => {
    expect(await ends({ chat: never })).toMatchObject({ took: 3500, untaken: [], going: ["chat"] });
  });

  it("waits for the console's answer, and counts the three seconds anew from each", async () => {
    const taken: (boolean | "failed")[] = [];
    expect(await ends({ chat: raises(1, 8000, taken) })).toMatchObject({ took: 8000, untaken: [] });
    // A source that takes its time between two, and then goes on with nothing on its way.
    const slow = raises(3, 1000, taken, 2000);
    expect(await ends({ chat: (end) => slow(end).then(never) })).toMatchObject({
      took: 9000 + 3000 + 500,
      going: ["chat"],
    });
    expect(taken).toEqual([true, true, true, true]);
  });

  it("waits fifteen seconds in all, tells what is on its way as not taken, and every one behind it at once", async () => {
    const taken: (boolean | "failed")[] = [];
    const at = await ends({ chat: raises(10, 4000, taken) });
    // A turn of the event loop for each that is not taken, a millisecond by this clock.
    expect(at).toMatchObject({ took: 15_007, untaken: [["chat", 7]], going: [] });
    expect(taken).toEqual([...Array(3).fill(true), ...Array(7).fill(false)]);
    // A source that raises without end is let go of all the same, and nothing of it is asked for after.
    const ask = vi.fn(never);
    const late = at.end.taking("chat", ask);
    await vi.advanceTimersByTimeAsync(1);
    expect(await late).toBeUndefined();
    expect(ask).not.toHaveBeenCalled();
  });

  it("counts the fifteen seconds from the beginning of the runner's end, and gives a source three at the least", async () => {
    expect(await ends({ chat: raises(1, 60_000) }, 7000)).toMatchObject({ took: 8001 });
    expect(await ends({ chat: raises(1, 60_000) }, 40_000)).toMatchObject({ took: 3001 });
  });

  it("gives a stuck source up in its own three seconds, whatever another has on its way", async () => {
    let gaveUp: number | undefined;
    const from = Date.now();
    const going = new Map([["mail", never()]]);
    const end = sourcesEnd(TIMES);
    end.begin();
    // A wake of another source's, which ended and is not waited for.
    void end.taking("chat", never);
    const waited = end.wait(going).then(() => {
      gaveUp = Date.now() - from;
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await waited;
    expect(gaveUp).toBe(3500);
  });

  it("is over though a source raises one more after every answer, for ever", async () => {
    vi.useRealTimers();
    const end = sourcesEnd({ quietMs: 30, answerMs: 60, markMs: 20 });
    end.begin();
    let raised = 0;
    let stop = false;
    const chat = async (): Promise<void> => {
      // A bound for the test alone: without a turn of the event loop between, nothing else would run.
      while (!stop && raised < 1_000_000) {
        raised += 1;
        await end.taking("chat", never);
      }
    };
    const going = new Map([["chat", chat()]]);
    const left = await end.wait(going);
    stop = true;
    expect(left.going).toEqual(["chat"]);
    expect(left.untaken.get("chat")).toBeGreaterThan(1);
    expect(raised).toBeLessThan(1_000_000);
  });

  it("gives every source up at once where the end has no time left, with the moment to keep what was not taken", async () => {
    const taken: (boolean | "failed")[] = [];
    const end = sourcesEnd(TIMES);
    const going = new Map<string, Promise<void>>([["mail", never()]]);
    going.set(
      "chat",
      raises(2, 60_000, taken)(end).finally(() => going.delete("chat")),
    );
    const from = Date.now();
    const given = end.giveUp(going).then((left) => ({ ...left, took: Date.now() - from }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await given).toMatchObject({ took: 500, going: ["mail"] });
    expect(taken).toEqual([false, false]);
  });

  it("waits for one source as long as it has to though another goes on, and names each apart", async () => {
    const taken: (boolean | "failed")[] = [];
    const at = await ends({ chat: raises(2, 5000, taken), mail: never });
    expect(at).toMatchObject({ took: 10_500, untaken: [], going: ["mail"] });
    expect(taken).toEqual([true, true]);
  });

  it("hands a source the console's refusal, and lets one that comes too late be nobody's error", async () => {
    const heard: unknown[] = [];
    const refused = (ms: number) => async (end: ReturnType<typeof sourcesEnd>) => {
      const ask = async (): Promise<never> => {
        await sleep(ms);
        throw new Error("the console is away");
      };
      heard.push(await end.taking("chat", ask).catch((error: Error) => error.message));
    };
    expect(await ends({ chat: refused(100) })).toMatchObject({ took: 100, untaken: [] });
    expect(await ends({ chat: refused(20_000) })).toMatchObject({ untaken: [["chat", 1]] });
    expect(heard).toEqual(["the console is away", undefined]);
  });
});
