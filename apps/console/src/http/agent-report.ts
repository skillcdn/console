import {
  type AgentReport,
  firstOf,
  MAX_REPORT_BYTES,
  MAX_REPORT_TEXT_LENGTH,
} from "@skillcdn/console/api";

// What the console does to a report of an agent account's session before it keeps it
// (ADR-0383). A report is made where the product works, from the product's own record of a
// turn, and the tools' answers in it are where an agent reads a secret: the values the console
// holds for the account are taken out of every text of it here, as the account's runner takes
// them out of everything it records (ADR-0086), so that none rests in a row in the clear.

/** A count of what was left out, as a report may say one. */
const MOST = Number.MAX_SAFE_INTEGER;

/**
 * The report with the account's secrets out of it: each text of what the agent did, cut to what
 * a text may be where the marks made it longer; a name that holds a value is left out, and
 * nothing is answered where the report's own name holds one, or its session's. Where the marks
 * made the report longer than `atMost`, the oldest of what the agent did is left out and counted
 * (`left`).
 */
export function reportWithheld(
  report: AgentReport,
  redact: (text: string) => string,
  atMost: number = MAX_REPORT_BYTES,
): AgentReport | undefined {
  if (redact(report.key) !== report.key || redact(report.session) !== report.session) {
    return undefined;
  }
  const named = (value: string | undefined): string | undefined =>
    value === undefined || redact(value) !== value ? undefined : value;
  const model = named(report.model);
  const effort = named(report.effort);
  const version = named(report.version);
  const events = report.events.map((event) => {
    const tool = named(event.tool);
    const id = named(event.id);
    return {
      kind: event.kind,
      text: firstOf(redact(event.text), MAX_REPORT_TEXT_LENGTH),
      ...(tool === undefined ? {} : { tool }),
      ...(id === undefined ? {} : { id }),
      ...(event.error === undefined ? {} : { error: event.error }),
    };
  });
  const head = {
    session: report.session,
    key: report.key,
    over: report.over,
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort }),
    ...(version === undefined ? {} : { version }),
    ...(report.tokens === undefined ? {} : { tokens: report.tokens }),
    ...(report.read === undefined ? {} : { read: report.read }),
  };
  const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), "utf8");
  const sizes = events.map((event) => bytesOf(event) + 1);
  let size =
    bytesOf({ ...head, events: [], left: MOST }) + sizes.reduce((all, one) => all + one, 0);
  let from = 0;
  while (from < events.length && size > atMost) {
    size -= sizes[from] ?? 0;
    from += 1;
  }
  const left = Math.min(MOST, (report.left ?? 0) + from);
  return { ...head, events: events.slice(from), ...(left > 0 ? { left } : {}) };
}
