---
"@skillcdn/console": patch
---

A plugin reads the one comment an event is about. A `task.commented` names its comment in `data.commentId`, and so does the `task.moved` of a verdict given with words, whose words are that comment; `ctx.console.comments.get(id)` (`board:read`) answers it whole, with who wrote it and the files put in it by name, where the event holds the first line alone. It answers `null` for a comment of a project the plugin is not on, and in a person's call for one they may not see. `createTestContext` takes `console.comments`. A console older than 0.7.0 names no comment on its events and leaves `ctx.console.comments` out: read `commentId` first, and quote the excerpt where there is none.
