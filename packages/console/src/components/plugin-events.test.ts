import { describe, expect, it } from "vitest";
import { ApiError } from "../client.js";
import {
  createKeeper,
  KEPT_AGAIN_MS,
  KEPT_PACE_MS,
  KEPT_RETRY_MS,
  KEPT_SETTLE_MS,
} from "../kept.js";
import type { RestPluginEvent, RestPluginEvents } from "../plugin/rest-schemas.js";
import { createStage, settled } from "../testing/stage.js";
import { PluginEventsReader } from "./plugin-events.js";

const eventOf = (id: number): RestPluginEvent => ({
  id,
  kind: "ping",
  data: { id },
  at: "2026-11-09T00:00:00.000Z",
});

/** The reader of a plugin over a console whose events are `emitted`, in a window that hears the names. */
function reading(...emitted: number[]) {
  const stage = createStage();
  const keeper = createKeeper({ view: stage.view, later: stage.later, now: stage.now });
  keeper.live(true);
  const asks: string[] = [];
  const so = {
    refusals: 0,
    /** The number of the last event the process that answers can tell of, where another told of more. */
    end: undefined as number | undefined,
  };
  const reader = new PluginEventsReader(
    {
      pluginEvents: async ({ after, limit }): Promise<RestPluginEvents> => {
        asks.push(`${limit} after ${after}`);
        if (so.refusals > 0) {
          so.refusals -= 1;
          throw new ApiError(503, "feed.unsettled", "The feed cannot be read yet.");
        }
        const told = emitted.filter((id) => id <= (so.end ?? id));
        const items = told.filter((id) => id > after).map(eventOf);
        return {
          items: items.slice(0, limit),
          more: items.length > limit,
          newest: told.at(-1) ?? 0,
          ...(told.length < emitted.length ? { behind: true } : {}),
        };
      },
    },
    "hello",
    keeper,
  );
  const heard: number[] = [];
  return {
    ...stage,
    keeper,
    reader,
    asks,
    so,
    emitted,
    heard,
    listen: () => reader.listen((event) => heard.push(event.id)),
    /** The plugin emits, and the window is told so. */
    async emits(...ids: number[]) {
      emitted.push(...ids);
      keeper.told(["plugin:hello"]);
      await stage.pass(KEPT_PACE_MS);
    },
  };
}

describe("the reader of a plugin's events", () => {
  it("asks once for every frame of the plugin when it is told of some, and tells each of them", async () => {
    const page = reading(1, 2);
    const other: number[] = [];
    page.listen();
    page.reader.listen((event) => other.push(event.id));
    await settled();
    // Where the events stand, asked once: what came before is not replayed.
    expect(page.asks).toEqual(["1 after 0"]);
    await page.pass(KEPT_AGAIN_MS * 3);
    expect(page.asks).toHaveLength(1);
    await page.emits(3, 4);
    expect(page.asks).toEqual(["1 after 0", "50 after 2"]);
    expect([page.heard, other]).toEqual([
      [3, 4],
      [3, 4],
    ]);
    page.keeper.told(["plugin:another"]);
    await page.pass(KEPT_PACE_MS);
    expect(page.asks).toHaveLength(2);
  });

  it("asks at once after a write of the window to the plugin, which may have made it emit, and after no other", async () => {
    const page = reading(1);
    page.listen();
    await settled();
    page.emitted.push(2);
    page.keeper.wrote({ path: "/api/v1/plugins/another/commands/ask" });
    await page.pass(KEPT_SETTLE_MS);
    expect(page.heard).toEqual([]);
    page.keeper.wrote({ path: "/api/v1/plugins/hello/commands/ask" });
    await page.pass(KEPT_SETTLE_MS);
    expect(page.heard).toEqual([2]);
  });

  it("asks with every beat where the window hears no names", async () => {
    const page = reading(1);
    page.listen();
    await settled();
    page.keeper.live(false);
    page.emitted.push(2);
    await page.pass(KEPT_AGAIN_MS);
    expect(page.heard).toEqual([2]);
  });

  it("reads on where there are more than one ask holds", async () => {
    const page = reading();
    page.listen();
    await settled();
    await page.emits(...Array.from({ length: 120 }, (_, index) => index + 1));
    await page.pass(KEPT_PACE_MS * 3);
    expect(page.asks.slice(1)).toEqual(["50 after 0", "50 after 50", "50 after 100"]);
    expect(page.heard).toHaveLength(120);
  });

  it("takes no place among the events while the console cannot say where they stand, and asks again", async () => {
    // A process of the console that has not seen the feed settle answers 503 in place of a
    // newest of 0, which would be the beginning: every event there ever was, replayed.
    const page = reading(1, 2);
    page.so.refusals = 2;
    page.listen();
    await settled();
    await page.pass(KEPT_RETRY_MS * 4);
    expect(page.asks).toEqual(["1 after 0", "1 after 0", "1 after 0"]);
    await page.emits(3);
    expect(page.heard).toEqual([3]);
  });

  it("asks again, at its pace, where the console that answers cannot tell yet what another told of", async () => {
    const page = reading(1, 2);
    page.listen();
    await settled();
    // Another process told of it, and this one answers short of what the frames heard before.
    page.so.end = 1;
    await page.emits(3);
    expect(page.heard).toEqual([]);
    page.so.end = undefined;
    await page.pass(KEPT_PACE_MS);
    expect(page.heard).toEqual([3]);
    expect(new Set(page.asks)).toEqual(new Set(["1 after 0", "50 after 2"]));
  });

  it("goes on from where the events stand after the console's database was put back from a copy", async () => {
    const page = reading(1, 2, 3, 4);
    page.listen();
    await settled();
    page.emitted.splice(2);
    page.keeper.told(["plugin:hello"]);
    await page.pass(KEPT_PACE_MS);
    await page.emits(3);
    expect(page.heard).toEqual([3]);
  });

  it("asks nothing while the window is out of view, and once it is back", async () => {
    const page = reading(1);
    page.listen();
    await settled();
    page.hide();
    await page.emits(2);
    await page.pass(KEPT_AGAIN_MS * 2);
    expect(page.asks).toHaveLength(1);
    await page.show();
    await page.pass(KEPT_SETTLE_MS);
    expect(page.heard).toEqual([2]);
  });

  it("stops asking when the last frame leaves, and reads from where the events stand when one comes", async () => {
    const page = reading();
    const stop = page.listen();
    await settled();
    expect(page.reader.listening).toBe(true);
    stop();
    expect(page.reader.listening).toBe(false);
    await page.emits(1);
    expect(page.asks).toHaveLength(1);
    page.listen();
    await settled();
    // What was emitted while nobody listened is not replayed.
    expect(page.asks.at(-1)).toBe("1 after 0");
    await page.emits(2);
    expect(page.heard).toEqual([2]);
  });
});
