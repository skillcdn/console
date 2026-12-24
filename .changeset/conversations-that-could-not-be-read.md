---
"@skillcdn/console": patch
---

`console agent <handle>` says of the conversations a wake source could not read for its gathering that they could not be read (`2 conversations waiting to be read, 1 conversation that could not be read`), where it said that the messenger refused them ([ADR-0216](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)): the count holds those a messenger refused, and those it failed at so many times in a row that the agent was told.
A conversation at Slack that the account left out by its word (`console agent listen slack:<conversation> --off`) is in neither count, where one refused before that word stayed counted as not read.
The REST API's name for the count stays `refused`.
