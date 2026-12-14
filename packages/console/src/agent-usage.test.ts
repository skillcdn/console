import { describe, expect, it } from "vitest";
import {
  USAGE_NEAR,
  usageDrawnOn,
  usageLimitWindow,
  usageNear,
  usageSaidTogether,
  usageStanding,
  usageWindowName,
  usageWindowOf,
  usedHundredths,
} from "./agent-usage.js";

// How the pages and the command read what an agent account's product said of its allowance
// (ADR-0156): which windows still stand, and how a share is said.

const NOW = Date.parse("2026-11-24T03:00:00.000Z");

describe("the windows of an allowance that still stand", () => {
  it("leaves out a window whose reset has passed, and keeps one that names none", () => {
    const usage = [
      { name: "5-hour", resetsAt: "2026-11-24T02:59:59.000Z" },
      { name: "weekly", resetsAt: "2026-11-27T05:00:00.000Z" },
      { name: "primary", resetsAt: null },
      { name: "now", resetsAt: "2026-11-24T03:00:00.000Z" },
    ];
    expect(usageStanding(usage, NOW).map((window) => window.name)).toEqual(["weekly", "primary"]);
    expect(usageStanding(undefined, NOW)).toEqual([]);
    expect(usageStanding(null, NOW)).toEqual([]);
    expect(usageStanding([], NOW)).toEqual([]);
  });

  it("keeps a window whose moment does not read: what a console answers is shown as it came", () => {
    expect(usageStanding([{ name: "weekly", resetsAt: "later" }], NOW)).toHaveLength(1);
    expect(usageStanding([{ name: "primary", resetsAt: null, at: "once" }], NOW)).toHaveLength(1);
  });

  it("leaves out a window that names no reset once it was said longer ago than any window lasts", () => {
    const said = (at: string) => ({ name: "primary", resetsAt: null, at });
    expect(usageStanding([said("2026-11-16T03:00:00.000Z")], NOW)).toHaveLength(1);
    expect(usageStanding([said("2026-11-16T02:59:59.999Z")], NOW)).toEqual([]);
    // One that resets stands until its reset, however long ago it was said.
    expect(
      usageStanding(
        [{ name: "weekly", resetsAt: "2026-11-27T05:00:00.000Z", at: "2026-10-01T00:00:00.000Z" }],
        NOW,
      ),
    ).toHaveLength(1);
  });

  it("expects no window: a plan with no short window shows the week and its model's alone", () => {
    const usage = [
      { name: "weekly", resetsAt: "2026-11-27T05:00:00.000Z" },
      { name: "weekly fable", resetsAt: "2026-11-27T05:00:00.000Z" },
    ];
    expect(usageStanding(usage, NOW).map((window) => window.name)).toEqual([
      "weekly",
      "weekly fable",
    ]);
  });
});

describe("the order of the windows", () => {
  const order = (...names: readonly string[]) =>
    usageStanding(
      names.map((name) => ({ name, resetsAt: null })),
      NOW,
    ).map((window) => window.name);

  it("is the short window, the week, then the week of a model, however they were said", () => {
    const shown = ["5-hour", "weekly", "weekly fable"];
    expect(order("5-hour", "weekly", "weekly fable")).toEqual(shown);
    // The short window reset, and was said again after those that did not.
    expect(order("weekly", "weekly fable", "5-hour")).toEqual(shown);
    expect(order("weekly fable", "5-hour", "weekly")).toEqual(shown);
    expect(order("weekly fable", "weekly")).toEqual(["weekly", "weekly fable"]);
  });

  it("is by how long a window lasts, the plan's own before those of a part of it", () => {
    expect(order("30-day", "weekly", "90-minute", "1-day", "5-hour")).toEqual([
      "90-minute",
      "5-hour",
      "1-day",
      "weekly",
      "30-day",
    ]);
    expect(order("weekly spark", "weekly", "5-hour spark", "5-hour")).toEqual([
      "5-hour",
      "weekly",
      "5-hour spark",
      "weekly spark",
    ]);
    // Two of one length, by their names: the week of one model and that of another.
    expect(order("weekly opus", "weekly fable")).toEqual(["weekly fable", "weekly opus"]);
  });

  it("puts a window whose name says no length last, and reads a name as data", () => {
    expect(order("secondary", "primary", "weekly")).toEqual(["weekly", "primary", "secondary"]);
    expect(order("constructor", "-hour", "5-hours", "", "1-hour")).toEqual([
      "1-hour",
      "",
      "-hour",
      "5-hours",
      "constructor",
    ]);
    // What was handed in is left as it was.
    const given = [
      { name: "weekly", resetsAt: null },
      { name: "5-hour", resetsAt: null },
    ];
    usageStanding(given, NOW);
    expect(given.map((window) => window.name)).toEqual(["weekly", "5-hour"]);
  });
});

describe("when the windows were said", () => {
  const at = (iso: string) => ({ at: iso });

  it("is one moment where the product said them together, the latest of them", () => {
    expect(usageSaidTogether([at("2026-11-24T02:58:00.000Z")])).toBe("2026-11-24T02:58:00.000Z");
    expect(
      usageSaidTogether([at("2026-11-24T02:58:00.000Z"), at("2026-11-24T02:58:40.000Z")]),
    ).toBe("2026-11-24T02:58:40.000Z");
    expect(
      usageSaidTogether([at("2026-11-24T02:59:00.000Z"), at("2026-11-24T02:58:00.000Z")]),
    ).toBe("2026-11-24T02:59:00.000Z");
  });

  it("is no one moment where a window was kept from before: each then says its own", () => {
    expect(
      usageSaidTogether([at("2026-11-24T02:58:00.000Z"), at("2026-11-21T02:58:00.000Z")]),
    ).toBeUndefined();
    expect(
      usageSaidTogether([at("2026-11-24T02:58:00.000Z"), at("2026-11-24T02:59:00.001Z")]),
    ).toBeUndefined();
    // Nor where there is none, or a moment does not read.
    expect(usageSaidTogether([])).toBeUndefined();
    expect(usageSaidTogether([at("2026-11-24T02:58:00.000Z"), at("lately")])).toBeUndefined();
  });
});

describe("a share of a window", () => {
  it("is said in whole hundredths, never more than was said", () => {
    expect(usedHundredths(0)).toBe(0);
    expect(usedHundredths(0.42)).toBe(42);
    expect(usedHundredths(0.899)).toBe(89);
    expect(usedHundredths(0.29)).toBe(29);
    expect(usedHundredths(1)).toBe(100);
    // What a console answers is read as a number and held to the range all the same.
    expect(usedHundredths(1.7)).toBe(100);
    expect(usedHundredths(-0.2)).toBe(0);
  });

  it("is near its limit from the first mark on, or where the product itself says so", () => {
    expect(USAGE_NEAR).toBe(0.8);
    expect(usageNear({ used: 0.79 })).toBe(false);
    expect(usageNear({ used: 0.8 })).toBe(true);
    expect(usageNear({ used: null })).toBe(false);
    expect(usageNear({ used: null, near: true })).toBe(true);
    expect(usageNear({ used: 0.1, near: true })).toBe(true);
  });
});

describe("the window a usage limit stands in (ADR-0232)", () => {
  const SHORT = { name: "5-hour", used: 1, resetsAt: "2026-11-24T06:00:00.000Z" };
  const WEEK = { name: "weekly", used: 0.64, resetsAt: "2026-11-27T05:00:00.000Z" };
  const MODEL = { name: "weekly fable", used: 1, resetsAt: "2026-11-27T05:00:00.000Z" };

  it("is the window that resets when the limit ends, whatever the others say", () => {
    expect(usageLimitWindow([WEEK, SHORT], SHORT.resetsAt)).toBe("5-hour");
    // The week refuses at the reset of the short window: its own end names it, used up or not.
    expect(usageLimitWindow([SHORT, WEEK], WEEK.resetsAt)).toBe("weekly");
    // A runner of another clock, or a moment rounded: within a minute is the one moment.
    const short = { ...SHORT, used: 0.97 };
    expect(usageLimitWindow([WEEK, short], "2026-11-24T06:00:42.000Z")).toBe("5-hour");
    expect(usageLimitWindow([WEEK, short], "2026-11-24T06:01:30.000Z")).toBeUndefined();
  });

  it("is the one window used up where the limit names no end, or several end with it", () => {
    expect(usageLimitWindow([WEEK, SHORT], null)).toBe("5-hour");
    expect(usageLimitWindow([WEEK, SHORT], undefined)).toBe("5-hour");
    expect(usageLimitWindow([WEEK, MODEL], WEEK.resetsAt)).toBe("weekly fable");
    expect(usageLimitWindow([WEEK, SHORT], "not a moment")).toBe("5-hour");
  });

  it("names none where the product did not say which, and guesses none between two", () => {
    // A product that says nothing of its windows: Codex, a product over acp.
    expect(usageLimitWindow(undefined, SHORT.resetsAt)).toBeUndefined();
    expect(usageLimitWindow(null, null)).toBeUndefined();
    expect(usageLimitWindow([], SHORT.resetsAt)).toBeUndefined();
    // Nothing ends then and nothing is used up: the windows said are of before the limit.
    expect(
      usageLimitWindow([{ ...SHORT, used: 0.97 }, WEEK], "2026-11-25T00:00:00.000Z"),
    ).toBeUndefined();
    // Two used up and no end, or two that end then and both used up: not one window.
    expect(usageLimitWindow([SHORT, MODEL], null)).toBeUndefined();
    expect(usageLimitWindow([{ ...WEEK, used: 1 }, MODEL], WEEK.resetsAt)).toBeUndefined();
    // A share the product did not say is not used up.
    expect(usageLimitWindow([{ ...SHORT, used: null }], null)).toBeUndefined();
  });
});

describe("a window by the words a person has for it (ADR-0156)", () => {
  const words = {
    windows: { "5-hour": "5 hours", weekly: "Week" },
    windowOf: (window: string, of: string) => `${window} (${of})`,
  };
  it("says the plan's two by the pack's words, a part of the allowance beside its window, and the rest as it came", () => {
    expect(usageWindowName(words, "5-hour")).toBe("5 hours");
    expect(usageWindowName(words, "weekly fable")).toBe("Week (Fable)");
    expect(usageWindowName(words, "primary")).toBe("primary");
    expect(usageWindowName(words, "constructor")).toBe("constructor");
  });
});

describe("the windows the model an account runs with draws on (ADR-0262)", () => {
  it("says what a window of a part of the allowance is of, and nothing for the plan's own", () => {
    expect(usageWindowOf("weekly fable")).toBe("fable");
    expect(usageWindowOf("5-hour opus")).toBe("opus");
    expect(usageWindowOf("weekly")).toBeUndefined();
    expect(usageWindowOf("5-hour")).toBeUndefined();
    // A name that is no window with a part after it is what a runner sent: no part is read into it.
    expect(usageWindowOf("credits left")).toBeUndefined();
    expect(usageWindowOf("weekly ")).toBeUndefined();
  });

  it("counts the plan's own windows always, and a part's only for a model that names it", () => {
    const drawn = (name: string, model: string | null | undefined) => usageDrawnOn({ name }, model);
    expect(drawn("weekly", "claude-opus-5-5")).toBe(true);
    expect(drawn("5-hour", "claude-opus-5-5")).toBe(true);
    expect(drawn("weekly fable", "claude-fable-5-2")).toBe(true);
    expect(drawn("weekly fable", "Fable[1m]")).toBe(true);
    expect(drawn("weekly opus", "opus")).toBe(true);
    expect(drawn("weekly fable", "claude-opus-5-5")).toBe(false);
    // The part is a word of the model's name, and no letters within another word.
    expect(drawn("weekly fable", "claude-fabled-1")).toBe(false);
    // A model nobody said: every window counts, as before the rule.
    expect(drawn("weekly fable", null)).toBe(true);
    expect(drawn("weekly fable", undefined)).toBe(true);
    // A name that is no window of a part counts always, and so does a window with no name.
    expect(drawn("credits left", "claude-opus-5-5")).toBe(true);
    expect(usageDrawnOn({}, "claude-opus-5-5")).toBe(true);
  });
});
