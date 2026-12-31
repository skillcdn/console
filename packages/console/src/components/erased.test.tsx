import { describe, expect, it } from "vitest";
import { shownAgent, shownAgentName } from "../agent-name.js";
import type { RestErased, RestPerson } from "../api.js";
import { describeEvent } from "../feed-words.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawer, drawn, drawnIn, nothing, taskHref, textOf } from "../testing/drawing.js";
import {
  ALICE,
  aComment,
  agentAccount,
  anEvent,
  aRun,
  aTask,
  aTranscriptEvent,
  BOB,
  HEARD,
  idOf,
  person,
} from "../testing/fixtures.js";
import { ERASED_AGENT, ERASED_LOGIN } from "../vocabulary.js";
import { TranscriptView } from "./agent-page.js";
import { filterTasks } from "./board.js";
import { CommentCard } from "./comments.js";
import { DecidersField } from "./decision-form.js";
import { ErasedNote } from "./people.js";
import { RunCard } from "./runs.js";
import { TaskForm } from "./task-form.js";
import { TaskView } from "./task-view.js";

// A member who was erased (ADR-0352) is answered by the console's own tokens, which are English:
// `removed member` for who they were, `an agent` for the agent they acted through. A page says
// its reader's words in their place, wherever what they did is read.

const GONE: RestPerson = person({
  id: idOf(9),
  login: ERASED_LOGIN,
  name: null,
  status: "deactivated",
  erased: true,
});

/** Nothing of either token, in any case, is in what a Korean reader is drawn. */
const noToken = (html: string): void => {
  expect(html.toLowerCase()).not.toContain(ERASED_LOGIN);
  expect(html.toLowerCase()).not.toContain(ERASED_AGENT);
};

describe("the agent an erased member acted through", () => {
  it("is the reader's words in place of the console's token, and any other name as it is", () => {
    expect(shownAgent(ERASED_AGENT, "에이전트")).toBe("에이전트");
    expect(shownAgentName(ERASED_AGENT, "에이전트")).toBe("에이전트");
    expect(shownAgent("Claude Code on a laptop", "에이전트")).toBe("Claude Code");
    expect(shownAgentName("Claude Code on a laptop", "에이전트")).toBe("Claude Code on a laptop");
  });

  it("is named so beside a comment, a run and a task, and in the feed's sentence of a run", () => {
    const comment = drawnIn(
      KOREAN,
      <CommentCard comment={aComment({ author: GONE, agent: ERASED_AGENT })} />,
    );
    expect(comment).toContain('title="에이전트"');
    expect(comment).toContain("에이전트로");
    noToken(comment);
    expect(
      drawn(<CommentCard comment={aComment({ author: GONE, agent: ERASED_AGENT })} />),
    ).toContain("as an agent");

    const run = drawnIn(KOREAN, <RunCard run={aRun({ person: GONE, agent: ERASED_AGENT })} />);
    expect(run).toContain('<span class="sc-run-agent" title="에이전트">에이전트</span>');
    noToken(run);

    const task = drawer(TaskView, {
      people: [ALICE, BOB],
      tasks: [],
      decisions: [],
      taskHref,
      onChange: nothing,
      onMove: nothing,
      onRaiseDecision: nothing,
      onAnswer: nothing,
    })({ task: aTask({ owner: GONE, agent: ERASED_AGENT }) }, KOREAN);
    expect(task).toContain("<dd>에이전트</dd>");
    noToken(task);

    const taken = anEvent({
      kind: "run.taken_over",
      data: { number: 7, title: "Ship", agent: ERASED_AGENT },
    });
    expect(describeEvent(taken)).toContain("from an agent");
    expect(describeEvent(taken, KOREAN.messages)).toContain("에이전트에게서");
    expect(describeEvent(taken, KOREAN.messages)).not.toContain(ERASED_AGENT);
  });
});

describe("an erased member where a page names them beside a control", () => {
  it("is the reader's words on the line of what they sealed", () => {
    const talk = drawer(TranscriptView, { fileHref: (id: string) => id })(
      {
        agent: agentAccount(),
        events: [
          aTranscriptEvent(1, {
            text: "",
            sealed: { by: GONE, at: HEARD, reason: "A token in it." },
          }),
        ],
      },
      KOREAN,
    );
    expect(textOf(talk)).toContain("삭제된 구성원 님이 봉인함: A token in it.");
    noToken(talk);
  });

  it("is the reader's words for who told an account something, and for the agent they told it through", () => {
    const talk = (data: Record<string, string | number>, text: string) =>
      drawer(TranscriptView, { fileHref: (id: string) => id })(
        {
          agent: agentAccount(),
          events: [aTranscriptEvent(1, { kind: "person", text, data })],
        },
        KOREAN,
      );
    const told = talk(
      { signal: 4, kind: "tell", source: "person", by: ERASED_LOGIN, agent: ERASED_AGENT },
      "Look at the build.",
    );
    expect(told).toContain('<span class="sc-name">삭제된 구성원</span>');
    expect(textOf(told)).toContain("에이전트");
    expect(textOf(told)).toContain("Look at the build.");
    noToken(told);
    const interrupted = talk({ signal: 5, kind: "interrupt", by: ERASED_LOGIN }, "");
    expect(textOf(interrupted)).toContain("삭제된 구성원");
    noToken(interrupted);
    // Anyone else as their session wrote them down.
    expect(talk({ signal: 6, kind: "tell", by: "bob", agent: "Codex" }, "Go.")).toContain(
      '<span class="sc-name">bob</span>',
    );
  });

  it("is the reader's words on the button that takes them off a task or a decision", () => {
    const task = drawer(TaskForm, { people: [ALICE], onSubmit: nothing })(
      { task: aTask({ workers: [GONE] }) },
      KOREAN,
    );
    expect(task).toContain('aria-label="제거: 삭제된 구성원"');
    noToken(task);
    const decision = drawer(DecidersField, { onChange: nothing })(
      { value: [GONE, ALICE], people: [ALICE], me: ALICE },
      KOREAN,
    );
    expect(decision).toContain('aria-label="제거: 삭제된 구성원"');
    noToken(decision);
  });

  it("is found on the board by the reader's words for them, never by the console's token", () => {
    const theirs = aTask({ owner: GONE, workers: [GONE], reviewer: GONE });
    const removed = KOREAN.messages.people.removed;
    expect(filterTasks([theirs], { words: "삭제된" }, undefined, removed)).toEqual([theirs]);
    expect(filterTasks([theirs], { words: "removed" }, undefined, removed)).toEqual([]);
    // Where no words are given for them, they are found by nothing.
    expect(filterTasks([theirs], { words: "removed" })).toEqual([]);
    // Anyone else is found by their name and their login, as before.
    const hers = aTask({ owner: ALICE });
    expect(filterTasks([hers], { words: "alice" }, undefined, removed)).toEqual([hers]);
  });
});

describe("what the page says once a member was erased", () => {
  const erased = (over: Partial<RestErased> = {}): RestErased => ({
    person: GONE,
    erasedAt: HEARD,
    stands: "gone",
    sessionsLeft: 0,
    monthsAway: [],
    namesLeft: false,
    linesLeft: [],
    ...over,
  });
  const note = drawer(ErasedNote, { onDone: nothing });

  it("says nothing of one that waits: the member's row does (ADR-0406)", () => {
    expect(note({ erased: erased({ stands: "waiting", erasedAt: null }) })).toBe("");
  });

  it("says that it is done, and nothing more where nothing is left", () => {
    const done = note({ erased: erased() });
    expect(done).toContain('class="sc-callout sc-callout-info"');
    expect(textOf(done)).toContain("Erased. What they wrote stays, shown under “Removed member”.");
    expect(done).not.toContain("sc-callout-body");
    expect(done).not.toContain(GONE.id);
  });

  it("says what is still being removed, by the member's id, how many records are left, the months not reached and the words left", () => {
    const left = note({
      erased: erased({
        stands: "going",
        sessionsLeft: 3,
        monthsAway: ["2031-03", "2031-04"],
        namesLeft: true,
      }),
    });
    expect(left).toContain('class="sc-callout sc-callout-warning"');
    const text = textOf(left);
    expect(text).toContain("older activity may still name them");
    expect(text).toContain("Conversation records still to be removed: 3");
    expect(text).toContain(`id: ${GONE.id}`);
    expect(text).toContain("The conversation records of 2031-03, 2031-04 are no longer in");
    expect(text).toContain("A name that may be theirs was left in older activity");
    // Each alone, where the others do not hold.
    const away = textOf(note({ erased: erased({ monthsAway: ["2031-03"] }) }));
    expect(away).not.toContain("Not everything is gone yet");
    expect(away).not.toContain("still to be removed");
    expect(textOf(note({ erased: erased({ namesLeft: true }) }))).not.toContain("2031");
    const lines = textOf(note({ erased: erased({ stands: "going" }) }));
    expect(lines).toContain("Not everything is gone yet");
    expect(lines).not.toContain("still to be removed");
  });

  it("says which of the workspace's own lines hold the same name, as the settings call each, with the way there", () => {
    const named = erased({ linesLeft: ["signInNote", "contact"] });
    const left = note({ erased: named, settingsHref: "/settings" });
    expect(left).toContain('class="sc-callout sc-callout-warning"');
    expect(textOf(left)).toContain(
      `The same name or address stands in what the workspace tells anyone who reads it: ${ENGLISH.messages.settings.workspace.signInNote}, ${ENGLISH.messages.settings.workspace.contact}. See whether it means this member`,
    );
    expect(left).toContain('<a href="/settings">Look at it in the settings</a>');
    expect(textOf(left)).not.toContain("Not everything is gone yet");
    // A console of one's own that has no such page says it with no link.
    expect(note({ erased: named })).not.toContain("<a ");
    expect(note({ erased: erased(), settingsHref: "/settings" })).not.toContain("/settings");
    const korean = note({ erased: named, settingsHref: "/settings" }, KOREAN);
    expect(textOf(korean)).toContain(
      `${KOREAN.messages.settings.workspace.signInNote}, ${KOREAN.messages.settings.workspace.contact}`,
    );
    noToken(korean);
  });

  it("says it in the reader's language, with neither token of the console", () => {
    const korean = note(
      {
        erased: erased({
          stands: "going",
          sessionsLeft: 3,
          monthsAway: ["2031-03"],
          namesLeft: true,
        }),
      },
      KOREAN,
    );
    const text = textOf(korean);
    expect(text).toContain("삭제했습니다");
    expect(text).toContain(`구성원 ID: ${GONE.id}`);
    expect(text).toContain("아직 지울 대화 기록: 3개");
    expect(text).toContain("2031-03의 대화 기록");
    noToken(korean);
  });
});
