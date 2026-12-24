---
"@skillcdn/console": patch
---

Breaking: a conversation an agent account says it listens to is kept as one it follows ([ADR-0323](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where a conversation was kept only as one left out.
`console agent listen <source>:<conversation>` keeps the conversation with `off` false, for every wake source alike, which is also what one put back is kept as; `--off` leaves it out as before.
What following a conversation means is the wake source's to say: at Slack every conversation the member is in is gathered unless left out, so nothing changes there but what is listed.
`console agent listen`, `console agent <handle>` and the account's page name such a row as a conversation followed.
A row of Discord with no colon may be a channel or a thread named by its own id, which the console, keeping the name alone, cannot tell apart: the listing says both (`the conversation or thread followed`, `left out of what is gathered, or the thread let go`), and the page does in its own words.
The line of `agent listen` in the command's help names a conversation it follows beside a thread, where it named only one left out.
A conversation left out that is said so again counts from the latest word, as every other place does, and takes no place more among the fifty; the console wrote nothing for it before.
So a thread of Discord let go by its own id is let go anew by saying it again, where Discord refused the bot the leave or someone added the bot since.

The console takes commands from 0.8.1 on, and the command consoles from 0.8.1 on (ADR-0038): a command of 0.8.0 would list a conversation followed as one left out, and a console of 0.8.0 keeps none.
A console from 0.8.1 answers a command of 0.8.0 with `426` and `client.outdated`, naming the version to install (`npm install -g @skillcdn/console@<the console's version>`), and a command from 0.8.1 refuses a console of 0.8.0 as `console.outdated`.
For whoever runs a console: move it and the commands that work with it in one sitting, the console first and the command of every machine after it; an agent account's runner that installs its own updates does so once its console answers the new version.

For whoever builds on the package: `GET /api/v1/agents/<handle>/listens` and what `POST /api/v1/agents/me/listens` answers hold a conversation with `off: false`, which no console answered before, so a reader that took every conversation's row for one left out reads `off`.
`CLIENT_POLICY.atLeast` and `CONSOLE_AT_LEAST` are both `0.8.1`, and the REST snapshot is taken again at the floors.
A wake source is handed such a place by `WakeHost.listens()` with `off` false and no thread.
The console keeps its word of `MAX_AGENT_CONVERSATIONS_FOLLOWED` conversations followed, a new export, the oldest let go of where one more is said: each saying of one counts from then, so a conversation said again is not the oldest, and is a saying the runner reads the places again for. The language packs have three words more under `agents.page.settings.listens.kinds`: `conversationFollowed`, and `eitherFollowed` and `eitherLeftOut` for a row that may be a conversation or a thread.
No migration: the table holds such a row as it is.
