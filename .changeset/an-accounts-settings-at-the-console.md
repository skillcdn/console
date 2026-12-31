---
"@skillcdn/console": patch
---

The console keeps how an agent account runs, as the account's settings: its driver, its wake sources, its conversation, which secrets a session is handed, its status at a messenger, what is gathered for it, where a product works that works on its provider's machines, and whether a machine or the console's own runner keeps it.
`GET` and `PATCH /api/v1/agents/{handle}/settings` read and change them, for the account itself and for whoever supervises it, and for nobody else: which secrets a session is handed is the account's alone to say, and what bounds cost and where the account runs is a supervisor's alone.
Who the members are that its `costs` names, the answer says beside them (`costMembers`), to whoever reads the settings.
The package has their schema, `agentSettingsSchema`, with `maySetSetting`, which says whose word a key is; the client reads and changes them with `agentSettings` and `setAgentSettings`; and the answer to a runner's heartbeat counts their changes as `settingsRevision`.
`settings` joins the handles no new account takes.
