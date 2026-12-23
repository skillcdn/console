import { describe, expect, it } from "vitest";
import { firstNotedAfter, type NotedMeanwhile, noteMeanwhile } from "./messenger-gather.js";

// What every source that gathers remembers of what is noted while a hand-over reads (ADR-0216).

describe("what a source notes while a hand-over reads a conversation", () => {
  /** Messages named by their moments, as a messenger's ids order them. */
  const inTime = (one: string, other: string): number => Number(one) - Number(other);
  const reading = (...conversations: readonly string[]): NotedMeanwhile =>
    new Map(conversations.map((conversation) => [conversation, []]));

  it("remembers what is noted in a conversation that is read at this moment, and nothing of any other", () => {
    const meanwhile = reading("ops");
    noteMeanwhile(meanwhile, "ops", "30");
    noteMeanwhile(meanwhile, "dev", "31");
    noteMeanwhile(meanwhile, "ops", "32");
    expect(Object.fromEntries(meanwhile)).toEqual({ ops: ["30", "32"] });
  });

  it("answers the first message noted after what was read, in whatever order they were noted", () => {
    const meanwhile = reading("ops", "dev");
    for (const message of ["40", "20", "30", "50"]) {
      noteMeanwhile(meanwhile, "ops", message);
    }
    // None of them was read, some were, and all were.
    expect(firstNotedAfter(meanwhile, "ops", "10", inTime)).toBe("20");
    expect(firstNotedAfter(meanwhile, "ops", "30", inTime)).toBe("40");
    expect(firstNotedAfter(meanwhile, "ops", "50", inTime)).toBeUndefined();
    // Nothing was noted meanwhile, or the conversation was not read: nothing waits on.
    expect(firstNotedAfter(meanwhile, "dev", "10", inTime)).toBeUndefined();
    expect(firstNotedAfter(meanwhile, "late", "10", inTime)).toBeUndefined();
    // What was asked changes nothing of what is remembered.
    expect(meanwhile.get("ops")).toEqual(["40", "20", "30", "50"]);
  });

  it("holds what it remembers of a conversation to a bound, the latest in the last one's place", () => {
    const meanwhile = reading("ops");
    for (let nth = 1; nth <= 500; nth += 1) {
      noteMeanwhile(meanwhile, "ops", String(nth));
    }
    const noted = meanwhile.get("ops") ?? [];
    expect(noted).toHaveLength(50);
    expect(noted.slice(0, 49)).toEqual(Array.from({ length: 49 }, (_, nth) => String(nth + 1)));
    expect(noted.at(-1)).toBe("500");
    // Past what was remembered one by one, the conversation waits on from the latest.
    expect(firstNotedAfter(meanwhile, "ops", "100", inTime)).toBe("500");
  });
});
