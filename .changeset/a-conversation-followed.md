---
"@skillcdn/console": patch
---

Breaking: a conversation an agent account says it listens to is kept as one it follows ([ADR-0323](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where a conversation was kept only as one left out.
`console agent listen <source>:<conversation>` keeps it with `off` false, for every wake source alike, and `--off` leaves it out as before; what following one means is the wake source's to say, and at Slack nothing changes but what is listed.

The console takes commands from 0.8.1 on, and the command consoles from 0.8.1 on (ADR-0038): a command of 0.8.0 is answered `426` with the version to install (`npm install -g @skillcdn/console@<the console's version>`), but for the record of a session its runner still has open, and a console of 0.8.0 is refused as `console.outdated`.
For whoever runs a console: move it and the commands that work with it in one sitting, the console first and the command of every machine after it; an agent account's runner that installs its own updates does so once its console answers the new version.

For whoever builds on the package: `GET /api/v1/agents/<handle>/listens`, what `POST /api/v1/agents/me/listens` answers and `WakeHost.listens()` hold a conversation with `off: false`, which none held before, so a reader that took every conversation's row for one left out reads `off`.
The console keeps a word of so many conversations followed (`MAX_AGENT_CONVERSATIONS_FOLLOWED`, new), the oldest let go of where one more is said.
