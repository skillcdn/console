---
"@skillcdn/console": patch
---

A runner that is stopped, updated or given another `runner.json` ends within seconds whatever its wake sources do. One that did not end when it was told to, over a request that is never answered say, held the runner's end for ever: the process stayed, heard nothing, and the service started no other. The runner now goes without such a source and names it in its log.
