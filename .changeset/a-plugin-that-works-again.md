---
"@skillcdn/console": patch
---

The feed has a new kind of event, `plugin.recovered`: a plugin that could not run, because its module had not loaded or its schema was not ready, works again. A page or a command written before reads it as a kind it does not know.
