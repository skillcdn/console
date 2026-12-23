import { describe, expect, it } from "vitest";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, aTask, BOB, ENGINEERING, idOf, person } from "../testing/fixtures.js";
import { refusesReviewer, TaskForm } from "./task-form.js";

describe("the workers of a task, and what a form finds by searching (ADR-0037)", () => {
  const carol = person({ id: idOf(3), login: "carol", name: "Carol" });
  const none = async () => ({ items: [], more: false });

  it("offers the workers as chips with a way to add one, and finds the parent and the goal by searching", () => {
    const parent = aTask({
      id: idOf(12),
      number: 1,
      title: "Launch",
    });
    const html = drawn(
      <TaskForm
        people={[ALICE, BOB, carol]}
        task={aTask({ workers: [BOB], parentId: parent.id })}
        parent={parent}
        findTasks={none}
        findGoals={none}
        onSubmit={nothing}
      />,
    );
    // Bob is a chip; Alice and Carol are who can be added.
    expect(html).toContain('aria-label="Remove: bob"');
    expect(html).not.toContain('aria-label="Remove: Alice Example"');
    expect(html).toMatch(/<input[^>]*aria-label="Add a worker"/);
    // The state and the priority, short and fixed, stay lists.
    expect(html.match(/<select/g)).toHaveLength(2);
    // The parent stands in the field's place; the goal, none yet, is searched for.
    expect(html).toContain("sc-picker-chosen");
    expect(html).toContain("Launch");
    expect(html).toContain('placeholder="Search by title"');
    expect(html).not.toContain('placeholder="Search by number or title"');
    // A parent the page has not read back yet is held, not dropped.
    const held = drawn(
      <TaskForm
        people={[]}
        task={aTask({ parentId: parent.id })}
        findTasks={none}
        onSubmit={nothing}
      />,
    );
    expect(held).toContain("sc-picker-chosen");
    expect(held).toContain("\u2026");
    // Without a search given, neither field is offered; a new task starts with nobody on it.
    const bare = drawn(<TaskForm people={[ALICE]} onSubmit={nothing} />);
    // The one combobox left is the worker's, searched for (ADR-0037).
    expect(bare.match(/role="combobox"/g)).toHaveLength(1);
    expect(bare).not.toContain("Part of");
    // Nobody is on it yet: the way to add one, a chip at the end of the row, stands alone.
    expect(bare).toMatch(/class="sc-picker sc-picker-add"><input[^>]*aria-label="Add a worker"/);
    expect(bare).not.toContain("Nobody");
    // Where nobody can be added, the row says nobody is on it.
    expect(drawn(<TaskForm people={[]} onSubmit={nothing} />)).toContain("Nobody");
  });

  it("places what a task is set by under its text a line each: how it stands, who, when, where it belongs", () => {
    // The labels of each line, in order, and the lines in order, the links after them.
    const lines = (html: string): string[][] =>
      html
        .split('<div class="sc-field-row">')
        .slice(1)
        .map((row) =>
          [
            ...(row.split('<fieldset class="sc-field sc-links">')[0] ?? "").matchAll(
              /class="sc-field-label"[^>]*>([^<]+)</g,
            ),
          ].map((label) => label[1] ?? ""),
        );
    const whole = drawn(
      <TaskForm
        people={[ALICE, BOB]}
        reviewers={[ALICE, BOB]}
        categories={[ENGINEERING]}
        task={aTask({ workers: [BOB] })}
        findTasks={none}
        findGoals={none}
        onSubmit={nothing}
      />,
    );
    expect(lines(whole)).toEqual([
      ["State", "Priority", "Category"],
      ["Workers", "Reviewer"],
      ["Starts on", "Due on"],
      ["Goal", "Part of"],
    ]);
    expect(whole.indexOf("Due on")).toBeLessThan(whole.indexOf("Goal"));
    expect(whole.lastIndexOf('<div class="sc-field-row">')).toBeLessThan(
      whole.indexOf('<fieldset class="sc-field sc-links">'),
    );
    // Each line in a part of the form under its title, the text before them untitled; the links
    // in the last part, with the goal and the task it belongs to.
    const titles = (html: string): string[] =>
      [...html.matchAll(/<h2 class="sc-section-title">([^<]+)</g)].map((title) => title[1] ?? "");
    expect(titles(whole)).toEqual(["Status", "People", "Dates", "Related"]);
    expect(whole.indexOf("Body")).toBeLessThan(whole.indexOf("sc-section-title"));
    expect(whole.lastIndexOf("sc-section-title")).toBeLessThan(whole.indexOf("Part of"));
    // A line holds only what the project and the console offer, and one with nothing is left out.
    const bare = drawn(<TaskForm people={[ALICE]} onSubmit={nothing} />);
    expect(lines(bare)).toEqual([["State", "Priority"], ["Workers"], ["Starts on", "Due on"]]);
    const goalsOnly = drawn(<TaskForm people={[ALICE]} findGoals={none} onSubmit={nothing} />);
    expect(lines(goalsOnly).at(-1)).toEqual(["Goal"]);
  });
});

describe("who judges a task, and its verdict, on a page (ADR-0215, ADR-0219)", () => {
  const carol = person({ id: idOf(3), login: "carol", name: "Carol" });
  const form = (props: Partial<Parameters<typeof TaskForm>[0]> = {}) =>
    drawn(<TaskForm people={[ALICE, BOB]} onSubmit={nothing} {...props} />);

  it("offers a reviewer in the form, one member or nobody, among those the page says may be named", () => {
    // Nobody yet: the field is searched for, beside the workers' own.
    const fresh = form({ reviewers: [ALICE, carol] });
    expect(fresh).toContain('<span class="sc-field-label">Reviewer</span>');
    expect(fresh).toMatch(/<input[^>]*aria-label="Reviewer"/);
    expect(fresh).toContain('placeholder="Choose a reviewer"');
    expect(fresh.match(/role="combobox"/g)).toHaveLength(2);
    // The one a task names stands in the field's place, to be changed or cleared by a press.
    const named = form({ reviewers: [ALICE, carol], task: aTask({ reviewer: carol }) });
    expect(named).toMatch(/Reviewer<\/span><div class="sc-picker[^"]*">[\s\S]{0,400}?Carol/);
    expect(named).toContain("sc-picker-chosen");
    // One the task named who may no longer be named is shown as they are, not dropped.
    const gone = form({ reviewers: [ALICE], task: aTask({ reviewer: carol }) });
    expect(gone).toContain("Carol");
    // Where the page names nobody who may be, the form offers no reviewer.
    const before = form({ task: aTask({ reviewer: carol }) });
    expect(before).not.toContain("Reviewer");
    expect(before.match(/role="combobox"/g)).toHaveLength(1);
    const korean = drawnIn(
      KOREAN,
      <TaskForm people={[ALICE]} reviewers={[ALICE]} onSubmit={nothing} />,
    );
    expect(korean).toContain('<span class="sc-field-label">검토자</span>');
    expect(korean).toContain('placeholder="검토자 선택"');
  });

  it("says the console's refusal of a reviewer at the reviewer's field, and any other under the form", () => {
    const refusal = en.errors["task.invalid_reviewer"];
    expect(refusesReviewer(refusal, en)).toBe(true);
    expect(refusesReviewer("The title is too long.", en)).toBe(false);
    expect(refusesReviewer(undefined, en)).toBe(false);
    const refused = form({ reviewers: [ALICE], error: refusal });
    // Once, in the field, the last of the row of who, before the row of when; not with the buttons.
    expect(refused.split(refusal).length - 1).toBe(1);
    expect(refused).toMatch(
      /Reviewer<\/span>[\s\S]*?<p id="[^"]+" class="sc-form-error" role="alert">A reviewer must be someone who can work in the project\.<\/p><\/div><\/div><\/section><section class="sc-form-part" aria-label="Dates"><h2 class="sc-section-title">Dates<\/h2><div class="sc-field-row"><label class="sc-field"><span class="sc-field-label">Starts on/,
    );
    // In the hint's place: the field says one thing at a time.
    expect(refused).not.toContain(en.task.form.reviewerHint);
    expect(form({ reviewers: [ALICE] })).toContain(en.task.form.reviewerHint);
    // Tied to the field it is said of, which is marked as the one to put right.
    const said = /<p id="([^"]+)" class="sc-form-error"/.exec(refused)?.[1];
    expect(said).toBeDefined();
    expect(refused).toMatch(
      new RegExp(
        `<input[^>]*aria-label="Reviewer"[^>]*aria-invalid="true" aria-describedby="${said}"`,
      ),
    );
    expect(form({ reviewers: [ALICE] })).not.toContain("aria-invalid");
    // Anything else the console refused is said where it was, over the buttons.
    const other = form({ reviewers: [ALICE], error: "The title is too long." });
    expect(other).toMatch(
      /<p class="sc-form-error" role="alert">The title is too long\.<\/p><div class="sc-form-actions">/,
    );
    // A form that offers no reviewer has no field to say it at.
    expect(form({ error: refusal })).toMatch(
      /<p class="sc-form-error" role="alert">A reviewer must[^<]*<\/p><div class="sc-form-actions">/,
    );
  });
});
