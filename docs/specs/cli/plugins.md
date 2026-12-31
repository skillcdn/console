# Plugins

A page of [the command line's specification](../cli.md), which says what holds for every command.

## Commands for plugins

| Command | Asks the console | Says |
|---|---|---|
| `plugins` | `GET /api/v1/plugins`, `GET /api/v1/me` | one line per plugin the person may use ([plugins.md](../plugins.md)): key, name in their language, version, state, their roles in it, what they have to do in it first. Needs no project |
| `plugin <key>` | `GET /api/v1/plugins/<key>`, `GET /api/v1/me` | the plugin whole: what it is, the sentence for agents, the roles held in it, its board project, a line per command and query the person may run with its usage, where its skills are, its settings; its problems, a job that failed twice running among them, and a line per job, how often it runs, how its last run went and since when it has failed, and when it runs next, where it has any |
| `plugin <key> help [<command>]` | `GET /api/v1/plugins/<key>` | one command or query in full, as `help <command>` prints one: the usage, the arguments with their types and bounds, the roles; or every one in a line, as `plugin <key>` has them |
| `plugin <key> <command> [<args>] [--<name> <value>]... [--file <path> \| -] [--task <number\|id>\|--run <id>]` | `POST /api/v1/plugins/<key>/files` as a form, where `--file` or `-`; then `POST /api/v1/plugins/<key>/invoke` with the words as typed after the command's name, the handle, the project the command works in and the run named | what the command says, or a query's answer as JSON, a file a query answers saved under its name; `--json` the whole answer |
| `plugin <key> close-notice <notice>` | `GET /api/v1/plugins/<key>`, then `POST .../notices/<notice>/close` | that a [notice](../plugins/notices.md) of the plugin's that stands for the person is closed for them, each item for the occasion it stands for, and what each said; one that does not stand for them is refused with where they are named |
| `plugin <key> records <collection> [<id>] [--where <field>=<value>]... [--search "<words>"] [--project <key>] [--order <field>[:desc]] [--limit <n>] [--after <cursor>] [--archived] [--versions]` | `GET .../records/<collection>?where=&q=&project=&order=&limit=&after=&archived=`; `GET .../records/<collection>/<id>`, `.../versions` | the records the person may read, one a line with the data compact, and the cursor the next page is asked with; one record whole; its versions |
| `plugin <key> events [--kind <kind>] [--limit <n>] [--offset <n>]` | `GET /api/v1/plugins/<key>/events` | the plugin's events the caller may read ([who may](../plugins/rest-and-command.md)), newest first, one a line: its number, when, its kind, who did it and through what, and what it says; `--kind plugin.failed` for the failures alone, which is where a job's failure says why; a page of up to 100, 50 unless said; where the console answers none, `No event of <key> that you may read` |
| `plugin <key> skills [<folder>\|<file>]`, `plugin <key> skills --search "<words>" [--path <folder>]`, `plugin <key> skills --rows\|--code [<folder>\|<file>]`, `plugin <key> skill <path>`, `plugin <key> skill --file <path> [--offset <n>] [--limit <n>]` | `GET /api/v1/plugins/<key>/skills` | the plugin's own skills, a pack read from its package, printed exactly as `skills` and `skill` print a project's |
| `plugin <key> enable --consent <capability>,... [--board new\|<key>] [--projects all\|<key>,...] [--set <key>=<value>]...`, `plugin <key> disable` | `GET /api/v1/plugins/<key>`, then `POST .../enable` or `POST .../disable` | what changed, as it is now; for an administrator |
| `plugin <key> capabilities [--consent <capability>,...\|none]` | `GET /api/v1/plugins/<key>`; with `--consent`, then `PATCH .../consent` | the capabilities it requires, and the optional ones it holds and does not, as they are now; for an administrator |
| `plugin <key> settings [--set <key>=<value>]...` | `GET /api/v1/plugins/<key>`, `GET /api/v1/me`; with `--set`, then `PATCH .../settings` | the settings, as they are now; for an administrator |
| `plugin <key> secret <name> [--key <key>] [--remove]` | `GET /api/v1/plugins/<key>`, then `PUT` or `DELETE .../secrets/<name>` | what changed, as it is now; for an administrator; `--key` for a keyed secret, one key at a time |
| `plugin <key> grant <role> --person <member>\|--project <key>\|--plugin <key>\|--team <key>\|--everyone`, `plugin <key> revoke <grant id>` | `GET /api/v1/plugins/<key>`, and `GET /api/v1/people?login=` for a person, then `POST .../grants` or `DELETE .../grants/<id>` | what changed, as it is now; for an administrator |

Some commands need more than their row:

- `plugins`: A plugin's words, its name, its settings and what it asks, are printed in the person's language, else the workspace's, else English ([ADR-0081](../../adr/pages.md)), by `plugin <key>` and its forms too.
- `plugin <key>`: the usages of its commands have every option where they are 1,500 characters together at most, so that one is typed from its line;
  longer ones are in brief, the positionals and the required flags, and the rest as `[options]`, since an agent reads this whole at every first use.
  A plugin with no board project names the one `enable --board new` would make, with its mark.
- `plugin <key> events`: of a `plugin.failed` it says the problem, and of a `plugin.command` the command and how it ended.
- `plugin <key> <command> [<args>] [--<name> <value>]... [--file <path> | -] [--task <number|id>|--run <id>]`: exit `3` with the decision's id, the project it waits in and `console decision <id> --wait 100` when the command raised one, which reads it wherever it is;
  the console's refusal with its code otherwise, a word that does not fit with the line that says what this command takes (`console plugin <key> help <command>`);
  `--json`, `--url`, `--account`, `--project`, `--file` and `--run` are the command's own wherever they stand, and so is `--task`, unless the plugin's command has an argument of that name: your open run on that task of the plugin's board project, whose runs alone the console takes for it, begun through this sign-in and looked up there wherever the command is run;
  where none is, or the plugin has no board project, it is refused before a file is sent (`run.none`), with the tasks yours there are open on;
  every other word is the plugin's, and the console parses them against the definition.
- `plugin <key> enable --consent <capability>,... [--board new|<key>] [--projects all|<key>,...] [--set <key>=<value>]...`:
  it prints what each capability the plugin asks opens, those it requires apart from those it can go without, and refuses unless `--consent` names again every one it requires, the optional ones it is to hold beside them ([ADR-0060](../../adr/plugins.md)),
  makes the board project the manifest proposes with `--board new`, with the mark it names for it, or chooses one by key, puts the plugin on every project or on the keys named, and sets the settings read as their types, an empty value clearing one.
- `plugin <key> skills [<folder>|<file>]`, `plugin <key> skills --search "<words>" [--path <folder>]`, `plugin <key> skills --rows|--code [<folder>|<file>]`, `plugin <key> skill <path>`, `plugin <key> skill --file <path> [--offset <n>] [--limit <n>]`:
  it asks `GET /api/v1/plugins/<key>/skills`, `.../skills/one`, `.../skills/file`, `.../skills/browse`, `.../skills/find`, `.../skills/rows`, `.../skills/code`, as `skills` and `skill` ask a project's.
- `plugin <key> secret <name> [--key <key>] [--remove]`: the value is typed unseen at the terminal, or read from standard input when piped or redirected from a file, never an argument; it is sealed and shown never.
  Given nothing, the command says the line that redirects a file: on Windows by the system's own shell (`cmd /c "… < file"`), since PowerShell has no `<` and writes what it pipes anew, unless the shell is Git's.
