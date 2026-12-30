import { describe, expect, it } from "vitest";
import { type MakingLock, type MakingLockTaken, oneAtATime } from "./making.js";

// How the runs of one process come by the making's lock (ADR-0368): one asks the server for all of
// them, over a lock that stands for the server's.

/** A lock whose every asking is answered when the test says so. */
function lockOf() {
  const asked: {
    readonly waitMs: number;
    readonly get: () => void;
    readonly miss: () => void;
    readonly fail: () => void;
  }[] = [];
  let held = 0;
  const take = (waitMs: number) =>
    new Promise<MakingLock | MakingLockTaken>((resolve, reject) => {
      asked.push({
        waitMs,
        get: () => {
          held += 1;
          resolve({
            held: async () => true,
            isAt: async () => {},
            release: async () => {
              held -= 1;
            },
          });
        },
        miss: () => resolve({ holder: "another process" }),
        fail: () => reject(new Error("no server answered")),
      });
    });
  return { asked, take: oneAtATime(take), held: () => held };
}

const turns = async (): Promise<void> => {
  for (let n = 0; n < 20; n += 1) {
    await Promise.resolve();
  }
};

describe("the making's lock in one process", () => {
  it("is asked for by one run at a time, and by the next once that one has given it up", async () => {
    const { asked, take, held } = lockOf();
    const runs = Array.from({ length: 60 }, () => take(5_000));
    await turns();
    expect(asked).toHaveLength(1);
    asked[0]?.get();
    const first = await runs[0];
    await turns();
    expect([asked.length, held()]).toEqual([1, 1]);
    if (first === undefined || !("release" in first)) {
      throw new Error("the first has no lock");
    }
    await first.release();
    await turns();
    expect([asked.length, held()]).toEqual([2, 0]);
    // What it has waited here is taken off what it waits there.
    expect(asked[1]?.waitMs).toBeLessThanOrEqual(5_000);
    for (let n = 1; n < runs.length; n += 1) {
      asked[n]?.miss();
      expect(await runs[n]).toEqual({ holder: "another process" });
      await turns();
    }
    expect(asked).toHaveLength(60);
  });

  it("is waited for no longer than a run said, which then asks the server nothing", async () => {
    const { asked, take } = lockOf();
    const first = take(5_000);
    expect(await take(20)).toEqual({
      holder: "this process, for another that was asked for here",
    });
    expect(asked).toHaveLength(1);
    // The one after it has its turn all the same, once the first is through.
    const third = take(5_000);
    asked[0]?.miss();
    await first;
    await turns();
    expect(asked).toHaveLength(2);
    asked[1]?.get();
    expect(await third).toHaveProperty("release");
  });

  it("goes to the next where whoever asked the server was not answered", async () => {
    const { asked, take } = lockOf();
    const [first, second] = [take(5_000), take(5_000)];
    await turns();
    asked[0]?.fail();
    await expect(first).rejects.toThrow("no server answered");
    await turns();
    asked[1]?.get();
    expect(await second).toHaveProperty("release");
  });
});
