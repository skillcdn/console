---
"@skillcdn/console": patch
---

Breaking: a conversation an agent account says it listens to is kept as one it follows ([ADR-0323](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where a conversation was kept only as one left out.
`console agent listen <source>:<conversation>` keeps the conversation with `off` false, for every wake source alike, which is also what one put back is kept as; `--off` leaves it out as before.
What following a conversation means is the wake source's to say: at Slack every conversation the member is in is gathered unless left out, so nothing changes there but what is listed.
`console agent listen`, `console agent <handle>` and the account's page name such a row as a conversation followed.

For whoever builds on the package: `GET /api/v1/agents/<handle>/listens` and what `POST /api/v1/agents/me/listens` answers hold a conversation with `off: false`, which no console answered before, so a reader that took every conversation's row for one left out reads `off`.
The command of 0.8.0 does not, and lists a conversation followed as one left out until it is updated; its runner reads only what is left out, and loses nothing.
A wake source is handed such a place by `WakeHost.listens()` with `off` false and no thread.
The console keeps its word of `MAX_AGENT_CONVERSATIONS_FOLLOWED` conversations followed, a new export, the oldest let go of where one more is said, and the language packs have one word more, `agents.page.settings.listens.kinds.conversationFollowed`.
No migration: the table holds such a row as it is.
