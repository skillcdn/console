import {
  type RestTranscriptEvent,
  RUNNER_LINES,
  type RunnerLine,
  type TranscriptKind,
  usageWindowName,
} from "../api.js";
import type { LanguagePack, Messages } from "../i18n/index.js";
import { formatInstant } from "./ui.js";

// A line of the runner's own on a session's record, in the reader's language (ADR-0012). The
// runner names each by the fact `line` and carries what its sentence needs as facts, and the
// sentence is the pack's: nothing is read off the text, which is English and is what is shown
// where the page knows no such line, or lacks a fact its sentence needs.

/** The facts of an event, read for a sentence: what a runner sent, so each is looked at before it is used. */
interface Facts {
  /** A word, or nothing for none and for an empty one. */
  readonly word: (name: string) => string | undefined;
  readonly count: (name: string) => number | undefined;
  /** A number as the page's language writes one. */
  readonly amount: (name: string) => string | undefined;
  /** Whether a fact says yes, and whether one says no: one that is not there says neither. */
  readonly has: (name: string) => boolean;
  readonly not: (name: string) => boolean;
  /** A moment, as the page's language writes one. */
  readonly moment: (name: string) => string | undefined;
}

function factsOf(data: RestTranscriptEvent["data"], tag: string): Facts {
  const word = (name: string): string | undefined => {
    const fact = data[name];
    return typeof fact === "string" && fact.length > 0 ? fact : undefined;
  };
  const count = (name: string): number | undefined => {
    const fact = data[name];
    return typeof fact === "number" ? fact : undefined;
  };
  return {
    word,
    count,
    amount: (name) => count(name)?.toLocaleString(tag),
    has: (name) => data[name] === true,
    not: (name) => data[name] === false,
    moment: (name) => {
      const fact = word(name);
      return fact === undefined || Number.isNaN(Date.parse(fact))
        ? undefined
        : formatInstant(fact, tag);
    },
  };
}

type Lines = Messages["agents"]["page"]["live"]["lines"];

/** The word of a pack for a value of a runner's, or nothing for a value the pack has none for. */
const named = (words: Readonly<Record<string, string>>, name: string | undefined) =>
  name !== undefined && Object.hasOwn(words, name) ? words[name] : undefined;

/** A sentence that needs every one of `needs`, or nothing where one is missing. */
function withAll<T extends readonly unknown[]>(
  needs: readonly [...{ [K in keyof T]: T[K] | undefined }],
  say: (...facts: T) => string,
): string | undefined {
  return needs.includes(undefined) ? undefined : say(...(needs as unknown as T));
}

/** The product's process, with how it ended as its system says it. */
const processOf = (facts: Facts, words: Lines): string => {
  const exit = facts.word("exit");
  return exit === undefined ? words.cut_by.product : words.process_ended(exit);
};

/** What cut the agent, and what the machine did since, each a sentence. */
function causes(facts: Facts, by: string | undefined, words: Lines): string[] | undefined {
  const cause = named(words.cut_by, by);
  if (cause === undefined) {
    return undefined;
  }
  const booted = facts.moment("booted");
  const again = booted === undefined ? [] : [words.cut_booted(booted)];
  // A machine that started again is said once, with its moment where that is known.
  return by === "machine" && booted !== undefined
    ? again
    : [by === "product" ? processOf(facts, words) : cause, ...again];
}

/** A cut is dated by the runner's last look where nothing saw it happen. */
const about = (by: string | undefined): boolean => by === "machine" || by === "lost";

const SENTENCES: Readonly<
  Record<RunnerLine, (facts: Facts, words: Lines, agents: Messages["agents"]) => string | undefined>
> = {
  not_started: (facts, words) =>
    facts.has("missing")
      ? words.not_found(facts.word("command"))
      : facts.has("unnamed")
        ? words.not_named
        : words.not_started,
  no_session: (facts, { no_session: words }) => {
    // Without a reason of the driver's it is the product's own, which stands under the line.
    switch (facts.word("why")) {
      case undefined:
        return words.plain;
      case "time":
        return words.time;
      case "unnamed":
        return words.unnamed;
      case "unset":
        return words.unset;
      case "environment":
        return words.environment;
      case "thread":
        return words.thread;
      case "refused":
        return withAll([facts.word("page")], words.refused);
      case "protocol":
        return withAll([facts.word("theirs"), facts.word("ours")], words.protocol);
      case "old":
        return withAll([facts.word("version"), facts.word("oldest")], words.old);
      case "sandbox":
        return withAll([facts.word("sandbox"), facts.word("asked")], words.sandbox);
      default:
        return undefined;
    }
  },
  not_signed_in: (_, words) => words.not_signed_in,
  started: (facts, words) => {
    const asked = facts.word("asked");
    const sandbox = facts.word("sandbox");
    const mode = facts.word("mode");
    if (asked === undefined || (sandbox ?? mode) === undefined) {
      return words.started;
    }
    return sandbox === undefined
      ? withAll([mode, asked], words.started_in_mode)
      : words.started_in_sandbox(sandbox, asked, !facts.not("known"));
  },
  goes_on: (_, words) => words.goes_on,
  conversation_anew: (facts, words) =>
    facts.not("keeps")
      ? words.conversation_each
      : facts.word("by") === "environment"
        ? words.conversation_elsewhere
        : words.conversation_anew,
  compacted: (facts, words) => words.compacted(facts.amount("before")),
  not_compacted: (_, words) => words.not_compacted,
  asking_again: (_, words) => words.asking_again,
  model_refused: (_, words) => words.model_refused,
  turn_refused: (_, words) => words.turn_refused,
  turn_failed: (_, words) => words.turn_failed,
  process_ended: (facts, words) =>
    withAll([facts.word("exit"), facts.word("server")], words.process_ended_before) ??
    processOf(facts, words),
  turn_stopped: (_, words) => words.turn_stopped,
  turn_stopped_for_message: (_, words) => words.turn_stopped_for_message,
  turn_without_leave: (_, words) => words.turn_without_leave,
  turn_at_length: (_, words) => words.turn_at_length,
  turn_at_requests: (_, words) => words.turn_at_requests,
  turn_waits: (_, words) => words.turn_waits,
  turn_goes_on: (facts, words) =>
    facts.not("seen") ? words.turn_goes_on_unseen : words.turn_goes_on,
  call_interrupted: (_, words) => words.call_interrupted,
  pictures_refused: (_, words) => words.pictures_refused,
  model_kept: (facts, words) => withAll([facts.word("model")], words.model_kept),
  session_kept: (_, words) => words.session_kept,
  session_not_used: (facts, words) =>
    withAll([facts.word("named"), facts.word("session")], (named, session) =>
      words.session_not_used(named, session, facts.moment("since")),
    ),
  turn_unheard: (_, words) => words.turn_unheard,
  report_cut: (facts, words) => withAll([facts.count("left")], words.report_cut),
  report_elsewhere: (_, words) => words.report_elsewhere,
  subagent_over: (facts, words) => named(words.subagent_over, facts.word("over")),
  subagent_again: (_, words) => words.subagent_again,
  no_browser: (facts, words) =>
    facts.has("refused")
      ? words.browser_refused
      : withAll([facts.word("install"), facts.word("node")], words.no_browser),
  other_browser_off: (facts, words) =>
    withAll([facts.word("servers"), facts.word("remove")], words.other_browser_off),
  own_mode: (facts, words) =>
    withAll([facts.word("asked")], (asked) =>
      facts.not("offered")
        ? words.mode_not_offered(asked, facts.word("offers"))
        : words.own_mode(asked),
    ),
  leave_allowed: (_, words) => words.leave_allowed,
  leave_denied: (_, words) => words.leave_denied,
  leave_unanswered: (_, words) => words.leave_unanswered,
  plan: (_, words) => words.plan,
  session_ended: (facts, words, agents) =>
    withAll([named(agents.page.sessions.ends, facts.word("ended"))], words.session_ended),
  waits_for_subagents: (facts, words) =>
    withAll(
      [named(words.ends_for, facts.word("for")), facts.count("agents"), facts.count("minutes")],
      words.waits_for_subagents,
    ),
  waited_for_subagents: (facts, words) =>
    withAll(
      [named(words.ends_for, facts.word("for")), facts.count("agents"), facts.count("minutes")],
      words.waited_for_subagents,
    ),
  product_updated: (facts, words) =>
    withAll([facts.word("from"), facts.word("to")], words.product_updated),
  signed_anew: (_, words) => words.signed_anew,
  runner_updated: (facts, words) =>
    withAll([facts.word("from"), facts.word("to")], words.runner_updated),
  runner_changed: (_, words) => words.runner_changed,
  settings_changed: (_, words) => words.settings_changed,
  woken: (facts, { woken: words }) => {
    switch (facts.word("woken")) {
      case "newer":
        return withAll([facts.word("console"), facts.word("runs")], words.newer);
      case "product":
        return words.product(facts.word("started"));
      case "sign_in":
        return withAll([facts.moment("until")], words.sign_in);
      default:
        return undefined;
    }
  },
  update_told: (facts, words) =>
    withAll([facts.word("to")], (to) =>
      facts.has("unread")
        ? words.update_unread(facts.word("from"), to)
        : words.update_told(facts.word("from"), to, facts.word("file")),
    ),
  usage_near: (facts, words, agents) =>
    withAll([facts.word("usage")], (window) =>
      words.usage_near(
        usageWindowName(agents.usage, window),
        facts.count("used"),
        facts.moment("resets"),
      ),
    ),
  limit_met: (_, words) => words.limit_met,
  limit_reached: (facts, words) => words.limit_reached(facts.moment("until")),
  limit_back: (facts, words) => withAll([facts.moment("since")], words.limit_back),
  cut: (facts, words) => {
    const by = facts.word("cut");
    const at = facts.moment("at");
    const why = causes(facts, by, words);
    const times = facts.count("times");
    const until = facts.moment("until");
    return at === undefined || why === undefined
      ? undefined
      : [
          words.cut(at, about(by)),
          ...why,
          ...(times === undefined ? [] : [words.cut_again(times, until)]),
        ].join(" ");
  },
  cut_back: (facts, words) => {
    const by = facts.word("by");
    const at = facts.moment("at");
    const why = causes(facts, by, words);
    return at === undefined || why === undefined
      ? undefined
      : [words.cut_back(at, about(by)), ...why].join(" ");
  },
  sent_again: (facts, words) => withAll([facts.word("numbers")], words.sent_again),
  never_taken: (facts, words) => withAll([facts.word("numbers")], words.never_taken),
  outcome_unknown: (facts, words) => {
    const numbers = facts.word("numbers");
    return numbers === undefined
      ? words.outcome_unknown_own
      : words.outcome_unknown(numbers, facts.count("older"));
  },
  let_go_after_reset: (facts, words) => withAll([facts.word("let_go")], words.let_go_after_reset),
  own_reset_stopped: (facts, words) => withAll([facts.word("let_go")], words.own_reset_stopped),
  own_reset_replaced: (facts, words) =>
    withAll([facts.word("let_go"), facts.word("stands")], words.own_reset_replaced),
  unsent: (facts, words) => withAll([facts.count("let_go")], words.unsent),
  unknown_output: (facts, words) =>
    withAll([facts.word("version"), facts.word("newest")], (version, newest) =>
      words.unknown_output(facts.word("type"), version, newest),
    ),
  version_untried: (facts, words) =>
    withAll([facts.word("version"), facts.word("newest")], (version, newest) =>
      words.version_untried(
        version,
        newest,
        facts.count("unread") === undefined ? undefined : (facts.word("types") ?? ""),
      ),
    ),
  product_changed: (facts, words) =>
    withAll([facts.word("from"), facts.word("to")], words.product_changed),
};

/** What stands beside a line's sentence as facts, since the sentence does not say it; a sub-agent's name beside every one. */
const RUNS_WITH = ["model", "effort", "version", "mode"];
const BESIDE: Readonly<Partial<Record<RunnerLine, readonly string[]>>> = {
  started: RUNS_WITH,
  goes_on: RUNS_WITH,
  asking_again: ["attempt"],
  turn_failed: ["subtype"],
};

const LINES: ReadonlySet<unknown> = new Set(RUNNER_LINES);

/** The kinds of event a runner writes its lines as: another that names one is not the runner's word. */
const KINDS: ReadonlySet<TranscriptKind> = new Set(["status", "error", "permission"]);

export interface ReadLine {
  /** The sentence, in the reader's language. */
  readonly text: string;
  /** What stands under it as it came: the product's own words of why, or nothing. */
  readonly rest: string;
  /** Whether a fact is shown beside it, by its name. */
  readonly shows: (fact: string) => boolean;
}

/** A line of the runner's own as the page says it, or nothing for an event that is none, or that the page has no sentence for. */
export function runnerLine(
  event: Pick<RestTranscriptEvent, "kind" | "data" | "text">,
  pack: LanguagePack,
): ReadLine | undefined {
  const name = event.data.line;
  if (!KINDS.has(event.kind) || !LINES.has(name)) {
    return undefined;
  }
  const line = name as RunnerLine;
  const text = SENTENCES[line](
    factsOf(event.data, pack.tag),
    pack.messages.agents.page.live.lines,
    pack.messages.agents,
  );
  if (text === undefined) {
    return undefined;
  }
  const first = event.text.indexOf("\n");
  return {
    text,
    rest: first === -1 ? "" : event.text.slice(first + 1).trim(),
    shows: (fact) => fact === "subagent" || (BESIDE[line]?.includes(fact) ?? false),
  };
}
