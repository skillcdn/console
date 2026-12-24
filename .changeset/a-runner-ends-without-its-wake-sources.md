---
"@skillcdn/console": patch
---

A runner that is stopped, updated or given another `runner.json` ends within some twenty seconds whatever its wake sources do. One that did not end when it was told to, over a request that is never answered say, held the runner's end for ever: the process stayed, heard nothing, and the service started no other. The runner now goes without such a source and names it in its log. What a messenger brought just before the end is still handed to the console, which has fifteen seconds to take it; what it did not take by then the next run reads back at the messenger. An install of a newer command that the runner had begun is let end first, and a runner started anew for its `runner.json` no longer begins the same install a second time beside it.
