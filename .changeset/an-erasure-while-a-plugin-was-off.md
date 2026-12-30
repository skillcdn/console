---
"@skillcdn/console": patch
---

A plugin that was off when a member was erased hears `console:person.erased` once it is enabled again, so that it removes what it keeps of them.
Until now it was never told, and kept their data for good.
