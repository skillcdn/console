import type { RestRhythm } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { againLine, nextTime, passedLine, stoodLine, timesCome, zoneOf } from "./comes-again.js";

const SEOUL = "Asia/Seoul";
const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

/** The next times of a rhythm after a moment. */
function times(every: RestRhythm, zone: string, after: string, count: number): string[] {
  const found: string[] = [];
  let at = new Date(after);
  for (let index = 0; index < count; index += 1) {
    at = nextTime(every, zone, at);
    found.push(at.toISOString().slice(0, 16));
  }
  return found;
}

describe("when a wake that comes again is due (ADR-0397)", () => {
  it("is every day at the hour of the workspace's clock, today's where that is to come", () => {
    expect(times({ at: "09:00" }, SEOUL, "2026-12-29T23:59:00Z", 2)).toEqual([
      "2026-12-30T00:00",
      "2026-12-31T00:00",
    ]);
    // At the moment itself, the next is tomorrow's.
    expect(times({ at: "09:00" }, SEOUL, "2026-12-30T00:00:00Z", 1)).toEqual(["2026-12-31T00:00"]);
  });

  it("is on the days named, by the workspace's day and not the world's", () => {
    // Monday the fourth of January 2027 begins in Seoul on Sunday afternoon of the world's clock.
    expect(
      times({ days: ["monday", "thursday"], at: "08:00" }, SEOUL, "2026-12-31T12:00:00Z", 3),
    ).toEqual(["2027-01-03T23:00", "2027-01-06T23:00", "2027-01-10T23:00"]);
  });

  it("is on a day of the month, or on its last where it has no such day", () => {
    expect(times({ monthDay: 31, at: "10:00" }, "UTC", "2027-01-31T10:00:00Z", 4)).toEqual([
      "2027-02-28T10:00",
      "2027-03-31T10:00",
      "2027-04-30T10:00",
      "2027-05-31T10:00",
    ]);
    expect(times({ monthDay: 1, at: "10:00" }, "UTC", "2027-01-01T10:00:00Z", 1)).toEqual([
      "2027-02-01T10:00",
    ]);
  });

  it("stays at its hour through the nights the clock is put forward and back", () => {
    expect(times({ at: "09:00" }, BERLIN, "2027-03-27T09:00:00Z", 2)).toEqual([
      "2027-03-28T07:00",
      "2027-03-29T07:00",
    ]);
    expect(times({ at: "09:00" }, BERLIN, "2027-10-30T09:00:00Z", 2)).toEqual([
      "2027-10-31T08:00",
      "2027-11-01T08:00",
    ]);
  });

  it.each([
    // An hour that is not there that night comes once, just past it; one that is there twice, once.
    [
      "skipped, east of the world's clock",
      BERLIN,
      "2027-03-27T12:00:00Z",
      ["2027-03-28T01:30", "2027-03-29T00:30"],
    ],
    [
      "skipped, west of it",
      NEW_YORK,
      "2027-03-13T12:00:00Z",
      ["2027-03-14T07:30", "2027-03-15T06:30"],
    ],
    ["said twice, east", BERLIN, "2027-10-30T12:00:00Z", ["2027-10-31T01:30", "2027-11-01T01:30"]],
  ])("comes once on a night its hour is %s", (_name, zone, after, expected) => {
    expect(times({ at: "02:30" }, zone, after, 2)).toEqual(expected);
  });

  it("is so many hours on, whatever the clock does", () => {
    expect(times({ hours: 4 }, BERLIN, "2027-03-27T22:00:00Z", 2)).toEqual([
      "2027-03-28T02:00",
      "2027-03-28T06:00",
    ]);
  });

  it("counts how often it came while nobody raised it, and the first time still to come", () => {
    const due = new Date("2026-12-26T00:00:00Z");
    const now = new Date("2026-12-29T05:00:00Z");
    expect(timesCome({ at: "09:00" }, SEOUL, due, now)).toEqual({
      times: 4,
      next: new Date("2026-12-30T00:00:00Z"),
    });
    expect(timesCome({ at: "09:00" }, SEOUL, due, due).times).toBe(1);
    expect(timesCome({ hours: 5 }, SEOUL, due, now)).toEqual({
      times: 16,
      next: new Date("2026-12-29T08:00:00Z"),
    });
    // Years of it are not counted out: the next time is right all the same.
    expect(timesCome({ at: "09:00" }, SEOUL, new Date("2016-12-26T00:00:00Z"), now)).toEqual({
      times: 1000,
      next: new Date("2026-12-30T00:00:00Z"),
    });
  });

  it("is counted by the hour everyone shares where the zone is none or unknown", () => {
    expect([zoneOf(null), zoneOf("Not/AZone"), zoneOf(SEOUL)]).toEqual(["UTC", "UTC", SEOUL]);
  });
});

describe("the console's line under the words of a wake that comes again (ADR-0397)", () => {
  const wake = { key: "morning-report", every: { at: "09:00" }, zone: SEOUL };
  const at = new Date("2026-12-29T00:00:00Z");

  it("says that it comes again and what ends it, and of the last time what is known", () => {
    expect(againLine(wake)).toBe(
      "(The console raises this by itself every day at 09:00: keep no wake for the next time. To end it: console agent wake me --cancel --key morning-report)",
    );
    expect(againLine({ ...wake, last: { at, how: "completed" } })).toContain(
      "next time. Last time: 2026-12-29 09:00, its turn completed. To end it",
    );
    expect(againLine({ ...wake, last: { at, how: "ended" } })).toContain(
      "Last time: 2026-12-29 09:00, its turn was cut off: see what of it is still to do. To",
    );
    expect(againLine({ ...wake, last: { at, how: undefined } })).toContain(
      "Last time: 2026-12-29 09:00. To end it",
    );
  });

  it("says of the one before how many times it stood for", () => {
    expect(stoodLine({ times: 1, since: at, zone: SEOUL })).toBe(
      "(The last one waited for you, and stood for the time that came meanwhile too, 2026-12-29 09:00.)",
    );
    expect(stoodLine({ times: 3, since: at, zone: SEOUL })).toBe(
      "(The last one waited for you, and stood for the 3 times that came meanwhile too, from 2026-12-29 09:00 on.)",
    );
  });

  it("says how often it came while it waited", () => {
    expect(passedLine("while this waited", { times: 1, since: at, zone: SEOUL })).toBe(
      "(It came once more while this waited, 2026-12-29 09:00: this one wake is for that time too.)",
    );
    expect(passedLine("before the console raised it", { times: 3, since: at, zone: SEOUL })).toBe(
      "(It came 3 more times before the console raised it, from 2026-12-29 09:00 on: this one wake is for them too.)",
    );
  });
});
