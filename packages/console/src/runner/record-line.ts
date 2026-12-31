import type { RunnerLine } from "../vocabulary.js";
import { BROWSER_NOT_STARTED, HEADLESS_TOOL } from "./browser.js";
import type { DriverEvent, Fact } from "./types.js";

// The lines a session's record holds in the runner's own words (ADR-0012,
// docs/specs/runner/the-transcript.md): each names itself in a fact, which a page reads to say it
// in its reader's language, and carries as facts what a sentence of it needs. What the product
// said of why stands under the first line of the text, as it came. What the drivers say alike is
// here as well.

type EventOf = Extract<DriverEvent, { type: "event" }>;

/** A line a driver writes on the record, by its name. */
export const lineEvent = (
  line: RunnerLine,
  text: string,
  data: Readonly<Record<string, Fact>> = {},
): EventOf => ({ type: "event", kind: "status", text, data: { line, ...data } });

/** One that says what went wrong. */
export const errorLine = (
  line: RunnerLine,
  text: string,
  data: Readonly<Record<string, Fact>> = {},
): EventOf => ({ type: "event", kind: "error", text, data: { line, ...data } });

/** A line with the product's own words of why under it, where it said any. */
export const withWhy = (line: string, why: string): string =>
  why.trim().length === 0 ? line : `${line}\n${why.trim()}`;

/** The turn was stopped: for a message that waited, or by whoever may. */
export const turnStopped = (forMessage: boolean): EventOf =>
  forMessage
    ? lineEvent("turn_stopped_for_message", "The turn was stopped for a message.")
    : lineEvent("turn_stopped", "The turn was stopped.");

/** The browser's server did not start, with the product's own reason where it gave one. */
export const browserNotStarted = (why = ""): EventOf =>
  lineEvent("no_browser", withWhy(BROWSER_NOT_STARTED, why), {
    install: HEADLESS_TOOL.install,
    node: HEADLESS_TOOL.node,
  });

/** The conversation the session was to go on with is not there: said by whom, and why. */
export const conversationAnew = (who: "product" | "agent", why: string): EventOf =>
  lineEvent(
    "conversation_anew",
    withWhy(`The ${who} could not go on with the conversation it had: a new one begins.`, why),
  );

/**
 * Why a product's process never started: that its command is not there, in words that say where
 * it is looked for, or what the system said of it.
 */
export const notStarted = (error: string, command?: string): EventOf =>
  /\bENOENT\b/.test(error)
    ? errorLine(
        "not_started",
        `The product could not be started: its command${command === undefined ? "" : ` ${command}`} was not found where the runner looks for programs. Install it, or put its folder on the PATH the runner is started with.`,
        { missing: true, ...(command === undefined ? {} : { command }) },
      )
    : errorLine("not_started", withWhy("The product could not be started.", error));

/**
 * How a product's process ended that nobody ended, with the end of what it wrote of it. `server`
 * is the command it was started as to answer the driver, for one that ended before it did.
 */
export const processEnded = (
  exit: { readonly code: number | null; readonly signal: string | null },
  errors: string,
  server?: string,
): EventOf =>
  errorLine(
    "process_ended",
    withWhy(
      `The product's process ended ${exit.signal === null ? `with code ${exit.code}` : `on ${exit.signal}`}${server === undefined ? "" : ` before it answered as its app server, which this driver speaks to (${server})`}.`,
      errors,
    ),
    {
      exit: exit.signal ?? `code ${exit.code}`,
      ...(server === undefined ? {} : { server }),
    },
  );

/** The product opened no session to work in, or says that nobody is signed in to it: in its words. */
export const noSession = (why: string): EventOf =>
  errorLine("no_session", withWhy("The product did not open a session.", why));

/**
 * What a driver itself found that no session opens by, which is a sentence of ours: the product
 * did not answer in `time`; it answered with a session it left `unnamed`; the account's settings
 * name none for a product that makes none from here (`unset`), no `environment` that one begins
 * in, or a `thread` that is none of the product's; it began none in the environment they name
 * (`refused`), which has its `page`; it speaks another version of the `protocol`; it is too `old`;
 * or its `sandbox` would allow more than was asked.
 */
export type NoSessionWhy =
  | "time"
  | "unnamed"
  | "unset"
  | "environment"
  | "thread"
  | "refused"
  | "protocol"
  | "old"
  | "sandbox";
export const noSessionSince = (
  why: NoSessionWhy,
  words: string,
  data: Readonly<Record<string, Fact>> = {},
): EventOf =>
  errorLine("no_session", `The product did not open a session: ${words}`, { why, ...data });
export const NO_ANSWER_IN_TIME = noSessionSince("time", "it did not answer in time.");
export const NO_SESSION_NAMED = noSessionSince("unnamed", "it answered without saying which.");
export const notSignedIn = (why: string): EventOf =>
  errorLine("not_signed_in", withWhy("The product is not signed in.", why));

/**
 * The product asked for leave, which nobody is at the terminal to give: the runner answered by
 * the account's mode, or the product refused itself. What was asked for stands under it.
 */
export const leaveAsked = (
  answer: "allowed" | "denied" | "unanswered",
  what: string,
  data: Readonly<Record<string, Fact>>,
): EventOf => ({
  type: "event",
  kind: "permission",
  text: withWhy(
    {
      allowed: "Allowed, with nobody at the terminal to ask.",
      denied: "Denied, with nobody at the terminal to ask.",
      unanswered: "Not answered: the agent offered no way to answer it.",
    }[answer],
    what,
  ),
  data: {
    line: `leave_${answer}` satisfies RunnerLine,
    answer: answer === "unanswered" ? "cancelled" : answer,
    ...data,
  },
});

export const modelRefused = (): EventOf =>
  errorLine("model_refused", "The model refused to answer.");

/**
 * The product's usage limit, as the product says it where it does: what the runner does of it is
 * a line of the runner's own (`limit_reached`).
 */
export const limitMet = (said: string): EventOf =>
  said.length === 0
    ? errorLine("limit_met", "The product's usage limit is reached.", { limit: "reached" })
    : { type: "event", kind: "error", text: said, data: { limit: "reached" } };

/**
 * A request to the model failed, and the product makes it again: the turn goes on. `attempt` is
 * which try it is, `null` where the product does not say, and the fact the console tells the
 * line by from an error a turn may end with; what the product said of why stands under it.
 */
export const askingAgain = (attempt: number | null, why = ""): EventOf =>
  errorLine(
    "asking_again",
    withWhy("The product is asking the model again after a request that failed.", why),
    { attempt },
  );

/** A turn that ended with an error: in the product's words, where it said any. */
export const turnFailed = (said: string, data?: Readonly<Record<string, Fact>>): EventOf =>
  said.length === 0
    ? errorLine("turn_failed", "The turn ended with an error.", data)
    : { type: "event", kind: "error", text: said, ...(data === undefined ? {} : { data }) };
