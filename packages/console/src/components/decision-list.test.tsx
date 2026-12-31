import { describe, expect, it } from "vitest";
import { drawer, drawn, nothing, taskHref, textOf } from "../testing/drawing.js";
import { ALICE, aDecision, aFile, anAnswer, aTask, BOB, CAROL, idOf } from "../testing/fixtures.js";
import { DecisionAddressForm, DecisionCard, DecisionList, DecisionLog } from "./decision-list.js";

const drawCard = drawer(DecisionCard, { decision: aDecision() });
const drawLog = drawer(DecisionLog, { pageHref: (page) => `/projects/web/decisions?page=${page}` });
const drawList = drawer(DecisionList, {
  tasks: new Map([[aTask().id, aTask()]]),
  taskHref,
  decisionHref: (decision) => `/projects/web/decisions/${decision.id}`,
});

describe("decisions", () => {
  it("show the files put on a decision, pictures in place and the rest as links (ADR-0055)", () => {
    const files = [
      aFile(41, "first.png"),
      aFile(42, "second.png"),
      aFile(43, "notes.txt", "text/plain"),
      aFile(44, "first.png"),
    ];
    const html = drawCard({
      decision: aDecision({ body: "The first: ![the first](first.png)", files }),
      fileHref: (id) => `/projects/web/files/${id}`,
    });
    // The picture the context names is shown where the text puts it, once; the second picture
    // and the notes follow the context, the picture small and the notes as a link.
    expect(html.split(`files/${idOf(41)}`).length).toBe(2);
    expect(html).toContain('<li class="sc-decision-picture">');
    // Another of the same name is one of the rest.
    expect(html).toContain(
      `src="/projects/web/files/${idOf(44)}?preview=1024" alt="The picture first.png"`,
    );
    // The thumbnail shows the picture's preview (ADR-0287); the picture opens large over the page.
    expect(html).toContain(`src="/projects/web/files/${idOf(42)}?preview=1024"`);
    expect(html).toContain(`href="/projects/web/files/${idOf(43)}"`);
    expect(html).toContain("notes.txt");
    expect(html).not.toContain('target="_blank"');
    // Without a way to read them, the files are named and not linked; a decision without files shows no files section.
    const unlinked = drawCard({ decision: aDecision({ files }) });
    expect(unlinked).not.toContain("sc-picture-thumb");
    expect(unlinked).not.toContain("/files/");
    expect(unlinked).toContain("<span>notes.txt</span>");
    expect(drawCard({})).not.toContain("sc-decision-files");
  });

  it("say whom a decision is for, one or several (ADR-0042, ADR-0057)", () => {
    const own = drawCard({});
    expect(own).not.toContain("sc-decision-arrow");
    expect(own).toContain("Waiting for Alice Example.");
    const forBob = drawCard({ decision: aDecision({ decider: BOB }) });
    expect(forBob).toContain("sc-decision-arrow");
    expect(forBob).toContain("asked by Alice Example, for bob");
    expect(forBob).toContain("Waiting for bob.");
    // Several people: each shown, each waited for.
    const forBoth = drawCard({ decision: aDecision({ decider: BOB, deciders: [BOB, CAROL] }) });
    expect(forBoth).toContain("asked by Alice Example, for bob, carol");
    expect(forBoth).toContain("Waiting for bob, carol.");
    expect(forBoth.match(/sc-person-login/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("are addressed anew where the page gives a way to, while they wait (ADR-0096)", () => {
    const addressing = { people: [ALICE, BOB, CAROL], me: ALICE, onAddress: nothing };
    const waiting = aDecision({ decider: BOB });
    // Beside the answer, and beside the word that it waits where it is not answered here.
    const offered = drawCard({ decision: waiting, onAnswer: nothing, addressing });
    expect(offered).toContain("Change who decides");
    expect(offered).toContain(">Answer<");
    expect(drawCard({ decision: waiting, addressing })).toContain("Change who decides");
    // Never where the page gives none, never on a plugin's decision, never on a record.
    for (const [decision, ways] of [
      [waiting, { onAnswer: nothing }],
      [aDecision({ plugin: "leave" }), { addressing }],
      [aDecision({ answer: anAnswer() }), { addressing }],
    ] as const) {
      expect(drawCard({ decision, ...ways })).not.toContain("Change who decides");
    }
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
  });

  it("say what an agent account asks for a cost, and offer an answer to whoever may give it alone (ADR-0374)", () => {
    const ways = {
      onAnswer: nothing,
      addressing: { people: [ALICE, BOB, CAROL], me: ALICE, onAddress: nothing },
    };
    const forCost = (mayAnswer: boolean | undefined) =>
      aDecision({ decider: BOB, cost: { for: "40 dollars a month", mayAnswer } });
    const who = "Only a supervisor of the agent account, or someone they named, can answer.";
    const theirs = drawCard({ decision: forCost(true), ...ways });
    expect(textOf(theirs)).toContain(`Costs money, or cannot be undone 40 dollars a month ${who}`);
    expect(theirs).toContain(">Answer<");
    expect(theirs).toContain("Change who decides");
    // Whoever may not is offered nothing to press, and is told whom it waits for.
    const others = drawCard({ decision: forCost(false), ...ways });
    expect(others).toContain("40 dollars a month");
    expect(others).toContain("Waiting for bob.");
    expect(others).not.toContain("<button");
    expect(others).not.toContain("<input");
    // Where the console does not say, to a reader who is no member, the page offers what it is given.
    expect(drawCard({ decision: forCost(undefined), ...ways })).toContain(">Answer<");
    // Answered, it says what it was for, and no more who may; another says nothing of a cost.
    const answered = drawCard({
      decision: aDecision({ cost: { for: "40 dollars a month" }, answer: anAnswer() }),
    });
    expect(answered).toContain("40 dollars a month");
    expect(answered).not.toContain(who);
    expect(drawCard(ways)).not.toContain("Costs money");
  });

  it("name the agent an answer and what followed came through (ADR-0056)", () => {
    const followed = {
      outcome: "We did.",
      outcomeBy: ALICE,
      outcomeAt: "2026-10-10T09:00:00.000Z",
    };
    const through = aDecision({
      answer: anAnswer({ agent: "Claude Code on the laptop" }),
      ...followed,
      outcomeAgent: "Codex on the desk",
    });
    const card = drawCard({ decision: through });
    expect(card).toContain("answered through Claude Code");
    expect(card).toContain("wrote what followed through Codex");
    // The record's rows say it too.
    expect(drawList({ decisions: [through] })).toContain("answered through Claude Code");
    // Done by the person themselves, the record names them alone.
    const themselves = drawCard({ decision: aDecision({ answer: anAnswer(), ...followed }) });
    expect(themselves).toContain(" answered ");
    expect(themselves).toContain("wrote what followed");
    expect(themselves).not.toContain("through");
    // What followed a decision of before the board kept who wrote it.
    const unsigned = drawCard({
      decision: { ...through, outcomeBy: null, outcomeAgent: null, outcomeAt: null },
    });
    expect(unsigned).toContain("We did.");
    expect(unsigned).not.toContain("wrote what followed");
  });

  it("list the waiting ones as cards with their options and a line of one's own, and the answered ones as the record, a row each", () => {
    const answered = aDecision({
      id: idOf(21),
      question: "Name?",
      run: { id: idOf(40), agent: "Claude Code" },
      answer: anAnswer({ option: "2", note: "Shorter." }),
    });
    const html = drawList({ decisions: [aDecision(), answered], onAnswer: nothing });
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

  it("mark an answer of the person's own", () => {
    const own = aDecision({
      options: [
        { id: "1", label: "The first" },
        { id: "2", label: "The second" },
        { id: "3", label: "Neither: both", own: true },
      ],
      answer: anAnswer({ option: "3" }),
    });
    const card = drawCard({ decision: own });
    expect(card).toContain("Neither: both");
    expect(card).toContain("their own answer");
    expect(drawLog({ decisions: [own] })).toContain("their own answer");
  });

  it("turn the record by pages", () => {
    // Twenty-one rows are two pages: the page named is shown, and the steps lead to the others.
    const decisions = Array.from({ length: 21 }, (_, index) =>
      aDecision({ id: idOf(100 + index), question: `Question ${index}?`, answer: anAnswer() }),
    );
    const first = drawLog({ decisions });
    expect(first).toContain("Question 0?");
    expect(first).not.toContain("Question 20?");
    expect(first).toContain("1-20 of 21");
    expect(first).toContain('href="/projects/web/decisions?page=2"');
    expect(first).toContain('aria-disabled="true"');
    const second = drawLog({ decisions, page: 2 });
    expect(second).toContain("Question 20?");
    expect(second).not.toContain("Question 0?");
    expect(second).toContain("21-21 of 21");
    expect(second).toContain('href="/projects/web/decisions?page=1"');
    // A page past the end is the last; one page needs no steps.
    expect(drawLog({ decisions, page: 9 })).toContain("Question 20?");
    expect(drawLog({ decisions: decisions.slice(0, 1) })).not.toContain("sc-pager");
  });

  it("read as a record: the context, the rationale, and what followed, with the way to write it", () => {
    const answered = aDecision({
      body: "It rests on [the plan](plan).",
      answer: anAnswer({ option: "2", note: "Because of [the numbers](numbers)." }),
      outcome: "We shipped it; see [what came of it](outcomes/ship).",
    });
    const html = drawCard({
      decision: answered,
      docHref: (path) => `/projects/web/docs/${path}`,
      onUpdate: nothing,
    });
    expect(html).toContain(`id="${answered.id}"`);
    expect(html).toContain("Context");
    expect(html).toContain('href="/projects/web/docs/plan"');
    expect(html).toContain('href="/projects/web/docs/numbers"');
    expect(html).toContain("What followed");
    expect(html).toContain('href="/projects/web/docs/outcomes/ship"');
    expect(html).toContain("Change it");
    const bare = aDecision({ answer: answered.answer });
    expect(drawCard({ decision: bare })).not.toContain("What followed");
    expect(drawCard({ decision: bare, onUpdate: nothing })).toContain("Write what followed");
  });
});
