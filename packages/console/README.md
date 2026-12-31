<p align="center">
  <a href="https://skillcdn.ai"><img alt="SkillCDN" src="https://raw.githubusercontent.com/skillcdn/skillcdn/main/packages/brand/symbol.svg" width="72"></a>
</p>
<h1 align="center">@skillcdn/console</h1>
<p align="center">What a custom SkillCDN console is built from: the API client and schemas, the components, the composition of the default console, the <code>console</code> command a person's agent and an agent account work the board with, and the runner that keeps an agent account at work on its machine.</p>
<p align="center">
  <a href="https://github.com/skillcdn/console/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/skillcdn/console/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/skillcdn/console/blob/main/LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-3a6dd4"></a>
</p>

**In beta.**
From 0.9.0 a release keeps what you build on: the command, the REST API, an agent account's machine, the contract of a plugin, and an installation with its data.
What has to go is announced a line of versions ahead, unless a security fault or somebody outside forces it.
The look of the pages, the components and whatever else this package exports to a program still change with any release, so a console built on them names the version it is built on exactly.
[What a release keeps](https://github.com/skillcdn/console/blob/main/docs/specs/stability.md) says which is which, and [SUPPORT.md](https://github.com/skillcdn/console/blob/main/SUPPORT.md) where to say that something is wrong.

The version's major and minor are SkillCDN's, and its patch the console's own: `@skillcdn/console` 0.9.x is the console for SkillCDN 0.9 ([ADR-0034](https://github.com/skillcdn/console/blob/main/docs/adr/repository.md)).
`CHANGELOG.md`, in the package, says what each release changed: behind `Breaking:` what a line's first release took away, behind `Deprecated:` what goes a line later, and behind `Agent accounts:` what an account set up earlier does for itself, which its runner hands it after the update.

**For an AI agent.**
The links of this page lead to the repository's default branch, which may be ahead of the version installed.
What this version is and does is in the package itself: in `node_modules/@skillcdn/console/`, read `docs/start.md` first, then `skills/`, `docs/specs/` and `CHANGELOG.md`.
Whole, with the architecture and the decisions, it is the repository's pack at the tag of the release, `https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@<version>:`, which an MCP client connects and `skillcdn find` searches.
`console --version` says both for the version installed ([ADR-0294](https://github.com/skillcdn/console/blob/main/docs/adr/repository.md)).

## What it exports

| Entry point | What it is for |
|---|---|
| `@skillcdn/console` | What a page is built from. The components, the board, a task, a run, a decision, the live feed and the rest: each takes its data as props and nothing from the network. `createConsole(config)`: the default console assembled from the components, with the places a team may replace named. The UI the image serves is this, with the default configuration. |
| `@skillcdn/console/api` | The schemas and the client of the console's REST API. A custom UI talks to any console with types, and the contract has one source, shared with the server in `apps/console`. It brings no React with it, and carries the format of a desk's records ([docs/specs/records.md](https://github.com/skillcdn/console/blob/main/docs/specs/records.md)): `recordsItemsSchema` and the rest, with `readRecords` and `checkRecords`. |
| `@skillcdn/console/charts` | A figure, a list of bars, a chart over time, a sparkline, a share and a table of figures, parts of the console's look for a page of your own and a plugin's: the components are in `@skillcdn/console`, and the measures they are placed by are here on their own, depending on nothing. |
| `@skillcdn/console/icons` | Some eighty glyphs drawn on one grid, for the console's pages, a page of your own, a plugin's and a prototype: `Icon` draws one by its name and `IconPicker` chooses one, both in `@skillcdn/console`, and the glyphs as data with `iconElement`, for a bundle without React, are here on their own, depending on nothing. |
| `@skillcdn/console/cli`, and the `console` bin | The agent's side of the console: a thin client of the REST API, shipped as the package's `bin`, which a person signs in once with a token. The entry point is the command as a function, `runCli(argv, io)`. |
| `@skillcdn/console/runner` | The runner of an agent account ([docs/specs/runner.md](https://github.com/skillcdn/console/blob/main/docs/specs/runner.md)), which `console runner` is made of: the drivers of the agent products, the wake sources, the service modules and their registries, for whoever builds on them, a console of one's own that registers a driver for another product or a test that runs one against a console. Node only. |
| `@skillcdn/console/web` | The serving of a build: the files of a build, the page for every other path, under one policy. What the image serves the default UI with, and what `console serve` serves a console of your own with. Node only. |
| `@skillcdn/console/front-door`, `/front-door/api` | The front door's own pages of a deployment that holds several workspaces, where whoever operates it looks after them: `mountFrontDoorPages(container, { brand })`; `/front-door/api` holds what those pages ask the server and are answered, for the server they come with. For an image whose build is an organization's own; a console by itself has no use for it. |
| `@skillcdn/console/plugin`, `/plugin/web`, `/plugin/web/react`, `/plugin/testing`, `/plugin/build`, and the `console-plugin` bin | The contract of a plugin. `@skillcdn/console/plugin`: the manifest's schema, `definePlugin` and its definers, the types of `ctx`; `@skillcdn/console/plugin/web`: the frame's side of the bridge, and `/plugin/web/react` the same as a hook, `usePlugin()`; `/plugin/testing`: a `ctx` for a plugin's tests; `/plugin/build`: whose code its bundles hold |
| `@skillcdn/console/console.css` | The stylesheet of the pages: the tokens, a small reset and one class per block, which a console of your own imports once and a plugin's frame is handed. |

The table names where to start, and not every export: a constant, a helper or a prop is in the types the package carries with its sources, with a doc comment where its name does not say it.

### The API layer

```ts
import { createClient, restTaskSchema, TASK_STATES } from "@skillcdn/console/api";

const client = createClient({ baseUrl: "https://console.example" }); // the page's own origin when left out
const { items } = await client.project("web").tasks({ state: "ready" });
```

- **The vocabulary:** `TASK_STATES` (and `OPEN_TASK_STATES`), `TASK_PRIORITIES`, `GOAL_STATES`, `COLOR_NAMES` (the colours the pages paint; `CATEGORY_COLORS` is the same list), `PROJECT_ICON_TYPES` (the kinds of image a project's mark may be), `RUN_STATUSES`, `EVENT_KINDS`, `LINK_SOURCES`, with their types.
  One source for the database's constraints, the schemas and the board.
  With them, the rule of a document's path and of the links a text makes: `isDocumentPath`, `documentPathsIn`, `folderOf`, `nameOf`, `foldersAbove`, which the server records links by and the pages render them by.
  And a project's mark where it chose none: `projectColorOf` (a colour from its key, never gray) and `projectSymbolOf` (the first letter of its name).
- **The bounds** every input is held to (`MAX_TITLE_LENGTH`, `MAX_BODY_LENGTH`, `MAX_OPTIONS`, ...), so that a page can say so before a request is made.
- **The routes:** `REST_ROUTES` (the workspace's resources), `AUTH_ROUTES`, and the helpers that build a path (`projectPath(key, collection, id)` for everything under a project, `projectIconPath(key, icon)` for a project's image, `restPath`, `loginPath`, `signInPath`).
  The API itself is described in [docs/specs/rest.md](https://github.com/skillcdn/console/blob/main/docs/specs/rest.md).
- **The schemas,** in the mini build of zod, which runs in a browser: what the server answers (`restProjectSchema`, `restMemberSchema`, `restTaskSchema`, `restDecisionSchema`, `restEventSchema`, `restMeSchema`, ...) and what it is sent (`restProjectInputSchema`, `restTaskInputSchema`, `restTaskPatchSchema`, `restDecisionInputSchema`, `restAnswerInputSchema`, ...).
  Absent values are `null` on the wire, never missing keys.
  The server validates with the input schemas and is tested against the others.
- **The client:** `createClient({ baseUrl, fetch, token, userAgent })` answers typed values parsed with those schemas, and throws an `ApiError` with the server's stable `code` (or `network`, `invalid_response`) for anything else.
  With `token`, a token a person made on their Agents page, it acts as that person within their roles, configuring included; only the tokens themselves and the approval of a connection need a browser's session ([ADR-0021](https://github.com/skillcdn/console/blob/main/docs/adr/sign-in.md)).
  A listing is paged by `limit` and `offset`, and its answer carries `more`.
  `onWrite(hear)` is told of every request that may have changed something, which is what the pages keep themselves current by.
  Every call is in one of three interfaces, with a doc comment where its name does not say what it does, `ConsoleClient`, `ProjectClient` (`client.project(key)`) and `PluginClient` (`client.plugin(key)`):

  | You want | Begin with |
  |---|---|
  | the board of a project | its `tasks(filter)`, `createTask`, `updateTask`, `giveVerdict`; `goals`, `decisions`, `answerDecision`; `runs`, `comments`; `glance()` for all of it at a glance |
  | a project's documents | its `documents({ folder })` or `documents({ q })`, `document(path)`, `writeDocument` |
  | a project's pack | its `skills()`, `skill`, `skillFile`, `skillBrowse`, `skillFind`, answered as `@skillcdn/core` spells them ([ADR-0031](https://github.com/skillcdn/console/blob/main/docs/adr/pack.md)) |
  | what happened, and that something did | a project's `events(after, filter)`, and `changesUrl(away)`, a stream that tells by name what changed ([ADR-0316](https://github.com/skillcdn/console/blob/main/docs/adr/live-pages.md)) |
  | what is the person's own | `me()`, `updateMe`, `work()`, `notifications(filter)` |
  | the workspace | `projects()`, `people()`, `teams()`, `agents()`, `categories()`, `rules()`, `plugins()` |

- **Whether a command and a console go together** is judged by `judgeClient` and `judgeConsole`, exported with the ranges they read for a console or a script that compares itself with one ([versions](https://github.com/skillcdn/console/blob/main/docs/specs/versions.md)).
- **Some rules stand here once,** for the server and the pages alike: the links a text makes to documents (`documentPathsIn`), the rules of the board with what an organization adds (`rulesWith`, `fillRules`), who is told of a task (`taskTold`), and an agent's name without the place it runs at (`agentLabel`).

### The command line

```sh
npm install -g @skillcdn/console                 # where the agent runs
console login --url https://console.example      # shows an address and a code; a person approves, and the token arrives here
console project new web "The web app" --url https://console.example  # a project of your own, as on the pages; member, category and person role do the rest
console use web --url https://console.example    # the project this directory works in; .skillcdn-console.json, committed in a private repository only; prints the sentence for AGENTS.md
console take 7                                   # a run begins on task #7 of the project, for the person the token is
console report "Found the cause: the parser trusts its input."
console hand-in ./report.md --label "the report"  # a file the console keeps, or an https link
console comment 7 "Which screen did you mean?" --attach ./shot.png   # a word in the task's discussion, with a picture; console file <id> reads one back
console skills                                   # the project's skills, with the URI to load each by
console rules                                    # what the organization and the project ask of agents; take prints them with the task
console ask "Keep the old behaviour?" --option "Keep it" --option "Change it"
console doc write notes/parser --title "The parser" --file notes.md   # a page of the project's documents, by path
console doc guides/onboarding                     # a page in full, with what refers to it
console finish --summary "Done: the parser refuses empty input."
console serve dist                                # a console of your own, built from this package, served for you
```

- **`console`** is a thin client of the REST API with no logic of its own ([docs/specs/cli.md](https://github.com/skillcdn/console/blob/main/docs/specs/cli.md) says each command, its options, its exit codes and what `--json` answers).
  The package states Node.js 24 as its floor and is tested on it; 22 runs the command today, checked by hand on each release.
  `console help` prints the commands as they are typed, and `console help <command>` says one in full.
- **A person signs it in once per console:** `login` keeps the token with the console's address and the account in `$XDG_CONFIG_HOME/skillcdn-console/credentials.json` (`~/.config` when unset), and sends it only to the console that issued it.
  `CONSOLE_URL` and `CONSOLE_TOKEN` in the environment, together, stand in for a login, for a hook or a job.
  A token is never taken on the command line.
- **A command on the board works in one project:** `--project <key>`, else `CONSOLE_PROJECT`, else what `console use <key>` wrote to `.skillcdn-console.json` in the working directory or one above it, else the only one you may work in; what changes how others work in it, its rules, goals and members, asks for the name.
  That file holds the project and the console's address, never a token, and is committed in a private repository only.
  `console whoami` says which project it is and what named it.
- **What an administrator or an owner does on the pages** the command does as well, as the person, with the same refusals ([ADR-0021](https://github.com/skillcdn/console/blob/main/docs/adr/sign-in.md)): `workspace`, `person`, `project`, `member`, `category` and `rules write`.
- **The project's pack** is read as the `skillcdn` command reads one, with `console skills` and `console skill <path>` ([ADR-0124](https://github.com/skillcdn/console/blob/main/docs/adr/pack.md)), and its documents are read and written with `docs` and `doc`.
- **`console serve [<dir>]`** serves [a console of your own](#a-console-of-your-own) from your machine and carries everything under `/api/` to the console the command is signed in to, with your token, which the pages never see ([ADR-0014](https://github.com/skillcdn/console/blob/main/docs/adr/cli.md)).
  With `--records <dir>` it serves what a desk keeps as well, at `/records/`; without a directory it serves the API alone, for a development server.
  It listens on the loopback only and refuses a request from another site's page, but for the files of a plugin's frame, which the console answers to anyone.
- **Agent accounts** are made, set up and supervised with the same command: `console agent ...` for an administrator and a supervisor, and on the account's own machine `agent setup`, the one line an invitation carries, and `console runner`, which a service of the machine keeps running
  ([its commands](https://github.com/skillcdn/console/blob/main/docs/specs/cli/agent-accounts.md#commands-for-agent-accounts), [the signals](https://github.com/skillcdn/console/blob/main/docs/specs/cli/agent-signals.md), [the secrets](https://github.com/skillcdn/console/blob/main/docs/specs/cli/agent-secrets.md)).
- **`console desk [<directory>] [--web]`** writes a desk of a person's own, the folder their agent begins in, and with `--web` the shell of [its pages](#a-desks-pages); `console desk check` says whether the records a desk keeps read right.
- **`@skillcdn/console/cli`** exports `runCli(argv, io)`, the command as a function that takes its environment, its streams, its `fetch` and its credential store, for a test with no socket.

### The runner of an agent account

`@skillcdn/console/runner` is what `console runner` is made of ([docs/specs/runner.md](https://github.com/skillcdn/console/blob/main/docs/specs/runner.md)), for a console of one's own that drives another product and for a test that runs a runner against a console.
`createRunner(options)` takes a `ConsoleClient` on the account's command, a `Driver`, its `runner.json` and what it needs of the machine; each option is in `RunnerOptions`, with a doc comment where its name does not say what it is for.

| To | Begin with |
|---|---|
| drive another product | the types `Driver`, `DriverSession` and `DriverEvent`, with `createClaudeDriver` and `createCodexDriver` beside them to read |
| wake an account by another way | the types `WakeSource` and `WakeHost`, and `wakeTextOf`, which writes what a source raised as the text of a signal |
| register a module | `createRunnerModules` and `ownRunnerModules`, the four registries a module is known by |
| keep a secret out of a text | `redactorOf`, then `cutShown` and `cutShownEnd`, which cut a text once the secrets are out |
| keep a runner running | `launchd`, `launchdDaemon`, `systemdUser` and `taskScheduler`, each a plan of what to write and to run |
| write a desk | `deskFiles`, `awayDeskFiles` for an account whose product works on its provider's machines, and `personDeskFiles`; each the least, the instructions and a structure |

### Writing a plugin

```sh
npx --package @skillcdn/console console-plugin init leave --key leave   # a plugin from the template: manifest, server module, web bundle, skill, tests, build
cd leave && npm install && npm run build
npm test                                    # the server module against an in-memory context, and the package as a console reads it
npm run check                               # console-plugin check: what a console, or a store, would refuse
```

A plugin is one npm package a console installs into its image and an administrator turns on ([docs/specs/plugins.md](https://github.com/skillcdn/console/blob/main/docs/specs/plugins.md) is the contract, every field and bound;
[ADR-0049](https://github.com/skillcdn/console/blob/main/docs/adr/plugins.md) to [ADR-0054](https://github.com/skillcdn/console/blob/main/docs/adr/plugin-frames.md) the decisions).
This package is its `devDependency`, for the types and the command; nothing of it is imported at runtime.

- **`@skillcdn/console/plugin`**, for the server module: `definePlugin({ collections, commands, queries, endpoints, on, jobs, upgrades, api, onEnable, onDisable })` is the default export of `dist/server/index.js`, built with everything it imports bundled in.
  `defineCollection(name, { schema, indexes, ... })` declares the records the console keeps, with a zod schema (`z` is re-exported);
  `defineCommand({ about, args, roles, run })` and `defineQuery(...)` are what agents run through `console plugin <key> <command>`, their `args` from `arg.text`, `arg.day`, `arg.number`, `arg.boolean`, `arg.enum`, `arg.person`, `arg.project`, `arg.record`, `arg.list` and `arg.file`, typed in `run(ctx, args)`; `defineEndpoint(...)` takes a request of a person's or a webhook's.
  Everything plugin code does to the console is a call on `ctx` (`PluginContext`): `ctx.records(collection)`, `ctx.console.*`, `ctx.events.emit`, `ctx.fetch`, `ctx.secrets`, `ctx.plugins`, `ctx.log`; the console refuses what the manifest did not ask with a `PluginRefusal`, and a plugin refuses in its own words with `PluginError`.
  The manifest, `console-plugin.json`, is read with `parsePluginManifest`; `RESERVED_PLUGIN_KEYS`, `PLUGIN_CAPABILITIES` with `capabilityWords`, the bounds (`MAX_PLUGIN_RECORD_BYTES`, `PLUGIN_COMMAND_MS`, ...) and the refusals (`PLUGIN_REFUSALS`) are the same words the console goes by.
  `describePlugin(definition)` is the definition as data, what the host reads and what `check` holds to the manifest.
- **`@skillcdn/console/plugin/web`**, for the web bundle:
  `connect()` in the frame the console serves says `ready`, receives `init` (who looks, at what, the console's design tokens, applied to `:root`), and answers `{ context, call, command, query, records, files, people, navigate, open, download, setTitle, onEvent, onTheme, onPath, onSize, close }`, each performed by the console's page under the plugin's own routes and nothing else.
  It depends on nothing; `@skillcdn/console/plugin/web/react` adds `usePlugin()`.
  `asObject`, `asSubject`, `asTopic` and `asWay`, exported here and from `@skillcdn/console/plugin`, write a Korean word with the particle its ending takes, as the console's own Korean does, in place of both forms.
  A bundle imports nothing from elsewhere and never reaches for `fetch`, which `check` holds it to.
- **`@skillcdn/console/plugin/testing`**: `createTestContext({ collections, plugin, caller, console, secrets, ... })` is a `ctx` for the plugin's own tests, records in memory and checked as the console checks them, the console refusing whatever the test did not provide, `emitted` and `logged` to assert on.
- **`@skillcdn/console/plugin/build`**: `writeNotices(root, metafiles)` writes `dist/THIRD-PARTY-NOTICES.txt`, the packages whose code the bundles hold, this one among them, each with its license and its notice; the template's build calls it.
- **`console-plugin`**: `init <dir> --key <key> [--name <name>] [--console <dependency>]` writes a plugin from the template this package ships (`template/plugin`), what `examples/plugin-hello` in the repository is; `check [<dir>]` reads a built plugin as a console would:
  the manifest, `package.json` (a permissive license, no install scripts, `files` that ship what runs), the server module loaded in a hardened thread, as the host loads one, and held to the manifest, the web bundle self-contained, its own classes prefixed `pl-<key>-` and the console's it uses the parts of the catalogue (`src/styles/README.md` here, which the command reads:
  a class of one of the console's own pages is refused, in the entry, a chunk or the stylesheet), the skills in the SkillCDN Format, the migrations.
  Node.js 24 or newer.

### The components and the composition

```tsx
import { createConsole } from "@skillcdn/console";
import "@skillcdn/console/console.css";

createConsole({
  title: "Acme", // until the server says what the board is called
  components: { SignIn: MySignIn }, // any of Shell, Board, TaskView, DecisionList, EventFeed, SignIn, TokenList, AgentAccountList, AgentAccountForm, SessionList, PeopleList, TeamList, SkillList, PluginNotices, HomeGrid, MemberList, Calendar, GoalList, WorkList, CategoryList
}).mount(document.getElementById("root"));
```

- **The components** take their data as props and nothing from the network.
  What a prop takes is in its type (`BoardProps`, `TaskViewProps` and so on), with what it is for where its name does not say it, and what is not given is not offered: the cards of a `Board` without `onMove` stay where they are, and a `TaskView` without `onVerdict` has no verdict to give.

  | For | There is |
  |---|---|
  | the frame of the pages | `Shell`, `HeadNotice`, `NotificationsMenu`, `SignIn`, `WhatIsKept` |
  | the front page | `HomeGrid`, `ProjectTile`, `ProjectMark`, `PluginNotices`, which draws the console's own notices with the plugins' (`client.notices()`), and `useGlances`, which reads what the projects shown at a glance hold |
  | the board and a task | `Board`, `BoardFilters` with `filterTasks` and `byDue`, `TaskCard`, `TaskList`, `TaskView`, `TaskForm`, `TaskPeople`, `JudgeMark`, `VerdictForm`, `TaskBell`, and `judgeOf` with its like for who judges a task |
  | what is said and done on a task | `TaskThread` with `threadOf`, `CommentCard`, `CommentForm`, `RunList`, `RunCard` |
  | days | `Calendar`, `Week`, `Workload`, with `daysOf`, `workloadOf` and the day helpers (`today`, `addDays`, `monthGrid`, `formatDay`) |
  | goals | `GoalList`, `GoalView`, `GoalForm`, `GoalTimeline` |
  | decisions | `DecisionList`, `DecisionCard`, `DecisionLog`, `DecisionForm`, `MyDecisions` for a person's across their projects |
  | documents | `FolderView`, `DocumentList`, `DocumentSearch`, `DocumentView`, `DocumentForm`, `DocumentFiles`, `DocumentCrumbs`, and `DocsPage`, which composes them for a path |
  | a person's own | `WorkList`, `NotificationSettings`, `SessionList` |
  | what happened | `EventFeed`, with `describeEvent` for the sentence of one event |
  | people and teams | `PeopleList`, `ListingForm`, `TeamList`, `TeamForm` |
  | a project | `ProjectForm`, `MemberList`, `RulesView`, `RulesForm`, `SkillList`, and `PackTokenWays` for the token a private pack is read with |
  | the workspace | `WorkspaceSettingsView`, `WorkspaceSettingsForm`, `WorkspaceServicesView`, `WorkspaceServicesForm`, `WorkspaceUsageView`, `WorkspaceSkillsForm`, `CategoryList`, `SkillNoteList`, `SkillKeeperLine` |
  | a person's agents | `TokenList`, `TokenForm`, `NewToken`, `ConnectWords`, and `ConnectPage`, which composes `ConnectCodeForm` and `ConnectApproval` for a code |
  | agent accounts | `AgentAccountList`, `AgentAccountForm`, `AgentInvitationPanel`, `AgentHandOver`, `SetupGuideView`, `AgentStartSteps` |
  | a plugin's page | `PluginFrame` |
  | one thing out of many | `Picker` with `peopleSearch`, `projectsSearch`, `goalsSearch` and `listSearch`; `Pager` for a list turned by pages, `ShowMore` with `usePaged` for one that grows |
  | the small parts | `Button`, `LinkButton`, `CopyButton`, `Badge`, `Avatar`, `PersonChip`, `Workers`, `Chip`, `Callout`, `EmptyState`, `Spinner`, `Meter`, `ProgressBar`, `Time`, `Day`, and a badge for each word of the vocabulary |

- **What people and agents wrote** is rendered by `Markdown` as elements, never as HTML, with links to the web only and pictures over https only.
  Given `fileSrc`, a picture is read from the file of its name, and given `docHref`, a link to a page's path leads to the page.
  What Markdown would leave out is drawn as it was written ([ADR-0359](https://github.com/skillcdn/console/blob/main/docs/adr/documents-and-files.md)), and a text too long or too deep to draw stands as its source.
- **A picture from elsewhere** is read through the console, so that a page loads nothing from elsewhere: `Markdown` and `Avatar` take its address from `RemotePicturesContext`, which `createConsole` provides ([ADR-0048](https://github.com/skillcdn/console/blob/main/docs/adr/documents-and-files.md)).
- **The composition:** `createConsole(config)` returns `{ App, mount }`: `App` is the whole console as one component, and `mount(container)` renders it and returns the way to take it down.
  Everything in `config` may be left out:
  - `baseUrl`, the origin of the API, the page's own otherwise, and `title`, what the board is called until the server says.
  - `components`, the pieces to replace; `ConsoleComponents` names them with the props each takes.
  - `pages`, tabs of your own beside the console's ([below](#pages-of-your-own)).
  - `languages`, the packs the pages speak.
  - `brand`, the addresses of a symbol and a wordmark beside the name ([ADR-0013](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)).
    The SkillCDN name and marks are trademarks of KDX Labs under the main repository's trademark policy, not under this package's license; a custom console brings its own.
  - `persona`, the names and the sets of avatars an agent account is proposed ([ADR-0097](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)), and `client`, a client of your own, for tests.
- **A console that holds a token** rather than a session, one of your own served by `console serve`, is told so by the API and offers nothing a token cannot do: no tokens, no sessions and no sign-out.
  Everything else, configuring included, it does as the person.
- **The pages route in the browser, and every form and view has an address** ([ADR-0010](https://github.com/skillcdn/console/blob/main/docs/adr/pages.md)): `matchRoute(pathname, search)` reads one, and `PATHS` and the helpers (`projectHref`, `boardHref`, `taskHref`, `docHref`, `settingsHref` and the rest) write them.
- **The data are kept current** by `useConsoleData(client, projectKey)`, for a composition of your own as well:
  read again after every write the window makes, when the console says that something changed, when the window comes back into view and now and then while it is in view ([ADR-0271](https://github.com/skillcdn/console/blob/main/docs/adr/live-pages.md)).
  It holds what is in hand of a project: its tasks, the decisions that wait, its goals and the newest page of its feed.
  A page of your own reads the rest through the client, the runs on a task and the answered decisions say.
  Where the session ended elsewhere the data stay as they were with `sessionEnded` true, so that what a person was typing can still be copied; where another person signed in at the browser, everything is read anew for them.
- **The languages:** every word the pages show is in a pack (`Messages`, keyed as `en` is); English and Korean ship (`ENGLISH`, `KOREAN`, `DEFAULT_LANGUAGES`), and a component takes its words from the language above it (`useWords`, `LanguageContext`).
  `createConsole({ languages })` replaces the packs, so that a custom console adds a language of its own; a pack is complete by type, and moves with the pages at a release.
  The language spoken is the person's own choice, else their browser's, else the workspace's, else the first pack ([ADR-0081](https://github.com/skillcdn/console/blob/main/docs/adr/pages.md)).
  A pack's `tag` is the page's `lang` attribute and what dates and numbers are formatted by, and its `errors` say a refusal by the server's code (`errorWords`).
- **The styles** are one file, `@skillcdn/console/console.css`: the tokens (`--sc-*`), a small reset, and one class per block, all prefixed `sc-`.
  `src/styles/README.md` in the package is the catalogue of the parts, what a page of your own or a plugin's is built from ([ADR-0106](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)).
  Re-skinning starts and mostly ends with the tokens: a stylesheet of your own, loaded after this one, sets them on `:root`.
  `src/styles/tokens.css` says what each is for, and `CONSOLE_TOKENS` lists their names.

  | Family | What it sets |
  |---|---|
  | `--sc-color-*` | the ground and its lines, the text, the accent, the point, the tones, the glass and the sheets |
  | `--sc-series-1` to `--sc-series-6`, `--sc-category-*` | the colours of a chart and of a category |
  | `--sc-field-gradient`, `--sc-glass-*`, `--sc-glow`, `--sc-shadow-*`, `--sc-focus-ring` | the pale field, the frosted panes over it, and what casts light or shade |
  | `--sc-font-*`, `--sc-text-*`, `--sc-weight-*`, `--sc-leading-*`, `--sc-tracking-*`, `--sc-label-*` | the type; the last two are set again for a page in Korean |
  | `--sc-space-1` to `--sc-space-8`, `--sc-radius-*`, `--sc-border`, `--sc-hairline`, `--sc-transition` | the 4px grid, the corners, the lines and the pace |
  | `--sc-width-*`, `--sc-gutter`, `--sc-gutter-wide`, `--sc-column-width`, `--sc-header-height`, `--sc-control-size` | the layout; a console that sets a gutter of its own sets both |
  | `--sc-brand-*` | the lockup beside the name |

  Dark pages set the colour tokens to dark values and `color-scheme: dark`, with a wordmark in a light colour as `config.brand`; flat pages set the glass to none and the field to one colour.
  The blur, the opacities, the z-indexes and the breakpoints are not tokens, by decision.
- **React 19** is a peer dependency; everything else the package needs is its own.

A custom console is a small repository that depends on this package, holds a configuration and a CI job, and builds to static files: the organization's, served by the image from `WEB_ROOT` in place of the default UI, or your own, served by `console serve` on your machine.
Nothing of the server is in the package but the serving of a build, `@skillcdn/console/web`, which the image and the command share.

### A console of your own

A console you build from this package and run for yourself, against your organization's console, with the pages and components of your choosing ([ADR-0014](https://github.com/skillcdn/console/blob/main/docs/adr/cli.md)).
It is a small repository of your own, in the shape of the default console (`apps/console/web` in the console's repository: one page, one script, one build):

```sh
npm install @skillcdn/console react react-dom
npm install --save-dev vite @vitejs/plugin-react typescript
```

```tsx
// src/main.tsx: the composition, with a configuration of your own
import { createConsole } from "@skillcdn/console";
import "@skillcdn/console/console.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("the page has no #root element");
}
createConsole({ title: "Mine" }).mount(container);
```

```ts
// vite.config.ts: while building, the development server sends the API to console serve
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": { target: "http://127.0.0.1:11197", changeOrigin: true } } },
});
```

```sh
console login --url https://console.example      # once: the token an agent of yours would hold serves your console too
console serve                                    # the API alone, at http://127.0.0.1:11197/api/, for the development server
npx vite                                         # your pages, reloading as you build them
npx vite build && console serve dist             # the build served whole, at http://127.0.0.1:11197/
```

The pages run on your token: what you may do on the board, they may do, and no more.
The token never reaches the browser; the command adds it on the way, on the loopback only, and refuses a request from another site's page.
The tokens themselves are made and removed on the organization's console, signed in, and the pages say so there; everything else, configuring included, the pages do on your token as the organization's console does on your session.
Replace a component, pass your own language pack or your own marks, or compose pages of your own from the components and `useConsoleData`: the sections above say what each piece takes.
The organization's plugins need nothing composed: a console built with `createConsole` shows their tabs, pages and widgets as the default console does ([ADR-0054](https://github.com/skillcdn/console/blob/main/docs/adr/plugin-frames.md)).

### Pages of your own

`createConsole({ pages })` adds pages of your own beside the console's, a tab each.
Each is a `CustomPage`: a `key` (what the address says: `/pages/<key>` on the workspace, `/projects/<project>/pages/<key>` on a project), a `label` (one word, or a word by language tag with `en` standing in), a `level` (`workspace`, or `project` for a tab on every project), `wide` for a page that takes the whole window, and `render(context)`.
`customPageHref` names the address and `customPageLabel` the tab's word.
A page that is not among the pages given shows nothing there.

- **What a page is given** is what the default pages get, as `context`:
  the `data` of `useConsoleData` (the workspace, its projects and its people as the board has them, kept current, with the board's actions), the `project` the page is on, the `client` for everything else the API answers,
  the `navigation`, the `search` of its address (the query, `?view=...`, by which a page of several views says which is shown, as every page's address does), the `words` of the language the pages speak, and that `language`'s tag.
  A page acts as whoever the console acts as.
  On a console of your own that is you: `console serve` adds your token on the way and the page never holds it, so a page may do on the board what you may do, and no more.
- **What a page reads from the client by itself** it keeps as the console's own pages do, with `data.actions.keep({ read, take })`: read again after every write the window makes, when the window comes back into view and every half a minute while it is in view (`KEPT_AGAIN_MS`), never two reads at once, and a read that failed tried again, the first as any later one.
  With `again: "told"` and the names that say it changed (`on: ["project:web"]`, `CHANGE_NAMES`), it is read when the console says so in place of every half a minute, within seconds and no more than once in three.
  `failed` is told of every read that failed, for a page to show no more what is refused it.
  `again()` on what it answers is the first read, refused with the failure where it failed, for the page to say; the keeper tries again by itself, so `take` takes away what the page said.
  `stop()` is the page's leaving.
  Where `take` throws, whoever asked with `again()` is refused with what was thrown, and the keeper reads the piece again at its pace.
  A page that shows one of the workspace's lists says so (`data.actions.shows("people")`, until what it answers is called), and the list is read as often meanwhile.
- **What a page may read beside the board,** on a console served by `console serve --records <dir>`, is that directory at `/records/`, a file at a time (`fetch("/records/<file>")`): what a desk keeps.
  What a file says is data, whoever wrote it: bound it, parse it, and show it as text.
- **What a page is built from** is the console's parts.
  `src/styles/README.md` in this package is their catalogue, each part with the component that renders it and what it is for, and "Charts" below has the ones for figures.
  A page places parts and writes no colour, no border and no type of its own, so that it looks as the console does and takes a console's tokens.

### Charts

Figures on a page of your own, or of a plugin, are drawn with the charts: parts of the console's look like any other ([ADR-0123](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)), each a component here, a class of `console.css` and a row of the catalogue (`src/styles/README.md`).
A chart takes its figures as props and nothing from the network, writes what it is given as text, and says what it shows to a reader who cannot see it: the figures stand beside the drawing as words, or under it as a table.

```tsx
import { BarList, Chart, Stat, Stats } from "@skillcdn/console";

<Stats label="Invoices this month">
  <Stat label="Sent" value="473" change={{ words: "+12%", against: "than last month", tone: "good" }} trend={[42, 51, 38, 64]} />
  <Stat label="Disputed" value="27" />
</Stats>
<Chart title="Invoices sent by week" points={["Jan 19", "Jan 26", "Feb 2"]} series={[{ name: "Sent", values: [42, 51, 38] }]} />
<BarList label="Paid to each supplier" ranked rows={[{ label: "Northwind Freight", value: 48200 }]} />
```

Choose by what the figures are, before anything else: one number that matters is a `Stat`; amounts over time are a `Chart`; a ranking or a comparison is a `BarList`; one whole in its parts is a `ShareBar`; what must be read exactly is a `FigureTable`.
One chart has one scale: two measures of different size are two charts, never two axes.

- **`Stats`** (`label`) holds **`Stat`**s, as many across as there is room for.
  A `Stat` is a `label`, a `value` as the page writes it (`"12,480"`, `"3.2%"`), and where given a `change` (`words`, the amount with its sign; `against`, what it is measured against; `tone`, `"good"` or `"bad"` where the page knows which a rise is) and a `trend`, the run it came by, drawn as a sparkline.
- **`Chart`** is amounts over time: `title` (said to a reader who cannot see it;
  the page's heading says it to the others), `points` (the points' names in order, the latest last), `series` (one to a few, each a `name` and its `values`, one a point, nothing where a point has none,
  and a `series` where it wears another colour than its place's: `-1` is the neutral, for what is not known), `kind` (`"columns"`, for amounts counted in each point, or `"line"`, for an amount followed from point to point), `size` (`"short"` in a tile),
  `format` (an amount as words, where the page writes it its own way), `language`, `empty` (what stands in its place where no point has an amount) and `figures` (`"beside"` where the page shows the chart's figures itself, in a `FigureTable`; left out, they stand under the chart as a table only a screen reader is told).
  Every series is measured by the one scale, from zero, in round steps, its marks written short where it reaches ten thousand (`1.5M`); a legend stands over the chart where there are two series or more; the points' names are thinned to as many as fit, fewer in a narrow box, the last always;
  a point shows its name and its figures to the pointer over it at once, in a tooltip of the chart's own that the stylesheet places, with no script and no style on an element ([ADR-0250](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)).
- **`BarList`** is a ranking or a comparison: `label`, `rows` (each a `label`, text or what the page shows for a name, a mark or a badge; a `value`;
  and, where given, `href`, where the label leads, `note`, what stands after it, `words`, the amount the page's way, `series`, another of the six colours, and `id`, which tells the row apart where its label is not text or two rows have one), `whole` (what a full bar stands for; the largest amount where left out), `ranked` (numbered for a reader, where the order says something) and `language`.
- **`ShareBar`** is one whole in its parts: `label`, `parts` (each a `name`, a `value` and, where given, `words`) and `language`.
  Each part's amount and share stand under the bar.
  Six parts are told apart: fold the rest into one before passing them.
- **`Sparkline`** is the run of a figure with no axis: `values`, `label` (what it shows; left out, it is an ornament beside words that say it) and `series`.
- **`Legend`** is the key by itself, where a page composes a chart of its own: `items` (each a `name` and, where given, `words` and `series`), `mark` (`"box"` or `"line"`) and `label`.
- **`FigureTable`** is rows by columns: `caption` (shown with `captionShown`), `columns` (the heads, the first the head of the rows' names), `rows` (each a `label`, text or what the page shows for a name, its `values`, a number written as the language writes it and words as they are, and an `id` as a bar's row has), `foot` (what the rows come to) and `language`.
- **The colours** are six, `--sc-series-1` to `--sc-series-6`, which the classes `sc-series-1` to `sc-series-6` draw in (`seriesClass(index)` names one, from nought): blue, coral, raspberry, teal, violet, green, the coral second so that a chart of two series shows two that stand well apart, to full colour vision and to a reader who does not tell red from green.
  Any two of them are told apart, also by a reader who does not tell red from green, and each stands out on a light ground and on a dark one, so a console re-skinned by its tokens keeps them or sets six of its own that pass the same checks ([ADR-0134](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)).
  The checks: any two stand 15 or more apart to full colour vision and 8 or more under protanopia and deuteranopia (the distance in OKLab times a hundred, by the simulation of Machado and others, 2009, at its full severity), the first two 30 and 20;
  each is 3:1 or better against the console's light grounds and a dark one; and none is a colour the console means something by, its accent, its point or a tone.
  What is past the sixth wears the neutral, `sc-series-rest`.
  A series is its colour wherever it is shown; words never wear one.
- **The measures** are `@skillcdn/console/charts`, with no dependency, for a bundle that draws the parts itself, a plugin's plain one say:
  `chartLayout(points, series)` (the scale, where each mark of it and zero stand, and where each amount stands, each a share of a hundred), `chartScale`, `columnOf`, `barLengths`, `shareParts`, `sparkPoints`, `labelStep` and `labelledPoints`, `seriesClass`, and `chartMeasure`, a share as an attribute says it (`"62.5%"`).
  A measure is an attribute of an SVG and never a style, so a chart is as wide as the box the stylesheet gives it, and is drawn the same in a plugin's frame, whose policy refuses a `style` attribute.
  The components lean on React and these alone: a bundle that takes `Chart` from this package takes a few kilobytes and not the console.

### Icons

One pack for every page ([ADR-0142](https://github.com/skillcdn/console/blob/main/docs/adr/look.md)): glyphs drawn on a grid of twenty with one stroke, in the colour of the text they stand in.
`/parts#icon` of `pnpm dev` shows them all under their names.

```tsx
import { Icon, IconPicker } from "@skillcdn/console";

<Icon name="calendar" />                       // beside words: hidden from a screen reader
<Icon name="lock" size="sm" label="Private" /> // alone: a picture with a name
<IconPicker value={glyph} label="Icon" onChange={setGlyph} />
```

- **`Icon`** takes a `name` of the pack (`IconName`; `ICON_NAMES` lists them, `isIconName` checks one that came from elsewhere) and a `size`: `xs` a caret beside a word, `sm` in a line of text, `md` by itself, `lg` in an empty state or on a card.
  It is drawn as elements from the pack's data, and a name the pack lacks draws an empty box.
  An icon stands beside the words of a button, and seldom for them.
  A glyph may have one part tinted in the accent under its lines; the tint goes away at `xs`, on a filled button, on a project's mark and in a place of a tone of its own (a danger button, a callout or a badge of a tone), and `className="sc-icon-plain"` takes it away anywhere else, in a line of text say.
- **`IconPicker`** is the field that chooses one, or none: the pack under it in its groups (`ICON_GROUP_LIST`), found by a glyph's name or by the words the reader's language pack gives it (`findIcons`), worked whole with the keys.
  A project's settings choose the mark's icon with it.
- **Without React**, `@skillcdn/console/icons` has the same pack with no dependency: `iconElement("calendar", { size: "sm" })` makes the element for a plugin's plain bundle or a prototype, and `GLYPHS` is the data, each glyph its shapes as an element's name with its measures, and `"tint"` in a third place where the shape is the tinted part, filled and never stroked.
  The classes (`sc-icon`, `sc-icon-sm`) are in `console.css`, which a plugin's frame already has; without it the element still draws at twenty pixels in the text's colour.
- **A glyph is added or redrawn** as a file under `icons/` in the console's repository, which `pnpm icons` writes into the package; its README there has the grid's rules.
  A name stays what it shows once it is published.

### A desk's pages

A desk's pages are a console of your own with pages of its member's own ([ADR-0116](https://github.com/skillcdn/console/blob/main/docs/adr/desks.md), [ADR-0122](https://github.com/skillcdn/console/blob/main/docs/adr/desks.md)).
The package ships their shell, `template/desk-web`, which `console desk --web` writes into a desk's `web/`: the files of a console of your own with one page of the member's own and nothing on it yet (`src/page.tsx`, at `/pages/mine`, which `/` opens on), `src/main.tsx`, which lists the pages, a `package.json` and five lines on how it is run.
The page's comments say what a page is given, may read and is built from; what it comes to show is whatever its member asks for.
Two words in the shell are filled by whatever writes it: `__VERSION__` in `package.json`, the package's version, for the dependency; and `__TITLE__` in `index.html` and in the README's heading, what the page is called until the server answers, as text.

```sh
npm install && npm run build                      # in the desk's web/; quiet where it went well, the pages in dist/
console serve dist --records ../records           # the pages at http://127.0.0.1:11197/, the desk's records at /records/
```

What follows is ready, for a member who wants exactly that.
Nothing of it is mounted by the shell; each is added by a line.

- **`deskPage()`** is a page of its own: `pages: [page, deskPage()]` adds it at `/pages/desk` (`DESK_PAGE_KEY`; `deskPage({ key })` names another address, and `deskPage({ records })` another reader of the records).
  It has four views, with `DeskViews` their tabs: the desk's collections, and the member's work on the board as it stands, in figures and in its archive.
  `DeskPage` is its component, and `deskViewOf` and `deskHref` the address of a view.
- **The collections** are one shape a desk may keep ([ADR-0117](https://github.com/skillcdn/console/blob/main/docs/adr/desks.md), [docs/specs/records.md](https://github.com/skillcdn/console/blob/main/docs/specs/records.md)):
  sets of things made, with where each was used and how it did by day, as files under `records/`, read again each time a view is come to.
  `DeskRecords` reads them and composes `DeskCollections` (the collections, each with its items counted by status and the day the last was made), `DeskCollectionView` (a collection's items narrowed by status, as cards where any has a preview and as rows where none has), `DeskItemView` (an item with its preview and its note, how it did as figures with the run each metric came by, where it was used,
  its files each shown in place by the kind the server says it is, a picture, a film and a sound with the browser's own controls and a PDF in a frame where its answer lets it be framed, or handed over as a download, and last its figures by day in a table;
  beside them its fields and its links, and the task it names where it names one) and `DeskCollectionResults` (each metric and each ratio in all, as figures with the run each metric came by; then one metric, the one the person picks: by week as one chart, columns for what is counted and a line for a share, and the items that did best by it, as bars;
  where the collection has no figure yet, what would fill the view), with `DeskRecordProblems` for a file that is wrong, `DeskNoRecords` where none are served, `DeskRecordsUnread` where a read of them failed, which is neither and has the way to read again (`onAgain`), and `DeskRecordCrumbs` for the way down.
  What reads them is `readDeskRecords`, `readCollection` and `probeFile` over a `RecordsReader` (the page's own `fetch` at `RECORDS_BASE` where none is given);
  `previewSrc`, `fileSrc` and `httpsLink` are what a page may take from a record, `fieldsOf` an item's fields by their kinds, `resultsOf`, `bestItems` and `itemResults` the figures, and `recordsAddressOf` and `recordsQuery` the address of a place in the view.
  What a record says was written by an agent: every file is bounded and parsed with the format's schemas, what does not parse is named in a line, as a `RecordProblem`, and the rest is shown, every word is text, a link is followed only as https and opens apart, a file is read only from under its collection's `files/`, and nothing an agent wrote is ever shown as a page.
- **The board's views** are components that take their data as props: `DeskStanding` (the decisions that wait, the open runs, then the open tasks by state), `DeskFiguresView` (how many tasks were done and how the runs ended, as figures;
  what was done by week, as columns; and what was done by project and by category, as bars; where nothing was closed in the weeks, what would be counted) and `DeskArchive` (the closed tasks and the ended runs, found by words, a page at a time).
  `DeskPage` reads for them through the client, as the member, a page of each project at a time, in the brief form of the lists (`taskBriefs` and `runBriefs` of a project's client: the tasks without their bodies, the runs without their reports, which no view shows):
  `readOpenRuns` and `readHistory` (bounded by `DESK_PROJECTS`, `DESK_TASKS` and `DESK_RUNS`; `withHistory` joins the next page), `standingOf` and `figuresOf` (`DESK_WEEKS` weeks, as the workspace begins a week).
  The runs it asks for are the member's (`person`), and never `mine`: with a token that is the runs begun with that token, which a person who signs their command in again would lose.
  The figures and the archive say where there was more than they read; what stands now shows every open run of the member's.
- **The ready views are an example** of a page of figures built from the parts, laid out as [Charts](#charts) are meant: the few numbers that matter first (`Stats`), then one chart, then what breaks them down (`BarList`).
  No figure stands twice at one level: a chart's own figures are its table for a reader who cannot see it, and a `FigureTable` is for figures no chart beside it shows, an item's days say.
  Where there is nothing yet a view says what would fill it (`EmptyState`) and draws no empty axis.

A page of the member's own over the collections needs the readers and no more.
`readDeskRecords({ fetch })` answers `{ kind: "none" }` where no records are served, and otherwise `{ kind: "read", indexed, collections, problems }`, a collection each with its key, its own file and its items counted by status.
A file that could not be read is not a file that holds nothing: `indexed` is `false` where the index could not be read as one, and a collection's `itemsRead` where its items could not, and `DeskCollections` (`indexed`) and `DeskCollectionView` (`itemsRead`) then say so in the list's place, never that there is none.
`readCollection({ fetch }, key)` answers a `CollectionRecords`, `{ key, found, collection, items, itemsRead, uses, metrics, problems }`: the collection's own file (`RecordsCollection`), or nothing where it is missing; the items (`RecordsItem`), the last made first;
the uses (`RecordsUse`), the last first; the rows of figures (`RecordsMetricRow`); each with the fields [the form](https://github.com/skillcdn/console/blob/main/docs/specs/records.md) writes, and no others; and `found`, whether anything was there.
`CollectionRecords` and `RecordProblem` are types of `@skillcdn/console`, the four of the form of `@skillcdn/console/api`, and the function of a page is given a `CustomPageContext` ("Pages of your own"): with those names a page is typed without a look into the package's declarations.
With `{ items: true }` as its fourth argument it reads the items alone.
`problems` is what `DeskRecordProblems` takes (`problems`); `DeskNoRecords` takes nothing, `EmptyState` a `title` and a `body`, `Spinner` a `label`.
`DeskRecords`, the ready view of the collections, takes what a page is given and no more: `search` (the query of the page's address), `href` (the page's own address, `customPageHref(key)`), `navigation`, and `taskHref` (where a task of the board is: the package's `taskHref`); `reader` and `weekStart` where the page has its own.

Every one of them is built from the parts of `console.css` and nothing else.
On the organization's console, `DeskWords` is the block of the Agents page that says what to tell an agent for a desk; it takes the console's origin.

### The skills, for an agent

What an agent reads to work the board, to plan and set it up, to build a console, to write a plugin, to try a console on one computer, to deploy one, to run an agent account,
to keep a desk or to keep an organization's pack is in the console's repository as skills in the SkillCDN Format ([ADR-0015](https://github.com/skillcdn/console/blob/main/docs/adr/skills.md)), served by SkillCDN at `skillcdn.ai/gh/skillcdn/console` with the architecture,
the decisions and the specifications, and shipped in this package:
`skills/working-the-board/SKILL.md`, `skills/planning-the-board/SKILL.md`, `skills/building-a-console/SKILL.md`, `skills/building-a-plugin/SKILL.md`, `skills/deploying-a-console/SKILL.md`, `skills/running-an-agent/SKILL.md`, `skills/keeping-a-desk/SKILL.md`, `skills/keeping-the-pack/SKILL.md` and `skills/trying-a-console/SKILL.md`, each with its references,
the deploying skill with its scripts, their manifest `SKILLCDN.md` with the rules they share, the specifications they point to under `docs/specs/` (`rest.md`, `cli.md`, `plugins.md`, `runner.md`, `records.md`), and the sources under `src/` without the tests, so that `npm install` brings what an agent needs to read, at the version installed.
Point an agent at them in `node_modules/@skillcdn/console/`, or copy a skill's folder into the agent's own skills.
A project of a console may name that address as its skills address, and an organization's own skill for its console adds its rules and links these.
The skills are maps: what they name, this README, the types and the specifications say in full.

## Rules

The rules for changing this package are in [`AGENTS.md`](https://github.com/skillcdn/console/blob/main/packages/console/AGENTS.md), in the console's repository.
