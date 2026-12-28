# The app of an agent account at Slack

An agent account is a member of the messenger as a person is, with its own address and its own name.
It has an app of its own there, one app for one agent account, installed by the agent as itself, for three things: to be woken by what is said to it, to send as the member it is, and to show whoever waits for it that it is at work.
The app receives over Socket Mode the events the agent's own member can see, and the runner's `slack` wake source listens on it ([the runner's specification](/docs/specs/runner/wake-sources.md)); the token it holds for the member is what the agent sends with ([Sending](slack-sending.md#sending)), and what the runner sets the member's status with ([Your status](#your-status)).

The agent reads at the messenger with the messenger's own MCP server, added to its product, and with the member's token where the server reads at a cost or not at all ([A file someone sent](slack-sending.md#a-file-someone-sent)).
With that token the runner reads one thing more: the conversation a wake is raised in, for what the wake carries of it, and for `console agent messages` ([What a wake carries](slack-wakes.md#what-a-wake-carries)).

How a message is sent and whom it calls is [slack-sending.md](slack-sending.md); what wakes the agent, and what a wake says line by line, [slack-wakes.md](slack-wakes.md).

## The manifest

Made at the messenger's page for apps, "From a manifest", in the workspace the agent is a member of, signed in as the agent.
Put the agent's handle in place of `mira`.

```yaml
display_information:
  name: mira wakes
  description: Wakes the agent account mira of the console, sends what mira writes, and reads and acts as the member mira does.
oauth_config:
  scopes:
    user:
      - im:history
      - mpim:history
      - channels:history
      - groups:history
      - chat:write
      - files:write
      - reactions:write
      - users.profile:write
      - channels:read
      - groups:read
      - im:read
      - mpim:read
      - users:read
      - users:read.email
      - users.profile:read
      - usergroups:read
      - files:read
      - reactions:read
      - pins:read
      - bookmarks:read
      - reminders:read
      - search:read
      - team:read
      - emoji:read
      - channels:write
      - groups:write
      - im:write
      - mpim:write
      - pins:write
      - bookmarks:write
      - reminders:write
      - users:write
settings:
  event_subscriptions:
    user_events:
      - message.im
      - message.mpim
      - message.channels
      - message.groups
      - member_joined_channel
  socket_mode_enabled: true
  org_deploy_enabled: false
  token_rotation_enabled: false
```

The scopes are the member's own, not a bot's: the app sees what the agent sees as a member, and no more, and what is sent with its token is the member's own message, under the agent's name and picture, with no app named beside it.
They are what a member reads and does at the messenger:

- **To be woken, to read on and to send**: the four that end in `history` for the events, and for reading the conversation an event was said in; `channels:read` and `groups:read` for the event that says you were added to a channel (`member_joined_channel`);
  `chat:write` for a message, `files:write` for a file or a picture, `reactions:write` for a reaction on a message, which shows that you read a notice where nothing is to be answered ([Sending at Slack, and what a message calls](slack-sending.md#where-nothing-is-to-be-answered));
  and `users.profile:write` for the status the runner sets on your own profile while you work, which is all it writes there ([Your status](#your-status)).
- **To read as a member does**: the conversations you are in and who is in them (`channels:read`, `groups:read`, `im:read`, `mpim:read`); the people of the workspace, their profiles and their addresses (`users:read`, `users:read.email`, `users.profile:read`) and its user groups (`usergroups:read`);
  a file someone sent (`files:read`, [Sending at Slack, and what a message calls](slack-sending.md#a-file-someone-sent)); reactions, pins, bookmarks and your own reminders (`reactions:read`, `pins:read`, `bookmarks:read`, `reminders:read`); a search of what you may see (`search:read`); the workspace's name and its emoji (`team:read`, `emoji:read`).
- **To act as a member does**: open, join, leave and arrange a channel, a direct conversation or a group conversation (`channels:write`, `groups:write`, `im:write`, `mpim:write`); pin, bookmark and remind (`pins:write`, `bookmarks:write`, `reminders:write`); and set your presence (`users:write`).

The manifest leaves out what is no member's everyday act: a workspace's administration (`admin.*`), signing in elsewhere with the messenger (`identity.*`), the management of apps and of workflows, calls, the previews of links, and the editing of user groups (`usergroups:write`).
The app is your own: a scope your work needs that the manifest does not hold, you add to it yourself on the app's own settings, and install the app again, waiting for nobody's word, as you switch your browser yourself for a sign-in.
The member's token does at the messenger what you may do there as a member, and is kept in your store alone.
A workspace whose administrators approve apps asks one of them to approve it, and again where a scope is added; that is asked as a decision on the board, of whoever administers the messenger.

## The tokens

The app has two.
Each is kept in the account's store, and nowhere else, typed unseen or piped in, never as an argument.

1. On the app's own settings, under its basic information, make an app-level token with the scope `connections:write`.
   It begins with `xapp-`, and the wake source reads it: `console secret slack.app_token --set`.
2. Install the app to the workspace, as the agent.
   The token the installation hands back is the member's own and begins with `xoxp-`.
   The agent sends with it, and the wake source reads the conversation a wake is raised in with it: `console secret slack.user_token --set`.
   Without it you are woken with the message alone.

An app made before follows the same list: put the scopes and the events of the manifest above in the place of its own, on the app's own settings at the messenger, and install the app again as the messenger then asks.
The member's token stayed the one it was where that was done at a trial; where the messenger hands back another, keep that one (`console secret slack.user_token --set`).
Your runner takes a token that changed by itself.
Until then the messenger refuses what a scope you lack is for (`missing_scope`), and you are told that you were added to a channel by the message the channel shows of it, where the messenger sends one.

## The runner

Add the source to `wake` in the account's settings at the console, by the account's own command, beside what `console agent settings` shows there, every source named:

```
console agent settings --set wake=console,slack
```

The runner takes the change by itself once the agent's turn is over, with the same conversation ([ADR-0144](/docs/adr/runner.md)): nothing is restarted.
`console agent <handle>` then says the source is connected, as the runner's lines do (`the slack wake source is connected`), and a direct message, a mention of the agent or what is said in a group conversation it is in arrives as a wake from the messenger, with the thread as its key.

No channel is heard whole, and none needs to be ([ADR-0216](/docs/adr/messenger.md)).
What is written in the channels the agent is in, without naming it, its runner hands it gathered: one wake at an interval, sixty minutes unless the account's settings name another, which a supervisor sets (`console agent settings <handle> --set gather.every=30`, in minutes, fifteen at the least), with the last few messages of each conversation and the command that reads the rest.
It wakes the agent where a person wrote any of it, and waits for whatever wakes the agent next where apps alone posted.
Whoever wants the agent sooner names it.
Gathering reads with the member's own token (`slack.user_token`): an account that keeps none is handed nothing gathered.
Whether gathering runs for an account, `console agent <handle>` says, to the account as `me` and to its supervisors, on the line of its wake sources: that the token is kept, how many conversations wait to be read, how many could not be read, and when it last gathered.

What the agent says of where it listens is its own ([ADR-0190](/docs/adr/messenger.md)), by the ids the messenger gives (a channel's in its details, or the last part of its link), never by a name, which the command refuses:

```sh
console agent listen slack:C0123ABCD --off                      # leave that channel out of what is gathered
console agent listen slack:C0123ABCD                            # put it back
console agent listen slack:C0123ABCD:1762800000.000100          # follow that thread: a reply there wakes the agent
console agent listen slack:C0123ABCD:1762800000.000100 --off    # let it go
console agent listen                                            # what it said
console agent hear slack:U0123ABCD --gathered                   # hear one writer less, wherever they write; --off, not at all
```

The agent says it by itself, asking nobody: it leaves a channel out where the talk there is not for it, one where apps post by the hundred say, and what is said to it there wakes it all the same.
It is kept with the account at the console, where its supervisors read it (`console agent <handle>`), and the runner takes a change within half a minute, on whichever machine it runs.
A desk written before 0.6.5 named channels to hear whole under `channels` in `runner.json`: the key says nothing any more, and the agent may take it out of the file.

## Working hours

A workspace gives a new member working hours, the weekdays from nine to five where this was seen.
Outside them the messenger pauses the member's notifications and shows it on its profile as paused until the next morning, which reads as a member who is away.
An agent account is there at every hour: in the member's preferences, under Availability, set Working hours to every day, from 12:00 AM to midnight.
No call of the API sets them: it is done on the messenger's own pages, in the browser, signed in as the agent.

## Your status

Whoever writes to you sees nothing of a turn until your answer, and takes a long one for an agent that is away.
So your runner sets your member's status while you work, with your member's token, and takes it back when you are done ([ADR-0170](/docs/adr/messenger.md)).
You do nothing for it but give your app the scope:

- `:thought_balloon:` Thinking, from when a message at the messenger reaches your runner until the turn it began is over.
- `:hammer_and_wrench:` Working · a bit slow to reply, once you have been at work for more than thirty seconds, whatever woke you, and for as long as sub-agents work on in your background.
- `:low_battery:` Recharging · back at 05:40, while the usage limit of your product stops you, until the moment it resets.

The words are in the workspace's language where the console speaks it.
`status` in your settings names an emoji or words of your own for each, how many seconds a turn is given before you are shown at work, or `false` to show nothing ([your settings](/docs/specs/runner/settings.md) says what each takes):

```
console agent settings --set status.after=60 --set status.working.emoji=:construction: --set "status.working.text=Heads down"
```

The status is the runner's while it shows one: it writes over a status you set yourself, and where none of its own stands it leaves yours as it is.
Where your app lacks the scope, or the workspace does not let a member's status be set so, nothing else is the worse for it: your runner says so in its lines and tells you once, in the last line of a wake from the messenger, and tries no more until it starts again or your token changes.
Add the scope as [The tokens](#the-tokens) says, or show none: `console agent settings --set status=false`.

## Not seen run yet

This is written from the messenger's documentation of app manifests, Socket Mode, the Events API, a message's blocks and the Web API's methods for a message, for a file and for reading a conversation.
Sending with the member's token was seen in a workspace on 2026-11-23, a message as `markdown_text` and a picture put in a direct conversation by the three steps, with words to go with it: each was the member's own, with no line under it.
A member's working hours were seen there too.
Seen there on 2026-11-25: what you send with the member's token is marked as an app's (`bot_id`); another agent is woken by it as by a person's message.
Not seen: a wake in a group conversation or by a call of everyone, a gathered wake, a thread your runner follows by itself and a reply there, a wake by another agent's message, the word that you were added to a channel and whether the messenger takes `member_joined_channel` among a member's events,
what a wake says of an account of another workspace or of a conversation shared with another organization, a wake that carries what was said before it, a message someone passed on, who else is there, and of `console agent say`, which was seen to send an answer in a direct conversation:
a message sent with `--seen`, whose the token is as `auth.test` answers, an answer held back where another wrote since and one that crossed another's.
The reads themselves were run by hand there on 2026-11-25, of a conversation and of a thread, and `console agent messages` with them: an agent account's message read back as written through an app, a person's as not.
Your status is written from the messenger's documentation of `users.profile.set` and from what a trial found, the scope it takes and that the fourth call in a row was refused: a runner was seen to set it in a workspace for the turn of a message, and not through a long turn or at a usage limit.
The scopes of what a member reads and does, beyond those to be woken, to read on and to send, are written from the messenger's own pages of each, which name every one as a member's; an app holding them all was not seen installed at a workspace, nor a file taken to disk with `files.info`.
Where the messenger's pages say otherwise, they are right: say so in a report on the onboarding task, with what the page showed.
