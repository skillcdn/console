import type { RestRhythm } from "./schemas.js";
import { WAKE_DAYS, type WakeDay } from "./vocabulary.js";

// How often a wake of an agent account's own comes again (ADR-0397), in the words of the command
// and of the line the agent reads at each raising. The pages say it in the reader's language.

/** The days of the week people work, as `--every weekday` names them. */
export const WORKDAYS: readonly WakeDay[] = WAKE_DAYS.slice(0, 5);

/** The days a rhythm names, in the week's order and each once; none where it names every day. */
export function daysOf(every: RestRhythm): readonly WakeDay[] {
  const named = WAKE_DAYS.filter((day) => every.days?.includes(day) === true);
  return named.length === WAKE_DAYS.length ? [] : named;
}

/** Whether a rhythm names the days people work and no other. */
export const isWorkdays = (every: RestRhythm): boolean => {
  const days = daysOf(every);
  return days.length === WORKDAYS.length && WORKDAYS.every((day) => days.includes(day));
};

const listed = (words: readonly string[]): string =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

/** A rhythm in words: `every weekday at 09:00`, `every 4 hours`. */
export function everyWords(every: RestRhythm): string {
  if (every.hours !== undefined) {
    return every.hours === 1 ? "every hour" : `every ${every.hours} hours`;
  }
  const at = ` at ${every.at ?? "00:00"}`;
  if (every.monthDay !== undefined) {
    return `on day ${every.monthDay} of every month${every.monthDay > 28 ? ", or its last," : ""}${at}`;
  }
  const days = daysOf(every);
  if (days.length === 0) {
    return `every day${at}`;
  }
  return isWorkdays(every)
    ? `every weekday${at}`
    : `every ${listed(days.map((day) => `${day.slice(0, 1).toUpperCase()}${day.slice(1)}`))}${at}`;
}
