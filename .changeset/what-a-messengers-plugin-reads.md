---
"@skillcdn/console": patch
---

A plugin reads the services the workspace names for its agents: `ctx.console.workspace()` answers `services`, each with what it is to them, its kind and its parameters, as every member reads them.
A messenger's plugin sees by it whether the server it serves is the one the agents are sent to.
The stand-in for the workspace a plugin's tests hand `createTestContext` has `services` from now on, an empty list where the test asks nothing of it.

`placesFile` is exported from `@skillcdn/console/plugin` too: whether a text of the board places one of its files by a link, as the console decides it, for a plugin that shows the pictures of a comment once.
