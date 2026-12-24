---
"@skillcdn/console": patch
---

A plugin writes a page only where none stands yet: `ctx.console.documents.write(project, path, { title, body, baseVersion: 0 })`, as the pages and the command do. A page that stands there is kept, and the write refused as any over a page that moved on (`plugin.invalid_args`, `document.conflict` first in its message, or `document.archived` for a page that was put away). A console of before this version refuses `0` as no version: a plugin that writes so names this version as the least in its manifest's `console`.
