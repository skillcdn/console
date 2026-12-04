---
"@skillcdn/console": patch
---

Built on SkillCDN 0.6.5: `@skillcdn/core` and `@skillcdn/cli` are taken at `^0.6.5`, on the same line. Two things change with it ([ADR-0186](https://github.com/skillcdn/console/blob/main/docs/adr/0186-a-line-printed-to-run-is-spelled-from-the-skillcdn-commands-entry-point-for-the-line-and-what-stands-in-its-place-is-that-commands-sentence.md)):

- **A take given `--project` starts sooner.** The words of a line printed to run are spelled from `@skillcdn/cli/line`, which loads the address scheme alone, so `console take --project <key>`, an invitation written to a file and `console-plugin init` no longer load the library that reads a pack: about 190 ms and 250 modules less on the machine it was timed on. Only `console skills`, `console skill` and a plugin's own load it.
- **Where a line has a word no shell spelling serves, the sentence in its place is the `skillcdn` command's own.** `console skill --file with this file, quoted for your shell (no line is printed to run: ...)` where it said `... with this file's path, quoted for your shell. No line is printed to run: ...`. A program that matched the old sentence matches the new one.

A search in a pack written in another language than the query finds a skill by its translations, since each read is that command's own: a Korean search of a pack written in English with Korean translations puts the skill that does the job first more often. Nothing is indexed again, and a search in the pack's own language is ranked as before.
