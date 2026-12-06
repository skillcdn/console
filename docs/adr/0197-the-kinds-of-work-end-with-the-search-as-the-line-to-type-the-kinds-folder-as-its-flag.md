# ADR-0197: The kinds of work end with the search as the line to type, the kind's folder as its flag

- Status: Accepted; how the line reaches its reader (points 1 and 2) is amended by [ADR-0202](0202-the-kinds-of-work-end-with-two-lines-to-run-handed-to-the-library-as-lines.md): the search and the load are handed to the library as lines, and each ends a line of its own
- Date: 2026-12-04
- Amends [ADR-0179](0179-a-read-of-a-pack-is-asked-for-by-the-skillcdn-commands-own-arguments-its-search-and-its-kinds-are-that-commands-and-its-library-is-loaded-where-a-pack-is-read.md), point 3, in one thing: the closing sentence of the kinds names the search by the flags that keep it to a kind's folder, beside those that say where the pack was read.

## Context

`console skills --kinds` ends with what a job of one of the kinds begins with: the search, "kept to the kind's folder", and the load. The sentence is the `skillcdn` command's, and the console says in it how its reads are called. It called the search `console skills --search`, which names no way to keep a search to a folder.

A session that read the kinds for a job and went on to search the kind's folder did not know the flag. It ran the search's help once more to find `--path`. Since ADR-0179 every bare word after `--search` is of the query, so a folder typed after the words, as a reader who does not know the flag types it, is searched for as a word.

## Decision

1. **The kinds call the search by the line to type:** `console skills --search "<words>" --path <the kind's folder> --limit 5`, then the flags that say where the pack was read, as the read was given them. A plugin's pack says the plugin's command the same way.
2. **The sentence stays the `skillcdn` command's.** Only what the console's search is called changes, which is the console's to say: the lines, their bound and the rest of the sentence are that command's, as ADR-0179 has them.
3. **Five results** are what the line asks for: the help of a search says that three to five find the skill a task needs, and ten are printed where no limit is said.

## Consequences

- An agent that reads the kinds types the search as it stands, with its words and the folder in their places. One read of the help less for every conversation that goes on to a search.
- The sentence is some fifty characters longer, once in a conversation.
- The `skillcdn` command's own kinds name its search without the flag; that is the main repository's to change.
- **Rejected:**
  - a sentence of the console's own after the kinds: a read is printed as it is and nothing is added to it (ADR-0124);
  - leaving `--limit` out: the search then prints ten results where five serve, in every conversation.
