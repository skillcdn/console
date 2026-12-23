# The pack of skills

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/projects/<key>/skills`

The project's pack, read by address ([ADR-0028](../../adr/pack.md), [ADR-0031](../../adr/pack.md)): at the project's address, or at the organization's (`SKILLS_ADDRESS`) when the project names none;
at the SkillCDN deployment of `SKILLCDN_URL` for the address of a git host, with the SkillCDN token the pack is read with where it is private, the project's own or, for a project that names no address and holds none,
the workspace's ([below](#put-apiv1workspacepack-token-and-delete-pack-token)), and from the directory of `SKILLS_DIR` for a `local` address (`/local/<owner>/<name>`), read on the console's machine with the reading rules a deployment applies.
`{ "address", "source", "page", "status", "refusal", "pack", "counts", "items", "mount" }`.
`address` is canonical, or `null` with `status: "none"` when neither names one; `source` is the deployment's origin and `page` where a person browses the address there, both `null` for a pack read from a directory.
When `ready`, `pack` names the pack as its manifest does, else its README, else the host (`name`, `description` and `language`, each or `null`), `counts` says how many `skills` and `documents` the index found, and `items` are the skills:
`name`, `description`, `directory` and `path` (of its `SKILL.md`, from the repository's root, which the routes below take), `page` (the skill at the deployment, for a person, or `null`), `uri` (what an agent loads it by through its own SkillCDN connection, `skill://<host>/<owner>/<name>/<path>`, or `null`;
one of a `local` pack means something on the console's machine and nowhere else), and `translations` (the title and the description by language tag, as the repository gives them).
`mount` is what the address serves as the main repository's REST API answers it (`RestMount` of `@skillcdn/core`), for a program that renders what a model is given, or `null` when nothing was answered.
`status` is `ready`, or why `items` is empty: `indexing` and `failed` as the pack says of itself, `not_found` when nothing is served to the console at the address (a private pack is read with the project's pack token; without one the console asks as nobody, so a private repository is not read;
a `local` pack is not in the directory), `token_invalid` when the deployment refuses the pack token the project holds (expired, removed, or its maker lost the repository), `unavailable` when the pack could not be reached or read;
`refusal` carries the pack's own `code` and `message` then, with `sourceUrl` and `directories` where it gave them (`null` and empty otherwise), and is `null` when the read went well.
The console keeps nothing of the skills: a public answer per address stands for a minute, then the pack is asked again; what is read with a pack token is asked every time, and held for nobody.

## `GET /api/v1/projects/<key>/skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=` and `.../skills/find?query=&path=&cursor=&limit=`

One skill of the pack, a file of it, what a folder holds and what words find, read by the console from the pack for whoever may see the project, with the SkillCDN token the pack is read with, the project's own or the workspace's ([ADR-0028](../../adr/pack.md)),
and answered as the pack answered them ([ADR-0031](../../adr/pack.md)): `{ "address", "source", "page", "status", "refusal", "read" }`, the envelope as above, and `read` the body of the matching route of the main repository's REST API, as `@skillcdn/core` spells it, or `null` unless `ready`.
`skills/one` is `load_skill`: `read` is a `RestSkill`, a page of the skill's context, the rules from the repository's root to the nearest manifest, the body and the included files, which `complete` and `nextCursor` say to continue, and `commit`, the commit it was read from.
`skills/file` is `read_repo_file`: `read` is a `RestFile`, a page of the file in characters (`offset`, `nextOffset`, `totalLength`; `limit` 1 to 100,000) or, when the path names a folder, its entries.
`skills/browse` is `browse_repo`: `read` is a `RestBrowse`, a page of what the folder holds (`limit` 1 to 200, 50 unless given; `cursor` continues); given a file's path, the file's `outline`, every heading with its level and the `offset` and `length` that read its section through `skills/file`, paged the same way, with `entries` empty (SkillCDN 0.4);
from SkillCDN 0.5 a heading says how many `rows` the tables of its section hold, and the outline how many `tables` the document has, with their rows, and how many `codeBlocks`.
Where they are had as data (`data`) is the console's own: `rows` and `code` name the two routes below for the document, in place of the address of the deployment itself, which the console's token does not read ([ADR-0100](../../adr/pack.md)).
A skill and a file name, for a reference whose link carries a fragment, the `section` the fragment names, with the `offset` and `length` that read it (SkillCDN 0.5).
From SkillCDN 0.6 a page of a skill ends between two blocks of Markdown where it can and says how many pages follow it (`pagesLeft`); a page that goes on with a table carries the table's first two lines beside its text (`tableHead`);
a skill and a page of a file name the files of other packs they link to by a skill URI (`packReferences`), which the console does not read for the caller; and the listing's `mount` names the page the pack's manifest says an agent reads first (`start`).
All four are passed on as the pack answered them.
`skills/find` is `search_repo`: `read` is a `RestFind`, a page of what the words find in relevance order (`query` 1 to 500 characters, required; `limit` 1 to 25, 10 unless given);
a document among the results names the `sections` of it that matched, each with its heading path, the `offset` and `limit` that read it and an excerpt, and `ranking` says how the page was ranked where the deployment searches by meaning as well as by words;
from SkillCDN 0.5 a document made from others is marked `derived`, and `ranking` says where a query of identifiers alone was ranked by its words (`identifiers`) and, while a pack is being embedded, how many of its documents are so far (`embedding`).
`path` is a path from the repository's root, up to 500 characters, the mounted folder when `browse` and `find` leave it out; a query out of bounds is `request.invalid`.
Each read is logged with who read what of which pack, never with what was read or the words searched for.
What the pack refuses is the status with the pack's own `refusal`: a skill or a file that is not there is `not_found`, a file the pack will not carry, too large or not text, is `failed` with where it is at its source.
`@skillcdn/core` reads every `read` back as the result it was made from (`skillResultOf`, `fileResultOf`, `directoryResultOf`, `browseResultOf`, `findResultOf`, at the `mountSummaryOf` of the listing's `mount`) and renders what a model is given; the command does exactly that.

## `GET /api/v1/projects/<key>/skills/rows?path=&heading=&cursor=&limit=` and `.../skills/code?path=&heading=&cursor=&limit=`

The tables and the fenced code blocks of the pack's documents as data ([ADR-0100](../../adr/pack.md)), for a program to take whole where a model would copy them out:
read for whoever may see the project, with the token the other reads are read with, and answered in the same envelope, `read` being a `RestRows` or a `RestCode` of `@skillcdn/core`, or `null` unless `ready`.
`path` names a document, or a folder whose documents are read in path order, the mounted folder when left out (up to 500 characters); `heading` keeps what stands under a heading whose path holds every word of it (up to 500 characters).
`rows` answers the `commit`, the `path`, the `tables` in reading order, each with the `path` of its file, the `heading` path of the section it stands in, its `columns` and its `rows`, every row as many cells as there are columns, as written; `rowCount`, the rows of the page together; and `nextCursor`.
A table written in several sections and files under one header is several entries with the same `columns`, one after another.
`code` answers `blocks`, each with its `path`, its `heading`, its `language`, empty where the block names none, and its `text`; and `nextCursor`.
A page is whole files: it ends with the file in which it reaches `limit` (rows: 1 to 5,000, 1,000 unless given; blocks: 1 to 500, 100 unless given), a million characters or 200 files read, and `cursor` continues it.
The answer is JSON; the command makes the CSV.
No Markdown document at the path, and none under it, is `not_found` with the pack's `file.not_found`; a query out of bounds is `request.invalid`.
Each read is logged with who read which path of which pack, never with what was read.

## `GET /api/v1/workspace/skills`, `.../skills/one`, `.../skills/file`, `.../skills/browse`, `.../skills/find`, `.../skills/rows` and `.../skills/code`

The organization's pack, read where no project is named ([ADR-0113](../../adr/pack.md)): the pack at the console's own address (`SKILLS_ADDRESS`), which a project that names no address reads too, by the seven reads of [a project's pack](#get-apiv1projectskeyskills), one for one:
the same queries, the same bounds, the same envelope and the same bodies, with the workspace's SkillCDN token where the pack is private ([above](#put-apiv1workspacepack-token-and-delete-pack-token)) and no project's.
For every member of the workspace, signed in or through their agent's token, an agent account as a person, whatever projects they are in, as the workspace's rules are read; whoever is out, deactivated or no longer let in, and whoever is not signed in, read none of it.
`status` is `none`, with `address: null`, where the console names no address for the organization's skills.
An outline names `/api/v1/workspace/skills/rows` and `.../code` for a document's tables and code blocks.
Each read but the listing is logged with who read which path of which pack, with no project, never with what was read.
What the command reads in a directory that names no project: a desk, or a folder a repository is about to be made in.

## `PUT /api/v1/projects/<key>/pack-token` and `DELETE .../pack-token`

The pack token ([ADR-0028](../../adr/pack.md)), for an owner, signed in from the console's own pages or through their agent's token.
`PUT` takes `{ "token" }`, a token a person made at the deployment for the pack's repository, or the one its operator made for a pack of the deployment's own directory where that directory is read with a token only (8 to 1024 characters, no whitespace;
the console reads no meaning into it and tries it), tries it against the deployment once (`project.pack_token_refused` when the pack is not served to it or the project names no pack;
`skills.unavailable` when the deployment could not be reached), seals it with the console's secret and keeps it, answering the project with `packToken: { setAt }` and writing a `project.updated` event naming the field `packToken`.
The token is answered nowhere and logged nowhere.
`DELETE` takes it away the same way; taking away what is not there writes nothing.
A patch of the project's address that names another repository takes it away as well ([A project](projects.md#get-apiv1projectskey-and-patch-apiv1projectskey)).
A token tried, or claimed, while such a patch lands is kept nowhere: `PUT` answers `project.pack_token_refused`, and the claim `ended` with `refused`.

## `POST /api/v1/projects/<key>/pack-token/connect`, `GET .../pack-token/connect`, `POST .../pack-token/connect/claim` and `DELETE .../pack-token/connect`

A private pack connected with a code a person approves ([ADR-0036](../../adr/pack.md)), for an owner.
`POST` asks the deployment to connect the project's address (the project's own, or the organization's), as nobody, the console calling itself by the workspace's name with Console after it, once (`Acme Console`, whether the name ends with it or not), and answers `201` with what the person is shown:
`{ "code", "url", "expiresAt", "intervalSeconds" }`, the code, the page at the deployment to approve it on, until when, and how often to ask again; the secret the console claims with is kept sealed on a row of the project's and answered never.
One request per project at a time: a new one replaces the one under way.
`project.pack_connect_refused` (`400`) when the project names no pack, the pack is on the console's machine, or the deployment refused to begin, in its words (an address with a ref or a path, a public pack); `skills.unavailable` (`503`) when the deployment could not be reached.
`GET` reads how it stands and changes nothing ([ADR-0046](../../adr/pack.md)): `{ "status": "none" }`, nothing asked; `{ "status": "pending", "code", "url", "expiresAt", "intervalSeconds" }`, while the request stands; or `{ "status": "ended", "reason": "expired" }`, once its time ran out.
`POST .../pack-token/connect/claim`, from the console's own pages or with a token, asks the deployment whether the person approved, at the interval it named, and answers `pending` still, with the same;
`{ "status": "connected", "project" }`, once, when the token was claimed, sealed and kept as `PUT .../pack-token` keeps one, writing `project.updated` with `packToken`, the project answered as it stands;
or `{ "status": "ended", "reason": "expired" | "declined" | "refused" }`, when the code's time ran out, the person declined or the code was spent, or the deployment refused (a repository the person may not open, as many tokens as one may hold), the request gone each time.
A deployment that could not be reached is `skills.unavailable`, and the request stands.
`DELETE` gives the request up and answers `204`.

## `PUT /api/v1/workspace/pack-token` and `DELETE .../pack-token`

The SkillCDN token the organization's pack is read with ([ADR-0036](../../adr/pack.md)), for an administrator, signed in from the console's own pages or through their agent's token: every project that names no address of its own and holds no token of its own reads the organization's pack (`SKILLS_ADDRESS`) with it.
`PUT` takes `{ "token" }` as the project's route does, tries it against the organization's pack once (`workspace.pack_token_refused` when the pack is not served to it or the console names no address for the organization's skills;
`skills.unavailable` when the deployment could not be reached), seals it with the console's secret and keeps it on the workspace, answering the workspace as `me` carries it, with `skills.packToken: { setAt }`, and writing a `workspace.updated` event naming the field `packToken`.
The token is answered nowhere and logged nowhere.
`DELETE` takes it away the same way; taking away what is not there writes nothing.

## `POST /api/v1/workspace/pack-token/connect`, `GET .../pack-token/connect`, `POST .../pack-token/connect/claim` and `DELETE .../pack-token/connect`

The workspace's token connected with a code a person approves ([ADR-0036](../../adr/pack.md)), for an administrator, as a project's is:
`POST .../connect` asks the deployment to connect the organization's address and answers `201` with `{ "code", "url", "expiresAt", "intervalSeconds" }`, with `workspace.pack_connect_refused` and `skills.unavailable` where a project's route has its own, the refusal naming a console with no address for the organization's skills;
`GET` reads how it stands and changes nothing: `{ "status": "none" }`, `pending` with what the person is shown, or `ended` with `reason` `expired`;
`POST .../connect/claim` asks the deployment whether the person approved ([ADR-0046](../../adr/pack.md)) and answers `pending` still, `connected` with `workspace` as `me` carries it once the token is kept, or `ended` with `reason`; `DELETE` gives the request up.
One request for the workspace at a time.

## The notes on the pack

`POST /api/v1/pack-notes`, `GET /api/v1/pack-notes?state=&mine=&path=&limit=&offset=` and `POST /api/v1/pack-notes/<id>/close` ([ADR-0178](../../adr/skills.md)):
what a run showed a skill, or a page of the pack, to lack or to say wrong, and the jobs no skill fit, left by whoever met them for whoever keeps the pack.
A note is a record of the console's own, kept beside the pack and never in it: it is no event of any feed, makes no notification and wakes nobody.

A note is `{ "id", "pack", "path", "body", "state", "by", "agent", "project", "at", "outcome", "closedBy", "closedAgent", "closedAt" }`: the address of the pack it is on, as the console read it when the note was left, or `null` where it names none; the path of the skill or the page, or `null` for a job no skill fit; what it says; `open`, `done` or `dropped`;
who left it and the agent they left it through, `null` when they did it themselves; the key of the project it was left from, `null` where none was named and for an asker who may not see that project, who reads a note on the organization's pack all the same; and, once closed, what became of it, who said so, through which agent and when.
A member a note names, whoever left it or closed it, is named to whoever may see them ([ADR-0035](../../adr/workspace.md)): where people see those they share a project with, `by` and `closedBy` are `null` for a member the asker may not see, and the agent they acted through with them.

- **`POST`** takes `{ "body", "path"?, "project"? }` and answers `201` with `{ "note", "kept", "keeper" }`: `kept` whether a member who is in keeps the organization's skills, and `keeper` who, `null` for nobody and for a keeper the asker may not see.
  From any member, on a session from the console's own pages or with a token.
  `body` is 1 to `MAX_PACK_NOTE_LENGTH` characters once its edges are trimmed, with its line breaks;
  `path` a path of the pack from its root, of up to `MAX_PACK_NOTE_PATH_LENGTH`, with no slash at either end, no backslash, no control character and no `.` or `..` among its parts, or `.` alone for a pack that is one skill at its root (`request.invalid` otherwise), and left out or `null` for a job no skill fit;
  `project` the key of a project the asker may see (`project.not_found` otherwise), whose pack the note is then on, the organization's where the project names no address of its own.
  The console reads no pack when a note is left and does not check the path against it: a path that names nothing in the pack is still a note, which its reader closes.
  A member has `MAX_PACK_NOTES_OPEN_BY_ONE` open at the most, and leaves `MAX_PACK_NOTES_PER_HOUR` within an hour at the most, whatever became of them, which is the bound a script that leaves and takes back in a loop meets (`note.too_many`, `409`, for either).
- **`GET`** answers `{ "items", "open", "total", "everyones", "kept", "keeper", "roundAt" }`: a page of notes, the oldest first, `limit` 1 to `MAX_PACK_NOTES_PAGE_LIMIT` and `PACK_NOTES_PAGE_LIMIT` where none is said, from `offset`; how many of all the notes the asker reads are open;
  how many the listing holds, every page of it (`total`, [ADR-0275](../../adr/live-pages.md)); whether those are everyone's; and `kept` and `keeper` as leaving a note answers them.
  An administrator reads every note.
  Whoever keeps the skills reads every note on the organization's pack, whichever project it was left from, and a note on a pack a project names for itself only where they may see that project: such a note waits for the administrators and for a keeper who is in the project, and is counted in no round of a keeper who is not.
  Either reads their own alone with `mine=true`; anyone else is answered their own whatever they ask.
  `state=all` adds the closed ones; `path` keeps to the notes on that path or under that folder.
- **`POST .../<id>/close`** takes `{ "state": "done" | "dropped", "outcome" }`, `outcome` 1 to `MAX_PACK_NOTE_OUTCOME_LENGTH` characters, and answers the note.
  An administrator closes any, and the keeper any they read; an author closes their own, which is then `dropped` whatever was sent, since it takes the note back; a note the asker does not read is `note.not_found` (`404`), as one that is not there.
  A note is closed once (`note.closed`, `409`).
