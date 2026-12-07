---
"@skillcdn/console": patch
---

A desk's collections are read again at a press where its `records/index.json` could not be read. The records page said "Which collections the records hold could not be read." as a quiet line, and reading them again took a reload of the page. It is now said as the other reads that failed are, with a Try again that reads the collections again. `DeskCollections` takes an `onAgain` for it; without one, the failure is said with no press.
