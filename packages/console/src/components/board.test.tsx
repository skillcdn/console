import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing, taskHref } from "../testing/drawing.js";
import {
  ALICE,
  aGoal,
  aRun,
  aTask,
  BOB,
  ENGINEERING,
  idOf,
  person,
  TODAY,
} from "../testing/fixtures.js";
import { Board, BoardFilters, byDue, columnStateOf, edgeScrollOf, filterTasks } from "./board.js";
import { describeEvent } from "./event-feed.js";

describe("the language", () => {
  it("is the one above a component, and English where there is none", () => {
    const korean = drawnIn(
      KOREAN,
      <Board tasks={[aTask({ openDecisions: 1 })]} taskHref={taskHref} onOpen={nothing} />,
    );
    expect(korean).toContain('aria-label="아이디어"');
    expect(korean).toContain("결정 1건");
    expect(korean).not.toContain("Idea");
    const english = drawn(<Board tasks={[aTask()]} taskHref={taskHref} onOpen={nothing} />);
    expect(english).toContain('aria-label="Idea"');
    expect(
      describeEvent(
        {
          id: 1,
          kind: "task.moved",
          actor: BOB,
          agent: null,
          projectId: null,
          taskId: null,
          decisionId: null,
          runId: null,
          documentId: null,
          via: null,
          goalId: null,
          plugin: null,
          data: { number: 7, title: "Ship", from: "ready", to: "in_progress" },
          createdAt: "2026-10-09T10:00:00.000Z",
        },
        KOREAN.messages,
      ),
    ).toBe("#7 Ship을 준비됨에서 진행 중으로 옮겼습니다");
  });
});

describe("the board", () => {
  it("has a column per state, with each task in its own, as text and never as HTML", () => {
    const html = drawn(
      <Board
        tasks={[aTask({ openDecisions: 1 }), aTask({ id: idOf(11), number: 8, state: "done" })]}
        taskHref={taskHref}
        onOpen={nothing}
      />,
    );
    expect(html).toContain('aria-label="Idea"');
    expect(html).toContain('aria-label="Done"');
    expect(html).toContain("#7");
    expect(html).toContain("Ship the release &lt;b&gt;now&lt;/b&gt;");
    expect(html).not.toContain("<b>now</b>");
    expect(html).toContain("1 decision");
    expect(html).toContain("High");
    expect(html).toContain('href="/projects/web/tasks/7"');
    // The second task's column, folded with its count; no menu without a way to edit or to put away.
    expect(html).toContain('class="sc-column sc-column-done sc-column-folded"');
    expect(html).not.toContain("sc-card-menu-button");
    expect(html).not.toContain("<select");
  });

  it("folds the columns of finished work until they are opened, and folds none when told", () => {
    const tasks = [
      aTask(),
      aTask({
        id: idOf(11),
        number: 8,
        title: "Shipped",
        state: "done",
      }),
      aTask({
        id: idOf(14),
        number: 9,
        title: "Let go",
        state: "dropped",
      }),
    ];
    const html = drawn(<Board tasks={tasks} taskHref={taskHref} onOpen={nothing} />);
    // Done and Dropped are strips: their name, their count and the way to open them, no cards.
    expect(html).toContain('class="sc-column sc-column-done sc-column-folded"');
    expect(html).toContain('class="sc-column sc-column-dropped sc-column-folded"');
    expect(html).toContain('aria-expanded="false" aria-label="Open Done"');
    expect(html).toContain('aria-expanded="false" aria-label="Open Dropped"');
    expect(html).not.toContain("Shipped");
    expect(html).not.toContain("Let go");
    // The work at hand is not foldable, and keeps its cards.
    expect(html).toContain('class="sc-column sc-column-ready"');
    expect(html).toContain("#7");
    const open = drawn(<Board tasks={tasks} taskHref={taskHref} onOpen={nothing} folded={[]} />);
    expect(open).not.toContain("sc-column-folded");
    expect(open).not.toContain("sc-column-toggle");
    expect(open).toContain("Shipped");
    expect(open).toContain("Let go");
  });
});

describe("runs", () => {
  it("says nothing on a card of an agent at work, since the board cannot know", () => {
    const html = drawn(
      <Board tasks={[aTask({ openRuns: 1 })]} taskHref={taskHref} onOpen={nothing} />,
    );
    expect(html).not.toContain("agent");
  });
});

describe("the schedule on the board", () => {
  it("says on a card what is due and whose agent is at work, and nothing it need not", () => {
    const run = aRun({
      taskId: aTask().id,
      startedAt: "2026-10-11T09:00:00.000Z",
      lastHeardAt: "2026-10-11T09:00:00.000Z",
    });
    const html = drawn(
      <Board
        tasks={[
          aTask({
            category: ENGINEERING,
            dueOn: "2026-10-09",
            openRuns: 1,
            links: [{ url: "https://example.com", label: null }],
          }),
        ]}
        today={TODAY}
        taskHref={taskHref}
        onOpen={nothing}
      />,
    );
    expect(html).toContain("sc-badge-category sc-category-blue");
    expect(html).toContain("Engineering");
    expect(html).toContain("2 days overdue");
    expect(html).not.toContain(run.agent);
    expect(html).not.toContain("agent at work");
    expect(html).not.toContain("1 link");
    // Due today, tomorrow, within the week, and later: each said as a person reads it.
    const words = (dueOn: string, state: RestTask["state"] = "ready") =>
      drawn(
        <Board
          tasks={[aTask({ dueOn, state })]}
          today={TODAY}
          taskHref={taskHref}
          onOpen={nothing}
          folded={[]}
        />,
      );
    expect(words("2026-10-11")).toContain("Due today");
    expect(words("2026-10-12")).toContain("Due tomorrow");
    expect(words("2026-10-15")).toContain("Due in 4 days");
    expect(words("2026-11-20")).toContain("Due Nov 20");
    expect(words("2026-10-01", "done")).toContain("Due Oct 1");
    expect(words("2026-10-01", "done")).not.toContain("overdue");
  });

  it("reads a column soonest due first, and narrows the board by category, goal, person and one's own", () => {
    const a = aTask({ id: idOf(11), number: 1, dueOn: null });
    const b = aTask({ id: idOf(12), number: 2, dueOn: "2026-10-20" });
    const c = aTask({ id: idOf(13), number: 3, dueOn: "2026-10-12" });
    const d = aTask({ id: idOf(14), number: 4, dueOn: null });
    expect([a, b, c, d].sort(byDue).map((item) => item.number)).toEqual([3, 2, 4, 1]);
    const mine = aTask({
      id: idOf(15),
      number: 5,
      workers: [ALICE, BOB],
      category: ENGINEERING,
      goalId: aGoal().id,
    });
    const all = [a, mine];
    expect(filterTasks(all, {}).length).toBe(2);
    expect(filterTasks(all, { category: "engineering" })).toEqual([mine]);
    expect(filterTasks(all, { category: "" })).toEqual([a]);
    expect(filterTasks(all, { goal: aGoal().id })).toEqual([mine]);
    expect(filterTasks(all, { goal: "" })).toEqual([a]);
    expect(filterTasks(all, { person: ALICE.id })).toEqual([mine]);
    // A task is kept for any of its workers.
    expect(filterTasks(all, { person: BOB.id })).toEqual([a, mine]);
    expect(filterTasks(all, { mine: true }, ALICE)).toEqual([mine]);
    expect(filterTasks(all, { mine: true })).toEqual([]);
    // Words, as they are typed: every one of them in the title, the number, a person or the
    // category, whatever the case; a worker's login and an owner's name count.
    expect(filterTasks(all, { words: "ALICE" })).toEqual([a, mine]);
    expect(filterTasks(all, { words: "#5" })).toEqual([mine]);
    expect(filterTasks(all, { words: " ship  #1 " })).toEqual([a]);
    expect(filterTasks(all, { words: "engineering bob" })).toEqual([mine]);
    expect(filterTasks(all, { words: "nobody" })).toEqual([]);
    const html = drawn(
      <BoardFilters
        filter={{ category: "engineering" }}
        categories={[ENGINEERING]}
        goals={[aGoal(), aGoal({ id: idOf(31), state: "dropped", title: "Gone" })]}
        people={[ALICE, BOB]}
        me={ALICE}
        shown={1}
        total={2}
        onChange={nothing}
      />,
    );
    expect(html).toContain('aria-label="Narrow the board"');
    expect(html).toContain('type="search"');
    expect(html).toContain('placeholder="Title, number or person"');
    expect(html).toContain("1 of 2 tasks");
    expect(html).toContain("Show everything");
    // The goal and the person are searched for (ADR-0037); what the address names stands in the field's place.
    expect(html).toContain('placeholder="Any goal"');
    expect(html).toContain('placeholder="Everyone"');
    expect(html).not.toContain("Ship v1");
    const narrowed = drawn(
      <BoardFilters
        filter={{ goal: aGoal().id, mine: true }}
        categories={[ENGINEERING]}
        goals={[aGoal()]}
        people={[ALICE, BOB]}
        me={ALICE}
        shown={1}
        total={2}
        onChange={nothing}
      />,
    );
    expect(narrowed).toContain("Ship v1");
    expect(narrowed).toContain("Mine");
    expect(narrowed.match(/sc-picker-chosen/g)).toHaveLength(2);
  });
});

describe("a card dragged to another column", () => {
  it("is movable only where the board can move a task, by itself and not by a grip or a select, in columns that say which state they stand for", () => {
    const tasks = [{ ...aTask({ state: "idea" }), id: idOf(501), number: 51 }];
    const movable = drawn(
      <Board tasks={tasks} taskHref={() => "#"} onOpen={nothing} onMove={nothing} />,
    );
    expect(movable).toContain('data-column="idea"');
    expect(movable).toContain('data-column="dropped"');
    expect(movable).toContain('class="sc-board sc-board-movable"');
    expect(movable).toContain('class="sc-card sc-card-movable"');
    expect(movable).not.toContain("<select");
    const readOnly = drawn(<Board tasks={tasks} taskHref={() => "#"} onOpen={nothing} />);
    expect(readOnly).not.toContain("sc-card-movable");
    expect(readOnly).not.toContain("sc-board-movable");
    expect(readOnly).not.toContain("sc-drag-ghost");
    expect(columnStateOf("in_review")).toBe("in_review");
    expect(columnStateOf("archived")).toBeUndefined();
    expect(columnStateOf(undefined)).toBeUndefined();
  });

  it("carries the board on while the pointer is near an edge, the nearer the faster, and not elsewhere", () => {
    const frame = 16;
    // Away from both edges, nothing; within the edge, towards it.
    expect(edgeScrollOf(500, 0, 1000, frame)).toBe(0);
    expect(edgeScrollOf(48, 0, 1000, frame)).toBe(0);
    expect(edgeScrollOf(47, 0, 1000, frame)).toBeLessThan(0);
    expect(edgeScrollOf(953, 0, 1000, frame)).toBeGreaterThan(0);
    // At the edge itself, the full speed for the frame: 720 pixels a second; halfway in, half.
    expect(edgeScrollOf(1000, 0, 1000, frame)).toBeCloseTo(11.52);
    expect(edgeScrollOf(976, 0, 1000, frame)).toBeCloseTo(5.76);
    expect(edgeScrollOf(0, 0, 1000, frame)).toBeCloseTo(-11.52);
    // Beyond the edge, outside the board, no faster than at it; a longer frame carries further,
    // but a frame counts for 64 milliseconds at most, and one that runs backwards for nothing.
    expect(edgeScrollOf(-300, 0, 1000, frame)).toBeCloseTo(-11.52);
    expect(edgeScrollOf(1000, 0, 1000, 2 * frame)).toBeCloseTo(23.04);
    expect(edgeScrollOf(1000, 0, 1000, 5000)).toBeCloseTo(edgeScrollOf(1000, 0, 1000, 64));
    expect(edgeScrollOf(1000, 0, 1000, -frame)).toBe(0);
    // A board narrower than two edges scrolls towards the nearer one.
    expect(edgeScrollOf(10, 0, 60, frame)).toBeLessThan(0);
    expect(edgeScrollOf(50, 0, 60, frame)).toBeGreaterThan(0);
  });

  it("has a menu with the way to the form and the way to put the task away, whatever the state", () => {
    const render = (
      overrides: Partial<RestTask>,
      ways: {
        editHref?: (task: RestTask) => string;
        onArchive?: (task: RestTask) => void;
      },
    ) =>
      drawn(
        <Board
          tasks={[aTask(overrides)]}
          taskHref={taskHref}
          onOpen={nothing}
          folded={[]}
          {...ways}
        />,
      );
    const button = 'aria-label="Task menu" aria-haspopup="menu" aria-expanded="false"';
    const open = render(
      { state: "in_progress" },
      { editHref: (target) => `/projects/web/tasks/${target.number}?edit` },
    );
    expect(open).toContain(button);
    // The menu is closed as rendered: nothing of what it holds is on the page yet.
    expect(open).not.toContain('role="menu"');
    const done = render({ state: "done" }, { onArchive: nothing });
    expect(done).toContain(button);
    // The way to put away alone gives a menu to any task, open or not (ADR-0030).
    const openWithoutForm = render({ state: "in_progress" }, { onArchive: nothing });
    expect(openWithoutForm).toContain(button);
    expect(render({}, {})).not.toContain("sc-card-menu-button");
    const korean = drawnIn(
      KOREAN,
      <Board tasks={[aTask()]} taskHref={taskHref} onOpen={nothing} editHref={() => "#"} />,
    );
    expect(korean).toContain('aria-label="작업 메뉴"');
  });
});

describe("who judges a task, on the pages (ADR-0253)", () => {
  const rhea = person({ id: idOf(3), login: "rhea", name: "Rhea" });
  // Alice owns all three and bob works on each: one names nobody, one names Rhea, and one names
  // nobody and is up for review, which its owner judges.
  const worked = aTask({
    id: idOf(41),
    number: 41,
    title: "Worked",
    reviewer: null,
  });
  const named = aTask({
    id: idOf(42),
    number: 42,
    title: "Named",
    reviewer: rhea,
    dueOn: TODAY,
  });
  const waiting = aTask({
    id: idOf(43),
    number: 43,
    title: "Waiting",
    reviewer: null,
    state: "in_review",
    dueOn: TODAY,
  });
  const all = [worked, named, waiting];

  it("keeps for a member what they review beside what they work on", () => {
    expect(filterTasks(all, { person: rhea.id })).toEqual([named]);
    // An owner's task is theirs to review once it is up for review, and not before.
    expect(filterTasks(all, { person: ALICE.id })).toEqual([waiting]);
    expect(filterTasks(all, { mine: true }, ALICE)).toEqual([waiting]);
    expect(filterTasks(all, { person: BOB.id })).toEqual(all);
    // A reviewer is one of the people a task is found by.
    expect(filterTasks(all, { words: "rhea" })).toEqual([named]);
  });
});
