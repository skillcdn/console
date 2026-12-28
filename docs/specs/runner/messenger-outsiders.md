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
  | Someone outside the console | gathered: counted, and handed over at an interval |
  | A writer the console can say nothing of | wakes at once, as before |

  The account's own word of a writer comes before every row but the first ([ADR-0355](../../adr/messenger.md), "The account's word of a writer" below).
  A message whose wake would wait anyway ([ADR-0214](../../adr/decisions-and-notifications.md)), said to others in a thread the account follows, waits as before and is counted nowhere, unless the account said `--gathered` or `--off` of its writer.
- **What a read finds is taken message by message.**
  After a while in which nothing listened ([Wake sources](wake-sources.md), "One wake a place"), and where a gathering's read finds what was said to the account, each message a wake is owed still is taken by its writer, the oldest first, as an event of it would have been.
  An outsider's is counted and held for the hand-over, every one, or left by the account's word; the latest of the others is the place's one wake, whoever wrote last there.
  Several of an outsider's that would each have woken at once are that one wake, and count once.
  The runner's line of the read says what became of them after its wakes: `..., 1 wake raised, 5 messages gathered by who wrote, for the hand-over`, or `..., 1 message left by the account's word of who wrote`.
- **Who a writer is.**
  The console is asked first, as for a wake's own line ([ADR-0164](../../adr/messenger.md)), once for both, and within one wait of five seconds: a supervisor, a member, nobody it knows, or nothing.
  It says nothing where no plugin told it whose the accounts of that workspace or server are, or where it did not answer: such a writer wakes at once, so a workspace that says nothing of its messenger's accounts is woken as it was.
  What was said of a writer is gone by for ten minutes, and what could not be said for one.
  - **At Slack**, of an account the console knows nobody for: one of another workspace than the member's own is outside; one of its own is asked of Slack (`users.info`, with the member's token and the scope `users:read`), and is outside where Slack says a guest of one channel or of several, or an account of another organization (`is_restricted`, `is_ultra_restricted`, `is_stranger`).
    Where Slack does not say, the store keeping no token, the token no such scope or the answer not read, the writer is taken as a full member, asked again a minute on, and the runner writes one line a reason: `the slack wake source could not ask whether a member is a guest of the workspace (missing_scope): it takes each as a full member until the account's token reads users.info`.
    An app that posts in nobody's name is a writer the console can say nothing of.
  - **At Discord**, whoever the console knows nobody for is outside: a server has no guests, and a bot is written by anyone who shares a server with it.
    A webhook's post, and a message with no author, wake as before.
- **A conversation the account answers in is live.**
  For an hour after the account's last word in a place, what an outsider writes there wakes it at once: a direct or a group conversation, a thread, and at Slack the thread a channel's message would begin.
  The hour is counted from the account's own word, so a writer does not keep it open alone; it is kept under `out:o:<place>` and holds over a runner started again.
- **The bounds.**
  One outsider causes at most twenty wakes at once within an hour, and outsiders altogether a hundred within a day, the day counted in UTC; past either, what they write is gathered again, and members wake as ever.
  A hundred is about four an hour around the clock, or five conversations of twenty exchanges each; the hand-overs are bounded by the interval, forty-eight a day at thirty minutes.
  Both and the interval are the desk's (`gather.outsiders` of [`runner.json`](runner-json.md)): they are cost, which is its manager's.

## The account's word of a writer

- **An account says how it takes a writer** ([ADR-0355](../../adr/messenger.md)), with `console agent hear <source>:<account>` ([agent-signals.md](../cli/agent-signals.md)), the account as a wake names who wrote:

  | Word | What the writer says to the account |
  |---|---|
  | none (`--default`) | is taken by the table above |
  | `--now` | wakes it at once, an outsider's too, within the bounds |
  | `--gathered` | is handed over gathered, a member's too |
  | `--off` | is neither: counted, by writer, and no word of it kept or carried |

  The console keeps the words with where the account listens, and the runner reads them again when the heartbeat's `listens` moved, as it does the places.
  No word holds against a supervisor of the account.
  A writer left with `--off` is told nothing; the next hand-over says how many messages were left since the last, and `console agent hear` whose.

## A wake at once of an outsider's

- **It waits for its writer to be done, and breaks into no turn** ([ADR-0356](../../adr/decisions-and-notifications.md)).
  The wake is raised once nothing more was written in that place for fifteen seconds, sixty after the first at the most, and carries the latest message with what was said before it: a burst is one wake.
  While a turn is under way (`WakeHost.atWork`) it waits for the turn's end besides, ten minutes at the most.
  A member's message waits for neither.

## The hand-over

- **What is gathered is handed over in one wake at an interval of its own.**
  Once a minute the source looks whether the interval has passed since it last handed over (`out:handed`): thirty minutes, or what `gather.outsiders.every` names, never less than fifteen.
  The wake's key is `<source>:outside`, and it begins a turn.
  Its first line says how many messages of how many writers, that none of them woke the account, that an answer makes a place live for an hour, and the command that takes a writer otherwise.
  Then a line a place, direct conversations first: who wrote, how many messages, in which place, when the first came, and the command that reads there (`console agent messages <source>:<place>`).
  Under it the beginning of the first message and of the latest two, three hundred characters each at the most, each with how long ago it came and its id; a longer one says how long it is.
  The words are taken as a wake carries a message among others: without a character the console takes in no text, and with a mark for a file, a sticker and what hangs under the message (`[a message passed on, not carried in this wake]`).
  What does not fit in a wake is counted in a last line (`And 12 messages more, not named here`).
  A thousand messages of one writer in one place are one wake of under two thousand characters.
- **A hand-over the console refuses as it is written is never sent again as it is.**
  Where the console answers that the wake is not valid (a status of 400, 413 or 422: never an outage, and never a wake too many within the hour), the same goes up once more as counts and places alone, its first line saying `The console took no wake with their words: they are here without them, to read where each line says.`
  What it held is let go whether the console takes that or refuses it too, and the runner writes a line each time: one message never stands in front of the others.
  While the console is not there, everything waits as it stands, words and all.
- **In a turn it is raised waiting.**
  A hand-over that falls due while a turn is under way is raised as a wake that waits ([ADR-0214](../../adr/decisions-and-notifications.md)): it is read with whatever wakes the account next, and costs no turn.
  The source looks a minute on, and then at every look, whether it is still held (`WakeHost.holds`); where it is and no turn is under way, a wake of one line brings it (`Gathered from Slack while you were at work: ...`).
- **What ends the wait of a place.**
  A member's wake in the same place carries what was said before it, so what waits there is let go; the account's own word there lets it go too.
- **What is kept.**
  Counts, ids and moments under names that begin `out:`, among what the source keeps: the day's counts, a line a writer and a line a writer's place, the latest hundred and fifty of each.
  No word of a message is kept: the beginnings a hand-over carries are held in memory, so a runner started again hands over the counts and where to read.
  A message a messenger sends twice is counted once.

## What is kept of a writer, and its removal

Of someone outside, the console keeps what a wake carries, in the account's record of signals and in its transcript: the id their messenger gives them, the conversation, when each message came, and the beginning of what they wrote, with the names of files and no file.
Beside it are the account's word of the writer and, for a day, their id among the three who wrote most.
An administrator removes all of it by that id, `console person erase --writer <source>:<account> --for-good` ([Erasing a member](../rest/erasing-a-member.md), "`POST /api/v1/outsiders/erase`"), which says what goes, what stays and what the console does not reach.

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
