import { describe, expect, it } from "vitest";
import type { RestTaskBrief } from "./api.js";
import {
  awaitsVerdictOf,
  hasPartIn,
  judgeOf,
  judgeShownOf,
  reviewsTask,
  shownForReviewOf,
} from "./judge.js";
import { idOf, person } from "./testing/fixtures.js";

const owner = person({ id: idOf(1), login: "olive" });
const worker = person({ id: idOf(2), login: "wade" });
const reviewer = person({ id: idOf(3), login: "rhea" });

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

  it("is shown for its review where the member does not work on it, or judges it now (ADR-0276)", () => {
    expect(shownForReviewOf(task({ reviewer }), reviewer.id)).toBe(true);
    expect(shownForReviewOf(task({ reviewer, state: "in_review" }), worker.id)).toBe(false);
    // Worked on and judged by the one member: their work until its verdict is theirs, then
    // that verdict, and their work again once it is given.
    const theirOwn = (state: Judged["state"]) => task({ workers: [owner], state });
    expect(shownForReviewOf(theirOwn("in_progress"), owner.id)).toBe(false);
    expect(shownForReviewOf(theirOwn("in_review"), owner.id)).toBe(true);
    expect(shownForReviewOf(theirOwn("done"), owner.id)).toBe(false);
    const named = (state: Judged["state"]) => task({ workers: [reviewer], reviewer, state });
    expect(shownForReviewOf(named("ready"), reviewer.id)).toBe(false);
    expect(shownForReviewOf(named("in_review"), reviewer.id)).toBe(true);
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
  });
});
