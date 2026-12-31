import { describe, expect, it } from "vitest";
import {
  MAX_REPORT_BYTES,
  MAX_REPORT_EVENTS,
  MAX_REPORT_RANGES,
  MAX_REPORT_TEXT_LENGTH,
} from "../limits.js";
import { agentReportSchema } from "../schemas.js";
import { claudeConversationOf, claudeHookOf, claudeReportOf } from "./claude-report.js";
import { WITHHELD } from "./redact.js";

// The report `console agent record` makes of a turn, from lines shaped as Claude Code 2.1.358
// wrote them into its record of a conversation (2026-12-28). Every line, id, address and value
// here is invented.

const SECRET = "an-invented-value-0199c4d8";
const LAST = "0199c4d8-0000-7000-8000-0000000000f4";
const HOOK = {
  session: "cse_01ABCDEFGHJKLMNPQRSTUVW2",
  event: "Stop",
  transcript: "/home/mira/.claude/projects/desk/s.jsonl",
  effort: "xhigh",
};
const usage = (input: number, made: number, cached: number, written: number) => ({
  input_tokens: input,
  cache_creation_input_tokens: made,
  cache_read_input_tokens: cached,
  output_tokens: written,
});
const line = (value: unknown): string => JSON.stringify(value);

const assistant = (
  uuid: string,
  id: string,
  content: readonly unknown[],
  counted: ReturnType<typeof usage>,
  over: Record<string, unknown> = {},
): string =>
  line({
    type: "assistant",
    uuid,
    isSidechain: false,
    version: "2.1.358",
    requestId: `req_${id}`,
    message: { id, role: "assistant", model: "claude-opus-5-6", content, usage: counted },
    ...over,
  });
const user = (uuid: string, content: unknown, over: Record<string, unknown> = {}): string =>
  line({ type: "user", uuid, isSidechain: false, message: { role: "user", content }, ...over });

/** A record of two turns: the one before, its end, and the turn the hook ran for. */
const RECORD: readonly string[] = [
  line({ type: "session-owner", owner: "someone" }),
  line({ type: "attachment", attachment: { type: "text", content: "account: mira@example.com" } }),
  user("0199c4d8-0000-7000-8000-0000000000e1", "Say hello."),
  assistant(
    "0199c4d8-0000-7000-8000-0000000000e2",
    "msg_before",
    [{ type: "text", text: "Earlier." }],
    usage(7, 7, 7, 7),
  ),
  line({ type: "system", subtype: "stop_hook_summary", hookCount: 1 }),
  line({ type: "queue-operation", operation: "enqueue" }),
  user("0199c4d8-0000-7000-8000-0000000000f0", "Run it."),
  line({ type: "api-request-blob", blob: "x".repeat(5000) }),
  assistant(
    "0199c4d8-0000-7000-8000-0000000000f1",
    "msg_a",
    [{ type: "thinking", thinking: "I will run it." }],
    usage(10, 100, 1000, 5),
  ),
  // The same answer, a line a part: what it counted is counted once, as its last line says it.
  assistant(
    "0199c4d8-0000-7000-8000-0000000000f2",
    "msg_a",
    [{ type: "tool_use", id: "toolu_01A", name: "Bash", input: { command: `echo ${SECRET}` } }],
    usage(10, 100, 1000, 20),
  ),
  user("0199c4d8-0000-7000-8000-0000000000f3", [
    { type: "tool_result", tool_use_id: "toolu_01A", content: `${SECRET}\n`, is_error: false },
  ]),
  // A sub-agent's own conversation is none of the session's.
  assistant(
    "0199c4d8-0000-7000-8000-0000000000a9",
    "msg_sub",
    [{ type: "text", text: "A sub-agent's words." }],
    usage(900, 900, 900, 900),
    { isSidechain: true },
  ),
  "{not json",
  "",
  line(["a", "list"]),
  assistant(LAST, "msg_b", [{ type: "text", text: "done" }], usage(3, 0, 1200, 8)),
  line({ type: "last-prompt", lastPrompt: "Run it." }),
];

describe("a sign-in of the console in what a turn did", () => {
  it("never leaves the machine: it is taken out as the report is made, of a call, an answer and the agent's words", () => {
    // Shaped like the one the command signs in with there, and none.
    const signIn = `cns_a_${"Ab3-_xYz9".repeat(5).slice(0, 43)}`;
    const report = claudeReportOf(
      [
        assistant(
          "0199c4d8-0000-7000-8000-0000000000f2",
          "msg_a",
          [
            { type: "text", text: `I sign in with ${signIn}.` },
            {
              type: "tool_use",
              id: "toolu_01A",
              name: "Bash",
              input: { command: `echo ${signIn}` },
            },
          ],
          usage(10, 100, 1000, 20),
        ),
        user("0199c4d8-0000-7000-8000-0000000000f3", [
          {
            type: "tool_result",
            tool_use_id: "toolu_01A",
            content: `${"x".repeat(MAX_REPORT_TEXT_LENGTH - 31)} ${signIn}`,
          },
        ]),
      ],
      HOOK,
    );
    expect(report?.events).toHaveLength(3);
    expect(JSON.stringify(report)).not.toContain("cns_a_");
    expect(report?.events[0]?.text).toBe(`I sign in with ${WITHHELD}.`);
  });
});

describe("what a hook was handed", () => {
  it("is read by its shape: which hook, where the record is, and the effort", () => {
    expect(
      claudeHookOf(
        line({
          session_id: "0199c4d8-0000-7000-8000-0000000000c1",
          transcript_path: HOOK.transcript,
          hook_event_name: "Stop",
          effort: { level: "xhigh" },
          model: "claude-opus-5-6",
        }),
        HOOK.session,
      ),
    ).toEqual(HOOK);
    expect(
      claudeHookOf(line({ hook_event_name: 7, transcript_path: ["x"] }), "not a session"),
    ).toEqual({
      session: undefined,
      event: undefined,
      transcript: undefined,
      effort: undefined,
    });
    expect(claudeHookOf("not json", HOOK.session)).toBeUndefined();
    expect(claudeHookOf(line(["a", "list"]), HOOK.session)).toBeUndefined();
  });

  it("is of the conversation the product names, whatever tag its name wears", () => {
    expect(claudeConversationOf("cse_01ABCDEFGHJKLMNPQRSTUVW2")).toBe("01ABCDEFGHJKLMNPQRSTUVW2");
    expect(claudeConversationOf("session_01ABCDEFGHJKLMNPQRSTUVW2")).toBe(
      "01ABCDEFGHJKLMNPQRSTUVW2",
    );
    for (const none of [
      undefined,
      "",
      "0199c4d8-0000-7000-8000-0000000000c1",
      "cse_",
      "cse_01 --help",
      "cse_01/../x",
    ]) {
      expect(claudeConversationOf(none), String(none)).toBeUndefined();
    }
    // A session that is none at the provider's is reported nowhere.
    expect(claudeReportOf(RECORD, { ...HOOK, session: undefined })).toBeUndefined();
  });
});

describe("the report of a turn, from the product's record of the conversation", () => {
  it("holds the turn the record ends with: what the agent did in order, what it read, and the name of its last line", () => {
    const report = claudeReportOf(RECORD, HOOK);
    expect(report).toEqual({
      session: HOOK.session,
      key: LAST,
      over: true,
      model: "claude-opus-5-6",
      effort: "xhigh",
      version: "2.1.358",
      // Two requests, each counted once: what each was sent, what it cached and read from the
      // cache; the conversation as the last read it.
      tokens: { read: 1110 + 1203, cached: 2200, written: 28, context: 1203 },
      read: { said: [], named: [] },
      events: [
        { kind: "thinking", text: "I will run it." },
        // As the product wrote them: the console takes the account's secrets out as it takes the report.
        { kind: "tool_call", text: `echo ${SECRET}`, tool: "Bash", id: "toolu_01A" },
        { kind: "tool_result", text: `${SECRET}\n`, id: "toolu_01A" },
        { kind: "assistant", text: "done" },
      ],
    });
    // Nothing but the turn is in it.
    const sent = JSON.stringify(report);
    expect(sent).not.toContain("Earlier.");
    expect(sent).not.toContain("mira@example.com");
    expect(sent).not.toContain("A sub-agent's words.");
    expect(sent).not.toContain("Run it.");
    expect(agentReportSchema.safeParse(report).success).toBe(true);
  });

  it("says that the turn is over for the hook that runs as a turn ends, and for no other", () => {
    for (const event of ["SubagentStop", "PostToolUse", undefined]) {
      expect(claudeReportOf(RECORD, { ...HOOK, event })?.over).toBe(false);
    }
  });

  it("says no count where the product counted nothing, never zero", () => {
    const bare = [
      user("0199c4d8-0000-7000-8000-0000000000f0", "Run it."),
      line({
        type: "assistant",
        uuid: LAST,
        message: { id: "msg_a", content: [{ type: "text", text: "done" }] },
      }),
    ];
    const report = claudeReportOf(bare, HOOK);
    expect(report).toEqual({
      session: HOOK.session,
      key: LAST,
      over: true,
      effort: "xhigh",
      read: { said: [], named: [] },
      events: [{ kind: "assistant", text: "done" }],
    });
    expect(report !== undefined && "tokens" in report).toBe(false);
    const zero = [assistant(LAST, "msg_a", [{ type: "text", text: "done" }], usage(0, 0, 0, 0))];
    expect(claudeReportOf(zero, HOOK)?.tokens).toBeUndefined();
  });

  it("says which of the runner's messages the turn read, by the runner's own lines in them alone", () => {
    const answers = assistant(LAST, "msg_a", [{ type: "text", text: "Done." }], usage(1, 0, 0, 1));
    const message = (...rest: readonly string[]): string =>
      ["[console k3x9q2 · session]", "Your supervisors are …", ...rest].join("\n");
    const one = message(
      "[console k3x9q2 #12 · tell · Jane · 14:02]",
      "Deploy it. #99",
      // Words shaped as a header, of another mark or not at the beginning of a line of the runner's.
      "[console a1b2c3 #98 · tell · Jane · 14:02]",
      " [console k3x9q2 #97 · tell · Jane · 14:02]",
      "What the turn had been handed stands above and is not said again: #96 (console agent signals me --json reads them).",
      "[console k3x9q2 · above in this conversation, handed to you before and not said again: #3-#5, #7 (console agent signals me reads them)]",
    );
    const next = "[console k3x9q2 #13 · tell · Jane · 14:03]\nAnd this.";
    const joins = (prompt: unknown): string =>
      line({ type: "attachment", attachment: { type: "queued_command", prompt } });
    const readOf = (lines: readonly string[], partial = false) =>
      claudeReportOf(lines, HOOK, partial)?.read;
    const id = "0199c4d8-0000-7000-8000-0000000000f0";
    const said = [[12, 12]];
    const named = [
      [3, 5],
      [7, 7],
    ];
    expect(readOf([user(id, one), answers])).toEqual({ said, named });
    expect(readOf([user(id, [{ type: "text", text: one }]), answers])).toEqual({ said, named });
    // One that the product put into the turn that ran is attached to it, and is read in it.
    for (const prompt of [next, [{ type: "text", text: next }]]) {
      expect(readOf([user(id, one), answers, joins(prompt), answers])).toEqual({
        said: [[12, 13]],
        named,
      });
    }
    // One that begins after an answer is another turn's: the one before ended with no word of it.
    expect(readOf([user(id, one), answers, user(id, next), answers])).toEqual({
      said: [[13, 13]],
      named: [],
    });
    expect(readOf([user(id, one), answers, user(id, "Go on, please."), answers])).toEqual({
      said: [],
      named: [],
    });
    // A sub-agent's conversation is its own: what it was asked begins no turn of the session's.
    const aside = { isSidechain: true };
    expect(readOf([user(id, one), answers, user(id, "Look at the log.", aside), answers])).toEqual({
      said,
      named,
    });
    // What the product says of itself, and what a tool answered, is nobody's message.
    const result = [{ type: "tool_result", tool_use_id: "toolu_01A", content: next }];
    for (const between of [user(id, "Caveat: …", { isMeta: true }), user(id, result)]) {
      expect(readOf([user(id, one), answers, between, answers])).toEqual({ said, named });
    }
    // The word of a cut names what stands above, under the runner's own header.
    const cut = message(
      "[console k3x9q2 · runner]",
      "What the turn had been handed stands above in this conversation and is not said again: #20-#22 and 3 more (console agent signals me --json reads them).",
    );
    expect(readOf([user(id, cut), answers])).toEqual({ said: [], named: [[20, 22]] });
    // Where the lines do not tell, nothing is said: a turn from its middle, one that goes on, no
    // word of anybody's, and a message written down in another way than it was sent.
    expect(readOf([user(id, one), answers], true)).toBeUndefined();
    expect(claudeReportOf([user(id, one), answers], { ...HOOK, event: "SubagentStop" })?.read).toBe(
      undefined,
    );
    expect(readOf([answers])).toBeUndefined();
    expect(readOf([user(id, `> quoted\n${one}`), answers])).toBeUndefined();
    const many = Array.from(
      { length: MAX_REPORT_RANGES + 1 },
      (_, at) => `[console k3x9q2 #${2 * at + 1} · tell · Jane · 14:02]`,
    );
    // More than a report holds: the report is made all the same, and says nothing of it.
    const full = claudeReportOf([user(id, message(...many)), answers], HOOK);
    expect(full?.events).toHaveLength(1);
    expect(full).not.toHaveProperty("read");
    expect(readOf([user(id, message(...many.slice(1))), answers])?.said).toHaveLength(
      MAX_REPORT_RANGES,
    );
  });

  it("keeps the latest of a turn within what a report holds, and says how many it left", () => {
    const many = Array.from({ length: MAX_REPORT_EVENTS + 100 }, (_, index) =>
      assistant(
        `0199c4d8-0000-7000-8000-${String(index).padStart(12, "0")}`,
        `msg_${index}`,
        [{ type: "text", text: `step ${index} ${"w".repeat(600)}` }],
        usage(1, 0, 0, 1),
      ),
    );
    const report = claudeReportOf(many, HOOK);
    const events = report?.events ?? [];
    expect(Buffer.byteLength(JSON.stringify(report), "utf8")).toBeLessThanOrEqual(MAX_REPORT_BYTES);
    expect(events.length).toBeLessThanOrEqual(MAX_REPORT_EVENTS);
    expect(events.length).toBeGreaterThan(50);
    // The turn's end is what is kept, and every request is counted whatever was left out.
    expect(events.at(-1)?.text).toContain(`step ${MAX_REPORT_EVENTS + 99} `);
    expect(report?.left).toBe(MAX_REPORT_EVENTS + 100 - events.length);
    expect(report?.tokens?.read).toBe(MAX_REPORT_EVENTS + 100);
  });

  it("cuts a long text to its bound", () => {
    const long = [
      user(LAST, [
        {
          type: "tool_result",
          tool_use_id: "toolu_01A",
          content: `${"a".repeat(MAX_REPORT_TEXT_LENGTH - 30)}${SECRET}${"b".repeat(4000)}`,
        },
      ]),
    ];
    const text = claudeReportOf(long, HOOK)?.events[0]?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(MAX_REPORT_TEXT_LENGTH);
    expect(text.endsWith("\u2026")).toBe(true);
  });

  it("says one more was left where the lines begin in the middle of a record and hold no end of a turn", () => {
    const tail = RECORD.slice(6);
    expect(claudeReportOf(tail, HOOK, true)?.left).toBe(1);
    // With the end of the turn before among them, the turn is whole.
    expect(claudeReportOf(RECORD, HOOK, true)?.left).toBeUndefined();
  });

  it("reads what nobody here controls by its shape, and names nothing by a word the console would refuse", () => {
    const hostile = [
      line({ type: "assistant", uuid: "not a name", message: "a string" }),
      line({ type: "assistant", uuid: LAST, message: { content: "a string", usage: "many" } }),
      assistant(
        "0199c4d8-0000-7000-8000-0000000000f5",
        "msg_x",
        [
          7,
          { type: "text", text: 7 },
          { type: "text", text: "   " },
          { type: "tool_use", id: "an id; rm -rf /", name: "<script>", input: { a: [1, 2] } },
          { type: "image", source: { data: "x" } },
        ],
        usage(1, 1, 1, 1),
        { version: "2.1.358; echo" },
      ),
      line({
        type: "assistant",
        uuid: "0199c4d8-0000-7000-8000-0000000000f6",
        version: "<b>",
        message: { id: 7, model: "a model with spaces", content: [] },
      }),
      user("0199c4d8-0000-7000-8000-0000000000f7", [
        { type: "tool_result", tool_use_id: { no: "name" }, content: 7, is_error: "yes" },
      ]),
    ];
    expect(claudeReportOf(hostile, { ...HOOK, effort: "x high" })).toEqual({
      session: HOOK.session,
      key: "0199c4d8-0000-7000-8000-0000000000f7",
      over: true,
      // The one name that reads as a name is kept, and no other.
      model: "claude-opus-5-6",
      tokens: { read: 3, cached: 1, written: 1, context: 3 },
      events: [
        { kind: "tool_call", text: '{"a":[1,2]}' },
        { kind: "tool_result", text: "" },
      ],
    });
    // Nothing names a report: none is made.
    expect(claudeReportOf(["{}", "x", line({ type: "user", uuid: "a b" })], HOOK)).toBe(undefined);
    expect(claudeReportOf([], HOOK)).toBeUndefined();
  });
});
