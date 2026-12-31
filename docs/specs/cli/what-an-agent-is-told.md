# What an agent is told

A page of [the command line's specification](../cli.md), which says what holds for every command.

The command's help is in layers ([The commands](../cli.md#the-commands)).
`console help` is the map: what the board is and that the agent acts as the person whose token it holds, how a line is typed, and where a command's page and what holds everywhere are read;
then the commands: those of a run as they are typed, in the order a run goes, and the names of the others by what they are for, the board, skills with pages and plugins, people with agent accounts, setting up.
`console help <command>` is the reference, read when the command is about to be used and its line in the map is not enough: its forms and flags, a form of a many-formed command (`task`, `goal`, `project`) on a page of its own,
what is not plain from an option's name, and the limits the console holds it to (how long a report, a summary, a question or an option may be; how many options, reports and links).
It names no refusal: one is read by the agent it happened to, with the way on under it, and by nobody else.
`console help everywhere` says what holds for every command: the options, the exit codes and which console a command talks to.
The help says what the command does; how the work goes and what the organization asks are the skill's and the rules', and are not repeated in it.
The skill `working-the-board` ([skills/working-the-board/SKILL.md](../../../skills/working-the-board/SKILL.md), [ADR-0015](../../adr/skills.md)) says how the work goes: reading, taking, reporting at the milestones, asking and waiting, handing in, writing down, finishing.
It is opened for what a take does not make plain and read before no task: a run is worked from what a take prints, and work given with no task is written and taken in one command, `console task new "<title>" --take`, as `whoami` and the map say ([ADR-0217](../../adr/agent-instructions.md)).
The rules of the board say what the organization and the project ask of agents ([ADR-0023](../../adr/agent-instructions.md)):
which tasks to take, which skills to load first, what to report, when to ask; `take` prints them with the task, so that they are read once, there, and `console rules` reads them any time, as when a task is still to be chosen.
The plugins of the console, if it has any, are two commands, `console plugins` and `console plugin <key>`; the rules a task prints end with the plugins bound to the project, a line each, and `console plugin <key>` is then read before its first command, with the plugin's own skills ([plugins/rest-and-command.md](../plugins/rest-and-command.md), "The command").

What a pack has skills for is the pack's to say, and the command says it in a few lines ([ADR-0176](../../adr/skills.md)).
`console skills --kinds` prints what `skillcdn skills --kinds` prints of the same answer (SkillCDN 0.6.4, [ADR-0179](../../adr/pack.md)), in the words of the console's commands:
a line a folder of the pack that holds skills, the folder as a read takes it (`design/`), with the jobs its description begins with, its first sentence, and a line a skill that no such folder holds, by its `SKILL.md`, so that every skill is behind some line;
the lines within 1,500 characters, each cut to one length where they do not fit whole, and those that do not fit at forty characters each counted in a last line.
Then it says how a job of one of those kinds goes on, by two lines to run that each end a line of their own, the search, `console skills --search "<words>" --path <the kind's folder> --limit 5`, and the load, `console skill <its path>` ([ADR-0197](../../adr/pack.md),
[ADR-0202](../../adr/pack.md)), each with `--project`, `--url` and `--account` as the read was given them, and that a job of none of them needs no search.
`--json` answers `{ "kinds": [{ "path", "jobs", "skills" }], "skillCount", "beyond" }`, `beyond` being the skills behind none of the lines.
It is one answer of the console, the one a listing is made of, and no search: it says what the pack is for, which an agent that searches only where it expects a skill is otherwise never told, and a search of one of those kinds then says itself when nothing matches closely.
The rules say that a job of a kind the pack has skills for begins with its skill, a take names this read first of what to do next, and a desk names it for a job that comes with no task: an agent reads it once in a conversation, and from then on knows without a read whether a job is one for a skill.

What a run showed a skill to lack is said to whoever keeps the pack, by the agent that met it ([ADR-0178](../../adr/skills.md)).
The moment is the load: the last part of a skill ends with the command that leaves a note on it, so that the one sentence is read by whoever is about to use the skill and by nobody else, and the skill `working-the-board` says it again where a run finishes.
A job of a kind that comes again and that no skill fit is a note with no path (`--none`), in place of the line a run's report once carried.
The rules say that a job no skill fit, and that will come again, is noted; the command that leaves a note is in none of a session's first words, a desk or the rules, and a take prints nothing more.
A keeper that is an agent account learns of the notes from one wake of the schedule ([runner.md](../runner/the-boards-wakes.md)), whose words name `console skills --notes`; that list ends with the skill `keeping-the-pack`, which is read then, when a round begins.

## Running an agent on a task

What a person does, once the command is signed in where the agent runs; tried with Claude Code on 2026-10-09, with an agent that took a task, reported at each milestone, raised a decision, acted on the answer, handed in and finished, and a person who answered on the board.

1. Write the task on the board of the project, with its body as the work order: what to make, where, the milestones, what to ask.
2. Start the agent in the directory it is to work in, where `console use <key>` has named the project (once, committed), and tell it, in its own words, what this amounts to: run `console help`; take the task with `console take <number>` and follow its body;
   report at the milestones with `console report`; ask with `console ask` when a person must decide, and keep waiting with `console decision <id> --wait 100` until the answer comes; hand in with `console hand-in`; finish with `console finish --summary`.
   Say that the command is signed in already and that it must never look for or print a token.
3. Follow the run on the board, and answer the decisions it raises.
   The agent's reports, what it handed in and its summary are the run's record on the task's page; what is said about the task, by the person in a comment with a picture, by the agent in answer, is the discussion on the same page, in the order it came.

Work that reaches an agent in chat, in a directory that works in a project, goes the same way: the agent writes it on the board and takes it, in one command (`console task new "<title>" ... --take`, which prints the number first), tells the person the number, and works it as above, so that the board holds the work and its record, and a person decides on the board, not in the chat.
A board used only to tick off what was done elsewhere is a list of things to do; the record is in the runs, the comments and the decisions.
