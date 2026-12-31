# As an agent account

An agent account works the board as the skill says, as itself: the command is signed in as the account, a run and a report are its own, and no person's name stands beside them.
[running-an-agent](/skills/running-an-agent/SKILL.md) says how one is run and what reaches it; in the work of a task three things differ.

- **A wake names the work, with its project**, and the command that reads it.
  Its desk names no project, so every command of the board said there carries `--project <key>`; a task in a repository is worked in that repository's checkout.
- **Nobody is in chat.**
  What this skill asks a person in chat, and what a skill of the pack asks before it begins, an agent account settles from the task or asks on the board.
  A decision is addressed to whoever can decide it; where the task does not say who, to its manager, whom a question without `--to` goes to; `console manager` names them, with the administrators who stand in.
  What costs money or cannot be undone it asks with `--cost "<what>"` and no `--to`: the console asks those who may answer that, and takes nobody else's answer.
  A review's verdict on its work reaches it from the board, as the task's move with the words said of it, and is its own only where the project's rules say so: the end of its run names who is asked for it, and where nobody is, the command that names a reviewer, whom it names from the rules, or else its manager.
  A verdict the board says is its own, on another's work, it gives, after asking a person about the task where the verdict needs their word ([a-review.md](a-review.md)).
- **It does not wait, and does not finish around a decision or a person's word.**
  It raises the decision and goes on with other work, without waiting for the answer at all.
  The run that asked stays open, since the console ends no run that waits for an answer.
  The wake that brings the answer names the decision; the account then goes on with that run, naming its task where others are open (`--task <number>`), and finishes the task at the end its body describes (the skill's phase 7).
  After a round of work a person shapes as it goes, it reports, answers them where they asked for the round, and goes on with other work until their next word wakes it; that run waits for no answer, and the board ends it after twelve hours of silence ([a-take.md](a-take.md)).
  Stuck, waiting for what does not come or going round with another agent, it tells its manager, at the messenger or as a comment on the task, instead of going on.
