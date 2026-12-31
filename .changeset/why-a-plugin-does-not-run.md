---
"@skillcdn/console": patch
---

The list of plugins under Settings says why one does not run, in the reader's language and with what to do about it: a version made for another console, a plugin it needs that is missing, a new version that asks for more than was consented to. `GET /api/v1/plugins` has `reasons` beside `problems`, the same in the same order by a code; what the plugin's own code said stays as it is, marked as its words. A `plugin.failed` event of a plugin that does not run has them too.
A plugin that is on and whose package the console no longer has stays on an administrator's list, where it is disabled. So does one whose package is there and cannot be read, with what is wrong in it.
A file is said there from the plugins' directory, and no path of the server is.
A plugin that only waits for consent has no red mark.
