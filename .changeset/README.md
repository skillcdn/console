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
  It stands only in a line's first release: `pnpm check` refuses it in a patch, and a `minor` changeset where the `@skillcdn/*` packages do not move to the next line, since that alone begins one.
  Its paragraph names the release of the line before that announced it, `Announced in 0.9.4.`, and the changelog holds a `Deprecated:` entry under that release; that the two speak of the same thing is for you to see to.
- **`Deprecated:`** begins that announcement, a line ahead: what goes, what takes its place, and in which release it goes.
  Both ways work from then until the line's end.
- **`Security:`** begins the mend of a fault that could not wait for a line, where it changes something a release keeps: what is different for someone who relied on how it was.
- **`Forced:`** begins what something outside the console ended, a git host, a messenger or an agent's product, where that changes something a release keeps.

A change to what no release keeps, a component's props, a word of a page, a number a release tunes, carries none of the four: its entry says in plain words what is different.
A floor of `compat.ts` is raised by the entry whose paragraph says so, `The oldest command is 0.9.5.` or `The oldest console is 0.9.5.`, and by no other that is pending, whatever its mark ([sharing-main.md](../docs/agreement/sharing-main.md#changesets)).
Such a sentence says where the floor stands with this change: one with another value fails the check.
What goes under `Breaking:`, `Security:` or `Forced:` is named beside it, in `scripts/taken-away.json`, under this file's name:
each name of a record under `surface/` that the last release was made with and that is gone, and each break of the REST contract, as `pnpm check` prints them.
Until 0.9.0 is out there is no release to take anything from, and that list stays empty.
A line that begins with the word of one of the four and is not the mark, `BREAKING CHANGE:` of a commit's footer or `**Deprecated**:` say, fails the check too, since it would be read as none: an entry about something else begins with another word.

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

Breaking: `console work --mine` is gone; run `console work`. Announced in 0.9.4.
```

```md
---
"@skillcdn/console": patch
---

An agent leaves a reaction on a notice at the messenger.

Agent accounts: add the scope `reactions:write` to your messenger app, and install the app again. It is done when the app's settings show the scope.

Why: a reaction is left with a scope of its own, which the app did not ask for before.
```
