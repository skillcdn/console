---
"@skillcdn/console": patch
---

A change to a task says what changed. A `task.updated` carries `changes` beside `fields`: `{ from, to }` for the title, the priority, the days, the category (its key), the goal, the parent and the reviewer (ids, `null` for none), `{ added, removed }` for the workers, and for the body the lines that changed as a unified diff, within `MAX_BODY_DIFF_LENGTH` characters and marked `cut: true` where that cut it, with the lines put in and taken out counted (`restTaskChangesSchema`, `RestTaskChanges`). A plugin's hook reads them in `event.data.changes` with `board:read`, the values of that change and not the task as it is when the event arrives. An event of a console older than 0.7.0 has none: name the fields then. What is taken out of a title or a body is now kept by the feed, for whoever reads the project's feed.
