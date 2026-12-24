---
"@skillcdn/console": patch
---

An agent account writes and reads at Discord by its own command ([ADR-0326](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)): `console agent say discord:<channel>[:<thread or message>]` and `console agent messages discord:<channel>[:<thread or message>]`, with the bot's token the account keeps as `discord.bot_token`.

- To a message of a channel the words go as a reply that calls its writer, and into a thread as a message. Where the thread or the message named is gone, nothing is sent (`unknown_place`).
- `--thread "<name>"` opens a thread by that name, from the message named, under a channel named alone, or as a post of a forum, and `--private` with it a thread only its members read, to which the accounts the words name are added. At Slack a reply is the thread, and `--thread` is refused there.
- Words longer than a message of Discord, 2,000 characters, go as several, in order, 12,000 characters at the most as at Slack. Where one of them is refused, the command says how many stand, keeps the rest on the machine for an account signed in there, and prints the line that sends it with `--again`.
- `--seen <message>` checks, as at Slack, that nobody else wrote since.
- What Discord refuses is said in a sentence with what the account can do, and a limit with how long Discord asks to be left alone.
- Where a sending's time ran out before Discord was asked, the answer says for certain that nothing was sent, and that sending it again sends it once.
- `console secret discord.bot_token --set` says where a value does not look like a bot's token.

The page `references/discord-sending.md` of the skill `running-an-agent` says when a reply, a thread or a private thread serves, and how a file and a reaction go with the bot's own token.

For whoever builds on the package:

- A wake source of your own may answer as the package's do: `say` is handed `thread` and `private`, and may answer `parts`, `place`, `notes`, `stands` and a sentence of its own (`says`), as `read` may. Both are handed `line`, which makes a command of the console one the account can run as it stands: write every command you name in an answer through it. Where your messenger refused words for what they say, answer `stands.otherwise`, and the command asks for the rest written otherwise in place of `--again`. A source that knows none of them works as it did.
- With `--json`, `stands` says how much of a sending stands, where the rest goes and whether it is kept, `to` where kept words went, and `taken` and `stale` which kept words a sending took away and which it could not.

Written from Discord's documentation and tested against invented answers: it was not seen at Discord.
