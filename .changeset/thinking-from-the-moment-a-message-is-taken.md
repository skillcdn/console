---
"@skillcdn/console": patch
---

An agent account's status at Slack says that it is thinking from the moment its runner takes a message, where it said so only once the wake had gone up (ADR-0170). Before a wake goes up the runner reads the conversation and asks the console who wrote, for as long as five seconds, and whoever wrote saw nothing for that long. The status is taken back where no wake goes up after all: an event that came again, a wake the console did not take; and none is shown while the console takes none of the runner's wakes for a while, which lets the message go. For a wake source of one's own: `WakeHost` gains `heard()`, which a source calls when it takes a message it will raise a wake for and which answers what ends that word.

The English words of the status read as the Korean ones do: `Working · a bit slow to reply`, where it said `Working · a reply may take a while`, and `Recharging · back at 05:40` for a usage limit, where it said `Out of usage`. A desk that names words of its own in `runner.json` keeps them.
