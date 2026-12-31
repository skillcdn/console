---
"@skillcdn/console": patch
---

An administrator reads what the workspace holds against what it may: its projects, people, agent accounts, the bytes of its files and the plugins that are on.
The workspace's Settings page shows it, `console workspace usage` prints it, and `client.workspaceUsage()` reads `GET /api/v1/workspace/usage` (`REST_ROUTES.workspaceUsage`, `restWorkspaceUsageSchema`); `WorkspaceUsageView` draws it for a custom console.
A deployment may bound each of them with the setting `WORKSPACE_LIMIT_SETS`, and bounds nothing new unless it is set.
At a bound, the one request that would add more is refused with `workspace.too_many_people`, `workspace.too_many_agents`, `workspace.too_many_bytes` or `workspace.too_many_plugins`, whose words are in the packs; nothing that exists and no read is refused.
Near a bound the administrators have a notice on their front page and are told once, and the feed has the event `workspace.bound_near`.
