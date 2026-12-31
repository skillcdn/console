// What is wrong with a plugin, as everybody is told it who is told of that: in the English of the
// log, the command and the feed, and as a reason the pages have words of their own for
// (docs/specs/plugins/host-and-lifecycle.md, "Why a plugin does not run").
import { firstOf, type RestPluginReason, withoutForbiddenCodePoints } from "@skillcdn/console/api";
import type { LoadFailure, LoadReply } from "./protocol.js";

export interface PluginProblem {
  readonly words: string;
  readonly reason: RestPluginReason;
}

/** How much a reason keeps of what a plugin, a parser or the database said. */
const MAX_REASON_WORDS = 500;

const kept = (words: string): string =>
  firstOf(withoutForbiddenCodePoints(words, "text"), MAX_REASON_WORDS);

/** Something in the package that whoever makes the plugin puts right. */
export const packageProblem = (words: string): PluginProblem => ({
  words,
  reason: { why: "package", detail: kept(words) },
});

const LOAD_REASONS: Readonly<Record<Exclude<LoadFailure, "definition" | "ended">, string>> = {
  time: "load_time",
  memory: "load_memory",
  host: "host",
};

/** Why a module did not load: the words are the plugin's own but where its host or the console names the failure. */
export function loadProblems(reply: Extract<LoadReply, { ok: false }>): readonly PluginProblem[] {
  const { why, error, problems } = reply;
  const words = `the server module did not load: ${error}`;
  if (why === "definition") {
    return [
      {
        words,
        reason: { why: "package", ...(problems.length > 0 ? {} : { detail: kept(error) }) },
      },
      ...problems.map(packageProblem),
    ];
  }
  if (why === "time" || why === "memory" || why === "host") {
    return [{ words, reason: { why: LOAD_REASONS[why] } }];
  }
  return [
    {
      words,
      reason: {
        why: "load",
        ...(why === "ended" ? { detail: kept(error) } : { said: kept(error) }),
      },
    },
  ];
}

/** Why a plugin's schema is not what it must be: `said` where the console has words for it, and `waits` where it tries again by itself. */
export function schemaProblem(said: string | undefined, waits: boolean): PluginProblem {
  const words = "the plugin's schema could not be provisioned";
  if (said === undefined) {
    return { words, reason: { why: "schema" } };
  }
  return waits
    ? {
        words: `${words}: ${said}, which the console does by itself`,
        reason: { why: "schema_waits" },
      }
    : { words: `${words}: ${said}`, reason: { why: "schema", detail: kept(said) } };
}
