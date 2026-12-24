---
"@skillcdn/console": patch
---

A workspace names several messengers, where it named one ([ADR-0324](https://github.com/skillcdn/console/blob/main/docs/adr/agent-accounts.md)).
On the Settings page the services are changed in rows, and the messengers are a list there: a card each, a button that adds one and one on each card that takes it off.
`console workspace edit` takes `--service messenger=<kind>` once for each, which together are the list anew, and `messenger=none` alone takes them all away.
An agent account is given the onboarding items of each, and its desk names them.

The console answers `services.messengers`, always a list, with its first as `services.messenger` for whoever reads one, and `PATCH /api/v1/workspace` takes either; no row is rewritten.
Gone back to an image of 0.8.0, a workspace still has its first messenger, and what an administrator changed there stands once the newer image is back.
A kind is named once, and a workspace names no more than `MAX_MESSENGERS`.

A change of a service alone wakes every agent account to set itself up again (`console agent setup --refresh`), as the console always said it did: it woke none.
A parameter a service's kind does not take, which a row kept from before the console knew the kind, is left out of every answer, and gone from the row at the next change of a service.

For whoever builds on the package:

- Read the messengers with `messengersOf(workspace.services)` and every service a workspace names with `namedServicesOf`; a list put together by hand is handed over as `servicesAnswerOf` makes it, since a list with no first beside it reads as none.
- `messengersProblem`, `serviceShapeOf`, `serviceAsKept` and `SERVICE_KINDS` are new beside them, and `WorkspaceServicesForm` and `WorkspaceServicesView` show the list with nothing to change.
- `asTopic` is new beside `asObject`, `asSubject` and `asWay`, from `@skillcdn/console/plugin` and `@skillcdn/console/plugin/web` too: a Korean word with 은 or 는, as its ending takes it.
