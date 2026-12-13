---
"@skillcdn/console": patch
---

A console that signs people in with a Google Workspace domain can now read the Workspace's directory. Whoever is suspended, archived or deleted there is deactivated within ten minutes, and let back in when they are back, unless an administrator deactivated them. An administrator connects it on the workspace's settings, through Google's own page, with an account that may read the domain's users. The address registered for signing in is used again, and no new setting is needed. The settings also say when the organization at GitHub and the directory were last read, and why a reading failed. When readings keep failing for three hours, administrators are told once, in the bell, under the new notification kind `workspace`. Where a domain is named and nothing is connected, they are told once that it should be.

New in the package:

- `GET`, `POST .../read` and `DELETE /api/v1/workspace/directory` (`REST_ROUTES.workspaceDirectory`), with `restMemberDirectoriesSchema`.
- The client methods `memberDirectories`, `readMemberDirectories` and `disconnectWorkspaceDirectory`.
- `AUTH_ROUTES.directory`.
- The event kind `workspace.directory_changed`, with `host` and `directory` in its data.
- `DIRECTORY_STATES` and `DIRECTORY_FAILURES`.
