import { describe, expect, it } from "vitest";
import type { RestRhythm } from "../schemas.js";
import { type RhythmFlags, rhythmOf } from "./comes-again.js";

const WORKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;

describe("how often a wake comes again, as the flags say it (ADR-0397)", () => {
  it.each<[given: RhythmFlags, every: RestRhythm]>([
    [{ every: "day", at: "09:00" }, { at: "09:00" }],
    [{ every: "Daily", at: "9:00" }, { at: "09:00" }],
    [
      { every: "weekday", at: "08:30" },
      { days: [...WORKDAYS], at: "08:30" },
    ],
    [
      { every: "monday", at: "09:00" },
      { days: ["monday"], at: "09:00" },
    ],
    [
      { every: "thu, mon", at: "09:00" },
      { days: ["monday", "thursday"], at: "09:00" },
    ],
    [
      { every: "month", on: "15", at: "10:00" },
      { monthDay: 15, at: "10:00" },
    ],
    [
      { every: "month", on: "31", at: "10:00" },
      { monthDay: 31, at: "10:00" },
    ],
    [{ every: "4h" }, { hours: 4 }],
    [{ every: "1 hour" }, { hours: 1 }],
    [{ every: "hour", at: "09:00" }, { hours: 1 }],
  ])("%j is read", (given, every) => {
    expect(rhythmOf(given)).toEqual({ every });
  });

  it.each<[given: RhythmFlags, says: string]>([
    [{ every: "10m" }, "The least is an hour (--every 1h)"],
    [{ every: "30" }, "a job of your runner looks"],
    [{ every: "week", at: "09:00" }, "--every monday --at 09:00"],
    [{ every: "day" }, "At which hour, by the workspace's clock? --every day --at 09:00"],
    [{ every: "month", on: "1" }, "--every month --on 1 --at 09:00"],
    [{ every: "month", at: "09:00" }, "Which day of the month, from 1 to 31?"],
    [{ every: "month", on: "tomorrow", at: "09:00" }, "Which day of the month, from 1 to 31?"],
    [{ every: "day", at: "25:00" }, "Not an hour and a minute, as 14:30: 25:00"],
    [{ every: "day", on: "monday", at: "09:00" }, "--every monday --at 09:00"],
    [{ every: "4h", in: "10" }, "say one of them"],
    [{ every: "900h" }, "Not a number of hours, from 1 to 744: 900h"],
    [
      { every: "0 9 * * *" },
      "Not how often a wake comes again: 0 9 * * *. Say --every day --at 09:00",
    ],
  ])("%j is answered with the form to type", (given, says) => {
    const found = rhythmOf(given);
    expect("problem" in found ? found.problem : found).toContain(says);
  });
});
