---
"@skillcdn/console": patch
---

Breaking: behind a pooler that refuses a startup parameter it does not know, let `options` through, or list it among those it ignores (`ignore_startup_parameters` of PgBouncer), before moving to this version, or the console cannot reach its database; and move a `PGOPTIONS` of the environment into `DATABASE_URL` as its `options` parameter, since it is no longer read (ADR-0280).

The console's sessions with its database run without JIT compilation (ADR-0277). How many notifications a member has not read is counted with every answer of who is signed in, and for a member with a long record the server compiled that query for a second and more before running it in milliseconds; the count under the notifications page did the same. Every session of the console's own pool and of a plugin's role now asks for `jit = off` as it begins, by the startup parameter `options`, at no round trip. An `options` parameter of `DATABASE_URL` is sent in its place: say `-c jit=off` there too, beside other settings, to keep it. Where a pooler ignores the parameter, the sessions run with JIT as the database has it.
