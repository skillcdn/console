# What the `discord` wake source gathers

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).
Written from Discord's documentation and tested against invented events and answers, as [the source](discord.md) is: none of it was seen at Discord.

- **What wakes nobody in a channel the account follows is gathered, and handed over at an interval** ([ADR-0216](../../adr/messenger.md), [ADR-0323](../../adr/messenger.md)).
  What is noted is in [Where the account listens at Discord](discord.md#where-the-account-listens-at-discord): a message written in a followed channel, outside its threads, that wakes nobody, by its channel (`fresh:<channel>`).
  The interval, how many conversations one wake reads and names, how many messages it carries of each, how much of each, and the wait for all it reads are those of every source that gathers ([What the `slack` wake source gathers](slack-gathering.md)); this page says what is Discord's own.
  - **When.**
    The interval is counted from `gathered`, among what the source keeps, and nothing is due before a session stood in this run: until then the source does not know the bot's own account, to tell its own messages by, and holds no calls to read with.
    A runner started after the interval passed hands over within a minute of its session standing.
  - **The read.**
    The source reads each noted channel with the bot's own token, through the calls it listens with and under their limits ([The Discord app's token, and the connection](discord.md#the-discord-apps-token-and-the-connection)): the latest fifty messages (`GET /channels/<channel>/messages?limit=50`).
    Of them it takes what was written after the last message a wake brought the agent from there where its present conversation holds one, and from the first message noted otherwise.
    It asks for the latest and not for what follows an id: no page of Discord's says which messages a read after an id answers where there are more than it holds, and the latest are what the wake carries.
    Where all fifty are new, the channel's line says `and more before them`.
    Left out of what was read are the bot's own messages, what is nobody's words, a join or a pin say, and every message a wake carried already.
  - **The wake** is one for all of it, under the key `discord:gathered`, which names no place:

    ```
    # Gathered from Discord: what was written in channels you follow since you were last handed them, none of it said to you by name. It is news: read it, and answer only where your word is needed, as a reply to the message: console agent say discord:<channel>:<message> --seen <message>
    # In the channel 700000000000000001, 7 messages since the last a wake brought you from there, 3 of them here, a person's rather than an app's, the oldest first. Read there: console agent messages discord:700000000000000001
    # 42 minutes ago, from the account 600000000000000001 (@kim in the console, a supervisor of yours: your manager), the message 710000000000000009, with the thread 710000000000000010 under it
    > Shipping at noon.
    ```

    A channel begins with a line of the source's own: how many messages were written there, and the command that reads it.
    Then a few of them, the oldest first, each behind a line that says how long ago it was written, by which account as [a wake from Discord](discord-wake-text.md) says who wrote, under which id, the thread begun from it where Discord says one, and where its words were cut.
    What hangs under a message is marked in its words and not carried.
    Who wrote is asked of the console once for the whole wake, each as an account of the server its channel is of, as a session said it; where none did, as an account of the first few servers the bot is in.
    A channel whose messages do not fit is said in its one line, which ends `none of them here`, and channels noted past those read are named by their ids (`Written in too, and not read for this wake: ...`) and noted no more: the next message there notes one again.
  - **It wakes where a person wrote any of what is new, and waits where all of it was written through an app** (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)).
    Every agent account writes as an app's bot does, so what agent accounts say among themselves in a channel wakes none of them; neither does what a webhook posts.
  - **Nothing is said twice.**
    Once the console took the wake, the source keeps for each channel the id of the latest message it read (`brought:<channel>`), so that the next wake of a message there carries, as what was said before it, only what was written since; and each message it carried (`carried:<message>`).
    The channel is noted no more, unless something was noted there while it was read.
    A wake the console did not take leaves everything noted for the next interval.
  - **What cannot be read.**
    A channel Discord refuses the bot is named in the wake by the source's short name of why (`Written in too, and refused to your bot by Discord: 700000000000000001 (missing_access)`), in a wake of its own that waits where nothing else is handed over, and said in a line of the runner's.
    The source keeps the name under the channel (`refused:<channel>`), and the channel is noted no more until something is written there again: it is then read again, and said again only where Discord answers otherwise, or refuses again after a read that it answered.
    An answer in which nothing reads as a message is taken as a refusal (`unreadable`).
    A channel whose read came to nothing for now stays noted: no answer in time, a limit, whichever Discord names and however long it asks to be left alone, a failure of Discord's own, and a token Discord takes no more, which the account may replace.
    The source reads with the token it listens with, so nothing here is the counterpart of what Slack's source says where the member's token is missing.
  - **How it stands** is said to the runner each time the source looks, and once it gathered ([Wake sources](wake-sources.md)): how many channels wait, how many Discord refused, and when it last gathered or began to; that it reads, for as long as it holds the calls of a token.
  - **A restart loses nothing that was noted.**
    The notes and the moment of the last hand-over are among what the source keeps from one runner to the next, and are never let go for the latest names a busy hour brings.
