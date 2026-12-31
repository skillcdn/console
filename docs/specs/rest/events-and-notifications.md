# Events and notifications

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/events?after=&limit=`

The workspace's own events, the ones about no project:
who joined (`person.joined`), who was made what (`person.role_changed`), who was let in, taken off the list, taken out and taken back in (`person.listed`, `person.unlisted`, `person.deactivated`, `person.reactivated`, each with the `login`),
whose erasure was asked for, with the day as `until`, and called off (`person.erasure_asked`, `person.erasure_called_off`, to whoever administers alone),
whom someone reports to now (`person.manager_changed`, with the `login` and the `manager`'s login, or `null`), what changed of a member,
a title, what their provider calls them or what an agent account is (`person.updated`, with the `login`, the `fields` and an agent account's `handle`),
a line of whoever runs the console, who names an administrator or takes one back from outside it, with no `actor` and `by: "operator"` ([ADR-0244](../../adr/workspace.md)),
which account at a messenger a plugin said is a member's, or is no longer (`person.updated` too, its `fields` being `account`, with the `login`, the `messenger`, the `workspace` and the `account` by the messenger's ids, `set` for whether the account is theirs now,
and the plugin that said it as the event's `plugin`;
[ADR-0164](../../adr/messenger.md)), what became of the categories (`category.created`, `category.updated`, `category.removed`, each with the `key` and the `name`), which of the workspace's settings an administrator changed (`workspace.updated`, with `fields`),
and how a directory of who is in is read (`workspace.directory_changed`, with the `host`, `directory` one of `unconnected`, `connected`, `failing` and `read`, and the reason of a failure as `detail`; by the administrator who connected or let it go, by nobody otherwise; [ADR-0243](../../adr/workspace.md)),
that what the workspace holds came to four fifths of what it may (`workspace.bound_near`, with the `bound`, by nobody; [ADR-0365](../../adr/workspaces.md)); whoever is to act on either is told by [a notice](notices.md) and not by this event,
and that notes wait for a person who keeps the skills (`workspace.notes_waiting`, by nobody and with no data: not whom, how many or on what; [ADR-0178](../../adr/skills.md)).
The same shape and parameters as a project's feed below, without the filters.
What the console told somebody of its own accord (`workspace.notified`) is in no feed: it is read by whoever it told, [among their notifications](notices.md#how-they-are-told).
They say who is in, so they go to whom the policy shows everyone ([ADR-0035](../../adr/workspace.md)): `auth.forbidden` for a member while the people are narrowed to those they share a project with.

## `GET /api/v1/projects/<key>/events?after=&limit=&task=&run=&decision=&document=&goal=`

`{ "items": [event, ...], "more": boolean }`: what happened in the project after event number `after` (`0` for the beginning), oldest first, at most `limit` (default and maximum `EVENTS_PAGE_LIMIT`); `more` says whether there is more after the last item.
With `latest=true`, the newest `limit` events instead, oldest first, and `more` says whether there are earlier ones: how a page shows the feed as it stands without reading it from the beginning; `after` is not looked at then.
With it, `before=<n>` keeps the newest of those before event number `n`: the page before one already read, as a task's page reads what happened to the task ([ADR-0271](../../adr/live-pages.md)).
The workspace's own feed takes `latest` the same way.
`task=<id>`, `run=<id>`, `decision=<id>`, `document=<id>` or `goal=<id>` keeps the events about one of them: how a page shows everything that happened to a task, a run, a decision, a document or a goal.
Read so with `latest=true`, the page also answers `total`, how many of them there are up to where the page ends, it and the earlier ones:
what a page that reads them a page at a time says is left ([ADR-0275](../../adr/live-pages.md)); the feed read whole is not counted.
With `after`, `tasks=true` adds `tasks`: the tasks these events are about, each once and as it is now, those put away among them (`archivedAt`), read after the events and so never older than they are ([ADR-0317](../../adr/live-pages.md)).
`tasks` is left out where `more` is true, and where `after` is a number no event was given, as over a database put back from a copy: whoever keeps the board reads it whole then.
What an event about no task changes in one is read whole too: a category renamed or taken away, a member's name, who may judge a task of a project they left or whose visibility changed.
`behind: true` says that more of what was asked for happened than this process of the console can tell yet ([below](#following-a-project-by-number)): its reader asks again a few seconds later.
An event carries its `id` (the number), `kind` (one of `EVENT_KINDS`, read as a word, since a later console may add one), the `actor` (a person, or, for what an agent did, the person it acts for), `agent` (what the person acted through: the run's agent for what a run did, else the name of the token presented;
`null` when a person acted themselves), `projectId`, `taskId`, `decisionId`, `runId`, `documentId` and `goalId` (or `null`), `data` (what a feed shows without asking for the subject:
`number`, `title`, `fields`, `changes`, `from`, `to`, `question`, `option`, `login`, `role`, `key`, `name`, `agent`, `status`, `label`, `excerpt`, `commentId`, `mentioned`, `verdict`, `path`, `version`, `step`, `members`, each only when the kind has it), and `createdAt`.

## `GET /api/v1/changes?away=`

The names of what changed, as it changes, as server-sent events ([ADR-0316](../../adr/live-pages.md)): what a window listens to while it is looked at, one stream for everything it shows.
A name says that something may be another than it was and never what it is: whoever hears it reads it by the request that answers it.

Each message is an `event` with `{ "names": [name, ...] }` as its data:

- `hello`, the first: what changed since the reader last heard of anything, `away` seconds ago (a whole number, `SECONDS_AWAY_AT_MOST` at most, 0 where left out), and in the half minute before that, in which a page that opens the stream may have read.
  Where more happened meanwhile than is looked through, it carries `all: true` and no names, and everything is to be read again.
  `untold` lists the names this reader is never told, below.
  `version` is the console's version, another than `GET /api/v1/me` said where the console was updated under an open page.
- `changed`: what changed since the message before.
- `beat`, every 25 seconds, with no names: a stream that says nothing for longer than two of them is dead, or held back by a proxy.
- `end`: whoever listened is signed in no more, and is not to open the stream again as they are.
  A stream that ends without it, as when the process closes, is opened again.

The names (`CHANGE_NAMES`):

| Name | What it stands for |
|---|---|
| `me` | `GET /api/v1/me`, the reader's own decisions and what they are told of |
| `tokens` | the reader's tokens |
| `projects`, `people`, `teams`, `categories`, `plugins`, `agents` | the workspace's list of them, as far as the reader sees it |
| `project:<key>` | anything of the project: its tasks, decisions, goals, runs, pages, members and settings |
| `agent:<handle>` | what the account's page says of it: how it stands, its sessions and what was sent to it |
| `plugin:<key>` | the plugin's own events |

A name nobody has said yet may be told by a later console, and a reader lets pass what it does not know.
A thing is named to whoever may see it at that moment, asked again each time, and to nobody else: whoever may not is sent nothing, not even a message without names.
So a member taken off a project is told `projects` and hears nothing of the project from then on.
A member whose people are narrowed to those of their projects ([ADR-0035](../../adr/workspace.md)) is told of no change of `people`, `teams` and `agents` but of their own role and the workspace's settings, since another would say that something happened to somebody they do not see: `untold` names the three, and they are read now and then.
The stream ends with the session or the token that opened it, and with its person.

Changes that come together are told together: the board is looked at a fifth of a second after a change, once for every stream of the process, and not again within a second of the last look, so that an import of hundreds of tasks is a few messages.
What is told ends at the feed's settled end, as every read of the feed does ([below](#following-a-project-by-number)), and a process that knows none yet answers `feed.unsettled` (`503`).
Events are what most names are told from; a token, a decision that waits for the reader or a mark of what was read is no event, and is told in the half minute after it and not to a reader who was away for longer: after a gap a page reads `me`, `tokens`, and what it shows of an agent account or a plugin, without being told.

A person holds at most `MAX_STREAMS_PER_PERSON` streams at once and a process `MAX_STREAMS` for everyone of a workspace, this one, an agent account's signals and a session's transcript counted together: one more is `feed.too_many` (`429`, `retry-after`).
A page that is refused one reads what it shows every half a minute and asks for a stream again, three seconds later and then further apart, up to half a minute and by each window's own chance half as much more or less.

## Following a project by number

What happened in a project is in no stream: a program that follows one asks for the events after the last number it has ([above](#get-apiv1projectskeyeventsafterlimittaskrundecisiondocumentgoal)), every so often or when `GET /api/v1/changes` names `project:<key>`.
The number is all it keeps, and an answer lost on its way is asked for again.
The feed is written in the same transaction as the change it records, so what it says happened, and what happened is in it; every process of the deployment learns of a change through the database's own channel, so a board with several `api` replicas is one board.

An event is numbered when it is written and seen when its change is committed, and a change numbered first may be committed last.
So every read of a feed by number ends at the feed's settled end, the highest number below which no change is still under way ([ADR-0125](../../adr/live-pages.md)): a page of the feed (`after=`), its newest page (`latest=true`), the names of what changed, and the wait for an answer.
Whoever comes back with the last number they were given has passed over nothing.
An event committed while an earlier one is still under way is carried once that one has ended, in the order of the numbers; a page shown meanwhile ends before both.
Where several processes serve the board, one may have told of an event that another cannot answer yet: that answer ends before the event and carries `behind: true`, and a reader who was told of it asks again.
A process that has not seen the feed settle since it began, while a change is still under way, answers a read of the feed with `503` and `feed.unsettled` (`retry-after: 1`) and not with an empty page, whose reader would go on from the beginning: the pages ask again, a second apart and ten times, before they say that the project could not be loaded.

## `GET /api/v1/notifications?unread=&limit=&offset=` and `POST /api/v1/notifications/read`

What the asker is told of what happens on the board ([ADR-0157](../../adr/decisions-and-notifications.md)):
`{ "items": [{ "id", "kind", "followed", "readAt", "createdAt", "event", "project": { "key", "name", "color", "symbol", "glyph", "icon" } | null }, ...], "more": boolean, "total": count, "unread": count }`, the newest first, 50 unless `limit` says otherwise and 200 at most, from `offset` on; `unread=true` answers those not read alone.
`total` is how many the listing holds, every page of it, counted among those the asker may still read, up to `COUNT_LIMIT` and one:
`COUNT_LIMIT` reads as that many or more ([ADR-0275](../../adr/live-pages.md), [ADR-0279](../../adr/live-pages.md)).
`kind` says why they are told: `assigned`, `ready`, `review`, `moved`, `changed`, `mentioned`, `commented`, `archived`, `decision`, `answered`, `agent`, `plugin`, `added`, `skills`, `workspace` or `joined`, read as a word, since a later console may add one.
`plugin` is what a plugin has to say to them ([plugins](../plugins/notices.md)), `added` that they were put in a project ([ADR-0348](../../adr/pages.md)), `skills` that notes wait on the organization's skills,
which they keep ([ADR-0178](../../adr/skills.md)), `workspace`, for an administrator, what of the workspace broke or is mended, and `joined`, for an administrator, who came in ([notices](notices.md)).
`followed` is true where they are told because they turned the task's notifications on themselves, whatever their settings say.
`readAt` is when they read it, `null` while they have not.
`event` is the feed's own event, as `GET .../events` answers one, and `project` the project it happened in, `null` for what happened to the workspace itself, an agent account's standing say.
A notification of an agent account is sent it as a signal, one that wakes it or, for news that asks nothing of it, one that waits for what wakes it next ([ADR-0214](../../adr/decisions-and-notifications.md), [runner.md](../runner/the-boards-wakes.md)), and is read as it is made, since the signal says it.
A notification is the asker's own, a person's or an agent account's alike, and their agent's with their token; it is answered only while the asker may still see what it is of:
a task of a project they may see, a decision that reaches them, an agent account they supervise, a plugin's notice while the plugin is enabled, that notes wait while they keep the skills, and what is told to administrators while they are one.
`/api/v1/me` counts those not read (`notifications.unread`).
Notifications are kept ninety days.

`POST /api/v1/notifications/read` takes `{ "ids": [...] }`, up to 200 of the asker's notifications, or `{ "all": true }`, and answers `{ "read", "unread", "at" }`: how many were marked, how many are still not read, and the moment those marked were read at, which is their `readAt` from then on.
One that is another member's, read already, or of a thing the asker may no longer see is none of them.
The pages read the whole list at one moment, when a member opens it under the bell: they mark all, list after, and show as new whatever was read at `at` or later, or is not read yet.

## `GET` and `PUT /api/v1/notifications/settings`

What the asker is told of: `{ "kinds": { "<kind>": boolean, ... }, "defaults": { ... }, "projectsOff": [{ "key", "name" }, ...], "ownAgents": boolean }`.
`kinds` is each kind on or off, and `defaults` what it would be had they chosen nothing: for a person `review`, `mentioned`, `decision`, `agent`, `plugin`, `added`, `skills`, `workspace` and `joined`, what waits for them and for nobody else:
a task up for their verdict or back from one, a comment that names them, a decision addressed to them, and [what broke](notices.md) of the agent accounts that report to them, or that one was stopped or runs again,
with a decision one of them raises for them where they turned `decision` off ([ADR-0158](../../adr/agent-conduct.md)), and an answer an agent account [wrote down as theirs](decisions.md#what-costs-money-or-cannot-be-undone);
for an agent account `ready`, `review`, `mentioned`, `commented`, `decision`, `answered`, `agent`, `plugin`, `added`, `skills`, `workspace` and `joined`, of which the last two tell nobody who does not administer.
`added` is that the member was put in a project, as a member of it or an owner ([ADR-0348](../../adr/pages.md)): told once, to that member alone, while they may work in the project, and never to whoever put themselves in.
It asks nothing of them, so an agent account's waits for its next turn ([ADR-0214](../../adr/decisions-and-notifications.md)), with the command that reads the project.
`skills` is told at the hour of the keeper's round and by its conditions ([the-boards-wakes.md](../runner/the-boards-wakes.md)), to a person and to an agent account this console never heard a runner of: one whose runner it heard is woken for them whatever its settings say.
`review` is a task up for the member's verdict, as its reviewer or, where it names none who may work in the project, as its owner, and a task they are at work on, or own and do not judge, come out of review ([ADR-0215](../../adr/runs-and-reviews.md)).
`mentioned` is a comment, or the words of a verdict, that names the member, on whatever task of a project they may work in, one put away or whose notifications they turned off among them ([ADR-0338](../../adr/decisions-and-notifications.md)).
A notification is made only under a kind that is on.
An event that is several kinds to one member makes one notification, under the first of them the member has on, the one that says most first: a task made ready that they are at work on is `ready` before it is `assigned`, one up for their verdict `review` before it is `assigned`,
one come out of review `review` before it is `mentioned`, for the words of the verdict that name them, or `moved`, and a comment `mentioned` before it is `commented`.
`projectsOff` are the projects they are told nothing of, and `ownAgents` whether they are told of what an agent of their own did as them, which they are not unless they say so.
The settings are of everything a member is told and name no plugin:
a kind that is off makes no notification, but of a task whose bell the asker turned on themselves, and so is sent on by nobody, and which of the kinds that are on a plugin that carries notifications out of the console sends, to a messenger say, is that plugin's own setting, offered and kept by the plugin ([plugins](../plugins/capabilities.md)).
`PUT` takes `{ "kinds"?, "projectsOff"?, "ownAgents"? }`: the kinds named are changed and the others stay; `projectsOff` is the whole list, by the projects' keys, of projects the asker may see; or `{ "reset": true }`, alone, for the defaults again.
A kind that is none is `request.invalid`, a project that is not there or not theirs to see `project.not_found`, and nothing is changed by a request that is refused.
