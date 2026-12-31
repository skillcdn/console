# Documents and rules

A page of [the command line's specification](../cli.md), which says what holds for every command.

## The documents

A project's pages of Markdown ([ADR-0009](../../adr/documents-and-files.md)), by path (`guides/onboarding`):
`console docs` lists a folder, `console doc` reads a page, `console doc write` writes one, the first version or the next, keeping the title when none is said, `console doc attach` adds a file from the machine, `console doc archive` and `console doc restore` put a page away and bring it back.
A link in a body whose destination is a page's path refers to that page, and `console doc` says what refers to a page in return.
A path is taken as a file's is typed too, with a slash before or behind it or with `.md`, none of which a page's path can hold.
A page's path given to `docs`, or a folder's to `doc`, is said to be that, with the line that reads it (`guides is a folder and no page: console docs guides`), which each asks the other's route for; a folder that holds nothing is said not to be there.
An agent writes down what it learned where the next agent will read it, and refers to it from its reports and in what it asks.

## Commands for documents

| Command | Asks the console | Says |
|---|---|---|
| `docs [<folder>] [--archived]`, `docs --search "<words>" [--archived]` | `GET .../docs?folder=` or `?q=` | the folders and the pages of a folder, or the pages found by words: one line per page. A search is of every page of the project, and every bare word typed is of it: no folder narrows it ([ADR-0179](../../adr/pack.md)). One that finds nothing says the words it looked for, `No pages: none holds every word of "<words>"`, so that a folder typed beside them is seen to be one of them. |
| `doc <path> [--version <n>\|--versions]` | `GET .../docs/<path>`, `.../versions`, `.../versions/<n>` | the page in full: its body, what it refers to, what refers to it, its files; or its versions; or one as it was |
| `doc write <path> [--title <title>] --body <markdown>\|--file <path> [--base <version>]` | `GET .../docs/<path>` for the title when none is said, then `PUT .../docs/<path>` | the path, the title and the version written, what the page refers to, and the page's address on a line `page: <address>`, as a task's; the title is shown above the body, on the page and by `doc`, so the body does not begin with it |
| `doc attach <path> <file> [--label <words>]` | `POST .../docs/<path>/files`, as a form | how many files the page carries; a picture attached is shown where the page's body names it as `![words](its name)` |
| `doc archive <path>`, `doc restore <path>` | `POST .../docs/<path>/archive`, `.../restore` | that the page is put away, or back. A form's word is the form where a path follows it, the form's flags before the path or after it, and a page's path alone: a page called `write` is read with `doc write`, and written with `doc write write` |

`--base` is the `baseVersion` of the write, for a page and for the rules: refused where what is there has moved on since that version, and with `--base 0` where anything is there; left out, the write is made over whatever is there.

## Commands for the rules

| Command | Asks the console | Says |
|---|---|---|
| `rules` | `GET .../rules`, or `GET /api/v1/rules` without a project named, and `GET /api/v1/me` | the rules that hold, as they read for the person (`{language}` is the language they read in, or the task's while they have none) ([ADR-0023](../../adr/agent-instructions.md)), under a first line that says what follows ([ADR-0119](../../adr/agent-instructions.md)) |
| `rules write --body <markdown>\|--file <path>\|-\|none [--workspace] [--base <version>]` | `PUT .../docs/rules` or `POST .../docs/rules/archive`; with `--workspace`, `PUT /api/v1/rules` or `POST /api/v1/rules/archive` | the version written of what the project adds to the rules, or with `--workspace` of what the organization adds ([ADR-0120](../../adr/agent-instructions.md)); that a text which adds nothing to the console's rules wrote nothing |

Some commands need more than their row:

- `rules`: the first line says `Rules <mark>:`, which parts there are, in the order they are printed, and how a take in this session leaves them out (`console take <number> --rules <mark>`).
  The mark is the first eight hex characters of a SHA-256 over the rules as they read for the person, the console's rules with what the organization adds, what the project adds and the plugins' lines, in the language they are read in:
  the same for the same rules, another once a rule changed, for another project's and in another language; a project that adds nothing has the mark of the workspace's alone.
  Then the parts, what differs first and what always holds last ([ADR-0120](../../adr/agent-instructions.md)): what this project adds, with its version and who wrote it;
  under `## Plugins`, a line per plugin bound to the project that the person holds a role in, or at the workspace every plugin they may use, with the sentence its manifest gives agents and `console plugin <key>` to start with ([plugins/rest-and-command.md](../plugins/rest-and-command.md), "The command");
  what the organization adds, with its version and who wrote it; and the console's rules, which always hold.
  A part that adds nothing is not printed, and the first line does not name it; where nothing is added at all, it says that the console's rules stand alone.
  What is added stands first because it is short and is what differs between projects; where the parts differ the earlier holds, as the line says.
  `--json` carries the rules as the console answered them, and `mark`.
- `docs <folder>`: a path with nothing at it is answered with the line that lists what was put away there, and with `--archived` as nothing at all.
- `rules write --body <markdown>|--file <path>|-|none [--workspace] [--base <version>]`: or, with `none`, that what was added is put away; for an owner of the project, or an administrator for the organization's.
