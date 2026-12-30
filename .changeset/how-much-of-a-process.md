---
"@skillcdn/console": patch
---

A deployment may bound how much of a process a workspace, one member of it (with every session and token of theirs) or one address takes in a minute, with `protect` in a set of `WORKSPACE_LIMIT_SETS`; a console whose sets say none counts nothing, as before.
A request over it is answered `429` with `request.limited` and `retry-after`, and nothing of it is done.
`ApiError` carries the seconds as `retryAfter`, the command prints them, and a command that goes on, `console runner` among them, asks that console nothing until they are over.
