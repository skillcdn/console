---
"@skillcdn/console": patch
---

Under `codex-cloud` a call whose last words name the step that asks for a turn is never made again by itself where its session is stopped either: whether the agent took the message is not known, and said so.
A turn that is over while its call stays, up to ten seconds, is said to be over where the session is stopped then, and the agent is not told that it was cut.
