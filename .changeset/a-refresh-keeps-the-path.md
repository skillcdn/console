---
"@skillcdn/console": patch
---

`console agent setup --refresh` keeps the `PATH` your runner's service has: folders that are new in the `PATH` you run it with are added, and none that was there is lost. Folders that do not last, temporary ones and those a product makes for its session, are left out, and taken out where a refresh before wrote them in. So a refresh run in an agent's session says the second time that nothing changed.
