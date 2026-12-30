// The product's sign-in as the runner watches it (ADR-0261): when it ends and by whose word,
// which lead is owed a word, and the words. Of what a product says of its sign-in only the
// moment reaches here.

import { lineToRun } from "../cli/to-run.js";
import { SIGN_IN_TOLD_DAYS } from "../limits.js";

const DAY_MS = 86_400_000;

/**
 * How many days ahead of the end the account is told, by whose word the end is known: an end
 * the product reports, which a subscription's sign-in was seen to have about two weeks ahead,
 * and the day a secret carries, which the console says a month ahead too (ADR-0087).
 */
export const SIGN_IN_LEADS = { product: [7, 3, 1], secret: [14, 7, 3, 1] } as const;

/** How often the runner looks at the sign-in beside when its store changed and after its word. */
export const SIGN_IN_LOOK_MS = 6 * 3_600_000;

/** The most a word of the sign-in takes. */
export const MAX_SIGN_IN_WORDS = 1200;

export type SignInBy = keyof typeof SIGN_IN_LEADS;

/** The end of the sign-in as the runner knows it now. */
export interface SignInEnd {
  readonly endsAt: string;
  readonly by: SignInBy;
  /** The secret whose day it is, for an end by a secret. */
  readonly secret?: string | undefined;
}

/**
 * What the runner keeps of it between its restarts: the end the leads are counted for, the
 * smallest lead said for it, and the moment the secret was set of which it was said that it
 * carries no day.
 */
export interface SignInKept {
  readonly end?: string | undefined;
  readonly said?: number | undefined;
  readonly day?: string | undefined;
}

/** The start of a secret's day, which is when a sign-in kept as that secret is taken to end. */
export const endOfDay = (day: string): string | undefined => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00.000Z`) : Number.NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
};

/** Whether two ends are one period's: less than a day apart. */
export const sameEnd = (one: string, other: string): boolean =>
  Math.abs(Date.parse(one) - Date.parse(other)) < DAY_MS;

/**
 * The lead that is due: the smallest the end lies within. Nothing beyond the first lead, and
 * nothing for an end that has passed, which the product's own failure says.
 */
export function leadDue(endsAt: string, by: SignInBy, now: number): number | undefined {
  const left = Date.parse(endsAt) - now;
  if (!Number.isFinite(left) || left <= 0) {
    return undefined;
  }
  return [...SIGN_IN_LEADS[by]]
    .sort((one, other) => one - other)
    .find((lead) => left <= lead * DAY_MS);
}

/**
 * What is kept once an end was read. An end a day or more after the one kept begins a period
 * anew, and nothing is said for the lead it begins inside: a sign-in that was renewed is not
 * announced, and neither is one whose end moves on as the product is used. An end read earlier,
 * or later by less than a day, is the same period. With no end kept, nothing was said yet.
 */
export function periodOf(
  kept: Pick<SignInKept, "end" | "said">,
  read: SignInEnd,
  now: number,
): { readonly end: string; readonly said: number | undefined } {
  const before = kept.end === undefined ? Number.NaN : Date.parse(kept.end);
  if (!Number.isFinite(before)) {
    return { end: read.endsAt, said: undefined };
  }
  return Date.parse(read.endsAt) - before >= DAY_MS
    ? { end: read.endsAt, said: leadDue(read.endsAt, read.by, now) }
    : { end: read.endsAt, said: kept.said };
}

/** Whether a word is owed for the end: a lead is due, and none as small was said for it. */
export function wordOwed(
  kept: Pick<SignInKept, "said">,
  end: SignInEnd,
  now: number,
): number | undefined {
  const lead = leadDue(end.endsAt, end.by, now);
  return lead !== undefined && (kept.said === undefined || lead < kept.said) ? lead : undefined;
}

const counted = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** How long is left, in whole days, or in hours within the last day. */
const leftOf = (endsAt: string, now: number): string => {
  const left = Math.max(0, Date.parse(endsAt) - now);
  return left >= DAY_MS
    ? counted(Math.floor(left / DAY_MS), "day")
    : counted(Math.max(1, Math.floor(left / 3_600_000)), "hour");
};

/** The leads as a sentence says them: `7, 3 and 1`. */
const leadsSaid = (by: SignInBy): string => {
  const leads = SIGN_IN_LEADS[by].map(String);
  return `${leads.slice(0, -1).join(", ")} and ${leads.at(-1)}`;
};

export interface SignInWordsOf {
  /** What the product is called, on one line. */
  readonly product: string;
  readonly end: SignInEnd;
  readonly now: number;
  /** A moment as the account reads one. */
  readonly moment: (iso: string) => string;
  /** Whether the word is all the message holds: the agent was woken for it. */
  readonly alone: boolean;
  /** The longest-lived sign-in the product offers, a sentence of the driver's. */
  readonly longest?: string | undefined;
  /** The variable the product reads a token from, and the name such a token is kept under. */
  readonly variable?: string | undefined;
  readonly name?: string | undefined;
}

/**
 * What the account is told ahead of its sign-in's end (ADR-0261): the product, until when and
 * by whose word, what to reach and what the account may decide, how the new sign-in is kept so
 * that the runner sees it, and how often this is said. General and by intent: the steps are the
 * account's to find.
 */
export function signInWords(of: SignInWordsOf): string {
  const { end } = of;
  const whose =
    end.by === "secret"
      ? `by the day your secret ${end.secret ?? "for it"} carries`
      : "by the product's own word";
  const longest =
    of.longest === undefined
      ? "with the longest-lived sign-in the product offers"
      : `with the longest-lived sign-in the product offers: ${of.longest}`;
  const kept =
    end.by === "secret"
      ? `Set the secret again with what you made and the day it ends (${lineToRun(`console secret ${end.secret ?? "<name>"} --set --expires <day>`)}): the runner sees it once ${of.alone ? "this turn" : "a turn"} is over and begins the next session with it.`
      : of.variable === undefined
        ? `The runner looks at the sign-in again once ${of.alone ? "this turn" : "a turn"} is over.`
        : `Where what you made is a token, keep it as a secret with the day it ends (${lineToRun(`console secret ${of.name ?? "<name>"} --set --expires <day>`)}), mapped to ${of.variable} under secrets.env in your settings (${lineToRun("console agent settings")}): the runner begins the next session with it. It looks at the sign-in again once ${of.alone ? "this turn" : "a turn"} is over.`;
  const text = `Your product's sign-in ends: ${of.product} is signed in until ${of.moment(end.endsAt)}, in ${leftOf(end.endsAt, of.now)}, ${whose}${of.alone ? ", and you were woken for this alone" : ""}. Renew it before then, ${longest}. Do what of it you can yourself, and ask whom you report to only for the step a person must take. ${kept} Your runner says this ${leadsSaid(end.by)} days ahead; whom you report to is told when ${SIGN_IN_TOLD_DAYS} days are left.`;
  return text.length > MAX_SIGN_IN_WORDS ? `${text.slice(0, MAX_SIGN_IN_WORDS - 1)}…` : text;
}

/**
 * What the account is told once of a sign-in secret that carries no day (ADR-0261): the runner
 * cannot tell before it ends, and how the day is set without the value being typed again.
 */
export function noDayWords(secret: string): string {
  return `Your product signs in with your secret ${secret}, which carries no day, so your runner cannot tell you before it ends. Set it again with the day it ends: ${lineToRun(`console secret ${secret}`)} | ${lineToRun(`console secret ${secret} --set --expires <day>`)}, which prints nothing. Ask whom you report to where you do not know the day.`;
}
