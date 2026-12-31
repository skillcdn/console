# Signing in

A page of [the command line's specification](../cli.md), which says what holds for every command.

A person installs the package where the agent runs, or has the agent install it, and the command connects once ([ADR-0011](../../adr/sign-in.md)):
`console login --url <origin>` asks the console to connect, prints the address of the console's own page and a code of eight characters, and waits, up to the fifteen minutes the code is good for ([ADR-0240](../../adr/sign-in.md));
the person opens the address signed in, checks that the page shows the same code, and where the request came from, names the agent and approves; and the command receives a token of its own, which it never prints.
An agent that can run commands does this itself, in two calls ([ADR-0129](../../adr/sign-in.md)):
where no terminal shows the command's words as they are printed, the host that runs an agent's commands shows them when the command ends, so the call that begins a connection prints the address and the code, then a line that says to tell the person both now, in a message of its own, before the command is run again,
and a line that names the command to run again, how long a call of it waits (up to ninety seconds; at a terminal told `--wait 0`, while the code lasts) and, apart from that, the moment the code lasts until; it keeps the connection that waits beside the logins, and ends at once with `0`.
The telling has a sentence of its own, before the one that names the command, since an agent that read the two in one ran the command first and told its person after, and the call's wait is said apart from the code's end, which an agent took for the wait.
Whether a terminal shows the words is asked of the command's standard output, so a call through a pipe or into a file is one that no terminal shows.
The next `console login` for that console begins no new code, claims the one kept, and waits for the approval, ninety seconds a call, ending with `3` and the words to wait on while the code lasts.
`--wait <seconds>` says another wait for either call, and at a terminal too, where a wait that ran out keeps the connection the same way; with none said, a terminal's call waits where it stands and keeps nothing.
What is kept of a connection that waits is its secret, its code, its page and its end, in the credentials file under its mode, for as long as the code lasts: it is never printed, `console logins` names the code and its end, `console logout` forgets it, a login kept at that console ends it, and whatever the command keeps anew carries none whose code ran out.
A connection kept whose code ran out, or that the console no longer knows (`connect.not_found`: it ran out there, a person said it was not theirs, or it made way for others), is forgotten and said, and a new code begun in the same call.
A call that asks to be the account itself (`--self`) does not go on with an agent's connection kept for that console, nor an agent's call with the account's: the one kept is forgotten and a new code begun.
`--agent <name>` says what it calls itself; left out, the command names the agent it runs under where its environment says so (Claude Code, Codex), else `An agent`; the machine's name follows (`Claude Code on <machine>`), and the pages show the name before `on` with the whole on hover.
A token made by hand on the Agents page is read from standard input with `--token-stdin` instead, for a script or a job, and checked against the console (`GET /api/v1/me` must know the person).
Either way the command keeps the token as a login, with the console's address, the person's login there and the workspace's time zone as the console last said it (at `login`, `whoami` or `workspace`), in `$XDG_CONFIG_HOME/skillcdn-console/credentials.json` (`~/.config/skillcdn-console/credentials.json` when `XDG_CONFIG_HOME` is unset),
readable by the person alone where the system can say so and written whole in one step ([ADR-0027](../../adr/sign-in.md)).
The moments the command prints are in that zone ([ADR-0035](../../adr/workspace.md), [ADR-0416](../../adr/cli.md)): the day and the minute (`10-18 15:04`), with the year before it where that is not this one, and with the offset after it (`10-18 15:04+09:00`) where the machine's own clock says another hour.
They are in UTC (`10-18 06:04Z`) while no zone is known, and as the API gives them with `--json`.
A file in its first shape, one address and one token, as a machine signed in with 0.1.18 or before still holds it, is read as one login, the default, and is written in the current shape when it is next written; that reading goes once a token of that time is over (from 2027-02).
One machine holds a login per console and account: `login` at a second console adds one beside the first, the first is the default console, `--default` makes another the default, and `login` repeated for the same console and account replaces the token, giving the old one up at the console.
`console logins` lists them, never a token.
`logout [--url <origin>] [--account <login>]` gives one login's token up at its console (`DELETE /api/v1/me/token`) and forgets it; a console out of reach leaves the token to the Agents page, where its person or an administrator removes it;
a console that refuses the token because its person is out (`auth.deactivated`, `auth.not_admitted`, [ADR-0044](../../adr/sign-in.md)) keeps it for when they are back in, and the command forgets it here.
A token is never taken on the command line, never typed, and never printed, and a file the command cannot read as its own is never written over: the command says so and stops.
Nor is the file written in a shape the command would not read back: what a console answered, the connection that waits or the login a token becomes, is held to the file's own bounds before anything is kept, and where it is beyond them the command says that the address answered what it cannot keep and stops with `1`, with nothing written and no token given up for it;
what `POST /api/v1/connect` answers is read within the same bounds ([rest/tokens-and-sessions.md](../rest/tokens-and-sessions.md#connecting-an-agent)).

Which console a command talks to is decided first, and the token is then the one for that console alone: the address is `--url <origin>`, else `CONSOLE_URL` in the environment, else the console `.skillcdn-console.json` binds the directory to, else the one a runner names to its sessions, else the default login;
the token is `CONSOLE_TOKEN` where `CONSOLE_URL` names that address (the two are a pair, for a hook or a job, and one without the other is refused), else the login kept for the address, for the account `--account <login>` names, or the directory or the runner where the address is the one it names, or the one account there.
A runner names its own console and its account's login to every session and job it starts on its machine, in `CONSOLE_DEFAULT_URL` and `CONSOLE_DEFAULT_ACCOUNT` ([ADR-0027](../../adr/sign-in.md)), and never a token: the console writes a wake's commands without knowing the machine, and they are typed as they stand.
No command writes the two, and nobody has to set them.
A console nobody is signed in to here gets no request, whatever is kept for another; several accounts at one console with nothing to say which stop the command.
An address is `https`, or `http` on this machine alone (`localhost`), and a redirect is never followed, so that a token travels to the console it was issued by and nowhere else.
`whoami` and every refusal name the console and the account.

From then on the agent is that person on the board ([ADR-0004](../../adr/sign-in.md)): what it does is attributed to the person and shown as done by the agent, called what the person called the token unless `take --agent` says otherwise.

The command names its version on every request, as the product token of its `user-agent` (`skillcdn-console/<version> (cli; node <v>; <platform>)`), and the console holds it to the versions it takes ([ADR-0025](../../adr/cli.md)):
from 0.9.0, every command of the console's line and of the lines next to it, within its major and never before 0.9.0, from the floor the console names ([ADR-0038](../../adr/cli.md), [versions](../versions.md#the-line-and-the-floors)).
A command outside the range is refused with `426` (`client.outdated`, `client.too_new`), `login` included, and exits with `4` after printing the command that updates it where it is installed:
`npm install -g @skillcdn/console@<version>` for one installed for the machine (`pnpm add -g`, `yarn global add`, `bun add -g` where those put it there),
`pnpm add @skillcdn/console@<version>` in the project's root for one installed in the project the working directory is in (the manager its lockfile names), or `npx`, `pnpm dlx` and their kind at the version for one fetched for the run; for a checkout, pull and build.
Within the range, a command older than the console is told once a day, on stderr, that a newer one exists, and one newer that what the console has not got yet is refused as not found; what it last said is kept in `notices.json` beside the credentials, and `--json` output stays the console's.
`whoami` says the versions every time: one where the console and the command are the same, else both, where the command is installed and what the console takes.
The command holds the console to a floor of its own the same way, the oldest console it works with (`CONSOLE_AT_LEAST` in the package's `compat` module): a console below it is refused by the command itself as `console.outdated`, in the console's own form, with the command to install for that console, and exit code `4`.

## The project

The board is a project's ([ADR-0008](../../adr/workspace.md)), and every command on it works in one: the one `--project <key>` names, else `CONSOLE_PROJECT` in the environment, else the one `.skillcdn-console.json` names in the working directory or the nearest directory above it.
`console use <key> [--url <origin>] [--account <login>]` writes that file, after checking that the console knows the project to the person: the project; the console the command talked to, every time, since what is the default login on one machine is another console's on the next ([ADR-0112](../../adr/sign-in.md));
and the account only where `--account` says so, or where the directory named it before, so that a file to be committed carries nobody's account unasked; never a token, and a key the file does not know is dropped on reading.
A file from before, with the project alone, is still read, and means the default login.
It is meant to be committed in a private repository, so that everyone who works in the checkout, and every agent they run in it, is in the same project at the same console without saying so, and left out of a public one, which it may bind to the organization's console.
With none of the three, a command on the board works in the only project the member may work in, which it asks the console for (`GET /api/v1/projects`);
where there are several it says them and exits with `1` (`Say which project, --project <key>: web, ops. For every command in this folder: console use <key>.`), twelve at most and how many more, and where there is none, who puts the member in one.
Where the console does not answer with them, the command ends with that refusal, its words and its exit code.
A command that changed something in the only project says so last (`In web, the only project you may work in.`), on standard error with `--json` or where it was refused after the change; nothing is said where the project was named or a decision's id said it.
What changes how others work in a project is no command for a project nobody named, and asks for it where there is only one too: `rules write` and what `doc` changes on the page of the rules, `goal new` and `goal edit`, `member add`, `role` and `remove`.
A line that is printed about the only project names it where the command reads the organization's without it or asks for it.
`skills`, `skill` and `rules` read what is the organization's then and ask for no project ([ADR-0113](../../adr/pack.md)), and a decision is found by its id in whichever project it is: a directory that names no project, a desk or a folder a repository is about to be made in, is where the skill that sets one up is looked for.
`console whoami` says which of the three named the project, and whether the console has it, before any command on the board is run.
A project the console does not have, or does not show the member, is refused by every command as `project.not_found`; where the directory's file or the environment named the key, which whoever runs the command has not in front of them, the refusal says what `whoami`'s says, on every command that works in that project: the key, the console, what named it, and the two things to do.
Where the command itself named it, the refusal names the console it was asked of, and the listing of the projects there: `No project has this key at <origin>, or it is not yours to see. console projects lists the projects you may work in there.`
**What only an agent account does, for itself**, its secrets, `agent listen`, `hear`, `messages` and `say`, `agent wake me` and `reset me`, and `agent me`, `settings me` and `signals me`, is of the one console it is itself at ([ADR-0394](../../adr/runner.md)).
In a session or a job of its runner that is the console the runner names (`CONSOLE_DEFAULT_URL`, above), whatever the directory is bound to and whatever the account is there.
Where nothing names it, and the directory or the default login leads to a console where it is a member as anybody is, it is the one other sign-in kept here that is the account itself (`login --self`).
The command goes there, and standard error says so:
`At <origin>, your own console, and not at <the other>: this is an agent account's own, kept where its runner is.`
With `--url`, `--account` or `CONSOLE_URL` it goes where it was told, and is refused there with what is missing (`agent.not_found`).
A command that an answer, a refusal or a misuse prints to be run next goes to the console, as the account and in the project this one was about ([ADR-0186](../../adr/cli.md)): it carries the `--url`, the `--account` or the `--project` wherever a command typed here without it would go elsewhere, and none that it does not need, so that a flag which named the default is left out.
Where the console no longer knows a sign-in that was an account's own (`--self`), the line that signs in again names both ways, since who the member is cannot be asked any more: `console login`, and for an agent account itself `console login --self`.
One that is for somebody else at a machine of their own, an administrator who restores a project say, names the console every time, since what is the default there is not known here, and no account.
`console projects` lists the projects the person may work in, with what they are in each; a project the person may not see is not found, as if it were not there.

## Commands to sign in and to name the project

| Command | Asks the console | Says |
|---|---|---|
| `login --url <origin> [--agent <name>] [--self] [--token-stdin] [--default] [--wait <seconds>]` | `POST /api/v1/connect`, then `POST /api/v1/connect/claim` until a person approved, in the same call at a terminal and in the next where there is none ([ADR-0129](../../adr/sign-in.md)), then `GET /api/v1/me` and `GET /api/v1/projects` with the token; `DELETE /api/v1/me/token` with the token a repeated login replaces | the address and the code for a person, and when the wait for them ends |
| `logins` | nothing | one line per login: the console, the account, what the token is called or that the command is signed in as the account itself, since when, and which is the default, the runner's own in a session of one; never a token or a session's secret; then one line per connection that waits for a person while its code lasts: the console, the code, its end and the command that waits for it, never its secret (`waiting` on `--json`) |
| `manager` | `GET /api/v1/me/manager` | whom the person reports to, a person or an agent account, with what they do and what they are; and the administrators, who stand in, where they report to nobody or their manager is out ([ADR-0084](../../adr/agent-accounts.md)), the others where whoever asks is one, or `No administrator stands in.` ([ADR-0180](../../adr/agent-accounts.md)). Needs no project |
| `logout [--url <origin>] [--account <login>]` | `DELETE /api/v1/me/token` | that the login's token is given up and forgotten, or that the console keeps it while its person is out, or that the console was out of reach and the token is left to the Agents page |
| `whoami` | `GET /api/v1/me`, and `GET /api/v1/projects/<key>` where a project is named, else `GET /api/v1/projects` | the login and the role, an agent account by its handle first (`@mira (carol, member)`), the workspace, the address, and the project this directory works in, asked of the console ([ADR-0112](../../adr/sign-in.md)) |
| `projects [--archived]` | `GET /api/v1/projects`, with `archived=true` for the flag | one line per project: key, name, what the person is in it, what waits in it; in none, `GET /api/v1/me` says what is the person's to do: an administrator makes one, anyone else is listed in one by an administrator. An archived project is in the list of `--archived` alone, with the moment it was archived ([ADR-0193](../../adr/workspace.md)) |
| `use <key> [--url <origin>] [--account <login>]` | `GET /api/v1/projects/<key>` | that the directory works in the project from now on, at which console, and as which account where it binds one, that the file names the project and the console and never a token, and that `console rules` says what its people ask |

Some commands need more than their row:

- `login --url <origin> [--agent <name>] [--self] [--token-stdin] [--default] [--wait <seconds>]`: when the wait for them ends is printed as a moment is: in the workspace's time zone where a login at that console kept it, else in the machine's own, always with its offset, since an agent passes the moment on to a person, and in UTC where the machine says none;
  then who the token is, whether this is the default console, and where the token, or the session's secret of `--self`, is kept:
  the credentials file by its path at a terminal, and, where no terminal shows the words and an agent reads them, only that the command keeps it on this machine and never shows it, since that file is the one an agent must never open;
  where the environment holds an address and a token, that these go before a login until both are unset;
  else, where another console stays the default, that a command goes there (`The default console here stays <origin>: a command goes there unless it says --url <url>, or its directory is bound to this one.`), or, where none is, that a command names one: what holds in a folder bound to nothing, wherever the login was typed;
  last, what is bound to a project and nothing of a next step (`Only a project's checkout is bound to it: console use <key>, of web, ops.`, with the projects there are, or the line that lists them, and with `--url <url>` where this console is not the default), since a desk, or a folder that is no checkout of a project's repository, is bound to none; keeps the login.
- `logout [--url <origin>] [--account <login>]`: a connection that waited for a person at that console is forgotten with it, and where nobody is signed in at that console, or as the account named, it is forgotten all the same and said so, with `0`, where the command otherwise refuses with nothing to forget.
- `whoami`: of the project it says its key, its name, and what named it, `.skillcdn-console.json` with the directory that holds it, `CONSOLE_PROJECT` or `--project` (`; project web (The web app), named by .skillcdn-console.json in /work/app`);
  where nothing names one, that comes first, since the agreement of a checkout sends its agents to the board where this answer names a project, and a folder bound to none is none of its:
  `; no project named here`, then the only one a command works in (`: a command on the board works in web, the only one you may work in`), those there are to name (`: --project <key>, of web, ops`), or `, and you are in none yet`; nothing more where the console does not list them.
  A project the console does not have, or does not show the member, is said on that line, and the command ends with exit `1` and `project.not_found` after the lines below, the message naming the key, the console and what named it, then the two things a person can do about it:
  where the project is there and the member is not in it, one of its owners lists them (`console member add <member> --project <key> --url <origin>`, with the member's login); where the key is wrong, the directory is bound to the right one, the key the repository's agreement names or the one the person says, with `console use <key>`, or `CONSOLE_PROJECT` is set to it;
  the first names the console every time, being for somebody else, and the second where it is not the default; both are said as what is done and by whom, never as a command to whoever reads, since which key is right is not the reader's to choose; `--json` carries `project`, `projectName` and `projectSource`, null where nothing names one, and `onlyProject`, the key of the only one then.
  Then, in one line, that a task is worked by taking it, nothing read first, and what a take prints, the task, the rules and the commands of a run, that work given with no task is written and taken in one command, `console task new "<title>" --take`,
  and for what a take does not make plain the skill working-the-board, last, where it is on this machine, in a directory that names no project too, as an agent account's desk does:
  the sentence of a checkout's agreement says that this answer says how, and the line names nothing to read before a task, within 240 characters before the path ([ADR-0217](../../adr/agent-instructions.md));
  then the version the command and the console are both of; or, where they differ, each one's, where the command is installed, the range the console takes and the update to make.
  Keeps the workspace's time zone on the login it used, so that the moments the command prints are in it from then on ([ADR-0035](../../adr/workspace.md)).
  Of a project that is archived it says so beside the project, that it is read and written in by nobody, and the line that restores it ([ADR-0193](../../adr/workspace.md)); `--json` carries `projectArchived`.
- `use <key> [--url <origin>] [--account <login>]`:
  then the sentence for the checkout's agreement (AGENTS.md, or CLAUDE.md), to be copied as it is, which has an agent run `console whoami` before its first step and work the task through the console when that names a project or the file is in the checkout, as the answer of `whoami` says how, and names nothing else to read; writes `.skillcdn-console.json`.
  A directory is bound to an archived project as to any other, since its record is read from there, and the answer begins with a line that says it is archived and what restores it.

## Signed in as the account itself

`console login --self` signs the command in as the account ([ADR-0084](../../adr/agent-accounts.md)), which is how an agent account's own command signs in, and nobody else's: opened by a person, the page says that it is that account's to open (`connect.agent_account_only`), and a person's command connects without `--self`, as an agent of theirs.
The connection is the one every login makes ([ADR-0011](../../adr/sign-in.md)), asking to be the account (`as: "self"`): the command prints the address and the code, the account opens the page in a browser signed in as itself, and says "this is me".
What the command is then handed and keeps is a session of its own in place of a token: kept for as long as it is used, ended when left unused for the deployment's `SESSION_TTL_DAYS`, so that an agent at work has nothing to renew and one that stopped lapses by itself.
It is presented as a token is and is held to what a token may ask; it is taken, too, where a token the account made is refused: for what is the account's own, its secret store among it, and by the runner's routes, whose one credential it is ([rest/agent-runner.md](../rest/agent-runner.md)).
What is done with it is done by the account, and names no agent beside it.
`console logins` and `console whoami` say that the command is signed in as the account itself; `console logout` gives the session up; the account sees it among its sessions, and ends it there, as its supervisors do on the agent's own page.
