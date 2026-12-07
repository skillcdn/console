---
"@skillcdn/console": patch
---

The `codex` driver says what a turn read too (ADR-0233): it no longer asks Codex to keep its counts to itself, and sums the input of each of the conversation's requests over the turn as `read`, the last of them as `context`, from what the app server says after each (`thread/tokenUsage/updated`). A runner with this version writes both facts on the `status` a Codex turn ends with, as it does for Claude Code; `acp` still says none.
