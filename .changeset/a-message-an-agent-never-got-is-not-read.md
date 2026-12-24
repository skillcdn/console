---
"@skillcdn/console": patch
---

An agent over the Agent Client Protocol no longer loses a message where its session ends before the agent got it. A message sent while the agent was still opening its session, or one that waited for the end of the turn under way, was put on the record as read when a restart, a stop or a reset ended the session first. Now it is handed to the next session, or stands on the record as never read, as it does with Claude Code and Codex.
