---
"@skillcdn/console": patch
---

Breaking: the console takes commands from 0.8.0 on, and the command consoles from 0.8.0 on (ADR-0038, ADR-0043): a command and a console go together within one line, and both floors begin the 0.8 line at its first version. A console from 0.8.0 answers a command of the line before with `426` and `client.outdated`, naming the version to install (`npm install -g @skillcdn/console@<the console's version>`), and a command from 0.8.0 is refused by a console of the 0.7 line as too new. Move a deployment and the commands that work with it in one sitting: the console first, each machine's command after it; an agent account's runner that installs its own updates does so once its console answers the new version. Where one machine's command serves several consoles, they move together, and a console still on the line before is reached meanwhile with that line's command (`npm exec --package=@skillcdn/console@<its version> -- console ...`).

A plugin whose manifest names the consoles it runs on within the 0.7 line (`"console": ">=0.7.0 <0.8.0"`) is refused by a 0.8.0 console until its range is raised: publish the plugin for the 0.8 line before the deployment that installs it moves.

Breaking: what was kept for a command, a runner or a console below 0.8.0 is gone with the floors, since none of them is answered any more. What a console of your own or a plugin changes for it:

- `BOARD_PARTS_FROM` is no export: the console writes every wake of the board's that carries someone's words in parts (`wakeTextOf`), whatever version the account's runner last said.
- `movedFrom` is no export and `matchRoute` answers no route named `moved`: the addresses of the 0.1 line (`/p/<key>`, `/tokens`) lead nowhere. `/projects` shows the projects where it is.
- What a schema read as optional for the sake of a console that did not answer it yet is required, with its type. Something you build by hand to one of these types, a fixture of a test most of all, now says it, `null` where there is none:
  - a person (`RestPerson`): `managerId`, `language`, `kind`, `handle`, `title`, `avatarParts`; what is left out by design stays optional (`teams`, `email`, `invited`);
  - `GET /api/v1/me` (`RestMe`): `session`, `home`, `console`, `decisions`, `notifications`, the workspace's `language`, and a way in's `admits`;
  - the board: a project's `glyph` and `archivedAt`; a member's `listed`; a task's `agent`, `plugin`, `reviewer` and `lastRunEndedAt`; a goal's `agent`; a decision's `deciders`, `plugin`, `files`, `outcomeBy`, `outcomeAgent` and `outcomeAt`, its answer's `agent`, and `mayAnswer` where it is read by its id alone; an event's `via`; a run's `sessionId`; a document's `plugin`; a plate's `closed` and `reviews`, and `reviewing` in the brief form; the `plugins` of a project's rules; and the `total` of every listing that counts what it holds.
- `reportCountOf` is no export: a run of a brief listing says its `reportCount`, and carries no `reports`.
- `MyDecisions` takes its `record`, and `WorkList` a plate with `closed`, `reviews` and `reviewing`, always: neither falls back to the list drawn for a console that answered none.

The REST snapshot is taken again at the floors.
