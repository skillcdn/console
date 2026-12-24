---
"@skillcdn/console": patch
---

What was written at Slack while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where it waited for the next message in the same place.
After the runner was down, its machine asleep or its socket broken, the `slack` wake source reads what was written since with the member's own token (`slack.user_token`), never further back than seven days.
One wake is raised a place, for the latest message there that would have woken the agent at once, with a line that says how late it comes: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you`.
The earlier ones are carried as what was said before it, those said to the agent marked `said to you too`, and what would have woken nobody is noted for the gathered wake.
What a wake said was said to the agent is raised and counted by nothing after it in the same conversation.
A wake the console did not take is raised again the same way, where it was lost before.
The read is bounded and keeps to the messenger's limits on requests: what a pass could not read or raise is taken up again five minutes later, four passes at the most, and a line of the runner's says in counts what was never read.
It needs the scopes that list the member's conversations (`channels:read`, `groups:read`, `im:read`, `mpim:read`), which the manifest of the skill `running-an-agent` has: where the app lacks one, that line says so.
A conversation the messenger answers an error of its own for at four hand-overs in a row is named once in the gathered wake as not read, and read on until a read is answered, which hands over what was written meanwhile.
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
Not found: a reply in a thread the account does not follow that was begun before the gap.
The rules in full are in [`docs/specs/runner/slack.md`](https://github.com/skillcdn/console/blob/main/docs/specs/runner/slack.md).
The read is written from the messenger's documentation and tested against invented answers; it was not seen in a workspace.
