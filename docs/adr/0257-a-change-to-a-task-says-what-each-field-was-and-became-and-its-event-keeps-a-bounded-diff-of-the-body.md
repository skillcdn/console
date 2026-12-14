# ADR-0257: A change to a task says what each field was and became, and its event keeps a bounded diff of the body

- Status: Accepted
- Date: 2026-12-14

## Context

A `task.updated` named the fields that changed and nothing of them. Whoever was told of the change, on the bell, at a messenger through a plugin, read "the due day and the body changed" and opened the console to learn to when, and which sentence. A plugin could not do better: the task as it was before is nowhere once it is changed, and the task as it is when the event arrives, seconds later, may have changed again and is no longer this change's.

The values before exist at one moment, under the lock the change is made under. Kept there or not at all.

## Decision

1. **The event keeps what each field was and became.** A `task.updated` carries `changes` beside `fields`: for `title`, `priority`, `startsOn`, `dueOn`, `category` (its key), `goalId`, `parentId` and `reviewer` (a member's id), `{ from, to }`, `null` standing for none; for `workers`, the ids `added` and `removed`. `links` is named in `fields` alone. `fields` and `workersAdded` stay as they were, so that whoever reads those reads on.
2. **Of the body, the lines that changed.** `changes.body` is `{ diff, added, removed, cut? }`: the lines as a unified diff spells them, a head for each run of changes, a line of context around it, `-` before a line taken out and `+` before one put in. The form is the one tools and people already read, and a plugin puts it in a block of code as it is.
3. **Within a bound, and said to be cut.** The diff is at most `MAX_BODY_DIFF_LENGTH` characters (2,000) and ends at the end of a line; a line past `MAX_BODY_DIFF_LINE_LENGTH` (200) ends in `…`; `cut: true` says that either happened. `added` and `removed` count the lines of the whole change. The comparison costs no more than a million pairs of lines: past it the lines between the first and the last that differ are told as taken out and put in whole, which is still true of the change.
4. **Ids and keys, never names.** A member is an id, as `workersAdded` is, a category its key, a goal and a parent their ids: the event says what the board keeps, and whoever tells of it reads the name it shows where it may read one.
5. **The pages' activity is left as it is.** It names the fields in the words of each language pack, and saying a value there is a matter of those words and of the pages, changed in a change of its own.

## Consequences

- A plugin that tells of a change elsewhere says "due 20 December → 24 December" and shows the lines of the body that changed, from the event alone. An event written by a console of before 0.7.0 has no `changes`, and a plugin told by one names the fields, as before.
- **What is taken out of a task stays in the feed.** A title as it was, and the lines taken out of a body, up to the bound, are kept by the event for as long as the feed is, and read by whoever reads the project's feed: the people who could read the task before the change, and a plugin's hook with `board:read`. Nobody new reads them, but an edit no longer removes what was written: a secret pasted into a task is rotated, as one pasted anywhere is, and is not undone by editing it out.
- The feed grows by what changed: at most the bound for a body, and a line for each short field. A listing of notifications carries the same for each change it lists.
- **Rejected:** the body before and after, whole (twice `MAX_BODY_LENGTH` in an event for one word changed); a diff by word or by character (long to compute on a hostile text, and no form a reader knows); the values read by the plugin when the event arrives (they are the task's now, not this change's); a history of a task's versions, as a page keeps (a larger thing than a notification needs, and its own decision).
