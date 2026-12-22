# Sharing `main`: changesets, other agents, Dependabot's pull requests and releases

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)), whose "Commits and pushes" says how a commit of your own reaches `main`.
Read this page before you write a changeset, work beside another agent, land a pull request of Dependabot's or release.

## Changesets

A changeset is `patch` within a line of SkillCDN, its entry starting with `Breaking:` where it changes what exists; `minor` only to adopt the next line of SkillCDN; never `major` while the major is 0 ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)).
What an agent account set up before must do itself for the version is a paragraph or a list item there that begins `Agent accounts:`, written to the account, what is to be done first and whole and what explains it after,
in a paragraph that begins `Why:` ([ADR-0205](../adr/0205-of-what-an-update-asks-of-an-agent-account-what-is-to-be-done-is-said-first-and-whole-and-what-is-cut-is-the-explanation.md)),
which its runner hands it after the update ([ADR-0187](../adr/0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md)).
`.changeset/README.md` shows the file and what an entry is marked with.

## Working alongside other agents

- Concurrent tasks on one machine each get their own git worktree (a worktree needs its own short-lived local branch; rebase it onto `main` and push when done).
- Never `git stash` where several worktrees are at work: the stash is one list for all of them.
  Keep what is not ready in a commit on the worktree's branch or in a patch file ([gotchas](gotchas.md)).
- Hot files (`pnpm-lock.yaml`, the catalog, `docs/roadmap.md`, the root `AGENTS.md`) conflict easily: keep edits minimal and rebase before pushing.
- When two people both add migrations, whoever pushes second rebases and regenerates their migration.
- Do not "fix" another task's work in passing.
  Open an issue or leave a `TODO(#issue)`.

## Dependabot's pull requests

Dependabot proposes the updates ([`.github/dependabot.yml`](../../.github/dependabot.yml)): weekly, in groups (the toolchain; the runtime's minors and patches; the actions; the images), under a cooldown of the same three days.
It leaves alone `@skillcdn/*`, since a line of SkillCDN is adopted by decision ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)), `zod`, which follows `@skillcdn/core` (see [the gotchas](gotchas.md)), and the majors of Node.js, `@types/node` and PostgreSQL, which move by hand.
A proposal is a change like any other: `pnpm check` runs on it, and it is merged when green.

## Releases

`@skillcdn/console` is versioned from changesets and published by the release workflow through the registry's trusted publishing ([ADR-0007](../adr/0007-the-package-is-published-through-trusted-publishing-and-versioned-on-the-core-line.md)): pending changesets become one version pull request, and merging it publishes.
The version's major and minor are SkillCDN's, the one version of the main repository's packages the console is built on, declared in every manifest and resolved by the lockfile, and its patch the console's own;
the lines are adopted in order, one `minor` each, and `pnpm check` holds the rule ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)).
The first version is published by a maintainer by hand ([deploy/README.md](../../deploy/README.md#repository-settings-checklist)).
The image of a release follows its package: the same workflow builds it from the same commit and pushes it to the repository's own container registry, at the package's version, with the token of its job ([ADR-0092](../adr/0092-the-image-of-a-release-is-published-and-the-smallest-install-is-made-from-a-bundle.md)).
A deployment's own images are built and pushed outside this repository.

A version pull request is merged only once its own check passed: it is the first place where the console is the new version, and what reads the package's version can pass every check on `main` and fail there ([gotchas](gotchas.md)).
