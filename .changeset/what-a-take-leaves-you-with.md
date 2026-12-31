---
"@skillcdn/console": patch
---

`console take` prints what waits on the task and what was decided about it, with what was said with the answer, and how the run before this one ended, as `console task` does: whoever goes on with a task somebody began meets there what they were told. With `--json` the decisions are in `decisions`.
It ends with the commands of the run a line each, the task's number filled in, and says what the task is part of and works towards by name, as `console task new`, `console task edit` and `--brief` do.

`take`, `task new`, `report`, `finish` and the others that write name a run and a task by the task's number, and no longer by their ids: a script reads those from `--json`. The id of a decision, which `console decision` takes, stands in the line that says it was asked: `Asked <whom>, ...: decision <id>`.
`console whoami` says the version once where the command and the console are the same, and `console ask` no longer repeats the options to whoever has just written them.

`console agent wake me --list` prints the wakes an account keeps for later.
`console skills --kinds` ends with `0` where no pack is named: that there is none is an answer.
A word tried for what another command does, `search`, `review` or `comments` say, is answered with the line to type.
