import { EventEmitter } from "node:events";
import process from "node:process";
import { describe, expect, it, vi } from "vitest";
import { endSoon, type Stop, shutdownSignal, untilStopped, withinGrace } from "./stop.js";

/** How many timers hold the process just now: one that was let go of holds nothing. */
const holding = (): number =>
  process.getActiveResourcesInfo().filter((one) => one === "Timeout").length;

describe("the signal a role is stopped with", () => {
  it("is the first of the two a platform stops a container with", async () => {
    const one = new EventEmitter();
    const first = shutdownSignal(one);
    one.emit("SIGTERM");
    one.emit("SIGINT");
    expect(await first).toMatchObject({ signal: "SIGTERM" });
    const other = new EventEmitter();
    const second = shutdownSignal(other);
    other.emit("SIGINT");
    expect(await second).toMatchObject({ signal: "SIGINT" });
  });

  it("holds the process while a role waits for it, and lets go when it came", async () => {
    // A worker's jobs run by timers that hold nothing, and a database that is away has no
    // connection open: a worker started before its database ended by itself, with nothing said.
    const source = new EventEmitter();
    const before = holding();
    const waited = untilStopped(shutdownSignal(source).then(({ signal }) => signal));
    expect(holding()).toBe(before + 1);
    source.emit("SIGTERM");
    expect(await waited).toBe("SIGTERM");
    expect(holding()).toBe(before);
  });

  it("holds nothing by being listened for, so that a role that could not start ends", () => {
    const before = holding();
    void shutdownSignal(new EventEmitter());
    expect(holding()).toBe(before);
  });
});

describe("the grace a role ends within", () => {
  const GRACE_MS = 20_000;

  /** Runs `role` under a clock of the test's, and says what it was told and what it said. */
  const under = async (
    role: (stop: Stop) => Promise<void>,
    check: (run: {
      readonly stop: Stop;
      readonly end: () => void;
      readonly warned: string[];
      readonly over: () => boolean;
      readonly ran: Promise<void>;
    }) => Promise<void>,
  ): Promise<void> => {
    vi.useFakeTimers();
    try {
      const warned: string[] = [];
      const source = new EventEmitter();
      const stopped = shutdownSignal(source);
      const end = (): void => void source.emit("SIGTERM");
      let stop: Stop | undefined;
      let over = false;
      const ran = withinGrace(
        {
          stopped,
          graceMs: GRACE_MS,
          logger: { warn: (_said: unknown, words: string) => void warned.push(words) } as never,
        },
        (told) => {
          stop = told;
          return role(told);
        },
      ).finally(() => {
        over = true;
      });
      ran.catch(() => undefined);
      await check({ stop: stop as Stop, end, warned, over: () => over, ran });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  };

  it("begins with the signal, and is over for a role that waits for whatever it waits for", () =>
    under(
      () => new Promise<void>(() => {}),
      async ({ stop, end, warned, over }) => {
        // However long it runs before, nothing is said to it.
        await vi.advanceTimersByTimeAsync(10 * GRACE_MS);
        expect([stop.asked.aborted, stop.over.aborted]).toEqual([false, false]);
        end();
        await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
        expect([stop.asked.aborted, stop.over.aborted]).toEqual([true, false]);
        expect(warned).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(stop.over.aborted).toBe(true);
        expect(warned).toEqual(["grace period over: what is still under way is cut off"]);
        // What was cut off has a moment to end in, so that a role that can ends as it always does.
        expect(over()).toBe(false);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(over()).toBe(true);
      },
    ));

  it("counts from the signal, which came while the console still loaded", async () => {
    // Loading takes seconds of a busy machine: the platform's own bound counts from its signal,
    // and what the loading took was given to the role once more.
    vi.useFakeTimers();
    try {
      const source = new EventEmitter();
      const stopped = shutdownSignal(source);
      source.emit("SIGTERM");
      await vi.advanceTimersByTimeAsync(GRACE_MS - 5_000);
      let stop: Stop | undefined;
      const ran = withinGrace(
        { stopped, graceMs: GRACE_MS, logger: { warn: () => undefined } as never },
        (told) => {
          stop = told;
          return new Promise<void>(() => {});
        },
      );
      await vi.advanceTimersByTimeAsync(4_999);
      expect([stop?.asked.aborted, stop?.over.aborted]).toEqual([true, false]);
      await vi.advanceTimersByTimeAsync(1);
      expect(stop?.over.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(1_000);
      await ran;
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds nothing back of a role that ended before, and says nothing", () =>
    under(
      async (stop) => {
        await stop.told;
      },
      async ({ stop, end, warned, over, ran }) => {
        end();
        await ran;
        expect(over()).toBe(true);
        expect(stop.over.aborted).toBe(false);
        expect(warned).toEqual([]);
      },
    ));

  it("tells a failure of the role's from what cutting it off did", async () => {
    await under(
      () => Promise.reject(new Error("the port is taken")),
      async ({ ran }) => {
        await expect(ran).rejects.toThrow("the port is taken");
      },
    );
    await under(
      (stop) =>
        new Promise<void>((_resolve, reject) => {
          stop.over.addEventListener("abort", () => reject(new Error("the connection ended")));
        }),
      async ({ end, warned, ran }) => {
        end();
        await vi.advanceTimersByTimeAsync(GRACE_MS);
        await expect(ran).resolves.toBeUndefined();
        expect(warned).toHaveLength(2);
      },
    );
  });

  it("is what a role that could not start has to close in, and it fails with why it could not", () =>
    under(
      async (stop) => {
        stop.failed(new Error("the port is taken"));
        await new Promise<void>(() => {});
      },
      async ({ stop, warned, over, ran }) => {
        expect(stop.asked.aborted).toBe(true);
        await vi.advanceTimersByTimeAsync(GRACE_MS);
        expect([stop.over.aborted, over()]).toEqual([true, false]);
        expect(warned).toEqual(["grace period over: what is still under way is cut off"]);
        await vi.advanceTimersByTimeAsync(1_000);
        await expect(ran).rejects.toThrow("the port is taken");
      },
    ));

  it("is the process's too, which nothing a role left open holds", () => {
    const before = holding();
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      endSoon(exit);
      vi.advanceTimersByTime(250);
      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
    // One that has nothing left open ends by itself, and is not held until then.
    endSoon(() => undefined);
    expect(holding()).toBe(before);
  });
});
