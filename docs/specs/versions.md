# Spec: versions

- Status: **Built** ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md), [ADR-0038](../adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md),
  [ADR-0220](../adr/0220-a-runner-installs-a-newer-command-itself-where-it-knows-how-and-tells-its-agent-only-where-it-could-not.md) and the records they name).
- Where things live: the floors, the headers and the judgement of a version in `packages/console/src/compat.ts`; the snapshot of the REST contract in `scripts/check-rest-compat.mjs` and `scripts/rest-schemas.snapshot.json`;
  how a changelog entry is marked in `.changeset/README.md`; what a runner does for a newer command in `packages/console/src/runner/runner.ts`, and how it installs one in `packages/console/src/cli/install.ts`.

How the console and the commands that speak to it, a person's and the one each agent account's runner runs from, go together by version, and what moves each of them when a version comes out.

## The line and the floors

A version is SkillCDN's line, its major and minor, with a patch of the console's own ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)).
Within a line the command and the console go together, whatever the patch;
each side names the oldest version of the other it works with, the console's floor on the command (`CLIENT_POLICY.atLeast`) and the command's on the console (`CONSOLE_AT_LEAST`), and a release that changes what passes between them raises the floor of the side it breaks for,
its changeset beginning `Breaking:` ([ADR-0038](../adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md)).
A console refuses the commands of another line.
`console whoami` says both versions and the floor.

## What every answer says

The command names its version on every request, and every answer under `/api` says the console's version (`console-version`) and the range of commands it takes (`console-client-range`).
A command outside the range is refused with `426`, `client.outdated` or `client.too_new`, and the command refuses a console below its own floor itself, as `console.outdated` ([rest.md](rest.md#conventions)).
A runner reads the console's version off the answers it gets anyway, and asks nothing more.

## The contract, held to a snapshot

`pnpm check` compares the REST schemas as built with a snapshot taken at the floors, and fails on what an older command could not read or send,
and on a field an answer must carry now that a console at the floor leaves out ([ADR-0043](../adr/0043-the-rest-contract-is-held-to-a-snapshot-taken-at-the-floors.md), [ADR-0130](../adr/0130-the-rest-check-holds-an-answer-to-what-a-console-of-before-sends.md)).
The change that moves a floor takes the snapshot again, with `pnpm snapshot:rest`.

## The changelog's marks

The changelog is the changesets of each release, and three marks are read in it: `Breaking:` begins the entry of a change to what exists ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md));
`Agent accounts:` begins what an agent account set up before the version does itself for it ([ADR-0187](../adr/0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md));
and `Why:` begins what explains it, said after what is to be done ([ADR-0205](../adr/0205-of-what-an-update-asks-of-an-agent-account-what-is-to-be-done-is-said-first-and-whole-and-what-is-cut-is-the-explanation.md)).
`.changeset/README.md` says how each is written.
The package carries its changelog, and an account's runner hands the account what its update asks after the update, as [runner.md](runner.md#a-sessions-life) says:
whatever moved its command, by itself, by its agent or by a person, the runner on the new version reads the changelog from the version it kept, and hands every `Agent accounts:` item of every version after that one, whole, with the next message, or in a file under the desk's `work/` that the message names where it comes to more than a message carries.
It keeps the version once the product took the message, so an update made before the account was told of the one before is said once, from the version it kept ([ADR-0221](../adr/0221-what-an-update-asks-of-an-agent-account-is-handed-whole-in-the-message-where-it-fits-and-else-in-a-file-the-message-names.md)).

## A runner and a newer command

- **Where it knows how, it installs the newer command itself** ([ADR-0220](../adr/0220-a-runner-installs-a-newer-command-itself-where-it-knows-how-and-tells-its-agent-only-where-it-could-not.md)): the console's version, where that is three numbers newer than its own, with the package manager that installed its command, whether the console refuses it as too old or takes it, at work or at rest.
  It takes the update between two turns and its service starts it again ([ADR-0101](../adr/0101-a-runner-ends-for-an-update-of-its-command-and-its-service-starts-it-again.md)), and its agent is told nothing of it.
  A command run from a checkout or fetched for the moment installs nothing itself.
- **Where it cannot, or could not, its agent installs it**:
  told with the next message it is handed, or woken for it at rest ([ADR-0182](../adr/0182-a-runner-says-of-a-version-what-can-be-acted-on-when-it-can-be-a-newer-command-with-the-next-message-and-an-untried-product-where-something-went-wrong.md),
  [ADR-0204](../adr/0204-a-runner-wakes-an-agent-at-rest-once-for-a-newer-command.md)), and, where the console refuses the runner, in the session that is open; once a version, with why the runner could not and the line that installs it.
- **The product is the agent's to keep current**: its runner tells it after every update of the command and once a week ([ADR-0206](../adr/0206-an-agent-account-keeps-its-product-current-its-runner-says-when-and-names-a-changed-version-where-the-product-does-not-start.md)).

[runner.md](runner.md#a-sessions-life) says each of these as the runner does it.

## A deployment

1. **The console first.**
   It takes the commands of its line from its floor, so nothing stops while the rest follows.
2. **Then the agent accounts' commands,** which move by themselves: a runner that installs its own updates does so within a heartbeat of the console's first answer that names the new version, and one that does not tells its agent, which moves within a day of work.
3. **Then a person's command,** which says once a day that a newer one exists, with the line that installs it.

**A console of the next line is deployed only once every account's runner installs its own updates**, a runner of 0.6.6 or later run from an install for the machine or a project: a console of the next line refuses the commands of the line before, and a runner of 0.6.5 or before refused with no session open stays refused until someone goes to its machine.
Each account's runner version is on its page, under Settings, Runner (`/agents/<handle>/settings`), and `console agent <handle>` prints it as `runner: <version> on <machine>`.
A runner of 0.6.5 or before is moved within its line first, by the console of its line, which it tells its agent of; one run from a checkout or fetched for the moment is updated by hand.

## What was kept for a version before

What the console or the command keeps only for a version of before, a column, a route or a field read where an older side sends it, is taken out once that version is no longer taken: by a migration, for what the database holds, in the release that raises the floor past it.
