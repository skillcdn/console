import { parseVersion } from "../compat.js";
import { MAX_RUNNER_LINE_LENGTH } from "../limits.js";
import type { KeptBySource, RunnerState } from "../runner/runner.js";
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
  const began: unknown = "began" in json ? json.began : undefined;
  const unknown: unknown = "unknown" in json ? json.unknown : undefined;
  const newer: unknown = "newer" in json ? json.newer : undefined;
  const version: unknown = "version" in json ? json.version : undefined;
  const product: unknown = "product" in json ? json.product : undefined;
  const signIn: unknown = "signIn" in json ? json.signIn : undefined;
  const lasting: unknown = "lasting" in json ? json.lasting : undefined;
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
  /**
   * A moment in milliseconds since the epoch, or nothing for anything else: a number past what
   * a date holds would fail the runner at every start, where it says the moment in words.
   */
  const momentOf = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 1e14
      ? value
      : undefined;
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
    ...(Array.isArray(kept)
      ? {
          kept: kept
            .filter((number): number is number => momentOf(number) !== undefined)
            .slice(0, 50),
        }
      : {}),
    // When the conversation kept began (ADR-0166): nothing for a file of before, or a number that
    // is none. One ahead of the machine's clock is the runner's to hold to it, which knows the time.
    ...(momentOf(began) === undefined ? {} : { began: momentOf(began) }),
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

/** How many names a wake source's file holds at the most, and how long a name and what stands under it may be. */
export const MAX_KEPT_NAMES = 2000;
const MAX_KEPT_LENGTH = 200;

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
