---
"@skillcdn/console": patch
---

An administrator changes what the workspace is called: on the Settings page, or with `console workspace edit --name <name>`. Until now only whoever runs the console did.

- `PATCH /api/v1/workspace` takes `name: { from, to }`, with the name that was read: of two who name it at once the second is told (`workspace.changed_meanwhile`, `409`), and nothing is overwritten unseen. It is on the workspace's feed.
- The name stands over `WORKSPACE_NAME` until that setting is changed. Where a deployment holds several workspaces, its list and an operator's page show the new name too, and their record says that an administrator gave it. The address stays the operator's to change.
