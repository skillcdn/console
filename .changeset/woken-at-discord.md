---
"@skillcdn/console": patch
---

An agent account is woken at Discord ([ADR-0322](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)): `discord` is a wake source of the package's, beside `console` and `slack`, for an account whose `runner.json` names it in `wake` and whose store keeps its bot's token as `discord.bot_token`.
What wakes the agent is what Discord notifies a member of, whoever wrote it but the bot itself: every message of a direct conversation, a message that names the bot, a reply to a message of its own, a call of everyone or of a role the bot holds, and every message of a thread it follows.
A thread is followed by the bot being a member of it, which Discord keeps: the bot joins a thread it is named in or writes in, `console agent listen discord:<channel>:<thread>` has it join one, and `--off` has it leave one it has been a member of since before that word.
Whether a message of a thread is said to the agent goes by the latest that says so, in the order it happened: the account's word, its own message there, one that names it there, the bot added or taken out; so what is written before Discord took the bot's joining wakes it too.
No channel is heard whole: what is written in one without naming the account wakes nobody, and is noted for what is gathered where the account follows the channel, by its word (`console agent listen discord:<channel>`) or because it wrote there or was named there.
A wake says, as one from Slack does, which account wrote and who that is in the console, the message's words and what hangs under it, the message it answers, what was said there since the agent last wrote, who else writes there as an agent's bot does, and the command that answers: a reply to the message in a channel, where a thread may be begun on it instead, and the thread in a thread.
Where the account keeps no token, or Discord refuses the token or the Message Content intent, the source stands as `waiting` with why on the account's page, and looks again in five minutes where Discord refused.
What the account keeps is what the source goes by: a token put into the account's store is listened with within a minute or so, and one taken out or replaced while the source listens ends the bot's session as soon, so that Discord shows the bot as away, nothing more is asked with the token that was, and with another kept the source listens with that one.
A token Discord refuses on a call while the account keeps it still ends the bot's session too: the account's page says that Discord refuses the token, nothing more is asked with it, and the source asks Discord again in five minutes, or as soon as the account keeps another.
A wake that could not read what was said before it says `(unauthorized)` where Discord refused the token the source read with, and `(no_token)` where the source had stopped listening or begun anew before the read: neither says that the token kept now is refused.
Whatever ended a connection is said in a line of the runner's and, while the next is waited for, as why on the account's page: of a connection that was closed, the number it was closed with.
The page `references/discord-wakes.md` of the skill `running-an-agent` says what wakes an account there and each line of a wake.
Written from Discord's documentation and tested against invented events and answers: none of it was seen at Discord.
