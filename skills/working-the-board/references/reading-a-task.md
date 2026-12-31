# Reading a task before it is taken

A take prints the task, so a task that is plainly `ready` and this checkout's is read there.
To choose a task, to answer a question about one, or where a run is open on it, `console task <number>` shows where it stands, its body, what waits on it, the runs on it and the newest comments, without taking it, and says how many more there are.
A task you have read is read again for what was said since with `console task <number> --comments <n>`; where the question is only where it stands, `console task <number> --brief` answers in a few lines, and `console run --task <number>` reads its latest run.
Either way the task is read once, a task read before the take is not read again there, and what is read from it is where the work stands:

- **Its state.**
  `ready` is to be taken.
  `in_progress` has a run open on it, or a person put it at work by hand.
  `in_review` waits for the verdict of whoever judges it, the reviewer it names or else its owner, on a run that finished or failed: that run's summary says what was done and what is left, and the task is taken again when it came back with more asked of it.
  `idea` is work nobody made ready yet: taken when the person named it, with what its body lacks asked on the board.
  `done` and `dropped` are closed, and are not taken (`run.task_closed`).
- **A run open on it.**
  A take ends it only when told to (`--over`): one this sign-in began goes on by the take, and one begun otherwise refuses it.
  [an-open-run.md](an-open-run.md) says how to go on with a run of your person's own, and what to do with another person's.
- **Where it is worked.**
  In a project several repositories share, the body names the repository.
  A task that names another repository than the one this directory is a checkout of is not worked here: say so, and name where.
- **Its plan.**
  The category, the goal it works towards (`console goal <id>`) and its days.
- **The discussion.**
  What people said about the task is in its comments, all of them with `console task <number> --comments all`; a picture they put in is saved with `console file <id>`.
- **What it links.**
  Before anything is made: `console doc <path>` for a page of the project, `console skill <path>` for a skill of the pack, every part of it where it comes in parts (a part that is not the last ends with the command for the next:
  run it before acting on any of the skill), and with no skill named, the one the pack has for a job of this kind: `console skills --kinds`, which a take names first among what to do next, says the kinds of work the pack has skills for and how one is found.
  Of another kind, or where none fits, the work goes on at once; [the-pack.md](the-pack.md) says how a result is read, and what the report then says.

A task past its due day is still the task: the first report says so.
