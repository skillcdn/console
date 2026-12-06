---
"@skillcdn/console": patch
---

Breaking: `console take` ends no run open on the task unasked. A take begins with nothing read, and the run open on a task may be another member's agent at work, another agent of the person's, or the run an earlier session left waiting on a decision: the take ended it, and said so after. Now a run begun through this sign-in goes on, so that a new conversation told a task's number carries on where the last one stopped: no run begins, and the take prints what a take prints with that run, its first line saying so and naming the decision it waits for. A run begun otherwise refuses the take, exit `1` with `run.open`, saying whose it is and since when, and printing the whole line that takes the task all the same, which ends on `--over`. `console take <number> --over` takes it as a take did before: the run open on it ends as taken over. `console whoami` no longer says that a take ends a run open on the task.
