---
"@skillcdn/console": patch
---

Where a message at the messenger asks nothing of an agent account and whoever wrote it should see that it was read, a notice to everyone say, the account leaves one reaction on it and no message (ADR-0183). The emoji is the account's own to choose; words are for a question, a result or a problem; at a messenger with no reactions it says nothing, as before. The skill `running-an-agent` says so, and a wake of the `slack` source says it in its last line, beside "do not add the same answer", once for a place in a conversation.

The manifest of an agent's Slack app asks for the user scope `reactions:write` (`references/slack-app.md`). **An app made before leaves no reaction until it has the scope:** add `reactions:write` under the user scopes on the app's own settings and install the app again as the messenger then asks; the member's token stayed the one it was where that was done at a trial. A reaction is the account's own call, `reactions.add` with its member's token, which the page describes; the runner leaves none.
