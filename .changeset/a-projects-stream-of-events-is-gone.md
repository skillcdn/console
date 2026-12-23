---
"@skillcdn/console": patch
---

Breaking: `GET /api/v1/projects/<key>/events/stream` is gone, and `eventStreamUrl` of the client with it; there is nothing at the old address. A program that follows a project asks `GET /api/v1/projects/<key>/events?after=<the last number it has>` every so often, or listens to `GET /api/v1/changes`, which names `project:<key>` when something of it changed, and then asks.

The console tells a window, or a program, what changed over `GET /api/v1/changes` (ADR-0316): the names go to whoever may see the thing at that moment and to nobody else, and the stream ends with the session or the token that opened it. Its first message says what changed since the reader last heard of anything (`away`) and the console's version. `client.changesUrl(away)` answers its address, `restChangesSchema` is what a message carries, and `CHANGE_NAMES` lists the names.

A program that keeps a project's tasks reads them whole once and what changed from then on (ADR-0317): `GET .../tasks?through=true` says the number of the project's last event the tasks are no older than (`before=<number>` reads the pages after the first), and `GET .../events?after=<that number>&tasks=true` answers what happened since with the tasks it is about, those put away among them; where it answers no `tasks`, the board is read whole again. `through=true` is taken by the project's decisions and its goals too. In the client: `tasks({ through, before })`, `decisions({ through })`, `goals({ through })` and `events(after, { tasks: true })`.

Where several processes serve a console and the one that answers cannot tell yet what another told of, `GET .../events` and `GET .../plugin-events` say `behind: true`: ask again a few seconds later, as the pages do.
