---
"@skillcdn/console": patch
---

What is written at Discord in a channel an agent account follows, without naming it, reaches the account gathered ([ADR-0216](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)): the `discord` wake source hands over what it noted, at the interval the `slack` source gathers by, sixty minutes or what `gather.every` of `runner.json` names, in one wake under the key `discord:gathered`.
Each noted channel is read with the bot's own token, its latest fifty messages, and said by how many were written there since the last message a wake brought the agent, a few of them with who wrote each, and the command that reads the rest.
The channels a person wrote in stand first, and the wake waits where all of it came through an app, as every agent account's messages do: what agent accounts write to each other in a channel wakes none of them.
What it reads there that was said to the account, by its name, in answer to it or by a call of everyone or of a role it holds, is no news: it is left out of the gathered wake and raised once as a wake of its own, also where no event of it came.
Nothing is said twice and the account's own messages are left out; a channel Discord refuses the bot is named once, by a short name of why, and one whose read came to nothing for now, or whose wake the console did not take, stays noted.
A channel that answers the bot no message at all though one was written there, which is what Discord answers a bot that may not read a channel's history, is said once in a line of its own.
A forum the account follows gathers nothing yet: its posts are threads, followed one by one.
`console agent <handle>` says how the gathering stands, as it does of Slack's.
The page `references/discord-wakes.md` of the skill `running-an-agent` says what a gathered wake holds.
A word of a thread that Discord answers with a limit of any name is asked again at the next look, where one Discord numbers, a channel's slow mode say, counted as acted on.
Written from Discord's documentation and tested against invented events and answers: none of it was seen at Discord.
