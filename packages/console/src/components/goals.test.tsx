import { describe, expect, it } from "vitest";
import { drawn, nothing, taskHref } from "../testing/drawing.js";
import { aGoal, aTask, ENGINEERING, idOf, TODAY } from "../testing/fixtures.js";
import { GoalForm, GoalList, GoalView, goalMonth } from "./goals.js";
import { GoalTimeline, timelineBars } from "./roadmap.js";

describe("the roadmap", () => {
  it("lists the goals with how far each is, as text and never as HTML", () => {
    const html = drawn(
      <GoalList
        goals={[aGoal(), aGoal({ id: idOf(31), state: "done", title: "Reached" })]}
        goalHref={(item) => `/projects/web/roadmap/${item.id}`}
        today={TODAY}
      />,
    );
    expect(html).toContain("Ship v1 &lt;b&gt;now&lt;/b&gt;");
    expect(html).not.toContain("<b>now</b>");
    expect(html).toContain("2 of 4 tasks done");
    expect(html).toContain("1 in progress");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain("Active");
    expect(html).toContain("Reached");
    expect(html).toContain("Due Nov 15");
    expect(html).toContain("sc-goal-done");
    expect(drawn(<GoalList goals={[]} goalHref={() => "#"} empty={<p>none</p>} />)).toBe(
      "<p>none</p>",
    );
  });

  it("shows one goal with its tasks by state, the way to change it, and the form to set one", () => {
    const html = drawn(
      <GoalView
        goal={aGoal({ body: "See [the plan](plan)." })}
        tasks={[
          aTask({ goalId: aGoal().id, state: "done", title: "Defined" }),
          aTask({
            id: idOf(11),
            goalId: aGoal().id,
            title: "Pending",
          }),
          aTask({ id: idOf(12), title: "Elsewhere" }),
        ]}
        taskHref={taskHref}
        docHref={(path) => `/projects/web/docs/${path}`}
        today={TODAY}
        editHref="/projects/web/roadmap/x?edit"
        onMove={nothing}
      />,
    );
    expect(html).toContain('href="/projects/web/docs/plan"');
    expect(html).toContain("Defined");
    expect(html).toContain("Pending");
    expect(html).not.toContain("Elsewhere");
    expect(html).toContain('href="/projects/web/roadmap/x?edit"');
    expect(html).toContain("<select");
    expect(html).toContain("Set by");
    const readOnly = drawn(
      <GoalView goal={aGoal({ dueOn: null })} tasks={[]} taskHref={taskHref} today={TODAY} />,
    );
    expect(readOnly).not.toContain("<select");
    expect(readOnly).toContain("No target day");
    expect(readOnly).toContain("No task works towards it yet.");
    const form = drawn(<GoalForm onSubmit={nothing} />);
    expect(form).toContain('type="date"');
    expect(form).toContain("Set the goal");
    expect(form).toContain("Planned");
    // The text first, then how the goal stands and its days, each under its title.
    expect(form).toMatch(
      /What reaching it means[\s\S]*<h2 class="sc-section-title">Status<\/h2>[\s\S]*State[\s\S]*<h2 class="sc-section-title">Dates<\/h2>[\s\S]*Start day/,
    );
    const edit = drawn(<GoalForm goal={aGoal()} onSubmit={nothing} />);
    expect(edit).toContain('value="2026-11-15"');
    expect(edit).toContain("Save");
  });
});

describe("the roadmap as months (ADR-0026)", () => {
  const planned = aGoal({
    startsOn: "2026-10-01",
    dueOn: "2026-12-31",
    category: { key: "engineering", name: "Engineering", color: "blue" },
  });
  const ids = (n: number) => `0199c4d8-0000-7000-8000-0000000000${n}`;

  it("lays the goals across the months from their start to their target, cut to the span", () => {
    const bars = timelineBars(
      [
        planned,
        aGoal({ id: ids(31), startsOn: "2026-08-01", dueOn: "2026-10-15" }),
        aGoal({ id: ids(32), startsOn: null, dueOn: "2026-11-15" }),
        aGoal({ id: ids(33), startsOn: null, dueOn: null }),
        aGoal({ id: ids(34), startsOn: "2027-05-01", dueOn: "2027-06-01" }),
      ],
      "2026-10",
      6,
    );
    // The span: October 2026 to March 2027, 182 days.
    expect(bars.map((bar) => bar.goal.id)).toEqual([planned.id, ids(31), ids(32)]);
    expect(bars[0]).toMatchObject({ from: 0, begins: true, ends: true, point: false });
    expect(bars[0]?.to).toBeCloseTo(92 / 182);
    expect(bars[1]).toMatchObject({ from: 0, begins: false, ends: true, point: false });
    expect(bars[1]?.to).toBeCloseTo(15 / 182);
    expect(bars[2]).toMatchObject({ begins: true, ends: true, point: true });
    expect(bars[2]?.from).toBeCloseTo(45 / 182);
    expect(timelineBars([planned], "2026-10", 0)).toEqual([]);
  });

  it("shows the months, each goal as a bar in its colour with its progress, today, the legend and the goals without days", () => {
    const html = drawn(
      <GoalTimeline
        goals={[planned, aGoal({ id: ids(33), title: "Someday", startsOn: null, dueOn: null })]}
        from="2026-10"
        today={TODAY}
        categories={[ENGINEERING]}
        goalHref={(item) => `/projects/web/roadmap/${item.id}`}
        fromHref={(month) => `/projects/web/roadmap?from=${month}`}
      />,
    );
    expect(html).toContain("sc-timeline-month");
    expect(html).toContain("sc-timeline-bar");
    expect(html).toContain("sc-category-blue");
    expect(html).toContain("sc-timeline-fill");
    expect(html).toContain("2/4");
    expect(html).toContain("sc-timeline-today");
    expect(html).toContain("Someday");
    expect(html).toContain("No day set");
    expect(html).toContain("Engineering");
    expect(html).toContain('href="/projects/web/roadmap?from=2026-09"');
    expect(html).toContain('href="/projects/web/roadmap?from=2026-11"');
    expect(html).toContain(`href="/projects/web/roadmap/${planned.id}"`);
    // The label keeps to one line beside its bar, so a long title is cut short and said in full on
    // hover, as text: what was typed never becomes markup there either.
    expect(html).toContain(
      `<a class="sc-timeline-goal" href="/projects/web/roadmap/${planned.id}" title="Ship v1 &lt;b&gt;now&lt;/b&gt;">`,
    );
    const empty = drawn(
      <GoalTimeline
        goals={[]}
        from="2026-10"
        today={TODAY}
        goalHref={() => "#"}
        fromHref={() => "#"}
      />,
    );
    expect(empty).toContain("No goal is planned in these months.");
  });

  it("takes the category and the start day on the form, and shows them on the list and the goal", () => {
    const form = drawn(<GoalForm categories={[ENGINEERING]} onSubmit={nothing} />);
    expect(form).toContain("No category");
    expect(form).toContain("Engineering");
    expect(form).toContain("Start day");
    expect(form.split('type="date"')).toHaveLength(3);
    const edit = drawn(<GoalForm goal={planned} categories={[ENGINEERING]} onSubmit={nothing} />);
    expect(edit).toContain('value="2026-10-01"');
    const list = drawn(<GoalList goals={[planned]} goalHref={() => "#"} today={TODAY} />);
    expect(list).toContain("sc-badge-category");
    expect(list).toContain("sc-goal-days");
    const view = drawn(<GoalView goal={planned} tasks={[]} taskHref={taskHref} today={TODAY} />);
    expect(view).toContain("Starts");
    expect(view).toContain("Engineering");
    const bare = drawn(
      <GoalView goal={aGoal({ dueOn: null })} tasks={[]} taskHref={taskHref} today={TODAY} />,
    );
    expect(bare).toContain("No start day");
    expect(bare).toContain("No category");
  });
});

describe("a goal in its views", () => {
  const planned = aGoal({
    id: idOf(400),
    title: "Ship the board",
    startsOn: "2026-10-01",
    taskCounts: { idea: 1, ready: 0, in_progress: 1, in_review: 0, done: 2, dropped: 0 },
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-10-01T09:00:00.000Z",
  });

  it("opens the calendar on this month while the goal is under way, else on its start or its target", () => {
    expect(goalMonth(planned, "2026-10-14")).toBe("2026-10");
    expect(goalMonth(planned, "2026-09-20")).toBe("2026-10");
    expect(goalMonth(planned, "2026-12-02")).toBe("2026-11");
    expect(goalMonth({ ...planned, startsOn: null, dueOn: null }, "2026-12-02")).toBe("2026-12");
    expect(goalMonth({ ...planned, startsOn: null }, "2026-12-02")).toBe("2026-11");
  });

  it("shows the view the address names, with the switch between them and the progress at the head", () => {
    const board = drawn(
      <GoalView
        goal={planned}
        tasks={[]}
        taskHref={taskHref}
        today="2026-10-14"
        view="board"
        viewHref={(view) => `/projects/web/roadmap/g?view=${view}`}
        board={<div id="the-board" />}
        calendar={<div id="the-calendar" />}
      />,
    );
    expect(board).toContain('id="the-board"');
    expect(board).not.toContain('id="the-calendar"');
    expect(board).toContain("2 of 4 tasks done");
    expect(board).toContain(
      '<a class="sc-view sc-view-current" href="/projects/web/roadmap/g?view=board" aria-current="page">Board</a>',
    );
    expect(board).toContain('href="/projects/web/roadmap/g?view=calendar"');
    const calendar = drawn(
      <GoalView
        goal={planned}
        tasks={[]}
        taskHref={taskHref}
        today="2026-10-14"
        view="calendar"
        board={<div id="the-board" />}
        calendar={<div id="the-calendar" />}
      />,
    );
    expect(calendar).toContain('id="the-calendar"');
    expect(calendar).not.toContain("sc-views");
    // Without a board given, the board view falls back to the list.
    const list = drawn(
      <GoalView goal={planned} tasks={[]} taskHref={taskHref} today="2026-10-14" view="board" />,
    );
    expect(list).toContain("No task works towards it yet.");
  });
});

describe("the archive of the board (ADR-0029)", () => {
  it("puts the done tasks of a goal away from the goal's page, where the page offers it", () => {
    const offered = drawn(
      <GoalView
        goal={aGoal()}
        tasks={[]}
        taskHref={taskHref}
        today={TODAY}
        onArchiveTasks={nothing}
      />,
    );
    expect(offered).toContain(">Put the done tasks away</button>");
    const plain = drawn(<GoalView goal={aGoal()} tasks={[]} taskHref={taskHref} today={TODAY} />);
    expect(plain).not.toContain("Put the done tasks away");
  });
});
