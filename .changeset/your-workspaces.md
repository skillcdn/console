---
"@skillcdn/console": patch
---

A deployment that holds several workspaces gains two pages at its own address: `/workspaces`, where somebody signs in and finds the workspaces their account is in, and `/new`, where whoever follows an operator's invitation makes a workspace and watches it being made.
An operator makes and takes back invitations beside their other pages, each with a note of their own to know it by.
The address of a workspace that is not there, or cannot be reached now, shows a page in the reader's language, with a way to their own workspaces, instead of an answer for programs.
A console installed by itself is the same as before.

`GET /api/v1/me` says `workspacesUrl` in such a deployment, which the menu under a member's picture leads to, and `/kept` says there what an operator sees and reaches.
`Callout` takes `inRegion`, for one that stands in a region of its page's own, and `WorkspaceUsageView` takes `fullNote`, for a reader who makes the room themselves; left out, both are as before.
The packs gain the words of the refusals those pages say (`invitation.*` and `visitor.required`).
