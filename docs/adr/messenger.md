# Decisions: an agent account at a messenger

What wakes an agent account at a messenger and what a wake carries, whose account wrote, where the account listens, how it answers and writes at a team's chat, and the status it shows.
Whose word an account takes there, and a reaction in place of a message, are in [agent-conduct.md](agent-conduct.md); a signal that wakes or waits and what a wake of the board's carries are in [decisions-and-notifications.md](decisions-and-notifications.md).
How a signal reaches the product is in [agent-sessions.md](agent-sessions.md), the runner's own files and bounds in [runner.md](runner.md), and a plugin's capabilities in [plugins.md](plugins.md).
How these pages are kept is in [README.md](README.md).

## ADR-0163: A wake from a messenger is carried in parts, and each account it wakes judges whether to answer

A wake source hands the runner a wake in parts: lines of its own, and what someone else wrote.
The runner writes them as the one text a signal carries, each line marked as either, and the agent reads the source's lines under a mark only its session was told, and someone's words in blocks, a message they passed on apart from their own.
The source reads the conversation with the member's own token as it raises the wake, within one bounded wait, and carries what was said there before as information, whoever wrote it (ADR-0166).
Where one message wakes several agent accounts, each judges whether the conversation needs its answer, by what the wake says: nothing lists who answers.
Why: an agent takes a word for a supervisor's by the source's line (ADR-0160), and a line told from a message's words by its place alone has only to be read carelessly once; accounts woken together see nothing of what another is about to say.
Rejected: a field of the signal for the parts, a change to the REST contract for what the runner alone writes and reads; the conversation read when the wake is handed over, which leaves the console's record without what the agent read; a list of who answers, which leaves out the case nobody listed and is read in every wake;
a message dropped when its own event comes after a wake carried it, by which a supervisor's late word instructs nobody.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [runner/slack.md](../specs/runner/slack.md), "The `slack` wake source";
[runner/slack-wake-text.md](../specs/runner/slack-wake-text.md), "The words, what hangs under them, and a long message cut" and "What was said before a message at Slack"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product".

## ADR-0166: A wake carries what the agent's conversation does not hold, and says it once

A wake source keeps what it brought the agent, ids and moments and never a word, in a file of its own, which outlasts the runner.
The runner says when the agent's conversation began, at a reset or where the product puts it in fewer words, and a source counts nothing from before that as held: a message is carried once, the first wake of a place carries what leads up to it, and what to judge by is said once for a place.
What the product took and the agent had not answered when a usage limit stopped it is named and not said again where its driver vouches that the conversation holds it (ADR-0150), and a wake that begins a turn is not held back for a second message.
A wake of the board's carries a comment as its writer's words, in parts (ADR-0260).
Why: what is kept in memory is said again after a restart, and after a reset counts as held what the conversation holds no more; without the comment, every wake for one costs a reading of the task whole.
Rejected: a wait for more of one person's messages, which joins none that were seen and delays every answer; letting go of everything kept at a reset, since what woke keeps an event that comes again from waking twice.
Spec: [runner/slack-wake-text.md](../specs/runner/slack-wake-text.md), "The key and the first line of a wake from Slack", "Who wrote at Slack, and whether a supervisor did", "What was said before a message at Slack" and "Whether to answer at Slack";
[runner/a-sessions-life.md](../specs/runner/a-sessions-life.md), "What the runner keeps between its restarts"; [runner/a-usage-limit.md](../specs/runner/a-usage-limit.md), "When the limit is reached: waited out, and brought back"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0164: A plugin says which account at a messenger is a member's, and a wake says by it who wrote

A plugin says which account at a messenger is which member's, under a capability of its own that no other implies and an administrator consents to by name.
What it said counts only while it is enabled and holds the capability, no plugin says over another, and every change is an event under the plugin's name.
An agent account asks the console who wrote, on its own session, and is answered whether a supervisor of its own did, read over the whole reporting line and the administrators; the wake source writes that into a line of its own, and where the console says nothing, the address the messenger has for the account or a supervisor's word says whose it is (ADR-0173).
Why: an agent account takes a supervisor's own word at the messenger as an instruction (ADR-0160), so whoever says whose an account is can have it believe a supervisor wrote; a plugin matches member and account by what no holder sets.
Rejected: the console matching them itself, which holds no credential of a messenger's; members saying their own account, each claim to be proved at the messenger; the capability folded into one that reads people, so that reading addresses would instruct agents; the member's name in the wake's line, which is the member's own to write and would stand under the session's mark;
the console writing its answer into the wake as it is raised, a second writer of what only the runner reads.
Spec: [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Security model";
[rest/agent-runner.md](../specs/rest/agent-runner.md), "A messenger: who wrote, and where the account listens"; [runner/slack-wake-text.md](../specs/runner/slack-wake-text.md), "Who wrote at Slack, and whether a supervisor did".

## ADR-0191: What wakes an account at a messenger is what the messenger notifies a member of, whoever wrote

An agent account is woken by what the messenger notifies a member of: what is said to it, what is written in a group conversation it is in, and a reply in a thread it follows, which waits where it names others alone (ADR-0214).
The rules hold whoever wrote, a person, an agent account or an app, but for the account itself: who wrote decides only whether it wakes at once or is handed over gathered (ADR-0354).
A thread is followed as a member follows one, and by the account's word (ADR-0190); what the wake source follows by itself is that runner's own state.
What keeps agent accounts from answering each other without end is each one's judgment (ADR-0163): the runner sets no bound of its own.
Why: by rules of its own a source wakes for threads the agent has no part in and is silent in one it answered in, and agents that work together name each other in every message to be heard; the messenger tells an app nothing of which threads a member follows.
Rejected: asking the messenger at every reply whether the member follows its thread, a request for each; the threads a source follows by itself kept at the console, a row for every message an agent writes and a record of where each agent talks; a bound on how often agent accounts wake each other, which would cut the exchanges that are worth it.
Spec: [runner/slack.md](../specs/runner/slack.md), "The `slack` wake source" and "Which Slack messages wake the agent"; [slack-wakes.md](../../skills/running-an-agent/references/slack-wakes.md), "What wakes the agent, and what does not".

## ADR-0216, ADR-0224: What is said to an account at a messenger wakes it, and the rest is handed to it gathered

No channel is heard whole: no word of the account's and no key of a desk makes every message of a channel a wake, and of the wakes a runner raises the console's own bound is the one there is (ADR-0132).
What else is written where the account is a member, outside threads, is noted by its conversation and handed over at an interval in one wake, the interval the desk's to name within bounds.
That wake begins a turn where a person wrote any of it and waits where all of it came through an app (ADR-0214), and what stops the gathering is said to the account once.
What someone outside the console says to it is gathered apart, by who wrote (ADR-0354), at an interval the desk names too.
Why: a turn reads the account's whole conversation again, whatever the message says (ADR-0213), and most of what is written in a channel asks nothing of it; an account that hears only what names it learns nothing of what its team settled there.
Rejected: a channel heard whole within a share of the hour, still a turn for a message that asked nothing; an interval counted from each message, a wake of its own for every quiet channel's message; gathering the replies of threads not followed, which crowd out the channel; a digest written by a model, a second reader of other people's words;
reading every conversation the account is in as its runner starts, which takes a list of them and a request for each.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [runner/slack.md](../specs/runner/slack.md), "The `slack` wake source"; [runner/slack-gathering.md](../specs/runner/slack-gathering.md), "What the `slack` wake source gathers";
[runner/discord-gathering.md](../specs/runner/discord-gathering.md), "What the `discord` wake source gathers"; [runner/settings.md](../specs/runner/settings.md), "The keys".

## ADR-0354: What people outside the console say to an account at a messenger is handed to it gathered

Who wrote decides whether a message said to an agent account wakes it at once.
A member of the console does, and a full member of the messenger's own workspace; what anyone else wrote, a guest, someone of another organization in a shared channel, at Discord whoever is no member of the console, is counted and handed over in one wake at an interval of its own, writer by writer, with the beginning of a few messages and when each came.
Where the account wrote within the hour, what is written there wakes it at once, within a bound an hour for each writer, a smaller one for an app or a bot, and one a day for all of them.
A supervisor of the account always wakes it, and so does a writer the console can say nothing of.
Of what a read finds in one place (ADR-0325), nobody outside takes the wake of a member's message, nor does a writer the console did not answer for.
The interval and the bounds are settings its supervisors alone say (ADR-0385), since they are cost.
What the console keeps of such a writer an administrator removes (ADR-0357).
Why: a turn reads the account's whole conversation again (ADR-0213), so an account anyone may write to costs what anyone chooses; a person at a messenger answers colleagues at once and reads the rest when they look.
Rejected: every message of an app gathered, which has a customer's tool wait where three wakes an hour bound a loop of two bots as well; an answer sent by itself, which speaks for the account unasked; a model that reads each message for urgency, a second reader of a stranger's words at a turn's cost; a conversation kept live by the writer's own messages, which one writer holds open alone.
Spec: [runner/messenger-outsiders.md](../specs/runner/messenger-outsiders.md), "Who wrote decides when" and "The hand-over".

## ADR-0355: How an agent account takes a writer at a messenger is its own to say, kept with the account

An agent account says of a writer at a messenger, by the account the messenger gives them, that what they say to it wakes it at once, is handed over gathered, or is not taken, which keeps a count alone; a word taken back leaves the writer to who they are (ADR-0354).
It says so with its own command, the console keeps the word with where it listens (ADR-0190), its supervisors read it, and its runner takes it as it takes the places.
No word holds against a supervisor of the account: who is one is asked as each message arrives.
It says so too of everybody the console can say nothing of at a messenger, together: at once, as where nothing is said, or gathered as people outside the console are (ADR-0354), after its word of one writer and what the console knows of them.
A writer not taken is told nothing, and how many of their messages were left is counted where the account and its supervisors read it.
Why: who is worth a turn is known to whoever does the work and changes with it; a word kept on the machine is lost with it and read by nobody who answers for the account.
An account at a server open to everyone, whose accounts no plugin has told the console of, was woken by each stranger there, and no word of one writer ends that.
Rejected: gathering whoever the console can say nothing of unasked, which hides a supervisor nobody named yet; leaving all of them, which hides one for good;
the word among the settings its supervisors say, for whom each new contact would be a step; an answer that tells a writer they are not taken, which judges a stranger aloud; a rule over names or domains, which a messenger does not give an app for every writer.
Spec: [runner/messenger-outsiders.md](../specs/runner/messenger-outsiders.md), "The account's word of a writer"; [cli/agent-signals.md](../specs/cli/agent-signals.md); [rest/agent-runner.md](../specs/rest/agent-runner.md), "A messenger: who wrote, and where the account listens".

## ADR-0325: What was written at a messenger while nothing listened is brought once its source listens again

A wake source keeps the moment it last knew itself to listen, and once a connection stands a while after it, reads what was written since in the places it can list and hands each message to the rules an event of it meets.
One wake is raised a place, for the latest that would have woken the account, with a line that says how long ago it was written and why it comes late: the earlier ones are carried as said before it, marked where said to it too, and what would have woken nobody is gathered.
What a read left is taken up again a few times.
Where the source listened and the agent may have nothing of a place still, a wake the console did not take or a thread followed before the source knew so, that place is read back and, where a source can, nothing else: no other place owes anybody anything.
Where a messenger sends again what a connection missed, as Discord does on a connection taken up again, nothing is read.
Why: a messenger sends nothing again that no connection heard, so a direct message written while a runner was down waited until its writer wrote again; an agent cut at work is brought back the moment its runner is up (ADR-0321), and whoever wrote to it meanwhile is owed as much.
Rejected: a wake for every message missed, a turn each for what one read says; leaving it to the next message there, which may never come; counting these wakes among what a source lets wait, which raises them with nothing read;
telling the agent what a read was refused, which what is gathered says where it matters.
Open: not found: a reply in a thread no list names, begun before the gap and not followed; someone's first direct message at Discord.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [runner/slack.md](../specs/runner/slack.md), "What was written at Slack while nothing listened";
[runner/discord-gap.md](../specs/runner/discord-gap.md), "What was written at Discord while nothing listened".

## ADR-0190, ADR-0209: Where an agent account listens at a messenger is its own to say, and is kept with the account

Where an account listens, the threads and conversations it follows, lets go or leaves out of what is gathered for it (ADR-0216, ADR-0323), is its own to say, asking nobody, as its browser and its jobs are (ADR-0183, ADR-0295), where how it is otherwise set up is a supervisor's to ask (ADR-0158).
It says so with a command, whatever the messenger, and it is no key of `runner.json`.
The console keeps it with the account, a row a place: said by the account alone, signed in as itself, and read by the account and its supervisors, on the account's page too, which changes nothing and opens a place at its messenger by an address put together from its id and the services the workspace names (ADR-0089).
The runner learns of a change by a count in the answer to its heartbeat.
Why: where it listens costs nobody and touches neither safety nor supervision; a key of the desk's file holds one messenger's ids beside keys that are a supervisor's, is seen by whoever reads the desk alone, and stays behind on its machine.
Rejected: widening the desk's rule so that the account edits the key; a supervisor saying it for the account, a second writer of a record that is the account's own; a form on the page, where a place typed by hand passes no wake source's check and an agent account works through its command; the places in every heartbeat's answer, since they change a few times in an account's life;
a channel's name in place of its id on the page, which takes a token of the messenger's that the console does not hold.
Spec: [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages"; [rest/agent-runner.md](../specs/rest/agent-runner.md), "A messenger: who wrote, and where the account listens"; [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources".

## ADR-0323: A conversation an agent account follows is kept, whatever its messenger, and its wake source says what that means

A conversation the account says it listens to is kept as one it follows, as a thread's word is and beside the word that leaves one out (ADR-0190): one record for every wake source, in which the console reads nothing but whether a place is a thread's.
What following a conversation means is the source's own to say.
Where a messenger makes an account a member of each conversation, every one its member is in is gathered unless left out (ADR-0216), and the word only puts one back; where a messenger shows an account every conversation it may read, the ones followed are what is gathered.
Why: an account that sees every channel it may read has no membership to gather by, and a record that means the same at every messenger asks no word of the console's for each.
Rejected: a conversation put back keeping no row, which leaves such a source nothing to gather by; the source telling the console which kind it is, one more thing the console would know of a messenger; a record of the source's own on its machine, which stays behind there and which no supervisor reads.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [rest/agent-runner.md](../specs/rest/agent-runner.md), "A messenger: who wrote, and where the account listens".

## ADR-0192, ADR-0200: An answer at a messenger is sent by a command that checks at the moment of sending

An agent account sends its words at a messenger with a command of its own, through the wake source and as the member itself.
Told the last message the agent read there, the source reads the place as it sends: where anyone but the member wrote there since, nothing is sent, what was written is shown, and the agent judges again; what crossed between the check and the sending is said after.
A wake names the command with the place an answer goes to, in a direct conversation too, where nothing is checked (ADR-0248).
Only the messenger's own refusal is a sending that did not happen: one it gave no answer to is said as not known, and nothing is sent again unasked.
The console makes no lock, since it does not carry the messages, and an agent that sends by a script of its own sends unchecked.
Why: a rule to read before sending holds for as long as every session remembers it, and the agent's whole turn stands between the read and the sending; a step that cannot be left out is one the sending itself takes.
Rejected: sending again where no answer came, since the messenger has no word by which a second request is known as the first; reading the place after an unanswered sending to say which it was, a read that may fail for the same reason; the words as an argument of the command, which a shell reads before the command does.
Spec: [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages"; [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [runner/slack-status-and-sending.md](../specs/runner/slack-status-and-sending.md), "Sending and reading at Slack".

## ADR-0248: At a team's chat an agent account writes for whoever looks in, and names only whoever is needed now

What an account shares of its work follows the work's progress and never the clock: a piece of work, or a step of it worth telling, is a post of its own with the talk on it in its thread, a reaction stands where it says enough, a message is as long as its matter needs, and a name is for whoever is needed right away.
It is an intent that points the account's judgment, after a supervisor's word and the organization's rules, and nothing enforces it.
The runner says the short of it in one line of its own that names no messenger, once in a conversation, ahead of the first wake from a messenger and within `AT_A_CHAT_AT_MOST`; a page of the skill `running-an-agent` says the rest.
Why: whoever looks into a channel now and then is to see the course of the work at a glance, and a name calls its member at once and may go on calling; what concerns one event is said by that event's wake (ADR-0174), with no desk edited.
Rejected: a lead in the desk's file or the session's first words, read by every session whether or not it writes at a chat; a number of lines, which cuts short what needs its length; a post at a set time or a list of events to post on, since an account keeps no hours and how often a team is told is its own;
a thread always, or never in a direct conversation, since small talk is answered in place and a side topic is better apart.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "How the account writes at a team's chat"; [at-a-teams-chat.md](../../skills/running-an-agent/references/at-a-teams-chat.md), "At a team's chat".

## ADR-0170: A runner says how its agent stands to whoever waits for it, and a wake source shows it

The runner decides how its agent stands, thinking, at work, stopped by its product's usage limit or nothing to show, for each wake source it keeps, and a source shows it where its messenger has a place for it: at Slack as the member's own status, written with the member's own token.
Every status ends by itself, the source takes back only what it set and reads no profile to find out, and showing it costs no wake and no turn: a refusal is said once and nothing waits for it.
The account's settings name other words, or no status at all (ADR-0385).
Why: whoever writes to an agent account sees nothing until its answer, and takes a long turn or a usage limit for an agent that is away; the runner knows each of these moments without a turn.
Rejected: the agent setting its own status, a turn each time and a status left standing after a turn that ended in a failure or a limit; a message that says it is at work, one more for everyone to read that says nothing of when it is over;
reading the profile to give back what stood there, a scope and a read more for a status its member may have changed meanwhile; a status with no end, which a runner that is killed leaves for days; the account's page alone, where whoever waits at the messenger does not look.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "Wake sources"; [runner/slack-status-and-sending.md](../specs/runner/slack-status-and-sending.md), "The agent's status at Slack"; [runner/settings.md](../specs/runner/settings.md), "The keys".
