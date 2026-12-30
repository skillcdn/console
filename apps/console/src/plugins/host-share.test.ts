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

/** A host's two pipes under its share: a tenth of the time, a hundred milliseconds at once and half of them made up for. */
function hostOf() {
  const share = new HostShare({ share: 0.1, atOnceMs: 100, madeUpMs: 50, now: () => now });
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
    // A hundred and five are owed: fifty-five of them are made up for in five hundred and fifty.
    await host.says(host.frames, 1);
    await host.says(host.output, 2);
    expect(host.taken).toEqual(["60", "50"]);
    await host.passes(540);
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

  it("counts what was read for it elsewhere by what came, and says when it is within its share again", async () => {
    const host = hostOf();
    // Nineteen thousand rows of one number, and seven megabytes of one text: 19 and 64.
    host.share.came({ bytes: 0, rows: 19_000, values: 19_000 });
    host.share.came({ bytes: 7_000_000 });
    expect(host.share.within()).toBeUndefined();
    // As many rows of forty numbers are 266 beside their bytes: 299 to be made up for.
    host.share.came({ bytes: 0, rows: 19_000, values: 760_000 });
    let again = false;
    void host.share.within()?.then(() => {
      again = true;
    });
    await host.passes(2_900);
    expect(again).toBe(false);
    await host.passes(200);
    expect(again).toBe(true);
    expect(host.share.within()).toBeUndefined();
  });

  it("counts what comes for it while it waits, and waits for that too", async () => {
    const host = hostOf();
    await host.says(host.frames, 110);
    // Three more were on their way when it was stopped.
    for (let turn = 0; turn < 3; turn += 1) {
      host.share.came({ bytes: 110_000 * 30 });
    }
    await host.passes(1_000);
    expect(host.share.within()).toBeDefined();
    expect(host.frames.isPaused()).toBe(true);
    await host.passes(600);
    expect(host.share.within()).toBeUndefined();
    expect(host.frames.isPaused()).toBe(false);
  });

  it("counts every call, one that reads nothing too", () => {
    const { share } = hostOf();
    for (let call = 0; call < 200; call += 1) {
      share.asked();
    }
    expect(share.within()).toBeUndefined();
    share.asked();
    expect(share.within()).toBeDefined();
  });

  it("stops a host that reads page upon page for a moment at a time, and gives it a fifth of the thread", async () => {
    const share = new HostShare({ now: () => now });
    let longest = 0;
    let stopped = 0;
    let read = 0;
    // Pages of a megabyte, eleven milliseconds each, asked one after another for a minute.
    while (now < 60_000) {
      share.came({ bytes: 1_210_000 });
      read += 11;
      now += 11;
      const began = now;
      while (share.within() !== undefined) {
        now += 1;
        vi.advanceTimersByTime(1);
        // Whoever waits for it is told between two turns of the loop.
        await Promise.resolve();
      }
      longest = Math.max(longest, now - began);
      stopped += now > began ? 1 : 0;
    }
    // A quarter of a second, and what the page took by which it went over.
    expect(longest).toBeLessThan(320);
    expect(stopped).toBeGreaterThan(100);
    expect(read / now).toBeGreaterThan(0.19);
    expect(read / now).toBeLessThan(0.23);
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
