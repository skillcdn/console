# ADR-0280: A pooler before the database lets the console's `options` through, and `PGOPTIONS` is read no more

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0277](0277-the-consoles-sessions-run-without-jit-compilation.md), point 2 and what it said of a pooler.

## Context

[ADR-0277](0277-the-consoles-sessions-run-without-jit-compilation.md) has every session of the console ask for `jit = off` by the startup parameter `options`, and said that a pooler between the console and its database passes `options` on as it passes the statement timeout. Not every pooler does: one may refuse a startup parameter it does not know, PgBouncer for one unless the parameter is listed in its `ignore_startup_parameters`, and a pooler set up to let `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` through refuses every connection of the console once `options` is added to them.

The driver reads `options` from what the console hands it, from the address over that, and from the environment's `PGOPTIONS` only where neither says it. Since the console hands it `options`, a `PGOPTIONS` that an operator set is read no more.

## Decision

1. **A pooler between the console and its database lets the startup parameter `options` through**, as it lets the statement timeout through: one that knows it passes it on; one that does not is told to let it through or to ignore it (`ignore_startup_parameters` of PgBouncer). Where it is ignored, the console's sessions run with JIT as the database has it, as before ADR-0277, and work.
2. **The settings of a session are said in `DATABASE_URL`, never in `PGOPTIONS`**: an `options` parameter of the address is sent in place of the console's, so an operator who says other settings there and wants JIT off as well adds `-c jit=off` to them.
3. The rest of ADR-0277 stands.

## Consequences

- An operator behind a pooler that lists the startup parameters it lets through adds `options` before moving to the version that asks for it, or the console cannot reach its database. `deploy/README.md` says so beside `DATABASE_URL`, and the release's notes under its breaking changes.
- An operator who set `PGOPTIONS` moves it into the address.
- **Rejected:**
  - reading `PGOPTIONS` and adding the console's setting to it: two places for the settings of a session where the address is the one the deployment's contract names;
  - a `SET` after each connection, which a pooler passes on: a round trip on every connection the pool opens ([ADR-0277](0277-the-consoles-sessions-run-without-jit-compilation.md) rejected it), and a setting a pooler that shares a server's sessions between clients carries over to another client.
