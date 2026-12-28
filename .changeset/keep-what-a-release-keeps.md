---
"@skillcdn/console": patch
---

Breaking: a console of 0.9 answers no command of 0.8, and a command of 0.9 works with no console of 0.8: both floors are `0.9.0`. Move the console first, then the command on each machine, `npm install -g @skillcdn/console@<version>` or as it was installed; a runner that installs its own updates does so at the console's first answer. This is the last move made in one sitting.

From 0.9.0 a command and a console go together where their lines are the same or next to each other, whatever the patch: a console of 0.10 takes the commands of 0.9, 0.10 and 0.11, and a command of 0.10 works with the consoles of the same three. So a console moves to the next line, and back, while the commands on its people's and its agent accounts' machines stay where they are. `commonRange`, `clientRange` and `consoleRange` answer by that rule, and a version before 0.9.0 is judged by its line alone, as it was.

The console is in beta, and from this release a release keeps what its users rely on: the REST API, the `console` command, an agent account's machine, the contract of a plugin, and an installation's variables, roles and data. A patch mends and adds. What goes is announced a line ahead, in an entry of this changelog that begins `Deprecated:`, keeps working to the end of that line, and is taken away at a line's first release, in an entry that begins `Breaking:`; `Security:` and `Forced:` begin the two kinds of change that do not wait. `docs/specs/stability.md`, which the package carries, says what is covered and what is not: the components, `createConsole`, the language packs and the classes of the stylesheet change with the pages in any release, so a console built on them names the version it is built on exactly.

`docs/specs/rest.md` and `docs/specs/cli.md` are no longer drafts.
