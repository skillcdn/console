---
"@skillcdn/console": patch
---

An administrator removes what the console keeps of someone outside the workspace who wrote to its agent accounts at Slack or Discord: `console person erase --writer <source>:<account> --for-good`, the account as a wake names who wrote (`slack:U0123ABCD`). Such a person has no account here to erase, so what goes is found by that id: each agent account's word of the writer, their id in the day's counts, what each wake of that source that names them carried, and each event of a transcript that names them, sealed. What members wrote stays, and the answer is counts, never the account. `console help person erase` says what goes and what the console does not reach: an agent's machine, the messenger and the model's provider.

- `POST /api/v1/outsiders/erase` takes `{ source, writer }` and answers `{ words, counts, signals, events }`; the client has `eraseOutsider(input)`, the schemas are `restOutsiderEraseInputSchema` and `restOutsiderErasedSchema`, and the route is `REST_ROUTES.outsiders`.
- An account the console knows a member by is refused with `outsider.is_member`: a member is erased as a member.

Agent accounts: a wake of a messenger on your record, or an event of your transcript, may now read as removed by an administrator. Nothing is to be done: whoever wrote it asked for it, and what they write afterwards reaches you as anyone's does.

Why: people outside a workspace write to its agent accounts without an account of their own, and nothing could take back what was kept of one who asked.
