# Architecture: the package, custom consoles and plugins

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## The package and custom consoles

`@skillcdn/console` (`packages/console`) is what a custom console is built from, in three layers; beside them it carries the `console` command with the runner of an agent account, the contract a plugin is written against, the charts and the icon pack ([its README](../../packages/console/README.md#what-it-exports) names the entry points):

1. **The schemas and the client** of the console's REST API, so that a custom UI talks to any console with types, and so that the API's contract has one source.
2. **The components:** the board, a task, a run, a decision, the live feed, each taking its data as props and nothing from the network.
3. **The composition:** `createConsole(config)`, the default console assembled from the components, with the places a team may replace named.

The pages speak the person's language ([ADR-0012](../adr/0012-the-pages-speak-the-persons-language-from-packs-that-ship-with-the-package.md)):
every word the console shows is in a pack, English and Korean ship with the package, a person's language is kept on them (`PATCH /api/v1/me`), the browser's when the pages first see them and theirs to change after that,
and a plugin or an agent reads it to write for them ([ADR-0065](../adr/0065-a-plugin-writes-one-text-and-a-persons-language-is-kept-from-the-first-time-the-pages-see-them.md)); a custom console passes its own packs.
The command stays English.
The default UI the image serves is exactly that composition with the default configuration: `apps/console/web` is one page that calls `createConsole().mount(...)`, built with Vite into static files the `api` role serves from `WEB_ROOT`, with the package's own serving of a build (`@skillcdn/console/web`: the files, the page for every other path, the policy).
A custom console is a small repository that depends on the package, holds a configuration and a CI job, and builds to static files: the organization's takes the default UI's place in the image ([deploy/README.md](../../deploy/README.md#a-custom-console-in-the-image)); a person's own is served from their machine.
Nothing of the server is in the package but that serving, which the image and the command share.
The package also carries the console's skills with their manifest, the specifications they point to, and its sources without the tests, so that an agent that installed it reads how a console is built, and from what, in `node_modules` ([ADR-0015](../adr/0015-the-consoles-skills-live-in-this-repository-in-the-skillcdn-format-and-the-package-carries-them.md)).

The package is meant for two kinds of custom console: the organization's, which replaces the default UI the image serves, and a person's own, which a member builds from the package and runs for themselves, against the organization's console, with pages and components of their choosing.
The second is served from the person's machine by the command ([ADR-0014](../adr/0014-a-persons-own-console-is-served-from-their-machine-by-the-command.md)):
`console serve <dir>` serves the build on the loopback and carries everything under `/api/` to the organization's console with the token `console login` kept, so that the page and the API share one origin, the token never reaches the page, and the organization's console allows no other origin;
it refuses a request whose host is not the loopback, or that the browser says comes from another site's page.
The API says with what a request acts (`GET /api/v1/me` answers `agent`, the token's name), and a console that holds a token offers nothing a token cannot do: the tokens themselves stay on the console's own pages, and everything else it does on the token as the person ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)).

A member's own console may carry the pages of their desk:
the package exports the desk's page, `deskPage()`, which opens on the desk's records, what the member made and what became of it, read from the files under the desk's `records/` as the server that serves the pages serves them at `/records/` (`console serve --records`), each file bounded and parsed as what an agent wrote, and has beside them the member's work on the board, what stands there now,
its figures and its archive, each view of figures laid out as an example of the parts, the few numbers first, then one chart, then what breaks them down;
and ships the shell that renders it, `template/desk-web`, which the command that writes a desk puts into the desk's `web/` ([ADR-0116](../adr/0116-a-desks-dashboard-is-a-page-of-a-console-of-ones-own-read-as-it-is-looked-at.md), [ADR-0117](../adr/0117-a-desk-keeps-records-of-what-its-member-made-as-files-the-desks-pages-read.md)).

The pages route in the browser, and the addresses name what they show ([ADR-0010](../adr/0010-the-default-uis-addresses-name-what-they-show-and-every-page-and-form-has-one.md)):
the projects at `/`, a project's pages under `/projects/<key>` (`/tasks/<number>`, `/roadmap` and `/roadmap/<id>` (with `?view=` for the board, the list or the calendar of the goal's tasks, and `?month=` for the calendar), `/calendar`, `/docs` and `/docs/<path>`, `/decisions` and `/decisions/<id>`, `/feed`, `/skills`, `/members`, `/settings`),
the person's own work across their projects at `/work`, the people at `/people` (and one person's agents at `/people/<id>/agents`, for an administrator, and their work at `/people/<id>/work`, for an administrator or an owner of a project they are in), the agent accounts whoever is signed in manages at `/agents`,
with the workspace's other accounts under them for an administrator (and `?view=connected` for the agents connected to act as the person, each with a token of theirs), with the form that adds an account at `/agents/new/account`, an agent account's own page at `/agents/<handle>` (what it is doing as it happens,
with the way to say something to it, then `/sessions` and one of them at `/sessions/<id>`, `/work` and `/settings`), the categories at `/categories`, the approval of an agent's connection at `/connect/<code>`, and the guide of an agent account's setup at `/setup/<code>`, by the code of its invitation, the one page read without a sign-in.
A task up for review takes its verdict on its page, in one act, from whoever may change its state; its form names who judges it; and `/work` lists what is up for the person's verdict ([ADR-0219](../adr/0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md)).
A task is a member's where they work on it or review it ([ADR-0253](../adr/0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md)):
the board's and the calendar's filter by person keep both, a card and a row picture who judges a task after its workers, a calendar marks a task shown for its review, the week of a member's work holds what they review, who has what counts what waits for a verdict, and another member's work lists what is up for theirs.
Every form has an address (`/projects/new`, `.../tasks/new`, `.../decisions/new`, `.../roadmap/new`, `/agents/new`, and `?edit`, `?ask`, `?new`, `?version=`, `?q=`, `?month=`, `?week=` and `?page=` on what they are about;
the board's filters, `?category=`, `?goal=`, `?person=`, `?mine` and `?q=`, the words typed, are part of its address), the navigation has two levels (the tabs of the level the person is on,
and the person's menu with the workspace's pages), every link to one of the console's addresses is followed in place, the history is one entry per step, and the addresses of before (`/p/<key>`, `/tokens`) lead to the new ones.
Every path that is not a file of the build is answered with the page, under a content security policy that runs nothing inline and loads nothing from elsewhere: a picture from elsewhere is read through the console, which fetches it from a public address and keeps it a while ([ADR-0048](../adr/0048-a-picture-from-elsewhere-is-read-through-the-console-from-a-public-address-and-kept-a-while.md)).
The workspace is loaded as the console opens, its lists asked for along with who is signed in; of the project the page is on, what is in hand is loaded, its current tasks, the decisions that wait, its goals and its members, with its feed as it stands, the newest page.
What the pages show is then kept current by one keeper under one rule, in place of a re-read named beside each action (ADR-0304): a piece is read again after every write the window made, whichever page or action sent it, since the client says of every write that it was answered; when the window comes back into view; and with a beat of half a minute while it is in view.
Who is signed in, with the number beside My decisions and the bell's mark, the parts of My decisions and a member's work are read with every beat;
the workspace's lists every five minutes, with every beat while a page shows one, after a write that may have changed one, and on the window's return where half a minute has passed since they were read; the lists of the project the page is on when its stream says something changed, in place of the beat.
One read of a piece is under way at a time, so that no answer arrives after a newer one; a read asked for before a write was answered is given up for one asked after it; a read that failed is tried again, after two seconds and then further apart; and a window out of view reads nothing, and reads what it owes when it comes back.
A page of a console of one's own keeps what it reads by itself the same way (`data.actions.keep`), and says which list of the workspace it shows (`data.actions.shows`).
What grows with every day the project lives is read by the page that shows it, a page at a time, and again on what happened to what it shows ([ADR-0271](../adr/0271-a-projects-pages-hold-what-is-in-hand-and-what-grows-with-every-day-is-read-by-the-page-that-shows-it-a-page-at-a-time.md)):
the record of the decisions twenty to a page, an answered decision by itself, and the runs on a task and the decisions about it with its discussion.
A list a press grows says how many a press shows of how many are left, as the page holds them or as the listing counts them (`total`), and a press that reads from the console reads a page as long as the step it shows:
fifty for lines read at a glance, twenty for rows with something to read, ten for a small place ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md)).
The documents are read by the page that shows them, a folder or a page at a time, since the tree may be large, and again whenever the feed brings an event.
My work and My decisions, come back to, stand at once with what they showed last and read again behind it, until the person signs out; a plugin's frame has a spinner in its place until its page has drawn.

## Plugins

Built; the contract is [specs/plugins.md](../specs/plugins.md).
A plugin is one npm package that adds a feature of an organization's work to the console (leave, customers, money) under the console's own rule, people decide and agents work:
commands and queries an agent runs through `console plugin <key> …`, pages and widgets people see in tabs the console draws, records the console keeps, decisions and tasks on a project of the plugin's, hooks, jobs and skills ([ADR-0049](../adr/0049-a-plugin-is-an-npm-package-installed-into-the-image-and-enabled-by-an-administrator.md)).
It is installed by building it into the image from a lockfile and read from `PLUGINS_DIR` at boot; an administrator enables it, consenting to the capabilities its manifest asks, making or choosing its board project and granting its roles to people ([ADR-0052](../adr/0052-a-plugins-board-is-a-project-made-or-chosen-when-it-is-enabled-and-what-it-puts-there-carries-its-name.md)).

Its server code runs in a host process the `api` and `worker` roles spawn, under Node's permission model with an empty environment, a thread per plugin, and reaches the console only through `ctx`,
whose every call the parent decides by the capabilities consented to and the person's roles and policy ([ADR-0050](../adr/0050-plugin-code-runs-in-a-host-process-of-its-own-and-reaches-the-console-only-through-the-capabilities-it-declared.md)).
Its data is records in tables of the console's, with versions, files, links, search and aggregates, or, by consent, a PostgreSQL schema and role of its own ([ADR-0051](../adr/0051-a-plugin-keeps-its-data-in-records-the-console-holds-or-in-a-schema-of-its-own-by-consent.md)).
Its pages run in a frame the console serves under a policy and a sandbox of their own, with no session, speaking over an allow-listed bridge to the plugin's own routes alone ([ADR-0054](../adr/0054-a-plugins-pages-run-in-a-sandboxed-frame-and-speak-only-to-their-plugin.md)); the console draws the tabs, the sub-tabs and the front-page widgets from the manifest and keeps the settings pages its own.
An agent learns of a plugin from the rules printed with its task, a line per plugin, and from `console plugins` ([ADR-0053](../adr/0053-agents-reach-a-plugin-through-one-command-whose-definitions-the-console-holds.md)).
Every command and every change a plugin makes is an event naming the plugin beside the person.
Who may do what through a plugin is one model, stated whole in [ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md) and in the spec's "Security model": a plugin's own permission is what an administrator consented to, on its board project and the projects it is placed on, and no other;
acting for a person is the intersection of the plugin's and the person's, recorded with both; a decision reaches its parties; and whoever may use a plugin is a requester in its board project, raising a decision there and reading it back, nothing else of the project opening to them.
