import { describe, expect, it } from "vitest";
import { drawn, nothing, taskHref } from "../testing/drawing.js";
import {
  ALICE,
  aDecision,
  aGoal,
  aProjectRef,
  aTask,
  BOB,
  CAROL,
  idOf,
  TODAY,
} from "../testing/fixtures.js";
import { DecisionForm } from "./decision-form.js";
import { DecisionAddressForm, DecisionCard, DecisionList, DecisionLog } from "./decision-list.js";
import { GoalView } from "./goals.js";
import { decisionsPageOf, MyDecisions } from "./my-decisions.js";
import { TaskView } from "./task-view.js";

describe("decisions", () => {
  it("show the files put on a decision, pictures in place and the rest as links, and take files on the form (ADR-0055)", () => {
    const withFiles = aDecision({
      body: "The first: ![the first](first.png)",
      files: [
        {
          id: idOf(41),
          file: { name: "first.png", size: 12, contentType: "image/png", sha256: "a" },
        },
        {
          id: idOf(42),
          file: { name: "second.png", size: 12, contentType: "image/png", sha256: "b" },
        },
        {
          id: idOf(43),
          file: { name: "notes.txt", size: 2, contentType: "text/plain", sha256: "c" },
        },
      ],
    });
    const html = drawn(
      <DecisionCard decision={withFiles} fileHref={(id) => `/projects/web/files/${id}`} />,
    );
    // The picture the context names is shown where the text puts it, once; the second picture
    // and the notes follow the context, the picture small and the notes as a link.
    expect(html.split("files/0199c4d8-0000-7000-8000-000000000041").length).toBe(2);
    expect(html).toContain('<li class="sc-decision-picture">');
    // The thumbnail shows the picture's preview (ADR-0287); the picture opens large over the page.
    expect(html).toContain(
      'src="/projects/web/files/0199c4d8-0000-7000-8000-000000000042?preview=1024"',
    );
    expect(html).toContain('href="/projects/web/files/0199c4d8-0000-7000-8000-000000000043"');
    expect(html).toContain("notes.txt");
    expect(html).not.toContain('target="_blank"');
    // Without a way to read them, the files are named and not linked; a decision without files shows no files section.
    const unlinked = drawn(<DecisionCard decision={aDecision({ files: withFiles.files })} />);
    expect(unlinked).not.toContain("sc-picture-thumb");
    expect(unlinked).not.toContain("/files/");
    expect(unlinked).toContain("<span>notes.txt</span>");
    expect(drawn(<DecisionCard decision={aDecision()} />)).not.toContain("sc-decision-files");
    // The form takes files, chosen or pasted.
    const form = drawn(<DecisionForm onSubmit={nothing} />);
    expect(form).toContain("Add files");
    expect(form).toContain('type="file"');
  });

  it("say whom a decision is for, take whom to address one to, and list a person's own (ADR-0042)", () => {
    const forBob = aDecision({ decider: BOB });
    const card = drawn(<DecisionCard decision={forBob} />);
    expect(card).toContain("sc-decision-arrow");
    expect(card).toContain("asked by Alice Example, for bob");
    expect(card).toContain("Waiting for bob.");
    const ownCard = drawn(<DecisionCard decision={aDecision()} />);
    expect(ownCard).not.toContain("sc-decision-arrow");
    expect(ownCard).toContain("Waiting for Alice Example.");
    // Several people (ADR-0057): each shown, each waited for.
    const forBoth = drawn(
      <DecisionCard decision={aDecision({ decider: BOB, deciders: [BOB, CAROL] })} />,
    );
    expect(forBoth).toContain("asked by Alice Example, for bob, carol");
    expect(forBoth).toContain("Waiting for bob, carol.");
    expect(forBoth.match(/sc-person-login/g)?.length).toBeGreaterThanOrEqual(3);
    const form = drawn(<DecisionForm deciders={[ALICE, BOB]} me={ALICE} onSubmit={nothing} />);
    expect(form).toContain("Who decides");
    expect(form).toContain("(you)");
    expect(form).toContain("Add a person");
    // The question and what it holds first; who answers it and the options under a title. Where
    // nobody is named, a task's page's form, the options stand with the rest, untitled.
    expect(form).toMatch(
      /Files[\s\S]*<h2 class="sc-section-title">The answer<\/h2>[\s\S]*Who decides[\s\S]*Options/,
    );
    const untitled = drawn(<DecisionForm onSubmit={nothing} />);
    expect(untitled).not.toContain("sc-section-title");
    expect(untitled.indexOf("Files")).toBeLessThan(untitled.indexOf("Options"));
    expect(drawn(<DecisionForm onSubmit={nothing} />)).not.toContain("Who decides");
    // Addressed anew (ADR-0096): the way stands beside the answer while the decision waits, and
    // beside the word that it waits where it is not answered here; never on a record, never on
    // a plugin's decision, never where the page gives none.
    const addressing = { people: [ALICE, BOB, CAROL], me: ALICE, onAddress: nothing };
    const waiting = aDecision({ decider: BOB, deciders: [BOB] });
    const offered = drawn(
      <DecisionCard decision={waiting} onAnswer={nothing} addressing={addressing} />,
    );
    expect(offered).toContain("Change who decides");
    expect(offered).toContain(">Answer<");
    expect(drawn(<DecisionCard decision={waiting} addressing={addressing} />)).toContain(
      "Change who decides",
    );
    expect(drawn(<DecisionCard decision={waiting} onAnswer={nothing} />)).not.toContain(
      "Change who decides",
    );
    expect(
      drawn(<DecisionCard decision={aDecision({ plugin: "leave" })} addressing={addressing} />),
    ).not.toContain("Change who decides");
    const record = aDecision({
      answer: { option: "1", note: null, by: ALICE, at: "2026-10-20T09:00:00.000Z", agent: null },
    });
    expect(drawn(<DecisionCard decision={record} addressing={addressing} />)).not.toContain(
      "Change who decides",
    );
    // The form opens on those it is for, with nothing to save until someone is changed.
    const opened = drawn(
      <DecisionAddressForm
        decision={aDecision({ decider: BOB, deciders: [BOB, CAROL] })}
        addressing={addressing}
        busy={false}
        onDone={nothing}
      />,
    );
    expect(opened).toContain("Who decides");
    expect(opened).toContain("Remove: bob");
    expect(opened).toContain("Remove: carol");
    expect(opened).toContain("Whoever you name finds it among their decisions");
    expect(opened).toContain('<button disabled="" type="submit"');
    const web = aProjectRef();
    const mine = drawn(
      <MyDecisions
        addressed={{
          items: [{ project: web, decision: aDecision() }],
          more: true,
          rest: 45,
          onMore: nothing,
        }}
        raised={{
          items: [
            {
              project: web,
              decision: aDecision({ id: idOf(23), decider: BOB }),
            },
          ],
        }}
        record={{
          items: [
            {
              project: web,
              decision: aDecision({
                id: idOf(22),
                answer: {
                  option: "2",
                  note: null,
                  by: BOB,
                  at: "2026-10-10T10:00:00.000Z",
                  agent: null,
                },
              }),
            },
          ],
        }}
        decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
        onAnswer={nothing}
      />,
    );
    expect(mine).toContain("Waiting for you");
    expect(mine).toContain("Asked of others");
    expect(mine).toContain("The record");
    expect(mine).toContain("The second");
    // A decision waiting for the person is answered here; one asked of someone else says whom it waits for.
    expect(mine).toContain('role="radiogroup"');
    expect(mine).toContain("Waiting for bob.");
    // The way to more says how many are left and how many a press reads (ADR-0275).
    expect(mine).toContain("Show 20 more of 45");
    expect(mine).toContain("/projects/web/decisions/0199c4d8-0000-7000-8000-000000000022");
    expect(mine).toContain("/projects/web/decisions/0199c4d8-0000-7000-8000-000000000023");
    expect(mine).toContain("in The web app");
    // Every row names who asked and who answers, the one before the arrow, the other after.
    // One arrow per decision asked of someone else; none where the asker answers.
    expect(mine.match(/sc-decision-arrow/g)?.length).toBe(1);
    expect(mine).toContain("asked by Alice Example, for bob");
    const empty = drawn(
      <MyDecisions
        addressed={{ items: [] }}
        raised={{ items: [] }}
        record={{ items: [] }}
        decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
      />,
    );
    expect(empty).toContain("Nothing waits for your answer.");
    expect(empty).toContain("You have asked nothing of others.");
    expect(empty).toContain("Nothing answered yet.");
    // As the page holds a page: where how many are left is not known, the press still reads on,
    // as "Show more"; where none are left, there is none.
    const page = (rest: number | undefined) =>
      drawn(
        <MyDecisions
          addressed={decisionsPageOf({
            items: [{ project: web, decision: aDecision() }],
            rest,
            onMore: nothing,
          })}
          raised={{ items: [] }}
          record={{ items: [] }}
          decisionHref={(key, id) => `/projects/${key}/decisions/${id}`}
        />,
      );
    expect(page(undefined)).toContain(">Show more<");
    expect(page(45)).toContain("Show 20 more of 45");
    expect(page(0)).not.toContain("Show");
  });

  it("name the agent an answer and what followed came through, and the one a goal or a task was written through (ADR-0056)", () => {
    const through = aDecision({
      id: idOf(22),
      answer: {
        option: "1",
        note: null,
        by: BOB,
        at: "2026-10-09T12:00:00.000Z",
        agent: "Claude Code on the laptop",
      },
      outcome: "We did.",
      outcomeBy: ALICE,
      outcomeAgent: "Codex on the desk",
      outcomeAt: "2026-10-10T09:00:00.000Z",
    });
    const card = drawn(<DecisionCard decision={through} />);
    expect(card).toContain("answered through Claude Code");
    expect(card).toContain("wrote what followed through Codex");
    // Done by the person themselves, the record names them alone.
    const themselves = drawn(
      <DecisionCard
        decision={aDecision({
          answer: { option: "1", note: null, by: BOB, at: "2026-10-09T12:00:00.000Z", agent: null },
          outcome: "We did.",
          outcomeBy: ALICE,
          outcomeAgent: null,
          outcomeAt: "2026-10-10T09:00:00.000Z",
        })}
      />,
    );
    expect(themselves).toContain(" answered ");
    expect(themselves).toContain("wrote what followed");
    expect(themselves).not.toContain("through");
    // What followed a decision of before the board kept who wrote it.
    const unsigned = drawn(
      <DecisionCard
        decision={{ ...through, outcomeBy: null, outcomeAgent: null, outcomeAt: null }}
      />,
    );
    expect(unsigned).toContain("We did.");
    expect(unsigned).not.toContain("wrote what followed");
    // The record's rows say it too.
    const rows = drawn(
      <DecisionList
        decisions={[through]}
        tasks={new Map()}
        taskHref={taskHref}
        decisionHref={(item) => `/projects/web/decisions/${item.id}`}
      />,
    );
    expect(rows).toContain("answered through Claude Code");
    const goalHtml = drawn(
      <GoalView
        goal={aGoal({ agent: "Claude Code on the laptop" })}
        tasks={[]}
        taskHref={taskHref}
        today={TODAY}
      />,
    );
    expect(goalHtml).toContain("through Claude Code");
    const taskView = (agent: string | null) =>
      drawn(
        <TaskView
          task={aTask({ agent })}
          people={[ALICE, BOB]}
          tasks={[]}
          decisions={[]}
          history={[]}
          taskHref={taskHref}
          onChange={nothing}
          onMove={nothing}
          onRaiseDecision={nothing}
          onAnswer={nothing}
        />,
      );
    expect(taskView("Codex on the desk")).toContain("<dt>Written through</dt>");
    expect(taskView("Codex on the desk")).toContain("Codex");
    expect(taskView(null)).not.toContain("Written through");
  });

  it("list the waiting ones as cards with their options and a line of one's own, and the answered ones as the record, a row each", () => {
    const answered = aDecision({
      id: idOf(21),
      question: "Name?",
      run: { id: idOf(40), agent: "Claude Code" },
      answer: {
        option: "2",
        note: "Shorter.",
        by: BOB,
        at: "2026-10-09T12:00:00.000Z",
        agent: null,
      },
    });
    const html = drawn(
      <DecisionList
        decisions={[aDecision(), answered]}
        tasks={new Map([[aTask().id, aTask()]])}
        taskHref={taskHref}
        decisionHref={(item) => `/projects/web/decisions/${item.id}`}
        onAnswer={nothing}
      />,
    );
    expect(html).toContain('aria-label="Waiting"');
    expect(html).toContain('type="radio"');
    // The last choice is the person's own words, written on a line of their own.
    expect(html).toContain("Something else");
    expect(html).toContain('placeholder="Your answer, in a line"');
    // The record: what was asked and by whom, what was chosen with the word given and by whom,
    // in a row that leads to the page.
    expect(html).toContain('aria-label="The record"');
    expect(html).toContain(`href="/projects/web/decisions/${answered.id}"`);
    expect(html).toContain("The second");
    expect(html).toContain("Shorter.");
    expect(html).toContain("Alice Example");
    expect(html).toContain("asked through Claude Code");
    expect(html).toContain("bob");
    expect(html).toContain("#7");
    const log = drawn(<DecisionLog decisions={[answered]} />);
    expect(log).toContain("Name?");
    expect(log).not.toContain("<a ");
  });

  it("mark an answer of the person's own, and turn the record by pages", () => {
    const own = aDecision({
      options: [
        { id: "1", label: "The first" },
        { id: "2", label: "The second" },
        { id: "3", label: "Neither: both", own: true },
      ],
      answer: { option: "3", note: null, by: BOB, at: "2026-10-09T12:00:00.000Z", agent: null },
    });
    const card = drawn(<DecisionCard decision={own} />);
    expect(card).toContain("Neither: both");
    expect(card).toContain("their own answer");
    expect(drawn(<DecisionLog decisions={[own]} />)).toContain("their own answer");
    // Twenty-one rows are two pages: the page named is shown, and the steps lead to the others.
    const many = Array.from({ length: 21 }, (_, index) =>
      aDecision({
        id: `0199c4d8-0000-7000-8000-0000000001${String(index).padStart(2, "0")}`,
        question: `Question ${index}?`,
        answer: own.answer,
      }),
    );
    const pageHref = (page: number) => `/projects/web/decisions?page=${page}`;
    const first = drawn(<DecisionLog decisions={many} pageHref={pageHref} />);
    expect(first).toContain("Question 0?");
    expect(first).not.toContain("Question 20?");
    expect(first).toContain("1-20 of 21");
    expect(first).toContain('href="/projects/web/decisions?page=2"');
    expect(first).toContain('aria-disabled="true"');
    const second = drawn(<DecisionLog decisions={many} page={2} pageHref={pageHref} />);
    expect(second).toContain("Question 20?");
    expect(second).not.toContain("Question 0?");
    expect(second).toContain("21-21 of 21");
    expect(second).toContain('href="/projects/web/decisions?page=1"');
    // A page past the end is the last; one page needs no steps.
    expect(drawn(<DecisionLog decisions={many} page={9} pageHref={pageHref} />)).toContain(
      "Question 20?",
    );
    expect(drawn(<DecisionLog decisions={[own]} pageHref={pageHref} />)).not.toContain("sc-pager");
  });

  it("read as a record: the context, the rationale, and what followed, with the way to write it", () => {
    const answered = aDecision({
      body: "It rests on [the plan](plan).",
      answer: {
        option: "2",
        note: "Because of [the numbers](numbers).",
        by: BOB,
        agent: null,
        at: "2026-10-09T12:00:00.000Z",
      },
      outcome: "We shipped it; see [what came of it](outcomes/ship).",
    });
    const html = drawn(
      <DecisionCard
        decision={answered}
        docHref={(path) => `/projects/web/docs/${path}`}
        onUpdate={nothing}
      />,
    );
    expect(html).toContain(`id="${answered.id}"`);
    expect(html).toContain("Context");
    expect(html).toContain('href="/projects/web/docs/plan"');
    expect(html).toContain('href="/projects/web/docs/numbers"');
    expect(html).toContain("What followed");
    expect(html).toContain('href="/projects/web/docs/outcomes/ship"');
    expect(html).toContain("Change it");
    const bare = drawn(<DecisionCard decision={aDecision({ answer: answered.answer })} />);
    expect(bare).not.toContain("What followed");
    const writable = drawn(
      <DecisionCard decision={aDecision({ answer: answered.answer })} onUpdate={nothing} />,
    );
    expect(writable).toContain("Write what followed");
  });
});

describe("raising a decision about a task found by search (ADR-0037)", () => {
  const none = async () => ({ items: [], more: false });
  it("searches for the task when none is given, and asks nothing when the page's task is the one", () => {
    const searching = drawn(<DecisionForm findTasks={none} onSubmit={nothing} />);
    expect(searching).toContain("About");
    expect(searching).toContain('role="combobox"');
    expect(searching).toContain('placeholder="No task in particular"');
    const fromTask = drawn(
      <DecisionForm taskId={aTask().id} findTasks={none} onSubmit={nothing} />,
    );
    expect(fromTask).not.toContain('role="combobox"');
    expect(fromTask).not.toContain("About");
    const bare = drawn(<DecisionForm onSubmit={nothing} />);
    expect(bare).not.toContain('role="combobox"');
    expect(bare).toContain("Raise the decision");
  });
});
