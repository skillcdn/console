---
"@skillcdn/console": patch
---

`console ask` and `console decision --wait` go on waiting where the workspace cannot be reached for a moment (`503`), and ask again until their time is over.
A console that holds more workspaces than it keeps open at once gives the place of one that only waits for an answer to one that is used; a wait used to end there, with "This workspace cannot be reached for now".
