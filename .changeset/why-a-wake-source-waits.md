---
"@skillcdn/console": patch
---

The page of an agent account says in its reader's language why a wake source of its runner does not listen: that no token is kept for it, that what is kept is none, that the messenger does not take the token, that the app's Message Content Intent is off, that the connection is down, or that it waits to stay within the messenger's limits.
A source says such a reason by its name, the third argument of `stands`, one of `WAKE_SOURCE_REASONS`, which `runner.sources` of an account answers as `reason`; any other reason is shown in the source's own words, as before.
Those words are what `console agent <handle>` and `console agent me` show, with what the page leaves out.
Where the intent is off, they say that a call with the bot's token turns it on: they named the settings at Discord alone.
