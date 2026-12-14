---
"@skillcdn/console": patch
---

Breaking: a task's page no longer reads everything that happened to the task, a hundred events a request one after the other, and reads it again on every event of the task. It reads the newest fifty, then the fifty before them as the press under the list goes past what it holds, the one press saying how many it shows of how many are left, and on an event of the task only what followed (ADR-0271, ADR-0275). `GET /api/v1/projects/<key>/events` takes `before=<n>` with `latest=true`, the newest of those before event `n`, and the client's `events` takes `before` and `limit`. The `taskHistory` action of `useConsoleData` answers a page, `{ items, earlier }`, `earlier` how many happened before it, `undefined` where a console from before counted none, and takes `before`; `taskHistoryAfter` reads what followed an event. `EventFeed` takes `earlier` and `onEarlier`, which its press calls once every event given is shown.
