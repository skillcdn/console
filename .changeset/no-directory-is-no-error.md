---
"@skillcdn/console": patch
---

The settings of a workspace whose members come from no organization and no directory no longer show an administrator, in red, that there is nothing at this address. `GET /api/v1/workspace/directory` answers there as its specification says it does, with `null` for both.
