---
"@skillcdn/console": patch
---

Whoever judges a task asks a person about it without a run: `console ask ... --task <number|id>` ([ADR-0255](https://github.com/skillcdn/console/blob/main/docs/adr/0255-whoever-judges-a-task-asks-a-person-about-it-with-no-run-the-task-stays-up-for-review-with-the-decision-on-it-and-a-verdict-is-held-to-no-answer.md)). `console ask` asked from the asker's open run alone, so a reviewer, who holds no run on the task they judge, was answered `run.none`, or asked about another task without a word where a run of theirs was open elsewhere. A judge who needed a person's word wrote a comment and named that person the reviewer: no options, the reviewer of before gone from the task, and nobody woken by the answer.

- **`console ask "<question>" --option ... --to <member> --task <number|id>`** raises the decision about the task named, with no run. It is the request the pages send already, so a console of before takes it and no floor moves. Whoever may work in the project asks, wherever the task stands; `--task` with `--run` is not understood. The task stays where it is and keeps its reviewer, and the answer wakes an agent account that asked, as the answer to a run's decision does. `run.none` names `--task` where a question is asked with no run open.
- **`console work`** heads the tasks up for a verdict with `; one with a decision waiting, after its answer` where one of them carries a decision that waits.
- **`console task pass` and `console task back`** are held to no answer, as before, and say on a second line that a decision about the task still waits, with the line that names it.
- **What is said while a decision with no run waits** names no run. `console ask --wait` and `console decision <id> --wait` said that a run waited with it, of a decision raised on the pages too.
- **The skill working-the-board** says how a judge asks a person first where the verdict needs their word, and that such a review is left until the answer.
