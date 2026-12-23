import { describe, expect, it } from "vitest";
import { STREAM_RETRY_MOST_MS, STREAM_RETRY_MS } from "./agent-stream.js";
import { CHANGES_HIDDEN_MS, CHANGES_SILENT_MS, followChanges } from "./changes-stream.js";
import { createKeeper, KEPT_AGAIN_MS, KEPT_PACE_MS } from "./kept.js";
import { createStage, settled } from "./testing/stage.js";

/** What a test sees of a window that follows the names: its streams, and what it was told. */
function followed(random = 0.5) {
  const stage = createStage();
  const opened: Source[] = [];
  /** A stream as a browser has one, driven by the test. */
  class Source {
    readyState = 0;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    closed = false;
    readonly #listeners = new Map<string, (message: { readonly data: unknown }) => void>();
    readonly url: string;
    constructor(url: string) {
      this.url = url;
      opened.push(this);
    }
    addEventListener(name: string, listener: (message: { readonly data: unknown }) => void) {
      this.#listeners.set(name, listener);
    }
    close() {
      this.closed = true;
    }
    says(event: string, data: unknown = { names: [] }) {
      this.#listeners.get(event)?.({ data: JSON.stringify(data) });
    }
    /** The connection is lost, or was answered something that is no stream: a refusal, a gateway's page. */
    fails() {
      this.onerror?.();
    }
  }
  const names: { readonly names: readonly string[]; readonly all: boolean }[] = [];
  const live: (readonly string[] | false)[] = [];
  const versions: string[] = [];
  /** What the window's pages are kept by, told of the names as `useConsoleData` tells it. */
  const keeper = createKeeper({ view: stage.view, now: stage.now, later: stage.later });
  const stop = followChanges({
    url: (away) => (away === undefined ? "changes" : `changes?away=${away}`),
    onNames: (told, all) => {
      names.push({ names: told, all });
      keeper.told(told, all);
    },
    onLive: (hears, untold) => {
      live.push(hears && untold);
      keeper.live(hears, untold);
    },
    onVersion: (version) => versions.push(version),
    EventSource: Source,
    view: stage.view,
    now: stage.now,
    later: stage.later,
    random: () => random,
  });
  return {
    ...stage,
    opened,
    names,
    live,
    versions,
    keeper,
    stop,
    last: () => {
      const source = opened.at(-1);
      if (source === undefined) {
        throw new Error("no stream was opened");
      }
      return source;
    },
  };
}

describe("the stream of names a window holds (ADR-0316)", () => {
  it("is live from its greeting on, and hands over what is named", () => {
    const { last, live, names, opened, versions } = followed();
    expect(opened.map((source) => source.url)).toEqual(["changes"]);
    // Open is not enough: a proxy may hold back whatever is said.
    last().onopen?.();
    expect(live).toEqual([]);
    last().says("hello", { names: ["project:web"], untold: ["people"], version: "0.8.1" });
    expect(live).toEqual([["people"]]);
    expect(versions).toEqual(["0.8.1"]);
    last().says("changed", { names: ["me"] });
    last().says("changed", "not what a console says");
    expect(names).toEqual([
      { names: ["project:web"], all: false },
      { names: ["me"], all: false },
    ]);
  });

  it("is let go of a while after the window went out of view, and opened with how long that was", async () => {
    const { last, live, names, opened, hide, show, pass } = followed();
    last().says("hello");
    hide();
    await pass(CHANGES_HIDDEN_MS - 1);
    await show();
    // Whoever only looked something up elsewhere comes back to the same stream.
    expect([opened.length, last().closed]).toEqual([1, false]);
    await pass(CHANGES_HIDDEN_MS);
    last().says("beat");
    hide();
    await pass(CHANGES_HIDDEN_MS);
    expect([opened.length, last().closed]).toEqual([1, true]);
    expect(live).toEqual([[], false]);
    await pass(600_000);
    expect(opened).toHaveLength(1);
    await show();
    expect(last().url).toBe("changes?away=630");
    // What no event says cannot be named for the time nobody listened: it is read again.
    last().says("hello", { names: ["projects"] });
    expect(names.at(-1)).toEqual({
      names: ["projects", "me", "tokens", "agent:", "plugin:"],
      all: false,
    });
    expect(live).toEqual([[], false, []]);
  });

  it("is not opened by a window nobody looks at", async () => {
    const { last, opened, hide, show, pass } = followed();
    last().fails();
    hide();
    await pass(STREAM_RETRY_MOST_MS * 4);
    expect(opened).toHaveLength(1);
    await show();
    expect(opened).toHaveLength(2);
  });

  it("says that more happened than was named", () => {
    const { last, names } = followed();
    last().says("hello", { names: [], all: true });
    expect(names).toEqual([{ names: [], all: true }]);
  });

  it("is opened again after a failure, further apart each time, by itself and never by the browser", async () => {
    const { last, opened, pass } = followed();
    // Refused as one too many, or answered by a gateway while the console restarts: a browser
    // is told the same of both.
    let wait = STREAM_RETRY_MS;
    for (const turn of [1, 2, 3, 4, 5, 6]) {
      const failed = last();
      failed.fails();
      expect(failed.closed).toBe(true);
      await pass(wait - 1);
      expect(opened).toHaveLength(turn);
      await pass(1);
      expect(opened).toHaveLength(turn + 1);
      wait = Math.min(wait * 2, STREAM_RETRY_MOST_MS);
    }
    // Once it stood, the next loss is mended as soon as the first.
    last().says("hello");
    last().fails();
    await pass(STREAM_RETRY_MS);
    expect(opened).toHaveLength(8);
  });

  it.each([
    [0, STREAM_RETRY_MS * 0.5],
    [0.99, STREAM_RETRY_MS * 1.49],
  ])(
    "waits as long as its own chance says (%d), so that no two windows come at one moment",
    async (chance, wait) => {
      const { last, opened, pass } = followed(chance);
      last().fails();
      await pass(wait - 1);
      expect(opened).toHaveLength(1);
      await pass(1);
      expect(opened).toHaveLength(2);
    },
  );

  it("is taken for dead where it says nothing for longer than two beats, whether it ever spoke or not", async () => {
    // A proxy that never flushes: the stream is open, and nothing of it ever arrives.
    const buffered = followed();
    buffered.last().onopen?.();
    await buffered.pass(CHANGES_SILENT_MS + STREAM_RETRY_MS);
    expect(buffered.opened).toHaveLength(2);
    expect(buffered.live).toEqual([]);

    const dead = followed();
    dead.last().says("hello");
    for (let beat = 0; beat < 4; beat += 1) {
      await dead.pass(CHANGES_SILENT_MS - 1);
      dead.last().says("beat");
    }
    expect(dead.opened).toHaveLength(1);
    await dead.pass(CHANGES_SILENT_MS);
    expect(dead.live).toEqual([[], false]);
    await dead.pass(STREAM_RETRY_MS);
    expect(dead.last().url).toBe("changes?away=63");
  });

  it("asks who is signed in where it was ended for good, and does not come back at once", async () => {
    const { last, live, names, opened, pass, stop } = followed();
    last().says("hello");
    last().says("end");
    expect(names.at(-1)).toEqual({ names: ["me"], all: false });
    expect(live).toEqual([[], false]);
    await pass(CHANGES_SILENT_MS - 1);
    expect(opened).toHaveLength(1);
    // Nobody is signed in: whoever follows it lets it be, and nothing is opened any more.
    stop();
    await pass(CHANGES_SILENT_MS * 4);
    expect(opened).toHaveLength(1);
  });

  it("lets go of everything when it is stopped", async () => {
    const { last, opened, pass, show, stop } = followed();
    last().says("hello");
    stop();
    expect(last().closed).toBe(true);
    last().fails();
    await show();
    await pass(CHANGES_SILENT_MS * 2);
    expect(opened).toHaveLength(1);
  });
});

describe("a page whose window hears no names", () => {
  it.each<[string, (window: ReturnType<typeof followed>) => void]>([
    ["a proxy keeps every word of its stream", (window) => window.last().onopen?.()],
    [
      "the console refuses it a stream, as one more than its person may hold",
      (window) => window.last().fails(),
    ],
  ])("stays current by the beat where %s, and by the names once it hears them", async (_, away) => {
    const window = followed();
    away(window);
    const board = { title: "As it was" };
    const shown: string[] = [];
    const kept = window.keeper.keep({
      read: async () => board.title,
      take: (title) => {
        shown.push(title);
      },
      again: "told",
      on: ["project:web"],
    });
    await kept.again();
    for (const title of ["Changed elsewhere", "And again"]) {
      board.title = title;
      await window.pass(KEPT_AGAIN_MS);
      expect(shown.at(-1)).toBe(title);
      if (!window.last().closed) {
        away(window);
      }
    }
    // It goes on trying, and is read as it is told from the greeting on.
    await window.pass(CHANGES_SILENT_MS + STREAM_RETRY_MOST_MS * 2);
    expect(window.opened.length).toBeGreaterThan(1);
    const reads = shown.length;
    window.last().says("hello");
    board.title = "Told of";
    window.last().says("changed", { names: ["project:web"] });
    await window.pass(KEPT_PACE_MS);
    await settled();
    expect(shown.slice(reads)).toEqual(["Told of"]);
    await window.pass(KEPT_AGAIN_MS);
    expect(shown.slice(reads)).toEqual(["Told of"]);
  });
});
