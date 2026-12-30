import {
  MAX_REPORT_BYTES,
  MAX_REPORT_EVENTS,
  MAX_REPORT_RANGES,
  MAX_REPORT_TEXT_LENGTH,
  MAX_RUNNER_LINE_LENGTH,
  MAX_SIGNAL_KEY_LENGTH,
} from "../limits.js";
import { type AgentReport, agentReportSchema, RUNNER_CHOICE } from "../schemas.js";
import { countedOf, inputOf, lineOf, resultOf } from "./claude.js";
import { type NumberRange, rangesOf } from "./ranges.js";
import { cutShown, redactorOf } from "./redact.js";
import { looksHanded, type TurnRead, turnReadIn } from "./turn-read.js";

// What a session of Claude Code reports of one turn through the console (ADR-0383), made from
// the product's own record of its conversation: the file a hook of the product's is handed the
// path of. Read with what the `claude` driver reads the same lines with as the product prints
// them, by their shape alone and never as a whole line: the file holds much that is no part of
// a turn, what the product was told of its account among it. Written from what Claude Code
// 2.1.358 wrote of a turn that ran a command (2026-12-28); a line of another shape is passed
// over. Of what a text may hold, a sign-in of the console alone is taken out here, by its shape:
// the console takes the account's secrets out as it takes the report, with the values it holds.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** Takes a sign-in of the console out of a text, and nothing else: no value of the account's is known here. */
const redact = redactorOf([]);
/**
 * A session at the product's provider as the product tags one: `cse_…` where it names the session
 * to itself, `session_…` in the address of its page. What follows the tag is the same in both, as
 * the product's documentation says.
 */
const TAGGED = /^(?:cse|session)_([A-Za-z0-9]{1,100})$/;

/** Which conversation of the provider's a session's name is of, whatever tag it wears: nothing for what the product tags as none. */
export function claudeConversationOf(session: string | undefined): string | undefined {
  return session === undefined ? undefined : TAGGED.exec(session)?.[1];
}

/** How a report is named: what the console takes as a signal's key. */
const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
/** A name as the console takes one, a model's or a tool's: anything else is left out, never mended. */
const nameOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.length <= MAX_RUNNER_LINE_LENGTH && RUNNER_CHOICE.test(value)
    ? value
    : undefined;

/** What a hook of the product's is handed on its standard input, as far as a report reads it. */
export interface ClaudeHook {
  /**
   * The session at the provider's that the product runs in, as it names it in the environment of
   * what it starts there (`CLAUDE_CODE_REMOTE_SESSION_ID`): nothing on a machine of one's own.
   * What the hook is handed as `session_id` is another id, of the product's record there.
   */
  readonly session: string | undefined;
  /** Which hook ran: a report made by `Stop` says that the turn is over. */
  readonly event: string | undefined;
  /** Where the product keeps its record of the conversation. */
  readonly transcript: string | undefined;
  /** The level of effort the session runs at, where the product says. */
  readonly effort: string | undefined;
}

/** What a hook of the session `session` was handed, read by its shape: nothing for what is no object. */
export function claudeHookOf(input: string, session: string | undefined): ClaudeHook | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return undefined;
  }
  if (!isObject(parsed)) {
    return undefined;
  }
  return {
    session: claudeConversationOf(session) === undefined ? undefined : session,
    event: textOf(parsed.hook_event_name),
    transcript: textOf(parsed.transcript_path),
    effort: isObject(parsed.effort) ? textOf(parsed.effort.level) : textOf(parsed.effort),
  };
}

type ReportEvent = AgentReport["events"][number];

/** Ranges as a report holds them. */
const pairsOf = (ranges: readonly NumberRange[]): [number, number][] =>
  ranges.map(([from, to]) => [from, to]);

/**
 * The texts a line of the record holds of what the product was sent: a message that begins a turn
 * is a line of its own, a text or blocks of one, and one that is put into the turn under way is
 * attached to it (both seen of 2.1.358, 2026-12-30). None of what a tool answered. `inner` says
 * that the product wrote them itself, or another session of its own did.
 */
function sentIn(line: Json): { readonly texts: readonly string[]; readonly inner: boolean } {
  const attached = isObject(line.attachment) ? line.attachment : undefined;
  const message = isObject(line.message) ? line.message : undefined;
  const of =
    line.type === "user" && message !== undefined
      ? { content: message.content, origin: line.origin }
      : line.type === "attachment" && attached?.type === "queued_command"
        ? { content: attached.prompt, origin: attached.origin }
        : { content: undefined, origin: undefined };
  const kind = isObject(of.origin) ? of.origin.kind : undefined;
  return {
    texts:
      typeof of.content === "string"
        ? [of.content]
        : listOf(of.content).flatMap((block) =>
            isObject(block) && block.type === "text" && typeof block.text === "string"
              ? [block.text]
              : [],
          ),
    inner:
      line.isMeta === true ||
      line.isCompactSummary === true ||
      (kind !== undefined && kind !== "human"),
  };
}

/**
 * What the turn that the lines end with read of the runner's messages (ADR-0384), by the lines of
 * the runner's own in them (`turn-read.ts`). A message that begins a turn, a person's or the
 * runner's, stands after an answer of the agent's where the turn before it ended with no word of
 * it, at a usage limit say: what that one read is not this one's. Nothing where the lines do not tell: they
 * hold no word of anybody's, or a header of the runner's where no message of its begins, as of a
 * product that writes down in another way what it was sent.
 */
function readOf(lines: readonly Json[]): TurnRead | undefined {
  let read: TurnRead[] = [];
  let isSent = false;
  let isAnswered = false;
  for (const line of lines) {
    if (line.isSidechain === true) {
      continue;
    }
    if (line.type === "assistant") {
      isAnswered = true;
      continue;
    }
    const { texts, inner } = sentIn(line);
    for (const text of texts) {
      const one = turnReadIn(text);
      if (one === undefined && inner) {
        continue;
      }
      if (one === undefined && looksHanded(text)) {
        return undefined;
      }
      isSent = true;
      if (line.type === "user" && isAnswered) {
        read = [];
        isAnswered = false;
      }
      if (one !== undefined) {
        read.push(one);
      }
    }
  }
  const said = rangesOf(
    [],
    read.flatMap((one) => one.said),
  );
  const named = rangesOf(
    [],
    read.flatMap((one) => one.named),
  );
  return isSent && Math.max(said.length, named.length) <= MAX_REPORT_RANGES
    ? { said, named }
    : undefined;
}

/**
 * The report of the turn the product's record ends with: the lines after the last end of a
 * turn that the product wrote there (`stop_hook_summary`, which it writes once a turn's `Stop`
 * hooks ran), of the session's own conversation and of no sub-agent's. What the agent said and
 * thought, the tools it called and what they answered, each within a bound; what the turn
 * read, summed over its requests, each counted once; which of the runner's messages it read,
 * where it is over and the lines hold all of it;
 * and the name of the last line, which names the report. The latest events are kept where the
 * report holds no room for all, with how many were left (`left`). `partial` says that the
 * lines begin after the record's beginning and may hold a turn from its middle. Nothing where
 * the record holds no line of a turn to name a report by, and nothing of a session that is none
 * at the provider's: no runner waits for it.
 */
export function claudeReportOf(
  lines: readonly string[],
  hook: ClaudeHook,
  partial = false,
): AgentReport | undefined {
  const read: Json[] = [];
  for (const line of lines) {
    const one = lineOf(line);
    if (one !== undefined) {
      read.push(one);
    }
  }
  let from = 0;
  read.forEach((line, index) => {
    if (line.type === "system" && line.subtype === "stop_hook_summary") {
      from = index + 1;
    }
  });
  const shown = (text: string): string =>
    redact(cutShown(redact, text, MAX_REPORT_TEXT_LENGTH - 1)).slice(0, MAX_REPORT_TEXT_LENGTH);
  const events: ReportEvent[] = [];
  /** What each request of the turn counted, by the id of its answer: an answer is written a line a part. */
  const counted = new Map<string, NonNullable<ReturnType<typeof countedOf>>>();
  let key: string | undefined;
  let model: string | undefined;
  let version: string | undefined;
  for (const line of read.slice(from)) {
    const message = isObject(line.message) ? line.message : undefined;
    if (message === undefined || line.isSidechain === true) {
      continue;
    }
    if (line.type !== "assistant" && line.type !== "user") {
      continue;
    }
    const name = textOf(line.uuid);
    if (name !== undefined && name.length <= MAX_SIGNAL_KEY_LENGTH && KEY.test(name)) {
      key = name;
    }
    if (line.type === "assistant") {
      model = nameOf(message.model) ?? model;
      version = nameOf(line.version) ?? version;
      const usage = countedOf(message.usage);
      if (usage !== undefined) {
        const id = textOf(message.id) ?? `line-${counted.size}`;
        // The last line of an answer says what the answer counted in all.
        counted.delete(id);
        counted.set(id, usage);
      }
      for (const block of listOf(message.content)) {
        if (!isObject(block)) {
          continue;
        }
        if (block.type === "text" && typeof block.text === "string") {
          if (block.text.trim().length > 0) {
            events.push({ kind: "assistant", text: shown(block.text) });
          }
        } else if (block.type === "thinking" && typeof block.thinking === "string") {
          if (block.thinking.trim().length > 0) {
            events.push({ kind: "thinking", text: shown(block.thinking) });
          }
        } else if (block.type === "tool_use") {
          const tool = nameOf(block.name);
          const id = nameOf(block.id);
          events.push({
            kind: "tool_call",
            text: shown(inputOf(block.input, (text, most) => cutShown(redact, text, most))),
            ...(tool === undefined ? {} : { tool }),
            ...(id === undefined ? {} : { id }),
          });
        }
      }
      continue;
    }
    // What the tools answered: a line of the conversation that is the agent's own words to
    // nobody. The words the agent was sent are a string there, and are the runner's to record.
    for (const block of listOf(message.content)) {
      if (!isObject(block) || block.type !== "tool_result") {
        continue;
      }
      const id = nameOf(block.tool_use_id);
      events.push({
        kind: "tool_result",
        text: shown(resultOf(block.content, "tool").text),
        ...(id === undefined ? {} : { id }),
        ...(block.is_error === true ? { error: true } : {}),
      });
    }
  }
  if (key === undefined || hook.session === undefined) {
    return undefined;
  }
  const requests = [...counted.values()];
  const sum = (of: (one: (typeof requests)[number]) => number | undefined): number | undefined => {
    const said = requests.flatMap((one) => of(one) ?? []);
    return said.length === 0 ? undefined : said.reduce((all, one) => all + one, 0);
  };
  const readInAll = sum((one) => one.read) ?? 0;
  const cached = sum((one) => one.cached);
  const written = sum((one) => one.written);
  const context = requests.at(-1)?.read ?? 0;
  const effort = nameOf(hook.effort);
  const isOver = hook.event === "Stop";
  const reads = isOver && !(partial && from === 0) ? readOf(read.slice(from)) : undefined;
  const head: Omit<AgentReport, "events" | "left"> = {
    session: hook.session,
    key,
    over: isOver,
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort }),
    ...(version === undefined ? {} : { version }),
    // A turn that counted nothing says no count, never zero (ADR-0391).
    ...(readInAll > 0
      ? {
          tokens: {
            read: readInAll,
            ...(cached === undefined ? {} : { cached }),
            ...(written === undefined ? {} : { written }),
            ...(context > 0 ? { context } : {}),
          },
        }
      : {}),
    ...(reads === undefined
      ? {}
      : { read: { said: pairsOf(reads.said), named: pairsOf(reads.named) } }),
  };
  // The latest of the turn within what a report holds, by count and then by size: the turn's
  // end is what whoever reads the record asks for first.
  const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), "utf8");
  let kept = events.slice(-MAX_REPORT_EVENTS);
  // Room for the report's own fields and for the count of what was left.
  let room = MAX_REPORT_BYTES - bytesOf({ ...head, events: [], left: Number.MAX_SAFE_INTEGER });
  let first = kept.length;
  while (first > 0) {
    const size = bytesOf(kept[first - 1]) + 1;
    if (size > room) {
      break;
    }
    room -= size;
    first -= 1;
  }
  kept = kept.slice(first);
  const left = events.length - kept.length + (partial && from === 0 ? 1 : 0);
  const report = agentReportSchema.safeParse({
    ...head,
    events: kept,
    ...(left > 0 ? { left } : {}),
  });
  return report.success ? report.data : undefined;
}
