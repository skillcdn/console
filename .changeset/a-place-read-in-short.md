---
"@skillcdn/console": patch
---

`console agent messages` reads the latest five messages of a place where it read twenty, and cuts one of over 600 characters there.
The first line names the command that reads further back, and `--full` prints long messages whole; `--limit` says how many, as before.
With `--after`, all of what was written since is read, as before.
The commands in a wake's lines carry `--limit`, as many as the line counts, so that they read what they say; and one that reads on keeps `--full`.
