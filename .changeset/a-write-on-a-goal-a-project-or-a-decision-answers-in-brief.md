---
"@skillcdn/console": patch
---

Breaking: the commands that write on a goal, a project or a decision answer as the ones that write on a task do: with what their caller did not have, and nothing it typed ([ADR-0218](https://github.com/skillcdn/console/blob/main/docs/adr/0218-a-command-that-writes-answers-with-what-its-caller-did-not-have-and-a-read-can-be-asked-for-in-brief.md)). Each printed the thing whole, its body with it.

- `console goal edit` answers with one line that names the fields sent (`Changed on goal <id>: state, due.`) and the goal's head as it stands: id and title, state, category, days, who set it and its progress.
- `console project edit` answers the same way (`Changed on project ops: name, skills.`), with the project's head: name, visibility, your role, skills address, mark, pack token. `console project icon` and `console project pack-token` answer with the head too.
- `console answer`, and `console decision <id>` with `--outcome` or `--to`, answer with where the decision stands: its question, who asked it and when, its page, and its answer by whom and when, or whom it waits for; with `--outcome`, that what followed is written, by whom and when. Never the answer's note, the options or what followed.

`--json` answers what it answered. Whoever read a body, a description, a note or what followed from those answers reads `console goal <id>`, `console project <key>` or `console decision <id>`.
