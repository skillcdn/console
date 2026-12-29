import { describe, expect, it } from "vitest";
import { keptAsJson } from "./kept-as-json.js";

describe("what the database keeps as jsonb", () => {
  it("is any JSON, and none with U+0000 or half of a character in a text or a name of it", () => {
    for (const value of [null, 7, "a", "\\u0000", "\u{1F600}", { a: ["b", { c: "d\n" }] }, []]) {
      expect(keptAsJson(value), JSON.stringify(value)).toBe(true);
    }
    for (const value of [
      "a\u0000",
      "\uD83D",
      { a: ["b", { c: "\u0000" }] },
      { "a\u0000": 1 },
      { a: { "\uDE00": null } },
    ]) {
      expect(keptAsJson(value), JSON.stringify(value)).toBe(false);
    }
  });
});
