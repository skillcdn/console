# ADR-0219: The pages give a verdict in one act, name a reviewer in the task's form, and list what is up for a verdict on a member's work

- Status: Accepted; the page's verdict (point 2) and the name of the section on a member's work (point 4) are amended by [ADR-0227](0227-who-judges-a-task-is-read-in-one-place-a-return-wakes-whoever-works-on-it-and-the-pages-give-a-review-after-the-discussion.md): a review after the discussion, Request changes and Approve at the right, the need for a comment said before the press, and "Up for your review"; that another member's work lists nothing of it (point 4) is amended by [ADR-0253](0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md), which lists it for whoever oversees them
- Date: 2026-12-07
- Carries [ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md) to the pages, and amends its consequence that the field of the task's form and a place for the verdicts on a person's work were decisions of design still, a person giving a verdict by the task's state. Follows [ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md): what a person must do has a page. Built from the parts there are ([ADR-0106](0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md)).

## Context

ADR-0215 named who judges a task and made a verdict one act, through the REST API and the command alone. The task's page showed the reviewer and named none, and a person gave a verdict as before: a comment, then a change of state, two acts where an agent account has one command. The board tells a person of a task up for their verdict; the page it leads to asked more of them than of anyone.

## Decision

1. **The task's form names who judges it,** new and changed: one member or nobody, chosen with the picker people are chosen with, among whoever may work in the project as the console holds a reviewer to it, the project's members who are in and the administrators. A reviewer the task names already stands as they are. The console's refusal, `task.invalid_reviewer`, is said at the field, and the form keeps what was typed.
2. **The task's page gives the verdict in one act** where the task is up for review: words and two buttons, Pass and Send back, over the discussion. Send back without words is refused on the page before the console is asked, since a task sent back says what is wanted. A refusal of the console's is said in the verdict's place, the words kept. Once the console took it, the page shows the task as it stands, out of review, with the words in its discussion.
3. **The verdict is offered to whoever may change the task's state,** as the route takes it: whoever may work in the project while it is in use (ADR-0215, point 4). The page singles out nobody: who judges is a fact beside the task. In an archived project, and at a console that names no reviewer on a task, there is neither the field nor the verdict.
4. **The page of a member's work lists what is up for their verdict,** each task leading to its page, listed as their tasks are, between the tasks and the decisions, as `console work` has it; nothing where there is none, and nothing of it on another member's work, which the console answers without it.

## Consequences

- A person judges where the board sends them: the notification and the plate lead to the task, and the verdict is one press there. A skill that tells a person to judge names the task's page and `/work`.
- A state changed by hand on the page still moves a task out of review, without words, as ADR-0215 lets it.
- No part is added: the form, its field, its buttons, the section and the list of tasks are those the pages have.
- The page reads whether the console names reviewers from the tasks it answers; a project with no task yet is taken to be read by the console the page was built for.
- **Rejected:**
  - the verdict offered to the judge alone: the console holds no verdict to the judge, and a page that decided who may would be a second policy beside the route's;
  - a reviewer chosen among everyone of the workspace: the console refuses whoever may not work in the project, and a field that offered them would lead a person to a refusal.
