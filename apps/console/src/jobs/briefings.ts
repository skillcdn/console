// The briefings of an agent account (ADR-0085): wakes from the schedule, which the
// worker raises at the hours the account keeps, in the workspace's time zone. A `day` briefing
// at the day's start, a `week` briefing in its place on the week's first day, and a `wrap` at
// the day's end where the account has one. What is here is the words and the hours; the pass
// that sends them is the board's wakes'.

import { DEFAULT_DAY_START } from "@skillcdn/console/api";

// A briefing is read by an agent at the start of every day, so it is kept short: what the day
// is, in a few lines, and the command that reads the rest. What it names at most is what
// bounds it, whatever the plate holds.

/** How many tasks a briefing names of those planned for today, before it counts the rest. */
const NAMED_TODAY = 5;
/** How many it names of those carried over, and of those planned for the week. */
const NAMED_OTHERS = 3;
/**
 * How much room the names of the accounts held elsewhere take in a briefing, in characters:
 * a dozen of a usual length, two of the longest a service's name may be, and the rest counted.
 */
const ELSEWHERE_LENGTH = 120;
/** The most a briefing is, in characters: what the bounds above come to, with room. */
export const MAX_BRIEFING_LENGTH = 2000;

/** The hour and the minute it is in a time zone, as `HH:MM`; in UTC where the zone is none or unknown. */
export function clockIn(zone: string | null | undefined, now: Date): string {
  const said = (timeZone: string): string => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const part = (type: string) => parts.find((one) => one.type === type)?.value ?? "00";
    return `${part("hour")}:${part("minute")}`;
  };
  if (zone !== null && zone !== undefined) {
    try {
      return said(zone);
    } catch {
      // A zone this runtime does not know: the hour everyone shares.
    }
  }
  return said("UTC");
}

/** A day so many days after another, as the board writes days. */
export function dayAfter(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/**
 * Whether a day is the one an account is briefed on its week: the first of the week as the
 * workspace says, and Monday where it leaves the week to each reader's device (ADR-0039), since
 * a briefing is of the work ahead and no device reads it.
 */
export function beginsWeek(day: string, weekStart: string): boolean {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return weekday === (weekStart === "sunday" ? 0 : 1);
}

/** The day's name, for a briefing to say which day it is of. */
const weekdayOf = (day: string): string =>
  ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][
    new Date(`${day}T00:00:00.000Z`).getUTCDay()
  ] ?? "";

/** A task as a briefing names one: by its number and its project, and by no title (ADR-0260). */
export interface BriefedTask {
  readonly project: string;
  readonly number: number;
  readonly state: string;
  readonly dueOn: string | undefined;
}

/** What a briefing is made from: the account's open tasks, how many decisions wait for it, and how many tasks are up for its verdict. */
export interface BriefingInput {
  readonly today: string;
  /** The open tasks the account is at work on. */
  readonly tasks: readonly BriefedTask[];
  /** The decisions addressed to it that nobody has answered. */
  readonly decisions: number;
  /**
   * The tasks that are up for its verdict (ADR-0215): in review, and its to judge as their
   * reviewer or, where they name none, as their owner. Nothing where there is none.
   */
  readonly reviews?: number | undefined;
  /**
   * The accounts it holds elsewhere, as its record names them (ADR-0089): its handle, and the
   * services by their short names. Left out, or with no service, where it records none.
   */
  readonly elsewhere?:
    | { readonly handle: string; readonly services: readonly string[] }
    | undefined;
}

/**
 * How many tasks there are, and the first few by their numbers, the project said once for those
 * of one: a briefing says where the rest is. No title is said (ADR-0260): a title is its
 * writer's words, a briefing is the console's own from its first line to its last, which no
 * runner reads in parts, and the plate it names shows every task with its title.
 */
function named(tasks: readonly BriefedTask[], most: number): string {
  const first = tasks.slice(0, most);
  const groups = [...new Set(first.map((task) => task.project))].map((project) => {
    const numbers = first.filter((task) => task.project === project);
    return `${numbers.map((task) => `#${task.number}`).join(", ")} in ${project}`;
  });
  const more = tasks.length - first.length;
  return `${tasks.length} (${groups.join("; ")}${more > 0 ? `; and ${more} more` : ""})`;
}

/**
 * The line of a day's briefing for the accounts an agent account holds elsewhere (ADR-0211):
 * that it looks today at what each was sent, the services by name while their names have
 * room and the rest counted, with the command that names them all at the line's end. Nothing
 * of how it reads one: a connector, a command or a browser is the account's own to choose.
 */
export function elsewhereLine(elsewhere: {
  readonly handle: string;
  readonly services: readonly string[];
}): string {
  const named: string[] = [];
  let length = 0;
  for (const service of elsewhere.services) {
    // The first is named whatever its length, which a service's name bounds.
    if (named.length > 0 && length + service.length + 2 > ELSEWHERE_LENGTH) {
      break;
    }
    named.push(service);
    length += service.length + 2;
  }
  const more = elsewhere.services.length - named.length;
  const names = `${named.join(", ")}${more === 0 ? "" : ` and ${more} more`}`;
  return `Look today at what your accounts elsewhere were sent (${names}): a security notice, what must be done by a day, an invitation, a request made of you. Do what is yours to do, and ask a person what is theirs to decide.${more === 0 ? "" : ` All of them: console agent ${elsewhere.handle}`}`;
}

/**
 * The words of a `day` briefing, and of a `week` briefing, which adds the week: the tasks
 * planned for today and those carried over, a few by number; how many are open with no day; how
 * many decisions wait, and how many tasks are up for the account's verdict (ADR-0215), which
 * no wake says twice; and the command that reads the whole plate. A line for what there is
 * and none for what there is not; no word a member wrote (ADR-0260); nothing else of the board.
 * Where the account records accounts it holds elsewhere, a last line says to look at what
 * they were sent (ADR-0211): the day's briefing is where its day begins.
 */
export function briefingOf(kind: "day" | "week", input: BriefingInput): string {
  const { today, tasks } = input;
  const planned = tasks.filter((task) => task.dueOn === today);
  const carried = tasks.filter((task) => task.dueOn !== undefined && task.dueOn < today);
  const unplanned = tasks.filter((task) => task.dueOn === undefined && task.state !== "idea");
  const weekEnd = dayAfter(today, 6);
  const later = tasks.filter(
    (task) => task.dueOn !== undefined && task.dueOn > today && task.dueOn <= weekEnd,
  );
  const lines = [
    ...(planned.length > 0 ? [`Planned for today: ${named(planned, NAMED_TODAY)}.`] : []),
    ...(carried.length > 0
      ? [`Carried over from before today: ${named(carried, NAMED_OTHERS)}.`]
      : []),
    ...(kind === "week" && later.length > 0
      ? [`Planned for the six days after today: ${named(later, NAMED_OTHERS)}.`]
      : []),
    // Work with no day is not the day's plan: counted, and read with the plate.
    ...(unplanned.length > 0 ? [`Open with no day: ${unplanned.length}.`] : []),
    ...(input.decisions > 0 ? [`Decisions waiting for you: ${input.decisions}.`] : []),
    ...((input.reviews ?? 0) > 0 ? [`Up for your verdict: ${input.reviews}.`] : []),
  ];
  return [
    `Your ${kind === "week" ? "week's" : "day's"} briefing, ${weekdayOf(today)} ${today}.`,
    ...(lines.length > 0 ? lines : ["Nothing is planned, and nothing waits for you."]),
    "Your whole plate: console work",
    ...(input.elsewhere !== undefined && input.elsewhere.services.length > 0
      ? [elsewhereLine(input.elsewhere)]
      : []),
  ].join("\n");
}

/**
 * The words of a `wrap`: the day's end. What the day taught that a skill should tell the next
 * one to do the work goes in a note on that skill, which the pack's keeper works (ADR-0262):
 * a product's own memory is read by that one account on that one machine. What it learned of
 * its person's ways and of its machine is no skill's, and stays there. The note is asked for
 * as behavior, by the placeholder's own words, which keeps a run's material out of it.
 */
export const WRAP_BRIEFING =
  "Your day ends. Report on your open runs. What a skill should tell the next to do this work is a note on it, not your memory: console skill note <path> \"<the behavior>\". This person's and machine's ways stay yours. Commit and push your desk.";

/** What a wake an agent account kept for itself says where it kept no words with it (ADR-0145). */
export const OWN_WAKE_WORDS = "The moment you asked to be woken at has come.";

/** What a wake says of a secret whose day comes within a month. */
export function secretWake(name: string, expiresOn: string): string {
  return `Your secret ${name} ends on ${expiresOn}. Renew what it holds where it was made, without an end where the service lets you choose, and set it again: console secret ${name} --set --expires <its new day, or none>`;
}

/** Which briefings are due for an account at this hour of this day, given what it was sent already. */
export function briefingsDue(input: {
  readonly today: string;
  /** The hour and the minute it is, `HH:MM`. */
  readonly clock: string;
  readonly weekStart: string;
  readonly dayStart: string | undefined;
  readonly dayEnd: string | undefined;
  readonly briefedOn: string | undefined;
  readonly wrappedOn: string | undefined;
}): readonly ("day" | "week" | "wrap")[] {
  const due: ("day" | "week" | "wrap")[] = [];
  if (input.clock >= (input.dayStart ?? DEFAULT_DAY_START) && input.briefedOn !== input.today) {
    due.push(beginsWeek(input.today, input.weekStart) ? "week" : "day");
  }
  if (
    input.dayEnd !== undefined &&
    input.clock >= input.dayEnd &&
    input.wrappedOn !== input.today
  ) {
    due.push("wrap");
  }
  return due;
}

/**
 * The night a moment belongs to for the round of whoever keeps the pack (ADR-0262), as
 * the day it began on; nothing where the moment is outside the round's hours. The round's hours
 * run from its own hour to the start of the keeper's day: within one day where the hour is
 * before the day's start, and past midnight where it is after, the small hours then belonging
 * to the day before.
 */
export function packRoundNight(input: {
  /** The day and the hour it is, in the workspace's time zone. */
  readonly today: string;
  readonly clock: string;
  /** The hour kept for the round, `HH:MM`. */
  readonly roundAt: string;
  /** The hour the keeper's day starts at, where it keeps one of its own. */
  readonly dayStart: string | undefined;
}): string | undefined {
  const start = input.dayStart ?? DEFAULT_DAY_START;
  if (input.roundAt < start) {
    return input.clock >= input.roundAt && input.clock < start ? input.today : undefined;
  }
  if (input.clock >= input.roundAt) {
    return input.today;
  }
  return input.clock < start ? dayAfter(input.today, -1) : undefined;
}

/** The key the round's wake is sent under, which the schedule's record of it is counted by. */
export const PACK_ROUND_KEY = "pack-round";

/**
 * How many rounds in a row the console raises for notes that stand as they stood (ADR-0262):
 * after that many since a note was last left or closed, the next waits for one. It bounds a
 * round that cannot go on, stopped at a read or with other work before it every night, to
 * that many wakes; a night held back by the allowance sends none and counts as none.
 */
export const PACK_ROUND_STILL = 3;

/**
 * Whether the round is due: within its hours, not yet raised for this night, while a note is
 * open, while no window of the keeper's allowance stands near its limit, and while fewer than
 * `PACK_ROUND_STILL` rounds were raised since a note was last left or closed. What a round
 * left open raises the next night's with no new note (ADR-0262), so that a keeper takes up by
 * itself what one night did not reach.
 */
export function packRoundDue(input: {
  /** The night it is, by `packRoundNight`. */
  readonly night: string | undefined;
  /** The night the last round was raised in, by the same rule. */
  readonly lastNight: string | undefined;
  /** How many notes are open, of those the keeper reads. */
  readonly open: number;
  /** How many rounds were raised since a note the keeper reads was last left or closed. */
  readonly still: number;
  /** Whether a window of the keeper's allowance stands near its limit. */
  readonly short: boolean;
}): boolean {
  return (
    input.night !== undefined &&
    input.night !== input.lastNight &&
    input.open > 0 &&
    input.still < PACK_ROUND_STILL &&
    !input.short
  );
}

/**
 * What the round's wake says: how many notes wait and how many are new, and the one command
 * that reads them, which says to a keeper where the rest is written. What a keeper may change
 * and what a round may spend is on that page, read when a round begins and by nobody else
 * (ADR-0174).
 */
export function packRoundWake(open: number, fresh: number): string {
  const waiting = `${open} ${open === 1 ? "note waits" : "notes wait"}`;
  const since =
    fresh === 0
      ? open === 1
        ? ", as your last round left it"
        : ", none of them new since your last round"
      : fresh < open
        ? `, ${fresh} of them left since your last round`
        : "";
  return `The round of the organization's skills, which you keep: ${waiting}${since}. Nothing in it is urgent: work that waits for a person comes first. Read the notes, and what a keeper does with them: console skills --notes`;
}
