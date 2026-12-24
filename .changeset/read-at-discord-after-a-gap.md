---
"@skillcdn/console": patch
---

What was written at Discord while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), as it does at Slack.
A session gone on with needs nothing read: Discord sends again what that connection missed.
After a session begun anew, ten seconds or more after the moment the `discord` wake source last knew itself to listen, or after a connection that ended in any way but the runner's own stop, the source reads what was written since with the bot's own token, never further back than seven days, and hands each message to the rules an event of it meets.
So it does at Discord's next word on a session that lived through a machine's sleep, from the moment kept before the sleep.
It reads the direct conversations it keeps by name, then the channels and threads of the bot's servers in which Discord says something was written since, what the account follows first, and a thread archived meanwhile where the source keeps a name of it.
One wake is raised a place, for the latest message there that would have woken the agent at once, with one line more after its first: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Discord for you`.
The earlier ones are carried as what was said before it, and one of them that was said to the agent as well says so at the end of its line (`said to you too`, with the message's id in a channel, where an answer is a reply to it), the heading saying once what that means.
What would have woken nobody in a channel followed is noted for the gathered wake, which is handed over only once the read is over; a wake of an event is as it was.
A read is bounded: two hundred places, the latest two hundred messages of each, twenty wakes a pass, one request after another half a second apart and Discord's limits on requests kept to, 420 requests a pass at the most.
What a pass could not read or raise, a server Discord had not said yet among it, is taken up again five minutes later, four passes at the most; what was never read is said in a line of the runner's, in counts.
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
Not found: the first message someone ever wrote the bot directly, where it was written in a gap, since Discord lists a bot none of its direct conversations; and a thread archived in the gap that the source keeps no name of.
The read is written from Discord's documentation and tested against invented answers; it was not seen at Discord.
