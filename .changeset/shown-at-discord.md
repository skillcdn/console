---
"@skillcdn/console": patch
---

How an agent stands is shown at Discord ([ADR-0327](https://github.com/skillcdn/console/blob/main/docs/adr/messenger-discord.md)), in the two places Discord has for it: the words beside the bot's name, and the sign that the bot types.
The words are the bot's custom status: `Thinking`, `Working · a bit slow to reply` and `Recharging · back at 05:40`, in the workspace's language where the package speaks it, or the words `status` of `runner.json` names.
They are one line of a hundred characters at the most, with no emoji, which a bot's status does not carry; while the agent is idle they are taken away and the bot stays shown as there.
They go over the connection the source listens on, four changes within twenty seconds at the most and the latest when its turn comes, so nothing is shown while the source is not connected, which a line of the runner's says once.
The sign of typing is shown where something was said to the agent itself, a direct message, a message that names it or a reply to a message of its own, for as long as the runner says `thinking`, thirty seconds at the most after the message was heard.
The bot's own message there ends it, and a call of everyone or of a role, or a message of a thread the account follows, shows none.
With `"status": false` in `runner.json` no words are shown and nothing is typed.
The page `references/discord-app.md` of the skill `running-an-agent` says what an account's status is at Discord.
Written from Discord's documentation and tested against an invented connection and invented answers: none of it was seen at Discord.
