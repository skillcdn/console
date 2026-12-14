import { describe, expect, it } from "vitest";
import { signInToTell } from "./agent-runners.js";

const NOW = new Date("2026-12-14T03:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number): string => new Date(NOW.getTime() + days * DAY).toISOString();

describe("whether whom an agent account reports to is told that its sign-in ends (ADR-0261)", () => {
  it("tells once the end is ahead and within three days, and neither before nor after", () => {
    expect(signInToTell(at(3.5), null, NOW)).toBe(false);
    expect(signInToTell(at(3), null, NOW)).toBe(true);
    expect(signInToTell(at(0.1), null, NOW)).toBe(true);
    expect(signInToTell(at(0), null, NOW)).toBe(false);
    expect(signInToTell(at(-2), null, NOW)).toBe(false);
    expect(signInToTell("soon", null, NOW)).toBe(false);
  });

  it("tells once for an end, one less than a day from it being the same, and once a day at the most", () => {
    // Told of this end: not again, however long ago.
    expect(signInToTell(at(1), { end: at(1), at: at(-2) }, NOW)).toBe(false);
    expect(signInToTell(at(1), { end: at(1.9), at: at(-2) }, NOW)).toBe(false);
    // Another end, a day or more from the one told: again, once a day has gone by.
    expect(signInToTell(at(2.5), { end: at(-5), at: at(-6) }, NOW)).toBe(true);
    expect(signInToTell(at(2.5), { end: at(0.5), at: at(-0.5) }, NOW)).toBe(false);
    expect(signInToTell(at(2.5), { end: at(0.5), at: at(-1) }, NOW)).toBe(true);
    // What was kept and does not read tells nobody again.
    expect(signInToTell(at(2.5), { end: "soon", at: "then" }, NOW)).toBe(false);
  });
});
