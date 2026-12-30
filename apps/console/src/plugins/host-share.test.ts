import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostShare } from "./host-share.js";

// What a host's output may take of the thread that serves everybody (ADR-0372): the clock is the
// test's, and the work on a piece takes as long as the piece says.

let now = 0;

beforeEach(() => {
  now = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** A host's two pipes under its share, a tenth of the time and a hundred milliseconds at once. */
function hostOf() {
  const share = new HostShare({ share: 0.1, atOnceMs: 100, now: () => now });
  const frames = new PassThrough();
  const output = new PassThrough();
  const taken: string[] = [];
  const take = (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    taken.push(text);
    now += Number(text);
  };
  share.read(frames, take);
  share.read(output, take);
  /** Lets the pipes hand on what they hold: they do so between two turns of the loop. */
  const settle = async () => {
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  const says = async (pipe: PassThrough, ms: number) => {
    pipe.write(String(ms));
    await settle();
  };
  const passes = async (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
    await settle();
  };
  return { share, frames, output, taken, says, passes };
}

describe("a host's share of the thread that serves everybody", () => {
  it("is not felt by a host within it", async () => {
    const host = hostOf();
    for (let turn = 0; turn < 20; turn += 1) {
      await host.says(host.frames, 50);
      await host.passes(500);
    }
    expect(host.taken).toHaveLength(20);
    expect(host.frames.isPaused()).toBe(false);
  });

  it("leaves every pipe of a host unread that took more, until it is made up for, and loses nothing", async () => {
    const host = hostOf();
    await host.says(host.frames, 60);
    await host.says(host.output, 50);
    // A hundred and ten taken: sixty of them are made up for in six hundred.
    await host.says(host.frames, 1);
    await host.says(host.output, 2);
    expect(host.taken).toEqual(["60", "50"]);
    await host.passes(590);
    expect(host.taken).toEqual(["60", "50"]);
    await host.passes(20);
    expect(host.taken.toSorted()).toEqual(["1", "2", "50", "60"]);
  });

  it("stops it again at once where it goes on, by what it still owes", async () => {
    const host = hostOf();
    await host.says(host.frames, 110);
    await host.passes(600);
    await host.says(host.frames, 60);
    await host.says(host.frames, 3);
    expect(host.taken).toEqual(["110", "60"]);
  });

  it("counts what was done for it elsewhere, and says when it is within its share again", async () => {
    const host = hostOf();
    host.share.spend(() => {
      now += 30;
    }, 3);
    expect(host.share.within()).toBeUndefined();
    host.share.spend(() => {
      now += 10;
    }, 3);
    // A hundred and twenty taken, less what the first thirty made up for by themselves.
    let again = false;
    void host.share.within()?.then(() => {
      again = true;
    });
    await host.passes(600);
    expect(again).toBe(false);
    await host.passes(100);
    expect(again).toBe(true);
    expect(host.share.within()).toBeUndefined();
  });

  it("waits for nothing of a host that is gone, and holds nobody up for it", async () => {
    const host = hostOf();
    await host.says(host.frames, 110);
    const within = host.share.within();
    expect(within).toBeDefined();
    host.share.end();
    await within;
    expect(vi.getTimerCount()).toBe(0);
    await host.says(host.frames, 110);
    expect(host.share.within()).toBeUndefined();
  });
});
