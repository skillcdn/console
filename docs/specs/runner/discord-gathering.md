# What the `discord` wake source gathers

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).
Written from Discord's documentation and tested against invented events and answers, as [the source](discord.md) is: what of it was seen at Discord, and what was not, is [one list](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).

- **What wakes nobody in a channel the account follows is gathered, and handed over at an interval** ([ADR-0216](../../adr/messenger.md), [ADR-0323](../../adr/messenger.md)).
  What is said to the account by someone outside the console is gathered apart from this, by who wrote and at an interval of its own ([What people outside the console write](messenger-outsiders.md)).
  What is noted is in [Where the account listens at Discord](discord.md#where-the-account-listens-at-discord): a message written in a followed channel, outside its threads, that wakes nobody, by its channel (`fresh:<channel>`).
  The interval, how many conversations one wake reads and names, how many messages it carries of each, how much of each, and the wait for all it reads are those of every source that gathers ([What the `slack` wake source gathers](slack-gathering.md)); this page says what is Discord's own.
  - **When.**
    The interval is counted from `gathered`, among what the source keeps, and nothing is due before a session stood in this run: until then the source does not know the bot's own account, to tell its own messages by, and holds no calls to read with.
    A runner started after the interval passed hands over within a minute of its session standing.
    The source says how its gathering stands before it says that it is connected, and with every look from then on, so that the first word `console agent <handle>` prints of the source has it.
  - **The read.**
    The source reads each noted channel with the bot's own token, through the calls it listens with and under their limits ([The Discord app's token, and the connection](discord.md#the-discord-apps-token-and-the-connection)): the latest fifty messages (`GET /channels/<channel>/messages?limit=50`).
    Of them it takes what was written after the last message a wake brought the agent from there where its present conversation holds one, and from the oldest message noted otherwise.
    While a gap is being read, that is from its beginning: what that read would note there is not passed by.
    It asks for the latest and not for what follows an id: no page of Discord's says which messages a read after an id answers where there are more than it holds, and the latest are what the wake carries.
    Where all fifty are new, the channel's line says `and more before them`.
    The latest fifty are all that is looked at: the count, the few messages carried and whether a person wrote any of what is new go by them, so a person's message further back does not make the wake wake.
    Left out of what was read are the bot's own messages, what is nobody's words, a join or a pin say, and every message a wake carried already.
    So is an app's answer that is still to come, and the wake brings the agent the channel no further than the first of them: its words are news, or wake the agent, once it ends.
  - **What was said to the agent is no news.**
    Each message left meets the rule an event of it meets ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)), by what the session said of the channel and of the bot's roles:
    one that names the bot, answers a message of its own, or calls everyone or a role it holds is left out of the gathered wake and raised as a message of a gap is ([ADR-0325](../../adr/messenger.md)).
    One wake a place, for the latest such message there, with the line that says it comes late and the earlier ones as said before it, before the gathered wake and never for a message that woke already; what that wake carried is no news after it.
    A message written less than a minute before carries no such line: it reaches the agent as soon as a wake of its event might, which a gathering that reads while the event is on its way raises in its place.
    Where the console does not take it, nothing is handed over and every note stays; and a channel in which a read after a gap still owes a place its wake is not read at all, its note kept.
    So a mention no event brought, one whose event arrives while the channel is read, and one that woke before the agent's present conversation began are each said once as said to the agent, or not again, and the first line's `none of which woke you` holds.
    The one wake of a channel is for the latest of them that is owed one, as at the read after a gap: where the latest woke already and its wake could not read what was said before it, the one before it that nothing woke for is raised.
    A channel no session said the server of is read as news alone: nothing there is taken as said to the agent.
  - **The wake** is one for all of it, under the key `discord:gathered`, which names no place:

    ```
    # Gathered from Discord: what was written in channels you follow since you were last handed them, none of which woke you. It is news: read it, and answer only where your word is needed, as a reply to the message: console agent say discord:<channel>:<message> --seen <message>
    # In the channel 700000000000000001, 7 messages since the last a wake brought you from there, 3 of them here, a person's taken before an app's, the oldest first. Read there: console agent messages discord:700000000000000001 --limit 7
    # 42 minutes ago, from the account 600000000000000001 (@kim in the console, a supervisor of yours: your manager), the message 710000000000000009, with a thread under it
    > Shipping at noon.
    ```

    A channel begins with a line of the source's own: how many messages were written there, and the command that reads it, with `--limit` where more than the five it reads of itself were written, fifty at the most.
    It says which of them stand here where not all do: `the latest 3 of them here`, or `3 of them here, a person's taken before an app's` where a later one of an app was left out for a person's.
    Then those few, the oldest first, each behind a line that says how long ago it was written, by Discord's clock, by which account as [a wake from Discord](discord-wake-text.md) says who wrote, under which id, that a thread was begun from it where Discord says one (`with a thread under it`), and where its words were cut.
    A thread begun from a message has the message's id at Discord, so the line names no second one: the thread is read as `discord:<channel>:<message>`.
    What hangs under a message is marked in its words and not carried.
    Who wrote is asked of the console once for the whole wake, each as an account of the server its channel is of, as a session said it, and of the bot's other servers after those, as [a wake's line](discord.md#a-message-of-discord-as-the-source-reads-one) asks.
    A channel whose messages do not fit is said in its one line, which ends `none of them here`, and channels noted past those read are named by their ids (`Written in too, and not read for this wake: ...`) and noted no more: the next message there notes one again.
    Past the twenty it names, the line counts the others (`and 8 more, left for the next`), and those stay noted: a channel neither read nor named waits for the next interval, where it is among the first read.
  - **It wakes where a person wrote any of what is new, and waits where all of it was written through an app** (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)).
    Every agent account writes as an app's bot does, so what agent accounts say among themselves in a channel wakes none of them; neither does what a webhook posts.
  - **Nothing is said twice.**
    Once the console took the wake, the source keeps for each channel the id of the latest message it read (`brought:<channel>`), so that the next wake of a message there carries, as what was said before it, only what was written since; and each message it carried (`carried:<message>`).
    The channel is noted no more, unless something was noted there while it was read and after what was read: it then waits on from the first such message, not the latest.
    A note with nothing after what a wake brought, of a message deleted before it was read say, is let go and read for no more.
    A wake the console did not take leaves everything noted for the next interval.
  - **What cannot be read.**
    A channel Discord refuses the bot is named in the wake by the source's short name of why (`Written in too, and refused to your bot by Discord: 700000000000000001 (missing_access)`), in a wake of its own that waits where nothing else is handed over, and said in a line of the runner's.
    The source keeps the name under the channel (`refused:<channel>`), and the channel is noted no more until something is written there again: it is then read again, and said again only where Discord answers otherwise, or refuses again after a read that it answered.
    What was written there while a refused read was under way, of which that read says nothing, keeps the channel noted from the first such message.
    A channel that answers no message at all, though one was heard there, is said in a line of its own: `Written in too, and read as holding no message at all: 700000000000000001. Discord answers so where a bot may see a channel and not read its history (the permission Read Message History)`.
    Discord's documentation says a bot without that permission is answered no messages and no refusal, and the source claims no more than the answer; it keeps the channel as one refused (`refused:<channel>`, under `no_messages`), counts it among those refused, and says it again only after a read that answered messages.
    What a wake would have said of a channel it could not read stays noted until the console took a wake that says it: the name is kept, and the note let go, only then.
    A channel whose read came to nothing for now stays noted: no answer in time, a limit, whichever Discord names and however long it asks to be left alone, and a token Discord takes no more, which the account may replace.
    So does one whose read fails, which passes and may last:
    where Discord, or something before it, fails for now (`unavailable`, any 5xx); where Discord refuses whatever is asked for now (`request_blocked`, `overloaded`, `disabled_for_now`);
    where the answer carries no code of Discord's (`http_<status>`), as a door before Discord gives; and where it is no page of messages, or one in which nothing reads as a message (`unreadable`).
    At the fourth hand-over in a row, whichever of them each was, that is said once, by the latest reason and in a line of its own that says of nobody that it refused or failed:
    `Written in too, and not read 4 times in a row: 700000000000000001 (unavailable). Read one: console agent messages discord:<channel> --limit 20`.
    Where it goes on, whoever keeps the machine is to know: the skill's page has the agent tell them.
    The channel stays noted, and the reason is kept as a refusal's is (`refused:<channel>`), across a runner started again too.
    It is read on, one read a hand-over, after the channels that wait their turn and in the place of none, the one read longest ago first, with nothing more said of it, by whatever it fails; past what one wake reads it waits, and is not named among those not read.
    Once a read of it is answered, what was written there since it was noted is handed over as any channel's is, and it is told anew where it fails so again.
    A refusal of Discord's own ends that too, and so does an answer that holds no message: each is said as it is of any channel, and the note let go.
    So nothing written in a channel that fails is lost in silence, no wake is raised twice for one spell, and a channel that fails for long keeps no other back.
    Messages, or a refusal of Discord's own, begin the count anew, and a read that came to nothing otherwise neither counts nor does; the hand-overs are counted in memory, across a session that ends, so only a runner started again counts anew.
    Where no read was answered at all, and no channel is said as not read, nothing is raised and every note stays, however many channels wait and whether or not some would only have been named.
    The source reads with the token it listens with, so nothing here is the counterpart of what Slack's source says where the member's token is missing.
  - **How it stands** is said to the runner each time the source looks, and once it gathered ([Wake sources](wake-sources.md)): how many channels wait their turn, how many could not be read, refused or told of as failing, none of which the account left out since, and when it last gathered or began to; that it reads, for as long as it holds the calls of a token.
  - **A restart loses nothing that was noted.**
    The notes and the moment of the last hand-over are among what the source keeps from one runner to the next, and are never let go for the latest names a busy hour brings.
    What was written while nothing listened is read once a session begun anew stands ([ADR-0325](../../adr/messenger.md), [What was written at Discord while nothing listened](discord-gap.md)): what wakes nobody of it in a channel followed is noted as an event of it is, and handed over at the interval.
    While a pass of that read is under way, or about to begin at a runner's start, nothing is handed over, fifteen minutes at the most: the two read with one token against Discord's limits on requests.
    The look after the pass hands over, and the interval is counted from that look.
  - **Not built.**
    A forum or a media channel the account follows gathers nothing: its posts are threads, each followed by itself, and nothing is written in the channel outside them.
    The source says so in no wake; the skill's page does.
