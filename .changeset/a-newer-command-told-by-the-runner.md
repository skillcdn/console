---
"@skillcdn/console": patch
---

A runner tells its agent that a newer command exists, once for a version of the console (ADR-0182). Where the console runs a newer version than the command the runner runs from, and still takes this one, the next message the agent is handed carries the runner's own word of it ahead of the signals: the two versions, that nothing is refused meanwhile, the command that installs the console's version the way this command was installed, and that the runner sees the update and is started again with it by itself. No turn is begun for it, and the runner installs nothing. So a release reaches every agent account with its next piece of work, and nobody sends a `console agent tell` for it.

The version told of is kept in the runner's state file (`newer`), so a runner started again says nothing twice, and a console that goes back to a version before it, or two of one deployment that answer in turn, says nothing again: a version newer than the one told is told. For a console of one's own that builds a runner: `RunnerOptions` takes `consoleVersion`, what the console's last answer said its version is; a runner given none says nothing.
