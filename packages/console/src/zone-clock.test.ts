import { describe, expect, it } from "vitest";
import { momentOn, wallClockIn } from "./zone-clock.js";

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

describe("the moment a zone's clock says an hour on a day (ADR-0218)", () => {
  it.each<[name: string, day: string, minutes: number, zone: string, moment: string]>([
    ["an hour of a day like any other", "2026-11-20", 9 * 60, "Asia/Seoul", "2026-11-20T00:00Z"],
    ["the day the clock was put forward", "2027-03-28", 9 * 60, BERLIN, "2027-03-28T07:00Z"],
    ["the day it was put back", "2027-10-31", 9 * 60, BERLIN, "2027-10-31T08:00Z"],
    // Just past the hour that is not there, and never before it, east and west of the world's clock.
    ["an hour skipped, east", "2027-03-28", 2 * 60 + 30, BERLIN, "2027-03-28T01:30Z"],
    ["an hour skipped, west", "2027-03-14", 2 * 60 + 30, NEW_YORK, "2027-03-14T07:30Z"],
  ])("is right for %s", (_name, day, minutes, zone, moment) => {
    expect(momentOn(day, minutes, zone)).toEqual(new Date(moment));
  });

  it("is one of the two where the clock says the hour twice", () => {
    const at = momentOn("2027-10-31", 2 * 60 + 30, BERLIN);
    expect(new Date(wallClockIn(BERLIN, at)).toISOString()).toBe("2027-10-31T02:30:00.000Z");
  });
});
