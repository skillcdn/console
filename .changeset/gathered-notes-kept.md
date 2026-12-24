---
"@skillcdn/console": patch
---

What the `slack` wake source gathers keeps its notes where it said nothing of them ([ADR-0216](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), as the `discord` source does.
Where the messenger answered none of its reads, a limit on requests say, no wake is raised and every conversation stays noted: before, a wake of nothing but the ids of the conversations past the twelve it reads went up, and their notes were let go.
A conversation past the twenty such a wake names stays noted for the next interval, and the line says `left for the next` of those it counts.
A conversation written in while it is read waits on from the first message after what was read, not from the latest, and a note whose message was deleted before the read is let go at once, unless it was made while that read was under way.
A conversation the messenger refuses stays noted until the console took the wake that says so.
How long ago it says a message was written, and whether a wake counts a message as one the agent's present conversation holds, goes by Slack's clock once an answer of Slack's said it: before, a machine's clock a few minutes off made both wrong.
The heading of such a wake says `none of which woke you` of what it holds, where it said `none of it said to you by name`: what was written in a channel while the account was not in it wakes nobody, whatever it says, and is gathered with the rest.
