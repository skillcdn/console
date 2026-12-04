---
"@skillcdn/console": patch
---

What a person does at a console has its page, where only the command did it ([ADR-0184](https://github.com/skillcdn/console/blob/main/docs/adr/0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md), [ADR-0195](https://github.com/skillcdn/console/blob/main/docs/adr/0195-the-notes-on-the-skills-are-a-view-of-the-settings-where-who-keeps-them-is-named-and-an-agent-accounts-page-takes-what-its-supervisor-does-there.md)):

- **An agent account's accounts elsewhere are recorded on its page.** Under Settings, a supervisor adds what the account is called at a service and takes one off, where the page listed them and took none.
- **The record of an account's secret store is on its page**, under its secrets, for its supervisors: who put in, read or removed which secret, through which agent and when, the newest first, with the lines before them on asking; never a value.
- **A supervisor wakes an agent account from its page.** Among the controls beside its conversation, Wake says there is something to do, with the line of words the wake takes, as `console agent wake <handle>` does; a stopped account is offered the restart in its place.
- **Who keeps the organization's skills is named on the workspace's settings.** The Skills panel of `/settings` says who keeps the skills, the hour of the keeper's round and how many notes are open; an administrator changes the keeper, a person or an agent account, and the hour at `/settings?skills`, as `console workspace pack-keeper` does.
- **The notes on the skills are read and closed on a page**, `/settings/skill-notes`, a view of the settings that every project's Skills page links to: everyone's notes for whoever keeps the skills and for an administrator, their own for anyone else, the open ones and, on asking, the closed ones with what became of each. An open note is closed there with what became of it, Done or Drop, as `console skill note <id> --done` and `--drop` do.
- For a console of one's own: the components `SkillNoteList`, `SkillKeeperLine` and `WorkspaceSkillsForm` are exported; the router has the route `skill-notes` at `PATHS.skillNotes` and `settingsHref("skills")`; and the pages' actions gained `packNotes` and `closePackNote`.
