---
"@skillcdn/console": patch
---

What an agent account's product does not say of a turn is said as not known, and never as nothing: its tool calls, as Codex does not tell them from its cloud, and the end of a turn that nobody heard.

The account's Turns, its usage and `console agent turns` say "not known" in the figure's place.
A sum leaves out what is not known and says of how many turns it is, and no turn counts among those that called no tool because nobody said whether it did.

A program that reads an account's turns (`GET /api/v1/agents/<handle>/turns`, `RestAgentTurn`) finds it in a new field, `unknown`: `tools`, `subagentTools`, `end`, whichever are not known of the turn, and no field where all is.
Its other fields are as they were: a count is of the calls that were heard of, and `how` is `ended` of a turn whose end nobody heard.

A series of a `Chart` takes the colour it is to wear as `series`; `-1` is the neutral, which the turns of which the tool calls are not known are drawn in.
