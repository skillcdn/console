import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawer, drawn, drawnIn, nothing, taskHref } from "../testing/drawing.js";
import {
  ALICE,
  aDecision,
  aGoal,
  anEvent,
  aTask,
  BOB,
  ENGINEERING,
  idOf,
  person,
  TODAY,
} from "../testing/fixtures.js";
import { TaskView } from "./task-view.js";
import { Workers } from "./ui.js";
import { VerdictForm, verdictToGive } from "./verdict.js";

const drawTask = drawer(TaskView, {
  people: [ALICE, BOB],
  tasks: [],
  decisions: [],
  taskHref,
  onChange: nothing,
  onMove: nothing,
  onRaiseDecision: nothing,
  onAnswer: nothing,
});

describe("one task", () => {
  it("shows what it is, who it is on, its decisions and its parts", () => {
    const parent = aTask({ id: idOf(12), number: 1, title: "Launch" });
    const child = aTask({ id: idOf(13), number: 9, title: "Draft it", parentId: parent.id });
    const html = drawTask({
      task: aTask({
        parentId: parent.id,
        body: "# Plan\n\nSee <https://example.com>.",
        links: [{ url: "https://github.com/acme/app/pull/1", label: "PR" }],
      }),
      tasks: [
        parent,
        child,
        aTask({ id: idOf(14), number: 10, title: "A part", parentId: idOf(10) }),
      ],
      decisions: [aDecision()],
      history: [
        anEvent({
          id: 3,
          kind: "task.moved",
          actor: BOB,
          agent: "Claude Code",
          taskId: idOf(10),
          data: { number: 7, title: "Ship", from: "ready", to: "in_progress" },
        }),
      ],
    });
    expect(html).toContain("Part of");
    // The facts stand beside the text, in a column of their own.
    expect(html).toContain('<aside class="sc-task-aside" aria-label="At a glance">');
    // Everything that happened to it, with the agent a person acted through.
    expect(html).toContain('aria-label="What happened"');
    expect(html).toContain("moved #7 Ship from Ready to In progress");
    expect(html).toContain("as Claude Code");
    expect(html).toContain("#1");
    expect(html).toContain("<h1>Plan</h1>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("PR");
    expect(html).toContain("Which one?");
    expect(html).toContain("A part");
    expect(html).toContain("alice");
    expect(html).toContain("bob");
  });

  it("opens the form the page says, each at an address of its own", () => {
    const render = (form: "edit" | "ask" | undefined) =>
      drawTask({
        task: aTask(),
        tasks: [aTask()],
        form,
        formHref: (wanted) => `/projects/web/tasks/7?${wanted}`,
        onCancel: nothing,
      });
    const plain = render(undefined);
    expect(plain).toContain('href="/projects/web/tasks/7?edit"');
    expect(plain).toContain('href="/projects/web/tasks/7?ask"');
    // The ways to the forms stand in the task's head, beside its title, not at the foot of its facts.
    const head = plain.slice(
      plain.indexOf('<header class="sc-task-header">'),
      plain.indexOf("</header>"),
    );
    expect(head).toContain('<div class="sc-task-heading">');
    expect(head).toContain('<div class="sc-task-actions">');
    expect(plain.slice(plain.indexOf("<aside"))).not.toContain("sc-task-actions");
    expect(plain).not.toContain('aria-label="Raise a decision"');
    const asking = render("ask");
    expect(asking).toContain('aria-label="Raise a decision"');
    expect(asking).toContain("Cancel");
    const editing = render("edit");
    expect(editing).toContain("<form");
    expect(editing).not.toContain('href="/projects/web/tasks/7?edit"');
  });
});

describe("the plan of a task", () => {
  it("stands on its page where it has one", () => {
    const view = drawTask({
      task: aTask({
        category: ENGINEERING,
        goalId: aGoal().id,
        startsOn: "2026-10-20",
        dueOn: "2026-10-24",
        startedAt: "2026-10-21T09:00:00.000Z",
      }),
      tasks: [aTask()],
      goals: [aGoal()],
      goalHref: (id) => `/projects/web/roadmap/${id}`,
      today: TODAY,
    });
    expect(view).toContain("Oct 20 to Oct 24");
    expect(view).toContain(`href="/projects/web/roadmap/${aGoal().id}"`);
    expect(view).toContain("Ship v1");
    expect(view).toContain("Started");
    expect(view).not.toContain("<dt>Done</dt>");
    const bare = drawTask({ task: aTask(), tasks: [aTask()] });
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
      drawTask({
        task: aTask(overrides),
        tasks: [],
        formHref: (wanted) => `/projects/web/tasks/7?${wanted}`,
        onCancel: nothing,
        ...handlers,
      });
    const both = { onArchive: nothing, onRestore: nothing };
    // Any task not put away is put away, open or not (ADR-0030); only one put away is brought back.
    const open = render({ state: "in_progress" }, both);
    expect(open).toContain(">Put away</button>");
    expect(open).not.toContain(">Bring back</button>");
    const done = render({ state: "done", doneAt: "2026-10-10T10:00:00.000Z" }, both);
    expect(done).toContain(">Put away</button>");
    expect(done).not.toContain(">Bring back</button>");
    expect(done).not.toContain('sc-badge sc-badge-neutral">Put away<');
    const archived = render({ state: "dropped", archivedAt: "2026-10-12T10:00:00.000Z" }, both);
    expect(archived).toContain('class="sc-badge sc-badge-neutral">Put away</span>');
    expect(archived).toContain("<dt>Put away</dt>");
    expect(archived).toContain(">Bring back</button>");
    expect(archived).not.toContain(">Put away</button>");
    const readOnly = render({ state: "done", archivedAt: "2026-10-12T10:00:00.000Z" });
    expect(readOnly).not.toContain(">Bring back</button>");
    expect(readOnly).not.toContain(">Put away</button>");
  });
});

describe("who a task's page names", () => {
  it("names the agent it was written through (ADR-0056)", () => {
    const through = drawTask({ task: aTask({ agent: "Codex on the desk" }) });
    expect(through).toContain("<dt>Written through</dt>");
    expect(through).toContain("Codex");
    expect(drawTask({ task: aTask() })).not.toContain("Written through");
  });

  it("names who judges a task on its page where a reviewer is named, after its owner (ADR-0215)", () => {
    const taskView = (reviewer: typeof BOB | null) =>
      drawTask({ task: aTask({ reviewer }), history: [] });
    const named = taskView(BOB);
    expect(named).toContain("<dt>Reviewer</dt>");
    expect(named.indexOf("<dt>Owner</dt>")).toBeLessThan(named.indexOf("<dt>Reviewer</dt>"));
    expect(named.indexOf("<dt>Reviewer</dt>")).toBeLessThan(named.indexOf("<dt>Workers</dt>"));
    // Its owner judges where nobody is named, and the page says so in words, the owner standing
    // a row above (ADR-0253).
    expect(taskView(null)).toContain(
      '<dt>Reviewer</dt><dd><span class="sc-muted">The owner</span></dd>',
    );
  });
});

describe("the workers of a task, and what a form finds by searching (ADR-0037)", () => {
  const carol = person({ id: idOf(3), login: "carol", name: "Carol" });
  const dave = person({ id: idOf(4), login: "dave" });
  const view = (item: RestTask) => drawTask({ task: item });

  it("shows the workers as pictures side by side with a count of the rest, and names them on the task", () => {
    const crew = drawn(<Workers workers={[ALICE, BOB, carol, dave]} />);
    expect(crew.match(/class="sc-avatar/g)).toHaveLength(3);
    expect(crew).toContain("+1");
    expect(crew).toContain('title="Alice Example, bob, Carol, dave"');
    expect(drawn(<Workers workers={[]} />)).toBe("");
    const crewed = view(aTask({ workers: [ALICE, carol] }));
    expect(crewed).toContain("<dt>Workers</dt>");
    expect(crewed).toContain("Alice Example");
    expect(crewed).toContain("Carol");
    expect(view(aTask({ workers: [] }))).toContain("Nobody");
  });
});

describe("who judges a task, and its verdict, on a page (ADR-0215, ADR-0219)", () => {
  const view = (item: RestTask, onVerdict?: (() => Promise<unknown>) | undefined) =>
    drawTask({ task: item, history: [], onComment: nothing, onVerdict });

  it("sends a verdict with its words, and none where a task would go back without a word", () => {
    expect(verdictToGive("pass", "")).toEqual({ verdict: "pass" });
    expect(verdictToGive("pass", "  \n ")).toEqual({ verdict: "pass" });
    expect(verdictToGive("pass", "Well done.")).toEqual({ verdict: "pass", words: "Well done." });
    expect(verdictToGive("back", "The totals are off.")).toEqual({
      verdict: "back",
      words: "The totals are off.",
    });
    // A task sent back says what is wanted: refused on the page, before the console is asked.
    expect(verdictToGive("back", "")).toBeUndefined();
    expect(verdictToGive("back", " \n\t")).toBeUndefined();
  });

  it("gives the verdict on a task that is up for review, in one act, after the discussion", () => {
    const given = async () => undefined;
    const html = view(aTask({ state: "in_review" }), given);
    expect(html).toContain('<section class="sc-task-section" aria-label="Review">');
    // The words have a label of their own, and what a verdict asks of them is read before a press.
    const box =
      /<label class="sc-field-label" for="([^"]+)">Comment<\/label><textarea([^>]*)>/.exec(html);
    expect(box).not.toBeNull();
    expect(box?.[2]).toContain(`id="${box?.[1]}"`);
    const hint = /<p id="([^"]+)" class="sc-field-hint">Requesting changes needs a comment/.exec(
      html,
    )?.[1];
    expect(hint).toBeDefined();
    expect(box?.[2]).toContain(`aria-describedby="${hint}"`);
    // At the right, the approval last; a request for changes waits for its words, and says why.
    expect(html).toMatch(
      new RegExp(
        `<div class="sc-form-actions sc-verdict-actions"><button disabled="" aria-describedby="${hint}" type="button" class="sc-button sc-button-secondary">Request changes</button><button type="submit" class="sc-button sc-button-primary">Approve</button></div>`,
      ),
    );
    // Nothing is said to be wrong before anything was pressed.
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("aria-invalid");
    expect(html.indexOf('aria-label="Review"')).toBeGreaterThan(
      html.indexOf('aria-label="Discussion"'),
    );
    const korean = drawnIn(KOREAN, <VerdictForm onVerdict={given} />);
    expect(korean).toContain('aria-label="검토"');
    expect(korean).toContain(">의견</label>");
    expect(korean).toContain(">승인</button>");
    expect(korean).toContain(">수정 요청</button>");
    // While a change of the page's is under way, neither is pressed, nor the words changed.
    const busy = drawn(<VerdictForm onVerdict={given} busy />);
    expect(busy.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
    expect(busy).toMatch(/<textarea[^>]*disabled=""/);
  });

  it("shows nothing of a verdict where the task is not up for review, or the page gives none", () => {
    const given = async () => undefined;
    for (const state of ["idea", "ready", "in_progress", "done", "dropped"] as const) {
      expect(view(aTask({ state }), given)).not.toContain("Request changes");
    }
    // Whoever may not change the task's state is handed no way to: the page leaves it out.
    const read = view(aTask({ state: "in_review" }));
    expect(read).not.toContain('aria-label="Review"');
    expect(read).not.toContain("Request changes");
    // Out of review with nothing written in it, the verdict's place holds nothing at all.
    expect(drawn(<VerdictForm onVerdict={given} inReview={false} />)).toBe("");
  });

  it("reads the task's state where it may not be changed here, as in an archived project", () => {
    const html = drawTask({ onMove: undefined, task: aTask({ state: "in_review" }) });
    expect(html).not.toContain("<select");
    expect(html).toMatch(/<dt>State<\/dt><dd>In review<\/dd>/);
    expect(html).not.toContain('aria-label="Write a comment"');
  });
});
