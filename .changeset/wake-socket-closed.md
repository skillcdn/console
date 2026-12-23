---
"@skillcdn/console": patch
---

A wake source learns how its socket was closed, and says with which number it closes one: `WakeSocket` has `closed`, a promise of the number and the words the other side closed it with, and `close` takes a number, one of those a client may give (1000, or 3000 to 4999).
The command's own host fills both.
A host of your own that leaves `closed` out, and closes with no number, works as it did.
