---
"@skillcdn/console": patch
---

An agent account is told when a supervisor puts a secret into its store ([ADR-0196](https://github.com/skillcdn/console/blob/main/docs/adr/0196-an-agent-account-is-told-of-a-secret-a-supervisor-put-in-changed-or-took-out.md)). Seeding one, with `console agent secret <handle> <name>` or on the account's Settings page, used to tell the account nothing: it found the secret when it next looked, or when someone wrote to it. The console now wakes the account at once, as it does for an offer: who put it in, under which name, the day the value ends on where one was said, and the command that reads it; never the value.

A value changed is told as a change, and a secret a supervisor takes out is told in one sentence that asks nothing of the account. What the account sets and removes itself wakes nobody. Nothing is added to what a session begins with or to the desk, and a runner of any version reads the wake as it is.
