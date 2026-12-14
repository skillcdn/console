---
"@skillcdn/console": patch
---

The move a run's end makes of its task says which run and how it ended. A `task.moved` written when a run ends names the run in the event's `runId`, and where it puts the task up for review and the run ended with words, `data.excerpt` holds the first of them, as a move out of review holds the first words of its verdict. A plugin that tells a judge of a task up for review reads them from the event, and the words whole with `ctx.console.runs.get(runId)` (`summary`). A move made by hand names no run, and `GET .../events?run=<id>` now answers the move among what the run did.
