---
"@skillcdn/console": patch
---

The setup of an agent account is handed to an agent first ([ADR-0336](https://github.com/skillcdn/console/blob/main/docs/adr/agent-accounts.md)).
Until the account's runner is heard from, its page leads with a press that hands the setup to an agent account that administers the console or stands above the new one, as a tell in your name, and with the same words to say to an agent of your own; the steps stand behind them, as how far the setup is.
The words name the account by its handle: its name and its title are written by whoever manages it, and are no words of yours.
The page says whom the setup went to, by the invitation that agent made, to whoever opens it, and keeps the way to hand it over again.
`AgentHandOver` draws it, `handOverTo` says whom it can be handed to, and `AgentPage` takes the workspace's `agents` and `people` for it: left out, the page offers the words alone.
