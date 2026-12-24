---
"@skillcdn/console": patch
---

`console agent setup --refresh` keeps the `PATH` your runner's service has: folders that are new in the `PATH` you run it with, and are there, are added, and none that was there is lost. Folders that do not last, temporary ones, those a product makes for its session and those of installed packages, are left out, and taken out where a refresh before wrote them in; the command says which. So a refresh run in an agent's session says the second time that nothing changed.
