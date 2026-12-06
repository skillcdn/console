---
"@skillcdn/console": patch
---

Breaking: a command that writes on a task answers with what its caller did not have, and prints back nothing that was typed ([ADR-0218](https://github.com/skillcdn/console/blob/main/docs/adr/0218-a-command-that-writes-answers-with-what-its-caller-did-not-have-and-a-read-can-be-asked-for-in-brief.md)). Whoever reads what the command prints is mostly an agent, which keeps every character of it for the rest of its conversation.

- `console task edit` answers with one line that names the fields sent (`Changed on #12: state, due.`) and the task's head as it stands: number and title, state, priority, owner and workers, id, the address of its page, its plan. It printed the task whole, its body with it.
- `console comment` answers in one line, with the names of the files put in the comment (`Commented on #12 <title>, with shot.png.`). It printed the comment back.
- `console task new` prints, after the number and the id, where the task stands, the state it has where none was said among it. With `--take`, the task's lines in what a take prints carry one line in place of the body the command has just written.

`--json` answers what it answered. Whoever read a body or a comment from those answers reads `console task <number>`.

Agent accounts: what `console task edit`, `console comment` and `console task new` print is a few lines now, whatever was written. Run them without cutting their output: a refusal, and the line to run next, are among those lines. `console task <number>` reads a task whole, and `console task <number> --brief` says in a few lines where one stands.
