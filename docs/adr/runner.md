# Decisions: the runner

The runner as a process on an agent account's machine: its `runner.json`, jobs and bounds, the work that comes again, how its command and product are kept current, what an update asks of the account, and the end of the product's sign-in.
The service that keeps it and what it measures of the machine are in [runner-service.md](runner-service.md); its session with the product, the signals and the drivers are in [agent-sessions.md](agent-sessions.md); how an account comes onto a machine is in [agent-accounts.md](agent-accounts.md).
How these pages are kept is in [README.md](README.md).

## ADR-0144: A runner takes its `runner.json` as it changes, and says how its wake sources stand

A runner takes its desk's `runner.json` when the file changes and reads, and the account's settings when the console says them anew (ADR-0385), once nothing goes on in its session (ADR-0162): the open session ends as one restarted, and the next runner begins in the same process with the same conversation.
A file that does not read changes nothing, and the runner tells its agent what is wrong with it.
Each wake source says how it stands in one of a few fixed words, which the runner says with its heartbeat and the console answers to the account and its supervisors: never what a message said.
Why: the file is the agent's own, and a change that waits for a restart waits for a person at the machine, since an agent that restarts its runner ends its own session; a source's standing said in the runner's log alone lets neither the agent check its work nor its manager see why a message woke nobody.
Rejected: a change taken the first time it is seen, by which a file that is still being written is read halfway; the runner ending on a file that does not read, since a session is the only way its agent is told what is wrong with it.
Spec: [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`"; [runner/the-heartbeat.md](../specs/runner/the-heartbeat.md), "The heartbeat"; [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources".

## ADR-0295, ADR-0302: A runner runs the jobs its desk names by itself, and wakes its agent only where one fails or writes

A job is an entry of `jobs` in the desk's `runner.json`: a command the runner runs at an interval by a clock of its own, with no shell and no turn, with what a session is handed of the account's store as variables.
The jobs are the account's own to write, each is shown to its supervisors with its command, and none runs while a supervisor's stop stands.
An entry says what its job wakes the agent for, a failure or an output: the agent is woken once while that holds, and again only where the entry asks for it, by a wake of the account's own (ADR-0145) that carries the end of the output as material, the account's secrets taken out.
The account's page shows what the heartbeat says of a job, and works out no next run.
Why: a check at an interval costs a turn each time as a wake, and a timer of the operating system differs by system, may need an administrator and is unseen from the board; an account runs any command in a turn already, so a job only moves the running out of one.
Rejected: leaving out an entry that does not read and running the rest, by which the file says something else than what runs; a job's output kept at the console, bulk to bound and to show as untrusted; a next run worked out on the page, which cannot tell what holds a job back.
Spec: [runner/jobs.md](../specs/runner/jobs.md), "Jobs"; [runner/the-heartbeat.md](../specs/runner/the-heartbeat.md), "The heartbeat".

## ADR-0397: What an account is to do again and again is a wake that comes again, raised by the console

A wake an account keeps for itself (ADR-0145) may say how often it comes again: every day or on named days at an hour, on a day of the month, or every so many hours, an hour at the least, by the workspace's clock.
The worker raises it each time and moves it on in the same transaction, and it stays until the account or a supervisor takes it away.
Times that came while the last one waited are one wake, and what is known of that one, whether a turn took it and how that turn ended, stands with it on the account's record and page.
One raised once takes no such wake's place.
Why: a duty kept by a chain, each wake keeping the next, ends with the first turn that is cut, answered in a hurry or compacted, and nothing says so; a skill or a page of the desk leans on the memory that fails there, and a product's own timer ends with its session.
Rejected: a table and a scheduler of its own for what columns of the row and the worker's pass do; a cron expression, which a wrong word turns into another rhythm unseen; a duty the agent marks as done, a cost at every turn and forgotten like the duty.
Also a notification for each time not taken, since the manager is told already of whatever keeps an account from its wakes; and a form on the page, since what a duty needs in words is the account's to know.
Spec: [runner/an-accounts-own-wakes.md](../specs/runner/an-accounts-own-wakes.md), "A wake that comes again".

## ADR-0132: What a runner writes is bounded by the hour, and its log by its size

Four things an agent account's runner writes are bounded by the hour: the events a session's transcript takes, the sessions the account begins, the wakes the runner raises itself, and the changes of state it has the feed told.
The bounds are constants of the package (`MAX_TRANSCRIPT_EVENTS_PER_HOUR` and the three beside it), which the server holds among its quotas, and the count is read from what is kept already.
A refusal says when the hour has room and keeps nothing, and a change of state past the bound is told later, as how the account stands then.
On Windows the runner's log is bounded by what writes it, the shell of the scheduled task that keeps the runner.
Why: a product that fails as it starts again and again, one that prints without end and a wake source that hears itself write for as long as they run, into a transcript kept for good and a feed every member reads.
Rejected: counters kept with the account's row, a migration and a second record of what the tables say; a bound a deployment sets, for a number nobody has a reason to change; rotating the log inside the runner, which one that does not start never reaches; a change of state folded into the event before it, by which a feed that was read already is read twice.
Spec: [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "A session's life"; [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript"; [rest/agent-transcript.md](../specs/rest/agent-transcript.md), "The sessions and the transcript".

## ADR-0101, ADR-0220: A runner installs a newer command itself where it knows how, and its service starts it again

A runner that sees the package it runs from change ends once nothing goes on in its session (ADR-0162), and the service that keeps it starts the new command: the runner starts no process in its own place.
A runner that sees the console at a newer version than its own installs that version itself where it knows how: the package it runs from, with the package manager that installed it, and nothing but a newer version as the console's answers name it.
Its agent is told only where the runner could not (ADR-0182).
Why: the runner is the command, running, and nobody is at the machine, so until it is started again the machine runs the old command, which a console that moved on refuses; an install by the agent costs a turn for a line its runner can run, and all a console can have a runner install is a newer release of the command, as its publisher published it.
Rejected: the runner replacing its own process, of which the service that keeps it knows nothing; handing the agent what the package manager printed, which may name what the machine keeps to itself; an install the console asks for by a signal, a change on both sides for what the version on every answer says already;
ending at the first look that finds another version, since a manifest may be written before the files beside it.
Spec: [runner/updates.md](../specs/runner/updates.md), "A newer command is taken, or installed"; [versions.md](../specs/versions.md), "A runner and a newer command".

## ADR-0182, ADR-0204: A runner says of a version what can be acted on, and wakes an agent at rest once for it

The word that a newer command exists is the runner's own, said once for a version of the console and only where the runner did not install it itself (ADR-0220): ahead of the next message an agent at work is handed, and to an agent at rest as a message of the runner's that begins a turn, with no signal raised at the console.
That the driver was not tried with a version of the product is shown nowhere as a standing warning: only where something went wrong under that version does the session's record say that it may be why.
A driver that cannot read something its product wrote says of what kind it was, never what was written.
Why: a release changes more for an account than what its runner does at work, and one that is handed nothing goes on with the old command for as long as nobody writes to it; a product updates itself every few days, so a warning that always stands is read by nobody.
Rejected: a tell to several accounts at once, which someone has to remember at every release; a wake raised at the console, a new kind on both sides for what the runner can say itself; the word again at every start or after a while, which an account that could not update reads for nothing; the word kept for the next briefing, for which an account with no briefing set waits as long as before;
a notification to a supervisor that a product updated itself, with nothing to do until something fails.
Spec: [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "An agent that cannot go on, and its cool-down"; [runner/updates.md](../specs/runner/updates.md), "The agent is told of a newer command" and "The product is kept current"; [runner/the-driver.md](../specs/runner/the-driver.md), "The driver"; [versions.md](../specs/versions.md), "A runner and a newer command".

## ADR-0187, ADR-0205, ADR-0221: What an update asks of an account is marked in its changeset and handed over whole by its runner

A paragraph or a list item of a changeset that begins `Agent accounts:` says what an agent account set up before the version does itself for it: what is to be done first, and what explains it in a paragraph that begins `Why:`.
The package carries its changelog, and a runner that starts on a newer version than the one it last told its agent of reads there the marked items of every version since, and hands them to its agent once, whole: in the message where they fit, and else in a file under the desk's `work/` that the message names.
The changelog is read as data and said as what someone else wrote, with no more authority than the command the account runs.
Why: what a version asks of an account is known when the change is written, by whoever writes it, and nowhere else; read from the package installed, the words are of exactly the versions installed and need nothing of the console; an account handed part of a list does that part.
Rejected: a section of the desk or the skill for what each version asked, read in every session; raising the message's bounds until any release fits, a long message ahead of what woke the account; the file in the desk's repository, committed and pushed with every update; a file of its own beside the changelog, a second place to write what a change means;
a file for every update, one read more for the releases that fit a message, which most do.
Spec: [runner/updates.md](../specs/runner/updates.md), "What an update asks of an account"; [versions.md](../specs/versions.md), "The changelog's marks".

## ADR-0206: An agent account keeps its product current: its runner says when, and installs nothing

The agent updates its own product, and the runner says when: after every update of the console command and at an interval that is a constant of the runner (`PRODUCT_EVERY_MS`).
An agent at rest is woken for the word as for a newer command (ADR-0204), and the message carries what an update asks of the account (ADR-0187) too.
The runner keeps the version its product starts as, asks the product for its version once when the turn that carried the word is over, and where that is another ends the session once nothing goes on in it (ADR-0162).
Where the product does not start, and its version is another than the one it last started as, the session's record names both.
Why: a product nobody keeps current stays at the version its account was set up with; the runner starts a command by its name and does not know how it was installed, which the agent finds out in a turn.
Rejected: the runner updating the product itself, which would have to know every way one is installed and run an installer nobody at the machine chose; a sentence in every desk's `AGENTS.md`, read by every session and acted on by few (ADR-0174); asking the product for its version after every turn, which for an agent over the protocol starts the agent each time.
Spec: [runner/updates.md](../specs/runner/updates.md), "The product is kept current"; [versions.md](../specs/versions.md), "A runner and a newer command".

## ADR-0261: A runner knows when its product's sign-in ends and says so ahead, and the account renews it

The runner knows the end of its product's sign-in from the day of the secret the product signs in with, where the account's settings hand it one, and else from the product's own word where its driver can ask; a product that renews its sign-in by itself is never asked.
The question runs beside the runner's loop, which waits for no answer of it: at the console it stands in line with everybody's calls.
It tells the account ahead, at leads that are constants of the runner, each once for a period of a sign-in, in a word of its own that wakes an agent at rest (ADR-0204).
The account renews the sign-in, and the runner makes none.
The heartbeat says the end, and whom the account reports to has a notice of it once it is within `SIGN_IN_TOLD_DAYS` (ADR-0404).
Of what a product prints of its sign-in the runner reads whether it is signed in and until when, and keeps nothing else.
Why: a sign-in that ends with nobody told ahead leaves the account failed until a person signs it in again; the account is the one that can act, and the runner is still there when nothing wakes the account.
Rejected: the runner renewing the sign-in itself, which takes a page a person approves and makes a token with rights nobody chose; the console doing all of it from a secret's day, which never sees a sign-in the product keeps itself; the account left to tell its supervisors, since it is the one about to stop;
a token's end guessed from when its secret was set, which tells too late of one set later than it was made.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "When the product's sign-in ends"; [runner/the-heartbeat.md](../specs/runner/the-heartbeat.md), "The heartbeat"; [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "In the contract".

## ADR-0394: A runner asks the other consoles its account is signed in at what they have for it

An agent account is a member of other consoles as anybody is, most often as a person there, and its runner stays the one its own console has.
That runner asks each of them, with the sign-in the account's own command keeps, what waits for this member, and wakes the agent with words of its own; and it asks them who wrote at a messenger where the account's own console knows nobody for whoever did, each for the workspaces it is told of itself.
There is nothing else between two consoles: no link, no credential, no scope, no kind of member.
What such a console answers is untrusted.
It costs turns within the bounds whoever is outside has (ADR-0354), and names no supervisor.
Where its product works away they stand in its secret store, by its own word alone, and the console's own runner asks with them, at public `https` addresses alone.
Each console says who is a member of its own, and that one knows a writer not says nothing against another that does; the less wins only where one word would have to stand for two.
Whom the account's own console knows has no bound, as before.
`POST /agents/me/writers` therefore answers any member, of whom they may see and of no supervision.
Why: an account that keeps another organization's skills, manages there or administers there was told of nothing until somebody told it at a messenger; being let in as a member and signing in are approved already, by those who may, on both sides.
Rejected: making the member an agent account there and having this runner take its signals, a second runner's protocol with controls that console must not have over a machine that is not its own; a link of two consoles with a key each, to be made, seen, renewed and taken back beside the membership that says the same;
the other console's own words in the wake, which would let anybody who runs a console write to the agent; an agent told by its skill to look by itself, which costs a turn each time there is nothing.
Spec: [runner/other-consoles.md](../specs/runner/other-consoles.md); [rest/agent-runner.md](../specs/rest/agent-runner.md), "A messenger: who wrote, and where the account listens".
