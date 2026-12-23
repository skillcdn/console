# Documents and rules

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## The documents

The project's pages of Markdown ([ADR-0009](../../adr/documents-and-files.md)): each under a path of lowercase segments separated by slashes (`guides/onboarding`), which is its address and does not change; the folders are what the paths say.
In every path below, the document's path is **one segment of the URL, its slashes encoded** (`/docs/guides%2Fonboarding`), which is what `projectPath(key, "docs", path)` builds.
Whoever may see the project reads them; whoever may work in it writes them, with a session or a token.
The page `rules` is the project's rules ([ADR-0023](../../adr/agent-instructions.md)):
written, put away, brought back and given files by an owner alone (`auth.forbidden` otherwise), kept to `MAX_RULES_LENGTH` (`request.invalid`), with the one title `Rules` whatever was sent, written again when it was put away, and in no folder and no search, since it is the project's configuration; it is read at its path as any page is.

### `GET /api/v1/projects/<key>/docs?folder=&q=&archived=`

`{ "folder", "folders": [path, ...], "items": [document, ...] }`: the pages of a folder (`folder=guides`; the root when left out or empty), by title, and the folders in it, as paths, by name; at most `LIST_LIMIT` of each.
With `q=<words>` (`MAX_SEARCH_LENGTH`), the pages found by their words in the title or the body, the best first, through the database's own text search and the title and the path by substring; `folder` is not looked at then, and `folders` is empty.
Archived pages are left out unless `archived=true`.
A page here is everything but its body: `id`, `path`, `title`, `version` (the number of the latest version, from 1), `updatedBy` and `agent` (who wrote the latest version, and the agent they wrote it through, or `null`), `archivedAt` (or `null`), `createdAt` and `updatedAt`.

### `GET /api/v1/projects/<key>/docs/<path>`

The page in full: the fields above, `body` (Markdown, rendered to elements, never as HTML), `createdBy`, `links` (the documents it links to, each a `path` and the `title` of the page there, or `null` while none is written yet), `backlinks` (what links to it:
each a `kind`, `document`, `task` or `decision`, its `id`, the document's `path` or the task's `number` or `null`, and a `title`: the document's, the task's, or the decision's question), and `files` (each an `id`, a `label` or `null`, the `file` as a run hands one in, `addedBy`, `agent` or `null`, and `createdAt`).
A path that is not one, or has no page, or is in a project the asker may not see, is not found.

### `PUT /api/v1/projects/<key>/docs/<path>`

Writes the page: takes `title`, `body` (Markdown, `MAX_DOCUMENT_LENGTH`) and optionally `baseVersion`, the version the writer started from, or `0` where they started from no page.
The first write at a path answers `201` with the page at version 1; the next ones answer `200` with the next version, each kept with who wrote it, through which agent, and when.
A write that changes nothing is no version and no event.
The write is refused when the page has moved on since `baseVersion`, or stands there at all where that is `0` (`document.conflict`), when the page is archived (`document.archived`), and when it carries as many versions as one may (`document.too_many_versions`).
Every link in the body whose destination is a document path (`guides/onboarding`, from the project's root, with or without a `#fragment`) is recorded, and the page it names, written or not yet, says so.
Writes a `document.written` event with `path`, `title` and `version`.

### `POST .../docs/<path>/archive` and `POST .../docs/<path>/restore`

Put the page away, and bring it back: archived, it is kept out of the folders and the search, readable at its path, and not written to; nothing is deleted.
Each answers the page and writes `document.archived` or `document.restored`; what is already so writes nothing.

### `GET .../docs/<path>/versions` and `GET .../docs/<path>/versions/<number>`

`{ "items": [version, ...] }`, newest first: each a `number`, the `title` as it was, the `author`, the `agent` or `null`, and `createdAt`.
One version adds its `body` as it was.
A page without that version is `document.version_not_found`.

### `POST .../docs/<path>/files` and `GET .../docs/<path>/files/<id>`

A file attached to the page, sent and read back exactly as a run hands one in ([Runs and their files](runs-and-files.md#post-runsidfiles-and-get-apiv1projectskeyfilesid)): the parts `file` and `label` of a form, kept under the SHA-256 of the bytes, at most `MAX_FILE_BYTES`, at most `MAX_FILES_PER_DOCUMENT` on one page (`document.too_many_files`), and none on an archived page.
Answers `201` with the page and writes `document.file_attached` with the label or the file's name.
The bytes are read back at the file's `id`, with the same headers and the same policy as a run's file.
A picture attached is shown where the page's body names it as `![words](its name)`.

## `GET /api/v1/rules`, `PUT /api/v1/rules`, `POST /api/v1/rules/archive` and `GET /api/v1/rules/versions`

The rules of the board ([ADR-0023](../../adr/agent-instructions.md), [ADR-0120](../../adr/agent-instructions.md)):
the console's rules, which always hold, and what the organization adds to them; read by whoever is signed in or presents a token, and added to by an administrator, signed in or through their agent's token.
`GET` answers `{ "source", "body", "page", "own", "added" }`.
`body` is what holds at the workspace, whole: the console's rules as this version of the console carries them, then what the organization adds under a heading of its own (`# What this organization adds`).
`source` is `reference` while the organization adds nothing, with `page: null`; once something is added, `source` is `written` and `page` is the additions' page without its body (as a folder lists one: `path` `rules`, `title` `Rules`, `version`, `updatedBy`, `agent`, `createdAt`, `updatedAt`).
The two parts come apart as well: `own`, the console's rules by themselves, and `added`, `{ "body", "page" }` for what the organization adds, or `null`.
`PUT` takes `body` (Markdown, `MAX_RULES_LENGTH`) and optionally `baseVersion`, writes it as the next version of what the organization adds, bringing the page back when it was put away, and answers what `GET` answers.
The console's rules are never written: a body that carries them whole, as a person copies them from what `console rules` printed, is written as what stands before them and after them, without the heading, and with nothing beside them it puts what was added away, as `POST .../archive` does, held to `baseVersion` as any write is.
The whole is known as it was read: with `{language}` as it stands or filled with any words, as `console rules` prints it, and with lines that end in a line feed or in a carriage return and one; a body that quotes a sentence of the rules, or a part of them, is written as it is.
A write from a version the additions have moved on from is `document.conflict`, and so is one with `baseVersion: 0`, from nothing added, while something is; what was put away stands for nothing added, for a project's rules as for these.
The write is a `document.written` event in the workspace's own feed, with `path`, `title` and `version`.
`POST .../archive` puts what the organization adds away, so that the console's rules stand alone (`document.archived`); what is put away already changes nothing.
`.../versions` answers `{ "items": [version, ...] }` as a page's versions are answered, newest first, and `{ "items": [] }` while nothing is added.
A body may say `{language}` for the language of the person an agent works for: the API answers the text as written, and the pages and the command fill it (`fillRules`), with the name of the language the person reads in (`GET /api/v1/me`, `language`) or with the task's while they have none.
The answer also carries `plugins` ([plugins/rest-and-command.md](../plugins/rest-and-command.md), "The command"): every enabled plugin the asker may use, by key, each with its `name`, `agentNote` and `description` by language and the asker's `roles` in it; empty where the console has none.

## `GET /api/v1/projects/<key>/rules`

`{ "workspace": rules, "project": rules, "plugins": [...] }`: the rules that hold in the project ([ADR-0023](../../adr/agent-instructions.md)), for whoever may see it, each half shaped as `GET /api/v1/rules` answers:
the workspace's, and the project's own, whose `source` is `written`, with its `body` and its `page`, or `none`, with `body` and `page` `null`, when the project adds nothing to the workspace's.
A project's rules are the page `rules` of its documents, written and put away through the routes of [The documents](#the-documents).
`plugins` names the enabled plugins bound to the project, as their board project or on it, that the asker holds a role in, shaped as `GET /api/v1/rules` names them ([plugins/rest-and-command.md](../plugins/rest-and-command.md), "The command").
