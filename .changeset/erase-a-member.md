---
"@skillcdn/console": patch
---

An administrator erases a member who was taken out, for good: on the People page, behind a question that says what goes and what stays, and with `console person erase <member> --for-good`. What says who they were goes, name, login, e-mail, picture, sign-ins, tokens and connections, and of an agent account its secrets and conversation records; what they wrote stays under a member the pages call a removed member.

- The client has `erasePerson(id)`, the data's actions `erasePerson`, and `PeopleList` takes `onErase` and `mayErase`.
- A person may be answered with `erased: true`, their `login` then `removed member` (`ERASED_LOGIN`) and their name `null`. `shownName(person, words)` puts a reader's words there, as `PersonChip`, `PersonOption`, `Avatar` and `Workers` do; `personName` is as before.
- The feed has the kind `person.erased`, whose data is `personId` alone.
- A plugin that keeps data of a person should handle `console:person.erased`: it reaches every plugin that holds `events:console`, with `data.personId`, and the plugin removes what it keeps of that member then. The console reaches none of a plugin's tables.
