---
"@skillcdn/console": minor
---

The console is built on SkillCDN 0.9, the first beta line of the main repository's packages: `@skillcdn/core`, `@skillcdn/client`, `@skillcdn/reader`, `@skillcdn/indexer`, `@skillcdn/brand` and the `skillcdn` command are taken at `^0.9.0`.

A pack the console reads from a directory of its own machine is indexed again the first time it is read after the update, since 0.9 reads a repository by newer rules; nothing is to be done for it.
What SkillCDN keeps from one release to the next is said in [its own promise](https://github.com/skillcdn/skillcdn/blob/main/docs/specs/stability.md).

An installation moves to it in one sitting, its plugins first: the steps are in the entry of this release that begins `Breaking: a console of 0.9`.
