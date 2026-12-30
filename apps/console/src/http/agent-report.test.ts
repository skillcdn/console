import {
  type AgentReport,
  agentReportSchema,
  MAX_REPORT_RANGES,
  MAX_REPORT_TEXT_LENGTH,
} from "@skillcdn/console/api";
import { claudeReportOf, redactorOf, WITHHELD } from "@skillcdn/console/runner";
import { describe, expect, it } from "vitest";
import { CONNECT_SECRET_PREFIX } from "../auth/connect.js";
import { newToken } from "../auth/secrets.js";
import { COMMAND_SESSION_PREFIX, SESSION_TOKEN_PREFIX } from "../auth/sessions.js";
import { AGENT_TOKEN_PREFIX } from "../auth/tokens.js";
import { reportWithheld } from "./agent-report.js";

// A report of an agent account's session with the account's secrets out of it. Every value here is invented.

const VALUE = "an-invented-value-4f9a2c71";
const redact = redactorOf([VALUE]);
const REPORT: AgentReport = {
  session: "cse_01AbCdEfGhJkLmNpQrStUvWx",
  key: "turn-1",
  over: true,
  model: "claude-opus-5-6",
  effort: "xhigh",
  version: "2.1.358",
  tokens: { read: 10, written: 2 },
  read: { said: [[12, 14]], named: [[3, 3]] },
  events: [
    { kind: "tool_call", text: "console secret git.token", tool: "Bash", id: "toolu_01A" },
    { kind: "tool_result", text: `${VALUE}\n`, id: "toolu_01A", error: false },
    {
      kind: "assistant",
      text: `It is ${VALUE}, and in base64 ${Buffer.from(VALUE).toString("base64")}.`,
    },
  ],
};

describe("a report with the account's secrets out of it", () => {
  it("cuts a text its secrets made longer between two characters, and never within one", () => {
    const [text] =
      reportWithheld(
        {
          ...REPORT,
          events: [
            { kind: "assistant", text: `${"a".repeat(MAX_REPORT_TEXT_LENGTH - 1)}\u{1F600}` },
          ],
        },
        redact,
      )?.events.map((event) => event.text) ?? [];
    expect(text).toBe("a".repeat(MAX_REPORT_TEXT_LENGTH - 1));
  });

  it("takes every form of a value out of what the agent did, and leaves the rest as it was", () => {
    const withheld = reportWithheld(REPORT, redact);
    expect(withheld).toEqual({
      ...REPORT,
      events: [
        REPORT.events[0],
        { kind: "tool_result", text: `${WITHHELD}\n`, id: "toolu_01A", error: false },
        { kind: "assistant", text: `It is ${WITHHELD}, and in base64 ${WITHHELD}.` },
      ],
    });
    expect(agentReportSchema.safeParse(withheld).success).toBe(true);
    // With nothing to take out, the report is what it was.
    expect(reportWithheld(REPORT, redactorOf([]))).toEqual(REPORT);
    // What a turn read is numbers in order, and bounded.
    const many = Array.from({ length: MAX_REPORT_RANGES + 1 }, (_, at) => [2 * at + 1, 2 * at + 1]);
    for (const said of [[[3, 2]], [[0, 1]], [["1", 2]], [[1]], [1], many]) {
      const read = { said, named: [] };
      expect(agentReportSchema.safeParse({ ...REPORT, read }).success, `${said}`).toBe(false);
    }
  });

  it("takes out the beginning of a value that the command cut a text in, since the values are known here alone", () => {
    for (const part of [4, 12, VALUE.length - 1]) {
      const beginning = VALUE.slice(0, part);
      const answer = `${"a".repeat(MAX_REPORT_TEXT_LENGTH - 1 - part)}${VALUE}${"b".repeat(500)}`;
      const report = claudeReportOf(
        [
          JSON.stringify({
            type: "user",
            uuid: "turn-cut",
            message: {
              content: [{ type: "tool_result", tool_use_id: "toolu_01A", content: answer }],
            },
          }),
        ],
        { session: REPORT.session, event: "Stop", transcript: undefined, effort: undefined },
      );
      // What the command sends ends inside the value, with the mark of a cut after it.
      expect(report?.events[0]?.text.endsWith(`${beginning}\u2026`)).toBe(true);
      const withheld = report === undefined ? undefined : reportWithheld(report, redact);
      expect(withheld?.events[0]?.text).not.toContain(beginning);
    }
  });

  it("takes out whatever signs in to the console, as the console makes each, with no value of the account's", () => {
    // The shape that is looked for is the shape that is made: one that is made otherwise turns this red.
    for (const prefix of [
      SESSION_TOKEN_PREFIX,
      COMMAND_SESSION_PREFIX,
      AGENT_TOKEN_PREFIX,
      CONNECT_SECRET_PREFIX,
    ]) {
      const made = newToken(prefix);
      const withheld = reportWithheld(
        { ...REPORT, events: [{ kind: "tool_result", text: `CONSOLE_TOKEN=${made}\n` }] },
        redactorOf([]),
      );
      expect(withheld?.events[0]?.text, prefix).toBe(`CONSOLE_TOKEN=${WITHHELD}\n`);
    }
  });

  it("leaves a name out that holds a value, and answers nothing where the report's own name does", () => {
    const named = reportWithheld(
      {
        ...REPORT,
        model: VALUE,
        effort: VALUE,
        version: VALUE,
        events: [{ kind: "tool_call", text: "x", tool: VALUE, id: VALUE }],
      },
      redact,
    );
    expect(named).toEqual({
      session: REPORT.session,
      key: "turn-1",
      over: true,
      tokens: REPORT.tokens,
      read: REPORT.read,
      events: [{ kind: "tool_call", text: "x" }],
    });
    expect(reportWithheld({ ...REPORT, key: VALUE }, redact)).toBeUndefined();
    expect(reportWithheld({ ...REPORT, session: VALUE }, redact)).toBeUndefined();
  });

  it("keeps a text within what a text may be where a mark made it longer, and the report within its bound by leaving the oldest out", () => {
    // A value shorter than the mark that stands for it: the text grows.
    const short = redactorOf(["abcd"]);
    const grown = reportWithheld(
      {
        ...REPORT,
        events: [{ kind: "assistant", text: "abcd".repeat(MAX_REPORT_TEXT_LENGTH / 4) }],
      },
      short,
    );
    expect(grown?.events[0]?.text).toHaveLength(MAX_REPORT_TEXT_LENGTH);
    expect(grown?.events[0]?.text).not.toContain("abcd");
    const many: AgentReport = {
      ...REPORT,
      left: 3,
      events: Array.from({ length: 10 }, (_, index) => ({
        kind: "assistant" as const,
        text: `step ${index} ${"abcd".repeat(20)}`,
      })),
    };
    const atMost = Buffer.byteLength(JSON.stringify(many), "utf8");
    const bounded = reportWithheld(many, short, atMost);
    expect(Buffer.byteLength(JSON.stringify(bounded), "utf8")).toBeLessThanOrEqual(atMost);
    const kept = bounded?.events ?? [];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(10);
    // The turn's end is what is kept, and what was left out is counted with what the report left out itself.
    expect(kept.at(-1)?.text).toContain("step 9 ");
    expect(bounded?.left).toBe(3 + 10 - kept.length);
    expect(agentReportSchema.safeParse(bounded).success).toBe(true);
  });
});
