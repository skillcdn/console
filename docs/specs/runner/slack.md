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
  A reply heard in a thread kept so keeps its name among the latest, its moment as it was: the names kept are the latest two thousand of all kinds but what waits to be gathered, one for every message a wake carried among them, and a thread still answered is not let go for those.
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
