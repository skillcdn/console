---
"@skillcdn/console": patch
---

An administrator erases a member who was taken out, for good: on the People page, behind a question that says what goes and what stays, and with `console person erase <member> --for-good`. What says who they were goes, name, login, e-mail, picture, sign-ins, tokens and connections, and of an agent account its secrets and conversation records; what they wrote stays under a member the pages call a removed member.

- The client has `erasePerson(id)`, the data's actions `erasePerson`, and `PeopleList` takes `onErase` and `mayErase`.
- The erasure answers within seconds with `{ person, erasedAt, stands, sessionsLeft, monthsAway, namesLeft }` (`RestErased`), and the console finishes the rest by itself: `stands` is `going` while it still takes their name out of its feed and its own messages or removes an agent account's conversation records, `sessionsLeft` of them, and `gone` once that is done; `monthsAway` names the months of records that were no longer in its database; `namesLeft` says that words of the console's were left as written, since another member carries the same login or handle. `ErasedNote` says it on a page, and `console person erase` prints it.
- A person may be answered with `erased: true`, their `login` then `removed member` (`ERASED_LOGIN`) and their name `null`. `shownName(person, words)` puts a reader's words there, as `PersonChip`, `PersonOption`, `Avatar` and `Workers` do; `personName` is as before.
- What an erased member did through an agent names `an agent` (`ERASED_AGENT`) in place of the agent's name, on a task, a comment, a run, an event and wherever else `agent` is answered. `shownAgent(name, words)` and `shownAgentName(name, words)` put a reader's words there, as the package's components do; `agentLabel` is as before.
- The feed has the kind `person.erased`, whose data is `personId` alone. An event that names a member says whose line it is by id beside the login: `personId` (`memberId` on the lines of a project's member), `managerId` beside `manager`, and `deciderIds` in the order of `deciders`.
- The summary of a run that was taken over is `Taken over.` and names no agent; the event `run.taken_over` says who took it.
- `filterTasks` takes the reader's words for a removed member as a fourth argument, by which a task of theirs is found.
- The page of what the console keeps, `/kept`, says what an erasure does and what it does not reach: the console's log, the months of a transcript that were moved out of its database, and the backups and copies whoever runs the console keeps.
- A plugin that keeps data of a person should handle `console:person.erased`: it reaches every plugin that holds `events:console`, with `data.personId`, and the plugin removes what it keeps of that member then. The console reaches none of a plugin's tables.
