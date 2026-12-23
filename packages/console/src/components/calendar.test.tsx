import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { weekOf } from "../dates.js";
import { count, drawn, taskHref } from "../testing/drawing.js";
import { ALICE, aGoal, aTask, BOB, ENGINEERING, idOf, person, TODAY } from "../testing/fixtures.js";
import {
  Calendar,
  daysOf,
  placeTip,
  TaskTip,
  tasksOn,
  Workload,
  weekSegments,
  workloadOf,
} from "./calendar.js";

describe("the calendar", () => {
  it("lists a day's tasks once its number is pressed: those on the day and those lying across it, the open ones first", () => {
    const across = aTask({
      id: idOf(21),
      number: 2,
      title: "Across",
      startsOn: "2026-10-12",
      dueOn: "2026-10-16",
    });
    const onIt = aTask({
      id: idOf(22),
      number: 5,
      title: "On it",
      dueOn: "2026-10-14",
      state: "done",
    });
    const elsewhere = aTask({
      id: idOf(23),
      number: 7,
      title: "Elsewhere",
      dueOn: "2026-10-15",
    });
    expect(tasksOn("2026-10-14", [elsewhere, onIt, across]).map((one) => one.number)).toEqual([
      2, 5,
    ]);
    expect(tasksOn("2026-10-11", [elsewhere, onIt, across])).toEqual([]);
    const html = drawn(
      <Calendar
        tasks={[across, onIt, elsewhere]}
        month="2026-10"
        today={TODAY}
        taskHref={taskHref}
        monthHref={() => "#"}
      />,
    );
    // Every number is a button, none pressed, and no day is listed until one is.
    expect(html).toContain('class="sc-calendar-day" aria-pressed="false"');
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain("sc-calendar-day-list");
    // A phone's count, where a day holds more than it shows: the bar and the task on the 14th are two, under the three.
    expect(html).not.toContain("sc-calendar-count");
  });

  it("lays the month out with each task on its day, late ones marked, and the neighbours' days greyed", () => {
    const html = drawn(
      <Calendar
        tasks={[
          aTask({ dueOn: "2026-10-09", title: "Late one" }),
          aTask({
            id: idOf(11),
            number: 8,
            title: "Planned one",
            startsOn: "2026-10-20",
            dueOn: "2026-10-24",
            category: ENGINEERING,
          }),
          aTask({
            id: idOf(12),
            number: 9,
            title: "Done one",
            dueOn: "2026-10-05",
            state: "done",
          }),
        ]}
        month="2026-10"
        today={TODAY}
        taskHref={taskHref}
        monthHref={(month) => `/projects/web/calendar?month=${month}`}
      />,
    );
    expect(html).toContain("October 2026");
    expect(html).toContain('href="/projects/web/calendar?month=2026-09"');
    expect(html).toContain('href="/projects/web/calendar?month=2026-11"');
    expect(html).toContain("sc-calendar-cell-today");
    expect(html).toContain("sc-calendar-cell-outside");
    expect(html).toContain("sc-calendar-late");
    expect(html).toContain("sc-calendar-over");
    expect(html).toContain("sc-category-blue");
    expect(html).toContain("Planned one");
    // Not the browser's tip: the task under the pointer is shown in full by the calendar, and only then.
    expect(html).not.toContain('title="#');
    expect(html).not.toContain("sc-task-tip");
    expect(html).not.toContain("Nothing is due this month");
    const empty = drawn(
      <Calendar
        tasks={[]}
        month="2026-12"
        today={TODAY}
        taskHref={taskHref}
        monthHref={(month) => month}
      />,
    );
    expect(empty).toContain("Nothing is due this month");
  });

  it("says who has what, with the late and the soon due counted, and nobody's last", () => {
    const tasks = [
      aTask({ workers: [BOB], dueOn: "2026-10-09", state: "in_progress" }),
      aTask({ id: idOf(11), workers: [BOB], dueOn: "2026-10-15" }),
      aTask({ id: idOf(12), workers: [], dueOn: null }),
      aTask({ id: idOf(13), workers: [ALICE], state: "done" }),
      aTask({ id: idOf(14), workers: [ALICE], dueOn: "2026-10-30" }),
    ];
    // The week from Sunday the 11th: Thursday the 15th is this week's.
    const rows = workloadOf(tasks, TODAY, 7);
    expect(rows.map((row) => row.person?.login ?? null)).toEqual(["alice", "bob", null]);
    expect(rows[1]).toMatchObject({ open: 2, inProgress: 1, dueThisWeek: 1, overdue: 1 });
    expect(rows[0]).toMatchObject({ open: 1, inProgress: 0, dueThisWeek: 0, overdue: 0 });
    // The week from Monday: Sunday the 11th ends it, and the 15th is next week's (ADR-0039).
    expect(workloadOf(tasks, TODAY, 1)[1]).toMatchObject({ dueThisWeek: 0 });
    expect(rows[2]).toMatchObject({ open: 1 });
    const html = drawn(
      <Workload
        tasks={tasks}
        today={TODAY}
        personHref={(person) => `/board?person=${person?.id ?? ""}`}
      />,
    );
    expect(html).toContain('aria-label="Who has what"');
    expect(html).toContain("sc-workload-late");
    expect(html).toContain("Nobody&#x27;s yet");
    expect(html).toContain(`href="/board?person=${BOB.id}"`);
    expect(drawn(<Workload tasks={[]} today={TODAY} />)).toBe("");
  });
});

describe("a task planned across days", () => {
  it("lies across its days as a bar in a lane of its own, cut to each week, and the legend says what the marks mean", () => {
    const week = Array.from({ length: 7 }, (_, index) => ({
      day: `2026-10-${String(11 + index).padStart(2, "0")}`,
      inMonth: true,
    }));
    const a = aTask({
      id: idOf(11),
      number: 1,
      startsOn: "2026-10-09",
      dueOn: "2026-10-13",
    });
    const b = aTask({
      id: idOf(12),
      number: 2,
      startsOn: "2026-10-12",
      dueOn: "2026-10-20",
    });
    const c = aTask({
      id: idOf(13),
      number: 3,
      startsOn: "2026-10-15",
      dueOn: "2026-10-16",
    });
    const single = aTask({
      id: idOf(14),
      number: 4,
      startsOn: "2026-10-12",
      dueOn: "2026-10-12",
    });
    const outside = aTask({
      id: idOf(15),
      number: 5,
      startsOn: "2026-10-20",
      dueOn: "2026-10-22",
    });
    const segments = weekSegments(week, [a, b, c, single, outside]);
    expect(
      segments.map((segment) => [
        segment.task.number,
        segment.from,
        segment.to,
        segment.lane,
        segment.begins,
        segment.ends,
      ]),
    ).toEqual([
      [1, 0, 2, 0, false, true],
      [2, 1, 6, 1, true, false],
      [3, 4, 5, 0, true, true],
    ]);
    const html = drawn(
      <Calendar
        tasks={[
          b,
          single,
          aTask({
            id: idOf(16),
            number: 6,
            startsOn: "2026-10-14",
            dueOn: null,
            title: "Begins",
          }),
        ]}
        month="2026-10"
        today={TODAY}
        categories={[ENGINEERING]}
        taskHref={taskHref}
        monthHref={(month) => month}
      />,
    );
    expect(html).toContain("sc-calendar-bar sc-category-gray sc-calendar-bar-begins");
    expect(html).toContain("sc-calendar-bar-ends");
    // The title of a bar with more than one day in the week runs along it from the first piece,
    // which says how many days it has; a bar of one day keeps the title within it.
    expect(html).toContain("sc-calendar-bar-spanning");
    expect(html).toMatch(/style="--sc-span:[2-7]"/);
    expect(html).toContain("sc-calendar-task-title sc-calendar-task-title-spanning");
    expect(html.match(/sc-calendar-bar-spanning/g)).toHaveLength(
      html.match(/--sc-span:/g)?.length ?? 0,
    );
    expect(html).toContain("sc-calendar-lane");
    expect(html).toContain('aria-label="Legend"');
    expect(html).toContain("Engineering");
    // A task with a start alone sits on that day as any task on its day: a dot, and never late.
    expect(html.match(/sc-calendar-dot/g)).toHaveLength(3);
    expect(html).not.toContain("sc-calendar-late");
    // On a project's calendar the person who has a task stands before its title.
    expect(html).toContain(
      '<span class="sc-avatar sc-avatar-initial sc-avatar-xs" aria-hidden="true">B</span>',
    );
    const nobody = drawn(
      <Calendar
        tasks={[aTask({ dueOn: "2026-10-14", workers: [] })]}
        month="2026-10"
        today={TODAY}
        taskHref={taskHref}
        monthHref={(month) => month}
      />,
    );
    expect(nobody).not.toContain("sc-avatar");
  });

  it("shows the task under the pointer in full, on the side of the item with more room", () => {
    // Near the top of the window the card goes below the item; near the bottom, above it; at the
    // right edge it moves left to stay within the window, and never right.
    expect(placeTip({ top: 40, bottom: 60, left: 100 }, { width: 1400, height: 1000 })).toEqual({
      side: "below",
      shift: 0,
    });
    expect(placeTip({ top: 900, bottom: 920, left: 1300 }, { width: 1400, height: 1000 })).toEqual({
      side: "above",
      shift: -228,
    });
    expect(placeTip({ top: 500, bottom: 520, left: 2 }, { width: 1400, height: 1000 })).toEqual({
      side: "above",
      shift: 0,
    });
    const html = drawn(
      <TaskTip
        task={aTask({
          category: ENGINEERING,
          goalId: aGoal().id,
          startsOn: "2026-10-20",
          dueOn: "2026-10-24",
          startedAt: "2026-10-20T09:00:00.000Z",
        })}
        goals={[aGoal()]}
        place={{ side: "above", shift: -40 }}
      />,
    );
    expect(html).toContain('class="sc-task-tip sc-task-tip-above"');
    expect(html).toContain('style="left:-40px"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("#7 Ship the release &lt;b&gt;now&lt;/b&gt;");
    expect(html).toContain("<dt>State</dt>");
    expect(html).toContain("Ready");
    expect(html).toContain("<dt>Priority</dt>");
    expect(html).toContain("High");
    expect(html).toContain("<dt>Category</dt>");
    expect(html).toContain("Engineering");
    expect(html).toContain("<dt>Goal</dt>");
    expect(html).toContain("Ship v1 &lt;b&gt;now&lt;/b&gt;");
    expect(html).toContain("<dt>Owner</dt>");
    expect(html).toContain("Alice Example");
    expect(html).toContain("<dt>Workers</dt>");
    expect(html).toContain("bob");
    expect(html).toContain("<dt>Plan</dt>");
    expect(html).toContain("<dt>Started</dt>");
    expect(html).not.toContain("<dt>Done</dt>");
    expect(html).toContain("<dt>Written</dt>");
    expect(html).toContain("<dt>Changed</dt>");
    // Across projects the goals are unknown and the row is left out; what is not set is no row.
    const bare = drawn(
      <TaskTip
        task={aTask({ workers: [], goalId: aGoal().id })}
        place={{ side: "below", shift: 0 }}
      />,
    );
    expect(bare).toContain("sc-task-tip-below");
    expect(bare).not.toContain("<dt>Goal</dt>");
    expect(bare).not.toContain("<dt>Plan</dt>");
    expect(bare).toContain("Nobody");
  });
});

describe("a task with no day of its plan (ADR-0159)", () => {
  /** A moment of a day by this machine's clock, as the board keeps one. */
  const at = (day: string, hour = 10): string =>
    new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString();
  const n = (tasks: readonly RestTask[]) => tasks.map((one) => one.number);

  it("lies where it was worked, by the moments the board keeps, and a planned one on its plan", () => {
    const on = (day: string) => ({ from: day, to: day });
    // Written and taken at once: on the day it was started.
    expect(daysOf(aTask({ state: "in_progress", startedAt: at(TODAY) }), TODAY)).toEqual(on(TODAY));
    // Still at work days later: from that day through today, whatever run of it ended.
    for (const lastRunEndedAt of [null, at("2026-10-09")]) {
      expect(
        daysOf(aTask({ state: "in_progress", startedAt: at("2026-10-08"), lastRunEndedAt }), TODAY),
      ).toEqual({ from: "2026-10-08", to: TODAY });
    }
    // Its work ended with its last run, whatever became of it since: it waits for its review,
    // was given back, dropped, or passed days later.
    for (const state of ["idea", "ready", "in_review", "done", "dropped"] as const) {
      expect(
        daysOf(
          aTask({
            state,
            startedAt: at("2026-10-05"),
            lastRunEndedAt: at("2026-10-06"),
            doneAt: state === "done" ? at("2026-10-10") : null,
          }),
          TODAY,
        ),
      ).toEqual({ from: "2026-10-05", to: "2026-10-06" });
    }
    // A run left open by hand ended after the task was done: the work ended as it was done.
    expect(
      daysOf(
        aTask({
          state: "done",
          startedAt: at("2026-10-05"),
          doneAt: at("2026-10-07"),
          lastRunEndedAt: at("2026-10-09"),
        }),
        TODAY,
      ),
    ).toEqual({ from: "2026-10-05", to: "2026-10-07" });
    // Worked with no run, a card moved by hand: done, through the day it was done.
    expect(
      daysOf(
        aTask({ state: "done", startedAt: at("2026-10-05"), doneAt: at("2026-10-07") }),
        TODAY,
      ),
    ).toEqual({ from: "2026-10-05", to: "2026-10-07" });
    // The day is this machine's: the first and the last hour of a day are that day.
    expect(
      daysOf(
        aTask({ state: "done", startedAt: at("2026-10-07", 0), doneAt: at("2026-10-07", 23) }),
        TODAY,
      ),
    ).toEqual(on("2026-10-07"));
    // With no run that ended, given back, dropped or waiting for its review, nobody is at it:
    // the day it was started, alone.
    for (const state of ["idea", "ready", "in_review", "dropped"] as const) {
      expect(daysOf(aTask({ state, startedAt: at("2026-10-08") }), TODAY)).toEqual(
        on("2026-10-08"),
      );
    }
    // Neither planned nor started, it lies nowhere, as before.
    expect(daysOf(aTask(), TODAY)).toBeUndefined();
    expect(daysOf(aTask({ state: "dropped" }), TODAY)).toBeUndefined();
    // Done before the board kept when it was started: the day it was done.
    expect(daysOf(aTask({ state: "done", doneAt: at("2026-10-07") }), TODAY)).toEqual(
      on("2026-10-07"),
    );
    // A reader whose clock is behind the board's sees it on their today, never on days turned round.
    expect(daysOf(aTask({ state: "in_progress", startedAt: at("2026-10-12") }), TODAY)).toEqual(
      on(TODAY),
    );
    // What is no moment places nothing.
    for (const startedAt of ["", "yesterday", "2026-13-45T99:00:00Z"]) {
      expect(daysOf(aTask({ state: "in_progress", startedAt }), TODAY)).toBeUndefined();
    }
    // A day of the plan decides where the task lies, whatever happened and when.
    const worked = {
      state: "done",
      startedAt: at("2026-10-05"),
      doneAt: at("2026-10-07"),
    } as const;
    expect(daysOf(aTask({ ...worked, dueOn: "2026-10-20" }), TODAY)).toEqual(on("2026-10-20"));
    expect(daysOf(aTask({ ...worked, startsOn: "2026-10-14" }), TODAY)).toEqual(on("2026-10-14"));
    expect(
      daysOf(aTask({ ...worked, startsOn: "2026-10-14", dueOn: "2026-10-16" }), TODAY),
    ).toEqual({ from: "2026-10-14", to: "2026-10-16" });
    expect(daysOf(aTask({ startsOn: "2026-10-14", dueOn: "2026-10-14" }), TODAY)).toEqual(
      on("2026-10-14"),
    );
  });

  const taken = aTask({
    id: idOf(51),
    number: 21,
    title: "Taken at once",
    state: "in_progress",
    startedAt: at(TODAY),
  });
  const waiting = aTask({
    id: idOf(52),
    number: 22,
    title: "Worked for days",
    state: "in_review",
    startedAt: at("2026-10-07"),
    lastRunEndedAt: at("2026-10-09"),
    category: ENGINEERING,
  });
  const finished = aTask({
    id: idOf(53),
    number: 23,
    title: "Finished last week",
    state: "done",
    startedAt: at("2026-10-01"),
    doneAt: at("2026-10-02"),
  });
  const untouched = aTask({
    id: idOf(54),
    number: 24,
    title: "Not begun",
  });
  const all = [taken, waiting, finished, untouched];

  it("is on a project's month on the days it was worked: a dot on one day, a bar across several, never late", () => {
    // The week of today, begun on a Monday: the 5th through the 11th.
    const week = weekOf(TODAY, 1).map((day) => ({ day, inMonth: true }));
    expect(
      weekSegments(week, all, TODAY).map((segment) => [
        segment.task.number,
        segment.from,
        segment.to,
        segment.begins,
        segment.ends,
      ]),
    ).toEqual([[22, 2, 4, true, true]]);
    expect(n(tasksOn("2026-10-09", all, TODAY))).toEqual([22]);
    // It waits for its review since, which is no day it was worked.
    expect(n(tasksOn(TODAY, all, TODAY))).toEqual([21]);
    expect(n(tasksOn("2026-10-02", all, TODAY))).toEqual([23]);
    // Through today and no further: the plan is not written, and tomorrow is nobody's yet.
    expect(tasksOn("2026-10-12", all, TODAY)).toEqual([]);
    const html = drawn(
      <Calendar
        tasks={all}
        month="2026-10"
        today={TODAY}
        weekStart="monday"
        taskHref={taskHref}
        monthHref={(month) => month}
      />,
    );
    expect(html).toMatch(/class="sc-calendar-task"[^>]*>[\s\S]{0,400}?Taken at once/);
    // One dot, the day's task's. The bar waits for its review, off its worker's hands, and says
    // so in words that are not seen; the legend says what its open mark means, drawn as the bar
    // is, and no open dot, which the month does not hold (ADR-0276, ADR-0282).
    const [grid, legend = ""] = html.split('class="sc-calendar-legend"');
    expect(grid?.match(/sc-calendar-dot/g)).toHaveLength(1);
    expect(html).toMatch(
      /class="sc-calendar-bar[^"]*sc-calendar-in-review"[^>]*>[\s\S]{0,400}?<span class="sc-visually-hidden">In review <\/span>[\s\S]{0,200}?Worked for days/,
    );
    expect(legend).toContain(
      '<dt class="sc-calendar-in-review"><span class="sc-calendar-bar sc-calendar-bar-begins sc-calendar-bar-ends sc-category-gray sc-calendar-in-review"></span></dt><dd>In review</dd>',
    );
    expect(html).toContain("sc-calendar-bar sc-category-blue sc-calendar-bar-begins");
    expect(html).toContain("Worked for days");
    // What is done reads as what was, on the days it was worked.
    expect(html).toMatch(
      /class="sc-calendar-bar[^"]*sc-calendar-over"[^>]*>[\s\S]{0,400}?Finished/,
    );
    expect(html).not.toContain("Not begun");
    // No due day, so none is late; and the month is not empty.
    expect(html).not.toContain("sc-calendar-late");
    expect(html).not.toContain("Nothing is due this month");
    // The month after holds none of them: nothing is laid past today.
    const after = drawn(
      <Calendar
        tasks={all}
        month="2026-12"
        today={TODAY}
        weekStart="monday"
        taskHref={taskHref}
        monthHref={(month) => month}
      />,
    );
    expect(after).toContain("Nothing is due this month");
  });
});

describe("the roadmap as months (ADR-0026)", () => {
  const ids = (n: number) => `0199c4d8-0000-7000-8000-0000000000${n}`;

  it("shows a day's first tasks and the way to the rest, so that a busy week stays as tall as the others", () => {
    const due = (n: number) =>
      aTask({
        id: `0199c4d8-0000-7000-8000-0000000004${String(n).padStart(2, "0")}`,
        number: 40 + n,
        title: `Due ${n}`,
        dueOn: "2026-11-12",
      });
    const html = drawn(
      <Calendar
        tasks={[1, 2, 3, 4, 5, 6].map(due)}
        month="2026-11"
        today={TODAY}
        taskHref={taskHref}
        monthHref={() => "#"}
      />,
    );
    expect(html.split('sc-calendar-task-title">Due ').length - 1).toBe(3);
    expect(html).toContain('class="sc-calendar-more" aria-expanded="false">3 more</button>');
    // One more than the day shows is shown whole: a button would take the room of the task.
    const four = drawn(
      <Calendar
        tasks={[1, 2, 3, 4].map(due)}
        month="2026-11"
        today={TODAY}
        taskHref={taskHref}
        monthHref={() => "#"}
      />,
    );
    expect(four.split('sc-calendar-task-title">Due ').length - 1).toBe(4);
    expect(four).not.toContain("sc-calendar-more");
  });

  it("marks the target day of a goal on the calendar when told where its page is", () => {
    const html = drawn(
      <Calendar
        tasks={[]}
        month="2026-11"
        today={TODAY}
        goals={[
          aGoal(),
          aGoal({ id: ids(31), title: "Let go", state: "dropped", dueOn: "2026-11-20" }),
        ]}
        taskHref={taskHref}
        goalHref={(item) => `/projects/web/roadmap/${item.id}`}
        monthHref={(month) => `/projects/web/calendar?month=${month}`}
      />,
    );
    expect(html).toContain("sc-calendar-goal");
    expect(html).toContain(`href="/projects/web/roadmap/${aGoal().id}"`);
    expect(html).toContain("Ship v1 &lt;b&gt;now&lt;/b&gt;");
    expect(html).not.toContain("Let go");
    // The mark is the pack's flag (ADR-0274), and the legend says what it is, which a phone's
    // month draws without the goal's title.
    expect(html).toMatch(/<svg class="sc-icon sc-icon-xs sc-calendar-flag"[^>]*aria-hidden="true"/);
    expect(html).toMatch(
      /class="sc-calendar-legend" aria-label="Legend">[\s\S]*?<dt><svg class="sc-icon sc-icon-xs sc-calendar-flag"[\s\S]*?<\/svg><\/dt><dd>A goal&#x27;s target day<\/dd>/,
    );
    const unmarked = drawn(
      <Calendar
        tasks={[]}
        month="2026-11"
        today={TODAY}
        goals={[aGoal()]}
        taskHref={taskHref}
        monthHref={(month) => `/projects/web/calendar?month=${month}`}
      />,
    );
    expect(unmarked).not.toContain("sc-calendar-goal");
    expect(unmarked).not.toContain("sc-calendar-flag");
    // A month whose days hold no goal's target day says nothing of the mark.
    const later = drawn(
      <Calendar
        tasks={[]}
        month="2027-03"
        today={TODAY}
        goals={[aGoal()]}
        taskHref={taskHref}
        goalHref={(item) => `/projects/web/roadmap/${item.id}`}
        monthHref={(month) => `/projects/web/calendar?month=${month}`}
      />,
    );
    expect(later).not.toContain("sc-calendar-flag");
  });

  it("keeps a goal's row in every day of its week, so that a bar lies level under the goals", () => {
    // A goal on a Sunday and a task across that week: the bar's pieces on the other days would
    // lie a row higher than the first, and the title running along it would cross what is there.
    const html = drawn(
      <Calendar
        tasks={[aTask({ startsOn: "2026-11-15", dueOn: "2026-11-18", title: "Across" })]}
        month="2026-11"
        today={TODAY}
        goals={[aGoal(), aGoal({ id: ids(32), title: "Second", dueOn: "2026-11-15" })]}
        taskHref={taskHref}
        goalHref={(item) => `/projects/web/roadmap/${item.id}`}
        monthHref={(month) => `/projects/web/calendar?month=${month}`}
        weekStart="sunday"
      />,
    );
    // Two goals on the 15th: the six other days of that week keep two rows each, and no other week any.
    expect(html.match(/sc-calendar-goal sc-calendar-goal-held/g)).toHaveLength(12);
    const weeks = html.split("<tr>").filter((row) => row.includes("sc-calendar-cell"));
    const held = weeks.filter((row) => row.includes("sc-calendar-goal-held"));
    expect(held).toHaveLength(1);
    expect(held[0]).toContain("Across");
    // In every day of that week the bar comes after the rows for goals, real or kept.
    for (const cell of (held[0] ?? "").split("<td").slice(1, 5)) {
      expect(cell.indexOf("sc-calendar-bar")).toBeGreaterThan(cell.lastIndexOf("sc-calendar-goal"));
    }
    // A kept row is nothing to read or to follow.
    expect(html).toMatch(
      /<span class="sc-calendar-goal sc-calendar-goal-held" aria-hidden="true">/,
    );
  });
});

describe("the workers of a task, and what a form finds by searching (ADR-0037)", () => {
  it("counts a task for each of its workers in who has what", () => {
    const rows = workloadOf(
      [aTask({ workers: [ALICE, BOB] }), aTask({ id: idOf(11), workers: [] })],
      TODAY,
    );
    expect(rows.map((row) => [row.person?.login ?? null, row.open])).toEqual([
      ["alice", 1],
      ["bob", 1],
      [null, 1],
    ]);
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

  it("names who judges in the item under the pointer", () => {
    const tip = (item: RestTask) =>
      drawn(<TaskTip task={item} place={{ side: "above", shift: 0 }} />);
    expect(tip(named)).toMatch(/<dt>Reviewer<\/dt><dd>[\s\S]*?Rhea/);
    expect(tip(waiting)).toMatch(/<dt>Reviewer<\/dt><dd>[\s\S]*?Alice Example/);
    expect(tip(worked)).not.toContain("Reviewer");
  });

  it("counts what is up for review for whoever judges it, who has a row for that alone", () => {
    const reviewed = { ...named, state: "in_review" as const };
    const rows = workloadOf([worked, reviewed, waiting], TODAY);
    expect(rows.map((row) => [row.person?.login, row.open, row.toReview])).toEqual([
      ["alice", 0, 1],
      ["bob", 3, 0],
      ["rhea", 0, 1],
    ]);
    // Named and not up for review yet, a task waits for nobody's verdict.
    expect(workloadOf(all, TODAY).map((row) => [row.person?.login, row.toReview])).toEqual([
      ["alice", 1],
      ["bob", 0],
    ]);
    const html = drawn(<Workload tasks={[reviewed]} today={TODAY} />);
    expect(html).toContain('<th scope="col">To review</th>');
    expect(html).toMatch(
      /Rhea[\s\S]*?<td>0<\/td><td>0<\/td><td[^>]*>0<\/td><td[^>]*>0<\/td><td>1<\/td>/,
    );
  });

  it("marks on a calendar what is shown for its review, and says what the mark means", () => {
    const calendar = (reviewOf?: (item: RestTask) => boolean) =>
      drawn(
        <Calendar
          tasks={[named, waiting]}
          month="2026-10"
          today={TODAY}
          taskHref={taskHref}
          monthHref={(month) => month}
          reviewOf={reviewOf}
        />,
      );
    const html = calendar((item) => item.id === named.id);
    expect(html).toMatch(
      /sc-calendar-stamp[^>]*>[\s\S]*?<span class="sc-calendar-task-title">Named</,
    );
    // The item says so by a class too, with its category's: a phone's month draws a dot per task,
    // and this one is its stamp in the dot's place, in the dot's colour (ADR-0274).
    expect(
      html.match(/class="sc-calendar-task sc-calendar-review sc-category-[a-z]+"/g),
    ).toHaveLength(1);
    // The legend's line is the stamp, as the items wear it at every width.
    expect(html).toMatch(
      /class="sc-calendar-legend" aria-label="Legend">[\s\S]*?sc-calendar-stamp[\s\S]*?<\/svg><\/dt><dd>As reviewer<\/dd>/,
    );
    expect(html).not.toContain("sc-calendar-dot sc-calendar-review");
    expect(count(html, "sc-calendar-stamp")).toBe(2);
    // A bar across days wears the stamp before its title once, and again on each day after, for
    // a phone, where each day of it is a mark of its own.
    const across = aTask({
      id: idOf(177),
      number: 77,
      title: "Across",
      startsOn: "2026-10-20",
      dueOn: "2026-10-22",
    });
    const barred = drawn(
      <Calendar
        tasks={[across]}
        month="2026-10"
        today={TODAY}
        taskHref={taskHref}
        monthHref={(month) => month}
        reviewOf={(item) => item.id === across.id}
      />,
    );
    expect(count(barred, "sc-calendar-stamp-again")).toBe(2);
    expect(count(barred, 'aria-label="As reviewer"')).toBe(1);
    // Nothing is said of a mark nothing carries, nor where the calendar is narrowed to nobody:
    // the legend says only that a task up for review is open (ADR-0276).
    for (const html of [calendar(() => false), calendar()]) {
      expect(html).not.toContain("sc-calendar-stamp");
      expect(html).not.toContain("sc-calendar-review");
      expect(html).toMatch(/class="sc-calendar-legend" aria-label="Legend"><div><dt[^>]*>/);
      expect(count(html, "<dd>")).toBe(1);
      expect(html).toContain("<dd>In review</dd>");
    }
    // Nor of a mark the month shown does not hold: the task is reviewed in another month.
    const later = drawn(
      <Calendar
        tasks={[named, waiting]}
        month="2027-03"
        today={TODAY}
        taskHref={taskHref}
        monthHref={(month) => month}
        reviewOf={(item) => item.id === named.id}
      />,
    );
    expect(later).not.toContain("sc-calendar-review");
    expect(later).not.toContain("sc-calendar-legend");
  });

  it("says by a mark's fill whose turn a task up for review is (ADR-0276)", () => {
    const month = (tasks: RestTask[], reviewOf: (item: RestTask) => boolean) =>
      drawn(
        <Calendar
          tasks={tasks}
          month="2026-10"
          today={TODAY}
          taskHref={taskHref}
          monthHref={(month) => month}
          reviewOf={reviewOf}
        />,
      );
    // Its judge's to give the verdict now: the stamp is inked, a reader who does not see it is
    // told so, and the legend has a line for it after the stamp's.
    const judged = month([named, waiting], () => true);
    expect(judged).toMatch(
      /class="sc-calendar-task sc-calendar-review sc-category-[a-z]+ sc-calendar-in-review"[^>]*>[\s\S]*?aria-label="To review now"[\s\S]*?Waiting/,
    );
    expect(judged).toMatch(/aria-label="As reviewer"[\s\S]*?Named/);
    expect(count(judged, 'aria-label="To review now"')).toBe(1);
    expect(judged).toMatch(
      /<dd>As reviewer<\/dd><\/div><div><dt class="sc-calendar-review sc-calendar-in-review"><svg[\s\S]*?sc-calendar-stamp[\s\S]*?<\/dt><dd>To review now<\/dd>/,
    );
    expect(judged).not.toContain("<dd>In review</dd>");
    // The stamp stands in the dot's place, before who works on the task (ADR-0282).
    expect(judged).toMatch(
      /<span class="sc-calendar-dot[^"]*"><\/span><svg[^>]*class="[^"]*sc-calendar-stamp"[\s\S]*?<\/svg><[^>]*class="sc-workers/,
    );
    // Where every stamp shown is inked, as the stamp of an owner who judges and does not work
    // on a task is, the legend has no line for a stamp it does not draw.
    const inkedOnly = month([waiting], () => true);
    expect(inkedOnly).toContain("<dd>To review now</dd>");
    expect(inkedOnly).not.toContain("<dd>As reviewer</dd>");
    // Off its workers' hands: the dot is open, says so in words that are not seen, and the
    // legend says what an open dot is; a task not up for review keeps its dot, says nothing
    // more, and nothing inked is told of.
    const worked = month([named, waiting], () => false);
    expect(worked).toMatch(
      /class="sc-calendar-task sc-calendar-in-review"[^>]*><span class="sc-calendar-dot[^"]*"><\/span><span class="sc-visually-hidden">In review <\/span>[\s\S]*?Waiting/,
    );
    expect(count(worked, "sc-visually-hidden")).toBe(1);
    expect(worked).toMatch(/class="sc-calendar-task"[^>]*><span class="sc-calendar-dot/);
    expect(worked).toContain(
      '<dt class="sc-calendar-in-review"><span class="sc-calendar-dot sc-category-gray"></span></dt><dd>In review</dd>',
    );
    expect(worked).not.toContain("To review now");
    // Before its review, a task the member judges wears the stamp as it did, not inked.
    const before = month([named], () => true);
    expect(before).not.toContain("sc-calendar-in-review");
    expect(before).not.toContain("To review now");
    expect(before).not.toContain("sc-visually-hidden");
  });
});
