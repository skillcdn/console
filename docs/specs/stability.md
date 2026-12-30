# Spec: what a release keeps

- Status: **In force from 0.9.0**, the first beta release, for every release whose major is 0.
- Decided in [ADR-0339](../adr/repository.md), on the version of [ADR-0034](../adr/repository.md) and the rule of [ADR-0038](../adr/cli.md).
  Held by the tests and the checks named under [how it is held](#how-it-is-held).

The console is in beta.
To whoever works a board with the command, runs an agent account, writes a plugin, calls the API or runs an installation, that means three things:

1. Moving to the next release breaks nothing they use, but for what a line's first release takes away as announced, and [what cannot wait](#changing-something-covered).
2. What is going to change is said a release ahead, and the way it was keeps working meanwhile.
3. An installation that moved to a release can move back to the one it ran before.

This page says what that covers, how something covered is changed, and what stays free to change.
Version 1.0.0 comes when the console adopts SkillCDN's, since the line of a version is SkillCDN's; this page then says what holds across a major.

## What a version number says

A version is SkillCDN's line, its major and minor, with a patch of the console's own ([ADR-0034](../adr/repository.md)): `0.9.4` is the fifth release of the console on SkillCDN 0.9.
The package on npm and the image are released together, at that one version.
There is no pre-release suffix: `0.9.0` is a beta release, and `latest`, on npm and on the image, names the newest one.

| Step | Example | What it may do to something covered |
|---|---|---|
| A patch | `0.9.1` to `0.9.2` | Nothing, but for [the two things that come sooner](#changing-something-covered). It mends and it adds. |
| A line's first release | `0.9.6` to `0.10.0` | It may take away what a release of the line before announced ([changing something covered](#changing-something-covered)), and nothing else but for the same two. |

A line begins when the console adopts SkillCDN's next one, and what SkillCDN itself keeps from one release to the next is [its own promise](https://github.com/skillcdn/skillcdn/blob/main/docs/specs/stability.md).

An addition is never a change in this sense, and each part below says what counts as one.
So a program is written to pass over what it does not know: a field of an answer, a key of a file, a line printed for a reader.

## What is covered

### The REST API

Under `/api/v1`, of [the REST API](rest.md): the routes and their methods, the parameters and what they mean, the fields of a request and of an answer with their types, and the status and the `code` of a refusal.
A new route, a new field of a request that may be left out, a new field of an answer and a code for a condition that did not exist are additions.
A field of an answer that takes one of a few words keeps to those words, and a field of a request keeps taking what it took: a word more in the first and a narrower bound on the second are changes, since the other side reads and writes by the schemas of its own release.

### The `console` command

Of [the command](cli.md): its commands and their forms, the options and what they mean, the exit codes, the variables it reads (`CONSOLE_URL`, `CONSOLE_TOKEN`, `CONSOLE_PROJECT`, and a runner's `CONSOLE_DEFAULT_URL` and `CONSOLE_DEFAULT_ACCOUNT`), and what `--json` prints: the console's answer, or an answer the command puts together of several, kept alike.
The files it keeps are read by every later release as an earlier one wrote them: the logins in `skillcdn-console/credentials.json` under the configuration directory, and a directory's `.skillcdn-console.json` ([signing in](cli/signing-in.md)).
A new command, a new form and a new option are additions.

What is printed for a reader is not covered: the words of a listing, of a page of help and of a refusal, and every line on standard error.
A program reads `--json` and the exit code, never the words.

### An agent account's machine

Of [the runner](runner.md), so that an account set up on a release is run by the next ([ADR-0220](../adr/runner.md)):

- The keys of an agent account's settings and of a desk's `runner.json`, and the words each takes ([the settings](runner/settings.md), [runner.json](runner/runner-json.md)), and the modules those keys name: the drivers, the wake sources and the services the package ships.
  A new key that may be left out and a new module are additions.
  Two drivers stand outside this in 0.9, `codex-cloud` and `claude-cloud`, which are new: what `cloud`, the setting they alone read, takes under each of its keys, how they call the product and what they record may change in any release.
  Their names are kept, and the names of those keys.
- What a runner left on its machine is where the next release goes on from: the sign-in, the desk with its files, its state and what it had not sent yet.
- The service a setup wrote keeps starting the runner across an update ([ADR-0101](../adr/runner.md)), with what it was written to set, `CONSOLE_RUNNER_KEEPER` among it.
- The names of the console's own skills, which a desk's instructions and the help name.

What a session is handed in words is not covered: its first words, the text of a wake, the instructions a new desk is written with, what a skill says.
What a release asks an account set up before to do itself stands in the changelog behind `Agent accounts:`, and its runner hands it those words after the update ([versions](versions.md#the-changelogs-marks)).

### Plugins

Of [the contract of a plugin](plugins.md): the keys of the manifest `console-plugin.json`, the capabilities, the `pluginApi` a console serves, what `definePlugin` takes and the `ctx` a call is handed, what a frame may ask of the page over the bridge, the codes a call is refused with, and the `console-plugin` command.
A new key that may be left out, a new capability, a new member of `ctx` and a new method of the bridge are additions.

A plugin runs on the consoles its manifest's `console` range admits, and a console leaves off a plugin whose range does not admit it.
`console-plugin init` writes that range to the end of the line the plugin is written on.
So within a line a plugin that ran keeps running, and for the next line its author tries it against what that line's first release took away and publishes it with the range raised ([authoring](plugins/authoring.md)).

How a plugin's page looks is not covered: its frame is handed the console's stylesheet as the console has it, whose parts change with the pages.
So a plugin built on an earlier release keeps working, and may lose some of its look until it is built again on the release it runs on.

### An installation

Of [the contract for its operator](../../deploy/README.md):

- The names and the meanings of the environment variables.
  A new variable has a default under which the installation behaves as it did, and one that is there keeps what it stands for where it is left out, but for [the numbers that are tuned](#what-is-not-covered).
- The settings an installation starts with: no later release asks for one more.
- The roles of the image (`api`, `worker`, `migrate`, `verify`, `admin`), the words a role takes after it (`admin grant`, `migrate reseal`), what each exits with, and the routes `GET /healthz` and `GET /readyz`.
  Of the role `runner` the name alone, as said under [what is not covered](#what-is-not-covered).
- The address an operator registers at the provider people sign in with: `/auth/gh/callback` and `/auth/google/callback`.
- What an installation made with [the compose file](../../deploy/compose.yaml) goes by: the names of its project, its volume and its database, the major of PostgreSQL that wrote the volume, the address it answers at on its machine, and where its settings and its packs are read.
- **Moving up.**
  An installation at any release since 0.9.0 moves to a later one by running `migrate` of the new release and then its roles.
  Lines are taken one by one, so that what one took away is dealt with before the next takes more ([versions](versions.md#to-the-next-line)).
  One that passes over a line all the same reads what the releases of both mark `Breaking:`: what the line between announced is gone in the next.
- **Moving back.**
  An installation that moved up runs the release it ran before, 0.9.0 or later and of the same line or of the line before, on the database as it now is: a migration adds, and never takes away what such a release uses.
  What the later release wrote and the earlier one does not know is left as it is.
  Nothing is promised of going back to a release before 0.9.0.
- **Leaving and joining.**
  Where an installation holds several workspaces, a console of its own is taken in as one of them with everything it held, and one is copied out and runs as a console of its own, on the release it ran on or a later one, with everything it held: [Moving a console](../../deploy/moving.md) is the procedure, and says what a copy does not hold.
- What an installation holds stays, for as long as its settings keep it: its people with their tokens and sessions, the projects and what is on their boards, the documents and the files, the agent accounts with their secrets and their transcripts, and what its plugins keep.

[Upgrading an installation](../../deploy/upgrading.md) is the procedure, with the backup that comes first.
A plugin in the image is its author's: whether the plugin of before reads what a later one wrote is the plugin's to say.

### The command and the console together

From 0.9.0 a command and a console go together where their lines are the same or next to each other ([versions](versions.md#the-line-and-the-floors)).
So the console of an installation moves to the next line, and back, while the commands on its people's and its agent accounts' machines stay where they are, and each of those follows when it does.
A major is a boundary: a console of 1.0 takes no command of 0.x and a command of 1.0 works with no console of 0.x, so that move is made in one sitting, as the one to 0.9.0 is.
Through the patches of a line a command that the console answered is answered by the next release, and a command goes on working with the consoles it worked with.
A line's first release may ask for a newer command of the line before, no newer than the release that announced what the line takes away; a command older than that is refused with the line that updates it, and a runner that installs its own updates does.

## Changing something covered

Something covered is taken away, renamed or given another meaning in three steps.

1. **A release announces it.**
   Its changelog entry begins with `Deprecated:` and says what goes, what takes its place and in which release it goes; the page that describes the thing says the same where it describes it.
   Where the thing can say so itself it does: the command on standard error, a role in its log at start.
2. **Both ways work** in that release and in every later release of its line.
3. **A line's first release takes it away**, the next one at the earliest.
   Its changelog entry begins with `Breaking:` and says what to do.

Two things come sooner than that.

- **The mend of a fault** through which someone could read or do what was not theirs to, or could keep an installation from serving, is released at once, in a patch where that is the next release.
  Its changelog entry begins with `Security:` and says what is different for someone who relied on how it was.
- **What is forced from outside**: a git host, a messenger or an agent's product that ends what the console used of it.
  It is announced as soon as it is known, and the entry of the release that follows it begins with `Forced:`.

## What is not covered

- The words written for a model or for a person, as said above: what the command prints for a reader, what a session is handed, what a skill says, the text of a notification.
- The pages of the default UI: how they look, what they say, and their addresses.
  A page that a specification or a skill sends a person to by its address keeps that address, or the address of before leads on to it.
- The numbers a deployment sets or that are tuned from release to release: how many a page lists, how long something is kept, how large a file may be, how often a client may ask.
  A bound that a schema puts on a field of a request is part of the REST API: it is widened, never narrowed.
- What the package exports to a program that imports it.
  Two parts are kept as the things they are the code of: the schemas, the routes and the client of `@skillcdn/console/api`, kept as the REST API is, and `@skillcdn/console/plugin` with the entry points under it, kept as the contract of a plugin is.
  Everything else changes with the pages and the runner in any release: the components and `createConsole`, the language packs, the charts and the icons, the classes of the stylesheet, what `runCli` is handed, and the runner's modules.
  A console of one's own names the version it is built on exactly, and moves to the next with the changelog open.
- An agent account at the console, `runs: hosted`: the role `runner` keeps its name, and what it does and what it asks of an installation may change in a patch, with the products it hands messages to ([runner/at-the-console.md](runner/at-the-console.md)).
- The tables of the database, the layout of the bucket and whatever else an installation keeps for itself: they are reached through the API and the roles.
- The routes under `/front/v1` and `/operator/v1` at the front door of a deployment that holds several workspaces, with the pages there, `@skillcdn/console/front-door` and `/front-door/api`: they are the deployment's own pages', served by the same image, and change with them.
  A script of the operator's uses the words of the image's role `admin`.
- How a deployment is run.
  This page is about the software; whoever operates a console says what they promise of theirs.

## How it is held

- **The names** a program, an agent account, a plugin and an operator go by are written down, one a line, in `surface/` of the workspace that declares them.
  `packages/console/surface/` holds the commands with their forms, options and exit codes, the keys of each answer of `--json` the command puts together, the variables the command and the runner read, an agent account's settings and the keys of `runner.json`, with the modules and the skills;
  and of a plugin the manifest, the capabilities, the parts of its server module with the keys within each, the members of `ctx`, what its frame asks over the bridge and the messages each way with their members, and the refusals, with every name the entry points for `/api` and `/plugin` export.
  `apps/console/surface/` holds the routes of the API with what each reads of its query, the parts it reads of a form and the events its stream tells, the refusals each with its status, where a provider sends a person back to,
  and of the image the roles with their words, the exit codes, the variables with what each stands for where it is left out, and the settings it starts with.
  Beside a key stand the kind of its value, the words it takes and its bounds, where a schema or a type says them; a type whose kind has no word there fails the test, and what has none beside it may be anything.
  A test prints each from what the code declares and fails where the two differ; `pnpm surface:write` writes the records again.
- **What an installation was made with** and nothing declares is held by a test beside the image's record, which fails with what an installation would lose.
  It reads of `compose.yaml` the project's name, the database's volume with all that stands under it, the user, the database and the directory they were made in, the paths and the port bound from outside, and the services by the names the scripts and the pages beside it ask for.
  Every variable the image reads is there as well, with what it stands for where it is left out, as one that stands for nothing, or as a number a release tunes.
  The record says the first two, `left out = "info"` and `left out = nothing`, so one that stood for nothing cannot come to stand for something, or be called a tuned number, without a line of it gone.
- **What was released is held to.**
  The step that versions a release writes the records and the two floors as they stand into `scripts/surface-baseline.json`, once a version, and from then on `pnpm check` refuses a line that release was made with and a record no longer holds,
  whoever wrote the record again ([ADR-0342](../adr/repository.md)).
  The same goes for a new line that asks for more than was asked, a key that must be there now or a bound where there was none, and for one that says what stands where something was left out and stood for nothing: whoever left it out has now what they never asked for.
- **What goes is named, line by line.**
  `scripts/taken-away.json` holds each line that goes under the pending changeset it goes with, which begins `Breaking:`, `Security:` or `Forced:`; the mark alone lets nothing go.
  `pnpm check` refuses a line gone that is not named, one named that is still there, and a changeset named that is not pending or has no such mark; where it passes it prints what goes.
  The step that versions the release empties the list.
  A bound that is wider passes, and what takes all it took in another form is said so in `scripts/surface-widened.json`, with a sentence of why that a person reads.
  0.9.0 is the first release so written down: before it there is none to hold anything to, and nothing is refused.
- **What passes over the REST API** is every schema of the package, held to a snapshot both ways: what a side of an earlier release could no longer read or send fails `pnpm check` ([versions](versions.md#the-contract-held-to-a-snapshot)).
  So does what a request may say now and a console of an earlier release refuses, a key of an object that refuses the ones it does not know among it, unless it is written down that only a console that takes it is sent it.
  What `cloud` takes, of the two new drivers, is left out of both.
  What goes of it is named in `scripts/taken-away.json` as a line of a record is.
  The step that versions a release takes the snapshot, and nobody by hand once 0.9.0 is out.
- **The steps above** are held by `pnpm check` ([ADR-0341](../adr/repository.md)): a changeset that begins `Breaking:` is refused in a patch, and a line begins only in the change that adopts SkillCDN's next one, none skipped.
  From the release after 0.9.0 on such an entry names the release that announced it (`Announced in 0.9.4.`), one of the line before under which the changelog holds an entry that begins `Deprecated:`.
- **The floors** of the command and the console stand where the last release had them, but for a line's first release: the rule of two lines raises them there to the first version of the line before, with no mark.
  Further one is raised only by a pending entry with its mark that names the floor and its new value (`The oldest command is 0.9.5.`), and by a line's first release no further than the release that announced what that entry takes away.
  An entry that names a value the floor does not stand at is refused.
- **A migration only adds.**
  `pnpm check` passes the statements it knows to only add and refuses every other one, unless a comment above the statement answers for it; what takes something away comes only with the first release of a line ([ADR-0344](../adr/deploy.md)).
- **A move between releases is tried on every change.**
  CI moves an installation of the release before, with work in it, up to the image of the change: the image's `migrate` must leave every row the database held, with its value in every column both schemas have, and a difference fails unless the test answers for it by table and column.
  Where that release is 0.9.0 or later it is run again on the migrated database, which is the way back, its own `migrate` held to the same: it makes, changes and takes away the plain things of a board, and each write is answered as before the move ([ADR-0344](../adr/deploy.md)).
  What it writes and what it does not, a file on a page or a plugin's secret say, stands at the head of [`test-installation.mjs`](../../deploy/test-installation.mjs); for the rest there is the check of the migrations alone.
- **A restore never costs the live board.**
  CI runs `restore.sh` against an installation where it must refuse, stops it after every step that changes something, and undoes it, and asks the database each time which board is live and that the other is there ([ADR-0345](../adr/deploy.md)).
- **The install script moves an installation within its line.**
  `pnpm check` runs `install.sh` between invented releases: `--update` takes the newest release of the line the installation is on, and neither a newer line nor a release before the one that runs is taken unless it is named ([ADR-0345](../adr/deploy.md)).
- **A release is published** only from a commit whose checks passed: the release workflow waits for them before it packs ([ADR-0343](../adr/deploy.md)).

What no check reads, whoever reviews the change does:

- **What a name means.**
  A record holds that an option is there; that it still does what it did is held by the tests of the thing, where they say it.
- **What a mark speaks of.**
  That the entry of a changeset is about the lines named under it, and that its announcement was about the same thing, no check can tell.
- **What a call on `ctx` takes and answers**, and what a key of an answer the command puts together holds: a record says that they are there, and the compiler what they are in this release alone.
- **What a schema refuses by a function of its own**, two fields that exclude each other say: no record and no snapshot holds it, only the tests of that schema.
- **What a newer command says to an older console.**
  That it sends a new word of a request only to a console that takes it is a sentence somebody wrote; of a new word in a query there is not even that,
  nor of a new route or a new field that it relies on, which a console of before does not know or passes over.
- **What an earlier release left on a machine**: the command's files, a runner's state, the service a setup wrote.
  The tests write them as the code does now, and in the older forms somebody wrote down; no file that a release wrote is kept to be read again.
- **A page's address** that a specification or a skill sends a person to: nothing fails where a page moves and its old address leads nowhere.

## Where it is said, and where to ask

- **What changed** in a release, for the package and the image alike, is in [the changelog](https://github.com/skillcdn/console/blob/main/packages/console/CHANGELOG.md), which the package carries, newest first: every entry that takes something away begins with `Breaking:`, or with `Security:` or `Forced:` where it could not wait, and every announcement of one with `Deprecated:`.
- **Fixes** go into the newest release, and an installation gets them by moving to it.
  No older release is mended.
- **A question** about using the console is asked in the help channels of [the community's chat](https://discord.gg/uJ5BQ89pqD) or by mail to [hi@skillcdn.ai](mailto:hi@skillcdn.ai), in English or in Korean.
- **A defect** is reported as [an issue](https://github.com/skillcdn/console/issues), and anything that touches security privately, as [SECURITY.md](../../SECURITY.md) says.
  [SUPPORT.md](../../SUPPORT.md), at the repository's root, says what to bring.
