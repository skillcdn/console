# ADR-0239: A plugin runs four calls on `ctx` at once, and the plugins of a process hold half its pool

- Status: Accepted
- Date: 2026-12-14
- Builds on [ADR-0050](0050-plugin-code-runs-in-a-host-process-of-its-own-and-reaches-the-console-only-through-the-capabilities-it-declared.md) (every call on `ctx` is a message the parent decides) and [ADR-0238](0238-each-plugin-runs-in-a-host-process-of-its-own-and-the-console-reads-what-it-says-in-frames-under-a-bound.md) (a host for each plugin). The bounds are in [specs/plugins.md](../specs/plugins.md), "Limits and refusals".

## Context

Every call a plugin's code makes on `ctx` crosses to the parent, which checks it and does it, most often with the database: the install and its consent, then what the call asks, a record, a task, a decision, a person. The parent's database pool is the one the console's own requests use, `DATABASE_POOL_MAX` connections a process, ten unless set. Nothing bounded how many calls a plugin had under way at once: a command that started a thousand calls without awaiting each held every connection of the pool for as long as they took, and the console's own pages and the agents' commands waited behind them. The outbound requests had a bound a minute, the log lines too; the calls on `ctx` had none.

## Decision

1. **A plugin runs four calls on `ctx` at once.** The fifth and those after it wait their turn, in the order they came, and are not refused for waiting.
2. **A call waits within its own call's time.** It waits at most until the command, query, endpoint, hook, job or upgrade it was made in reaches its bound, 30 seconds for a command; past that it is refused `plugin.timeout`. A call whose own call ended while it waited is dropped when its turn comes, unperformed.
3. **A plugin keeps a thousand calls waiting at most, carrying 64 MiB of arguments together at most**, as the frames' walk measures them (ADR-0238): a call carries a few mebibytes, and a thousand waiting would otherwise hold gigabytes of the process. The next is refused at once, `plugin.too_many`, and a line of the plugin's log says so within its lines a minute.
4. **The plugins of a process hold half its pool.** Across every plugin of the role, at most half of `DATABASE_POOL_MAX`, and one at least, run at once: five with the default pool. A call takes its plugin's turn first and the process's after, so that one plugin holds four of the process's turns at most. A call on `ctx.fetch`, which waits on another host, and on `ctx.plugins`, which waits on another plugin whose own calls take their turns, takes its plugin's turn and not the process's.
5. **A host that ends refuses what of its plugin waits**, `plugin.unavailable`; the calls under way give their turns back as they end.
6. The bounds are the console's, the same in every deployment, and no setting changes them; the process's follows the pool.

## Consequences

- A plugin that starts many calls at once is slowed to four at a time, and the console's own requests always have half the pool, whatever the plugins do. Code that awaits each call, as most does, never notices.
- A plugin that keeps more than a thousand calls waiting sees some refused, and is told why; that much waiting is no work's need.
- A call into another plugin counts against the caller's four, so a plugin that calls another which calls it back, four times at once, waits until a call's time ends: the calls between plugins stay few.
- Rejected: a setting for each bound (a bound an operator raises is the pool's to bear, which the half already follows); refusing a call at once when four run (code that starts its calls together and awaits them all would fail for being written so); counting the requests elsewhere against the process's turns (a slow host somewhere would hold the database's share of every plugin).
