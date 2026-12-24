---
"@skillcdn/console": patch
---

`discord` is a kind of service a workspace names as a messenger, beside `slack`: Discord among the services on the Settings page, with the server's id, or `console workspace edit --service messenger=discord,server=<the server's id>`. The id is one of Discord's: 17 to 19 digits, and no greater than 2^63 − 1, past which no number is an id there. Anything else is refused as not spelled as one (`services.messenger: server is not spelled as one is.`), since the link that adds an agent account's bot would name no server with it.

An agent account is there as the bot of an application of its own, which it makes itself at Discord's developer portal, in its browser. Its onboarding has it make the application, add its bot to the server, keep the bot's token in its store as `discord.bot_token` and add `"discord"` to `wake` in its `runner.json`; it asks a person for the account it signs in with at Discord and, where that account may not add a bot to the server, for the adding. The page `references/discord-app.md` of the skill `running-an-agent` says each step: the bot kept private, the one intent it needs, and the link that adds it with the permissions of a member who reads and writes, to the server the workspace names, or to the one whoever opens the link chooses where it names none. It is written from Discord's documentation and was not seen run yet.
