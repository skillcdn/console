---
"@skillcdn/console": patch
---

A page says a read that failed apart from what is not there.

- **A task opened by its address** that could not be read said "No such task". It says that the task could not be read, with the way to read it again, and "No such task" only where the console answered that there is none.
- **A page's versions** that could not be read left the page without a word: it is said under Versions, over the list read before where there is one. **An earlier version opened by its address** showed the latest as if it were the one asked for where its read failed or the page has no version of that number: each is said over the latest, the one apart from the other. Where the documents themselves could not be read, nothing waits under the failure.
- **A desk's records.** A file of theirs that could not be read was named, and beside it the page said "The records name no collection yet", "Nothing is recorded here yet", "No such item" or "0 items": it says that the collections, or the items, could not be read. A read that failed outright, and a check of an item's files that did, left the page waiting without end: the first is said with the way to read again, and each file of the second is said not to have been read. A file whose answer began and did not come whole is unreadable, as one whose request failed.

For a page of one's own: `readDeskRecords` answers `indexed` with what it read, `false` where the index could not be read as one, and a collection's summary and `readCollection`'s answer carry `itemsRead`, `false` where the items could not be read; `DeskCollections` takes `indexed` and `DeskCollectionView` `itemsRead`, each taken as read where left out. `DeskRecordsUnread` says a read that failed (`onAgain`), `DocumentView` takes `unread` (the earlier version not shown, `{ number, gone }`) and `versionsUnread`, and `saysGone` tells a failure in which the console answered that there is none from every other.
