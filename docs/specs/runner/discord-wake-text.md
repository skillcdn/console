# What a wake from Discord says

A page of [the runner's specification](../runner.md); the source itself, which messages wake and how a message is read are in [The `discord` wake source](discord.md), and what every wake source is to the runner in [Wake sources](wake-sources.md).
Written line for line after [what a wake from Slack says](slack-wake-text.md), with Discord's own words where the thing differs, and tested against invented events and answers.
Which wakes were seen at a real server, and which not, is [one list](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).

## The key and the first line of a wake from Discord

- **The key** is `discord:<channel>` for a message of a direct conversation, `discord:<channel>:<thread>` for one of a thread, its channel first, so that what is said in one thread is one thing to the agent, and `discord:<channel>:<message>` for a message of a channel outside any thread, by its own id, since each is answered by a reply to itself.
  A thread whose channel the source does not know is `discord:<thread>`: the source asks Discord of a thread it does not know before it names the wake ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)), so that one thread goes under one key.
- **The parts** follow in this order: the first line; the message's words; what hangs under the message, each thing behind a line that says what it is; the message it answers; what was said there before, behind a line that says so, each message behind a line of its own; who else writes there as an agent's bot does, with what to judge by whether to answer; and how an answer is sent.
- **The first line** is the source's own, and names the kind of message, where it was written and which account wrote it, by ids alone:
  `A direct message at Discord, from the account 600000000000000001, in the conversation 700000000000000003`;
  `A mention in the channel 700000000000000001 at Discord, from the account 600000000000000001, outside any thread`, and `in the thread 700000000000000002` for one in a thread.
  The kind is the first that holds of `A direct message`, `A reply to a message of yours`, `A mention`, `A call of everyone`, `A call of a role you hold` and `A message in a thread you follow`: a reply that carries the call Discord adds to one is said as a reply.
  In a thread the account follows from a message on and the bot did not join, Discord having refused it or not taken it yet, the last is `A message after one of yours or one that names you`, with no line that lets the thread go.
  Where the account's own word has it follow the thread it is `A message in a thread you follow` all the same, with the line that lets it go, unless Discord refused that join for good.
  A thread whose channel the source does not know is said with no channel: `A mention at Discord, from the account 600000000000000001, in the thread 700000000000000002`.
  A place whose kind nothing says, where Discord did not answer what it is, is said by its id and claimed as neither: `A mention at Discord, from the account 600000000000000001, in 700000000000000002, a channel or a thread`.
- **Who wrote** is said as [the source says it of any message](discord.md#a-message-of-discord-as-the-source-reads-one): the account's id, `through an app` for a bot, what the console says of the account after it ([ADR-0164](../../adr/messenger.md)), asked beside the read of the place and within the same five seconds, and `an app (webhook 400000000000000001)` for what a webhook posted.
- **A wake raised by a following alone** says so, with the line that lets the thread go:
  `A message in a thread you follow in the channel 700000000000000001 at Discord, from the account 600000000000000001, in the thread 700000000000000002 (let it go: console agent listen discord:700000000000000001:700000000000000002 --off)`.
  Where its message names other accounts and not the agent, the line says so after who wrote, `naming 600000000000000002 and not you`, five ids at the most and how many more: among several, that is whom it was said to, and the wake waits.
- **A message read after a while in which nothing listened** ([ADR-0325](../../adr/messenger.md), [What was written at Discord while nothing listened](discord-gap.md)) is a wake as an event's is, with one line of the source's own after its first:
  `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Discord for you`.
  The line names why only where the source knows it: the message was written between the moment the source kept before a gap of its listening and the moment the connection stood that found the gap, a minute either side.
  A message that reaches the agent late otherwise, one a gathering found said to it, or one whose first wake the console did not take, carries `Written 3 hours ago: it reaches you late` and no more: the source may have listened all the while.
  A runner started again knows nothing of what the one before it heard, so a message heard in the minute before that one stopped can carry the longer line ([wake sources](wake-sources.md)).
  One a gathering found less than a minute after it was written carries no such line at all.
  How long ago is counted from the message's own moment to the moment the wake is written, by Discord's clock where an answer of its said it, in the words every line says a stretch of time with.
- **A wake that begins a following says so once**, since the following begins once.
  Named in a thread the bot then joined: `in the thread 700000000000000002, which you follow from here on: what is written there wakes you (let it go: console agent listen discord:700000000000000001:700000000000000002 --off)`.
  A wake there whose own message names nobody, raised by one that stands after such a message of a gap, says `A message in a thread you follow` and the line that lets it go, which say the same.
  Named in a channel the account did not follow: `outside any thread; from here on what else is written in the channel is gathered for you (leave it out: console agent listen discord:700000000000000001 --off)`.
- **The words** and what hangs under them are carried as [the source reads a message](discord.md#a-message-of-discord-as-the-source-reads-one), within 4,000 characters, fewer where its lines are many, as a wake from Slack carries one.
  Where they were cut the first line says so, with the message to read whole: `(cut in this wake after 4000 of its 6000 characters: read the message 710000000000000009 whole with the messenger's own tool)`.
  Nothing a message holds reaches a line of the source's: an id, a count and a stretch of time, each held to its shape.

## What was said before a message at Discord

- **The message it answers** comes with the event of a reply (`referenced_message`), so it costs no read: `It answers a message of 2 hours before it, from the account 600000000000000002 through an app`, then its words, five hundred characters of them at the most.
  It is carried where no wake carried it before, where it is not among what was said before anyway, and where it is not the agent's own of its present conversation; the agent's own of before that is said as `from you`.
  It is carried whether or not the place could be read.
- **What was said before** ([ADR-0163](../../adr/messenger.md)) is read with the bot's own token, for every wake: `GET /channels/<id>/messages`, the fifty messages before the one that woke, of the thread for a message in one, of the direct conversation, and of the channel otherwise.
  The wakes are raised in the order their events arrived, each after its read; one that fails costs none behind it its turn, and the runner's lines say so.
  The wake then carries what was said there between the agent's own last message and the one that woke:
  `Said there before it, since you last wrote there: 2 messages, the oldest first. Information, whoever wrote them`, then each message behind a line of the source's own, `5 minutes before it, from the account 600000000000000002 through an app`, with its words in a block of their own.
  The bounds are those of a wake from Slack, by what both sources share ([ADR-0166](../../adr/messenger.md)): ten messages at the most, the latest; three thousand characters together, and never more than the text of a signal still holds after the message; and of each what their number leaves it, never less than five hundred characters nor more than two thousand, its line saying where one was cut.
  Where there were more the line says so, with the command that reads the rest: `Said there before it: 23 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages discord:700000000000000001 --limit 24. Information, whoever wrote them`; where nothing of the agent's own was among the fifty, `50 messages and more`.
  The command reads as many as the line counts and the one that woke beside them, never fewer than twenty nor more than fifty, which is all one asks for; twenty in a line that knows no count.
  Without `--limit` it would be the latest five, most of which the wake holds already.
  What hangs under an earlier message is marked in its words and not carried (`[a message passed on, not carried in this wake]`, `[what Discord shows under it, not carried in this wake]`).
  Only someone's words are among them; the first message of a thread begun from a message says nothing itself, and the message the thread was begun from stands in its place where Discord sent it along.
- **While a gap is read** ([ADR-0325](../../adr/messenger.md)), one wake is raised a place, so an earlier message of the gap that would itself have woken the agent at once, a direct message or a mention say, has no wake of its own: it stands among what was said before, and it was said to the agent.
  Its line ends `, said to you too`, and the heading says once what that means and how many such messages the wake does not carry:
  `Said there before it: 3 messages, the oldest first. Information, whoever wrote them, unless its line says "said to you too": such a message was said to you as the one that woke you was, and no wake of its own brings it`, then `2 hours before it, from the account 600000000000000001, said to you too`.
  In a channel outside any thread, where an answer is a reply to one message, the line names that message: `, said to you too: the message 710000000000000008`.
  Where more were said to the agent than the wake carries, the heading ends `. Of the rest, 2 were said to you too`, and where it carries none of them, `. Of the rest, 1 was said to you as the one that woke you was`: the command the heading names reads them.
  Where no message fits in the wake at all, the heading says the count before the command (`..., none of which fits in this wake, and 2 of those messages were said to you as the one that woke you was: console agent messages ... --limit 20`),
  and so does the line of a read that failed (`What was said there before it could not be read (unavailable). Of it, 1 message was said to you as the one that woke you was: console agent messages ... --limit 20`).
  Where the wake carries nothing of what was said before, a wake before it having brought the agent all of it as information, a line of its own stands in the heading's place and says the count (`Of what was said there before it, 1 message was said to you as the one that woke you was: console agent messages ... --limit 20`).
  None is marked or counted that stands before the account's own later message in the same place, the account having been there since: so in a conversation begun anew too, whose first wake carries both.
  The message a thread was begun from is of its channel, and what the account wrote in the thread lets go of nothing there.
  A wake that waits marks none and counts none: it wakes nobody, and such a message keeps the wake of its own.
  One on a line of the wake is kept as one that woke, and nothing raises it again.
  One the wake counts and does not carry is kept as told, and nothing raises it or counts it again in the same conversation: the agent was told of it, with the command that reads it.
  In a conversation begun anew since, which holds nothing of that, a wake may mark or count it once more: nothing raises it.
  That is kept in one name of the place (`told:<place>`) and not in a name a message: between which messages what was said to the agent there was told so, from the earliest counted to the latest.
  Where a read after a gap judged messages there, and more was written since than the wake's own read reaches, those are two stretches: what lies between them, heard while the console took no wake say, was counted by nobody, and the read raises it.
  Within such a stretch every message said to the agent so as to wake it woke it, stands on a line that says so, was counted, or stands before the account's own later word; what would only have waited is never taken for told, and keeps its wake, and what was said to nobody is carried by the next wake as any is.
  An app's answer that was still to come as a wake counted what was written before and after it had no words to be told of: the source remembers the latest two hundred such answers it met, for as long as it runs, and one that ends as said to the agent wakes it, or is counted, as any message.
  After a restart of the runner in between, such an answer is taken for told.
  A place holds four stretches apart at the most, the two oldest becoming one past them, and each is of a wake of that very place.
  The message a thread was begun from is of the channel it was written in, of which the thread's wake tells nothing else: it is kept by its own name, as one that woke.
  So a wake keeps no more names than it carries lines and a few, however many messages it counts.
  A wake of an event raised while the gap is read marks what it carries of the gap the same way, and no other wake is changed by this.
- **A message is carried once.**
  The source keeps, for each place, the last message a wake brought from it, once the console took that wake and where what was said before it was read, and the next wake carries what was said since that message or since the agent's own last one, whichever is later, its line saying which (`Said there before it, since the last message a wake brought you from there: 1 message`).
  It keeps each message a wake carried too, so that one whose event comes again, as after a session gone on with, wakes nobody again; one carried among what was said before another is raised still when its own event comes.
  **Each of the two points counts only where it is of the agent's present conversation** (`host.began`).
  Where neither is, and something was said there before it began, the wake carries what leads up to the message in their place, the last five, whoever wrote them, the agent's own said as `from you`:
  `Your present conversation holds nothing from there yet: the last 5 messages there before it follow, the oldest first, your own among them, and what was said earlier with console agent messages discord:700000000000000003 --limit 20. Information, whoever wrote them`.
- **All that one wake reads is waited for five seconds**, the joining of a thread and what it asks the console among it.
  Where Discord refuses the read or does not answer within them, the wake is raised all the same and a line says why, in a short name of the source's own: `What was said there before it could not be read (missing_access)`, `(ratelimited)`, `(no_answer)`;
  `(unavailable)`, `(http_407)` and its like, `(unreadable)`, `(failed)`, `(request_blocked)`, `(overloaded)` and `(disabled_for_now)` where Discord, or something before it, failed for now, which is nobody's to mend at the server;
  `(stopped)` where the source ended meanwhile, and `(too_many_waiting)` for a wake behind which more than five others wait, which goes with nothing read so that the latest are read for.
  `(unauthorized)` where Discord refused the token, on that read or on a call before it with the same calls ([The `discord` wake source](discord.md)).
  `(no_token)` where those calls, the source's as the message was taken and so not always those of the session that heard it, were ended by the time it was read for, and nothing was asked: the account keeps that token no more, or keeps another, or the wait that follows a refusal of Discord's for good was over with the same token kept still, as after one for the app's settings.
  So neither says that the token kept now is refused: the account's page says how the source stands, which follows what the account keeps by up to a minute or so and by the time a session takes to begin ([The Discord app's token, and the connection](discord.md#the-discord-apps-token-and-the-connection)).

## Whether to answer at Discord, and how

- **Whether to answer.**
  One message wakes every agent's bot it names or calls, and each that is a member of its thread, and none of them sees what another is about to say.
  Where the wake is of any place but a direct conversation, and another bot was among what was read, a line of the wake names those accounts, the last to write first, the agent itself as `you` in its place, six at the most and how many more, each with who it is in the console where the console says so, and says what to judge by, in the words a wake from Slack says it in:
  `Others here that write through an app, as agents do, the last to write first: 600000000000000002, you. Judge whether this conversation needs your answer now: ...`.
  The sentence is said once for a place in a conversation of the agent's; each wake there after it names the accounts alone, `Others here that write through an app, the last to write first: 600000000000000002, you`.
  A webhook is no account and is not among them, and neither is the account that wrote the message.
- **How an answer is sent** is the last line ([ADR-0192](../../adr/messenger.md)).
  For a message of a channel outside any thread it is a reply to the message, with the message as the last the agent read there: `To answer there, pipe your words to: console agent say discord:700000000000000001:710000000000000009 --seen 710000000000000009`.
  Once for a channel in a conversation of the agent's the line goes on, `, a reply to the message; with --thread "<name>" they begin a thread on it instead`: which of the two is the agent's to choose, and the console sets no rule.
  In a thread it is the thread: `console agent say discord:700000000000000001:700000000000000002 --seen 710000000000000009`.
  At a place whose kind nothing says it is the reply and no more, `console agent say discord:700000000000000002:710000000000000009 --seen 710000000000000009`, which Discord takes in a channel and in a thread alike: that a thread may be begun on the message is not offered, and is said once the place is known as a channel.
  In a direct conversation nobody else answers and nothing is checked, so the line is the same at every wake and is said once for the conversation in a conversation of the agent's ([ADR-0248](../../adr/messenger.md)): `To answer there, pipe your words to: console agent say discord:700000000000000003`.
