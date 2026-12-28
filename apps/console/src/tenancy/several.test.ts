import { describe, expect, it } from "vitest";
import { atMost, severalAtATime } from "./several.js";

// The two bounds the roles over many workspaces rest on (ADR-0369): a rollout and a quiet pass
// work on a few at a time, and a worker starts a few sets of jobs at a time. Each is held here
// with work that ends when the test says so, and never by a time.

/** Work that says how much of it runs at once, and ends one piece when told. */
function gated() {
  const begun: number[] = [];
  const ends = new Map<number, () => void>();
  let running = 0;
  let most = 0;
  return {
    begun,
    most: () => most,
    running: () => running,
    run: async (item: number): Promise<void> => {
      begun.push(item);
      running += 1;
      most = Math.max(most, running);
      await new Promise<void>((resolve) => ends.set(item, resolve));
      running -= 1;
    },
    end: (item: number): void => {
      const end = ends.get(item);
      if (end === undefined) {
        throw new Error(`${item} is not running`);
      }
      ends.delete(item);
      end();
    },
  };
}

/** Lets everything that can go on without the test go on. */
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) {
    await Promise.resolve();
  }
};

describe("severalAtATime", () => {
  it("runs every item, the number asked for at once and never more, in the order given", async () => {
    const work = gated();
    let done = false;
    const all = severalAtATime([1, 2, 3, 4, 5, 6, 7], 3, work.run).then(() => {
      done = true;
    });
    await settled();
    expect(work.begun).toEqual([1, 2, 3]);
    // A place given up is taken by the next item, and by one only.
    work.end(2);
    await settled();
    expect(work.begun).toEqual([1, 2, 3, 4]);
    expect(work.running()).toBe(3);
    for (const item of [1, 3, 4]) {
      work.end(item);
    }
    await settled();
    expect(work.begun).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(done).toBe(false);
    for (const item of [5, 6, 7]) {
      work.end(item);
    }
    await all;
    expect(work.most()).toBe(3);
  });

  it("runs fewer items than the bound all at once, and none where there is none", async () => {
    const work = gated();
    const all = severalAtATime([1, 2], 4, work.run);
    await settled();
    expect(work.begun).toEqual([1, 2]);
    work.end(1);
    work.end(2);
    await all;
    await severalAtATime([], 4, work.run);
    expect(work.begun).toEqual([1, 2]);
  });

  it("rejects with what an item threw", async () => {
    await expect(
      severalAtATime([1, 2, 3], 2, async (item) => {
        if (item === 2) {
          throw new Error("fixture: the second failed");
        }
      }),
    ).rejects.toThrow("fixture: the second failed");
  });
});

describe("atMost", () => {
  it("runs what it is given up to the bound, and the others in the order they came as places are given up", async () => {
    const work = gated();
    const bounded = atMost(2);
    const all = Promise.all([1, 2, 3, 4, 5].map((item) => bounded(() => work.run(item))));
    await settled();
    expect(work.begun).toEqual([1, 2]);
    work.end(1);
    await settled();
    // The place is handed to the one that waited longest, and counted once.
    expect(work.begun).toEqual([1, 2, 3]);
    expect(work.running()).toBe(2);
    work.end(3);
    work.end(2);
    await settled();
    expect(work.begun).toEqual([1, 2, 3, 4, 5]);
    work.end(4);
    work.end(5);
    await all;
    expect(work.most()).toBe(2);
    // Every place is free again: as many run at once after as before.
    const again = Promise.all([6, 7, 8].map((item) => bounded(() => work.run(item))));
    await settled();
    expect(work.begun.slice(-2)).toEqual([6, 7]);
    work.end(6);
    work.end(7);
    await settled();
    work.end(8);
    await again;
    expect(work.most()).toBe(2);
  });

  it("answers what the work answered, and gives the place up where it threw", async () => {
    const bounded = atMost(1);
    await expect(
      bounded(async () => {
        throw new Error("fixture: no jobs");
      }),
    ).rejects.toThrow("fixture: no jobs");
    expect(await bounded(async () => "built")).toBe("built");
  });
});
