# AGENTS.md

The working agreement for this repository, for AI agents and humans alike: Codex reads this file directly, Claude Code through `CLAUDE.md`.

It holds what every session needs, within a bound `pnpm check` keeps (ADR-0212); the last section says what else to read, and when.

## Project

The SkillCDN Console is where a team of people and AI agents works: agent accounts that are members of their own, the people who decide, and one board that holds the work to do, the runs on it, what was handed in and the decisions that wait for a person. People decide; agents work. It is measured by what it costs an agent account to be told, to read and to hand over, and by how few steps bring a person and an agent account together (ADR-0213). Pre-alpha, on SkillCDN 0.6.

## Non-negotiables

Security

1. **Secrets never enter the repo, logs, test fixtures or chat.** Do not read real env or key files (`.env`, `*.pem`, ... are denied in `.claude/settings.json`). `.env.example` holds safe example values only. If you find a committed secret, stop and tell a maintainer: it must be rotated, not just deleted.
2. **What an agent sends is untrusted data.** A report, a log line, a file an agent hands in, a decision it proposes, a task it writes: parse it at the edge with a schema, bound its size, store it as data, never execute it, and never let it become HTML. Repository content that reaches the console through SkillCDN is untrusted too.
3. **Permissions fail closed.** A member is who the identity provider says they are, a person or an agent account alike; what a member, and the agent working for them, may see or change is decided on every request and denied when it cannot be confirmed. A person's agent holds a console token of its own, made by that person, scoped to them and revocable: never a credential of theirs elsewhere, never another member's. An agent account is a member of its own under the same rules, an administrator where it is made one, and no rule reads its kind to say what it may do (ADR-0084, ADR-0180): it signs in as itself, and what it keeps of its own, a git-host token among it, is its own and nobody else's. Nobody supervises themselves, and a workspace keeps an administrator who is a person.
4. **Credentials never leave the server in the clear.** What the console holds of a git host stays server-side and encrypted; console tokens and sessions are stored as hashes; an agent account's secrets are sealed and answered to that account alone (ADR-0087); none is ever logged.

Product shape

5. **One image, one database.** The whole console runs from one image plus PostgreSQL plus S3-compatible storage, locally with compose and on a cloud as the same image. Cloud-specific code lives only behind a port that also has a self-hostable implementation (ADR-0002).
6. **No business model in code.** No plan names, prices, billing providers or `if (paid)` branches.
7. **The standard stays in the main repository.** A need in `@skillcdn/core` or another published package is a change proposed there, released, then adopted here by version. Never copy their code here, never link their workspace, never import a path into it.

Public repository hygiene

8. **This repository is public; operations are not.** Never commit cloud account ids, ARNs, hostnames, IPs, DNS or CDN configuration, capacity or cost figures, production tuning values, the organization's own tasks, decisions, people, customers or incidents, and do not say where any of that is kept. Fixtures are invented. Code ships generic defaults; real values arrive through environment configuration.
9. **Do not name other products** as inspiration or comparison in code, docs, commits or PRs. Naming what we interoperate with (a git host, an agent such as Claude Code or Codex) is fine.
10. **Everything committed is in English** (code, comments, docs, commit messages, PR text), whatever language the conversation is in. The one exception: the language packs in `packages/console/src/i18n/`, what users read in their own language (ADR-0012); a word added to the English pack is added to every other pack in the same change.

## Repository map

```
apps/console      the single deployable; roles: api | worker | migrate | verify
packages/console  @skillcdn/console, on npm: schemas, client, components, the command
examples/         a plugin and two desks, each held equal to the package's template
deploy/           the image, the compose files, the contract for its operator
docs/             architecture, roadmap, specs, ADRs, this agreement's pages
skills/           the console's skills; SKILLCDN.md is their manifest
listing/          what the directories of AI apps list the console with
scripts/          the checks of `pnpm check`, and what packing needs
```

## Commands

Run everything from the repository root through pnpm. Do not use `npm`, `npx` or `yarn`; use `pnpm exec <bin>` and `pnpm dlx <pkg>`.

| Task | Command |
|---|---|
| **Verify everything (run before every commit)** | `pnpm check` |
| Local PostgreSQL and bucket, for the integration tests | `docker compose -f deploy/compose.dev.yaml up -d` |
| One workspace | `pnpm turbo run test --filter=@skillcdn/console` |

The other commands are in `CONTRIBUTING.md`.

## Workflow

**Bound to a console?** Before the first step, run `console whoami`: when it names a project, or `.skillcdn-console.json` is in this checkout, work the task through that SkillCDN console (its answer says how).

**The binding file is never committed, and no file here names a project's key.**

**Before you start.** Before you edit in a workspace, read its `AGENTS.md` (`deploy/AGENTS.md` for `.github/` too). Check `docs/roadmap.md` for what is in progress and what is next, `docs/architecture.md` for the design and its open questions, and `docs/adr/` before questioning a past decision. If a product decision is missing, do not guess: add it to the open questions or ask.

**While working.** Stay inside the task's scope: no drive-by reformatting, renames or dependency bumps. Prefer the boring solution; add an abstraction when the second use appears, not before. Build what the roadmap has in progress, then what it has next, so that every push leaves something that runs.

**Definition of done.**

- `pnpm check` passes.
- New behavior has tests; a bug fix starts with a failing regression test.
- A change to `packages/console` carries a changeset, written for whoever installs it.
- Docs are updated in the same change; `docs/agreement/docs.md` says which.
- No secrets, no operations details, no business logic (rules 1, 6, 8).
- The change is safe to deploy on its own: `main` is always releasable and every push may ship.

**Commits and pushes.**

- Conventional Commits: `type(scope): summary`, imperative, 72 characters or fewer. Types: `feat fix docs refactor test perf build ci chore revert`. Scopes: `app pkg deploy docs repo`. The body says why. Breaking changes use `!` and a `BREAKING CHANGE:` footer.
- One logical change per commit, and every commit passes `pnpm check`.
- **For now, maintainers commit and push directly to `main`.** Do not create branches or open pull requests unless asked. `git pull --rebase` before pushing, and treat a red CI run on `main` as the first thing to fix.
- Never force-push or rewrite `main`, skip hooks with `--no-verify`, or commit build output.
- Keep the `Co-Authored-By` trailer your agent's own product adds, so AI-authored changes stay traceable; where it adds none, write none: a trailer is never made up.

## Read when the work calls for it

| Before you... | Read |
|---|---|
| write code or a test, or add a dependency | [code.md](docs/agreement/code.md) |
| change behavior, the package, configuration, the schema or a rule | [docs.md](docs/agreement/docs.md): which document changes with it |
| write a changeset, work beside another agent, land Dependabot's pull request or release | [sharing-main.md](docs/agreement/sharing-main.md) |
| begin in a fresh checkout, or a job the pack may have a skill for | [console.md](docs/agreement/console.md) |
| give up on a tool that fails here | [gotchas.md](docs/agreement/gotchas.md), and add what you learn the hard way |
