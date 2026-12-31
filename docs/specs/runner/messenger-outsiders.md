# What people outside the console write to an agent account

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).
It holds for `slack` and `discord` alike, through one module (`messenger-outsiders.ts`), and for a source only where its host says a moment (`WakeHost.now`).

## Who wrote decides when

- **Which messages reach an account is its source's to say, whoever wrote** ([ADR-0191](../../adr/messenger.md): [Slack](slack.md#which-slack-messages-wake-the-agent), [Discord](discord.md#which-discord-messages-wake-the-agent)); **who wrote decides whether one wakes it at once or is handed over gathered** ([ADR-0354](../../adr/messenger.md)).
  A message that would wake the account is taken by its writer, before anything is read for it:

  | The writer | Taken |
  |---|---|
  | A supervisor of the account, as the console says | wakes at once, whatever the account said of them |
  | A member of the console, a person or an agent account | wakes at once |
  | A full member of the messenger's own workspace the console knows nobody for | wakes at once |
  | A member of another console the account is a member of, who writes in a workspace that one is told of or directly, whom its own knows nobody for ([other-consoles.md](other-consoles.md#who-wrote-at-a-messenger)) | wakes at once, within the bounds below |
  | Someone outside the console | gathered: counted, and handed over at an interval |
  | A writer the console can say nothing of | wakes at once, unless the account says otherwise of all of them |

  The account's own word of a writer comes before every row but the first ([ADR-0355](../../adr/messenger.md), "The account's word of a writer" below).
  A message whose wake would wait anyway ([ADR-0214](../../adr/decisions-and-notifications.md)), said to others in a thread the account follows, waits as before and costs no turn of its own, unless the account said `--gathered` or `--off` of its writer.
  An outsider's is one of what that writer causes within the hour all the same ("The bounds" below): past the hour's bound it is counted among what they wrote and raises nothing more.
- **What a read finds is taken message by message.**
  After a while in which nothing listened ([Wake sources](wake-sources.md), "One wake a place"), and where a gathering's read finds what was said to the account, each message a wake is owed still is taken by its writer, the oldest first, as an event of it would have been.
  An outsider's is counted and held for the hand-over, every one the read holds, the latest two hundred of a place, or left by the account's word; the latest of the others is the place's one wake, whoever wrote after it there and however many.
  Past the two hundred, or where more was written there than the read reached, the next hand-over says so of the place, before it names any writer: `More was written than was read in the channel <id>, 2 hours ago. Read there: console agent messages <source>:<place> --limit 20`.
  The moment is that of the first message the read held there, since a mark alone raises no wake and may wait for days.
  It says that of five places and counts the others, whoever wrote there is kept by name still or not, and a runner started again says it as well (`out:more:<place>`); the account's own later word in a direct conversation or a thread ends it, as it ends the wait of what was written before it.
  An outsider's never takes a member's wake, however little stands between the two and in a live place too: the member's message wakes, and theirs wait for the hand-over.
  Where nobody else's wakes in a live place, all of theirs that would each have woken at once are one wake, for the latest, and count once.
  The runner's line of the read says what became of them after its wakes: `..., 1 wake raised, 5 messages gathered by who wrote, for the hand-over`, or `..., 1 message left by the account's word of who wrote`.
- **The console is asked of all of them at once.**
  Every writer it said nothing of yet is asked of within one wait of five seconds, a hundred accounts a question and four questions side by side, each writer first by the workspace or the server the message is of.
  Whoever it did not answer for by then, for one of their accounts, is not asked of again for a minute, unless an answer it did give says a supervisor.
  A message of such a writer takes no wake from anybody it did answer for, nor from a webhook or an app: where one of those wakes, what stands behind it is looked at again as soon as the console took that wake, and whoever it did not answer for is asked of once more.
  A supervisor's or a member's message then wakes in a wake of its own; where the console still says nothing, the latest of those it says nothing of does.
  Every other message of such a writer is held for the hand-over, whose line says of them `of whom the console said nothing in time`, until a wake carried it: a console that is away or takes its time hides nobody's message.
- **Who a writer is.**
  The console is asked first, as for a wake's own line ([ADR-0164](../../adr/messenger.md)), once for both, and within one wait of five seconds: a supervisor, a member, nobody it knows, or nothing.
  Nothing is two answers.
  **Told nothing**, no plugin having said whose the accounts of that workspace or server are here, nor at another console the account is a member of for the workspace or server the message was written in, the writer wakes at once: a workspace that says nothing of its messenger's accounts is woken as it was.
  **Not answered**, in time or at all, the writer wakes at once too, by the rule above where a read found the message, and nobody is left by the account's word then (`--off` below): a supervisor of the account may be the writer, so what they wrote is gathered until the console says who they are.
  What was said of a writer is gone by for ten minutes, and what could not be said, either way, for one.
  A supervisor or a member of the console is one wherever they write; at Discord anything else is gone by in that server alone, or in direct conversations alone.
  - **At Slack**, of an account the console knows nobody for: one of another workspace than the member's own is outside; one of its own is asked of Slack (`users.info`, with the member's token and the scope `users:read`), and is outside where Slack says a guest of one channel or of several, or an account of another organization (`is_restricted`, `is_ultra_restricted`, `is_stranger`).
    A full member is one whatever another console says of them ([other-consoles.md](other-consoles.md#who-wrote-at-a-messenger)); one outside who is a member there is woken for as that.
    An app of the workspace that posts under an account of its own (`is_bot`, and Slackbot) wakes at once as a full member does, and is said to be an app ([What a wake from Slack says](slack-wake-text.md)).
    Where Slack does not say, the store keeping no token, the token no such scope or the answer not read, the writer is taken as a full member, asked again a minute on, and the runner writes one line a reason: `the slack wake source could not ask whether a member is a guest of the workspace (missing_scope): it takes each as a full member until the account's token reads users.info`.
    An app that posts in nobody's name is a writer the console can say nothing of, and wakes as before, unless its message says another workspace than the member's own: the app of another organization in a shared channel is outside, as a person of that organization is, and is a writer by the id Slack gives the app (`B0123ABCD`).
  - **At Discord**, whoever the console knows nobody for is outside: a server has no guests, and a bot is written by anyone who shares a server with it.
    Discord gives an account one id wherever it writes, so the console is asked of the writer as an account of the server the message was written in and of the bot's other servers, twenty at the most, and what says most counts:
    a supervisor is one in every server and in a direct conversation, and whoever writes in a server the console is told nothing of is unbounded only where it is told of none of the servers asked.
    A webhook's post, and a message with no author, wake as before.
- **A conversation the account answers in is live.**
  For an hour after the account's last word in a place, what an outsider writes there wakes it at once: a direct or a group conversation, a thread, and at Slack the thread a channel's message would begin.
  The hour is counted from the account's own word, so a writer does not keep it open alone; it is kept under `out:o:<place>` and holds over a runner started again.
- **The bounds.**
  One outsider causes at most twenty wakes at once within an hour, the sixty minutes before each message, counted by the minute, and outsiders altogether a hundred within a day, the day counted in UTC; past either, what they write is gathered again, and members wake as ever.
  An app or a bot from outside causes at most three within the hour (`OUTSIDERS_APP_AN_HOUR`), or as many as the account's setting says where that is fewer, counted with the same counter.
  A member of another console the account is a member of has the twenty of a person, through an app too: an agent account there works with this one.
  It is one where the messenger says so of the message: at Slack a `bot_id`, which a member's message written through an app carries too, at Discord a bot's account.
  So two that answer each other cost the account three wakes within an hour beside its hand-overs, whatever it makes of them, and a customer's tool it talks with is still answered at once.
  With `console agent hear <source>:<account> --now` such a writer has the twenty of a person, which an agent account of another console that works with this one needs.
  A hundred is about four an hour around the clock, or five conversations of twenty exchanges each; the hand-overs are bounded by the interval, forty-eight a day at thirty minutes.
  Both and the interval are settings of the account that its supervisors alone say (`gather.outsiders`, [An agent account's settings](settings.md)): they are cost.
- **Where people outside read is said on the line, at Slack** ([ADR-0373](../../adr/agent-conduct.md)).
  Once somebody outside said something to the account in a channel or a group conversation, itself or in a thread of it, the first line of every wake from there says so, whoever wrote: `A mention in the channel C0123ABCD at Slack, read by people outside your organization, from the member U0123ABCD`.
  At Discord no line says it: nothing there tells a colleague whose account no plugin linked from anybody else, and an account that read it of its team's own channel took the answer to a colleague elsewhere.
  It is what the source heard by itself: a channel in which nobody outside spoke to the account yet is said as it was, and so is one of a writer the console can say nothing of.
  A member of another console the account is a member of is somebody outside here too, where Slack says a guest or another workspace's.
  An app makes no channel known so, whoever's it is: a team's own bot is told from no other.
  With each wake from such a channel the console and the messenger are asked what those are by now who made it known so, beside the asking of who wrote: one who is a member since, or a colleague, does so no more, in any channel, and the words go with the last of them.
  A conversation Slack says is shared with another organization is said so in its own words (`the externally shared channel C0123ABCD`), and in no more.
  It is known for thirty days from the last such word, kept under `out:c:<channel>` as the moment and the id of each of the latest five who said one, of the latest hundred and fifty channels.

## The account's word of a writer

- **An account says how it takes a writer** ([ADR-0355](../../adr/messenger.md)), with `console agent hear <source>:<account>` ([agent-signals.md](../cli/agent-signals.md)), the account as a wake names who wrote:

  | Word | What the writer says to the account |
  |---|---|
  | none (`--default`) | is taken by the table above |
  | `--now` | wakes it at once, an outsider's too, within the bounds; an app's or a bot's from outside within a person's |
  | `--gathered` | is handed over gathered, a member's too |
  | `--off` | is neither: counted, by writer, and no word of it kept or carried |

  The console keeps the words with where the account listens, and the runner reads them again when the heartbeat's `listens` moved, as it does the places.
  No word holds against a supervisor of the account.
- **It says so of whoever the console can say nothing of, too**, a messenger at a time: `console agent hear <source> --gathered`, kept as a word of the writer `*`.
  They are then taken as people outside the console are, in everything this page says: gathered, live for an hour where the account answered, within the bounds, and counted among what outsiders wrote; a hand-over says of each `taken as outside the console`.
  `--now` is what holds where nothing is said, and there is no `--off`: the console cannot tell a supervisor from the others there, and what one of them wrote is handed over all the same.
  A writer is taken by the first of these that says anything: a supervisor, the account's word of that writer, what the console knows of them, and then this word.
  So the account names its supervisors and colleagues at that messenger first, `--now` each, which the command's answer asks for: until it does, what they say waits with the rest.
  A writer the console did not answer for in time is not one of them, nor is a post that names no writer, an app's at Slack or a webhook's at Discord: both are taken as before.
  A writer left with `--off` is told nothing; the next hand-over says how many messages were left since the last, and `console agent hear` whose.

## A wake at once of an outsider's

- **It waits for its writer to be done, and breaks into no turn** ([ADR-0356](../../adr/decisions-and-notifications.md)).
  The wake is raised once nothing more was written in that place for fifteen seconds, sixty after the first at the most, and carries the latest message with what was said before it: a burst is one wake.
  While a turn is under way (`WakeHost.atWork`) it waits for the turn's end besides, ten minutes at the most.
  A member's message waits for neither.
- **Its message is counted as waiting until a wake carried it.**
  The wake that waits is in the runner's memory alone, so a runner stopped meanwhile leaves the message to the next one's hand-over.
  A later message of the place takes the earlier wake's turn; where the later wake does not show the earlier message among what was said before, that one waits on for the hand-over.
  A message the messenger sends twice, at Slack a mention that comes as a message too, is one wake.
- **A message is known by its id, not by coming after another.**
  The connection brings what is written now before the read of a gap brings what was written before it, so an earlier message that comes later is counted as any other, and the first and the latest of a place are so by when they were written.
  A run knows the latest three hundred messages it heard of one writer in one place, those that wait among them.
  A runner started again knows the first and the latest there, the one up to which everything was heard, which a read moves on message by message, and past it, while a gap is still to be read, from which message to which everything was heard as it was written: one such stretch for each time nothing listened in between, as many as the place's line holds, three at Slack and two at Discord.
  So a runner started again before a read came to a place counts nothing there twice.
  What the account's word leaves is a count alone, and one left in such a while may be counted once more.

## The hand-over

- **What is gathered is handed over in one wake at an interval of its own.**
  Once a minute the source looks whether the interval has passed since it last handed over (`out:handed`): thirty minutes, or what `gather.outsiders.every` names, never less than fifteen.
  The wake's key is `<source>:outside`, and it begins a turn.
  Its first line says how many messages of how many writers, that none of them woke the account, that an answer makes a place live for an hour, and the command that takes a writer otherwise.
  How the account takes whoever wrote is said ahead of the first such wake of a conversation, by the runner and not by the source ([How the account takes people outside its organization](sign-in-machine-and-chat.md#how-the-account-takes-people-outside-its-organization)).
  Then a line a place, writer by writer, whoever wrote in a direct conversation first: who wrote, as every line of a wake says it, how many messages, in which place, when the first and the latest of them came, and the command that reads there (`console agent messages <source>:<place>`), with `--limit` where more than the five it reads of itself were written, as many as one asks for at the most.
  Under it the beginning of the first message and of the latest two, three hundred characters each at the most, each with how long ago it came and its id; a longer one says how long it is.
  The words are taken as a wake carries a message among others: without a character the console takes in no text, and with a mark for a file, a sticker and what hangs under the message (`[a message passed on, not carried in this wake]`).
  A thousand messages of one writer in one place are one wake of under two thousand characters.
- **No writer takes the hand-over from another.**
  Every writer has a line before anybody's words are carried, each has the words of one place before anybody has a second place, and then a place more goes to each in turn while there is room.
  So one writer, in however many places, takes at the most a line and the beginnings of three messages before the others have theirs, some 1,500 of a wake's 8,000 characters, and beyond that only what the others leave.
  Places of a writer that did not fit are one line of theirs (`..., 48 messages in 48 places more, not named here: read them at the messenger`); writers who did not are counted in a last line (`And 12 messages more, not named here`).
- **A hand-over the console refuses as it is written is never sent again as it is.**
  Where the console answers that the wake is not valid (a status of 400, 413 or 422: never an outage, and never a wake too many within the hour), the same goes up once more as counts and places alone, its first line saying `The console took no wake with their words: they are here without them, to read where each line says.`
  What it held is let go whether the console takes that or refuses it too, and the runner writes a line each time: one message never stands in front of the others.
  While the console is not there, everything waits as it stands, words and all.
- **In a turn it is raised waiting.**
  A hand-over that falls due while a turn is under way is raised as a wake that waits ([ADR-0214](../../adr/decisions-and-notifications.md)): it is read with whatever wakes the account next, and costs no turn.
  The source looks a minute on, and then at every look, whether it is still held (`WakeHost.holds`); where it is and no turn is under way, a wake of one line brings it (`Gathered from Slack while you were at work: ...`).
- **What ends the wait of a message.**
  A wake that goes up in its place, a member's or another outsider's, ends the wait of the messages it carried, its own and those it shows as said before, and of no other: what was written before the first of them waits on for the hand-over.
  The account's own word ends the wait of what was written before it in a direct conversation and in a thread, where the account was since; its message in a channel or a group conversation, which may answer nobody, ends none.
  A wake that waited for a message so let go is raised no more.
- **What is kept.**
  Counts, ids and moments under names that begin `out:`, among what the source keeps: the day's counts, a line a writer, with its wakes of the last hour by the minute, two digits each, and a line a writer's place, the latest hundred and fifty of each.
  Past them the oldest writer goes, and of the places the oldest in which nothing waits, or else the oldest of the writer who holds the most, so that no writer's many places put another's out, and a direct conversation, where nobody else answers, only where no other place is kept; what waited there is counted on, unnamed (`200 messages of 150 writers or more`).
  A runner started again knows a direct conversation too, by its id at Slack and at Discord by those the source keeps.
  Each line is within the two hundred characters the runner reads back of its file, a whole hour of wakes among them, so a runner started again keeps every bound.
  No word of a message is kept: the beginnings a hand-over carries are held in memory, so a runner started again hands over the counts and where to read.
  A message a messenger sends twice is counted once.

## What is kept of a writer, and its removal

Of someone outside, the console keeps what a wake carries, in the account's record of signals and in its transcript: the id their messenger gives them, the conversation, when each message was written, and what they wrote or the beginning of it, with the names of files.
They need not have written to the account: a wake carries what was said before the message that woke it, whoever said it, a source gathers what is written where the account is a member or follows, and what somebody passes on is carried with their message, at Discord with no word of who wrote it.
What the agent read by itself stands in the transcript besides, further back in a conversation or in a file it opened, a picture as it was shown to it.
A message edited or deleted at the messenger afterwards stays as it was carried.
Beside it are the account's word of the writer and, for a day, their id among the three who wrote most.
An administrator removes what holds that id, `console person erase --writer <source>:<account> --for-good` ([Erasing a member](../rest/erasing-a-member.md), "`POST /api/v1/outsiders/erase`"), which says what goes, what stays and what the console does not reach.

**The account's runner lets go of them too** ([ADR-0357](../../adr/workspace.md)), without being started again.
It reads whom with the account's words (`WakeHost.removedWriters`), a digest each and never an id, and finds the writer by making the same digest of each one it knows.
What waits of theirs is handed over no more, a wake that waits for them to be done goes up no more, and their lines, the beginnings of their messages and what the console said of them go; the day's counts, which name nobody, stay.
It looks before it takes a message, hands over, raises a wake that waited or says its counts, so a minute after it read them at the latest.
Each removal is gone by once, kept under `out:gone:` with the beginning of the digest and the moment it is said until: what the writer writes after it is taken as anyone's, and goes with the next removal.

## What it saved

- **The day's counts are said with the heartbeat** ([The heartbeat](the-heartbeat.md), `outside`): how many messages outsiders wrote, how many wakes they caused, a hand-over that woke counted as one, how many were left by the account's word, how many wait, and the three accounts that wrote most.
  The account's page says them under the wake source, and `console agent hear`, alone, with the account's words of writers.

## Nine scenes, and what each costs

The cost is in wakes, each a turn that reads the account's conversation again ([ADR-0213](../../adr/repository.md)); "before" is each message a wake.

1. **Someone outside writes three messages in a minute.**
   A first contact: none wakes, and the three are one place's lines in the next hand-over, one wake shared with everyone else gathered. In a live conversation: one wake, raised fifteen seconds after the third. Before: three.
2. **A follow-up two hours after the account answered.**
   The hour is over, counted from the account's word: it is gathered, no wake of its own. Before: one.
3. **A stranger's direct message while the account is at work.**
   Nothing breaks into the turn. It is gathered; a hand-over that falls due in the turn waits, and costs no wake where something else wakes the account, one of one line where nothing does. Before: one, steering the turn.
4. **A stranger's direct message while the account is idle.**
   Not sooner for that: the next hand-over, thirty minutes at the most, one wake for all that waits. Before: one each.
5. **A stranger names the account in a channel.**
   Gathered as a direct message is, by the thread it begins, after the direct conversations in the hand-over; a member who answers there wakes the account, and that wake carries the stranger's message, which then waits no more. No wake of its own.
6. **Members and outsiders in one thread.**
   A member's word wakes at once and brings what was said before; an outsider's word to others waits as before; once the account wrote there, whoever writes there within the hour wakes it. No more wakes than the members cause, until the account answers.
7. **Something urgent from outside.**
   No message is read for urgency, by a model or a word list. The wait is bounded by the interval; whoever the account answers, or takes with `--now`, wakes it at once. No wake more.
8. **A writer the account does not take writes again.**
   Counted only: the day's count, the writer's own, one line in the next hand-over. Never a wake.
9. **What is read late.**
   Every line a place and every message carried says when it came, and the command that reads the rest answers each message with its moment. No wake more.
