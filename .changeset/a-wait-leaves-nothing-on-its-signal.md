---
"@skillcdn/console": patch
---

A wait the runner gives a wake source (`WakeHost.wait`) leaves nothing on its signal once it is over.
Before, every wait that ended by itself left a listener there, so a source that listened for weeks held more and more of them, and the runtime could warn of a leak.
The runner's own wait between two askings for the console's stream of signals leaves nothing either: it left one for every time a console that was away was asked again.
