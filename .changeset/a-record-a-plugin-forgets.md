---
"@skillcdn/console": patch
---

A plugin removes a record for good with `ctx.records(collection).remove(id)`: its versions, its files, its links and those of other records to it.
It is how a plugin forgets a member as it hears `console:person.erased`: an `update` that empties a record's fields leaves what they held in the version before, where the collection keeps a history.
The records `createTestContext` keeps do the same, and a list there goes on after the last page though that page's last record is gone.
A condition of `where` whose value is `undefined` is refused as `plugin.invalid_args`, in the console and in `createTestContext`: it found every record, so that a slip in a field's name on the way to `remove` would have emptied the collection.
