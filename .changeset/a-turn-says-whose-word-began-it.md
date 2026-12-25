---
"@skillcdn/console": patch
---

A turn that a word of another agent account began, `console agent tell` say, no longer says that a person began it.
The Agents list, an account's page and its Turns say "Another agent", with its handle at the turn, and "Its own wake" for a wake or a reset the account sent itself; `console agent turns` prints `woken by #<number> tell (agent account @nova)`, `(its own)` or `(person kim)`, and `console agent <handle>` says `at work since <moment> (another agent)` or `(its own wake)`.
A signal of a turn (`woke` of `GET /api/v1/agents/<handle>/turns`) has `sender`, `{ "is", "name" }`, where a member sent it, and `work.turn.by` of an account may be `agent` or `own` beside the words it had.
