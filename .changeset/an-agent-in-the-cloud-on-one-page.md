---
"@skillcdn/console": patch
---

An agent for its product's cloud is made and set up on one page, with no machine: *Where it works* on the page that adds an account, or `console agent new <handle> --to cloud --driver codex-cloud|claude-cloud`, and then `/agents/<handle>/cloud`, five steps to its first answer.
It is there where the console runs accounts itself.
Each step is done as the console sees it and can be left and come back to; an account on a machine is moved there from the same page.

Such an account needs no login: it answers `@` and its handle in the login's place, `hasLogin` of `@skillcdn/console/api` tells one from the other, and nobody can sign in as it.
An administrator gives it one, once, before it goes to a machine: on its page, or `console agent <handle> --login <login>`.
`POST /api/v1/agents` takes `settings` (`runs`, `driver`), with which `host` and `login` may be left out, and `PATCH /api/v1/agents/<handle>` takes the two together.
New refusals: `agent.no_login`, `agent.has_login`, `agent.login_taken`.

In a console of your own, `AgentAccountForm` takes `cloud`, whether the console runs accounts itself, without which it offers a machine alone; `onSubmit` is then handed an account with no `login`.
`AgentStartSteps` takes `giveLogin`, the way to give such an account one.
