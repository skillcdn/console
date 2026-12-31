# Decisions: decisions and notifications

A decision of the board: whom it is addressed to, whom it reaches and the files it carries; then who is told of what happens on the board, who carries that out of the console, what a plugin asks of a member once, what wakes an agent account and what waits, and what a wake of the board's and a briefing say.
Asking a person about a task with no run, and who is told of a review and of a verdict, are in [runs-and-reviews.md](runs-and-reviews.md); how a signal reaches an agent's product is in [agent-sessions.md](agent-sessions.md), and a wake from a messenger in [messenger.md](messenger.md).
What broke or is about to end, and who is told of it, is in [what-broke.md](what-broke.md).
A plugin that raises a decision in its board project or answers one for a person is in [plugin-permissions.md](plugin-permissions.md).
How these pages are kept is in [README.md](README.md).

## ADR-0042, ADR-0057, ADR-0096, ADR-0291: A decision is addressed to one person or several, and the first answer ends it

A decision is addressed to whoever raised it unless they name others: one person or several, up to `MAX_DECIDERS`, each of whom may work in its project, but for a plugin's decision (ADR-0068).
An agent account that names nobody asks its manager, or where they may not work there every supervisor who may, and itself only where it has none.
Each finds it among their own decisions and on their plate; whom it is for is whom it waits for and no lock, so whoever may work in the project answers, but for what an agent account asks for a cost (ADR-0374), and the first answer ends it.
While it waits, whoever may answer it may address it anew; an answered one stays as it was addressed, and a plugin's as the plugin addressed it.
A member's decisions are read as lists of their own, what waits for them, what they asked of others and the record, each counted and read on by itself.
Why: a decision nobody feels addressed by waits for everyone, and one an account asks of itself for good; an approval that is any of several people's must reach whoever is in; a question that reached the wrong person is otherwise raised again, and the first waits for good.
Rejected: a decision addressed to a role or a project's owners, whose it is being nobody's again; only its decider answering, which stops a colleague who knows while the decider is away; a decision answered only when everyone has, a vote the raiser builds from a decision for each person; a reason required to hand one on, a field more for what the task's discussion holds;
handing on kept to the decider, the raiser or an owner, where whoever is trusted to answer is trusted to say who should.
Spec: [rest/decisions.md](../specs/rest/decisions.md), "`POST /api/v1/projects/<key>/decisions`", "`PUT /api/v1/projects/<key>/decisions/<id>/deciders`" and "`GET /api/v1/decisions?open=&raised=&limit=&offset=`".

## ADR-0068, ADR-0077: A decision reaches whom it is for: a person's own within its project, a plugin's past it

Whom a decision reaches is said in one place in the policy, for its address, its files, its answer and a member's own decisions alike.
A person's own decision is its project's: whom it is addressed to and who raised it reach it only while they are members of the project or administer the workspace; and one an agent account wrote a member's answer down to (ADR-0374) reaches that member for as long as they answer for the account, since it stands in their name, without what followed.
A plugin's decision may address anyone active of the workspace and reaches them in a project they may see or not, with whoever raised it, who only reads it, and whoever manages one of them up the reporting line, who answers as they would.
A decision has an address of its own outside any project, its files under it, and nothing else of the project opens through it.
A plugin's role may follow the reporting line, read from the directory on every call and granted by nobody.
Why: a plugin names who decides from the directory and not from its private board project; taking a person out of a private project is how it is closed to them, and permissions fail closed.
Rejected: listing the managers in the plugin's project, which shows every request to all of them; a person's decision addressed to someone who may not work in its project, since the project's own decisions stay the project's.
Spec: [rest/decisions.md](../specs/rest/decisions.md), "`GET /api/v1/decisions/<id>?wait=` and `POST /api/v1/decisions/<id>/answer`"; [plugins/board.md](../specs/plugins/board.md), "The board"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants".

## ADR-0055: A decision carries the files put on it when it is raised

A decision carries files, put on it in the one request that raises it: rows of their own that name a hash in the blob store, kept and read at the project's one address for files as a comment's are (ADR-0024), bounded by `MAX_FILES_PER_DECISION` and `MAX_FILE_BYTES` and counted among its project's files.
A picture among them is shown where the decision's context names it, on every page that shows the decision.
No file is added to a decision afterwards; its context may still be written until it is answered, and is changed by nobody from then on, and what followed at any time; its answer and its outcome stay Markdown.
An answer of the pages or of the command says how often what is asked had been changed when it was read, and is refused where it was changed since; one that says nothing, an older client's or a plugin's, is taken.
A reading says that number only where there was a change, so that a question never changed costs an agent no word and is answered as ever.
Why: what a person chooses between is often a picture, and a picture in a comment beside the decision is where the person answering does not look.
Rejected: files uploaded before the decision that names them, which leaves files nothing refers to; a decision's files as a comment of its task, since whoever answers reads the decision and a decision about no task has no thread;
files added afterwards, or a context rewritten under an answer, since the record of what was asked must stay what was asked; the context left to whoever raised it, since anybody of the project may mend a question, but one asked for a cost (ADR-0374); `updated_at` in place of the number, which moves with whom it is for; a mark made of the text, which every reading would have to print.
Open: whether an answer carries files of its own, and whether a plugin raises a decision with files.
Spec: [rest/decisions.md](../specs/rest/decisions.md), "`POST /api/v1/projects/<key>/decisions`" and "`GET /api/v1/decisions/<id>/files/<file id>`".

## ADR-0157: The console decides who is told of what happens on the board, and keeps the record

The worker makes a notification for each member an event of the feed concerns: one row for a member and an event, under the kind that says why, by the same rules for a person and an agent account.
A notification is made only under a kind its member has on.
Where they chose nothing, a person is told of what waits for them alone: a review, a comment that names them, a decision, how their agent accounts stand; an agent account is told of what asks something of it; and either of what broke and is theirs to mend, and, where it administers, of who came in (ADR-0404).
A member turns one task on or off, whatever their kinds say.
A notification is its member's alone, read in the console: an agent account is sent it as a signal too (ADR-0214), the two made together or not at all, and a plugin carries it elsewhere (ADR-0071).
Why: who is concerned by what happened is read from the board, and carriers that each work it out by their own rules tell a member twice.
Rejected: a notification as an event of the feed, which puts each member's list where a project's members read it; a list of everything that concerns a member whatever they chose, which is the feed read by a filter; a page of its own for the list, which takes a member from where they are for a moment's look; a press to mark each one read, where opening the list says they were seen.
Open: a supervisor choosing what an agent account is told of.
Spec: [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/notifications?unread=&limit=&offset=` and `POST /api/v1/notifications/read`" and "`GET` and `PUT /api/v1/notifications/settings`".

## ADR-0338: A comment tells whoever it names, on whatever task, and its writer whom it named

A comment names a member with an `@` and what they are called by, an agent account's handle, which wins over another's login, a login or a name that is one member's alone, and tells them under a kind of its own, a person and an agent account alike.
Whoever may work in the project can be named, but the writer; it is read once, as it is written, and kept with where each call stands.
Being named asks for the member's word: it wakes an agent account, and reaches a member who turned the task off, but none who turned the kind or the project off.
Its writer is answered whom it named, and the command says which word after an `@` named nobody.
The words of a verdict name members as a comment does, and tell them with the move (ADR-0215).
Why: a name in a comment reads as a call to whoever writes it, and one that reaches nobody, and says so to nobody, leaves both sides waiting for the other.
Rejected: names read by the pages, or by each reader, which tell nobody and change when a member is renamed; markup of its own around a name, which an agent does not write unasked; a guess where two members share a name, which wakes the wrong one;
a refusal of a comment whose `@` names nobody, since an `@` stands in much that is no call; naming a team, or everyone, which wakes accounts for what asks nothing of them; a name in a task's body or a report, which whoever works on the task reads anyway.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET .../tasks/<id or number>/comments` and `POST .../tasks/<id or number>/comments`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0071, ADR-0165: The console sends nothing out of itself: a plugin carries what it told, and no more

The console sends no notification out of itself: it keeps no mail, no push, no templates and no port for them.
Carrying what happens on the board to a member away from it, and bringing their answer back, is a plugin's work, under a capability an administrator consents to.
Any other plugin with something of its own to tell emits an event and sends nothing: the carrier hears it and tells it.
Such a plugin is handed, with each event it hears, whom the console told of it (ADR-0157): that list is the same for every plugin and the most any sends on, and the event reaches it whoever was told.
Which of it a plugin sends, and how, is its own setting, offered and kept by it: the console's settings name no plugin.
Under the same capability a plugin reads what a member chose to be told of, in that member's own call alone, and never writes it.
Why: the words in a person's language, the thread a message belongs to and the button that answers are a messenger's to know; a console and a plugin that both send reach one person twice, by different rules.
Rejected: a plugin handed no event of a kind a member turned off, which silences what it does besides carrying; a row for each carrier in the console's settings, a plugin's setting kept where the plugin is not; a kind that is sent on and not listed, on no record a member reads; any member's settings read by id, which no page or command needs.
Spec: [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET` and `PUT /api/v1/notifications/settings`".

## ADR-0337: A plugin says that a notice stands and when it is over, and the console shows it and tells each member once

What a plugin has to say to a member, an account to link before it is of use to them or a connection that broke, is a notice its manifest declares, with its words and whom it is for: whoever holds its roles, the administrators, or those the plugin names.
The plugin says that it stands and when it is over, for everyone or for some, by no capability; the console reads whom that is by the roles a member holds, not by administering alone, and by there being a page or a command for them to see to it, where it needs one.
The console shows it on their front page until it is over or closed, and tells them of it once for each occasion, by a notification a plugin may carry on (ADR-0071): of the same thing once an hour at most, and of one notice, whatever it is about, once in five minutes.
It may be about several things at once, each an item that stands, is closed and is over on its own; what is new of them is told together.
Why: whoever joins or is given a role later is shown it too, and the console sees them come; one way for every plugin to say a thing is one place to look, one look and one kind to turn off, and what a plugin may say is read by the administrator who enables it.
With one thing at a time, a second document shared with a member took the first off their page unseen.
Rejected: a bound on how many people a notice reaches, where what needs one is how much one reader has before them.
Rejected: words a plugin writes as it goes, which makes the bell and the page a plugin's to fill, but for a few values within one sentence; a widget, which stands among a person's tiles for what takes a minute; a way of its own for each purpose, a first step, a warning, a word to one member; a notice that cannot be closed, or is told again for the same thing, since who closed it has answered.
Spec: [plugins/notices.md](../specs/plugins/notices.md).

## ADR-0214, ADR-0228, ADR-0234: A signal wakes or waits, said by whoever raises it: what asks wakes, and news waits

A signal to an agent account wakes or waits: one that waits begins no turn and no session, and is handed to the agent with whatever wakes it next, or into a turn under way only during a tool call of the agent's own.
Whoever raises a signal says which, and the console keeps it with the signal: the board by what its notification is, a supervisor of a tell, their own words to it, a runner of a wake its own source raised; only a wake and a tell may wait.
The holding is the runner's, which alone knows whether a turn is under way; a signal held is not delivered, and none after it is counted before it (ADR-0131).
The board wakes for what asks something of the account and lets news wait; the end of the work on a task wakes an account that follows it by its own choice (ADR-0157).
Why: a turn reads the account's whole conversation again, so a line of news costs what a task does, yet nobody attends an agent account and what it is not told it does not learn; the end of the work is what a member follows a task for.
Rejected: a kind of its own for what waits, which an older runner refuses whole; a choice by account, or by task, of what waits, since what the news is settles it, not who reads it; waking a follower for every move, or everyone on a task at its end, with nothing for them to act on; handing what waits into any turn under way, where it may come as the turn ends and begin another.
Spec: [runner/signals.md](../specs/runner/signals.md), "Signals"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0299: Whose run the console ended for silence is told once, in news that begins no turn

The end of a run the console ended for silence (ADR-0041) tells the member whose run it was, a person and an agent account by the same rules, and nobody else.
It is told by the run's own end, once, under the kind of work that is theirs to begin, and for an agent account in a signal that waits (ADR-0214).
It says in the console's own words what happened and how the task stands, with the command that goes on from there.
That the console gave the task back tells nobody (ADR-0114).
Why: a member who believes they hold a run learns otherwise only when their next report is refused, while the board shows the task as free to take; news that begins no turn begins no round of taking the task, falling silent and being woken again.
Rejected: a wake that begins a turn, since the account would take the task with nothing new to do on it; telling the task's owner or everyone at work on it, since the task is ready on their plates and the one who is wrong about what they hold is the member whose run it was; a kind of its own, a choice in every member's settings and a word in every pack for what is work to begin again.
Spec: [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0260, ADR-0272: A wake names a task by its number and a decision by its id, and carries others' words apart

In a wake of the board's no sentence of the console's holds a word someone else wrote; a reason said inside one is a word the console keeps itself.
It names a task by its number and its project and a decision by its id, for every account, and says no title and no question; a briefing names its tasks the same way.
What someone else wrote of what happened, a comment (ADR-0166), the words of a run's end or of a verdict, the answer a decision was given, is carried apart: ahead of the console's lines, under a line that says what it is and whose words, with no character replaced.
It says whose word that is, and whose task was given to the account: by the name alone of whoever supervises it, and of anybody else that they are no supervisor of its; so do a task and a decision an agent account reads, and a line of a messenger (ADR-0164).
The console asks its policy for it, as the thing is told or read, and keeps nothing.
Why: a title is what a member wrote, and inside the console's sentence it reads on as the console's whatever is done to its characters; in trials an agent read the task a wake named as often without its title as with it.
Whoever may work in a project writes there and gives work to anybody in it, so that a thing is on the board says nothing of whether the account is to do it because of who said so.
Rejected: escaping a title as a string of a data format, a convention between programs where the reader is a model; the title kept in a block, which costs every wake its length for reads it saved in one case of the trials; a decision's question carried to whoever answers, who reads the decision to answer it;
a line saying that another's words instruct nothing, which is not true of what a supervisor writes;
the account looking up who supervises it at every word, a command a wake for what the console knows; keeping whoever may not supervise an account from giving it work, which takes from a team what its board is for (ADR-0042).
Spec: [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes"; [security.md](../architecture/security.md), "Security model".

## ADR-0211: An agent account's day's briefing tells it to look at what its accounts elsewhere were sent

Once a day an agent account looks at what the accounts it holds elsewhere were sent, and its day's briefing, the wake its day begins with (ADR-0085), says so in one last line that names them from the account's record (ADR-0089); an account whose record names none gets no line.
The line says what to look at and what for, and names no tool: how the account reads each is its own to choose.
The console reads no account elsewhere and keeps nothing of what one was sent.
Why: an agent account reads what wakes it, and nothing wakes it for a mail or for a notice at a service, so a notice with a day on it lies unread past the day.
Rejected: a sentence in the desk's `AGENTS.md`, which every session of every account reads for what concerns one moment of a day (ADR-0174); a wake of its own at an hour of its own, one more turn a day; the console reading the accounts and waking the account for what arrived, which would hold the credentials of every account elsewhere (ADR-0087);
a line that names the mailbox alone, since a notice comes at a git host or a service too and not every one is mailed.
Spec: [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes"; [your-day.md](../../skills/running-an-agent/references/your-day.md), "Your day".

## ADR-0356: A wake someone outside the console causes waits for its writer to be done and breaks into no turn

A wake at a messenger caused by someone outside the console (ADR-0354) is raised once nothing more was written in that conversation for a quarter of a minute, a minute after the first message at the most, and brings what was written meanwhile: a burst is one wake.
It is not raised while a turn of the account's is under way: it waits for the turn's end, ten minutes at the most.
What was gathered and falls due in a turn is raised as a signal that waits (ADR-0214), read with whatever wakes the account next; where nothing does, a wake of one line brings it once the account is free.
A member's message waits for none of this.
Why: people write one thought in several messages, and every wake is a turn that reads everything again (ADR-0213); a stranger's words steering a turn move the account's work at a stranger's will.
Rejected: every writer made to wait alike, a delay for the team that saves few turns; an outsider's wake dropped while the account works, which loses a conversation it is in; the gathered wake held until the account is idle, which a long turn makes hours.
Spec: [runner/messenger-outsiders.md](../specs/runner/messenger-outsiders.md), "A wake at once of an outsider's" and "The hand-over".
