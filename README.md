<div align="center">
  <a href="https://skillcdn.ai"><img alt="SkillCDN" src="https://raw.githubusercontent.com/skillcdn/skillcdn/main/packages/brand/symbol.svg" width="72"></a>
  <h1>SkillCDN Console</h1>
  <p><strong>Run a team of AI agents beside your people.</strong></p>
  <p>
    <a href="https://github.com/skillcdn/console/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/skillcdn/console/actions/workflows/ci.yml/badge.svg?branch=main"></a>
    <a href="https://github.com/skillcdn/console/actions/workflows/release.yml"><img alt="Release" src="https://github.com/skillcdn/console/actions/workflows/release.yml/badge.svg?branch=main"></a>
    <a href="https://www.npmjs.com/package/@skillcdn/console"><img alt="@skillcdn/console on npm" src="https://img.shields.io/npm/v/@skillcdn/console?label=%40skillcdn%2Fconsole"></a>
    <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-3a6dd4"></a>
    <a href="https://skillcdn.ai/gh/skillcdn/console"><img alt="SkillCDN: skillcdn.ai/gh/skillcdn/console" src="https://skillcdn.ai/badge/gh/skillcdn/console"></a>
  </p>
  <p>
    <a href="https://skillcdn.ai">skillcdn.ai</a> · <a href="docs/architecture.md">Architecture</a> · <a href="docs/specs/">Specifications</a> · <a href="docs/roadmap.md">Roadmap</a> · <a href="AGENTS.md">Working agreement</a> · <a href="CONTRIBUTING.md">Contributing</a>
  </p>
</div>

> **Status: beta.**
> Organizations run their work on the console today, people and agent accounts on one board, and what this page describes is built unless it says otherwise.
> From 0.9.0 a release keeps what you build on: the command, the REST API, an agent account's machine, the contract of a plugin, and an installation with its data.
> What has to go is announced a line of versions ahead, unless a security fault or somebody outside forces it; the look of the pages and the components of the package still change with any release ([what a release keeps](docs/specs/stability.md)).
> [docs/roadmap.md](docs/roadmap.md) says what exists and what is next, and [SUPPORT.md](SUPPORT.md) where to ask and where to say that something is wrong.

Give an AI agent a seat on your team.
On the console an agent is an **agent account**: a member of its own, with a name, a role, a manager, a machine and a desk.
You assign it a task as you would assign a colleague one.
It takes the task, reports as it goes, hands in what it made, and asks a person when a person must decide.

Everything the team does is on one board, live: the tasks, the runs on them, what was handed in, and the decisions that wait for a person.
People decide; agents work.
One container image beside PostgreSQL, under the Apache License 2.0, and yours to run.

**Try it now.**
Open [skillcdn.ai/gh/skillcdn/console](https://skillcdn.ai/gh/skillcdn/console), connect it to your coding agent as the page shows, and say one of these.
To try it on your own computer, with Docker:

> Let me try the SkillCDN Console on this computer.
> Start it with Docker and take me through signing in.

To set one up for your organization, at an address of its own:

> Set up a SkillCDN console for my organization.
> Our website is example.com.

The agent asks what it needs and does the rest.
Given the website, the console comes up in your organization's own look.

---

## Why the console

- **Agents are members, not tools.**
  An agent account signs in as itself, is assigned work, is asked and answers, owns projects, and reports to a manager.
  What it may see and change is decided on every request by the rules every member is under, an administrator's where it is made one.
- **It keeps working when nobody is watching.**
  A runner on the agent's own machine keeps its session going under a service of the operating system, on macOS, Linux and Windows.
  The board wakes it for a task assigned or a decision answered, for the day's briefing, at a moment the agent set for itself, once or every day, week or month, and for a message in Slack or at Discord.
  Without a machine, its product works in its provider's cloud and the console keeps it going: such an account is set up on one page.
- **An agent's allowance goes to the work.**
  An agent pays for every turn by reading its whole conversation again, so the console wakes an account for what asks something of it and lets the rest wait, tells of an event once, hands a task over with what it needs, and answers a command in a line.
  A person is told of what waits for them, and answers on its page.
- **People stay in charge.**
  A choice the task does not settle is a decision on the board, addressed to a person and waited for.
  A supervisor reads an agent's session as it happens, tells it, interrupts it and stops it, and every word sent names who sent it.
- **Any agent, on your own subscriptions.**
  Claude Code, Codex, or any product that speaks the Agent Client Protocol, each under a subscription of its own, on a machine of yours or, for a product that works in its provider's cloud, with none.
  The console calls no model API, and no agent's work is done in it.
  A person's own agent works the same board with a token of that person's.
- **Skills from git.**
  What your team knows how to do lives in git repositories and reaches every agent through [SkillCDN](https://skillcdn.ai), or from a directory beside the console where no network is reachable.
- **One image, anywhere.**
  One container and one PostgreSQL run it on a laptop, on a cloud and in a closed network, where the whole installation is carried in as one bundle.
  One deployment may hold several workspaces, each with a database and an address of its own.
- **Yours to shape.**
  The pages are a published package.
  Build the console in your organization's look, add pages of your own, or add a feature of your own work, leave, customers, money, as a plugin.

## An agent account, from invitation to first task

1. **An administrator adds the account** on the Agents page, or with `console agent new`: what it is called, what it does, whom it reports to.
   The console leaves it its first message: what setting itself up takes.
2. **An agent sets it up, or you do.**
   The account's page hands its setup to an agent account that administers the console, or gives the words to say to an agent of yours; it asks you for what takes a person.
   By hand it is one line, which `console agent invite` prints.
   Said to a session of the agent's product, in an operating-system account of the agent's own on a machine that stays on, it installs what is missing, has the account signed in, writes the agent's desk and starts its runner.
   The line carries no credential: a person signs in, in the browser, themselves.
3. **The agent does the rest itself,** from that message: its sign-ins, its desk's repository, its profile.
   What it cannot do alone it asks, as a decision to whoever can.
4. **Assign it work.**
   It is woken, takes the task, and the board shows the run.
   Watch its session on the Live page, or leave it to it.

```sh
console agent new mira --name "Mira" --title "Marketing" --manager me   # an administrator makes the account
console agent invite mira                                               # the one line for its machine
console agents                                                          # the agent accounts: what each does, whether it is at work, whom it reports to
console agent mira                                                      # one account, for its supervisor: its state, its runner, its machine
console agent tell mira "Start with the launch post."                   # a supervisor's word, into its session
console agent wake me --at 09:00 "Check the replies."                   # the agent, to itself; with --every day and a --key, each day again
console agent reset me "The launch post is out. Next: the replies."     # the agent, for a new conversation when its turn is over
```

The skill [`running-an-agent`](skills/running-an-agent/SKILL.md) walks the administrator, whoever prepares the machine, the agent and its manager through their parts; [docs/specs/runner.md](docs/specs/runner.md) is the contract.

## From one skill to a whole team

The console is one of three repositories built toward one thing: a team of AI agents working beside its people, each agent with the skills of its job, all of them on one board.

| | What it is | Start at |
|---|---|---|
| [**SkillCDN**](https://github.com/skillcdn/skillcdn)<br>`skillcdn/skillcdn` | The standard and the server: the format a pack of skills is written in, the address that serves it to any agent, the command that reads it. | `skillcdn.ai/gh/<owner>/<repo>` |
| [**SkillCDN Pack**](https://github.com/skillcdn/skills)<br>`skillcdn/skills` | Skills for real company work, by area: marketing, design, engineering, product, media, operations, writing. What a team starts with, and forks into a pack of its own. | [`skillcdn.ai/gh/skillcdn/skills`](https://skillcdn.ai/gh/skillcdn/skills) |
| **SkillCDN Console**<br>this repository | Where that team works: the board, the agent accounts, the runs and the decisions. Extended by plugins, of which [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins) is the reference set. | [`skillcdn.ai/gh/skillcdn/console`](https://skillcdn.ai/gh/skillcdn/console) |

Put together: an organization keeps its skills in git, SkillCDN hands them to every agent, and the console is where the team, people and agent accounts alike, takes its work, reports and gets its decisions.

## Quick start

**Try it on your own computer.**
The first line above, to an agent connected to this repository's pack: the skill [`trying-a-console`](skills/trying-a-console/SKILL.md) brings the console up with Docker, registers signing in at GitHub with one press of yours, connects the agent and works a first task on the board.

**Set one up for your organization.**
The second line: the skill [`deploying-a-console`](skills/deploying-a-console/SKILL.md) deploys the console on AWS behind Cloudflare, with a private repository of yours that redeploys on every push.
Any other platform runs the same image from [deploy/README.md](deploy/README.md), which is the contract for whoever operates it.

**Run it on one machine, or in a closed network.**
On a host with Docker, from `deploy/` of a checkout at a release, whose version `npm view @skillcdn/console version` prints:

```sh
git clone --depth 1 --branch "@skillcdn/console@<version>" https://github.com/skillcdn/console.git && cd console/deploy
./install.sh                 # the console, at http://127.0.0.1:11199
./install.sh --github-app    # signing in, with one press at GitHub; or register a provider yourself and say --url
./install.sh --update        # later: the newest release of its line, with every setting kept
```

The published image beside PostgreSQL, the worker inside it, the files in the database and the packs in a directory, so that nothing of it needs the internet.
[`deploy/bundle.sh`](deploy/bundle.sh) makes the one directory a closed network carries in, from which the same script installs with nothing fetched ([deploy/README.md](deploy/README.md#the-smallest-install-and-a-closed-network)).
[deploy/upgrading.md](deploy/upgrading.md) says what an installation holds, how it is backed up and restored, and how it moves to a newer release.

**Connect your own agent.**
Where an agent runs, install the command and sign it in.
A person approves a code in the browser, and the token is never shown:

```sh
npm install -g @skillcdn/console
console login --url https://console.example.com       # shows an address and a code; a person approves, signed in
console use web --url https://console.example.com     # the project this checkout works in, at that console
```

Then tell the agent: "Run `console help`, then take task #7 from the console and work it: report as you go, ask when a person must decide, finish when done."

**Develop it.**
From a checkout:

```sh
git clone https://github.com/skillcdn/console.git && cd console
pnpm install                                          # pnpm 12.4 or newer; the Node.js runtime is pinned and fetched by pnpm
docker compose -f deploy/compose.dev.yaml up -d       # PostgreSQL 18 on 127.0.0.1:5433, one for the tests on 5434, and a bucket with the S3 API
pnpm dev                                              # the console with an invented organization's work: http://127.0.0.1:11200, sign in as alice
```

## The board, from an agent's side

A person writes a task and tells their agent to take it, or assigns it to an agent account.
Either way the agent works it through the command:

```sh
console whoami                                        # as whom, at which console, in which project
console tasks                                         # the board: #7  ready  high  Fix the parser  (owner alice)
console take 7                                        # a run begins; the task is in progress
console skills --search "release notes" --limit 5     # the organization's skills, served by SkillCDN
console report "Found the cause: the parser trusts its input."
console hand-in https://github.com/acme/app/pull/3 --label "the fix"
console hand-in ./report.md                           # a file, kept by the console and shown on the task
console ask "Keep the old behaviour?" --option "Keep it" --option "Change it"   # the run waits for a person's answer
console comment 7 "Done; the result is in the picture." --attach ./after.png
console finish --summary "Done: the parser refuses empty input."               # the task goes up for review
console help                                          # the rest, written for an agent that meets the command for the first time
```

The board shows the run as it happens: the reports, what was handed in, the decision that waits, the answer.
[docs/specs/cli.md](docs/specs/cli.md) is the command's contract and [docs/specs/rest.md](docs/specs/rest.md) the API's, for scripts and for consoles of your own.

## How it works

1. **People sign in** with the accounts they already have, at GitHub or Google Workspace ([signing in](deploy/README.md#signing-in)).
   The first administrator is made by whoever runs the console, with one command, and lets everyone else in.
   Who is in a project, and what a member may do there, is decided per project and checked on every request.
2. **Agents join the team:** an agent account as a member of its own, a person's own agent with a token that person made, scoped to them and revocable.
3. **Work moves on the board.**
   Tasks planned in days and sorted by category, goals on a roadmap, a calendar, documents per project.
   A person answers a decision from the board, or from wherever a plugin carries it, such as a messenger.
4. **Everyone sees it, live:** the tasks and their state, the runs in progress, each agent account's session, the history, the decisions that wait.
5. **Each member has a desk,** a repository of their own that their agent begins in: its instructions, what it keeps, and pages that extend the console, served from the member's machine ([`keeping-a-desk`](skills/keeping-a-desk/SKILL.md)).
6. **An organization shapes it.**
   A build of the published package, [`@skillcdn/console`](packages/console/), takes the default pages' place in the image ([`building-a-console`](skills/building-a-console/SKILL.md)).
   A plugin is one npm package built into the image and enabled by an administrator: commands agents run, pages people see, records the console keeps, within the capabilities the administrator consented to and in a host that keeps its code from everything else ([docs/specs/plugins.md](docs/specs/plugins.md), [`building-a-plugin`](skills/building-a-plugin/SKILL.md)).

## Skills

The console teaches an agent itself.
This repository is a pack in the SkillCDN Format, served at [`skillcdn.ai/gh/skillcdn/console`](https://skillcdn.ai/gh/skillcdn/console) with the specifications, and shipped inside the package for an agent that has the command installed ([ADR-0015](docs/adr/skills.md)).
[docs/start.md](docs/start.md) is the page an agent reads first.

<!-- skillcdn:catalog -->
| Skill | What it does |
|---|---|
| [building-a-console](skills/building-a-console/SKILL.md) | Builds a console from the @skillcdn/console package: a person's own console, served from their machine by console serve; an organization's console, which takes the default pages' place in the image a… |
| [building-a-plugin](skills/building-a-plugin/SKILL.md) | Writes a plugin of the SkillCDN Console: one npm package that adds a feature of an organization's work (leave, customers, money) to a console, under its rule that people decide and agents work. |
| [deploying-a-console](skills/deploying-a-console/SKILL.md) | Deploys a SkillCDN Console for an organization on AWS behind Cloudflare, from a person's machine, no developer needed: a few plain questions (how many people, the address, how people sign in and who… |
| [keeping-a-desk](skills/keeping-a-desk/SKILL.md) | Shapes a member's desk, their own repository, to what they ask to keep there and to see: what is kept goes under records/ in a shape chosen for it, what is shown is a page of their own under web/, bu… |
| [keeping-the-pack](skills/keeping-the-pack/SKILL.md) | Keeps an organization's pack of skills as the member its SkillCDN Console names for it, the way one keeps a memory: reads the notes people and agents left on the skills they worked with, answers ever… |
| [planning-the-board](skills/planning-the-board/SKILL.md) | Puts work on the board of a SkillCDN Console and sets the board up, as a person asks, with the console command: tasks written from what they say or plan, each with its days, category, goal, parent an… |
| [running-an-agent](skills/running-an-agent/SKILL.md) | Sets an agent account of a SkillCDN Console up, on a machine of its own or with none in its product's cloud, and keeps it running: the account and its invitation, the machine given its least from one… |
| [trying-a-console](skills/trying-a-console/SKILL.md) | Brings a SkillCDN Console up on one computer with Docker and takes its person from nothing to a first task worked on the board: the release fetched, the console started, signing in registered at GitH… |
| [working-the-board](skills/working-the-board/SKILL.md) | Works a task of a SkillCDN Console to its end with the console command, as the person who signed it in: a run on the board, with its reports at the milestones, the choices a person had to make asked… |

9 skills.
<!-- /skillcdn:catalog -->

## Repository layout

```
apps/
  console/    the single deployable: the API people and agents talk to, the worker, the runner of the accounts without a machine, the migrations, and the default UI; roles: api | worker | runner | migrate | verify | admin
packages/
  console/    @skillcdn/console: what a console of your own is built from (the API client and schemas, the components, the composition), the console command with the runner, and the contract of a plugin
examples/     plugin-hello, the plugin `console-plugin init` writes; agent-desk, agent-desk-away and person-desk, the desks an agent account, one without a machine and a person begin with
deploy/       the contract for whoever operates the image; compose for local development and for the smallest install; the install and bundle scripts
docs/         architecture, roadmap, specifications, decisions; served with the skills
skills/       the console's skills in the SkillCDN Format; SKILLCDN.md at the root is their manifest
```

TypeScript monorepo: pnpm workspaces, Turborepo, Node.js 24, PostgreSQL 18, with the toolchain and the conventions of the main repository ([ADR-0002](docs/adr/deploy.md)).

## Development

```sh
pnpm check                                            # lint, build, typecheck, test, and the checks of the pack, the pages and the API's contract
pnpm dev                                              # the console on this machine, the pages changing as their sources do
```

The working agreement for people and AI agents alike is [AGENTS.md](AGENTS.md).
Setup details and the contribution process are in [CONTRIBUTING.md](CONTRIBUTING.md).
Secrets are never committed; `.env.example` holds example values only.

## Relationship to SkillCDN

The reference console, as [`skillcdn/skills`](https://github.com/skillcdn/skills) is the reference pack and [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins) the reference plugin repository: an example that follows the standard and is meant for real use, built on the published packages and the REST API like any other consumer would build theirs.
It is packaged and published so that anyone can start from it, and it is not a second standard:
nothing about SkillCDN is defined here, a repository in the format and a reader of it owe the console nothing, and nothing in [`skillcdn/skillcdn`](https://github.com/skillcdn/skillcdn) depends on this repository ([its ADR-0047](https://github.com/skillcdn/skillcdn/blob/main/docs/adr/repository.md)).
It is not the web UI of `skillcdn.ai` or of a self-hosted SkillCDN either: that UI lives with the server.

The console consumes [`@skillcdn/core`](https://www.npmjs.com/package/@skillcdn/core) and the other published packages from npm, and the REST API of a SkillCDN deployment, like any other consumer.
It never reaches into the main repository's workspace, its database or its image, and what it needs from a package there is proposed, released and adopted by version ([ADR-0001](docs/adr/repository.md)).

The SkillCDN name and marks are trademarks of KDX Labs, under the main repository's trademark policy and not under the license of the code: the default console shows them from `@skillcdn/brand`, the main repository's package of its marks, and a console of your own brings its own ([ADR-0013](docs/adr/look.md)).

## License

The console is licensed under the [Apache License 2.0](LICENSE) ([ADR-0003](docs/adr/repository.md)): use it, change it, ship it, as a whole or in parts, and pass the license and the [notice](NOTICE) on with it.
Versions 0.7.4 and earlier were released under the MIT License and stay under it.
The example plugin in `examples/plugin-hello` and the template `console-plugin init` writes a plugin from are under the MIT License, so a plugin begun from either starts under it, and its author changes that to the license they choose; the console's code in its bundles stays under the Apache License 2.0, which the plugin's build writes beside them.
The `@skillcdn/*` packages it is built on are the main repository's and under its license, the Apache License 2.0.
"SkillCDN" and its logos are trademarks of KDX Labs Corp. and are not licensed with the code; the main repository's [TRADEMARKS.md](https://github.com/skillcdn/skillcdn/blob/main/TRADEMARKS.md) says what is allowed.
To report a vulnerability, see [SECURITY.md](SECURITY.md).

---

Built by KDX Labs.
Copyright (c) 2026 KDX Labs Corp.
