---
"@skillcdn/console": patch
---

A wait the runner gives a wake source (`WakeHost.wait`) leaves nothing on its signal once it is over.
Before, every wait that ended by itself left a listener there, so a source that listened for weeks held more and more of them, and the runtime could warn of a leak.
