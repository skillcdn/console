import { describe, expect, it } from "vitest";
import { addDays, deviceLanguage, firstDayOfWeek, weekOf } from "../dates.js";
import { KOREAN } from "../i18n/index.js";
import { count, drawn, drawnIn, taskHref } from "../testing/drawing.js";
import {
  aDecision,
  aProjectRef,
  aTask,
  ENGINEERING,
  idOf,
  person,
  TODAY,
} from "../testing/fixtures.js";
import { Week } from "./calendar.js";
import { WorkList, type WorkListProps } from "./work.js";

/** A plate with nothing on it: what a test puts on one stands beside it. */
const EMPTY_PLATE = { tasks: [], closed: [], reviews: [], reviewing: [] };

describe("a person's work", () => {
  it("groups what is on the plate by when it is due, names the project, and lists the decisions waiting", () => {
    const work: WorkListProps["work"] = {
      ...EMPTY_PLATE,
      tasks: [
        {
          project: {
            key: "web",
            name: "The web app",
            color: null,
            symbol: null,
            glyph: null,
            icon: null,
          },
          task: aTask({ dueOn: "2026-10-09", title: "Late" }),
        },
        {
          project: {
            key: "web",
            name: "The web app",
            color: null,
            symbol: null,
            glyph: null,
            icon: null,
          },
          task: aTask({
            id: idOf(11),
            dueOn: "2026-10-14",
            title: "Soon",
          }),
        },
        {
          project: {
            key: "docs",
            name: "The docs",
            color: "green",
            symbol: "D",
            glyph: null,
            icon: null,
          },
          task: aTask({
            id: idOf(12),
            dueOn: "2026-11-30",
            title: "Far",
          }),
        },
        {
          project: {
            key: "docs",
            name: "The docs",
            color: "green",
            symbol: "D",
            glyph: null,
            icon: null,
          },
          task: aTask({
            id: idOf(13),
            dueOn: null,
            title: "Someday",
          }),
        },
        {
          project: {
            key: "docs",
            name: "The docs",
            color: "green",
            symbol: "D",
            glyph: null,
            icon: null,
          },
          task: aTask({
            id: idOf(14),
            number: 9,
            dueOn: TODAY,
            title: "On the day",
          }),
        },
      ],
      closed: [
        {
          project: {
            key: "docs",
            name: "The docs",
            color: "green",
            symbol: "D",
            glyph: null,
            icon: null,
          },
          task: aTask({
            id: idOf(15),
            number: 10,
            dueOn: TODAY,
            title: "Done today",
            state: "done",
          }),
        },
      ],
      decisions: [
        {
          project: {
            key: "web",
            name: "The web app",
            color: null,
            symbol: null,
            glyph: null,
            icon: null,
          },
          decision: aDecision(),
        },
      ],
    };
    const html = drawn(
      <WorkList
        work={work}
        today={TODAY}
        taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
        decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
        weekHref={(day) => `/work?week=${day}`}
      />,
    );
    for (const section of ["Overdue", "Due this week", "Later", "No day set"]) {
      expect(html).toContain(`aria-label="${section}"`);
    }
    expect(html).toContain("The docs");
    expect(html).toContain("sc-mark-sm sc-category-green");
    expect(html).toContain('href="/projects/docs/tasks/7"');
    expect(html).toContain(`href="/projects/web/decisions/${aDecision().id}"`);
    expect(html).toContain("Which one?");
    // The week at the top: today's, with the project's mark before the task on its day.
    const first = weekOf(TODAY, firstDayOfWeek(deviceLanguage("en")))[0] ?? "";
    expect(html).toContain('aria-label="The week"');
    expect(html).toContain("sc-calendar-cell-today");
    expect(html).toContain(`href="/work?week=${addDays(first, -7)}"`);
    expect(html).toContain(`href="/work?week=${addDays(first, 7)}"`);
    expect(html).toMatch(
      /class="sc-calendar-task[^"]*"[^>]*><span class="sc-mark sc-mark-sm sc-category-green"[^>]*>D<\/span><span class="sc-calendar-task-title">On the day/,
    );
    // What was done is on the week, struck through as a project's calendar shows it, and in no list.
    expect(html).toMatch(
      /class="sc-calendar-task[^"]*sc-calendar-over[^"]*"[^>]*>[\s\S]{0,400}?Done today/,
    );
    expect(html.split("Done today").length - 1).toBe(1);
    expect(html).toContain('href="/projects/docs/tasks/10"');
    const quiet = drawn(
      <WorkList
        work={{ ...EMPTY_PLATE, decisions: [] }}
        today={TODAY}
        taskHref={() => "#"}
        decisionHref={() => "#"}
        weekHref={(day) => `/work?week=${day}`}
      />,
    );
    expect(quiet).toContain("No decision waits for your answer.");
    expect(quiet).toContain("Nothing is planned this week.");
    expect(quiet).not.toContain('aria-label="Overdue"');
    // Nothing open, but something closed this week: the week shows it, and the lists stay away.
    const onlyClosed = drawn(
      <WorkList
        work={{ ...EMPTY_PLATE, closed: work.closed, decisions: [] }}
        today={TODAY}
        taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
        decisionHref={() => "#"}
        weekHref={(day) => `/work?week=${day}`}
      />,
    );
    expect(onlyClosed).toContain("Done today");
    expect(onlyClosed).not.toContain("Nothing is planned this week.");
    expect(onlyClosed).not.toContain('aria-label="Due this week"');
    // Another person's plate carries no decisions, and says nothing of them.
    const theirs = drawn(
      <WorkList
        work={{ ...EMPTY_PLATE, tasks: work.tasks }}
        today={TODAY}
        taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
        decisionHref={() => "#"}
        weekHref={(day) => `/people/x/work?week=${day}`}
      />,
    );
    expect(theirs).toContain('aria-label="Overdue"');
    expect(theirs).not.toContain('aria-label="Decisions waiting for you"');
    expect(theirs).not.toContain("No decision waits for your answer.");
    expect(quiet).toContain('aria-label="Decisions waiting for you"');
  });

  it("shows one week on its own, the weeks around a step away, in the person's language", () => {
    const first = weekOf("2026-10-14", firstDayOfWeek(deviceLanguage("en")))[0] ?? "";
    const html = drawn(
      <Week
        tasks={[
          aTask({ dueOn: "2026-10-14", title: "On the day" }),
          aTask({
            id: idOf(11),
            number: 8,
            title: "Across",
            startsOn: "2026-10-13",
            dueOn: "2026-10-16",
            category: ENGINEERING,
          }),
          aTask({ id: idOf(12), number: 9, title: "Someday" }),
        ]}
        day="2026-10-14"
        today={TODAY}
        taskHref={taskHref}
        weekHref={(day) => `/work?week=${day}`}
        markOf={(item) => <span className="sc-mark">{item.number}</span>}
      />,
    );
    expect(html).toContain('aria-label="The week"');
    expect(html).toContain("Oct");
    expect(html).toContain("2026");
    expect(html).toContain(`href="/work?week=${addDays(first, -7)}"`);
    expect(html).toContain(`href="/work?week=${addDays(first, 7)}"`);
    expect(html).toContain(`href="/work?week=${TODAY}"`);
    expect(html).toContain("This week");
    expect(html).toContain("sc-calendar-bar sc-category-blue sc-calendar-bar-begins");
    expect(html).toContain("sc-calendar-bar-ends");
    expect(html).toContain('<span class="sc-mark">8</span>');
    expect(html).toContain("On the day");
    expect(html).not.toContain("sc-calendar-dot");
    // One person's week says nothing about who has the work: it is theirs.
    expect(html).not.toContain("sc-avatar");
    expect(html).not.toContain("Someday");
    expect(html).not.toContain("Nothing is planned");
    const korean = drawnIn(
      KOREAN,
      <Week tasks={[]} today={TODAY} taskHref={taskHref} weekHref={(day) => day} />,
    );
    expect(korean).toContain("이 주에 잡힌 작업이 없습니다.");
    expect(korean).toContain("sc-calendar-cell-today");
    expect(korean).toContain("10월");
  });
});

describe("a task with no day of its plan (ADR-0159)", () => {
  /** A moment of a day by this machine's clock, as the board keeps one. */
  const at = (day: string, hour = 10): string =>
    new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString();
  const web = aProjectRef();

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

  it("is on the week of a plate the same way, a person's and an agent account's, and still among what has no day set", () => {
    const closed = aTask({
      id: idOf(55),
      number: 25,
      title: "Finished today",
      state: "done",
      startedAt: at(TODAY, 9),
      doneAt: at(TODAY, 11),
    });
    const html = drawn(
      <WorkList
        work={{
          ...EMPTY_PLATE,
          tasks: [taken, waiting, untouched].map((one) => ({ project: web, task: one })),
          closed: [{ project: web, task: closed }],
        }}
        today={TODAY}
        weekStart="monday"
        taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
        decisionHref={() => "#"}
        weekHref={(day) => `/work?week=${day}`}
      />,
    );
    const week = html.slice(0, html.indexOf("sc-work-lists"));
    expect(week).toMatch(/class="sc-calendar-task"[^>]*>[\s\S]{0,400}?Taken at once/);
    expect(week).toContain("sc-calendar-bar sc-category-blue sc-calendar-bar-begins");
    expect(week).toContain("Worked for days");
    expect(week).toMatch(
      /class="sc-calendar-task[^"]*sc-calendar-over[^"]*"[^>]*>[\s\S]{0,400}?Finished today/,
    );
    expect(week).not.toContain("Not begun");
    expect(week).not.toContain("Nothing is planned this week.");
    // The plan is as it was: all three open tasks have no day set, and the list says so.
    const lists = html.slice(html.indexOf("sc-work-lists"));
    expect(lists).toContain('aria-label="No day set"');
    for (const title of ["Taken at once", "Worked for days", "Not begun"]) {
      expect(lists).toContain(title);
    }
    expect(lists).not.toContain("Finished today");
    // The week before today's holds what was worked then, and not what was begun since.
    const before = drawn(
      <Week
        tasks={[...all, closed]}
        day="2026-10-02"
        today={TODAY}
        weekStart="monday"
        taskHref={taskHref}
        weekHref={(day) => day}
      />,
    );
    expect(before).toContain("Finished last week");
    expect(before).not.toContain("Taken at once");
    expect(before).not.toContain("Worked for days");
  });
});

describe("who judges a task, and its verdict, on a page (ADR-0215, ADR-0219)", () => {
  it("lists what is up for the member's verdict on their plate, between the tasks and the decisions", () => {
    const web = aProjectRef();
    const docs = {
      key: "docs",
      name: "The docs",
      color: "green" as const,
      symbol: "D",
      glyph: null,
      icon: null,
    };
    const mine = { project: web, task: aTask({ dueOn: TODAY, title: "Mine to do" }) };
    const judged = {
      project: docs,
      task: aTask({
        id: idOf(16),
        number: 12,
        title: "Check the figures",
        state: "in_review",
      }),
    };
    const plate = (work: Partial<WorkListProps["work"]>) =>
      drawn(
        <WorkList
          work={{ ...EMPTY_PLATE, ...work }}
          today={TODAY}
          taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
          decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
          weekHref={(day) => `/work?week=${day}`}
        />,
      );
    const html = plate({ tasks: [mine], reviews: [judged], decisions: [] });
    expect(html).toContain(
      '<section class="sc-task-section" aria-label="Up for your review"><h2 class="sc-section-title">Up for your review <span class="sc-column-count">1</span></h2>',
    );
    // Each leads to its task, in its own project, where the verdict is given.
    expect(html).toMatch(
      /aria-label="Up for your review">[\s\S]*?<a class="sc-task-row-title" href="\/projects\/docs\/tasks\/12">[\s\S]*?Check the figures/,
    );
    expect(html).toMatch(/aria-label="Up for your review">[\s\S]*?The docs/);
    const at = (label: string) => html.indexOf(`aria-label="${label}"`);
    expect(at("Due this week")).toBeLessThan(at("Up for your review"));
    expect(at("Up for your review")).toBeLessThan(at("Decisions waiting for you"));
    // With no day of its own it is on no day of the week, which holds what has one (ADR-0253).
    expect(html.split("Check the figures").length - 1).toBe(1);
    // Nothing is said of it where there is none.
    expect(plate({ tasks: [mine] })).not.toContain("Up for your review");
    const korean = drawnIn(
      KOREAN,
      <WorkList
        work={{ ...EMPTY_PLATE, reviews: [judged] }}
        today={TODAY}
        taskHref={() => "#"}
        decisionHref={() => "#"}
        weekHref={() => "#"}
      />,
    );
    expect(korean).toContain('aria-label="내 검토를 기다리는 작업"');
  });
});

describe("who judges a task, on the pages (ADR-0253)", () => {
  const rhea = person({ id: idOf(3), login: "rhea", name: "Rhea" });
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
  const web = aProjectRef();

  it("shows on a member's week what they review, marked, beside what they work on", () => {
    const plate = (work: Partial<WorkListProps["work"]>, theirs?: boolean, week?: string) =>
      drawn(
        <WorkList
          work={{ ...EMPTY_PLATE, ...work }}
          today={TODAY}
          week={week}
          taskHref={(key, item) => `/projects/${key}/tasks/${item.number}`}
          decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
          weekHref={(day) => `/work?week=${day}`}
          theirs={theirs}
        />,
      );
    const mine = { project: web, task: aTask({ dueOn: TODAY, title: "Mine to do" }) };
    const plateful = {
      tasks: [mine],
      reviews: [{ project: web, task: waiting }],
      reviewing: [{ project: web, task: named }],
      decisions: [],
    };
    const html = plate(plateful);
    // Both are on the week on their day, each marked; the member's own work is not. The week
    // says under it what the mark means, as a month does.
    expect(count(html, 'class="sc-calendar-task sc-calendar-review')).toBe(2);
    expect(html).toMatch(/class="sc-calendar-legend" aria-label="Legend">[\s\S]*?<dd>As reviewer</);
    // The one up for review now is the member's to judge: its stamp is inked, and the legend
    // says so in a line of its own (ADR-0276).
    expect(count(html, 'class="sc-calendar-task sc-calendar-review sc-calendar-in-review"')).toBe(
      1,
    );
    expect(html).toMatch(/<dd>As reviewer<\/dd>[\s\S]*?<dd>To review now<\/dd>/);
    // Two on the days, and the legend's two: the stamp and the stamp inked.
    expect(count(html, "sc-calendar-stamp")).toBe(4);
    expect(count(html, '<span class="sc-calendar-task-title">Waiting<')).toBe(1);
    expect(count(html, '<span class="sc-calendar-task-title">Named<')).toBe(1);
    // What waits now is listed too; what is reviewed later is the week's alone.
    expect(html).toMatch(/aria-label="Up for your review">[\s\S]*?Waiting/);
    expect(count(html, "Named")).toBe(1);
    // A week that holds nothing marked says nothing of the mark: the legend is of what is shown.
    const another = plate(plateful, undefined, "2027-03-03");
    expect(another).not.toContain("sc-calendar-review");
    expect(another).not.toContain("sc-calendar-legend");
    // Every row there is the member's to judge, and names who works on it alone.
    expect(html).not.toContain("sc-workers-judge");
    // A task the member works on and judges is on the week once: while its verdict is theirs, as
    // that verdict, its stamp inked, and not open as work off their hands (ADR-0276).
    const both = plate({
      tasks: [{ project: web, task: waiting }],
      reviews: [{ project: web, task: waiting }],
    });
    expect(count(both, 'class="sc-calendar-task sc-calendar-review sc-calendar-in-review"')).toBe(
      1,
    );
    expect(both).toContain('aria-label="To review now"');
    expect(both).not.toContain("<dd>In review</dd>");
    // Its stamp is inked and no stamp is drawn plain: the legend says the one it draws.
    expect(both).toContain("<dd>To review now</dd>");
    expect(both).not.toContain("<dd>As reviewer</dd>");
    expect(count(both, '<span class="sc-calendar-task-title">Waiting<')).toBe(1);
    // Handed to its review and judged by someone else, it is off their hands: its project's mark
    // is open, says so unseen, and the legend draws an open mark, as the week does (ADR-0282).
    const handed = plate({ tasks: [{ project: web, task: waiting }] });
    expect(handed).toMatch(
      /class="sc-calendar-task sc-calendar-in-review"[^>]*><span class="sc-mark[^"]*"[\s\S]*?<\/span><span class="sc-visually-hidden">In review <\/span>/,
    );
    expect(handed).toContain(
      '<dt class="sc-calendar-in-review"><span class="sc-mark sc-mark-sm sc-category-gray"></span></dt><dd>In review</dd>',
    );
    expect(handed).not.toContain("sc-calendar-dot");
    // Once judged it is their work again, as before its review.
    const judged = plate({ tasks: [{ project: web, task: { ...waiting, state: "in_progress" } }] });
    expect(judged).not.toContain("sc-calendar-stamp");
    expect(judged).not.toContain("sc-calendar-legend");
    // On another member's plate, for whoever oversees them, the list is headed as theirs.
    const theirs = plate({ tasks: [], reviews: [{ project: web, task: waiting }] }, true);
    expect(theirs).toContain('aria-label="Up for their review"');
    expect(theirs).not.toContain("Up for your review");
    // The inked stamp's words read alike on their week and one's own (ADR-0282).
    expect(theirs).toContain('aria-label="To review now"');
    expect(theirs).toContain("<dd>To review now</dd>");
    expect(theirs).not.toMatch(/[Yy]our turn/);
  });
});
