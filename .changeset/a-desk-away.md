---
"@skillcdn/console": patch
---

A driver may say that its product works on a machine the runner cannot reach (`desk: "away"`), and the runner then writes and runs nothing for it on its own: a signal's files are named with the command that writes them where the agent works, `console agent signals me --files <number>`, which is new.
A driver that loses the call that handed a message over says `outcome_unknown`: the runner counts the signals delivered, never sends them again by itself, and names them to the agent with its next message.
A turn whose product counted nothing is recorded with no count of tokens, never with zero.
The count is the one thing here that changes a runner under the `claude`, `codex` or `acp` driver: a completed turn that read nothing was recorded with zeros and is recorded with no counts, so a sum over a session's turns that expects a number of each finds none there.
What a driver says of a desk away is outside what a version of 0.9 promises to keep.
