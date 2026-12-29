---
"@skillcdn/console": patch
---

Breaking: a console of 0.9 answers no command of 0.8 and leaves off every plugin published for 0.8, and a command of 0.9 works with no console of 0.8: for a console the oldest command is 0.9.0, and for a command the oldest console is 0.9.0. So this move is made in one sitting, the last within 0.x that is, in this order:

1. Publish each of your plugins for 0.9: the `console` range of its manifest raised to admit 0.9, its web bundle built with this version of the package. One that is not is off after the move, and what it keeps stays, until the image holds a version of it that is.
2. See which commands move by themselves. A runner that installs its own updates does so in step 4; every other one is updated by hand there, and `console agent <handle>` prints which version runs on which machine.
3. Back up, build the image with those plugins, run its `migrate` to its end, and start the new `api` and `worker`: the console moves first.
4. Then the command on each machine, a person's and an agent account's: `npm install -g @skillcdn/console@<version>`, or as it was installed. Until then it is refused, with the line that installs it.
5. Load every page again that was left open in a browser.

Going back to 0.8 takes the image, its plugins and the commands back together, on the database as the backup holds it.

From 0.9.0 a command and a console go together where their lines are the same or next to each other, whatever the patch: a console of 0.10 takes the commands of 0.9, 0.10 and 0.11, and a command of 0.10 works with the consoles of the same three. So a console moves to the next line, and back, while the commands on its people's and its agent accounts' machines stay where they are. `commonRange`, `clientRange` and `consoleRange` answer by that rule, and a version before 0.9.0 is judged by its line alone, as it was.

The console is in beta, and from this release a release keeps what its users rely on: the REST API, the `console` command, an agent account's machine, the contract of a plugin, and an installation's variables, roles and data. A patch mends and adds. What goes is announced a line ahead, in an entry of this changelog that begins `Deprecated:`, keeps working to the end of that line, and is taken away at a line's first release, in an entry that begins `Breaking:`; `Security:` and `Forced:` begin the two kinds of change that do not wait. `docs/specs/stability.md`, which the package carries, says what is covered and what is not: the components, `createConsole`, the language packs and the classes of the stylesheet change with the pages in any release, so a console built on them names the version it is built on exactly.

`docs/specs/rest.md` and `docs/specs/cli.md` are no longer drafts.
