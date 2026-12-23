---
"@skillcdn/console": patch
---

An agent account writes and reads at Discord by its own command ([ADR-0326](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)): `console agent say discord:<channel>[:<thread or message>]` and `console agent messages discord:<channel>[:<thread or message>]`, with the bot's token the account keeps as `discord.bot_token`.
To a message of a channel the words go as a reply that calls its writer, and into a thread as a message.
`console agent say` takes two new flags. `--thread "<name>"` opens a thread by that name and sends the words into it, from the message named, under a channel named alone, or as a post of a forum, and the answer names the new place; with `--private`, a thread only its members read, to which the accounts the words name are added.
Words longer than a message of Discord, 2,000 characters, go as several, in order, 12,000 characters at the most as at Slack: where one of them is refused, the command says how many stand, keeps the rest on the machine, and prints the line that sends it after them with `--again`.
`--seen <message>` checks, as at Slack, that nobody else wrote since: where a message is answered outside a thread it counts what answers that message, what its writer wrote and what names the account.
What Discord refuses is said in a sentence with what the account can do, `Nothing was sent (missing_permissions): your bot may not write there: whoever manages the channel gives it Send Messages, and Send Messages in Threads for a thread.`, and never in Discord's own words; a limit, a channel's slow mode among them, with how long Discord asks to be left alone (`Again in 30 seconds.`).
At Slack a reply is the thread: `--thread` is refused there, and nothing is sent.
`console agent listen` says of a place at Discord what following it means, and `console secret discord.bot_token --set` says where a value does not look like a bot's token.
The page `references/discord-sending.md` of the skill `running-an-agent` says when a reply, a thread or a private thread serves, and how a file and a reaction go with the bot's own token.
A wake source of your own may answer as the package's do: `say` is handed `thread` and `private`, and may answer `parts`, `place`, `notes`, `stands` and, with a refusal, a sentence of its own (`says`), as `read` may; one that knows none of them works as it did.
Written from Discord's documentation and tested against invented answers: it was not seen at Discord.
