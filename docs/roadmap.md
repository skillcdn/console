# Roadmap

What exists, what is being built and what comes next, at a glance.
This page says that a thing is there or is not yet; the document each line links says what it is.

## How this page is kept

- **An entry is one to three sentences**, in the terms of whoever uses the thing: a person at the board, an agent, the manager of an agent account, an operator, the author of a plugin, someone building a console of their own.
  How it works, why it was decided and what was tried belong to the document the entry links, a [spec](specs/), a workspace's `README.md`, the [deployment contract](../deploy/README.md), a skill or an [ADR](adr/README.md), and are not repeated here.
- **Three states.**
  *In progress* is being built or proven now.
  *Next* is agreed and not started, and says what it waits for where it waits.
  *Undecided* is an idea nobody has committed to.
  What is finished moves into the line of its area under [What exists](#what-exists); what is dropped is deleted.
- **No history.**
  No dates, no order of events, no figures.
  Git history is the record, `packages/console/CHANGELOG.md` says what a release changed, and the ADRs say why.
- **Updated with the change** that starts, finishes or drops an item.
  Tasks are tracked where the maintainers keep theirs; this page stays coarse.

## What beta means

The console is in beta from 0.9.0 on: a release keeps what its users build on, which is the command, the REST API, an agent account's machine, the contract of a plugin, and an installation with its data.
What has to go is announced a line of versions ahead, unless a security fault or somebody outside forces it; the look of the pages and the components of the package still change with any release.
[What a release keeps](specs/stability.md) is the whole of it, and [SUPPORT.md](../SUPPORT.md) says where to say that something is wrong.

## In progress

- **Agent accounts in their product's cloud.**
  An account with no machine, whose product works at its provider's and whose runner is the console's own, is built, and an account at each product was set up on the page and answered there ([at the console](specs/runner/at-the-console.md)).
  It ends once an account of an organization worked a day at each provider's.
  How the drivers `codex-cloud` and `claude-cloud` work stands outside what a release keeps in 0.9; their names are kept ([an agent account's machine](specs/stability.md#an-agent-accounts-machine)).
- **Agent accounts on real machines.**
  Agent accounts work on a Mac against a live console, under Claude Code and under Codex, woken through Slack and with nobody logged in at the machine.
  Sign-ins at services were finished there with a password and with a code typed from the account's store.
  It ends once an account was seen at work on Linux with its browser.
  The rest of [what was not seen run yet](../skills/running-an-agent/references/what-was-not-seen-run-yet.md) holds nothing up.
- **Agent accounts with a person.**
  Run as a person meets them: from an account added to its first task done, a day's routine with its briefings, and work handed over, watched and reviewed ([running-an-agent](../skills/running-an-agent/SKILL.md)).
  What these runs find becomes the next items of this page.
- **The services and the drivers, by hand.**
  Each service of a machine and each driver was run on its system or against its product.
  What is left of each, a restart of the machine and a usage limit among it, is said where each is specified: [the service](specs/runner/the-service.md), and the `claude`, the `codex` and the `acp` driver on a page each ([the runner](specs/runner.md)).
- **A trial on one's own computer.**
  One sentence to a coding agent brings the console up with Docker, registers signing in at GitHub with one press of the person's, connects the agent and works a first task on the board ([trying-a-console](../skills/trying-a-console/SKILL.md), [ADR-0171](adr/deploy.md)).
  Left: the press for an organization, and the skill followed to its end by a session that meets it new.
- **A pack kept by a keeper.**
  Notes on the skills, the member an administrator names to keep them, and the round an agent account that keeps them is woken for at a quiet hour are built ([ADR-0178](adr/skills.md), the skill [keeping-the-pack](../skills/keeping-the-pack/SKILL.md)).
  Not seen yet: a round worked by an account woken for it on a console, and the notes' view as a keeper who is no administrator.
- **In the directories of AI apps.**
  The console's pack as one plugin, a connection to its address and the skill that is the way in are written in the formats the directories of Claude and of ChatGPT take, and held by a test (`listing/README.md`, [ADR-0175](adr/repository.md)).
  Each has a folder and words of its own ([ADR-0351](adr/repository.md)).
  Left: both submissions, and what a directory's portal says of them.
- **The pages folded into the parts.**
  A look is written once, as a part, and `pnpm check:styles` holds every page to the catalogue ([ADR-0106](adr/look.md)).
  Left: the shapes the pages still draw themselves, folded in page by page as each is next designed ([what the pages still draw](../packages/console/src/styles/README.md#what-the-pages-still-draw)).

## Next

- **The organization's look, on a deployment.**
  A console deployed for an organization with a website comes up in its marks, colours and type ([the look from a website](../skills/building-a-console/references/the-look-from-a-website.md)).
  Written and not yet tried: it waits for the next deployment made with [deploying-a-console](../skills/deploying-a-console/SKILL.md).
- **Search by meaning in a pack read from a directory.**
  A pack the console reads from a directory of its own machine is searched by words ([ADR-0031](adr/pack.md)).
  By meaning as well, with the inference settings the `skillcdn` command takes, when a deployment on a closed network asks for it.
- **More of a plugin's secrets.**
  A secret setting that holds as many values as an administrator adds, a secret that is a whole address, and signing with a key pair for a token exchange ([settings](specs/plugins/roles-and-settings.md#settings)).
  Built when a plugin needs them.
- **What a press led to, told to whoever does not see it.**
  Where a press takes away what was pressed, the front door's pages say what came of it to a screen reader and move the focus there (`packages/console/src/components/shown-now.tsx`).
  Left: a workspace's own pages, for a connection approved, a token or a key made, a decision answered, and the way from page to page.
- **Telegram as a messenger.**
  An agent account woken, and speaking as itself, in Telegram as it is in Slack and at Discord ([wake sources](specs/runner/wake-sources.md)), with a plugin that connects it as the messenger plugin connects those.
  Waits for a review that may still drop it.

## Undecided

- **Service kind `teams`.**
  Among the services a workspace names for its agents, it has no machine in as a member, so it waits for an organization that works there to say how ([ADR-0089](adr/agent-accounts.md)).
- **Editors for an agent's persona.**
  The names and the palettes kept by an administrator, an avatar's parts chosen by hand, a picture of one's own in its place.
- **A theme as a setting.**
  The pages are light, and no dark look is kept.
- **Ideas and intake.**
  From a thought to a task, with the questions a person is asked on the way.
- **Hooks that report an agent's events.**
  They would report without being asked ([the command](specs/cli.md#not-yet)).

The open questions of the design are kept with it, under [Open questions](architecture.md#open-questions).

## What exists

Built, and tested in this repository.

- **Agent accounts.**
  An agent is a member of its own: made by an administrator, signed in as itself, with a manager above it, assigned work and asked as a colleague is ([how agents take part](architecture.md#how-agents-take-part), [REST](specs/rest/agent-accounts.md), [ADR-0084](adr/agent-accounts.md)).
  It keeps its secrets in a store only it reads, the console takes nothing it writes with one of them in it, and every session leaves a transcript the console keeps.
  It takes every supervisor's word as its manager's and waits for a word before it spends ([ADR-0158](adr/agent-conduct.md), [ADR-0160](adr/agent-conduct.md)).
  What costs money or cannot be undone it asks as a decision that its supervisors answer, with whom they named for it, and nobody else; they may leave its costs to itself ([ADR-0374](adr/agent-conduct.md), [decisions](specs/rest/decisions.md#what-costs-money-or-cannot-be-undone)).
- **An agent's machine.**
  One line from an invitation sets a machine up, and `console runner` keeps one session going there under a service of a Mac, of Linux or of Windows, through the `claude`, `codex` and `acp` drivers ([the runner](specs/runner.md), [setting a machine up](specs/cli/setting-a-machine-up.md), [running-an-agent](../skills/running-an-agent/SKILL.md)).
  How an account runs is kept by the console and changed on its page or with `console agent settings`, what is of the machine stays in its `runner.json`, and the runner takes both, and an update of its command, by itself ([ADR-0385](adr/agent-settings.md)).
- **An agent account without a machine.**
  An account whose product works in its provider's cloud is set up on one page by a person who has never opened a terminal and does only what nobody else can: signs in, makes an empty repository and an environment, and sends the first message.
  The account writes its desk itself and brings it up to its repository at every new conversation, and the console's own runner runs it ([at the console](specs/runner/at-the-console.md), [ADR-0380](adr/runner-service.md), [ADR-0393](adr/agent-accounts.md)).
  Asked to move between a machine and the cloud, it gets ready by itself, asks for what it cannot do in one list, and is moved once it is ready, with what it had not read and its sign-ins at other consoles ([ADR-0412](adr/agent-accounts.md)).
- **Waking and watching an agent.**
  The board wakes an account for work made ready, a comment, a decision and an answer, a briefing opens and closes its day, it wakes itself, once or again every day, week or month, and what is said to it at a messenger wakes it, what was written there while nothing listened among it
  ([signals](specs/runner/signals.md), [the board's wakes](specs/runner/the-boards-wakes.md), [its own wakes](specs/runner/an-accounts-own-wakes.md), [wake sources](specs/runner/wake-sources.md)).
  The messengers are Slack and Discord, one or both in a workspace, and at Discord an account is the bot of an app of its own ([ADR-0324](adr/agent-accounts.md), [ADR-0322](adr/messenger-discord.md)).
  Where one message wakes several accounts, each judges whether its answer is needed ([ADR-0163](adr/messenger.md)).
  What somebody outside the organization writes there is handed over gathered, and the account says how it takes a writer ([ADR-0354](adr/messenger.md), [ADR-0355](adr/messenger.md)).
  Its managers watch a session live, tell it, interrupt it, stop it and start it again, and read how much of its product's allowance is used and what its turns cost.
- **Desks.**
  A member, a person or an agent account, has a repository of their own that their agent begins in, with records as files and pages of their own served from their machine ([a desk of one's own](specs/cli/serve-and-desk.md#a-desk-of-ones-own), [records](specs/records.md), [keeping-a-desk](../skills/keeping-a-desk/SKILL.md)).
- **The board.**
  In each project: tasks with an owner and workers, planned in days and sorted into the workspace's categories, with runs, decisions addressed to people, a discussion on every task, goals on a roadmap and a calendar ([vocabulary](architecture.md#vocabulary), [a project](specs/rest/projects.md)).
  A reviewer, where a task names one, is told when it is up for review and answers with a verdict in one act ([ADR-0215](adr/runs-and-reviews.md), [ADR-0219](adr/runs-and-reviews.md)).
  A member is told of what happens on their work, under a bell on every page and from the command; tasks are found by words, and a task or a whole project is put away rather than deleted.
  What broke or is about to end stands at the top of the front page of whoever can mend it, until it is mended, and is told once through the bell ([ADR-0404](adr/what-broke.md)).
- **A person's own agent.**
  Claude Code, Codex or any agent with a shell works the board as the person whose command it runs, connected with a code that person approves: it takes a task, reports, hands in, asks and finishes ([the command](specs/cli.md), [working-the-board](../skills/working-the-board/SKILL.md), [planning-the-board](../skills/planning-the-board/SKILL.md)).
  It is answered in short, and what is left out is counted beside the line that prints it.
  The console's rules, with what the organization and the project add, arrive with the take.
- **Skills and packs.**
  A project's skills are a pack, served by SkillCDN or kept in a directory of the console's machine, and read through the console's own command: listed, searched, loaded in parts ([commands for skills](specs/cli/skills.md#commands-for-skills), [ADR-0031](adr/pack.md)).
  Whoever works with a skill leaves a note on what it lacked, for the member who keeps the organization's skills.
- **Documents and rules.**
  Pages of Markdown in a project, in folders, with versions, links kept both ways and files ([the documents](specs/rest/documents-and-rules.md#the-documents)).
  The rules for agents are such pages: the console's own always hold, and a workspace and a project add to them ([ADR-0120](adr/agent-instructions.md)).
- **People and permissions.**
  People sign in through GitHub or Google Workspace, and who is in is the console's own record, kept by an administrator, who names the workspace as well ([sign-in and permissions](architecture.md#sign-in-and-permissions), [signing in](../deploy/README.md#signing-in)).
  Whoever leaves the organization at GitHub or the Workspace's directory is let go, and a reading that keeps failing is told to the administrators ([ADR-0242](adr/workspace.md), [ADR-0243](adr/workspace.md)).
  What a member and their agent may see and change is decided per project on every request, and a workspace says who sees whom.
  A member who is out can be erased, seven days after it was asked for and called off until then, or at once by whoever runs the whole console, and so can what somebody outside wrote at a messenger ([ADR-0352](adr/workspace.md), [ADR-0406](adr/workspace.md), [ADR-0357](adr/workspace.md)).
- **The pages.**
  The default console in English and Korean, on a phone and on a wide screen: every page built from one catalogue of parts, and a front page of tiles each person arranges by hand ([the parts](../packages/console/src/styles/README.md), [the components](../packages/console/README.md#the-components-and-the-composition)).
  What a page shows follows what others do within seconds, over one stream a window ([ADR-0316](adr/live-pages.md)).
  The first pages say the next step to somebody who is new, and a page anyone reads says what the console keeps of people ([ADR-0347](adr/pages.md), [ADR-0348](adr/pages.md)).
- **A console of your own.**
  `@skillcdn/console` on npm: the client and schemas of the API, the components, and the composition of the default console ([a console of your own](../packages/console/README.md#a-console-of-your-own), [building-a-console](../skills/building-a-console/SKILL.md)).
  An organization's build takes the default pages' place in the image; a member's is served from their machine by `console serve`.
- **Plugins.**
  A feature of an organization's work as one npm package, built into the image and enabled by an administrator: commands for agents, decisions and tasks on a board project, hooks and jobs, data of its own and pages in sandboxed frames, within the capabilities consented to ([plugins](specs/plugins.md), [building-a-plugin](../skills/building-a-plugin/SKILL.md)).
  Notifications leave the console through a plugin, and what broke at the console is handed to it whole.
  A plugin's host ends with the plugin, one that did not load is asked for again ([ADR-0238](adr/plugins.md)), and the list of plugins says why one does not run.
- **Deployment.**
  One image, its role chosen by its command, beside PostgreSQL, with files in a bucket over the S3 API or in the database ([deploy](../deploy/README.md)).
  The smallest install on one machine by a script, a bundle carried into a network without internet, and the reference deployment on AWS behind Cloudflare as a skill an agent follows ([trying-a-console](../skills/trying-a-console/SKILL.md), [deploying-a-console](../skills/deploying-a-console/SKILL.md)).
  An installation moves to a newer release with every setting kept, by one word to its script, and is backed up and restored by a procedure that is tested ([upgrading](../deploy/upgrading.md), [ADR-0344](adr/deploy.md)).
- **Several workspaces in one deployment.**
  One deployment holds workspaces that know nothing of each other, each at an address and in a database of its own, with plugins it turns on for itself; people sign in at one front door, find their workspaces there, or make one by an invitation ([deploy](../deploy/workspaces.md), [ADR-0363](adr/workspaces.md), [ADR-0368](adr/workspaces.md)).
  Its operator makes, bounds, suspends and closes a workspace, deletes one that has been closed for thirty days by a command alone, and is shown numbers, never a word of a board; a workspace is copied out to run as a console of its own, and a console is taken in as one, every file it names looked for first ([moving a console](../deploy/moving.md), [ADR-0367](adr/workspaces.md)).
  The wall between them is held by tests that take the routes, the tables and the sources from the code ([ADR-0371](adr/workspaces.md)).
- **REST API.**
  Everything the pages and the command do, under `/api/v1`, with a session or a token, a feed of events read by number and a stream that names what changed ([REST](specs/rest.md)).
  The command and the console go together where their lines of versions are the same or next to each other ([versions](specs/versions.md), [ADR-0038](adr/cli.md)).
- **Releases and the console's own pack.**
  The package is versioned on SkillCDN's line and published with provenance by the release workflow, from a commit whose checks passed, which builds and attests the image of the same commit ([ADR-0034](adr/repository.md), [ADR-0343](adr/deploy.md), [building a release](../deploy/releasing.md#building-a-release)).
  What it takes away is announced a line ahead and marked, and `pnpm check` holds the marks, the floors and the names a release keeps ([ADR-0340](adr/cli.md), [ADR-0341](adr/repository.md)).
  The console's skills ship in the package and are served as a pack ([the manifest](../SKILLCDN.md)).

## Beside this repository

The reference plugins plan their own work in [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins/blob/main/docs/roadmap.md), and SkillCDN itself in [the main repository](https://github.com/skillcdn/skillcdn/blob/main/docs/roadmap.md).
What the console needs from a package there is proposed, released and adopted by version ([ADR-0001](adr/repository.md)); an organization's own deployment stays outside this repository.
