# Decisions: agent sessions

A runner's session with its product: the signals an agent account is sent and how they reach its product, when a message is recorded and delivered, files sent with a tell, what an account sends itself, what waits for the turn, a product that works elsewhere, and the drivers.
The runner as a process on a machine, its service, its updates and its `runner.json` are in [runner.md](runner.md); what a session leaves, the transcript and the usage limit, in [transcript-and-usage.md](transcript-and-usage.md).
What the board wakes an agent account for and what a briefing says are in [decisions-and-notifications.md](decisions-and-notifications.md), a wake from a messenger in [messenger.md](messenger.md), and what an agent is told in [agent-instructions.md](agent-instructions.md).
How these pages are kept is in [README.md](README.md).

## ADR-0085: A runner on the agent's machine is told by signals and keeps one session at a time

A runner on the agent's machine, in the agent's own OS account and signed in as the agent, starts its product and feeds it what the console sends; the console starts no agent and calls no model API.
Each product, messenger and platform is a module: a driver, a wake source, a service.
An account has one main session at a time and no idle timeout, in one conversation until its configuration, a supervisor or the account begins another; an agent that cannot go on waits in it, for a supervisor's word, a cool-down or a usage limit's end (ADR-0150).
A signal is a record numbered per account that names its sender, for it and its supervisors, never the board's feed; it wakes or waits (ADR-0214), and reaches the session as a message under a header whose mark only that session knows, grouped, none left out.
A change of an agent's state is an event of the workspace's feed, a briefing is a wake the worker raises at an hour the account keeps, and the product answers a prompt from its own permission mode.
Why: what keeps an agent going must bind the console to no product, system or messenger, and ask nothing of a manager while it works.
Rejected: the console starting agents, which needs a model credential it must not hold; several sessions, since products run their own subagents; quiet hours or a guard against agents waking each other, since grouping keeps each readable and drops nothing.
Spec: [runner/signals.md](../specs/runner/signals.md), "Signals"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "A session's life".

## ADR-0098, ADR-0131: A message is on the record where the product took it, and a signal is delivered then

What an agent is sent is written on its session's record when the product takes it, which every driver says or a completed turn implies; what a session ends on untaken is written as never read or handed over again, and a `status` says where a turn ends.
A signal is delivered when the record holds what became of it, never when it is handed over, and `delivered` is one number, the last signal delivered with every one before it: a runner started again is sent the rest, so a message may be handed over twice, and none is let go unrecorded; one of which nothing says whether the product took it is delivered too (ADR-0384).
An `interrupt` may carry no words, and then stops the turn so that what was sent and not taken is read now.
An event a sub-agent made names the call that started it, where the product says it, and a text a driver shows a part of is cut after its secrets are out.
Why: words handed over during a turn are read later, and a record written at the hand-over shows them as read; a signal counted as delivered to a product that never started is sent again by nobody.
Rejected: a second event that marks a message read, which leaves every reader to put the order right; a kind of signal for "read it now", which an interrupt is; the numbers handed over and not taken kept in the runner's file, by which the record says delivered of what no product read.
Spec: [runner/signals.md](../specs/runner/signals.md), "Signals"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript".

## ADR-0095: A tell carries files of any kind, handed to the agent in its desk

A `tell` and an `interrupt` carry files of any kind, within `MAX_SIGNAL_ATTACHMENTS` and `MAX_FILE_BYTES` together.
A picture is one by its bytes, whatever it was called, and is the one kind shown in place; any other file is handed over to save, and never run.
The runner writes every file of a signal in the agent's desk, under a name made one segment, before the message is handed over, or names with the command that writes it where the agent works (ADR-0381), and the message says each on a line of its own under the session's mark: where it is, or that it could not be handed over.
A picture is handed to the product as a picture too where the product takes one, as bytes or by its path, and the record says what the product was not shown.
The runner never opens, unpacks or runs a file, which is the agent's from then on.
Why: every agent product lets a person hand it a file, and an agent has a place for one, its desk; a picture left out for a product that takes none, with nothing said, is lost to the agent and to whoever sent it.
Rejected: a file handed to the product inline as text, which fits some kinds and sizes where a path fits every product; the files of signals in the transcript's store, which is kept for good and holds pictures alone; refusing a picture for an agent whose product takes none, which has whoever sends it learn each product's limits.
Spec: [runner/signals.md](../specs/runner/signals.md), "Signals"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product".

## ADR-0145: An agent account wakes itself, now or at a moment to come

An account raises a wake for itself, signed in as itself on its command or from the console's own pages in its browser, and never with a token it made: a signal of its record of the kind `wake`, told from a supervisor's by who sent it.
With a moment it is kept at the console, one under a name at a time, read by the account and its supervisors, and raised by the worker once, as the account's own signal.
One bound an hour holds however a wake is raised, a job's among them (ADR-0295) and what its runner raises from a wake source apart, and one due while the hour is full stays kept.
Beside the new conversation of ADR-0154, every other kind is a supervisor's: an account gives itself no instruction in anyone's name and changes nothing of how it stands.
Nothing on the board wakes its own author, and an own wake is tried at once where the agent could not go on, as a supervisor's signal is.
Why: whoever prepared the account's machine, a person who signed something in there and the agent that waits for a deploy, a reply or a long job have no other way to reach a resting account than the next day's briefing or a person's act on the board.
Spec: [runner/an-accounts-own-wakes.md](../specs/runner/an-accounts-own-wakes.md), "An account's own wakes"; [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages".

## ADR-0154: An agent account begins a new conversation for itself, when its turn is over

An account begins a new conversation for itself, signed in as itself and never with a token it made: a signal of its record of the kind `reset`, with no kind and no field of its own, told from a supervisor's by who sent it.
It says why, which the record keeps and the new conversation reads first.
The runner, told which account it is, holds the account's reset until no turn is under way (ADR-0162 adds the sub-agents in the background) and never cuts one, while a supervisor's ends the session at once.
It changes nothing of how the agent stands: it is refused while a supervisor's stop stands, a stop lets it go, and an agent that could not go on waits as it would without it.
Why: the board, the desk and the product's memory hold what must outlast a conversation, and the agent knows when they hold what the next needs; a supervisor's reset ends the session whatever the agent is at, and the configuration begins anew by the clock, never by the work.
Rejected: a kind of signal of its own, which an older command refuses whole (ADR-0043), to say what the sender already says; a reset taken in the middle of the turn that asks for it, which loses what the agent was about to write down; a supervisor's reset made to wait for the turn, no way out of a turn that hangs;
a choice for a supervisor between a reset now and one at the turn's end, since for the second they tell the agent to begin anew.
Spec: [runner/an-accounts-own-reset.md](../specs/runner/an-accounts-own-reset.md), "An account's own reset"; [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "A session's life".

## ADR-0162: What waits for the turn waits for the sub-agents at work in the background too

What ends a session once no turn is under way, a model or an effort the product takes only when it starts, the account's own reset, an update of the command and a `runner.json` that changed, waits as well for the sub-agents at work in its background and for the turn the product starts itself to hand in one's report.
The driver says how many are at work, from the product's own list; under one that says nothing a session ends once its turn is over.
The wait is bounded by `SUBAGENTS_MS`, and the record says that the runner waits and that it waited in vain.
A supervisor's `stop`, `restart` and `reset` and the runner's own stop end the session at once, and a day's briefing that would begin a new conversation is handed to the open session.
Why: an account hands its tasks to sub-agents and ends its turn, and they live in the product's process, so each such ending cuts their work short.
Rejected: a session that counts as at a turn while sub-agents work, in which an interrupt stops a turn that is not there; no bound, by which a sub-agent the product ended without a word holds an update while the session lasts; a count from the record's facts, by which an ending after an interrupt waits for sub-agents already stopped;
a supervisor's signals made to wait, the way out of work that hangs; background commands waited for too, by which a server left running holds each ending to the bound.
Spec: [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "Sub-agents at work in the background"; [runner/the-driver.md](../specs/runner/the-driver.md), "The driver".

## ADR-0321: A runner brings back an agent that was cut at work, by a mark it wrote before the turn

Before a turn is begun the runner writes in its state file that its agent is at work, and takes that away once nothing is, sub-agents in the background among it: the mark found at a start, or a product whose process ends under it, is an agent that was cut.
It hands the agent one message, its own words ahead of what was sent meanwhile, after reading what was sent: a stop or a reset among it holds.
Cuts in a row are counted in the file: the second and the third wait out a cool-down, which the account's page says, and a fourth leaves the agent `failed` for its manager.
One runner works at a desk, held by a socket, since the mark of one that runs reads as a cut to another.
Why: a power cut says nothing, and an agent left with a push half done tells nobody.
Rejected: waking every agent at every start, a turn each for nothing; the console's record, which is as far as the last events it received; a wake the agent raises before a restart, which no fault announces; no bound, since what the agent runs may be what takes its machine down;
a file with the runner's process number, which another process has once the machine started again; one name for the socket of every runner of a desk, since of two that start over what a power cut left one clears the other's away.
Spec: [runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "A session's life".

## ADR-0381: A driver says that its product works on a machine the runner cannot reach, and the runner writes nothing there

A driver may say `desk: "away"`: its product works on a provider's machine, with the desk's repository checked out there, and the runner speaks to it from its own.
Under such a driver the runner writes nothing for the product on its own machine and runs nothing for it: no file of a signal, no secret as a variable or a file, no permission mode, no browser, no commit and no push.
A signal's files are named in the message with the command that writes them where the agent runs it, `console agent signals me --files <number>`, which answers the account's own alone.
What only someone at the runner's machine could act on is said to people, by the heartbeat and the log, and never to the agent; an agent that was cut is told that its runner lost sight of the turn, and that the machine it comes back to may be a new one.
The runner reads no driver's name and no account's kind for any of it, and a driver that says nothing is driven as before.
Why: a file, a variable or a commit on the runner's machine reaches no agent that works elsewhere, and telling an agent to mend a machine it cannot reach costs a turn for nothing.
Rejected: a second runner for such products, which would be every rule of delivery written twice; a secret handed to the provider's machine by the runner, which then holds a way into it; the files sent inside the message, which fits some kinds and sizes.
Open: jobs and the machine's load stay the runner's machine's own; whether a hosted runner runs any is the next decision.
Spec: [runner/a-desk-away.md](../specs/runner/a-desk-away.md), "A desk away".

## ADR-0384: A message of which nothing says whether the product took it is never sent again by the runner

A driver that hands a message over in a call of its own says `outcome_unknown` where it lost the call before the product said that a turn began with the message, and never where the product refused it, which is certain.
The runner writes the message on the record as what the agent may have read, with a line that says so; it counts its signals delivered and hands them over no second time by itself.
The next message the agent takes opens with one line that names them and the command that reads them; they are kept until the product took a message that said it.
A word of the runner's own in such a message is owed again, and the runner waits out a cool-down first.
A turn's end says how many of the session's messages it is an end for: the runner counts those taken and no other.
Nor is a message a turn began with said whole again under a desk away, where a usage limit or the sign-in ended the turn unanswered: it is kept, and named as standing above.
Why: a signal acted on twice, a deploy, a message sent, costs more than one read late, and of the two only the late read can be put right, by the agent with one command or by whoever sent it, who reads the line.
Rejected: sending it again, which is at-least-once where the product gives no key to tell a repeat by; letting it go with no word to the agent, which loses it; asking the product whether it holds the message, which no product answers.
Open: nothing wakes the agent for the line alone, so a signal in doubt waits for the next message; a runner that itself ends between the hand-over and the product's word still sends again (ADR-0131), which an agent that works away is warned of.
Spec: [runner/a-desk-away.md](../specs/runner/a-desk-away.md), "A message the product may have taken".

## ADR-0382: The `codex-cloud` driver speaks to Codex on its provider's machines by the product's own command, a call a turn

The driver `codex-cloud` runs the Codex binary, unmodified, on the runner's machine as `codex exec --cloud`: a session starts no process, and a message is one call, its words on the standard input, in an empty folder of the driver's own, which begins a thread or goes on with one and ends with the turn.
It says `desk: "away"` (ADR-0381), stops no turn, and takes `cloud.environment` and `cloud.session` of the settings (ADR-0385); the session is where the conversation begins, and a reset begins a new thread.
What the call had printed when it ended says what became of the message: after `turn.started` it was taken; with no thread printed it was not sent, since the product prints the thread before it asks for a turn; with the thread printed and no turn, nothing tells (ADR-0384).
A message refused because a turn runs in the thread already is held and tried again, at 5, 10 and 20 seconds and then every minute, for two hours; a thread the provider keeps no more is begun anew;
a call that names no thread in ten minutes, or is interrupted before, is ended, its message the runner's again; a call that ends in a turn leaves the turn running, and the runner brings the agent back as after any cut.
Why: the product's own command is the way in its maker keeps, signs itself in and leaves no credential of the provider's with the runner; and each of the three readings was seen with the real product.
Rejected: the provider's interface spoken to directly, a second client to keep and a credential to hold; reading the product's `outcome may be unknown` as the unknown case, which it says of a thread it never opened, and which would count every signal delivered under an environment named wrongly; a new thread for every failure to open one, which loses a conversation to a network that was away.
Open: what the agent runs there is not printed, so the record holds what it says alone; the words of a usage limit were not seen.
The driver ships outside what a version of 0.9 promises to keep.
Spec: [runner/the-codex-cloud-driver.md](../specs/runner/the-codex-cloud-driver.md), "A call a turn".

## ADR-0383: The `claude-cloud` driver hands a message to a session a person made, and hears a turn's end from the session's own report

The driver `claude-cloud` runs the Claude Code binary, unmodified, on the runner's machine as `claude -p --cloud <session> --output-format json`: a message is one call, its words on the standard input, which ends once the session took them and reads no turn.
The session is `cloud.session` of the settings (ADR-0385), an id or its address; the driver makes none, says `desk: "away"` (ADR-0381), and begins no conversation (`can.anew: false`): a reset goes on in the session, and the agent is told so, never that the conversation is new.
The call's one line of JSON says what became of the message: taken, by its `"ok": true` alone; not sent, by words the driver knows; else unknown (ADR-0384).
A turn's end, its lines and its counts are what the session itself reports through the console (ADR-0391); with none the driver lets the turn go after a wait and says that nothing told its end, never that it completed.
A report names its session by the id the product tells it, and one of another session than the settings name is left out.
Why: the product begins a session there only from a terminal a person sits at, and its command signs itself in and leaves no credential with the runner.
Rejected: the provider's interface spoken to directly; a session made by driving the terminal; a turn counted complete after a wait; a reset that says "new" of a conversation that goes on.
Open: no message was seen taken by a real session.
The driver ships outside what a version of 0.9 promises to keep.
Spec: [runner/the-claude-cloud-driver.md](../specs/runner/the-claude-cloud-driver.md), "A call a message".

## ADR-0153: The `codex` driver speaks to the product's app server and takes a message in a turn

The `codex` driver runs its product as its app server, one process a session.
A message that arrives while a turn runs is put into that turn, and one to be read now stops the turn first.
A message is taken when the product says it back under the id the driver handed it over with; one put in and not said back by the turn's end is the next turn's, handed over once more and never let go without a word, and the driver starts no build older than the first that says one back so.
The product calls its app server experimental, and the driver asks for no experiment within it.
The `acp` driver takes no message in a turn until the protocol itself has one and says when it was read.
Why: a product run a process a turn takes nothing once a turn began, so a supervisor's words wait the turn out or stop it, while the app server its own terminal speaks takes a message in a turn; a driver must not say taken of what it cannot know.
Rejected: a second driver beside `codex`, two ways to run one product and a choice for every desk; a process a turn inside the driver as a way back, two transports held to one contract; saying taken when the product answers that a message was put in, which is wrong where the turn is stopped before it is read; the protocol's preview version for `acp`, which may change in any release.
Spec: [runner/the-codex-driver.md](../specs/runner/the-codex-driver.md), "The `codex` driver"; [runner/the-acp-driver.md](../specs/runner/the-acp-driver.md), "A turn over `acp`, and why none is steered".

## ADR-0091: An agent over the protocol runs in a mode of its own, which the desk or the driver names

An agent over the Agent Client Protocol asks leave of its client, and what it does without asking is its own mode's, which a session may set.
`permissions` in `runner.json` may name one of the agent's own modes: the session is set to it, and what the agent still asks is refused.
Where the desk names none, an agent the driver was run against is set to the mode it has for a run nobody attends, listed by what the agent calls itself, and any other agent runs in its own mode and is allowed each call once.
The driver's own two words, `allow` and `deny`, say how a request is answered and leave the mode as it is, and a mode named that the agent does not offer is a mistake in the desk's file, never leave to do more.
Why: the protocol has no name for a reviewing mode that is the same for every agent, and an agent in such a mode asks leave only for what its review held back, which an allowing driver then allows; the driver cannot tell that agent from one that asks for everything, and an agent refused everything does no work.
Rejected: a classifier of the runner's own between the agent and its tools, a second review that knows less than the agent's; refusing by default for every agent, which leaves one that asks for everything unable to work; reading a mode's name or description for the word "auto", which is a guess.
Spec: [runner/the-acp-driver.md](../specs/runner/the-acp-driver.md), "What an agent over `acp` asks leave for".

## ADR-0188: The `claude` driver tells the product's classifier what is the agent account's own

In the product's `auto` mode and no other, the `claude` driver starts the product with settings on its command line, for that run alone, that tell its classifier the account's environment and add exceptions for what is the account's own.
Each list keeps the product's own entries, and the lists that block are not set: the driver adds no rule that stops anything and takes none of the product's away.
The words are the package's, the same for every account; what is filled in is the console's host and the account's record of its accounts elsewhere (ADR-0089), read for every session and never as a sentence: a name is said only where it is spelled as one.
The `codex`, `codex-cloud` and `acp` drivers hand nothing.
Why: the classifier reviews each action by rules written for a person at their own machine, to which the account's secret store is an unknown program and its services outside destinations; what an account wrote of itself would be read as a rule.
Rejected: writing the settings into the file of the agent's OS account, which is its operator's and the agent's; a file in the desk, where the product reads no such settings; listing the product's entries, which change with it; the mode that asks nothing, which takes away the review of everything else.
Open: whether an exception lifts a block of the product's rules, which no run has met.
Spec: [runner/the-claude-driver.md](../specs/runner/the-claude-driver.md), "What Claude Code's classifier is told".
