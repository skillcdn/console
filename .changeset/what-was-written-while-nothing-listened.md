---
"@skillcdn/console": patch
---

What was written at Slack while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where it waited for the next message in the same place.
The `slack` wake source keeps the moment it last knew itself to listen, and where a connection stands ten seconds or more after it, the runner down or the socket broken, it reads what was written since with the member's own token (`slack.user_token`), never further back than seven days, and hands each message to the rules an event of it meets.
One wake is raised a place, for the latest message said to the agent there, with one line more after its first: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you`.
The earlier ones are carried as what was said before it, and what would have woken nobody is noted for the gathered wake; a wake of an event is as it was.
A read is bounded: two hundred conversations, the latest two hundred messages of each, forty threads and twenty wakes, the direct conversations first, the messenger's limit on requests kept to.
What it did not read is said in a line of the runner's, in counts, and so is a read the messenger refused whole, where the app lacks a scope that lists the member's conversations (`channels:read`, `groups:read`, `im:read`, `mpim:read`, which the manifest of the skill `running-an-agent` has).
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
Not found: a reply in a thread the account does not follow that was begun before the gap.
The read is written from the messenger's documentation and tested against invented answers; it was not seen in a workspace.
