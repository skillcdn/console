---
"@skillcdn/console": patch
---

An agent account that follows a task it is nothing else to, with `console task follow`, is woken when the work on it ends: up for review, done or dropped (ADR-0234). The wake carries the words the run or the verdict ended it with, as the reviewer's does. Before, such an end waited for whatever woke the account next, as every move of a followed task does; the other moves, the changes and the task put away still do. `notificationWaits` takes `ends` for it.
