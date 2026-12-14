# ADR-0253: Who judges a task is shown wherever its people are, and a member's tasks are those they work on or review

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0219](0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md), point 4: another member's work lists what is up for their verdict too. Carries [ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md) and [ADR-0227](0227-who-judges-a-task-is-read-in-one-place-a-return-wakes-whoever-works-on-it-and-the-pages-give-a-review-after-the-discussion.md) to the rest of the pages. Built from the parts there are, with one variant of the `workers` part ([ADR-0106](0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md)).

## Context

A task names who judges it, the board tells that member, and their own work lists what is up for their verdict. Everywhere else the pages knew a task's workers alone. A card, a row and a calendar's bar pictured who works on a task and never who it waits for once the work is handed in. The board's and the calendar's filter by person kept the tasks a member works on, so a member who mostly reviews, a person over a team of agent accounts, narrowed the board to themselves and saw nothing. The week on a member's work held no review. Who has what counted work and no verdict, so a member with ten verdicts waiting read as idle. Whoever oversees a member saw their tasks and not what waited on them. And a task that names nobody said nothing of who judges it, though its owner does.

In a team where agent accounts do most of the work, the verdict is where the work waits for a person. A page that does not show it hides the queue that matters most.

## Decision

1. **A task is a member's where they work on it or review it.** They review it where it names them its reviewer, whatever its state, or where it is up for review and theirs to judge as its owner. An owner's task that names nobody is not theirs to review until it is up for review: counted from the day it is written, it would be every task they wrote. One module says it for every page (`judge.ts`: `judgeOf`, `reviewsTask`, `hasPartIn`), from the task as the console answers it, which reads who may judge ([ADR-0227](0227-who-judges-a-task-is-read-in-one-place-a-return-wakes-whoever-works-on-it-and-the-pages-give-a-review-after-the-discussion.md), point 1): the pages keep no second rule.
2. **The filter by person, and one's own, keep a member's tasks so,** on the board and on the calendar, and the words typed find a task by its reviewer as by its owner and its workers. The address is unchanged (`?person=`, `?mine`).
3. **A card and a row picture who judges a task after its workers,** apart from them and behind the pack's stamp, with their name on hover: where the task names a reviewer, and, while it is up for review, its owner where it names none, since that is who it waits for. A task that names nobody and is not up for review pictures no judge. The item under the pointer on a calendar says the same as a fact.
4. **A task's page always says who judges it:** the reviewer it names, or "The owner" where it names none, who stands a row above. At a console that names no reviewer the row is left out, as before.
5. **A calendar marks a task shown for its review,** with the stamp before its title and a line of the legend that says what it means: on a project's calendar narrowed to a member, the tasks they review and do not work on; on the week of a member's work, the same. Narrowed to nobody, a project's calendar marks nothing: every task is there as the project's. On a phone, where a day of the month is a dot per task and no more, no stamp is drawn and the legend leaves its line out: the lists under the month name who judges.
6. **The week of a member's work holds what they review,** on its days: what is up for their verdict, and what names them its reviewer and is not up yet, so that a member sees what will ask for them. A task they both work on and judge is there once, as their work. The lists under the week stay what waits now: the tasks, what is up for their verdict, the decisions.
7. **Who has what counts what waits for a verdict,** in a column of its own beside the counts of work: the tasks up for review, for whoever judges each, who has a row for that alone too.
8. **Another member's work lists what is up for their verdict,** for whoever oversees them, within the projects the asker may see, on the page and from `console work --person`. `GET /api/v1/people/<id>/work` answers `reviews` as the asker's own plate does. Both plates answer `reviewing`, what is reviewed later, in the brief form the pages read and in no other: the plate the command reads whole is what waits now, and an agent pays for every task printed.

## Consequences

- A member who reviews finds their queue where they look: on the board narrowed to themselves, on the calendar, on their week. The steps from "what waits on me" to the task are one press from any of them.
- Whoever oversees a member, a person or an agent account, sees a verdict that waits on them, on the page and in one command, without asking them.
- A plate costs one more query in the brief form, and the command's plate is as long as it was. `console work --person` prints the lines of what is up for the member's verdict where there are any, and nothing where there are none.
- The board's filter by person keeps more than before: a member who wants their work alone reads their own work page, whose lists keep the two apart.
- `WorkloadRow` gains `toReview`, `TaskList` a `judge` prop, `Calendar` and `Week` a `reviewOf` prop, and the package exports `TaskPeople`, `JudgeMark` and the functions of `judge.ts`. The `workers` part gains two variants, `sc-workers-judge`, the mark, and `sc-workers-and-judge`, which holds the workers and the mark on one line; no part is added.
- Who has what stands in a box of its own class, `sc-workload`, with the table inside it: with a sixth column the table no longer fits a phone in every language, and it moves sideways within its sheet there. Its headings take two lines before they take a name's room, and a name breaks between its words alone.
- **Rejected:**
  - a filter of its own for reviewers beside the one by person: two fields to say "this member's tasks", and the address of a member's board would depend on which they are;
  - picturing the owner as the judge of every task that names nobody: most cards would carry the owner's picture twice over, and the mark would say nothing;
  - listing what is reviewed later on the plate: it does not wait for the member yet, and the lists are what waits;
  - answering `reviewing` to the command: an agent account is told when a task is up for its verdict, and a list of what may come would be read, and paid for, at every start.
