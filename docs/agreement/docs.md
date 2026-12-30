# Documentation: what changes with what

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)): read it before you change behavior, the package, configuration, the schema or a rule.
What each document is for is in [`docs/README.md`](../README.md).

Documentation is part of the change, not a follow-up.
A future session starts with no memory of this one; the repository must be enough to continue.

| When you change... | Update in the same change |
|---|---|
| What the console does for people or agents: the board, the REST API, the command line | the page of [`docs/architecture/`](../architecture/) it belongs to, and the lines of the index [`docs/architecture.md`](../architecture.md) when they no longer say it; the spec under `docs/specs/`; the root `README.md` if the overview changes; and the skills under `skills/` that name what changed |
| What an agent account is told of, what it reads at a start or in every session, how it hands work over, or a step a person takes to answer or to judge | what it costs before and after, in counts (turns, characters read, steps), as numbers with nothing of what a session said, in the commit that changes it ([ADR-0213](../adr/repository.md)) |
| A name a release keeps: a command, a form or an option of it, a variable, an account's setting, a key of `runner.json`, a manifest or a plugin's part, a capability, a message of the bridge, a route, what it reads of a query or a form, an event of a stream, a refusal, a role, an exit code | its record under `surface/` of the workspace, written again by `pnpm surface:write`; what goes is announced and named as [`stability.md`](../specs/stability.md) says ([ADR-0340](../adr/cli.md)) |
| What the published package does or exports | a changeset in `.changeset/`, which becomes the package's changelog; `packages/console/README.md` when its usage changes; `skills/building-a-console/SKILL.md` where it says how a console is built |
| A skill or the manifest (`skills/`, `SKILLCDN.md`) | `pnpm check:skills` passes; a word for people in `skillcdn.translations` in every language the manifest has; where a skill is added, renamed or its description's first sentence changes, the README's table of skills, written again by `pnpm exec skillcdn catalog --write README.md`, and its row in `docs/start.md`, the page the manifest names as the first an agent reads; the package carries them as they are ([ADR-0015](../adr/skills.md)) |
| A glyph of the icon pack, added or redrawn | its file under `packages/console/icons`, its line in `groups.json`, `pnpm icons`, and its search words in every language pack; `packages/console/icons/README.md` says the grid |
| A part of the pages' look: one added, changed in what it is for, or taken out; a token | the catalogue, `packages/console/src/styles/README.md`, and the part's place on `/parts` of `pnpm dev`; for a token, `packages/console/src/tokens.ts` too, and `packages/console/README.md` where it is of a new family |
| Workspaces, boundaries, runtime components, data flow, security model | the page of [`docs/architecture/`](../architecture/) it belongs to, and the lines of the index [`docs/architecture.md`](../architecture.md) when they no longer say it; the repository map in `AGENTS.md`; a decision's entry where the change is one |
| A decision future contributors might reasonably undo | its entry on the page of its area in `docs/adr/`: a new one under the number `node scripts/check-decisions.mjs --next` prints, or the entry that stands, edited where it stands ([`docs/adr/README.md`](../adr/README.md) says what gets one and how it is written) |
| Environment variables or configuration | the config module, `.env.example`, the table in `deploy/README.md` |
| Database schema | migration, the data model in the workspace's `README.md` |
| Build, image or CI | `deploy/releasing.md`, and `deploy/README.md` where an operator meets it |
| Several workspaces in one deployment | `deploy/workspaces.md`, `docs/architecture/workspaces.md` |
| A workspace's entry points or how it is used | that workspace's `README.md`, which names the entry points and what each is for, never every export: a constant, a helper or a type beside them is described where it is declared, in its doc comment |
| An item of the roadmap is started, finished or dropped | `docs/roadmap.md`, kept as its "How this page is kept" says: a few sentences an entry, no history |
| A document is added or retired (a spec, a workspace's README) | its row in `docs/README.md`, the map of the documents |
| A page of a specification comes to answer something its row does not say, or a page is added | its row in the table of that specification's own file (`docs/specs/rest.md`, `cli.md`, `plugins.md`, `runner.md`), in the words someone would look for it by |
| A rule of the whole repository | `AGENTS.md` when every session needs it, else the page of this folder it belongs to, named in the last section of `AGENTS.md` with when it is read |
| A rule or a gotcha of one workspace | "Rules" or "Gotchas" in that workspace's `AGENTS.md`, or the page beside it that holds them |
| You learned a durable gotcha the hard way | [`gotchas.md`](gotchas.md), or the workspace's gotchas when it is that workspace's alone |

One of these needs more than its row:

- The skills under `skills/`: they are read again by hand, since `pnpm check:skills` catches a command, a route or a file that is gone, never a meaning that changed.
  Where one is added or taken out, the description of the folder, [`skills/SKILLCDN.md`](../../skills/SKILLCDN.md), which says what each does, changes with it in every language it has.

## One fact, one place

A fact is written once, in the document of its row above, and every other place links it ([ADR-0303](../adr/repository.md)).
A change of behavior edits one document: its specification.
A README says how a workspace is used, an architecture page how the parts fit, a decision why something expensive to undo was chosen; none of them says again what a command answers or what a limit is.
A constant, a helper or a type is described where it is declared, in its doc comment.
When you find a fact written twice, delete the copy in the change at hand and leave a link.
The overview in the root `README.md` is the one deliberate summary.

Before you add a document to a change, ask who would be wrong without it.
A change of behavior needs its specification and, for the published package, a changeset.
It needs a decision only when it is one ([`docs/adr/README.md`](../adr/README.md) says what is), an architecture page only when a part or a boundary moved, and a README only when the way a workspace is used changed.

Keep docs lean: current facts and decisions, not history or essays.
Git history is the changelog.
Anything the team needs must live in the repo, not in chat or an agent's private memory; business reasoning, comparisons with other products and operations details belong in private notes, never here (rules 8 and 9).

## Lines and tables

Prose is written one sentence per line.
A line break inside a paragraph is a space to every reader of Markdown, so the page looks the same; a search then returns the sentence and not its paragraph, an edit quotes one sentence, and a diff shows the sentence that changed.

- `pnpm check` holds a line of prose to 400 characters and a row of a table, which cannot be broken, to 500 (`scripts/check-doc-lines.mjs`): the search an agent uses leaves a longer matching line out of its answer.
  `pnpm check:lines --write <path>` breaks the paragraphs of what you wrote; write as you like and run it.
- A table is for what a reader looks up by a key and compares across rows: a name, a default, a type, a clause that says what the thing is.
  A cell that needs a paragraph keeps that clause, and the rest stands right under the table, in a list keyed by the row's key (`` - `NAME`: ... ``), in the table's order.
  Where most cells would be paragraphs, write a list or a subsection a row in place of the table.
- What the check leaves out, it names itself at its head: files whose lines are counted another way, and files whose bytes are data.

## What an agent is handed stays short

A file an agent is given without asking, `AGENTS.md` at the root and in a workspace, `CLAUDE.md` and the rules under `.claude/rules/`, holds what every session there needs and no more ([ADR-0212](../adr/repository.md)).
`pnpm check` measures a file with every file it imports and without carriage returns, warns above 8 KiB and fails above 12 KiB or 200 lines (`scripts/check-agent-files.mjs`), fails too where the `AGENTS.md` of the folders from the root down to one, or the `AGENTS.override.md` in its place, pass 32 KiB together, and holds the index `docs/architecture.md` to the same.

- Keep the agreement short and true: when a rule turns out to be wrong or stale, fix it in the same change.
- When a file passes the warning, move a part to a page beside it and say in the file when that page is read: gotchas first, then the rules of one part of the work.
  Do not leave a summary behind; a rule has one home.
- Link, never import.
  `CLAUDE.md` imports `AGENTS.md` and nothing else: an imported file costs every session what it would cost in the file itself.
  No workspace has a `CLAUDE.md` of its own: a rule under `.claude/rules/` points Claude Code at a folder's `AGENTS.md` when it opens a file there.
- A link says when to follow it ("before you edit in a workspace", "before you write code"), so that a page is read when its work begins and not otherwise.
