# Spec: versions

- Status: **Built** ([ADR-0034](../adr/repository.md), [ADR-0038](../adr/cli.md),
  [ADR-0220](../adr/runner.md) and the decisions they name).
  What a release keeps from one version to the next is [stability.md](stability.md); this page is how the versions go together and what moves each of them.
- Where things live: the rule, the floors, the headers and the judgement of a version in `packages/console/src/compat.ts`; the snapshot of the REST contract in `scripts/check-rest-compat.mjs` and `scripts/rest-schemas.snapshot.json`, with `scripts/rest-gains.json`;
  how a changelog entry is marked in `.changeset/README.md`, and what `pnpm check` holds of the marks, the lines, the floors and the names of the last release in `scripts/check-version-line.mjs`, with `scripts/surface-baseline.json`, and what goes of either in `scripts/taken-away.json`;
  what a runner does for a newer command in `packages/console/src/runner/runner.ts`, and how it installs one in `packages/console/src/cli/install.ts`.

How the console and the commands that speak to it, a person's and the one each agent account's runner runs from, go together by version, and what moves each of them when a version comes out.

## The line and the floors

A version is SkillCDN's line, its major and minor, with a patch of the console's own ([ADR-0034](../adr/repository.md)).
From 0.9.0 a command and a console go together where their lines are the same or next to each other, whatever the patch ([ADR-0038](../adr/cli.md)): a console of 0.10 takes the commands of 0.9, 0.10 and 0.11, and a command of 0.10 works with the consoles of the same three.
So a console moves to the next line, and back, while the commands on its machines stay where they are.
Neither side takes anything before 0.9.0, and a major is a boundary: 1.0 goes with 1.0 and 1.1.
A version before 0.9.0 went by its line alone, and is judged so.

Each side also names the oldest version of the other it works with, the console's floor on the command (`CLIENT_POLICY.atLeast`) and the command's on the console (`CONSOLE_AT_LEAST`); both are `0.9.0`.
A floor stays where it is through the patches of a line, since a command that was answered is answered by the next release ([stability.md](stability.md#the-command-and-the-console-together)).
It moves at a line's first release.
The rule of two lines moves it there by itself, to the first version of the line before, and that asks for no mark: 0.11.0 has both floors at 0.10.0, whether or not anything was taken away.
Further, to a release of the line before no later than the one that announced what the line takes away, it moves under an entry that begins `Breaking:`; and at any other time only with a mend that cannot wait, under one that begins `Security:` or `Forced:`.
That entry says which floor it raises and to what, `The oldest command is 0.9.5.` or `The oldest console is 0.9.5.`, so that whoever installs the release reads it in the changelog.
`pnpm check` holds a floor to a version the rule takes and the changelog names, the package's line or the line before and never before 0.9.0 ([ADR-0341](../adr/repository.md)).
It refuses one left below what the rule takes, one raised above that and above where the last release had it with no pending entry that names it and its new value, whatever else is pending, one raised past the release that very entry names as its announcement where it begins `Breaking:`,
and one raised to the very version being made unless such an entry says that it could not wait; the first release of a major, which takes nothing of the major before, raises both under `Breaking:`.
It refuses a pending entry, too, that names a value the floor does not stand at, since the changelog would then say that something is refused which is not.

The console's policy may also refuse single versions of the command outright, for a release whose command is wrong (`CLIENT_POLICY.refused`), and a floor outside the range the console takes without one is ignored: a policy narrows that range and never widens it ([ADR-0025](../adr/cli.md)).
`console whoami` says both versions and the floor.

## What every answer says

The command names its version on every request, and every answer under `/api` says the console's version (`console-version`) and the range of commands it takes (`console-client-range`).
A command outside the range is refused with `426`, `client.outdated` or `client.too_new`, and the command refuses a console below its own floor itself, as `console.outdated` ([rest.md](rest.md#conventions)).
What a runner older than the range writes of the session it has open is taken still, so that a session's record is whole across the move.
A runner reads the console's version off the answers it gets anyway, and asks nothing more.

## The contract, held to a snapshot

`pnpm check` compares the REST schemas as built with the snapshot the last release took of its own, and fails on what an older command could not read or send,
and on what a console of before answers that this command reads no longer: a field that must be there now, a word, a `null` or a member of a choice that went, a narrower bound ([ADR-0043](../adr/cli.md), [ADR-0130](../adr/cli.md)).
It fails as well on what a request gained that a console of before refuses: a word in a closed list, a `null`, a wider bound, a field that may be left out now,
and a key of an object that refuses the ones it does not know, as an agent account's settings do however far in.
The console takes such a gain from its next release on, whichever that is, and nothing sends it to a console of before: `scripts/rest-gains.json` says so, with one sentence of who sends it and to which console, which a person reads.
A command sends it by the version every answer names (`console-version`), or to every console once each it works with takes it.
The step that versions a release takes the snapshot and empties that list.
Nobody takes it by hand once 0.9.0 is out: a snapshot that is not the last release's is refused, and a change that breaks the contract names what it breaks, as the check prints it, in `scripts/taken-away.json`, under the pending changeset that begins `Breaking:`, `Security:` or `Forced:` for it.
A name that begins `*.` stands for the end of a line, so that a field that stands in many schemas is named once.
The snapshot does not catch a route, or a field of a request or of an answer, that the command relies on the console having, what a schema refuses by a function of its own, or a change of meaning behind an unchanged shape: for those `CONSOLE_AT_LEAST` stays the author's care.
Nor does it see a word a command puts in a query that an older console does not know: what each route reads of its query is recorded, and held against narrowing alone.

Until 0.9.0 is versioned the snapshot is of no release: what a request gains is not asked about, and a change that breaks something takes the snapshot again itself, with `pnpm snapshot:rest`, under a changeset with one of the three marks.

## The changelog's marks

The changelog is the changesets of each release, and these marks are read in it, each at the beginning of a paragraph or of a list item:

| Mark | What it begins |
|---|---|
| `Breaking:` | What takes away or changes something a release keeps. Only in a line's first release, and it names the release that announced it, `Announced in 0.9.4.`: `pnpm check` refuses it in a patch, and where the changelog holds no `Deprecated:` entry under that release ([ADR-0341](../adr/repository.md)). |
| `Deprecated:` | The announcement of that, a line ahead: what goes, what takes its place, and in which release it goes. |
| `Security:` | The mend of a fault that could not wait for a line, with what is different for someone who relied on how it was. |
| `Forced:` | What something outside the console ended: a git host, a messenger, an agent's product. |
| `Agent accounts:` | What an agent account set up before the version does itself for it ([ADR-0187](../adr/runner.md)). |
| `Why:` | What explains such an item, said after what is to be done ([ADR-0205](../adr/runner.md)). |

[stability.md](stability.md#changing-something-covered) says when each of the first four is due, and `.changeset/README.md` how each is written.
The package carries its changelog, and an account's runner hands the account what its update asks after the update, as [runner/updates.md](runner/updates.md) says:
whatever moved its command, by itself, by its agent or by a person, the runner on the new version reads the changelog from the version it kept, and hands every `Agent accounts:` item of every version after that one, whole, with the next message, or in a file under the desk's `work/` that the message names where it comes to more than a message carries.
It keeps the version once the product took the message, so an update made before the account was told of the one before is said once, from the version it kept ([ADR-0221](../adr/runner.md)).

## A runner and a newer command

- **Where it knows how, it installs the newer command itself** ([ADR-0220](../adr/runner.md)): the console's version, where that is three numbers newer than its own, with the package manager that installed its command, whether the console refuses it as too old or takes it, at work or at rest.
  It takes the update between two turns and its service starts it again ([ADR-0101](../adr/runner.md)), and its agent is told nothing of it.
  A command run from a checkout or fetched for the moment installs nothing itself.
- **Where it cannot, or could not, its agent installs it**:
  told with the next message it is handed, or woken for it at rest ([ADR-0182](../adr/runner.md),
  [ADR-0204](../adr/runner.md)), and, where the console refuses the runner, in the session that is open; once a version, with why the runner could not and the line that installs it.
- **The product is the agent's to keep current**: its runner tells it after every update of the command and once a week ([ADR-0206](../adr/runner.md)).

[runner/updates.md](runner/updates.md) says each of these as the runner does it.

## A deployment

1. **The console first.**
   It takes the commands of its own line and of the line before from its floor, so nothing stops while the rest follows.
2. **Then the agent accounts' commands,** which move by themselves: a runner that installs its own updates does so within a heartbeat of the console's first answer that names the new version, and one that does not tells its agent, which moves within a day of work.
3. **Then a person's command,** which says once a day that a newer one exists, with the line that installs it.

Nothing moves a command back by itself: a runner installs a newer version and never an older one ([ADR-0220](../adr/runner.md)).
A console that goes back needs none moved: it takes the commands of the line after its own as it takes those of the line before, and a command that went ahead lacks only what the console of before does not have.
The one case that asks for a hand is a console gone back past the floor a newer command names, where a release raised it: that command refuses the console as too old, and each machine's command is put back with the image, as the [rollout contract](../../deploy/README.md#rollout-contract) says.
Where a command does go back, an account whose settings name a wake source or a driver the older command does not have is run by it no more: its runner says which and ends, and the name is taken out with `console agent settings` as the command goes back, and put back going forward ([An agent account's settings](runner/settings.md)).
What the newer runner kept under the desk's `work/` is read as far as the older command knows it, and the file of a source it does not have stays for the newer one.

### To the next line

From 0.9 a console moves to the next line as it moves to a patch, in the order above, and a line's first release asks four things more.

1. **Its changelog is read first.**
   Every entry that begins `Breaking:` says what the line took away and what to do; each was announced in the line before, behind `Deprecated:`.
2. **Each plugin is published for the new line** before the image is built with it: its manifest's `console` range raised, its web bundle built with that line's package.
   A console leaves off every plugin whose range does not admit it, and `console-plugin init` writes a range that ends with the line ([plugins/authoring.md](plugins/authoring.md)).
3. **A command the first release no longer takes is updated.**
   Where the release raised the console's floor, a command below it is refused with `426` and the line that installs the console's version.
   A runner that installs its own updates does so on that answer.
   One that installs nothing itself, with no session open, stays refused until someone goes to its machine: each account's runner version is on its page, under Settings, Runner (`/agents/<handle>/settings`), and `console agent <handle>` prints it as `runner: <version> on <machine>`.
4. **Every page left open in a browser is loaded again.**
   It says in its head that there is a new version, and loads it at a press.

The console itself skips no line: from 0.9.0 each has a release of its own, so there is always a command that goes with the console of before and the one after ([sharing-main.md](../agreement/sharing-main.md#releases)).
An installation takes them one by one as well, each by the four things above: `install.sh --update` names the next one and what its changelog is read for, where more than one is out too.
A console two lines on takes no command of the line it left, so every command moves in the same sitting, and what the line between announced is gone ([stability.md](stability.md#an-installation)).
Where one machine's command serves several consoles, the consoles move first and the command after them: it works with a console a line behind and a line ahead.

### From 0.8 to 0.9

A console of 0.9 takes no command of 0.8 and leaves off every plugin published for 0.8, so this move is made in one sitting, the last within 0.x that is.
The first release of 1.0 asks for one again, since a major is a boundary.

1. **Each plugin is published for 0.9**, its range raised and its web bundle built with 0.9's package.
2. **Each agent account's runner** is one that installs its own updates, or is noted down to be updated by hand.
3. **The console moves**: a backup, the image built with those plugins, its `migrate` to its end, the new `api` and `worker`.
4. **Then each machine's command** (`npm install -g @skillcdn/console@<version>`, or as it was installed), which a runner that installs its own updates does itself.
5. **Every page left open** in a browser is loaded again.

Going back to 0.8 takes the commands and the plugins back with the image, and no release promises that a console of 0.8 runs on the database a console of 0.9 migrated: it goes back to the backup.
The changelog's entry of 0.9.0 says the same steps, for whoever reads nothing else.

## What was kept for a version before

What the console or the command keeps only for a version of before, a column, a route or a field read where an older side sends it, stays for as long as an installation may move back to a release that uses it or the console takes a command that does ([stability.md](stability.md#an-installation)).
So a migration takes away only what no release of its line and of the line before uses, and a route or a field goes in the three steps of [stability.md](stability.md#changing-something-covered).
A comment where such a thing stands says which path needs it and when it goes.

- **A command or a runner the console takes**, of its line or of a line next to it, reads and sends what the REST API keeps, held by the snapshot above.
- **A runner the console no longer takes**, one of 0.8 at a console of 0.9 say, is refused with `426` before what it sent is read, so nothing of a request or an answer is kept for it but the record of a session.
  A session it has open is written to its end by that runner: `restTranscriptBatchInputSchema`, `restAgentSessionEndInputSchema`, the form of a picture and the session's answer are read and spoken as the line before does.
  Where a line cannot, that runner's part of the record is refused and missing, and nothing else breaks.
  A runner reads the version to install off the refusal, installs it and starts again on what the release before wrote to its machine: the credentials, its state, the desk's `runner.json`, and what it had not sent.
  Each of those files is read as that release wrote it; the credentials file, which nothing rewrites until something new is kept, in its first shape too ([cli/signing-in.md](cli/signing-in.md)).
- **A page left open in a browser** names no version and is not refused: it goes on with the script it was loaded with until someone loads it again, which one opened on a version later than 0.8.0 asks for in its head.
  So an answer keeps every field that page's schemas ask for (`size` of a plugin's widget), and a request takes what it sends (`deciderId` of a decision asked).
  A page or a custom console of a version before 0.8.2 reads no list that holds an event of a kind it does not know, the notifications of a plugin's notice among them ([ADR-0337](../adr/decisions-and-notifications.md)): from that version on a kind is read as a word.
- **What the database holds** of a version before, an event, a transcript's line, a task's title, is read as it was written for as long as it is kept, whatever the floors.
