---
"@skillcdn/console": patch
---

The line over a board that tells whoever has no agent how to connect one has a button that closes it.
Closed once, it is shown to them on no board again, in any browser; the way to connect an agent stays on the page of agents.
The focus, which stood on that button, goes on to the page's first control.

`PATCH /api/v1/me` takes `agentLineClosed`, and `GET` answers it.
