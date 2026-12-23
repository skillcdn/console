---
"@skillcdn/console": patch
---

Breaking: `console runs --mine` lists every run that is yours, whichever of your agents began it, as `console tasks --mine` does. It listed those begun with the token the command was signed in with, and a new sign-in lost the rest. A line names the agent, as before.
