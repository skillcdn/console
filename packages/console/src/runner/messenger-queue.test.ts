import { describe, expect, it } from "vitest";
import { wakeQueue } from "./messenger-queue.js";

// A turn that fails among a source's wakes: what a source raises is its own to get right, and
// one that does not costs nobody else a wake.

class Refused extends Error {
  override readonly name = "Refused";
}

describe("a turn that fails among a messenger's wakes", () => {
  it("costs no wake behind it its turn, and nothing stays shown", async () => {
    let shown = 0;
    const log: string[] = [];
    const queue = wakeQueue({
      heard: () => {
        shown += 1;
        return () => {
          shown -= 1;
        };
      },
      log: (line) => log.push(line),
    });
    const raised: string[] = [];
    queue.hear(async () => {
      raised.push("first");
    }, true);
    queue.hear(async () => {
      throw new Refused("the words of a message, which no line carries");
    }, true);
    queue.hear(async (reading) => {
      raised.push(`third:${reading.aborted}`);
    }, true);
    queue.after(async () => {
      throw new Error("a second failure");
    });
    queue.after(async (reading) => {
      raised.push(`after:${reading.aborted}`);
    });
    // Every turn is taken as it comes, before the queue ends.
    await new Promise<void>((resolve) => {
      queue.after(async () => resolve());
    });
    expect(raised).toEqual(["first", "third:false", "after:false"]);
    expect(shown).toBe(0);
    // The runner's lines name the kind of failure, never what it said.
    expect(log).toEqual([
      "a turn among a wake source's wakes failed (Refused)",
      "a turn among a wake source's wakes failed (Error)",
    ]);
    // What is heard after a failure is raised too, and the queue ends with the first failure.
    queue.hear(async () => {
      raised.push("later");
    }, false);
    await expect(queue.end()).rejects.toThrow("the words of a message");
    expect(raised.at(-1)).toBe("later");
  });

  it("takes a failure that is no error, and a host that has no line for it", async () => {
    const queue = wakeQueue({});
    const raised: string[] = [];
    queue.after(() => Promise.reject("nothing"));
    queue.after(async () => {
      throw undefined;
    });
    queue.hear(async () => {
      raised.push("heard");
    }, false);
    await expect(queue.end()).rejects.toBe("nothing");
    expect(raised).toEqual(["heard"]);
  });

  it("ends as it always did where nothing failed", async () => {
    const queue = wakeQueue({});
    queue.hear(async () => undefined, false);
    await expect(queue.end()).resolves.toBeUndefined();
  });
});
