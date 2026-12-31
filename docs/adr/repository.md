# Decisions: the repository

What the console is and what it is measured by, its license, the working agreement and what the repository hands an agent, how the package is published and versioned, the documentation a version leads to, and the listing in the directories of AI apps.
The image, its releases and the toolchain are in [deploy.md](deploy.md); the version a command names on every request and the floors are in [cli.md](cli.md).
The console's own skills, which the package carries, are in [skills.md](skills.md); what an agent account reads in every session is in [agent-instructions.md](agent-instructions.md).
How these pages are kept is in [README.md](README.md).

## ADR-0001: The console is the reference console, built only on what the main repository publishes

The console is the reference console, as `skillcdn/skills` is the reference skill repository: an example that follows the standard and is meant for real use, published as `@skillcdn/console` so that anyone can start from it.
It lives in a repository of its own and depends on the main repository only through what is published, the npm packages by version and the REST API of a deployment: never a workspace link, a path into that repository, its database package, its image or a copy of its code.
What it needs of a package there is proposed, released and adopted by version.
It defines nothing of SkillCDN, and it is not the web UI of a deployment, which lives with the server.
Why: the standard stays complete on its own, with nothing there depending on the console, and the console is the first consumer of the packages outside the main repository, so the first test of their surface.
Rejected: a workspace of the main monorepo, which ties the standard, its image and its CI to a product that is no part of it; a module of the main repository's web UI, which shows everyone what a deployment serves, where the console shows an organization's own work to its members; declaring the console part of the standard, since an organization's console is its own.
Spec: [README.md](../../README.md), "Relationship to SkillCDN"; [AGENTS.md](../../AGENTS.md), "Non-negotiables".

## ADR-0213: The console is measured by what its own traffic costs an agent account, and a person

Before a feature's own merit the console values two things: how little it costs an agent account to be told, to read and to hand its work over, and how few steps bring a person and an agent account together.
A change to either is argued from counts, taken before and after.
A turn begins for what asks something of the account, and what only informs waits; one event is told once, where its record is; a hand-over is direct, and a person is asked where they are.
Where the console can make the cheap way the way things go, it does, and writes no sentence for accounts to follow.
It knows no shape of a team: which disciplines a team has and who reviews what are the team's own, said in its rules and its skills.
Why: every turn of an agent account reads its whole conversation again, so its allowance is spent on reading before work; each notice, page and step is small, and together they decide how much work a team gets from its accounts.
Rejected: a budget of turns or characters enforced on an account, which stops work where the cost is the console's own doing; rules of conduct in every session's reading (ADR-0247 is the one exception), which cost context in every turn and bind the member who is not at fault; roles and a review procedure built into the board, wrong for every team but one.
Spec: [operating-model.md](../architecture/operating-model.md), "What the console is measured by".

## ADR-0003: The console is under the Apache License 2.0, and a plugin begins under the MIT License

This repository is under the Apache License 2.0, unmodified, and the published package, the image and the bundle of a release carry its text and the notice; the versions released under the MIT License stay under it.
The example plugin and the template a plugin is written from are under the MIT License, so a plugin begins under it, and its author changes that to the license they choose.
What a plugin's bundles hold of the console's code, or of anyone's, stays under its own license: the template's build writes whose it is beside them, with each license, and the authoring command warns where that is missing.
Names and logos are not licensed with the code: the main repository's trademark policy governs them.
Contributions come under the repository's license, with no separate contributor agreement, and dependencies are permissively licensed, the package of the marks alone excepted (ADR-0013).
Why: the console is an example to start from (ADR-0001), and a restriction on it would protect nothing and make it a worse starting point; the license states the patent grant and where it ends, and it is the license of the packages the console is built on, so the whole is permissive under one license; a plugin begun from the template is its author's.
Rejected: a license that reserves a use, which gets in the way of what an example is for; the MIT License for the console as well, which states no patent grant.
Spec: [README.md](../../README.md), "License"; [CONTRIBUTING.md](../../CONTRIBUTING.md), "License of contributions"; [code.md](../agreement/code.md), "Dependencies".

## ADR-0212: What the repository hands an agent is short, and a workspace's rules are its own `AGENTS.md`

A file an agent is handed without asking, `AGENTS.md` at the root and in a workspace, `CLAUDE.md` and the rules under `.claude/rules/`, holds what every session there needs, within a size `pnpm check` fails above.
The root `AGENTS.md` is the working agreement, for people and agents, and ends in a table of what to read before which work; the rest of the agreement is pages of `docs/agreement/`.
A workspace's rules are the `AGENTS.md` of its folder, and those for how a page looks the one in `packages/console/src/styles`; no workspace has a `CLAUDE.md`: the one at the root imports the root `AGENTS.md` and nothing else.
A rule has one home: a text that moves leaves a link that says when to read it, and no summary.
`docs/architecture.md` is an index held to the same size; what a desk is set up with keeps the bound of ADR-0174 instead.
Why: a file read whole into every session costs every session what only some need, and the longer it is, the less of it is followed; the agent products apply the nearest `AGENTS.md`, and an import costs what its file costs.
Rejected: shortening the root alone, which leaves a workspace's rules in a README nobody reads whole; a `CLAUDE.md` beside every `AGENTS.md`, two files to keep equal where a rule under `.claude/rules/` points; a summary of each moved page in the root, two homes for a rule; a check that only warns, as files grow a sentence at a time.
Spec: [docs.md](../agreement/docs.md), "What an agent is handed stays short"; [AGENTS.md](../../AGENTS.md), "Read when the work calls for it".

## ADR-0303: A decision is an entry on its area's page, kept current, and behaviour is said in one place

A decision is an entry on the page of its area under `docs/adr/`: a statement, what was chosen, why, and what was turned down, edited in place when it changes, and bounded in length as its page is.
Every number ever cited stands in exactly one heading.
How a thing behaves is written once, in its specification, which an entry points to; the documentation is written a sentence to a line; and a check holds all of it.
Why: three hundred records kept as they were written took six times the words their decisions take, repeated behaviour the specifications say, which drifted apart, and left an amended record reading as if it still held.
Rejected: one file a decision, never changed, which is what grew; an index beside the records, a second text to keep; a summary made by a tool as it is read, which nobody checks; giving the numbers up, which every citation in the code leans on.
Spec: [README.md](README.md), "Writing an entry"; [docs.md](../agreement/docs.md), "One fact, one place".

## ADR-0319: What is read a part at a time is a first page and a page a subject

A specification or a skill whose readers come for one part of it is a first page and pages: the first holds what every reader needs and a table that says what each page answers, in the words someone would look for it by; a page holds one subject whole.
A page ends where a reader stops needing it and not at a size: two that are always opened together are one.
A skill names its page at the step that needs it.
Why: what an agent reads it pays for again with every request that follows, and a file of many subjects is read whole, or in pieces that leave out a condition which stood elsewhere.
Rejected: one file with anchors, which a tool that hands a file out by its size does not follow; pages of an even size, which part a rule from its exception; an index that sums the pages up, a second text to keep.
Spec: [docs/README.md](../README.md), "Documentation"; [docs.md](../agreement/docs.md), "What an agent is handed stays short".

## ADR-0007, ADR-0034: The package is published by trusted publishing, on SkillCDN's line with a patch of its own

`@skillcdn/console` is the one package published from this repository, by the release workflow: pending changesets, written for whoever installs it, become one version pull request, and merging it publishes through the registry's trusted publishing, with provenance.
The page of a release on the git host is its entry of the changelog, cut after a whole change where the host would refuse it for its length.
Its major and minor are those of the one version of the main repository's packages it is built on, and its patch counts its own releases on the line.
The lines are adopted in order, one `minor` each, and every other release is a `patch`; only a line's first release takes something away, marked `Breaking:` in its changelog (ADR-0339).
`pnpm check` holds the line.
Why: whoever installs the package sees by the number which SkillCDN it goes with, where a console on one line may not read a deployment of another; changesets bump one minor and the lines come one at a time, so the tooling writes the number; a publish is proved by the short-lived identity of its job.
Rejected: a version of the console's own, which says nothing of the deployment it goes with; versions derived from commit messages, which say what changed in the repository and not what a package's users need to know; a token stored as a repository secret, long-lived; a `minor` for a breaking change of the console's own, which then no longer names the line;
the packages it is built on pinned exactly, so that each patch of SkillCDN needs a change here.
Spec: [versions.md](../specs/versions.md), "The line and the floors" and "The changelog's marks"; [sharing-main.md](../agreement/sharing-main.md), "Releases".

## ADR-0339: From 0.9.0 a release keeps what its users rely on, and takes it away only with a line's notice

From 0.9.0, the first beta release, a release keeps what its users rely on: the REST API, the `console` command, an agent account's machine, the contract of a plugin, an installation's variables, roles and data, and a command and a console of lines next to each other.
A patch mends and adds.
Something covered goes in three steps: a release announces it (`Deprecated:`), both ways work to the end of that line, and a line's first release, the next at the earliest, takes it away (`Breaking:`).
Sooner come only the mend of a fault (`Security:`) and what something outside ended (`Forced:`).
An installation that moved up runs the release it ran before, of its line or the line before.
The words written for a model or a person, the pages, the numbers a release tunes, what the package exports beside the API and the plugin contract, and in 0.9 what the new drivers `codex-cloud` and `claude-cloud` take and do, are not covered.
Why: from beta, people who were not there when a thing was built run agents and installations on it, and each pays for a break alone; a line is the one step at which an operator already reads before moving.
Rejected: a promise from 1.0 only, which leaves those who come in beta with none; a count of releases or of days of notice, since the lines come as SkillCDN's do; covering the components, which would hold the pages still; a pre-release suffix, which says of every release that it may break.
Spec: [stability.md](../specs/stability.md), "What is covered", "Changing something covered" and "What is not covered".

## ADR-0341: `pnpm check` holds the changelog's marks and the floors to what a release keeps

A `Breaking:` entry fails `pnpm check` in a patch, and where it names no release of the line before under which the changelog holds a `Deprecated:` entry; 0.9.0, before which nothing was promised, names none.
A `minor` changeset fails where the `@skillcdn/*` packages do not move to the next line, and a version, a line before or a floor the changelog does not name fails: from 0.9.0 no line is skipped, since a console takes the commands of the line before.
A floor (ADR-0038) is raised by the entry that names it and its new value, `The oldest command is 0.9.5.`, and by no other that is pending: one that begins `Security:` or `Forced:`, or `Breaking:` at a line's first release; one raised to the lowest version the rule of two lines takes needs none, and an entry that names a value the floor does not stand at fails.
The marks are four, read by the runner's own reader of a changelog's form; a line that begins with the word of one and is not the mark fails, and a change to what no release keeps carries none.
Why: the promise (ADR-0339) is kept by whoever writes a change, an agent as often as a person, at the moment the changeset is written; a rule that stands in a document alone is the one a session did not read, and a break that ships as a patch reaches every installation that trusted the number.
Rejected: a version set by hand over a line never published; reading whether an announcement speaks of what went, which a person does;
a mark for a change to what is not covered, which every entry about a page would carry; refusing every break in a patch, where the mend of a fault must go.
Spec: [versions.md](../specs/versions.md), "The changelog's marks" and "The line and the floors"; [stability.md](../specs/stability.md), "How it is held".

## ADR-0342: What was released is the baseline, and what goes from it is named with its changeset

The step that versions a release writes the surface records (ADR-0340) and the two floors as they stand into `scripts/surface-baseline.json`, once a version, with a digest of the snapshot of the REST schemas it takes (ADR-0043).
From 0.9.0 on `pnpm check` refuses a line of the baseline that a record no longer holds and a break of that contract, unless `scripts/taken-away.json` names it under a pending changeset that begins `Breaking:`, `Security:` or `Forced:`; and a snapshot, or a baseline, that is not the last release's.
A name that is still there, or whose changeset is not pending or has no such mark, is refused too, and the step empties the list.
So is a new line that asks for more, a key that must be there or a bound where there was none, or that gives a default to what stood for nothing where it was left out; a wider bound passes, and a line that takes all it took in another form is named with a sentence of why in `scripts/surface-widened.json`.
What is added is written down at the next release, and kept from then on.
Why: a record is written again by one command, so a name dropped in a patch passed every check with the record beside it, and people and agents push to `main` with nobody reading the diff first; what was released is the one thing a change cannot write anew.
Rejected: the package of the last release from the registry, or a tag of it, which a check without a network or a history cannot read; a mark alone, which while a line is adopted is pending for weeks and lets every other name go unseen; the lines in the changeset itself, which its readers would be handed.
Spec: [stability.md](../specs/stability.md), "How it is held".

## ADR-0294: The package leads to the documentation of its own version, in its own files first

The package's own files come first for an agent: the first page, the skills, the specifications and the changelog it carries are the version installed, and need no network.
The whole, with the architecture and the decisions the package leaves out, is the repository's pack, read through SkillCDN at the tag of the release, at an address that names the version.
The package's README says both near its top, with a word that its own links lead to the default branch, and `console --version` says both for the version it is, beside the line a script reads and not in it.
Why: the README's links lead to the default branch, which describes what is next, so an agent on an earlier version reads there of flags and routes its version has not, while the package carries what its version is.
Rejected: rewriting the README's links to the tag at each release, a step in the release workflow and a README that differs from the repository's, left until the words prove not enough; a line in `console help`, which every session that asks for help would pay for, within a bound that is nearly full; the address on standard output beside the version, which changes what a script reads.
Spec: [cli/serve-and-desk.md](../specs/cli/serve-and-desk.md), "Commands for the command itself"; [packages/console/README.md](../../packages/console/README.md), "The skills, for an agent".

## ADR-0175, ADR-0300: The console is listed in the directories of AI apps as one plugin, under the product's name

The directories are given one plugin in the two formats they take: a connection to the pack's public address and one skill, the way in.
Each format has a folder that holds nothing its directory does not take: `listing/plugin`, read from this repository, and `listing/chatgpt`, which a script packs as a ZIP with the skill, kept once in the first.
The console's skills are not copied in: they are read through the connection as they stand, with the rules of the pack's manifest.
The listing stands under the product's name, SkillCDN Console, written as a name in every language, and says first that it is the console's guide, not the console.
The plugin is no part of the pack, the package or the image; `pnpm check` holds it to what the directories take, and who submits it stays out of the repository.
Why: a directory lists a plugin, found by its name and added with one press; skills copied into a plugin lose those rules and their links, and stay as a review saw them; a name of the listing's own is a second name for one thing.
Rejected: the repository's root as the plugin, whose connection file would connect whoever works in a checkout; one folder for both formats, which a directory refuses for the other's connection; the skill in both folders, two copies to hold alike; the name with "Guide" in it, which the subtitle says; translating the name, found then under none of its spellings.
Spec: `listing/README.md`, "The plugin's files", "The words" and "Where it goes".

## ADR-0297: The listing speaks to a person who is no developer, and one page says a person's part of each step

The listing's words are for a person who is no developer, in skillcdn.ai's voice: each thing the plugin offers is said as what it explains, never as work it does, and no price is named, which the test holds.
One page, `docs/a-persons-guide.md`, says a person's part of each step, from trying the console to running one for a team, and where it and a skill differ the skill is right.
An AI that runs no commands reads that page, and a skill only for a detail it leaves out; the plugin's skill sends it there first.
The repository is a marketplace of its one plugin, by a file at its root: a list, no plugin, which connects nothing for whoever works in a checkout.
Why: a skill is written to the agent that carries a step out, so a chat app answers a person from one only after pages of no use to them; a stranger reads words on what the console does as work the plugin does, and a directory refuses a listing that promises what it does not do; the line that installs the plugin names a marketplace.
Rejected: a page for a person per skill, four pages to keep; the skills rewritten with the person's part first, which are right for the agent they are written to; the plugin in another repository's marketplace only, which its install line would then name.
Spec: `listing/README.md`, "The words" and "The plugin's files"; [start.md](../start.md), "Where you run no commands".

## ADR-0351: Each directory's listing says what that listing does, in words of its own

Every full description says that the listing is a guide that only reads the console's public guides, asks for no sign-in and reaches no live board, and a short one that it is a guide; a step the guide explains is carried out elsewhere, never as the listing's work.
Each directory has a description and a version of its own; the name, the publisher, the links and the keywords are one fact, held equal.
The test takes a statement in whatever sentence says it, and tells a price from a word on what a step costs.
Why: a directory reviews a listing against what its connection does, and one description for two apps carries one app's words into the other's; a check bound to one sentence refuses a truer one.
Rejected: one description held equal in both manifests; the words of a portal's form kept at the portal, read by no test; refusing every word on cost, which the guide's answer on a team's console needs.
Spec: `listing/README.md`, "The words" and "What is typed at Claude's portal".
