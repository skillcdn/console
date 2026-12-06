# ADR-0218: A command that writes answers with what its caller did not have, and a read can be asked for in brief

- Status: Accepted
- Date: 2026-12-06
- Adds to [ADR-0167](0167-the-commands-of-the-console-command-are-one-table-by-who-runs-them-its-help-is-in-layers-within-bounds-and-a-mistake-is-answered-with-a-sentence.md), which says where a command goes and how much its help may print, and nothing of how much an answer may. Adds a form to the sending of [ADR-0192](0192-an-answer-at-the-messenger-is-sent-by-a-command-that-checks-at-the-moment-of-sending-and-sends-nothing-where-another-wrote-since.md), whose check stands as it is, and a flag to the wake of [ADR-0145](0145-an-agent-account-wakes-itself-now-or-at-a-moment-to-come.md). The contract is in [specs/cli.md](../specs/cli.md).

## Context

Whoever reads what the command prints is mostly an agent, and an agent pays for it more than once: every character printed stays in its conversation, and is read again with every turn that follows.

In sessions of agents at work on a board, most of the lines that ran the command ran it through a filter of the shell's that kept the first lines of what it printed, or the last, or a part of each. The reason was in the answers. A command that changed one field of a task printed the task whole, its body with it. A command that wrote a comment printed the comment back. A task was read whole, with its discussion and every run, where the question was its state. So the agents cut, by habit, every answer alike.

The habit cost more than it saved. A take cut at its head lost the rules that follow the task, and they were read again by a command of their own. A refusal cut away took with it what it was there to show: what others had written since. And a filter that keeps ten lines keeps whichever ten come first, which the command chose for a reader who reads them all.

Three smaller things stood beside it. An answer the messenger's check refused, because another wrote since, had to be piped to the command a second time, written out again by an agent that held it only in what it had typed. A form typed after the number (`console task 12 edit --state done`) was answered as an option the command does not know, which says nothing of what to type. And a wake for the morning of a day to come was counted in minutes, since the clock's hour is only ever the next one.

## Decision

1. **A command that writes answers with what its caller did not have.** What was typed is not printed back: not a body, not the words of a comment. What the console decided is: a number, an id, the state a task has where none was said, the address of a page; and of the thing written, where it stands now. `--json` is the console's own answer, whole, as before: the rule is of the words printed for a reader, and a script reads the other.
2. **`console task edit` answers with a line and the task's head.** The line names the fields sent, by the words of their flags (`Changed on #12: state, due.`): what the command knows without a second read. The head is the one `console task <number>` begins with: number and title, state, priority, owner and workers, id and what it is part of, the address of its page, its plan. Never the body, the comments or the runs.
3. **`console comment` answers in one line**: that the comment is written, on which task, and the names of the files put in it.
4. **`console task new` prints the number first, as before, then where the task stands**, and never the body. With `--take`, what a take prints follows the number, the task's lines among it, with one line in place of the body this command has just written, which names the command that prints it. The rules and a take's closing lines are as a take has them: they are what the caller did not have.
5. **A read can be asked for in brief.** `console task <number|id> --brief` prints the head, the decisions about the task that wait, the latest run with how it stands or ended, how many comments there are and when the last was written, and the command that reads the task whole. It is held within a bound by a test, whatever the task carries, as the help's pages are: what is past the bound is cut and counted, never the bound raised. `--json` is whole with it as without it.
6. **`console run --task <number|id>` reads the latest run on a task**, in place of an id: what a reader of a task's brief asks next, without a listing between.
7. **Words the check at the messenger refused are kept, and sent by `--again`.** Where `console agent say` sends nothing because another wrote since, the command keeps the words in its own store on the machine, beside the logins it keeps and the OS account's alone to read as they are: for that account at that console and that place, one text a place, replaced by the next refusal there and taken away once words are sent there, these or others. Never in the desk, which is committed and pushed, and never in a log. Where the command does not know the account it acts as, a token handed to it in the environment, it keeps nothing and asks for the words again, as before. The refusal prints, after what others wrote and the sentence that asks the agent to judge again, the whole line that sends them: `console agent say <key> --seen <moment> --again`. The check of ADR-0192 is taken again as that line runs, by the moment it names: `--again` changes where the words come from and nothing of when they may go. Words on standard input together with `--again`, and `--again` where nothing is kept, are each a mistake answered with a sentence that says what to type.
8. **A form typed after the number is answered with the line to type**, for every form `task` has: `console task 12 edit --state done` is told `console task edit 12 --state done`, whole, with the rest as it was typed.
9. **A wake kept for later takes a day**: `console agent wake me --on <day> --at <HH:MM>`, the day as a task's `--due` takes one (a date, `today`, `tomorrow`, `+N`), by the workspace's clock as `--at` is, within the days a kept wake may lie ahead. Without `--on`, `--at` is the next time the clock says so, as before. The console is asked what it was asked before: a moment.

## Consequences

- **An answer to a write is a few lines, whatever was written.** An agent has no reason to cut it, and what it would have cut away, a refusal or a line to run next, is what it now reads.
- **Breaking for a reader of the printed words**, not for a script: whoever read a task's body from what `task edit` printed, or a comment back from `comment`, reads `console task <number>`. `--json` answers what it answered.
- **The rule is applied where this decision names it.** `goal edit` and `project edit` still print the thing in full; each is brought to the rule when it is next changed, and a command added from here on begins by it.
- **A brief read asks the console what a whole read asks**, less whether the task's notifications are on: the console answers a task's comments whole, and the command prints their count. What is saved is what an agent keeps, not what crosses the network; a count the console answers would save that too, and is a change to the console for another day.
- **Kept words lie on the machine in the clear**, as the logins beside them do, under the same protection: a file the OS account alone reads, within a bound of places and of size. They are words the account meant to send to that place. One that judges its answer no longer needed leaves them there until the next refusal at that place takes their room; the word that they were sent says when they were kept.
- **`--again` reads standard input only as far as it is there already**, so as to refuse words piped beside it: at a terminal nothing is read, and a pipe nobody writes to is not waited for.
- **Not seen at a messenger**, as ADR-0192 says of its own: the refusal and the second sending are tested against a source the tests speak for.
- **Rejected:**
  - a flag that makes a write quiet: the answer every session meets is the one without a flag, and a flag to remember is a rule;
  - printing nothing after a write: a number, a state the console chose and the address of a page are what the next step needs;
  - a filter the command applies itself (`--head <n>`): the cut would still be by position, and what matters is not always first;
  - the refused words kept in the desk or in a file the agent names: the desk is pushed to a git host, and a path is one more thing to carry from one command to the next;
  - sending the kept words without the check: another may have written again, which is what the check is for;
  - the day and the hour in one word (`--at 2026-12-10T09:00`): a day is spelled as every other day of the command is, and `--at` stays what it was.
