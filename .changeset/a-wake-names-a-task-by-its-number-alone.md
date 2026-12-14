---
"@skillcdn/console": patch
---

A wake of the board names a task by its number and its project, and a decision by its id, and says no title and no question, whatever the runner ([ADR-0272](https://github.com/skillcdn/console/blob/main/docs/adr/0272-a-wake-names-a-task-by-its-number-and-a-decision-by-its-id-and-says-no-title-and-no-question.md)): `#412 in ops was given to you. Read it: console task 412 --project ops`. The command the wake ends on shows the title, and in trials an agent read the tasks a wake named as often with their titles as without. With a title of some fifty characters, a wake of a task is 125 to 145 characters shorter as the agent reads it. The raiser of a decision is still sent the option it was answered with, apart from the console's own lines, where its runner reads a wake in parts. A comment, a run's last words and a verdict's are still carried as before, and so is the window of a usage limit. Nothing is asked of an account set up before.
