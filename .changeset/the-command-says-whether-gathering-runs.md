---
"@skillcdn/console": patch
---

`console agent <handle>` says whether what is said in an agent account's conversations at a messenger is gathered for it. Until now a supervisor could not tell, short of the account's machine, whether the member's own token was kept and gathering ran. The line of the account's wake sources now says it beside how the source stands: `slack connected since ..., gathers what is said in its conversations: 2 conversations waiting to be read, 1 conversation the messenger refused it, last gathered ...`, or `gathers nothing: its store keeps no token of its member to read a conversation with`. The runner says it with its heartbeat, as `gathering` of a wake source (`token`, `waiting`, `refused`, `at`), counts and a moment and never a conversation, and the console answers it with the account's runner; a runner of before says none, and the line is as it was. A wake source of one's own says it through `host.gathers`, optional.
