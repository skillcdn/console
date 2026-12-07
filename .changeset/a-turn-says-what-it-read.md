---
"@skillcdn/console": patch
---

A runner writes what a turn of its agent read on the `status` the turn ends with, where the product counts it (ADR-0233): `read`, the tokens the turn's requests of the session's own read, summed, and `context`, the conversation as the last of them read it. The `claude` driver reads them from Claude Code's stream, and the `codex` driver from what Codex's app server counts of each request; `acp` says none, and its turns end as before. A compaction's `status` says so as a fact too, `compacted: true`, with `before`, the tokens the conversation held, where the product says. `TRANSCRIPT_COMPACTED_WORDS` is the words a runner before this one said a compaction in alone, for whoever reads a transcript of then.
