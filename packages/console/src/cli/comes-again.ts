import { MAX_WAKE_EVERY_HOURS } from "../limits.js";
import type { RestRhythm } from "../schemas.js";
import { WAKE_DAYS, type WakeDay } from "../vocabulary.js";

// How often a wake comes again, as `console agent wake me --every` says it (ADR-0397): read here,
// before the console is asked, and answered with the form to type where it is said otherwise.

/** The flags that say when a wake is raised. */
export interface RhythmFlags {
  readonly every: string;
  readonly at?: string | undefined;
  readonly on?: string | undefined;
  readonly in?: string | undefined;
}

const FORMS =
  "--every day --at 09:00, --every weekday --at 09:00, --every monday,thursday --at 09:00, --every month --on 15 --at 09:00, or --every 4h";

/** The days a word names, where it names any: whole or by their first three letters. */
function daysNamed(word: string): WakeDay[] | undefined {
  const days = word.split(/[\s,]+/).filter((day) => day.length > 0);
  const found = days.map((day) =>
    WAKE_DAYS.find((one) => day === one || day === `${one}s` || day === one.slice(0, 3)),
  );
  return found.length === 0 || found.includes(undefined)
    ? undefined
    : WAKE_DAYS.filter((day) => found.includes(day));
}

/**
 * The rhythm the flags say, or what is wrong with them in one sentence that shows the right form.
 * Of one that comes every so many hours, `--at` and `--on` say the first time, which is a moment
 * and no part of the rhythm.
 */
export function rhythmOf(
  given: RhythmFlags,
): { readonly every: RestRhythm } | { readonly problem: string } {
  const problem = (says: string) => ({ problem: says });
  const word = given.every.trim().toLowerCase();
  if (given.in !== undefined) {
    return problem(
      "--in is a wake that is raised once, and --every one that comes again: say one of them. So many hours apart is --every 4h.",
    );
  }
  const hours = /^(?:([0-9]+)\s*h(?:ours?|rs?)?|hour|hourly)$/.exec(word);
  if (hours !== null) {
    const count = Number(hours[1] ?? "1");
    return count >= 1 && count <= MAX_WAKE_EVERY_HOURS
      ? { every: { hours: count } }
      : problem(`Not a number of hours, from 1 to ${MAX_WAKE_EVERY_HOURS}: ${given.every}`);
  }
  if (/^(?:[0-9]+\s*(?:m|min|mins|minutes?|s|secs?|seconds?)?|minute)$/.test(word)) {
    return problem(
      `The least is an hour (--every 1h), since each time is a turn of yours. What is to be looked at oftener needs none: a job of your runner looks and wakes you when it finds something (jobs in runner.json: what-is-yours-to-keep.md of the skill running-an-agent). For a while, come back once at a time: --in 10.`,
    );
  }
  if (word === "week" || word === "weekly") {
    return problem("Which day of the week? Say it by its name: --every monday --at 09:00");
  }
  const monthly = word === "month" || word === "monthly";
  const days =
    word === "day" || word === "daily"
      ? []
      : word === "weekday" || word === "weekdays"
        ? WAKE_DAYS.slice(0, 5)
        : daysNamed(word);
  if (!monthly && days === undefined) {
    return problem(`Not how often a wake comes again: ${given.every}. Say ${FORMS}.`);
  }
  const clock = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(given.at ?? "");
  if (given.at === undefined) {
    return problem(
      `At which hour, by the workspace's clock? --every ${word}${monthly ? ` --on ${given.on ?? "1"}` : ""} --at 09:00`,
    );
  }
  if (clock === null) {
    return problem(`Not an hour and a minute, as 14:30: ${given.at}`);
  }
  const at = `${(clock[1] ?? "").padStart(2, "0")}:${clock[2]}`;
  if (monthly) {
    const day = Number(given.on);
    return given.on !== undefined && Number.isInteger(day) && day >= 1 && day <= 31
      ? { every: { monthDay: day, at } }
      : problem(
          `Which day of the month, from 1 to 31? --every month --on 1 --at ${at}. In a month without that day it comes on its last.`,
        );
  }
  if (given.on !== undefined) {
    return problem(
      `--on is the day of the month of --every month. A day of the week is named by --every itself: --every monday --at ${at}`,
    );
  }
  return { every: { ...(days === undefined || days.length === 0 ? {} : { days }), at } };
}
