# A review

A task whose run finished or failed is up for review, and the verdict is its judge's: the reviewer the task names, or its owner where it names none ([ADR-0215](/docs/adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)).
Where its judge did the work, the console asks nobody, and the end of the run says so: whether a member passes work they did is the project's rules' to say ([ADR-0213](/docs/adr/0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md), point 10).
Where they say nothing, an agent does not pass its own: it names a reviewer, one the rules name or else its manager, `console task edit <number> --reviewer <member>`, and the board tells them.
A person's agent gives a verdict on that person's word.
A person gives it themselves on the task's page, `<console>/projects/<key>/tasks/<number>`, with Approve or Request changes, and finds what is up for theirs on `<console>/work`: where a person is to judge, name the task's page.
Told that it passes: where the run's summary named something left, a change not committed, a check not run, say what is left before closing; then, on their word, `console task pass <number>`, with what they said of it where they said anything (`console task pass <number> "<markdown>"`).
Told to drop it: `console task edit <number> --state dropped`.
Told that more is wanted: `console task back <number> "<what is wanted>"`, what the person asked for in neutral words as theirs and anything you add marked as your own.
One act writes the words as a comment and sets the task `ready`, and whoever is at work on it is told once, with the words; where the work is yours, take it again.
A verdict's words go with `task pass` or `task back`, or in a comment (`console comment <number> "<markdown>"`), and never with `console task edit`: its `--body` and `--file` put what they are given in the place of the task's own body, which is then gone, and its answer says only that the body changed.

An agent account the board woke with a verdict that is its own, as the reviewer a task names or as its owner, gives it with the same two commands: the wake carries what the run ended with, and `console task <number>` the rest.

**A verdict that needs a person's word first.**
A choice that is a person's, which of two results was wanted, whether a part left out may stay out, is asked as a decision about the task, with no run ([ADR-0255](/docs/adr/0255-whoever-judges-a-task-asks-a-person-about-it-with-no-run-the-task-stays-up-for-review-with-the-decision-on-it-and-a-verdict-is-held-to-no-answer.md)):
`console ask "<question>" --option "<one>" --option "<another>" --to <member> --task <number>`.
Without `--task`, `ask` asks from the open run, about that run's task.
The task stays up for review and keeps its reviewer: nobody is named its reviewer for a question.
The verdict waits for the answer, which wakes an agent account that asked; a review the plate marks `1 decision waiting` is left until then.
The console refuses no verdict given sooner, which leaves the question open: an answer that came another way is written on the decision first ([a-decision.md](a-decision.md)).
