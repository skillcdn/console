---
"@skillcdn/console": patch
---

A plugin removes a record for good with `ctx.records(collection).remove(id)`: its versions, its files, its links and those of other records to it.
It is how a plugin forgets a member as it hears `console:person.erased`: an `update` that empties a record's fields leaves what they held in the version before, where the collection keeps a history.
The records `createTestContext` keeps do the same, and a list there goes on after the last page though that page's last record is gone.
