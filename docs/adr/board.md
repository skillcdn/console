# Decisions: the board

A task and its plan: the days and the moments, categories and goals, the owner and the workers, the archive, who did a thing and through which agent, what a change records; then how the pages read time, this week and the marks of a calendar.
A run, who judges a task and which tasks are a member's are in [runs-and-reviews.md](runs-and-reviews.md); a decision, and who is told of what, in [decisions-and-notifications.md](decisions-and-notifications.md).
A task's discussion and its files are in [documents-and-files.md](documents-and-files.md); how a list that grows is paged is in [pages.md](pages.md), and the parts a page is drawn with in [look.md](look.md).
How these pages are kept is in [README.md](README.md).

## ADR-0019, ADR-0026: A plan is days people set, the board keeps the moments, and categories and goals shape the work

A task and a goal are each planned in two calendar days, a start and a day due, which people set; what happened to a task is two moments the board writes itself as the task moves, and neither is written from the other.
A category is the workspace's word for a kind of work, kept by an administrator, its colour a name from a fixed list, and a task or a goal carries one or none.
A goal is a project's, set by an owner of it: it keeps no moments and no progress, since an owner says when it is reached and its progress is read from its tasks counted by state; a roadmap is its goals read as months.
Why: the board knows the moment a task was done, so nobody types it and nobody takes a plan for a fact; a kind of work kept at the workspace means the same on every board; a goal is an outcome and not a sum, and it spans months, not days.
Rejected: a planned start kept in step with the actual one, since a manager needs both; categories for each project; a stored percentage on a goal, which drifts from the board as it is written; labels or tags, which grow until they mean nothing; an assignee on a goal, whose people are on its tasks; a goal across projects, since the project is the unit of work and of permission;
goals as bars on the month grid, which holds days where a goal spans months.
Open: a roadmap across projects, and whether a goal has an owner of its own.
Spec: [vocabulary.md](../architecture/vocabulary.md), "Vocabulary"; [rest/workspace.md](../specs/rest/workspace.md), "`GET /api/v1/categories`"; [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET .../goals/<id>` and `PATCH .../goals/<id>`".

## ADR-0037: A task has one owner and any number of workers, and what is set on a task is found by search

A task has one owner, who answers for it, and any number of workers within `MAX_WORKERS`: the members at work on it, in the order they came to it.
The API takes the workers whole, and a run that takes a task adds its member beside those there are; a task counts for each of its workers wherever a page asks whose it is, and which tasks are a member's beside those is ADR-0253.
The task another is part of and the goal it works towards are found by a search of titles, a page at a time, in a form as on the command: a form is given a search and nothing of either listing, while the pages go on holding the current tasks whole (ADR-0271).
Why: work is shared by two or three, so one assignee makes the board say less than the truth and a second take wipes the first off the task; a form that needs the whole listing gets slower as the organization works more.
Rejected: the owner as one of the workers, since the one answers for the task and the others do it; a fixed number of worker columns; a picker over the lists the page holds; the database's text search for a title, a line in which a person expects each word found as a substring; a search that reads the archive too, since what a new task is part of is a current one.
Open: a cursor in place of the offset, should a listing outgrow it.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`POST /api/v1/projects/<key>/tasks`"; [cli/tasks-and-goals.md](../specs/cli/tasks-and-goals.md), "Commands for work, tasks and goals".

## ADR-0029, ADR-0030: A task is put away by a moment the board keeps, from any state, and stays open by its number

Putting a task away is a moment the board keeps on it, not a state: the task keeps its state, its runs, decisions, comments and events and its place in its goal's count, is never deleted, and is brought back as it was.
A task put away is out of the board, the listings and the calendars, in an archive that is a listing of its own, and answers at its own address still.
Whoever may work in a project puts a task away from any state, and an open task goes only where a member puts that one away: an owner puts a goal's done and dropped tasks away, and the console of itself only what is done or dropped and untouched for `TASK_ARCHIVE_AFTER_DAYS`, a number of the deployment's configuration.
Why: a board keeps every task it ever had, so the closed come to outweigh the open; an idea not taken up would otherwise be dropped, which writes a decision nobody made; an open task put away by a schedule goes out of sight of the people it waits for.
Rejected: deleting closed tasks, since the board is the record; a state `archived`, or a state or a flag for not now, since a task put away is still what it was and its goal counts it so.
Open: the period as a setting of the workspace.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`POST .../tasks/<id>/archive`, `POST .../tasks/<id>/restore` and `POST /api/v1/projects/<key>/tasks/archive`"; [deploy/README.md](../../deploy/README.md), "Environment contract".

## ADR-0056: A record that names who did a thing names the agent they did it through

A record that names the member who did a thing names beside them the agent they did it through, by the name of its token, or nobody where they did it themselves, as an agent account does on a session of its own (ADR-0084), and the plugin where one acted.
The record people read says so, on the pages, in the command and in the API, as every event of the feed does, and a new record of a member's doing carries it from the start; a document names its maker alone, since its first version names the agent.
A record that names a member as what an act was about names no agent: a project's member, a task's worker, a decision's decider, the holder of a plugin's role; the feed says who added them and through what.
Why: whether a person chose, or their agent wrote what it took to be their choice, is what such a record exists to tell, and the pages that show a decision do not read the feed.
Rejected: the feed as the only record, since an audit would join two records to learn one fact; a flag without the agent's name, which is what tells one of a member's agents from another; the agent on subjects, since a member added through an agent is still the member.
Spec: [code.md](../agreement/code.md), "Conventions"; [rest/decisions.md](../specs/rest/decisions.md), "`GET .../decisions/<id>?wait=` and `POST .../decisions/<id>/answer`".

## ADR-0257: A change to a task keeps what each field was and became, and a bounded diff of its body

The event of a change to a task keeps, beside the names of the fields that changed, what each was and became, read under the lock the change is made under.
Of the body it keeps the lines that changed, as a unified diff within `MAX_BODY_DIFF_LENGTH` that says where it was cut; a member, a category, a goal and a parent are said by id or by key, never by name.
What is taken out of a title or a body stays in the feed, of a body within that bound, for whoever may read the project's feed: an edit is no way to remove a secret pasted into a task, which is rotated.
Why: whoever is told of a change otherwise opens the console to learn to what, and the values before exist at one moment only: once the task is changed they are nowhere, and when the event arrives the task may have changed again.
Rejected: the body before and after whole, twice `MAX_BODY_LENGTH` in an event for one word changed; a diff by word or by character, long to compute on a hostile text and no form a reader knows; a plugin reading the values when the event arrives, which are the task's then and not this change's; a history of a task's versions as a page keeps one, a larger thing and a decision of its own.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET /api/v1/projects/<key>/tasks/<id or number>` and `PATCH .../tasks/<id>`"; [plugins/events-hooks-and-jobs.md](../specs/plugins/events-hooks-and-jobs.md), "Events, hooks and jobs".

## ADR-0039: This week is the plan's unit, and the week begins as the workspace says

Wherever the board counts what is due soon, it counts this week: the days from today through the last day of the week, on every page and in the command alike.
The week begins as the workspace's one setting says (ADR-0035), and no person and no command has one of its own.
Left to the system, it begins as the reader's device has it, by its language and region: on the pages, in a plugin's frame and in the command.
An agent account's briefing of its week, which the console sends and no device reads, comes on Monday then.
A task's own due badge is a word about that task and no count of the week.
Why: an organization plans its work in weeks, and seven days from a Wednesday is not what the week's planning is about; a second way to say when a week begins has two settings mean one thing.
A language a person chose says what they read and names no region, so it is asked only where no device is; and a briefing is of the working week ahead, where a calendar's first column is a region's habit.
Rejected: the chosen language before the device, by which everyone who reads English begins on Sunday; the briefing by the account's language, a Sunday for every account of a console that set nothing;
a week start for each person, under which the board's counts differ between people of one workspace; a week start as a flag of the command; seven days kept beside the week, two meanings of soon.
Spec: [cli.md](../specs/cli.md), "The commands"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/me`"; [the-boards-wakes.md](../specs/runner/the-boards-wakes.md).

## ADR-0159: A task with no day of its plan lies on a calendar where it was worked, and nothing is written

A task with no day of its plan lies on every calendar on the days it was worked, read from the moments the board keeps and from the end of its last run.
One function reads them for a project's month, a goal's and the week of a plate, and nothing is written: the plan stays as people left it, such a task still has no day set and is never late, and a task with a day of its plan lies on its plan whatever happened to it.
Why: much work is never planned in days, since an agent writes a task and takes it at once and leaves the plan to the person, so a calendar of the plan alone shows an agent account that works every day an empty week.
Rejected: the command, the rules or the console writing today as the start day of a task taken, a plan nobody made, not told afterwards from one a person set (ADR-0019); a task lying through the days it waits for its review, since a verdict is no day of work; a moment of its own for going up for review, a second record of what the runs say;
a calendar of what happened beside that of the plan, two pages for one week; a task dropped or given back lying through the day it was last changed, which any later change would move.
Open: whether a bar that is a record, not a plan, gets a look of its own.
Spec: [packages/console/README.md](../../packages/console/README.md), "The components and the composition"; [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET /api/v1/projects/<key>/tasks?state=&open=&archived=&category=&goal=&worker=&unassigned=&dueBy=&q=&limit=&offset=`".

## ADR-0274, ADR-0276, ADR-0282, ADR-0286: A calendar says by a mark's shape a member's part in a task, and by its fill whose turn it is

On every calendar and at every width a mark's shape says the part in a task of the member it is narrowed to or whose week it is: a dot, a project's mark for it or a bar for work, and the icon pack's stamp in the dot's place for a task shown for its review (ADR-0253); narrowed to nobody, every mark is work.
Its fill says whose turn it is: filled while it is theirs, the stamp inked whole while the verdict is its judge's now; open while a task up for review is off its workers' hands; paler and struck through once it is over.
A task they both work on and judge is shown for its review while its verdict is theirs, and a goal's target day is the icon pack's flag.
Beside the categories' colours the legend says only the marks the calendar draws, drawn as the days do, and no word on a calendar addresses its reader.
Why: a member looks on a day for what is on their hands, and what a page marks is read from the mark: a ring for a task shown for its review reads as a dot drawn wrong.
Rejected: a word or a badge of the state on each item, for which a phone's day has no room; a glyph for a task that waits or a mark for every state, more shapes to learn where the card says the state; a dot kept beside the stamp on a wide calendar, its fill meaning one thing there and another on a phone;
a late task's project mark ringed in the danger colour, which would say it is off its workers' hands.
Spec: [packages/console/src/styles/README.md](../../packages/console/src/styles/README.md), "The catalogue"; [packages/console/README.md](../../packages/console/README.md), "The components and the composition".
