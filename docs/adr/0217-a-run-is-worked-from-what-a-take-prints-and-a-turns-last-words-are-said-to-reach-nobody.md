# ADR-0217: A run is worked from what a take prints, and a turn's last words are said to reach nobody

- Status: Accepted; its consequence that `console whoami` says a take ends a run open on the task is amended by [ADR-0222](0222-a-take-ends-no-run-unasked-a-run-of-the-same-sign-in-goes-on-and-another-is-ended-by-over.md): a take ends no run unasked, and the refusal says it where it happens
- Date: 2026-12-07
- Adds to [ADR-0119](0119-a-take-leaves-out-the-rules-a-session-says-it-holds.md) (what a take prints of the rules), [ADR-0176](0176-a-job-begins-with-its-skill-where-the-pack-has-skills-for-its-kind-which-one-read-says.md) (what a take says first of what to do next) and [ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md) (the bound of a session's first words). Amends [ADR-0177](0177-the-desk-says-the-lead-of-what-one-occasion-needs-and-names-the-page-that-is-read-then.md), point 2, in what a subagent reads. The words are `WORKED_BY_TAKING` and `taking` in `packages/console/src/cli/cli.ts`, `LAST_WORDS` in `packages/console/src/runner/message.ts`, the skill `working-the-board` and `references/several-tasks.md` of the skill `running-an-agent`.

## Context

Two costs showed in the sessions of agents at work, and nobody had chosen either.

**Every fresh context read the same fixed start before any work.** `console whoami`, which a checkout's agreement sends an agent to first, said to read the rules and the skill working-the-board before the first task, and the page on several tasks had each subagent read the task, the rules and that skill itself. The skill was some twenty thousand characters. A take already prints the task, the board's rules and the commands of a run. So a new conversation after a reset, and every subagent handed a task, read the rules twice and the whole skill once before its first change, a task after a task.

**Every turn of an agent account closed on words nobody reads.** Nobody is at its terminal. What it says as a turn ends stays in its transcript, which a supervisor may open and nobody is sent. The accounts wrote more there, a summary of the turn each time, than in everything they sent to anyone; and a supervisor's "tell me when it is done" was answered there, so the supervisor was told nothing.

## Decision

1. **A run is worked from what a take prints**: the task with its discussion, the board's rules unless the session holds them ([ADR-0119](0119-a-take-leaves-out-the-rules-a-session-says-it-holds.md)), and the commands of a run, the job's skill first ([ADR-0176](0176-a-job-begins-with-its-skill-where-the-pack-has-skills-for-its-kind-which-one-read-says.md)), then the report, the hand-in, the question, the comment and the finish, each with its command. A context that begins with nothing and is told a task's number works the run from that. The closing lines are held to a size by a test, seven hundred characters where the take names no place, and the size is not raised to fit: what serves one case is the skill's to say.
2. **Nothing is read whole before the first task, and `console whoami` says so.** Its second line says that a task is worked by taking it, what a take does and prints, that nothing is read before it, and that the skill working-the-board is for what a take does not make plain, with the skill's path last; one command's flags are read from that command's help, as before. It names neither `console rules` nor anything to read first. `console help` says the same above its table. The line is held to three hundred characters before the path.
3. **The skill working-the-board is a page opened for a question.** It keeps the workflow in brief, the verdicts and the hard rules. What serves one case is a reference the page names in one line where the case comes up: a person in the conversation, a task read before it is taken, a take and the runs around it, a decision beyond asking and acting on it, what a run leaves, an agent account. A sentence moved and none was lost, but for what repeated the rules a take prints.
4. **What a subagent is handed is said by what each way costs**, in place of the sentence that sent it to the skill. A subagent that takes the task itself is shown the task and the rules by its take, and needs no skill for a plain run. Where the main conversation takes, reports and finishes itself, the subagent is handed the work's words and the files to read, and needs neither. It is said as what is so, and the choice stays the account's.
5. **A session's first words say what becomes of a turn's last words**, in a line of their own, last:

   `What you say as a turn ends stays in your transcript and reaches nobody by itself: send what someone must hear, and end on a line.`

   It stands in every session because every session did otherwise without it ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)). The bound of the first words is not raised: the room is the second line's, which says what a header is and the mark in fewer words, and no longer that the runner keeps the session.

## Consequences

- **`whoami` answers more and sends nowhere.** Its second line is longer than the line it replaced, which named two things to read; what it saves is the reading.
- **What only the skill says is not known to a context that never opens it.** That a take ends a run open on the task is said by `whoami`, since nothing else says so before the take. That a run which could not be done ends with `console fail`, and that a task taken by mistake is left with `console abandon`, is said by the help's table and by the skill, and by no line of a take: fresh sessions handed a task that could be done ended it as a run is ended and left the task's state alone, so no line was added.
- **Tried on fresh sessions** of an agent product, in a bound checkout, told only to take a task and do it: with the line as it was, each read the rules and the whole skill before its first change; with a line that only named the skill for the rest, each still opened the skill whole; told that nothing is read before the take, none opened it, each read less than half of what it had read before, and each reported, handed in and finished. An agent account under a runner, told by its supervisor to say in a line when a task was done, said it in its closing words before, to nobody, and sent it as a comment on the task after. That is a handful of sessions on one product.
- **An agent account's desk still says that the skill is read before the first task of the board.** That sentence is the desk's, within the desk's bound, and an account keeps reading the page whole, a shorter page, until its desk says otherwise.
- **A supervisor's tell is still answered in the session**, as the desk says: the first words now say that this reaches nobody by itself, so a line someone asked for is sent, on the board or at the messenger.
- **Rejected:**
  - leaving the skill's path out of `whoami`: an agent with a question then has nowhere to look, and a desk names the page by that line;
  - printing the skill's lead with every take: every take would pay for what few need;
  - a sentence on closing words in the desk's `AGENTS.md`: it is at its bound, an account edits it, and the first words are the console's own in every session;
  - sending a turn's last words to whoever told the account something: every turn would be a message to someone, and the account knows what must be heard.
