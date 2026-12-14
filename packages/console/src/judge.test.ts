import { describe, expect, it } from "vitest";
import type { RestPerson, RestTaskBrief } from "./api.js";
import { awaitsVerdictOf, hasPartIn, judgeOf, judgeShownOf, reviewsTask } from "./judge.js";

const person = (login: string, id: string): RestPerson => ({
  id: `0199c4d8-0000-7000-8000-0000000000${id}`,
  login,
  name: null,
  avatar: null,
  role: "member",
  status: "active",
  source: "listed",
  deactivatedAt: null,
});
const owner = person("olive", "01");
const worker = person("wade", "02");
const reviewer = person("rhea", "03");

type Judged = Pick<RestTaskBrief, "owner" | "reviewer" | "state" | "workers">;
const task = (overrides: Partial<Judged> = {}): Judged => ({
  owner,
  workers: [worker],
  reviewer: null,
  state: "in_progress",
  ...overrides,
});

describe("who judges a task, as the pages say it (ADR-0253)", () => {
  it("is the reviewer a task names, and its owner where it names none", () => {
    expect(judgeOf(task({ reviewer }))).toBe(reviewer);
    expect(judgeOf(task())).toBe(owner);
    // A console of before reviewers answers no such field: the owner judges every task.
    expect(judgeOf({ owner })).toBe(owner);
  });

  it("waits for a verdict only while the task is up for review", () => {
    expect(awaitsVerdictOf(task({ reviewer, state: "in_review" }), reviewer.id)).toBe(true);
    expect(awaitsVerdictOf(task({ reviewer, state: "in_progress" }), reviewer.id)).toBe(false);
    expect(awaitsVerdictOf(task({ state: "in_review" }), owner.id)).toBe(true);
    // The owner of a task that names a reviewer is not who it waits for.
    expect(awaitsVerdictOf(task({ reviewer, state: "in_review" }), owner.id)).toBe(false);
  });

  it("is reviewed by whom it names in any state, and by its owner once it is up for review", () => {
    for (const state of ["idea", "ready", "in_progress", "in_review", "done", "dropped"] as const) {
      expect(reviewsTask(task({ reviewer, state }), reviewer.id)).toBe(true);
      expect(reviewsTask(task({ reviewer, state }), owner.id)).toBe(false);
      // Unnamed, an owner's task asks nothing of them until it is up for review.
      expect(reviewsTask(task({ state }), owner.id)).toBe(state === "in_review");
    }
    expect(reviewsTask(task({ reviewer, state: "in_review" }), worker.id)).toBe(false);
  });

  it("is a member's where they work on it or review it", () => {
    expect(hasPartIn(task({ reviewer }), worker.id)).toBe(true);
    expect(hasPartIn(task({ reviewer }), reviewer.id)).toBe(true);
    expect(hasPartIn(task({ reviewer }), owner.id)).toBe(false);
    expect(hasPartIn(task({ state: "in_review" }), owner.id)).toBe(true);
    expect(hasPartIn(task({ workers: [] }), worker.id)).toBe(false);
  });

  it("is named beside the workers where a reviewer is named or a verdict is waited for", () => {
    expect(judgeShownOf(task({ reviewer }))).toBe(reviewer);
    expect(judgeShownOf(task({ reviewer, state: "done" }))).toBe(reviewer);
    expect(judgeShownOf(task())).toBeUndefined();
    expect(judgeShownOf(task({ state: "in_review" }))).toBe(owner);
    // A console of before: nobody is named until the task is up for review, where its owner is.
    expect(judgeShownOf({ owner, state: "ready" })).toBeUndefined();
    expect(judgeShownOf({ owner, state: "in_review" })).toBe(owner);
  });
});
