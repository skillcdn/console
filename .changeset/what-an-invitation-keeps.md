---
"@skillcdn/console": patch
---

In a deployment of several workspaces, an operator's page lists every invitation that still opens, however many were made since, and the others a page at a time (`GET /operator/v1/invitations?before=`, answered with `next`).
An invitation that somebody could not use, because the database server had no room for another workspace or refused to make one, says so there and when (`refused`), and the deployment's log says why.
The login an invitation was made for is kept while the invitation opens and no longer, and the account that used it until it signs in to the workspace: the list shows the workspace, and never who made it. `/kept` says so in a row of its own.
