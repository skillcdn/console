---
"@skillcdn/console": patch
---

A plugin with `board:read` reads the pictures in a comment and in a run's closing words, as previews the console draws: `ctx.console.comments.file(commentId, fileId, { preview })` and `ctx.console.runs.file(runId, fileId, { preview })`, at a size of `PREVIEW_EDGES`, as `ctx.console.decisions.file` answers one of a decision. They reach as far as the words do: `null` where the comment or the run may not be read, for a file that is not its own, and for a file of a run its `summary` does not place. `placesFile(text, name)` says whether words place a file, as the pages read it. The words an administrator consents to `board:read` with say so. A test context refuses both calls until the test gives them (`console.comments.file`, `console.runs.file`).
