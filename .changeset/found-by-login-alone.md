---
"@skillcdn/console": patch
---

Breaking: a member found by login alone is answered with what listing them takes.

Where a workspace narrows who sees whom, an owner of a project still finds a member they do not see by exact login, to put them in the project, and is told only what that takes. `GET /api/v1/people?login=` answers such a member as `found`, `{ id, login, name, avatar, kind, handle, avatarParts }`, beside empty `items`, where it answered them whole in `items`, with their role, status, source, title, language, manager and teams. A member the asker sees comes in `items` as before.

- `ConsoleClient.findPerson`, `findPerson` of `ConsoleActions` and `lookup` of `MemberList` answer `RestPersonFound`, those seven keys, where they answered `RestPerson`. `restPersonFoundSchema` and `RestPersonFound` are new, and `restPeopleSchema` has `found`, optional.
- A program of your own that asks with `login` reads `found` where `items` is empty.
