# Spec: the command line

- Status: **In force.**
  Version 1 is what an agent works the board with (Claude Code, Codex, any agent with a shell), what a person's own scripts and hooks use, and what serves a console of a person's own ([ADR-0014](../adr/cli.md)).
  From 0.9.0 a release keeps its commands, options and exit codes, and not the words it prints for a reader ([stability.md](stability.md#the-console-command)).
- The command is `console`, the `bin` of `@skillcdn/console` (`packages/console/src/cli/`): a thin client of the [REST API](rest.md) with no logic of its own ([ADR-0006](../adr/cli.md)).
  `@skillcdn/console/cli` exports `runCli(argv, io)`, the command as a function; the integration tests run it against the app with no socket.

## The pages

The commands are a page a group, under [`cli/`](cli/).
What holds for every command is below; read it, then the page of the command at hand.

| Page | What it answers |
|---|---|
| [Signing in](cli/signing-in.md) | `login`, `logins`, `logout`, `whoami`, `manager`, `projects`, `use`; which console, account and project a command works in (`CONSOLE_URL`, `CONSOLE_PROJECT`, `.skillcdn-console.json`, a runner's `CONSOLE_DEFAULT_URL`); `--self` |
| [Tasks, goals and notifications](cli/tasks-and-goals.md) | `work`, `notifications`, `notify`, `tasks`, `task` with `new`, `edit`, `pass`, `back`, `follow`, `archive`; `goals`, `goal` |
| [Working a task: runs, files and decisions](cli/runs-and-decisions.md) | `take`, `report`, `hand-in`, `comment`, `file`, `ask`, `decision`, `answer`, `decisions`, `finish`, `fail`, `abandon`, `runs`, `run`; which run a command means (`--run`); how long a decision is waited for |
| [Skills](cli/skills.md) | `skills` and `skill`: the listing, a folder, `--search`, `--rows`, `--code`, `--kinds`, a long skill in parts (`--cursor`), `--file`, whose pack is read, the notes on it |
| [Documents and rules](cli/documents-and-rules.md) | `docs`, `doc` with `write`, `attach`, `archive`; `rules`, its mark, and `rules write` |
| [Plugins](cli/plugins.md) | `plugins`, `plugin <key>` with a plugin's own commands, `close-notice`, `records`, `events`, `skills`, `enable`, `settings`, `secret`, `grant` |
| [The workspace, its people and projects](cli/workspace-people-and-projects.md) | `workspace` and its `usage` and `pack-token`, `categories`, `people`, `person`, `teams`, `team`, `project` with `new`, `edit`, `icon`, `members`, `member` |
| [Agent accounts](cli/agent-accounts.md) | `agents`, `agent <handle>`, `agent new`, `agent settings` (how an account runs), `agent move` (between a machine and its product's cloud), `agent invite`, `agent setup`, `console runner` |
| [An agent account's secrets](cli/agent-secrets.md) | `secrets`, `secret` with `--set`, `--copy`, `--code`, `--host`, `--expires`, `--accept`; `agent secret` with `--offer`, `--approve` |
| [An agent account's signals and messages](cli/agent-signals.md) | `agent tell`, `interrupt`, `stop`, `restart`, `reset`, `wake`, `set` (model, effort), `signals`, `turns` (tokens), `record` (a hook's report of a turn); at a messenger `agent messages`, `say`, `listen`, `hear` |
| [Setting a machine up](cli/setting-a-machine-up.md) | What `console agent setup` does in order: the guide, signing in, the desk and its git, the product, the browser, the service, `--refresh` |
| [A console and a desk of one's own](cli/serve-and-desk.md) | `serve`, with what it carries to the console and refuses; `desk` and `desk check`; `help`, `--version` |
| [What an agent is told](cli/what-an-agent-is-told.md) | The layers of `console help`, what `working-the-board` and the rules are for, the kinds of work, how a person starts an agent on a task |

## The commands

The command's shape ([ADR-0167](../adr/cli.md)).
A word in the plural lists (`tasks`, `docs`, `agents`); the same word in the singular reads one by what it is called by (`task 7`, `doc guides/onboarding`, `agent mira`, `team platform`), and with a word after it does something to one or makes one (`task new`, `doc write`, `agent tell`): a form.
The words at the top that name no thing are those of a run, which act on the one open run (`take`, `report`, `hand-in`, `ask`, `answer`, `comment`, `file`, `finish`, `fail`, `abandon`), of signing in (`login`, `logins`, `logout`, `whoami`, `use`), of what one is told (`work`, `notify`, `manager`, `rules`) and of a machine (`serve`, `desk`, `runner`); nothing else is added there.
`console help` prints the lines most work is done with, each to be typed after `console` as it stands, and the names of the rest, grouped by what they are for, within 2,000 bytes.
Its first line says as whom a command typed there acts and at which console, or that nobody is signed in and what signs one in; the next the project named there, or that none is and which lines, each marked `*`, take one where the member works in several: both from what the machine keeps, with nothing asked of the console.
`console help <command>` is a command's page: its forms a line each with every flag, what must be known before it is run, a line an option that is not plain from its name, and its limits, within 1,500 bytes;
a command of several forms says the first on its page and, under it, the lines of the others, each with what it is for; what an option of one means is on that form's own page, `console help <command> <form>`, which `<command> <form> --help` opens too.
`agent` and `plugin` have too many for that and name theirs.
A command that lists things (`teams`) ends with the lines about one of them (`team`).
`console help everywhere` says what holds for every command.
A page that is clear only with more has a bound of its own, by name (`HELP_BOUNDS.longer`).
No page says what the console may refuse: a refusal says it when it comes, with the way on under it ([Output and exit codes](#output-and-exit-codes)).

A table a group, each row a command: what it asks the console, and what it says.
`...` is `/api/v1/projects/<key>`, the project the command works in.
Everywhere: `--json` prints the console's own answer as JSON, in the shapes of `@skillcdn/console/api`, or an answer the command puts together of several, kept alike ([what a release keeps](stability.md)).
`--url <origin>` names the console this one command talks to, which must be one signed in to here; `--account <login>` the account there, where several are (`agent <handle>` takes `--account <service>=<name>` too, for what the agent is called elsewhere: a word that is a login kept here is the account); `--project <key>` the project.
`--secret <name>`, as often as there are secrets, lets a secret of the account's through in what the command writes, where the refusal (`secret.in_words`) offers it: it goes as the header `console-secret` ([A secret in what an agent writes](rest/agent-secrets.md#a-secret-in-what-an-agent-writes)).
A plugin's command reads its own `--secret`, where it has one, and none is let through there.
A Markdown body given as `-` is read from standard input.
A file a person or an agent wrote, and what is piped in, is read in the encoding the mark it begins with names (UTF-8, UTF-16), UTF-8 where it begins with none, and the mark is left out: Windows PowerShell 5.1 begins every file with one, and no editor shows it.
A day is given as `2026-10-24`, `today`, `tomorrow` or `+7` (days from today by this machine's clock);
`--due overdue` keeps the open tasks past their day, `--due week` those due by the last day of this week, the week beginning as the workspace says (`console workspace`) or, left to the device, as this machine's language and region have it ([ADR-0039](../adr/board.md)).
Every argument is bounded and checked by the console, as the REST API's schemas say; the command sends it as it was given.

A member, a person or an agent account, is named the same way wherever a command takes one, `<member>` in the rows: by login, by `@handle`, which is an agent account's, or by the handle alone.
The command asks `GET /api/v1/people?login=` with the login, and with `@<handle>` where the word has the `@` or no login is spelled so, and the console answers whom the asker may find ([ADR-0035](../adr/workspace.md)):
a bare word is a login first, as it always was, so a word that is one member's login and another's handle names the login's, and the `@` names the account.
An agent command (`agent <handle>` and its forms `secrets`, `secret`, `tell`, `interrupt`, `stop`, `restart`, `reset`, `wake`, `set`, `signals`, `turns` and `invite`) takes its account by handle, with the `@` or without, as it always did, else by the login the account signs in with: it reads `GET /api/v1/agents`, the accounts the asker may read, before the row's own request, and nothing for `me`.
A word that names nobody is answered in one sentence that says the forms, exit 2 where a member is named and `agent.not_found` with exit 1 in an agent command, and on a line under it up to five names near the word, a common start or a letter away, among those the asker's own listing shows, so that a member they may not see is a name nobody has.
Where two rows carry one login, an agent command refuses and the handle says which, and any other command takes the first the console answers, a member who is in before one who is out.
What stays a login: one let in (`person add`, `person remove`), the one an account is made with (`agent new --login`), the account a sign-in is kept under on this machine (`--account`), and a person a plugin's command names, which the console resolves by login or `me` ([ADR-0185](../adr/plugin-permissions.md)).

## Output and exit codes

Plain text on standard output: one line per thing in a list, a few lines for one thing in full, with ids given, since the commands take them, and the vocabulary's own words (`in_progress`, `waiting`), since the options take them.
A line that names a member, the owner and the workers of a task, whom a decision is for, who wrote a comment, calls a person by their login and an agent account by its handle (`workers alice, @mira`), which the commands take wherever they take a login ([ADR-0084](../adr/agent-accounts.md)): a line tells the two apart.
What went wrong goes to standard error as the console's stable code and its words (`run.task_closed: the task is done or dropped`), and under it the way on where there is one, most often a line to run.
The ways on stand in one table of the command (`src/cli/refusals.ts`), and a test holds every code the REST API refuses with to a way on there or to a list of those whose own words are all there is to say.
A request the console refuses as one too many in a short time (`request.limited`, [ADR-0366](../adr/workspaces.md)) ends the command with the seconds to wait in the hint: nothing of that request was done.
A command that had changed nothing before it is right again then as it was typed; one of several writes says which of them stand and the line that goes on from there (`Task #7 is written and was not taken`), and typed again it would write those a second time.
What a command reads beside its answer it leaves out where the console refuses it to who asks, and never where the console could not be asked: it ends on that then, rather than say that there is none.
A command that goes on takes it for no answer: a runner, a sign-in or a pack's connection that waits for a person, a setup, a sign-out, a removal of what an outsider wrote and a wait for a decision ask that console nothing until those seconds are over, whatever their own pauses are, and then ask the same again, twenty times at most.
Where such a command would not wait otherwise it says so on standard error, `The console lets only so many requests through in a minute: going on in 45 seconds.`; and one that was given a time to wait (`--wait`) ends as that time does, as if nothing had come.
A wait for a decision goes on as well where the workspace cannot be reached for now (`503`): it asks again every five seconds, for as long as it was to wait.
A thing named `.` or `..` is refused by the command itself, as `request.invalid` and with nothing asked: an address reads such a name as a step along its path, and it would be another thing's.

At a terminal, a control character in what is printed is shown as U+FFFD and not obeyed: much of what the command prints was written by whoever may write a pack, a task, a comment or a message, and a terminal takes such a character as a command of its own, which can retitle the window, erase a line or move back over a line printed to be run.
Tabs and line ends stay.
Standard output and standard error are judged each alone, and through a pipe or into a file the text goes on byte for byte, as an agent or a script reads it.
The rule is the `skillcdn` command's own, which the command takes from that command's library, so the two show a pack's text alike.

A command that was not understood is answered with a sentence, never with a page ([ADR-0167](../adr/cli.md)):
what was wrong, with the line to type where the command can say it (`Say which task: console take <number|id>`), and else the forms of what was typed under it, a line each with every flag, so that the next try needs no page of help.
An option that is none of the command's is said as that, before those forms (`Not an option of this command: --bogus. Every command takes --json, --project, --url and --account; this one:`), and so are a word where the command takes none and an option without its value.
A number below zero after an option that takes a value is that value (`--since -7`, as `--due +3`), and whether the option takes it is the command's to say; after one that takes none it is no value, and is said as no option.
A form of `task` typed after the task it is of (`console task 12 edit --state done`) is answered with the line to type, whole, with the rest as it was typed (`The form goes before the task: console task edit 12 --state done`), and so is a flag that changes a task on the form that reads one (`console task 12 --state done`);
where the form would refuse the line as it stands, or a word of it has no spelling every shell takes, the form's usage stands in its place ([ADR-0218](../adr/cli.md)).
A line that repeats what was typed says `'<as typed>'` for a word of more than 200 characters.
A word that is no command and is the last word of a form names the forms that end in it, each as it is typed after `console`, by their command's name (`Not a command: write. It is a form: doc write, rules write.`), so that a form typed without its command is typed again whole.
A word after a thing that is no form of it and says what another line does is answered with that line, with the rest as it was typed (`Not a form of task: show. console task 12`, for `console task show 12`), wherever a number stands before it or behind.
What is done on a run takes the number by its flag (`console finish --task 12`, for `console task finish 12`).
The line is offered only where its words are ones the command takes, and else the usage of the command that was meant; where several lines may be meant they are said.
A word that says nothing the command knows is refused with the forms there are after a task, a run, a decision or a goal, and is read as a name after the others.
`help` as the one word after a thing prints its page (`console team help`); a page of the project called so is read as `console doc help.md`.
A form is the word a usage has directly after its command's name, with a page of its own or without one; a form typed as a flag (`skills --search`) or after a key (`plugin <key> records`) ends in no word typed at the top, and is not among them.
A word that is tried for what another command does, `search`, `review` or `comments` say, is answered with the line to type (`Not a command: search. console tasks --search "<words>"  or  console docs --search "<words>"`).
Any other word that is no command names the nearest commands there are, three at the most (`Not a command: taks. Nearest: take, tasks, task. console help lists the commands.`).
`console help <word>` and `<word> --help` answer such a word the same, except where one form alone ends in it: that form's page is printed.
All of these end with `2`, and ask the console nothing.

| Exit code | Meaning |
|---|---|
| `0` | Done. |
| `1` | The console refused, or could not be reached; the reason is on standard error. A read of a pack that the pack refused ends so too ([ADR-0118](../adr/pack.md)). |
| `2` | The command was not understood. |
| `3` | What was waited for still waits for a person: a decision's answer, or a connection's approval (`login`). |
| `4` | The command and the console do not go together ([ADR-0025](../adr/cli.md), [ADR-0038](../adr/cli.md)); standard error says which to update, and how. |

## Not yet

Hooks that report an agent's events without being asked ([roadmap](../roadmap.md#undecided)).
