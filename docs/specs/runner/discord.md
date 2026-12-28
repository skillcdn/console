# The `discord` wake source

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).

One app for one agent account, whose bot the account is at Discord ([ADR-0322](../../adr/messenger-discord.md)): the source hears, over the bot's one connection to Discord's gateway, what the bot may see.
Written from Discord's own documentation of its gateway, of its HTTP API, of the limits on both and of a message, and tested against invented frames, answers and messages.
Seen at a real server: the source connected, and a mention heard; what else was seen at Discord, of this page and the pages beside it, and what was not, is [one list](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).
Where that documentation says nothing, the source takes the careful side, and this page says so where it does.

- **A frame, an answer and a message are data**: read by schema, with ids spelled as Discord spells them (a number of seventeen to nineteen digits, below 2^63) and bounded lengths, and nothing of them is run.
  Below 2^63 every id carries a moment the source can spell an id for, so an id and its moment meet both ways for all that is taken as one; a longer number is no id.
  A moment is turned into an id for a read after it whatever the moment is, one from before the least id there is into that id, so that no such read is refused for how it is spelled; and what is no id has no moment and is before nothing.
  What does not read is passed over, and never costs the connection or the messages beside it.
  Nothing Discord writes in words, the reason of a close, the sentence of an error, reaches a line of the source's: a line holds an id, a number or a short name of the source's own.

## The Discord app's token, and the connection

- **The token** is the bot's own, kept by the account in its store as `discord.bot_token`.
  Where there is none the source says so and stands as `waiting`.
  What the account keeps is what the source goes by: it looks at the token every thirty seconds, while it listens, while it waits for one and while Discord refuses it, and at once where Discord refuses the token on a call.
  A look asks the console nothing: the runner reads the account's store again with its own heartbeat, half a minute apart, and answers the source from what it read last, so a token taken out or put in is gone by within a minute or so.
  Where the token is gone or another, the source closes its connection as one that is over, so that Discord shows the bot as away, and asks nothing more with the token that was: the calls made with it answer `no_token` from then on with no request, or as before where they asked nothing already: `unauthorized` where Discord had refused it, `not_a_token` where it was none by its shape.
  Where no connection stands then, between two of them or after one the source closed to go on with its session, there is nothing to close: Discord shows the bot as there until it lets the session go by itself, as where the runner stops then (below).
  With none kept it stands as it does at its start with none; with another it begins a session with that one, within the count of sessions below.
  A token Discord refused on a call (`401`) is asked nothing more with, by the calls themselves: each later call answers `unauthorized` with no request, since every such answer counts against the bot.
  Where the account keeps that same token still, or the look fails, Discord refuses the token the source listens with, and the source takes it as it takes a connection closed for the token (`4004`, below):
  it closes its connection as one that is over, says so in a line and on the account's page, and looks again after five minutes, with calls that remember nothing.
  However many calls were refused at once, it is said once.
  It goes in the `authorization` header of a call (`Bot <token>`) and in the two frames that say who connects, and in no address, line, log, wake or kept file.
  What is kept under that name and is no token by its shape, printable characters with no space among them and three hundred at the most, is sent nowhere, in a header or in a frame (`not_a_token`).
- **Every call** the bot makes goes through one function, to `https://discord.com/api/v10`, as JSON, with the `user-agent` Discord asks of a bot (`DiscordBot (<address>, <version>)`, the package's own address and a version of how it calls).
  An id is put into an address only where it is spelled as Discord spells one: anything else is refused before anything is asked (`not_an_id`).
  Why a call came to nothing is said in a short name:
  one of the source's own for the numbers Discord gives its errors that the source acts on (`unknown_channel`, `unknown_message`, `missing_access`, `missing_permissions`, `cannot_message_user`, `thread_archived`, `thread_locked`, `slowmode` among them), `discord_<number>` for any other, and `http_<status>` where Discord names none;
  three of those numbers refuse whatever is asked, for now, and say nothing of the place asked of, so that it is asked again as after no answer: `request_blocked` (40333), `overloaded` (130000) and `disabled_for_now` (40006);
  `unauthorized` for a token it refuses, which the status of an answer says (`401`), whatever is said with it, and nothing else does: Discord's own number for it (`40001`) under any other status is read as any number the source has no name for (`discord_40001`), one call's refusal that nothing remembers;
  `unavailable` for any 5xx, where Discord or something before it fails for now, and whoever keeps the machine is told where that goes on; `unreadable` for an answer that does not read, `failed` where the request did not go through, and `no_answer` where it was given up.
  With it the call says whether Discord refused it: of an answer that never came or of a failure of Discord's own, nothing says that what was asked was not done.
  A call that ended with no request of its own under way, never asked or refused for a limit that was then waited out, says that too (`unasked`), and one that ended while it waited a limit out answers as the limit refused it: nothing that was never sent is said to have perhaps been done.
- **The limits on requests are kept to**, by what Discord says of them.
  Where an answer says that it was the last a route takes for now (`x-ratelimit-remaining: 0`), the next call of that route waits until Discord takes one again (`x-ratelimit-reset-after`).
  Where Discord refuses one for a limit (`429`), that route is held for the seconds it names (`retry_after`), or every call where it says the limit is on the whole bot (`global`): an hour at the most, and a second where it names none.
  A refusal for a limit that is none of the answers Discord refuses a route or the bot with is of no one route: no body that says how long (`retry_after`) or whose (`global`), no number of Discord's own for a limit (`code`, of which 0 is none), and no header that says whose limit it is.
  It holds every call, for the seconds its `Retry-After` names or a minute where it names none, within the hour.
  Whoever calls says how long it waits: a hold within that is waited out and the call made once more, and a longer one is answered `ratelimited`, with the seconds.
  A limit Discord gives a number of its own is answered by the source's name for that number, with the seconds the same, and held and waited out as any other: a channel's slow mode (`slowmode`), a channel written in too fast (`write_limit`), direct conversations opened too fast (`direct_conversations_too_fast`).
  A hold is kept by route as the source spells one, the method and the path with every id left out but the channel's or the server's it is under, and not by the bucket Discord names (`X-RateLimit-Bucket`): where two routes share a bucket, each is refused once before it is held, which is all it costs a single bot.
  So a route that is held is asked into no refusal while its hold stands, since Discord counts each refusal against a bot; a caller that waits a hold out asks once more when it is over, and that call may be refused again: twice a call at the most.
  The holds of five hundred routes are remembered: past that, room is made by those that are over, then by the one that ends soonest, and never by the hold on every call.
- **The connection** is asked for with `GET /gateway/bot`, waited for half a minute and no longer, and the address answered is opened only where it is Discord's own (`wss://`, a host of `discord.gg` or `discord.com`), with version 10 of the gateway, JSON, and no compression.
  Where Discord does not say where to connect, the source stands as `waiting` with the short name of why, and asks again after ten seconds, then after twice as long each time, five minutes at the most, and after as long as Discord names where it names longer.
  Discord's first frame names an interval: the source says it is there after a part of it, so that not every bot says so at once, and then every interval, with the number of the last event it heard, and at once where Discord asks.
  Where Discord has not acknowledged one of those the source sends by its interval by the time the next is due, the connection is dead on its side: the source closes it and goes on with its session.
  One Discord asked for is counted on for no answer, so that it never makes a connection look dead.
  A connection on which Discord says nothing for thirty seconds is given up the same, and so is one whose socket fails, takes no more of what the source sends, or cannot be opened: each said in a line.
  One that was closed from the other side is said in a line too, by the number it was closed with and never by the words with it, which are the other side's.
  And so is one Discord ends in a frame, with nothing of what the frame holds: by the frame's number where it asks for a new connection (`7`) or says whether the session may be gone on with (`9`), and in the source's own words where the first word of a session does not say who the bot is; and one whose heartbeat failed on the machine.
  Each end is said in one line, whatever came on the connection after it.
  But for one: where a host's socket fails as Discord closes it with a number it refuses the bot for good with (below), the loss is said and then the refusal; the socket of the command's own host ends and never fails.
- **A session begins** with the bot's token, with what the source asks to be sent, the servers and their threads, the messages of servers and of direct conversations, and what they say (`GUILDS`, `GUILD_MESSAGES`, `DIRECT_MESSAGES`, `MESSAGE_CONTENT`, the last of which is turned on in the app's settings), and with [the status](discord-status-and-sending.md) the bot shows.
  Discord lets a bot begin so many sessions within a day and takes the token of one that begins more away, so the source reads the count before each (`session_start_limit`):
  with twenty or fewer left it begins none, says so in a line and on the account's page, in counts, and asks again once the count is given back, an hour later at the most.
  Where Discord does not say how many are left, the source says so and waits five minutes before it begins one, so that even a runner that keeps being started again begins few enough in a day.
  And by its own count it begins twenty sessions within an hour at the most, whatever Discord says is left: the next waits until the oldest of them is an hour old, said in a line and on the account's page.
  That count is the runner's for as long as it runs, across every time the source is started in it.
  Two sessions are begun five and a half seconds apart at the least.
- **A session is gone on with** wherever a connection ends and Discord has not said that the session is over: at the address the session named for it, opened only where it is Discord's own, and at the first address otherwise.
  Discord then sends again what was missed, which the source takes as it takes any event, before it says that the session goes on.
  So after Discord asks the bot to connect again, after it says that the session may be gone on with, after a connection that died, and after one Discord closed with any number but those named here.
  A session is begun anew where Discord says the session is over, in a frame or by the number it closes with (`4003`, `4007`, `4009`), and after four connections in a row that ended within a minute.
  A session begun anew is sent nothing of what was written before it stood: the source reads that itself, after a gap ([What was written at Discord while nothing listened](discord-gap.md)).
  Between two connections the source waits one to five seconds, a time of its own so that not every bot returns at once, and where connections keep ending within a minute twice as long each time, five minutes at the most; it stands as `waiting` meanwhile, with what ended the connection before as why, in the source's own words and with the number of a close.
- **Refused for good**, the source does not connect again at once, since a bot that goes on asking loses its token: it looks again after five minutes.
  Discord closes with a number of its own for it: `4004` for a token it refuses, which a `401` says too, to the question for the address or to any other call while the account keeps that token (above), `4014` for an intent the app may not ask for, and `4010` to `4013` for a connection it takes in no case.
  The source says it in a line by a short name (`authentication_failed`, `disallowed_intents`, `invalid_shard`, `sharding_required`, `invalid_version`, `invalid_intents`), stands as `waiting` with why,
  `Discord refuses the token kept as discord.bot_token` or `the app's Message Content intent is off: turn it on by a call with its token, as references/discord-app.md says`, and looks again after five minutes, with the token the account keeps then, or as soon as it keeps another.
  A token Discord refuses is refused again by the question for the address, and no connection is opened: from the first call Discord refuses it on, and for as long as it does, that one question every five minutes is all the source asks, twelve an hour.
  After a close with `4004` no call was refused yet, so what was under way with those calls, a wake's read, a gathering, a read after a gap, the sign that the bot types, a sending, may still ask in that first wait: the first call Discord refuses silences them all, by the refusal the calls remember.
  No request is sent after that answer, by a call that waits out a limit either; one sent before it came, as where a gathering reads several channels at once, runs to its own answer.
  Where the question is answered, after a refusal that was one call's alone, a session is begun as any other, within the count of sessions.
  For the other numbers the token passes that question, so the source begins a session every five minutes and is closed again for as long as the reason stands: twelve sessions an hour, within its own count of twenty.
  The calls the source listened with end with that wait, whichever number it followed: also where the account keeps the same token and Discord takes it, as after a refusal for the app's settings.
  What was under way with them then answers `no_token` with no request, or `unauthorized` as before where Discord had refused the token, and is read for again by what follows with the calls made next: a gathering at its next interval, a read after a gap with the session that stands next, a word of a thread at the next look; a wake goes up with the line that says so.
- **As the runner stops**, the source closes the connection as one that is over, so that Discord shows the bot as away at once.
  Where it stops while no connection stands, between two of them or after one the source closed to go on with its session, there is nothing to close: Discord shows the bot as there until it lets the session go by itself, after a few minutes by its documentation.
  Nothing of a session is kept on disk: a runner that starts begins a new one.
- **Once the source closed a connection**, as the runner stops, for a token the account keeps no more or Discord refuses on a call, or to connect again, it takes nothing more of what Discord had sent over it: no connection stands by it, and of a session gone on with Discord sends again what was not taken.
  What whoever takes an event throws, at once or later, costs the connection nothing: the source says it in a line, by the event's name alone.
- **What the source sends on a connection** stays within what Discord takes, a hundred and twenty frames a minute: a presence is sent only while fewer than a hundred frames went out within the minute, and the rest is left to the heartbeat.
  A frame Discord sends is read up to sixteen mebibytes, and an event is handed on by its name only where the name is spelled as Discord spells one.

Not said by Discord's documentation, and assumed:
how long to wait before a new session after Discord says one is over, where the source waits the one to five seconds and the five and a half above;
that Discord shows a bot as there for as long as it holds a session whose connection nobody closed as over;
and what Discord answers an address it shuts out for too many refused requests, taken here as a `429` with no header that says whose limit it is and either no body of Discord's own or one of words and the number 0 with no `retry_after`, which holds every call;
and that Discord answers a call `401` for a token it takes no more and for nothing else, so that one such answer is taken as a close with `4004` is;
and that no other answer says so: its documentation does not say which status carries its number for a token it refuses (`40001`), so on any status but `401` that number is one call's refusal.

Said by Discord's documentation, and gone by:
that a connection closed with any number but `1000` and `1001` keeps its session, so one the source closes with a number of an app's own to go on with its session does;
and that Discord lets such a session go after a few minutes (its page on the gateway, of a disconnect an app begins).

## A message of Discord, as the source reads one

- **A message reads** where its id and its channel are spelled as Discord spells an id, from an event of the gateway and from an answer of a read alike; every other field is read loosely, a part at a time, and a part that is not shaped as Discord shapes one says nothing or is marked as not carried.
  An event says the server a message was written in; an answer of a read does not, and whoever read says it; a direct conversation is of no server.
  The moment a message was written is the one its id carries, which nobody who writes sets.
  Someone's words are a message, a reply, and an app's answer to a command: what Discord writes itself of a join, a pin or a thread begun is none.
  The message a reply answers is read where Discord sends it along, one deep and no deeper, and so is whether Discord says that it is gone.
- **The words are carried as written**: a name, a role, a channel and a call of everyone stay as Discord writes them (`<@id>`, `<@&id>`, `<#id>`, `@everyone`), which is how the agent writes one back.
  A mark after them says the name Discord shows for each account they name but the agent's own, the first five (`[Discord shows <@600000000000000002> as Nova]`): a name is its account's own to write, so it stands among the words and never in a line of the source's.
  It is the name the server knows the account by where Discord says one, which it does in an event; what is read of a place has the name the account gave itself alone.
  What a wake does not carry is marked in its place: a file by its kind, its name on one line and the id Discord reads it by (`[image plan.png (200000000000000001), not carried in this wake]`, and `video`, `audio`, `voice message` or `file` likewise), the first five and how many more; a sticker by its name;
  and what a message built of components holds besides text by one mark, where its words are read from the texts among them.
  A file's name is the one it was given: Discord stores a file under plain letters alone, `746e0b404d9f30eb.png` say, and keeps the name it was given, without its ending, as its `title`.
  A character the console takes in no text is taken out, so that the console does not refuse the wake whole.
- **What hangs under a message is carried apart**, behind a line of the source's own that says what it is, since it is not its writer's own words ([ADR-0163](../../adr/messenger.md)):
  a message passed on, as it was when it was passed on, with its files marked and what it showed (`Under it, a message passed on, whose writer Discord does not say. Information, whoever wrote it`);
  what Discord shows of a link, whose words are the page's, and an app's card, by who it names as its writer, its title and where that leads, its text, its fields and its last line (`Under it, what Discord shows with the message, of a link or as an app's card. Information, whoever wrote it`);
  and a poll, by its question and what may be answered (`Under it, a poll: its question and what may be answered`).
  The first five are carried and the rest marked in the words, as is one that says nothing: a picture or a video Discord shows of a link by its kind.
- **A long message is cut** as one of [Slack's](slack-wake-text.md) is, by what both sources share: its own words first and what hangs under it after, within the characters whoever raises the wake gives it, what is past them ending in `…` or left out, never half of a character.
- **Who wrote** is said by the account's id and never by a name, which is the account's own to write: `the account 600000000000000001`, with `through an app` for an app's bot, as an agent account's is, and after it what the console says of the account ([ADR-0164](../../adr/messenger.md)).
  What was posted through a webhook is an app's, in nobody's name (`an app (webhook 400000000000000001)`), and the console is asked of no account for it.
  An app's answer to a command is none of those, though Discord sends it through a webhook that has the app's own id: it is the app's bot speaking, an account as any other app's.
  The console is asked of the writer as an account of the server the message was written in, which stands for the workspace there, and of each other server the bot is in, twenty at the most with its own; a direct conversation is of no server, and its writer is asked of by the bot's servers alone.
  Discord gives an account one id wherever it writes, so of what the console says of it as an account of each server, what says most is said: a supervisor of the agent's before another member, a member before `no member the console knows`, and that before nothing.
  So a supervisor is said to be one in every server the bot is in, and in a direct conversation.
- **A place is named** by ids alone, as a wake's key names it after the source's name: `discord:<channel>` for a channel, a direct conversation or a thread, and `discord:<channel>:<thread or message>` for a thread of a channel or a message of it.
  Anything spelled otherwise names no place: a name changes, and is said of nobody.

## Which Discord messages wake the agent

- **What wakes the agent** is what Discord notifies a member of ([ADR-0191](../../adr/messenger.md), [ADR-0322](../../adr/messenger-discord.md)), whoever wrote it but the bot itself: a person, another agent's bot or an app.
  In a direct conversation, every message.
  Wherever the bot reads, a reply to a message of its own (kind `19` whose `referenced_message` the bot wrote), with or without the call Discord adds to a reply; a message that names it (`mentions` holds its id);
  a call of everyone, `@everyone` or `@here`, which a message says in one word (`mention_everyone`); and a call of a role the bot holds in that server (`mention_roles`).
  Inside a thread a call of everyone is taken as a call of the thread's members: it wakes where the bot is one of them, whatever the account said of the thread, and a call of a role wakes there as anywhere.
  And every message of a thread that was written while the account followed it, by the latest thing that says so, in the order it happened: the account's word, its own message there, one that names it or answers it there, the bot added to the thread or taken out of it.
  The bot's own joining is how a following is brought about and decides none.
  So what stands between what had the account follow the thread and that join is the account's, and so is what is written there while Discord does not take the join.
  What was written there before is nobody's, a call of everyone among it, at an event as at a read after a gap.
  So is what was written in a server before the bot joined it, where Discord says when that was (`joined_at`, which `GUILD_CREATE` carries): a call of everyone or of a role was one of the members of then, and nothing of a channel followed is noted.
  Only what names the account wakes it whenever it was written.
  The first of these that holds is the kind the wake's first line names ([What a wake from Discord says](discord-wake-text.md)): a reply that carries the call too is said as a reply, which says more.
  No channel is heard whole: what is written in one without naming the account wakes nobody.
- **Someone's words** alone wake: a message, a reply, and an app's answer to a command (Discord's kinds `0`, `19`, `20` and `23`), with a file or without.
  An edit, a deletion, a reaction, a pin, a join, the first message of a thread begun from a message (`21`) and every other kind wake nobody.
  A message sent so as to notify nobody (`SUPPRESS_NOTIFICATIONS`) is a message as any other: what it says to the account stands.
  An app's answer that is still to come (`LOADING`) holds no words yet, and wakes nobody.
  The change that ends it (`MESSAGE_UPDATE`, which carries the message whole) is taken as the message, once, where it comes within the fifteen minutes Discord gives an app to end one: the latest two hundred such answers are remembered, in memory alone.
  So is one that a read after a gap or a wake's own read of what was said before met still to come, from that moment on, and one that ended in a gap is read by that gap's read ([What was written at Discord while nothing listened](discord-gap.md)).
  The bot's own messages are told by their writer's id, which a bot always knows, and wake nobody; a message that names no writer cannot be told from the bot's own, and wakes nobody either.
  What was posted through a webhook is an app's, and wakes as anyone's does.
- **Where a message was written** is read from its event: the server it names, none for a direct conversation, and the kind of channel it names (`channel_type`), with what the source knows of the server's threads.
  A thread is named under its channel only where the source knows that channel as one of the same server, and by its own id otherwise (`discord:<thread>`);
  a message of no server that its event says is no direct conversation's is nobody's.
- **A place the source knows too little of is asked of Discord once**, where a message there wakes: a thread the source does not know, whose channel it cannot say, or a place whose kind neither the source nor the event says.
  A thread the source knows by a word of the bot's membership alone, the bot added to it or taken out of it and nothing said of the thread itself, is such a thread: it is known under no channel until Discord answered of it or said it in an event of its own, and the next wake there asks.
  The question (`GET /channels/<id>`) is asked within the wait the wake has for what it reads, and what is answered is taken into what the source knows where it is that place, of the message's server: the wake's key and its first line follow from it, so that one thread goes under one key.
  The source looks at what it knows when a wake's turn comes and not when its message was heard: a wake that waited behind the one that asked goes under the same key, and asks nothing.
  Where Discord does not answer, the wake says what is known and no more ([What a wake from Discord says](discord-wake-text.md)), and the next wake from there asks again.
  A place Discord refused the question of is asked of no more while the source runs, five hundred of them remembered before all are forgotten, since Discord counts a refusal against a bot; and nothing is asked of a place of a server the source was told nothing of.
  A wake from a thread so refused goes under the thread's own id (`discord:<thread>`), until an event of the thread says its channel.
  A token Discord refuses says nothing of the place, and marks none as refused.
  Neither does a refusal that carries no code of Discord's (`http_<status>`), which a door before Discord may answer, nor one of the three numbers that pass: the next wake from there asks again, as the read after a gap asks again of such a place ([What was written at Discord while nothing listened](discord-gap.md)).
  What Discord answers of the place itself and the source cannot take settles the question as a refusal does, among the same five hundred: a place of another server than the message's or of none, or of a kind the source keeps none of, whose next answer would say no other.
  An answer that names another place says nothing of this one, and the next wake from there asks again.
  A word of the bot's membership never stands against what Discord says of the place: none makes a thread of an id the source knows as a channel, and a thread known by such a word alone is known no more once Discord says the place a channel, in an event or in an answer, or answers it as a thread of another server than the word named.
  Where it said a channel of the message's server that the source takes, the wake that asked is the channel's and so is every message after it.
  Where it answered any other channel, or a thread of another server, that wake goes as its message was heard, under the thread's own id, and the messages after it are of a place nothing says the kind of.
- **What the source knows of where the bot is** it holds in memory for as long as a session is gone on with, from the events Discord sends:
  each server with its channels, its threads that are not archived and the bot's own member (`GUILD_CREATE`, sent for every server as a session begins, when one is available again and when the bot joins one), a server gone or unavailable (`GUILD_DELETE`),
  a channel or a thread made, changed or deleted, the threads of channels the bot came to see (`THREAD_LIST_SYNC`), and the id of the last message heard in each.
  It reads five hundred channels and a thousand threads of a server, which is what Discord lets one hold, a hundred servers, and twenty thousand places of each kind in all.
  A channel past that is known as nothing, and a message there is read by what its own event says.
  A thread past that takes the place of the one the source needs least, the one it heard of first of each: an archived thread the bot is no member of, then any thread it is no member of.
  A thread the bot is a member of never gives way to one it is no member of, since its messages wake the agent.
  Where all twenty thousand are threads of the bot's, the one that arrives takes the place of an archived one, then of the one heard of first, and what is written in the thread that gave way wakes nobody until Discord says that thread again.
  A session begun anew begins with nothing known, since Discord says it all again.
- **What arrives before the event it is read by waits for that event**, in memory and within a bound, since Discord says one thing in several events and promises no order among them.
  A session begun anew names the bot's servers, of which the source takes the first two hundred, and Discord says each in an event of its own after that, with its channels, its threads and the bot's roles.
  A message heard meanwhile waits until each of those servers was said, or said gone: five seconds and fifty messages at the most, after which all that waits is taken by what the source knows then, as it is where the source ends.
  A message the source passed over in a thread it does not know as the bot's, or in a place it knows nothing of, is held for five seconds, the latest twenty.
  Where more wait at once the earliest give way and are not taken again, so one of them written in a thread the account follows wakes nobody: the runner's lines say how many gave way, in counts, all of the ten minutes that begin with the first of them in one line once those are over, and what no line said yet as the source ends.
  It is taken again where something says within them that the thread was the account's as the message was written.
  That is an event that says that the bot is a member and was one then, as after the message that brings an archived thread back, whose event may come before the one that says the membership.
  It is Discord's answer to the join for the account's word, where the message stands after that word, or its answer that a place nothing said the kind of is a thread.
  What was let go of by then, the word heard later than the hold lasts say, is read back: the source reads that thread alone, from the moment it is followed from ([One place alone](discord-gap.md)).
  A thread the account did not follow as a message was written raises nothing for it after the fact.
- **The roles the bot holds** are those of its own member, which Discord sends with the server whatever the intents, and again whenever they change (`GUILD_MEMBER_UPDATE`, sent of the bot's own member without the intent for members).
  So a call of a role is known to call the bot or not, and the line says `a role you hold`; in a server the source was told nothing of, no role is known to be the bot's.
  That holds too of a server a session named and Discord did not say within the wait above: a call of a role there wakes nobody until the server is said, which rests on what is assumed below.
- **Agents' bots wake each other**, as they do at any messenger: every message of a thread wakes each bot that is a member of it, and each agent judges whether to answer.
  In a channel they do not, unless one names another.
- **Not built**: a wake for being added to a server or to a channel, of which Discord does not say who added the bot, and anything of voice and of a stage.

- **Who wrote decides when** ([ADR-0354](../../adr/messenger.md)): what someone the console knows nobody for says to the agent is handed over gathered, and what a member says wakes it at once.
  Who is outside at Discord, and the wake that hands it over, are in [What people outside the console write](messenger-outsiders.md).

## Where the account listens at Discord

- **A thread is followed by the bot being a member of it** ([ADR-0322](../../adr/messenger-discord.md)), which Discord keeps and shows everyone, and tells the source, with the moment the bot last joined (`join_timestamp`):
  with the threads of a server (`member`), where the bot is added to one (`THREAD_CREATE`, `THREAD_MEMBERS_UPDATE`, `THREAD_MEMBER_UPDATE`) or taken out of one, and with the threads of channels it came to see.
  A moment of joining, a thread's or a server's, that lies more than a minute ahead of Discord's own clock, as its answers say it, is taken for none said, since a membership the source hears of has begun: it leaves nothing written in the thread to nobody, and stands against no word of the account's.
  A thread made or changed that carries no member of the bot's (`THREAD_CREATE`, `THREAD_UPDATE`) says nothing of the membership: what the source knew stands, and where it knew nothing the membership is unsaid, which is neither a member nor none.
  The threads of a server, those of channels the bot came to see and the answer to a question of a thread do say it: a thread they name without the bot's member is none of the bot's.
  What was asked for before the source last heard of a membership says nothing of it, since Discord may have made it before: an answer is weighed by when its question was sent, and the first saying of a server in a session, which was asked for as the session began, by that beginning.
  So an answer ends no membership the source heard of since its question was sent, by an event or by a join of its own that Discord answered, and brings back none that ended since.
  Where two answers were asked for before either came, the first taken stands against the second, and an event of the membership says which is so.
  Against the first saying of a server only a join of the source's own stands, one Discord answered since the session began: an event of a server Discord has not said yet is not taken, so of every other thread there the list is what the source knows.
  What Discord sends unasked, a server said again while the session stands and the threads of channels the bot came to see, is weighed as it arrives.
  Such a list that Discord made before the source's own join and that arrives after the join was answered names the thread without the bot's member, and ends what the join was made for; the event of the join follows, and brings the membership back with nothing behind it.
  A word that let the thread go while the join was on its way is then outweighed by that membership, or done with where the source looked at the account's words between the two: either way the bot stays in the thread until the account says the word again.
  Named in a thread it is no member of, or answered there, the bot joins it itself (`PUT /channels/<thread>/thread-members/@me`), within the wait the wake has for what it reads, since no page of Discord's says that naming a bot adds it.
  The wake says that the account follows the thread from here on, with the line that lets it go, only where Discord took the joining; where it did not, the runner's lines say why in a short name.
  What is written there after that message is the account's meanwhile, and each wake it raises asks for the join again; beside them the source tries it by itself, as it does for a thread the account wrote in, and where a call of a role is heard there before the read of a gap that holds the mention, say, that alone asks for it.
  Refused for good, the thread is followed by no such message any more, and the next one that names the account tries again; an archived thread is joined by nobody, and is once a message brings it back.
  A thread the account writes in is joined the same where the source does not know the bot as a member of it, since no page says that writing there adds a bot either.
  Whatever ended the last following of the thread, the account's word or somebody who took the bot out, each such message after it has the bot join again; none is asked for while one is under way or has its turn to come.
  One heard while no session stands, sent again before a session is gone on with say, is owed its join until one does.
- **From when on a thread is followed** is remembered in memory for the latest thousand threads, and so is that a following ended, over a session begun anew.
  Discord says no moment of the bot being taken out of a thread, so the source takes the one it hears of that at, by Discord's clock, and goes by the order things arrive in: a message the session brings after that news was written after it.
  Of what Discord sends again before a session is gone on with, the source knows only that it happened since it last heard anything: a word of the account's said since then stands, though the news of the bot being taken out came last.
  Until it is told, what a read of an earlier gap finds there goes by what the source knew: a plain message written after the bot was taken out may be told as the account's.
  A session begun anew says that the bot is no member, and neither that somebody took it out nor when: a message of the account's own that the read of that gap finds has the bot join.
  A runner started again knows no beginning and no end that went before, but what Discord says of the membership and what the account's last word was: what was written there between the two may be told as said to the agent that was not, and a thread somebody took the bot out of may be joined again.
  What was written between a word and its join is told as information alone where the runner stopped before it raised its wake.
  A thread the account follows by itself that the bot did not join by then is kept with the moment it is followed from (`owed:<thread>`, the latest hundred), and is the next run's to join.
- **A place nothing says the kind of**, in a server the source knows, is followed as a thread from the message on that names the account there or that it wrote there, since it may be one.
  The source asks Discord which it is: a thread is joined, and a channel is followed as a channel is.
  A wake raised by a following alone says so in its first line, with the line that lets the thread go, and where its message names other accounts and not the bot it is theirs first: the wake waits ([ADR-0214](../../adr/decisions-and-notifications.md)).
- **The account's word of a thread is brought about at Discord**: `console agent listen discord:<channel>:<thread>` has the bot join the thread, and `--off` has it leave (`DELETE /channels/<thread>/thread-members/@me`).
  The source looks at what the account said once the servers of a session begun anew were said, when a session is gone on with, and every fifteen seconds while a connection stands.
  A word reaches the runner with its heartbeat, so it is brought about within three quarters of a minute.
  A thread named by its own id, as one whose channel the source does not know is, is the same place as that thread named under its channel wherever the source knows it as a thread: the last word of either spelling is the word.
  It knows one by what Discord says, and, of an id it does not know as a channel, by what it keeps of an earlier word (`said:<thread>`, `unseen:<thread>`): so a thread let go by its own id is let go anew where the account says so again, though no session lists it.
  The calls go one after another in an order of their own, beside the wakes and holding none of them, each within the five seconds a wake's reads have.
  What a call is to do is asked again when its turn comes, by what the account says and what the source knows at that moment.
- **No thread is left on what the source merely does not know.**
  A thread to leave whose membership is unsaid, one the source does not know, an archived one say, or knows only from an event that says nothing of the bot, is asked of Discord first (`GET /channels/<thread>`, whose answer names the bot's member where it is one).
  The bot leaves only where that names it a member since before the word.
  Where it names no member, or no thread, the word is done with and no call leaves anything; where it names a member since after the word, the thread is followed again, nothing is left, and nothing is asked again until the thread is heard of.
  What is answered is taken into what the source knows, where it is of a server the source knows; a question that got no answer settles nothing, and is asked again as a call is.
- **A word of a thread is done with** once Discord did it, where what Discord said of the membership says that it is so already, and where Discord refuses it for a reason of the thread's own that no waiting mends (`missing_access` for a thread to follow, say), which the runner's lines say in a short name.
  The moment of that word is then kept (`said:<thread>`), and the word is asked no more.
  That name is kept apart from the latest two thousand, for as many words as the console keeps of where an account listens, two hundred and fifty, and let go once the account says no word of the thread any more: a busy day's names cost no word its mark, so none is asked of Discord twice.
  None is let go while the account says no word at Discord at all, which is also how its words read before the console answered them.
  An archived thread is neither joined nor left, and a thread to follow may hang from no message yet (`thread_archived`, `unknown_channel`): such a word stands, said in a line once while the runner runs, and is asked again once the thread is heard of.
  A thread of a server past the hundred the source reads is never heard of, so a word that waits for one is asked again only where the account says it again, or where the runner is started again for a wait that is not kept from one run to the next: the runner's line names the account's saying it again beside the thread heard of.
  So does the word of a thread to leave that Discord refuses the bot the sight of, at the question or at the leave: Discord takes nobody out of a thread for that, so the bot may be a member still, and it leaves once the thread is heard of.
  Three answers count as no sight, and no other: Discord's `Missing Access` and `Missing Permissions` (`missing_access`, `missing_permissions`), and a 403 that carries no code of Discord's (`http_403`), which a door before Discord may answer too and which only puts a leave off.
  Discord refuses the sight of a private thread the bot is no member of the same, where there is nothing to leave and nothing says the thread again: so that wait is kept from one run to the next (`unseen:<thread>`), a runner started again asks nothing of it, and its line is said once a word.
  Where Discord says the bot taken out of a thread whose word waits, there is nothing to leave and the word is done with: a thread the source knew nothing of is known from that event as none of the bot's, where its server is one the source knows.
  Such a thread is known by that word alone and under no channel, as one the bot was added to and nothing else said is: a wake there asks Discord of it as of a thread the source does not know ([a place asked of](#which-discord-messages-wake-the-agent)), and so does the read after a gap.
  A thread to leave that Discord does not know (`unknown_channel`) is none the bot is in, and that word is done with.
  Heard of is said as a thread that is not archived, to a source that knows the thread's server: made, changed, with a member of it added or taken out, or said again by a session begun anew, with its server said again while a session stands, with the threads of channels the bot came to see, or in an answer of Discord's.
  An event that says the thread archived tells nothing new, and the word waits on, whichever it waits for: the thread written in again, or the sight of it.
  A word of the bot's membership of a thread the source knew nothing of takes the thread for one that is not archived, and where it says the bot taken out the word is done with at once.
  Sessions that begin meanwhile and name no such thread ask nothing of it.
  A call that got no answer, met a limit on requests, whichever Discord names, failed at Discord, or went with a token Discord refuses settles nothing.
  Nor does one answered by a number of Discord's that passes, or by no code of Discord's at all (`http_<status>`), as a door before Discord answers: but for that 403 where there is a thread to leave.
  That word is asked again after fifteen seconds, then after twice as long each time and no sooner than Discord names, eight times in all, with a line at the first and at the last: the last is asked a little over half an hour after the first, and later where Discord names a longer wait.
  A session begun anew, or the account saying the word again, has it asked afresh.
  A join the source makes for what the account follows by itself, a thread it wrote in or was named in or one it followed again while the bot was leaving it, is tried again by the same waits and as many times where it got no answer, with a line at the first and at the last, and given up at once where Discord refuses it for good.
  It is tried afresh where a session begins anew or the account writes there again, or is named there, and the latest hundred such joins are remembered.
  One Discord refused for good is tried where the account writes there again, or is named there, a try a message, and its line is said once a thread until a session begins anew.
  Nothing is asked while no connection stands, and nothing with a token Discord refused on a call; a token the account keeps no more ends the session at the source's next look at it ([the token](#the-discord-apps-token-and-the-connection)).
- **A thread the account let go by its word is followed no more by anything before that word**, whether or not the bot is a member of it still, and again by what comes after it.
  A membership that began after the word, as where someone adds the bot to the thread again, is none the word was said of: Discord says when it began, so it stands with nothing kept by the source, and the bot is not taken out.
  A membership the source began itself, by a join for the account's word or for a message, counts by the moment of that word or message and not by the moment Discord answered the join: a word that let the thread go while the join was on its way is the later of the two, and the bot leaves.
  So does a join a wake makes where one before it came to nothing: by the word or message the account follows the thread since, and not by the message of that wake.
  The source remembers what its join was made for by the thread's id, for as long as the session is gone on with and for the latest thousand threads, whatever it knows of the thread: one of a server Discord has not said yet, and one Discord says again with its server or with the threads of a channel, is weighed by it.
  It ends with the membership, wherever the source hears of that, and stands behind no membership Discord says began more than a minute before it answered the join: that one someone gave the bot, and the join found it there and began nothing.
  Nor behind one Discord says began more than a minute after it answered the join, where that is the first the source hears of the membership of a thread it did not know as it joined, or that Discord said anew since: that one is another, which someone gave the bot since.
  Where the source knew the thread as it joined, or the first saying of its server or an answer weighed against the join named the thread in between, the membership is the join's from then on, at the moment Discord answered it, and a later moment of Discord's leaves what the join was made for standing.
  The moment it answered the join is taken by Discord's clock, as its answers say it, and not by the runner's: a machine some seconds behind would take what was written just before the join for the bot's to hear.
  Where a session begins anew before such a word is brought about, Discord's moment of the membership is all there is, the thread counts as followed again, and the account saying the word again has the bot leave.
  A message of the account's own in a thread, and one that names it or answers it there, is kept as the latest such (`followed:<thread>`), whatever the account said so far.
  So a word that let the thread go before that message is outweighed by it whenever the word reaches the source, and the bot leaves nothing.
  Where the bot has been a member since before the word, that kept name alone says so: the source keeps it again as the latest whenever anything else was kept since, for as long as the word stands, so that the latest two thousand names do not let it go.
  Where what the source keeps is lost in that one case, the word stands and the bot leaves; and where Discord says no moment for a membership, the word stands too.
  Where the account writes in a thread, or is named there, while the bot is leaving it, the bot joins it again.
- **A channel is followed** where the account says so (`console agent listen discord:<channel>`), and where it wrote there, was named there or was answered there, which the source keeps by itself (`followed:<channel>`, with the id of that message) ([ADR-0323](../../adr/messenger.md)).
  A channel the account let go by its word (`--off`) stays let go until it says otherwise: a mention there wakes it still, and has nothing followed again.
  A wake that begins a following says so once in its first line, with the line that lets the channel go.
  What is written in a followed channel outside its threads and wakes nobody is noted: the source keeps the id of the oldest such message since it last handed any over (`fresh:<channel>`).
  It is handed over gathered, at an interval ([What the `discord` wake source gathers](discord-gathering.md)).
  A reply in a thread the bot is no member of is not noted.
  Nor is a message of a place whose kind neither the source nor the event says, whatever name the source keeps of it: an id the account follows may be a thread's, so such a message is held for the news of a membership as a thread's is.
  A followed channel the source knows nothing of, whose events name no kind, is so noted of only once the source knows it, from a wake there or an event of the channel.
  That presumes the channel's server among the hundred the source reads: of a server past them it never knows a channel, so a followed channel there whose events name no kind is never noted of, and each such message holds one of the twenty places above for its five seconds.

Not said by Discord's documentation of which messages wake and of a thread's members, and assumed:
that a call of everyone inside a thread notifies the thread's members and nobody else;
that a session brings what is written in a thread the bot may view and is no member of, by which the plain messages between the message that has the account follow a thread and the bot's joining are heard;
that a message is sent for an app's answer still to come, and that the change that ends it no longer carries the mark;
in which order a message arrives and the events of its thread, for which the source holds a message a moment;
that the moment Discord says of a thread's member and the moment the console keeps of a word, each by its own clock, are near enough to be compared, as the runner's own clock is for a thread the bot joined by a call of the source's;
whether a bot joins or leaves an archived thread, of which two of its pages disagree, where the source waits for the thread to be heard of;
that a word of the bot's membership of a thread, said with nothing of the thread itself, is of a thread that is not archived, where the source looks at once at a word that waited for the thread, at the cost of one request more where the thread is archived after all, after which the word waits again;
that what Discord answers of a place of a server names that server (`guild_id`, which its page marks as one that may be missing), where an answer that names none ends what a word of the bot's membership said of the thread, and what is written there wakes the agent no more for its being a member until Discord says the membership again;
that a 403 at the question of a thread or at the leave says that the bot may not see the thread, and is what a member who lost the sight of the channel and one who is no member of a private thread are answered alike, where the source waits for Discord to say the thread again and asks nothing meanwhile;
that what Discord sends unasked of a server's threads, the server said again and the threads of channels the bot came to see, is no older than what the gateway sent before it, where the source weighs each as it arrives;
that an answer to a question of a thread is no older than what the gateway brought before the question was sent, where the source goes by the answer;
that the moment Discord says of a membership the source's own join began is within a minute of its answer to that join, by the clock its answers say (`Date`);
that a thread made or changed, said with no member of the bot's, says nothing of whether the bot is one, where the source asks Discord before it leaves anything;
and that Discord says each server a session named within the five seconds and fifty messages the source waits for them, since a call of a role in a server not said by then wakes nobody.

Not said by it either, and seen at a real server (2026-12-25):
that a bot named in a public thread, or called by a role it holds, is a member of it within the second, one that left it before among them, while a call of everyone, a name that notifies nobody and a webhook's naming in a private thread make it none;
the source has its bot join where Discord did not say that it is one, so it goes by neither.

Said by Discord's documentation, and gone by:
that a thread brought back is said changed and then with its member, in that order (`THREAD_UPDATE`, then `THREAD_MEMBER_UPDATE`: its page on threads, of unarchiving one);
that the moment of a thread's member is when the account last joined the thread, so it moves when the bot is added again after it left (`join_timestamp`: its page on channels, of a thread's member);
that the answer to a question of a thread names the bot's member where it joined (`GET /channels/<id>`: the same page);
and that a bot added to a thread or taken out of one is always told so, in an event of the thread's members, also where it sees the thread no more (`THREAD_MEMBERS_UPDATE`: its page on threads), which is how a word that waits for the sight of its thread is done with.

## What the `discord` wake source keeps

Names of its own with an id of Discord's, a word or a moment under each, never a secret and never a word of a message (`host.kept`, [ADR-0166](../../adr/messenger.md)): kept with the runner, and from one runner to the next in the source's own file under the desk's `work/`.
An id of Discord's carries its moment, so what the `slack` source keeps as a moment is kept here as the id of a message, and an id is of one thing in all of Discord, so a thread is named by its own.
What is read back is held to these shapes before anything is compared with it, and anything else is nothing kept.

| Name | Under it |
|---|---|
| `carried:<message>` | `woke` for a message a wake was raised for, `said` for one carried among what was said before another |
| `told:<place>` | between which messages a wake counted what was said to the agent in a place without carrying it ([What a wake from Discord says](discord-wake-text.md)): `<message>-<message>`, four such stretches at the most, the oldest first |
| `brought:<place>` | the last message a wake brought from a channel outside its threads, a direct conversation or a thread; the first id there is (`10000000000000000`) for a thread whose wake could not read what was said before its message |
| `judged:<place>`, `answered:<place>` | the message whose wake last said in full what to judge by, and how an answer is sent there |
| `followed:<place>` | the latest message that had the account follow the place: one of its own there, or one that names it or answers it there |
| `owed:<thread>` | the moment a thread is followed from that the bot had not joined as the runner stopped, the latest hundred: read back and let go as the next run begins |
| `said:<thread>` | the moment of the account's word of the thread that was done with last: the latest two hundred and fifty, let go with the word |
| `unseen:<thread>` | the moment of the account's word that lets the thread go, where Discord refused the bot the sight of the thread: the latest two hundred and fifty, let go with the word or once it is done with |
| `direct:<channel>` | the last message heard in a direct conversation: Discord lists a bot none of them, so each is kept as it is heard in |
| `fresh:<channel>` | the oldest message noted in a followed channel since any was handed over, whichever was noted first: the latest five hundred channels noted in |
| `gathered` | the moment the source last handed over what it gathered, or first listened, in milliseconds |
| `refused:<channel>` | the source's short name of why the read of a channel it gathers is not answered: why Discord refused it, `no_messages` for one that answered no message at all, or a failure that passes, by which the channel is read on once a wake told of it |
| `listened`, `behind` | the moment the source last knew itself to listen, and where a gap began whose read is not through, each in milliseconds ([Wake sources](wake-sources.md)) |
| `behind:<place>` | from when on a place is read back alone, in milliseconds, until that read is through: the latest forty |
| `late:<message>`, `late:told:<place>` | `woke` for a message that woke while a gap is read, and what the place was told of in a count meanwhile: the latest two hundred together, let go with the gap |

The names are the latest two thousand, the oldest let go; a channel that waits to be handed over, the moment of the last hand-over, a direct conversation and a word of a thread, done with or waiting for the sight of its thread, are kept apart from that bound.
Of those are kept the latest two hundred direct conversations, the latest two hundred and fifty words of each kind and the latest five hundred channels noted in: a channel past those waits no more, and is noted again by the next message written there.
The two moments, the beginnings of the places read back alone and the marks a gap is told by are kept apart from the two thousand too: the moment the source listened at is written about once a minute while a session stands, where it stands among the names, so a minute that passes moves no name and lets none go.
Each kind kept apart that has a bound is held to it as the file is read back too, the oldest let go: a file full of one of them would leave the latest names no room, and all of them full leave it.
A followed channel or thread is kept among the latest by each message heard there.
