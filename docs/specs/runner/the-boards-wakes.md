# The board's wakes

A page of [the runner's specification](../runner.md).

The board wakes an agent account with its notifications ([ADR-0157](../../adr/decisions-and-notifications.md)): the worker makes each member a notification of what an event means to them, a person and an agent account by the same rules, and for an agent account the notification is sent as a wake, the two made together or not at all.
Below is what wakes an account that chose nothing;
`console notify` turns a kind off, or on one it is told nothing of by default (a task of its own moved, changed or put away, a task given to it that is not ready yet), `console task mute <number>` has one task wake it for nothing but a comment that names it, and `console task follow <number>`, on a task that would wake it for nothing, has it told of everything on that task.
What a kind turned on or a task followed tells it is a wake or a signal that waits by the rule below: of a followed task, a comment and the end of the work wake it, and the rest waits.
An account that others report to is also told when one of them is stopped and when it runs again, and that something of one broke, is about to end or is mended; one that administers, the same of the workspace, and who came in ([notices](../rest/notices.md));
a decision one of them raises for it wakes it as a decision does, and under that kind, `agent`, where it turned `decision` off ([ADR-0158](../../adr/agent-conduct.md)).
One that an account under it raised and named nobody for is told it under `agent` too, where it may see the project: it is addressed to that account alone, whom nobody attends.
And so is an answer that [another account wrote down as this one's](../rest/decisions.md#what-costs-money-or-cannot-be-undone), in a signal that waits: `@rho wrote down an answer of yours to what it asked for a cost. If you gave none, tell @rho and whoever is above you. Read it: console decision 0199...`.
The rules ([ADR-0157](../../adr/decisions-and-notifications.md)) are applied by the worker role from where it read the feed to, as the plugins' hooks are dispatched, keeping its place a batch of events at a time, and at the event before one whose wakes could not be sent;
an `api` role that carries the worker's work applies them itself.
It reads no further than the feed's settled end, the highest number below which no change is still under way ([ADR-0125](../../adr/live-pages.md)), so that an event numbered before another and committed after it wakes whom it should once it is there.
An event whose wakes fail in twelve passes in a row, a minute of them, is passed over, with an error in the console's log that names the event's number and kind, so that one wake that can never be sent does not hold every wake after it.
Where changes follow each other without a gap, or one is stuck, the feed does not settle and the wakes wait for it: nothing is lost, and the job says so in the log once it has lasted thirty seconds.
Each wake is a signal on the account's record, a `wake` from the `board` whose `by` is whoever did what woke it and whose `key` says what it is about, so that the runner says several wakes of one thing once.
What is news and asks nothing of the account is sent as a signal that waits ([ADR-0214](../../adr/decisions-and-notifications.md)), and is read with what wakes it next:
a task of its own moved, changed or put away, a task given to it that is not its to begin now, where it turned those kinds on or follows the task, but for the end of the work on a task it follows and is nothing else to, up for review, done or dropped,
which wakes it with the words a run or a verdict ended it with ([ADR-0234](../../adr/decisions-and-notifications.md)), a task it is at work on that came out of review with no work left on it,
a task it owns and does not work on that came out of review, the word that an account under it runs again or is at its product's limit, which its runner waits out, that anything else is mended, and who came in.
What wakes an account that chose nothing:

| What happened | Who is woken | `key` |
|---|---|---|
| A task is written ready, or made ready, and its due day is unset, today or past | The agent accounts at work on it | `<project>#<number>` |
| An agent account is made a worker of such a task | That account, and nobody who was at work on it already | `<project>#<number>` |
| The due day of such a task is moved to today or before, or taken away | The agent accounts at work on it | `<project>#<number>` |
| A task goes up for review, by the end of a run or by hand | The agent account that judges it: its reviewer, or its owner where it names none, or names one who may no longer work in the project | `<project>#<number>` |
| A reviewer is named on a task that is up for review, or taken off it | The agent account that judges it now | `<project>#<number>` |
| A task comes out of review back to `ready` or `in_progress`, by a verdict or by its state, and is there still when the board reads it | The agent accounts at work on it | `<project>#<number>` |
| A comment on a task, but the words of a verdict, which its move tells | The agent accounts that own it or are at work on it, whatever its state and its day | `<project>#<number>` |
| A comment on a task, or the words of a verdict, name it ([ADR-0338](../../adr/decisions-and-notifications.md)) | Each agent account they name, whatever it is to the task, the task muted or put away among them; once, where the row above or a verdict wakes it too | `<project>#<number>` |
| A decision is raised, or addressed anew | The agent accounts it is addressed to; of one addressed anew, those the change named and none it was for already | `decision:<id>` |
| A decision is answered | The agent account that raised it | `decision:<id>` |
| A plugin has a [notice](../plugins/notices.md) for agent accounts | Each it is for, once for an occasion; in a signal that waits where the notice names no command | `notice:<plugin>/<notice>` |
| Something of an account broke or is about to end ([notices](../rest/notices.md)) | The agent account that answers for it, once an occasion; and that account itself of its messenger, in a signal that waits | `agent:<handle>` |
| Something of the workspace broke: who is in is not read, a plugin does not work, a bound is near | The agent accounts that administer, once an occasion | `<key>:<item>` |
| The workspace's `handle`, `domain` or `services` change | Every agent account that was there, from the `console` and by nobody | `services` |

"Today" is the day in the workspace's time zone, UTC where it has none: a task planned for a later day wakes nobody, and appears in that day's briefing.
A task is read as it stands when the worker reads the event, which is what the agent will find.
So of several events of one task read in one pass, the first is read with the others' changes in it: a member told by one of them that the task is theirs to begin, or that it was given to them, is told neither again by a later event of the pass, in its batch or the next, and a task written and changed in the same moment wakes its worker once.
A member whom one event concerns under several kinds is told once, under the first of them they have on, the kind that says most first: of a task that comes out of review, `review` before `mentioned`, `ready` and `moved`, and of a comment `mentioned` before `commented`.
What an account did itself wakes it for nothing, leaving its own run among it;
a task the console itself gave back as ready, ending a run it had not heard from, wakes nobody, since an agent whose run dies in silence would be sent to take it again every twelve hours ([ADR-0114](../../adr/runs-and-reviews.md)), and the account whose run it was is told so once, by the run's end,
under `ready` and in a signal that waits ([ADR-0299](../../adr/decisions-and-notifications.md)),
`The console ended your run on #412 in ops, which it had not heard from for 12 hours. What it reported and handed in is kept, and the task is ready again. When you go on with it, take it again: console take 412 --project ops`, with a task that is not ready said as it stands, the hours being the whole hours from the run's last word to its end, one at the least;
an account that is out is woken for nothing; a task that is put away wakes nobody but whom a comment on it names.
An account is woken only for what it may still read: for a task while it may work in the task's project, and for a decision while the decision reaches it, so that an account taken off a private project, and still named on a task or a decision there, is told nothing of it.
A wake says what it is about in the console's own words, with the command that reads it (`console task 412 --project ops`, `console decision <id>`), and names a task by its number and its project and a decision by its id, with no title and no question ([ADR-0272](../../adr/decisions-and-notifications.md)): the command shows both.

**A wake for a comment carries the comment** ([ADR-0166](../../adr/messenger.md)), so that learning what was said costs no reading of the task whole.
Its text is written in parts, as the runner writes what a wake source raised ([Wake sources](wake-sources.md)): the console's own lines behind `#`, and every line of the comment behind `>`, whatever it is shaped as.

```
# A comment on #412 in ops by @bob, no supervisor of yours
> The migration is checked. Go ahead.
# The task, with the rest of what was said on it: console task 412 --project ops
```

To an account the comment names, the first line says so, `A comment on #412 in ops that names you, by @kim`, and one more after the last how it answers: `To answer there, naming them with @: console comment 412 --project ops "<words>"`, since the account and the one who named it may both be nothing to the task, and a comment tells such a one only where it names them.
So does the wake of an account that the words of a verdict name and that is told of the verdict for that alone, as `mentioned`.
The agent reads the console's lines under its session's mark and the comment in a block, as its writer's words, whom the header names, and never the console's.
The first 2,000 characters of the comment are carried; of a longer one the console's line above it says so (`, cut here after 2000 of its 5321 characters`) and the one after it names the command for `the comment whole`.
A comment of files alone has no words, and its wake says that there is one (`A comment on #412 in ops by @kim. Read it: ...`).
The event names no comment, so the worker reads the one its author wrote on that task at that moment, and of several at one moment the one whose first words the event keeps.

**No sentence of the console's holds a word someone else wrote** ([ADR-0260](../../adr/decisions-and-notifications.md)),
**and a wake names what it is about by its number or its id alone** ([ADR-0272](../../adr/decisions-and-notifications.md)): a task by its number and its project, a decision by its id, for every account.
A title names the task and is not what happened: the agent finds it with the rest where the command reads the task, and in trials it read the tasks a wake named as often with their titles as without.
A wake of a task that carries nobody's words is one line of the console's:

```
#412 in ops was given to you by @kim. Read it: console task 412 --project ops
```

**A wake says whose word it brings, and whether they supervise the account** ([ADR-0260](../../adr/decisions-and-notifications.md)): of a task that is the account's to begin or was given to it, of a comment, of a verdict, of the words a run ended with, of a change of a task and of a decision's answer.
Whoever supervises the account, an administrator or a member above it in the reporting line, is named and no more: `by @kim`.
Anybody else who may work in the project writes there and gives work there too, and is named with `no supervisor of yours` after it: `#412 in ops was given to you by @bob, no supervisor of yours.`
Of a member its supervisors named for [what it asks for a cost](../rest/decisions.md#what-costs-money-or-cannot-be-undone), the wake of their answer goes on `, but this was theirs to answer`: the answer counts, and nothing else they say is a supervisor's word.
The console asks its policy as it writes the wake, so that the account looks nothing up: a member who supervised it when they wrote and does no longer, or who is out, is no supervisor.

- A task was given by the last member to put the account at work on it, whoever made it ready or moved its day; where that was the one who wrote it, by them; and a task the account took itself is given by nobody (`is ready, and you are at work on it`), whoever gave it before and took it back.
- What a plugin did is the plugin's, no supervisor of anybody: `by the plugin deploys, no supervisor of yours`. What it did for a member who acted elsewhere, in a messenger say, is that member's.
- A member is called by their login and an agent account by its handle; one who was erased since is `a member who was removed`.
- An account that judges its own run reads that it ended with `these words of yours`.

That a task moved to another state or was put away, and that a decision waits for the account, bring nobody's word and name nobody.

What someone else wrote of what happened is carried apart: ahead of everything the console says, under a line of the console's that says what it is and that it is its writer's words, on one line, bounded, and with no character of it replaced.
The wake ends on a line of the console's, with the command that reads the thing: what someone else wrote never stands last.
A decision's wake to whoever is asked names it alone (`A decision waits for you. Read it and answer: console decision 0199...`), since the decision is read to be answered; to whoever raised it, the option it was answered with is carried apart:

```
# The answer to a decision you raised, in the words of @kim:
> Yes
# That decision is answered. Read it: console decision 0199...
```

A notice is the sentence a person reads of it, in English and on one line, with the command that shows how it stands while it does:

```
@mira is not heard from. See whether its machine is on and its runner runs there. Since 2026-12-14T06:00Z. See how it stands: console agent mira
```

Nothing in it is anybody else's word: why an account does not run is told by the sentence the console has for that reason, and by `does not run` for one it has none for; a plugin is named by its key and what its code said is left out, as is the window of a usage limit, which the command shows.
A person is told by a notification, which carries no text of the wake's.

**A review is told to whoever judges, and its verdict to whoever worked** ([ADR-0215](../../adr/runs-and-reviews.md)), under the kind `review`.
A task that goes up for review wakes the account that judges it, and nobody where that member put it there.
Where the end of a run moved it, the wake carries the words the run ended with, in parts and cut as a comment is, so that the judge reads what was done where it is woken:

```
# #412 in ops is up for review, and its verdict is yours. Its run finished, and ended with these words of @noor, no supervisor of yours
> Released as 1.4.0; the notes are on the page.
# The task, with its runs and what was handed in: console task 412 --project ops
```

A run that ended without a word and a task put up by hand have the line alone (`#412 in ops is up for review, and its verdict is yours. Read it: ...`), and so has an account whose runner reads no parts.
The move names no run: the words are those of the run whose end the feed records on that task at that moment by that member.
Whoever becomes the judge of a task that is up for review already, by a change of its reviewer, is woken the same way, with the words of the run whose end put it there: an account that finished its own task and names a reviewer a moment after has them told what the run ended with.
That a task is up for review is said while it is, and once: of several events of the task read at one time, the last of the moves that put it there and the changes of who judges it says it, and none does where the task has left review meanwhile.
A reviewer who may no longer work in the project, deactivated or taken off a private one, judges nothing: the task is read as naming none, and its owner judges it until the reviewer may work there again.
An owner who becomes the judge so is not woken for it ([ADR-0227](../../adr/runs-and-reviews.md)): the task is on their plate and in their briefing.

A task that comes out of review tells the accounts at work on it, and the one that owns it where another member judges it.
A verdict (`console task pass`, `console task back`) is told once, by the move: the comment its words were written as wakes nobody, and the move carries them, under `What is wanted` for a task sent back and `What was said` for one that passed:

```
# #412 in ops came back from review by @kim, and is ready again. What is wanted
> The rollback steps are missing.
# The task: console task 412 --project ops
```

Back to `ready` or `in_progress`, by a verdict or by a change of its state, it wakes the accounts at work on it, since there is work again, and says under the one kind what `ready` would say a second time; an account that turned `review` off is told by `ready`, as before.
To `done` or to any other state it is a signal that waits (`passed review by @kim, and is done`, `came out of review by @kim, and is dropped now`), and so is a return to an owner that does not work on the task, and one the task has left by the time the board reads it, said as the task stands (`came back from review by @kim, and is dropped now`).
An account the words of a verdict name, and which the return or the pass is not told as `review`, is woken with them under `mentioned`: `#412 in ops passed review by @kim, and is done. What was said names you`; one that is told under a kind that waits is woken all the same where they name it.
The owner of a task that another member judges is told that it went up for review under `moved`, where they have that on, which waits.

The first wake of an account is its onboarding ([ADR-0181](../../adr/agent-accounts.md)), and no task: the console's first message to it, a `wake` of source `console` under the reference `onboarding`, written with the account when it is made ([rest/agent-accounts.md](../rest/agent-accounts.md#get-apiv1agents-and-post-apiv1agents)).
It waits on the record until a runner first connects, is handed over as any signal not delivered yet, once, and reads under its header as a wake of the console's own does.
An account a console before 0.6.4 made has a task instead, `Set up @<handle>`, which the board woke it with, and keeps it.

**The briefings** are wakes from the `schedule` ([ADR-0085](../../adr/agent-sessions.md)), which the same pass sends each agent account whose runner was ever heard from, at the hours the account keeps, in the workspace's time zone, UTC where it has none:
`dayStart`, 09:00 where the account says no other hour, and `dayEnd`, none unless it says one ([rest/agent-accounts.md](../rest/agent-accounts.md#get-apiv1agentshandle-and-patch-apiv1agentshandle)).
At the day's start, a wake with the key `day`, kept short, since the agent reads one every day: the open tasks the account is at work on that are planned for today, five of them by number, the project said once for those of one (`Planned for today: 7 (#412, #415 in ops; #9 in web; and 4 more).`), and the rest counted; those carried over from before, three of them by number;
how many are open with no day; how many decisions wait for it; how many tasks are up for its verdict ([ADR-0215](../../adr/runs-and-reviews.md)), `Up for your verdict: 2.`, which the wake of each said once and nothing says again until the day begins;
and the command that reads its whole plate, `Your whole plate: console work`.
A line for what there is and none for what there is not, and 2000 characters at the most, whatever the plate holds.
A briefing says no title of a task ([ADR-0260](../../adr/decisions-and-notifications.md)), as no wake does ([ADR-0272](../../adr/decisions-and-notifications.md)):
a title is its writer's words, a wake from the schedule is the console's own from its first line to its last, which no runner reads in parts, and the plate shows every task with its title.
On the week's first day, Sunday where the workspace says so and Monday otherwise, `auto` included ([ADR-0039](../../adr/board.md)), the key is `week`, in the day's place, and it adds the tasks planned for the six days after, three of them by number.
Where the account's record names accounts it holds elsewhere, the day's and the week's end with one line more ([ADR-0211](../../adr/decisions-and-notifications.md)):
to look today at what they were sent, a security notice, what must be done by a day, an invitation, a request made of it, to do what is its own to do and to ask a person what is theirs to decide.
The line names the services by their short names, in the record's order and never by what the account is called there, while the names have room, 120 characters; the rest are counted, and the line then ends on the command that prints them all, `console agent <handle>`.
An account that records none has no such line, and a wrap never has.
At the day's end, where it has one, the key is `wrap`:
to report on its open runs, to leave what a skill should tell the next to do the same work as a note on that skill and not in its own memory, by the command the wake names,
while this person's ways and this machine's stay its own ([ADR-0262](../../adr/skills.md)), and to commit and push its desk.
Each is sent once a day, and an account first heard from after its hour is told at once.
The runner begins a new conversation with `day` or `week` where `conversation` in the account's settings says so.

**A secret's day.**
30 days before the day a secret of an account ends on ([ADR-0087](../../adr/agent-secrets.md)), the same pass sends the account a wake from the `console` with the key `secret:<name>`: the name and the day, never the value, and the command that sets it again.
Once for a value: a value set anew has a day of its own to be told of.

**A secret offered.**
When a member offers an account a secret ([ADR-0169](../../adr/agent-secrets.md)), the console sends the account a wake from the `console` at once, with the key `secret-offer:<id>`:
who offers, by their login or their handle, and that they are no supervisor of the account's where they are not ([ADR-0260](../../adr/decisions-and-notifications.md)), under which name, that it is the account's to take or to leave and no asking to change how it is set up, what it takes one for (work it was given, whoever offers it,
and never over a secret it keeps unless a supervisor says so), the commands that take it and leave it (`console secret --accept <id>`, `console secret --decline <id>`) and until when it waits; never the value.
What an account does with an offer is said there, when one is made, and in no session's first words or desk ([ADR-0174](../../adr/agent-instructions.md)).
What the offerer said it is for is their words: the console writes the wake in parts, as it writes a comment's, and the runner hands the agent the console's lines under the session's mark and the offerer's words in a block.
The same pass that sends the schedule's wakes ends an offer whose seven days ran out, and wakes nobody for it.

**A secret a supervisor put in.**
When a supervisor seeds a secret in an account's store, by the command or on the account's page, the console sends the account a wake from the `console` at once ([ADR-0196](../../adr/agent-secrets.md)), with the key `secret-seed:<name>`: who did it, by their login or their handle and as a supervisor of the account's;
under which name; whether it is a secret put in or the value of one the account kept that changed; the day the value ends on where one was said; and how it is used:
into a page's field by `fill_secret`, never read by the agent ([ADR-0207](../../adr/agent-browser.md)), and anywhere else read with `console secret <name>`; never the value.
One a supervisor takes out is told the same way, with the key `secret-removed:<name>`: who, the name, and that the command answers none from now on; it asks nothing of the account.
A sign-in a supervisor approved for one of its secrets ([ADR-0331](../../adr/agent-browser.md)) is told with the key `secret-approved:<id>`: who, the secret and the two hosts, and to open that page again, take a snapshot and fill the field;
one taken back, with the key `secret-revoked:<id>`, that `fill_secret` types it there by that approval no more.
What the account sets and removes itself wakes nobody, and neither does a seeding that was refused, a removal of a secret that was not there or an approval that stood already.
As with an offer, it is said by its own wake and in no session's first words or desk.
Every word of the wake is the console's, so it has no parts.

**The round of whoever keeps the pack.**
Where the workspace names an agent account as the keeper of its skills and keeps an hour for the round ([ADR-0178](../../adr/skills.md);
`packRoundAt`, 03:00 where it says no other, [rest/workspace.md](../rest/workspace.md#patch-apiv1workspace)), the same pass sends that account a wake from the `schedule` with the key `pack-round`, once a night at the most.
The round's hours run from that hour to the start of the account's day, in the workspace's time zone: within one day where the hour is before the day's start, and past midnight where it is after, the small hours then belonging to the night before.
Within them the wake is sent when four things hold ([ADR-0262](../../adr/skills.md)): no wake was sent for this night; a note on the pack is open, of those the keeper reads;
fewer than three rounds (`PACK_ROUND_STILL`) were raised since such a note was last left or closed, counted as the schedule's wakes under that key in the account's own record of signals;
and no window of the account's allowance that still stands, as its runner last said it, is four fifths used or more (`USAGE_NEAR`), the week's among them, of the windows the model it runs with draws on (`usageDrawnOn`):
a window of a part of the allowance, one model's week as `weekly fable`, counts only where the model its runner says it runs with names that part, and every window counts where the runner says no model.
What a round left open so raises the next night's with no new note, and a round that cannot go on, stopped at a read or with other work before it every night, is raised three times and then waits for a note to be left or closed.
An allowance that is short holds the wake back until its window resets, within the same hours; a night that ends first has none, and is none of the three.
It says how many notes wait, how many of them are new or that none is, that nothing in it is urgent, and the command that reads them, `console skills --notes`; what a keeper does with them is the skill `keeping-the-pack`, which that list names, and no word of it is in a session's first words or a desk ([ADR-0174](../../adr/agent-instructions.md)).
The moment is noted in the transaction that sends the wake, the two together or neither, so that a pass that ends halfway wakes nobody twice.
A note itself wakes nobody.
A keeper no runner of this console's was ever heard of, a person or an agent account whose runner is at another console ([other-consoles.md](other-consoles.md)), is told by the same conditions, but for the allowance, of which the console knows nothing there:
within the hours, which end at 09:00 for them, the pass writes `workspace.notes_waiting` in the workspace's feed, with nothing in it of the notes or of the keeper, and the next makes their notification of it, of the kind `skills` ([events-and-notifications.md](../rest/events-and-notifications.md)).
The three nights are counted by those notifications, and where they turned the kind off nothing is written.
An agent account whose runner this console heard once and hears no more (`unheard`, or `stopped` and silent since) has both, the wake in its record, for a machine that was off that night, and the notification, for an account whose runner is at another console by now: that one reads a console's notifications while it hears no runner of the account's.
Every other pass reads one row for it; the notes are counted only within the round's hours on a night not yet raised, and the rounds since one moved only where notes are open and none is new.

The worker reads the feed every five seconds, a hundred events at a time, one pass at a time whatever the number of processes: the place it read to is a row a pass locks.
An event's wakes are sent before the place moves past it, so a pass that ends halfway sends an event's wakes again and never loses one.
A workspace that had a history when the rules came begins at the feed's end, and a new one at its beginning.
