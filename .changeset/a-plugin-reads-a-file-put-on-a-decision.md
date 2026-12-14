---
"@skillcdn/console": patch
---

A plugin reads a file put on a decision. `ctx.console.decisions.file(decisionId, fileId)` answers one of the decision's `files` with its bytes, `{ id, name, contentType, size, sha256, bytes }` (`DecisionFile`), so that a plugin that carries a decision elsewhere sends its pictures with it. It needs `board:read` and no new capability: the decision is found as `decisions.get` finds it, the file is one of that decision's alone, and anything else answers `null`. `createTestContext` takes `console.decisions.file`. From 0.7.0; a console of before has no such call.
