import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawer, nothing } from "../testing/drawing.js";
import { ALICE, agentAccount, aTranscriptEvent, HEARD, idOf } from "../testing/fixtures.js";
import {
  atWorkOf,
  clockOf,
  lacksStarter,
  NO_WHOLE,
  saidLine,
  sameLine,
  subAgentOf,
  subagentOf,
  type TalkHands,
  TranscriptView,
  talkLinesOf,
  talkOf,
  turnStarts,
  wholeOf,
  withEarlier,
  withWhole,
  wordOf,
  workingOf,
} from "./agent-page.js";

const drawTranscript = drawer(TranscriptView, { fileHref: (id) => id });

const WHEN = HEARD;
const mira = agentAccount();
const event = aTranscriptEvent;
type Events = Parameters<typeof talkOf>[0];

/** The moment that many seconds into the session. */
const at = (seconds: number) => new Date(Date.parse(WHEN) + seconds * 1000).toISOString();

const hands: TalkHands = {
  fileHref: (id) => id,
  signalFileHref: undefined,
  readWhole: nothing,
  openPicture: nothing,
};
/** The files of the signal of that number, in a list made anew each time, as the record that is read every few seconds is. */
const files = [{ id: "f1", name: "notes.txt", size: 12, contentType: "text/plain" }];
/** The lines a page draws of a session's events. */
const drawnLines = (events: Events, over: Partial<Parameters<typeof talkLinesOf>[0]> = {}) =>
  talkLinesOf({
    items: talkOf(events),
    hands,
    agent: mira,
    began: turnStarts(events),
    signalFiles: (number) => (number === 4 ? files.map((file) => ({ ...file })) : undefined),
    whole: NO_WHOLE,
    of: "session",
    reading: undefined,
    today: "2026-11-14",
    ...over,
  });
type Lines = ReturnType<typeof drawnLines>;
/** Which of the lines there were say the same after, and so are not drawn again. */
const same = (before: Lines, after: Lines) =>
  before.map((line, index) => {
    const other = after[index];
    return other !== undefined && sameLine(line, other);
  });

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  it("reads the events of a session as the things a person reads: a tool's call with its answer, one thing", () => {
    const call = (n: number, id: string | undefined, tool = "execute") =>
      event(n, { kind: "tool_call", text: `run ${n}`, data: { tool, ...(id ? { id } : {}) } });
    const result = (n: number, id: string | undefined, error = false) =>
      event(n, { kind: "tool_result", text: `out ${n}`, data: { error, ...(id ? { id } : {}) } });
    const asked = (n: number, id: string) =>
      event(n, {
        kind: "permission",
        text: "Allowed.",
        data: { tool: "edit", id, answer: "allowed" },
      });
    const talk = talkOf([
      event(1, { kind: "person", text: "Go." }),
      event(2, { kind: "thinking", text: "Hm." }),
      call(3, "a"),
      result(4, "a"),
      // What was asked comes before the call it is about, and is the same thing.
      asked(5, "b"),
      call(6, "b", "edit"),
      result(7, "b", true),
      // Two calls under way at once, answered out of order.
      call(8, "c"),
      call(9, "d"),
      result(10, "d"),
      result(11, "c"),
      // An agent that numbers its calls anew at every turn: the same id is another call.
      call(12, "a"),
      event(13, { text: "Done." }),
      // With no id, an answer is the call's before it that waits; one with none before is alone.
      call(14, undefined),
      result(15, undefined),
      event(16, { kind: "status", text: "The product started." }),
      result(17, undefined),
      event(18, { kind: "wake", text: "ready", data: { key: "#412" } }),
      event(19, { kind: "error", text: "It fell over." }),
    ]);
    const shape = talk.map((one) =>
      one.type === "tool"
        ? `tool ${one.permission?.n ?? "-"}/${one.call?.n ?? "-"}/${one.result?.n ?? "-"}`
        : `${one.type} ${one.event.n}`,
    );
    expect(shape).toEqual([
      "told 1",
      "thought 2",
      "tool -/3/4",
      "tool 5/6/7",
      "tool -/8/11",
      "tool -/9/10",
      "tool -/12/-",
      "said 13",
      "tool -/14/15",
      "note 16",
      "tool -/-/17",
      "wake 18",
      "note 19",
    ]);
    // A sealed event is a note where it stood, whatever it was.
    expect(
      talkOf([event(1, { kind: "tool_call", sealed: { by: ALICE, at: WHEN, reason: "x" } })]),
    ).toMatchObject([{ type: "note" }]);
    expect(talkOf([])).toEqual([]);
  });

  describe("what a sub-agent did, in the conversation", () => {
    const whose = { parent: "toolu_a1", subagent: "Explore" };
    const seen = drawTranscript({
      agent: mira,
      events: [
        event(1, { text: "I will have it looked at." }),
        event(2, {
          kind: "tool_call",
          text: '{"subagent_type":"Explore","prompt":"Look."}',
          data: { tool: "Agent", id: "toolu_a1" },
        }),
        event(3, { kind: "thinking", text: "Where are they?", data: whose }),
        event(4, { text: "Looking in the **routes**.\n\nThen the tests.", data: whose }),
        event(5, { kind: "tool_call", text: "ls src", data: { tool: "Bash", id: "s1", ...whose } }),
        event(6, {
          kind: "tool_result",
          text: "rest.ts",
          data: { id: "s1", error: false, ...whose },
        }),
        // What the runner knew of only by the call, which the events do not hold: where it
        // stood, labelled, without a name.
        event(7, { text: "From another.", data: { parent: "toolu_a2" } }),
        // A name is text as everything of an event is, and is shown to a length.
        event(8, {
          kind: "thinking",
          text: "Hm.",
          data: { parent: "toolu_a3", subagent: `<b>${"n".repeat(200)}` },
        }),
        event(9, { kind: "tool_result", text: "Found.", data: { id: "toolu_a1", error: false } }),
        event(10, { kind: "error", text: "A request failed.", data: whose }),
        event(11, {
          kind: "error",
          text: "Another failed.",
          data: { parent: "toolu_a9", subagent: "Plan" },
        }),
      ],
    });

    it("stands inside the row of the call that started it, which says what it is, how it ended and how much it did", () => {
      // The agent's own word stands as it did, beside its picture.
      expect(seen).toContain('<li class="sc-talk-item sc-talk-said" data-n="1">');
      // The call that started the sub-agent is the sub-agent's row: what it is, what its events
      // call it where the call did not say, how it ended and how much it did.
      expect(seen).toContain(
        '<li class="sc-talk-item sc-talk-step sc-talk-tool" data-n="2"><details class="sc-talk-tool-fold"><summary class="sc-talk-tool-head sc-talk-agent-head"><span class="sc-name sc-talk-agent-name" title="Explore">Explore</span><span class="sc-badge sc-badge-neutral">Done</span>',
      );
      expect(seen).toContain(
        '<span class="sc-muted sc-talk-agent-facts"><span class="sc-talk-kind">Sub-agent</span>1 tool call · 0:00</span>',
      );
      // What it thought, said and called stand inside the row, a line each, with no label: whose
      // they are is said once, by the row.
      const inside = seen.slice(
        seen.indexOf('<ol class="sc-talk sc-talk-steps" aria-label="What the sub-agent did">'),
        seen.indexOf('data-n="7"'),
      );
      expect(inside).toContain(
        '<li class="sc-talk-item sc-talk-step sc-talk-thought" data-n="3"><details class="sc-talk-tool-fold"><summary class="sc-talk-tool-head"><span class="sc-talk-kind">Thought</span><span class="sc-talk-tool-line">Where are they?</span><time',
      );
      expect(inside).toContain(
        '<li class="sc-talk-item sc-talk-step sc-talk-thought" data-n="4"><details class="sc-talk-tool-fold"><summary class="sc-talk-tool-head"><span class="sc-talk-kind">Said</span><span class="sc-talk-tool-line">Looking in the routes.</span><time',
      );
      // What it said is not the agent's word to whoever reads, and is Markdown as the agent's is.
      expect(inside).toContain(
        '<div class="sc-prose"><p>Looking in the <strong>routes</strong>.</p>\n<p>Then the tests.</p></div>',
      );
      expect(seen).not.toContain('<li class="sc-talk-item sc-talk-said" data-n="4">');
      expect(inside).toContain(
        '<code class="sc-talk-tool-name">Bash</code><span class="sc-talk-tool-line">ls src</span><time',
      );
      expect(inside).not.toContain("sc-badge");
      // A row's line for what was said shows its first line without the marks of its Markdown.
      expect(saidLine("\n## A *heading*\nMore.")).toBe("A *heading*");
      expect(saidLine("- The `form` has **one** step.")).toBe("The form has one step.");
      expect(saidLine("> 1. quoted")).toBe("1. quoted");
      expect(saidLine("12. Twelfth")).toBe("Twelfth");
      expect(saidLine("")).toBe("");
      // A note of the sub-agent stands inside too, and says nothing of whose it is there.
      expect(inside).toContain('data-n="10"');
      expect(inside).not.toContain("sc-talk-fact");
      // What the sub-agent answered is the row's own, after what it did.
      expect(inside).toContain('<pre class="sc-talk-code sc-talk-code-answer">Found.</pre>');
    });

    it("stands where it stood, labelled, where it names a call the session does not hold", () => {
      expect(seen).toContain(
        '<span class="sc-talk-tool-line">From another.</span><span class="sc-badge sc-badge-neutral">Sub-agent</span>',
      );
      expect(seen).toContain(`Sub-agent: &lt;b&gt;${"n".repeat(37)}</span>`);
      expect(seen).not.toContain("<b>");
      // Such a note says whose it is as a fact, and never the id of the call.
      expect(seen).toContain('<span class="sc-talk-fact">sub-agent Plan</span>');
      expect(seen).not.toContain("toolu_a9</span>");
    });

    it("is a sub-agent's only by the id of a call", () => {
      expect(subagentOf(event(1, { data: { parent: 7, subagent: "x" } }))).toBeUndefined();
      expect(subagentOf(event(1, { data: { subagent: "x" } }))).toBeUndefined();
      expect(subagentOf(event(1, { data: { parent: "p", subagent: 7 } }))).toBe("");
      expect(subagentOf(undefined)).toBeUndefined();
    });

    it("reads in Korean too", () => {
      const korean = drawTranscript(
        {
          events: [
            event(1, { text: "보는 중.", data: whose }),
            event(2, {
              kind: "tool_call",
              text: "{}",
              data: { tool: "Agent", id: "a", starts: "Explore: 경로 찾기" },
            }),
            event(3, {
              kind: "tool_call",
              text: "ls",
              data: { tool: "Bash", id: "b", parent: "a" },
            }),
            event(4, { kind: "tool_result", text: "ok", data: { id: "a", error: true } }),
          ],
        },
        KOREAN,
      );
      expect(korean).toContain(">서브 에이전트: Explore<");
      expect(korean).toContain(
        '<span class="sc-name sc-talk-agent-name" title="Explore: 경로 찾기">Explore: 경로 찾기</span><span class="sc-badge sc-badge-danger">실패</span>',
      );
      expect(korean).toContain(
        '<span class="sc-talk-kind">서브 에이전트</span>도구 호출 1회 · 0:00',
      );
      expect(korean).toContain('aria-label="서브 에이전트가 한 일"');
    });
  });

  describe("sub-agents that ran side by side", () => {
    const of = (parent: string, subagent?: string): Record<string, string> =>
      subagent === undefined ? { parent } : { parent, subagent };
    const events = [
      event(1, { kind: "person", text: "Go.", at: at(0), data: { signal: 1 } }),
      // Two started at once: one by a runner that says so (`starts`), one a runner of before wrote.
      event(2, {
        kind: "tool_call",
        text: "{}",
        at: at(10),
        data: { tool: "Agent", id: "a1", starts: "Explore: Find the routes" },
      }),
      event(3, { kind: "tool_call", text: "{}", at: at(10), data: { tool: "Task", id: "a2" } }),
      // What they did arrives interleaved.
      event(4, { kind: "thinking", text: "Where?", at: at(12), data: of("a1", "x") }),
      event(5, {
        kind: "tool_call",
        text: "ls",
        at: at(13),
        data: { tool: "Bash", id: "s1", ...of("a2", "Read the spec") },
      }),
      event(6, {
        kind: "tool_call",
        text: "cat a",
        at: at(14),
        data: { tool: "Read", id: "s2", ...of("a1") },
      }),
      event(7, { kind: "tool_result", text: "a", at: at(15), data: { id: "s1", ...of("a2") } }),
      event(8, { kind: "tool_result", text: "b", at: at(20), data: { id: "s2", ...of("a1") } }),
      event(9, {
        kind: "tool_call",
        text: "grep x",
        at: at(22),
        data: { tool: "Grep", id: "s3", ...of("a1") },
      }),
      // An answer with no id looks for a call that waits in its own sub-agent's line, finds
      // none there, and never joins another's: the first one's Grep waits, and is left alone.
      event(10, { kind: "tool_result", text: "c", at: at(25), data: of("a2") }),
      event(11, { kind: "assistant", text: "Read.", at: at(26), data: of("a2") }),
      // An event of a call the events do not hold stays in the session's own line.
      event(12, { kind: "assistant", text: "Elsewhere.", at: at(27), data: of("gone") }),
      event(13, { kind: "tool_result", text: "Spec read.", at: at(40), data: { id: "a2" } }),
      event(14, { kind: "assistant", text: "One is back.", at: at(41) }),
    ];
    const shape = (items: ReturnType<typeof talkOf>): unknown[] =>
      items.map((one) =>
        one.type === "tool"
          ? [
              `tool ${one.call?.n ?? "-"}/${one.result?.n ?? "-"}`,
              ...(one.steps === undefined ? [] : [shape([...one.steps])]),
            ]
          : `${one.type} ${one.event.n}`,
      );
    const talk = talkOf(events);
    // What the record says of each: its name, how it stands, how long, how many tools, what at.
    const now = Date.parse(at(100));

    it("are read each under its own call, a runner of before by what its events name", () => {
      expect(shape(talk)).toEqual([
        "told 1",
        ["tool 2/-", ["thought 4", ["tool 6/8"], ["tool 9/-"]]],
        ["tool 3/13", [["tool 5/7"], ["tool -/10"], "said 11"]],
        "said 12",
        "said 14",
      ]);
    });

    it("are said by name, how each stands, how long it ran, how many tools it called and what it is at", () => {
      const [, first, second] = talk;
      expect(first && subAgentOf(first, { now, live: true })).toEqual({
        n: 2,
        name: "Explore: Find the routes",
        startedAt: at(10),
        state: "running",
        seconds: 90,
        calls: 2,
        at: { at: "tool", tool: "Grep" },
      });
      // A runner of before named it on its events alone; done, it ran until its answer.
      expect(second && subAgentOf(second, { now, live: true })).toEqual({
        n: 3,
        name: "Read the spec",
        startedAt: at(10),
        state: "done",
        seconds: 30,
        calls: 1,
        at: undefined,
      });
      // A session that is not open has none running: it is ended, where the last thing it did was.
      expect(first && subAgentOf(first, { now, live: false })).toMatchObject({
        state: "ended",
        seconds: 12,
        at: undefined,
      });
      expect(subAgentOf({ type: "said", event: event(1) }, { now, live: true })).toBeUndefined();
      expect(talk[0] && subAgentOf(talk[0], { now, live: true })).toBeUndefined();
    });

    it("are listed while at work in the turn under way, in the order they were started", () => {
      expect(atWorkOf(events, now).map((one) => [one.name, one.calls, one.seconds])).toEqual([
        ["Explore: Find the routes", 2, 90],
      ]);
      expect(atWorkOf(events.slice(0, 3), now).map((one) => [one.name, one.at])).toEqual([
        ["Explore: Find the routes", { at: "working" }],
      ]);
      // What the agent itself is at is the call that started them, whatever they do meanwhile.
      expect(workingOf(events.slice(0, 9))).toEqual({ at: "tool", tool: "Task" });
    });

    it("end with the turn they were started in, and an id used again is another's", () => {
      const done = event(15, {
        kind: "status",
        text: "The turn completed.",
        at: at(60),
        data: { turn: "completed" },
      });
      const ended = talkOf([...events, done])[1];
      expect(ended && subAgentOf(ended, { now, live: true })).toMatchObject({
        state: "ended",
        seconds: 50,
        at: undefined,
      });
      expect(atWorkOf([...events, done], now)).toEqual([]);
      const next = [
        ...events,
        done,
        event(16, { kind: "wake", text: "", at: at(70), data: { signal: 2 } }),
        event(17, {
          kind: "tool_call",
          text: "{}",
          at: at(80),
          data: { tool: "Agent", id: "a1", starts: "Plan" },
        }),
        event(18, { kind: "thinking", text: "Hm.", at: at(85), data: of("a1") }),
      ];
      // An id used again is another call, with a sub-agent of its own.
      expect(atWorkOf(next, now).map((one) => [one.n, one.name, one.at])).toEqual([
        [17, "Plan", { at: "thinking" }],
      ]);
      expect(shape(talkOf(next)).slice(-2)).toEqual(["wake 16", ["tool 17/-", ["thought 18"]]]);
    });

    it("are not at work once their call failed or was refused", () => {
      const failed = talkOf([
        event(1, { kind: "tool_call", text: "{}", at: at(0), data: { id: "f", starts: "x" } }),
        event(2, { kind: "tool_result", text: "no", at: at(7), data: { id: "f", error: true } }),
        event(3, { kind: "tool_call", text: "{}", at: at(8), data: { id: "r", starts: "y" } }),
        event(4, { kind: "permission", text: "", at: at(9), data: { id: "r", answer: "denied" } }),
      ]);
      expect(failed.map((one) => subAgentOf(one, { now, live: true })?.state)).toEqual([
        "failed",
        "ended",
      ]);
    });

    it("say how long they ran as a clock does", () => {
      expect(clockOf(0)).toBe("0:00");
      expect(clockOf(67)).toBe("1:07");
      expect(clockOf(3725)).toBe("1:02:05");
      expect(clockOf(Number.NaN)).toBe("0:00");
    });
  });

  describe("a sub-agent that goes on in the background", () => {
    const of = { parent: "b1", subagent: "general-purpose: Count the fixtures" };
    const turn = (n: number, seconds: number) =>
      event(n, {
        kind: "status",
        text: "The turn completed.",
        at: at(seconds),
        data: { turn: "completed" },
      });
    const events = [
      event(1, { kind: "person", text: "Go.", at: at(0), data: { signal: 1 } }),
      event(2, {
        kind: "tool_call",
        text: "{}",
        at: at(10),
        data: { tool: "Agent", id: "b1", starts: of.subagent },
      }),
      // Answered at once, with the word that it was started and goes on.
      event(3, {
        kind: "tool_result",
        text: "Async agent launched successfully.",
        at: at(11),
        data: { id: "b1", error: false, background: true },
      }),
      event(4, { kind: "assistant", text: "Started.", at: at(12) }),
      turn(5, 13),
      // What it does comes after the turn that started it is over.
      event(6, {
        kind: "tool_call",
        text: "ls",
        at: at(20),
        data: { tool: "Bash", id: "s1", ...of },
      }),
      event(7, { kind: "tool_result", text: "two", at: at(21), data: { id: "s1", ...of } }),
      event(8, {
        kind: "tool_call",
        text: "wc",
        at: at(30),
        data: { tool: "Bash", id: "s2", ...of },
      }),
    ];
    const now = Date.parse(at(100));
    const row = (all: Events) => {
      const one = talkOf(all)[1];
      return one === undefined ? undefined : subAgentOf(one, { now, live: true });
    };
    // Another turn of the agent's, begun and ended meanwhile, ends nothing of it.
    const later = [
      ...events,
      event(9, { kind: "wake", text: "", at: at(40), data: { signal: 2 } }),
      event(10, { kind: "assistant", text: "Noted.", at: at(41) }),
      turn(11, 42),
    ];
    // Its own line says when it ended: done from there, with how long it ran until then.
    const over = (n: number, seconds: number, how: string) =>
      event(n, {
        kind: "status",
        text: "The sub-agent is done.",
        at: at(seconds),
        data: { ...of, over: how },
      });
    const done = [
      ...later,
      event(12, { kind: "tool_result", text: "2", at: at(50), data: { id: "s2", ...of } }),
      over(13, 51, "completed"),
    ];

    it("is at work past its call's answer and the end of any turn", () => {
      // Not done by its call's answer, and not ended by the turn's end: at work, by what it does.
      expect(row(events)).toEqual({
        n: 2,
        name: of.subagent,
        startedAt: at(10),
        state: "running",
        seconds: 90,
        calls: 2,
        at: { at: "tool", tool: "Bash" },
      });
      // The agent's own turn is over, and its sub-agent is at work all the same.
      expect(workingOf(events)).toBeUndefined();
      expect(atWorkOf(events, now).map((one) => [one.n, one.name, one.calls])).toEqual([
        [2, of.subagent, 2],
      ]);
      expect(row(later)?.state).toBe("running");
      expect(atWorkOf(later, now)).toHaveLength(1);
    });

    it("is over once its own line says so: done, failed or stopped", () => {
      expect(row(done)).toMatchObject({ state: "done", seconds: 41, calls: 2, at: undefined });
      expect(atWorkOf(done, now)).toEqual([]);
      expect(row([...later, over(12, 51, "failed")])?.state).toBe("failed");
      expect(row([...later, over(12, 51, "stopped")])?.state).toBe("ended");
    });

    it("has its word that it ended inside its row, with whose it is and how not said twice", () => {
      const note = drawTranscript({ events: done, live: true });
      expect(note).toContain(
        `<span class="sc-name sc-talk-agent-name" title="${of.subagent}">${of.subagent}</span><span class="sc-badge sc-badge-neutral">Done</span>`,
      );
      expect(note).toMatch(
        /data-n="13"><span class="sc-talk-note-line"><span class="sc-talk-kind">Status<\/span><span>The sub-agent is done\.<\/span>/,
      );
    });

    it("is at work again once it does something after that word", () => {
      const again = [
        ...done,
        event(14, {
          kind: "tool_call",
          text: "ls",
          at: at(60),
          data: { tool: "Bash", id: "s3", ...of },
        }),
      ];
      expect(row(again)).toMatchObject({ state: "running", calls: 3, seconds: 90 });
      expect(row([...again, over(15, 70, "completed")])).toMatchObject({
        state: "done",
        seconds: 60,
      });
    });

    it("ends with the session, and is none where no session is open", () => {
      const ended = [
        ...later,
        event(12, {
          kind: "status",
          text: "The session ended.",
          at: at(45),
          data: { ended: "stopped" },
        }),
      ];
      expect(row(ended)).toMatchObject({ state: "ended", seconds: 35 });
      expect(atWorkOf(ended, now)).toEqual([]);
      const first = talkOf(later)[1];
      expect(first && subAgentOf(first, { now, live: false })).toMatchObject({
        state: "ended",
        seconds: 20,
      });
    });

    it("is none where its start failed, or where it ran in the foreground and was answered", () => {
      const refused = talkOf([
        event(1, { kind: "tool_call", text: "{}", at: at(0), data: { id: "f", starts: "x" } }),
        event(2, { kind: "tool_result", text: "no", at: at(1), data: { id: "f", error: true } }),
        turn(3, 2),
      ]);
      expect(refused[0] && subAgentOf(refused[0], { now, live: true })?.state).toBe("failed");
      // One in the foreground says it ended just before its call is answered: by the answer, as before.
      const fore = [
        event(1, { kind: "tool_call", text: "{}", at: at(0), data: { id: "f1", starts: "y" } }),
        event(2, {
          kind: "status",
          text: "The sub-agent is done.",
          at: at(5),
          data: { parent: "f1", subagent: "y", over: "completed" },
        }),
      ];
      const fored = (all: Events) => {
        const one = talkOf(all)[0];
        return one === undefined ? undefined : subAgentOf(one, { now, live: true });
      };
      expect(fored(fore)).toMatchObject({ state: "done", seconds: 5 });
      expect(
        fored([
          ...fore,
          event(3, { kind: "tool_result", text: "no", at: at(6), data: { id: "f1", error: true } }),
        ]),
      ).toMatchObject({ state: "failed", seconds: 6 });
    });

    it("is ended by no word that is none, and by none that is sealed", () => {
      expect(
        row([
          ...events,
          event(9, { kind: "status", text: "x", at: at(40), data: { ...of, over: 1 } }),
        ])?.state,
      ).toBe("running");
      expect(
        row([
          ...done.slice(0, -1),
          event(13, {
            kind: "status",
            at: at(51),
            data: { ...of, over: "completed" },
            sealed: { by: ALICE, at: WHEN, reason: "x" },
          }),
        ])?.state,
      ).toBe("running");
    });
  });

  it("reads a sub-agent that was stopped in the middle of a call as stopped, one started again as at work, and one a sub-agent started past that one's end", () => {
    const of = (parent: string) => ({ parent, subagent: parent });
    const starts = (n: number, id: string, more: object = {}) =>
      event(n, { kind: "tool_call", text: "{}", data: { tool: "Agent", id, starts: id, ...more } });
    const goesOn = (n: number, id: string, more: object = {}) =>
      event(n, { kind: "tool_result", data: { id, error: false, background: true, ...more } });
    const over = (n: number, parent: string, how: string) =>
      event(n, { kind: "status", text: "x", data: { ...of(parent), over: how } });
    const turn = (n: number) =>
      event(n, { kind: "status", text: "The turn completed.", data: { turn: "completed" } });
    const names = (all: Events) => atWorkOf(all, Date.parse(WHEN)).map((one) => one.name);
    // Stopped in the middle of a call, as a product says it: that the sub-agent ended first, and
    // then what became of the call. Nothing of that is work, and no turn changes it.
    const stopped = [
      starts(1, "b1"),
      goesOn(2, "b1"),
      turn(3),
      event(4, { kind: "tool_call", text: "make", data: { id: "s1", ...of("b1") } }),
      over(5, "b1", "stopped"),
      event(6, { kind: "tool_result", text: "no", data: { id: "s1", error: true, ...of("b1") } }),
      event(7, { kind: "permission", text: "no", data: { answer: "denied", ...of("b1") } }),
      turn(8),
    ];
    expect(names(stopped)).toEqual([]);
    const first = talkOf(stopped)[0];
    expect(first && subAgentOf(first, { now: Date.parse(WHEN), live: true })?.state).toBe("ended");
    // Its own word that it was started again, before anything it does: at work from there.
    const again = [
      ...stopped,
      event(9, { kind: "status", text: "The sub-agent was started again.", data: of("b1") }),
      turn(10),
    ];
    expect(names(again)).toEqual(["b1"]);
    expect(names([...again, over(11, "b1", "completed")])).toEqual([]);
    // One a sub-agent started in the background goes on past the end of that one.
    const nested = [
      starts(1, "b1"),
      goesOn(2, "b1"),
      starts(3, "n1", of("b1")),
      goesOn(4, "n1", of("b1")),
      over(5, "b1", "completed"),
      turn(6),
    ];
    expect(names(nested)).toEqual(["n1"]);
    expect(names([...nested, over(7, "n1", "completed")])).toEqual([]);
  });

  it("says whether the events read hold a sub-agent's work without the call that started it", () => {
    const call = event(1, { kind: "tool_call", text: "{}", data: { tool: "Agent", id: "a1" } });
    const step = event(2, { kind: "tool_call", text: "ls", data: { id: "s1", parent: "a1" } });
    expect(lacksStarter([])).toBe(false);
    expect(lacksStarter([call, step])).toBe(false);
    // The call stands before the events read: what the sub-agent did is there without it.
    expect(lacksStarter([step])).toBe(true);
    expect(lacksStarter([call, event(3, { kind: "assistant", data: { parent: "gone" } })])).toBe(
      true,
    );
    // An event of the session's own names no call, and what is no id names none.
    expect(lacksStarter([event(4, { kind: "assistant" }), event(5, { data: { parent: 7 } })])).toBe(
      false,
    );
    // A call a sub-agent made is a call too: what the one it started did stands under it.
    expect(lacksStarter([call, step, event(6, { kind: "thinking", data: { parent: "s1" } })])).toBe(
      false,
    );
  });

  describe("a session as a conversation, with nothing an agent's product printed as HTML", () => {
    const picture = { id: idOf("f1"), name: "screen.png", size: 2048, contentType: "image/png" };
    const sheet = { id: idOf("f2"), name: "export.csv", size: 55, contentType: "text/csv" };
    const seen = drawTranscript({
      agent: mira,
      events: [
        event(1, {
          kind: "person",
          text: "Hold the release.",
          data: {
            signal: 3,
            kind: "interrupt",
            by: "alice",
            agent: "Claude Code",
            key: null,
            files: "export.csv",
            unseen: "screen.png",
          },
          files: [picture],
        }),
        event(2, { text: "<script>alert(1)</script>\n  [x](javascript:alert(1))" }),
        event(3, {
          kind: "tool_call",
          text: "ls -la\nsecond line",
          data: { tool: "Bash", id: "t1" },
        }),
        event(4, {
          kind: "tool_result",
          text: "The beginning",
          whole: 60_000,
          data: { id: "t1", error: true },
        }),
        event(5, { kind: "tool_result", text: "", files: [picture] }),
        event(6, { text: "", sealed: { by: ALICE, at: WHEN, reason: "A token in it." } }),
        event(7, { kind: "thinking", text: "First thought.\nSecond line." }),
        event(8, { kind: "status", text: "The product started.", data: { model: "opus" } }),
      ],
      fileHref: (id) => `/api/v1/agents/mira/sessions/s/files/${id}`,
      signalFiles: (number) => (number === 3 ? [picture, sheet] : undefined),
      signalFileHref: (number, id) => `/api/v1/agents/mira/signals/${number}/files/${id}`,
      onReadWhole: async () => "whole",
    });

    it("shows what the agent was told: who said it and through what, its words and its files", () => {
      // What the agent was told: who said it and through what, what kind of signal it was where
      // it was more than a tell, its words, its picture, and the file that is no picture, to save
      // from the signal's own address.
      expect(seen).toContain('<li class="sc-talk-item sc-talk-told" data-n="1">');
      // Who said it stands under the words, as in a chat, and not within them.
      expect(seen).toMatch(
        /<\/div><div class="sc-talk-meta sc-fine"><span class="sc-name">alice<\/span><span>through Claude Code<\/span>/,
      );
      expect(seen).toMatch(/<span class="sc-badge sc-badge-neutral">Interrupt<\/span>/);
      expect(seen).toContain('<pre class="sc-talk-text">Hold the release.</pre>');
      expect(seen).toContain(
        '<a href="/api/v1/agents/mira/signals/3/files/0199c4d8-0000-7000-8000-0000000000f2" download="export.csv">export.csv</a>',
      );
      // A picture is shown, never offered among the files to save.
      expect(seen).not.toContain('download="screen.png"');
      // What its product was not shown as a picture is said to whoever sent it.
      expect(seen).toContain(
        "Not shown to the agent as a picture, since its product takes none: handed over as a file in its desk (screen.png).",
      );
    });

    it("shows what the agent said, its raw HTML as text and a link that would run something as none", () => {
      // What the agent said, beside its picture: Markdown, whose raw HTML stays text and whose
      // link that would run something leads nowhere.
      expect(seen).toContain('<li class="sc-talk-item sc-talk-said" data-n="2">');
      expect(seen).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(seen).toContain('<span title="javascript:alert(1)">x</span>');
      expect(seen).not.toContain("<script>");
      expect(seen).not.toContain('href="javascript:');
      expect(seen).toMatch(
        /<li class="sc-talk-item sc-talk-said" data-n="2"><(?:img|span) class="[^"]*sc-avatar/,
      );
    });

    it("shows a tool's call and its answer as one row that opens", () => {
      expect(seen).toContain(
        '<li class="sc-talk-item sc-talk-step sc-talk-tool sc-talk-tool-failed" data-n="3">',
      );
      expect(seen).toContain(
        '<code class="sc-talk-tool-name">Bash</code><span class="sc-talk-tool-line">ls -la</span>',
      );
      expect(seen).toMatch(/<span class="sc-badge sc-badge-danger">Failed<\/span>/);
      expect(seen).toContain('<pre class="sc-talk-code">ls -la\nsecond line</pre>');
      expect(seen).toContain('<pre class="sc-talk-code sc-talk-code-answer">The beginning</pre>');
      expect(seen).toContain("The beginning of 59 KB.");
      expect(seen).toContain(">Read it whole<");
    });

    it("shows a picture a tool returned under its row, and what was sealed as that", () => {
      expect(seen).toContain(
        '<button type="button" class="sc-picture-thumb" aria-label="Open the picture screen.png"><img src="/api/v1/agents/mira/sessions/s/files/0199c4d8-0000-7000-8000-0000000000f1?preview=1024" alt="screen.png"',
      );
      expect(seen).not.toContain('target="_blank"');
      expect(seen).toContain("Sealed by Alice Example: A token in it.");
    });

    it("folds a thought to its first line, and notes what the runner said", () => {
      expect(seen).toContain(
        '<span class="sc-talk-kind">Thought</span><span class="sc-talk-tool-line">First thought.</span>',
      );
      expect(seen).toContain('<span class="sc-talk-kind">Status</span>');
      expect(seen).toContain('<span class="sc-talk-fact">model opus</span>');
      expect(seen.match(/<li class="sc-talk-item/g)).toHaveLength(7);
    });

    it("says that a call is under way while its agent is, and later that its end is not known, and that one was refused", () => {
      const events = [
        event(1, { kind: "tool_call", text: "sleep 60", data: { tool: "Bash", id: "w" } }),
        event(2, {
          kind: "permission",
          text: "Refused.",
          data: { tool: "edit", id: "x", answer: "denied" },
        }),
      ];
      const waits = drawTranscript({ events, live: true });
      expect(waits).toContain(">running<");
      expect(waits).toMatch(/<span class="sc-badge sc-badge-warning">Refused<\/span>/);
      // Of a session that is over, one cut at a command say, no answer to the call will come.
      const over = drawTranscript({ events });
      expect(over).toContain(">end unknown<");
      expect(over).not.toContain(">running<");
    });

    it("says of no call that it is under way once the turn it was made in ended, a sub-agent's among them", () => {
      const cut = [
        event(1, { kind: "tool_call", text: "sleep 60", data: { tool: "Bash", id: "w" } }),
        event(2, {
          kind: "tool_call",
          text: "Read the notes.",
          data: { tool: "Agent", id: "a", starts: "reader" },
        }),
        event(3, {
          kind: "tool_call",
          text: "notes.md",
          data: { tool: "Read", id: "r", parent: "a", subagent: "reader" },
        }),
      ];
      const under = drawTranscript({ events: cut, live: true });
      expect(under.match(/>running</g)).toHaveLength(2);
      const ended = [
        ...cut,
        event(4, { kind: "status", text: "The turn ended.", data: { turn: "completed" } }),
      ];
      const after = drawTranscript({ events: ended, live: true });
      expect(after.match(/>end unknown</g)).toHaveLength(2);
      expect(after).not.toContain(">running<");
      // The session is open yet: the next turn's call is under way, and it alone.
      const next = drawTranscript({
        events: [
          ...ended,
          event(5, { kind: "tool_call", text: "sleep 90", data: { tool: "Bash", id: "w" } }),
        ],
        live: true,
      });
      expect(next.match(/>running</g)).toHaveLength(1);
      expect(next.match(/>end unknown</g)).toHaveLength(2);
      // An answer that came all the same is the call's own.
      const late = drawTranscript({
        events: [
          ...ended,
          event(5, { kind: "tool_result", text: "Late.", data: { tool: "Bash", id: "w" } }),
        ],
        live: true,
      });
      expect(late).toContain("Late.");
      expect(late.match(/>end unknown</g)).toHaveLength(1);
    });

    // A turn stopped for a message says no completion, since the next begins at once with it;
    // nor does one the usage limit ended, or one that failed with a message waiting.
    it.each<[string, "status" | "error"]>([
      ["turn_stopped_for_message", "status"],
      ["limit_reached", "status"],
      ["turn_refused", "error"],
    ])(
      "says so of a turn that says no completion, and of the next turn's call that it is under way: %s",
      (line, kind) => {
        const over = [
          event(1, { kind: "tool_call", text: "sleep 60", data: { tool: "Bash", id: "w" } }),
          event(2, {
            kind: "tool_call",
            text: "Read the notes.",
            data: { tool: "Agent", id: "a", starts: "reader" },
          }),
          event(3, {
            kind: "tool_call",
            text: "notes.md",
            data: { tool: "Read", id: "r", parent: "a", subagent: "reader" },
          }),
          event(4, { kind: "person", text: "Look at the plan first.", data: { signal: 2 } }),
          event(5, { kind, text: "The turn is over.", data: { line } }),
        ];
        const after = drawTranscript({ events: over, live: true });
        expect(after.match(/>end unknown</g)).toHaveLength(2);
        expect(after).not.toContain(">running<");
        const next = drawTranscript({
          events: [
            ...over,
            event(6, { kind: "tool_call", text: "plan.md", data: { tool: "Read", id: "p" } }),
          ],
          live: true,
        });
        expect(next.match(/>running</g)).toHaveLength(1);
        expect(next.match(/>end unknown</g)).toHaveLength(2);
      },
    );

    it("ends no call at such a line of a sub-agent's, nor at the same word on an event of another kind", () => {
      const goesOn = drawTranscript({
        events: [
          event(1, {
            kind: "tool_call",
            text: "Read the notes.",
            data: { tool: "Agent", id: "a", starts: "reader" },
          }),
          event(2, { kind: "tool_call", text: "sleep 60", data: { tool: "Bash", id: "w" } }),
          event(3, {
            kind: "error",
            text: "The turn ended with an error.",
            data: { line: "turn_failed", parent: "a", subagent: "reader" },
          }),
          event(4, { kind: "assistant", text: "Waiting.", data: { line: "turn_stopped" } }),
        ],
        live: true,
      });
      expect(goesOn.match(/>running</g)).toHaveLength(1);
      expect(goesOn).not.toContain(">end unknown<");
    });

    it("names the files of a word where the page has not read the record, with no link", () => {
      const named = drawTranscript({
        events: [
          event(1, { kind: "person", text: "See.", data: { signal: 4, files: "a.csv, b.pdf" } }),
        ],
      });
      expect(named).toContain("Files: a.csv, b.pdf");
      expect(named).not.toContain("download=");
    });

    it("shows what is given for a session with no event, and what stands at the foot with it", () => {
      expect(drawTranscript({ events: [], fileHref: () => "", empty: <p>none</p> })).toBe(
        "<p>none</p>",
      );
      // What stands at the foot is there with no event too: words that wait for a first session.
      expect(
        drawTranscript({
          events: [],
          fileHref: () => "",
          empty: <p>none</p>,
          foot: <li>waits</li>,
        }),
      ).toBe(
        '<p>none</p><ol class="sc-talk" aria-label="What the agent is doing"><li>waits</li></ol>',
      );
    });
  });

  it("says what the record names in words of its own in the words of the page", () => {
    const events = [
      event(1, {
        kind: "wake",
        text: "A task was assigned.",
        data: { signal: 2, source: "board", key: "task.assigned", origin: "the feed" },
      }),
      event(2, { kind: "permission", text: "", data: { tool: "edit", id: "p", answer: "denied" } }),
      event(3, {
        kind: "person",
        text: "Go on.",
        data: { signal: 3, kind: "restart", by: "alice" },
      }),
      event(4, { kind: "status", text: "", data: { constructor: "x", model: "opus" } }),
      event(5, {
        kind: "permission",
        text: "",
        data: { tool: "edit", id: "q", answer: "postponed" },
      }),
    ];
    const korean = drawTranscript({ events }, KOREAN);
    // A fact is called by the page's word for it, an answer is said in the page's language, and
    // a signal's kind is the word the conversation has for it.
    expect(korean).toContain('<span class="sc-talk-fact">출처 board</span>');
    expect(korean).toContain('<span class="sc-talk-fact">대상 task.assigned</span>');
    expect(korean).toContain('<span class="sc-talk-fact">모델 opus</span>');
    expect(korean).toContain("권한 · 거절됨");
    expect(korean).toMatch(/<span class="sc-badge sc-badge-neutral">재시작<\/span>/);
    expect(korean).not.toContain("source board");
    expect(korean).not.toContain("· denied");
    // What a newer runner writes, which the pack has no word for, stands as it came; and a
    // name every object has is no word of the pack, whatever a runner sends.
    expect(korean).toContain('<span class="sc-talk-fact">origin the feed</span>');
    expect(korean).toContain('<span class="sc-talk-fact">constructor x</span>');
    expect(korean).toContain("권한 · postponed");
    const english = drawTranscript({ events });
    expect(english).toContain('<span class="sc-talk-fact">from board</span>');
    expect(english).toContain('<span class="sc-talk-fact">about task.assigned</span>');
    expect(english).toContain("Permission · denied");
    expect(wordOf({ stop: "Stop" }, "stop")).toBe("Stop");
    expect(wordOf({ stop: "Stop" }, "set")).toBe("set");
    expect(wordOf({ stop: "Stop" }, "toString")).toBe("toString");
  });

  it("says a line of the runner's own in the reader's language, its values as facts where the sentence lacks them and the product's words under it (ADR-0012)", () => {
    const events = [
      event(1, {
        kind: "status",
        text: "The product started.",
        data: { line: "started", model: "opus" },
      }),
      event(2, {
        kind: "error",
        text: "The product's process ended with code 1.\nEACCES: permission denied",
        data: { line: "process_ended", exit: "code 1" },
      }),
      // A runner before wrote the line with no name: it is shown as it came.
      event(3, { kind: "status", text: "The product started.", data: { model: "sonnet" } }),
      event(4, {
        kind: "permission",
        text: "Denied, with nobody at the terminal to ask.\nBash sudo true",
        data: { line: "leave_denied", tool: "Bash", answer: "denied" },
      }),
      // What woke the agent is somebody else's word, whatever it calls itself.
      event(5, { kind: "wake", text: "Ready to go.", data: { line: "turn_stopped" } }),
    ];
    const korean = drawTranscript({ events }, KOREAN);
    expect(korean).toContain("Ready to go.");
    expect(korean).not.toContain("턴이 멈췄습니다");
    expect(korean).toContain("<span>제품이 시작되었습니다.</span>");
    expect(korean).toContain('<span class="sc-talk-fact">모델 opus</span>');
    expect(korean).toContain("<span>제품의 프로세스가 끝났습니다(code 1).</span>");
    expect(korean).toContain(
      '<pre class="sc-talk-text sc-talk-text-note">EACCES: permission denied</pre>',
    );
    expect(korean).not.toContain("process ended");
    expect(korean).toContain(
      '<p class="sc-talk-note-line"><span>권한 · 터미널에서 허락할 사람이 없어 거절되었습니다. · Bash sudo true</span></p>',
    );
    expect(korean).toContain('<span class="sc-talk-tool-line">Bash sudo true</span>');
    expect(korean).toContain('<span class="sc-talk-fact">모델 sonnet</span>');
    expect(korean.split("<span>The product started.</span>")).toHaveLength(2);
    for (const fact of ["started", "process_ended", "code 1"]) {
      expect(korean).not.toContain(`${fact}</span>`);
    }
  });

  it("says once on a session's record what cut the agent at work, in the note's own words (ADR-0321)", () => {
    const text = "The agent was cut at work, at 09:14: the product's process ended with code 137.";
    const note = drawTranscript({
      events: [event(1, { kind: "status", text, data: { cut: "product" } })],
      live: true,
    });
    expect(note).toContain("ended with code 137.</span>");
    expect(note).not.toContain("sc-talk-fact");
  });

  it("says where a turn ended and how long it took, who stopped one with no words, and what was never read", () => {
    const seen = drawTranscript({
      events: [
        event(1, { kind: "person", text: "Count them.", at: at(0), data: { signal: 1 } }),
        event(2, { text: "Six.", at: at(40) }),
        event(3, {
          kind: "status",
          text: "The turn completed.",
          at: at(133),
          data: { turn: "completed" },
        }),
        event(4, {
          kind: "person",
          text: "",
          at: at(200),
          data: { signal: 3, kind: "interrupt", by: "alice" },
        }),
        event(5, {
          kind: "person",
          text: "And the refunds?",
          at: at(201),
          data: { signal: 2, by: "alice", unread: true },
        }),
        event(6, {
          kind: "status",
          text: "The turn completed.",
          at: at(202),
          data: { turn: "completed" },
        }),
      ],
    });
    // A turn's end is a line of its own, with how long the agent was at it, and no note of a status.
    expect(seen).toContain('<li class="sc-talk-item sc-talk-turn" data-n="3">');
    expect(seen).toContain("Done in 2m 13s");
    expect(seen).not.toContain("The turn completed.");
    expect(seen).toContain("Done in 2s");
    // An interrupt with no words is who stopped the turn, and no message.
    expect(seen).toContain('<li class="sc-talk-item sc-talk-note sc-fine" data-n="4">');
    expect(seen).toContain("alice interrupted, so that what waited is read now.");
    // What the session ended on before the agent took it says so.
    expect(seen).toContain(
      '<p class="sc-talk-note-line sc-talk-unread">The session ended before the agent read this.</p>',
    );
    expect(seen.match(/sc-talk-unread/g)).toHaveLength(1);
    const korean = drawTranscript(
      {
        events: [
          event(1, { kind: "person", text: "세어 주세요.", at: at(0), data: { signal: 1 } }),
          event(2, {
            kind: "status",
            text: "The turn completed.",
            at: at(45),
            data: { turn: "completed" },
          }),
        ],
      },
      KOREAN,
    );
    expect(korean).toContain("45초 만에 마침");
    // How a session ended is said by the note's words, and not again as a fact beside them.
    const over = drawTranscript({
      events: [
        event(1, {
          kind: "status",
          text: "The session ended: stopped.",
          data: { ended: "stopped" },
        }),
      ],
    });
    expect(over).toContain("<span>The session ended: stopped.</span>");
    expect(over).not.toContain("sc-talk-fact");
  });

  it("draws a line again only when what it shows changed, however many events arrive", () => {
    const session = [
      event(1, { kind: "person", text: "Go.", data: { signal: 4 } }),
      event(2, { kind: "thinking", text: "Hm." }),
      event(3, { kind: "tool_call", text: "ls", data: { tool: "Bash", id: "t1" } }),
      event(4, { kind: "tool_result", text: "a b", data: { id: "t1" } }),
      event(5, { kind: "assistant", text: "Done.", whole: 4096 }),
      event(6, { kind: "status", text: "", data: { turn: "completed" } }),
      event(7, { kind: "tool_call", text: "pwd", data: { tool: "Bash", id: "t2" } }),
    ];
    const before = drawnLines(session);
    expect(before.map((line) => line.key)).toEqual([1, 2, 3, 5, 6, 7]);
    // An event arrives: every line there was says the same and is not drawn again; the things
    // of the session are made anew each time, and the same events are the same line.
    const answer = event(8, { kind: "tool_result", text: "/home", data: { id: "t2" } });
    const after = drawnLines([...session, answer, event(9, { kind: "assistant", text: "Here." })]);
    expect(after.map((line) => line.key)).toEqual([1, 2, 3, 5, 6, 7, 9]);
    // All but the call that was answered, which now shows its answer.
    expect(same(before, after)).toEqual([true, true, true, true, true, false]);
    // A text read whole, and one being read, change the line they are of and no other.
    const whole = { of: "session", texts: { 5: "Done, at length." } };
    expect(same(before, drawnLines(session, { whole }))).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
    ]);
    expect(same(before, drawnLines(session, { reading: 4 }))).toEqual([
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
    // A text read in another session is no text of this one: nothing changes.
    expect(same(before, drawnLines(session, { whole: { ...whole, of: "another" } }))).toEqual(
      before.map(() => true),
    );
    // The account's picture stands beside what it said alone, so another picture draws that line.
    expect(same(before, drawnLines(session, { agent: { ...mira } }))).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
    ]);
    // Other files of the signal draw the line they came with; a new day, new hands and a turn
    // that began at another moment draw what shows them.
    expect(
      same(
        before,
        drawnLines(session, { signalFiles: () => [{ ...files[0], id: "f2" }] as typeof files }),
      ),
    ).toEqual([false, true, true, true, true, true]);
    expect(same(before, drawnLines(session, { today: "2026-11-15" }))).toEqual(
      before.map(() => false),
    );
    expect(same(before, drawnLines(session, { hands: { ...hands } }))).toEqual(
      before.map(() => false),
    );
    expect(
      same(before, drawnLines(session, { began: new Map([[6, "2026-11-14T02:00:00.000Z"]]) })),
    ).toEqual([true, true, true, true, false, true]);
  });

  it("draws a sub-agent's row again when what it did changed, and each of its lines only when that line did", () => {
    const linesOf: typeof drawnLines = (events, over = {}) =>
      drawnLines(events, { live: true, ...over });
    const whose = { parent: "a1", subagent: "Explore" };
    const session = [
      event(1, { kind: "tool_call", text: "{}", data: { tool: "Agent", id: "a1" } }),
      event(2, { kind: "thinking", text: "Hm.", data: whose }),
      event(3, { kind: "assistant", text: "Looking.", data: whose }),
      event(4, { kind: "tool_call", text: "ls", data: { tool: "Bash", id: "s1", ...whose } }),
      event(5, { kind: "assistant", text: "Mine." }),
      event(6, { kind: "assistant", text: "Whose?", data: { parent: "gone" } }),
    ];
    const before = linesOf(session);
    // The session's own line holds the sub-agent's row and what the agent said; what the
    // sub-agent did is the row's, a line each, each told that it stands inside.
    expect(before.map((line) => line.key)).toEqual([1, 5, 6]);
    const stepsOf = (lines: Lines): Lines => [...(lines[0]?.steps ?? [])];
    expect(stepsOf(before).map((line) => [line.key, line.inside])).toEqual([
      [2, true],
      [3, true],
      [4, true],
    ]);
    expect(before.map((line) => [line.live, line.inside, line.steps?.length])).toEqual([
      [true, undefined, 3],
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ]);
    // More of the sub-agent arrives: its row is drawn again, since it counts what it did; the
    // lines there were say the same, but for the call that was answered; no other line is drawn.
    const after = linesOf([
      ...session,
      event(7, { kind: "tool_result", text: "a b", data: { id: "s1", ...whose } }),
      event(8, { kind: "assistant", text: "Found.", data: whose }),
    ]);
    expect(after.map((line) => line.key)).toEqual([1, 5, 6]);
    expect(same(before, after)).toEqual([false, true, true]);
    expect(stepsOf(after).map((line) => line.key)).toEqual([2, 3, 4, 8]);
    expect(same(stepsOf(before), stepsOf(after))).toEqual([true, true, false]);
    // Nothing arrives: the row and all of it say the same, however often the events are read.
    expect(same(before, linesOf([...session]))).toEqual([true, true, true]);
    // Something of the session's own arrives: the row is not drawn again.
    expect(same(before, linesOf([...session, event(7, { text: "More." })]))).toEqual([
      true,
      true,
      true,
    ]);
    // A session that is no longer one whose agent is at work draws the row, which then runs no more.
    expect(same(before, linesOf(session, { live: false }))).toEqual([false, true, true]);
    // The turn ended with the sub-agent open: its row is drawn again, to say so.
    const ended = linesOf([
      ...session,
      event(7, { kind: "status", text: "", data: { turn: "completed" } }),
    ]);
    expect(same(before, ended).slice(0, 3)).toEqual([false, true, true]);
    // What a sub-agent said is a step with no picture beside it: another picture of the account
    // draws the account's own word again, and no line of a sub-agent's.
    expect(before.map((line) => line.agent)).toEqual([undefined, mira, undefined]);
    expect(stepsOf(before).map((line) => line.agent)).toEqual([undefined, undefined, undefined]);
    const pictured = linesOf(session, { agent: { ...mira } });
    expect(same(before, pictured)).toEqual([true, false, true]);
    // Whose an event is, is a fact of the event: another fact is another event, and its line
    // is drawn again, and that line alone of the sub-agent's.
    const renamed = linesOf(
      session.map((one) =>
        one.n === 3
          ? event(3, { kind: "assistant", text: "Looking.", data: { ...whose, subagent: "Plan" } })
          : one,
      ),
    );
    expect(same(stepsOf(before), stepsOf(renamed))).toEqual([true, false, true]);
    // A text read whole inside the row is that line's, and the row's with it.
    const whole = { of: "session", texts: { 3: "Looking, at length." } };
    const read = linesOf(session, { whole });
    expect(same(stepsOf(before), stepsOf(read))).toEqual([true, false, true]);
    expect(same(before, read)).toEqual([false, true, true]);
  });

  it("shows what the agent said as Markdown that is never HTML, with no picture fetched", () => {
    const said = [
      "## What I found",
      "",
      "- The **form** has one step.",
      "- See [the task](https://console.acme.example/projects/web/tasks/412) and `messages.ts`.",
      "",
      "| File | Lines |",
      "|---|---|",
      "| form.tsx | 120 |",
      "",
      "```ts",
      "const one = 1;",
      "```",
      "",
      "![the page](https://img.example/page.png) ![](https://img.example/bare.png) ![inline](data:image/png;base64,AAAA)",
      "",
      '<img src="https://img.example/raw.png" onerror="alert(1)"> [x](javascript:alert(1))',
    ].join("\n");
    const seen = drawTranscript({
      agent: mira,
      events: [
        event(1, { kind: "person", text: "**Not** Markdown.", data: { signal: 1 } }),
        event(2, { text: said, whole: 90_000 }),
        event(3, { kind: "thinking", text: "A *thought* stays text." }),
        event(4, { kind: "tool_call", text: "# not a heading", data: { tool: "Bash", id: "t" } }),
        event(5, { kind: "tool_result", text: "**out**", data: { id: "t", error: false } }),
      ],
      onReadWhole: async () => "whole",
    });
    // What the agent said: headings, a list, a table and code, as elements.
    expect(seen).toContain(
      '<li class="sc-talk-item sc-talk-said" data-n="2"><span class="sc-avatar',
    );
    expect(seen).toContain(
      '<div class="sc-talk-prose"><div class="sc-prose"><h2>What I found</h2>',
    );
    expect(seen).toContain("<li>The <strong>form</strong> has one step.</li>");
    expect(seen).toContain("<th>File</th>");
    expect(seen).toContain('<pre><code class="language-ts">const one = 1;\n</code></pre>');
    // A link opens elsewhere, and says nothing of where it came from.
    expect(seen).toContain(
      '<a href="https://console.acme.example/projects/web/tasks/412" target="_blank" rel="noopener noreferrer nofollow ugc">the task</a>',
    );
    // A picture is not fetched: its words, as a link for whoever chooses to open it; one that
    // is no address on the web is its words alone.
    expect(seen).not.toContain("<img");
    expect(seen).toContain(
      '<a href="https://img.example/page.png" target="_blank" rel="noopener noreferrer nofollow ugc">the page</a>',
    );
    expect(seen).toContain(
      '<a href="https://img.example/bare.png" target="_blank" rel="noopener noreferrer nofollow ugc">https://img.example/bare.png</a>',
    );
    expect(seen).toContain(
      '<span class="sc-prose-image-text" title="data:image/png;base64,AAAA">inline</span>',
    );
    expect(seen).not.toContain("/api/v1/pictures");
    // Raw HTML stays text, and a link that would run something leads nowhere.
    expect(seen).toContain("&lt;img src=");
    expect(seen).not.toContain('onerror="alert');
    expect(seen).not.toContain('href="javascript:');
    expect(seen).toContain('<span title="javascript:alert(1)">x</span>');
    // A text the row keeps the beginning of is rendered as far as it goes, with the way to the rest.
    expect(seen).toContain("The beginning of 88 KB.");
    expect(seen).toContain(">Read it whole<");
    // What it was told, a thought, a tool's call and its answer stay text as they were written.
    expect(seen).toContain('<pre class="sc-talk-text">**Not** Markdown.</pre>');
    expect(seen).toContain('<pre class="sc-talk-text">A *thought* stays text.</pre>');
    expect(seen).toContain('<pre class="sc-talk-code"># not a heading</pre>');
    expect(seen).toContain('<pre class="sc-talk-code sc-talk-code-answer">**out**</pre>');
  });

  it("says where the record holds characters that do not show, in every text of it, and cuts no emoji in two (ADR-0358)", () => {
    const hid = "\u200B\u200B";
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const whose = { parent: "gone", subagent: `Ex${hid}plore` };
    const seen = drawTranscript({
      events: [
        event(1, { kind: "person", text: `Hold${hid} ${family}.`, data: { signal: 1 } }),
        event(2, { text: `Hold${hid} **it** ${family}.` }),
        event(3, { kind: "thinking", text: `Why${hid}?` }),
        event(4, { kind: "tool_call", text: `ls${hid}`, data: { tool: `Ba${hid}sh`, id: "t" } }),
        event(5, { kind: "tool_result", text: `\u001B[32mok\u001B[0m${hid}`, data: { id: "t" } }),
        event(6, { kind: "permission", text: `Denied${hid}.`, data: { id: "u", tool: "edit" } }),
        event(7, { kind: "status", text: `Started${hid}.`, data: { model: `op${hid}us` } }),
        event(8, { text: "Looking.", data: whose }),
        event(9, {
          kind: "tool_call",
          text: "{}",
          data: { tool: "Agent", id: "a", starts: `Find${hid}` },
        }),
        event(10, { kind: "thinking", text: `${"a".repeat(158)}${family} and more` }),
      ],
      fileHref: (id) => id,
    });
    const mark =
      '<span class="sc-badge sc-badge-neutral" title="2 characters that do not show, the first U+200B">U+200B ×2</span>';
    for (const text of [
      `<pre class="sc-talk-text">Hold${mark} ${family}.</pre>`,
      `<p>Hold${mark} <strong>it</strong> ${family}.</p>`,
      `<span class="sc-talk-tool-line">Why${mark}?</span>`,
      `<pre class="sc-talk-text">Why${mark}?</pre>`,
      `<code class="sc-talk-tool-name">Ba${mark}sh</code><span class="sc-talk-tool-line">ls${mark}</span>`,
      `<pre class="sc-talk-code">ls${mark}</pre>`,
      `<pre class="sc-talk-code sc-talk-code-answer">\u001B[32mok\u001B[0m${mark}</pre>`,
      `Denied${mark}.`,
      `Started${mark}.`,
      `<span class="sc-talk-fact">model op${mark}us</span>`,
      ">Sub-agent: Ex[U+200B ×2]plore</span>",
      `title="Find[U+200B ×2]">Find${mark}</span>`,
      // The row of a long thought is cut before the family that does not fit in it.
      `<span class="sc-talk-tool-line">${"a".repeat(158)}…</span>`,
    ]) {
      expect(seen).toContain(text);
    }
    expect(seen).not.toContain("\u200B");
  });

  it("keeps a text read whole to the session it was read in", () => {
    const first = idOf("a1");
    const second = idOf("a2");
    // Every session numbers its events from one: event 12 of the session after a restart is
    // another event than event 12 of the one before, and never shows that one's text.
    const read = withWhole(NO_WHOLE, first, 12, "The whole result of session one.");
    expect(wholeOf(read, first, 12)).toBe("The whole result of session one.");
    expect(wholeOf(read, second, 12)).toBeUndefined();
    expect(wholeOf(read, undefined, 12)).toBeUndefined();
    expect(wholeOf(read, first, 13)).toBeUndefined();
    // What is read in one session stands beside the others read in it, and lets go of another's.
    const more = withWhole(read, first, 13, "Another.");
    expect(wholeOf(more, first, 12)).toBe("The whole result of session one.");
    expect(wholeOf(more, first, 13)).toBe("Another.");
    const next = withWhole(more, second, 12, "The whole result of session two.");
    expect(wholeOf(next, second, 12)).toBe("The whole result of session two.");
    expect(wholeOf(next, first, 12)).toBeUndefined();
    expect(wholeOf(next, second, 13)).toBeUndefined();
    // A view that is told of no session keeps what it read, as one view of one list of events.
    expect(wholeOf(withWhole(NO_WHOLE, undefined, 3, "Whole."), undefined, 3)).toBe("Whole.");
  });

  it("puts the events before a session's first shown one in once, however often they are read", () => {
    const shown = [event(201), event(202)];
    const earlier = [event(199), event(200), event(201)];
    const once = withEarlier(shown, earlier, 200);
    expect(once.map((one) => one.n)).toEqual([199, 200, 201, 202]);
    // The same page read again, as two presses at once read it, adds nothing.
    expect(withEarlier(once, earlier, 200).map((one) => one.n)).toEqual([199, 200, 201, 202]);
    expect(withEarlier(once, earlier, 198).map((one) => one.n)).toEqual([199, 200, 201, 202]);
  });
});
