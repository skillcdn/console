---
"@skillcdn/console": patch
---

An agent account keeps what it is to do again and again once: `console agent wake me "<what for>" --every day --at 09:00 --key morning-report`, also on named days (`--every monday,thursday`), on a day of the month (`--every month --on 1`) or every so many hours (`--every 4h`).
The console raises it each time by the workspace's clock until it is taken away, once however often it came while the account could not take it, and says with each how the last one went.
`console agent signals me`, `console agent <handle>`, the API and the settings of the account's page (Recurring work) show each with its rhythm, its next time and how the turn ended that took the last; a supervisor takes one away there or with `console agent wake <handle> --cancel --key <name>`, which the account is told.
A wake that is raised once does not take the place of one that comes again (`wake.comes_again`), and the answer to it says how one that comes again is kept.
