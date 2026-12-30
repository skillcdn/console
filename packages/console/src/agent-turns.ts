import type { ShownWork } from "./agent-state.js";
import { CHART_SERIES } from "./charts.js";
import { addDays, dayOf } from "./dates.js";
import type {
  RestAgentConversation,
  RestAgentSession,
  RestAgentTurn,
  RestAgentTurns,
  RestTurnSignal,
} from "./schemas.js";
import {
  RUNNER_SOURCE,
  SIGNAL_SOURCES,
  type SignalSender,
  type SignalSource,
  type TurnUnknown,
} from "./vocabulary.js";

// An agent account's turns as its page counts them (ADR-0236): the turns of a stretch, read a
// page at a time from what the console answers of its transcript (ADR-0233), and summed here
// the way `console agent turns` sums a day. Pure: the clock and the reads come in.

/** The stretches an account's turns are read over on its page: a day by its hours, a week and a month by their days. */
export const TURN_PERIODS = ["day", "week", "month"] as const;
export type TurnPeriod = (typeof TURN_PERIODS)[number];

/** How many steps each stretch is counted in: a day's hours, a week's and a month's days. */
const PERIOD_STEPS: Readonly<Record<TurnPeriod, number>> = { day: 24, week: 7, month: 30 };

const HOUR_MS = 3_600_000;

/**
 * How many turns the page reads for one stretch at most: a page of the console's at a time,
 * newest first, and past this many the figures are of the latest and say so. An account that
 * turns more often than this in a month is read by its days from the command.
 */
export const TURNS_COUNTED_AT_MOST = 2_000;

/** The moment a day begins on the page's clock. */
function midnightOf(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

/** The key of the hour a moment is in, on the page's clock: `2026-12-07T14`. */
function hourOf(moment: Date): string {
  return `${dayOf(moment)}T${String(moment.getHours()).padStart(2, "0")}`;
}

/**
 * The steps a stretch is counted in, the oldest first, on the page's clock: the hour under way
 * and the 23 before it for a day, today and the days before it for a week and a month. The
 * stretch begins where its first step does.
 */
export function turnSteps(
  period: TurnPeriod,
  now: Date,
): readonly { readonly key: string; readonly start: Date }[] {
  const count = PERIOD_STEPS[period];
  if (period === "day") {
    const hour = new Date(now);
    hour.setMinutes(0, 0, 0);
    return Array.from({ length: count }, (_, at) => {
      const start = new Date(hour.getTime() - (count - 1 - at) * HOUR_MS);
      return { key: hourOf(start), start };
    });
  }
  const today = dayOf(now);
  return Array.from({ length: count }, (_, at) => {
    const day = addDays(today, at - (count - 1));
    return { key: day, start: midnightOf(day) };
  });
}

/** Where a stretch begins: what the page asks the console for its turns from. */
export function periodStart(period: TurnPeriod, now: Date): Date {
  return turnSteps(period, now)[0]?.start ?? now;
}

/**
 * What began a turn, as its page tells them apart: where it was handed something from, and of a
 * member's word whose it was, a person's, another agent account's or its own (`SIGNAL_SENDERS`);
 * its runner's own word (ADR-0237), the product by itself, or a source this page does not know.
 */
export type TurnWaker = SignalSource | SignalSender | "runner" | "itself" | "other";

const isSignalSource = (value: string | null): value is SignalSource =>
  value !== null && (SIGNAL_SOURCES as readonly string[]).includes(value);

/** Of those a member's word is, the ones its source, `person`, does not say. */
const isOtherSender = (sender: string | undefined): sender is SignalSender =>
  sender === "agent" || sender === "own";

/**
 * What the source of something a turn was handed is as the pages name it, with whose word it was
 * where the signal's record says it: `other` for a source they do not know.
 */
export const wakerOfSource = (source: string | null, sender?: string | undefined): TurnWaker => {
  if (source === RUNNER_SOURCE) {
    return "runner";
  }
  if (source === "person" && isOtherSender(sender)) {
    return sender;
  }
  return isSignalSource(source) ? source : "other";
};

/** What began a turn by the word an answer says it in (`RestAgentWork`), read as a word: `other` for one a later console says. */
export const wakerNamed = (word: string): TurnWaker =>
  word === "itself" || isOtherSender(word) ? word : wakerOfSource(word);

/** Where one thing a turn was handed came from, as the page names it. */
const wakerFrom = (signal: Pick<RestTurnSignal, "source" | "sender">): TurnWaker =>
  wakerOfSource(signal.source, signal.sender?.is);

/**
 * What began a turn: where the first signal it was handed that did not wait came from, the
 * first of any where all waited (ADR-0214), its runner where a word of the runner's own came
 * first (ADR-0237), and the product by itself where it was handed none.
 */
export function wakerOf(turn: Pick<RestAgentTurn, "woke">): TurnWaker {
  const first = turn.woke.find((signal) => !signal.waited) ?? turn.woke[0];
  return first === undefined ? "itself" : wakerFrom(first);
}

/** Where a turn's signals came from, each once, in the order it was handed them; none where the product began it. */
export function wakersOf(turn: Pick<RestAgentTurn, "woke">): readonly TurnWaker[] {
  if (turn.woke.length === 0) {
    return ["itself"];
  }
  return [...new Set(turn.woke.map(wakerFrom))];
}

/** The other agent accounts whose words a turn was handed, each once, as `@mira`. */
export const agentsBehind = (turn: Pick<RestAgentTurn, "woke">): readonly string[] => [
  ...new Set(
    turn.woke.flatMap((signal) =>
      wakerFrom(signal) === "agent" && signal.sender !== undefined ? [signal.sender.name] : [],
    ),
  ),
];

/**
 * How large a conversation is now, in tokens (ADR-0265): the conversation as the last request
 * of the last turn the product counted read it, which the console answers where that turn is
 * of the conversation as it stands. Nothing where it answers none: no turn of it was counted
 * yet, and after it began or was compacted the count of a turn before says nothing of it. The
 * console decides which by where the turn lies in the transcript (ADR-0270). The turn's moment
 * is its runner's and the conversation's may be the console's, so the two are never compared.
 */
export function contextOf(conversation: RestAgentConversation | null): number | undefined {
  return conversation?.last?.context ?? undefined;
}

type TurnCalls = Pick<RestAgentTurn, "tools" | "subagentTools" | "unknown">;

/** Whether a turn's record says that this of it is not known (ADR-0391). */
const isUnknown = (turn: Pick<RestAgentTurn, "unknown">, what: TurnUnknown): boolean =>
  turn.unknown?.includes(what) === true;

/** The tools a turn called by itself; nothing where they are not known, or not all of them. */
export const callsOf = (turn: TurnCalls): number | undefined =>
  isUnknown(turn, "tools") ? undefined : turn.tools;

/** The tools a turn's sub-agents called; nothing where they are not known, or not all of them. */
export const subagentCallsOf = (turn: TurnCalls): number | undefined =>
  isUnknown(turn, "subagentTools") ? undefined : turn.subagentTools;

/** Whether nobody heard how a turn ended: it is over, and how long it took is not known. */
export const endedUnheard = (turn: Pick<RestAgentTurn, "unknown">): boolean =>
  isUnknown(turn, "end");

/**
 * The products an account finished a turn with, by their drivers, as far as these turns and
 * sessions reach: whichever session it was in, since the one that is open may just have begun.
 */
export const finishedWith = (
  sessions: readonly Pick<RestAgentSession, "id" | "product">[],
  turns: readonly Pick<RestAgentTurn, "session" | "how">[],
): ReadonlySet<string> => {
  const driverOf = new Map(sessions.map(({ id, product }) => [id, product.driver]));
  return new Set(
    turns.flatMap(({ session, how }) => {
      const driver = how === "completed" ? driverOf.get(session) : undefined;
      return driver === undefined ? [] : [driver];
    }),
  );
};

/**
 * Whether a turn called no tool, by itself or through a sub-agent: a turn that asked nothing of
 * it. Nothing where that is not known (ADR-0391), which is no turn that called none: one call
 * that was heard of tells it all the same, whatever else was not.
 */
export const calledNoTool = (turn: TurnCalls): boolean | undefined =>
  turn.tools + turn.subagentTools > 0
    ? false
    : callsOf(turn) === undefined || subagentCallsOf(turn) === undefined
      ? undefined
      : true;

/**
 * What a number of turns came to: how many, how many called no tool, and the tokens of those
 * the product counted. What is not known of a turn is in no sum, and each sum is said with how
 * many turns it is of (ADR-0391).
 */
export interface TurnSums {
  readonly turns: number;
  readonly idle: number;
  /** The turns of which it is known whether they called a tool: what `idle` is of. */
  readonly toolsKnown: number;
  /** The turns whose calls are not known, or not all of them, their sub-agents' among them. */
  readonly callsNotKnown: number;
  /** What the turns called whose calls are known; nothing where none's are. */
  readonly tools: number | undefined;
  readonly subagentTools: number | undefined;
  /** The turns whose end nobody heard: how long they took is not known. */
  readonly unheard: number;
  /** The turns the product counted, and what they read; nothing where it counted none. */
  readonly counted: number;
  readonly read: number | undefined;
  /** What the counted turns wrote; nothing where the product said it of none. */
  readonly written: number | undefined;
  /**
   * Of what was read, the share that came from the product's cache, from 0 to 1, over the turns
   * that said it; nothing where none did, or where those read nothing.
   */
  readonly cachedShare: number | undefined;
  /**
   * Of the counted turns, how many said what they wrote, and how many what they read from the
   * cache: a turn written by a runner before 0.7.0 says neither, so each is `counted` at most.
   */
  readonly saidWritten: number;
  readonly saidCached: number;
}

/**
 * Whether a figure shown, what was written or the share from the cache, is of fewer turns than
 * the product counted (ADR-0265): a sum over the turns that said it is said with of how many,
 * where its reader sees no turn beside it that said nothing.
 */
export function partlySaid(
  sums: Pick<TurnSums, "counted" | "written" | "cachedShare" | "saidWritten" | "saidCached">,
): boolean {
  return (
    (sums.written !== undefined && sums.saidWritten < sums.counted) ||
    (sums.cachedShare !== undefined && sums.saidCached < sums.counted)
  );
}

export function turnSums(turns: readonly RestAgentTurn[]): TurnSums {
  let idle = 0;
  let toolsKnown = 0;
  let callsNotKnown = 0;
  let tools: number | undefined;
  let subagentTools: number | undefined;
  let unheard = 0;
  let counted = 0;
  let read = 0;
  let saidWritten = 0;
  let written = 0;
  // What the turns that said their cache read, and how much of it came from there.
  let saidCached = 0;
  let cachedOf = 0;
  let cached = 0;
  for (const turn of turns) {
    const none = calledNoTool(turn);
    toolsKnown += none === undefined ? 0 : 1;
    const own = callsOf(turn);
    const others = subagentCallsOf(turn);
    callsNotKnown += own === undefined || others === undefined ? 1 : 0;
    idle += none === true ? 1 : 0;
    tools = own === undefined ? tools : (tools ?? 0) + own;
    subagentTools = others === undefined ? subagentTools : (subagentTools ?? 0) + others;
    unheard += endedUnheard(turn) ? 1 : 0;
    if (turn.read !== null) {
      counted += 1;
      read += turn.read;
      if (turn.written !== null) {
        saidWritten += 1;
        written += turn.written;
      }
      if (turn.cached !== null) {
        saidCached += 1;
        cachedOf += turn.read;
        cached += Math.min(turn.cached, turn.read);
      }
    }
  }
  return {
    turns: turns.length,
    idle,
    toolsKnown,
    callsNotKnown,
    // Of no turn at all they are nought, and not unknown.
    tools: turns.length === 0 ? 0 : tools,
    subagentTools: turns.length === 0 ? 0 : subagentTools,
    unheard,
    counted,
    read: counted === 0 ? undefined : read,
    written: saidWritten === 0 ? undefined : written,
    cachedShare: cachedOf === 0 ? undefined : cached / cachedOf,
    saidWritten,
    saidCached,
  };
}

/** One step of a stretch and what its turns came to. */
export interface TurnStep extends TurnSums {
  readonly key: string;
  readonly start: Date;
}

/** What the turns one thing began came to. */
export interface TurnWakerSums extends TurnSums {
  readonly waker: TurnWaker;
}

/** What a stretch's turns came to: in all, step by step, and by what began them, the most first. */
export interface TurnFigures extends TurnSums {
  readonly steps: readonly TurnStep[];
  readonly wakers: readonly TurnWakerSums[];
}

/**
 * What began a stretch's turns as one bar in its parts, the most first: a bar tells so many
 * parts apart (`CHART_SERIES`), so the rest past them are `other`, with those that are.
 */
export function wakerShares(
  wakers: TurnFigures["wakers"],
): readonly { readonly waker: TurnWaker; readonly turns: number }[] {
  if (wakers.length <= CHART_SERIES) {
    return wakers;
  }
  const shown = wakers.filter((one) => one.waker !== "other").slice(0, CHART_SERIES - 1);
  const rest = wakers.filter((one) => !shown.includes(one));
  return [...shown, { waker: "other", turns: rest.reduce((sum, one) => sum + one.turns, 0) }];
}

/** The turns of a stretch by the step each began in, under the step's key. */
function turnsBySteps(
  turns: readonly RestAgentTurn[],
  period: TurnPeriod,
): ReadonlyMap<string, readonly RestAgentTurn[]> {
  const keyOf = period === "day" ? hourOf : dayOf;
  const byStep = new Map<string, RestAgentTurn[]>();
  for (const turn of turns) {
    const key = keyOf(new Date(turn.begun));
    byStep.set(key, [...(byStep.get(key) ?? []), turn]);
  }
  return byStep;
}

export function turnFigures(
  turns: readonly RestAgentTurn[],
  period: TurnPeriod,
  now: Date,
): TurnFigures {
  const byStep = turnsBySteps(turns, period);
  const wakers = new Map<TurnWaker, RestAgentTurn[]>();
  for (const turn of turns) {
    const waker = wakerOf(turn);
    wakers.set(waker, [...(wakers.get(waker) ?? []), turn]);
  }
  return {
    ...turnSums(turns),
    steps: turnSteps(period, now).map((step) => ({
      ...step,
      ...turnSums(byStep.get(step.key) ?? []),
    })),
    wakers: [...wakers]
      .map(([waker, begun]) => ({ waker, ...turnSums(begun) }))
      .sort((one, other) => other.turns - one.turns),
  };
}

/**
 * Whether what the newest of an account's turns has at work, itself or the sub-agents it left,
 * goes on still, by what the head of the page says the account is at: the turns were read at a
 * moment, and one that began after it is none of theirs. The console names the turn under way
 * by when it received its first event, which is the turn's `received`.
 */
export function newestGoesOn(
  turns: readonly RestAgentTurn[],
  readAt: Date,
  work: ShownWork | undefined,
): boolean {
  const newest = turns[0];
  if (newest === undefined || work === undefined) {
    return false;
  }
  return newest.how === "under_way"
    ? work.at === "turn" && Date.parse(work.since) === Date.parse(newest.received)
    : work.at === "subagents" &&
        work.turnEnded !== undefined &&
        Date.parse(work.turnEnded) <= readAt.getTime();
}

/**
 * Until when a turn is counted (ADR-0332): to its last event, and one under way to the moment
 * it goes on to, where the page knows it to, since a long command says nothing while it runs.
 */
export const turnUntil = (
  turn: Pick<RestAgentTurn, "how" | "last">,
  goesOnTo: number | undefined,
): number => {
  const last = Date.parse(turn.last);
  return turn.how === "under_way" ? Math.max(last, goesOnTo ?? last) : last;
};

/** How long an account was at work over a stretch, and of how much of it. */
export interface WorkedTime {
  /** In milliseconds; nothing where nobody heard any of the turns end (ADR-0391). */
  readonly worked: number | undefined;
  /** Of the time that passed since the figures begin, nights and all, from 0 to 1. */
  readonly share: number | undefined;
  /** Step by step, in milliseconds, as `turnSteps` has them, and nothing for one whose turns nobody heard end. */
  readonly steps: readonly (number | undefined)[];
}

/**
 * How long an account was at work over a stretch (ADR-0332): the time in which a turn ran or a
 * sub-agent went on past the turn that started it, each moment once however many ran in it. It
 * is out of the time since the stretch began, or since the figures do where they begin later:
 * where the reader reads less far back (`since`), or where there were more turns than the page
 * reads (`cut`). What the newest turn has at work counts up to `goesOnTo`, where it goes on. A
 * turn whose end nobody heard adds nothing: how long it took is not known (ADR-0391).
 */
export function workedTime(
  read: Pick<TurnsRead, "items" | "since" | "cut">,
  period: TurnPeriod,
  now: Date,
  goesOnTo?: number | undefined,
): WorkedTime {
  const steps = turnSteps(period, now);
  const end = Math.max(now.getTime(), goesOnTo ?? 0);
  const oldest = read.cut ? read.items.at(-1)?.begun : undefined;
  const begins = [periodStart(period, now).getTime(), Date.parse(read.since)];
  const start = Math.max(...begins, ...(oldest === undefined ? [] : [Date.parse(oldest)]));
  // The sub-agents the newest turn left, from the last that was heard of it on.
  const newest = read.items[0];
  const left =
    goesOnTo === undefined || newest === undefined || newest.how === "under_way"
      ? []
      : [[Date.parse(newest.subagentsAfter?.at(-1)?.from ?? newest.last), goesOnTo] as const];
  const spans = read.items
    .flatMap((turn) => [
      ...(endedUnheard(turn) ? [] : [[Date.parse(turn.begun), turnUntil(turn, goesOnTo)] as const]),
      ...(turn.subagentsAfter ?? []).map(
        (after) => [Date.parse(after.from), Date.parse(after.to)] as const,
      ),
    ])
    .concat(left)
    .map(([from, to]) => [Math.max(from, start), Math.min(to, end)] as const)
    .filter(([from, to]) => to > from)
    .sort(([one], [other]) => one - other);
  const worked = steps.map(() => 0);
  let done = start;
  let at = 0;
  for (const [begun, to] of spans) {
    // What of the span no span before it covered, a step at a time.
    let from = Math.max(begun, done);
    while (from < to) {
      while (at < steps.length - 1 && from >= (steps[at + 1]?.start.getTime() ?? end)) {
        at += 1;
      }
      const until = Math.min(to, steps[at + 1]?.start.getTime() ?? end);
      worked[at] = (worked[at] ?? 0) + (until - from);
      from = until;
    }
    done = Math.max(done, to);
  }
  const sum = worked.reduce((whole, one) => whole + one, 0);
  // Nought is said of turns that were heard to take none, and of no turn at all.
  const lost = (turns: readonly RestAgentTurn[], time: number): boolean =>
    time === 0 && turns.length > 0 && turns.every(endedUnheard);
  const inSteps = turnsBySteps(read.items, period);
  const known = !lost(read.items, sum);
  return {
    worked: known ? sum : undefined,
    share: known ? (end > start ? sum / (end - start) : 0) : undefined,
    steps: worked.map((time, step) =>
      lost(inSteps.get(steps[step]?.key ?? "") ?? [], time) ? undefined : time,
    ),
  };
}

/** The turns of one day, the newest first, and what they came to. */
export interface TurnDay extends TurnSums {
  readonly day: string;
  readonly items: readonly RestAgentTurn[];
}

/** Turns by the day they began on, on the page's clock, in the order they come: the newest first, as the command groups them. */
export function turnDays(turns: readonly RestAgentTurn[]): readonly TurnDay[] {
  const days = new Map<string, RestAgentTurn[]>();
  for (const turn of turns) {
    const day = dayOf(new Date(turn.begun));
    days.set(day, [...(days.get(day) ?? []), turn]);
  }
  return [...days].map(([day, items]) => ({ day, items, ...turnSums(items) }));
}

/** An account's turns of a stretch, as the page read them. */
export interface TurnsRead {
  /** The turns, the newest first. */
  readonly items: readonly RestAgentTurn[];
  /** Where they were read from: the stretch's start, or as far back as the reader reads where that is later (ADR-0230). */
  readonly since: string;
  readonly conversation: RestAgentConversation | null;
  /** Whether there were more than the page reads, so that the figures are of the latest alone. */
  readonly cut: boolean;
}

/**
 * The turns from a moment on, read a page of the console's at a time, newest first, until none
 * is left before or `atMost` are read; each page after the first goes on from where the one
 * before it ended, as the command's line for the turns before does.
 */
export async function readTurnsSince(
  read: (query: {
    readonly since: string;
    readonly before: string | undefined;
    readonly limit: number;
  }) => Promise<RestAgentTurns>,
  since: string,
  pageSize: number,
  atMost: number = TURNS_COUNTED_AT_MOST,
): Promise<TurnsRead> {
  const items: RestAgentTurn[] = [];
  let before: string | undefined;
  // The conversation as it stood when the first page was read: the stretch's figures end there.
  let conversation: RestAgentConversation | null | undefined;
  for (;;) {
    const page = await read({ since, before, limit: Math.min(pageSize, atMost - items.length) });
    items.push(...page.items);
    if (conversation === undefined) {
      conversation = page.conversation;
    }
    const oldest = page.items.at(-1);
    if (!page.more || oldest === undefined || items.length >= atMost) {
      return { items, since: page.since, conversation, cut: page.more };
    }
    before = oldest.received;
  }
}
