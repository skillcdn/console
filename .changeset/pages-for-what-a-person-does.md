---
"@skillcdn/console": patch
---

What a person does at a console has its page, where only the command did it ([ADR-0184](https://github.com/skillcdn/console/blob/main/docs/adr/0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)):

- **An agent account's accounts elsewhere are recorded on its page.** Under Settings, a supervisor adds what the account is called at a service and takes one off, where the page listed them and took none.
- **The record of an account's secret store is on its page**, under its secrets, for its supervisors: who put in, read or removed which secret, through which agent and when, the newest first, with the lines before them on asking; never a value.
- **A supervisor wakes an agent account from its page.** Among the controls beside its conversation, Wake says there is something to do, with the line of words the wake takes, as `console agent wake <handle>` does; a stopped account is offered the restart in its place.
