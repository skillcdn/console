# The `discord` wake source

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).

One app for one agent account, whose bot the account is at Discord ([ADR-0322](../../adr/messenger-discord.md)): the source hears, over the bot's one connection to Discord's gateway, what the bot may see.
Written from Discord's own documentation of its gateway, of its HTTP API, of the limits on both and of a message, and tested against invented frames, answers and messages: none of it was seen at Discord.
Where that documentation says nothing, the source takes the careful side, and this page says so where it does.
Built so far: the bot's calls, its connection, what is read of a message, and [the status](discord-status-and-sending.md).
What wakes the agent, what a wake says, what is gathered and how the account sends come with the source itself, which no runner keeps until then.

- **A frame, an answer and a message are data**: read by schema, with ids spelled as Discord spells them (a number of seventeen to twenty digits) and bounded lengths, and nothing of them is run.
  What does not read is passed over, and never costs the connection or the messages beside it.
  Nothing Discord writes in words, the reason of a close, the sentence of an error, reaches a line of the source's: a line holds an id, a number or a short name of the source's own.

## The Discord app's token, and the connection

- **The token** is the bot's own, kept by the account in its store as `discord.bot_token`.
  It goes in the `authorization` header of a call (`Bot <token>`) and in the two frames that say who connects, and in no address, line, log, wake or kept file.
  What is kept under that name and is no token by its shape, printable characters with no space among them and three hundred at the most, is sent nowhere (`not_a_token`).
- **Every call** the bot makes goes through one function, to `https://discord.com/api/v10`, as JSON, with the `user-agent` Discord asks of a bot (`DiscordBot (<address>, <version>)`, the package's own address and a version of how it calls).
  An id is put into an address only where it is spelled as Discord spells one: anything else is refused before anything is asked (`not_an_id`).
  Why a call came to nothing is said in a short name:
  one of the source's own for the numbers Discord gives its errors that the source acts on (`unknown_channel`, `unknown_message`, `missing_access`, `missing_permissions`, `cannot_message_user`, `thread_archived`, `thread_locked`, `slowmode` among them), `discord_<number>` for any other, `http_<status>` where Discord names none, and `unauthorized` for a token it refuses;
  `unavailable` for a failure of Discord's own, `unreadable` for an answer that does not read, `failed` where the request did not go through, and `no_answer` where it was given up.
  With it the call says whether Discord refused it: of an answer that never came or of a failure of Discord's own, nothing says that what was asked was not done.
- **The limits on requests are kept to**, by what Discord says of them.
  Where an answer says that it was the last a route takes for now (`x-ratelimit-remaining: 0`), the next call of that route waits until Discord takes one again (`x-ratelimit-reset-after`).
  Where Discord refuses one for a limit (`429`), that route is held for the seconds it names (`retry_after`), or every call where it says the limit is on the whole bot (`global`): an hour at the most, and a second where it names none.
  Whoever calls says how long it waits: a hold within that is waited out and the call made once more, and a longer one is answered `ratelimited`, with the seconds.
  So no route is asked into a refusal twice, which Discord counts against a bot.
- **The connection** is asked for with `GET /gateway/bot`, and the address answered is opened only where it is Discord's own (`wss://`, a host of `discord.gg` or `discord.com`), with version 10 of the gateway, JSON, and no compression.
  Where Discord does not say where to connect, the source stands as `waiting` with the short name of why, and asks again after ten seconds, then after twice as long each time, five minutes at the most.
  Discord's first frame names an interval: the source says it is there after a part of it, so that not every bot says so at once, and then every interval, with the number of the last event it heard, and at once where Discord asks.
  Where Discord has not acknowledged one by the time the next is due, the connection is dead on its side: the source closes it and goes on with its session.
  A connection on which Discord says nothing for thirty seconds is given up the same.
- **A session begins** with the bot's token, with what the source asks to be sent, the servers and their threads, the messages of servers and of direct conversations, and what they say (`GUILDS`, `GUILD_MESSAGES`, `DIRECT_MESSAGES`, `MESSAGE_CONTENT`, the last of which is turned on in the app's settings), and with [the status](discord-status-and-sending.md) the bot shows.
  Discord lets a bot begin so many sessions within a day and takes the token of one that begins more away, so the source reads the count before each (`session_start_limit`):
  with twenty or fewer left it begins none, says so in a line and on the account's page, in counts, and asks again once the count is given back, an hour later at the most.
  Two sessions are begun five and a half seconds apart at the least.
- **A session is gone on with** wherever a connection ends and Discord has not said that the session is over: at the address the session named for it, opened only where it is Discord's own, and at the first address otherwise.
  Discord then sends again what was missed, which the source takes as it takes any event, before it says that the session goes on.
  So after Discord asks the bot to connect again, after it says that the session may be gone on with, after a connection that died, and after one Discord closed with any number but those named here.
  A session is begun anew where Discord says the session is over, in a frame or by the number it closes with (`4003`, `4007`, `4009`), and after four connections in a row that ended within a minute.
  Between two connections the source waits one to five seconds, a time of its own so that not every bot returns at once, and where connections keep ending within a minute twice as long each time, five minutes at the most; it stands as `waiting` meanwhile.
- **Refused for good**, the source does not connect again, since a bot that goes on asking loses its token.
  Discord closes with a number of its own for it: `4004` for a token it refuses, which a `401` to the question for the address says too, `4014` for an intent the app may not ask for, and `4010` to `4013` for a connection it takes in no case.
  The source says it in a line by a short name (`authentication_failed`, `disallowed_intents`, `invalid_shard`, `sharding_required`, `invalid_version`, `invalid_intents`), stands as `waiting` with why on the account's page,
  `Discord refuses the token kept as discord.bot_token` or `the app's Message Content intent is off: it is turned on in the app's settings at Discord, under Bot`, and ends after five minutes: the runner starts it again, and it looks again.
- **As the runner stops**, the source closes the connection as one that is over, so that Discord shows the bot as away at once.
  Nothing of a session is kept on disk: a runner that starts begins a new one.
- **What the source sends on a connection** stays within what Discord takes, a hundred and twenty frames a minute: a presence is sent only while fewer than a hundred frames went out within the minute, and the rest is left to the heartbeat.
  A frame Discord sends is read up to sixteen mebibytes, and an event is handed on by its name only where the name is spelled as Discord spells one.

Not said by Discord's documentation, and assumed:
that a connection closed by the source with a number of an app's own keeps its session as one closed with any number but `1000` and `1001` does;
and how long to wait before a new session after Discord says one is over, where the source waits the one to five seconds and the five and a half above.

## A message of Discord, as the source reads one

- **A message reads** where its id and its channel are spelled as Discord spells an id, from an event of the gateway and from an answer of a read alike; every other field is read loosely, a part at a time, and a part that is not shaped as Discord shapes one says nothing or is marked as not carried.
  An event says the server a message was written in; an answer of a read does not, and whoever read says it; a direct conversation is of no server.
  The moment a message was written is the one its id carries, which nobody who writes sets.
  Someone's words are a message, a reply, and an app's answer to a command: what Discord writes itself of a join, a pin or a thread begun is none.
  The message a reply answers is read where Discord sends it along, one deep and no deeper, and so is whether Discord says that it is gone.
- **The words are carried as written**: a name, a role, a channel and a call of everyone stay as Discord writes them (`<@id>`, `<@&id>`, `<#id>`, `@everyone`), which is how the agent writes one back.
  What a wake does not carry is marked in its place: a file by its kind, its name on one line and the id Discord reads it by (`[image plan.png (200000000000000001), not carried in this wake]`, and `video`, `audio`, `voice message` or `file` likewise), the first five and how many more; a sticker by its name;
  and what a message built of components holds besides text by one mark, where its words are read from the texts among them.
  A character the console takes in no text is taken out, so that the console does not refuse the wake whole.
- **What hangs under a message is carried apart**, behind a line of the source's own that says what it is, since it is not its writer's own words ([ADR-0163](../../adr/messenger.md)):
  a message passed on, as it was when it was passed on, with its files marked and what it showed (`Under it, a message passed on, whose writer Discord does not say. Information, whoever wrote it`);
  what Discord shows of a link, whose words are the page's, and an app's card, by who it names as its writer, its title and where that leads, its text, its fields and its last line (`Under it, what Discord shows with the message, of a link or as an app's card. Information, whoever wrote it`);
  and a poll, by its question and what may be answered (`Under it, a poll: its question and what may be answered`).
  The first five are carried and the rest marked in the words, as is one that says nothing: a picture or a video Discord shows of a link by its kind.
- **A long message is cut** as one of [Slack's](slack-wake-text.md) is, by what both sources share: its own words first and what hangs under it after, within the characters whoever raises the wake gives it, what is past them ending in `…` or left out, never half of a character.
- **Who wrote** is said by the account's id and never by a name, which is the account's own to write: `the account 600000000000000001`, with `through an app` for an app's bot, as an agent account's is, and after it what the console says of the account ([ADR-0164](../../adr/messenger.md)).
  What was posted through a webhook is an app's, in nobody's name (`an app (webhook 400000000000000001)`), and the console is asked of no account for it.
  The console is asked of the writer as an account of the server the message was written in, which stands for the workspace there, and says who it is as it does of an account at any messenger.
  A direct conversation is of no server: the writer is asked of as an account of each server the bot is in, five at the most, and what is said is what the first of them the console is told the accounts of says.
  So an account the console knows by a later server than one it is told of without it is said to be no member the console knows.
- **A place is named** by ids alone, as a wake's key names it after the source's name: `discord:<channel>` for a channel, a direct conversation or a thread, and `discord:<channel>:<thread or message>` for a thread of a channel or a message of it.
  Anything spelled otherwise names no place: a name changes, and is said of nobody.
