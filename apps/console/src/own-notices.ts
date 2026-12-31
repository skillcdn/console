import { createHash } from "node:crypto";
import {
  ENDED_TOKEN_DAYS,
  type NoticeKey,
  noticeOfEvent,
  noticePage,
  type ProviderKey,
  type RestStanding,
  SIGN_IN_TOLD_DAYS,
  usageLimitWindow,
} from "@skillcdn/console/api";
import { noticeInLanguages, noticeOfAccount } from "@skillcdn/console/front-door/api";
import type { PluginHookNotice } from "@skillcdn/console/plugin";
import type { EventRecord } from "./db/queries/events.js";
import type { PluginProblem } from "./plugins/problems.js";

// The notices of the console's own (ADR-0404): what was connected and broke, or is about to end,
// said to whoever can mend it until it is mended. Here is what of it stands, told from what the
// console keeps of the thing itself: nothing says that a notice was raised, so that none stays
// for an account that was let go, stopped or moved. How long a thing has been so is counted by
// the console's own looks (`Kept`): a runner that begins anew, a start that is tried again and a
// process that has just come up each say a moment of their own, always a new one.
// `db/queries/own-notices.ts` reads what these ask for, finds the people, and keeps who was told
// and who closed what.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How long a thing is broken before anybody hears of it, and how long it is well before they hear that: what comes and goes within minutes is none of theirs. */
export const SETTLES_MS = 10 * MINUTE_MS;
/** So long for a messenger or another console that is only out of reach, which comes back by itself more often than not. */
export const OUT_OF_REACH_MS = HOUR_MS;
/** How long after its runner's last word an account is taken to run still: some of its heartbeats. */
const HEARD_FOR_MS = 2 * MINUTE_MS;
/** How many days ahead of its end a sign-in is said to end, each once: one a person linked or made, and one an account renews on its machine. */
const LEADS = { linked: [1, 3, 7], machine: [1, SIGN_IN_TOLD_DAYS] } as const;
/** How long before its end a token is looked at, the first of the days ahead that are said. */
export const TOKEN_ENDS_WITHIN_MS = 7 * DAY_MS;
/** How long the end of a token is said, and its row is kept for it: by then it is missed, or by nobody. */
export const TOKEN_ENDED_WITHIN_MS = ENDED_TOKEN_DAYS * DAY_MS;
/** The same of the sign-in given to an environment, which may work once a week. */
export const ENVIRONMENT_ENDED_WITHIN_MS = 14 * DAY_MS;
/** A token that nothing used for so long is missed by nobody. */
export const TOKEN_USED_WITHIN_MS = 30 * DAY_MS;
/** A directory that nothing was read of for so long is none this deployment reads any more. */
const DIRECTORY_READ_WITHIN_MS = DAY_MS;

/** Whom a notice is for: whoever answers for the account, the administrators, or one member who alone can mend it. */
export type Whom = "answering" | "administrators" | { readonly member: string };

/** How one thing that may be broken is at this moment. */
export interface Seen {
  readonly key: NoticeKey;
  readonly item: string;
  /** Broken, or well, or not to be told now. One that is not seen at all is of nothing any more, and is said to be over to nobody. */
  readonly state: "broken" | "well" | "unsure";
  readonly standing: Omit<RestStanding, "key" | "item" | "state">;
  /** Since when it is broken, as far as the thing says so itself. */
  readonly since?: Date | undefined;
  /** How long it is broken before it is said, where it may mend itself; at once where left out. */
  readonly settlesMs?: number | undefined;
  /**
   * What it is about this time, where `what` alone does not say it: another is told of again,
   * and stands for whoever closed the one before. Never a moment, which moves.
   */
  readonly occasion?: string | undefined;
  readonly closes: boolean;
  /** The agent account it is of, by its id. */
  readonly about?: string | undefined;
  readonly whom: Whom;
  /** Whether the account itself is told as well, which can do something about it. */
  readonly itself?: true | undefined;
  /** Who made it well, and when, where that was a member: they are not told what they did. */
  readonly mended?: { readonly by: string; readonly at: Date } | undefined;
}

/** What the console keeps of a thing from its first look that saw it broken until it has not been for long enough. */
export interface Kept {
  readonly what: string;
  /** Since when it is broken, for that reason or for another of those that are tried again, whatever began anew since. */
  readonly brokenAt: Date;
  /** Since when it is not seen broken any more, whether it is well or not to be told, and since when it is well; nothing while it is not. */
  readonly goneAt: Date | null;
  readonly wellAt: Date | null;
}

/** How a thing stands, by how it is now and for how long. */
export interface Found extends Omit<Seen, "state" | "since" | "settlesMs" | "occasion"> {
  /** It stands, or is well, or it is too early to say either. */
  readonly state: "stands" | "well" | "unsure";
  readonly occasion: string;
}

/** One of several places a source listens at, by its host. */
interface Place {
  readonly name: string;
  readonly state: string;
  readonly reason?: string | undefined;
}

/** What the console keeps of an agent account that is in, as far as a notice is of it. */
export interface AccountKept {
  readonly id: string;
  readonly state: string | null;
  readonly reason: string | null;
  readonly stateAt: Date | null;
  readonly stateUntil: Date | null;
  readonly heardAt: Date | null;
  /** Whether a supervisor's stop stands. */
  readonly stopped: boolean;
  readonly sources: readonly {
    readonly name: string;
    readonly state: string;
    readonly since: string;
    readonly reason?: string | undefined;
    /** How each place stands that it listens at, where its runner says it of each. */
    readonly places?: readonly Place[] | undefined;
  }[];
  readonly usage: Parameters<typeof usageLimitWindow>[0];
  /** When its product's sign-in on its machine ends, as its runner last said. */
  readonly signInEndsAt: string | undefined;
  /** Whether its settings say the console, and there why it does not run and since when, and whether it rests. */
  readonly hosted: boolean;
  readonly waits: string | null;
  /** When the console last began it there, or found that it waits or rests: each try is another moment. */
  readonly hostedAt: Date | null;
  readonly resting: boolean;
  /** The sign-in linked for the product it runs with there. */
  readonly linked:
    | {
        readonly version: number;
        readonly by: string;
        readonly at: Date;
        readonly endsAt: Date | null;
        readonly outAt: Date | null;
        /** Whether whoever linked it supervises the account still. */
        readonly good: boolean;
      }
    | undefined;
  /** The sign-ins given to its environments, the oldest first. */
  readonly environments: readonly {
    readonly id: string;
    readonly name: string;
    readonly by: string;
    readonly at: Date;
    readonly endsAt: Date;
    /** Whether whoever made it supervises the account still. */
    readonly good: boolean;
  }[];
}

/** The day ahead, of those said, that an end is within, or nothing while it is further away; none for what was made for no longer than that. */
const leadOf = (
  days: readonly number[],
  end: Date,
  now: Date,
  /** When it was made, where anybody knows. */
  madeAt: Date = new Date(0),
): number | undefined =>
  days.find(
    (day) =>
      end.getTime() - now.getTime() <= day * DAY_MS &&
      end.getTime() - madeAt.getTime() > day * DAY_MS,
  );

const lasts = (since: Date | null, ms: number, now: Date): boolean =>
  since !== null && now.getTime() - since.getTime() >= ms;

/** What one thing is known by among all that is seen and kept. */
export const thingOf = ({ key, item }: Pick<Seen, "key" | "item">): string => `${key} ${item}`;

const TONES: readonly string[] = ["warning", "todo", "info"];
/** How grave a tone is, the gravest first. */
export const toneRank = (tone: string): number => TONES.indexOf(tone);

const STATES: readonly Seen["state"][] = ["broken", "unsure", "well"];
const isGraver = (one: Seen, other: Seen): boolean =>
  STATES.indexOf(one.state) < STATES.indexOf(other.state) ||
  (one.state === other.state && toneRank(one.standing.tone) < toneRank(other.standing.tone));

/** What was seen, each thing once: of one a runner says twice, the graver word. */
export function oneEach(seen: readonly Seen[]): Seen[] {
  const all = new Map<string, Seen>();
  for (const one of seen) {
    const other = all.get(thingOf(one));
    if (other === undefined || isGraver(one, other)) {
      all.set(thingOf(one), one);
    }
  }
  return [...all.values()];
}

/** Why an account does not run where its runner tries again by itself: broken only once that lasts, whichever of them each try ends with. */
const TRIED_AGAIN: readonly string[] = ["start", "crashed", "other"];

/**
 * Whether what was kept is of the same trouble still: for the same reason, or of two for which
 * the same is tried again, and not over for so long that this is another.
 */
const isSame = (seen: Seen, kept: Kept | undefined, now: Date): kept is Kept =>
  kept !== undefined &&
  (kept.what === seen.standing.what ||
    [kept.what, seen.standing.what].every((what) => TRIED_AGAIN.includes(what))) &&
  !lasts(kept.goneAt, SETTLES_MS, now);

/** Since when a thing is broken: by its own word, or from before that where the console saw it so already. */
function brokenSince(seen: Seen, kept: Kept | undefined, now: Date): Date {
  const said = seen.since !== undefined && seen.since < now ? seen.since : now;
  return isSame(seen, kept, now) && kept.brokenAt < said ? kept.brokenAt : said;
}

/** What was kept by a clock that was ahead and is set right since, as of now: nothing would last until that moment came by. */
function byNow(kept: Kept, now: Date): Kept {
  const { brokenAt, goneAt, wellAt } = kept;
  if (![brokenAt, goneAt, wellAt].some((at) => at !== null && at > now)) {
    return kept;
  }
  const past = <At extends Date | null>(at: At): At | Date => (at !== null && at > now ? now : at);
  return { ...kept, brokenAt: past(brokenAt), goneAt: past(goneAt), wellAt: past(wellAt) };
}

/** What is kept of a thing after a look at it, or nothing where nothing is. */
export function keptAfter(seen: Seen, before: Kept | undefined, now: Date): Kept | undefined {
  const kept = before === undefined ? undefined : byNow(before, now);
  if (seen.state === "broken") {
    const { what } = seen.standing;
    return isSame(seen, kept, now) && kept.goneAt === null && kept.what === what
      ? kept
      : { what, brokenAt: brokenSince(seen, kept, now), goneAt: null, wellAt: null };
  }
  if (kept === undefined || (seen.state === "well" && lasts(kept.wellAt, SETTLES_MS, now))) {
    return undefined;
  }
  const goneAt = kept.goneAt ?? now;
  const wellAt = seen.state === "well" ? (kept.wellAt ?? now) : null;
  return goneAt === kept.goneAt && wellAt === kept.wellAt ? kept : { ...kept, goneAt, wellAt };
}

/** What is broken only in that nobody hears from it, for which whoever listens has to have been there. */
const MISSED: readonly string[] = ["unheard", "away"];
export const isMissed = ({ standing }: Pick<Seen, "standing">): boolean =>
  MISSED.includes(standing.what);

/**
 * How a thing stands, by how it is now and what is kept of it. What may mend itself stands once
 * it lasted, and nothing is said to be mended before it has been well for as long: a machine that
 * wakes for a minute each hour of a night is broken once.
 */
export function settled(
  seen: Seen,
  kept: Kept | undefined,
  now: Date,
  /** For how long whoever tells of it has run: a silence that was found before, and lasted while nobody could be heard, is none. */
  upForMs = Number.POSITIVE_INFINITY,
): Found {
  const { state, since, settlesMs = 0, occasion, standing, ...of } = seen;
  const one = { ...of, occasion: occasion ?? standing.what };
  if (state !== "broken") {
    const early = state === "well" && kept !== undefined && !lasts(kept.wellAt, SETTLES_MS, now);
    return { ...one, standing, state: early ? "unsure" : state };
  }
  const begun = brokenSince(seen, kept, now);
  const lasted = lasts(begun, settlesMs, now);
  const wasThere = upForMs >= settlesMs || !isMissed(seen);
  return {
    ...one,
    state: lasted && wasThere ? "stands" : "unsure",
    standing: { ...(since === undefined ? {} : { since: begun.toISOString() }), ...standing },
  };
}

/** What of its reasons an account that was refused or failed has a sentence of its own for. */
const SAID_OF_ACCOUNT: readonly string[] = [
  "model_refused",
  "start",
  "crashed",
  "usage_limit",
  "cut_again",
];
/** Why one at the console does not run that is no fault: more are at work than it runs at once, or its machine has it still. */
const WAITS_ITS_TURN: readonly string[] = ["room", "machine"];
/** The messengers a runner keeps for an account; its other consoles are said apart. */
const MESSENGERS: readonly string[] = ["slack", "discord"];
const OTHER_CONSOLES = "consoles";
/** Why a messenger does not connect until somebody does something about it. */
const MESSENGER_FAULTS: readonly string[] = [
  "no_token",
  "not_a_token",
  "token_refused",
  "intent_off",
];

/** The sign-in of an account's product: on its machine, or the one linked for it at the console. */
function signInSeen(account: AccountKept, now: Date): Seen | undefined {
  const { id, hosted, linked, state, reason, stateAt } = account;
  const place = hosted ? "console" : "machine";
  const of = { key: "sign_in", item: id, about: id, closes: true } as const;
  const said = { place, tone: "warning" } as const;
  const refused = (state === "failed" || state === "refused") && reason === "sign_in";
  if (hosted) {
    if (linked === undefined) {
      // None was linked yet, or it was taken away: why the account waits is said of the account.
      return undefined;
    }
    const writing = String(linked.version);
    const whom: Whom = linked.good ? { member: linked.by } : "answering";
    const outAt =
      linked.outAt ??
      (linked.endsAt !== null && linked.endsAt <= now
        ? linked.endsAt
        : refused && stateAt !== null && stateAt > linked.at
          ? stateAt
          : null);
    if (outAt !== null) {
      return {
        ...of,
        state: "broken",
        since: outAt,
        occasion: `ended:${writing}`,
        standing: { ...said, what: "ended" },
        whom,
      };
    }
    if (!linked.good) {
      return {
        ...of,
        state: "broken",
        occasion: `left:${writing}`,
        standing: { ...said, what: "left" },
        whom,
      };
    }
    const lead =
      linked.endsAt === null ? undefined : leadOf(LEADS.linked, linked.endsAt, now, linked.at);
    return lead === undefined || linked.endsAt === null
      ? {
          ...of,
          state: "well",
          standing: { ...said, what: "over" },
          whom,
          mended: { by: linked.by, at: linked.at },
        }
      : {
          ...of,
          state: "broken",
          occasion: `ending:${writing}:${lead}`,
          standing: { ...said, what: "ending", tone: "todo", until: linked.endsAt.toISOString() },
          whom,
        };
  }
  if (state === null) {
    return undefined;
  }
  const end = new Date(account.signInEndsAt ?? Number.NaN);
  const known = Number.isFinite(end.getTime());
  if (state === "unheard") {
    return {
      ...of,
      state: "unsure",
      standing: { ...said, what: "ended" },
      whom: "answering",
    };
  }
  if (refused || (known && end <= now)) {
    return {
      ...of,
      state: "broken",
      since: known && end <= now ? end : (stateAt ?? now),
      standing: { ...said, what: "ended" },
      whom: "answering",
    };
  }
  const lead = known ? leadOf(LEADS.machine, end, now) : undefined;
  return lead === undefined
    ? {
        ...of,
        state: "well",
        standing: { ...said, what: "over" },
        whom: "answering",
      }
    : {
        ...of,
        state: "broken",
        occasion: `ending:${lead}`,
        standing: { ...said, what: "ending", tone: "todo", until: end.toISOString() },
        whom: "answering",
      };
}

/** Whether an account runs, as its runner says or the console finds. `signIn` is what is said of its sign-in, which says it better where that is why. */
function runsSeen(
  account: AccountKept,
  signIn: Seen | undefined,
  hosting: HostingKept,
  now: Date,
): Seen | undefined {
  const { id, hosted, waits, hostedAt, state, stateAt, stateUntil, heardAt } = account;
  const isBefore = (at: Date | null) => at === null || hostedAt === null || at < hostedAt;
  const of = { key: "account", item: id, about: id, closes: true, whom: "answering" } as const;
  const said = { place: hosted ? "console" : "machine", tone: "warning" } as const;
  const other = (is: "well" | "unsure"): Seen => ({
    ...of,
    state: is,
    standing: { ...said, what: "over" },
  });
  const broken = (
    what: string,
    since: Date | null,
    settlesMs = 0,
    more: Partial<RestStanding> = {},
  ): Seen => ({
    ...of,
    state: "broken",
    since: since ?? now,
    settlesMs,
    standing: { ...said, what, ...more },
  });
  /**
   * Counted from when the console found it silent, which after an outage of its own is not when it
   * last heard of it; and said since its last word.
   */
  const unheard = (found: Date | null, heard: Date): Seen =>
    broken("unheard", found, SETTLES_MS, { since: heard.toISOString() });
  // While nothing ran accounts at the console none could begin there: tried since that is back.
  const { since: upSince } = hosting;
  const triedAt =
    hostedAt !== null && upSince !== undefined && upSince > hostedAt ? upSince : hostedAt;
  if (hosted && waits !== null) {
    // Said better by the sign-in where that is why, and it is not where one is good and ends soon.
    const signedOut =
      waits === "sign_in" && signIn?.state === "broken" && signIn.standing.what !== "ending";
    return WAITS_ITS_TURN.includes(waits) || signedOut
      ? other("unsure")
      : broken("waits", triedAt, SETTLES_MS);
  }
  if (account.resting) {
    return other("well");
  }
  if (hosted && state !== "running" && isBefore(stateAt) && isBefore(heardAt)) {
    // Begun since its runner last said anything, which was of the run before: a start that fails
    // is begun again each minute, and is not another trouble each time. What is kept of a run
    // under way moves that moment too, and its next word is of after.
    return hostedAt !== null && lasts(hostedAt, SETTLES_MS, now)
      ? unheard(triedAt, hostedAt)
      : other("unsure");
  }
  switch (state) {
    case null:
      return undefined;
    case "running":
      // One whose work was cut runs, and does nothing until its runner goes on with it; and one
      // last heard of some minutes ago may be silent since, which the board finds later.
      return other(
        account.reason === "was_cut" || lasts(heardAt, HEARD_FOR_MS, now) ? "unsure" : "well",
      );
    case "unheard":
      return heardAt === null ? other("unsure") : unheard(stateAt, heardAt);
    default: {
      if (account.reason === "sign_in") {
        return other("unsure");
      }
      const reason = account.reason ?? "";
      const what = SAID_OF_ACCOUNT.includes(reason) ? reason : "other";
      if (what !== "usage_limit") {
        return broken(what, stateAt, TRIED_AGAIN.includes(what) ? SETTLES_MS : 0);
      }
      const until = stateUntil?.toISOString();
      const window = usageLimitWindow(account.usage, until);
      return broken(what, stateAt, 0, {
        tone: "info",
        ...(until === undefined ? {} : { until }),
        ...(window === undefined ? {} : { window }),
      });
    }
  }
}

/** Another console its runner asks for it, which refuses its sign-in or does not: one that is away comes back. */
function consoleSeen(id: string, place: Place, since: Date, heard: boolean): Seen {
  const refuses = place.reason === "signed_out";
  const connected = place.state === "connected";
  return {
    key: "console_sign_in",
    // By no address: what tells of it keeps its item for good, and an address is a link to press.
    item: `${id}:${OTHER_CONSOLES}:${createHash("sha256").update(place.name).digest("base64url").slice(0, 16)}`,
    about: id,
    closes: true,
    whom: "answering",
    state: !heard ? "unsure" : connected ? "well" : refuses ? "broken" : "unsure",
    since,
    settlesMs: SETTLES_MS,
    standing: {
      name: place.name,
      what: connected ? "over" : refuses ? "signed_out" : "other",
      tone: "warning",
    },
  };
}

/** The messengers and the other consoles its runner listens at for it, of one that was heard. */
function sourcesSeen(account: AccountKept): Seen[] {
  const { id } = account;
  const heard = account.state !== null && account.state !== "unheard" && !account.resting;
  return account.sources.flatMap((source): Seen[] => {
    const elsewhere = source.name === OTHER_CONSOLES;
    if (!elsewhere && !MESSENGERS.includes(source.name)) {
      return [];
    }
    if (elsewhere && source.places !== undefined) {
      return source.places.map((one) => consoleSeen(id, one, new Date(source.since), heard));
    }
    const of = {
      key: elsewhere ? "console_sign_in" : "wake_source",
      item: `${id}:${source.name}`,
      about: id,
      closes: true,
      whom: "answering",
      // What it does at another console its runner told it already.
      ...(elsewhere ? {} : { itself: true as const }),
    } as const;
    const name = elsewhere ? {} : { name: source.name };
    const reason = source.reason ?? "";
    const known = elsewhere ? reason === "signed_out" : MESSENGER_FAULTS.includes(reason);
    const is =
      !heard || (source.state !== "connected" && elsewhere && !known)
        ? "unsure"
        : source.state === "connected"
          ? "well"
          : "broken";
    const what = is === "well" ? "over" : known ? reason : "other";
    return [
      {
        ...of,
        state: is,
        since: new Date(source.since),
        settlesMs: known ? SETTLES_MS : OUT_OF_REACH_MS,
        standing: { ...name, what, tone: what === "no_token" ? "todo" : "warning" },
      },
    ];
  });
}

/** The sign-ins given to an account's environments; one another was made in place of, under the same name, is done with, whatever becomes of that one. */
function environmentsSeen(account: AccountKept, now: Date): Seen[] {
  return account.environments.map((one, at): Seen => {
    const of = {
      key: "environment",
      item: one.id,
      about: account.id,
      closes: true,
      whom: one.good ? { member: one.by } : "answering",
    } as const;
    const said = { name: one.name, tone: "warning" } as const;
    const next = account.environments.findLast(
      (other, later) => later > at && other.name === one.name,
    );
    const well: Seen = {
      ...of,
      state: "well",
      standing: { ...said, what: "over" },
      ...(next === undefined ? {} : { mended: { by: next.by, at: next.at } }),
    };
    if (next !== undefined) {
      return well;
    }
    if (one.endsAt <= now) {
      return {
        ...of,
        state: "broken",
        since: one.endsAt,
        standing: { ...said, what: "ended" },
      };
    }
    if (!one.good) {
      return { ...of, state: "broken", standing: { ...said, what: "left" } };
    }
    const lead = leadOf(LEADS.linked, one.endsAt, now, one.at);
    return lead === undefined
      ? well
      : {
          ...of,
          state: "broken",
          occasion: `ending:${lead}`,
          standing: { ...said, what: "ending", tone: "todo", until: one.endsAt.toISOString() },
        };
  });
}

/** What runs accounts at the console, by its own last word: whether it is there, since when, and when that was. */
export interface HostingKept {
  readonly up: boolean;
  readonly since?: Date | undefined;
  readonly heardAt?: Date | undefined;
}

/**
 * Everything of an account that may be broken. One that was stopped on purpose has nothing to be
 * mended but what works away from it; and of one at the console nothing is known, nor can anybody
 * mend it, while nothing runs accounts there, which is said once and not of each.
 */
export function seenOfAccount(account: AccountKept, hosting: HostingKept, now: Date): Seen[] {
  const environments = environmentsSeen(account, now);
  if (account.stopped || account.state === "stopped") {
    return environments;
  }
  const signIn = signInSeen(account, now);
  const runs = runsSeen(account, signIn, hosting, now);
  const all = [
    ...(runs === undefined ? [] : [runs]),
    ...(signIn === undefined ? [] : [signIn]),
    ...sourcesSeen(account),
  ];
  return [
    ...(account.hosted && !hosting.up
      ? all.map((one): Seen => ({ ...one, state: "unsure" }))
      : all),
    ...environments,
  ];
}

/** Whether what runs accounts at the console is there, where any is to run there. */
export function seenOfHosting(accounts: readonly AccountKept[], hosting: HostingKept): Seen[] {
  const { up, heardAt } = hosting;
  return accounts.some((one) => one.hosted && !isOff(one))
    ? [
        {
          key: "hosting",
          item: "console",
          state: up ? "well" : "broken",
          // Counted from the look that misses it, which after an outage is not its last word.
          settlesMs: SETTLES_MS,
          standing: {
            what: up ? "over" : "away",
            tone: "warning",
            ...(up || heardAt === undefined ? {} : { since: heardAt.toISOString() }),
          },
          closes: true,
          whom: "administrators",
        },
      ]
    : [];
}

/** Whether an account runs nowhere, and nothing of that is broken: stopped on purpose, or begun by nobody yet. */
export const isOff = ({ stopped, state, hosted, environments }: AccountKept): boolean =>
  stopped || state === "stopped" || (state === null && !hosted && environments.length === 0);

/**
 * Whether a notice says that its account, or every one at the console, reads nothing it is told,
 * which one that is back for a moment does no more than before.
 */
export function saysIdle(one: Found, kept: Kept | undefined, now: Date): boolean {
  if (one.key !== "account" && one.key !== "sign_in" && one.key !== "hosting") {
    return false;
  }
  return one.state === "stands"
    ? one.standing.what !== "ending"
    : one.state === "unsure" &&
        kept !== undefined &&
        kept.what !== "ending" &&
        lasts(kept.brokenAt, SETTLES_MS, now);
}

/** What the console keeps of a token that ends soon or ended, which whoever holds it works with still. */
export interface TokenKept {
  readonly id: string;
  readonly personId: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

/** The end of a member's own token, which nobody else can make another of. One that was taken away, or that another was made in place of, is of nothing any more. */
export function seenOfToken(token: TokenKept, now: Date): Seen[] {
  const { id, personId, name, createdAt, expiresAt } = token;
  const of = {
    key: "token",
    item: id,
    state: "broken",
    closes: true,
    whom: { member: personId },
  } as const;
  if (expiresAt <= now) {
    return [{ ...of, since: expiresAt, standing: { name, what: "ended", tone: "warning" } }];
  }
  const lead = leadOf(LEADS.linked, expiresAt, now, createdAt);
  return lead === undefined
    ? []
    : [
        {
          ...of,
          occasion: `ending:${lead}`,
          standing: { name, what: "ending", tone: "todo", until: expiresAt.toISOString() },
        },
      ];
}

/** What the console keeps of a directory it reads who is in from. */
export interface DirectoryKept {
  readonly host: ProviderKey;
  readonly connected: boolean;
  readonly connectedById: string | null;
  readonly connectedAt: Date | null;
  readonly failingSince: Date | null;
  readonly failure: string | null;
  /** When the console found that somebody has to be told of how it stands. */
  readonly toldAt: Date | null;
  readonly updatedAt: Date;
}

/** What is said of a directory that is not connected, and its occasion. */
export const UNCONNECTED = "unconnected";

/** How who is in is read of a directory. */
export function seenOfDirectory(directory: DirectoryKept, now: Date): Seen[] {
  const { host, failingSince, toldAt } = directory;
  const of = {
    key: "directory",
    item: host,
    closes: false,
    whom: "administrators",
  } as const;
  const said = { name: host, tone: "warning" } as const;
  if (lasts(directory.updatedAt, DIRECTORY_READ_WITHIN_MS, now)) {
    return [{ ...of, state: "unsure", standing: { ...said, what: "over" } }];
  }
  // Google's is read with a grant an administrator gives; the organization's needs none.
  if (host === "google" && !directory.connected) {
    return toldAt === null
      ? []
      : [
          {
            ...of,
            // A workspace may do without: whoever knows that closes it.
            closes: true,
            state: "broken",
            since: toldAt,
            standing: { ...said, tone: "todo", what: UNCONNECTED },
          },
        ];
  }
  if (failingSince !== null && toldAt !== null) {
    // The console waited already, longer than for anything else, before it found it worth telling.
    const what = directory.failure === "revoked" ? "revoked" : "failing";
    return [{ ...of, state: "broken", since: failingSince, standing: { ...said, what } }];
  }
  const { connectedById: by, connectedAt: at } = directory;
  return [
    {
      ...of,
      state: failingSince === null ? "well" : "unsure",
      standing: { ...said, what: "over" },
      ...(by === null || at === null ? {} : { mended: { by, at } }),
    },
  ];
}

/** What the workspace holds nearly all it may of (ADR-0365). One that has room again is not said to: nobody waits for it. */
export const seenOfBounds = (near: readonly string[]): Seen[] =>
  near.map((bound) => ({
    key: "bound",
    item: bound,
    state: "broken",
    standing: { name: bound, what: "near", tone: "todo" },
    closes: true,
    whom: "administrators",
  }));

/** How a plugin that is on, or was until its new version asked for more, stands, as the registry finds it. */
export interface PluginKept {
  readonly key: string;
  readonly name: Readonly<Record<string, string>>;
  readonly version: string;
  /** What is wrong with it, or nothing. */
  readonly what: "failed" | "needs_consent" | "behind" | "job" | "missing" | undefined;
  readonly problems: readonly PluginProblem[];
  /** Since when, as the process that runs it knows, which knows nothing from before it began. */
  readonly since: Date | undefined;
  readonly settlesMs?: number | undefined;
  /** Whether it is not to be told now: it waits for another process, and is tried again by itself. */
  readonly unsure: boolean;
}

export const seenOfPlugin = (plugin: PluginKept): Seen => ({
  key: "plugin",
  item: plugin.key,
  state: plugin.what === undefined ? "well" : plugin.unsure ? "unsure" : "broken",
  since: plugin.since,
  settlesMs: plugin.settlesMs,
  // Another version of it is another matter.
  occasion: `${plugin.what ?? ""}:${plugin.version}`,
  standing: {
    name: { ...plugin.name },
    what: plugin.what ?? "over",
    tone: plugin.what === "needs_consent" ? "todo" : "warning",
    ...(plugin.what === undefined || plugin.problems.length === 0
      ? {}
      : {
          problems: plugin.problems.map(({ words }) => words),
          reasons: plugin.problems.map(({ reason }) => reason),
        }),
  },
  closes: true,
  whom: "administrators",
});

// ---- As it is handed to whoever carries it out of the console

/** A moment as a language writes one, in the workspace's time zone, or in UTC and said so. */
function momentIn(instant: string, language: string, timeZone: string | null): string {
  const said = (zone: string): string =>
    new Intl.DateTimeFormat(language, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: zone,
    }).format(new Date(instant));
  if (timeZone !== null) {
    try {
      return said(timeZone);
    } catch {
      // A zone this runtime does not know.
    }
  }
  return `${said("UTC")} UTC`;
}

/** The kinds of event that may tell what a carrier is handed whole. */
export const CARRIED_WHOLE: readonly string[] = [
  "workspace.notified",
  "agent.state_changed",
  "agent.move_changed",
];

/** What an event told of, said whole in every language; nothing for an event of another kind. */
export function noticeToCarry(
  event: Pick<EventRecord, "kind" | "actor" | "data">,
  timeZone: string | null,
): PluginHookNotice | undefined {
  const { kind, data } = event;
  const actor =
    event.actor === undefined ? null : { name: event.actor.name ?? null, login: event.actor.login };
  const said = noticeOfEvent({ kind, actor, data }) ?? noticeOfAccount({ kind, actor, data });
  const words =
    said === undefined
      ? undefined
      : noticeInLanguages(said, (instant, language) => momentIn(instant, language, timeZone));
  return said === undefined || words === undefined
    ? undefined
    : {
        key: said.key,
        item: said.item,
        state: said.state,
        tone: said.tone,
        ...words,
        page: noticePage(said) ?? null,
      };
}
