---
"@skillcdn/console": patch
---

What is written at Discord in a channel an agent account follows, without naming it, reaches the account gathered ([ADR-0216](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)): the `discord` wake source hands over what it noted, at the interval the `slack` source gathers by, sixty minutes or what `gather.every` of `runner.json` names, in one wake under the key `discord:gathered`.
Each noted channel is read with the bot's own token, its latest fifty messages, and said by how many were written there since the last message a wake brought the agent, a few of them with who wrote each, and the command that reads the rest.
The channels a person wrote in stand first, and the wake waits where all of it came through an app, as every agent account's messages do: what agent accounts write to each other in a channel wakes none of them.
What it reads there that was said to the account, by its name, in answer to it or by a call of everyone or of a role it holds, is no news, also where no event of it came: it is raised as a message read after a gap is, one wake a place for the latest such message, with the line that says it comes late and the earlier ones as said before it.
A message found less than a minute after it was written carries no such line: it reaches the account as soon as a wake of its event might.
What was said to the account there before its own later message in the channel raises nothing, as after a gap: the account was there since.
That wake comes before the gathered one, which leaves out what it carried, and a channel in which a read after a gap still owes a place its wake is not read meanwhile: its note stays.
Nothing is said twice and the account's own messages are left out; a channel Discord refuses the bot is named once, by a short name of why, and one whose read came to nothing for now, or whose wake the console did not take, stays noted.
What is no refusal of Discord's and may last is not said as one, neither a failure of its own (any 5xx) nor what a proxy before it answers, a refusal that carries no code of Discord's or an answer that does not read: the channel stays noted, and at four hand-overs in a row it is named once as not read and noted no more until something is written there again.
A channel that answers the bot no message at all though one was written there, which is what Discord answers a bot that may not read a channel's history, is said once in a line of its own.
A forum the account follows gathers nothing yet: its posts are threads, followed one by one.
`console agent <handle>` says how the gathering stands, as it does of Slack's.
The page `references/discord-wakes.md` of the skill `running-an-agent` says what a gathered wake holds.
Written from Discord's documentation and tested against invented events and answers: none of it was seen at Discord.
Of what was said to the account in a channel, a gathering raises the latest message that nothing woke for: one that woke already hides no earlier one.
