---
"@skillcdn/console": patch
---

`console skills --kinds` ends with the search as the line to type ([ADR-0197](https://github.com/skillcdn/console/blob/main/docs/adr/0197-the-kinds-of-work-end-with-the-search-as-the-line-to-type-the-kinds-folder-as-its-flag.md)): `console skills --search "<words>" --path <the kind's folder> --limit 5`, with `--project`, `--url` and `--account` as the read was given them, where it said `console skills --search` and left the flag that keeps a search to a folder to be found in the help. Every bare word after `--search` is of the query, so a folder typed after the words was searched for as a word. A plugin's pack says the plugin's command the same way; the rest of the sentence is the `skillcdn` command's, as before.
