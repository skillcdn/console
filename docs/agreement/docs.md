# Documentation: what changes with what

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)): read it before you change behavior, the package, configuration, the schema or a rule.
What each document is for is in [`docs/README.md`](../README.md).

Documentation is part of the change, not a follow-up.
A future session starts with no memory of this one; the repository must be enough to continue.

| When you change... | Update in the same change |
|---|---|
| What the console does for people or agents: the board, the REST API, the command line | the page of [`docs/architecture/`](../architecture/) it belongs to, and the lines of the index [`docs/architecture.md`](../architecture.md) when they no longer say it; the spec under `docs/specs/`; the root `README.md` if the overview changes; and the skills under `skills/` that name what changed, read again by hand: `pnpm check:skills` catches a command, a route or a file that is gone, never a meaning that changed |
| What an agent account is told of, what it reads at a start or in every session, how it hands work over, or a step a person takes to answer or to judge | what it costs before and after, in counts (turns, characters read, steps), in the record or the commit that changes it ([ADR-0213](../adr/0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)) |
| What the published package does or exports | a changeset in `.changeset/`, which becomes the package's changelog; `packages/console/README.md` when its usage changes; `skills/building-a-console/SKILL.md` where it says how a console is built |
| A skill or the manifest (`skills/`, `SKILLCDN.md`) | `pnpm check:skills` passes; a word for people in `skillcdn.translations` in every language the manifest has; where a skill is added, renamed or its description's first sentence changes, the README's table of skills, written again by `pnpm exec skillcdn catalog --write README.md`, and its row in `docs/start.md`, the page the manifest names as the first an agent reads; the package carries them as they are ([ADR-0015](../adr/0015-the-consoles-skills-live-in-this-repository-in-the-skillcdn-format-and-the-package-carries-them.md)) |
| A glyph of the icon pack, added or redrawn | its file under `packages/console/icons`, its line in `groups.json`, `pnpm icons`, and its search words in every language pack; `packages/console/icons/README.md` says the grid |
| A part of the pages' look: one added, changed in what it is for, or taken out; a token | the catalogue, `packages/console/src/styles/README.md`, and the part's place on `/parts` of `pnpm dev`; for a token, `packages/console/README.md` and `packages/console/src/tokens.ts` too |
| Workspaces, boundaries, runtime components, data flow, security model | the page of [`docs/architecture/`](../architecture/) it belongs to, and the lines of the index [`docs/architecture.md`](../architecture.md) when they no longer say it; the repository map in `AGENTS.md`; an ADR |
| A decision future contributors might reasonably undo | new ADR in `docs/adr/` (never edit an accepted ADR; supersede it) |
| Environment variables or configuration | the config module, `.env.example`, the table in `deploy/README.md` |
| Database schema | migration, the data model in the workspace's `README.md` |
| Build, image or CI | `deploy/README.md` |
| A workspace's entry points or how it is used | that workspace's `README.md`, which names the entry points and what each is for, never every export: a constant, a helper or a type beside them is described where it is declared, in its doc comment |
| An item of the roadmap is started, finished or dropped | `docs/roadmap.md`, kept as its "How this page is kept" says: a few sentences an entry, no history |
| A document is added or retired (a spec, a workspace's README) | its row in `docs/README.md`, the map of the documents |
| A rule of the whole repository | `AGENTS.md` when every session needs it, else the page of this folder it belongs to, named in the last section of `AGENTS.md` with when it is read |
| A rule or a gotcha of one workspace | "Rules" or "Gotchas" in that workspace's `AGENTS.md`, or the page beside it that holds them |
| You learned a durable gotcha the hard way | [`gotchas.md`](gotchas.md), or the workspace's gotchas when it is that workspace's alone |

One topic, one file.
Link to where something is documented instead of restating it.
Keep docs lean: current facts and decisions, not history or essays.
Git history is the changelog.
Anything the team needs must live in the repo, not in chat or an agent's private memory; business reasoning, comparisons with other products and operations details belong in private notes, never here (rules 8 and 9).

## What an agent is handed stays short

A file an agent is given without asking, `AGENTS.md` at the root and in a workspace, `CLAUDE.md` and the rules under `.claude/rules/`, holds what every session there needs and no more ([ADR-0212](../adr/0212-what-the-repository-hands-an-agent-is-short-and-a-workspaces-rules-are-an-agents-md-of-its-own.md)).
`pnpm check` measures a file with every file it imports and without carriage returns, warns above 8 KiB and fails above 12 KiB or 200 lines (`scripts/check-agent-files.mjs`), fails too where the `AGENTS.md` of the folders from the root down to one, or the `AGENTS.override.md` in its place, pass 32 KiB together, and holds the index `docs/architecture.md` to the same.

- Keep the agreement short and true: when a rule turns out to be wrong or stale, fix it in the same change.
- When a file passes the warning, move a part to a page beside it and say in the file when that page is read: gotchas first, then the rules of one part of the work.
  Do not leave a summary behind; a rule has one home.
- Link, never import.
  `CLAUDE.md` imports `AGENTS.md` and nothing else: an imported file costs every session what it would cost in the file itself.
- A link says when to follow it ("before you edit in a workspace", "before you write code"), so that a page is read when its work begins and not otherwise.
