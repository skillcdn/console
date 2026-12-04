# ADR-0186: A line printed to run is spelled from the skillcdn command's entry point for the line, and what stands in its place is that command's sentence

- Status: Accepted
- Date: 2026-12-04
- Amends [ADR-0179](0179-a-read-of-a-pack-is-asked-for-by-the-skillcdn-commands-own-arguments-its-search-and-its-kinds-are-that-commands-and-its-library-is-loaded-where-a-pack-is-read.md), point 8: the sentence that stands in place of a line is the `skillcdn` command's too; and point 9: a line is spelled without the library that reads a pack, which is loaded where a pack is read and nowhere else.
- Adopts SkillCDN 0.6.5, on the same line ([ADR-0034](0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)).

## Context

ADR-0179 took the spelling of a line from `shellLine` of `@skillcdn/cli`, and loaded that package where a pack is read. Two things were left, and it named both:

- **A take given `--project` loaded the whole library** to spell the words of its first line: the reads of a pack, the full build of zod and a YAML parser, for one word. An agent account in its desk gives `--project` at every take. So did an invitation written to a file and `console-plugin init`.
- **Where a word has no spelling every shell takes,** the sentence that stood in place of the line was the console's own, since the package exported the line and not its sentences. The two commands said the same thing in different words.

SkillCDN 0.6.5 answers both (its ADR-0142): `@skillcdn/cli/line` exports `shellLine`, `readOnWithoutLine` and `lineWithout`, and loads the address scheme of `@skillcdn/core` alone.

## Decision

1. **A line is spelled from `@skillcdn/cli/line`.** `cli/line.ts` is the one module that imports it, and the command imports that module where it begins. A take, an invitation and `console-plugin init` spell their words and load nothing of the library that reads a pack.
2. **The library that reads a pack is loaded by the commands that read one,** `skills`, `skill` and a plugin's own, and by nothing else: `cli/pack.ts` stays the one module that imports `@skillcdn/cli` and the main entry point of `@skillcdn/core`, and no command asks for it to spell a word. A test reads the sources and holds both.
3. **What stands in place of a line is the `skillcdn` command's sentence:** `readOnWithoutLine(cursor)` where a read goes on from a cursor, and `lineWithout(command, given)` where a line would name one thing of the pack, a file, a skill's folder, a skill to load. The console says what its reader gives the command (`this file,`, `this skill's folder,`), and where the pack is read where that was given too.
4. **A sentence stays the console's where the line is not of a pack's read:** the first line of a take, which names two commands at once, and the path of a file an invitation was written to.

## Consequences

- What a module loads, read in a fresh process on one machine: `cli/line.js` 9 modules in about 10 ms, `cli/pack.js` 253 in about 190 ms. A take given `--project` no longer pays the second.
- The sentence in place of a line changes its words with the main repository's next version, as a read does. It reads `<command> with <what is given> quoted for your shell (no line is printed to run: ...)` where the console's said `<command> with this file's path, quoted for your shell. No line is printed to run: ...`.
- The command no longer says anything where the library does not load: nothing of a take or an invitation depends on it.
- **Rejected:**
  - keeping the console's own sentences beside the exported ones: two wordings of one thing, which is how the two commands came to differ;
  - importing `@skillcdn/cli/line` wherever a line is made: one module keeps the rule in one place, and the test that holds what loads the library reads one import.
