import { describe, expect, it } from "vitest";
import { KEPT_BEHIND } from "./messenger-gap.js";
import { keep, MAX_KEPT, TOLD_SPANS, toldAs, toldBy } from "./messenger-kept.js";

// What a place was told of in a count (ADR-0325), over a messenger of these tests' own: it
// names a message by a number, of which `9` is written before `10`, and a place in small
// letters. What the names are at Slack and at Discord, and when a wake counts, is held where
// each source is.
const { toldFits, toldOf, toldIn, toldTo } = toldBy({
  place: (place) => (/^[a-z]+$/.test(place) ? place : undefined),
  end: (text) => /^[0-9]{1,6}$/.test(text),
  // Its numbers count the hours since the epoch.
  writtenAt: (end) => Number(end) * HOUR,
  before: (one, other) => Number(one) < Number(other),
  keep,
});

const HOUR = 60 * 60_000;

/** What is kept of a place once it was told of these messages, each list by a wake of its own. */
const after = (...wakes: string[][]): string | undefined => {
  const kept = new Map<string, string>();
  for (const messages of wakes) {
    toldTo(kept, "ops", messages);
  }
  return kept.get(toldAs("ops"));
};

describe("what a place was told of in a count, as every messenger's source keeps it", () => {
  it("is one stretch of the place, from the earliest message to the latest by the messenger's own order, and says of a message whether it lies in it", () => {
    const kept = new Map<string, string>();
    toldTo(kept, "ops", ["30", "9", "100", "50"]);
    expect([...kept]).toEqual([["told:ops", "9-100"]]);
    const spans = toldOf(kept, "ops");
    expect(["8", "9", "10", "99", "100", "101"].filter((one) => toldIn(spans, one))).toEqual([
      "9",
      "10",
      "99",
      "100",
    ]);
    // Another place was told of nothing.
    expect(toldOf(kept, "dev")).toEqual([]);
  });

  it("keeps stretches apart in their order, and joins those that meet, whichever came first", () => {
    expect(after(["40", "50"], ["9", "20"])).toBe("9-20,40-50");
    expect(after(["9", "20"], ["12", "15"])).toBe("9-20");
    expect(after(["12", "15"], ["9", "20"])).toBe("9-20");
    expect(after(["9", "20"], ["15", "30"])).toBe("9-30");
    expect(after(["9", "20"], ["20", "30"])).toBe("9-30");
    expect(after(["9", "20"], ["21", "30"])).toBe("9-20,21-30");
    // One that reaches over two makes one of the three.
    expect(after(["9", "20"], ["40", "50"], ["18", "45"])).toBe("9-50");
  });

  it("keeps four stretches at the most: past them the two oldest become one, with what lies between them", () => {
    const four = [["9"], ["20"], ["30"], ["40"]];
    expect(TOLD_SPANS).toBe(4);
    expect(after(...four)).toBe("9-9,20-20,30-30,40-40");
    expect(after(...four, ["50"])).toBe("9-20,30-30,40-40,50-50");
    // By when they were written, and not by when they were told of.
    expect(after(...four, ["5"])).toBe("5-9,20-20,30-30,40-40");
  });

  it("keeps nothing of what is no message and of what is no place, and what was kept before stays", () => {
    expect(after(["x", "9", "", "20-30"])).toBe("9-9");
    expect(after(["9"], ["x"], [])).toBe("9-9");
    const kept = new Map<string, string>();
    toldTo(kept, "No place", ["9"]);
    expect(kept.size).toBe(0);
  });

  it("takes a stretch that ends after now, by more than two clocks may be apart, for none: it would count every message still to come as told", () => {
    const now = 1000 * HOUR;
    for (const [value, fits] of [
      ["9-1000", true],
      // A day is what a messenger's clock may be ahead of the machine's.
      ["9-1024", true],
      ["9-1025", false],
      ["0-999999", false],
      ["9-20,30-1025", false],
      ["1025-1030", false],
    ] as const) {
      expect(toldFits(value, now), value).toBe(fits);
      // A host with no clock of its own has the shape alone to go by.
      expect(toldFits(value), value).toBe(true);
    }
  });

  it("reads a value that is none of its own as nothing: anything but one to four stretches, each from the earlier message to the later", () => {
    const good = ["9-10", "9-9", "9-10,20-30,40-50,60-70"];
    const none = [
      "",
      "woke",
      "9",
      "10-9",
      "9-10-11",
      "9-10,",
      "9-10,x-30",
      "9-x",
      "9-10,20-30,40-50,60-70,80-90",
    ];
    for (const value of [...good, ...none]) {
      expect(toldFits(value), value).toBe(good.includes(value));
      const spans = toldOf(new Map([[toldAs("ops"), value]]), "ops");
      expect(spans.map((span) => span.join("-")).join(","), value).toBe(
        good.includes(value) ? value : "",
      );
    }
    // What is told of a place after such a value stands alone.
    const kept = new Map([[toldAs("ops"), "10-9"]]);
    toldTo(kept, "ops", ["30"]);
    expect(kept.get(toldAs("ops"))).toBe("30-30");
  });

  it("is marked too while a gap is read, and read from the mark once two thousand names were kept after it", () => {
    const busy = (kept: Map<string, string>): void => {
      for (let one = 0; one < MAX_KEPT; one += 1) {
        keep(kept, `carried:${one}`, "woke", (name) => name === KEPT_BEHIND || /^late:/.test(name));
      }
    };
    for (const behind of [true, false]) {
      const kept = new Map<string, string>(behind ? [[KEPT_BEHIND, "1"]] : []);
      toldTo(kept, "ops", ["9", "20"]);
      busy(kept);
      expect(kept.has(toldAs("ops"))).toBe(false);
      expect(toldOf(kept, "ops")).toEqual(behind ? [["9", "20"]] : []);
      // What is told of the place next is kept beside what the mark says.
      toldTo(kept, "ops", ["40"]);
      expect(kept.get(toldAs("ops"))).toBe(behind ? "9-20,40-40" : "40-40");
    }
  });
});
