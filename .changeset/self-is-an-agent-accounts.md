---
"@skillcdn/console": patch
---

`console login --self` is an agent account's alone. A person who opens the page of such a command is told that the account opens it (`connect.agent_account_only`), so that a runner is no longer signed in as its supervisor by mistake.
A person who used `--self` signs in once more with `console login --url <origin>`: what they held before ends with this version and stands among their past sign-ins.
Where the console no longer knows a sign-in made with `--self`, the command names both ways to sign in again.
What a person's agent does then goes by a token that names the agent beside them, ends on the day the organization allows and is listed on the Agents page, where an administrator sees it too.
