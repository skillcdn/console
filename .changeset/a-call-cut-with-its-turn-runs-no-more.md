---
"@skillcdn/console": patch
---

An agent's session that is still open no longer shows a call of an earlier turn as running.
A call that had no answer when its turn ended was cut there, and says "end unknown" from then on, as one of a session that is over does; so do the calls of a sub-agent that ended with the turn.
