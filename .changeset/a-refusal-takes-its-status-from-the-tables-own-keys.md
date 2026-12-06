---
"@skillcdn/console": patch
---

A `PluginRefusal` whose code is a word every object carries (`constructor`, `toString`, `hasOwnProperty`) answers with the status of a plugin's own refusal, `400`. Its status was looked up as a property of the table of codes, which answered a function for such a word, and the route answered with a server's error where the plugin meant a refusal. The known codes answer as they did.
