---
"@skillcdn/console": patch
---

The agent accounts say whether each is at work or free.
An account its runner runs was one state, `running`, whatever it did: it is at work now while a turn or a sub-agent is under way and for a minute after the last of it ended, and free otherwise, with how long, how many sub-agents and what began it, on the Agents page, at the head of an account's page and in `console agent <handle>`; `console agents` says the word.
Over each list one line counts how its accounts stand and adds up to the list, and those that were refused, failed or are not heard from stand first in it; one a supervisor stopped is not among them, and no longer among the agents that need you on My work.
Work under way of which nothing was heard for ten minutes says when it was last active.
The Turns of an account say how long it was at work, in hours and as a share of the period, a moment in which several sub-agents ran counted once, what is under way up to now, and none of the time a machine was off with work cut on it; beside that figure the English "Current context" is "Context now", so that the seven stand in one line.
In `GET /api/v1/agents` an agent carries `work` (`turn`, `subagents`, `lastAt`, `turnEndedAt`, `endedAt`) beside its `state`, whose words are what they were; a turn of `.../turns` carries `subagentsAfter`, and those of a long conversation are read in about half the time.
An account whose work was cut, which was shown as waiting, is shown as interrupted.
The error of a request the product makes again ends no turn: the `codex` driver says it by the line the `claude` driver does, `asking_again`, with the product's words under it.
