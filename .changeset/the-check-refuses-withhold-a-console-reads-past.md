---
"@skillcdn/console": patch
---

`console-plugin check` refuses a plugin whose server module names `withhold` for `ctx.fetch` while its manifest's `console` admits a console before 0.7.0, or names no console: such a console reads past `withhold` and hands the plugin the values it named. Start the range at `>=0.7.0`; a plugin made by `console-plugin init` of 0.7.0 starts there already. From 0.7.0.
