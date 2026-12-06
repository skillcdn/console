import { describe, expect, it } from "vitest";
import type { RestCategory } from "./api.js";
import { withCategory } from "./data.js";

const category = (key: string, name: string): RestCategory => ({
  key,
  name,
  color: "blue",
  createdAt: "2026-10-09T10:00:00.000Z",
  updatedAt: "2026-10-09T10:00:00.000Z",
});

describe("the categories once one was made or changed, where they could not be read again", () => {
  it("hold the one the console answered, in its place by name, as the console orders them", () => {
    const design = category("design", "Design");
    const ops = category("ops", "operations");
    const read = [design, ops];
    // A new one stands among them by its name, whatever its case.
    expect(withCategory(read, category("eng", "Engineering")).map((one) => one.key)).toEqual([
      "design",
      "eng",
      "ops",
    ]);
    // One changed stands once, in the place its new name gives it.
    expect(withCategory(read, category("design", "Writing")).map((one) => one.name)).toEqual([
      "operations",
      "Writing",
    ]);
    // Two of one name are ordered by their keys.
    expect(withCategory(read, category("a-design", "design")).map((one) => one.key)).toEqual([
      "a-design",
      "design",
      "ops",
    ]);
    expect(withCategory([], design)).toEqual([design]);
  });
});
