import { BroadcastChannel } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pictureSizeOf } from "../picture-size.js";
import { pngChunk } from "../testing/picture-bytes.js";
import {
  gifPicture,
  jpegOf,
  noise,
  pngHeader,
  pngOf,
  pngOfChunks,
  quarters,
  webpPicture,
} from "../testing/picture-pixels.js";
import {
  type PreviewAnswer,
  Previews,
  type PreviewsBounds,
  type PreviewsOptions,
} from "./previews.js";
import { PreviewThread, type PreviewThreadOptions } from "./thread.js";

// The previews of the pictures the console keeps (ADR-0287): weighed by their header, answered
// from memory where drawn before, drawn in a thread of their own one at a time, within a time, a
// queue and a share of it for each asker; a picture that failed is not tried again for a while.

/** The console's thread, compiled. */
const THREAD = new URL("../../dist/previews/preview-worker.js", import.meta.url);
/** A thread that does what a picture's word says (testing/fixtures/preview-thread). */
const FIXTURE = new URL("../testing/fixtures/preview-thread/index.js", import.meta.url);

const opened: { close(): Promise<void> }[] = [];

function previews(options: Partial<PreviewThreadOptions> & PreviewsBounds = {}): Previews {
  const made = new Previews({ worker: THREAD, ...options });
  opened.push(made);
  return made;
}

/**
 * The previews of two workspaces one process serves, drawn in the one thread it has. No picture
 * of theirs is to run out of time: a thread's start counts as its first picture's.
 */
function twoOver(bounds: PreviewsBounds = {}, waitingBytes?: number) {
  const shared = new PreviewThread({ worker: FIXTURE, timeMs: 60_000, waitingBytes });
  const own: PreviewsOptions = { ...bounds, thread: shared };
  const acme = new Previews(own);
  const globex = new Previews(own);
  opened.push(acme, globex, shared);
  return { acme, globex, shared };
}

afterEach(async () => {
  for (const made of opened.splice(0)) {
    await made.close();
  }
});

/** A picture larger than the smallest size, so that a preview of it is drawn, with a word in it. */
function picture(word?: string, seed = 1): Uint8Array {
  const chunks =
    word === undefined
      ? []
      : [pngChunk("tEXt", Uint8Array.from(Buffer.from(`Comment\0fixture:${word}`)))];
  return pngOf(600, 40, quarters(600, 40 + seed), { chunks });
}

/**
 * A picture the fixture's thread holds until it is let go: what waits behind it waits for as long
 * as the test looks. One that is only slow to draw may be done between two looks.
 */
function heldPicture() {
  const channel = new BroadcastChannel("fixture:held");
  opened.push({ close: async () => channel.close() });
  const held = new Promise<void>((resolve) => {
    channel.onmessage = () => resolve();
  });
  return { bytes: picture("held"), held, letGo: () => channel.postMessage("go") };
}

function loads(bytes: Uint8Array) {
  return vi.fn(async () => bytes);
}

function expectPreview(
  answer: PreviewAnswer,
): asserts answer is PreviewAnswer & { kind: "preview" } {
  expect(answer.kind).toBe("preview");
}

describe("a preview asked for", () => {
  it("is drawn in the thread, and is what its bytes say it is", async () => {
    const answer = await previews().of("a", loads(picture()), 512, "ann");
    expectPreview(answer);
    expect(answer).toMatchObject({ type: "image/png", width: 512, height: 34, drawn: true });
    expect(pictureSizeOf(answer.bytes)).toMatchObject({ width: 512, height: 34, turn: 1 });
  });

  it("of a picture already within the size and the bytes is the picture as kept, and no thread is started", async () => {
    const made = previews();
    const small = pngOf(300, 200, quarters(300, 200));
    const answer = await made.of("a", loads(small), 512, "ann");
    expectPreview(answer);
    expect(answer).toMatchObject({ type: "image/png", width: 300, height: 200, drawn: false });
    expect(answer.bytes).toBe(small);
    expect(made.running).toBe(false);
  });

  it("of a small picture its camera turned is drawn upright", async () => {
    const turned = jpegOf(64, 32, quarters(64, 32), { orientation: 6 });
    const answer = await previews().of("a", loads(turned), 512, "ann");
    expectPreview(answer);
    expect(answer).toMatchObject({ width: 32, height: 64, drawn: true });
  });

  it("is kept, and asked for again is answered without the picture read", async () => {
    const made = previews();
    const load = loads(picture());
    const first = await made.of("a", load, 512, "ann");
    const again = await made.of("a", load, 512, "bob");
    expect(again).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(made.keptBytes).toBeGreaterThan(0);
    // Another size is another preview: this one the picture itself, which fits it.
    expect(await made.of("a", load, 1024, "ann")).toMatchObject({ drawn: false });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps no more than its bytes, letting the one used longest ago go first", async () => {
    const made = previews();
    const lengths: number[] = [];
    for (const seed of [1, 2, 3]) {
      const answer = await made.of(`p${seed}`, loads(picture(undefined, seed)), 512, "ann");
      expectPreview(answer);
      lengths.push(answer.bytes.length);
    }
    const [one = 0, two = 0, three = 0] = lengths;
    // Room for any two of the three, not for all three.
    const room = Math.max(one + two, one + three, two + three);
    const small = previews({ cacheBytes: room });
    const loadOne = loads(picture(undefined, 1));
    const loadTwo = loads(picture(undefined, 2));
    await small.of("one", loadOne, 512, "ann");
    await small.of("two", loadTwo, 512, "ann");
    await small.of("one", loadOne, 512, "ann");
    await small.of("three", loads(picture(undefined, 3)), 512, "ann");
    expect(small.keptBytes).toBeLessThanOrEqual(room);
    // "one" was used after "two": "two" went, and "one" stayed.
    await small.of("one", loadOne, 512, "ann");
    expect(loadOne).toHaveBeenCalledTimes(1);
    await small.of("two", loadTwo, 512, "ann");
    expect(loadTwo).toHaveBeenCalledTimes(2);
  });

  it("by two at once is drawn once, for both", async () => {
    const made = previews();
    const load = loads(picture());
    const [first, second] = await Promise.all([
      made.of("a", load, 512, "ann"),
      made.of("a", load, 512, "bob"),
    ]);
    expect(second).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("a picture refused by its header", () => {
  it("that says it is fifty thousand pixels a side is too large, and no thread sees it", async () => {
    const made = previews();
    const bomb = pngOfChunks(
      pngHeader(50_000, 50_000),
      pngChunk("IDAT", Uint8Array.of(0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01)),
      pngChunk("IEND", new Uint8Array(0)),
    );
    expect(await made.of("a", loads(bomb), 512, "ann")).toEqual({
      kind: "none",
      reason: "too_large",
    });
    expect(made.running).toBe(false);
  });

  it("of a kind no preview is drawn of, a WebP or a GIF, is not one, and no thread sees it", async () => {
    const made = previews();
    expect(await made.of("a", loads(webpPicture()), 512, "ann")).toEqual({
      kind: "none",
      reason: "unsupported",
    });
    expect(await made.of("b", loads(gifPicture()), 512, "ann")).toEqual({
      kind: "none",
      reason: "unsupported",
    });
    expect(made.running).toBe(false);
  });
});

describe("the thread", () => {
  it("is started with nothing of the process's environment", async () => {
    const answer = await previews({ worker: FIXTURE }).of("a", loads(picture("env")), 512, "ann");
    expect(answer).toEqual({ kind: "none", reason: "unsupported" });
  });

  it("drawing past the time is ended, and the next picture is drawn in a new one", async () => {
    // Short for the picture that hangs alone: a thread's start counts as the picture's time, and
    // has taken longer than six seconds on a machine where every suite ran at once.
    let timeMs = 60_000;
    const thread = new PreviewThread({
      worker: FIXTURE,
      get timeMs() {
        return timeMs;
      },
    });
    const made = new Previews({ thread });
    opened.push(made, thread);
    expectPreview(await made.of("first", loads(picture(undefined, 2)), 512, "ann"));
    timeMs = 1_000;
    const started = Date.now();
    expect(await made.of("hung", loads(picture("hang")), 512, "ann")).toEqual({
      kind: "none",
      reason: "failed",
    });
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(made.running).toBe(false);
    timeMs = 60_000;
    const next = await made.of("next", loads(picture()), 512, "ann");
    expectPreview(next);
    expect(made.running).toBe(true);
  });

  it("that ends under a picture leaves the process as it was, and the next is drawn", async () => {
    const made = previews({ worker: FIXTURE });
    expect(await made.of("gone", loads(picture("exit")), 512, "ann")).toEqual({
      kind: "none",
      reason: "failed",
    });
    expectPreview(await made.of("next", loads(picture()), 512, "ann"));
  });

  it("is believed only as far as the bytes it answers say", async () => {
    const answer = await previews({ worker: FIXTURE }).of("a", loads(picture("lie")), 512, "ann");
    expect(answer).toEqual({ kind: "none", reason: "failed" });
  });

  it("that cannot be started fails the picture without holding it against it", async () => {
    const made = previews({ worker: new URL("./no-such-thread.js", import.meta.url) });
    const load = loads(picture());
    expect(await made.of("a", load, 512, "ann")).toEqual({ kind: "none", reason: "failed" });
    expect(await made.of("a", load, 512, "ann")).toEqual({ kind: "none", reason: "failed" });
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("a picture that failed", () => {
  it("is not tried again for a while, nor read, and is tried after", async () => {
    let now = 1_000_000;
    const made = previews({ worker: FIXTURE, timeMs: 300, failedMs: 60_000, now: () => now });
    const load = loads(picture("hang"));
    expect((await made.of("hung", load, 512, "ann")).kind).toBe("none");
    expect(await made.of("hung", load, 1024, "bob")).toEqual({ kind: "none", reason: "failed" });
    expect(load).toHaveBeenCalledTimes(1);
    now += 60_001;
    expect((await made.of("hung", load, 512, "ann")).kind).toBe("none");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("is a picture whose bytes do not draw, as well as one that hung", async () => {
    const made = previews();
    const real = pngOf(600, 40, noise());
    const broken = Uint8Array.from(real);
    broken.fill(0x55, 60, 400);
    const load = loads(broken);
    expect(await made.of("broken", load, 512, "ann")).toEqual({ kind: "none", reason: "failed" });
    expect(await made.of("broken", load, 512, "ann")).toEqual({ kind: "none", reason: "failed" });
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe("the previews of several workspaces, drawn in one thread", () => {
  const busy = { kind: "none", reason: "busy" };
  const didNotDraw = { kind: "none", reason: "failed" };

  it("hold none of another's: what is kept, what failed, and what is being made", async () => {
    const { acme, globex } = twoOver();
    // Kept by one, it is read again by the other.
    expectPreview(await acme.of("a", loads(picture()), 512, "ann"));
    const read = loads(picture());
    expectPreview(await globex.of("a", read, 512, "bob"));
    expect(read).toHaveBeenCalledTimes(1);
    // Failed in one, it is tried in the other, whose own picture it is.
    expect(await acme.of("gone", loads(picture("exit")), 512, "ann")).toEqual(didNotDraw);
    expect(await acme.of("gone", loads(picture()), 512, "ann")).toEqual(didNotDraw);
    expectPreview(await globex.of("gone", loads(picture()), 512, "bob"));
    // Being made for one, it is not what the other waits for, nor fails with it.
    const [failing, drawn] = await Promise.all([
      acme
        .of("same", async () => Promise.reject(new Error("the store is away")), 512, "ann")
        .catch((error: unknown) => error),
      globex.of("same", loads(picture()), 512, "bob"),
    ]);
    expect(failing).toEqual(new Error("the store is away"));
    expectPreview(drawn);
  });

  it("wait each in a queue of its own, and are taken in turn", async () => {
    const { acme, globex, shared } = twoOver({ waitingAtMost: 3, waitingPerAsker: 3 });
    const order: string[] = [];
    const ask = async (
      whose: Previews,
      name: string,
      bytes: Uint8Array,
    ): Promise<PreviewAnswer> => {
      const answer = await whose.of(name, loads(bytes), 512, "one");
      order.push(answer.kind === "preview" ? name : `${name} ${answer.reason}`);
      return answer;
    };
    const first = heldPicture();
    const asked = [ask(acme, "a0", first.bytes)];
    await first.held;
    asked.push(
      ...["a1", "a2", "a3"].map((name, nth) => ask(acme, name, picture(undefined, nth + 2))),
    );
    await vi.waitFor(() => expect(shared.waiting(acme)).toHaveLength(3));
    // One is full, and has nothing more taken; the other's own is empty.
    expect(await ask(acme, "a4", picture(undefined, 9))).toEqual(busy);
    asked.push(ask(globex, "b1", picture(undefined, 5)), ask(globex, "b2", picture(undefined, 6)));
    await vi.waitFor(() => expect(shared.waiting(globex)).toHaveLength(2));
    first.letGo();
    await Promise.all(asked);
    // After the picture under way each waits for one of the other's at most.
    expect(order).toEqual(["a4 busy", "a0", "b1", "a1", "b2", "a2", "a3"]);
  });

  it("wait within one bound in bytes, which keeps out nobody who has none waiting", async () => {
    const [a1, a2, a3] = [picture(undefined, 1), picture(undefined, 2), picture(undefined, 3)];
    const { acme, globex, shared } = twoOver({}, a1.length + a2.length);
    const waiting = () => [shared.waiting(acme).length, shared.waiting(globex).length];
    const first = heldPicture();
    const asked = [acme.of("a0", loads(first.bytes), 512, "ann")];
    await first.held;
    // What is being drawn waits no more: the bound is full with the two behind it.
    asked.push(acme.of("a1", loads(a1), 512, "ann"), acme.of("a2", loads(a2), 512, "ann"));
    await vi.waitFor(() => expect(waiting()).toEqual([2, 0]));
    expect(await acme.of("a3", loads(a3), 512, "ann")).toEqual(busy);
    asked.push(globex.of("b1", loads(picture(undefined, 4)), 512, "bob"));
    await vi.waitFor(() => expect(waiting()).toEqual([2, 1]));
    expect(await globex.of("b2", loads(picture(undefined, 5)), 512, "bob")).toEqual(busy);
    first.letGo();
    for (const answer of await Promise.all(asked)) {
      expectPreview(answer);
    }
    // Refused for the room alone: it is drawn once there is some.
    expectPreview(await acme.of("a3", loads(a3), 512, "ann"));
  });

  it("go with the workspace that closes, and leave the other's and the thread", async () => {
    const { acme, globex, shared } = twoOver();
    const first = heldPicture();
    const drawing = acme.of("a0", loads(first.bytes), 512, "ann");
    await first.held;
    const waiting = acme.of("a1", loads(picture(undefined, 1)), 512, "ann");
    const others = globex.of("b1", loads(picture(undefined, 2)), 512, "bob");
    await vi.waitFor(() =>
      expect([shared.waiting(acme).length, shared.waiting(globex).length]).toEqual([1, 1]),
    );
    await acme.close();
    // Answered at once, not when the thread is done with the picture.
    expect(await Promise.all([drawing, waiting])).toEqual([busy, busy]);
    expect([shared.waiting(acme), acme.keptBytes]).toEqual([[], 0]);
    first.letGo();
    expectPreview(await others);
    expect(await acme.of("a2", loads(picture()), 512, "ann")).toEqual(busy);
    expect(shared.running).toBe(true);
    // The thread is ended by whoever made it, and lets go of what anybody asked for.
    const last = globex.of("hung", loads(picture("hang")), 512, "bob");
    await shared.close();
    expect(await last).toEqual(busy);
    expect(shared.running).toBe(false);
  });

  it("take no picture that was still being read as the workspace closed", async () => {
    const { acme, globex, shared } = twoOver();
    // What the thread is at stays with it: a picture handed to it would be seen to wait.
    const first = heldPicture();
    const others = globex.of("b1", loads(first.bytes), 512, "bob");
    await first.held;
    let arrives = (_bytes: Uint8Array): void => {};
    const reading = acme.of(
      "a1",
      () =>
        new Promise((resolve) => {
          arrives = resolve;
        }),
      512,
      "ann",
    );
    await acme.close();
    arrives(picture(undefined, 1));
    expect(await reading).toEqual(busy);
    expect(shared.waiting(acme)).toEqual([]);
    first.letGo();
    expectPreview(await others);
  });
});

describe("the queue", () => {
  it("answers busy past what may wait, and past one asker's share of it", async () => {
    const made = previews({
      worker: FIXTURE,
      timeMs: 10_000,
      waitingAtMost: 2,
      waitingPerAsker: 1,
    });
    const drawing = made.of("hung", loads(picture("hang")), 512, "ann");
    // The thread is drawing the first; these wait.
    await vi.waitFor(() => expect(made.running).toBe(true), { timeout: 20_000 });
    const annWaits = made.of("a1", loads(picture(undefined, 1)), 512, "ann");
    expect(await made.of("a2", loads(picture(undefined, 2)), 512, "ann")).toEqual({
      kind: "none",
      reason: "busy",
    });
    const bobWaits = made.of("b1", loads(picture(undefined, 3)), 512, "bob");
    expect(await made.of("c1", loads(picture(undefined, 4)), 512, "cat")).toEqual({
      kind: "none",
      reason: "busy",
    });
    // Closing answers what is drawn and what waits, and nothing is drawn after.
    await made.close();
    expect(await drawing).toEqual({ kind: "none", reason: "busy" });
    expect(await annWaits).toEqual({ kind: "none", reason: "busy" });
    expect(await bobWaits).toEqual({ kind: "none", reason: "busy" });
    expect(await made.of("d1", loads(picture()), 512, "dan")).toEqual({
      kind: "none",
      reason: "busy",
    });
    expect(made.running).toBe(false);
  });

  it("draws what waits, one after another, once the one before is answered", async () => {
    const made = previews();
    const answers = await Promise.all(
      [1, 2, 3].map((seed) => made.of(`p${seed}`, loads(picture(undefined, seed)), 512, "ann")),
    );
    expect(answers.map((answer) => answer.kind)).toEqual(["preview", "preview", "preview"]);
  });
});
