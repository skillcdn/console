# ADR-0271: A project's pages hold what is in hand, and what grows with every day is read by the page that shows it, a page at a time

- Status: Accepted
- Date: 2026-12-14

## Context

A project's pages hold, from the moment one of them opens, what the default console calls the project: its tasks, its decisions, its goals, its runs, its members and the newest page of its feed; and on every event of the project the lists are read again, "the boring way to be right". Some of those lists are bounded by what the work in hand is. The current tasks are the board, and the archivist puts a closed task away after its days ([ADR-0029](0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md)); the goals are at most `MAX_GOALS_PER_PROJECT`; the members are the project's people; the feed keeps its newest two hundred events.

Two of them grow with every day the project lives, and nothing puts them away:

- **The decisions.** Every decision ever raised was read, page after page of five hundred, up to ten thousand, each with its context, options, answer and what followed, on opening any page of the project and after each event. The pages show the waiting ones on the board's tab and the decisions page, the record twenty to a page, and those about one task on its page.
- **The runs.** The newest five hundred runs of the project were read with every report, up to five hundred a run, to show on a task's page the runs on that task. A task whose runs were older than the project's newest five hundred showed none.

A task's page read what happened to the task whole, a hundred events a request, one request after the other, and read it all again on any event of the task. The pages that read by themselves read again "whenever the project's feed grows", by the feed's length, and the feed stops growing at two hundred: past that, nothing was read again until the page was opened anew.

## Decision

1. **What a project's pages hold is what is in hand**: the current tasks, the decisions that wait for their answer, the goals, the members and the newest page of the feed; read when a page of the project opens and again on its events, as before. `useConsoleData` answers those; it answers no runs, and its `decisions` are the waiting ones.
2. **What grows with every day is read by the page that shows it, a page at a time.** The record of the decisions, the answered, is read twenty to a page by the decisions page, with how many it holds (`total` on `GET /api/v1/projects/<key>/decisions`, and `open=false` for the answered alone); a page past the end goes to the last. A decision's page reads an answered decision by itself; that there is none is said apart from a read that failed. A task's page reads the runs on the task and the decisions about it together with its discussion, the thread they are shown in ([ADR-0024](0024-a-task-carries-a-discussion-of-comments-with-their-files-read-as-one-thread-with-the-runs-and-the-decisions.md)), and says them not to have been read together.
3. **A page reads again on what happened to what it shows**, by the number of the last event of it the feed brought: a task's page on the events of the task, a decision's on that decision's, the record on any decision's; a page that reads on any event of the project reads by the number of the feed's last event, never by its length.
4. **What happened to a task is read from its newest page**, a hundred events: the page before it when the reader asks, under the last shown (`before` on `GET /api/v1/projects/<key>/events`, with `latest`), and from then on what happened after the last the page holds, as the feed tells of it.
5. **Nothing else changes for the command and the API**: a listing was already a page at a time (`limit`, `offset`, `more`), and the command reads one page and says where the next begins.

## Consequences

- Opening a project's page reads the decisions that wait and none of the record, and no run at all; an event of one task reads nothing again for the page of another.
- A task's page reads one page of what happened to it, however long it has lived, and on an event of it only what followed.
- The record is read again on every event of a decision, a page of twenty and a count; the waiting decisions are read as the project's lists are.
- A page of one's own that read `data.runs` or the answered decisions in `data.decisions` reads them with the client, `client.project(key).runs({ task })` and `decisions({ open: false, limit, offset })`: a change for whoever installs it, said in the changeset.
- Rejected: the runs and the record read brief, without bodies and reports (still every one of them, on every event); a count only where a page asks for it (every reader of the listing gets one more number, and no query flag to learn); keeping the record whole up to a bound (a project past the bound loses its oldest without a word).
