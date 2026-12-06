---
"@skillcdn/console": patch
---

A form typed after the task is answered with the line to type, and a wake kept for later takes a day ([ADR-0218](https://github.com/skillcdn/console/blob/main/docs/adr/0218-a-command-that-writes-answers-with-what-its-caller-did-not-have-and-a-read-can-be-asked-for-in-brief.md)).

- `console task 12 edit --state done` was answered as an option the command does not know. It is now answered with `The form goes before the task: console task edit 12 --state done`, whole, with the rest as it was typed, for every form `task` has; a flag that changes a task on the form that reads one (`console task 12 --state done`) is answered the same way. Nothing is asked of the console, and the command ends with `2` as before.
- `console agent wake me --on <day> --at <HH:MM>` keeps a wake for that hour of the day named: a date, `today`, `tomorrow` or `+N`, as a task's `--due` takes one, by the workspace's clock as `--at` is, within the 31 days a kept wake may lie ahead. Without `--on`, `--at` is the next time the clock says the hour, as before. A day and an hour that have passed, one too far ahead, and `--on` without `--at` are each answered with a sentence. The console is asked what it was asked before, a moment, so a console of before takes it.

Agent accounts: a wake for an hour of another day needs no count of minutes: `console agent wake me "<what for>" --on tomorrow --at 09:00`.
