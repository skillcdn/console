# ADR-0251: An event names the comment or the run it is about, and a plugin reads that one

- Status: Accepted
- Date: 2026-12-14

## Context

A plugin that carries what the board tells to where people are, a messenger's, had the feed's line to carry: the first line of a comment or of a verdict's words, a hundred and forty characters with the marks taken out. A comment of several paragraphs, one that opens with a list, a task sent back with "three things to fix" and the three below it, said nothing there, and its reader opened the console for each. The plugin could not read further: its context had no read of a comment, and the discussion whole, up to `MAX_COMMENTS_PER_TASK` comments, is too much to fetch for one line told.

The move a run's end makes of its task had the same gap from the other side. Whoever judges a task is told that it is up for review; what the run said at its end was on the run, and the move named no run, so a plugin guessed the run by its time, as the board's own wakes do, and read it with a second call.

## Decision

1. **An event names what it is about by its id.** A `task.commented` carries the comment's id in `data.commentId`, and so does the `task.moved` of a verdict given with words, whose words are that comment ([ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)). A `task.moved` that the end of a run made names the run in the event's `runId`, the column the events of a run have always had.
2. **A move to review carries how its run ended, as a move out of review carries its verdict.** Where the end of a run puts the task up for review and the run ended with words, the move holds their first words in `data.excerpt`. A move a person makes by hand names no run and quotes nothing.
3. **A plugin reads the one comment, `ctx.console.comments.get(id)`,** with `board:read`: the words whole, who wrote them, the agent they wrote through and the files put in it by name. It is read as an item named by its id is, a decision or a run: of a project the plugin reaches, and in a person's call of one the person may see; `null` otherwise, as for an id of nothing.
4. **No capability is added for it.** `board:read` is consented to as the tasks, decisions, runs, pages and events of the plugin's projects, and a task's discussion is the task's: the event that names the comment already hands the plugin its first line. The words of the consent stay as they are.
5. **The feed says the same to everyone.** The ids ride in the event's `data` as the API answers it, so a page, the command and a hook read one thing; a hook receives `data` with `board:read`, as before.

## Consequences

- A plugin that tells of a comment or a verdict quotes as much of it as its reader needs, with one read of one row; one that tells a judge a task is up for review says how the run ended from the event alone, and reads the words whole with `ctx.console.runs.get(runId)`.
- `GET .../events?run=<id>` answers the move a run's end made among what the run did.
- An event written by a console of before names no comment and no run on a move: a plugin that reads `commentId` falls back to the excerpt where there is none. `ctx.console.comments` is left out by a console older than 0.7.0.
- The board's own wakes still find the closing run and the comment by what they found before; they may read the ids instead in a change of their own.
- **Rejected:** the comment's body whole in the event (an event is a line of a feed, kept and replayed, and `MAX_BODY_LENGTH` in each is the discussion written twice); a longer excerpt with its marks (any length is too short for some comment, and the feed's line is what the pages show); a listing of a task's comments for plugins (a whole discussion read for one line told); a capability of its own (nothing opens that `board:read` did not).
