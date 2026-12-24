import { describe, expect, it } from "vitest";
import {
  firstNotedAfter,
  gatherCount,
  MAX_GATHER_PASSING,
  type NotedMeanwhile,
  noteMeanwhile,
} from "./messenger-gather.js";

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
    // Nothing was read at all, of a conversation refused: the first of them all.
    expect(firstNotedAfter(meanwhile, "ops", undefined, inTime)).toBe("20");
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

describe("for how many hand-overs in a row a conversation's read was answered by what may last", () => {
  const times = (kept: object, conversation: string, many: number): boolean[] =>
    Array.from({ length: many }, () => gatherCount(kept).passing(conversation));

  it("says it at the fourth, and at each after it until the count begins anew", () => {
    const kept = new Map<string, string>();
    expect(MAX_GATHER_PASSING).toBe(4);
    expect(times(kept, "ops", 5)).toEqual([false, false, false, true, true]);
    gatherCount(kept).anew("ops");
    expect(times(kept, "ops", 4)).toEqual([false, false, false, true]);
  });

  it("counts each conversation by itself, and each by what its source keeps", () => {
    const slack = new Map<string, string>();
    const discord = new Map<string, string>();
    times(slack, "ops", 3);
    times(slack, "dev", 2);
    times(discord, "ops", 1);
    gatherCount(slack).anew("dev");
    expect(gatherCount(slack).passing("ops")).toBe(true);
    expect(times(slack, "dev", 3)).toEqual([false, false, false]);
    expect(times(discord, "ops", 3)).toEqual([false, false, true]);
    // Nothing of a count is among what the source keeps.
    expect(slack.size + discord.size).toBe(0);
  });

  it("remembers two hundred of them, the latest counted", () => {
    const kept = new Map<string, string>();
    for (let nth = 0; nth < 200; nth += 1) {
      times(kept, String(nth), 3);
    }
    // The first is counted again and is the latest; one more has the second let go.
    expect(gatherCount(kept).passing("0")).toBe(true);
    times(kept, "one more", 1);
    expect(gatherCount(kept).passing("2")).toBe(true);
    expect(gatherCount(kept).passing("0")).toBe(true);
    expect(gatherCount(kept).passing("1")).toBe(false);
  });
});
