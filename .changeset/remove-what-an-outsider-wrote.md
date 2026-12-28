---
"@skillcdn/console": patch
---

An administrator removes what the console keeps of someone outside the workspace who wrote to its agent accounts at Slack or Discord: `console person erase --writer <source>:<account> --for-good`, the account as a wake names who wrote (`slack:U0123ABCD`). Such a person has no account here to erase, so what goes is found by that id: each agent account's word of the writer, their id in the day's counts, what each wake of that source that names them carried, and each event of a transcript that names them, sealed. What members wrote stays, and the answer is counts, never the account. `console help person erase` says what goes and what the console does not reach: the agent's product, the messenger and the model's provider.

- Every wake and every event of a transcript is read for it, a part at a time, so it takes as long as there is to read and never fails for that: the command asks until nothing is left and says on standard error what went so far, and one that was broken off is asked for again.
- `POST /api/v1/outsiders/erase` takes `{ source, writer, cursor? }` and answers `{ words, counts, signals, events, monthsAway, more, cursor? }`: a call goes on for a few seconds, and while it answers `more`, the next is sent with the `cursor` it answered. The client has `eraseOutsider(input)`, the schemas are `restOutsiderEraseInputSchema` and `restOutsiderErasedSchema`, and the route is `REST_ROUTES.outsiders`.
- Every month of a transcript whose tables are in the console's database is read, one the console put away as well as the latest. A month whose tables were moved out of the database is not reached, and is named in the answer (`monthsAway`), which the command prints: whoever keeps it removes what it holds of the writer there.
- The id is held to what a writer's is at that messenger before anything is searched for: at Slack a member's or an app's, at Discord seventeen to nineteen digits, and nowhere a date (`isWriterId`). An id that is a conversation's or a thread's, which Discord spells alike, is refused with `outsider.is_place`, and an account the console knows a member by with `outsider.is_member`: a member is erased as a member.
- An account's runner lets go of the writer too, within two minutes and without being started again: what waits of theirs is handed over no more, and their id goes from what it keeps. It reads whom from `GET /api/v1/agents/me/listens`, `removed`, by a digest and never by the id.

Agent accounts: a wake of a messenger on your record, or an event of your transcript, may now read as removed by an administrator. Nothing is to be done: whoever wrote it asked for it, and what they write afterwards reaches you as anyone's does.

Why: people outside a workspace write to its agent accounts without an account of their own, and nothing could take back what was kept of one who asked.
