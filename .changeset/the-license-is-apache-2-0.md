---
"@skillcdn/console": patch
---

Breaking: the license is the Apache License 2.0 from this version on, in place of the MIT License. What may be done with the console is what it was, use it, change it, ship it, as a whole or in parts; what is new is that the license grants its contributors' patents in words and ends that grant for whoever sues over them, and that whoever passes the console on passes on the license and the notice, and says which files they changed. The package says `Apache-2.0` in its `license` field and carries the text as `LICENSE` with a `NOTICE`, where it carried `LICENSE.md`; the image carries both and says so in its label, and the bundle of a release holds both.

Versions 0.7.4 and earlier were released under the MIT License and stay under it.

The console's skills say `Apache-2.0` with the rest of the repository. The example plugin and the template of a plugin stay under the MIT License, so a plugin begun with `console-plugin init` starts under it as before; its author changes the field to the license they choose, and `console-plugin check` takes any permissive one. The names and logos of SkillCDN are trademarks under the main repository's policy and are not licensed with the code, as before.
