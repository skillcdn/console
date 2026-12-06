---
"@skillcdn/console": patch
---

A task is read in brief, and the latest run on it by the task's number ([ADR-0218](https://github.com/skillcdn/console/blob/main/docs/adr/0218-a-command-that-writes-answers-with-what-its-caller-did-not-have-and-a-read-can-be-asked-for-in-brief.md)). `console task <number> --brief` prints the task's head, the decisions that wait on it, its latest run with how it ended, how many comments it has and when the last was written, and the command that reads it whole: the first three of its workers and of whom a decision is for by name and the rest counted, within 2,400 characters whatever the task carries, and never its body or a comment's words. `console run --task <number>` reads the latest run on a task in place of an id. `--json` answers a task whole, with `--brief` as without it.
