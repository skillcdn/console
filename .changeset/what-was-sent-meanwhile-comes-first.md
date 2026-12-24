---
"@skillcdn/console": patch
---

An agent that is brought back after its machine went down reads first what was sent to it meanwhile, also where the machine is busy or the console slow to answer. Its runner waits a few seconds for that, and on such a machine they could be over before it had read any of it: a supervisor's reset or restart then came to an agent already told to go on with its work.
