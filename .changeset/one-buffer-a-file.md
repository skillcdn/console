---
"@skillcdn/console": patch
---

The console's pages are held in memory once a file, however many ask for one at the same moment, and are handed over a piece at a time: `loadWebRoot` of `@skillcdn/console/web` read the file anew for each request, and kept it whole until whoever asked had read it.
