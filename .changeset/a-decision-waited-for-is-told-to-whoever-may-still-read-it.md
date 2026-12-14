---
"@skillcdn/console": patch
---

A read of a decision that waits for its answer, `GET /api/v1/decisions/<id>?wait=` and the same read under a project, asks again once the wait is over who may read it, as whoever asks is then. It asked once, before it waited, so someone taken out of a private project or out of the workspace meanwhile, or no longer an administrator, was still handed the answer and its note.
