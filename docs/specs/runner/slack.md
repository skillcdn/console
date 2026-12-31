# The `slack` wake source

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).

One app for one agent account ([ADR-0085](../../adr/agent-sessions.md)), which receives over its Socket Mode connection the events the agent's own member of the workspace can see.
Written from the messenger's own documentation of Socket Mode, of the Events API and of a message's blocks, and run in a workspace on 2026-11-20, where direct messages woke an agent account; what a wake carries of a message's blocks is tested against invented messages and was not seen there, and neither was a wake in a group conversation, in a named channel or by a call of everyone.
What a wake says of the workspace of the account that wrote, and of a conversation shared with another organization, is written from the documentation of an event's wrapper (`authorizations`, `is_ext_shared_channel`) and from what a message is known to carry of its workspace and its writer's (`team`, `user_team`), which that documentation does not spell out:
it is tested against invented events, and was not seen in a workspace.
Seen there on 2026-11-25: what an agent sends with its member's token (`chat.postMessage`) is read back with a `bot_id`, an `app_id` and a `bot_profile`, so that it is an app's to this source,
which wakes by such a message as by a person's ([ADR-0191](../../adr/messenger.md)).
The app is made from the manifest the skill `running-an-agent` carries, which gives it the scopes the agent sends with as its own member too, and those of what a member reads and does there, which the agent uses itself and the source does not:
sending is the agent's, with the member's own token, and with that token the source reads the conversation a wake is raised in ([ADR-0163](../../adr/messenger.md)).
The two methods that read a conversation are written from the messenger's documentation and tested against invented answers.
Run by hand in a workspace on 2026-11-25, the source handed an invented event and raising nothing:
a conversation read before a moment and at its latest, a thread read from the message that began it, a message of an agent account read back as written through an app and a person's as not,
a preview of a page that hangs under a message carried apart, a thread named by a message that began none read as its conversation, and the messenger's own word where it knows no such conversation or thread (`channel_not_found`, `thread_not_found`).
Not seen there: a message someone passed on, whose fields are written from what such a message is known to carry, a thread of more than one page, a read refused for a scope or a limit on requests, and any of it through a runner, in a wake an agent read.
What the source gathers ([ADR-0216](../../adr/messenger.md)) is tested against invented events and answers, and was not seen in a workspace.
What it reads of what was written while nothing listened ([ADR-0325](../../adr/messenger.md)) is written from the messenger's documentation of the methods it reads with, the two that read a conversation, `auth.test` and `users.conversations`, and of its limit on requests:
it is tested against invented answers, and was not seen in a workspace.

- **An event is data**: read by schema, with ids and moments spelled as the messenger spells them and bounded lengths; what does not read wakes nobody, and nothing of an event is run.
  A message's blocks are read loosely, a part at a time and to the depth the messenger gives a block, whatever they are nested with: a part that is not shaped as the messenger shapes one says nothing or is marked as not carried, and never lets go of the wake;
  a mark names a kind only where it is spelled as the messenger spells its kinds, a workspace is named only where it is spelled as the messenger spells an id, a conversation is said to be shared only where the event says `true`, and nothing a message holds reaches the wake's first line.
  What the messenger answers of a conversation is data as an event is: read by schema, a message at a time, one that does not read left out and never costing the others; nothing of it reaches a line of the source's but an id and a moment spelled as the messenger spells them, and why a read failed is said only where it is spelled as the messenger spells its errors.

## The Slack app's token, and the connection

- **The token** is the app's own for the socket (`xapp-...`), kept by the account in its store as `slack.app_token`.
  Where there is none the source says so and looks again in five minutes.
  The member's own token (`xoxp-...`), which the agent sends with and keeps as `slack.user_token`, is what the source reads a conversation with: it goes in the `authorization` header of a read, and in no address, line or log.
  Where the account keeps none, the source reads nothing, and a wake is the message alone.
- **The connection** is asked for with `POST https://slack.com/api/apps.connections.open`, the token in the `authorization` header, and the address answered is opened only where it is the messenger's own socket (`wss://`, a host of `slack.com`).
  Every envelope that arrives is acknowledged by its `envelope_id`, before it is read; a `disconnect` ends the connection, and the source opens the next one itself a second later, `waiting` until then, while what it heard on the one before is still being raised.
  Where a connection ends otherwise, the source ends and the runner starts it again; what it heard is raised first, with nothing more read for it, as at a stop of the runner.
  What was written between two connections ten seconds or more apart is read once the next one stands ([below](#what-was-written-at-slack-while-nothing-listened)).

## Which Slack messages wake the agent

- **What wakes the agent** is what the messenger notifies a member of, by the messenger's own rules ([ADR-0191](../../adr/messenger.md)),
  whoever wrote it but the member the event was delivered for (the first of the event's `authorizations`): a person, an agent account or an app.
  In a direct conversation, every message, a reply in a thread among it.
  In any conversation the member is in, a message that mentions the member, an app's own `app_mention` too, a call of everyone, `@here`, `@channel` or `@everyone`, which the messenger writes in the message's text as `<!here>`, `<!channel>` and `<!everyone>`,
  and a call of a group of members (`<!subteam^…>`), which the member may be in and nothing in a message says ([ADR-0216](../../adr/messenger.md)).
  In a group conversation the member is in (`mpim`), what is written in the conversation itself, named or not: a message outside any thread, and a reply that was sent to the conversation too (`thread_broadcast`).
  And a reply in a thread the account follows, wherever the thread is: a reply in any other thread wakes it by nothing.
  No channel is heard whole: what is written in one without naming the account wakes nobody, and is gathered.
  **A thread is followed** where the account began it, answered in it or was named in it, in its first message or in a reply, as the messenger notifies a member of such a thread, and where the account says so (`console agent listen slack:C0123ABCD:1762800000.000100`).
  The messenger tells an app nothing of which threads a member follows as events arrive, so the source keeps the first three by itself:
  the member's own message, which wakes nobody, has it follow the thread it was written in, or the one it begins, and a message that names the member the thread it is of, a name each among what the source keeps (`followed:<conversation>:<thread>`), with the moment of that message; nothing is kept of a direct conversation.
  Kept are the first and the latest moment that had it follow in the following as it stands (`<first> <latest>`, one alone where they are the same): an earlier message a read finds moves the first back to its own.
  After a word that lets the thread go the first message after that word begins the following anew.
  That word reaches the runner with its heartbeat, by when the account may have been named there again: it is weighed against both moments, and where the first is from before it the following is as of the latest.
  An event heard on the socket is judged by whether its thread is followed, and by nothing else.
  A read judges by since when ([ADR-0325](../../adr/messenger.md)): for a read after a gap, a gather's and what a wake of a gap marks as said to the agent, a reply is of a thread the account follows only where it was written after the following began, and one written before it was said to nobody and is news of its conversation.
  By itself the following began at the first moment kept; by the account's word, at the word's moment, or at the first moment kept where the source followed by itself before the word.
  The word's moment is the console's clock and a message's is Slack's: the two are compared as they are, as for a word that lets a thread go.
  A name kept by a runner before this version holds the latest moment that had it follow, not the first: a read then takes a reply for news that was said to the account, never the other way, and nothing needs doing about it.
  A reply heard in a thread kept so keeps its name among the latest, its moment as it was: the names kept are the latest two thousand of all kinds but what waits to be gathered and the two moments of the source's own listening, one for every message a wake carried and one a place for what wakes counted there among them, and a thread still answered is not let go for those.
  A thread the account let go by its word (`--off`) is followed no more by anything before that word, and again once the account writes there or is named there after it.
  A wake raised by a following alone says so in its first line, with the line that lets the thread go: `A reply in a thread you follow in the channel C0123ABCD at Slack, from the member U0123ABCD, in the thread 1762800000.000100 (let it go: console agent listen slack:C0123ABCD:1762800000.000100 --off)`.
  Where such a reply names other members and not the agent, it is theirs first: its wake waits ([ADR-0214](../../adr/decisions-and-notifications.md)), and the agent reads it with whatever wakes it next.
  **Whoever wrote**: an agent account is a member as a person is, and what it writes with its member's token arrives with a `bot_id` as an app's post does, so a rule held to a person's words would be deaf to every agent; what an app posts in a conversation, in a member's name or in nobody's (`bot_message` with a `bot_id`), is a new message of it as anyone's is.
  So agent accounts in one group conversation or in a thread they follow wake each other with every message, each judging whether to answer.
  In a channel they do not: what one writes there without naming them is gathered for the others, and a gathered wake of what came through an app alone waits.
  A call of everyone says so in the wake's first line (`A call of everyone (@here) in the channel ...`), and so does a call of a group of members (`A call of a group of members that may include you in the channel ...`).
  Where an event does not say which member it was delivered for, the agent's own message cannot be told from another's by who wrote it: outside a direct conversation, what arrives with a `bot_id`, as its own does, then wakes nobody unless it is said to the agent, and nothing is followed by it, so that the agent is never woken by itself.
  A message a person wrote there that names a member wakes all the same (`A message that may name you in the channel ...`): it may name the agent, which nothing in such an event tells.
  A message with a file is someone's words as a plain one is; an edit, a join, a deletion, a reaction and what the agent said itself wake nobody.
- **Added to a channel by another, the agent is woken, and nobody else** ([ADR-0191](../../adr/messenger.md)).
  The source hears it from the event of a member joining (`member_joined_channel`, which the app's manifest subscribes to for the member, with the scopes `channels:read` and `groups:read`) and from the message a channel shows of it (`channel_join`), which arrives with the channel's messages and which the messenger sometimes holds back:
  where either says that the member the event was delivered for joined, and names who added it (`inviter`), by an id and not the member's own.
  The wake's key is the channel (`slack:C0123ABCD`), and it carries two lines of the source's own and no word of anyone's:
  `You were added to the channel C0123ABCD at Slack by the member U0123ABCD (@kim in the console, a supervisor of yours: your manager)`, who added it said as a wake says who wrote,
  and `There a mention of you, a call of everyone and a reply in a thread you follow wake you; what else is written there you are handed gathered, with every other conversation you are in, about once an hour. Leave it out of that: console agent listen slack:C0123ABCD --off. What is said there: console agent messages slack:C0123ABCD`, the interval said as the desk has it.
  Where the account keeps no `slack.user_token`, which reads what is gathered, the second line says so in their place:
  `There a mention of you, a call of everyone and a reply in a thread you follow wake you. What else is written there reaches you gathered once your store keeps slack.user_token, your member's own token, to read it with: the skill running-an-agent says how (references/slack-app.md)`.
  A joining is told once: the two ways the messenger says one, and either come again, are one within five minutes, by the moment the source keeps for the channel (`joined:<conversation>`), which is the event's own, or the second it was sent in where it names none; where the console did not take the wake, nothing is kept.
  Where the member joined by itself, where nothing names who added it, or where the event does not say which member it was delivered for, nobody is woken.

- **Who wrote decides when** ([ADR-0354](../../adr/messenger.md)): what someone outside the console says to the agent, a guest of the workspace or an account of another one, is handed over gathered, and what a member says wakes it at once.
  Who is outside at Slack, what the source asks Slack for it, and the wake that hands it over are in [What people outside the console write](messenger-outsiders.md).

## What was written at Slack while nothing listened

- **What was written while nothing listened is read once the source listens again** ([ADR-0325](../../adr/messenger.md)), by the moments and the rules every source has for it ([Wake sources](wake-sources.md)): the runner down, its machine asleep or the socket broken, for ten seconds or more, or a socket this runner saw break, however soon the next stands.
  - **A sweep and its passes.**
    The whole read of a gap is a sweep, and one go of it a pass: four passes at the most, five minutes apart, each reading only what the one before could not.
    What a sweep listed, read and raised is held in memory from one run of the source to its next, the source ending its run at every socket that breaks.
  - **A wake the console did not take of what was heard on the socket**, a message or a joining, is held in memory for that run with its place, the latest twenty messages a place and a hundred places, and begins a read at its moment.
    Of the messages of a place before those twenty the moments are held, two hundred in all: the wake raised again counts them as said to the agent, though its own read does not reach as far.
    So does the wake of the next event there, and one a gathering raises there, where it comes before anything is raised again: the read that would have raised them finds the agent told.
    It counts none it could not read the place for, and none that stands there no more: those are raised again, with their words.
    Where nothing else began that read, nothing is listed and nothing read: what was heard is raised again by the rules below, one wake a place and twenty a pass, the wake's own read of what was said before it the only request, and no `slack.user_token` needed.
    A console that takes nothing costs a try a pass, since the first wake it does not take ends that pass's tries: four passes, five minutes apart, and the place is let go.
    The runner's line says such a pass in counts: `the slack wake source raised again what the console did not take of what it heard: 1 wake raised`, and after it `; it tries again in 5 minutes: 2 wakes not raised yet`, or after the last pass `; 1 place said to the agent got no wake` and `; 1 joining not told`.
    Where a gap was found beside it, where wakes of more than twenty places were not taken since the read before, or where this run of the source holds no more what it heard in one of the places named, the whole sweep reads: it raises what is held of those places whether or not the list names them, and reads their threads by their own read.
    That costs a sweep's requests, the list and a read for every conversation, where the short way asks none, for as long as more than twenty places lose their wakes between two reads.
    An account that keeps no `slack.user_token` reads nothing then either, nor does one whose token the messenger refuses: what is held is raised again all the same.
    A wake raised again so carries the line of a message that comes late, the short one that names no cause: the message was heard, so nothing says that nothing listened as it was written.
    It says the message as it was heard: one edited or removed since is not read again, and its wake carries the words as they first came.
    What was heard and not taken is held in memory, for one run of the source: of a hundred places at the most, the latest, the latest twenty messages of each with the moments of those before, and a joining; a socket that breaks ends the run, and the read after it finds them by reading.
    The account's own later word in such a place, heard on the socket, lets go of what is held there from before it, as a message of its own that a read finds does: nothing of it is raised again or counted.
  - **The reads** are the member's own, with `slack.user_token`, one after another and a second and a half apart, the pages of one thread among them.
    Whose the token is, with its workspace and its organization (`auth.test`, asked once more in a pass where the messenger did not answer).
    The conversations the member is in (`users.conversations`): direct and group conversations, channels and private channels, archived ones left out, two hundred a page over five pages at the most, each once however often it is listed.
    Both once a sweep: the passes after the one that was answered ask neither again.
    Of each conversation the latest two hundred messages written since (`conversations.history`), and of a thread the replies written since (`conversations.replies`, two hundred a page and five pages at the most), each up to a minute past the moment the socket stood (`latest`):
    what was written after is the socket's own to bring, and a message the messenger answers past that moment is none of the sweep's.
    A thread the account did not follow as the gap began, as far as the source knew, is read up to now instead, but in a direct conversation:
    a reply heard there before the sweep came to the mention that has the account follow it was judged as said to nobody, and no wake of the socket's brings it.
    That moment is the messenger's: its clock is read off the `Date` of its answer to `auth.test`, and the read is widened by what it differs from the machine's; where it says none, no `latest` is asked.
    Where the two differ by more than a day, no read corrects for it: the source goes by the machine's clock alone, asks no `latest`, and says so once a sweep in a line of the runner's (`the slack wake source finds the machine's clock and Slack's more than 1 day apart: it reads what was written while nothing listened by the machine's clock alone, and may not find it`).
    A `Date` that something on the way wrote in the messenger's place only widens the read.
    Two hundred conversations a sweep: a hundred and twenty direct ones, forty group conversations and forty channels, and what one kind leaves unused goes to the others, the direct first.
    Forty threads a sweep.
    So a sweep asks 406 times at the most where every request is answered, one for the token, five for the list, two hundred for the conversations and two hundred for the threads' pages: ten minutes of requests a second and a half apart, in one pass.
    Beside them each wake it raises reads its place as any wake does, twenty wakes a pass at the most.
    What was not answered is asked again once in each pass after.
    A conversation or a thread the messenger was not there for, by no answer or an error of its own, is asked after the others in the passes that follow, the ones that failed least often first: three such answers in a row end a pass's asking, and a few places that keep failing would otherwise keep those behind them from ever being asked.
  - **The order** is what is said to the agent first.
    Direct conversations, then group conversations.
    Then threads: those of a direct conversation a wake was raised of before, taken or not, and those its page names, those of the messages heard whose wake the console did not take, and those the account followed all through the gap, by its word and then by itself, the latest heard in first.
    Then channels, the ones the account left out of what is gathered last.
    Then the threads the page of a group conversation or a channel names that the account follows by then, the others it follows, from a moment in the gap or after it, and last those named that it does not follow.
    A page names a thread begun since that has answers written since, and an older one by a reply of it that was sent to the conversation too, which is read where the account follows it.
    A thread followed from a moment in the gap alone waits so for its channel, whose page may say that the account followed it before.
    So does any thread of a channel the account was added to since the gap began, by the joining the source heard: the page says until when it was there before that.
    Where that page is read after the thread all the same, the messenger not having answered for it, the thread is read once more.
  - **Each message is met as its event would have been**, by the one code an event meets.
    The source writes of it what the event said: the conversation and its kind as the list names them, whether it is shared with another organization where the list says either way, and in place of the event's `authorizations` the member, the workspace and the organization the token is of.
    The rules of [which messages wake](#which-slack-messages-wake-the-agent) say the rest: a direct message, a mention, a call of everyone, a message of a group conversation and a reply in a thread followed are said to the agent;
    the member's own message has it follow its thread; the message a channel shows of the member's joining tells the agent that it was added, once where the socket said it too, and again in a later pass where the console did not take it, as one of that pass's wakes;
    and what wakes nobody is noted by its conversation for [what is gathered](slack-gathering.md), which hands it over at its interval, and not while a pass reads.
    What was written in a channel while the account was not in it, by the joinings and leavings its page shows and the joining the source was told of, had no event: it wakes nobody, is noted by nothing, and no line says that it was said to the agent, a call of everyone among it.
    So the joining after a message counts for it, but where the account left in between: what was written before it left was said to it.
    Nothing says so yet of a thread it followed all through the gap, read before that page where the source heard no joining: what was said to the account there while it was out wakes it.
    A channel the account left out is read all the same, since a mention there wakes as ever, and nothing of it is noted.
  - **One wake a place** for the whole sweep, under the key an event's wake has, with the line that says it comes late ([What a wake from Slack says](slack-wake-text.md#the-key-and-the-first-line-of-a-wake-from-slack)):
    for the latest message there that would have woken the agent at once, and where every one would only have waited, a reply in a thread followed that names others say, for the latest of those, which waits.
    A reply sent to its conversation too is read by both reads and is its thread's: the thread has one wake, raised once the thread was read.
    What was said there before it is read as the wake is raised, as for any wake, so the earlier messages of the gap stand in it once, each that was said to the agent too behind a line that says so ([What was said before a message at Slack](slack-wake-text.md#what-was-said-before-a-message-at-slack)).
    A message that woke already, in the minute before the gap or on the socket since, is raised by nothing, and neither is a place where the member wrote after the latest said to it, nor a message whose wake would wait that another wake carried since.
    Where the latest of a place woke already, by an event whose wake could read nothing of what was said before it say, the wake is for the latest before it that nothing woke for, among the latest twenty said to the agent there that it did not have as the sweep read them.
    The wake of an event heard there after the sweep read the place and before it raised its wake counts all that the sweep found said to the agent there, and nothing is owed there then.
    Whoever wrote sees that the agent has the message, as with an event's, and a wake that would have waited waits.
    Twenty wakes a pass, the places read first: a place past that gets its wake in the next pass, and is never handed to what is gathered, whose words say that none of it woke the agent.
    A wake the console did not take is not counted, nothing is kept of it, and nothing more is raised in that pass: the next pass raises it again.
    A wake whose own read of what was said before fails for now is not raised while a pass is to come, tried once a pass, and at the last pass it is raised with how many of those messages were said to the agent ([Wake sources](wake-sources.md)).
  - **The messenger's limit on requests.**
    Where it answers that there were too many (status 429), to any of the four methods, the source waits for as long as it says (`Retry-After`, thirty seconds where it says none) and asks again: a minute at the most at a time, three times a read, and five minutes a pass in all.
    A wait it names for longer than a minute holds the next pass back for as long, thirty minutes at the most, and is told by the status alone, whatever the answer's body reads as.
    Past any of them it asks nothing more in that pass, and so it does once three reads in a row went unanswered, a messenger that is not there not being asked two hundred times over; the next pass asks again for what this one was not answered.
    A conversation or a thread the messenger refuses, or answers with more than a read takes, costs that one alone, for the whole sweep.
    An error of the messenger's own in passing (`internal_error`, `fatal_error`, `service_unavailable`, `request_timeout`) is no refusal: what it answered so, whose the token is and the list among it, is asked again in the next pass.
    Where the messenger does not say whose the token is, or does not list, for now, the pass reads nothing and the next asks again; where it refuses either before anything was listed, nothing is read and the gap is let go.
    Where the account keeps no `slack.user_token`, nothing is read and nothing said, since what is gathered says it already.
    Where the token is gone after a pass read with it, the read is held: such a pass is none of the four, what the pass before it left stays, at the last pass too, and the source looks again every five minutes at no request.
    The runner's line says what is owed, once until a pass finds a token again: `the slack wake source cannot go on reading what was written while nothing listened for now (no_token): it reads on once the account keeps a token; left: 1 conversation not read, 0 wakes not raised`.
    Such a pass raises what needs no token, by the rules below and never as a last pass: the telling of a joining the read holds, the wake of a place the read has read, and the wake of a message heard since whose first wake the console did not take, which it is told of at every look.
    A place whose own read is still to come keeps its wake for the pass that reads it, since raised before that read it would leave a later message there with no wake.
    Where a message heard there was raised before it all the same, the place is owed a wake again for what its own read finds.
    A wake raised so reads nothing of what was said before it, and says how many of those messages were said to the agent where the read knew of any (`What was said there before it could not be read (no_token). Of it, 2 messages were said to you as the one that woke you was: console agent messages slack:D0123456789 --limit 20`).
    Where the pass raised something, one line says so in counts (`the slack wake source raised what it holds that needs no token, while it cannot go on reading: 1 wake raised`); a pass that raised nothing says nothing.
    The read holds no token the account keeps no more: the pass that finds one again asks whose it is, reads on where the member is the same, and begins the read anew for another member, which a line says.
    A read begun anew so has its four passes from that pass on, which is its first whatever was counted before: patient, and dropping nothing it could not read.
    So is a read held where the messenger answers that it does not take the token (`invalid_auth`, `not_authed`, `token_revoked`, `token_expired`, `account_inactive`), to a read of a place or to whose the token is, once it has listed its conversations:
    the answer is the token's and not the place's, so the pass asks nothing more with that token and counts no place as refused, and the line says the messenger's word where `no_token` stands (`... for now (token_revoked): it reads on once the account keeps another token; left: ...`), once.
    The source remembers which token that was, in memory: a look that finds it kept still asks nothing, where it would ask once every five minutes for as long as the read is held, and one that finds another asks whose it is and reads on from the place it was refused at.
    An answer that says what the token may not do (`missing_scope`) is none of these: the token is taken, and the answer is the place's.
    A read held so ends once nothing of its gap lies within the seven days a read goes back for, in a line of the runner's ([Wake sources](wake-sources.md)).
  - **The runner's line** says a pass in counts, which add up over a sweep: `the slack wake source read what was written in the last 3 hours, after nothing listened for a while: 14 conversations and 3 threads, 2 wakes raised`.
    After it, where there is any: what was not read, past the bounds or refused, by the messenger's own word (`; not read: 3 past what one sweep reads, 1 it refused (missing_scope)`); how many places held more than a sweep reads of one;
    and what the next pass takes up (`; it reads again in 5 minutes: 2 places it was not answered for, 1 wake not raised yet`).
    After the last pass it says what was never read and why, by the source's short name of the last answer each place was given and `not_asked` where no pass came to ask (`2 the messenger did not answer for (1 fatal_error, 1 not_asked)`), how many places got no wake (`; 1 place said to the agent got no wake`) and how many joinings were never told (`; 1 joining not told`).
    A pass that could not ask whose the token is says `the slack wake source could not read what was written while nothing listened (no_answer): it reads again in 5 minutes`.
    None of it is said to the agent, and nothing is kept of a refusal: a conversation refused to the token is said by [what is gathered](slack-gathering.md) once something is noted there.
  - **What it does not find.**
    A reply in a thread whose first message is older than the gap, where the account does not follow the thread and, in a direct conversation, no wake was raised of it before: no list names such a thread but by a reply that was sent to its conversation too, and it reaches the agent with the next message there.
    So an answer of the account's own in such a thread, or a mention of it, written in the gap has it follow nothing: a reply there after that, which names nobody, wakes nobody either, heard on the socket too.
    Where the account says to follow the thread later, a reply between that mention and its word counts as said to nobody, the word's moment standing for the mention's.
    Not so a reply the source heard, whose wake the console did not take: that one is raised again from what was heard.
    But for a call of everyone in such a thread of a channel or a group conversation, where the run of the source that heard it ended first, the runner stopped or its socket broken: nothing names the thread to the next.
    Of a conversation with more than two hundred messages since, the earlier ones.
    What four passes could not read, and a wake the console took at none of them: those reach the agent with the next message there, as what was said before it.
    What was written in the ten seconds before a runner was started again at once, whose moment kept says no gap.
    A reply heard in the moment between the messenger's answer of a channel's page and the taking of it, a tenth of a second or so, under a mention that nobody had answered in that page: nothing knew yet that the account follows the thread, and it is not read.
    What was written in the second or two between a connection the messenger asked to end and the next, and what a connection did not hear that never said it ended, on a machine that did not sleep.
