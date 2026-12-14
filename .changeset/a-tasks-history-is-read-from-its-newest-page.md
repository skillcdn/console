---
"@skillcdn/console": patch
---

Breaking: a task's page no longer reads everything that happened to the task, a hundred events a request one after the other, and reads it again on every event of the task. It reads the newest hundred, then what happened before them when asked, with "Show what happened before" under the last, and on an event of the task only what followed (ADR-0271). `GET /api/v1/projects/<key>/events` takes `before=<n>` with `latest=true`, the newest of those before event `n`, and the client's `events` takes `before`. The `taskHistory` action of `useConsoleData` answers a page, `{ items, earlier }`, and takes `before`; `taskHistoryAfter` reads what followed an event. `EventFeed` takes `onEarlier`, offered once every event given is shown.
