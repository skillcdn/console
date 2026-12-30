# A console and a desk of one's own

A page of [the command line's specification](../cli.md), which says what holds for every command.

## Commands for the command itself

| Command | Asks the console | Says |
|---|---|---|
| `serve [<dir>] [--port <n>] [--records <dir>]` | `GET /api/v1/me` once; then every request of the pages under `/api/`, carried with the token | where it serves and as whom, and where the records of a desk are where `--records` names them; then nothing until stopped ([a console of one's own](#a-console-of-ones-own)) |
| `desk [<directory>] [--web]` | `GET /api/v1/me` once | for a person: which of their desk's files it wrote and which were there, with `--web` the shell of the desk's pages written in `web/`, and last what is next, in order, to say to an agent begun in that folder ([a desk of one's own](#a-desk-of-ones-own)). Needs no project; for an agent account it writes the shell alone, with `--web`, into its desk, and nothing without it; refused under a directory that works in a project |
| `desk check [<directory>]` | nothing | each problem of the collections of the desk in the directory, the current one unless another is named, with its file and what is wrong; or that they read right, with what each collection keeps; or that the desk keeps no collection, which is no failure, what else it keeps under `records/` being its own and not read ([records.md](../records.md#the-check), [ADR-0117](../../adr/desks.md)). Ends in 1 with any problem. Needs no sign-in and no project |
| `help`, `help <command> [<form>]`, `help everywhere` | nothing | the table of the commands; a command's page, or the page of one of its forms, the one a flag names where a form is typed as a flag (`help skills search`, and `skills --search --help`); what holds for every command: the options every command takes, the exit codes, the refusals any command may meet and which console a command talks to ([ADR-0167](../../adr/cli.md)). |
| `--version` (also `version`, `-v`) | nothing | which version of the command this is, and where it is installed, in one line on standard output; on standard error, where the documentation of that version is |

Some of these need more than their row:

- `help`, `help <command> [<form>]`, `help everywhere`: A word that is no command is answered with the forms it is the last word of, else with the nearest commands there are, and one that is no form with the forms the command has.
- `--version` (also `version`, `-v`): the documentation it names is the folder of the package, which carries `docs/start.md`, the skills, the specifications and `CHANGELOG.md`, and the repository's pack at the tag of the release,
  `https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@<version>:`, or with no ref, the pack as it is now, where the version is not a release's three numbers or the command knows none, for an MCP client or `skillcdn find` ([ADR-0294](../../adr/repository.md)).

## A console of one's own

`console serve [<dir>] [--port <n>] [--records <dir>]` serves a console a person built from the package, for themselves ([ADR-0014](../../adr/cli.md)):
the build in `<dir>` (its `index.html` and files) at `http://127.0.0.1:11197/`, or the port given (`0` for one the system picks),
and everything under `/api/` carried to the console the command is signed in to, with its token, or its session where it is signed in as the account itself ([Signing in](signing-in.md#signed-in-as-the-account-itself)), as `Authorization: Bearer`, so that the pages never hold the token and the organization's console allows no other origin.
The command listens on the loopback only and answers no request whose host is not it; a request to the API that the browser says comes from another site's page (`Sec-Fetch-Site`) is refused, as is one from a browser that does not say and names another origin.
A `GET` of a file of a plugin's frame, the console's stylesheet and faces for frames among them, is carried whatever page asks, and with no token: the console answers those to anyone ([plugins/the-frame.md](../plugins/the-frame.md)).
What is the browser's does not travel: cookies, the page's `Origin`, the browser's own metadata, and the referrer but for its origin when that is a page on this machine (a loopback, on any port), which travels as `Referer: <origin>/` so that the console knows which page may embed a plugin's frame ([ADR-0083](../../adr/cli.md));
what comes back travels decoded, without a cookie.
The browser's `user-agent` travels as it is, so what the pages ask names no command and is held to no version, by the console or by the command ([ADR-0025](../../adr/cli.md)).
The feed's stream passes through as it streams, and a file handed in as a form.
Without a directory only the API is served, for a development server to send its `/api/` requests to with the loopback's host, so that a console is built with its reloading against the real board.
The command checks the token against the console first (`GET /api/v1/me`), says where it serves and as whom, and runs until stopped.

`--records <dir>` serves what a desk keeps beside them ([ADR-0117](../../adr/desks.md)): the directory named, a desk's `records/`, at `/records/`, for the desk's pages to show, as `console serve dist --records ../records` run in a desk's `web/`.
Each file is read when it is asked for; `GET` alone; nothing outside the directory, no file whose name begins with a full stop, no listing; to the pages of this origin and to no other site's.
What is answered how, and what is refused by which code, is [records.md](../records.md#serving).
A directory that is not there yet is no error, since a desk has its `records/` once it keeps something ([ADR-0122](../../adr/desks.md)): every path under `/records/` answers `404` until it is there, the line the command prints says that nothing is kept there yet, and what comes to be kept is served from then on, with no restart.
What is there and is no directory is refused before anything listens, and without `--records` every path under `/records/` answers `404`, `records.not_served`, never the build's page.
The pages learn from the same answer that they hold a token (`agent`), or a command's session (`session`), and offer nothing a token cannot do.
How a console is built from the package is in the [package's README](../../../packages/console/README.md#a-console-of-your-own).

## A desk of one's own

`console desk [<directory>] [--web]` writes a person's desk ([ADR-0115](../../adr/desks.md), [ADR-0122](../../adr/desks.md)): a folder of their own that their agent begins in, and that they make a repository of at their own git account.
It asks the console who the command is signed in as and writes the package's template for them ([runner.md](../runner/the-desk.md)), which is the least: `README.md`, `AGENTS.md`, `CLAUDE.md` and `.gitignore`, and nothing under `records/`, `web/` or `work/`, each of which is there once it is used.
Where a command typed in a folder bound to nothing would go to another console than this one, `AGENTS.md` says so in one sentence, with the `--url` every command of it typed there says.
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

An agent account's desk is settled by `console agent setup` ([Setting a machine up](setting-a-machine-up.md)), and none of a desk's own files is written for one: without `--web` the command ends in 1 and writes nothing.
With `--web` it writes the shell of the pages and nothing else, into `web/` of the directory named, which must hold an `AGENTS.md`, so `console desk . --web` in its desk ([ADR-0122](../../adr/desks.md));
the title is the account's name, and no line says what is next (`next` is empty), since an agent account that asks for the shell is shaping its desk already.

`console desk check [<directory>]` reads the collections of a desk, a person's or an agent account's, and says whether they read right ([records.md](../records.md#the-check)); what else a desk keeps under `records/` is its own, and is not read.
It asks nothing of the console.
