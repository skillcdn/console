import { describe, expect, it } from "vitest";
import { Told } from "./told.js";

describe("what a board was told of its plugins", () => {
  it("is a failure once, and again only of another", () => {
    const told = new Told();
    expect(told.first("north evil", "it did not load")).toBe(true);
    expect(told.first("north evil", "it did not load")).toBe(false);
    expect(told.first("south evil", "it did not load")).toBe(true);
    expect(told.first("north hello", "it did not load")).toBe(true);
    expect(told.first("north evil", "its schema is not there")).toBe(true);
    expect(told.first("north evil", "it did not load")).toBe(true);
  });

  it("is that it works again once, and of none that nothing was told of", () => {
    const told = new Told();
    expect(told.over("north evil")).toBe(false);
    told.first("north evil", "it did not load");
    expect(told.over("south evil")).toBe(false);
    expect(told.over("north evil")).toBe(true);
    expect(told.over("north evil")).toBe(false);
    expect(told.first("north evil", "it did not load")).toBe(true);
  });

  it("is an end once an hour for each reason, of each plugin by itself", () => {
    const told = new Told();
    const at = Date.parse("2026-11-14T09:00:00.000Z");
    expect(told.endDue("north evil", "memory", at)).toBe(true);
    // Asked is not told: what could not be written is due still.
    expect(told.endDue("north evil", "memory", at)).toBe(true);
    told.endTold("north evil", "memory", at);
    expect(told.endDue("north evil", "memory", at + 60 * 60_000 - 1)).toBe(false);
    expect(told.endDue("north evil", "time", at)).toBe(true);
    expect(told.endDue("south evil", "memory", at)).toBe(true);
    expect(told.endDue("north evil", "memory", at + 60 * 60_000)).toBe(true);
  });
});
