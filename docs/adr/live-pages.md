# Decisions: what the pages read, and how it stays current

What a page reads and what it leaves to the page that shows it, how a list that grows is counted, how what is on the screen follows what others do, and the order the feeds are read in.
The pages themselves are in [pages.md](pages.md), and who is told of what happens in [decisions-and-notifications.md](decisions-and-notifications.md).
How these pages are kept is in [README.md](README.md).

## ADR-0271: A project's pages hold what is in hand, and what grows is read by the page that shows it

What a project's pages hold from the moment one opens is what is in hand: the current tasks, the decisions that wait, the goals and the members, each whole, and the newest page of the feed, each kept current (ADR-0304, ADR-0317).
What grows with every day the project lives, the record of the answered decisions, the runs, what happened to a task, is read by the page that shows it, the record and a task's history a page at a time, a task's runs and decisions with its discussion, and again on what happened to what it shows, which the number of the feed's last event of it tells and never the feed's length.
A listing is a page at a time for every reader, the command among them.
Why: nothing puts the decisions and the runs away, so reading them whole on every page and every event costs more with each day a project lives, and a bound on what is read hides what is past it.
Rejected: the runs and the record read brief, without bodies and reports, which is still every one of them on every event; the record kept whole up to a bound, where a project past the bound loses its oldest without a word.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [rest/decisions.md](../specs/rest/decisions.md), "`GET /api/v1/projects/<key>/decisions?open=&task=&limit=&offset=`"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/projects/<key>/events?after=&limit=&task=&run=&decision=&document=&goal=`".

## ADR-0275, ADR-0279: A list a press grows says how many a press shows of how many are left, as the listing counts

A list a press grows says how many a press shows of how many are left, whether the page holds the list or reads it from the console.
The listing behind such a list counts what its filter keeps and answers the count to every reader, asked for by no flag; the feed, which no press reads whole, is not counted.
A press reads one page, as long as the step it shows, and a page is one of three lengths by what a row of the list is (`PAGE_SIZE`, `RECORD_PAGE_SIZE`, `SHORT_PAGE_SIZE`).
The notifications are counted among those the member may still read, as their listing holds them, and no further than `COUNT_LIMIT`, which reads as that many or more.
Why: a press that says only that there is more says nothing of how long the list is; a count of every notification asks of each whether its member may still read it, and one that takes in what they may not disagrees with the list under it.
Rejected: a press that reads a page longer than it shows, whose unseen rows are read again or kept; the count behind a flag, or under a word of its own per list, more to learn for one number; whether a member may read a notification kept in its row, which is a question of the moment it is asked;
a count only where a listing's index holds it, by which a list is counted on one page and not on the next.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/notifications?unread=&limit=&offset=` and `POST /api/v1/notifications/read`".

## ADR-0304: What the pages show is kept current by one keeper, told of every write and every name

Who is signed in, the workspace's lists, a page's project and what it keeps of its own are kept by one keeper: read again after every write the window's client made, when the console names it as changed (ADR-0316), when the window comes back into view, and on a beat while it is in view, slow for what is named and quicker for the rest and wherever no names arrive.
What a page of a project reads by itself, a task's discussion, the record, a decision, the archive, the documents and the rules, hangs on its last event in the feed the keeper holds: read again when that is another, not tried again where it failed.
One read of a piece is under way at a time and a failed one is tried again; what others did is read at a pace, and what the window itself did at once.
No action names what is read after it, and a window out of view reads nothing.
Why: a count and the list under it disagreed because each re-read was written by hand beside an action, never tried again and never ordered; a rule that hangs on the client cannot be forgotten by a new page or action.
Rejected: a re-read named in each action, which is what failed; a query-cache library, a browser dependency for what a small module does; a timer of a page's own beside the keeper, which asks on and on for what has not changed and is one more rule to keep; reading on window focus, which fires at every click out of a plugin's frame.
Spec: [package.md](../architecture/package.md), "The package and custom consoles".

## ADR-0316: A window holds one stream of names, and reads what is named by its own request

While a window is looked at it holds one stream for the whole console, which says the names of what changed and nothing of what it changed to: a project, a list of the workspace, what is the person's own.
A process looks at the board once for all its windows when notifications of the database say that something changed, and asks the policy at that moment who may hear each name; whoever may not is sent nothing, not even an empty message.
What no event of the board says, a token or a mark of what was read, is told by the same notification with whom it is for.
There is no stream of a project's events beside it: a program reads them by number.
Over HTTP/1.1 the stream takes one of the six connections a browser opens to a host for all its windows, so a proxy speaks HTTP/2 to browsers ([deploy/README.md](../../deploy/README.md#behind-a-reverse-proxy)).
Any role of the database may send a notification, a plugin's among them: a process holds each thing it was told by one once, ten thousand at most, and past that lets its windows go, which come back and read everything.
Why: a stream for each project left everything else to timers, and every stream asked the database again on every change of any project; one look costs the same for one window as for thirty.
Rejected: contents in the stream, which spare some 1,000 small reads a minute for thirty busy windows and make a second, ordered way into every piece; a WebSocket, more to hold up where a window has nothing to send;
`ETag`, which spares bytes and no query, where thirty idle windows move 0.3 MB a minute; a slower pace alone, under which whole lists read every three seconds still take fifty seconds of the server's thread in a minute; the number of the feed's end in each message, which tells a reader how much happens where they may not look.
Spec: [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/changes?away=`".

## ADR-0317: A project's tasks are read whole once, and from then on by the number of its last event

A page that keeps a project's tasks reads them whole once, with the number of the last event they are no older than, and from then on asks what happened after that number and is answered the events and the tasks they are about.
It reads the board whole again where it is further behind than one page of events, or where the console never gave the number it holds, as over a database put back from a copy, and once in about half an hour: a category's or a member's new name, which stands on the tasks, is told by a name alone, and that may be lost.
What it holds is replaced by the number and the task's own moment, never by the order in which answers arrive.
Why: a board was read whole by every window on every event of its project, which was nearly every row and byte the console served, for the handful of tasks that had changed.
Rejected: `brief` for the board, which spares 46% of the bytes and none of the time, and opens a task without its body, so it is a change of its own; the changed tasks in the stream itself (ADR-0316); the changed tasks asked for by their ids, which the reader does not know before it has read the events.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET /api/v1/projects/<key>/tasks?state=&open=&archived=&category=&goal=&worker=&unassigned=&dueBy=&q=&limit=&offset=`"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/projects/<key>/events?after=&limit=&task=&run=&decision=&document=&goal=`".

## ADR-0125: A feed is read no further than its settled end, which its writers hold a lock for

Each of the two feeds, the console's events and the plugins', has its order: a table of the console's own that never holds a row, in a schema no other role may use.
One function writes each feed and locks its table shared inside the transaction, before the event is numbered; a reader asks to hold the table alone and never waits for it, through a function that gives the lock up within its one statement; where it is given, the highest number committed before is the feed's settled end.
No read by number goes beyond that end, and one that stops short of a committed event says so (`behind`); a process that knows no end yet reads nothing, and refuses a request for the feed.
Why: an event is numbered when it is inserted and seen when its transaction commits, so a reader that keeps the higher number as its place never reads a lower one committed later, a wake or a hook lost for good; any role of the database may take an advisory lock, and lock a table in a schema it may use.
Rejected: an advisory lock or a table in `public`, which a plugin's role can take; a reader that waits for the lock, behind which every writer queues; waiting at a gap in the numbers, which every failed write leaves; reading only events some seconds old, which still passes over a transaction open for longer;
a place kept by transaction number, which takes a column on both tables and another shape for every cursor.
Open: the console's other advisory locks stay any role's to take.
Spec: [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "Following a project by number"; [apps/console/README.md](../../apps/console/README.md), "Data model".
