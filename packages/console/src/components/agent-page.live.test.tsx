import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import {
  ALICE,
  agentAccount,
  aRunner,
  aSignal,
  aTranscriptEvent,
  idOf,
} from "../testing/fixtures.js";
import {
  AgentChoice,
  AgentControls,
  ChatPane,
  FOLLOW_SLACK,
  followsAfter,
  followsEnd,
  isOwnReset,
  ownResetWaiting,
  pastedName,
  SignalComposer,
  stillWaiting,
  TalkWaiting,
  TalkWorking,
  takenOf,
  tellsWith,
  waitingOf,
  waitingWhyOf,
  withChosen,
  withoutChosen,
  workingOf,
} from "./agent-page.js";
import { afterTold, outcomeOf, takenBy } from "./taken.js";

/** A row of the conversation, drawn in its list. */
const inTalk = (row: ReactNode, pack = ENGLISH) => drawnIn(pack, <ol>{row}</ol>);

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const mira = agentAccount();
  const runner = aRunner();
  const event = aTranscriptEvent;

  it("reads off a session's events whether a turn is under way, and what the agent is at", () => {
    const told = event(1, { kind: "person", text: "Go.", data: { signal: 4 } });
    const done = event(9, {
      kind: "status",
      text: "The turn completed.",
      data: { turn: "completed" },
    });
    expect(workingOf([])).toBeUndefined();
    // Told and nothing said yet, or a thought: thinking.
    expect(workingOf([told])).toEqual({ at: "thinking" });
    expect(workingOf([told, event(2, { kind: "thinking", text: "Hm." })])).toEqual({
      at: "thinking",
    });
    // A call that was not answered is the tool it runs; answered, the agent is at work again.
    const call = event(3, { kind: "tool_call", text: "ls", data: { tool: "Bash", id: "t1" } });
    expect(workingOf([told, call])).toEqual({ at: "tool", tool: "Bash" });
    expect(
      workingOf([told, call, event(4, { kind: "tool_result", text: "a", data: { id: "t1" } })]),
    ).toEqual({ at: "working" });
    expect(workingOf([told, event(2, { text: "Looking." })])).toEqual({ at: "working" });
    // A status that is no end of a turn, and a permission, say nothing of it.
    expect(
      workingOf([told, call, event(4, { kind: "status", text: "Compacted.", data: {} })]),
    ).toEqual({ at: "tool", tool: "Bash" });
    // Where the record says the turn ended, or the session did, no turn is under way.
    expect(workingOf([told, event(2, { text: "Done." }), done])).toBeUndefined();
    expect(
      workingOf([
        told,
        event(2, {
          kind: "status",
          text: "The session ended: stopped.",
          data: { ended: "stopped" },
        }),
      ]),
    ).toBeUndefined();
    expect(
      workingOf([told, done, event(10, { kind: "wake", text: "", data: { signal: 5 } })]),
    ).toEqual({ at: "thinking" });
    // A turn stopped for a message is over, the call it was at with it, and the next has begun;
    // after one that the usage limit ended, none has.
    const stopped = event(5, {
      kind: "status",
      text: "",
      data: { line: "turn_stopped_for_message" },
    });
    expect(workingOf([told, call, stopped])).toEqual({ at: "thinking" });
    const limited = event(5, { kind: "status", text: "", data: { line: "limit_reached" } });
    expect(workingOf([told, call, limited])).toBeUndefined();
    // The last signal the record says was taken; nothing where no event carries one.
    expect(takenOf([told, call, event(10, { kind: "wake", text: "", data: { signal: 6 } })])).toBe(
      6,
    );
    expect(takenOf([call])).toBeUndefined();
  });

  it("says when the words sent are read: words that all wait (ADR-0214) with whatever wakes the agent next, unless a tool call it hands them into is under way", () => {
    const word = (waits: boolean) => aSignal(3, waits ? { waits: true } : {});
    const at = (
      working: Parameters<typeof waitingWhyOf>[0]["working"],
      waits: boolean,
      steers: boolean | undefined,
    ) => waitingWhyOf({ state: "running", working, waiting: [word(waits)], anew: false, steers });
    const tool = { at: "tool", tool: "Bash" } as const;
    // At rest.
    expect(at(undefined, true, true)).toBe("next");
    expect(at(undefined, false, true)).toBe("soon");
    // In a turn, under a product that takes no message within one: what waits is held past the
    // turn's end, until something wakes the agent.
    expect(at(tool, true, false)).toBe("next");
    expect(at({ at: "working" }, true, false)).toBe("next");
    expect(at(tool, false, false)).toBe("turn");
    // Under one that does: handed over while a tool call is under way, and held otherwise.
    expect(at(tool, true, true)).toBe("call");
    expect(at({ at: "thinking" }, true, true)).toBe("next");
    expect(at({ at: "working" }, false, true)).toBe("call");
    expect(at(tool, true, undefined)).toBe("call");
    // The account's own reset waits for the turn; a stop and a runner not heard from, for themselves.
    expect(
      waitingWhyOf({ state: "running", working: tool, waiting: [], anew: true, steers: true }),
    ).toBe("turn");
    for (const state of ["stopped", "unheard"] as const) {
      expect(
        waitingWhyOf({
          state,
          working: undefined,
          waiting: [word(true)],
          anew: false,
          steers: true,
        }),
      ).toBe(state);
    }
  });

  describe("the words sent to an agent that wait (ADR-0154)", () => {
    const SHEET = { id: idOf("f2"), name: "a.csv", size: 3, contentType: "text/csv" };
    // So do the words of a reset, a supervisor's or the account's own (ADR-0154), which a new
    // conversation begins with; a reset with none, and a restart, are no message that waits.
    const own = { ...ALICE, id: idOf("a9"), name: "Mira" };
    const anew = aSignal(11, { kind: "reset", by: own, text: "The release is out." });

    it("knows which of the words sent still wait: a supervisor's, after the last signal the agent took", () => {
      const record = [
        aSignal(7, { kind: "interrupt", text: "" }),
        aSignal(6),
        aSignal(5, { kind: "wake", source: "board", by: null, text: "A task." }),
        aSignal(4, { kind: "interrupt", text: "Stop that." }),
        aSignal(3),
        aSignal(2, { kind: "stop", text: "Enough." }),
      ];
      // The oldest first; a wake, a stop and an interrupt with no words are no message that waits.
      expect(waitingOf(record, 2).map((one) => one.number)).toEqual([3, 4, 6]);
      expect(waitingOf(record, 4).map((one) => one.number)).toEqual([6]);
      expect(waitingOf(record, 7)).toEqual([]);
      // Files alone wait too, as what was sent.
      expect(waitingOf([aSignal(8, { text: "", attachments: [SHEET] })], 0)).toHaveLength(1);
      expect(
        waitingOf(
          [
            anew,
            aSignal(10, { kind: "reset", text: "Start over." }),
            aSignal(9, { kind: "reset", text: "" }),
            aSignal(8, { kind: "restart", text: "Go on." }),
          ],
          7,
        ).map((one) => one.number),
      ).toEqual([10, 11]);
    });

    it("holds the account's own reset until the turn it was sent in ends, whatever was taken after it", () => {
      // The account's own reset waits for its turn to end, whatever was taken after it: a tell
      // sent later and taken in the same turn moves the count of what was taken past it, and
      // the reset waits still. It is told by the session it was sent in, which taking it ends.
      const began = "2026-10-10T10:00:00.000Z";
      const before = aSignal(9, {
        kind: "reset",
        by: own,
        text: "Yesterday's.",
        at: "2026-10-09T18:00:00.000Z",
      });
      const during = aSignal(12, {
        kind: "reset",
        by: own,
        text: "The release is out.",
        at: "2026-10-10T10:20:00.000Z",
      });
      const later = aSignal(13, { text: "Tag it before you go.", at: "2026-10-10T10:21:00.000Z" });
      const all = [later, during, before];
      expect(isOwnReset(during, own.id)).toBe(true);
      expect(isOwnReset(aSignal(14, { kind: "reset", text: "A supervisor's." }), own.id)).toBe(
        false,
      );
      expect(isOwnReset(aSignal(15, { by: own }), own.id)).toBe(false);
      // The tell was taken: nothing of it waits, and the count is past the reset.
      expect(
        waitingOf(
          all.filter((one) => !isOwnReset(one, own.id)),
          13,
        ),
      ).toEqual([]);
      expect(ownResetWaiting(all, own.id, began)?.number).toBe(12);
      // One of a session before waits no more, and none waits where no session is open.
      expect(ownResetWaiting([before], own.id, began)).toBeUndefined();
      expect(ownResetWaiting(all, own.id, undefined)).toBeUndefined();
      // A second stands for the first, which is let go.
      const second = aSignal(16, {
        kind: "reset",
        by: own,
        text: "On second thought.",
        at: "2026-10-10T10:30:00.000Z",
      });
      expect(ownResetWaiting([...all, second], own.id, began)?.number).toBe(16);
      // Another account's is no reset of this one.
      expect(ownResetWaiting(all, ALICE.id, began)).toBeUndefined();
    });

    describe("by what the record and the runner say was taken (ADR-0131)", () => {
      const BEGAN = "2026-10-10T10:00:00.000Z";
      const signals = [
        aSignal(6, { text: "Then this." }),
        aSignal(5, { kind: "reset", by: own, text: "Anew.", at: "2026-10-10T10:20:00.000Z" }),
        aSignal(4, { text: "And that." }),
        aSignal(3, { text: "Do this." }),
      ];

      it.each<[string, { began?: string; taken?: number; delivered: number }, number[]]>([
        [
          "after the last the record of an open session took",
          { began: BEGAN, taken: 3, delivered: 6 },
          [4, 6, 5],
        ],
        [
          "after the last delivered, where that record says none",
          { began: BEGAN, delivered: 4 },
          [6, 5],
        ],
        ["none but the reset, once all is taken", { began: BEGAN, taken: 6, delivered: 6 }, [5]],
        ["after the later of the two, once the session ended", { taken: 3, delivered: 4 }, [6]],
        ["and so where the record is ahead of the runner", { taken: 6, delivered: 4 }, []],
        ["after the last delivered, where no session is", { delivered: 3 }, [4, 6]],
      ])("wait %s", (_, { began, taken, delivered }, numbers) => {
        const { waiting, anew } = stillWaiting({
          signals,
          account: own.id,
          began,
          taken,
          delivered,
        });
        // The account's own reset last, whatever its number: it waits for the turn to end.
        expect(waiting.map((one) => one.number)).toEqual(numbers);
        expect(anew).toBe(numbers.includes(5));
      });
    });

    it("follows a pane while whoever reads is at its end, and leaves it where a hand put it", () => {
      // A pane is followed while whoever reads is at its end, give or take a line.
      expect(followsEnd({ scrollHeight: 2000, scrollTop: 1400, clientHeight: 600 })).toBe(true);
      expect(
        followsEnd({ scrollHeight: 2000, scrollTop: 1400 - FOLLOW_SLACK, clientHeight: 600 }),
      ).toBe(true);
      expect(
        followsEnd({ scrollHeight: 2000, scrollTop: 1399 - FOLLOW_SLACK, clientHeight: 600 }),
      ).toBe(false);
      // Once it scrolled: at its end it follows, whoever moved it and whatever it did before.
      const far = { scrollHeight: 2000, scrollTop: 900, clientHeight: 600 };
      expect(followsAfter(false, true, { ...far, scrollTop: 1400 })).toBe(true);
      expect(followsAfter(false, false, { ...far, scrollTop: 1400 })).toBe(true);
      // Away from its end by the reader's hand, it follows no more.
      expect(followsAfter(true, true, far)).toBe(false);
      // Away from its end by itself, it goes on as it was: a conversation read again is short for
      // a moment, and the pane stands at its top by the time it is told; and what arrives makes
      // the conversation taller under a pane that has not moved.
      expect(
        followsAfter(true, false, { scrollHeight: 3057, scrollTop: 0, clientHeight: 402 }),
      ).toBe(true);
      expect(followsAfter(true, false, { ...far, scrollHeight: 2600 })).toBe(true);
      expect(followsAfter(false, false, far)).toBe(false);
    });

    it("shows them at the conversation's foot, with when they are read and the way to have them read now", () => {
      // At the conversation's foot: each as it will stand, with when it is read under the last,
      // and the way to have it read now while a turn is under way.
      const waiting = inTalk(
        <TalkWaiting
          signals={[aSignal(3), aSignal(6, { attachments: [SHEET] })]}
          why="turn"
          onInterrupt={nothing}
        />,
      );
      expect(waiting.match(/<li class="sc-talk-item sc-talk-told sc-talk-waiting"/g)).toHaveLength(
        2,
      );
      expect(waiting).toContain('<pre class="sc-talk-text">Word 3.</pre>');
      expect(waiting).toContain("a.csv");
      expect(waiting.match(/Delivered when the turn under way ends\./g)).toHaveLength(1);
      expect(waiting).toMatch(
        /<button[^>]*title="Stops the turn under way so that this is read now\."[^>]*>Interrupt<\/button>/,
      );
      // With no turn to stop there is no such way: it says when the words are read, and that is all.
      for (const [why, says] of [
        ["stopped", "Delivered once it is started again."],
        ["unheard", "Delivered once its runner is heard from."],
        ["soon", "On its way to the agent."],
        // Words that wait for an agent at rest (ADR-0214): no turn is begun for them.
        ["next", "Read with whatever wakes the agent next."],
      ] as const) {
        const still = inTalk(
          <TalkWaiting signals={[aSignal(3)]} why={why} onInterrupt={nothing} />,
        );
        expect(still).toContain(says);
        expect(still).not.toContain(">Interrupt<");
      }
      expect(inTalk(<TalkWaiting signals={[aSignal(3)]} why="call" />)).not.toContain(
        ">Interrupt<",
      );
      expect(drawn(<TalkWaiting signals={[]} why="call" />)).toBe("");
    });

    it("shows the account's own reset as one, with when the new conversation begins", () => {
      // The account's own reset waits for the turn under way to end: it stands as what a
      // supervisor said does, named as a reset beside who sent it, with when the new
      // conversation begins and the way to have it begin now.
      const begins = inTalk(
        <TalkWaiting signals={[aSignal(3), anew]} why="turn" onInterrupt={nothing} />,
      );
      expect(begins).toContain('<pre class="sc-talk-text">The release is out.</pre>');
      expect(begins).toMatch(
        /<span class="sc-name">Mira<\/span><span class="sc-badge sc-badge-neutral">New conversation<\/span>/,
      );
      // A tell is named as nothing more than who said it.
      expect(begins.match(/class="sc-badge/g)).toHaveLength(1);
      expect(begins.match(/Delivered when the turn under way ends\./g)).toHaveLength(1);
      expect(begins).not.toContain("Delivered after the tool call under way.");
      expect(begins).toContain(">Interrupt<");
    });

    it("says it in Korean too", () => {
      const korean = inTalk(
        <TalkWaiting signals={[aSignal(3)]} why="call" onInterrupt={nothing} />,
        KOREAN,
      );
      expect(korean).toContain(KOREAN.messages.agents.page.live.waiting.call);
      expect(korean).toContain(">끼어들기<");
      const koreanAnew = inTalk(<TalkWaiting signals={[anew]} why="turn" />, KOREAN);
      expect(koreanAnew).toContain("지금 턴이 끝나면 전달됩니다.");
      expect(koreanAnew).toContain(">새 대화<");
    });
  });

  describe("that the agent is at work, at the conversation's foot", () => {
    // Where sub-agents run, the row says how many, and names each under it with what it is at
    // and how many tools it called; how long it has run is counted by the page.
    const at = (name: string, n: number, over: object = {}) => ({
      n,
      name,
      startedAt: new Date(Date.now() - 65_000).toISOString(),
      state: "running" as const,
      seconds: 65,
      calls: 4,
      at: { at: "tool" as const, tool: "Bash" },
      ...over,
    });
    const agents = inTalk(
      <TalkWorking
        working={{ at: "tool", tool: "Agent" }}
        agent={mira}
        agents={[
          at("Explore: Find the routes", 3),
          at("", 4, { calls: 1, at: { at: "thinking" } }),
          at("<b>Plan</b>", 5, { calls: 0, at: undefined }),
        ]}
      />,
    );

    it("says what it is at, and is no row where no turn is under way", () => {
      expect(drawn(<TalkWorking working={undefined} />)).toBe("");
      const thinking = inTalk(<TalkWorking working={{ at: "thinking" }} agent={mira} />);
      expect(thinking).toContain('<li class="sc-talk-item sc-talk-working sc-note" role="status">');
      expect(thinking).toContain('<span class="sc-talk-dots" aria-hidden="true">');
      expect(thinking).toContain(">Thinking<");
      expect(inTalk(<TalkWorking working={{ at: "tool", tool: "Bash" }} />)).toContain(
        ">Running Bash<",
      );
      expect(inTalk(<TalkWorking working={{ at: "tool", tool: undefined }} />)).toContain(
        ">Working<",
      );
    });

    it("names each sub-agent at work under it, with what it is at and how many tools it called", () => {
      expect(agents).toContain(
        '<li class="sc-talk-item sc-talk-working sc-note sc-talk-working-agents" role="status">',
      );
      expect(agents).toContain("<span>3 sub-agents at work</span>");
      expect(agents).not.toContain("Running Agent");
      expect(agents).toContain('<ul class="sc-talk-agents" aria-live="off">');
      expect(agents).toMatch(
        /<li class="sc-talk-agents-row"><span class="sc-name sc-talk-agent-name">Explore: Find the routes<\/span><span class="sc-talk-agents-facts">Running Bash · 4 tool calls · 1:0\d<\/span><\/li>/,
      );
      // One the record gives no name is called what it is; a name is text.
      expect(agents).toMatch(
        /sc-talk-agent-name">Sub-agent<\/span>[^/]*>Thinking · 1 tool call · /,
      );
      expect(agents).toContain("&lt;b&gt;Plan&lt;/b&gt;");
      expect(agents).toMatch(/>Working · 0 tool calls · /);
      expect(
        inTalk(<TalkWorking working={{ at: "tool", tool: "Agent" }} agents={[at("One", 1)]} />),
      ).toContain("<span>1 sub-agent at work</span>");
      // With none at work the row is as it was; and with no turn under way and none there is no row.
      expect(inTalk(<TalkWorking working={{ at: "thinking" }} agents={[]} />)).toContain(
        '<li class="sc-talk-item sc-talk-working sc-note" role="status">',
      );
      expect(drawn(<TalkWorking working={undefined} agents={[]} />)).toBe("");
    });

    it("stands for sub-agents alone that go on past the turn that started them", () => {
      const past = inTalk(<TalkWorking working={undefined} agent={mira} agents={[at("One", 1)]} />);
      expect(past).toContain(
        '<li class="sc-talk-item sc-talk-working sc-note sc-talk-working-agents" role="status">',
      );
      expect(past).toContain("<span>1 sub-agent at work</span>");
      expect(past).toMatch(/sc-talk-agent-name">One<\/span>[^/]*>Running Bash · 4 tool calls · /);
    });

    it("says that a message waits for its turn at the console, and for how long, before anything is at work", () => {
      const since = new Date(Date.now() - 42_000).toISOString();
      for (const working of [undefined, { at: "thinking" }] as const) {
        const waits = inTalk(<TalkWorking working={working} agent={mira} queuedAt={since} />);
        expect(waits).toContain('role="status"');
        expect(waits).toMatch(
          /<span>Waiting for its turn<\/span><span aria-live="off">0:4\d<\/span>/,
        );
        expect(waits).not.toContain("Thinking");
        expect(waits).not.toContain("sc-talk-dots");
      }
      expect(inTalk(<TalkWorking working={undefined} queuedAt={since} />, KOREAN)).toContain(
        "차례를 기다리는 중",
      );
    });

    it("says it in Korean too", () => {
      const koreanAgents = inTalk(
        <TalkWorking working={{ at: "working" }} agents={[at("One", 1), at("Two", 2)]} />,
        KOREAN,
      );
      expect(koreanAgents).toContain("<span>서브 에이전트 2개 작업 중</span>");
      expect(koreanAgents).toMatch(/>Bash 실행 중 · 도구 호출 4회 · /);
    });

    it("stands in a pane with the conversation, the box at its foot", () => {
      const pane = drawn(
        <ChatPane label="What the agent is doing" composer={<form>box</form>}>
          <p>conversation</p>
        </ChatPane>,
      );
      expect(pane).toBe(
        '<section class="sc-panel sc-chat" aria-label="What the agent is doing"><div class="sc-chat-scroll"><div class="sc-chat-content"><p>conversation</p></div></div><div class="sc-chat-foot"><form>box</form></div></section>',
      );
      // Read at its end, there is no way back to the latest to offer.
      expect(pane).not.toContain("sc-chat-latest");
    });
  });

  it("adds the files chosen to the ones of a tell, each once", () => {
    const file = (name: string, size: number) =>
      new File([new Uint8Array(size)], name, { type: "image/png", lastModified: 1 });
    const first = file("one.png", 3);
    const second = file("two.png", 4);
    // Chosen again, what is there stays: one more choice adds to it.
    expect(withChosen([first], [second]).map((one) => one.name)).toEqual(["one.png", "two.png"]);
    // A file that is there already, or chosen twice at once, is sent once.
    expect(withChosen([first, second], [file("one.png", 3)])).toEqual([first, second]);
    expect(withChosen([], [first, file("one.png", 3)])).toEqual([first]);
    // The same name with other bytes is another file.
    expect(withChosen([first], [file("one.png", 9)])).toHaveLength(2);
    // The way out of a chip takes that file out and leaves the others in their order.
    const third = file("three.png", 5);
    expect(withoutChosen([first, second, third], 1)).toEqual([first, third]);
    expect(withoutChosen([first], 0)).toEqual([]);
    expect(withoutChosen([first, second], 5)).toEqual([first, second]);
    // A picture pasted from a clipboard is called the same by every browser: named by the moment.
    const at = new Date(2026, 10, 12, 9, 5, 7);
    expect(pastedName(file("image.png", 1), at)).toBe("pasted-20261112-090507.png");
    expect(pastedName(new File([new Uint8Array(1)], "image.png", { type: "image/jpeg" }), at)).toBe(
      "pasted-20261112-090507.jpg",
    );
    expect(pastedName(file("chart.png", 1), at)).toBe("chart.png");
  });

  it("tells with Enter, as the box of an agent product does, and never while a word is being composed", () => {
    const key = (over: object) => ({ key: "Enter", shiftKey: false, isComposing: false, ...over });
    expect(tellsWith(key({}))).toBe(true);
    // Shift with Enter is a new line, and another key is whatever it is.
    expect(tellsWith(key({ shiftKey: true }))).toBe(false);
    expect(tellsWith(key({ key: "a" }))).toBe(false);
    // Enter that ends the composing of a word, as in Korean, ends the word and not the message;
    // a browser that says nothing of composing says it by the key's number.
    expect(tellsWith(key({ isComposing: true }))).toBe(false);
    expect(tellsWith(key({ keyCode: 229 }))).toBe(false);
    expect(tellsWith({ key: "Enter" })).toBe(true);
  });

  it("empties the box to speak in only once what was told was taken", async () => {
    // Whoever tells says whether the console took it: a refusal, or a request that failed, keeps
    // the words and the files where they are, to be sent again.
    expect(await takenBy(Promise.resolve(false))).toBe(false);
    expect(await takenBy(Promise.reject(new Error("the request failed")))).toBe(false);
    expect(await takenBy(false)).toBe(false);
    expect(await takenBy(Promise.resolve(true))).toBe(true);
    // A console of one's own whose handler answers nothing is taken at its word, as before.
    expect(await takenBy(undefined)).toBe(true);
    expect(await takenBy(Promise.resolve(undefined))).toBe(true);
    // A form that says a refusal in its own place tells what was refused from what whoever
    // sends kept by their word, having said why.
    const failure = new Error("the request failed");
    expect(await outcomeOf(Promise.reject(failure))).toEqual({ kind: "refused", failure });
    expect(await outcomeOf(Promise.resolve(false))).toEqual({ kind: "kept" });
    expect(await outcomeOf(false)).toEqual({ kind: "kept" });
    expect(await outcomeOf(undefined)).toEqual({ kind: "taken" });
    expect(await outcomeOf(Promise.resolve(true))).toEqual({ kind: "taken" });
    // Once taken, the box holds nothing of what was sent, and keeps what was written meanwhile.
    expect(afterTold("Look at the ledger.", "Look at the ledger.")).toBe("");
    expect(afterTold("Look at the ledger.\nAnd the rota.", "Look at the ledger.")).toBe(
      "And the rota.",
    );
    expect(afterTold("Something else by now.", "Look at the ledger.")).toBe(
      "Something else by now.",
    );
  });

  it("offers what a supervisor says to it: words and files in one box, a tell, and nothing that stops a turn or changes how it stands", () => {
    const running = drawn(<SignalComposer state="running" onSend={nothing} />);
    expect(running).toContain(">Tell<");
    // The way to have what was told read now stands beside it in the conversation, not here.
    expect(running).not.toContain(">Interrupt<");
    expect(running).toContain('<div class="sc-signal-box">');
    // What changes how the agent stands is said apart from what is said to it.
    expect(running).not.toContain(">Stop<");
    expect(running).not.toContain(">New conversation<");
    // Nothing is said yet: there is nothing to tell.
    expect(/<button[^>]*type="submit"[^>]*>/.exec(running)?.[0]).toContain('disabled=""');
    // Files of any kind, chosen with the console's file picker, as a decision's files are.
    expect(running).not.toContain("accept=");
    expect(running).toContain('class="sc-button sc-button-ghost sc-button-sm sc-file-choice"');
    expect(running).toContain('class="sc-file-input"');
    expect(running).toContain(">Attach files<");
    // How the keys work is not said: the box works as the box of a chat does.
    expect(running).not.toContain("Enter tells");
    expect(running).not.toContain("sc-field-hint");
    const stopped = drawn(
      <SignalComposer state="stopped" note="It could not be sent." onSend={nothing} />,
    );
    expect(stopped).toContain(
      'placeholder="It is stopped: what you say is read once it is started again"',
    );
    expect(stopped).toContain("It could not be sent.");
  });

  it("offers what changes how an agent stands, apart from what is said to it, with what each does", () => {
    const of = (state: "running" | "stopped" | "refused" | undefined) =>
      drawn(<AgentControls state={state} onSend={nothing} />);
    const running = of("running");
    expect(running).toContain(">Stop</button>");
    expect(running).not.toContain(">Restart</button>");
    expect(running).toContain(">New conversation</button>");
    expect(running).toContain("<b>Stop</b> Ends its session.");
    expect(running).toContain(
      "<b>New conversation</b> Ends this conversation and begins a new one.",
    );
    expect(running).toContain(">Words for the agent<");
    // A stopped agent is started again; one that could not go on is either.
    const stopped = of("stopped");
    expect(stopped).toContain(">Restart</button>");
    expect(stopped).not.toContain(">Stop</button>");
    expect(stopped).toContain("<b>Restart</b> Goes on with the same conversation.");
    const refused = of("refused");
    expect(refused).toContain(">Restart</button>");
    expect(refused).toContain(">Stop</button>");
    // What was sent last is said under the ways, where it was sent from.
    expect(
      drawn(<AgentControls state="running" note="Sent as #4: stop." onSend={nothing} />),
    ).toContain('<p class="sc-field-hint" role="status">Sent as #4: stop.</p>');
  });

  it("offers a supervisor the way to wake an agent, with the words the wake takes (ADR-0184)", () => {
    const of = (state: "running" | "stopped" | "refused" | "unheard" | undefined) =>
      drawn(<AgentControls state={state} onSend={nothing} />);
    // The first of the ways, as the others are pressed, with what it does said under them.
    const running = of("running");
    expect(running).toContain(
      '<div class="sc-agent-controls-ways"><button type="button" class="sc-button sc-button-secondary sc-button-sm">Wake</button>',
    );
    expect(running).toContain(
      "<b>Wake</b> Says there is something to do, with the words above where you wrote any.",
    );
    expect(running).toContain('placeholder="Why, or what there is to do"');
    // An agent that could not go on, or was not heard from, is woken too.
    for (const state of ["refused", "unheard", undefined] as const) {
      expect(of(state)).toContain(">Wake</button>");
    }
    // A stopped agent reads nothing until it is started again: it is started, not woken.
    const stopped = of("stopped");
    expect(stopped).not.toContain(">Wake<");
    expect(stopped).toContain(">Restart</button>");
    const korean = drawnIn(KOREAN, <AgentControls state="running" onSend={nothing} />);
    expect(korean).toContain(">깨우기</button>");
    expect(korean).toContain("<b>깨우기</b> 할 일이 있다고 알립니다.");
  });

  it("offers the model and the effort its product offers, and says what the open session runs with", () => {
    expect(drawn(<AgentChoice runner={null} onSet={nothing} />)).toContain(
      "offered nothing to choose from yet",
    );
    const seen = drawn(<AgentChoice runner={runner} onSet={nothing} />);
    expect(seen).toContain('<option value="">the product&#x27;s own</option>');
    expect(seen).toContain('<option value="sonnet" selected="">sonnet</option>');
    expect(seen).toContain('<option value="high">high</option>');
    expect(seen).toContain("The open session runs with model opus, effort the product&#x27;s own.");
    // What is chosen stays choosable when the product offers it no more.
    const gone = drawn(
      <AgentChoice
        runner={{ ...runner, settings: { model: "an-older-model", effort: null } }}
        onSet={nothing}
      />,
    );
    expect(gone).toContain('<option value="an-older-model" selected="">an-older-model</option>');
  });
});
