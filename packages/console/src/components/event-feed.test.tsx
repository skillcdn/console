import { describe, expect, it } from "vitest";
import type { RestEvent } from "../api.js";
import { en, type Messages } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { drawn } from "../testing/drawing.js";
import { ALICE, anEvent, aRun, aTask, idOf } from "../testing/fixtures.js";
import { AGENT_STATE_REASONS } from "../vocabulary.js";
import { describeEvent, EventFeed, feedStep } from "./event-feed.js";
import { RunList } from "./runs.js";

describe("the feed", () => {
  it("says what happened to a page, and to a decision's record", () => {
    const written = anEvent({
      kind: "document.written",
      data: { path: "guides/onboarding", title: "Onboarding", version: 2 },
    });
    expect(describeEvent(written)).toBe("wrote the page Onboarding, version 2");
    // A decision passed on (ADR-0096) names the question and everyone it is for now.
    expect(
      describeEvent(
        anEvent({
          kind: "decision.addressed",
          data: { question: "Which one?", deciders: ["bob", "carol"] },
        }),
      ),
    ).toBe('passed the decision "Which one?" to bob, carol');
    expect(describeEvent(anEvent({ kind: "document.archived", data: { path: "plan" } }))).toBe(
      "archived the page plan",
    );
    // A project archived and restored (ADR-0193) is told as that, in each language, and as a
    // field changed only by a reader's words that do not know the event says which.
    const archiving = (archived: boolean) =>
      anEvent({
        kind: "project.updated",
        data: { key: "old", name: "Old work", fields: ["archived"], archived },
      });
    expect(describeEvent(archiving(true))).toBe("archived the project Old work");
    expect(describeEvent(archiving(false))).toBe("restored the project Old work");
    expect(describeEvent(archiving(true), KOREAN.messages)).toBe(
      "프로젝트 Old work를 보관했습니다",
    );
    expect(describeEvent(archiving(false), KOREAN.messages)).toBe(
      "프로젝트 Old work를 복원했습니다",
    );
    expect(
      describeEvent(
        anEvent({ kind: "project.updated", data: { name: "Old work", fields: ["archived"] } }),
      ),
    ).toBe("changed whether it is archived of the project Old work");
    expect(
      describeEvent(
        anEvent({
          kind: "document.file_attached",
          data: { path: "plan", title: "The plan", label: "the report" },
        }),
      ),
    ).toBe("attached the report to the page The plan");
    expect(
      describeEvent(
        anEvent({
          kind: "decision.updated",
          data: { question: "Which one?", fields: ["outcome"] },
        }),
      ),
    ).toBe('wrote what followed of the decision "Which one?"');
  });

  it("says what changed of a member, and how an agent account stands (ADR-0084, ADR-0085)", () => {
    const titled = anEvent({ kind: "person.updated", data: { login: "bob", fields: ["title"] } });
    expect(describeEvent(titled)).toBe("changed the title of bob");
    // A member's title is not a task's: the Korean pack words the two apart.
    expect(describeEvent(titled, KOREAN.messages)).toBe("bob의 직함을 바꿨습니다");
    const mira = { ...ALICE, login: "mira@acme.example", kind: "agent" as const, handle: "mira" };
    const state = (
      data: RestEvent["data"],
      actor: RestEvent["actor"] = mira,
      words: Messages = en,
    ) =>
      describeEvent(
        anEvent({
          kind: "agent.state_changed",
          actor,
          data: { login: mira.login, handle: "mira", ...data },
        }),
        words,
      );
    // The account says so itself, through its runner.
    expect(state({ state: "running", was: "refused" })).toBe("is running");
    expect(state({ state: "refused", was: "running", detail: "the model would not answer" })).toBe(
      "was refused by its model, and waits: the model would not answer",
    );
    expect(state({ state: "failed" })).toBe("could not start, and waits");
    expect(state({ state: "stopped" })).toBe("stopped");
    // The console says it of an account it has not heard from, and names it.
    expect(state({ state: "unheard", was: "running" }, null)).toBe("has not heard from @mira");
    // The end of its sign-in to its product is close (ADR-0261): the account says it, through
    // its runner, with the day of the end.
    const signIn = (
      actor: RestEvent["actor"],
      words: Messages = en,
      until: string | null = "2026-12-27T09:28:00.000Z",
    ) =>
      describeEvent(
        anEvent({
          kind: "agent.sign_in_ending",
          actor,
          data: {
            login: mira.login,
            handle: "mira",
            detail: "product",
            ...(until === null ? {} : { until }),
          },
        }),
        words,
      );
    expect(signIn(mira)).toBe("says its sign-in to its product ends on 2026-12-27");
    expect(signIn(null)).toBe("says the sign-in of @mira to its product ends on 2026-12-27");
    expect(signIn(mira, en, null)).toBe("says its sign-in to its product ends soon");
    expect(signIn(mira, KOREAN.messages)).toBe("제품 로그인이 2026-12-27에 끝난다고 알렸습니다");

    // Why, in the reader's words and not in the list's: a notification of it is read by a person.
    expect(state({ state: "failed", detail: "usage_limit" })).toBe(
      "could not start, and waits: its product's usage limit is reached",
    );
    expect(state({ state: "failed", detail: "usage_limit" }, mira, KOREAN.messages)).toBe(
      "시작하지 못해 기다리고 있습니다: 제품의 사용량 한도에 닿았습니다",
    );
    // With the window it stands in, where the console said which (ADR-0232): a few hours, or
    // the week, by the names the usage shows them under.
    expect(state({ state: "failed", detail: "usage_limit", window: "5-hour" })).toBe(
      "could not start, and waits: its product's usage limit is reached (5 hours)",
    );
    expect(
      state({ state: "failed", detail: "usage_limit", window: "weekly" }, mira, KOREAN.messages),
    ).toBe("시작하지 못해 기다리고 있습니다: 제품의 사용량 한도에 닿았습니다 (주간)");
    // A name the pack has no word for is said as it came, and another reason names no window.
    expect(state({ state: "failed", detail: "usage_limit", window: "primary" })).toBe(
      "could not start, and waits: its product's usage limit is reached (primary)",
    );
    expect(state({ state: "failed", detail: "crashed", window: "5-hour" })).toBe(
      "could not start, and waits: its product crashed",
    );
    expect(state({ state: "running", detail: "reset" }, mira, KOREAN.messages)).toBe(
      "실행 중입니다: 새 대화를 시작했습니다",
    );
    for (const detail of AGENT_STATE_REASONS) {
      expect(state({ state: "running", detail }, mira, KOREAN.messages)).not.toContain(detail);
    }
    // What the sentence says already is not said twice.
    expect(state({ state: "refused", detail: "model_refused" })).toBe(
      "was refused by its model, and waits",
    );
    expect(state({ state: "unheard", detail: "no_heartbeat" }, null)).toBe(
      "has not heard from @mira",
    );
    // A reason of a later console, or a name every object has, is said as it came.
    expect(state({ state: "failed", detail: "toString" })).toBe(
      "could not start, and waits: toString",
    );
  });

  it("says what happened in a sentence, per kind", () => {
    expect(describeEvent(anEvent({ kind: "person.joined" }))).toBe("joined the board");
    expect(describeEvent(anEvent({ data: { number: 7, title: "Ship" } }))).toBe("wrote #7 Ship");
    expect(
      describeEvent(
        anEvent({
          kind: "task.moved",
          data: { number: 7, title: "Ship", from: "idea", to: "in_progress" },
        }),
      ),
    ).toBe("moved #7 Ship from Idea to In progress");
    expect(
      describeEvent(
        anEvent({ kind: "task.updated", data: { number: 7, fields: ["title", "workers"] } }),
      ),
    ).toBe("changed the title, the workers of #7");
    expect(describeEvent(anEvent({ kind: "decision.raised", data: { question: "Which?" } }))).toBe(
      "asked: Which?",
    );
    expect(
      describeEvent(
        anEvent({ kind: "decision.answered", data: { question: "Which?", option: "The second" } }),
      ),
    ).toBe('answered "Which?": The second');
  });

  it("shows the newest first, with the actor and the agent they acted through, and the console for what it did itself", () => {
    const html = drawn(
      <EventFeed
        events={[
          anEvent({ id: 1, data: { number: 1, title: "First" } }),
          anEvent({ id: 2, actor: null, kind: "person.joined" }),
          anEvent({
            id: 3,
            agent: "Claude Code <on> the laptop",
            data: { number: 2, title: "Second" },
          }),
        ]}
        href={() => "/projects/web/tasks/x"}
      />,
    );
    expect(html.indexOf("joined the board")).toBeLessThan(html.indexOf("wrote #1 First"));
    expect(html).toContain("The console");
    expect(html).toContain("as Claude Code &lt;on&gt; the laptop");
    expect(html.match(/sc-feed-agent/g)).toHaveLength(1);
  });

  it("heads the events by the day they fell on, each row with its hour", () => {
    const html = drawn(
      <EventFeed
        events={[
          anEvent({
            id: 1,
            createdAt: "2026-10-09T10:00:00.000Z",
            data: { number: 1, title: "First" },
          }),
          anEvent({
            id: 2,
            createdAt: "2026-10-09T11:30:00.000Z",
            data: { number: 2, title: "Second" },
          }),
          anEvent({
            id: 3,
            createdAt: "2026-10-12T09:00:00.000Z",
            data: { number: 3, title: "Third" },
          }),
        ]}
      />,
    );
    expect(html.match(/<section class="sc-feed-day">/g)).toHaveLength(2);
    expect(html.match(/<li class="sc-feed-item/g)).toHaveLength(3);
    expect(html).toContain('<h3 class="sc-feed-day-title"><time dateTime="2026-10-12">');
    // The newest day first, and within it the newest event first; a row says its hour, not its day.
    expect(html.indexOf('dateTime="2026-10-12"')).toBeLessThan(
      html.indexOf('dateTime="2026-10-09"'),
    );
    expect(html.indexOf("wrote #2 Second")).toBeLessThan(html.indexOf("wrote #1 First"));
    expect(html).toContain('class="sc-time sc-feed-clock" dateTime="2026-10-09T11:30:00.000Z"');
    expect(html).not.toContain("sc-feed-item sc-time");
    // Two events by the same hands in a day make one run, headed by the name once.
    expect(html.match(/<li class="sc-feed-run">/g)).toHaveLength(2);
    expect(html.match(/sc-feed-actor/g)).toHaveLength(2);
  });

  it("says what happened to a project, and who was added to it as what", () => {
    const project = { key: "web", name: "The web app" };
    expect(describeEvent(anEvent({ kind: "project.created", data: project }))).toBe(
      "made the project The web app",
    );
    expect(
      describeEvent(
        anEvent({
          kind: "project.updated",
          data: { ...project, fields: ["name", "skillsAddress"] },
        }),
      ),
    ).toBe("changed the name, the skills address of the project The web app");
    expect(
      describeEvent(
        anEvent({
          kind: "project.member_added",
          data: { ...project, login: "bob", role: "owner" },
        }),
      ),
    ).toBe("added bob to The web app as an owner");
    expect(
      describeEvent(
        anEvent({
          kind: "project.member_changed",
          data: { ...project, login: "bob", role: "member" },
        }),
      ),
    ).toBe("made bob a member of The web app");
    expect(
      describeEvent(
        anEvent({ kind: "project.member_removed", data: { ...project, login: "bob" } }),
      ),
    ).toBe("removed bob from The web app");
  });
});

describe("people", () => {
  it("says in the feed who was made what", () => {
    const event = anEvent({
      id: 9,
      kind: "person.role_changed",
      data: { login: "bob", role: "admin" },
    });
    expect(describeEvent(event)).toBe("made bob an administrator");
    expect(describeEvent({ ...event, data: { login: "bob", role: "member" } })).toBe(
      "made bob a member",
    );
  });
});

describe("runs", () => {
  const run = aRun({
    taskNumber: 1,
    agent: "Claude Code <on> the laptop",
    status: "waiting",
    lastHeardAt: "2026-10-09T10:05:00.000Z",
    reports: [
      {
        id: idOf(41),
        body: "Found the cause in **the parser**.",
        createdAt: "2026-10-09T10:05:00.000Z",
      },
      {
        id: idOf(46),
        body: "The board after: ![after](board.png), and ![elsewhere](https://img.example/x.png).",
        createdAt: "2026-10-09T10:05:30.000Z",
      },
    ],
    artifacts: [
      {
        id: idOf(42),
        kind: "link",
        url: "https://github.com/acme/app/pull/2",
        label: "the fix",
        file: null,
        createdAt: "2026-10-09T10:06:00.000Z",
      },
      {
        id: idOf(43),
        kind: "file",
        url: null,
        label: null,
        file: {
          name: "report <final>.md",
          size: 3500,
          contentType: "text/markdown",
          sha256: "ab".repeat(32),
        },
        createdAt: "2026-10-09T10:07:00.000Z",
      },
      {
        id: idOf(44),
        kind: "file",
        url: null,
        label: "the board",
        file: {
          name: "board.png",
          size: 582940,
          contentType: "image/png",
          sha256: "cd".repeat(32),
        },
        createdAt: "2026-10-09T10:08:00.000Z",
      },
    ],
    waitingFor: idOf(20),
  });

  it("says in the feed what an agent did; the agent itself is the line's own", () => {
    const event = anEvent({
      id: 10,
      kind: "run.started",
      agent: "Claude Code",
      taskId: run.taskId,
      runId: run.id,
      data: { number: 7, title: "Ship", agent: "Claude Code" },
    });
    expect(describeEvent(event)).toBe("started on #7 Ship");
    expect(
      describeEvent({
        ...event,
        kind: "run.reported",
        data: { ...event.data, excerpt: "Found it" },
      }),
    ).toBe("reported on #7 Ship: Found it");
    expect(
      describeEvent({ ...event, kind: "run.handed_in", data: { ...event.data, label: "the fix" } }),
    ).toBe("handed in the fix on #7 Ship");
    expect(
      describeEvent({ ...event, kind: "run.ended", data: { ...event.data, status: "abandoned" } }),
    ).toBe("gave up on #7 Ship");
    expect(
      describeEvent({
        ...event,
        kind: "decision.raised",
        data: { question: "Which?", agent: "Claude Code" },
      }),
    ).toBe("asked: Which?");
    const html = drawn(<EventFeed events={[event]} />);
    expect(html).toContain("as Claude Code");
    expect(html).toContain("started on #7 Ship");
  });
});

describe("a run and the feed, a page at a time", () => {
  it("says when a run's agent was last heard from, and shows the feed a page at a time", () => {
    const open = aRun({
      id: idOf(41),
      taskId: aTask().id,
      agent: "Codex",
      startedAt: "2026-10-11T09:00:00.000Z",
      lastHeardAt: "2026-10-11T10:30:00.000Z",
    });
    const html = drawn(<RunList runs={[open]} />);
    expect(html).toContain("last heard");
    expect(html).toContain('dateTime="2026-10-11T10:30:00.000Z"');
    expect(html).toContain("Open");
    const over = drawn(
      <RunList runs={[{ ...open, status: "finished", endedAt: "2026-10-11T11:00:00.000Z" }]} />,
    );
    expect(over).not.toContain("last heard");
    const events = Array.from({ length: 55 }, (_, index) => ({
      id: index + 1,
      kind: "task.created" as const,
      actor: ALICE,
      agent: null,
      projectId: null,
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      via: null,
      goalId: null,
      plugin: null,
      data: { number: index + 1, title: `Task ${index + 1}` },
      createdAt: "2026-10-09T10:00:00.000Z",
    }));
    const feed = drawn(<EventFeed events={events} />);
    expect(feed).toContain("wrote #55 Task 55");
    expect(feed).toContain("wrote #6 Task 6");
    expect(feed).not.toContain("wrote #5 Task 5");
    expect(feed).toContain("Show 5 more of 5");
    // One way to more (ADR-0275): what is given and not shown yet, counted with what happened
    // before it, which a press reads.
    const earlier = () => Promise.resolve();
    expect(drawn(<EventFeed events={events} earlier={71} onEarlier={earlier} />)).toContain(
      "Show 50 more of 76",
    );
    expect(
      drawn(<EventFeed events={events.slice(0, 10)} earlier={21} onEarlier={earlier} />),
    ).toContain("Show 21 more of 21");
    // Before it, nothing: none is offered; not counted, only that there is more.
    expect(
      drawn(<EventFeed events={events.slice(0, 10)} earlier={0} onEarlier={earlier} />),
    ).not.toContain("more");
    expect(drawn(<EventFeed events={events.slice(0, 10)} onEarlier={earlier} />)).toContain(
      ">Show more<",
    );
    expect(drawn(<EventFeed events={events.slice(0, 10)} />)).not.toContain("Show");
  });

  it("reads what happened before once a press would show past what is given (ADR-0275)", () => {
    // Fifty given and not shown yet: a press shows them, and reads nothing.
    expect(feedStep(50, 30)).toEqual({ rest: 80, reads: false });
    // Ten: a press shows them, and reads the page before them, which fills the step.
    expect(feedStep(10, 30)).toEqual({ rest: 40, reads: true });
    expect(feedStep(0, 21)).toEqual({ rest: 21, reads: true });
    // Nothing before: none is read; uncounted: read, and the count left unsaid.
    expect(feedStep(5, 0)).toEqual({ rest: 5, reads: false });
    expect(feedStep(0, undefined)).toEqual({ rest: undefined, reads: true });
  });
});

describe("the archive of the board (ADR-0029)", () => {
  it("says in the feed what was put away and what was brought back", () => {
    const event = anEvent({
      id: 11,
      kind: "task.archived",
      taskId: idOf(10),
      data: { number: 7, title: "Ship" },
    });
    expect(describeEvent(event)).toBe("put #7 Ship away");
    expect(describeEvent({ ...event, kind: "task.restored" })).toBe("brought #7 Ship back");
    // What the console did itself names nobody.
    const own = drawn(<EventFeed events={[{ ...event, actor: null }]} />);
    expect(own).toContain("put #7 Ship away");
  });
});
