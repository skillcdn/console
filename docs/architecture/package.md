# Architecture: the package, custom consoles and plugins

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## The package and custom consoles

`@skillcdn/console` (`packages/console`) is what a custom console is built from, in three layers; beside them it carries the `console` command with the runner of an agent account, the contract a plugin is written against, the charts and the icon pack ([its README](../../packages/console/README.md#what-it-exports) names the entry points):

1. **The schemas and the client** of the console's REST API, so that a custom UI talks to any console with types, and so that the API's contract has one source.
2. **The components:** the board, a task, a run, a decision, the live feed, each taking its data as props and nothing from the network.
3. **The composition:** `createConsole(config)`, the default console assembled from the components, with the places a team may replace named.

The pages speak the person's language ([ADR-0012](../adr/pages.md)):
every word the console shows is in a pack, English and Korean ship with the package, a person's language is kept on them (`PATCH /api/v1/me`), the browser's when the pages first see them and theirs to change after that,
and a plugin or an agent reads it to write for them ([ADR-0065](../adr/pages.md)); a custom console passes its own packs.
The command stays English.
The default UI the image serves is exactly that composition with the default configuration: `apps/console/web` is one page that calls `createConsole().mount(...)`, built with Vite into static files the `api` role serves from `WEB_ROOT`, with the package's own serving of a build (`@skillcdn/console/web`: the files, the page for every other path, the policy).
A custom console is a small repository that depends on the package, holds a configuration and a CI job, and builds to static files: the organization's takes the default UI's place in the image ([deploy/README.md](../../deploy/README.md#a-custom-console-in-the-image)); a person's own is served from their machine.
Nothing of the server is in the package but that serving, which the image and the command share.
The package also carries the console's skills with their manifest, the specifications they point to, and its sources without the tests, so that an agent that installed it reads how a console is built, and from what, in `node_modules` ([ADR-0015](../adr/skills.md)).

The package is meant for two kinds of custom console: the organization's, which replaces the default UI the image serves, and a person's own, which a member builds from the package and runs for themselves, against the organization's console, with pages and components of their choosing.
The second is served from the person's machine by the command ([ADR-0014](../adr/cli.md)):
`console serve <dir>` serves the build on the loopback and carries everything under `/api/` to the organization's console with the token `console login` kept, so that the page and the API share one origin, the token never reaches the page, and the organization's console allows no other origin;
it refuses a request whose host is not the loopback, or that the browser says comes from another site's page, the files of a plugin's frame apart, which it carries for any page and with no token.
The API says with what a request acts (`GET /api/v1/me` answers `agent`, the token's name), and a console that holds a token offers nothing a token cannot do: the tokens themselves stay on the console's own pages, and everything else it does on the token as the person ([ADR-0021](../adr/sign-in.md)).

A member's own console may carry the pages of their desk:
the package exports a ready page for a desk, `deskPage()`, mounted nowhere by default, which opens on the desk's records, what the member made and what became of it,
read from the files under the desk's `records/` as the server that serves the pages serves them at `/records/` (`console serve --records`), each file bounded and parsed as what an agent wrote, and has beside them the member's work on the board, what stands there now,
its figures and its archive, each view of figures laid out as an example of the parts, the few numbers first, then one chart, then what breaks them down;
and ships the shell of a desk's pages, `template/desk-web`, one empty page of the member's own, which the command that writes a desk puts into the desk's `web/` ([ADR-0116](../adr/desks.md), [ADR-0117](../adr/desks.md), [ADR-0122](../adr/desks.md)).

The pages route in the browser, and the addresses name what they show ([ADR-0010](../adr/pages.md)):
the projects at `/`, a project's pages under `/projects/<key>` (`/tasks/<number>`, `/roadmap` and `/roadmap/<id>` (with `?view=` for the board, the list or the calendar of the goal's tasks, and `?month=` for the calendar), `/calendar`, `/docs` and `/docs/<path>`, `/decisions` and `/decisions/<id>`, `/feed`, `/skills`, `/members`, `/settings`),
the person's own work across their projects at `/work`, the people at `/people` (and one person's agents at `/people/<id>/agents`, for an administrator, and their work at `/people/<id>/work`, for an administrator or an owner of a project they are in), the agent accounts whoever is signed in manages at `/agents`,
with the workspace's other accounts under them for an administrator (and `?view=connected` for the agents connected to act as the person, each with a token of theirs), with the form that adds an account at `/agents/new/account`, an agent account's own page at `/agents/<handle>` (what it is doing as it happens,
with the way to say something to it, or, before its runner was heard from, to hand its setup to an agent,
then `/sessions` and one of them at `/sessions/<id>`, `/turns`, `/work` and `/settings`), the categories at `/categories`, the approval of an agent's connection at `/connect/<code>`, and the guide of an agent account's setup at `/setup/<code>`, by the code of its invitation, and what the console keeps at `/kept` ([ADR-0347](../adr/pages.md)), the two pages read without a sign-in.
A task up for review takes its verdict on its page, in one act, from whoever may change its state; its form names who judges it; and `/work` lists what is up for the person's verdict ([ADR-0219](../adr/runs-and-reviews.md)).
A task is a member's where they work on it or review it ([ADR-0253](../adr/runs-and-reviews.md)):
the board's and the calendar's filter by person keep both, the words typed on the board find a task by its reviewer as by its owner and its workers, a row of a list pictures who judges a task after its workers and a card its workers alone,
a calendar marks a task shown for its review, the week of a member's work holds what they review, who has what counts what waits for a verdict, and another member's work lists what is up for theirs.
Every form has an address (`/projects/new`, `.../tasks/new`, `.../decisions/new`, `.../roadmap/new`, `/agents/new`, and `?edit`, `?ask`, `?new`, `?version=`, `?q=`, `?month=`, `?week=` and `?page=` on what they are about;
the board's filters, `?category=`, `?goal=`, `?person=`, `?mine` and `?q=`, the words typed, are part of its address), the navigation has two levels (the tabs of the level the person is on,
and the person's menu with the workspace's pages), every link to one of the console's addresses is followed in place, and the history is one entry per step.
The first pages say the next step ([ADR-0348](../adr/pages.md)): the front page tells a member who is in no project so, and an administrator that there is none yet, with the way to make one;
a board shows a person with no agent connected and no agent account to look after the way to connect one, and `/agents` opens on the connected agents for whoever has no account to look at, where its address names no view;
and the sign-in page shows, under its ways in or inside a refusal, what the workspace wrote for whoever cannot sign in ([ADR-0346](../adr/pages.md)), with the way to `/kept`.
What a form made takes the form's place in the history and a redirect replaces what led to it, a cancelled form goes back to where it was opened from, or to its page where there is nowhere to go back to, and the same address again is no entry.
A link that names a task by its id is taken to the address of its number.
Every path that is not a file of the build is answered with the page, under a content security policy that runs nothing inline and loads nothing from elsewhere: a picture from elsewhere is read through the console, which fetches it from a public address and keeps it a while ([ADR-0048](../adr/documents-and-files.md)).
The workspace is loaded as the console opens, its lists asked for along with who is signed in, and the pages stand once who is signed in and every list answered, at the first read or at a later try; of the project the page is on, what is in hand is loaded, its current tasks, the decisions that wait, its goals and its members, with its feed as it stands, the newest page.
What the pages show is then kept current by one keeper under one rule, in place of a re-read named beside each action ([ADR-0304](../adr/live-pages.md)): a piece is read again after every write the window made, whichever page or action sent it, since the client says of every write that it was answered;
when the console names it as changed, over the one stream a window holds while it is looked at ([ADR-0316](../adr/live-pages.md)); when the window comes back into view; and with a beat while it is in view.
What is named is read at the first word and from then on three seconds after its last read at the soonest, however much happens; what the window itself wrote is read after at once, whatever was read when.
What a name changes only a little is heard while a page shows the piece and read half a minute after its last read at the soonest: a member's work, and on the front page a project's glance and the decisions that wait in each, for what happens in a project, the list of the agent accounts for how each stands.
The beat is five minutes for what is named, in case a name was lost on its way, and half a minute for the rest, and for all of it while no names arrive: the stream refused as one too many, lost, or held back by a proxy that sends nothing on until it ends.
The stream is let go of half a minute after the window went out of view and opened as it comes back, with how long the window heard nothing, so that what changed meanwhile is named first and nothing else is read.
One that was refused at first says so too, from when the window began to listen, and one that is dead as the machine wakes is opened anew at once.
Whatever ended it, the page opens it again itself, after a few seconds and further apart, each window by a chance of its own, so that a console that restarts is not asked by all of them at one moment; one that says nothing for a minute is taken for dead.
A client that speaks with a token opens no stream (`streams`), since an `EventSource` carries no header, and its pages are read with the beat of half a minute.
A claim a page repeats every few seconds while a person approves elsewhere, a pack token's connection, is such a write once it waits no more, and none while it answers that it still waits: the pages are read after it once, when the token is kept.
Named are who is signed in, with the number beside My decisions and the bell's mark, a person's decisions and work, the workspace's lists, an agent account's page and a plugin's events for its frames.
When an agent's runner was last heard from is named by nobody and read with every beat; the record of My decisions, which only grows, and what is kept of an agent account, its secrets and its turns, every five minutes where nothing names them.
The project the page is on is kept in pieces ([ADR-0317](../adr/live-pages.md)): its board, read whole once and from then on by the number of its last event, what happened after it and the tasks that is about;
the decisions that wait and its goals, each read whole and only where an event may have changed one; and what the project is, with its members, where a name says so.
A board further behind than a page of events is read whole again, as one is where a category or a member's name changed, which no event of the project says; and once in about half an hour (`KEPT_WHOLE_BEATS`), by each window's own chance, in case that name was lost.
Over a database put back from a copy, whose numbers are given again, what the console answers takes the place of what the page held.
An answer the console says is `behind` is asked for again three seconds later.
A record is replaced by one of a read that began later or of a later moment, so that no late answer stands over what the window's own write was answered with.
What a page of the project reads by itself, a task's discussion, the archive, a document, it reads again on what happened to that.
One read of a piece is under way at a time, so that no answer arrives after a newer one, and one wanted meanwhile begins a moment after it ended, with whatever else came by then, never back to back.
A read asked for before a write was answered is given up for one asked after it, two in a row at most: where writes come closer together than a read takes, the next is left to end, taken, and followed by one more, so that a run of writes holds no read off for good.
A read that failed is tried again, after two seconds and then further apart, and what is named meanwhile does not cut that pause short: a write of the window and a page that asks do.
So is the first read of a piece: the page that asked is told and says that it failed, over what it has, and what a later try answers mends what it shows, a list of the workspace that failed as the console opened and a project that could not be loaded among them.
One the console refused for good, because nobody is signed in, or as not the asker's to see or not there (`401`, `403`, `404`), is not tried again a moment later, where the answer is the same: its piece is read after a write that may have changed it, when a name says so, and every five minutes where the beat reads it at all.
What is no more the reader's to see goes from the page, with why in its place, a project they were taken off among it.
A window out of view reads nothing, and reads what it owes when it comes back; a read ten seconds old by then, as after the machine slept, is given up for a new one.
Where who is signed in answers nobody where it answered a person, a session ended in another window, from the list of sessions or by running out, everything kept is let be and the window's stream is closed, and the page stays as it is under the word that the person is signed out, with the way to the sign-in:
a form keeps what was typed into it, to be copied, where the sign-in page in its place would take it along.
What a page opened after that asks for is refused (`401`) and, like every refusal for good, not tried again a moment later; a claim that waits and the stream of an agent's session, which ask by themselves, stop at the first refusal.
On a wide screen the word stays in reach as the page is scrolled; on a phone, where it would cover what is written in, it stands where the page begins, and a mark in the head, which is there wherever the page is scrolled to, says it and opens to the same way on.
The same place in the head says that the console moved to a later version than the page was opened on, which who is signed in and the stream's first word both carry, and says it once, where two servers of two versions answer in turn too:
a mark the person opens to read it and to load the new version when they are ready, since what they typed and did not send goes with the page, which therefore never loads itself again.
The head says one thing at a time, the session's end before a new version; a console served on a token says nothing of it, whose pages are of the command that serves them.
Where who is signed in answers another person than the one before, who signed in over them in another window of the browser, everything kept is let be, the pages go and the console opens anew, so that nothing of the person before stays on the page.
A window hears of it at once: whichever window learns who is signed in, or that nobody is, says so to the browser's others, and each asks the console itself ([ADR-0334](../adr/sign-in.md)).
Where no word came, the first request does it: every request of the client names whom the pages are shown to, though not the two streams of events and what the browser opens by an address, which carry no header, and one the session would answer as somebody else is refused, done as nobody and followed by asking who is signed in.
That is asked once until it is answered, however many requests are refused meanwhile: a proxy in front of the console that refuses all of them is asked no faster than by the beat.
A page of a console of one's own keeps what it reads by itself the same way (`data.actions.keep`), and says which list of the workspace it shows (`data.actions.shows`).
What grows with every day the project lives is read by the page that shows it, a page at a time, and again on what happened to what it shows ([ADR-0271](../adr/live-pages.md)):
the record of the decisions twenty to a page, an answered decision by itself, and the runs on a task and the decisions about it with its discussion.
A page of the record has an address, and one past the end leads to the last; that there is no such decision is said apart from a read that failed.
A list a press grows says how many a press shows of how many are left, as the page holds them or as the listing counts them (`total`), and a press that reads from the console reads a page as long as the step it shows:
fifty for lines read at a glance, twenty for rows with something to read, ten for a small place ([ADR-0275](../adr/live-pages.md)).
The documents are read by the page that shows them, a folder or a page at a time, since the tree may be large, and again when one of them was written or put away.
My work and My decisions, come back to, stand at once with what they showed last and read again behind it, until the person signs out; a plugin's frame has a spinner in its place until its page has drawn.

## Plugins

Built; the contract is [specs/plugins.md](../specs/plugins.md).
A plugin is one npm package that adds a feature of an organization's work to the console (leave, customers, money) under the console's own rule, people decide and agents work:
commands and queries an agent runs through `console plugin <key> …`, pages and widgets people see in tabs the console draws, records the console keeps, decisions and tasks on a project of the plugin's, hooks, jobs and skills ([ADR-0049](../adr/plugins.md)).
It is installed by building it into the image from a lockfile and read from `PLUGINS_DIR` at boot; an administrator enables it, consenting to the capabilities its manifest asks, making or choosing its board project and granting its roles ([ADR-0052](../adr/plugin-permissions.md)).

Its server code runs in a host process of its own, one the roles spawn for each plugin ([ADR-0238](../adr/plugins.md)), under Node's permission model with an empty environment, in a thread within bounds, and reaches the console only through `ctx`,
whose every call the parent decides by the capabilities consented to and the person's roles and policy ([ADR-0050](../adr/plugins.md)).
Its data is records in tables of the console's, with versions, files, links, search and aggregates, or, by consent, a PostgreSQL schema and role of its own ([ADR-0051](../adr/plugins.md)).
Its pages run in a frame the console serves under a policy and a sandbox of their own, with no session, speaking over an allow-listed bridge to the plugin's own routes alone ([ADR-0054](../adr/plugin-frames.md)); the console draws the tabs, the sub-tabs and the front-page widgets from the manifest and keeps the settings pages its own.
An agent learns of a plugin from the rules printed with its task, a line per plugin, and from `console plugins` ([ADR-0053](../adr/plugins.md)).
Every command and every change a plugin makes is an event naming the plugin beside the person.
Who may do what through a plugin is one model, stated whole in [ADR-0080](../adr/plugin-permissions.md) and in the spec's "Security model": a plugin's own permission is what an administrator consented to, on its board project and the projects it is placed on, and no other;
acting for a person is the intersection of the plugin's and the person's, recorded with both; a decision reaches its parties; and whoever may use a plugin is a requester in its board project, raising a decision there and reading it back, nothing else of the project opening to them.
