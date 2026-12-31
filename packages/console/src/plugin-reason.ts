import type { Messages } from "./i18n/en.js";
import type { RestPlugin, RestPluginReason } from "./plugin/rest-schemas.js";

/** A problem of a plugin as a page shows it: what it is with what to do about it, and what was said of it in words nobody translates. */
export interface PluginReasonWords {
  readonly says: string;
  readonly said: readonly string[];
}

/** Why a plugin does not run, or what is wrong in it, in the pack's words; nothing for a reason of a console newer than this page. */
function saysOf(
  reason: RestPluginReason,
  pack: Messages,
  when: (instant: string) => string,
): string | undefined {
  const words = pack.plugins.reasons;
  const { something } = pack.feed;
  switch (reason.why) {
    case "console":
      return words.console(reason.range ?? something, reason.version ?? something);
    case "plugin_api":
      return words.pluginApi;
    case "package":
      return words.package;
    case "not_installed":
      return words.notInstalled;
    case "same_key":
      return words.sameKey(reason.other ?? something);
    case "requires_missing":
      return words.requiresMissing(reason.other ?? something);
    case "requires_failed":
      return words.requiresFailed(reason.other ?? something);
    case "load":
      return words.load;
    case "load_time":
      return words.loadTime;
    case "load_memory":
      return words.loadMemory;
    case "host":
      return words.host;
    case "schema":
      return words.schema;
    case "schema_waits":
      return words.schemaWaits;
    case "consent":
      return words.consent;
    case "records_behind":
      return words.recordsBehind(reason.project);
    case "job_failing":
      return words.jobFailing(
        reason.job ?? something,
        reason.since === undefined ? something : when(reason.since),
        reason.project,
      );
    default:
      return undefined;
  }
}

/**
 * A plugin's problems in the pack's words, each once however often it was found; `when` says a
 * moment as the reader's. A problem no reason is there for, of a console older or newer than this
 * page, is said as the console said it.
 */
export function wordsForPluginProblems(
  { problems, reasons = [] }: Pick<RestPlugin, "problems" | "reasons">,
  pack: Messages,
  when: (instant: string) => string,
): readonly PluginReasonWords[] {
  const { own, detail } = pack.plugins.reasons;
  const all = new Map<string, string[]>();
  for (const [index, problem] of problems.entries()) {
    const reason = reasons[index];
    const says = reason === undefined ? undefined : saysOf(reason, pack, when);
    const said = all.get(says ?? problem) ?? [];
    all.set(says ?? problem, said);
    if (says !== undefined && reason?.said !== undefined) {
      said.push(own(reason.said));
    }
    if (says !== undefined && reason?.detail !== undefined) {
      said.push(detail(reason.detail));
    }
  }
  return [...all].map(([says, said]) => ({ says, said }));
}
