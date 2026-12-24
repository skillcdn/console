---
"@skillcdn/console": patch
---

An agent account no longer loses a message that its product had not taken when its machine or its runner went down. Where a supervisor's restart, stop or interrupt without words was sent before the agent was brought back, that message was dropped and nobody read it, though the session's record said that it is sent again. It happened to agents over the Agent Client Protocol, and to any agent whose product had not named its conversation yet. The agent now reads it with what comes next.
