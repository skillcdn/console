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
  const waited = end.wait(going).then((left) => {
    took = Date.now() - from;
    return left;
  });
  await vi.advanceTimersByTimeAsync(60_000);
  const left = await waited;
  return { end, took, untaken: [...left.untaken], going: left.going };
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
    expect(both).toMatchObject({ took: 2000, untaken: [], going: [] });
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
    expect(at).toMatchObject({ took: 15_000, untaken: [["chat", 7]], going: [] });
    expect(taken).toEqual([...Array(3).fill(true), ...Array(7).fill(false)]);
    // A source that raises without end is let go of all the same, and nothing of it is asked for after.
    const ask = vi.fn(never);
    expect(await at.end.taking("chat", ask)).toBeUndefined();
    expect(ask).not.toHaveBeenCalled();
  });

  it("counts the fifteen seconds from the beginning of the runner's end, and gives a source three at the least", async () => {
    expect(await ends({ chat: raises(1, 60_000) }, 7000)).toMatchObject({ took: 8000 });
    expect(await ends({ chat: raises(1, 60_000) }, 40_000)).toMatchObject({ took: 3000 });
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
