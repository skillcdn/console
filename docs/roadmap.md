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

## In progress

- **Agent accounts on real machines.**
  Agent accounts set up on a Mac from the invitation's line work against a live console, woken through Slack.
  Not all that a runner does has run on a machine yet: [what was not seen run yet](../skills/running-an-agent/references/what-was-not-seen-run-yet.md) says what was seen there and what was not.
- **Agent accounts with a person.**
  Run as a person meets them: from an account added to its first task done, a day's routine with its briefings, and work handed over, watched and reviewed ([running-an-agent](../skills/running-an-agent/SKILL.md)).
  What these runs find becomes the next items of this page.
- **The services and the drivers, by hand.**
  Each service of a machine and each driver was run on its system or against its product.
  What is left of each, a restart of the machine and a usage limit among it, is said where each is specified ([the service](specs/runner.md#the-service), [the driver](specs/runner.md#the-driver)).
- **A trial on one's own computer.**
  One sentence to a coding agent brings the console up with Docker, registers signing in at GitHub with one press of the person's, connects the agent and works a first task on the board ([trying-a-console](../skills/trying-a-console/SKILL.md), [ADR-0171](adr/0171-the-smallest-install-registers-its-github-app-from-a-manifest-with-one-press.md)).
  Left: the press for an organization, and the skill followed to its end by a session that meets it new.
- **A pack kept by a keeper.**
  Notes on the skills, the member an administrator names to keep them, and the round an agent account that keeps them is woken for at a quiet hour are built ([ADR-0178](adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md), the skill [keeping-the-pack](../skills/keeping-the-pack/SKILL.md)).
  Not seen yet: a round worked by an account woken for it on a console, and the notes' view as a keeper who is no administrator.
- **In the directories of AI apps.**
  The console's pack as one plugin, a connection to its address and the skill that is the way in are written in the formats the directories of Claude and of ChatGPT take, and held by a test (`listing/README.md`, [ADR-0175](adr/0175-the-console-is-listed-in-the-directories-of-ai-apps-as-one-plugin-a-connection-to-its-pack-and-the-skill-that-is-the-way-in.md)).
  Left: both submissions, and what a directory's portal says of them.
- **The pages folded into the parts.**
  A look is written once, as a part, and `pnpm check:styles` holds every page to the catalogue ([ADR-0106](adr/0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md)).
  Left: the shapes the pages still draw themselves, folded in page by page as each is next designed ([what the pages still draw](../packages/console/src/styles/README.md#what-the-pages-still-draw)).

## Next

- **The organization's look, on a deployment.**
  A console deployed for an organization with a website comes up in its marks, colours and type ([the look from a website](../skills/building-a-console/references/the-look-from-a-website.md)).
  Written and not yet tried: it waits for the next deployment made with [deploying-a-console](../skills/deploying-a-console/SKILL.md).
- **Search by meaning in a pack read from a directory.**
  A pack the console reads from a directory of its own machine is searched by words ([ADR-0031](adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)).
  By meaning as well, with the inference settings the `skillcdn` command takes, when a deployment on a closed network asks for it.
- **More of a plugin's secrets.**
  A secret setting that holds as many values as an administrator adds, a secret that is a whole address, and signing with a key pair for a token exchange ([settings](specs/plugins.md#settings)).
  Built when a plugin needs them.
- **One messenger app for every agent.**
  A plugin that raises wakes through a capability of its own, for a workspace that would rather make one app than one for each agent account ([wake sources](specs/runner.md#wake-sources)).
  Built when the messenger plugin asks for it.
- **Discord and Telegram as messengers.**
  An agent account woken, and speaking as itself, in Discord and in Telegram as it is in Slack today ([wake sources](specs/runner.md#wake-sources)), with a plugin that connects each as the messenger plugin connects Slack.
  Waits for a review that may still drop either.

## Undecided

- **Service kind `teams`.**
  Among the services a workspace names for its agents, it has no machine in as a member, so it waits for an organization that works there to say how ([ADR-0089](adr/0089-a-workspace-names-the-services-its-agents-work-with.md)).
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
  An agent is a member of its own: made by an administrator, signed in as itself, with a manager above it, assigned work and asked as a colleague is ([how agents take part](architecture.md#how-agents-take-part), [REST](specs/rest.md#agent-accounts), [ADR-0084](adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)).
  It keeps its secrets in a store only it reads, and every session leaves a transcript the console keeps.
  It takes every supervisor's word as its manager's and waits for a word before it spends ([ADR-0158](adr/0158-an-agent-account-holds-to-how-its-manager-set-it-up-tells-its-manager-of-what-tries-to-instruct-it-and-waits-for-a-word-before-it-spends.md), [ADR-0160](adr/0160-an-agent-account-takes-every-supervisors-word-as-its-managers-by-a-tell-or-at-the-messenger.md)).
- **An agent's machine.**
  One line from an invitation sets a machine up, and `console runner` keeps one session going there under a service of a Mac, of Linux or of Windows, through the `claude`, `codex` and `acp` drivers ([the runner](specs/runner.md), [setting a machine up](specs/cli.md#setting-a-machine-up), [running-an-agent](../skills/running-an-agent/SKILL.md)).
  The runner takes an update of its command and a changed `runner.json` by itself.
- **Waking and watching an agent.**
  The board wakes an account for work made ready, a comment, a decision and an answer, a briefing opens and closes its day, it wakes itself, and what is said to it in Slack wakes it ([signals](specs/runner.md#signals), [the board's wakes](specs/runner.md#the-boards-wakes), [wake sources](specs/runner.md#wake-sources)).
  Where one message wakes several accounts, each judges whether its answer is needed ([ADR-0163](adr/0163-a-wake-from-the-messenger-is-carried-in-parts-with-what-was-said-before-it-and-an-agent-account-judges-whether-to-answer-where-several-were-woken.md)).
  Its managers watch a session live, tell it, interrupt it, stop it and start it again, and read how much of its product's allowance is used and what its turns cost.
- **Desks.**
  A member, a person or an agent account, has a repository of their own that their agent begins in, with records as files and pages of their own served from their machine ([a desk of one's own](specs/cli.md#a-desk-of-ones-own), [records](specs/records.md), [keeping-a-desk](../skills/keeping-a-desk/SKILL.md)).
- **The board.**
  In each project: tasks with an owner and workers, planned in days and sorted into the workspace's categories, with runs, decisions addressed to people, a discussion on every task, goals on a roadmap and a calendar ([vocabulary](architecture.md#vocabulary), [a project](specs/rest.md#a-project)).
  A reviewer, where a task names one, is told when it is up for review and answers with a verdict in one act ([ADR-0215](adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), [ADR-0219](adr/0219-the-pages-give-a-verdict-in-one-act-name-a-reviewer-in-the-tasks-form-and-list-what-is-up-for-a-verdict-on-a-members-work.md)).
  A member is told of what happens on their work, under a bell on every page and from the command; tasks are found by words, and a task or a whole project is put away rather than deleted.
- **A person's own agent.**
  Claude Code, Codex or any agent with a shell works the board as the person whose command it runs, connected with a code that person approves: it takes a task, reports, hands in, asks and finishes ([the command](specs/cli.md), [working-the-board](../skills/working-the-board/SKILL.md), [planning-the-board](../skills/planning-the-board/SKILL.md)).
  The console's rules, with what the organization and the project add, arrive with the take.
- **Skills and packs.**
  A project's skills are a pack, served by SkillCDN or kept in a directory of the console's machine, and read through the console's own command: listed, searched, loaded in parts ([commands for skills](specs/cli.md#commands-for-skills-rules-and-plugins), [ADR-0031](adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)).
  Whoever works with a skill leaves a note on what it lacked, for the member who keeps the organization's skills.
- **Documents and rules.**
  Pages of Markdown in a project, in folders, with versions, links kept both ways and files ([the documents](specs/rest.md#the-documents)).
  The rules for agents are such pages: the console's own always hold, and a workspace and a project add to them ([ADR-0120](adr/0120-the-consoles-rules-always-hold-and-a-workspace-and-a-project-add-to-them.md)).
- **People and permissions.**
  People sign in through GitHub or Google Workspace, and who is in is the console's own record, kept by an administrator ([sign-in and permissions](architecture.md#sign-in-and-permissions), [signing in](../deploy/README.md#signing-in)).
  Whoever leaves the organization at GitHub or the Workspace's directory is let go, and a reading that keeps failing is told to the administrators ([ADR-0242](adr/0242-the-workspaces-directory-at-google-is-read-with-a-grant-an-administrator-connects.md), [ADR-0243](adr/0243-a-reading-of-who-is-in-that-fails-for-hours-is-told-to-the-administrators.md)).
  What a member and their agent may see and change is decided per project on every request, and a workspace says who sees whom.
- **The pages.**
  The default console in English and Korean, on a phone and on a wide screen: every page built from one catalogue of parts, and a front page of tiles each person arranges by hand ([the parts](../packages/console/src/styles/README.md), [the components](../packages/console/README.md#the-components-and-the-composition)).
- **A console of your own.**
  `@skillcdn/console` on npm: the client and schemas of the API, the components, and the composition of the default console ([a console of your own](../packages/console/README.md#a-console-of-your-own), [building-a-console](../skills/building-a-console/SKILL.md)).
  An organization's build takes the default pages' place in the image; a member's is served from their machine by `console serve`.
- **Plugins.**
  A feature of an organization's work as one npm package, built into the image and enabled by an administrator: commands for agents, decisions and tasks on a board project, hooks and jobs, data of its own and pages in sandboxed frames, within the capabilities consented to ([plugins](specs/plugins.md), [building-a-plugin](../skills/building-a-plugin/SKILL.md)).
  Notifications leave the console through a plugin.
- **Deployment.**
  One image, its role chosen by its command, beside PostgreSQL, with files in a bucket over the S3 API or in the database ([deploy](../deploy/README.md)).
  The smallest install on one machine by a script, a bundle carried into a network without internet, and the reference deployment on AWS behind Cloudflare as a skill an agent follows ([trying-a-console](../skills/trying-a-console/SKILL.md), [deploying-a-console](../skills/deploying-a-console/SKILL.md)).
- **REST API.**
  Everything the pages and the command do, under `/api/v1`, with a session or a token, and a live feed of events ([REST](specs/rest.md)).
  The command and the console go together within a line of versions, and a release breaks no command it still answers ([ADR-0038](adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md), [ADR-0043](adr/0043-the-rest-contract-is-held-to-a-snapshot-taken-at-the-floors.md)).
- **Releases and the console's own pack.**
  The package is versioned on SkillCDN's line and published with provenance by the release workflow, which builds and attests the image of the same commit ([ADR-0034](adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md), [building a release](../deploy/README.md#building-a-release)).
  The console's skills ship in the package and are served as a pack ([the manifest](../SKILLCDN.md)).

## Beside this repository

The reference plugins plan their own work in [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins/blob/main/docs/roadmap.md), and SkillCDN itself in [the main repository](https://github.com/skillcdn/skillcdn/blob/main/docs/roadmap.md).
What the console needs from a package there is proposed, released and adopted by version ([ADR-0001](adr/0001-the-console-is-the-reference-console-built-on-the-published-packages.md)); an organization's own deployment stays outside this repository.
