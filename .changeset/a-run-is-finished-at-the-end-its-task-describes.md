---
"@skillcdn/console": patch
---

A take says the finish as what it is for, the end the task describes, and no longer as how a session closes ([ADR-0240](https://github.com/skillcdn/console/blob/main/docs/adr/0240-a-run-is-finished-at-the-end-its-task-describes-which-is-a-persons-word-where-they-shape-the-work-as-it-goes.md)). Its closing lines ended on `End with: console finish ...`, and a session that had done one round of what a person asked finished its run on that: the task went up for review while the person, who was shaping the work round by round, meant to go on.

- **`console take` and `console task new --take`** close on `At the end the task describes: console finish --summary "<what was done, what is left>". Work a person shapes as it goes ends on their word, not when a request is done.` Work whose end is plain is finished as before, on the agent's own judgment, and nobody is asked.
- **The skill working-the-board** says the same where it said otherwise. After a round of work a person shapes as it goes, a design or a text they refine, the run reports and stays open for their next word, and they are asked where it is not plain whether this is the end: in the conversation where they are in it, on the board otherwise. A run left open so is still ended by the board after twelve hours of silence: its task is given back as the take found it, not put up for review, and is taken again when their word comes. Only a decision holds a run for as long as its person takes.
- **The skill planning-the-board** writes the end of such a task as its person's word: done when they say it is.
