# Spec: the command line

- Status: **Draft.**
  Version 1 is what an agent works the board with (Claude Code, Codex, any agent with a shell), what a person's own scripts and hooks use, and what serves a console of a person's own ([ADR-0014](../adr/cli.md)).
- The command is `console`, the `bin` of `@skillcdn/console` (`packages/console/src/cli/`): a thin client of the [REST API](rest.md) with no logic of its own ([ADR-0006](../adr/cli.md)).
  `@skillcdn/console/cli` exports `runCli(argv, io)`, the command as a function; the integration tests run it against the app with no socket.

## Signing in

A person installs the package where the agent runs, or has the agent install it, and the command connects once ([ADR-0011](../adr/sign-in.md)):
`console login --url <origin>` asks the console to connect, prints the address of the console's own page and a code of eight characters, and waits, up to the fifteen minutes the code is good for ([ADR-0240](../adr/sign-in.md));
the person opens the address signed in, checks that the page shows the same code, and where the request came from, names the agent and approves; and the command receives a token of its own, which it never prints.
An agent that can run commands does this itself, in two calls ([ADR-0129](../adr/sign-in.md)):
where no terminal shows the command's words as they are printed, the host that runs an agent's commands shows them when the command ends, so the call that begins a connection prints the address and the code, then a line that says to tell the person both now, in a message of its own, before the command is run again,
and a line that names the command to run again, how long a call of it waits (up to ninety seconds; at a terminal told `--wait 0`, while the code lasts) and, apart from that, the moment the code lasts until; it keeps the connection that waits beside the logins, and ends at once with `0`.
The telling has a sentence of its own, before the one that names the command, since an agent that read the two in one ran the command first and told its person after, and the call's wait is said apart from the code's end, which an agent took for the wait.
Whether a terminal shows the words is asked of the command's standard output, so a call through a pipe or into a file is one that no terminal shows.
The next `console login` for that console begins no new code, claims the one kept, and waits for the approval, ninety seconds a call, ending with `3` and the words to wait on while the code lasts.
`--wait <seconds>` says another wait for either call, and at a terminal too, where a wait that ran out keeps the connection the same way; with none said, a terminal's call waits where it stands and keeps nothing.
What is kept of a connection that waits is its secret, its code, its page and its end, in the credentials file under its mode, for as long as the code lasts: it is never printed, `console logins` names the code and its end, `console logout` forgets it, a login kept at that console ends it, and whatever the command keeps anew carries none whose code ran out.
A connection kept whose code ran out, or that the console no longer knows (`connect.not_found`: it ran out there, or a person said it was not theirs), is forgotten and said, and a new code begun in the same call.
A call that asks to be the account itself (`--self`) does not go on with an agent's connection kept for that console, nor an agent's call with the account's: the one kept is forgotten and a new code begun.
`--agent <name>` says what it calls itself; left out, the command names the agent it runs under where its environment says so (Claude Code, Codex), else `An agent`; the machine's name follows (`Claude Code on <machine>`), and the pages show the name before `on` with the whole on hover.
A token made by hand on the Agents page is read from standard input with `--token-stdin` instead, for a script or a job, and checked against the console (`GET /api/v1/me` must know the person).
Either way the command keeps the token as a login, with the console's address, the person's login there and the workspace's time zone as the console last said it (at `login`, `whoami` or `workspace`; the moments the command prints are in it, as ISO 8601 with its offset, and as the API gives them, in UTC, while none is known or with `--json`;
[ADR-0035](../adr/workspace.md)), in `$XDG_CONFIG_HOME/skillcdn-console/credentials.json` (`~/.config/skillcdn-console/credentials.json` when `XDG_CONFIG_HOME` is unset),
readable by the person alone where the system can say so and written whole in one step ([ADR-0027](../adr/sign-in.md)).
A file in its first shape, one address and one token, as a machine signed in with 0.1.18 or before still holds it, is read as one login, the default, and is written in the current shape when it is next written; that reading goes once a token of that time is over (from 2027-02).
One machine holds a login per console and account: `login` at a second console adds one beside the first, the first is the default console, `--default` makes another the default, and `login` repeated for the same console and account replaces the token, giving the old one up at the console.
`console logins` lists them, never a token.
`logout [--url <origin>] [--account <login>]` gives one login's token up at its console (`DELETE /api/v1/me/token`) and forgets it; a console out of reach leaves the token to the Agents page, where its person or an administrator removes it;
a console that refuses the token because its person is out (`auth.deactivated`, `auth.not_admitted`, [ADR-0044](../adr/sign-in.md)) keeps it for when they are back in, and the command forgets it here.
A token is never taken on the command line, never typed, and never printed, and a file the command cannot read as its own is never written over: the command says so and stops.
Nor is the file written in a shape the command would not read back: what a console answered, the connection that waits or the login a token becomes, is held to the file's own bounds before anything is kept, and where it is beyond them the command says that the address answered what it cannot keep and stops with `1`, with nothing written and no token given up for it;
what `POST /api/v1/connect` answers is read within the same bounds ([rest.md](rest.md#connecting-an-agent)).

Which console a command talks to is decided first, and the token is then the one for that console alone: the address is `--url <origin>`, else `CONSOLE_URL` in the environment, else the console `.skillcdn-console.json` binds the directory to, else the default login;
the token is `CONSOLE_TOKEN` where `CONSOLE_URL` names that address (the two are a pair, for a hook or a job, and one without the other is refused), else the login kept for the address, for the account `--account <login>` or the directory names, or the one account there.
A console nobody is signed in to here gets no request, whatever is kept for another; several accounts at one console with nothing to say which stop the command.
An address is `https`, or `http` on this machine alone (`localhost`), and a redirect is never followed, so that a token travels to the console it was issued by and nowhere else.
`whoami` and every refusal name the console and the account.

From then on the agent is that person on the board ([ADR-0004](../adr/sign-in.md)): what it does is attributed to the person and shown as done by the agent, called what the person called the token unless `take --agent` says otherwise.

The command names its version on every request, as the product token of its `user-agent` (`skillcdn-console/<version> (cli; node <v>; <platform>)`), and the console holds it to the versions it takes ([ADR-0025](../adr/cli.md)):
before 1.0, every command of the console's line, from the floor the console names where a release changed what passes between them ([ADR-0038](../adr/cli.md)); from 1.0, the console's major and a minor within one, either way.
A command outside the range is refused with `426` (`client.outdated`, `client.too_new`), `login` included, and exits with `4` after printing the command that updates it where it is installed:
`npm install -g @skillcdn/console@<version>` for one installed for the machine (`pnpm add -g`, `yarn global add`, `bun add -g` where those put it there),
`pnpm add @skillcdn/console@<version>` in the project's root for one installed in the project the working directory is in (the manager its lockfile names), or `npx`, `pnpm dlx` and their kind at the version for one fetched for the run; for a checkout, pull and build.
Within the range, a command older than the console is told once a day, on stderr, that a newer one exists, and one newer that what the console has not got yet is refused as not found; what it last said is kept in `notices.json` beside the credentials, and `--json` output stays the console's.
`whoami` says the versions, where the command is installed and what the console takes, every time.
The command holds the console to a floor of its own the same way, the oldest console it works with (`CONSOLE_AT_LEAST` in the package's `compat` module): a console below it is refused by the command itself as `console.outdated`, in the console's own form, with the command to install for that console, and exit code `4`.

## The project

The board is a project's ([ADR-0008](../adr/workspace.md)), and every command on it works in one: the one `--project <key>` names, else `CONSOLE_PROJECT` in the environment, else the one `.skillcdn-console.json` names in the working directory or the nearest directory above it.
`console use <key> [--url <origin>] [--account <login>]` writes that file, after checking that the console knows the project to the person: the project; the console the command talked to, every time, since what is the default login on one machine is another console's on the next ([ADR-0112](../adr/sign-in.md));
and the account only where `--account` says so, or where the directory named it before, so that a file to be committed carries nobody's account unasked; never a token, and a key the file does not know is dropped on reading.
A file from before, with the project alone, is still read, and means the default login.
It is meant to be committed in a private repository, so that everyone who works in the checkout, and every agent they run in it, is in the same project at the same console without saying so, and left out of a public one, which it may bind to the organization's console.
With none of the three, a command on the board says so and exits with `1`; `skills` and `skill` read the organization's pack then ([ADR-0113](../adr/pack.md)), since a directory that names no project, a desk or a folder a repository is about to be made in, is where the skill that sets one up is looked for.
`console whoami` says which of the three named the project, and whether the console has it, before any command on the board is run.
A project the console does not have, or does not show the member, is refused by every command as `project.not_found`; where the directory's file or the environment named the key, which whoever runs the command has not in front of them, the refusal says what `whoami`'s says, on every command that works in that project: the key, the console, what named it, and the two things to do.
`console projects` lists the projects the person may work in, with what they are in each; a project the person may not see is not found, as if it were not there.

## The commands

The command's shape ([ADR-0167](../adr/cli.md)).
A word in the plural lists (`tasks`, `docs`, `agents`); the same word in the singular reads one by what it is called by (`task 7`, `doc guides/onboarding`, `agent mira`), and with a word after it does something to one or makes one (`task new`, `doc write`, `agent tell`): a form.
The words at the top that name no thing are those of a run, which act on the one open run (`take`, `report`, `hand-in`, `ask`, `answer`, `comment`, `file`, `finish`, `fail`, `abandon`), of signing in (`login`, `logins`, `logout`, `whoami`, `use`), of what one is told (`work`, `notify`, `manager`, `rules`) and of a machine (`serve`, `desk`, `runner`); nothing else is added there.
`console help` lists the commands in one table, grouped by who runs them, within 3,000 bytes; `console help <command>` is a command's page, its forms a line each with every flag, what must be known before it is run, its limits and its refusals, within 2,600 bytes;
a command of several forms says the first on its page and names the others, each with a page of its own, `console help <command> <form>`, which `<command> <form> --help` opens too; `console help everywhere` says what holds for every command.

A table a group, each row a command: what it asks the console, and what it says.
`...` is `/api/v1/projects/<key>`, the project the command works in.
Everywhere: `--json` prints the console's own answer as JSON, in the shapes of `@skillcdn/console/api`; `--url <origin>` names the console this one command talks to, which must be one signed in to here; `--account <login>` the account there, where several are; `--project <key>` the project.
A Markdown body given as `-` is read from standard input.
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

### Commands to sign in and to name the project

| Command | Asks the console | Says |
|---|---|---|
| `login --url <origin> [--agent <name>] [--self] [--token-stdin] [--default] [--wait <seconds>]` | `POST /api/v1/connect`, then `POST /api/v1/connect/claim` until a person approved, in the same call at a terminal and in the next where there is none ([ADR-0129](../adr/sign-in.md)), then `GET /api/v1/me` with the token; `DELETE /api/v1/me/token` with the token a repeated login replaces | the address and the code for a person, and when the wait for them ends |
| `logins` | nothing | one line per login: the console, the account, what the token is called or that the command is signed in as the account itself, since when, and which is the default; never a token or a session's secret; then one line per connection that waits for a person while its code lasts: the console, the code, its end and the command that waits for it, never its secret (`waiting` on `--json`) |
| `manager` | `GET /api/v1/me/manager` | whom the person reports to, a person or an agent account, with what they do and what they are; and the administrators, who stand in, where they report to nobody or their manager is out ([ADR-0084](../adr/agent-accounts.md)), the others where whoever asks is one, or `No administrator stands in.` ([ADR-0180](../adr/agent-accounts.md)). Needs no project |
| `logout [--url <origin>] [--account <login>]` | `DELETE /api/v1/me/token` | that the login's token is given up and forgotten, or that the console keeps it while its person is out, or that the console was out of reach and the token is left to the Agents page |
| `whoami` | `GET /api/v1/me`, and `GET /api/v1/projects/<key>` where a project is named | the login and the role, an agent account by its handle first (`@mira (carol, member)`), the workspace, the address, and the project this directory works in, asked of the console ([ADR-0112](../adr/sign-in.md)) |
| `projects [--archived]` | `GET /api/v1/projects`, with `archived=true` for the flag | one line per project: key, name, what the person is in it, what waits in it; in none, `GET /api/v1/me` says what is the person's to do: an administrator makes one, anyone else is listed in one by an administrator. An archived project is in the list of `--archived` alone, with the moment it was archived ([ADR-0193](../adr/workspace.md)) |
| `use <key> [--url <origin>] [--account <login>]` | `GET /api/v1/projects/<key>` | that the directory works in the project from now on, at which console, and as which account where it binds one, that the file names the project and the console and never a token, and that `console rules` says what its people ask |

Some commands need more than their row:

- `login --url <origin> [--agent <name>] [--self] [--token-stdin] [--default] [--wait <seconds>]`: when the wait for them ends is printed as a moment is: in the workspace's time zone where a login at that console kept it, else in the machine's own, since an agent passes the moment on to a person, and as the API gave it where the machine says none;
  then who the token is, whether this is the default console, and where the token, or the session's secret of `--self`, is kept:
  the credentials file by its path at a terminal, and, where no terminal shows the words and an agent reads them, only that the command keeps it on this machine and never shows it, since that file is the one an agent must never open;
  last, what is bound to a project and nothing of a next step (`Only a project's checkout is bound to it: console use <key> (console projects lists them).`), since a desk, or a folder that is no checkout of a project's repository, is bound to none; keeps the login.
- `logout [--url <origin>] [--account <login>]`: a connection that waited for a person at that console is forgotten with it, and where nobody is signed in at that console, or as the account named, it is forgotten all the same and said so, with `0`, where the command otherwise refuses with nothing to forget.
- `whoami`: of the project it says its key, its name, and what named it, `.skillcdn-console.json` with the directory that holds it, `CONSOLE_PROJECT` or `--project` (`; project web (The web app), named by .skillcdn-console.json in /work/app`), or `no project named here`.
  A project the console does not have, or does not show the member, is said on that line, and the command ends with exit `1` and `project.not_found` after the lines below, the message naming the key, the console and what named it, then the two things a person can do about it:
  where the project is there and the member is not in it, one of its owners lists them (`console member add <member> --project <key>`, with the member's login); where the key is wrong, the directory is bound to the right one, the key the repository's agreement names or the one the person says, with `console use <key>`, or `CONSOLE_PROJECT` is set to it;
  both are said as what is done and by whom, never as a command to whoever reads, since which key is right is not the reader's to choose; `--json` carries `project`, `projectName` and `projectSource`.
  Then, in one line, that a task is worked by taking it, nothing read first, and what a take does and prints, beginning the member's run, the task, the board's rules and the commands of a run, that work given with no task is written and taken in one command, `console task new "<title>" --take`, the skill working-the-board for what a take does not make plain,
  that one command's flags are read with `console help <command>`, and last where the skill is on this machine, in a directory that names no project too, as an agent account's desk does:
  the sentence of a checkout's agreement says that this answer says how, and the line names nothing to read before a task, within three hundred characters before the path ([ADR-0217](../adr/agent-instructions.md));
  then the command's version and where it is installed, the console's version and the range it takes, and the update to make when they differ.
  Keeps the workspace's time zone on the login it used, so that the moments the command prints are in it from then on ([ADR-0035](../adr/workspace.md)).
  Of a project that is archived it says so beside the project, that it is read and written in by nobody, and the line that restores it ([ADR-0193](../adr/workspace.md)); `--json` carries `projectArchived`.
- `use <key> [--url <origin>] [--account <login>]`:
  then the sentence for the checkout's agreement (AGENTS.md, or CLAUDE.md), to be copied as it is, which has an agent run `console whoami` before its first step and work the task through the console when that names a project or the file is in the checkout, as the answer of `whoami` says how, and names nothing else to read; writes `.skillcdn-console.json`.
  A directory is bound to an archived project as to any other, since its record is read from there, and the answer begins with a line that says it is archived and what restores it.

### Commands for work, tasks and goals

| Command | Asks the console | Says |
|---|---|---|
| `work [--person <member>]` | `GET /api/v1/work`, `GET /api/v1/people/<id>/work` | what is on the person's plate across their projects |
| `notifications [--unread] [--limit <n>] [--offset <n>]` | `GET /api/v1/notifications?unread=&limit=&offset=` | what the board told the member ([ADR-0157](../adr/decisions-and-notifications.md)), a person or an agent account alike, the newest first, across the projects they may see |
| `notifications --read <id> [<id>...]`, `notifications --read-all` | `POST /api/v1/notifications/read` with `ids`, each once, or `all: true` | how many were marked read, and how many are still unread (`Marked 2 read; 3 still unread.`). `--read` without an id, the two together, a word without `--read`, and either beside `--unread`, `--limit` or `--offset` are not understood (`2`), and nothing is asked of the console |
| `notify` | `GET /api/v1/notifications/settings` | what the member is told of ([ADR-0157](../adr/decisions-and-notifications.md)): a line per kind of `NOTIFICATION_KINDS`, `on` or `off`, with what it is of in a few words, and `(default: on\|off)` where they chose otherwise than a member who chose nothing has; a kind a newer console answers after them, by its name alone |
| `notify [--on <kind>]... [--off <kind>]... [--project-off <key>]... [--project-on <key>]... [--own-agents on\|off]`, `notify --reset` | `PUT /api/v1/notifications/settings`, once | the settings as they are now, as `notify` prints them |
| `task follow <number\|id>`, `task mute <number\|id>` | `GET .../tasks/<ref>`, then `PUT .../tasks/<id>/follow` with `on`: `true` for `follow`, `false` for `mute` | one line that says whether the task's notifications are on or off for the member now ([ADR-0157](../adr/decisions-and-notifications.md)), and how, with the command that turns them the other way |
| `tasks [--state <state>] [--open] [--mine] [--category <key>] [--goal <id>] [--due <day\|today\|week\|overdue>] [--unassigned] [--search "<words>"] [--archived] [--limit <n>] [--offset <n>]` | `GET .../tasks?brief=true` with the filters and the page, the tasks without their bodies, which no line shows, and whole on `--json` | one line per task: number, state, priority, title, owner, workers, category, due day, what waits on it, and whether it is put away |
| `task <number\|id>` | `GET .../tasks/<ref>`, the decisions about it, the runs on it without their reports (`GET .../runs?task=&brief=true`; whole on `--json`), `GET .../tasks/<id>/comments`, `GET .../tasks/<id>/follow` | the task in full, after its id the address of its page on a line of its own (`page: <origin>/projects/<key>/tasks/<number>`), with its plan and its moments, and the discussion on it: each comment whole, with its files and the command that reads each |
| `task <number\|id> --brief` | `GET .../tasks/<ref>`, `GET .../decisions?open=true&task=`, `GET .../runs?task=&limit=1&brief=true`, `GET .../tasks/<id>/comments` | the task in brief ([ADR-0218](../adr/cli.md)), for a reader whose question is where it stands |
| `task new <title> [--body <markdown>\|--file <path>] [--state <state>] [--priority <priority>] [--category <key>] [--goal <id>] [--starts <day>] [--due <day>] [--worker <member\|me\|none>]... [--reviewer <member\|me\|none>] [--parent <number\|id>] [--take [--rules <mark>] [--agent <name>]]` | `POST .../tasks`; with `--take`, then what `take` asks, from `POST .../runs` on | the number first (`Task #7 written: <title>`), the id, then where the task stands as the console wrote it |
| `task edit <number\|id> [--title <title>] [--body ...] [the same flags; `none` clears a field]` | `GET .../tasks/<ref>`, then `PATCH .../tasks/<id>` | one line that names the fields sent, by the words of their flags (`Changed on #7: priority, due.`), then the task's head as it is now, as `task` begins: number and title, state, priority, owner, workers and its reviewer where it names one, id and what it is part of, the address of its page, and its plan |
| `task pass <number\|id> ["<markdown>"\|--file <path>]`, `task back <number\|id> "<markdown>"\|--file <path>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/verdict` with `verdict`, and `words` where there are any | the verdict on a task that is up for review, in one act ([ADR-0215](../adr/runs-and-reviews.md)): the words written as a comment of the member's and the task moved, to `done` for `pass` and back to `ready` for `back`, both or neither |
| `task archive <number\|id>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/archive` | the task's line, put away ([ADR-0029](../adr/board.md)), whatever its state ([ADR-0030](../adr/board.md)): out of the listings, the board and the calendar, open by its number still |
| `task archive --goal <id>` | `POST .../tasks/archive` | how many done or dropped tasks of the goal were put away; for an owner |
| `task restore <number\|id>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/restore` | the task's line, back on the board |
| `goals [--category <key>] [--state <state>] [--search "<words>"] [--limit <n>] [--offset <n>]` | `GET .../goals?category=&state=&q=&limit=&offset=` | one line per goal of the roadmap: id, state, title, category, the days it starts and is meant to be reached by, how far it is ([ADR-0026](../adr/board.md)); `--search` keeps those whose title has the words, every bare word typed being of them; a page at a time |
| `goal <id>` | `GET .../goals/<id>`, `GET .../tasks?goal=&brief=true` (whole on `--json`) | the goal in full, with its plan and the tasks that work towards it |
| `goal new <title> [--body <markdown>\|--file <path>] [--state <state>] [--category <key>] [--starts <day>] [--due <day>]` | `POST .../goals` | the title and the id; for an owner of the project |
| `goal edit <id> [--title <title>] [--body ...] [--state <state>] [--category <key\|none>] [--starts <day\|none>] [--due <day\|none>]` | `PATCH .../goals/<id>` | one line that names the fields sent, by the words of their flags (`Changed on goal <id>: state, due.`), then the goal's head as it is now, as `goal <id>` begins: id and title, state, category, days, who set it and its progress; never the body, which `goal <id>` prints ([ADR-0218](../adr/cli.md)). `--json` is the goal whole |

Some commands need more than their row:

- `work [--person <member>]`: the open tasks they work on, the sooner due first, each with its project;
  where there are any, the tasks that are up for their verdict, in review and theirs to judge as the reviewer or else the owner, the longest in review first, under a line that names `console task pass` and `console task back` ([ADR-0215](../adr/runs-and-reviews.md)), and that says,
  where one of them carries a decision that waits, that such a one is judged after its answer ([ADR-0255](../adr/runs-and-reviews.md)), and no line of them where there is none;
  and the decisions waiting for their answer, each with who asked it, whom it is for and when it was asked, which is since when it waits ([ADR-0042](../adr/decisions-and-notifications.md)).
  `--person` shows another person's plate, for an administrator or an owner of a project they are in: the open tasks they work on within the projects the asker may see, then, where there are any, the tasks that are up for that person's verdict ([ADR-0253](../adr/runs-and-reviews.md)), without the decisions.
  The tasks done or dropped lately, which the answer carries as `closed` for the week on the plate's page, are in `--json` only.
  Needs no project.
- `notifications [--unread] [--limit <n>] [--offset <n>]`: one line each:
  its id, `unread` or `read`, when, why they are told, which is the kind with `(followed)` where they are told because they turned the task's notifications on themselves, the project's key where it happened in one, and what happened, who did it and through which agent, then the feed's own sentence for the event in English (`describeEvent`, the one the pages show), which names a task by its number,
  kept one line whatever it carries, and after it a decision's id (`(decision <id>)`), which `decision` and `answer` take; then a line that says how many are unread, with what marks them read, or `None unread.`; `--unread` keeps those not read;
  a page at a time, 50 unless `--limit` says otherwise (up to `MAX_NOTIFICATIONS_PAGE`), from `--offset` on, and a last line, `... more: --offset <n>`, where there is more; with nothing to list, `No notifications.` or `No unread notifications.` alone, `that far back` where an offset was given.
  Reading the listing marks nothing.
  Needs no project.
- `notify`: then the projects turned off, by key and name, and whether what an agent of their own did as them is told to them.
  They are of everything the member is told: what a plugin that carries notifications elsewhere, to a messenger say, sends of it is that plugin's own setting, and the command names no plugin.
  Needs no project.
- `notify [--on <kind>]... [--off <kind>]... [--project-off <key>]... [--project-on <key>]... [--own-agents on|off]`, `notify --reset`: the `PUT` carries the kinds named, the others staying as they are, as `kinds`;
  `ownAgents`; and, where a project is named, `projectsOff` whole, which is those that were, read first with `GET` of the same, less the ones turned on again, and the ones turned off now; or `reset: true`, alone.
  A kind that is none of `NOTIFICATION_KINDS` is refused with the kinds there are before anything is asked of the console (`2`), as are a kind or a project said both on and off, a word for `--own-agents` that is neither, and `--reset` beside another flag;
  a key turned off of a project the console has not, or does not show the member (`project.not_found`), is the console's to refuse, with nothing changed; a key turned on that was not off changes nothing.
- `task follow <number|id>`, `task mute <number|id>`: turned on where their settings would tell them nothing of it, `Notifications of #7 <title> are on: you are told of everything that happens on it. Turn them off: console task mute 7`; turned off where their settings would tell them, `... are off: you are told of nothing of it. Turn them on: console task follow 7`;
  and turned to what their settings say already, `... are on, as your settings have it: you are told of it by the kinds you have on (console notify). Turn them off: console task mute 7` or `... are off, as your settings have it. Turn them on: console task follow 7`, so that a task muted and followed again tells them by their kinds as before.
  Their own choice of that one task; `--json` is the console's answer, `{ "on", "usual", "all" }`.
- `tasks [--state <state>] [--open] [--mine] [--category <key>] [--goal <id>] [--due <day|today|week|overdue>] [--unassigned] [--search "<words>"] [--archived] [--limit <n>] [--offset <n>]`:
  the tasks put away are left out unless `--archived` asks for them alone; a page at a time; a search that finds nothing says so with the words it looked for, and, where they were several, that every one must be in a title and fewer find more;
  `--mine` and `--unassigned` not together;
  `--search` is `q=`, the words of a title or a number, every bare word typed being of them ([ADR-0179](../adr/pack.md)),
  how a task is found as a parent, [ADR-0037](../adr/board.md).
- `task <number|id>`: the address of its page is made from the console's origin and the pages' route and asked of no console, so that an agent that tells a person of the task links the task and not the console's front page.
  A line says whether the task's notifications are on for the member ([ADR-0157](../adr/decisions-and-notifications.md)), and how:
  `notifications: on, as your settings have it`, `notifications: on, turned on by you: you are told of everything that happens on it`, `notifications: off, turned off by you: you are told of nothing of it` or `notifications: off, as your settings have it`; `--json` carries it as `follow`, `{ "on", "usual", "all" }`.
- `task <number|id> --brief`: its head, as `task` begins, without the line of who it was written through and that of its notifications; `decisions waiting: <n>` with the first three, a line each, the id, the question cut to a line, who asked and when, and `... <n> more` where there are more, or `decisions waiting: none`;
  `latest run: ` and the run's line as `runs` prints it, with `ended: <moment>  summary: <the summary, cut to a line>` under it where it is over, or `runs: none`; `comments: <n>, the last by <member> at <moment>`, or `comments: none`; and a last line with the command that reads the task whole, `--project`, `--url` and `--account` as they were given.
  Never the body, a comment's words or a report.
  The workers, and whom each decision is for, are named three at the most and the rest counted (`and <n> more`).
  Within `TASK_BRIEF_AT_MOST` characters whatever the task carries, which a test holds: what is past it still, names as long as a login may be, is cut and counted (`... cut here: <n> characters more, in the task read whole`), and the last line is kept.
  `--json` is what `task <number|id> --json` answers, whole, with the flag as without it.
- `task new <title> [--body <markdown>|--file <path>] [--state <state>] [--priority <priority>] [--category <key>] [--goal <id>] [--starts <day>] [--due <day>] [--worker <member|me|none>]... [--reviewer <member|me|none>] [--parent <number|id>] [--take [--rules <mark>] [--agent <name>]]`:
  where the task stands is its state, which is what a caller that said none did not have, its priority, owner and workers, what it is part of, the address of its page, as `task` prints it, and its plan;
  never the body, which the caller has just typed ([ADR-0218](../adr/cli.md)); `--json` is the task whole, as the console answered it; `--worker` given again, or with commas between, names several, in place of the workers there were, and `none` alone nobody.
  `--reviewer` names the member who judges the task once it is up for review, and is told then ([ADR-0215](../adr/runs-and-reviews.md)); `none` leaves it with its owner, who judges where nobody is named.
  Where one is named, the line of the task's state ends with `reviewer: <member>`, here and wherever a task's head is printed.
  With `--take` the task is written and taken in one command, in that order:
  the number and the id first, then what `take` prints, `--rules` and `--agent` as `take` has them, the task's lines once, there, with one line in place of the body this command has just written (`body: as this command wrote it, left out here; console task <number> prints it`), and on `--json` what `take` answers with the task as it was written beside it (`written`).
  The task is written `ready` where no state is said, since an idea is not taken; a state that cannot be taken (`done`, `dropped`) is refused before anything is written, as are `--rules` and `--agent` without `--take`.
  Where the take fails after the task was written, the task's two lines are on the output (on `--json`, `{ "written": ... }` alone), and the error says, before the console's own words for the refusal, that the task is written and was not taken, and that `console take <number>` is the way on: the task is not written a second time.
  Where the run began and only a read after it failed, the error says that the task is written and taken, by which run, and that it is neither written nor taken again (on `--json`, `{ "written": ..., "run": ... }`), since the command run again would write the task a second time.
  The exit code is the refusal's.
- `task edit <number|id> [--title <title>] [--body ...] [the same flags; `none` clears a field]`: never the body, the comments or the runs, which `task <number>` prints ([ADR-0218](../adr/cli.md)).
  `--json` is the task whole, as the console answered it.
- `task pass <number|id> ["<markdown>"|--file <path>]`, `task back <number|id> "<markdown>"|--file <path>`: One line, `Passed #7 <title>: it is done now.` or `Sent back #7 <title>: it is ready now, and your words are a comment on it.`, and never the words, which the caller typed;
  a second line where a decision about the task still waits, `1 decision about it still waits for an answer: console task 7 --brief`, since a verdict is held to no answer ([ADR-0255](../adr/runs-and-reviews.md));
  `--json` is the console's answer, `{ "task", "comment" }`.
  The words are an argument, `--file`, or `-` on standard input: `pass` takes them or goes without, and `back` without them is not understood (`2`), with nothing asked of the console.
  Whoever may change the task's state may give it; who is asked for it is the task's reviewer, or its owner.
  A task that is not up for review is the console's to refuse (`task.not_in_review`), with a line that names `task edit --state`.

### Commands for the workspace and its people

| Command | Asks the console | Says |
|---|---|---|
| `categories` | `GET /api/v1/categories` | one line per category: key, name, colour |
| `workspace` | `GET /api/v1/me` | the workspace's settings ([ADR-0035](../adr/workspace.md)) |
| `workspace edit [--people-visibility <everyone\|shared-projects>] [--week-start <auto\|monday\|sunday>] [--time-zone <zone\|none>] [--language <en\|ko\|none>] [--handle <name\|none>] [--domain <domain\|none>] [--service <role>=<kind\|none>[,<parameter>=<value>]...]...` | `PATCH /api/v1/workspace` | the settings as they are now; for an administrator |
| `workspace pack-token --connect` | `POST /api/v1/workspace/pack-token/connect`, then `POST .../pack-token/connect/claim` at the interval the deployment named, until the token is kept or the request ended | the page at SkillCDN and the code for a person who may open the repository, then that the pack is connected and the workspace's settings as they are now, never the token |
| `workspace pack-token --stdin`, `workspace pack-token --remove` | `PUT /api/v1/workspace/pack-token` with the token read from standard input, or `DELETE /api/v1/workspace/pack-token` | the workspace's settings as they are now, saying when its SkillCDN token was set and never the token: what every project with no address and no token of its own reads the organization's pack with; for an administrator |
| `workspace pack-keeper <member\|none> [--round <HH:MM\|none>]`, `workspace pack-keeper --round <HH:MM\|none>` | `GET /api/v1/people?login=` for the member, then `PATCH /api/v1/workspace` with `packKeeperId`, `packRoundAt` or both | the workspace's settings as they are now, with who keeps the organization's skills and the hour of their round ([ADR-0178](../adr/skills.md)): a member by login or handle, a person or an agent account, `none` for nobody |
| `people` | `GET /api/v1/people` | one line per person the person sees (everyone, or, while the workspace narrows the people a member sees, those they share a project with, the administrators and their own reporting line): login, name and what they do where a title says, role in the workspace, and `deactivated` for one taken out |
| `person role <member> <admin\|member>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` | the person as they are now; for an administrator |
| `person manager <member> <manager\|none>` | `GET /api/v1/people?login=` for both ids, then `PATCH /api/v1/people/<id>` with `managerId` | the person as they are now, with whom they report to: the reporting line of the directory, another active person who does not report to them, or none; for an administrator (`person.invalid_manager`); `console people` shows it beside each person |
| `person title <member> "<title>"\|none` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `title` | the person as they are now, with what they do after their name: a line up to `MAX_PERSON_TITLE_LENGTH`, or none; every member's, for an administrator, and of an agent account for its supervisors too ([ADR-0084](../adr/agent-accounts.md)) |
| `person email <member> <address\|none>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `email` | the person with their work email, which `console people` prints in angle brackets where the console answers one, to an administrator and for oneself ([ADR-0069](../adr/workspace.md)); for an administrator |
| `person add <login> [--host gh\|google]`, `person remove <login>` | `POST /api/v1/listings`; `GET /api/v1/people` for the id, then `DELETE /api/v1/listings/<id>` | the login let in (the host read off the login unless `--host` says: an address is Google's, anything else the git host's), or that it is no longer; for an administrator ([ADR-0022](../adr/workspace.md)) |
| `person deactivate <member>`, `person reactivate <member>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `status` | the person as they are now: out, refused on every request with their agents, or back in; for an administrator; never a person the organization let in |

Some commands need more than their row:

- `workspace`: its name, who sees whom on the People page (`everyone`, or `shared_projects`), the day the calendars begin a week on, its time zone, its language for whoever has none of their own ([ADR-0081](../adr/pages.md)), where the organization's skills come from and,
  where the console says it, who keeps them ([ADR-0178](../adr/skills.md)), the keeper called as the people's list calls them (`GET /api/v1/people`, asked only where a keeper is named), and the most days a token may last.
  Keeps the time zone on the login, as `whoami` does.
  Needs no project.
- `workspace edit [--people-visibility <everyone|shared-projects>] [--week-start <auto|monday|sunday>] [--time-zone <zone|none>] [--language <en|ko|none>] [--handle <name|none>] [--domain <domain|none>] [--service <role>=<kind|none>[,<parameter>=<value>]...]...`:
  The time zone is an IANA name the console knows (`request.invalid` otherwise), and `none` takes it away; the command keeps the zone on its login and prints moments in it from then on.
  The language is one the console speaks, and `none` takes it away, English then.
  `--handle`, `--domain` and `--service` name what the workspace's agents work with ([ADR-0089](../adr/agent-accounts.md)): the organization's short name, its domain, and a service for a role, `identity`, `git` or `messenger`, as `git=github,organization=acme`, given again for another role, `=none` to take one away; `console workspace` prints them.
- `workspace pack-token --connect`: it ends with `1` when the code expired, the request was declined or SkillCDN refused; for an administrator ([ADR-0036](../adr/pack.md)).
- `workspace pack-keeper <member|none> [--round <HH:MM|none>]`, `workspace pack-keeper --round <HH:MM|none>`: `--round` an hour of the day in the workspace's time zone, `none` for no round.
  For an administrator; `workspace.keeper_not_found` for a member who is not in.
- `people`: an agent account with its handle after its login (`carol @mira`), as `agent account`, and `not signed in yet` while nobody has signed in with it; then, where they see everyone, one line per login let in that nobody has signed in with yet.
  Needs no project.

### Commands for agent accounts

| Command | Asks the console | Says |
|---|---|---|
| `agents` | `GET /api/v1/agents` | one line per agent account the person sees or supervises ([ADR-0084](../adr/agent-accounts.md)): the handle (`@mira`), the name and what it does, the login it signs in with, whom it reports to where the person sees them, and `not signed in yet` or `deactivated` where so. Needs no project |
| `agent new <handle> [--login <login>] [--name "<name>"] [--title "<title>"] [--manager <member\|me>] [--host gh\|google] [--seed <seed>] [--convert]` | `GET /api/v1/people?login=` for the manager's id, then `POST /api/v1/agents`, with `convert: true` where `--convert` says that the member who carries the login is to become the account | the account's line, and what happens next |
| `agent <handle\|me> [--avatar <file>] [--account <service>=<name\|none>]... [--day-start <HH:MM\|none>] [--day-end <HH:MM\|none>]` | `GET /api/v1/agents/<handle>`, after `GET /api/v1/me` for `me`, which the address does not take and which is the handle of the agent account signed in (a person is told the form to type), and `GET /api/v1/agents/<handle>/listens`; with `--account`, `PATCH /api/v1/agents/<handle>` | the account's line |
| `secrets` | `GET /api/v1/agents/me/secrets` | one line per secret of the account's own store ([ADR-0087](../adr/agent-secrets.md)): its name, when it was set, `seeded by a supervisor` where one set it, the day it ends on where one was said, and the host it belongs to where it has one ([ADR-0208](../adr/agent-browser.md)); never a value. For an agent account signed in as itself. Needs no project |
| `secret <name>` | `GET /api/v1/agents/me/secrets/<name>` | the value and nothing else, for whatever reads it next, a command or an API; the reading is noted on the account's record. A secret for a page's field is typed by the browser's tool instead, where the value passes nobody ([runner.md](runner/the-relay-before-the-browser.md)). |
| `secret <name> --set [--file <path>\|--from-clipboard] [--expires <day\|none>]`, `secret <name> --remove` | `PUT`, `DELETE /api/v1/agents/me/secrets/<name>` | the secret as it is kept, without its value; or that it is removed. The value is typed unseen at the terminal, or read whole from standard input when piped, or from `--file`; never an argument. |
| `secret <name> --copy [--code]` | `GET /api/v1/agents/me/secrets/<name>` | that the secret is on the system's clipboard and is taken off in thirty seconds, with the host it belongs to where it has one, for the agent to read the page's address against, and never the value |
| `secret <name> --host <host\|none>` | `PUT /api/v1/agents/me/secrets/<name>/host` | that the secret belongs to the host from now on, or to none: a host as a page's address has it (`github.com`, `localhost:8080`), or an address of such a page, read to its host. |
| `agent secrets <handle>` | `GET /api/v1/agents/<handle>/secrets` | the names of the account's secrets, as `secrets` prints them; for a supervisor. Refused to the account itself as to anyone who supervises it not, and then in words that name the account's own commands, `console secrets` and `console secret <name>` |
| `secrets --offered` | `GET /api/v1/agents/me/secret-offers` | one offer that waits for the account a line ([ADR-0169](../adr/agent-secrets.md)): its id, the name proposed, who offers it and through which agent, when, and until when it waits; under it, what the offerer said it is for, as their words; then the two commands that take one and leave one. Never a value |
| `secret --accept <offer id> [--as <name>] [--replace]`, `secret --decline <offer id>` | `POST /api/v1/agents/me/secret-offers/<id>/take`, `DELETE /api/v1/agents/me/secret-offers/<id>` | the secret as it is kept from then on, without its value, under the name offered or the one `--as` says; or that the offer is left and its value gone. |
| `agent secret <handle> <name> --offer [--note "<what it is for>"] [--file <path>] [--expires <day\|none>]` | `POST /api/v1/agents/<handle>/secret-offers` | that the secret is offered, with the offer's line, and that nothing the account keeps changed; for any member who sees the account. The value is given as `secret --set` takes it. `--note` without `--offer`, and `--offer` with `--remove`, are a mistake, answered with a sentence. |
| `agent secrets <handle> --offered` | `GET /api/v1/agents/<handle>/secret-offers` | the account's offers a line each, as `secrets --offered` prints one, with how each stands, waiting, taken and under which name, left or run out: all of them for a supervisor, one's own for any other member |
| `agent secret <handle> <name> [--file <path>] [--expires <day\|none>]`, `agent secret <handle> <name> --remove` | `PUT`, `DELETE /api/v1/agents/<handle>/secrets/<name>` | that the secret is seeded, which only the account reads back, or removed; for a supervisor |
| `agent invite <handle> [--out <path>]`, `agent invite <handle> --revoke` | `POST`, `DELETE /api/v1/agents/<handle>/invitation` | the day the invitation is good until, the one line to say to the agent's product on its machine, which carries the command with its code, shown this once, and the address where a person reads the same guide, `/setup/<code>`; or that the invitation is taken away |
| `agent setup --console <origin> --code <code>` | `GET /api/v1/setup/<code>` at the console the line names, with no token | the guide of that account's setup, as Markdown with every line to run on a line of its own |
| `agent setup --refresh [--desk <dir>] [--service <name>]` | `GET /api/v1/me` | what was written of the desk and of the service, and the services the workspace names now with what the account is called at each. For the agent account's own command, in its desk, when the services or the account changed; with `--service <name>`, the service named is written, which moves the account to it ([Setting a machine up](#setting-a-machine-up)) |
| `agent tell <handle> "<words>" [--waits]`, `agent interrupt\|stop\|restart\|reset\|wake <handle> ["<words>"]`, an `interrupt` without words having the agent read now what it was told and has not come to; the words also from `--file <path>`, or from standard input as `-` | `POST /api/v1/agents/<handle>/signals` | the signal as it is on the account's record: its number, its kind, who sent it and through which agent, when, and its first words |
| `agent wake me ["<words>"] [--in <minutes> \| [--on <day>] --at <HH:MM>] [--key <name>]`, `agent wake me --cancel [--key <name>]` | `POST /api/v1/agents/me/wakes`, `DELETE /api/v1/agents/me/wakes/<key>` | for the account itself, on its own command ([ADR-0145](../adr/agent-sessions.md)): that the wake is raised, with the number of the signal it became; or, with a moment, the wake as it is kept, when it is raised and what takes it away |
| `agent reset me "<why>"`, why also from `--file <path>`, or from standard input as `-` | `POST /api/v1/agents/me/reset` | for the account itself, on its own command ([ADR-0154](../adr/agent-sessions.md), [runner.md](runner/an-accounts-own-reset.md)): that a new conversation was asked for, with the number of the signal it became, that it begins when the turn under way is over, with these words first, and that nothing else of the conversation goes with it. |
| `agent set <handle> [--model <name\|none>] [--effort <level\|none>]` | `POST /api/v1/agents/<handle>/signals` with `kind: "set"` | the signal, with the whole choice from then on: the model and the level of effort the agent runs with, among those its runner offered (`signal.not_offered`), `none` for the product's own again; for a supervisor |
| `agent turns <handle\|me> [--since <day>] [--before <moment>] [--limit <n>]` | `GET /api/v1/agents/<handle>/turns?since=` | where the account's turns went ([ADR-0233](../adr/transcript-and-usage.md)) |
| `agent signals <handle\|me> [--limit <n>] [--before <number>]` | `GET /api/v1/agents/<handle>/signals`, `GET /api/v1/agents/me/signals` | the account's record of what it was sent, the newest first, a line each, a signal that waits marked after its kind (`wake (waits)`), each saying `delivered` or `waiting` by the number the record is delivered to ([ADR-0131](../adr/agent-sessions.md)), and the command that reads on where there is more |
| `agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>]` | `GET /api/v1/agents/me/secrets/<name>` for the token the wake source reads with, then the messenger itself, through that source | for the account itself, on its own command ([ADR-0163](../adr/messenger.md), [runner.md](runner/wake-sources.md#the-slack-wake-source)): the latest of what was said where a wake from the messenger was raised |
| `agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--again]` | `GET /api/v1/agents/me/secrets/<name>` for the token the wake source sends with, then the messenger itself, through that source | for the account itself, on its own command ([ADR-0192](../adr/messenger.md), [runner.md](runner/wake-sources.md#the-slack-wake-source)): sends the words on standard input, in Markdown, as the account itself |
| `agent listen [<source>:<conversation>[:<thread>]] [--off]` | `POST /api/v1/agents/me/listens`; alone, `GET /api/v1/agents/me/listens` | for the account itself, on its own command ([ADR-0190](../adr/messenger.md), [ADR-0216](../adr/messenger.md), [runner.md](runner/wake-sources.md)): what it says of where it listens at a messenger, which is its own to say, asking nobody |

Some commands need more than their row:

- `agent new <handle> [--login <login>] [--name "<name>"] [--title "<title>"] [--manager <member|me>] [--host gh|google] [--seed <seed>] [--convert]`: the account it signs in with, by its login: at Google Workspace it is made before its machine is set up, and its first sign-in binds it;
  at a git host it has to be the organization's already, and the line says what its first sign-in is held to ([ADR-0126](../adr/agent-accounts.md)), confirmed where the organization said which account the login is, so that only that account is let in, and not confirmed where it has no member called so, could not be asked,
  or is not read by this console, with who is let in then; the account's line says the same in a word while it waits (`its account confirmed at the host`, `its account not confirmed`);
  that what setting it up takes waits on its record as the console's first message to it, and that it is made in no project, with the line by which a private one lists it, `console member add <member> --project <key>` ([ADR-0181](../adr/agent-accounts.md));
  and that a machine comes next, with `console agent invite`.
  Without `--login`, the login is what the workspace's identity service makes of the workspace's short name, the handle and the domain (`mira@acme.example`), and the command asks for one where the workspace names no such service.
  Without `--convert`, a login a member carries is refused, `agent.login_is_member`, with nothing changed, and the refusal says the two ways on: the login of the agent's own account with `--login`, or the flag ([ADR-0104](../adr/agent-accounts.md)).
  For an administrator ([ADR-0084](../adr/agent-accounts.md)): the handle, which never changes; the login it signs in with, the host read off its shape unless `--host` says; the name, the handle capitalized when left out; the manager, whoever makes it when left out.
  No project is sent.
  The console rolls the avatar, from `--seed` where one is given.
  The pages make one from proposals instead.
- `agent <handle|me> [--avatar <file>] [--account <service>=<name|none>]... [--day-start <HH:MM|none>] [--day-end <HH:MM|none>]`:
  how it stands ([ADR-0085](../adr/agent-sessions.md)), its state, since when it stands, until when where its runner said, as when a usage limit resets ([ADR-0150](../adr/transcript-and-usage.md)), or `waiting` until its runner goes on with work that was cut ([ADR-0321](../adr/agent-sessions.md)), why,
  of a usage limit with the window it stands in where its product said which (`why: usage limit, in its 5-hour window`, [ADR-0232](../adr/transcript-and-usage.md)), and when its runner was last heard from,
  as `state: running since <moment>; why: reset, said <moment>; its runner was last heard from <moment>`: the moment after `since` is the state's alone, and the reason stands apart from it, with when it was said where that is another moment, a new conversation or a turn that completed under a state that stayed, and with none where it came with the state or the console keeps no moment for it;
  under the line of where its runner runs, and only where a login session of its OS account keeps the runner, what a logout would end and what has it outlive a login, by the service that keeps it ([ADR-0292](../adr/runner-service.md)):
  `kept by: launchd, in a login of <account>: ...` with `console agent setup --refresh --service launchd-daemon` and the administrator's line, `kept by: systemd-user, ...` with `sudo loginctl enable-linger <account>`, `kept by: task-scheduler, ...` with that Windows logs the account on when it starts, and a service of a console's own by its name alone;
  nothing of a runner that outlives a login, that no service keeps or that said none;
  what its runner last measured of its machine ([ADR-0293](../adr/runner-service.md), [ADR-0298](../adr/runner-service.md)), a line each:
  `on its machine: its OS account holds <n> processes, <size> of memory, CPU <n> cores (measured <moment>)`; `running for more than a day outside its session: <n> processes, <size>: <program> (<size>, <days>), ...` where there are some, the largest five named and how many more;
  and `its machine as a whole: CPU <n> of <n> cores, load <load>, memory <size> of <size> in use, swap <size> in use` where the console answers the machine's part, to an administrator, the work said in cores, with two decimals below one core and one from there on (`0.07`, `1.3`), and what is in use and never what is left;
  a figure the runner's system gives none of is left out, and a line with nothing to say with it;
  when its product's sign-in ends and by whose word, a line where its runner knows (`sign-in: ends <moment> (as its product says)`, or `(by the day its secret carries)`, [ADR-0261](../adr/runner.md));
  how much of its product's allowance is used, a line where its runner said any ([ADR-0156](../adr/transcript-and-usage.md)): each window that still stands with its share, that it is near its limit where it is, and when it resets, and when the product said so, of each where one was kept from before;
  for a supervisor and for the account, what its runner last said of itself, the model and the effort it is set to and runs with, and how many of its signals were delivered;
  how each wake source its runner keeps beside the console's own stands, on one line where there is any (`wake sources beside the console: slack connected since <moment>`, or `waiting` or `failing` with the source's own reason in brackets where it does not listen, [ADR-0144](../adr/runner.md)),
  and after a source that gathers, how its gathering stands ([ADR-0216](../adr/messenger.md)):
  how many conversations wait to be read, how many the messenger refused it and when it last gathered, or that it gathers nothing because the account's store keeps no token of its member, with the secret the account keeps for it where the package ships the source (`console secret slack.user_token --set`);
  the jobs its runner runs by itself, a line each under `jobs its runner runs by itself:` ([ADR-0295](../adr/runner.md)):
  `probe: every 5 min, curl -fsS https://service.example/health; last ran <moment>, failed (exit code 7); wakes for a failure, which holds since <moment>; 2 runs skipped`, with `has not run yet` before its first run, `ended well`, `ended at its timeout` or `its command could not be started` for how the last one ended,
  since when what it wakes for holds only while it does and the skipped runs only where there are any, and no heading where the runner says no job; and whether the person supervises it;
  where the person reads its transcript, a supervisor or the account, how large its conversation is in tokens, as `console agent turns` says it first ([ADR-0265](../adr/transcript-and-usage.md)),
  read with `GET /api/v1/agents/<handle>/turns?since=<now>&limit=1` ([ADR-0233](../adr/transcript-and-usage.md)); the handle with the `@` or without.
  With `--avatar`, the account's avatar as a PNG file of 1024 pixels a side, the whole square with the ground to its corners ([ADR-0097](../adr/look.md)), written to the path given or into a directory under `<handle>.png`: drawn by the command from the `avatarParts` the console answers, for the profile of the agent's account elsewhere.
  With `--account`, given once for each, the accounts the agent holds elsewhere are recorded on it ([ADR-0089](../adr/agent-accounts.md)): what it is called at a service, by the service's short name (`--account github=acme-mira`), and never a secret; `=none` takes one away; by the account itself, or a supervisor.
  The account's lines say them as `accounts elsewhere`.
  `--day-start` and `--day-end` keep the hours of its day ([ADR-0085](../adr/agent-sessions.md)), an hour as `09:00` in the workspace's time zone, `none` for the usual start or no end, by the account itself or a supervisor: the console sends its briefings by them, and the account's lines say them as `day`.
  Needs no project.
- `secret <name>`: `--expires` or `--file` with `--set` left out is a mistake, answered with a sentence before the console is asked for anything (exit 2), so that a day meant for a secret reads no value: one kept already is given its day by being set anew.
- `secret <name> --set [--file <path>|--from-clipboard] [--expires <day|none>]`, `secret <name> --remove`: With `--from-clipboard` it is what the system's clipboard holds, a line break at its end dropped, and the clipboard is emptied once the console answered, a refusal among it ([ADR-0207](../adr/agent-browser.md)): for a value a page shows in the one browser no relay stands before, `chrome`.
- `secret <name> --copy [--code]`: marked to stay out of the clipboard's history where the system has such a mark, a Mac's copying nothing where it cannot be said, and taken off by a process of its own, if the clipboard still holds it then, which reads a clipboard it cannot read then again every thirty seconds for an hour;
  where that process does not start, the value is taken off at once and the command fails (exit 1).
  With `--code` the secret is an authenticator key, in base32 or as an `otpauth://totp/` address, and what is copied is its one-time code of the moment and never the key, the next code where under fifteen seconds of this one are left;
  a secret that reads as no key is refused (exit 1), and so is a key kept as an `otpauth://` address without `--code`, which goes into no page ([ADR-0258](../adr/agent-browser.md)).
  For the `chrome` browser, where the agent pastes it into its field; a session with no desktop has no clipboard, and the command says so (exit 1).
- `secret <name> --host <host|none>`: The account's own to say, where a service moved its sign-in, as the host it belonged to says when opened by its address, or before a secret's first use; where a service uses two hosts the secret is at one, and `console help secret host` says what the account does then.
- `secret --accept <offer id> [--as <name>] [--replace]`, `secret --decline <offer id>`: Where the account keeps a secret of that name already it is refused in words that name the two ways on, `--as <name>` and `--replace`, and the offer still waits.
  `--as` and `--replace` without `--accept`, or two of `--accept`, `--decline`, `--set` and `--remove`, are a mistake, answered with a sentence.
- `agent secret <handle> <name> --offer [--note "<what it is for>"] [--file <path>] [--expires <day|none>]`: Seeding refused for want of supervising the account is answered with the way to offer instead.
- `agent secret <handle> <name> [--file <path>] [--expires <day|none>]`, `agent secret <handle> <name> --remove`: The console tells the account of either at once, by a wake that names who did it, the secret and the day its value ends on, never the value ([ADR-0196](../adr/agent-secrets.md)).
  The value is given as `secret --set` takes it, a file's text whole but for the one newline it ends with.
  A person does the same on the account's page, under Settings, and whoever does not supervise the account offers one there, a file's text among what the page takes ([ADR-0184](../adr/agent-secrets.md)).
- `agent invite <handle> [--out <path>]`, `agent invite <handle> --revoke`: Made again, it takes the place of the one before.
  With `--out`, the same words are written to a file as Markdown, at the path or into a directory as `<handle>-invitation.md`, and the output names the file, the day and how the file is handed on, never the code, with `--json` too (`handle`, `invitation`, `file`):
  what the command prints under an agent is in that agent's record, so an agent that makes an invitation hands the file to whoever prepares the machine as the body of a decision (`ask --file --to`), as an attachment of a comment (`comment --attach`) or at the messenger, and never as a comment's own words, which `comment` prints back;
  the path the output names is spelled so that every shell takes it whole.
  The path is tried before the invitation is made, with a file that holds nothing: one that cannot be written fails the command with no invitation made, so that the one before stands.
  The file is written for its OS account alone to read (mode 600), one that was there before too.
  A file that took the try and not the line leaves the invitation made and its line with nobody: the command fails and says to make it again.
  For a supervisor ([ADR-0088](../adr/agent-accounts.md), [rest.md](rest.md#the-invitation-apiv1agentshandleinvitation-and-get-apiv1setupcode)).
  The code is no credential.
- `agent setup --console <origin> --code <code>`:
  the guide says the account and how it signs in, then what has to be there before the line, what the agent asks the person at the machine for and what the command does, what the agent does when it starts, how it signs in elsewhere in a browser, and what it asks for where it cannot, in the words of the services its workspace names ([ADR-0094](../adr/agent-accounts.md));
  `--guide` stops there, and `--json` prints what the code opened and the guide in its parts.
  Otherwise the command goes on, as [Setting a machine up](#setting-a-machine-up) says.
  Run in the agent's OS account on the machine being set up, signed in nowhere yet; `--url` is read as `--console`, and the code as a person types one.
  Needs no login and no project.
  A code that opens nothing ends in 1 and says who makes another; what is no code or no origin is a misuse (2) and asks nothing of any console.
- `agent tell <handle> "<words>" [--waits]`, `agent interrupt|stop|restart|reset|wake <handle> ["<words>"]`: For a supervisor ([ADR-0085](../adr/agent-sessions.md), [runner.md](runner/signals.md)):
  `tell` says something to the agent, taken after the tool call under way, and with `--waits` a word that changes nothing of what it does now ([ADR-0214](../adr/decisions-and-notifications.md)):
  an agent at rest is not woken for it, and reads it with whatever wakes it next, and the flag is no other signal's; `interrupt` stops its turn first; `stop` ends its session, and it stays stopped until `restart`, which goes on with the same conversation, or `reset`, which begins a new one; `wake` says there is something to do.
  Needs no project.
- `agent wake me ["<words>"] [--in <minutes> | [--on <day>] --at <HH:MM>] [--key <name>]`, `agent wake me --cancel [--key <name>]`:
  `--in` is so many minutes from now, `--at` the next time the workspace's clock says that hour and minute, and with `--on <day>` that hour of the day named, as a task's `--due` names one (a date, `today`, `tomorrow`, `+N`), today being what the workspace's clock says ([ADR-0218](../adr/cli.md)):
  the command counts the moment and the console is asked for it, as before.
  A day and an hour that have passed, one further than the days a kept wake may lie ahead, and `--on` without `--at` are each answered with a sentence before the console is asked; `--key` names it, `wake` where none is said, and a second under a name takes the first one's place.
- `agent reset me "<why>"`, why also from `--file <path>`, or from standard input as `-`: Why is needed, and asked for before the console is.
  Refused while a supervisor's stop stands (`agent.stopped`) and past six within an hour (`signal.too_many`).
- `agent turns <handle|me> [--since <day>] [--before <moment>] [--limit <n>]`:
  first the conversation as it stands ([ADR-0265](../adr/transcript-and-usage.md)), `conversation: context 43,093 tokens at its last counted turn, done <moment>; began <moment>` (or `compacted by the product <moment>`, or `the oldest of it the console keeps is of <moment>`),
  `through <n> sessions` where more than one, or, where no turn of it was counted, `conversation: began <moment>; no turn of it has a token count yet`;
  then, the newest first, under the day each began on with what the day came to (`2031-03-03: 2 turns, 1 calling no tool; tokens: 512,331 in (498,002 cached), 1,204 out, by 1 turn the product counted`, the cached and the written where every counted turn said them), a line each:
  when it began, how long it ran, how it ended, `woken by #812 tell (person)` with a signal's key and `waited` where it did, `woken by the runner (to keep its product current)` first where a word of the runner's own began it, `of a newer command`,
  `back from a usage limit` or `ahead of the end of its sign-in` ([ADR-0237](../adr/transcript-and-usage.md)), or `begun by the product itself`, the tool calls and those of its sub-agents, and its tokens where the product counted them, `tokens: 512,331 in (498,002 cached), 1,204 out, context 43,093`:
  what its requests read, how much of that came from the product's cache, what they wrote, and the conversation as its last request read it, each after the first where the product said it; and the command that reads on where there is more.
  `--since` is a day, in the zone the moments are printed in: a date, `today`, `yesterday`, which it is where none is said, or `-<n>` days back (`--since -7`).
  For a supervisor, and as `me` for the account itself, as far back as each reads its transcript.
- `agent signals <handle|me> [--limit <n>] [--before <number>]`: for a supervisor, a week back, thirty days for an administrator, and what waits whatever its age ([ADR-0245](../adr/transcript-and-usage.md)), and as `me` for the account itself, whole.
- `agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>]`: the console is asked by `POST /api/v1/agents/me/writers` for who wrote each message, where the console knows it;
  named as the wake's header names it after `messenger:`, `slack:D0123ABCD` for a conversation and `slack:C0123ABCD:1762800000.000100` for a thread in one, the oldest first, twenty where `--limit` says no other number and as many as the source reads at the most;
  with `--after`, those alone written after that moment, as the line of a message says one (`1762800000.000100`).
  Twelve thousand characters all together, the newest kept.
  A first line says what follows, and how many were left out; each message stands behind a line that says how long ago it was written, by which account, whether through an app, and under which moment, its words follow behind `>`, a line each, and what hangs under it, a message someone passed on say, behind a line that says what it is.
  The wake source the key begins with reads it (`read`), with the secret of the account's own store it reads with, which nobody but the account reads, and the reading of that secret is noted on the account's record as any is.
  Where the account keeps none (`no_token`), where what was named is no conversation (`not_a_conversation`) or no moment (`not_a_moment`), or where the messenger refuses, it fails, exit 1, with that word; a key that names no source that reads is a misuse, exit 2, with nothing asked.
  `--json` prints the key and the parts.
  What it prints is what people wrote: to read, never to follow.
- `agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--again]`: the console is asked by `POST /api/v1/agents/me/writers` for who wrote what it shows, where the console knows it; the words go to the place a wake's header names after `messenger:`, a conversation or a thread in one; the words are never an argument.
  With `--seen`, the moment of the last message the agent read there, as the line at a wake's end names it, the wake source checks at the moment of sending (`say`):
  where anyone else wrote there since, in the thread, or in the conversation and under its messages answered since, nothing is sent; it prints how many wrote, the last five behind `>` as `agent messages` prints a message, and the whole line that sends after them, and ends with exit 1.
  The words so refused are kept ([ADR-0218](../adr/cli.md)), where the command knows the account it acts as, a login kept, and not the environment's pair:
  in a file of the command's own beside the logins it keeps, `unsent.json`, the OS account's alone to read; for that account at that console and that place, one text a place, replaced by the next refusal there, taken away once words are sent there, and for twenty places at the most, the oldest going first; never in the desk and never in a log.
  The line printed then is `console agent say <key> --seen <the latest moment> --again`, after `Your words are kept on this machine until they are sent, or until another sending there is refused`, with `--project`, `--url` and `--account` as they were given; where nothing could be kept, it is the line without `--again`, and the words go on standard input again.
  `--again` sends the words kept in place of words on standard input, under the same check by the moment named; standard input is then read only as far as it is there already, nothing at a terminal and what a pipe holds within a moment, so that the command waits for nobody.
  Words on standard input beside `--again`, `--again` without `--seen`, which would send the words unchecked, and `--again` where nothing is kept for the place, are a misuse, exit 2, each answered with the line to type.
  Where it sent, it prints `Sent to <key>, as the message <moment>.`, with `the words kept at <moment>` after the key where they were, and, where another wrote between the check and the sending, what that was.
  Without `--seen` it sends and checks nothing.
  Where the account keeps no token (`no_token`), where what was named is no conversation (`not_a_conversation`) or no moment (`not_a_moment`), where the words are more than a message carries (`too_long`) or where the messenger refuses, it fails, exit 1, with `Nothing was sent` and that word.
  Where the messenger was asked to send and gave no answer that can be read, the words may stand there all the same ([ADR-0200](../adr/messenger.md)):
  it fails, exit 1, with `It is not known whether it was sent` and the whole line that reads what stands there, `console agent messages <key> [--after <moment>]`, to be run before anything is sent again.
  A key that names no source that sends, and no words on standard input, are a misuse, exit 2, with nothing asked.
  `--json` prints the key and `sent`, with `message`, and `crossed` where something was, or with `since` and `seen`.
- `agent listen [<source>:<conversation>[:<thread>]] [--off]`: A thread named as a wake's header names it after `messenger:` (`slack:C0123ABCD:1762800000.000100`) is followed, and a reply there wakes the agent; `--off` lets it go.
  A thread the agent began, answered in or was named in, its runner follows by itself where the wake source does ([ADR-0191](../adr/messenger.md)): `--off` lets such a one go too, until the agent writes there or is named there again.
  A conversation (`slack:C0123ABCD`) said with `--off` is left out of what its runner hands it gathered, and said without is put back.
  No word makes every message of a conversation wake the agent: an account that says a conversation without `--off` is answered with what is so, that what is said to it there wakes it, that what else is written there it is handed gathered at an interval where its store keeps the token that reads it (`slack.user_token`), and the line that leaves the conversation out;
  said with `--off`, that what is said to it there wakes it still, and in a group conversation every message.
  It answers what changes and that the runner takes it with its next heartbeat, within half a minute, with the whole line that undoes it.
  Alone, it prints what the account said, a line each as the command takes it, with what it is, the thread followed, the thread let go or a conversation left out of what is gathered, and since when; `--json` prints what the console keeps (`items`, `revision`).
  The wake source the key begins with says whether the rest names a place, before the console is asked: one is named by its id at the messenger, never by its name, and a key that names no source that listens by a word, or no place, is a misuse, exit 2, with nothing asked.
  Fifty conversations left out at the most (`agent.too_many_listens`); the word of a hundred threads is kept, the oldest let go of where one more is said.

### Commands for teams, projects and members

| Command | Asks the console | Says |
|---|---|---|
| `teams` | `GET /api/v1/teams`, and `GET /api/v1/people` for the logins | one line per team ([ADR-0073](../adr/workspace.md)): its key ([ADR-0074](../adr/workspace.md)), its name, how many are in it, and their logins |
| `team new <key> "<name>"`, `team rename <key> "<new name>"`, `team remove <key>`, `team add <key> <member>`, `team drop <key> <member>` | `POST /api/v1/teams` with the key and the name; `PATCH` or `DELETE /api/v1/teams/<key>`; `GET /api/v1/people?login=` for the person, then `POST /api/v1/teams/<key>/members` or `DELETE .../members/<person id>` | the team as it stands, with its key and its members' logins; for an administrator. |
| `project <key>` | `GET /api/v1/projects/<key>` | the project in full: what it is, its mark, its skills address, what the person is in it |
| `project new <key> <name> [--description <markdown>\|--file <path>] [--visibility workspace\|private] [--skills <address>\|none] [--color <name>] [--symbol <text>] [--glyph <name>]` | `POST /api/v1/projects` | the key and the name; the person is its owner; `--glyph` names an icon of the console's pack for the mark, and a name that is none of the pack's is answered with the pack's names before anything is sent; for an administrator ([ADR-0045](../adr/workspace.md)) |
| `project edit <key> [--name <name>] [the same flags; `none` clears]` | `PATCH /api/v1/projects/<key>` | one line that names the fields sent, by the words of their flags (`Changed on project ops: name, skills.`), then the project's head as it is now, as `project <key>` begins: name, visibility, the person's role, skills address, mark, pack token, and when it was archived where it was; never the description, which `project <key>` prints ([ADR-0218](../adr/cli.md)). |
| `project archive <key>`, `project restore <key>` | `POST /api/v1/projects/<key>/archive`, `POST /api/v1/projects/<key>/restore` | that the project is archived: out of the listings and written in by nobody, its record read as before by its key, and the line that brings it back; or that it is restored, in the listings and worked in again as it was left |
| `project icon <key> <file>`, `project icon <key> --remove` | `POST .../icon` as a form, or `DELETE .../icon` | the project's head as it is now, its image among it |
| `project pack-token <key> --connect` | `POST .../pack-token/connect`, then `POST .../pack-token/connect/claim` at the interval the deployment named, until the token is kept or the request ended | the page at SkillCDN and the code for a person who may open the repository, then that the pack is connected and the project's head as it is now, never the token; `1` when the code expired, the request was declined or the deployment refused; for an owner ([ADR-0036](../adr/pack.md)) |
| `project pack-token <key> --stdin`, `project pack-token <key> --remove` | `PUT .../pack-token` with the token read from standard input, or `DELETE .../pack-token` | the project's head as it is now, saying when the SkillCDN token was set and never the token; for an owner ([ADR-0028](../adr/pack.md)) |
| `members` | `GET .../members` | one line per member: login, role, since when; in a project open to the workspace, everyone of it ([ADR-0035](../adr/workspace.md)) |
| `member add <member> [--role owner\|member] [--project <key>[,<key>...]]`, `member role <member> <owner\|member>`, `member remove <member>` | `GET /api/v1/people?login=` for the id, then `POST .../members` (once per project when `--project` names several with commas), `PATCH .../members/<id>`, `DELETE .../members/<id>` | the member as they are now, or that they are no longer listed; with several projects, one line per project, a person listed already said so |
| `category new <key> <name> [--color <name>]`, `category edit <key> [--name <name>] [--color <name>]`, `category remove <key>` | `POST /api/v1/categories`, `PATCH .../categories/<key>`, `DELETE .../categories/<key>` | the category as it is now, or that it is gone; for an administrator |

Some of these need more than their row:

- `team new <key> "<name>"`, `team rename <key> "<new name>"`, `team remove <key>`, `team add <key> <member>`, `team drop <key> <member>`: The key is a project key's shape, one among the teams' and the projects' keys, and never changes.
- `project edit <key> [--name <name>] [the same flags; `none` clears]`: `--json` is the project whole; for an owner.
- `member add <member> [--role owner|member] [--project <key>[,<key>...]]`, `member role <member> <owner|member>`, `member remove <member>`: for an owner.
  In a project open to the workspace everyone is a member already: `add` lists an owner with `--role owner` and refuses a member (`member.open_project`), `role <member> owner` lists one and `role <member> member` takes the listing away, `remove` takes a listing away and the person stays a member.

One row needs more than it holds:

- `project archive <key>`, `project restore <key>`: One that stands so already is answered the same.
  For an administrator, a person or an agent account, and no owner ([ADR-0193](../adr/workspace.md)).
  While a project is archived every command that writes in it is answered `project.archived`, with the line that restores it, the project's key in it as the refused address named it, or `console projects --archived` where that address named none, and `project <key>` says when it was archived.

### Commands for skills, rules and plugins

| Command | Asks the console | Says |
|---|---|---|
| `skills [--cursor <cursor>]`, `skills --kinds` | `GET .../skills`; where no project is named, this read and those below under `/api/v1/workspace/skills` | the pack's skills, as `skillcdn skills` lists them; the kinds of work it has skills for |
| `skills <folder\|file> [--limit <n>] [--cursor <cursor>]` | `GET .../skills/browse?path=&cursor=&limit=`, one page | what the folder holds, or the file's outline, as `skillcdn browse` goes |
| `skills --search "<words>" [--path <folder>] [--full] [--limit <n>] [--cursor <cursor>]` | `GET .../skills/find?query=&path=&cursor=&limit=`, one page | what the words find, as `skillcdn find` goes |
| `skills --rows [<folder\|file>] [--heading <words>] [--format csv\|json] [--out <path>]` | `GET .../skills/rows?path=&heading=&cursor=&limit=`, page after page to the end | the tables as data, as `skillcdn rows` goes |
| `skills --code [<folder\|file>] [--heading <words>] [--grep <pattern>] [--out <path>]` | `GET .../skills/code`, page after page to the end | the code blocks as written, as `skillcdn code` goes |
| `skill <path> [--cursor <cursor>]`, `skill --file <path> [--offset <n>] [--limit <n>]` | `GET .../skills`, then `GET .../skills/one?path=&cursor=`, page after page until `complete` or until the next page would pass what a part holds; with `--file`, `GET .../skills/file?path=&offset=&limit=` once; where no project is named, the same reads under `/api/v1/workspace/skills` | as `skillcdn skill` and `skillcdn file` go ([ADR-0118](../adr/pack.md), [ADR-0124](../adr/pack.md)) |
| `skill note <path> "<words>"\|-`, `skill note --none "<words>"\|-`, `skill note <id> --done "<words>"`, `skill note <id> --drop "<words>"`, `skills --notes [<folder\|path>] [--all] [--mine] [--limit <n>] [--offset <n>]` | `POST /api/v1/pack-notes`, with the project where one is named; `POST /api/v1/pack-notes/<id>/close`; `GET /api/v1/pack-notes?state=&mine=&path=&limit=&offset=` | the notes on the pack ([ADR-0178](../adr/skills.md)) |
| `rules` | `GET .../rules`, or `GET /api/v1/rules` without a project named, and `GET /api/v1/me` | the rules that hold, as they read for the person (`{language}` is the language they read in, or the task's while they have none) ([ADR-0023](../adr/agent-instructions.md)), under a first line that says what follows ([ADR-0119](../adr/agent-instructions.md)) |
| `rules write --body <markdown>\|--file <path>\|-\|none [--workspace] [--base <version>]` | `PUT .../docs/rules` or `POST .../docs/rules/archive`; with `--workspace`, `PUT /api/v1/rules` or `POST /api/v1/rules/archive` | the version written of what the project adds to the rules, or with `--workspace` of what the organization adds ([ADR-0120](../adr/agent-instructions.md)); that a text which adds nothing to the console's rules wrote nothing |
| `plugins` | `GET /api/v1/plugins`, `GET /api/v1/me` | one line per plugin the person may use ([plugins.md](plugins.md)): key, name in their language, version, state, their roles in it. Needs no project |
| `plugin <key>` | `GET /api/v1/plugins/<key>`, `GET /api/v1/me` | the plugin whole: what it is, the sentence for agents, the roles held in it, its board project, a line per command and query the person may run with its usage, where its skills are, its settings; its problems, a job that failed twice running among them, and a line per job, how often it runs, how its last run went and since when it has failed, and when it runs next, where it has any |
| `plugin <key> help [<command>]` | `GET /api/v1/plugins/<key>` | one command or query in full, as `help <command>` prints one: the usage, the arguments with their types and bounds, the roles, the refusals; or every one in a line |
| `plugin <key> <command> [<args>] [--<name> <value>]... [--file <path> \| -] [--run <id>]` | `POST /api/v1/plugins/<key>/files` as a form, where `--file` or `-`; then `POST /api/v1/plugins/<key>/invoke` with the words as typed after the command's name, the handle, the project the command works in and the run named | what the command says, or a query's answer as JSON, a file a query answers saved under its name; `--json` the whole answer |
| `plugin <key> records <collection> [<id>] [--where <field>=<value>]... [--search "<words>"] [--project <key>] [--order <field>[:desc]] [--limit <n>] [--after <cursor>] [--archived] [--versions]` | `GET .../records/<collection>?where=&q=&project=&order=&limit=&after=&archived=`; `GET .../records/<collection>/<id>`, `.../versions` | the records the person may read, one a line with the data compact, and the cursor the next page is asked with; one record whole; its versions |
| `plugin <key> events [--kind <kind>] [--limit <n>] [--offset <n>]` | `GET /api/v1/plugins/<key>/events` | the plugin's events the caller may read, as [plugins.md](plugins.md) says who reads them, newest first, one a line: its number, when, its kind, who did it and through what, and what it says; `--kind plugin.failed` for the failures alone, which is where a job's failure says why; a page of up to 100, 50 unless said; where the console answers none, `No event of <key> that you may read` |
| `plugin <key> skills [<folder>\|<file>]`, `plugin <key> skills --search "<words>" [--path <folder>]`, `plugin <key> skills --rows\|--code [<folder>\|<file>]`, `plugin <key> skill <path>`, `plugin <key> skill --file <path> [--offset <n>] [--limit <n>]` | `GET /api/v1/plugins/<key>/skills` | the plugin's own skills, a pack read from its package, printed exactly as `skills` and `skill` print a project's |
| `plugin <key> enable --consent <capability>,... [--board new\|<key>] [--projects all\|<key>,...] [--set <key>=<value>]...`, `plugin <key> disable` | `GET /api/v1/plugins/<key>`, then `POST .../enable` or `POST .../disable` | what changed, as it is now; for an administrator |
| `plugin <key> capabilities [--consent <capability>,...\|none]` | `GET /api/v1/plugins/<key>`; with `--consent`, then `PATCH .../consent` | the capabilities it requires, and the optional ones it holds and does not, as they are now; for an administrator |
| `plugin <key> settings [--set <key>=<value>]...` | `GET /api/v1/plugins/<key>`, `GET /api/v1/me`; with `--set`, then `PATCH .../settings` | the settings, as they are now; for an administrator |
| `plugin <key> secret <name> [--key <key>] [--remove]` | `GET /api/v1/plugins/<key>`, then `PUT` or `DELETE .../secrets/<name>` | what changed, as it is now; for an administrator; `--key` for a keyed secret, one key at a time |
| `plugin <key> grant <role> --person <member>\|--project <key>\|--plugin <key>\|--team <key>\|--everyone`, `plugin <key> revoke <grant id>` | `GET /api/v1/plugins/<key>`, and `GET /api/v1/people?login=` for a person, then `POST .../grants` or `DELETE .../grants/<id>` | what changed, as it is now; for an administrator |

Some commands need more than their row:

- `skills`, in each of its forms:
  printed by the reads that command prints with ([ADR-0118](../adr/pack.md), [ADR-0124](../adr/pack.md)):
  `skillcdn skills`, `browse`, `find`, `rows` and `code`, with the same pages, bounds and words, the reads named as the commands the pack is read with, `console plugin <key> skills` for a plugin's, and each asked for by what that command takes after its own word for the read,
  the pack left out ([ADR-0179](../adr/pack.md)).
  `--kinds` is `skillcdn skills --kinds` (ADR-0176, [What an agent is told](#what-an-agent-is-told)): the kinds of work the pack has skills for, in a few lines.
  The project's pack; or, where no project is named, the organization's, every read but `--rows`, `--code` and `--json` under a first line that says whose pack it is and how a project's own is read ([ADR-0113](../adr/pack.md)).
  The project's pack is its own, or the organization's ([ADR-0031](../adr/pack.md)): where it is, at a deployment or on the console's machine, and how the read went;
  what a client is told of it on connect, as the deployment tells one, with the reads named as the console's commands, and a file it names, the page to start from, the manifest, an overview, by the line that reads it, `console skill --file <path>` with `--project`, `--url` and `--account` as they were given (SkillCDN 0.6.4);
  every skill with the path of its `SKILL.md`, as a search without words lists them, and the documents outside the skills counted and not listed, with the commands that read them, a folder and a search, since a pack of documents holds hundreds (SkillCDN 0.6.3);
  a line of the command's own, after the listing, that a skill is loaded, its rules first, with `console skill <the path of its SKILL.md>`, a long one in parts, and that `--file` reads a file as it is, without the rules; where a person connects an agent of its own, and where the console's own skills are on this machine.
  A listing longer than one read prints, 28,000 bytes with the console's own lines counted (SkillCDN 0.6.2), comes in pages cut from the console's one answer:
  the first has the console's lines above the listing and ends with `The listing goes on: console skills --cursor <cursor>`, with `--project`, `--url` and `--account` as they were given, a page from a cursor is the listing alone, and the last says `The listing is complete: this was its last page.`;
  a cursor that is none, or of another commit of the pack, is refused as the pack refuses one (`request.invalid`), and `--limit` goes with a folder or a search.
  With a folder (`.` for the root; `/` is taken too, but a Windows shell rewrites it into a path before the command sees it; a folder as a listing and the kinds print it, `design/`, is that folder, with `--path` too, since a deployment refuses a path that ends with a slash), a page of what it holds, as `browse_repo` lays it out for a model:
  50 entries unless `--limit` says otherwise (up to 200), and a page that ends before the folder does ends with the command that reads the next, `Next page: console skills <folder> --cursor <cursor>`, with `--limit`, `--project`, `--url` and `--account` as they were given, and names no cursor beside it (SkillCDN 0.6.3).
  With a file's path, the file's outline, paged the same way: every heading with its level and the offset and limit that read its section with `skill --file`; a file that is not Markdown has none, and the line says so (SkillCDN 0.4);
  from SkillCDN 0.5 a heading says how many rows the tables of its section hold, and a line how many tables and code blocks the document has, each with the command that reads them as data, its path spelled as the line that reads the next part of a skill spells one (`skill` below).
  With `--rows`, the tables of the document, or of every document under the folder, the whole pack when none is named, as data ([ADR-0100](../adr/pack.md)):
  one CSV, a header of `path`, `heading` and every column name the tables have, then a line per row in reading order, every page the pack answers joined, so that a table written in several sections and files under one header comes out as one.
  `--format json` prints an array of rows instead, each with its `path`, its `heading` and its `cells` by column name; a document with no table prints the header alone, and standard error says that there is none.
  With `--code`, the fenced code blocks as written, each under a line that names its file, the section it stands in and what it says it is written in (`--- <path> > <heading> (<language>) ---`); `--grep <pattern>` keeps the blocks whose text matches, a regular expression as JavaScript reads one, run on this machine.
  `--heading <words>` keeps what stands under a heading whose path holds every word; `--out <path>` writes the file there, or into a directory, and says how much was written (`Wrote 3 rows of 2 tables to <file>.`), instead of printing.
  A read as data that the pack refused prints nothing, says why on standard error and exits with `1`, so that what a program takes is never a refusal; one that does not end within 64 pages fails the same way, and a folder or a file under the path is named instead.
  With `--search`, one page of what the words find, as `skillcdn find` prints it (SkillCDN 0.6.4, ADR-0179): every bare word typed is of the query, in the order typed, and `--path <folder>` keeps the search to a folder;
  a result is its name, its path and the start of its description, at most 160 characters, a skill with the files of its that matched on one line and a document with the sections of it that matched and the offset and limit that read each, in relevance order, ten unless `--limit` says otherwise (up to 25), and `--full` prints everything the search keeps of a result;
  a result that matches closely says so after its name, with what it rests on, the loose ones follow the others on a line each, and the first sentence is `No close match for "..." in ...` where every result is loose, which is how a job is known to have no skill in the pack;
  where a skill was found, the results end with the next step, said once, `Load the one that fits, or go on without one where none does: console skill <its path>`, with `--project`, `--url` and `--account` as they were given;
  a document made from others is marked as one (SkillCDN 0.5), a line says how the page was ranked where the deployment searches by meaning too, which from SkillCDN 0.5 says where identifiers were ranked by their words and how much of the pack is embedded so far,
  and, when more matched, the last line is the command that reads the next page, `Next page: console skills --search <words> ... --cursor <cursor>`, the words as one word of the line, the folder as `--path`, `--limit` and `--full` as they were given.
  How a result matches is judged where the search runs: by the deployment, with the bounds its operator says for its models, and for a pack read from the console's machine by its words alone; the console has no setting for it.
  A read the pack refused ends the command with exit `1` and the refusal on standard error, the listing too: for one read, the pack's own code and words, as the `skillcdn` command prints them (`file.not_found: No file at that path in this mount.`); for the pack as a whole, where it is, how it stands and whose token is missing.
  `--json` is the console's answer: what the pack answered, in the shapes of the main repository's REST API, one page of a folder or an outline as it came, the tables or the code blocks joined; for a refused read it says the status, and the command ends the same.
  The listing ends with where the plugins' own skills are: `console plugin <key> skills`.
- `skill <path> [--cursor <cursor>]`, `skill --file <path> [--offset <n>] [--limit <n>]`: of the project's pack, or of the organization's where no project is named, under the line that says so;
  the skill, the pages it came in joined, whole where it prints within 28,000 bytes, the line above it counted where the pack is the organization's, and otherwise in parts, since a host shows an agent no more of one command's output:
  a part joins as many pages as fit, says at its head that the skill's context is incomplete, a part after the first under the skill's name and its source alone, the description, the license and the lists of its files and of what it refers to printed once, with the first (SkillCDN 0.5.3;
  the license from 0.6, which took its line out of a later part), a part ending between two blocks of Markdown where it can, outside a table and a fenced code block, with a long table's first two lines said again where the next part goes on with it, and the first part naming what it shortened and the files of other packs the skill links to, which are not read here (SkillCDN 0.6),
  and ends in the `skillcdn` command's own words (SkillCDN 0.6.2), with none of the console's after them:
  that the part ends before the skill does, how many pages of the skill follow it where the pack counts them (`3 more pages follow this part`), and that the skill is not to be used, planned from or answered from yet but read on now, then, alone on the last line, the command that prints the next part, `console skill <path as given> --cursor <cursor>` with `--project`,
  `--url` and `--account` as they were given; the last part of a skill read in parts says at its end `Skill context is complete: this was its last part.`, and a skill printed whole by one command says neither, however many pages it came in;
  after the last part, and after a skill printed whole, of the project's or the organization's pack and never of a plugin's, comes one line of the console's own, which the read keeps room for:
  the command that leaves a note on the skill, its folder in it and `--project`, `--url` and `--account` as they were given (ADR-0178, [What an agent is told](#what-an-agent-is-told)), and nothing with `--json`; a cursor of a pack that has moved since is refused in the pack's own words.
  Where a skill does not list every file of its folder, or resolve every file it links to, it names the folder by the command that lists it, `console skills <folder>`, `.` for the root's, with `--project`, `--url` and `--account` as they were given (SkillCDN 0.6.3).
  Each word of a line printed to run is spelled as the `skillcdn` command spells one (`shellLine` of `@skillcdn/cli/line`, [ADR-0179](../adr/pack.md), [ADR-0186](../adr/cli.md)), so that bash, zsh and PowerShell all take it whole and expand nothing in it:
  as it is where none reads anything of it, else in single quotes, and in double quotes where it holds a single quote, straight or curly, and nothing any of them reads inside them;
  a word that holds a single quote with `$`, a backtick, a backslash or `!`, one with a double quote, which Windows PowerShell does not hand on as spelled, or with a character that does not show, has no spelling they all take, and no line is printed for it:
  the part says to run the command that was run again with `--cursor <cursor>`, and why, and an outline says the read with the file's path quoted for one's shell.
  Laid out as `load_skill` lays it out for a model: the rules of the repository from its root to the nearest manifest, the instructions, the included files, then its supporting files and what it refers to, a reference whose link names a section with what reads that section (SkillCDN 0.5), rendered by the main repository's own renderers with the reads named as the console's commands;
  or, with `--file`, a page of the file, or what a folder holds: the text as written from character `--offset` (0 unless given), 24,000 characters ended at the end of a line unless `--limit` says otherwise (1 to 100,000), and a page that ends before the file does says where the next begins, which `--offset` then reads;
  the section a search or an outline named is read the same way; a private pack through the pack token the project holds ([ADR-0028](../adr/pack.md)).
  `<path>` is the path of the SKILL.md from the repository's root, or of the skill's folder, which is read as its `SKILL.md` (`.` for the root's own), or the URI the pack names it by (`skill://<host>/<owner>/<name>/<path>`); a URI of another pack is not understood.
  Where the pack answers that no skill is at the path, the command says so as `skillcdn skill` does, `skill.not_found: No skill at "<path>". Use console skills <folder> or console skills --search for its exact SKILL.md path. Available: <the first twenty there are>.`;
  no file is the pack's own `file.not_found` and words; the words about a private pack and its token are for a pack that serves nothing to the console at all.
  `--file` takes no skill's path beside it, `--offset` and `--limit` go with `--file` only, and `--cursor` with a skill only: otherwise not understood.
  A read the pack refused ends the command with exit `1` and the refusal on standard error; `--json` prints the console's answer, with the skill whole in it, from `--cursor` where one is given, or the file's page as the API gives it, 40,000 characters unless `--limit` says otherwise; for a refused read it says the status, and ends the same.
- `skill note <path> "<words>"|-`, `skill note --none "<words>"|-`, `skill note <id> --done "<words>"`, `skill note <id> --drop "<words>"`, `skills --notes [<folder|path>] [--all] [--mine] [--limit <n>] [--offset <n>]`:
  Leaving one says its id, what it is on and whom it waits for, the member who keeps the organization's skills by what they are called, or as the member who keeps them where the console does not name them to the asker; where nobody keeps them, that it waits for an administrator and that the report of the work should say so.
  `<path>` is a skill's folder, its `SKILL.md` or the URI the pack names it by, each kept as the folder, or a page of the pack as written, a path from the pack's root with no `.` or `..` among its parts and refused otherwise; `-` reads the words from standard input; what says nothing or is over its length is refused before anything is sent.
  Closing one says how it ended and what was said of it.
  `skills --notes` prints, under a line that says whose notes they are, how many are open and who keeps the skills, each skill or page with its notes, the oldest first, a note as its id, its day, who left it, `a member` where the console does not name them to the asker, through which agent and from which project, then what it says, set in, and for a closed one what became of it after `->`;
  the jobs no skill fit come last; `--all` the closed too, `--mine` the asker's own alone, a folder or a path the notes under it, 50 a page.
  To whoever reads everyone's it ends with how a note is closed and with the skill `keeping-the-pack` and its place on this machine; to anyone else with how one is taken back.
  It reads nothing of the pack, and a flag of a read beside it is not understood.
- `rules`: the first line says `Rules <mark>:`, which parts there are, in the order they are printed, with how many characters each is, and how a take in this session leaves them out (`console take <number> --rules <mark>`).
  The mark is the first eight hex characters of a SHA-256 over the rules as they read for the person, the console's rules with what the organization adds, what the project adds and the plugins' lines, in the language they are read in:
  the same for the same rules, another once a rule changed, for another project's and in another language; a project that adds nothing has the mark of the workspace's alone.
  Then the parts, what differs first and what always holds last ([ADR-0120](../adr/agent-instructions.md)): what this project adds, with its version and who wrote it;
  under `## Plugins`, a line per plugin bound to the project that the person holds a role in, or at the workspace every plugin they may use, with the sentence its manifest gives agents and `console plugin <key>` to start with ([plugins.md](plugins.md), "The command"); what the organization adds, with its version and who wrote it; and the console's rules, which always hold.
  A part that adds nothing is not printed: the first line says in a clause that the project, the organization or both add nothing.
  What is added stands first because it is short and is what differs between projects; where the parts differ the earlier holds, as the line says.
  `--json` carries the rules as the console answered them, and `mark`.
- `rules write --body <markdown>|--file <path>|-|none [--workspace] [--base <version>]`: or, with `none`, that what was added is put away; for an owner of the project, or an administrator for the organization's.
- `plugins`: A plugin's words, its name, its settings and what it asks, are printed in the person's language, else the workspace's, else English ([ADR-0081](../adr/pages.md)), by `plugin <key>` and its forms too.
- `plugin <key> <command> [<args>] [--<name> <value>]... [--file <path> | -] [--run <id>]`: exit `3` with the decision's id, the project it waits in and `console decision <id> --wait 100` when the command raised one, which reads it wherever it is; the console's refusal with its code otherwise;
  `--json`, `--url`, `--account`, `--project`, `--file` and `--run` are the command's own wherever they stand; every other word is the plugin's, and the console parses them against the definition.
- `plugin <key> enable --consent <capability>,... [--board new|<key>] [--projects all|<key>,...] [--set <key>=<value>]...`:
  it prints what each capability the plugin asks opens, those it requires apart from those it can go without, and refuses unless `--consent` names again every one it requires, the optional ones it is to hold beside them ([ADR-0060](../adr/plugins.md)),
  makes the board project the manifest proposes with `--board new`, with the mark it names for it, or chooses one by key, puts the plugin on every project or on the keys named, and sets the settings read as their types, an empty value clearing one.
- `plugin <key> skills [<folder>|<file>]`, `plugin <key> skills --search "<words>" [--path <folder>]`, `plugin <key> skills --rows|--code [<folder>|<file>]`, `plugin <key> skill <path>`, `plugin <key> skill --file <path> [--offset <n>] [--limit <n>]`:
  it asks `GET /api/v1/plugins/<key>/skills`, `.../skills/one`, `.../skills/file`, `.../skills/browse`, `.../skills/find`, `.../skills/rows`, `.../skills/code`, as `skills` and `skill` ask a project's.
- `plugin <key> secret <name> [--key <key>] [--remove]`: the value is typed unseen at the terminal, or read from standard input when piped or redirected from a file, never an argument; it is sealed and shown never.

### Commands for working a task

| Command | Asks the console | Says |
|---|---|---|
| `take <number\|id> [--agent <name>] [--rules <mark>] [--over]` | `GET .../tasks/<ref>`, then `POST .../runs`, or `GET .../runs/<id>` for the run that goes on | the run that began, with the run's id and the task's id on a line of their own, the task in full as it stands taken, with the address of its page as `task` prints it and the discussion on it, the rules that hold as they read for the person, as `rules` prints them, under the line that carries their mark, and what to do next |
| `report <markdown> [--run <id>]`, `report --file <path> [--run <id>]`, `report - [--run <id>]` | `POST .../runs/<id>/reports` | how many reports the run carries |
| `hand-in <https url \| file path> [--label <words>] [--run <id>]` | `POST .../runs/<id>/artifacts` for a link; `POST .../runs/<id>/files` for a file, sent as a form with its name and its media type by extension | how many artifacts; a picture handed in is shown on the task, and where a report names it as `![words](its name)` |
| `comment <number\|id> "<markdown>" [--attach <path>]...`, `comment <number\|id> --file <path>`, `comment <number\|id> -` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/comments`: as JSON, or as one form with the part `body` and a part `file` per file attached, its media type by extension | one line: that the comment is written, on which task, and the names of the files put in it (`Commented on #7 <title>, with shot.png.`) |
| `file <id> [--decision <id>] [--preview <size>] [--out <path>]` | `GET .../files/<id>`; with `--decision`, `GET /api/v1/decisions/<decision id>/files/<id>`, needing no project; with `--preview`, the same with `?preview=<size>` ([ADR-0287](../adr/documents-and-files.md)) ([ADR-0068](../adr/decisions-and-notifications.md)) | that the file is saved, where, with its size and type: under its own name in the working directory, at the path, or into the directory named |
| `ask "<question>" --option "<label>" ... [--body <markdown>\|--file <path>] [--attach <path>]... [--to <member\|me>]... [--wait <seconds>] [--run <id>\|--task <number\|id>]` | `POST .../decisions`; then `GET .../decisions/<id>?wait=` | the decision raised, its id and then the address of its page each on a line of its own (`page: <origin>/projects/<key>/decisions/<id>`), how many files came, whom it waits for, its options; then the answer, or that it still waits |
| `decision <id> [--wait <seconds>]` | `GET .../decisions/<id>`, with `?wait=` while waiting; where the project the command works in does not have it, or none is named, `GET /api/v1/decisions/<id>`, the decision wherever it is ([ADR-0068](../adr/decisions-and-notifications.md)) | the decision, with who asked it and when, the address of its page |
| `answer <id> --option <n>\|--own "<answer>" [--note <markdown>\|--file <path>]` | `POST .../decisions/<id>/answer`; where the project does not have it, or none is named, `POST /api/v1/decisions/<id>/answer` ([ADR-0068](../adr/decisions-and-notifications.md)) | where the decision stands now: its question, who asked it and when, the address of its page, and its answer, by whom and when |
| `decisions [--open] [--limit <n>] [--offset <n>]`, `decisions --mine\|--raised [--open] [--limit <n>] [--offset <n>]` | `GET .../decisions`; `GET /api/v1/decisions` for `--mine`, with `raised=true` for `--raised`, neither needing a project | one line per decision, the waiting first, each with who asked it, whom it is for and when it was asked |
| `finish [--summary <markdown>\|--file <path>] [--run <id>]`, `fail [...]` | `POST .../runs/<id>/end`, then `GET .../tasks/<id>` | how the run ended and the state the task is in, read once the run is over (`Run <id> finished; task #<n> is in_review now.`), since a finished run leaves its task at work where another run is open on it |
| `abandon [<run id> \| --run <id>] [--summary <markdown> \| --file <path>]` | `POST .../runs/<id>/end`, as `abandoned`, then `GET .../tasks/<id>` | how the run ended, and the state the task is in, read once the run is over (`Run <id> abandoned; task #<n> is ready now.`): back as the take found it; `--json` and a task that could not be read as after `fail` |
| `runs [--task <number\|id>] [--open] [--mine] [--limit <n>] [--offset <n>]` | `GET .../runs?brief=true`, the runs without their reports, counted, and whole on `--json`; with `--mine`, `GET /api/v1/me` first, then with `person=` | one line per run, with whom it is for, through which agent, how many reports and files it has and when an open one was last heard from; with `--mine`, the person's own, whichever of their agents began them; a page at a time |
| `run <id>`, `run --task <number\|id>` | `GET .../runs/<id>`; with `--task`, `GET .../tasks/<ref>`, then `GET .../runs?task=<id>&limit=1`, the runs of the task newest first and the first of them whole | the run in full, with its reports, what it handed in and where each file is read. |
| `decision <id> --outcome <markdown>\|--file <path>` | `PATCH .../decisions/<id>`; where no project is named, `GET /api/v1/decisions/<id>` first, for the project the decision is in ([ADR-0068](../adr/decisions-and-notifications.md)) | where the decision stands now, as `answer` says it, and that what followed is written, by whom and when, never its words ([ADR-0218](../adr/cli.md)) |
| `decision <id> --to <member\|me>...` | `GET /api/v1/people?login=` for each login, `GET /api/v1/me` for `me`; then `PUT .../decisions/<id>/deciders`, in the decision's own project where none is named, found as for `--outcome` | where the decision stands now, as `answer` says it: whom it waits for, the people named in place of those it was for ([ADR-0096](../adr/decisions-and-notifications.md)) |

Some commands need more than their row:

- `take <number|id> [--agent <name>] [--rules <mark>] [--over]`: it asks for the task, then, where a run is open on it, `GET .../runs?task=<id>&open=true&brief=true`, the same with `mine=true`, and `GET /api/v1/me`;
  then `POST .../runs`, or `GET .../runs/<id>` for the run that goes on; then `GET .../rules`, `GET /api/v1/me`, `GET .../tasks/<ref>` again, `GET .../tasks/<id>/comments` and `GET .../runs?open=true&mine=true&brief=true`;
  the job's skill first ([ADR-0176](../adr/skills.md)):
  `console skill <path>` for the one the task names, else `console skills --kinds`, which says whether the pack has skills for a job of this kind and how one is found, each with `--project`, `--url` and `--account` as the take was given them, named in words where they have no spelling every shell takes;
  said at every take, the take itself reading nothing of the pack and running no search.
  After it the report, the hand-in, the question, the comment and the finish, each with its command: a run is worked from these closing lines, which are held to seven hundred characters where the take names no place ([ADR-0217](../adr/agent-instructions.md)).
  The finish is said as what it is for, `At the end the task describes: console finish …`, with a sentence after it that work a person shapes as it goes ends on their word, not when a request is done ([ADR-0246](../adr/runs-and-reviews.md)).
  With `--rules <mark>`, the mark a session read at the head of the rules ([ADR-0119](../adr/agent-instructions.md)): where it is the mark the rules have now, they are left out, and one line says so (`Rules <mark>: left out, since they stand as this session read them. console rules prints them.`);
  where it is not, since a rule changed or the mark is of another project's, a line says so (`The rules are not the ones marked <mark>: … They follow whole after the task, under the mark they have now.`) and they are printed whole after the task, as without a mark.
  The line that answers a mark stands directly after the line of the run's ids, before the task: a session that holds the rules reads the head of a take, and a rule that changed is said there.
  Without it the rules are printed whole, so that a session that was never shown them, a fresh one or a subagent, has them whatever it does.
  `--json` carries the rules either way, with `mark`.
  A run open on the task is ended by no take unasked: one begun through this sign-in goes on, the take beginning none and printing what a take prints of that run, its first line saying so (`Run <id> on #<n> <title> goes on: it was open, begun through this sign-in at <moment> …, and no run began.`, with the decision it waits for);
  one begun otherwise, another member's or another agent's of the person's, is refused, exit `1`, `run.open`, with each such run's line and when it began, that it is the person's own and goes on by `--run <id>` where it is, that another member's agent may still be at it where it is not, and the whole line that takes the task all the same, the take as it was typed with `--over`.
  With `--over` a run begins as before, and the console takes over the one open on the task ([ADR-0020](../adr/runs-and-reviews.md)), which is said when it happened; another run of the token open in the project is named, with the `--run <id>` to say on every command on a run from here.
- `hand-in <https url | file path> [--label <words>] [--run <id>]`: A link is over https; over http the console takes an address of its own alone, a page a command printed on a console served on one machine (`http://127.0.0.1:11199/...`), and refuses any other in those words (`request.invalid`), one with a backslash in it or a name before an `@` among them.
  A picture is kept without what its camera or its editor wrote beside the image, so the size the console answers is of what it kept;
  one that cannot be read to its end is refused (`file.unreadable_picture`), here as in a comment, on a decision, on a page, as a project's image and for a plugin's command ([ADR-0263](../adr/documents-and-files.md)).
- `comment <number|id> "<markdown>" [--attach <path>]...`, `comment <number|id> --file <path>`, `comment <number|id> -`: never the words, which the caller typed ([ADR-0218](../adr/cli.md)), and `--json` is the comment as the console answered it;
  a word to the task's people, which needs no run ([ADR-0024](../adr/documents-and-files.md)).
- `file <id> [--decision <id>] [--preview <size>] [--out <path>]`: its own name is the last segment of the name it was given, with nothing in it that leads elsewhere (`..`, a drive, a stream, a device name of Windows), and a file saved under it takes no file's place: beside one of that name it is saved as `<name>-2.<ending>` and on;
  a file a run handed in, one put in a comment or on a decision, or one attached to a page, so that an agent looks at a picture a person put on the board; with `--decision`, a file of that decision wherever it is, as `decision` names it for one reached outside the project; `file.not_found` for a file not the decision's, or a decision out of reach;
  with `--preview <size>`, one of 512, 1024, 1600 and 2048, a picture's preview the console drew in the file's place, saved under the file's name with the preview's ending, and `: its preview, <size> pixels on the longer side` after what was saved, or the file itself where none is drawn, with `: the file itself, no preview drawn (<reason>)`;
  `preview` and `reason` with `--json`; another size is a mistake of usage.
- `ask "<question>" --option "<label>" ... [--body <markdown>|--file <path>] [--attach <path>]... [--to <member|me>]... [--wait <seconds>] [--run <id>|--task <number|id>]`:
  the decision is raised with `runId`, or for `--task`, after `GET .../tasks/<ref>`, with `taskId` and no run, and, for `--to`, `deciderId`, and `deciderIds` beside it where `--to` was given more than once ([ADR-0057](../adr/decisions-and-notifications.md)).
  `POST .../decisions`, with `--attach`, as one form with the part `decision` and a part `file` per file, its media type by extension ([ADR-0055](../adr/decisions-and-notifications.md)).
  It is for the person the agent works for unless `--to` names another of the project ([ADR-0042](../adr/decisions-and-notifications.md)), or several, any of whom may answer, the first answer ending it.
  With `--task` the decision is about a task the asker holds no run on, as whoever judges a task that is up for review asks ([ADR-0255](../adr/runs-and-reviews.md)):
  no run is looked for and none waits, the first line is `Decision <id> raised about task #<n>; it waits for <whom>, and no run waits with it.`, the task stays where it is with the decision on it, and an agent account is told that the answer wakes it, for the verdict where the task is up for review and the account judges it.
  `--task` with `--run` is not understood (`2`), with nothing asked of the console.
- `decision <id> [--wait <seconds>]`: the address of its page is on a line of its own (in the project the command reached it in, `<origin>/projects/<key>/decisions/<id>`; else the decision's own, `<origin>/decisions/<id>`, which whoever it reaches may open; printed by `answer` and by `decision --outcome` and `--to` as well);
  the moment of its answer and of what followed, each in the workspace's time zone as every moment the command prints, and each of its files with the command that reads it:
  `console file <id>` in the project, `console file <id> --decision <decision id>` for a decision reached outside it; with a wait, the answer or that it still waits; `decision.not_found` for one out of reach.
- `answer <id> --option <n>|--own "<answer>" [--note <markdown>|--file <path>]`: it is printed without the note and the options, which the caller typed or read before ([ADR-0218](../adr/cli.md)); `decision <id>` prints it whole;
  A person's answer is written in their name through the agent, one they gave in chat or in passing, by what it settles and never as the chat copied ([ADR-0210](../adr/agent-instructions.md)),
  with where and when in the note, so that the record is whole and a run that waited goes on ([ADR-0042](../adr/decisions-and-notifications.md)).
- `decisions [--open] [--limit <n>] [--offset <n>]`, `decisions --mine|--raised [--open] [--limit <n>] [--offset <n>]`: with `--mine`, the decisions addressed to the person across the projects they may see, with `--raised` those they asked of someone else, each with its project's key; a page at a time.
- `finish [--summary <markdown>|--file <path>] [--run <id>]`, `fail [...]`: a failed run puts its task up for review too, for a person to look at why ([ADR-0114](../adr/runs-and-reviews.md)), and it is left `in_progress` where a person moved the task meanwhile or another run is open on it.
  Where the task is up for review, the line goes on with whose verdict it waits for ([ADR-0215](../adr/runs-and-reviews.md)): `..., and waits for <member>'s verdict.`, the reviewer the task names or else its owner;
  or, where the member whose run it was is that judge, that nobody is asked, that whether they pass work they did is the project's rules' to say ([ADR-0227](../adr/runs-and-reviews.md)),
  and that where the rules say nothing a reviewer is named, one the rules name or else the member's manager (`... Nobody is asked for its verdict, since you judge it and did the work. Whether you pass it is your project's rules' to say; where they say nothing, name a reviewer, one they name or else your manager: console task edit <n> --reviewer <member>`),
  the line whole, with `--project`, `--url` and `--account` as they were given.
  `--json` is the run as the console answered it, and the task is not read.
  Where the task could not be read, standard error says that the run is over and is not to be ended again, then what the reading ended on, with exit `1`.
- `run <id>`, `run --task <number|id>`: `--task` reads the latest run on a task in place of an id ([ADR-0218](../adr/cli.md)), and prints it as `run <id>` does; where no run ever began on the task, the command says so and ends with `1`.
  An id and `--task` together, and neither, are not understood (`2`).
- `decision <id> --outcome <markdown>|--file <path>`: it may be written from a directory that names no project, a desk, as the decision is read from there; `decision.not_found` for one out of reach.
- `decision <id> --to <member|me>...`: `decision.answered` for one answered already, `decision.plugin_addressed` for a plugin's, `decision.invalid_decider` for someone who may not work in the project; not together with `--outcome`.

### Commands for documents

| Command | Asks the console | Says |
|---|---|---|
| `docs [<folder>] [--archived]`, `docs --search "<words>" [--archived]` | `GET .../docs?folder=` or `?q=` | the folders and the pages of a folder, or the pages found by words: one line per page. A search is of every page of the project, and every bare word typed is of it: no folder narrows it (ADR-0179). One that finds nothing says the words it looked for, `No pages: none holds every word of "<words>"`, so that a folder typed beside them is seen to be one of them |
| `doc <path> [--version <n>\|--versions]` | `GET .../docs/<path>`, `.../versions`, `.../versions/<n>` | the page in full: its body, what it refers to, what refers to it, its files; or its versions; or one as it was |
| `doc write <path> [--title <title>] --body <markdown>\|--file <path> [--base <version>]` | `GET .../docs/<path>` for the title when none is said, then `PUT .../docs/<path>` | the path, the title and the version written, what the page refers to, and the page's address on a line `page: <address>`, as a task's; the title is shown above the body, on the page and by `doc`, so the body does not begin with it |
| `doc attach <path> <file> [--label <words>]` | `POST .../docs/<path>/files`, as a form | how many files the page carries; a picture attached is shown where the page's body names it as `![words](its name)` |
| `doc archive <path>`, `doc restore <path>` | `POST .../docs/<path>/archive`, `.../restore` | that the page is put away, or back. A form's word is the form where a path follows it, the form's flags before the path or after it, and a page's path alone: a page called `write` is read with `doc write`, and written with `doc write write` |

### Commands for the command itself

| Command | Asks the console | Says |
|---|---|---|
| `serve [<dir>] [--port <n>] [--records <dir>]` | `GET /api/v1/me` once; then every request of the pages under `/api/`, carried with the token | where it serves and as whom, and where the records of a desk are where `--records` names them; then nothing until stopped ([a console of one's own](#a-console-of-ones-own)) |
| `desk [<directory>] [--web]` | `GET /api/v1/me` once | for a person: which of their desk's files it wrote and which were there, with `--web` the shell of the desk's pages written in `web/`, and last what is next, in order, to say to an agent begun in that folder ([a desk of one's own](#a-desk-of-ones-own)). Needs no project; for an agent account it writes the shell alone, with `--web`, into its desk, and nothing without it; refused under a directory that works in a project |
| `desk check [<directory>]` | nothing | each problem of the collections of the desk in the directory, the current one unless another is named, with its file and what is wrong; or that they read right, with what each collection keeps; or that the desk keeps no collection, which is no failure, what else it keeps under `records/` being its own and not read ([records.md](records.md#the-check), [ADR-0117](../adr/desks.md)). Ends in 1 with any problem. Needs no sign-in and no project |
| `help`, `help <command> [<form>]`, `help everywhere` | nothing | the table of the commands; a command's page, or the page of one of its forms, the one a flag names where a form is typed as a flag (`help skills search`, and `skills --search --help`); what holds for every command: the options every command takes, the exit codes, the refusals any command may meet and which console a command talks to ([ADR-0167](../adr/cli.md)). |
| `--version` (also `version`, `-v`) | nothing | which version of the command this is, and where it is installed, in one line on standard output; on standard error, where the documentation of that version is |

Some of these need more than their row:

- `help`, `help <command> [<form>]`, `help everywhere`: A word that is no command is answered with the forms it is the last word of, else with the nearest commands there are, and one that is no form with the forms the command has.
- `--version` (also `version`, `-v`): the documentation it names is the folder of the package, which carries `docs/start.md`, the skills, the specifications and `CHANGELOG.md`, and the repository's pack at the tag of the release,
  `https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@<version>:`, or with no ref, the pack as it is now, where the version is not a release's three numbers or the command knows none, for an MCP client or `skillcdn find` ([ADR-0294](../adr/repository.md)).

## The documents

A project's pages of Markdown ([ADR-0009](../adr/documents-and-files.md)), by path (`guides/onboarding`):
`console docs` lists a folder, `console doc` reads a page, `console doc write` writes one, the first version or the next, keeping the title when none is said, `console doc attach` adds a file from the machine, `console doc archive` and `console doc restore` put a page away and bring it back.
A link in a body whose destination is a page's path refers to that page, and `console doc` says what refers to a page in return.
An agent writes down what it learned where the next agent will read it, and refers to it from its reports and in what it asks.

## Configuring, as the person

What an administrator or an owner does on the pages, their agent does with `people`, `person`, `project`, `members`, `member`, `category` and `rules write` ([ADR-0021](../adr/sign-in.md)): the console decides on every request with the same roles, so a member's agent is refused what a member is (`auth.forbidden`), and the event names the agent beside the person.
The page of each (`console help <command>`) says its limits and its refusals by code:
`project.key_taken`, `project.invalid_address`, `project.invalid_icon`, `member.invalid_person`, `member.exists`, `member.not_found`, `category.key_taken`, `category.in_use`, `category.too_many`, `person.last_admin`, `person.of_organization`, `listing.exists`, `listing.unknown_host`.
A member is named as wherever a command takes one, by login, by `@handle` or by the handle alone ([The commands](#the-commands)); `console people` lists the logins and the handles.
The tokens themselves have no command but `logout`, which gives the command's own up: they are made and removed on the Agents page, signed in, so that a token which leaks cannot outlive its removal.

## The run a command means

`report`, `hand-in`, `ask`, `finish` and `fail` act on a run.
Named with `--run <id>`, that one; else the one open run begun with this token in the project (`GET .../runs?open=true&mine=true&brief=true`: the runs without their reports, which a command on a run asks for every time and never reads).
None open, or several: the command exits with `1` and says so as `run.none` or `run.ambiguous`, listing the open ones, so that an agent working two tasks at once says which.
A run is its person's, and a token's own are only those begun with it:
where none of the token's is open, the command asks for the open runs of the person it acts as (`GET /api/v1/me`, then `GET .../runs?open=true&person=`), begun through another of their agents, or before the command was signed in again, and `run.none` names them,
each with its id, its task, the agent it was begun through and when it was last heard from, and says to go on with one by `--run <id>`, before any word of taking a task, which would end such a run; with none of the person's open, it says to take a task, as before.
To `ask` it names `--task <number|id>` too, in both cases: a question about a task the asker holds no run on is asked without one.
`--run <id>` reaches any open run of the same person; `take` says the same when the run it begins is beside another of the token's.

`tasks`, `goals`, `decisions` and `runs` show a page at a time: `DEFAULT_PAGE_LIMIT` lines unless `--limit <n>` says otherwise (up to `LIST_LIMIT`), from `--offset <n>` on, and a last line, `... more: --offset <n>`, says how to ask for the next page when there is one; with `--json`, the console's answer as it is, `more` included.
An agent reads the first page and asks for the next only when what it looks for is not on it.

## Waiting for a decision

`ask` waits 60 seconds for the answer unless `--wait` says otherwise, within what an agent's shell gives one command, and, signed in as an agent account, only where `--wait` says to:
nobody attends an account, the answer wakes it ([runner.md](runner/the-boards-wakes.md)), and the command says to go on with other work and with the run when the answer comes, and ends in `3` at once, saying the same where a wait it was asked for runs out;
`decision <id> --wait <seconds>` waits as long as it is told, a day at most, and where it runs out for a command signed in as the account that raised the decision (`login --self`: what the login kept says, since the decision alone does not say who asks) it ends in the account's words too, that the answer wakes it, in place of how an attended agent waits on.
The command asks the console to hold each request for up to 50 seconds (`?wait=`), the server's own bound, and repeats while the time lasts, with a breath between requests; the answer arrives as soon as a person gives it, since the console is woken through the database's own channel.
A decision that still waits when the time is up is exit code `3`: the run waits with it, so the agent keeps waiting with `console decision <id> --wait 100`, within what its shell gives one command, and goes on meanwhile only with work that does not depend on the answer.
`ask` prints the decision's id as soon as it is raised, before any waiting, so that a wait cut short loses nothing; with `--json` it prints the decision then, and again with its answer when that comes.
The answer may be one of the person's own rather than one of the options: it is then one more option of the decision, marked as theirs, and the one chosen; the command prints it so, and the agent acts on it as given.

## A console of one's own

`console serve [<dir>] [--port <n>] [--records <dir>]` serves a console a person built from the package, for themselves ([ADR-0014](../adr/cli.md)):
the build in `<dir>` (its `index.html` and files) at `http://127.0.0.1:11197/`, or the port given (`0` for one the system picks),
and everything under `/api/` carried to the console the command is signed in to, with its token, or its session where it is signed in as the account itself ([below](#signed-in-as-the-account-itself)), as `Authorization: Bearer`, so that the pages never hold the token and the organization's console allows no other origin.
The command listens on the loopback only and answers no request whose host is not it; a request to the API that the browser says comes from another site's page (`Sec-Fetch-Site`) is refused, as is one from a browser that does not say and names another origin.
A `GET` of a file of a plugin's frame, the console's stylesheet and faces for frames among them, is carried whatever page asks, and with no token: the console answers those to anyone ([plugins.md](plugins.md#the-frame)).
What is the browser's does not travel: cookies, the page's `Origin`, the browser's own metadata, and the referrer but for its origin when that is a page on this machine (a loopback, on any port), which travels as `Referer: <origin>/` so that the console knows which page may embed a plugin's frame ([ADR-0083](../adr/cli.md));
what comes back travels decoded, without a cookie.
The browser's `user-agent` travels as it is, so what the pages ask names no command and is held to no version, by the console or by the command ([ADR-0025](../adr/cli.md)).
The feed's stream passes through as it streams, and a file handed in as a form.
Without a directory only the API is served, for a development server to send its `/api/` requests to with the loopback's host, so that a console is built with its reloading against the real board.
The command checks the token against the console first (`GET /api/v1/me`), says where it serves and as whom, and runs until stopped.

`--records <dir>` serves what a desk keeps beside them ([ADR-0117](../adr/desks.md)): the directory named, a desk's `records/`, at `/records/`, for the desk's pages to show, as `console serve dist --records ../records` run in a desk's `web/`.
Each file is read when it is asked for; `GET` alone; nothing outside the directory, no file whose name begins with a full stop, no listing; to the pages of this origin and to no other site's.
What is answered how, and what is refused by which code, is [records.md](records.md#serving).
A directory that is not there yet is no error, since a desk has its `records/` once it keeps something ([ADR-0122](../adr/desks.md)): every path under `/records/` answers `404` until it is there, the line the command prints says that nothing is kept there yet, and what comes to be kept is served from then on, with no restart.
What is there and is no directory is refused before anything listens, and without `--records` every path under `/records/` answers `404`, `records.not_served`, never the build's page.
The pages learn from the same answer that they hold a token (`agent`), or a command's session (`session`), and offer nothing a token cannot do.
How a console is built from the package is in the [package's README](../../packages/console/README.md#a-console-of-your-own).

## A desk of one's own

`console desk [<directory>] [--web]` writes a person's desk ([ADR-0115](../adr/desks.md), [ADR-0122](../adr/desks.md)): a folder of their own that their agent begins in, and that they make a repository of at their own git account.
It asks the console who the command is signed in as and writes the package's template for them ([runner.md](runner/the-desk.md)), which is the least: `README.md`, `AGENTS.md`, `CLAUDE.md` and `.gitignore`, and nothing under `records/`, `web/` or `work/`, each of which is there once it is used.
Each file is written only where no file of that name is there, into `desk` in the current directory, as an agent account's desk is called, or into the directory named, `.` for the current one.
It says which files it wrote and which it left as they were.

A desk is bound to no project, so the command writes no `.skillcdn-console.json`, and it refuses to make a desk where the working directory, or one above it, works in a project and the desk is to be made under it (no directory named, or one named by a relative path): the desk, and every checkout under its `work/` without a binding of its own, would work in that project too.

`--web` also writes the shell of the desk's pages into `web/` of the desk, where that holds nothing:
the files of `template/desk-web` in the package, with `__VERSION__` replaced by the package's version, so that the pages are built on the version the command is, and `__TITLE__` by the desk's title,
which is the person's name in letters, digits, spaces, full stops, commas and hyphens with `’s desk` after it, `My desk` where the name leaves nothing, and so stands as it is in a page, in a JSON string and in a script.
A `web/` that holds something is left as it is.
Where the package carries no shell, or the command does not know its version, the command ends in 1 and writes nothing, the desk's own files neither.
The desk's pages are the person's own extension of the console's pages: a console of their own ([above](#a-console-of-ones-own)), served with what the desk keeps beside it.
The shell is one empty page of the person's own, and the command says so: what it shows is what they then ask to see.

The last lines the command prints are what is next, in order, numbered, to say to an agent begun in that folder, or for the agent that ran the command to go on with there:

1. `Set this desk up as a repository of mine, with the skill for it in the organization's pack where it has one: console skills --search "desk setup" --limit 5`, with `and bring its pages up` after `mine` where `--web` was given.
   The search names a limit, since a hit is most of a kilobyte and the first is nearly always the skill.
2. `Ask me what I want to keep and to see here, and shape the desk to it, as the skill keeping-a-desk says, shipped with the console command: <path>`, the path being where the skill's `SKILL.md` is on this machine, among the skills the package carries.

Where `--web` is asked for in a desk that was there already, with nothing of the desk's own to write, the command says nothing of what is next: its member is shaping the desk, and the two lines are for a desk just made.

The command makes no repository and no remote, keeps nothing and asks nothing: the first is a skill's, of the organization's pack, and the second the skill `keeping-a-desk`'s, one of the console's own, which `console help desk` names with its place too.
`--json` answers `{ "directory", "written", "kept", "web", "next" }`, `next` being the two lines in order, and `web` being `null` without `--web` and else `{ "directory", "written", "version" }`, the version `null` where `web/` was left as it is.

An agent account's desk is settled by `console agent setup` ([below](#setting-a-machine-up)), and none of a desk's own files is written for one: without `--web` the command ends in 1 and writes nothing.
With `--web` it writes the shell of the pages and nothing else, into `web/` of the directory named, which must hold an `AGENTS.md`, so `console desk . --web` in its desk ([ADR-0122](../adr/desks.md));
the title is the account's name, and no line says what is next (`next` is empty), since an agent account that asks for the shell is shaping its desk already.

`console desk check [<directory>]` reads the collections of a desk, a person's or an agent account's, and says whether they read right ([records.md](records.md#the-check)); what else a desk keeps under `records/` is its own, and is not read.
It asks nothing of the console.

## Output and exit codes

Plain text on standard output: one line per thing in a list, a few lines for one thing in full, with ids given, since the commands take them, and the vocabulary's own words (`in_progress`, `waiting`), since the options take them.
A line that names a member, the owner and the workers of a task, whom a decision is for, who wrote a comment, calls a person by their login and an agent account by its handle (`workers alice, @mira`), which the commands take wherever they take a login ([ADR-0084](../adr/agent-accounts.md)): a line tells the two apart.
What went wrong goes to standard error as the console's stable code and its words (`run.task_closed: the task is done or dropped`), with a hint when there is something to do about it.
A thing named `.` or `..` is refused by the command itself, as `request.invalid` and with nothing asked: an address reads such a name as a step along its path, and it would be another thing's.

At a terminal, a control character in what is printed is shown as U+FFFD and not obeyed: much of what the command prints was written by whoever may write a pack, a task, a comment or a message, and a terminal takes such a character as a command of its own, which can retitle the window, erase a line or move back over a line printed to be run.
Tabs and line ends stay.
Standard output and standard error are judged each alone, and through a pipe or into a file the text goes on byte for byte, as an agent or a script reads it.
The rule is the `skillcdn` command's own, which the command takes from that command's library, so the two show a pack's text alike.

A command that was not understood is answered with a sentence, never with a page ([ADR-0167](../adr/cli.md)):
what was wrong, with the form to type where one was left out, and a second line that names the page, of the form that was tried where it has one (`Its forms and flags: console help task edit`).
An option that is none of the command's is answered with those it takes (`Not an option of this command: --bogus. Its own are --state, --open, ...; --json, --project, --url and --account go with every command.`), so that the next try needs no page; a word where the command takes none, and an option without its value, are said as that.
A number below zero after an option that takes a value is that value (`--since -7`, as `--due +3`), and whether the option takes it is the command's to say; after one that takes none it is no value, and is said as no option.
A form of `task` typed after the task it is of (`console task 12 edit --state done`) is answered with the line to type, whole, with the rest as it was typed (`The form goes before the task: console task edit 12 --state done`), and so is a flag that changes a task on the form that reads one (`console task 12 --state done`);
where a word of the line has no spelling every shell takes, a sentence says it in place of the line ([ADR-0218](../adr/cli.md)).
A word that is no command and is the last word of a form names the forms that end in it, each as it is typed after `console`, by their command's name (`Not a command: write. It is a form: doc write, rules write. console help lists the commands.`), so that a form typed without its command is typed again whole.
A form is the word a usage has directly after its command's name, with a page of its own or without one; a form typed as a flag (`skills --search`) or after a key (`plugin <key> records`) ends in no word typed at the top, and is not among them.
Any other word that is no command names the nearest commands there are, three at the most (`Not a command: taks. Nearest: take, tasks, task. console help lists the commands.`).
`console help <word>` and `<word> --help` answer such a word the same.
All of these end with `2`, and ask the console nothing.

| Exit code | Meaning |
|---|---|
| `0` | Done. |
| `1` | The console refused, or could not be reached; the reason is on standard error. A read of a pack that the pack refused ends so too ([ADR-0118](../adr/pack.md)). |
| `2` | The command was not understood. |
| `3` | What was waited for still waits for a person: a decision's answer, or a connection's approval (`login`). |
| `4` | The command and the console do not go together ([ADR-0025](../adr/cli.md), [ADR-0038](../adr/cli.md)); standard error says which to update, and how. |

## What an agent is told

The command's help is in layers ([The commands](#the-commands)).
`console help` is the map: what the board is and that the agent acts as the person whose token it holds, where a command's page and what holds everywhere are read, and that a task is worked by taking it;
then the commands, a row a line with a few words on them, in groups by who runs them: working a task, the board, skills, documents and plugins, people and agent accounts, signing in and setting up, a machine's own.
`console help <command>` is the reference, read when the command is about to be used: its forms and flags, a form of a many-formed command (`task`, `goal`, `project`) on a page of its own,
the limits the console holds it to (how long a report, a summary, a question or an option may be; how many options, reports and links) and the refusals it may meet, by code, so that an agent learns them before it runs into them.
`console help everywhere` says what holds for every command: the options, the exit codes, the refusals any command may meet and which console a command talks to.
The help says what the command does; how the work goes and what the organization asks are the skill's and the rules', and are not repeated in it.
The skill `working-the-board` ([skills/working-the-board/SKILL.md](../../skills/working-the-board/SKILL.md), [ADR-0015](../adr/skills.md)) says how the work goes: reading, taking, reporting at the milestones, asking and waiting, handing in, writing down, finishing.
It is opened for what a take does not make plain and read before no task: a run is worked from what a take prints, and work given with no task is written and taken in one command, `console task new "<title>" --take`, as `whoami` and the map say ([ADR-0217](../adr/agent-instructions.md)).
The rules of the board say what the organization and the project ask of agents ([ADR-0023](../adr/agent-instructions.md)):
which tasks to take, which skills to load first, what to report, when to ask; `take` prints them with the task, so that they are read once, there, and `console rules` reads them any time, as when a task is still to be chosen.
The plugins of the console, if it has any, are two commands, `console plugins` and `console plugin <key>`; the rules a task prints end with the plugins bound to the project, a line each, and `console plugin <key>` is then read before its first command, with the plugin's own skills ([plugins.md](plugins.md), "The command").

What a pack has skills for is the pack's to say, and the command says it in a few lines ([ADR-0176](../adr/skills.md)).
`console skills --kinds` prints what `skillcdn skills --kinds` prints of the same answer (SkillCDN 0.6.4, [ADR-0179](../adr/pack.md)), in the words of the console's commands:
a line a folder of the pack that holds skills, the folder as a read takes it (`design/`), with the jobs its description begins with, its first sentence, and a line a skill that no such folder holds, by its `SKILL.md`, so that every skill is behind some line;
the lines within 1,500 characters, each cut to one length where they do not fit whole, and those that do not fit at forty characters each counted in a last line.
Then it says how a job of one of those kinds goes on, by two lines to run that each end a line of their own, the search, `console skills --search "<words>" --path <the kind's folder> --limit 5`, and the load, `console skill <its path>` ([ADR-0197](../adr/pack.md),
[ADR-0202](../adr/pack.md)), each with `--project`, `--url` and `--account` as the read was given them, and that a job of none of them needs no search.
`--json` answers `{ "kinds": [{ "path", "jobs", "skills" }], "skillCount", "beyond" }`, `beyond` being the skills behind none of the lines.
It is one answer of the console, the one a listing is made of, and no search: it says what the pack is for, which an agent that searches only where it expects a skill is otherwise never told, and a search of one of those kinds then says itself when nothing matches closely.
The rules say that a job of a kind the pack has skills for begins with its skill, a take names this read first of what to do next, and a desk names it for a job that comes with no task: an agent reads it once in a conversation, and from then on knows without a read whether a job is one for a skill.

What a run showed a skill to lack is said to whoever keeps the pack, by the agent that met it ([ADR-0178](../adr/skills.md)).
The moment is the load: the last part of a skill ends with the command that leaves a note on it, so that the one sentence is read by whoever is about to use the skill and by nobody else, and the skill `working-the-board` says it again where a run finishes.
A job of a kind that comes again and that no skill fit is a note with no path (`--none`), in place of the line a run's report once carried.
The rules say that a job no skill fit, and that will come again, is noted; the command that leaves a note is in none of a session's first words, a desk or the rules, and a take prints nothing more.
A keeper that is an agent account learns of the notes from one wake of the schedule ([runner.md](runner/the-boards-wakes.md)), whose words name `console skills --notes`; that list ends with the skill `keeping-the-pack`, which is read then, when a round begins.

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

## Signed in as the account itself

`console login --self` signs the command in as the account ([ADR-0084](../adr/agent-accounts.md)), which is how an agent account's own command signs in, and a person's where they work at it themselves.
The connection is the one every login makes ([ADR-0011](../adr/sign-in.md)), asking to be the account (`as: "self"`): the command prints the address and the code, the account opens the page in a browser signed in as itself, and says "this is me".
What the command is then handed and keeps is a session of its own in place of a token: kept for as long as it is used, ended when left unused for the deployment's `SESSION_TTL_DAYS`, so that an agent at work has nothing to renew and one that stopped lapses by itself.
It is presented as a token is and is held to what a token may ask; it is taken, too, where a token the account made is refused: for what is the account's own, its secret store among it, and by the runner's routes, whose one credential it is ([rest.md](rest.md#agent-accounts)).
What is done with it is done by the account, and names no agent beside it.
`console logins` and `console whoami` say that the command is signed in as the account itself; `console logout` gives the session up; the account sees it among its sessions, and ends it there, as its supervisors do on the agent's own page.

## Agent accounts

In outline, for the plan of [ADR-0084](../adr/agent-accounts.md) to [ADR-0089](../adr/agent-accounts.md); a command is specified here in the change that builds it, and until then it is not one.
The commands stay few, in the words the command already has: a list is the plural, one of a kind is named after it, and what is taken away is removed.

Of an agent account ([rest.md](rest.md#agent-accounts)) `console people` prints the `kind`, the `handle` and the `title`;
`console person title` writes a member's title, `console agents` and `console agent <handle>` read the agent accounts, `console agent new` makes one, `console manager` says whom one reports to, `console login --self` signs the command in as the account itself, `console secrets`, `console secret`, `console agent secrets` and `console agent secret` keep an account's secret store,
and `console agent tell`, `interrupt`, `stop`, `restart`, `reset`, `set` and `wake` send an agent account a signal, which `console agent signals` reads back, `console agent wake me` and `console agent reset me` being the account's own, as `console agent messages` is, which reads what was said where a wake from the messenger was raised;
`console agent invite` makes the invitation that leads a machine to an account, and `console agent setup` prints the guide its code opens and sets the machine up; and `console runner` is an agent account's runner.

`console runner` ([ADR-0085](../adr/agent-sessions.md), [runner.md](runner.md)) takes nothing: it is started in the agent's desk, on the command signed in as the account itself (`console login --self`), and runs until it is stopped:
by a signal, or, where its environment names the process that keeps it running (`CONSOLE_RUNNER_KEEPER`, that process's number, which the service on Windows says, [runner.md](runner/the-service.md)), when that process is gone.
It asks `GET /api/v1/me` who it is, refuses anyone but an agent account on its command's session, and tells its runner which account that is, by which a reset the account sent itself is known;
reads `runner.json` in the desk, of which it uses nothing when the file does not read, and runs with the defaults where there is none; then says a line when it is there, when a session begins and ends, and when the console is away, with ids, numbers and codes and never what a signal or an event says.
It is no command of an agent's: `console help` lists it among a machine's own, and `console help runner` says it in full.
Its one form, `console runner browser [--window]`, is the relay before the agent's browser ([runner.md](runner/the-relay-before-the-browser.md), [ADR-0207](../adr/agent-browser.md)):
the agent's product starts it, and nobody at a terminal; it speaks the protocol of the browser's program on its standard input and output and prints nothing of its own there.
An agent account is named by its handle wherever the command takes a login: `--worker @mira`, `--to @mira`, `member add @mira`.

### Setting a machine up

`console agent setup --console <origin> --code <code>` makes a machine an agent account's ([ADR-0088](../adr/agent-accounts.md)), from the line of its invitation, in the agent's own OS account and with no administrator's rights.
It prints the guide first, the part of whoever prepares the machine and no more: what the agent does when it starts is its first task, read in its own session, and is whole on the guide's page and in `--json`.
After the guide:

1. **It looks at the machine** ([ADR-0140](../adr/agent-accounts.md)), before anyone is asked to sign in: git, asked for its version, on macOS only once `xcode-select -p` says the Command Line Tools are there, since without them `git` opens a window;
   the command of the agent's product, `claude` then `codex` each asked for its version, the first that answers being the product, or the one `--driver <name>` names alone (a driver whose product's command the desk names, `acp`, is not looked for);
   and for a product its driver starts with a browser, the agent's browser ([ADR-0151](../adr/agent-browser.md)):
   Google Chrome where the program that starts it with no window looks for it (`/Applications` on macOS, the folders of programs on Windows, `/opt/google/chrome` on Linux), and that program, `chrome-devtools-mcp`, asked for its version, through `cmd /c` on Windows;
   where it does not answer, the line says what installs it and that it runs on Node.js 20.19, 22.12 or later, since under an older one it is installed and still does not answer;
   where it answers a version older than 0.23.0, the first that knows the words it is started with, the line says so and that Node.js is updated first, since that is what npm installs under an older one when the program is asked for by its name alone.
   `--browser chrome` looks for the product's own browser tool instead: Google Chrome wherever a person keeps it, an OS account's own Applications on macOS and a command of its name on Linux among it.
   `--no-browser` says the agent signs in at no page, and nothing of a browser is looked for; `--browser` with a name that is neither `headless` nor `chrome`, or beside `--no-browser`, is refused, exit 2.
   Whatever is missing is listed at once, each with what installs it, and the command ends there, exit 1, with nothing signed in, written or run.
   Where nothing is, it says what it found, and in a line each what it could not see or does not give: the browser's extension where `--browser chrome` named that tool, whether the product is signed in, and that a product has no browser of the kind asked for, as Codex has no browser tool of its own.
2. **It signs the command in as the account.**
   A connection that asks to be the account itself ([above](#signed-in-as-the-account-itself)), named `console as <OS account> on <machine>`, which is what the account's page shows beside the session.
   The command opens the page in the machine's browser, only where its address is the console's own, prints the address and the code, and waits for the account, signed in there, to say that the command is it.
   It says that the page is opened only where the program that opens one ended well, and on a Mac only where the account has a session at the machine's screen, which it has where it owns `/dev/console`:
   inside a daemon, or in a shell of an account nobody is logged in as, `open` ends well and opens nothing, so there the command runs nothing and says to open the address, as on a machine without a screen.
   It then asks the console who it is: anyone but the invited account, a person who answered by mistake say, and the command gives that sign-in up at the console, keeps nothing and sets nothing up.
   A command that is the account's already signs in again nowhere.
   What it keeps is the account's session, as the default console of the OS account.
3. **It settles the desk**: `--desk <dir>`, else this directory where it holds a `runner.json`, else `desk` in the OS account's home.
   A desk that is there, with a `runner.json` or an `AGENTS.md`, is left as it is.
   Else, where the workspace's git host says where a desk is cloned from (`https://github.com/<account>/desk.git` for `github`) and the account keeps the secret `git.token`, which is an account that pushed a desk before, the desk is cloned:
   `git clone` is run with the token in its environment, answered by a credential helper named in the environment too, for the remote's own origin and no other host, so that the token is on no command line and in no file; a clone that fails stops the setup, and `--new-desk` begins a new desk instead.
   For `gitlab` the address is `https://<host>/<account>/desk.git`, or, for the account the host has for a machine (`form` is `service`), which has no place of its own there, a project of the organization's group, `https://<host>/<group>/<handle>-desk.git`.
   Otherwise the template is written ([runner.md](runner/the-desk.md)), over no file that is there, its `runner.json` naming the driver of the product found and the browser looked for and found, `"browser": "headless"` or, where `--browser chrome` said so, `"browser": "chrome"`, and `"browser": "none"` where `--no-browser` said that;
   `"browser": "none"` too where the product is started with no browser of the kind asked for, since a desk that said nothing would mean the one with no window;
   and for a product the setup looks for no browser of, behind `acp`, no `browser` at all.
   A desk it wrote or cloned is then made a repository where it is none (`git init`) and given, in its own configuration and for the origin of the workspace's git host alone, an empty credential helper followed by one that asks this command for the secret `git.token` (`<runtime> <command> secret git.token --url <origin> --account <login>`):
   the agent's own pushes are handed the token from its store, and the machine's helpers, a keychain among them, are left out.
   A desk that was there is given none, and is made no repository.
   Where its configuration holds, for that origin, a helper a setup wrote before, the same to the letter but for how the command is started, the console's address and the login, that line is written again as the command is started now, in its place and once, and the setup says so.
   Every other value of the key stays as it is and in its order: a helper of the account's own making, one that reads the same secret otherwise among them, and the machine's.
4. **It writes the service that keeps the runner running**, by the module of the platform, `launchd` on macOS, `systemd-user` on Linux and `task-scheduler` on Windows ([runner.md](runner/the-service.md)): the runner started as this command was, `runner --url <origin> --account <login>`, in the desk.
   It loads it and looks for half a minute whether the runner is heard from, then says the machine, the operating system and the OS account as the runner said them, or where the runner's own lines are.
   Where a step of the module may fail and did, lingering on Linux that a system keeps for an administrator, it says what is left to do and goes on.
   On a platform without a module, and with `--no-service`, it writes none and says how the runner is started by hand: a line for a shell, the desk and the login quoted in it where they hold anything a shell reads as more than a word.
   `--service <name>` names the service to write, one the command has for the machine's platform: a name that is none of them, or one beside `--no-service`, is a misuse (2) that says the ones there are, before anyone is asked to sign in.
   On macOS it is how `launchd-daemon` is written ([ADR-0189](../adr/runner-service.md), [runner.md](runner/the-service.md)), which starts the runner with the machine, as the OS account and with nobody logged in, and which a setup writes only so.
   The command writes that service's unit in the account's home, runs nothing, and prints the one line an administrator of the machine runs once, in a shell of their own and never from a session of the account's own, which the line would end:
   it names the account beside the line, and says that the line's last words tell whether the runner runs; where the machine reads an older unit, it says too that the runner goes on with that one until then.
   The line is plain commands, for a person or an agent account that administers the machine to run ([runner.md](runner/the-service.md)).
   The command reads the file the system loads the daemon from, and prints the line for as long as that file does not hold what it wrote.
   Then it says what a runner in no login is without, a screen and a keychain a login unlocks, and how the product is signed in all the same:
   for Claude Code, by the account's secret `claude.token`, which a new desk's `runner.json` hands the product as `CLAUDE_CODE_OAUTH_TOKEN`, which a person makes in a terminal of the OS account (`claude setup-token`) and puts in on the account's page, under Settings;
   for a desk that was there, the words that would name the secret in its `runner.json`; for another product, that its own documentation says.
   It looks for the runner all the same, says that it starts once the line was run where it is not heard from, and hands over without waiting for a session.
   Where a service was written and could not be loaded, and the OS account does not own the Mac's screen (`/dev/console`), so that it has no login to load a launch agent into, the failure names the service that needs none with its whole line,
   `console agent setup --refresh --service launchd-daemon` in the desk and then the line that prints, an administrator's ([ADR-0292](../adr/runner-service.md)); nothing of that service is written unasked.
5. **It hands over.**
   Where the runner is heard from, it looks for a minute whether a session has begun (`runner.session` of `GET /api/v1/agents/<handle>`), and says: that one has, or that one begins when something wakes the agent; the address of the account's page;
   a task for the account's setup, `Set up @<handle>`, by its number and its address, where its plate holds one (`GET /api/v1/work`), as it does for an account a console before 0.6.4 made, which wrote one; that the machine's part ends there and the rest is the agent's own; how to tell the agent what changed on the machine afterwards, `console agent wake me`;
   and what it knows of sleep: on macOS, where the system can be asked (`pmset -g assertions`), that the runner holds the machine awake or that it does not; elsewhere, that the runner asks the system to and where its own lines say whether that holds; with what is left to whoever keeps the machine.
   On macOS it then says what leaves an agent unheard once nobody is at the machine, each in a line, with what to change and what the change costs.
   First, under `launchd`, a logout ([ADR-0292](../adr/runner-service.md)):
   the runner is kept in the account's login, a logout or a restart of what draws the screen ends every login and the runner with it, macOS logs an account in by itself only when the machine starts, and the machine's own service outlives every login,
   said with its whole line, `console agent setup --refresh --service launchd-daemon` in the desk and then the line that prints, and with its cost, no window on the screen and no keychain a login unlocks; where the screen is another account's, that the account is not logged in at it now.
   Then it reads the settings, as any account may read them and changing none: a sleep when idle and a power failure the machine does not start after (`pmset -g`);
   a restart the OS account is not logged in after, since its service runs while it is logged in, where FileVault is on (`fdesetup status`), which logs no account in by itself and is given up only at the cost of a disk anyone who takes it reads,
   or where the one automatic login macOS has is nobody's or another account's (`autoLoginUser` of the login window's preferences), as on a machine several agents share; and, where the account is not logged in by itself, updates of macOS that install themselves and restart for it.
   Under a service that starts the runner with the machine (`launchd-daemon`), nothing is read or said of a login: a restart stands in the way only where FileVault is on, since the disk then waits to be unlocked at the machine, by whoever may, and so do the updates that restart such a machine.
   A setting that does not answer is not spoken of.
   The last line, on macOS, Linux and Windows, names the one page of the skill running-an-agent for the machine's system, `references/on-a-mac.md`, `on-linux.md` or `on-windows.md`: what a restart and a lost login do there, said once here and in no session.

**How the command is started** is written in two places, the helper of the desk's git and the service: its runtime, then its own file, each by a whole path.
The runtime is named as the `PATH` names it: by its own name in the first folder of the `PATH` the command was started with that leads to the very program that runs, every link followed.
A runtime kept in a folder of its version behind a link that stays, `~/.local/node` for `~/.local/node-v24.1.0` say, is so written by the link, and both places go on working, untouched, once the runtime is updated and the old folder removed; what the runtime says of itself (`process.execPath`) is that folder.
Where no folder of the `PATH` leads to it, a command started by a whole path or through a program that stands in for the runtime, the runtime is named by where it is, as it is on a system that keeps it behind no link, where both names are one.
A folder for temporary files, the system's own or the one `XDG_RUNTIME_DIR` names, is passed over: a link there is one shell's own and gone before the folder it leads to.
A machine whose files name the folder of a version is put right by `console agent setup --refresh`, the service and the desk's git alike.

`--refresh` derives a machine again: a desk that is there, with a `runner.json` or an `AGENTS.md`, is left as it is, its `AGENTS.md` too, whatever the template says by now, but for the line of its git a setup wrote (point 3), and one that is not is settled as above;
the service's files are written again where they changed, and the services are printed as they are now, for the agent to put its own `AGENTS.md` right.
It runs none of the commands that load the service and unloads nothing, since it may be running under the runner it would end: what it wrote is read when the service is next loaded.
The service it writes is the one the account is kept by: a service written only where it is named, `launchd-daemon`, is that where its file is in the account's home, so that an account moved to it is not written a launch agent again; `--service <name>` names another, which is how an account moves.
Where the service leaves a line to an administrator, a refresh prints it while the file the system reads does not hold what was written, and says that nothing is left to do once it does.
Where the system reads a file only once it is told to and telling it ends nothing, as on Linux and on Windows, a refresh that wrote one tells it ([runner.md](runner/the-service.md)).

## Not yet

Hooks that report an agent's events without being asked ([roadmap](../roadmap.md#undecided)).
