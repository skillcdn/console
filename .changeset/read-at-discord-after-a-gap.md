---
"@skillcdn/console": patch
---

What was written at Discord while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), as it does at Slack.
Discord sends again by itself what a session that goes on had missed; after a session begun anew, or a machine's sleep, the `discord` wake source reads what was written since with the bot's own token, never further back than seven days.
One wake is raised a place, for the latest message there that would have woken the agent at once, with a line that says how late it comes: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Discord for you`.
The earlier ones are carried as what was said before it, those said to the agent marked `said to you too`, and what would have woken nobody is noted for the gathered wake.
What a wake said was said to the agent is raised and counted by nothing after it in the same conversation.
A wake the console did not take is raised again, where it was lost before, and what was written in a thread before the runner knew the account's word to follow it is brought too: that place alone is read for it.
The read is bounded and keeps to Discord's limits on requests: what a pass could not read or raise is taken up again five minutes later, four passes at the most, and a line of the runner's says in counts what was never read.
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
A thread is heard after a gap as it is live: a plain message after one that names the account there, or after one of its own, is said to it.
Not found: the first message someone ever wrote the bot directly, where it was written in a gap, since Discord lists a bot none of its direct conversations; what was written in a thread archived in the gap that the source keeps no name of; all of one place before its latest two hundred messages; and what stands in a server past the bot's first hundred.
The rules in full are in [`docs/specs/runner/discord-gap.md`](https://github.com/skillcdn/console/blob/main/docs/specs/runner/discord-gap.md).
The read is written from Discord's documentation and tested against invented answers; it was not seen at Discord.
