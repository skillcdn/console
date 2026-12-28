# Changesets

A changeset says what a change means to whoever installs the published package: the bump, and a line or two written for them.
`pnpm changeset` writes one into this directory; a file by hand does the same:

```md
---
"@skillcdn/console": patch
---

The board component takes a `columns` option.
```

Bumps: `patch` within a line of SkillCDN, for a fix and for something new alike; `minor` only to adopt the next line of SkillCDN; never `major` while the major is 0 ([ADR-0034](../docs/adr/repository.md)).
A change to `@skillcdn/console` without a changeset is not released until one is added.
A number after a `#` becomes a link to that issue in the changelog, within code too, where it breaks the code: write `#<number>` for one of a console.

The release workflow, added with the package's first publish, turns the pending changesets into one pull request that bumps the version and the changelog; merging it publishes through the registry's trusted publishing ([the main repository's ADR-0046](https://github.com/skillcdn/skillcdn/blob/main/docs/adr/packages.md)).

## What an entry is marked with

What a release keeps is [docs/specs/stability.md](../docs/specs/stability.md), and four marks say how a change stands to it ([ADR-0034](../docs/adr/repository.md), [ADR-0339](../docs/adr/repository.md)).
Each begins a paragraph or a list item, and `pnpm check` reads them there.

- **`Breaking:`** begins what takes away, renames or gives another meaning to something a release keeps, and says what to do.
  It stands only in a line's first release: `pnpm check` refuses it while no `minor` changeset is pending, since a patch takes nothing away.
  What it takes away was announced in the line before.
- **`Deprecated:`** begins that announcement, a line ahead: what goes, what takes its place, and in which release it goes.
  Both ways work from then until the line's end.
- **`Security:`** begins the mend of a fault that could not wait for a line, where it changes something a release keeps: what is different for someone who relied on how it was.
- **`Forced:`** begins what something outside the console ended, a git host, a messenger or an agent's product, where that changes something a release keeps.

A change to what no release keeps, a component's props, a word of a page, a number a release tunes, carries none of the four: its entry says in plain words what is different.
A floor of `compat.ts` raised to the version being made is one of the last two, or `pnpm check` refuses it.

- **`Agent accounts:`** begins a paragraph or a list item that says what an agent account set up before the version does itself for it:
  a sentence of its desk's `AGENTS.md`, a scope of its messenger app, a key of its `runner.json`, a secret, something installed on its machine ([ADR-0187](../docs/adr/runner.md)).
  The package carries its changelog, and an account's runner hands the account those words after the update, as they are written, every item whole ([ADR-0221](../docs/adr/runner.md)).
  So write them to the account, in the order to do them.
  **What is to be done comes first, within a thousand characters**: what to do, where, and how the account sees that it is done, in the marked paragraph, with the lists and the blocks of code directly under it where it ends on a colon.
  **What explains it goes in a paragraph of its own, directly after, that begins `Why:`** ([ADR-0205](../docs/adr/runner.md)).
  The runner says all of a release in the message after the update where it is within what a wake carries, eight thousand characters, and else writes it to a file that the message names, a read more for every account: so keep each item short, and `changelog.test.ts` holds what is to be done of every pending item to a thousand characters.
  A paragraph is taken to the next empty line, a block of code within it to its end; a list item with what is nested under it, where a nested paragraph that begins `Why:`, and what follows it, explain.
  What the command, the runner or a new account's setup does by itself is not marked, and a change that asks nothing of an account has no such item.

```md
---
"@skillcdn/console": patch
---

Deprecated: `console work --mine` goes in 0.10.0. `console work` prints the same, and both work until then.
```

```md
---
"@skillcdn/console": patch
---

An agent leaves a reaction on a notice at the messenger.

Agent accounts: add the scope `reactions:write` to your messenger app, and install the app again. It is done when the app's settings show the scope.

Why: a reaction is left with a scope of its own, which the app did not ask for before.
```
