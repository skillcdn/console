---
"@skillcdn/console": patch
---

The package leads to the documentation of the version installed. Its README says near the top, to an AI agent, that the version's own documentation is in the package (`docs/start.md`, `skills/`, `docs/specs/` and `CHANGELOG.md` in `node_modules/@skillcdn/console/`), while the page's links lead to the repository's default branch, which may be ahead. `console --version` says the same for the version it is, on standard error after its one line: the folder of the package, and the repository's pack at the tag of the release, `https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@<version>:`, for an MCP client or `skillcdn find`. What a script reads from standard output is what it read before.
