---
"@skillcdn/console": patch
---

Breaking, for a plugin: `ctx.caller.run` is the caller's open run in the plugin's board project and nothing else, as its documentation says. A plugin with no board project was told the open run in the project it was called from, a project it may not be placed on; it is told `null` now, and `--run` is refused there. A plugin that wants the task its caller is at takes its number as an argument.
