# Decisions: the transcript and usage

What a session of an agent account leaves and what it costs: the transcript, the chain that holds it and its months, who reads how far back, how a conversation is shown, what the turns cost in tokens, and the product's usage limit and allowance.
The session itself, its signals and when a message is on the record are in [agent-sessions.md](agent-sessions.md); the runner as a process and what bounds its writing in [runner.md](runner.md).
What is kept of a picture is in [documents-and-files.md](documents-and-files.md), and whom the board tells of a limit in [decisions-and-notifications.md](decisions-and-notifications.md).
How these pages are kept is in [README.md](README.md).

## ADR-0086: A session of an agent account leaves a transcript that the console keeps

Every session of an agent account's runner leaves a transcript: every event of the driver, a whole block each, numbered and append-only, with no route that edits or deletes one and no retention period.
Only an erased account's go (ADR-0352).
It lies in a schema of its own, without foreign keys: a row a session, which stays, and the events, the pictures and the long texts under the month the session began in, so that a month is moved alone with the database's and the bucket's own tools.
The runner takes the account's secrets (ADR-0087) out of an event before it leaves the machine, and an administrator's seal, on the record, is the one other way anything leaves it or the blob store.
Its supervisors and the account read it, outside the board's feed; it records what the runner reported, and is no proof against an agent that deceives its recorder.
Why: nobody sits at an agent account's screen, so its supervisors and a later audit read there what it did and was told; what becomes of audit data that grows without end is its operator's to decide.
Rejected: a retention period, which deletes audit data on a schedule nobody chose; reading the product's own log files, a format and a path of the product's; the events on the board's own channel, which would wake every reader of every feed for each batch; a way to edit or delete an event, which an audit trail cannot allow.
Spec: [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript"; [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript"; [deploy/README.md](../../deploy/README.md), "The transcript of a month that is past".

## ADR-0090, ADR-0103: A session's row keeps the head of a chain over its events, which `verify` holds a month to

Every event has a digest of what its row holds, in a numbered form, and the session's row, which stays in the database while its month is away, keeps the head of the chain the digests fold to, written in the transaction that appends.
The row keeps the numbers of its events that were sealed, written in the transaction that seals, which takes the event's bytes out of the store or seals nothing.
The image's role `verify`, run by hand and changing nothing, holds a month to both: every unsealed event to its digest, the digests in order to the head, a sealed event to the session's record of it, and a session that is over to no event past its last.
Why: a month that is away is a file among files, and nothing else says, when it is back, that it is the month that left; an event's own mark that it was sealed lies in that month too, and may have been written meanwhile.
Rejected: the chain kept in the events alone, which a month rewritten whole still satisfies; a function of the database for the check, which writes what is hashed twice; a signature by a key, which says no more than the head to whoever holds the database; a count of the sealed events, which one restored and another emptied in its place satisfy;
removing the bytes after the seal, with a note of what is still to remove, a table more for what a transaction does.
Spec: [deploy/README.md](../../deploy/README.md), "The transcript of a month that is past"; [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript".

## ADR-0252: A runner sends its transcript beside its loop, and lets go a picture the console does not take

The runner's loop begins a sending of the transcript and does not wait for it: the heartbeat, a signal and the product are handled while a batch or a picture is on its way, and a session's end alone waits for it.
A picture is waited for within `PICTURE_MS`; one not taken by then is let go, and its event goes without it, with what waits behind.
A picture the console did not take as it is, is remembered by a digest of its bytes while the runner runs and not sent again, and one that did not reach a console that is away waits with the events.
The runner's line names the picture and says why.
Why: a slow picture, or one that never arrives, holds a loop that waits for it: no heartbeat goes out and nothing a supervisor sends is handed over while the agent works on, and the console says the runner is gone.
Rejected: pictures on a queue of their own, since an event names its pictures by the ids their upload answered and would wait or go without them all the same; a longer wait, behind which the session's record waits; a smaller picture in its place, since the record holds what the product showed; remembering across restarts, a state file for a case a restart makes rare.
Spec: [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript".

## ADR-0230, ADR-0231: A transcript is read through the console by its age, and the worker puts a past month away

Whoever reads an account's transcript and administers nothing, the account itself among them, reads its events of the last `TRANSCRIPT_READ_DAYS`, and an administrator those of `TRANSCRIPT_CONSOLE_DAYS`, by the role alone (ADR-0180); what is older is read by nobody through the console, in the database alone.
An event is as old as the console's clock says from when it arrived, and the windows are constants of the policy that every reader is held to.
The worker puts a month away itself, its partitions detached and kept, once each of its sessions ended, or, left open, was last heard from, `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ago, never sooner than an administrator reads; a session holds its own month alone.
Why: a reporting line changes, and a manager named today would read months of what the account did under another; an audit reads where the data is kept; an account left behind by its runner would hold every later month.
Rejected: the age by the event's own moment, which the runner sets; the age by when the session began, which hides a session of weeks whole; a setting for the windows, which opens what is older to every supervisor; ending a session the worker finds silent, an end the putting away alone would need.
Spec: [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript"; [deploy/README.md](../../deploy/README.md), "The transcript of a month that is past".

## ADR-0245: A supervisor reads an account's signals within the transcript's window, and what waits at any age

Whoever reads another account's record of signals, its manager, anyone above in the line and an administrator, reads the signals the console received within the window ADR-0230 gives them of the transcript, by one rule of the policy (`signalsReadFrom`) and no setting; the paging and the files of a signal are held to it alike.
A signal not delivered yet (ADR-0131) is read whatever its age, with its files, until it is delivered.
The account reads the whole of what it was sent, and its runner's stream is held to no window.
Why: every signal an agent took stands in its transcript too, so a record read whole is a way around the transcript's window; a signal that waits is the account's work still, which its supervisors see waiting.
Rejected: holding the account to the week as its transcript is, since its runner reads delivered signals again after a usage limit (ADR-0150) and the account reads nothing there that it was not handed;
reading a waiting signal by its age, which leaves the supervisors of a runner that was away blind to what waits for it; a window of the record's own, since two windows for one account's work read around each other.
Spec: [rest/agent-runner.md](../specs/rest/agent-runner.md), "The record of signals"; [permissions.md](../architecture/permissions.md), "Sign-in and permissions".

## ADR-0141, ADR-0161: What an agent said is read as Markdown, and a sub-agent from the record, under its call

What an agent said is shown as Markdown rendered to elements, by the component that renders what is written on the board: raw HTML stays text, nothing is run, and a picture named there is a link, not fetched; what a product printed stays text.
A sub-agent's events are read under the call that started it, and how it stands is read off the record alone: nothing is stored for it and no route answers it.
The record carries what that takes as facts a driver says where its product does: that a call starts a sub-agent, that its answer says only that one was started in the background, and a line of the sub-agent's own when it ended; one in the background is at work until that line, whatever turn ended.
Why: an agent writes Markdown for a reader, which a tool's output is not; shown where they arrive, the steps of sub-agents side by side are one line in the order of arrival, and a call answered at once reads as done while its sub-agent works on.
Rejected: fetching a picture the agent named through the console, which asks an address nobody chose the moment it is shown; a count of sub-agents in the heartbeat, as the record says it as it happens; following the file the product keeps of a sub-agent, which is no contract; a rule that an agent waits for its sub-agents, whose session then answers nobody;
an event for each word of a sub-agent's progress, which says again what its own events say.
Spec: [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript".

## ADR-0233, ADR-0236, ADR-0237: An account's turns are read off its transcript, without their content, by whoever reads it

The console reads an agent account's turns off its transcript from kinds, facts and moments alone, and nothing a turn said, thought or was told: what each was handed, how long it ran, the tools it called and what it cost (ADR-0265).
A word of the runner's own that began a turn is named first among what the turn was handed, as a source of its own, so that it is told from a turn the product began by itself.
One route answers it to whoever reads the transcript, as far back as they read it (ADR-0230); the command and the Turns view of the account's page read that route and sum what they read, so that a person and an agent who supervise one account speak of the same figures.
A page costs what it holds, however long ago: only its own turns' events are read, so many at the most, and what tells of a turn or a conversation from afar is found by an index of those events alone (ADR-0285); a read past its time all the same says so, as no fault.
Why: the console is measured by what it costs an agent account to be told and to read (ADR-0213), which is argued from counts; the transcript holds what a turn was, in order, for every runner that ever ran.
A page of weeks ago read every event since, forty times what it held, and a few at once ran into a statement's time; the index adds a twentieth to a write.
Rejected: a row a turn, folded as events come, wrong after a late event or a new rule of what a turn is; a new conversation begun by the runner past a size, a bound that cuts wherever the work stands;
the counts sent in the heartbeat, a second channel for a part of the transcript; sums answered by the console for a stretch, a second read of what the page reads to list its turns; a field of a turn for the runner, a second way to say what it was handed;
the turns under the list of sessions, since a conversation runs through several sessions and a stretch through several conversations.
Spec: [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript"; [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages".

## ADR-0332: What an agent account is at is folded onto its session's row as its events arrive

Whether an account its runner runs is at work, in a turn or by sub-agents that go on past one, is kept on its session's row, folded from the events' kinds and facts in the statement that counts them there, and carried to the next session as when it ended.
It is answered as `work` beside the state, of the open session the runner names alone: a runner that died in a turn leaves nothing at work, and what was cut ended when its runner says.
The row says up to which event it is folded, since an image of before counts events and folds none.
The pages and the command show at work and free in the place of `running`, by that answer and no clock: free as the last of it ends, its line saying for a minute that it just finished.
Why: a list read all day must not read transcripts: fourteen accounts of twenty thousand events each took eleven seconds so, six tenths of a second with three indexes that doubled the cost of a write, and two milliseconds off a row an account.
Rejected: the runner's row, which every heartbeat locks; a word in the heartbeat, which comes behind and only from new runners; two more states of the vocabulary, since nothing that acts on a state does otherwise for either;
an event of the feed a turn, which tells nobody anything; how busy an account is on the list, which reads as a mark for the agent; at work held a minute past the end, beside a line saying just finished.
Spec: [rest/agent-runner.md](../specs/rest/agent-runner.md), "How an agent stands"; [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript".

## ADR-0265, ADR-0270: A turn's cost is its product's own counts of tokens, and a conversation's size its last context

What a turn cost is said in tokens, by the product's own counts alone: what its requests read, how much of that came from the product's cache, what they wrote, and the context its last request read.
The runner writes them as facts of the event that ends the turn, as its driver said them, and the console answers them as data, none where the product said none.
The bytes of a conversation are not counted, and a turn no product counted has no size.
How large a conversation is is the context of the last turn counted in it, and the console says whether that turn is of the conversation as it stands by the turn's place in the transcript, never by a moment.
Why: a product is held to its model's window and its allowance in tokens, and reads more and other than the text a transcript keeps; what a turn read misleads without its cached share; a turn's moment is of the runner's clock, and a session's beginning of the console's.
Rejected: keeping the bytes for the turns no product counted, a second measure that cannot be set beside the first; tokens estimated from bytes, a number made up beside numbers counted; comparing the moment the console received a turn with the conversation's beginning, since a runner sends what it holds when it can;
a turn's cost in money, since a price is no fact of the console's, which holds no business model.
Spec: [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript"; [runner/the-driver.md](../specs/runner/the-driver.md), "The driver".

## ADR-0391: A count a product did not say is not known, and is never written as zero

What is known of a turn is what its product says of it: what it read, which tools it called, when it ended, how much of a window is used, where its conversation can be read.
What it does not say, its driver says none of and the runner writes without; a `read` of nothing is left out as well, since a turn that completed read its conversation.
A driver says what it knows of the tools (`tools`), and a turn says in a field of its own what of it is not known (`unknown`), beside figures that stay numbers for a command of before.
A page and the command say "not known" in the figure's place, a sum leaves it out and says of how many turns it is, and no turn counts among those that called no tool because nobody said whether it did.
What a session at the product's reports of its turn (ADR-0383) is read the same way: the account's own command makes the report there, and it is no signal, a new kind of which a command of before cannot read.
The console takes the account's secrets out of a report before it keeps it, apart and until the runner read it, and whatever signs in to the console with them, by its shape: no row holds one in the clear.
Why: a zero is a number, and a sum that takes it says that an account's work cost less than it did; a product that works on a provider's machine prints a count of nothing for every turn.
Rejected: zero where nothing was said; `null` in the counts and a word more of `how`, which a command of before refuses; an estimate from the words; a dash, which reads as nothing to say.
Rejected for the report: a signal of its own kind; the secrets taken out where the product works, which reads the whole store at every turn's end.
Spec: [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript"; [runner/the-driver.md](../specs/runner/the-driver.md), "The driver"; [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript".

## ADR-0150, ADR-0232: A runner waits out its product's usage limit, said with its window, and tells its agent before it

A usage limit is a reason of its own under the state `failed`, with the moment it resets where the product names one, said by the heartbeat and kept with the account.
The runner ends that state by itself, without a supervisor: past that moment, or after a cool-down where none was named, it hands the agent a message of its own, in the conversation it was stopped in, with what was kept for it meanwhile (ADR-0166).
Before the limit the runner tells the agent at the marks of `USAGE_MARKS` how much of a window is used, as the product's own stream says it, and adds no rule.
The console reads the window a limit stands in from the windows kept with the account (ADR-0156), by one rule of the package (`usageLimitWindow`), and says it wherever the limit is said; the runner sends nothing for it.
Why: waiting is all that cures a limit, and an agent not told ahead stops in the middle of its work having told nobody; a manager plans by whether the account is back in hours or in days.
Rejected: a wake the account keeps for the reset (ADR-0145), whose words cannot say what arrived meanwhile; stopping the agent at a share of a window, a supervisor's or the agent's own to decide; a field of the runner's for the window, which the windows kept already say; a state of its own beside `failed`, which an older command's reader refuses, for a word on a badge.
Spec: [runner/a-usage-limit.md](../specs/runner/a-usage-limit.md), "When the limit is reached: waited out, and brought back" and "Before the limit: the word at 80% and 90%"; [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "In the contract".

## ADR-0156: An agent account shows what its product's allowance has used and when it resets, to whoever sees it

The runner says with its heartbeat what its product last said of each window of its allowance, the share used and the moment it resets, as bounded data read by schema, and the console keeps a window until its reset.
It is answered on the account beside how it stands, to whoever sees the account, and the pages and the command say it as the product does, as the share used.
Which windows there are is the driver's to say, and none is expected; a window's name is data.
Nothing is asked of the product for it.
Why: whoever chooses which agent to give work to, or when to wake one, asks how much is used before a limit stops the work, also a member who supervises nothing; the runner hears it already, with the product's answers.
Rejected: asking the product on a schedule, a request that spends the allowance it measures and a second reading of a screen that is no contract; the share left in place of the share used, two counts of one thing read against each other; usage in what the runner says of itself, which supervisors alone read; an event of the feed at a mark, left until someone asks to be told and by which way.
Open: whether usage is shown where work is assigned, on a task's page.
Spec: [runner/the-heartbeat.md](../specs/runner/the-heartbeat.md), "The heartbeat"; [rest/agent-runner.md](../specs/rest/agent-runner.md), "How an agent stands".
