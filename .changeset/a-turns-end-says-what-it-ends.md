---
"@skillcdn/console": patch
---

A message handed to an agent as its turn ended is no longer lost where the product then refuses it. The runner counted everything it had handed over as read when it came to read the end of a turn, so a supervisor's word that arrived in between, and that the product then refused for a sign-in or a limit, was shown as delivered and never said again. A driver now says with a turn's end how many of the session's messages it is an end for, and the rest stay the next turn's. For whoever writes a driver: `turn_completed` takes `messages`; left out, the end counts everything handed over by the time the runner reads it, as before.
