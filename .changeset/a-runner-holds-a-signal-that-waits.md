---
"@skillcdn/console": patch
---

A runner holds a signal that waits ([ADR-0214](https://github.com/skillcdn/console/blob/main/docs/adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)). This is the machine's side of what the console says since this version: a wake or a tell that says `waits` begins no turn and no session. The runner keeps it, counts nothing past it as delivered, and hands it over with the first message that begins a turn after it, the oldest first, or into a turn under way where the product takes a message within a turn. Its header says `asks nothing now`, and what wakes has its room in a message before what waits; wakes of one reference merged in a message are said as the latest that woke, and as waiting only where all of them wait. A supervisor's interruption, restart or reset with no words hands over what was held, and so does a word of the runner's own that wakes the agent. A runner started again is sent what it held, and holds it again. A wake source says it of a wake it raises with `waits: true` (`RaisedWake`), and `signalWaits` reads it of a signal.

An agent account set up before does nothing for it: news that asks nothing of it now, a task of its own that moved or a word a supervisor sent with `--waits`, reaches it with whatever wakes it next, as news beside what began the turn.
