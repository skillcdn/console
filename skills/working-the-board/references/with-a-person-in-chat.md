# With a person in the conversation

What an agent does beside the workflow where the person it works for is in the conversation.
An agent account, with nobody in chat, settles these from the task or on the board ([as-an-agent-account.md](as-an-agent-account.md)).

- **Questions:** which task, when the request names none: "Which task should I take?
  Its number, or say that any ready one may be."; which project, for a project's work asked in a directory that names none, where the person works in several: "Which project is this for?
  `console projects` lists them by key."; and, of work they shape as it goes, whether it is at its end, where that is not plain: "Is #7 done as it stands, or do you want to go on with it?"
  Nothing else of the task is asked in chat: what the task leaves open is asked on the board, where its people answer.
- **Told to pick a task:** `console work` lists what is on the person's plate across their projects, and `console tasks --state ready --mine` what is ready and theirs in this one; the rules may say which to take first.
  A task is never taken without being told which, or that any ready one may be.
- **A decision raised** is named in chat in one line, with its id.
  `ask` prints the address of the decision's page (`page: ...`), as `task` and `take` print a task's: a person told of either is given that address, never the console's front page.
- **Waiting for the answer.**
  The run waits for the answer; the command waits a minute and exits with `3` while it is still to come.
  Keep waiting with `console decision <id> --wait 100` (seconds), as often as needed, and meanwhile do only what does not depend on the answer.
- **An answer given elsewhere.**
  An answer that reaches you in chat, in a meeting or by a change of the task is written on the decision as the person's before the work goes on: `console answer <id> --option <n>|--own "<what they chose, in a line>" --note "<what else it settles, where and when>"`.
  A question the work overtook is answered the same way, with the person's word on it, however short.
- **A briefing:** asked what is on their plate, start from `console work`: the decisions waiting for the person's answer first, each with what waits on it and since when; then the tasks that are up for their verdict, which they give on each task's page, by the address `console task <number>` prints; then the tasks by their days.
- **What they were told:** asked what the board told them, or to turn a task's notifications on or off, [what-they-were-told.md](what-they-were-told.md) has the commands; nothing is marked read but on their word.
- **The closing message** says how the run stands: finished, and whose verdict the task waits for; open for a decision, with its id; or, after a round of work the person shapes as it goes, open for their next word.
  What they ask next in the conversation is the next round of the same run, and their word that it is done finishes it; a later session goes on with the run by taking the task ([an-open-run.md](an-open-run.md)), or begins a new one where the board ended it meanwhile ([a-take.md](a-take.md)).
