// What an agent account's product last said of what its subscription allows (ADR-0156), as the
// pages and the command read it: which windows still stand, and how a share is said.

/** From this share on, a window is shown as near its limit: the first mark an agent is told at (ADR-0150). */
export const USAGE_NEAR = 0.8;

/** A window as it is answered: its name, how much of it is used, when it resets, and when the product said so. */
export interface UsageReading {
  readonly name: string;
  readonly used: number | null;
  readonly resetsAt: string | null;
  readonly near?: boolean | undefined;
  readonly at: string;
}

/**
 * How long a window that names no reset stands after the product last said it: a day more
 * than the longest window a product is known to keep, a week. A window that resets is let go
 * at its reset; one that names none would stand for good once its product says it no more, as
 * when a plan comes to count something else.
 */
export const USAGE_KEPT_MS = 8 * 24 * 60 * 60 * 1000;

/** How many minutes a window lasts, by the word its driver names it with: none where the word says none. */
const MINUTES: Readonly<Record<string, number>> = { minute: 1, hour: 60, day: 24 * 60 };
const LASTS = /^([0-9]{1,6})-(minute|hour|day)$/;
function minutesOf(word: string): number | undefined {
  if (word === "weekly") {
    return 7 * 24 * 60;
  }
  const [, count, unit] = LASTS.exec(word) ?? [];
  return count === undefined || unit === undefined
    ? undefined
    : Number(count) * (MINUTES[unit] ?? 1);
}

/**
 * Where a window stands among the others, by its name: the plan's own first, the shortest of
 * them before the longer; then the windows of a part of the allowance (`weekly fable`), the
 * shortest first as well; then any other.
 */
function placeOf(name: string): { readonly group: number; readonly minutes: number } {
  const space = name.indexOf(" ");
  const minutes = minutesOf(space < 0 ? name : name.slice(0, space));
  return minutes === undefined ? { group: 2, minutes: 0 } : { group: space < 0 ? 0 : 1, minutes };
}

/** Two windows in the order they are shown in, which their names alone decide. */
interface Named {
  readonly name?: string | undefined;
}
function inOrder({ name: a = "" }: Named, { name: b = "" }: Named): number {
  const [first, second] = [placeOf(a), placeOf(b)];
  return (
    first.group - second.group || first.minutes - second.minutes || (a < b ? -1 : a > b ? 1 : 0)
  );
}

/**
 * The windows that still stand at a moment, in the order they are shown in. One whose reset has
 * passed says nothing of the window after it, and an account whose runner is away keeps what it
 * last said: such a window is left out, so that no page shows a share of a window that is over.
 * One that names no reset is left out once it was said longer ago than any window lasts
 * (`USAGE_KEPT_MS`). Which windows there are is the product's to say, and nothing here expects
 * one: a plan with no short window shows the week alone. Their order is by their names, the
 * short window, the week, then the week of a model: a product says a window at a time, and one
 * that reset is said again after those that did not.
 */
export function usageStanding<
  T extends {
    readonly name?: string | undefined;
    readonly resetsAt: string | null;
    readonly at?: string | undefined;
  },
>(usage: readonly T[] | null | undefined, now: number): readonly T[] {
  return (usage ?? [])
    .filter((window) =>
      window.resetsAt === null
        ? !(window.at !== undefined && now - Date.parse(window.at) > USAGE_KEPT_MS)
        : !(Date.parse(window.resetsAt) <= now),
    )
    .sort(inOrder);
}

/** How far apart two windows may have been said and still be said together: one answer of the product. */
export const USAGE_SAID_TOGETHER_MS = 60_000;

/**
 * When the windows were said, where they were said together: the latest of their moments, all
 * within a minute. Nothing where they were not, or where a moment does not read: the console
 * keeps a window until its reset, so one may be days older than another, and each then says its
 * own moment, since one moment for all would make the old one read as new.
 */
export function usageSaidTogether(usage: readonly { readonly at: string }[]): string | undefined {
  const moments = usage.map((window) => Date.parse(window.at));
  if (moments.length === 0 || moments.some((moment) => !Number.isFinite(moment))) {
    return undefined;
  }
  const latest = Math.max(...moments);
  return latest - Math.min(...moments) <= USAGE_SAID_TOGETHER_MS
    ? usage[moments.indexOf(latest)]?.at
    : undefined;
}

/** A share as a whole number of hundredths, never more than was said: 0.899 is 89. */
export const usedHundredths = (share: number): number =>
  Math.min(100, Math.max(0, Math.floor(share * 100 + 1e-9)));

/** Whether a window is near its limit: by its share, or because the product itself says so. */
export const usageNear = (window: {
  readonly used: number | null;
  readonly near?: boolean | undefined;
}): boolean => window.near === true || (window.used !== null && window.used >= USAGE_NEAR);

/**
 * How far apart the end of a usage limit and the reset of a window may be and still be one
 * moment: the product names both from one answer, and a runner of another clock rounds them.
 */
export const USAGE_LIMIT_WINDOW_MS = 60_000;

/**
 * The window a usage limit stands in (ADR-0232), by the name its product gave it: of the windows
 * the product last said, the one that resets when the limit ends; where the limit names no end,
 * or several windows reset then, the one of them used up. Nothing where that is not one window:
 * a product that says nothing of its windows (Codex and a product over `acp`, as their drivers
 * read them) is named no window, and none is guessed between two.
 */
export function usageLimitWindow(
  usage:
    | readonly {
        readonly name: string;
        readonly used: number | null;
        readonly resetsAt: string | null;
      }[]
    | null
    | undefined,
  until: string | null | undefined,
): string | undefined {
  const windows = usage ?? [];
  const end = until === null || until === undefined ? Number.NaN : Date.parse(until);
  const ending = Number.isFinite(end)
    ? windows.filter(
        (window) =>
          window.resetsAt !== null &&
          Math.abs(Date.parse(window.resetsAt) - end) <= USAGE_LIMIT_WINDOW_MS,
      )
    : [];
  if (ending.length === 1) {
    return ending[0]?.name;
  }
  const usedUp = (ending.length > 1 ? ending : windows).filter(
    (window) => window.used !== null && window.used >= 1,
  );
  return usedUp.length === 1 ? usedUp[0]?.name : undefined;
}

/**
 * A window of an allowance by the words a person has for it (ADR-0156): the plan's two by the
 * pack's words, and a window of a part of the allowance, which a driver names by the plan's
 * window with what it is of after it (`weekly fable`), as that window's word with the rest
 * beside it, "Week (Fable)". Any other name is what a runner sent, and is shown as it came.
 */
export function usageWindowName(
  words: {
    readonly windows: Readonly<Record<string, string>>;
    readonly windowOf: (window: string, of: string) => string;
  },
  name: string,
): string {
  if (Object.hasOwn(words.windows, name)) {
    return words.windows[name] ?? name;
  }
  const space = name.indexOf(" ");
  const window = space > 0 ? name.slice(0, space) : "";
  const of = space > 0 ? name.slice(space + 1).trim() : "";
  return Object.hasOwn(words.windows, window) && of !== ""
    ? words.windowOf(words.windows[window] ?? window, `${of.charAt(0).toUpperCase()}${of.slice(1)}`)
    : name;
}

/**
 * What a window of a part of the allowance is of, by its name: `fable` for `weekly fable`, the
 * week of one model. Nothing for a window of the plan whole, and nothing for a name a runner
 * sent that is no window with a part after it, into which no part is read.
 */
export function usageWindowOf(name: string): string | undefined {
  const space = name.indexOf(" ");
  if (space <= 0 || minutesOf(name.slice(0, space)) === undefined) {
    return undefined;
  }
  const of = name.slice(space + 1).trim();
  return of === "" ? undefined : of;
}

/** A name as its words, in small letters: `claude-fable-5-2[1m]` is claude, fable, 5, 2 and 1m. */
const wordsOf = (name: string): readonly string[] =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");

/**
 * Whether a window counts the requests of an account that runs with a model (ADR-0262): a
 * window of the plan whole always, and a window of a part of the allowance where the model's
 * name holds the part's words (`weekly fable` for `claude-fable-5-2`), since the requests of
 * another model are not counted on it. Every window where the model is not known: nothing
 * then says which part the account draws on, and a window is not left out on a guess.
 */
export function usageDrawnOn(
  window: { readonly name?: string | undefined },
  model: string | null | undefined,
): boolean {
  const of = usageWindowOf(window.name ?? "");
  if (of === undefined || model === null || model === undefined) {
    return true;
  }
  const said = wordsOf(model);
  return said.length === 0 || wordsOf(of).every((word) => said.includes(word));
}
