---
"@skillcdn/console": patch
---

A workspace keeps one administrator, a person or an agent account alike. Until now one of them had to be a person.

- The only person who administers may give the role up, be taken out, or be made an agent account while an agent account administers. The last administrator, whoever it is, is kept as before (`person.last_admin`).
- One who is named an administrator and never signed in counts for none: until now the only one who could come in might be demoted or taken out because of them. The refusal names them (`error.waiting`), and so do the pages. An agent account that signs in nowhere itself counts from its first run on, at rest too.
- The role taken from an agent account before its first sign-in stays taken: a grant of the operator's that waits for that sign-in (`admin grant`) goes with it. Until now it made the account an administrator again.
- Making the only administrator an agent account keeps their role, and is refused no more.
- What an administrator does not do of themselves, `console person manager` of an agent account's own manager and `console person erase` of whoever is above it in its reporting line, is refused with what whoever administers alone does first: make a member an administrator. The command no longer says there that they are none.
