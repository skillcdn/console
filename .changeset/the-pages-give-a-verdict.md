---
"@skillcdn/console": patch
---

The pages name who judges a task, give its verdict in one act, and list what is up for yours ([ADR-0219](https://github.com/skillcdn/console/blob/main/docs/adr/0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md)). A person who judged a task wrote a comment and then changed its state, two acts where an agent account has one command.

- **The task's form** has a reviewer: one member who may work in the project, or nobody, chosen as the workers are. Where the console refuses the one named, it says so at the field, which takes the focus, and the form keeps what was typed.
- **The task's page,** while the task is up for review, has its verdict over the discussion: words, and Pass or Send back, in one act. Send back asks for words before anything is sent; a refusal is said at the words, which are kept and take the focus back; once taken, the page shows the task as it now stands. Where the task leaves review by another act while words are written for it, they stay, with a word that it is no longer up for review, to be posted as a comment or let go. While a verdict is on its way, nothing else on the page changes the task. It is offered to whoever may change the task's state, and to nobody in an archived project.
- **The page of your work** lists the tasks up for your verdict, between your tasks and your decisions, each leading to its task; nothing where there is none.

For a console of one's own: `TaskForm` takes `reviewers`, the members who may be named (left out, no reviewer is offered or sent); `TaskView` takes `reviewers` for its form and `onVerdict`, which shows `VerdictForm`, the verdict's place with its heading, on a task that is up for review; `VerdictForm` takes `inReview`, out of review showing nothing unless it holds words or a refusal, and `onComment`, for those words; `WorkList` shows `work.reviews`; `ConsoleActions` has `giveVerdict`. A console of before names no reviewer on a task, and the default console then offers neither the field nor the verdict.
