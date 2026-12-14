import type { RestPerson, RestTaskBrief } from "./api.js";

// Who judges a task, and which tasks are a member's, as the pages say it (ADR-0215, ADR-0227,
// ADR-0253). Pure: a page, a filter and a count all ask it here, so that they agree.

/** What of a task says who judges it. */
type Judged = Pick<RestTaskBrief, "owner" | "reviewer" | "state">;

/**
 * Who judges a task when it is up for review (ADR-0215): the reviewer it names, and its owner
 * where it names none. The console answers `reviewer` as `null` where the member named may not
 * judge it (ADR-0227), so a task is read as it says and no rule is kept twice.
 */
export function judgeOf(task: Pick<Judged, "owner" | "reviewer">): RestPerson {
  return task.reviewer ?? task.owner;
}

/** Whether a task waits for a member's verdict now: up for review, and theirs to judge. */
export function awaitsVerdictOf(task: Judged, personId: string): boolean {
  return task.state === "in_review" && judgeOf(task).id === personId;
}

/**
 * Whether a member reviews a task: it names them its reviewer, whatever its state, or it waits
 * for their verdict as its owner. A task that names nobody asks nothing of its owner until it
 * is up for review, and most tasks of an owner are such: counted as theirs to review from the
 * day they are written, they would be every task the owner wrote.
 */
export function reviewsTask(task: Judged, personId: string): boolean {
  return task.reviewer != null ? task.reviewer.id === personId : awaitsVerdictOf(task, personId);
}

/**
 * Whether a calendar narrowed to a member shows a task for its review, with the pack's stamp
 * (ADR-0253): where they do not work on it, and where they do while its verdict is theirs, the
 * turn then theirs and not off their hands (ADR-0276).
 */
export function shownForReviewOf(
  task: Judged & Pick<RestTaskBrief, "workers">,
  personId: string,
): boolean {
  return !task.workers.some((worker) => worker.id === personId) || awaitsVerdictOf(task, personId);
}

/** Whether a task is a member's: they are at work on it, or they review it. */
export function hasPartIn(
  task: Judged & Pick<RestTaskBrief, "workers">,
  personId: string,
): boolean {
  return task.workers.some((worker) => worker.id === personId) || reviewsTask(task, personId);
}

/**
 * Who a card, a row or a bar names beside a task's workers: who judges it, where it names a
 * reviewer or is up for review, and nobody otherwise, the owner of a task that names none being
 * said by the task's page alone until their verdict is waited for. Nobody either where the
 * console is of before reviewers (`reviewer` left out) and the task is not up for review.
 */
export function judgeShownOf(task: Judged): RestPerson | undefined {
  if (task.reviewer != null) {
    return task.reviewer;
  }
  return task.state === "in_review" ? task.owner : undefined;
}
