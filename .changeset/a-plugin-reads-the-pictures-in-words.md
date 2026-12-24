---
"@skillcdn/console": patch
---

A plugin with `board:read` reads the pictures in a comment and in a run's closing words, as previews the console draws: `ctx.console.comments.file(commentId, fileId, { preview })` and `ctx.console.runs.file(runId, fileId, { preview })`, at a size of `PREVIEW_EDGES`, as `ctx.console.decisions.file` answers one of a decision. They reach as far as the words do: `null` where the comment or the run may not be read, for a file that is not its own, and for a file of a run its `summary` does not name, as an image or a link. `placesFile(text, name)` of `@skillcdn/console/api` says whether words name a file so. The words an administrator consents to `board:read` with say so. A console of before this version refuses both calls with `plugin.invalid_args`: a plugin that makes them names this version as the least in its manifest's `console`. A test context refuses both calls until the test gives them (`console.comments.file`, `console.runs.file`).
