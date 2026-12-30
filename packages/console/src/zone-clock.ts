// What a zone's clock says, and the moment it says it: the arithmetic of the wakes an agent
// account keeps, which the command counts for one to come (ADR-0218) and the console for one
// that comes again (ADR-0397). Pure, and by the runtime's own knowledge of the zones.

/**
 * What a zone's clock says at a moment, the year down to the minute, as the milliseconds of a
 * clock that knows no zone: two of them are apart by what the zone's clock says between them.
 * In the machine's own zone where the zone names none.
 */
export function wallClockIn(zone: string | undefined, at: Date): number {
  const shape = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  } as const;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      ...shape,
      ...(zone === undefined ? {} : { timeZone: zone }),
    }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", shape).formatToParts(at);
  }
  const of = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"));
}

/**
 * The moment a zone's clock says an hour and a minute on a day (ADR-0218), the minutes counted
 * from the day's midnight. The zone's clock is ahead of the world's by so much about then, read
 * twice, since the first reading may lie across a night the clock is put forward or back. An
 * hour the clock skips that day is no hour of it: the moment is then the later of the two, just
 * past the hour that is not there, whichever side of the world's clock the zone is on.
 */
export function momentOn(day: string, minutes: number, zone: string | undefined): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const asked = Date.UTC(year, month - 1, date, 0, minutes);
  const ahead = (at: number): number => wallClockIn(zone, new Date(at)) - at;
  const first = asked - ahead(asked);
  const second = asked - ahead(first);
  return new Date(wallClockIn(zone, new Date(second)) === asked ? second : Math.max(first, second));
}
