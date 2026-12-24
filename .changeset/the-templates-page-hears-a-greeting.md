---
"@skillcdn/console": patch
---

A plugin written with `console-plugin init` shows what others wrote as it comes: its page and its widget listen for the plugin's own event, which its command emits, and no more for `records` and `command`, which only a page of a board project hears. Its tests are a model to copy: another caller by `ctx.as(caller)`, and a row for each bound of the schema, with nothing kept and nothing emitted after a refusal. A plugin begun before keeps its own code; the same two changes there are `frame.onEvent(["plugin"], ...)` and `ctx.as`.
