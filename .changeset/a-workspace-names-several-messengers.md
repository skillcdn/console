---
"@skillcdn/console": patch
---

A workspace names several messengers, where it named one (ADR-0324). On the Settings page each has a group of its own under the services, with one more to name below the last; `console workspace edit` takes `--service messenger=<kind>` once for each, which together are the list anew, and `messenger=none` alone takes them all away. An agent account is given the onboarding items of each, and its desk names them on one line.

The console answers `services.messengers`, always a list, with its first as `services.messenger` for whoever reads one, and `PATCH /api/v1/workspace` takes `services.messengers`. `messenger` alone is still the list of that one, so a command and a page of before the list keep working, and no row is rewritten: one written before reads as a list of one. A row written since keeps the list's first as `messenger` beside it, which is all a console of 0.8.0 reads of them: gone back to that image, a workspace still has its first messenger, and the list stands for the image after it, which reads the list where a row holds both. A change that names no service leaves the row as it is. A kind is named once, and a workspace names no more than `MAX_MESSENGERS`.

For a console of your own: read the messengers with `messengersOf(workspace.services)`, which reads what a console of before the list answers too, and every service a workspace names with `namedServicesOf`. `servicesAnswerOf`, `messengersProblem`, `serviceShapeOf`, `serviceAsKept` and `SERVICE_KINDS` are new beside them, and `WorkspaceServicesForm` and `WorkspaceServicesView` show the list with nothing to change.

Slack's own items in an account's onboarding name Slack, where they said "the messenger". A change of a service alone, with neither the short name nor the domain beside it, wakes every agent account to set itself up again (`console agent setup --refresh`), as the console always said it did: it woke none. And a service whose kind is spelled as something every object has, `constructor` say, is a kind the console does not know, where the request failed, as a parameter spelled so is one its kind does not take.

A service is read as its kind takes it (`serviceAsKept`): a parameter that a row kept while its kind was any word, `discord` before this release say, and that the kind does not take or spells otherwise, is left out of every answer and of what an agent account is told, and is gone from the row at the next change of a service.
