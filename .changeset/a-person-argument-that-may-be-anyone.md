---
"@skillcdn/console": patch
---

A plugin's command may name anyone of the workspace, for a role that opens the directory (ADR-0185). On a console that keeps its people apart (`peopleVisibility: shared_projects`), a person argument is one the caller may see, so a holder of a plugin's role who is no administrator could name nobody outside their projects, though the plugin showed them the whole directory by its own read: an enrolment by whoever keeps the leave was refused with `no person <login> you may see`.

- **`arg.person({ anyone: true })`**, new: the console resolves the login among everyone of the workspace where the plugin holds `people:read:all`, the command or the query names roles, and the caller holds one of them apart from what every member holds: granted to them by name, to a team they are in or to the members of a private project that lists them, held by the reporting line, or as an administrator.
- **Whoever runs it as every member does names whom they may see**, whatever the option says: by the default role, by a grant to everyone or to a project open to the workspace, or where the operation names no roles. A refusal there reads the same for a login nobody has and for one outside the view, so that no member learns by it whether a login exists.
- **Nothing changes without the option**, and a console before this version reads past it and resolves in the caller's view: a plugin that relies on it names this version as the oldest console it runs on.
- **`console-plugin check`** says where the option does nothing: a manifest that does not declare `people:read:all`, and an operation that names no roles.
- `GET /api/v1/plugins/<key>` answers the option with the argument (`anyone`).
