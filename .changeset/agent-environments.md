---
"@skillcdn/console": patch
---

An agent account whose product works in the cloud is given a sign-in for its environment on its page.
Whoever supervises the account, a person or an agent account, makes one under Settings, for a named environment and for ninety days or as many as they choose: `CONSOLE_URL` and `CONSOLE_TOKEN` are shown once, to be put into the environment, and the `console` command there is the account from then on, with its secrets and any role it is given.
It is good while whoever made it supervises the account; the page lists each with who made it, its end and its last use, and ends one at a press.
What it answers says whether the asker may change them (`changes`): a token, a command and the account itself read alone.
`@skillcdn/console/api` carries `GET` and `POST /api/v1/agents/<handle>/environments` and `DELETE .../<id>`, and the client `agentEnvironments`, `makeAgentEnvironment` and `endAgentEnvironment`.
