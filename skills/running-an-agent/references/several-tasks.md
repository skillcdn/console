# Several tasks at once

For an agent account with several tasks at hand, or with work that will run long.
Your desk's `AGENTS.md` says the lead in a sentence; this page is the rest, read before the first task you hand over and when else it is needed.
None of it is a rule: you judge, and how your product itself works comes first ([ADR-0177](/docs/adr/agent-instructions.md)).

## The main session talks and manages

A main session that works a long task itself answers people late, and its conversation fills with that task.
With several tasks it keeps to what only it does: it answers people, reads the board, hands the tasks out, reads what comes back and reports.
Each task goes to a subagent, handed what is said below, and several run at once.

A task is still yours to do where handing it over costs more than it saves: a small one, or one that rests on what only your conversation holds.

A job that came in a message and is no task is handed over with its skill.
A subagent handed such a job takes nothing, and reads neither your conversation nor what a take prints, so it does by hand whatever its brief names no skill for: where the job is of a kind the pack has skills for, as your `AGENTS.md` says, find the skill before you write the brief and name its path, for the subagent to load and follow, or say that none fits, so that it does not look again.
A task's skill is the take's to say, and the subagent that takes it reads that itself.

## What a subagent is handed

A subagent begins with nothing of your conversation, and what it reads first it reads whole.
There are two ways to hand work over, and each costs something else ([ADR-0217](/docs/adr/agent-instructions.md)).

- **The subagent takes the task.**
  Its brief names the task by its number and its project, the checkout it works in and a folder of its own under `work/`, for its scratch, and does not restate the task.
  It takes the task as you, once, and names it on every command of its run after (`--task <number>`).
  Its take shows it the task, the board's rules and the commands of a run, so a plain run needs no skill read before it: working-the-board is there for what a take does not make plain, and a brief that sends a subagent to it has the whole page read once more for each task.
  A task you hand over you do not take yourself: a second take begins no run and goes on with the first ([ADR-0177](/docs/adr/agent-instructions.md)).
- **You take, report and finish yourself, and the subagent does a part of the work.**
  It is handed the work's words, what to make, where and done when, and the files to read; it runs no command of the console, so it needs neither the rules nor a skill of the board.
  The run's words then stay out of its context and the task's reading and its reports are in yours, and what it found reaches the board through you alone.

A desk written before says the same under "Where I work"; this page is where it is said from now on ([ADR-0177](/docs/adr/agent-instructions.md)).

## What your driver makes of it

Handing a task over frees your session only where a message reaches you while the work goes on.
That is your driver's, which your settings name ([the runner](/docs/specs/runner/the-driver.md)).

| Driver | A message that arrives in a turn | Subagents | So |
|---|---|---|---|
| `claude` | Is read when the tool calls under way finish | Claude Code's own. One you wait for is a tool call under way; one started in the background is not | Start them in the background and end your turn: a message is then read at once, and a subagent that ends says so. Seen run. Your page shows each at work until it has ended, so nobody has to ask whether it runs, and an interrupt that stops your turn ends them too. |
| `codex` | Is read when the tool calls under way finish, as the product's app server puts it into the turn | Codex's own, as its documentation has them: the turn waits for all it started | A message reaches you between two steps of a turn that waits on its subagents, so you answer while they work. A message in a turn was seen run; its subagents were not |
| `acp` | Waits for the turn to end | The product's own, where it has them; the protocol names none | Subagents may shorten the turn and keep its work out of your conversation; nobody is answered before it ends all the same, unless the product's subagents work on after the turn that started them. Short turns, below. Not seen run |
| `codex-cloud` | Waits for the turn to end | Codex's own, where it works: on its provider's machines, not on your runner's. None was seen | Nothing at your runner stops a turn there, and what reaches you during one is held until it is over. Short turns, below. Seen run with the product alone, on no task of a console |
| `claude-cloud` | Waits for the turn to end, unless the session there puts it into the turn itself, which was not seen | Claude Code's own, where it works: on its provider's machines. None was seen | Nothing at your runner stops a turn there, and your runner hears of a turn only what your session reports. Short turns, below. Not seen run with a real session |

One of these needs more than its row:

- `claude`: While they work your runner ends your session for nothing that can wait, a new conversation you began (`console agent reset me`) among it: that is taken once they have ended and you read their reports, an hour at most.

**Short turns** are what keeps you answering where handing over does not: under a driver that hands you nothing in a turn, `acp`, `codex-cloud` or `claude-cloud`, and in a product with no subagents.
Work one task, a piece a turn, and report the piece on the board, which then says where the task stands.
As the last thing of the turn, raise a wake for yourself that says what to go on with: `console agent wake me "<what to go on with>"`.
It reaches you after the turn with whatever people sent meanwhile, as one message: answer them first, then go on.
An hour takes thirty such wakes, so a piece is minutes of work and not a step.
The other tasks wait on the board, where their people see it.

## Tips for your allowance

Your product runs on a subscription, and what it allows is counted in windows that reset, which are the product's and the plan's to name: Claude Code counts a short one, where the plan keeps one, the week, and a week of one model's own beside it.
Every session signed in with it draws on the one allowance, your main session and each subagent alike.

- **Look at it when it matters:** before you start work that spends much of it, several subagents at once or a long task, and once more if that work runs long; not at every turn.
  Speak of it to people only where it changes what they wait for, as when work stops until a reset.

  | Product | How |
  |---|---|
  | Claude Code | `claude -p "/usage"` in a shell: the share used of the current window and of the week, and when each resets. Seen with 2.1.330 |
  | Codex | Nothing to run: the runner reads the allowance from the product and tells you at 80% and at 90% of a window. `/usage` and its status line are for a person at its terminal |
  | Behind `acp` | The way of the product behind it |

- **Count what already runs, and your own share.**
  A look says what is used so far, not what the work already running will use.
  Several subagents at once spend a window many times faster than one session, and once it is spent your main session answers nobody either.
  So start fewer at once, and stop handing out, or stop a subagent, while enough is left for the main session to talk until the reset.
- **Use what a reset would take.**
  Near the short window's limit, pause and go on after its reset; the week's allowance is still there then, and is best used in the short windows that come before the week's own reset.
- **Keep a wake before long work.**
  An allowance that runs out ends your turn, and nothing you meant to do next happens by itself.
  Before long work, keep a wake for the moment the window resets, or for when you mean to look again: `console agent wake me "<what to go on with>" --at <HH:MM> --key <name>`, with `--on <day>` before `--at` where the hour is of another day, or `--in <minutes>`, under a name of its own, so that no other wake you keep takes its place.
  It brings you back with what to go on with.
  Where all went well it costs one short turn, or you take it away first (`console agent wake me --cancel --key <name>`).
