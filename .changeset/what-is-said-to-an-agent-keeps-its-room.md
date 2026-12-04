---
"@skillcdn/console": patch
---

A channel an agent account listens to no longer costs it what is said to it. Of the 600 wakes the console takes of a runner within an hour, the runner raises 400 at the most for what is posted in the conversations the account hears whole (`MAX_LISTENED_WAKES_PER_HOUR`) and lets go of every post past them, before anything is read for it, so that a direct message, a mention, a call of everyone and a reply in a thread the account follows are raised still. Before, a channel where an app posts by the hundred filled the hour by itself, and everything was let go for a while, a person's direct message among it. The runner says in a line of its log that it lets posts go, and keeps its count from one start to the next. Nothing changes between the command and the console.

For a wake source of one's own: a wake raised by the account's listening alone is marked `listened` (`RaisedWake`, `WakeKind`), and `WakeHost.room` says whether the hour has room for a wake before anything is read for it. A source that marks nothing is held to the console's bound alone, as before.
