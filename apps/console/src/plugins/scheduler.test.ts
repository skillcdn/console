import { describe, expect, it } from "vitest";
import { nextRunAfter, nextRunAfterRun, nextTimeMoved } from "./scheduler.js";

describe("a job's next time, when the time zone changes", () => {
  it("moves where the next time written no longer falls at the job's time of day in the zone", () => {
    // Written for UTC at 03:00: in Seoul that is noon, and the job is computed again.
    const written = new Date("2026-11-03T03:00:00.000Z");
    expect(nextTimeMoved(written, "03:00", "UTC")).toBe(false);
    expect(nextTimeMoved(written, "03:00", "Asia/Seoul")).toBe(true);
    // A zone the runtime does not know is read as UTC.
    expect(nextTimeMoved(written, "03:00", "Nowhere/Land")).toBe(false);
    // A job with no time of day follows its period and never moves.
    expect(nextTimeMoved(written, null, "Asia/Seoul")).toBe(false);
  });

  it("finds the time of day across a clock change, at the zone's offset on the day itself", () => {
    // New York leaves daylight time on 2026-11-01: 02:00 the day after is 07:00Z, not 06:00Z.
    expect(
      nextRunAfter(new Date("2026-10-31T12:00:00.000Z"), "P1D", "02:00", "America/New_York"),
    ).toEqual(new Date("2026-11-01T07:00:00.000Z"));
  });

  it.each([
    // Berlin and New York put their clocks forward from two to three, Nuuk before midnight.
    ["Europe/Berlin", "02:30", "2027-03-28T01:30:00.000Z", "2027-03-29T00:30:00.000Z"],
    ["America/New_York", "02:30", "2027-03-14T07:30:00.000Z", "2027-03-15T06:30:00.000Z"],
    ["America/Nuuk", "23:30", "2027-03-28T01:30:00.000Z", "2027-03-29T00:30:00.000Z"],
  ])(
    "is just past an hour the clock of %s skips, once, and the day after at its hour",
    (zone, at, skipped, after) => {
      const time = new Date(skipped);
      const before = new Date(time.getTime() - 12 * 60 * 60_000);
      expect(nextRunAfter(before, "P1D", at, zone)).toEqual(time);
      expect(nextTimeMoved(time, at, zone)).toBe(false);
      expect(nextRunAfter(time, "P1D", at, zone)).toEqual(new Date(after));
    },
  );

  it.each([
    ["Europe/Berlin", "02:30", "2027-10-31T00:30:00.000Z"],
    ["America/New_York", "01:30", "2026-11-01T05:30:00.000Z"],
  ])("is one of the two times the clock of %s says an hour twice", (zone, at, first) => {
    const time = Date.parse(first);
    const hour = 60 * 60_000;
    // From wherever before it, and from between the two, it is the same one or the next day's.
    const next = [-12 * hour, -60_000, 60_000, 35 * 60_000, hour, hour + 60_000].map((from) =>
      nextRunAfter(new Date(time + from), "P1D", at, zone)?.getTime(),
    );
    const onTheDay = new Set(next.filter((one) => one !== undefined && one < time + 12 * hour));
    expect(onTheDay.size).toBe(1);
    expect(next.at(-1)).toBe(time + 25 * hour);
  });
});

describe("nextRunAfter", () => {
  it("adds the period where no time of day is named", () => {
    const from = new Date("2026-11-02T09:00:00.000Z");
    expect(nextRunAfter(from, "PT5M", null, "UTC")).toEqual(new Date("2026-11-02T09:05:00.000Z"));
    expect(nextRunAfter(from, "P1D", null, "Asia/Seoul")).toEqual(
      new Date("2026-11-03T09:00:00.000Z"),
    );
    expect(nextRunAfter(from, "nonsense", null, "UTC")).toBeUndefined();
  });

  it("finds the next time of day in the workspace's zone, stepping by whole days", () => {
    // 09:00Z is 18:00 in Seoul: 02:00 Seoul time comes next the following day, at 17:00Z.
    const from = new Date("2026-11-02T09:00:00.000Z");
    expect(nextRunAfter(from, "P1D", "02:00", "Asia/Seoul")).toEqual(
      new Date("2026-11-02T17:00:00.000Z"),
    );
    // 20:00 Seoul time is later the same day, at 11:00Z.
    expect(nextRunAfter(from, "P1D", "20:00", "Asia/Seoul")).toEqual(
      new Date("2026-11-02T11:00:00.000Z"),
    );
    // A weekly job at 06:00 UTC, seen after today's 06:00: one period on, at 06:00, then every seven days.
    expect(nextRunAfter(from, "P7D", "06:00", "UTC")).toEqual(new Date("2026-11-09T06:00:00.000Z"));
    expect(nextRunAfter(new Date("2026-11-03T06:00:00.000Z"), "P7D", "06:00", "UTC")).toEqual(
      new Date("2026-11-10T06:00:00.000Z"),
    );
    // A zone the runtime does not know is read as UTC.
    expect(nextRunAfter(from, "P1D", "10:00", "Nowhere/Land")).toEqual(
      new Date("2026-11-02T10:00:00.000Z"),
    );
  });
});

describe("nextRunAfterRun", () => {
  const due = new Date("2026-11-14T11:57:00.000Z");

  it("counts the period from the time the job was due, not from the end of its run", () => {
    // Run at the tick after it was due and ended a little later: still a period after `due`.
    expect(nextRunAfterRun(due, new Date("2026-11-14T11:57:40.000Z"), "PT1H", null, "UTC")).toEqual(
      new Date("2026-11-14T12:57:00.000Z"),
    );
    // A run that ended on the very time a period on is past it: the one after.
    expect(nextRunAfterRun(due, new Date("2026-11-14T12:57:00.000Z"), "PT1H", null, "UTC")).toEqual(
      new Date("2026-11-14T13:57:00.000Z"),
    );
  });

  it("skips the periods the console was away for, to the first time after the run", () => {
    expect(nextRunAfterRun(due, new Date("2026-11-14T16:20:00.000Z"), "PT1H", null, "UTC")).toEqual(
      new Date("2026-11-14T16:57:00.000Z"),
    );
  });

  it("is a period on where the run ended before the time it was due, as another process's clock has it", () => {
    expect(nextRunAfterRun(due, new Date("2026-11-14T11:56:59.000Z"), "PT1H", null, "UTC")).toEqual(
      new Date("2026-11-14T12:57:00.000Z"),
    );
  });

  it("finds the next time of day after the run where one is named", () => {
    expect(
      nextRunAfterRun(due, new Date("2026-11-14T11:57:40.000Z"), "P1D", "09:00", "Asia/Seoul"),
    ).toEqual(new Date("2026-11-15T00:00:00.000Z"));
    expect(nextRunAfterRun(due, due, "nonsense", null, "UTC")).toBeUndefined();
  });
});
