---
"@skillcdn/console": patch
---

A plugin says whose code its bundles hold: `writeNotices(root, metafiles)` of `@skillcdn/console/plugin/build` writes `dist/THIRD-PARTY-NOTICES.txt`, every package a bundle holds, this one among them, once with its version, its license text and its notice. The build of a plugin written with `console-plugin init` calls it; `console-plugin check` warns of a package that ships no such file. A plugin begun before adds the call to its `build.mjs`, with `metafile: true` and `absWorkingDir: root` in each of its builds: the call fails where a build names a file that is not there from `root`.
