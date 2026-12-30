import {
  everyWords,
  momentOn,
  type RestRhythm,
  WAKE_DAYS,
  type WakeEnd,
  wallClockIn,
} from "@skillcdn/console/api";

// When a wake that comes again is due (ADR-0397), and the line the console sets under its words.
// The workspace's clock decides, as it does when a briefing is due: through a night it is put
// forward or back the hour stays the hour, and a month without the day named has its last instead.

const HOUR_MS = 60 * 60_000;
/** The most times that are counted one by one: of an hour of the clock, nearly three years of days. */
const MOST_TIMES = 1000;
/** No two times of a rhythm by the clock are further apart than a month of this many days. */
const MOST_DAYS = 32;

/** The zone a wake is counted in: the workspace's, and the hour everyone shares where it is none or unknown. */
export function zoneOf(zone: string | null | undefined): string {
  if (zone !== null && zone !== undefined) {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: zone });
      return zone;
    } catch {
      // A zone this runtime does not know.
    }
  }
  return "UTC";
}

/** Whether a rhythm by the clock comes on a day. */
function comesOn(every: RestRhythm, day: Date): boolean {
  if (every.monthDay !== undefined) {
    const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
    return day.getUTCDate() === Math.min(every.monthDay, last);
  }
  const named = WAKE_DAYS[(day.getUTCDay() + 6) % 7];
  return every.days === undefined || (named !== undefined && every.days.includes(named));
}

/** The first time a rhythm comes after a moment, in a zone. */
export function nextTime(every: RestRhythm, zone: string, after: Date): Date {
  if (every.hours !== undefined) {
    return new Date(after.getTime() + every.hours * HOUR_MS);
  }
  const [hour = 0, minute = 0] = (every.at ?? "00:00").split(":").map(Number);
  const day = new Date(wallClockIn(zone, after));
  day.setUTCHours(0, 0, 0, 0);
  for (let ahead = 0; ahead <= MOST_DAYS; ahead += 1) {
    if (comesOn(every, day)) {
      const at = momentOn(day.toISOString().slice(0, 10), hour * 60 + minute, zone);
      if (at > after) {
        return at;
      }
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  throw new Error("a rhythm comes on no day");
}

/** How often a wake due at a moment has come by now, and the first time that is still to come. */
export function timesCome(
  every: RestRhythm,
  zone: string,
  due: Date,
  now: Date,
): { readonly times: number; readonly next: Date } {
  if (every.hours !== undefined) {
    const step = every.hours * HOUR_MS;
    const times = Math.floor((now.getTime() - due.getTime()) / step) + 1;
    return { times, next: new Date(due.getTime() + times * step) };
  }
  let times = 0;
  let next = due;
  while (next <= now && times < MOST_TIMES) {
    times += 1;
    next = nextTime(every, zone, next);
  }
  return { times, next: next > now ? next : nextTime(every, zone, now) };
}

/** A moment as the line says it, by the clock the wake goes by. */
const said = (zone: string, at: Date): string =>
  new Date(wallClockIn(zone, at)).toISOString().slice(0, 16).replace("T", " ");

/** What is said of the turn that took the last time, behind when that was. */
const LAST: Readonly<Record<WakeEnd, string>> = {
  waiting: "",
  completed: ", its turn completed",
  failed: ", its turn failed: see what of it is still to do",
  ended: ", its turn was cut off: see what of it is still to do",
  under_way: ", its turn is not over yet",
};

/**
 * The console's line under the words of a wake that comes again, read at each raising and so kept
 * short: that it comes again by itself and how often, when it was raised last and how the turn
 * that took it ended, as far as the console knows, and what takes it away.
 */
export function againLine(wake: {
  readonly key: string;
  readonly every: RestRhythm;
  readonly zone: string;
  readonly last?: { readonly at: Date; readonly how: WakeEnd | undefined } | undefined;
}): string {
  const last =
    wake.last === undefined
      ? ""
      : ` Last time: ${said(wake.zone, wake.last.at)}${wake.last.how === undefined ? "" : LAST[wake.last.how]}.`;
  return `(The console raises this by itself ${everyWords(wake.every)}: keep no wake for the next time.${last} To end it: console agent wake me --cancel --key ${wake.key})`;
}

/**
 * The line of the wake raised next, where more times came while the last one waited: a runner
 * that was connected had the last one's words already, and handed them over as it had them.
 */
export function stoodLine(passed: {
  readonly times: number;
  readonly since: Date;
  readonly zone: string;
}): string {
  return passed.times === 1
    ? `(The last one waited for you, and stood for the time that came meanwhile too, ${said(passed.zone, passed.since)}.)`
    : `(The last one waited for you, and stood for the ${passed.times} times that came meanwhile too, from ${said(passed.zone, passed.since)} on.)`;
}

/** The line behind it where more times came than the one wake: before it was raised, the console down say, or while it waits. */
export function passedLine(
  when: "before the console raised it" | "while this waited",
  passed: { readonly times: number; readonly since: Date; readonly zone: string },
): string {
  return passed.times === 1
    ? `(It came once more ${when}, ${said(passed.zone, passed.since)}: this one wake is for that time too.)`
    : `(It came ${passed.times} more times ${when}, from ${said(passed.zone, passed.since)} on: this one wake is for them too.)`;
}
