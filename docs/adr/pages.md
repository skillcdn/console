# Decisions: pages

The pages of the default UI: their addresses and navigation, what a project's pages hold and how a list that grows is read and counted, the languages the pages speak, how a moment is written, and the front page with its tiles.
The sizes a widget comes in and the frame a plugin's page runs in are in [plugin-frames.md](plugin-frames.md), and the look of the pages in [look.md](look.md).
A member's own decisions and what they are told of are in [decisions-and-notifications.md](decisions-and-notifications.md), and a console of one's own in [cli.md](cli.md).
How these pages are kept is in [README.md](README.md).

## ADR-0010: The default UI's addresses name what they show, and every page and form has one

A project's pages stand under `/projects/<key>`, the word the REST API uses, and an address names what it shows: a task by its number, a decision by its id, a document by its path.
Every form has an address: the path says what is shown and the query how, so no segment of a document's path is reserved, and the one word the pages reserve under `/projects/` is a key no project may have.
The navigation has two levels, the tabs of the level the person is on and the person's menu, which leads to the workspace's pages from anywhere; a link to one of the console's addresses is followed in place wherever it stands, the history has one entry per step, and a form leaves none behind.
The components know nothing of the addresses but the links they are handed, so a custom console may keep its own.
Why: a form opened in place is lost by a reload and cannot be returned to, and a workspace's page among a project's tabs takes a person out of the project without saying so.
Rejected: a project's pages at the root, where every page of the workspace becomes a name no project may have; forms as reserved segments of a document's path, since a page may be called `edit`; the query for everything, which is no address a person reads or shares.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Tabs, sub-tabs and addresses".

## ADR-0271: A project's pages hold what is in hand, and what grows is read by the page that shows it

What a project's pages hold from the moment one opens is what is in hand: the current tasks, the decisions that wait, the goals and the members, each whole, and the newest page of the feed, each kept current (ADR-0304, ADR-0317).
What grows with every day the project lives, the record of the answered decisions, the runs, what happened to a task, is read by the page that shows it, the record and a task's history a page at a time, a task's runs and decisions with its discussion, and again on what happened to what it shows, which the number of the feed's last event of it tells and never the feed's length.
A listing is a page at a time for every reader, the command among them.
Why: nothing puts the decisions and the runs away, so reading them whole on every page and every event costs more with each day a project lives, and a bound on what is read hides what is past it.
Rejected: the runs and the record read brief, without bodies and reports, which is still every one of them on every event; the record kept whole up to a bound, where a project past the bound loses its oldest without a word.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [rest/decisions.md](../specs/rest/decisions.md), "`GET /api/v1/projects/<key>/decisions?open=&task=&limit=&offset=`"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/projects/<key>/events?after=&limit=&task=&run=&decision=&document=&goal=`".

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

## ADR-0275, ADR-0279: A list a press grows says how many a press shows of how many are left, as the listing counts

A list a press grows says how many a press shows of how many are left, whether the page holds the list or reads it from the console.
The listing behind such a list counts what its filter keeps and answers the count to every reader, asked for by no flag; the feed, which no press reads whole, is not counted.
A press reads one page, as long as the step it shows, and a page is one of three lengths by what a row of the list is (`PAGE_SIZE`, `RECORD_PAGE_SIZE`, `SHORT_PAGE_SIZE`).
The notifications are counted among those the member may still read, as their listing holds them, and no further than `COUNT_LIMIT`, which reads as that many or more.
Why: a press that says only that there is more says nothing of how long the list is; a count of every notification asks of each whether its member may still read it, and one that takes in what they may not disagrees with the list under it.
Rejected: a press that reads a page longer than it shows, whose unseen rows are read again or kept; the count behind a flag, or under a word of its own per list, more to learn for one number; whether a member may read a notification kept in its row, which is a question of the moment it is asked;
a count only where a listing's index holds it, by which a list is counted on one page and not on the next.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET /api/v1/notifications?unread=&limit=&offset=` and `POST /api/v1/notifications/read`".

## ADR-0012, ADR-0137: The pages speak the person's language, from packs that ship with the package

Every word the default console shows is in a language pack, the messages as one typed object, so that a pack is complete or does not compile.
A sentence with parts is a function of its parts, and a Korean one gives a name it carries the particle that name's last sound takes.
English is the source of the keys and Korean ships beside it, in the package; a component takes its words from a context, and a custom console passes packs of its own.
The language is the person's, kept on the person by a server that knows nothing of packs (ADR-0065), and dates and numbers follow it through the platform's own formatting.
The command stays English but for a plugin's own words, read in the person's language (ADR-0081).
Why: a console built from the package speaks the same languages of itself, a choice kept on the person follows them to another browser, and the command's words are read by agents and parsed by scripts.
Rejected: a translation library, a dependency and a syntax to learn for a few hundred words; the language in the address, which doubles every address; both forms of a particle after every name, where a wrong form after one reads better; Korean sentences written to need no particle, stiff in a feed read line after line;
a language library for how a Latin word is read, a dependency for what would still be a guess.
Spec: [packages/console/README.md](../../packages/console/README.md), "The components and the composition"; [package.md](../architecture/package.md), "The package and custom consoles"; [plugins/board.md](../specs/plugins/board.md), "The board".

## ADR-0065, ADR-0081: A plugin writes one text, in the language kept on a person or, failing one, the workspace's

What a plugin writes on the board for people is one text, kept as a person's own words are, in the language of whoever it is for: whoever may see a person may read their language.
The pages keep a person's language the first time they see them, the browser's, as if the person had chosen it; the menu changes it afterwards, and nothing else decides it: the server reads no `Accept-Language`.
A workspace has a language an administrator sets, one the console speaks or none: a fallback and nothing more, for whoever has none of their own, on the pages, in what a plugin writes and in the calls the console makes of a plugin.
Why: a text kept in every language is built for one reader who reads one, and the search, the feed and an agent read the text kept, not the one a person saw; people who work through a messenger and never open the pages have no language of their own.
Rejected: a map of translations beside the text, for those costs and the rules an edit of it needs; reading `Accept-Language` at sign-in, a second way to decide, which misses everyone signed in already; the administrator's own language as the default, a guess that changes with whoever administers; the console translating what a plugin wrote, since the console calls no model (ADR-0085).
Spec: [plugins/board.md](../specs/plugins/board.md), "The board"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`PATCH /api/v1/me`"; [rest/workspace.md](../specs/rest/workspace.md), "`PATCH /api/v1/workspace`".

## ADR-0135: A moment is written one way, with the year only where it is not this year's

The pages write a moment one way: the day and the time of day, the year with them only where it is not this year's, as a day alone is written, and the hour as the language writes one, on every page, the feed included.
A line of a conversation is read against the line before it, and a plugin's pages write a moment to the same rule.
Why: two moments of one page, or a moment and a day, must not disagree about how they are written; a moment a year old still says its year, so nothing is read as this year's that is not.
Rejected: the year always, four more digits on every row of every log for the year everyone is in; a clock of twenty-four on every page, which is not how the languages of the pages write an hour beside their other words; a relative moment, which goes stale on a page left open and is not what a record wants.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "The look".

## ADR-0061: The front page is one grid of tiles a person arranges by hand, each width for itself

The front page is one grid of square cells on which the projects and the plugins' widgets stand as tiles alike, each at a place of its own, and cells may stay empty.
A person arranges it by hand: a tile is taken up and put down on any cell, and each tile carries the way off the page and the few sizes it comes in (ADR-0059 for a widget's, ADR-0105 for a project's), and Done keeps what Cancel lets go.
What they arranged is kept on the person, each width of the grid for itself, with the tiles they took off, which stay off at every width; a tile they may not see for now keeps its place.
Nothing is kept for someone who has arranged nothing, and no layout comes from the manifests, which say of a widget only whether it comes before or after the projects and the size it starts at (ADR-0147).
Why: a person already knows how to arrange a screen of tiles, and a default layout beside theirs is a second arrangement to keep in mind.
Rejected: an order alone, packed by the browser, where a widget cannot stand at the right of an empty row; one layout for every width, where arranging on a phone undoes the desk; a corner to drag for the size, which would snap between the few sizes a tile has; an arrangement an administrator sets for a role, where the person at the page knows better;
a layout for the projects outside the grid, where they would stop being tiles a person moves.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`PATCH /api/v1/me`".

## ADR-0109, ADR-0147: The page nobody arranged stands as arranging shows it, and no size is chosen for a person

The front page is one page, looked at or arranged: where a person has arranged nothing, every tile they may see stands in the page's order, each at the size it starts at, at the first room from the top, so that beginning to arrange moves nothing and what is kept is what was shown.
No size is chosen for a person: no widget is drawn larger or smaller than the size it starts at, to lead the page or to close a row, and closing the gaps of a page moves tiles and changes no size.
A width nobody arranged, where another was, reads the same order at the sizes kept there, and a width a person arranged stands as they left it, what is new taking the first room.
While arranging, one press puts the page back as nobody arranged it, at every width and with every tile on it, a change like any other, which Done keeps.
Why: what a person sees while arranging is what they expect to keep, and a page composed to meet its edges needs sizes the tiles do not come in, so it is never the page arranging shows.
Rejected: a composed page for whoever arranged nothing, its boxes fractions of a cell, where no tile is put down without the others moving; composing on whole cells with the first widget as large as fits, still a size chosen for the person; putting back the width in front alone, which leaves the others arranged; closing a page up of itself when a tile leaves or comes, where the gap may be meant.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets".

## ADR-0105, ADR-0107: A project at a larger size is a glance at its board, read in one request

A project's tile comes as an icon, as a card, and at three larger sizes as a glance at its board: its figures, its tasks in progress, its goals ahead and what waits for review, as many rows as its room holds, each whole, with nothing cut and nothing scrolling.
A glance is one read, a route of its own that answers the figures and the rows of one moment to whoever may see the project: the console orders each list, cuts it at `GLANCE_ROWS` and says how many there are in all, and a row carries what a tile draws and no body.
A project itself carries nothing of its board's states, and the front page reads a glance only for the projects it shows at one, again each time it is shown.
Why: a person who opens the console to see how a project stands otherwise goes into its board, project after project.
Rejected: a project at every size a widget has, where the largest has more room than a project has things to say; the counts on the project and the rows through the board's own listings, which tell of different moments, are paid for on every read of a project, reach a plugin that reads the projects, and are cut before they are ordered.
Spec: [rest/projects.md](../specs/rest/projects.md), "`GET /api/v1/projects/<key>/glance`"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets"; [packages/console/README.md](../../packages/console/README.md), "The components and the composition".
