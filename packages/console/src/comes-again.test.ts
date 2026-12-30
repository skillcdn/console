import { describe, expect, it } from "vitest";
import { everyWords } from "./comes-again.js";
import type { RestRhythm } from "./schemas.js";

describe("how often a wake comes again, in words (ADR-0397)", () => {
  it.each<[every: RestRhythm, words: string]>([
    [{ at: "09:00" }, "every day at 09:00"],
    [
      {
        days: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
        at: "09:00",
      },
      "every day at 09:00",
    ],
    [
      { days: ["monday", "tuesday", "wednesday", "thursday", "friday"], at: "08:30" },
      "every weekday at 08:30",
    ],
    [{ days: ["monday"], at: "09:00" }, "every Monday at 09:00"],
    [{ days: ["thursday", "monday"], at: "09:00" }, "every Monday and Thursday at 09:00"],
    [
      { days: ["friday", "monday", "wednesday"], at: "09:00" },
      "every Monday, Wednesday and Friday at 09:00",
    ],
    [{ monthDay: 1, at: "10:00" }, "on day 1 of every month at 10:00"],
    [{ monthDay: 31, at: "10:00" }, "on day 31 of every month, or its last, at 10:00"],
    [{ hours: 1 }, "every hour"],
    [{ hours: 4 }, "every 4 hours"],
  ])("%j is %s", (every, words) => {
    expect(everyWords(every)).toBe(words);
  });
});
