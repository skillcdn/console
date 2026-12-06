# ADR-0215: A task names who judges it, the board tells that member when it is up for review, and a verdict is one act

- Status: Accepted
- Date: 2026-12-07
- Follows [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md), points 4, 7 and 8: one event is told once, a hand-over is direct, and whoever judges answers in one act. Amends [ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md), points 1 to 3: a kind `review`, on where an agent account chose nothing, a comment that tells nobody where it is a verdict's words, and a task that is on for its reviewer too. Adds to [ADR-0037](0037-a-task-has-one-owner-and-any-number-of-workers-and-a-parent-or-a-goal-is-found-by-search.md), which says who is on a task, to [ADR-0114](0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md), which puts a task up for review, to [ADR-0166](0166-a-wake-carries-what-the-agents-conversation-does-not-hold-and-says-it-once.md), whose parts carry more than a comment now, and to [ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md), which says what of it waits. The contract is in [specs/rest.md](../specs/rest.md), [specs/cli.md](../specs/cli.md) and [specs/runner.md](../specs/runner.md#the-boards-wakes).

## Context

The end of a run puts its task up for review, where someone looks at what the run ended with (ADR-0114). The board did not know who. It told the task's owner that the task had moved, under a kind that is off where a member chose nothing, so it told nobody; and the account that had finished said so itself, at a messenger or to its manager, who passed it on. Each passing was a turn of everyone who heard it.

Whoever judged then gave the verdict in two or three acts: a comment with the reasons, a change of the task's state, and often a word to the worker that both were there. A worker whose task came back was woken by the comment and told nothing by the move; one whose task passed learned of it from nobody, or from a word that woke it for news.

Of the turns counted for ADR-0213, a piece of work went through several times the turns it needed, and most of them were such notices. Three things were missing from the board: who judges a task, the telling of that member, and the verdict as one thing.

## Decision

1. **A task names who judges it.** `tasks.reviewer_id` is one member who may work in the project, or nobody. The judge of a task is its reviewer, and its owner where it names none, which is every task of before. `console task new` and `console task edit` take `--reviewer <member|me|none>`; the REST input and patch take `reviewerId`, and a task is read with `reviewer`. A member who may not work in the project is refused, `task.invalid_reviewer`. The console reads nothing into who it is: who reviews what is a team's own, said in its rules (ADR-0213, point 10).
2. **What a review asks of a member is a kind of its own, `review`,** on where an agent account chose nothing.
   - **A task goes up for review,** by the end of a run or by hand: its judge is told, unless they did it. An agent account is woken. Where a run's end moved the task, the wake carries the words the run ended with, in parts as a comment's wake does (ADR-0166) and cut at the same length, with the command that reads the task: the judge reads what was done where it is woken. A runner that reads no parts is sent the line alone.
   - **A task comes out of review:** whoever is at work on it is told, and its owner where another member judges it, unless they did it. Back to `ready` or `in_progress` wakes, since there is work again. To any other state it waits (ADR-0214): news of work that is over.
   - **Whoever becomes the judge of a task that is up for review already,** named its reviewer or left its judge when the reviewer was taken off, is told as if it had just gone up.
   - The owner of a task another member judges is told that it moved under `moved`, as before, which waits.

   An event is one telling for one member still: `review` comes before `ready` and before `moved`. A task tells its reviewer under `review` alone; one who wants its comments turns its notifications on. That a task is up for review is said while it is, and once: the board reads a task as it stands, so of several events it reads at once the last move up for review says it, and none does where the task has left review meanwhile.
3. **A verdict is one act.** `console task pass <number|id> ["<markdown>"|--file <path>]` moves a task that is up for review to `done`. `console task back <number|id> "<markdown>"|--file <path>` moves it to `ready`, and is refused without words: a task sent back says what is wanted. Both are `POST /api/v1/projects/<key>/tasks/<id>/verdict` with `{ verdict, words? }`, which in one transaction writes the words as a comment of the member's, where there are any, and moves the task. A task that is not up for review is refused, `task.not_in_review`.
4. **Whoever may change a task's state may give its verdict.** No permission is added, and the console holds no verdict to the judge: an owner or an administrator stands in for a judge who is away, as they change a state today, and a rule that read who the member is would be the first of its kind (ADR-0084). That an agent gives no verdict on its own work stays a rule of the skill.
5. **A verdict is told once.** The feed keeps both events, `task.commented` and `task.moved`, each with `verdict` in its data. Nobody is told of the comment. The move's telling, under `review`, carries the words in parts: a pass waits, and a return wakes with what is wanted. A state changed out of review by hand still works, and tells as point 2 says, without words.
6. **Whoever ends a run reads whose verdict the task waits for.** `console finish` and `console fail` say it in the line they answer with: the judge by name; or, where whoever ended the run is the task's judge, that nobody is asked for one, with the command that names a reviewer. It is said where the run ends, once, and in no session's first words.

## Consequences

- **An account that finishes says nothing elsewhere.** The board tells the judge, with what the run ended with; the judge answers the worker by the verdict itself. The words that went through a third member, and the turns they cost, have no reason left.
- **A task its owner works on is judged by its own worker** until a reviewer is named, as a task written and taken in one command is. The console names nobody by itself; the run's end says so, with the command.
- **A member is told of less under `commented` and of more under `review`.** A verdict's comment tells nobody as a comment. Whoever turned `review` off and left `commented` on hears nothing of a verdict's words; they are on the task.
- **The words a run ended with are found through the feed, which records no more than before.** A move names no run: the wake carries the words of the run whose end the feed records on that task at that moment by that member. A task moved by hand carries none.
- **A console of before answers no `reviewer` and has no route for a verdict.** The command says so where it meets one: a reviewer is not named there, and a verdict is a comment and a change of state, as it was.
- **The page of a task shows the reviewer and names none yet:** the field of its form is a decision of design. A person gives a verdict on the task's page as before, by its state.
- **Rejected:**
  - a reviewer by default, the worker's manager or the project's owner: the console knows no shape of a team, and the reporting line is no rule of the board;
  - several reviewers: one member judges, and a question for several is a decision ([ADR-0057](0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md));
  - telling the judge under `moved`: it tells of every move of every task one owns, which is why it is off where nothing was chosen;
  - a verdict as a record of its own beside the comment and the move: the feed has both already, and a third thing to read is what this takes away;
  - a verdict only the judge may give: it adds a permission for what a state's change allows already, and a task whose judge is away would wait for an administrator's change by hand.
