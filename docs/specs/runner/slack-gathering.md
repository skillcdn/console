# What the `slack` wake source gathers

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).

- **What wakes nobody is gathered, and handed over at an interval** ([ADR-0216](../../adr/messenger.md)).
  What is said to the account by someone outside the console is gathered apart from this, by who wrote and at an interval of its own ([What people outside the console write](messenger-outsiders.md)).
  A message written in a conversation the member is in, in the conversation itself, outside any thread or sent to it too, that wakes nobody by the rules of [the source](slack.md#which-slack-messages-wake-the-agent) is noted by its conversation:
  the source keeps the moment of the oldest such message since it last handed the conversation over, whichever was noted first (`fresh:<conversation>`, among what it keeps, and with `gathered` never let go for the latest two thousand names, which a busy hour's wakes would otherwise do before the interval), and reads nothing for it.
  Not a message of a direct conversation, which wakes; not the member's own; not a reply in a thread the account does not follow, whose thread's first message says how many replies stand under it; and not in a conversation the account left out by its word (`console agent listen slack:C0123ABCD --off`).
  A conversation the account says it follows ([ADR-0323](../../adr/messenger.md)) is gathered as every other the member is in: at Slack that word only puts back one that was left out, and the source reads nothing else in it.
  - **The interval.**
    Once a minute the source looks whether the interval has passed since it last did (`gathered`, among what it keeps): sixty minutes, or what `gather.every` of the account's settings names, never less than fifteen.
    It counts on from that moment whether or not anything is handed over, so that what is written next waits for the time after, and no message is a wake of its own.
    A source that listens for the first time hands nothing over until an interval has passed, and a moment kept that is still to come, of a clock set back say, is counted from now.
  - **The read.**
    The source then reads each noted conversation with the member's own token (`conversations.history`, fifty messages), the twelve noted first, all of them within the five seconds a wake has for what it reads: from the last message a wake brought the agent from there where its present conversation holds one, and from the oldest message noted otherwise.
    Where nothing was brought from there and a read after a gap is not over, it is read from the beginning of that gap, if that is earlier: the hand-over brings the agent past what the gap holds, and that read then notes none of it.
    A conversation in which a read after a gap still owes a place its wake ([ADR-0325](../../adr/messenger.md)) is not read while a connection stands, and its note stays.
    With none standing no pass of that read begins, so the conversation is read, and what was said to the agent there is raised as below: the read that goes on later finds it woken.
    What a read answers that was said to the agent, a mention no event came of say, is no news: it is left out, and raised as a message of a gap is, one wake a place with the line that says it comes late, before the news.
    What was written while the account was not in the channel is news, whatever it says.
    A message written less than a minute before, by the messenger's clock where an answer of its said it, carries no such line: it reaches the agent as soon as a wake of its event might, which a gathering that reads while the event is on its way raises in its place.
    The wake is for the latest such message there that is owed one: not one that woke already, nor one whose wake is on its way from the socket, so that an earlier one nothing woke for is lost behind neither.
    Where the console does not take that wake, nothing is handed over and every note stays.
    Where the wake's own read of what was said before it fails for now, it is not raised that time, and its conversation alone is not handed over: the others are.
    Either way the source holds what it judged said to the agent in that place, in memory: the messages, the latest twenty, and the moments of two hundred, for two hundred places at the most.
    The next hand-over raises it from what is held, whether or not a read finds it then and whether or not its conversation is read at all: a wake of the conversation meanwhile, from the socket or of another place of it, brings the agent past the message, and the next read begins after it.
    One wake a place, for the latest there that is owed one still, a later message a read found there among them, with the others marked or counted in it; and nothing for one that woke meanwhile, one whose wake is on its way, or one written before the account's own later word there.
    A wake held back for its read is not held back a second time: where the read answers then, the wake carries what was said before it, and where it fails again, the line that says what could not be read and how many of those messages were said to the agent.
    A reply is judged by since when the account follows its thread ([The `slack` wake source](slack.md)): one written before that was said to nobody, and is handed over as news.
    The account's own reply in a thread does not stand in a channel's history, which is what a gather reads: the source remembers when the account last wrote in a place as it hears that on the socket, the latest two hundred places, and lets go of what was said to the account there before it, as before a message of its own that a read finds.
    It is held for as long as the runner goes, whatever becomes of the socket between two hand-overs.
    A runner started again holds none of this: where the conversation's mark moved meanwhile, a message held back is not found again, and reaches the agent as what was said before the next message there.
    Left out of what was read are the member's own messages, told by the member an event of this run named or, where none did, by whose the token is (`auth.test`), and every message a wake carried already.
    Where neither says whose the token is, what was said to the account is not told from the rest and stays in what is handed over, and the wake's first line claims nothing of names:
    it says `what was said to you by name not told apart from the rest this time. Read it, and answer where it was said to you or your word is needed` in place of `none of which woke you. It is news: read it, and answer only where your word is needed`.
  - **The wake** is one for all of it, under the key `slack:gathered`, which names no place:

    ```
    # Gathered from Slack: what was written in conversations you are a member of since you were last handed them, none of which woke you. It is news: read it, and answer only where your word is needed, in the message's thread: console agent say slack:<conversation>:<message> --seen <message>
    # In the channel C0123ABCD, 7 messages since the last a wake brought you from there, 3 of them here, a person's taken before an app's, the oldest first. Read there: console agent messages slack:C0123ABCD --limit 7
    # 42 minutes ago, from the member U0123ABCD (@kim in the console, a supervisor of yours: your manager), the message 1762800000.000100, with 2 replies under it
    > Shipping at noon.
    ```

    A conversation begins with a line of the source's own: what it is, a channel, an externally shared channel, a group conversation, or a conversation where no event of this run said which; how many messages were written there, `and more before them` where the read did not reach the first; and the command that reads it.
    The command carries `--limit` where more than the five it reads of itself were written, a hundred at the most.
    Then three messages at the most, a person's before an app's and of either the latest, the oldest first, each behind a line that says how long ago it was written by the messenger's clock, as a late wake says it, by whom as a wake says who wrote, under which moment, how many replies stand under it where the messenger says, and where its words were cut, after four hundred characters.
    The conversation's line says which they are: `the latest 3 of them here`, or `3 of them here, a person's taken before an app's` where a later one of an app was left out for a person's.
    What hangs under a message is marked in its words and not carried.
    The conversations a person wrote in stand first.
    The wake stays within the text a signal carries: whole for as many conversations as fit, in that order, and for each of the others its one line, which ends `none of them here`.
    Conversations noted past the twelve are named by their ids, twenty at the most (`Written in too, and not read for this wake: ...`), and noted no more: the next message there notes one again.
    Past the twenty it names, the line counts the others (`and 8 more, left for the next`), and those stay noted: a conversation neither read nor named waits for the next interval, where it is among the first read.
  - **It wakes where a person wrote any of what is new, and waits where all of it was written through an app** (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)), an agent account's messages among those, which arrive as an app's do, or by the messenger's own Slackbot (`USLACKBOT`), a reminder say.
  - **Nothing is said twice.**
    Once the console took the wake, the source keeps for each conversation the moment of the latest message it read, under the name a wake of a message keeps it by, so that the next wake of a message there carries, as what was said before it, only what was written since;
    and each message it carried, as a wake of a message keeps what it carried, so that a reply that wakes the agent in the thread one of them began does not carry it again from the thread's beginning.
    The conversation is noted no more, unless something was noted there while it was read and after what was read: it then waits on from the first such message, not the latest.
    A note with nothing after what was read, of a message deleted before the read say, is let go and read for no more, unless it was made while that read was under way.
    A wake the console did not take leaves everything noted for the next interval.
  - **What cannot be read.**
    Where the account keeps no `slack.user_token`, nothing is gathered: the notes are let go, and the first time a line of the runner's says so, and so does a wake that waits, for the agent is the one to keep the token (`Nothing is gathered from Slack for you: your store keeps no slack.user_token, ...`);
    said once, by a moment the source keeps (`tokenless`), which it lets go once the token is kept, so that it is said again where the token goes again.
    A conversation the messenger refuses to the token is named in the wake with the messenger's own word (`Written in too, and refused to this account's token by the messenger: C0123ABCD (missing_scope)`), in a wake of its own that waits where nothing else is handed over, and said in a line of the runner's;
    the source keeps the word under the conversation (`refused:<conversation>`), and it is noted no more until something is written there again, then read again and said again only where the messenger answers with another word, or refuses again after a read that it answered.
    One the messenger refuses stays noted until the console took the wake that says so.
    One whose read failed for now, no answer in time or a limit on requests, stays noted.
    So does one the messenger answers an error of its own for (`internal_error`, `fatal_error`, `service_unavailable`, `request_timeout`), for three hand-overs: at the fourth in a row it is said once, as a refused one is and under the same name kept,
    in a line of its own (`Written in too, and not read, the messenger having answered an error of its own there 4 times in a row: C0123ABCD (internal_error). Read one: console agent messages slack:<conversation> --limit 20`).
    The hand-overs are counted in memory, across a socket that breaks, so only a runner started again counts anew.
    Its note stays: it is read on at every hand-over, after the others and in no other's place, with nothing said of it whichever of those errors it answers, until a read of it is answered.
    Then what was written there since is handed over whole, and a later spell is said anew, at its fourth hand-over.
    Past what one hand-over reads it waits, and is not named among those written in too; of several such, the one read longest ago is read first.
    How the gathering stands ([The heartbeat](the-heartbeat.md)) counts it with those refused, and not among those that wait.
    A conversation the account left out by its word is in neither count, whatever is kept of it.
    Where the account leaves the conversation out, or keeps no token to read it with, the word kept for it goes with the note.
    A refusal after a spell that was said is said as a refusal, and lets the note go; and a spell after a refusal that was said is said as one.
    Where no read was answered at all, nothing is raised and every note stays, however many conversations wait and whether or not some would only have been named.
  - **A restart loses nothing that was noted.**
    The notes and the moment of the last hand-over are among what the source keeps from one runner to the next, so a runner started after the interval passed hands over within a minute.
    What was written while nothing listened is read once the source listens again ([ADR-0325](../../adr/messenger.md), [What was written at Slack while nothing listened](slack.md#what-was-written-at-slack-while-nothing-listened)): what wakes nobody of it is noted by its conversation as an event of it is, and handed over at the interval.
    While a pass of that read is under way, or about to begin at a runner's start, nothing is handed over, fifteen minutes at the most: the two read with one token against one limit on requests.
    The look after the pass hands over, and the interval is counted from that look.
