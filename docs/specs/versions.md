# Spec: versions

- Status: **Built** ([ADR-0034](../adr/repository.md), [ADR-0038](../adr/cli.md),
  [ADR-0220](../adr/runner.md) and the decisions they name).
- Where things live: the floors, the headers and the judgement of a version in `packages/console/src/compat.ts`; the snapshot of the REST contract in `scripts/check-rest-compat.mjs` and `scripts/rest-schemas.snapshot.json`;
  how a changelog entry is marked in `.changeset/README.md`; what a runner does for a newer command in `packages/console/src/runner/runner.ts`, and how it installs one in `packages/console/src/cli/install.ts`.

How the console and the commands that speak to it, a person's and the one each agent account's runner runs from, go together by version, and what moves each of them when a version comes out.

## The line and the floors

A version is SkillCDN's line, its major and minor, with a patch of the console's own ([ADR-0034](../adr/repository.md)).
Within a line the command and the console go together, whatever the patch;
each side names the oldest version of the other it works with, the console's floor on the command (`CLIENT_POLICY.atLeast`) and the command's on the console (`CONSOLE_AT_LEAST`), and a release that changes what passes between them raises the floor of the side it breaks for,
its changeset beginning `Breaking:` ([ADR-0038](../adr/cli.md)).
A console refuses the commands of another line.
Its policy may also refuse single versions of the command outright, for a release whose command is wrong (`CLIENT_POLICY.refused`), and a floor outside the range the console takes without one is ignored: a policy narrows that range and never widens it ([ADR-0025](../adr/cli.md)).
From 1.0 a console takes the commands of its major and a minor within one, either way ([cli/signing-in.md](cli/signing-in.md)), and a breaking change of the console's own comes with SkillCDN's next major, as those of the main repository's packages do ([ADR-0034](../adr/repository.md)).
`console whoami` says both versions and the floor.

## What every answer says

The command names its version on every request, and every answer under `/api` says the console's version (`console-version`) and the range of commands it takes (`console-client-range`).
A command outside the range is refused with `426`, `client.outdated` or `client.too_new`, and the command refuses a console below its own floor itself, as `console.outdated` ([rest.md](rest.md#conventions)).
What a runner older than the range writes of the session it has open is taken still, so that a session's record is whole across the move.
A runner reads the console's version off the answers it gets anyway, and asks nothing more.

## The contract, held to a snapshot

`pnpm check` compares the REST schemas as built with a snapshot taken at the floors, and fails on what an older command could not read or send,
and on a field an answer must carry now that a console at the floor leaves out ([ADR-0043](../adr/cli.md), [ADR-0130](../adr/cli.md)).
The change that moves a floor takes the snapshot again, with `pnpm snapshot:rest`: floors in `compat.ts` that differ from those the snapshot was taken at fail the check until it is.
The snapshot does not catch a route or a field of a request that the command relies on the console having, an answer of an older console that the command's schema refuses for another reason than a field it requires, or a change of meaning behind an unchanged shape: for those `CONSOLE_AT_LEAST` stays the author's care.
A snapshot taken again with no floor moved hides a break, and shows in review as a change to the generated file beside none to `compat.ts`.

## The changelog's marks

The changelog is the changesets of each release, and three marks are read in it: `Breaking:` begins the entry of a change to what exists ([ADR-0034](../adr/repository.md));
`Agent accounts:` begins what an agent account set up before the version does itself for it ([ADR-0187](../adr/runner.md));
and `Why:` begins what explains it, said after what is to be done ([ADR-0205](../adr/runner.md)).
`.changeset/README.md` says how each is written.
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
   Within a line it takes the commands from its floor, so nothing stops while the rest follows; a console of the next line refuses the commands of the line before at once ([below](#to-the-next-line)).
2. **Then the agent accounts' commands,** which move by themselves: a runner that installs its own updates does so within a heartbeat of the console's first answer that names the new version, and one that does not tells its agent, which moves within a day of work.
3. **Then a person's command,** which says once a day that a newer one exists, with the line that installs it.

Nothing moves a command back by itself: a runner installs a newer version and never an older one ([ADR-0220](../adr/runner.md)).
So where a console goes back past a release whose command works with no console before it, each machine's command is put back by hand with the image, as the [rollout contract](../../deploy/README.md#rollout-contract) says.
A desk whose `runner.json` names a wake source the older command does not have is refused whole by it, and its runner starts no session: that name is taken out of `wake` by hand as the command goes back, and put back going forward.
What the newer runner kept under the desk's `work/` is read as far as the older command knows it, and the file of a source it does not have stays for the newer one.

### To the next line

A console of the next line refuses every command of the line before with `426`, and leaves off every plugin whose `console` range does not admit it.
So a move from one line to the next, from 0.7 to 0.8 say, is made in one sitting and in this order:

1. **Each plugin is published for the new line:** its manifest's `console` range raised, its web bundle built with that line's package.
2. **Every agent account's runner is one that installs its own updates**, as one run from an install of the command for the machine or a project does.
   A runner the console refuses that installs nothing itself, with no session open, stays refused until someone goes to its machine.
   Each account's runner version is on its page, under Settings, Runner (`/agents/<handle>/settings`), and `console agent <handle>` prints it as `runner: <version> on <machine>`.
   One run from a checkout, fetched for the moment, or installed where its OS account may not write is updated by hand.
3. **The image is built with those plugins, and its `migrate` runs to its end**, before anything of the new version starts, as the [rollout contract](../../deploy/README.md#rollout-contract) says.
4. **The new `api` and `worker` start.**
5. **Each machine's command is updated:** `npm install -g @skillcdn/console@<version>`, or as it was installed.
   A runner installs it itself and its service starts it again, and its account's page then says the new version; one started by hand is started again by hand.
6. **Every page left open in a browser is loaded again.**
   A page opened on a version later than 0.8.0 says in its head that there is a new version, and loads it at a press.
   A page of the line before may listen to what the new console no longer answers: a project's page of 0.7 on a console of 0.8 shows nothing that others do, and does not say so.

## What was kept for a version before

What the console or the command keeps only for a version of before, a column, a route or a field read where an older side sends it, is taken out once that version is no longer taken: by a migration, for what the database holds, in the release that raises the floor past it.
What the move itself passes through is kept for one line more, with a comment where it stands that says which path needs it and when it goes:

- **A runner or a command of the line before** is refused with `426` before what it sent is read, so nothing of a request or an answer is kept for it but the record of a session.
  A session its runner has open is written to its end by that runner: `restTranscriptBatchInputSchema`, `restAgentSessionEndInputSchema`, the form of a picture and the session's answer are read and spoken as the line before does, for one line more.
  Where a line cannot, that runner's part of the record is refused and missing, and nothing else breaks.
  A runner reads the version to install off the refusal, installs it and starts again on what the line before wrote to its machine: the credentials, its state, the desk's `runner.json`, and what it had not sent.
  Each of those files is read as that line wrote it; the credentials file, which nothing rewrites until something new is kept, in its first shape too ([cli/signing-in.md](cli/signing-in.md)).
- **A page left open in a browser** names no version and is not refused: it goes on with the script it was loaded with until someone loads it again, which one opened on a version later than 0.8.0 asks for in its head.
  So an answer keeps every field that page's schemas ask for (`size` of a plugin's widget), and a request takes what it sends (`deciderId` of a decision asked).
  A page or a custom console of a version before 0.8.2 reads no list that holds an event of a kind it does not know, the notifications of a plugin's notice among them ([ADR-0337](../adr/decisions-and-notifications.md)): from that version on a kind is read as a word.
- **What the database holds** of a version before, an event, a transcript's line, a task's title, is read as it was written for as long as it is kept, whatever the floors.
