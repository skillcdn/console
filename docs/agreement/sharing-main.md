# Sharing `main`: changesets, other agents, Dependabot's pull requests and releases

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)), whose "Commits and pushes" says how a commit of your own reaches `main`.
Read this page before you write a changeset, work beside another agent, land a pull request of Dependabot's or release.

## Changesets

A changeset is `patch` within a line of SkillCDN; `minor` only to adopt the next line of SkillCDN; never `major` while the major is 0 ([ADR-0034](../adr/repository.md)).
A patch takes away nothing a release keeps ([stability.md](../specs/stability.md)): what goes is announced with an entry that begins `Deprecated:` and taken away in a line's first release with one that begins `Breaking:` and names the release that announced it, which `pnpm check` refuses in a patch;
`Security:` and `Forced:` begin what could not wait.
What goes under any of the three is named, line by line as `pnpm check` prints it, in `scripts/taken-away.json` under the changeset's file name ([ADR-0342](../adr/repository.md)); before 0.9.0 is out nothing is held and nothing is named.
So is what stands from now on where something was left out and stood for nothing: a variable, a key of a manifest or of `runner.json` that gets a default.
Where the line `left out =` only writes down what stood there before, `scripts/surface-widened.json` says so instead, with a sentence of why.
A floor of `compat.ts` is raised by the entry that says so, and by no other that is pending ([ADR-0341](../adr/repository.md)).
Its paragraph names which of the two and its new value: `The oldest command is 0.9.5.` for `CLIENT_POLICY.atLeast`, `The oldest console is 0.9.5.` for `CONSOLE_AT_LEAST`.
A floor that the rule of two lines moves by itself, to the first version of the line before in a line's first release, asks for no entry.
An entry that names a value the floor does not stand at is refused: where a floor is put back, or raised further under another entry, take the sentence out of the one that is left.
The entry begins `Security:` or `Forced:`, or `Breaking:` in a line's first release, as in:

```md
Security: a command before 0.9.5 wrote its token into the log of its runner. The oldest command is 0.9.5.
```

What an agent account set up before must do itself for the version is a paragraph or a list item there that begins `Agent accounts:`, written to the account, what is to be done first and whole and what explains it after,
in a paragraph that begins `Why:` ([ADR-0205](../adr/runner.md)),
which its runner hands it after the update ([ADR-0187](../adr/runner.md)).
`.changeset/README.md` shows the file and what an entry is marked with.

## Working alongside other agents

- Concurrent tasks on one machine each get their own git worktree (a worktree needs its own short-lived local branch; rebase it onto `main` and push when done).
- Never `git stash` where several worktrees are at work: the stash is one list for all of them.
  Keep what is not ready in a commit on the worktree's branch or in a patch file ([gotchas](gotchas.md)).
- Hot files (`pnpm-lock.yaml`, the catalog, `docs/roadmap.md`, the root `AGENTS.md`) conflict easily: keep edits minimal and rebase before pushing.
- When two people both add migrations, whoever pushes second rebases and regenerates their migration: a new number alone is not enough, since a database passes over one its journal says was made before the last it ran (`check-migrations.mjs` refuses it).
- A change split into several commits is checked commit by commit, each as it was committed and not as the working tree stood beside it: a file staged in parts can leave a commit that does not install.
- Do not "fix" another task's work in passing.
  Open an issue or leave a `TODO(#issue)`.

## Dependabot's pull requests

Dependabot proposes the updates ([`.github/dependabot.yml`](../../.github/dependabot.yml)): weekly, in groups (the toolchain; the runtime's minors and patches; the actions; the images), under a cooldown of the same three days.
It leaves alone `@skillcdn/*`, since a line of SkillCDN is adopted by decision ([ADR-0034](../adr/repository.md)), `zod`, which follows `@skillcdn/core` (see [the gotchas](gotchas.md)), and the majors of Node.js, `@types/node` and PostgreSQL, which move by hand.
A proposal is a change like any other: `pnpm check` runs on it, and it is merged when green.

## Releases

`@skillcdn/console` is versioned from changesets and published by the release workflow through the registry's trusted publishing ([ADR-0007](../adr/repository.md)): pending changesets become one version pull request, and merging it publishes.
The version's major and minor are SkillCDN's, the one version of the main repository's packages the console is built on, declared in every manifest and resolved by the lockfile, and its patch the console's own;
the lines are adopted in order, one `minor` each, and `pnpm check` holds the rule ([ADR-0034](../adr/repository.md)).
A line is adopted in one change: every `@skillcdn` package moves to it together, beside a `minor` changeset, and the version pull request lands on the line's `.0`.
From 0.9.0 a line is never skipped: where SkillCDN made two meanwhile, a release of the console on the line between is published first, however short its life.
A console takes the commands of the line before, so a line nobody released would leave every command in use refused; `pnpm check` refuses a version, a line before and a floor that the changelog does not name ([ADR-0341](../adr/repository.md)).
The version is written by `pnpm version-packages` alone, never by hand.
The same step writes what the release holds, its migrations, its REST schemas, its names and its floors, into the baselines under `scripts/`, and nobody else writes those ([ADR-0344](../adr/deploy.md), [ADR-0342](../adr/repository.md)).
The first version is published by a maintainer by hand ([deploy/README.md](../../deploy/README.md#repository-settings-checklist)).
The image of a release follows its package: the same workflow builds it from the same commit and pushes it to the repository's own container registry, at the package's version, with the token of its job ([ADR-0092](../adr/deploy.md)).
A deployment's own images are built and pushed outside this repository.

A version pull request is merged only once its own check passed: it is the first place where the console is the new version, and what reads the package's version can pass every check on `main` and fail there ([gotchas](gotchas.md)).
