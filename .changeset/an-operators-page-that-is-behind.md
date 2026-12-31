---
"@skillcdn/console": patch
---

A change an operator makes on a page that is behind is no longer made to another workspace, nor over a colleague's change: each says which workspace the page showed and what it was there, and is refused with "It was changed meanwhile" where that is no longer so.
The front door's client takes the workspace as it was read in place of its short name (`setName`, `setHost`, `setLimits`, `setStanding`, `nameAdministrator`), and an operator's workspace has its `id`.
