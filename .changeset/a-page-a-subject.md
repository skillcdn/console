---
"@skillcdn/console": patch
---

The documents the package carries are a page a subject, one sentence to a line: `docs/specs/rest.md`, `cli.md` and `plugins.md` are each a map whose table leads to the page that answers, and so are the skills. A link to a heading that moved no longer finds it on the old page. The decisions are kept a page an area under `docs/adr/` of the repository; `git grep -n "^## .*ADR-NNNN" docs/adr` finds one by its number, where the readme of a version installed before links to a file that is gone. The first example of the package's README called `client.tasks`, which the client does not have: it is `client.project("web").tasks(...)`.
