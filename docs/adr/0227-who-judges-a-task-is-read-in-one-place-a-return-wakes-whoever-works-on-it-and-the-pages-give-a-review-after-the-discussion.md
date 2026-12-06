# ADR-0227: Who judges a task is read in one place, a return wakes whoever works on it, and the pages give a review after the discussion

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), points 1, 2, 4 and 7, and [ADR-0219](0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md), points 2 and 4.

## Context

The review before the release of ADR-0215 found where the board asked the wrong member or asked twice. A task kept a reviewer who could no longer work in its project, as it keeps its workers, and went on asking them: the telling was dropped, and the review waited on nobody's plate. A reviewer named a moment after a run's end was woken twice, and the second wake, a bare line, took the place of the run's words. A task sent back woke its owner, who neither judges nor works on it. The plate sent a task to the back whenever anything changed on it. The skill said that an agent gives no verdict on its own work, which was a rule of one team's shape.

A person then looked at the pages ADR-0219 drew: the verdict stood over the discussion, its buttons at the left, and a send-back needed words that nothing showed until it was refused.

## Decision

1. **Who judges a task is read in one place:** its reviewer while they may work in its project, and its owner otherwise. A task is read with no reviewer while the one named may not judge it, and the board's tellings, the plate and the briefing ask it so. The task keeps who was named: they judge it again once they may, and a change that names nobody where nobody is read keeps them. An owner who becomes the judge this way is not woken for it; the task is on their plate and in their briefing.
2. **Of several events that say a task is up for review, the last by the feed's order says it,** a move up or a change of who judges it, and a change of who judges a task in review carries the words of the run whose end put it there. Whom the board told that a task is theirs is kept for a whole pass of its job.
3. **A return wakes the members at work on the task,** where it is ready or in progress as the board reads it. To an owner who does not work on it, and where the task has gone on meanwhile, it is news that waits ([ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)).
4. **What is up for a member's verdict is listed the longest in review first,** by the last move up for review the feed records.
5. **Whether a member gives a verdict on work they did is the project's rules' to say** (ADR-0213, point 10). The console asks nobody; where the rules say nothing, an agent names a reviewer, the one the rules name or else its manager.
6. **The task's page gives a review after the discussion:** a comment and two buttons at the right, Request changes and Approve, the approval last; in Korean 수정 요청 and 승인. A line under the comment says that a request for changes needs one, and its button waits until there is one. A refusal of the console's is said at the comment, which is kept and takes the focus. Where the task leaves review by another act while a comment is written for it, the comment stays, with a word that the task is no longer up for review, to be posted to the discussion or discarded. The page of a member's work lists the tasks as "Up for your review". The command keeps `task pass` and `task back`, and the REST API and the events keep `pass` and `back`.

## Consequences

- A review waits on a plate that someone reads, whoever leaves the project.
- An owner who only watches a task reads its return with whatever wakes them next.
- The pages and the command name a verdict differently: a person approves or requests changes, and an agent passes or sends back, as the board's record says.
- **Rejected:**
  - telling the reviewer when a task leaves review by another act: the cost left is one refusal, `task.not_in_review`, where a verdict comes too late, and a person would get a new kind of telling;
  - waking an owner who becomes the judge because the reviewer left: it is rare, and their plate and briefing say it;
  - renaming the command and the API with the pages: an agent reads `pass` and `back` in the skill and the record, and nothing is gained by a second name there.
