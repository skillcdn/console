import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { count, drawn, nothing, taskHref } from "../testing/drawing.js";
import { aTask, ENGINEERING, idOf, person, TODAY } from "../testing/fixtures.js";
import { TaskCard } from "./board.js";
import { TaskList } from "./task-list.js";

describe("the schedule on the board", () => {
  it("lists tasks as rows with the project named when asked, a page at a time", () => {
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
      aTask({ id: idOf(100 + index), number: index + 100 }),
    );
    const paged = drawn(<TaskList tasks={many} taskHref={taskHref} />);
    expect(paged).toContain("#149");
    expect(paged).not.toContain("#150");
    expect(paged).toContain("Show 10 more of 10");
  });
});

describe("who judges a task, on the pages (ADR-0253)", () => {
  const rhea = person({ id: idOf(3), login: "rhea", name: "Rhea" });
  // Alice owns all three and bob works on each: one names nobody, one names Rhea, and one names
  // nobody and is up for review, which its owner judges.
  const worked = aTask({ id: idOf(41), number: 41, title: "Worked", reviewer: null });
  const named = aTask({ id: idOf(42), number: 42, title: "Named", reviewer: rhea, dueOn: TODAY });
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
