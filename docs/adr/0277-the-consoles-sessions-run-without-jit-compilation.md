# ADR-0277: The console's sessions run without JIT compilation

- Status: Accepted; point 2 and what it says of a pooler are amended by [ADR-0280](0280-a-pooler-before-the-database-lets-the-consoles-options-through-and-pgoptions-is-read-no-more.md): a pooler before the database lets `options` through or ignores it, and `PGOPTIONS` is read no more
- Date: 2026-12-14

## Context

PostgreSQL compiles a query to machine code before it runs it where the planner estimates its cost above `jit_above_cost` (100,000 by default), and inlines and optimizes that code above `jit_inline_above_cost` and `jit_optimize_above_cost` (500,000). The estimate is the planner's, not what the query costs. A query that asks of each row whether its reader may still see it, as the notifications do (a `case` of `exists` for each row), is estimated as though every row ran its branches, and the estimate grows with the rows it reads.

Measured on an invented workspace of 260,000 notifications, one member holding 50,000 of them, 7,000 unread:

- How many a member has not read, which every answer of who is signed in counts, took 1.3 to 1.5 s, all but 15 ms of it compiling; without JIT, 11 to 19 ms.
- The count under the notifications page ([ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md)) took 114 to 202 ms, and 18 to 25 ms without.
- A member with 3,000 notifications stayed under the threshold either way.
- Scans the console does not make, aggregates of 260,000 rows grouped, ran within 5% of each other with and without it.

The console's queries are pages, counts held to a limit and lookups by key, under a statement timeout of fifteen seconds. None is the long scan of many rows that compiling pays back.

## Decision

1. **Every session the console opens asks for `jit = off` as it begins**, its own pool's and a plugin's role's alike: the startup parameter `options=-c jit=off`, sent where the driver sends the statement timeout, so that it costs no round trip and no statement (`SESSION_OPTIONS` in `apps/console/src/db/client.ts`). The connection of `migrate` and the listener's run no such query and are left as they are.
2. **An `options` parameter of `DATABASE_URL` is sent in its place**, as the driver reads the address over what it is handed. An operator who wants JIT, or other settings of a session, says so there.
3. **The database and its roles are left as they are.** The setting is the session's; another tool connected to the database runs as its operator set it.

## Consequences

- A member's long record no longer costs a second and more at every page they open. How the console's queries are planned is unchanged.
- A long scan in a plugin's SQL runs a few percent slower at worst, where compiling would have paid back.
- A pooler between the console and the database passes `options` on, as it already passes `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout`.
- **Rejected:**
  - raising `jit_above_cost` for the console's sessions: the estimate grows with one member's rows, so some member passes any threshold, and compiling a page is never paid back;
  - `ALTER DATABASE ... SET jit = off` in a migration: it needs the database's ownership, which only `storage:sql` asks of the user, and changes every role that connects;
  - a `SET` after each connection: a round trip on every connection the pool opens;
  - a variable of the environment: no query of the console's was measured to need JIT, and the address already carries settings of a session;
  - making these queries cheaper to estimate alone: the estimate of a `case` of `exists` for each row is the planner's, and a query written later would meet it again.
