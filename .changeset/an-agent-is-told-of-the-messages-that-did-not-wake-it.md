---
"@skillcdn/console": patch
---

An agent account is told of the messages its runner let go. A runner raises 400 wakes an hour at the most for what is written in the conversations its account hears whole, and lets go of every one past them. The next wake from that messenger says so, once an hour at the most: how many messages of which conversation did not wake the agent and how far back that goes, the command that reads what was written there (`console agent messages slack:<channel>`) and the one that takes the channel off (`console agent listen slack:<channel> --off`), which leaves what is said to the agent there. Nothing changes between the command and the console.

For a wake source of one's own: a wake raised by listening alone says the conversation it was written in (`place` of `WakeKind`, as the source spells one after its name in a key), in what it raises and in what it asks `WakeHost.room`; the runner counts by it, and names the two commands where the source has `read` and `place`. A source that says no place is told a count with no conversation named.
