import { describe, expect, it } from "vitest";
import { drawer, nothing } from "../testing/drawing.js";
import { ALICE, aTask, BOB } from "../testing/fixtures.js";
import { DecisionForm } from "./decision-form.js";

const drawForm = drawer(DecisionForm, { onSubmit: nothing });

describe("the form that raises a decision", () => {
  it("takes files, chosen or pasted (ADR-0055)", () => {
    const form = drawForm({});
    expect(form).toContain("Raise the decision");
    expect(form).toContain("Add files");
    expect(form).toContain('type="file"');
  });

  it("asks who decides where the page names people, under a title with the options (ADR-0042)", () => {
    const form = drawForm({ deciders: [ALICE, BOB], me: ALICE });
    expect(form).toContain("(you)");
    expect(form).toContain("Add a person");
    // The question and what it holds first; who answers it and the options under a title.
    expect(form).toMatch(
      /Files[\s\S]*<h2 class="sc-section-title">The answer<\/h2>[\s\S]*Who decides[\s\S]*Options/,
    );
    // Where nobody is named, a task's page's form, the options stand with the rest, untitled.
    const untitled = drawForm({});
    expect(untitled).not.toContain("Who decides");
    expect(untitled).not.toContain("sc-section-title");
    expect(untitled.indexOf("Files")).toBeLessThan(untitled.indexOf("Options"));
  });

  it("searches for the task when none is given, and asks nothing when the page's task is the one", () => {
    const findTasks = async () => ({ items: [], more: false });
    const searching = drawForm({ findTasks });
    expect(searching).toContain("About");
    expect(searching).toContain('role="combobox"');
    expect(searching).toContain('placeholder="No task in particular"');
    const fromTask = drawForm({ findTasks, taskId: aTask().id });
    expect(fromTask).not.toContain('role="combobox"');
    expect(fromTask).not.toContain("About");
    expect(drawForm({})).not.toContain('role="combobox"');
  });
});
