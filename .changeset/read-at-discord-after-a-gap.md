---
"@skillcdn/console": patch
---

What was written at Discord while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), as it does at Slack.
A session gone on with needs nothing read: Discord sends again what that connection missed.
After a session begun anew, ten seconds or more after the moment the `discord` wake source last knew itself to listen, or after a connection that ended in any way but the runner's own stop, the source reads what was written since with the bot's own token, never further back than seven days, and hands each message to the rules an event of it meets.
So it does at Discord's next word on a session that lived through a machine's sleep, from the moment kept before the sleep.
It reads the direct conversations it keeps by name, then the channels and threads of the bot's servers in which Discord says something was written since, what the account follows first, and a thread archived meanwhile where the source keeps a name of it.
What was written in a thread before the bot last joined it wakes nobody, where Discord says when it joined; a moment of joining more than a minute ahead of Discord's clock is taken for none said.
Where the latest message said to the agent in a place woke by its own event and an earlier one of the gap did not, the place's wake is for that earlier one; a place whose wake cannot read what was said before it for now is tried once a pass.
One wake is raised a place, for the latest message there that would have woken the agent at once, with one line more after its first: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Discord for you`.
The line names why only for a message written in a gap of listening; one read for a wake the console did not take, or found by a gathering, says `Written 3 hours ago: it reaches you late` and no more.
A read that waits for a session keeps no channel from the gathering meanwhile.
The earlier ones are carried as what was said before it, and one of them that was said to the agent as well says so at the end of its line (`said to you too`, with the message's id in a channel, where an answer is a reply to it), the heading saying once what that means.
What would have woken nobody in a channel followed is noted for the gathered wake, which hands nothing over while a pass reads and reads no channel a read still owes its wake; a wake of an event is as it was, but that a wake that waits marks nothing as said to the agent.
A wake the console did not take of a message heard on the session begins such a read at that message's moment, where the message was lost before.
What a gathered wake's own read finds that was said to the agent is raised the same way, one wake a place before the news, where each such message had a wake of its own after it.
A read is bounded: two hundred places, the latest two hundred messages of each, twenty wakes a pass, one request after another half a second apart and Discord's limits on requests kept to, 420 requests a pass at the most where each is answered, a read asked again after a limit and each wake's own read beside them.
The read goes by Discord's clock, read off its answers, and puts no upper moment on itself where none said one.
What a pass could not read or raise, a server Discord had not said yet among it, is taken up again five minutes later, four passes at the most; what was never read is said in a line of the runner's, in counts.
Where Discord limits every call for longer than a pass waits, the next pass comes as that limit ends, thirty minutes later at the most, and the line says so.
A session begun anew while a pass reads has the pass wait for its servers before it judges what it read, and leave a place of a server not said by then to the next pass.
So is what is none of Discord's own answer, a refusal with no code of its, an answer that does not read or one that names another place than was asked of, and a wake whose own read of what was said before fails for now, raised at the last pass with how many of those messages were said to the agent.
A pass that can ask nothing, the token gone, changed or refused, stops at once, whether it reads or only hands its wakes over, and is none of the four: what it held stays and one line of the runner's says so, and the read goes on with the session that stands next; what a pass leaves is one bot's, and another bot's token begins the read anew.
A place that lasted through a pass with an answer that is none of Discord's own is asked of after the others in the next, and the last line names why, by the latest answer of each place.
Of a bot in more than a hundred servers the places of those past the hundred are not read, which the line says.
A message of the gap said to the agent that a waiting wake carried before as information is counted in the place's wake still, in a line of its own where the wake carries nothing else of what was said before.
A wake whose read of what was said before fails in a way of its own says that count too, as one Discord refused does.
What a wake counted as said to the agent, in its heading or in a line of its own, is raised and counted by nothing after it in the same conversation.
A channel Discord says was written in that answers no message at all, which a bot is answered where it may not read a channel's history, is said in that line as not read (`no_messages`).
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
Not found: the first message someone ever wrote the bot directly, where it was written in a gap, since Discord lists a bot none of its direct conversations; and a thread archived in the gap that the source keeps no name of.
The read is written from Discord's documentation and tested against invented answers; it was not seen at Discord.
