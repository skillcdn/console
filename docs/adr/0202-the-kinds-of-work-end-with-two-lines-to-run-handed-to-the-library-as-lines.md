# ADR-0202: The kinds of work end with two lines to run, handed to the library as lines

- Status: Accepted
- Date: 2026-12-06
- Amends [ADR-0197](0197-the-kinds-of-work-end-with-the-search-as-the-line-to-type-the-kinds-folder-as-its-flag.md), points 1 and 2, in how the line reaches its reader: no longer as what the search is called inside the library's sentence, but as the line the library takes for it. The line itself and its five results (point 3) stand.

## Context

`console skills --kinds` ends with how a job of one of the kinds goes on. Since ADR-0197 the console said the search there as the line to type, by handing the library the whole line as the search's name: the library named a search and a load in one sentence and took no line, so the line stood in the middle of that sentence, followed by "finds it by", and the load was a command without its path.

SkillCDN 0.6.6 takes the line: `readPack` of `@skillcdn/cli` has an option `searchKind`, beside `loadFound`. Given one, the kinds end with the search and the load as a line each, each at the end of its own line of the text and followed by no full stop, as a line to run is printed everywhere else. The `skillcdn` command prints its own kinds that way.

## Decision

1. **The console hands the library its two lines**: `searchKind`, `console skills --search "<words>" --path <the kind's folder> --limit 5`, and `loadFound`, `console skill <its path>`, each followed by the flags that say where the pack was read, as the read was given them. A plugin's pack says the plugin's commands the same way.
2. **Every other word is the library's**, as ADR-0179 has it: the lines of the kinds, their bound, and the sentences around the two lines. The console words nothing of them.
3. **Where a word of where the pack is read has no spelling every shell takes**, the library's own sentence stands in place of each line (`lineWithout`, ADR-0186), which says what to give the command.
4. **A folder is still sent without its closing slash.** SkillCDN 0.6.6 reads a folder as it is written, `design/`, but the command works with every console of its line, and a console built on an earlier SkillCDN refuses the slash.

## Consequences

- The two commands print the kinds in one frame: an agent that learned it under one reads it under the other.
- The search and the load are each run as they stand: nothing follows a line on its own line.
- The text is one line longer, once in a conversation.
- **Rejected:**
  - keeping the line inside the sentence: it is what the library's option was made to end, and a line followed by words is not one to copy whole;
  - dropping `--limit 5`, as the `skillcdn` command's line names no limit: the console's search prints ten results where none is said, and five serve (ADR-0197, point 3).
