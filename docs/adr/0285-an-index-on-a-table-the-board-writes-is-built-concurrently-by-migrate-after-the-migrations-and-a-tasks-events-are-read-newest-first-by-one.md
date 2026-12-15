# ADR-0285: An index on a table the board writes is built concurrently by `migrate`, after the migrations, and a task's events are read newest first by one

- Status: Accepted
- Date: 2026-12-15
- Concerns [ADR-0125](0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md) (the feeds' order) and [ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md) (a task's history read a page at a time).

## Context

The measuring for [ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md) saw that the newest page of a task whose events are old is read back through the newer events of the whole feed. It was measured again on an invented board of 50,000 tasks in one project and a million events, twenty thousand of them one task's, all early in the feed. The planner knows that the task has many events and expects to meet fifty-one of them soon when it walks the feed back from its newest number. It walked back through 880,205 rows before it met them, in 268 ms. A task with few events is read through `events_task_idx` and sorted, in a tenth of a millisecond. An index on `events (task_id, id)` reads any task's events newest first.

Every write of the board inserts into `events`, and a migration runs in one transaction while the version before still serves. An index built there holds the table shared for as long as the build takes, and every write waits for it. On the million events, a writer inserting every ten milliseconds waited 0.74 to 0.80 s, the whole build, and the wait grows with the table. PostgreSQL builds an index without that hold only `concurrently`, which runs in no transaction block, and the migrator runs every pending migration in one.

## Decision

1. **An index on a table the board writes all the time is built beside the running console, not by a migration.** It is listed in `apps/console/src/db/indexes.ts` (`BUILT_INDEXES`) with its statements written out, and it is in neither the schema nor its migrations.
2. **`migrate` builds it after the migrations**, on the same connection and still holding the migrations' lock, outside any transaction, with `create index concurrently`. It looks first:
   - one that is there and valid is left alone;
   - one that is not valid, left by a build that ended halfway, is dropped concurrently and built again;
   - one that is missing is built.
3. **A build that fails is said, and the run goes through.** A build waits at most a minute for a lock, which is longer than any transaction of the console's own that writes may last.
   - `migrate` logs `indexes built`, naming those it built (`built`) and counting those it could not (`failed`).
   - Where one failed, the line is an error, with the index and what the database said (`left`). The others are built, and the exit code is as before.
   - The next run builds what failed. An index is a way to read faster, and a deployment is not stopped for one.
4. **A run of the migrations asks for their lock and never waits for it in a statement.** It asks again every tenth of a second, for ten seconds as before.
   - A statement that waits holds a snapshot, and a build waits for every older snapshot in the database.
   - So the run that held the lock waited for the one that waited for it. The database ended the build as a deadlock, which a test saw.
5. **The first such index is `events_task_order_idx`, on `events (task_id, id)`.**

### The feeds' order

The build holds `events` in `SHARE UPDATE EXCLUSIVE` mode. That conflicts with no writer (`ROW EXCLUSIVE`) and no reader (`ACCESS SHARE`).

It never names `feed_order.events`. The writers hold that table shared, and the reader asks for it alone ([ADR-0125](0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)). So the feed settles as before, during a build too.

What it does wait for:
- the writers under way when it begins, whose transactions are short;
- the transactions that hold a snapshot older than its own.

A writer that comes after it is never held. During a build over the million events, the longest insert of a writer every ten milliseconds took 12 to 13 ms.

It conflicts with a vacuum or an analyze of `events`, which the server's own vacuum gives way to, and with another build on the table, which the migrations' lock keeps from happening.

## Consequences

- **Measured on that board,** on a development machine, warm. The first page of the old task's history went from 268 ms to 0.24 ms. A new task's stayed at 0.1 to 0.3 ms, still read through `events_task_idx`. Counting the old task's twenty thousand events stayed at 11 to 13 ms.
- **What a deployment does.** The build takes about a second for a million events, once. Every later run looks and builds nothing: 49 ms in all there.
- **Until the index is there,** before the build or where one failed, the queries run on the indexes the migrations made, as before. The processes of the version before use the index too once it is valid.
- **A build that failed** leaves at most an index that is not valid. Writes may still keep it up, and no query reads it, until the next run takes it away.
- **The schema's generator does not know the index.** It compares the schema with its own snapshot, never with the database, so it neither builds the index again nor drops it. A migration that changes `events.task_id` or `events.id` must take the index into account.
- **`events_task_idx` (`task_id`)** is covered by the new index's first column. It is kept: taking it away is a later release's, and is built the same way.
- **Rejected:**
  - building the index in a migration: it holds every write of the board for the length of the build;
  - building it in the `api` or the `worker` as they start: several processes would build at once, and a build would outlast a process that is shut down. `migrate` runs once before a version, under a lock;
  - a migration marked to run outside the transaction: the migrator runs every pending migration in one transaction and knows no such mark;
  - failing `migrate` where a build fails: a deployment would be stopped for a faster read;
  - `if not exists`: it takes another relation of the index's name for the index and says nothing.
