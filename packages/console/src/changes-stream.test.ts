import { describe, expect, it } from "vitest";
import { STREAM_RETRY_MOST_MS, STREAM_RETRY_MS } from "./agent-stream.js";
import { SECONDS_AWAY_AT_MOST } from "./api.js";
import { CHANGES_SILENT_MS, followChanges } from "./changes-stream.js";
import { createKeeper, KEPT_AGAIN_MS, KEPT_PACE_MS, KEPT_SETTLE_MS } from "./kept.js";
import { STREAM_HIDDEN_MS } from "./page-view.js";
import { fakeStreams } from "./testing/fakes.js";
import { createStage, settled } from "./testing/stage.js";

/** What a test sees of a window that follows the names: its streams, and what it was told. */
function followed(random = 0.5, hidden = false) {
  const stage = createStage();
  if (hidden) {
    stage.hide();
  }
  /** How far the clock moved without a timer running, as while the machine sleeps, or was set back. */
  const clock = { moved: 0 };
  const now = () => stage.now() + clock.moved;
  const { opened, EventSource } = fakeStreams();
  const names: { readonly names: readonly string[]; readonly all: boolean }[] = [];
  const live: (readonly string[] | false)[] = [];
  const versions: string[] = [];
  /** What the window's pages are kept by, told of the names as `useConsoleData` tells it. */
  const keeper = createKeeper({ view: stage.view, now, later: stage.later });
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
    EventSource,
    view: stage.view,
    now,
    later: stage.later,
    random: () => random,
  });
  return {
    ...stage,
    clock,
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
    last().opens();
    expect(live).toEqual([]);
    last().sends("hello", { names: ["project:web"], untold: ["people"], version: "0.8.1" });
    expect(live).toEqual([["people"]]);
    expect(versions).toEqual(["0.8.1"]);
    last().sends("changed", { names: ["me"] });
    last().sends("changed", "not what a console says");
    expect(names).toEqual([
      { names: ["project:web"], all: false },
      { names: ["me"], all: false },
    ]);
  });

  it("is let go of a while after the window went out of view, and opened with how long that was", async () => {
    const { last, live, names, opened, hide, show, pass } = followed();
    last().sends("hello", { names: [] });
    hide();
    await pass(STREAM_HIDDEN_MS - 1);
    await show();
    // Whoever only looked something up elsewhere comes back to the same stream.
    expect([opened.length, last().closed]).toEqual([1, false]);
    await pass(STREAM_HIDDEN_MS);
    last().sends("beat", { names: [] });
    hide();
    await pass(STREAM_HIDDEN_MS);
    expect([opened.length, last().closed]).toEqual([1, true]);
    expect(live).toEqual([[], false]);
    await pass(600_000);
    expect(opened).toHaveLength(1);
    await show();
    expect(last().url).toBe("changes?away=630");
    // What no event says cannot be named for the time nobody listened: it is read again.
    last().sends("hello", { names: ["projects"] });
    expect(names.at(-1)).toEqual({
      names: ["projects", "me", "tokens", "agent:", "plugin:"],
      all: false,
    });
    expect(live).toEqual([[], false, []]);
  });

  it("is not opened by a window nobody looks at", async () => {
    const { last, opened, hide, show, pass } = followed();
    last().givesUp();
    hide();
    await pass(STREAM_RETRY_MOST_MS * 4);
    expect(opened).toHaveLength(1);
    await show();
    expect(opened).toHaveLength(2);
  });

  it("says how long it heard nothing where the first stream was refused, or nobody looked as the page opened", async () => {
    const refused = followed();
    for (let tries = 0; tries < 4; tries += 1) {
      refused.last().givesUp();
      await refused.pass(STREAM_RETRY_MOST_MS);
    }
    expect(refused.opened.map((source) => source.url)).toEqual([
      "changes",
      "changes?away=3",
      "changes?away=36",
      "changes?away=72",
      "changes?away=114",
    ]);
    // What no event says cannot be named for that time either.
    refused.last().sends("hello", { names: ["categories"] });
    expect(refused.names).toEqual([
      { names: ["categories", "me", "tokens", "agent:", "plugin:"], all: false },
    ]);

    const behind = followed(0.5, true);
    await behind.pass(600_000);
    expect(behind.opened).toHaveLength(0);
    await behind.show();
    expect(behind.last().url).toBe("changes?away=600");
  });

  it("opens another at once where the machine slept, whose timers did not run: what was open is dead", async () => {
    const { clock, hide, keeper, last, live, opened, pass, show } = followed();
    let reads = 0;
    const kept = keeper.keep({
      read: async () => {
        reads += 1;
      },
      take: () => undefined,
      again: "told",
      on: ["me"],
    });
    last().sends("hello", { names: [] });
    await kept.again();
    await pass(20_000);
    last().sends("beat", { names: [] });
    hide();
    clock.moved = 8 * 3_600_000;
    await show();
    expect(opened.map((source) => source.closed)).toEqual([true, false]);
    expect(last().url).toBe(`changes?away=${8 * 3_600}`);
    expect(live).toEqual([[], false]);
    last().sends("hello", { names: [] });
    await pass(KEPT_SETTLE_MS);
    expect(reads).toBe(2);
  });

  it("asks for everything where the clock was set back, which says no more how long it was", async () => {
    const { clock, last, pass } = followed();
    last().sends("hello", { names: [] });
    clock.moved = -120_000;
    last().givesUp();
    await pass(STREAM_RETRY_MS);
    expect(last().url).toBe(`changes?away=${SECONDS_AWAY_AT_MOST}`);
    // Read by the clock as it is from the next word on.
    last().sends("hello", { names: [], all: true });
    last().givesUp();
    await pass(STREAM_RETRY_MS);
    expect(last().url).toBe("changes?away=3");
  });

  it("asks for no more than a console looks back, however long the machine was off", async () => {
    const { clock, hide, last, show } = followed();
    last().sends("hello", { names: [] });
    hide();
    clock.moved = SECONDS_AWAY_AT_MOST * 2 * 1000;
    await show();
    expect(last().url).toBe(`changes?away=${SECONDS_AWAY_AT_MOST}`);
  });

  it("says that more happened than was named", () => {
    const { last, names } = followed();
    last().sends("hello", { names: [], all: true });
    expect(names).toEqual([{ names: [], all: true }]);
  });

  it("is opened again after a failure, further apart each time, by itself and never by the browser", async () => {
    const { last, opened, pass } = followed();
    // Refused as one too many, or answered by a gateway while the console restarts: a browser
    // is told the same of both.
    let wait = STREAM_RETRY_MS;
    for (const turn of [1, 2, 3, 4, 5, 6]) {
      const failed = last();
      failed.givesUp();
      expect(failed.closed).toBe(true);
      await pass(wait - 1);
      expect(opened).toHaveLength(turn);
      await pass(1);
      expect(opened).toHaveLength(turn + 1);
      wait = Math.min(wait * 2, STREAM_RETRY_MOST_MS);
    }
    // Once it stood, the next loss is mended as soon as the first.
    last().sends("hello", { names: [] });
    last().givesUp();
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
      last().givesUp();
      await pass(wait - 1);
      expect(opened).toHaveLength(1);
      await pass(1);
      expect(opened).toHaveLength(2);
    },
  );

  it("is taken for dead where it says nothing for longer than two beats, whether it ever spoke or not", async () => {
    // A proxy that never flushes: the stream is open, and nothing of it ever arrives.
    const buffered = followed();
    buffered.last().opens();
    await buffered.pass(CHANGES_SILENT_MS + STREAM_RETRY_MS);
    expect(buffered.opened).toHaveLength(2);
    expect(buffered.live).toEqual([]);

    const dead = followed();
    dead.last().sends("hello", { names: [] });
    for (let beat = 0; beat < 4; beat += 1) {
      await dead.pass(CHANGES_SILENT_MS - 1);
      dead.last().sends("beat", { names: [] });
    }
    expect(dead.opened).toHaveLength(1);
    await dead.pass(CHANGES_SILENT_MS);
    expect(dead.live).toEqual([[], false]);
    await dead.pass(STREAM_RETRY_MS);
    expect(dead.last().url).toBe("changes?away=63");
  });

  it("asks who is signed in where it was ended for good, and does not come back at once", async () => {
    const { last, live, names, opened, pass, stop } = followed();
    last().sends("hello", { names: [] });
    last().sends("end", { names: [] });
    expect(names.at(-1)).toEqual({ names: ["me"], all: false });
    expect(live).toEqual([[], false]);
    await pass(CHANGES_SILENT_MS - 1);
    expect(opened).toHaveLength(1);
    // Nobody is signed in: whoever follows it lets it be, and nothing is opened any more.
    stop();
    await pass(CHANGES_SILENT_MS * 4);
    expect(opened).toHaveLength(1);
  });

  it("hears nothing more of a stream it let go of", () => {
    const { last, live, names } = followed();
    last().sends("hello", { names: [] });
    last().givesUp();
    last().sends("changed", { names: ["project:web"] });
    last().sends("hello", { names: [] });
    expect(names).toEqual([{ names: [], all: false }]);
    expect(live).toEqual([[], false]);
  });

  it("lets go of everything when it is stopped", async () => {
    const { last, opened, pass, show, stop } = followed();
    last().sends("hello", { names: [] });
    stop();
    expect(last().closed).toBe(true);
    last().givesUp();
    await show();
    await pass(CHANGES_SILENT_MS * 2);
    expect(opened).toHaveLength(1);
  });
});

describe("a page whose window hears no names", () => {
  it.each<[string, (window: ReturnType<typeof followed>) => void]>([
    ["a proxy keeps every word of its stream", (window) => window.last().opens()],
    [
      "the console refuses it a stream, as one more than its person may hold",
      (window) => window.last().givesUp(),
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
    window.last().sends("hello", { names: [] });
    board.title = "Told of";
    window.last().sends("changed", { names: ["project:web"] });
    await window.pass(KEPT_PACE_MS);
    await settled();
    expect(shown.slice(reads)).toEqual(["Told of"]);
    await window.pass(KEPT_AGAIN_MS);
    expect(shown.slice(reads)).toEqual(["Told of"]);
  });
});
