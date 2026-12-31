---
"@skillcdn/console": patch
---

A command on the board works in the only project you may work in where nothing names one, and asks for `--project` only where there are several.
`console whoami` and `console login` name the projects there are, so that the next command needs no listing first; `whoami --json` says `projectSource: { "kind": "only" }` for the only one.
The first lines of `console help` say who you act as, at which console and in which project, and mark the lines that need a project where none is named.
