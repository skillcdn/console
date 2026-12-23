import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { count, drawn, nothing, taskHref } from "../testing/drawing.js";
import { ALICE, aGoal, aTask, BOB, ENGINEERING, idOf, person, TODAY } from "../testing/fixtures.js";
import { TaskCard } from "./board.js";
import { TaskList } from "./task-list.js";
import { TaskView } from "./task-view.js";

describe("the schedule on the board", () => {
  it("lists tasks as rows with the project named when asked, and says the plan on a task's page", () => {
    const rows = drawn(
      <TaskList
        tasks={[aTask({ category: ENGINEERING, dueOn: "2026-10-09", openRuns: 1 })]}
        taskHref={taskHref}
        today={TODAY}
        showState
        projectOf={() => "The web app"}
      />,
    );
    expect(rows).toContain("The web app");
    expect(rows).toContain("Ready");
    expect(rows).toContain("2 days overdue");
    expect(rows).not.toContain("agent at work");
    // A long list shows a page at a time, and says how many more there are.
    const many = Array.from({ length: 60 }, (_, index) =>
      aTask({
        id: `0199c4d8-0000-7000-8000-0000000001${String(index).padStart(2, "0")}`,
        number: index + 100,
      }),
    );
    const paged = drawn(<TaskList tasks={many} taskHref={taskHref} />);
    expect(paged).toContain("#149");
    expect(paged).not.toContain("#150");
    expect(paged).toContain("Show 10 more of 10");
    const view = drawn(
      <TaskView
        task={aTask({
          category: ENGINEERING,
          goalId: aGoal().id,
          startsOn: "2026-10-20",
          dueOn: "2026-10-24",
          startedAt: "2026-10-21T09:00:00.000Z",
          doneAt: null,
          plugin: null,
          agent: null,
          reviewer: null,
          lastRunEndedAt: null,
          archivedAt: null,
        })}
        people={[ALICE, BOB]}
        tasks={[aTask()]}
        decisions={[]}
        goals={[aGoal()]}
        goalHref={(id) => `/projects/web/roadmap/${id}`}
        taskHref={taskHref}
        today={TODAY}
        onChange={nothing}
        onMove={nothing}
        onRaiseDecision={nothing}
        onAnswer={nothing}
      />,
    );
    expect(view).toContain("Oct 20 to Oct 24");
    expect(view).toContain(`href="/projects/web/roadmap/${aGoal().id}"`);
    expect(view).toContain("Ship v1");
    expect(view).toContain("Started");
    expect(view).not.toContain("<dt>Done</dt>");
    const bare = drawn(
      <TaskView
        task={aTask()}
        people={[ALICE, BOB]}
        tasks={[aTask()]}
        decisions={[]}
        taskHref={taskHref}
        onChange={nothing}
        onMove={nothing}
        onRaiseDecision={nothing}
        onAnswer={nothing}
      />,
    );
    expect(bare).not.toContain("<dt>Plan</dt>");
    expect(bare).not.toContain("<dt>Category</dt>");
  });
});

describe("the archive of the board (ADR-0029)", () => {
  it("offers to put a task away and to bring one back, and says on the task that it is put away", () => {
    const render = (
      overrides: Partial<RestTask>,
      handlers: { onArchive?: () => void; onRestore?: () => void } = {},
    ) =>
      drawn(
        <TaskView
          task={aTask(overrides)}
          people={[ALICE, BOB]}
          tasks={[]}
          decisions={[]}
          taskHref={taskHref}
          formHref={(wanted) => `/projects/web/tasks/7?${wanted}`}
          onCancel={nothing}
          onChange={nothing}
          onMove={nothing}
          onRaiseDecision={nothing}
          onAnswer={nothing}
          {...handlers}
        />,
      );
    const both = { onArchive: nothing, onRestore: nothing };
    // Any task not put away is put away, open or not (ADR-0030); only one put away is brought back.
    const open = render({ state: "in_progress" }, both);
    expect(open).toContain(">Put away</button>");
    expect(open).not.toContain(">Bring back</button>");
    const done = render({ state: "done", doneAt: "2026-10-10T10:00:00.000Z" }, both);
    expect(done).toContain(">Put away</button>");
    expect(done).not.toContain(">Bring back</button>");
    expect(done).not.toContain('sc-badge sc-badge-neutral">Put away<');
    const archived = render(
      {
        state: "dropped",
        archivedAt: "2026-10-12T10:00:00.000Z",
      },
      both,
    );
    expect(archived).toContain('class="sc-badge sc-badge-neutral">Put away</span>');
    expect(archived).toContain("<dt>Put away</dt>");
    expect(archived).toContain(">Bring back</button>");
    expect(archived).not.toContain(">Put away</button>");
    const readOnly = render({ state: "done", archivedAt: "2026-10-12T10:00:00.000Z" });
    expect(readOnly).not.toContain(">Bring back</button>");
    expect(readOnly).not.toContain(">Put away</button>");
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

  it("names the judge on a row, apart from the workers, and pictures the workers alone on a card", () => {
    const row = (item: RestTask) => drawn(<TaskList tasks={[item]} taskHref={() => "#"} />);
    expect(row(named)).toContain('<span class="sc-workers-judge" title="Reviewer: Rhea">');
    // The stamp says the name too: a screen reader hears no picture and no title.
    expect(row(named)).toContain('aria-label="Reviewer: Rhea"');
    // Up for review, a task names who it waits for, its owner where it names nobody.
    expect(row(waiting)).toContain('title="Reviewer: Alice Example"');
    expect(row(worked)).not.toContain("sc-workers-judge");
    // The workers come first, and the judge is no worker among them.
    expect(row(named).indexOf('class="sc-workers"')).toBeLessThan(
      row(named).indexOf("sc-workers-judge"),
    );
    // A card has room for who works on the task and no more: who judges is the row's to say.
    const card = (item: RestTask) => drawn(<TaskCard task={item} href="#" onOpen={nothing} />);
    expect(card(named)).toContain('class="sc-workers"');
    expect(card(named)).not.toContain("sc-workers-judge");
    expect(card(waiting)).not.toContain("sc-workers-judge");
    const rows = (judge?: boolean) =>
      drawn(<TaskList tasks={all} taskHref={() => "#"} judge={judge} />);
    expect(count(rows(), "sc-workers-judge")).toBe(2);
    // Not where every row is one member's to judge.
    expect(rows(false)).not.toContain("sc-workers-judge");
    expect(count(rows(false), 'class="sc-workers"')).toBe(3);
  });
});
