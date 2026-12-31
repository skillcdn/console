import { MAX_SOURCE_KEPT, MAX_SOURCE_KEPT_LENGTH } from "../agent-hosting.js";
import { parseVersion } from "../compat.js";
import { MAX_RUNNER_LINE_LENGTH } from "../limits.js";
import { type AtWork, CUT_BY, type Cut, type CutBy } from "../runner/cut.js";
import {
  MAX_OPEN_TURNS,
  MAX_RANGES,
  type NumberRange,
  rangesOf,
  STANDINGS,
} from "../runner/ranges.js";
import type { KeptBySource, RunnerState } from "../runner/runner.js";
import type { OpenTurn } from "../runner/told.js";
import { hasForbiddenCodePoint } from "../text.js";

// The runner's own files under the desk's `work/`, as `console runner` reads them back and
// writes them (ADR-0085, ADR-0166): its state between its own restarts, and what each wake
// source keeps. A file of the desk may hold anything, whatever wrote it: what is read of one is
// data, bounded, and nothing where it does not read.

/**
 * A version of the product as the runner writes one (ADR-0206), a line as the console takes it:
 * an agent over the protocol may say a long one, or one in letters past ASCII. Nothing for
 * anything else.
 */
const productLineOf = (value: unknown): string | undefined =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_RUNNER_LINE_LENGTH &&
  value === value.trim() &&
  !hasForbiddenCodePoint(value)
    ? value
    : undefined;

/** How long a moment the state holds may be, and the longest lead a runner says a sign-in's end at, in days. */
const MAX_INSTANT_LENGTH = 40;
const MAX_SIGN_IN_LEAD = 366;

/**
 * A moment in milliseconds since the epoch, or nothing for anything else: a number past what a
 * date holds would fail the runner at every start, where it says the moment in words.
 */
const momentOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 1e14
    ? value
    : undefined;

/** One entry of a list of signals: a range, or a number alone, as a file of a runner before this one has it, which is a range of one. */
const rangeIn = (one: unknown): NumberRange[] => {
  const alone = momentOf(one);
  if (alone !== undefined) {
    return [[alone, alone]];
  }
  const from = Array.isArray(one) && one.length === 2 ? momentOf(one[0]) : undefined;
  const to = Array.isArray(one) && one.length === 2 ? momentOf(one[1]) : undefined;
  return from !== undefined && to !== undefined && from <= to ? [[from, to]] : [];
};

/** Signals as ranges (ADR-0384), bounded. None for what is no list. */
const rangesIn = (value: unknown): NumberRange[] =>
  rangesOf([], (Array.isArray(value) ? value : []).flatMap(rangeIn)).slice(-MAX_RANGES);

/** How long the name of a model may be, as a runner keeps the one a conversation was begun with. */
const MAX_MODEL_LENGTH = 200;

/** How long the name of a conversation at a product may be, as the account's settings hold one. */
const MAX_NAMED_LENGTH = 100;
/** And how long an environment's there, which is two ids in one. */
const MAX_ENVIRONMENT_LENGTH = 200;

/** How long the line that names a tool call may be, and how the product's process ended (ADR-0321). */
const MAX_CALL_LENGTH = 200;
const MAX_DETAIL_LENGTH = 60;

const wordsOf = (value: unknown, most: number): string | undefined =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= most &&
  !/[\r\n]/.test(value) &&
  !hasForbiddenCodePoint(value)
    ? value
    : undefined;

/** What an agent at work and one that was cut have in common, as the state writes it. */
function workOf(json: Readonly<Record<string, unknown>>) {
  const session =
    typeof json.session === "string" && /^[0-9a-f-]{1,64}$/i.test(json.session)
      ? json.session
      : undefined;
  const call = wordsOf(json.call, MAX_CALL_LENGTH);
  const summed = rangesIn(json.summed);
  return {
    since: momentOf(json.since),
    session,
    rest: {
      turn: json.turn !== false,
      ...(json.away === true ? { away: true as const } : {}),
      signals: rangesIn(json.signals),
      ...(summed.length === 0 ? {} : { summed }),
      ...(call === undefined ? {} : { call }),
    },
  };
}

const recordOf = (value: unknown): Readonly<Record<string, unknown>> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : undefined;

/** The turns that are not known to be over (ADR-0384), no more than a runner writes down: one that does not read is left out. */
const turnsOf = (value: unknown): OpenTurn[] =>
  (Array.isArray(value) ? value : []).slice(-MAX_OPEN_TURNS).flatMap((one: unknown) => {
    const json = recordOf(one);
    if (json === undefined || !Array.isArray(json.signals)) {
      return [];
    }
    const says = recordOf(json.says);
    const doubt = recordOf(json.doubt);
    return [
      {
        signals: rangesIn(json.signals),
        says: { said: rangesIn(says?.said), named: rangesIn(says?.named) },
        ...(doubt === undefined
          ? {}
          : { doubt: { ranges: rangesIn(doubt.ranges), more: momentOf(doubt.more) ?? 0 } }),
        ...(json.tells === true ? { tells: true } : {}),
        ...(json.cut === true ? { cut: true } : {}),
        ...(json.elsewhere === true ? { elsewhere: true } : {}),
      },
    ];
  });

/** What the agent was at work with when the state was written (ADR-0321); nothing where it does not read. */
function atWorkOf(value: unknown): AtWork | undefined {
  const json = recordOf(value);
  if (json === undefined) {
    return undefined;
  }
  const { since, session, rest } = workOf(json);
  const seen = momentOf(json.seen);
  const ended = (["stopped", "updated", "changed"] as const).find((how) => how === json.ended);
  return since === undefined || seen === undefined || session === undefined
    ? undefined
    : { since, seen, session, ...rest, ...(ended === undefined ? {} : { ended }) };
}

/** The work that was cut and not done with (ADR-0321); nothing where it does not read. */
function cutOf(value: unknown): Cut | undefined {
  const json = recordOf(value);
  if (json === undefined) {
    return undefined;
  }
  const { since, session, rest } = workOf(json);
  const at = momentOf(json.at);
  const by = CUT_BY.find((one): one is CutBy => one === json.by);
  const times = momentOf(json.times);
  const booted = momentOf(json.booted);
  const until = momentOf(json.until);
  const detail = wordsOf(json.detail, MAX_DETAIL_LENGTH);
  return since === undefined || at === undefined || by === undefined || times === undefined
    ? undefined
    : {
        since,
        at,
        by,
        times,
        ...rest,
        ...(booted === undefined ? {} : { booted }),
        ...(until === undefined ? {} : { until }),
        ...(detail === undefined ? {} : { detail }),
        ...(session === undefined ? {} : { session }),
      };
}

/** What the runner keeps between its own restarts, as its file says it; nothing for a file that does not read. */
export function runnerStateOf(text: string | undefined): RunnerState | undefined {
  if (text === undefined) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof json !== "object" || json === null) {
    return undefined;
  }
  const delivered = "delivered" in json ? json.delivered : undefined;
  const conversation = "conversation" in json ? json.conversation : undefined;
  const driver = "driver" in json ? json.driver : undefined;
  const limited = "limited" in json ? json.limited : undefined;
  const kept: unknown = "kept" in json ? json.kept : undefined;
  const told = recordOf("told" in json ? json.told : undefined);
  const began: unknown = "began" in json ? json.began : undefined;
  const chat: unknown = "chat" in json ? json.chat : undefined;
  const outside: unknown = "outside" in json ? json.outside : undefined;
  const unknown: unknown = "unknown" in json ? json.unknown : undefined;
  const newer: unknown = "newer" in json ? json.newer : undefined;
  const version: unknown = "version" in json ? json.version : undefined;
  const product: unknown = "product" in json ? json.product : undefined;
  const signIn: unknown = "signIn" in json ? json.signIn : undefined;
  const lasting: unknown = "lasting" in json ? json.lasting : undefined;
  const unsure: unknown = "unsure" in json ? json.unsure : undefined;
  const unsureMore: unknown = "unsureMore" in json ? json.unsureMore : undefined;
  const turns = turnsOf("turns" in json ? json.turns : undefined);
  const fresh: unknown = "fresh" in json ? json.fresh : undefined;
  const begunWith: unknown = "begunWith" in json ? json.begunWith : undefined;
  const named: unknown = "named" in json ? json.named : undefined;
  const begunIn: unknown = "begunIn" in json ? json.begunIn : undefined;
  const unbegun: unknown = "unbegun" in json ? json.unbegun : undefined;
  /** A moment as the runner or the console writes one, kept as it is written. */
  const instantOf = (value: unknown): string | undefined =>
    typeof value === "string" &&
    value.length <= MAX_INSTANT_LENGTH &&
    !hasForbiddenCodePoint(value) &&
    Number.isFinite(Date.parse(value))
      ? value
      : undefined;
  if (typeof delivered !== "number" || !Number.isSafeInteger(delivered) || delivered < 0) {
    return undefined;
  }
  const atWork = atWorkOf("atWork" in json ? json.atWork : undefined);
  const cut = cutOf("cut" in json ? json.cut : undefined);
  const since =
    typeof limited === "object" && limited !== null && "since" in limited
      ? momentOf(limited.since)
      : undefined;
  return {
    delivered,
    conversation:
      typeof conversation === "string" && conversation.length > 0 && conversation.length <= 200
        ? conversation
        : undefined,
    // The driver the conversation was begun under, as a registry spells one.
    driver:
      typeof driver === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(driver) ? driver : undefined,
    // The usage limit the agent is not back from (ADR-0150): since when, and until when where the product said.
    ...(since === undefined || typeof limited !== "object" || limited === null
      ? {}
      : {
          limited: {
            since,
            until: "until" in limited ? momentOf(limited.until) : undefined,
          },
        }),
    // The signals the record has as delivered that the agent never read: taken from the stream once more.
    ...(Array.isArray(kept) ? { kept: rangesIn(kept) } : {}),
    // What the agent was told already (ADR-0384), by how it stands: ranges of signals' numbers.
    ...(told === undefined
      ? {}
      : {
          told: Object.fromEntries(
            STANDINGS.flatMap((how) => {
              const ranges = told[how];
              return Array.isArray(ranges) ? [[how, rangesIn(ranges)]] : [];
            }),
          ),
        }),
    // When the conversation kept began (ADR-0166): nothing for a file of before, or a number that
    // is none. One ahead of the machine's clock is the runner's to hold to it, which knows the time.
    ...(momentOf(began) === undefined ? {} : { began: momentOf(began) }),
    // When the agent was last told how it writes at a team's chat (ADR-0248): held to the
    // machine's clock by the runner too.
    ...(momentOf(chat) === undefined ? {} : { chat: momentOf(chat) }),
    // And how it takes people outside its organization (ADR-0373).
    ...(momentOf(outside) === undefined ? {} : { outside: momentOf(outside) }),
    // The processes that last and that the agent was told of (ADR-0293): each a number and a
    // moment, a few dozen at the most.
    ...(Array.isArray(lasting)
      ? {
          lasting: lasting
            .filter(
              (key): key is string => typeof key === "string" && /^\d{1,10}:\d{1,16}$/.test(key),
            )
            .slice(-64),
        }
      : {}),
    // The kinds of output a driver had no reading for that a record says already (ADR-0182):
    // each a line of the driver's own words, of printable ASCII, a few dozen at the most.
    ...(Array.isArray(unknown)
      ? {
          unknown: unknown
            .filter(
              (what): what is string => typeof what === "string" && /^[ -~]{1,80}$/.test(what),
            )
            .slice(0, 32),
        }
      : {}),
    // The console's version the agent was told a newer command exists for (ADR-0182): a version
    // as the package spells one, or nothing.
    ...(typeof newer === "string" && parseVersion(newer) !== undefined ? { newer } : {}),
    // The version up to which the agent was told what an update asks of an account (ADR-0187):
    // a version as the package spells one, or nothing, as a file of before has it.
    ...(typeof version === "string" && parseVersion(version) !== undefined ? { version } : {}),
    // What the agent was at work with as the state was written, and the work that was cut and
    // that it is not done with (ADR-0321).
    ...(atWork === undefined ? {} : { atWork }),
    ...(cut === undefined ? {} : { cut }),
    // The signals of which it is not known whether the product took them (ADR-0384), which the
    // agent is named with its next message: ranges of signals' numbers, and how many more the
    // runner counts and names no more.
    ...(Array.isArray(unsure) ? { unsure: rangesIn(unsure) } : {}),
    ...(momentOf(unsureMore) === undefined ? {} : { unsureMore: momentOf(unsureMore) }),
    // The turns that may run still where the product works, each with what its end settles.
    ...(turns.length === 0 ? {} : { turns }),
    // Whether the conversation before was let go and the product named none since (ADR-0382).
    ...(fresh === true ? { fresh: true as const } : {}),
    // The model the conversation was begun with, where its driver said one (ADR-0382): a name
    // in a line, or `null` for none said.
    ...(begunWith === null
      ? { begunWith: null }
      : wordsOf(begunWith, MAX_MODEL_LENGTH) === undefined
        ? {}
        : { begunWith: wordsOf(begunWith, MAX_MODEL_LENGTH) }),
    // The conversation at the product the settings named (ADR-0392), `null` where they named none.
    ...(named === null
      ? { named: null }
      : wordsOf(named, MAX_NAMED_LENGTH) === undefined
        ? {}
        : { named: wordsOf(named, MAX_NAMED_LENGTH) }),
    // The environment at the product the conversation kept began in (ADR-0409), and that no turn
    // is known to have begun in that conversation.
    ...(wordsOf(begunIn, MAX_ENVIRONMENT_LENGTH) === undefined
      ? {}
      : { begunIn: wordsOf(begunIn, MAX_ENVIRONMENT_LENGTH) }),
    ...(unbegun === true ? { unbegun: true as const } : {}),
    // The product as a runner kept it current (ADR-0206): the version it last started as, when
    // the agent was last told, the version of the command that told it, and the version it was
    // last asked of to tell whom it reports to, each left out where it reads as none.
    ...(typeof product === "object" && product !== null && !Array.isArray(product)
      ? {
          product: {
            ...("started" in product && productLineOf(product.started) !== undefined
              ? { started: productLineOf(product.started) }
              : {}),
            ...("said" in product && momentOf(product.said) !== undefined
              ? { said: momentOf(product.said) }
              : {}),
            ...("under" in product &&
            typeof product.under === "string" &&
            parseVersion(product.under) !== undefined
              ? { under: product.under }
              : {}),
            ...("reported" in product && productLineOf(product.reported) !== undefined
              ? { reported: productLineOf(product.reported) }
              : {}),
          },
        }
      : {}),
    // The product's sign-in (ADR-0261): the end the leads are counted for, the smallest lead
    // said for it, a whole number of days, and when the secret was set that was said to carry
    // no day, each left out where it reads as none.
    ...(typeof signIn === "object" && signIn !== null && !Array.isArray(signIn)
      ? {
          signIn: {
            ...("end" in signIn && instantOf(signIn.end) !== undefined
              ? { end: instantOf(signIn.end) }
              : {}),
            ...("said" in signIn &&
            typeof signIn.said === "number" &&
            Number.isInteger(signIn.said) &&
            signIn.said > 0 &&
            signIn.said <= MAX_SIGN_IN_LEAD
              ? { said: signIn.said }
              : {}),
            ...("day" in signIn && instantOf(signIn.day) !== undefined
              ? { day: instantOf(signIn.day) }
              : {}),
          },
        }
      : {}),
  };
}

/** The words of a state file that list signals, wherever in it they stand. */
const SIGNALS: ReadonlySet<string> = new Set([
  ...["kept", "unsure", "signals", "summed", "ranges", "said", "named"],
  ...STANDINGS,
]);

/** A word of a state file as two of them are compared: signals as their ranges, whichever way they are listed, and an object's words in one order. */
const comparedAs = (value: unknown, name: string): unknown => {
  if (Array.isArray(value)) {
    const ranges = SIGNALS.has(name) ? value.flatMap(rangeIn) : [];
    return SIGNALS.has(name) && ranges.length === value.length
      ? rangesOf([], ranges)
      : value.map((one: unknown) => comparedAs(one, ""));
  }
  const json = recordOf(value);
  return json === undefined
    ? value
    : Object.keys(json)
        .sort()
        .map((key) => [key, comparedAs(json[key], key)]);
};

/**
 * The words of a state file that `runnerStateOf` does not read, or not whole: one a later release
 * wrote, or wrote another way, and one that something else spoiled. Whoever hands a state on
 * says them, so that what is not taken along is not lost in silence (ADR-0392).
 */
export function notReadIn(text: string | undefined): string[] {
  if (text === undefined) {
    return [];
  }
  let written: Readonly<Record<string, unknown>> | undefined;
  try {
    written = recordOf(JSON.parse(text));
  } catch {
    written = undefined;
  }
  if (written === undefined) {
    return ["all of it"];
  }
  const read = recordOf(JSON.parse(JSON.stringify(runnerStateOf(text) ?? {}))) ?? {};
  const as = (state: Readonly<Record<string, unknown>>, key: string): string | undefined =>
    JSON.stringify(comparedAs(state[key], key));
  return Object.keys(written).filter((key) => as(written, key) !== as(read, key));
}

/** How many names a wake source's file holds at the most, and how long a name and what stands under it may be. */
export const MAX_KEPT_NAMES = MAX_SOURCE_KEPT;
const MAX_KEPT_LENGTH = MAX_SOURCE_KEPT_LENGTH;

/**
 * What a wake source kept under a runner before this one (ADR-0166), as its file says it: the
 * names it keeps with what stands under each, the oldest first, and nothing for a file that
 * does not read. Read as data: a pair that is none, or longer than a name is, is left out, and
 * no more is read than a source keeps. What a name and what stands under it mean is the
 * source's own, which holds each to its shape when it starts.
 */
export function keptBySourceOf(text: string | undefined): KeptBySource | undefined {
  if (text === undefined) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(json)) {
    return undefined;
  }
  const kept: [string, string][] = [];
  for (const pair of json.slice(-MAX_KEPT_NAMES)) {
    if (!Array.isArray(pair) || pair.length !== 2) {
      continue;
    }
    const [name, value]: unknown[] = pair;
    if (
      typeof name === "string" &&
      typeof value === "string" &&
      name.length > 0 &&
      name.length <= MAX_KEPT_LENGTH &&
      value.length <= MAX_KEPT_LENGTH
    ) {
      kept.push([name, value]);
    }
  }
  return kept;
}

/** What a wake source keeps, as its file holds it: the latest names, no more than are read back. */
export const keptFileOf = (kept: KeptBySource): string =>
  `${JSON.stringify(kept.slice(-MAX_KEPT_NAMES))}\n`;
