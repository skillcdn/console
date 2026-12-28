---
"@skillcdn/console": patch
---

`AUTH_ROUTES.ticket` (`/auth/ticket`) names where a deployment that holds several workspaces sends a browser back to the workspace it signs in to.
A custom console links to `loginPath` as before and needs no change; a single console has no such path.
The packs gain the words of `sign_in.expired`, which such a deployment answers a sign-in it can no longer send back to a workspace.
