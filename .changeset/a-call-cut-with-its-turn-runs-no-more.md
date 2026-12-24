---
"@skillcdn/console": patch
---

An agent's session that is still open no longer shows a call of an earlier turn as running.
A call that had no answer when its turn ended was cut there, and says "end unknown" from then on, as one of a session that is over does; so do the calls of a sub-agent that ended with the turn.
A turn stopped for a message, ended by a usage limit or ended by an error ends its calls so as well, and the account is no longer said to have a sub-agent at work that was cut with it. `TURN_OVER_LINES` names the lines of a session's record that say so, and `saysTurnOver` tells whether an event is one.
