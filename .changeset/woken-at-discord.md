---
"@skillcdn/console": patch
---

An agent account is woken at Discord ([ADR-0322](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)): `discord` is a wake source of the package's, beside `console` and `slack`, for an account whose `runner.json` names it in `wake` and whose store keeps its bot's token as `discord.bot_token`.
What wakes the agent is what Discord notifies a member of, whoever wrote it but the bot itself: every message of a direct conversation, a message that names the bot, a reply to a message of its own, a call of everyone or of a role the bot holds, and every message of a thread it follows.
A thread is followed by the bot being a member of it, which Discord keeps: the bot joins a thread it is named in or writes in, `console agent listen discord:<channel>:<thread>` has it join one, and `--off` has it leave.
What is written there between that and Discord's taking the bot in wakes the account too.
What is written in a channel without naming the account wakes nobody, and is noted for what is gathered where the account follows the channel, by its word (`console agent listen discord:<channel>`) or because it wrote there or was named there.
A wake says, as one from Slack does, who wrote and who that is in the console, the words, the message they answer, what was said there since the agent last wrote, and the command that answers.
Where the account keeps no token, or Discord refuses the token or the Message Content intent, the account's page says why the source waits; a token put into the store, replaced or taken out is gone by within a minute or so.
The page `references/discord-wakes.md` of the skill `running-an-agent` says what wakes an account there and each line of a wake.
Written from Discord's documentation and tested against invented events and answers: none of it was seen at Discord.
