---
"@skillcdn/console": patch
---

A plugin writes a page only where none stands yet: `ctx.console.documents.write(project, path, { title, body, baseVersion: 0 })`, as the pages and the command do. A page that stands there is kept, and the write refused as any over a page that moved on (`plugin.invalid_args`, `document.conflict` first in its message, or `document.archived` for a page that was put away); `0` was refused as no version before.
