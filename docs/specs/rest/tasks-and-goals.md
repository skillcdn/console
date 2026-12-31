# Tasks and goals

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/work`

`{ "tasks": [{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "task" }, ...], "closed": [{ "project", "task" }, ...], "reviews": [{ "project", "task" }, ...], "decisions": [{ "project", "decision" }, ...], "runs": [{ "taskId", "person", "agent", "waitingFor" }, ...] }`:
what is on the asker's plate across the projects they may see ([ADR-0019](../../adr/board.md)): the open tasks they are at work on, the sooner due first and those with no day last;
`closed`, the tasks they are at work on that are done or dropped and not yet put away, the last closed first, so that the week on the plate's page shows them on their days as a project's calendar does;
`reviews`, the tasks that are up for the asker's verdict ([ADR-0215](../../adr/runs-and-reviews.md)), in review and theirs to judge as the reviewer a task names or, where it names none who may work in the project, as its owner, the longest in review first,
a task they worked on themselves among them where it is theirs to judge;
and the decisions that wait for the asker's answer ([ADR-0042](../../adr/decisions-and-notifications.md)), a plugin's wherever it is and a person's own while the asker is in its project ([ADR-0077](../../adr/decisions-and-notifications.md)), the longest waiting first;
each with the project it belongs to, so that a page says and links it.
`runs` are the runs open on the tasks and the reviews answered, and on no other: whose each is, the agent it was begun through, and the decision it waits for or `null`, the first begun first, so that the command says who is at work on a task without asking for each ([ADR-0218](../../adr/cli.md)); a console before them leaves it out, and so does `?brief=true`.
With `?brief=true` the answer carries `reviewing` too ([ADR-0253](../../adr/runs-and-reviews.md)):
the open tasks that name the asker their reviewer and are not up for review yet, the sooner due first, for the week on the plate's page, which shows on its days what will ask for their verdict; the plate read whole carries none, since it is what waits now.
A task put away is in none of the lists ([ADR-0030](../../adr/board.md)).
At most `LIST_LIMIT` of each.
With `?brief=true`, what the pages ask for, the tasks and the decisions come without their bodies, which the plate's page does not show and which weigh more than the rest of the plate together; the command reads the plate whole.

## `GET /api/v1/projects/<key>/tasks?state=&open=&archived=&category=&goal=&worker=&unassigned=&dueBy=&q=&limit=&offset=`

`{ "items": [task, ...], "more": boolean, "total": number }`: the project's board, newest first, a page at a time;
`brief=true` answers the same page with every task without its `body`, for what lists tasks and shows no body, a listing of the command or a desk's pages, where the bodies weigh more than the rest of a page together.
`limit` (1 to `LIST_LIMIT`, the default) and `offset` (from 0) say which page, `more` whether there is one after it, and `total` how many the filter keeps, every page of it, for a page that grows the list by a press and says how many are left ([ADR-0275](../../adr/live-pages.md)); a `limit` or an `offset` that is not a number in range is `request.invalid`.
`state` keeps one state of it; `open=true` the tasks not done or dropped, `open=false` the rest; `category=<key>` those sorted into a category; `goal=<id>` those that work towards a goal; `worker=<person id>` those one person is at work on, `unassigned=true` those nobody is at work on (with `worker`, nothing); `dueBy=<day>` (`2026-10-24`) those due on that day or before it;
`q=<words>` (1 to `MAX_SEARCH_LENGTH` characters) those whose title holds every word, whatever the case and in any order, and the task of that number for a number (`12`, `#12`), which is how a picker or a command finds a task by its title ([ADR-0037](../../adr/board.md)).
The tasks put away ([ADR-0029](../../adr/board.md)) are left out; `archived=true` answers them alone, newest first: the archive and the board are two listings, never one.
A reader that keeps the whole board ([ADR-0317](../../adr/live-pages.md)) asks for its first page with `through=true`, which adds `through`, the number of the project's last event the tasks are no older than, and for each page after it with `before=<number>`, the tasks numbered before the last one read:
a task put away between two pages then moves no other past the reader, as it does with `offset`.
`through=true` is `feed.unsettled` (`503`) as a read of the feed is.
From there it goes on with `GET .../events?after=<through>&tasks=true` ([Events and notifications](events-and-notifications.md#get-apiv1projectskeyeventsafterlimittaskrundecisiondocumentgoal)).
A task carries its `number` (the one people say out loud, numbered per project), `title`, `body` (Markdown, to be shown as text or rendered to elements, never as HTML), `state`, `priority`, `owner` (one person, whoever wrote it), `agent` (the agent the task was written through, or `null` when a person wrote it themselves, the owner may have changed since;
[ADR-0056](../../adr/board.md)), `workers` (the people at work on it, in the order they came to it, `[]` while nobody is;
[ADR-0037](../../adr/board.md)), `parentId`, `category` (its `key`, `name` and `color` as the workspace keeps it, or `null`), `goalId` (or `null`), its plan ([ADR-0019](../../adr/board.md)):
`startsOn` and `dueOn`, each a day (`2026-10-24`) or `null`; its moments, which the board keeps itself: `startedAt`, when it was first moved past `ready`, and `doneAt`, when it was moved to `done`, each an instant or `null`;
`lastRunEndedAt`, when the last of its runs to end ended, read from the runs, an instant or `null` where none has ([ADR-0159](../../adr/board.md)); `archivedAt`, when it was put away, an instant or `null` while it is current;
`links` (`url` and `label`), `openDecisions` (how many decisions about it wait for a person), `openRuns` (how many runs on it are open: begun and not ended, which says nothing of whether an agent is still at it, [ADR-0020](../../adr/runs-and-reviews.md)), `createdAt` and `updatedAt`.

## `POST /api/v1/projects/<key>/tasks`

Takes `title`, and optionally `body`, `state` (default `idea`), `priority` (default `normal`), `workerIds` (the people to be at work on it, each one who may work in the project: everyone of the workspace for a project open to it, those listed for a private one, an administrator anywhere; each once however often named, up to `MAX_WORKERS`;
`task.invalid_worker`), `reviewerId` (the member who judges it once it is up for review, one who may work in the project as a worker must, or `null` for its owner, who judges where nobody is named, [ADR-0215](../../adr/runs-and-reviews.md);
`task.invalid_reviewer`), `parentId` (a task of the project), `category` (the key of a category of the workspace, or `null`; `task.invalid_category`), `goalId` (a goal of the project, or `null`; `task.invalid_goal`), `startsOn` and `dueOn` (days; the due day not before the start, `task.invalid_dates`) and `links`.
The owner is whoever writes it.
Answers `201` with the task, numbered after the project's last, and writes a `task.created` event.
A task written past `ready` has its `startedAt`; one written `done` has its `doneAt` too.
One written `in_review` asks whoever judges it for a verdict, as one that went there.

## `GET /api/v1/projects/<key>/tasks/<id or number>` and `PATCH .../tasks/<id>`

One task, by its id or by its number in the project (`/tasks/7`): the pages hold ids, people and their agents say numbers.
A task is read with `reviewer`, the member who judges it when it is up for review, or `null` where its owner does.
An agent account that reads one is told whose word it is to it, in `saidBy` ([ADR-0260](../../adr/decisions-and-notifications.md)): a list of `{ "did", "by", "plugin", "supervisor" }`, `by` the member, or `null` for what a plugin did, which `plugin` names, and `supervisor` whether they supervise the account.
The first says who gave the task to the account (`did: "gave"`), the last to put it to work there, or who wrote it (`"wrote"`) where that was the account itself or it is not at work on it, and is not there where the account wrote it for itself.
The others are whoever changed its title, its text or its links since (`"changed"`) and does not supervise the account, the last first, each once.
`supervisor` is asked as the task is read; a person's answer has no `saidBy`, nor have the tasks of a list.
A member named who may no longer work in the project, deactivated or taken off a private one, is read as `null`, and its owner judges it until they may work there again.
A patch takes the id and names only what changes, with the same fields as a creation; a field set to `null` clears it, and `workerIds` names the workers whole, in place of those there were, only the newcomers being checked, `[]` leaving nobody on it.
The form of a task sends what was changed on it and shows every other field as it stands, whoever changed it; the workers and the links, which a patch names whole, are laid on the task read within the save: what was put on here and taken off here, and nothing of what somebody else did.
A change of `state` is a `task.moved` event with `from` and `to`; any other change is one `task.updated` event naming the `fields` (`workers`, `reviewer`, `category`, `goalId`, `startsOn` and `dueOn` among them, as the input names them), and, where the change put anyone to work on it, their ids (`workersAdded`).
The event says what each field named was and became, in `changes` ([ADR-0257](../../adr/board.md)): `{ from, to }` for `title`, `priority`, `startsOn`, `dueOn`, `category` (the key), `goalId`, `parentId` and `reviewer` (the member's id), `null` for none;
`{ added, removed }`, ids, for `workers`; nothing for `links`; and for `body`, `{ diff, added, removed, cut? }`:
the lines that changed as a unified diff spells them (a head `@@ -<line>,<lines> +<line>,<lines> @@`, then each line after a space where it stayed, `-` where it was taken out, `+` where it was put in, a line of context around a change),
within `MAX_BODY_DIFF_LENGTH` characters and ended at the end of a line, a line past `MAX_BODY_DIFF_LINE_LENGTH` ended in `…`, `cut: true` where either bound cut it, and `added` and `removed` the lines of the whole change.
The comparison is bounded in the pairs of lines it compares: past the bound, the lines between the first and the last that differ are told as taken out and put in whole.
What was taken out of a title or a body is kept by the event, for whoever reads the feed.
A reviewer is checked only where the patch names another than the task is read with: one named who may no longer work in the project is kept by a patch that names nobody, which changes nothing, and refused where named again.
A patch that changes nothing writes nothing and answers the task as it is.
The moments follow the moves: the first move past `ready` sets `startedAt`, a move to `done` sets `doneAt`, and a move back out of `done` clears it.

## `GET` and `PUT /api/v1/projects/<key>/tasks/<id or number>/follow`

Whether one task tells the asker anything ([ADR-0157](../../adr/decisions-and-notifications.md)): `{ "on": boolean, "usual": boolean, "all": boolean }`.
`on` is how it stands, `all` whether they turned it on themselves and are told of everything on it, which holds whatever their settings come to say until they turn it again, and `usual` what their settings alone have:
on where they own the task, are at work on it or are named its reviewer, have on one of the kinds a task goes on telling such a member under (its owner `review`, `moved`, `changed`, `commented` and `archived`;
whoever is at work on it `review`, `ready`, `changed`, `commented` and `archived`; its reviewer `review` alone; `assigned` and `mentioned` are said once and are none of them), and did not turn its project off; off for every other task.
`PUT` takes `{ "on": boolean }` and answers the same three.
Turned on where `usual` is off, the task tells them of everything that happens on it, its changes, its moves, its comments and its being put away, whatever their kinds and whatever its project;
turned off where `usual` is on, of nothing that happens on it, its owner and those at work on it among them, but of a comment that names them ([ADR-0338](../../adr/decisions-and-notifications.md)); turned to what `usual` says, nothing is kept of the choice, so that a task turned off and on again tells them by their kinds as before.
A decision about the task is told to whom it is for whatever they made of the task's notifications, and to nobody for following the task.
What a run does on the task, a report or what it hands in, tells nobody, a member who turned the task's notifications on among them.
For anyone who may see the task, a person or an agent account, and their agent with their token.

## `POST .../tasks/<id>/archive`, `POST .../tasks/<id>/restore` and `POST /api/v1/projects/<key>/tasks/archive`

Putting a task away, and bringing it back ([ADR-0029](../../adr/board.md), [ADR-0030](../../adr/board.md)).
A task is put away, whatever its state, by whoever may work in the project, with a session or a token, and brought back the same way:
putting away is a moment the board keeps (`archivedAt`), not a state, so the task keeps its state, counts toward its goal as before, and keeps its runs, decisions, comments and events; it is out of the listings, the board and the calendar, and open at its own address by id or by number still.
Each answers the task and writes `task.archived` or `task.restored` with the task's `number` and `title`; what is so already answers the task and writes nothing.
`POST .../tasks/archive`, for an owner, takes `{ "goalId" }` and puts every done or dropped task of that goal away at once, one event each, answering `{ "archived": n }`, how many went; a goal with nothing to put away, or that is not the project's, is `0`.
The console puts away by itself what was done or dropped and not touched for `TASK_ARCHIVE_AFTER_DAYS` ([deploy/README.md](../../../deploy/README.md#environment-contract)), each with a `task.archived` event that names no actor.

## `GET .../tasks/<id or number>/comments` and `POST .../tasks/<id or number>/comments`

The discussion on a task ([ADR-0024](../../adr/documents-and-files.md)): `{ "items": [comment, ...] }`, oldest first and whole, for whoever may see the project.
A comment is `id`, `taskId`, `author` (a person), `agent` (what the agent the author wrote through calls itself, or `null` for a person writing themselves), `body` (Markdown), `files` (each an `id` and the `file` as a run hands one in: `name`, `size`, `contentType`, `sha256`), `mentions` (whom the body names, below) and `createdAt`.
A comment is never rewritten or deleted: a mistake is corrected in the next one.

Writing one, for whoever may work in the project, with a session or a token, is one request, one comment, one event: as JSON, `{ "body" }` (Markdown, `MAX_BODY_LENGTH`, not blank);
or as a form (`multipart/form-data`), the part `body`, which may be blank when a file comes, and a part `file` for each file put in, each checked as a file handed in is (a name without a path, not empty, `MAX_FILE_BYTES`), at most `MAX_FILES_PER_COMMENT` of them and together at most `MAX_FILE_BYTES` (`request.too_large`); the whole form is read and found good before any byte is kept.
A picture among the files is placed in the text as `![words](its name)`, a name with a space in angle brackets (`![words](<its name>)`), and the pages show it there; a link to it, `[words](its name)`, leads to it; the rest of the files follow the text, pictures in place, the others of one name among them.
Answers `201` with the comment and writes `task.commented` with the task's `number` and `title`, the comment's id as `commentId`, the first words as `excerpt`, how many `files` came and, where it names anyone, whom, by their ids, as `mentioned`.
At most `MAX_COMMENTS_PER_TASK` on one task (`comment.too_many`).

**Whom a comment names** ([ADR-0338](../../adr/decisions-and-notifications.md)): `@` and what a member is called by, in any case: an agent account's handle, a login, the part of a login before its `@` where the login is an address, or a name;
a handle before another member's login that is the same word, and either before the last two, which count only where one member alone is called so: where several are, nobody is named.
Who can be named is every active member who may work in the project, a person or an agent account, but the writer.
The longest name that fits is the one meant, its words parted by any white space but a blank line; an `@` counts only where a word begins, right after an emoji too, or after the `/` right after another call, with its particle and the marks of its emphasis, one that names nobody among them (`@io/@mira`), of which the first word alone is read, and the name ends where its word does.
No name goes on from a heading into the line under it, nor over the end of a line with a `|` in it, which may be a table's row; in a table each cell is read by itself.
One that ends in, or is followed by, a script that puts no space between words may be followed at once, as a Korean particle follows a name.
An `@` right after a figure in a circle counts too (`①@mira`), and such a figure after a name is a part of the word, but where it stands right before the next `@` (`①@mira②@bob`).
A `_` counts as a mark of emphasis, and not as a letter, before an `@` where no letter stands before it, and after a name, or the stop right after it (`_ask @mira._`), where no letter follows it.
What stands in code (a span, a fenced block or an indented one), in a quotation, in a web address or behind a backslash (`\@`) names nobody.
A quotation is the lines that begin with `>`: one under them without it is the writer's own and names whom it names, though it is drawn in the quotation.
It is read once, when the comment is written, and kept: `mentions` is each member as they are now, `id`, `login`, `handle` and `name` (`null` for none), with `as`, the words that named them, each spelling once in the order of the text, and `at`, where in `body` each call by it begins, at its `@`, in UTF-16 code units from 0; it is `[]` where the comment names nobody.
The pages mark the calls at `at` where they draw them as words of the text, which a link's and a picture's are not, and nothing else that looks like one.
`MAX_COMMENT_MENTIONS` spellings are kept at the most, and whoever is named past them alone is told nothing, which `console comment` says.
Each is told under the kind `mentioned` ([events-and-notifications.md](events-and-notifications.md#get-and-put-apiv1notificationssettings)), once, whatever they are to the task and also where they turned it off.

## `POST .../tasks/<id or number>/verdict`

The verdict on a task that is up for review, in one act ([ADR-0215](../../adr/runs-and-reviews.md)).
Takes `{ "verdict": "pass" | "back", "words"? }`: `pass` moves the task to `done` and `back` to `ready`; `words` is Markdown (`MAX_BODY_LENGTH`), and a task sent back says what is wanted, so `back` without words, or with blank ones, is `request.invalid`.
In one transaction the words, where there are any, are written as a comment of the asker's and the task is moved; a request that is refused writes neither.
Answers `200` with `{ "task", "comment" }`: the task as it stands, and the comment written, `null` where the verdict came without words.
Writes `task.commented`, where there are words, and `task.moved`, each with `verdict` in its `data` and the move with the words' `excerpt` too, the id of the comment they were written as (`commentId`) and whom they name (`mentioned`).
The board tells of the move alone, once, with the words in what it tells ([runner.md](../runner/the-boards-wakes.md)), and whom the words name among those it tells.
For whoever may change the task, with a session or a token: who is asked for a verdict is the task's `reviewer`, or its owner, and the console holds it to nobody, so that an owner or an administrator stands in for a judge who is away, as with a change of state.
It is held to no answer either: a verdict is given while a decision about the task waits, and the task answered says so in its `openDecisions` ([ADR-0255](../../adr/runs-and-reviews.md)).
A task that is not up for review is `task.not_in_review` (`409`), and one that carries as many comments as it may is `comment.too_many` where the verdict has words.
A patch of `state` moves a task out of review as before, without words.

## `GET /api/v1/projects/<key>/goals?state=&open=&category=&q=&limit=&offset=` and `POST /api/v1/projects/<key>/goals`

The roadmap ([ADR-0019](../../adr/board.md), [ADR-0026](../../adr/board.md)).
`GET`, for whoever may see the project, answers `{ "items": [goal, ...], "more": boolean, "total": number }`: a page of the roadmap, the active goals first, then the planned, the reached and the dropped, the sooner due first within each and the older first among those with no day;
`limit` (1 to `LIST_LIMIT`, the default) and `offset` say which page, `more` whether there is one after it and `total` how many the filter keeps, as the tasks' does;
`?category=<key>` keeps those sorted into a category, `?state=<state>` those in one state, `?open=true` the planned and the active and `?open=false` the reached and the dropped, and `?q=<words>` those whose title holds every word,
whatever the case, which is how a picker or a command finds a goal ([ADR-0037](../../adr/board.md)); `?through=true` adds `through`, as it does to the tasks.
A goal carries its `title`, `body` (Markdown:
what reaching it means), `state` (`planned`, `active`, `done`, `dropped`), `category` (its `key`, `name` and `color` as the workspace keeps it, or `null`), its plan, `startsOn` (the day the work towards it is meant to begin, or `null`) and `dueOn` (the day it is meant to be reached by, or `null`), `createdBy` and `agent` (the agent the goal was set through,
or `null` when a person set it themselves; [ADR-0056](../../adr/board.md)), `taskCounts` (the tasks that work towards it, counted by state: `idea`, `ready`, `in_progress`, `in_review`, `done`, `dropped`; read from the board as it stands, never written down), `createdAt` and `updatedAt`.
`POST`, for an owner of the project, from the console's own pages or with a token, takes `title` and optionally `body`, `state` (default `planned`), `category` (the key of a category of the workspace, or `null`;
`goal.invalid_category`), `startsOn` and `dueOn` (days; the target not before the start, `goal.invalid_dates`), answers `201` with the goal and writes a `goal.created` event with its `title`; a member is `auth.forbidden`.

## `GET .../goals/<id>` and `PATCH .../goals/<id>`

One goal, for whoever may see the project.
The patch, for an owner, takes any of `title`, `body`, `state`, `category`, `startsOn` and `dueOn` (`null` for none), answers the goal and writes `goal.updated` naming the `fields` (`category`, `startsOn` and `dueOn` among them, as the input names them); a patch that changes nothing writes nothing.
The form of a goal sends what was changed on it and shows every other field as it stands.
A goal is never deleted: one let go is `dropped`.
A task works towards a goal through its `goalId`; the goal's events are read from the project's feed with `goal=<id>`.
