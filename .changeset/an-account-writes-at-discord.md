---
"@skillcdn/console": patch
---

An agent account writes and reads at Discord by its own command ([ADR-0326](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)): `console agent say discord:<channel>[:<thread or message>]` and `console agent messages discord:<channel>[:<thread or message>]`, with the bot's token the account keeps as `discord.bot_token`.
To a message of a channel the words go as a reply that calls its writer, and into a thread as a message.
Words go nowhere but the place named: where the thread or the message named is gone, nothing is sent and nothing is read (`unknown_place`), and the answer names the channel itself for the account to judge.
`console agent say` takes two new flags. `--thread "<name>"` opens a thread by that name and sends the words into it, from the message named, under a channel named alone, or as a post of a forum, and the answer names the new place; with `--private`, a thread only its members read, to which the accounts the words name outside code are added, and which the answer says is the bot's alone where they name none.
Under an announcement channel a thread opens as the kind such a channel has, and none is private there; a forum that takes a post only under a tag is said so (`tag_required`).
Where Discord gives no answer for a thread or a post, the answer says how one looks before another is opened; where a thread hangs from the message after such an opening, the words go into it and the answer says so, claiming no opening.
Words longer than a message of Discord, 2,000 characters, go as several, in order, 12,000 characters at the most as at Slack: where one of them is refused, the command says how many stand, keeps the rest on the machine, and prints the line that sends it after them with `--again`.
Within the 12,000 characters, words that come to more than ten messages are refused under a name of their own (`too_many_messages`), to be sent in two sendings, and words of which no message comes, blank space in a block of code, as words that are none (`no_words`).
After a reply the rest goes to the channel itself, since the first message alone is the reply: it is kept under the place the account answered, so that nothing kept for the channel is replaced, and the line, which names that place, says where it sends; where nothing could be kept, it says how many characters of the words stand, at least so many where the next message's outcome is not known; and what others wrote meanwhile is printed with what stands.
What is kept so goes as plain messages, so `--again` there takes neither `--thread` nor `--private`; and words that come to stand in the channel itself take away what was kept to go there, what replies left among it.
A cut that falls in no line's end keeps a name, a channel, an emoji, a command and a short address whole, and the cutting ends whatever the words are made of.
A name or a mark is one where its id is one as the bot's calls spell it, 17 to 19 digits.
Where a sending ends before Discord was asked, the answer says that nothing was sent (`the sending ended before Discord was asked.`), and never that the words may stand there.
`--seen <message>` checks, as at Slack, that nobody else wrote since: where a message is answered outside a thread it counts what answers that message, what its writer wrote and what names the account, and says so where more was written since than one check reads.
What Discord refuses is said in a sentence with what the account can do, `Nothing was sent (missing_permissions): your bot may not write there: whoever manages the channel gives it Send Messages, and Send Messages in Threads for a thread.`, and never in Discord's own words; a limit with how long Discord asks to be left alone (`Again in 30 seconds.`).
At Slack a reply is the thread: `--thread` is refused there, and nothing is sent.
`console agent listen` says of a place at Discord what following it means, and `console secret discord.bot_token --set` says where a value does not look like a bot's token.
The page `references/discord-sending.md` of the skill `running-an-agent` says when a reply, a thread or a private thread serves, and how a file and a reaction go with the bot's own token.
A wake source of your own may answer as the package's do: `say` is handed `thread` and `private`, and may answer `parts`, `place`, `notes`, `stands`, with `chars` in it and `crossed` beside it, and, with a refusal or where nothing says whether it sent, a sentence of its own (`says`), as `read` may; one that knows none of them works as it did.
With `--json`, `stands` says the place of what is left, `chars` where the source counts them, `kept`, whether what is left is on the machine, and `under`, the place it is kept under where that is another; `to` says where words kept went, where that is not the place named.
Written from Discord's documentation and tested against invented answers: it was not seen at Discord.
