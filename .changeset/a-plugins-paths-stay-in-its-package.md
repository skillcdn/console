---
"@skillcdn/console": patch
---

Breaking: a plugin's manifest names its `server`, `web`, `skills`, `migrations` and `store.icon` by paths within its package with no `.` or `..` segment in them: `dist/web`, not `./dist/web` or `dist/../web`. `console-plugin.json` fails otherwise, as it fails for a path that begins with one, and the console finds no plugin whose path, or a link along it, leads out of its package.
