---
"@skillcdn/console": patch
---

`console agent turns <handle|me>` says where an agent account's turns went, read off its transcript without its content (ADR-0233): under each day, a line a turn with when it began, how long it ran and how it ended, what woke it or that the product began it by itself, the tools the account and its sub-agents called, how large the conversation was when it began, in bytes of text, and the tokens it read where the product counted them; a day says how many of its turns called no tool. `--since` takes a day, yesterday where none is said. Its first line, which `console agent <handle>` now says too, is the conversation as it stands: its size, since when it is counted (the session that began it, or the product's last compaction), through how many sessions, and what the last counted turn read. For an account's supervisors and the account itself, as far back as each reads its transcript.

The client reads it with `agentTurns`, answered by `GET /api/v1/agents/<handle>/turns` from a console of 0.6.7 on (`restAgentTurnsSchema`). `turns` is a word of the command after `console agent`, and so no handle an agent account may take.
