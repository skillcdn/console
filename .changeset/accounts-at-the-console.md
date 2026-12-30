---
"@skillcdn/console": patch
---

An agent account whose product works at its provider's cloud needs no machine: where the deployment starts the image's new role, `runner`, an account whose settings say `runs: hosted` is run by the console itself.
Its page says how it stands there, that it runs, rests or what it waits for, a sign-in of its product or, for Claude Code, the session it works in, and offers the choice only where the role is there; `runs: hosted` is refused with `agent.no_hosting` where it is not.
`GET /api/v1/agents/<handle>/hosting` answers it for one account and `GET /api/v1/workspace/hosting` counts them for an administrator; `client.agentHosting` and `client.hosting` read the two.
A runner on a machine whose account runs at the console hands its agent nothing and stands back until the settings say a machine again, where it went on all the same before.
What runs at the console, and what the role does, is outside what a version of 0.9 promises to keep; the role's name stays.
