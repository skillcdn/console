---
"@skillcdn/console": patch
---

The REST API refuses a comment with too many files as `comment.too_many_files`, a decision with too many as `decision.too_many_files`, and a comment that says nothing and carries no file as `comment.empty`, as its documentation and `console help` say; it answered all three `request.invalid`. The status is `400` as before. Every code has one status wherever it is answered, and the codes with their status, like what each route reads of its query, are written down as what a release keeps.
