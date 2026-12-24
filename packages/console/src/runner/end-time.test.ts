import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { END_AT_MOST_MS, type EndTime, endTime, LAST_CALLS_MS, UNDER_WAY_MS } from "./end-time.js";
import { EXIT_SECONDS } from "./launchd.js";
import { PUSH_END_MS } from "./runner.js";
import { SOURCES_ANSWER_MS, SOURCES_MARK_MS } from "./sources-end.js";

// The time the runner's end has, by a clock the test moves.

const TIMES = { underWayMs: UNDER_WAY_MS, lastCallsMs: LAST_CALLS_MS, endMs: END_AT_MOST_MS };

/** What a console answers after so long, and how each asking went, with when. */
const asking = (time: EndTime, ms: number) => {
  const from = Date.now();
  const went: [string, number][] = [];
  const client = time.held({
    sendTranscript: vi.fn(async (session: string) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return session;
    }),
    raiseWake: async () => "a wake has its own rule",
    listens: undefined,
  });
  const ask = async (): Promise<void> => {
    const how = await client
      .sendTranscript("s-1")
      .catch((error: { code?: string }) => error.code ?? "?");
    went.push([how, Date.now() - from]);
  };
  return { client, ask, went };
};

describe("the time the runner's end has", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for an answer for as long as it takes while the runner goes on, and leaves nothing of it", async () => {
    const signals: AbortSignal[] = [];
    const listen = vi.spyOn(AbortSignal.prototype, "addEventListener");
    const time = endTime(TIMES);
    const { ask, went } = asking(time, 60_000);
    for (let n = 0; n < 3; n += 1) {
      const asked = ask();
      await vi.advanceTimersByTimeAsync(60_000);
      await asked;
    }
    signals.push(...(listen.mock.contexts as AbortSignal[]));
    listen.mockRestore();
    expect(went.map(([how]) => how)).toEqual(["s-1", "s-1", "s-1"]);
    expect(signals).toHaveLength(3);
    expect(signals.flatMap((signal) => getEventListeners(signal, "abort"))).toEqual([]);
    expect(time.unanswered.size).toBe(0);
  });

  it("lets go of what was under way after three seconds, and of the end's own calls after twelve", async () => {
    const time = endTime(TIMES);
    const { ask, went, client } = asking(time, 60_000);
    const before = ask();
    await vi.advanceTimersByTimeAsync(10);
    time.told();
    // Told a second time, or its end begun: counted from the first.
    await vi.advanceTimersByTimeAsync(1000);
    time.told();
    time.begin();
    await vi.advanceTimersByTimeAsync(2000);
    await before;
    time.ends();
    const own = ask();
    await vi.advanceTimersByTimeAsync(20_000);
    await own;
    expect(went).toEqual([
      ["runner.ends", 10 + UNDER_WAY_MS],
      ["runner.ends", 10 + LAST_CALLS_MS],
    ]);
    // Asked after that it is sent all the same, and not waited for.
    await ask();
    expect(went[2]?.[0]).toBe("runner.ends");
    expect([...time.unanswered]).toEqual(["the transcript"]);
    // What has a rule of its own is asked as ever, and what a client has not it has not.
    expect(await client.raiseWake()).toBe("a wake has its own rule");
    expect(client.listens).toBeUndefined();
  });

  it("is over once the end lasted as long as it may, where the runner was told to stop and not where it ends by itself", async () => {
    const byItself = endTime(TIMES);
    const over = vi.fn();
    void byItself.over.then(over);
    byItself.begin();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(over).not.toHaveBeenCalled();
    byItself.told();
    await vi.advanceTimersByTimeAsync(END_AT_MOST_MS - 1);
    expect(over).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(over).toHaveBeenCalledOnce();
    // Nothing of the clock holds the process once the end is over.
    const quick = endTime(TIMES);
    quick.told();
    quick.clear();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds each wait of the end under the whole, and the whole under what keeps the runner gives it", () => {
    expect(SOURCES_ANSWER_MS + SOURCES_MARK_MS).toBeLessThan(END_AT_MOST_MS);
    expect(LAST_CALLS_MS + PUSH_END_MS).toBeLessThan(END_AT_MOST_MS);
    // The sources have a moment to keep what was not taken, past the end's last moment too.
    expect(END_AT_MOST_MS + SOURCES_MARK_MS).toBeLessThan(EXIT_SECONDS * 1000);
  });
});
