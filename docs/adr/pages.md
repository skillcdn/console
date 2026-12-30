# Decisions: pages

The pages of the default UI: their addresses and navigation, the languages the pages speak, how a moment is written, the front page with its tiles, and what someone new meets on the first pages.
What the pages read and how it stays current is in [live-pages.md](live-pages.md).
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

## ADR-0012, ADR-0137: The pages speak the person's language, from packs that ship with the package

Every word the default console shows is in a language pack, the messages as one typed object, so that a pack is complete or does not compile.
A sentence with parts is a function of its parts, and a Korean one gives a name it carries the particle that name's last sound takes.
English is the source of the keys and Korean ships beside it, in the package; a component takes its words from a context, and a custom console passes packs of its own.
The language is the person's, kept on the person by a server that knows nothing of packs (ADR-0065), and dates and numbers follow it through the platform's own formatting.
The command stays English but for a plugin's own words, read in the person's language (ADR-0081).
A runner's line on a session's record carries its name and its values, as a refusal its code, and the page says it by the pack.
Why: a console built from the package speaks the same languages of itself, a choice kept on the person follows them to another browser, and the command's words are read by agents and parsed by scripts.
Rejected: a translation library, a dependency and a syntax to learn for a few hundred words; the language in the address, which doubles every address; both forms of a particle after every name, where a wrong form after one reads better; Korean sentences written to need no particle, stiff in a feed read line after line;
a language library for how a Latin word is read, a dependency for what would still be a guess;
a runner's line known by its English, which breaks with a word changed.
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
Nothing is kept for someone who has arranged nothing, and no layout comes from the manifests, which say of a widget only whether it comes early or late among the widgets and the size it starts at (ADR-0147, ADR-0348).
Why: a person already knows how to arrange a screen of tiles, and a default layout beside theirs is a second arrangement to keep in mind.
Rejected: an order alone, packed by the browser, where a widget cannot stand at the right of an empty row; one layout for every width, where arranging on a phone undoes the desk; a corner to drag for the size, which would snap between the few sizes a tile has; an arrangement an administrator sets for a role, where the person at the page knows better;
a layout for the projects outside the grid, where they would stop being tiles a person moves.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`PATCH /api/v1/me`".

## ADR-0109, ADR-0147: The page nobody arranged stands as arranging shows it, and no size is chosen for a person

The front page is one page, looked at or arranged: where a person has arranged nothing, every tile they may see stands in ADR-0348's order, each at the size it starts at, at the first room from the top, so that beginning to arrange moves nothing and what is kept is what was shown.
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

## ADR-0346: A workspace says one line and one link to whoever cannot sign in, read by anyone as text

An administrator writes a line and an address on the workspace's settings, and the sign-in page shows them under its ways in, or inside the refusal of an account that is in no listing: where someone asks to be let in.
Nothing written shows nothing, and the page is as it was.
They are answered to anyone with the workspace's name, so they are text and an address over `https` and nothing else: parsed and bounded at the edge, drawn as text, the link opened apart with `noopener noreferrer`.
One rule says what the console takes and what its pages show, asked by the API, the form, the command and the pages: an address has two slashes and a host written in letters, digits, hyphens and dots, with no user or password, and a line has something a reader sees and no character that hides.
The sentence under a way in names the listing too: the organization's members or a domain's accounts, and the people an administrator added.
Why: someone who came by a public invitation and is no member yet met a page that said who may sign in and ended there, and a refusal that named nobody to ask.
Rejected: a paragraph in Markdown, which is markup read without a session; a setting of the deployment's environment, which an administrator cannot change; an address of any scheme, where the page vouches for what it cannot see; a form to ask from on the sign-in page, which nobody is signed in to answer.
Spec: [rest/workspace.md](../specs/rest/workspace.md), "`PATCH /api/v1/workspace`"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/me`".

## ADR-0347: What the console keeps is said on a page anyone reads, in the console's own sentences

`/kept` says what is stored of a person, of an agent account and of whoever writes at a messenger where one reads without being a member (ADR-0354), who reads it, for how long and how it is removed: to whoever is asked to sign in, from the sign-in page before they do, and to every member, from their menu.
The sentences are the console's own, each of what the code does, in every language the pages speak, with the figures read from the constants the code keeps; what a deployment sets, how long a sign-in lasts or its log is kept, is said as set by whoever runs it.
A test of the app lists every table of the console's schemas with the rows that say what it holds of a member, or with why it holds nothing of one, and of the tables that keep facts of a member every column under its row, so that a table or such a column added later fails until a sentence covers it.
Those are all but the tables one row says whole, what a member writes and what a plugin keeps; and the cookies the console leaves in a browser, which keeps nothing else of it, are listed the same way.
That a row's words are true of what stands under it stays for a reader.
Read before signing in, the page leads on to the sign-in page, by the workspace's name.
An installation adds two things of its own on the workspace's settings, shown under them: whom to ask, in a line, and the `https` address of a policy of its own.
Removal names what an administrator does, taking a member out and erasing one who is out (ADR-0352), and no command.
Why: people recruited in public are asked for an account at their identity provider before anyone told them what is kept of it, and whoever runs an installation otherwise has nowhere to say whom to ask.
Rejected: a policy the installation writes alone, which says nothing where nobody wrote one and is held to no code; a document in the repository, which whoever signs in never opens; a page of Markdown an administrator edits, markup read without a session.
Spec: [architecture/package.md](../architecture/package.md), "The package and custom consoles"; [rest/workspace.md](../specs/rest/workspace.md), "`PATCH /api/v1/workspace`".

## ADR-0348: The first pages say the next step: no project, a project one was put in, no agent

A member in no project is told so at the top of the front page, and how one comes to stand there; an administrator, who sees every project, is told there is none yet, with the way to make the first.
On the page nobody arranged the projects come first, in rows of their own, and the widgets stand under them: a manifest's `home:top` and `home:bottom` order the widgets among themselves.
A page with any width arranged stands as it stood: what its person has not seen yet takes the first room in the order every page had before, the widgets placed at the top, the projects, the other widgets, and a test holds the placement of such a page to that of the code before this decision.
Whoever is put in a project is told, under a notification kind of its own, `added`, on for a person and for an agent account, for which it waits (ADR-0214).
Over a board, a person with no agent connected and no agent account to look after reads one line with the way to connect one, and the agents' page opens on the connected agents for whoever has no account to look at, unless its address names a view.
They close that line once and read it on no board again: that it is closed is kept with the person, as their language is, so it holds in every browser of theirs; the way to connect an agent stays on the agents' page.
Why: someone new met a page called Projects that showed a plugin's tiles, was told nothing when a project became theirs, and found the way to connect an agent behind the tab that opens second.
Rejected: a guided tour, a second set of pages to keep true; the projects first by order alone, where a large widget beside a row of icons leaves a hole; telling of a project by mail alone, which an agent account does not read; the closed line remembered by the browser, where it is back on the next device; a line that goes by itself after some days, for whoever had not come to it yet.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET` and `PUT /api/v1/notifications/settings`".
