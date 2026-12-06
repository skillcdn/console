---
"@skillcdn/console": patch
---

The pages name who judges a task, give its verdict in one act, and list what is up for yours ([ADR-0219](https://github.com/skillcdn/console/blob/main/docs/adr/0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md)). A person who judged a task wrote a comment and then changed its state, two acts where an agent account has one command.

- **The task's form** has a reviewer: one member who may work in the project, or nobody, chosen as the workers are. Where the console refuses the one named, it says so at the field, and the form keeps what was typed.
- **The task's page,** while the task is up for review, has its verdict over the discussion: words, and Pass or Send back, in one act. Send back asks for words before anything is sent; a refusal is said in its place with the words kept; once taken, the page shows the task as it now stands. It is offered to whoever may change the task's state, and to nobody in an archived project.
- **The page of your work** lists the tasks up for your verdict, between your tasks and your decisions, each leading to its task; nothing where there is none.

For a console of one's own: `TaskForm` takes `reviewers`, the members who may be named (left out, no reviewer is offered or sent); `TaskView` takes `reviewers` for its form and `onVerdict`, which shows `VerdictForm` on a task that is up for review; `WorkList` shows `work.reviews`; `ConsoleActions` has `giveVerdict`. A console of before names no reviewer on a task, and the default console then offers neither the field nor the verdict.
