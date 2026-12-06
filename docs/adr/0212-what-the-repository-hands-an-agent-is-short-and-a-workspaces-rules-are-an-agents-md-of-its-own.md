# ADR-0212: What the repository hands an agent is short, and a workspace's rules are an AGENTS.md of its own

- Status: Accepted
- Date: 2026-12-07
- Adds to [ADR-0002](0002-one-image-one-database-and-the-main-repositorys-toolchain.md), point 4, which made `AGENTS.md` the working agreement, to [ADR-0106](0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md), whose rules for the pages are now the `AGENTS.md` beside the catalogue, and to [ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md), which bounds what an agent account reads in every session: this one bounds what the repository hands whoever works in it. The layout it replaces, a workspace's rules under "Rules" in its `README.md`, was kept by the agreement itself and had no record of its own.

## Context

The root `AGENTS.md` had grown to 46 KB, and Claude Code reads it whole into every session through `CLAUDE.md`. A workspace's rules were a section at the end of a README of up to 103 KB, behind the data model or the entry points, and `docs/architecture.md` was one page of 103 KB. Each sentence was right where it stood; together they cost every session what only some sessions need, and the longer such a file is, the less of it is followed.

The agents' own documentation asks for the opposite. Claude Code: a file it is handed stays under 200 lines, an imported file costs what its file costs, and a rule with `paths` is given when a matching file is opened. Codex: it joins the `AGENTS.md` of every folder from the root down to the one it was started in, up to 32 KiB together, and reads the one of a folder below only when started there. The convention both follow: the nearest `AGENTS.md` applies. The main repository, whose conventions the console keeps (ADR-0002), made the same change first, in its ADR-0149.

## Decision

1. **A file an agent is handed without asking is short.** `AGENTS.md` at the root and in a workspace, `CLAUDE.md` and the rules under `.claude/rules/` hold what every session there needs: under 200 lines and 8 KiB (8,192 bytes) a file.
2. **The root `AGENTS.md` keeps** the project in a few lines, the non-negotiables, the map, the commands of every day, the workflow, and a table of what to read before which work. The rest of the agreement is pages of `docs/agreement/`, as it was written: `code.md` (conventions, testing, dependencies), `docs.md` (which document changes with what), `sharing-main.md` (changesets, other agents, Dependabot's pull requests, releases), `console.md` (the binding to a console, a job's skill) and `gotchas.md`. The commands of some days are in `CONTRIBUTING.md`.
3. **A workspace's rules and gotchas are the `AGENTS.md` of its folder**: `apps/console`, `packages/console`, `packages/console/src/styles` for how a page looks, and `deploy` for `deploy/` and `.github/`. The README keeps the heading with a line that points. Where a folder's file would pass the bound, a part moves to a page beside it, gotchas first, then the rules of one part of the work, and the file says when that page is read.
4. **No `CLAUDE.md` in a workspace.** The one at the root imports the root `AGENTS.md` and nothing else; the rules under `.claude/rules/` point Claude Code at a folder's `AGENTS.md` when it opens a file there, and the one for the pages keeps the few lines it had of what those rules come to, since it is that file Claude Code is handed.
5. **A rule has one home.** A text that moves leaves no summary behind: the file it left links the page and says when to read it ("before you write code", "before you edit in a workspace").
6. **`docs/architecture.md` is an index**: the overview, and under every heading it had, kept as it was spelled since other documents link to it, a few lines and the page of `docs/architecture/` that says the rest. It is held to the same size.
7. **`pnpm check` holds the sizes** (`scripts/check-agent-files.mjs`, by itself `pnpm check:agents`): a file above 8 KiB is named as growing long, above 12 KiB or 200 lines the check fails, and it fails where the `AGENTS.md` files from the root down to a folder pass 32 KiB together. What a desk is set up with, under `examples/` and in the package's `template/`, is not this repository's agreement and keeps the bound of ADR-0174.

## Consequences

- A session pays for the agreement in 8 KiB where it paid for 46 KB, and reads a workspace's rules without the README they ended. The cost is a page to open when the work calls for it, which is why every link says when.
- The root has no room left: a sentence added there takes the room of one taken out, or goes to the page it belongs to. The warning leaves 4 KiB before the failure, so that a file is trimmed in a change of its own and not in the one that happened to cross the line.
- A folder's `AGENTS.md` is no part of the published package (`files` leaves it out of `src`), and the image's copy of the pack carries one only where a page of the pack links to it.
- The digest of the project's state that the root carried is gone from it: `docs/roadmap.md` and the root `README.md` are where that is said.
- A record that links a section of `docs/architecture.md`, or `AGENTS.md#workflow`, still arrives: the headings stayed.
- Rejected: trimming the root alone (a workspace's rules stay behind a README nobody reads whole); a `CLAUDE.md` beside every `AGENTS.md` (two files to keep equal, where one rule given by path points); importing the pages into `AGENTS.md` or `CLAUDE.md` (an import is read into every session, which is the cost this removes); a summary of each moved page in the root (two homes for a rule, and the one that is read is the one that goes stale); a check that only warns (the files grew a sentence at a time, each of them right).
