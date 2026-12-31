---
"@skillcdn/console": patch
---

`console task <number>` prints the newest comments that are read quickly, about 1,500 characters of them and always the latest one, where it printed the whole discussion; the line above them says how many there are and which command prints them all, `--comments all`.
Before them stand the decisions, those that wait whole and the latest answered with what was said with the answer, and the runs, the open ones and how the latest one ended.
Its head is a line of where the task stands and a line each of what it belongs to, with no line for what is not set, and no id of the task: it is named by its number everywhere, and `--json` has its id.

`console tasks` lists the open ones, with `--json` too, and says on its last line that `--all` lists those done or dropped as well.
A state, a search and `--archived` look through all, as before.
A script that counts what is done from `console tasks --json` gives it `--all`.
