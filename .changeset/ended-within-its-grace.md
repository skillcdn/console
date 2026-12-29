---
"@skillcdn/console": patch
---

A console that is told to stop has ended when `SHUTDOWN_GRACE_SECONDS` are over, its `worker` too.
What a job, a request, a plugin's statement or the start itself still waits for then is cut off, at the database as well: while a long migration held a table, a stop took half a minute and more, and the platform killed the process.
Where nothing is slow it ends as soon as the last answer is out: a page left open, which keeps its connection, held it until the grace was over.
The `compose.yaml` of the smallest install gives the console that time: docker killed it after ten seconds, whatever its grace was.
