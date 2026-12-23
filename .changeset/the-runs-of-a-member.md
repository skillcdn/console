---
"@skillcdn/console": patch
---

The runs of a project are read for one member: `GET /api/v1/projects/<key>/runs?person=<member id>`, and `person` in the filter of `runs` and `runBriefs` (`RunFilter`), whichever of the member's agents began a run and whoever asks.

A desk's page no longer misses a member's open runs in a busy project. It read the thirty newest open runs of each project and kept the member's own among them; it asks for the member's now, all of them, and the archive's ended runs the same way.
