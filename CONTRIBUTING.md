# Contributing to the SkillCDN Console

Thanks for your interest.
The console is in beta, so a change keeps what a release keeps ([docs/specs/stability.md](docs/specs/stability.md)); please open an issue before starting anything larger than a small fix, since somebody may be at the same thing already.

The rules for working in this codebase are in [`AGENTS.md`](AGENTS.md), which names the pages that say the rest ([conventions, testing and dependencies](docs/agreement/code.md), [documentation](docs/agreement/docs.md)), and those of a workspace in the `AGENTS.md` of its folder.
They apply to people and AI agents alike.
This file covers setup, the commands and the contribution process.

## Setup

You need:

- **pnpm 12.4 or newer** (`npm install -g pnpm@latest`). pnpm then pins its own exact version and downloads the pinned Node.js 24 runtime for project scripts; both are verified against the lockfile.
- **Docker**, for the local PostgreSQL and the bucket the integration tests run against, and for building the image.
- Node.js 24 as your system Node.js is recommended so editors and ad-hoc commands match.
  It is not required for pnpm scripts.

```sh
pnpm install
docker compose -f deploy/compose.dev.yaml up -d     # PostgreSQL 18 on 127.0.0.1:5433, the tests' on 5434, and a bucket on 7070
cp .env.example .env
pnpm check                                          # lint, build, typecheck, test: must pass before every commit
```

## Commands

Run everything from the repository root through pnpm.
The everyday ones, `pnpm check`, the local PostgreSQL and the tests of one workspace, are in [`AGENTS.md`](AGENTS.md#commands); the rest:

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Build / typecheck / test | `pnpm build` · `pnpm typecheck` · `pnpm test` |
| Lint and format | `pnpm lint` · `pnpm lint:fix` |
| Record what a change means to the published package | `pnpm changeset` (writes `.changeset/<name>.md`; a file written by hand does the same) |
| No control or invisible characters in tracked files or their names, new files included, a variation selector behind an emoji among them (part of `pnpm check`) | `pnpm check:text` |
| The files an agent is handed without asking stay within their size, and the index of the architecture with them (part of `pnpm check`; ADR-0212) | `pnpm check:agents` |
| The documentation is written a sentence to a line: a line of prose within 400 characters, a row of a table within 500; `--write <path>` breaks the paragraphs of a file (part of `pnpm check`) | `pnpm check:lines` |
| Every decision cited stands in one heading of a page of `docs/adr/`, an entry and a page stay within their size, and a `Spec:` line names a section that is there; `node scripts/check-decisions.mjs --next` prints the number a new one takes (part of `pnpm check`; ADR-0303) | `pnpm check:decisions` |
| The skills and the manifest are in the SkillCDN Format as the indexer reads it, and name commands, routes and files that exist; the README's table of skills is what `skillcdn catalog` writes of them; the image's copy of the pack carries every file a page of it links to (part of `pnpm check`) | `pnpm check:skills` |
| The pages are built from the parts: a colour written in the tokens alone, a look in a part alone, a page's file placing its parts and no more, every class a component names in the stylesheet and every class there named, what the pages still draw themselves on a list that only gets shorter (part of `pnpm check`; [ADR-0106](docs/adr/look.md)) | `pnpm check:styles` |
| No test of the package outside `src/runner/` replaces a module with `vi.mock`, which reaches only what its file is the first of its worker to load (part of `pnpm check`, with the check's own test) | `pnpm check:mocks` |
| The icon pack is what its folder gives: every glyph of `packages/console/icons` on the grid and of the allowed shapes, and the generated `src/icons/glyphs.ts` equal to them (part of `pnpm check`; [ADR-0142](docs/adr/look.md)) | `pnpm check:icons`; `pnpm icons` writes the generated file again, after a glyph was added or redrawn |
| The package's version is on SkillCDN's line, and every `@skillcdn` package is taken at that one version; a pending changeset says `Breaking:` only where a line begins, with the release that announced it; and what is gone of the last release's names is named with the changeset it goes with (part of `pnpm check`, with its own tests; [ADR-0341](docs/adr/repository.md), [ADR-0342](docs/adr/repository.md)) | `pnpm check:version` |
| The names a release keeps are what their records under `surface/` say: commands, options, variables, keys, capabilities, routes, refusals, roles and exit codes (part of `pnpm check`, among the tests; [ADR-0340](docs/adr/cli.md)) | `pnpm test`; `pnpm surface:write` writes the records again, in the change that adds a name, with the local PostgreSQL up for the routes |
| A migration added from 0.9.0 on is known to harm no release before, or answers for itself: `-- backfill: <reason>` for rows, `-- contract: since <release>, <reason>` for a break, at the start of a line, `-- harmless: <reason>` for all else (part of `pnpm check`; [ADR-0344](docs/adr/deploy.md)) | `pnpm check:migrations`; what 0.9.0 holds is free, and each release's migrations are named in `scripts/migrations-baseline.json` by the step that versions it, `pnpm run version-packages` |
| An installation of the release before, with work in it, moved up to an image built here keeps what it held, and that release still writes on it where the way back is promised (apart from `pnpm check`: it needs docker; CI runs it in its image job) | `node deploy/test-installation.mjs upgrade --image <image>`, as [`deploy/releasing.md`](deploy/releasing.md#testing-a-move-between-releases) says |
| A restore of a backup never loses the board that is live, whatever stops it (apart from `pnpm check`: it needs docker; CI runs it in its image job) | `node deploy/test-restore.mjs --image <image>`, as [`deploy/releasing.md`](deploy/releasing.md#testing-a-restore) says |
| A role told to stop has ended soon after its grace, whatever it waits for at the database, seen in the image with the signal a platform sends (apart from `pnpm check`: it needs docker; CI runs it in its image job) | `node deploy/test-stop.mjs --image <image>`, as [`deploy/releasing.md`](deploy/releasing.md#testing-a-stop) says |
| The REST schemas as built break nothing of the snapshot of the last release (part of `pnpm check`, after the build, with the comparison's own test; [ADR-0043](docs/adr/cli.md), [ADR-0130](docs/adr/cli.md)) | `pnpm check:rest`; a release takes the snapshot itself, and until 0.9.0 is out `pnpm snapshot:rest` takes it in a change that takes something away |
| The plugins' frame in a real browser: what only a browser enforces of its policy and its sandbox, seen enforced (apart from `pnpm check`; CI runs it as a job of its own) | `pnpm test:browser`, once `pnpm --filter @skillcdn/console-app exec playwright install chromium` has put a Chromium on the machine |
| What one workspace waits for while another of its deployment is asked without pause, as figures and no verdict, on a machine left alone meanwhile (apart from `pnpm check`; [ADR-0371](docs/adr/workspaces.md)) | `pnpm --filter @skillcdn/console-app run test:load` |
| The console on this machine with the pages changing as their sources do, for changing how a page looks | `pnpm dev`; `--port`, `--plugin` and `--keep` as `pnpm dev:plugins` takes them, no `--public-url` |
| The console on this machine for a person to look at the plugins' pages | `pnpm dev:plugins`, then the addresses it prints; `pnpm dev:plugins --plugin <dir>` for the plugin; `--public-url <origin>` to be reached through a tunnel and `--keep` to keep the database between runs, as `apps/console/README.md` says |

Some of these need more than their row:

- `pnpm check:rest`: a field removed, made required or narrowed on what the command sends, widened on what it reads, or required in an answer where a console at the floor leaves it out, fails unless the floors moved.
- `pnpm dev`: the console of `pnpm dev:plugins` behind Vite's development server at one origin, `http://127.0.0.1:11200`, with the work of an invented organization on every page (sign in as `alice`) and the tokens and every part by itself at `/parts`, a plugin's frame reading the stylesheet from its sources too; Claude Code's preview starts it from `.claude/launch.json`.
- `pnpm dev:plugins`: the default UI, the example plugin enabled, the fixtures `leave` and `gate` installed for the settings pages to have a plugin to enable, the plugins' hooks and jobs running in the process, the fixture's people signing in from the browser, a database of its own that goes with it; a built plugin of another checkout installed beside them, to enable on the settings page.

Packages compile to `dist/` and consume each other's compiled output.
Going through `turbo` builds upstream packages first; calling a package script directly can test against a stale `dist/`.

## Claude Code's own files

`CLAUDE.md` imports `AGENTS.md` and holds nothing else: an import costs every session what the imported file costs, and `pnpm check` measures `CLAUDE.md` with it ([what an agent is handed stays short](docs/agreement/docs.md#what-an-agent-is-handed-stays-short)).
What is in `.claude/` is Claude Code's own and holds no rule of its own: `.claude/rules/workspaces.md` is given to it when it opens a file of a workspace, and points at the `AGENTS.md` of that workspace;
`.claude/rules/pages.md` when it opens a file of the console's pages, and points at the rules for them, `packages/console/src/styles/AGENTS.md`, and at the catalogue of the parts beside it; the hook in `.claude/settings.json` runs `pnpm check:styles` after a file is written and hands back what it refuses; `.claude/launch.json` is how its preview starts `pnpm dev`.

## Process

1. Make one logical change.
   Add tests.
   Update the docs the table in [`docs/agreement/docs.md`](docs/agreement/docs.md) lists.
   A change to the published package (`packages/console`) also adds a changeset: `pnpm changeset`.
2. Commit with [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`.
3. Run `pnpm check`.
4. **Maintainers** currently push directly to `main` (`git pull --rebase` first); a pull-request flow will replace this later.
   **Everyone else:** fork, open a pull request against `main` and fill in the checklist.
5. A change to the package is released from its changeset: the release workflow turns the pending changesets into one version pull request, and a maintainer merging it publishes ([ADR-0007](docs/adr/repository.md)).
   The bump is `patch` unless the change adopts the next line of SkillCDN, which is a `minor`; what [a release keeps](docs/specs/stability.md) is taken away in a line's first release alone, announced a line before ([changesets](docs/agreement/sharing-main.md#changesets)).

Found a security problem?
Do not open an issue.
Follow [`SECURITY.md`](SECURITY.md).

## License of contributions

The console is licensed under the [Apache License 2.0](LICENSE).
By contributing you agree that your contribution is licensed under it, like the rest of the repository, and you confirm that you wrote the contribution or otherwise have the right to submit it under these terms.
Please do not submit code copied from projects under copyleft or source-available licenses, and do not add dependencies under such licenses.
