---
"@skillcdn/console": patch
---

What was written at Slack while an agent account's runner did not listen reaches the agent once the runner listens again ([ADR-0325](https://github.com/skillcdn/console/blob/main/docs/adr/messenger.md)), where it waited for the next message in the same place.
The `slack` wake source keeps the moment it last knew itself to listen, and where a connection stands ten seconds or more after it, the runner down or its machine asleep, or after a socket that broke, it reads what was written since with the member's own token (`slack.user_token`), never further back than seven days, and hands each message to the rules an event of it meets.
One wake is raised a place, for the latest message there that would have woken the agent at once, with one line more after its first: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you`.
The line names why only for a message written in a gap of listening; one read for a wake the console did not take, or found by a gathering, says `Written 3 hours ago: it reaches you late` and no more.
One found by a gathering less than a minute after it was written carries no such line: it reaches the agent as soon as a wake of its event might.
The earlier ones are carried as what was said before it, and one of them that was said to the agent as well, which no wake of its own brings, says so at the end of its line (`said to you too`), the heading saying once what that means; one the wake cannot carry is counted, with the command that reads it.
Where the latest message of a place woke already, by an event whose wake could read nothing before it say, the wake is for the latest before it that nothing woke for.
What would have woken nobody is noted for the gathered wake, which hands nothing over while a pass reads and reads no conversation a read still owes its wake; a wake of an event is as it was, but that a wake that waits marks nothing as said to the agent.
A wake the console did not take of a message or a joining heard on the socket is raised again, where it was lost before: from what the source heard, with no conversation listed or read to find it, the wake's own read of what was said before it the only request, and no `slack.user_token` needed, in four passes at the most, five minutes apart; where a gap was found beside it, the whole read raises it with the rest.
What a gathered wake's own read finds that was said to the agent is raised the same way, one wake a place before the news, and is no news.
Where such a wake cannot read what was said before it for now, its conversation alone waits for the next hand-over, which raises it from what the source held of it, whatever was brought from there meanwhile, and the other conversations are handed over.
A conversation the messenger answers an error of its own for at four hand-overs in a row is named once in the gathered wake as not read, and noted no more until something is written there again.
A read is bounded: two hundred conversations, the latest two hundred messages of each, forty threads, and twenty wakes a pass, the direct conversations first, the messenger's limit on requests kept to.
What a pass could not read or raise, the messenger or the console failing in passing, is taken up again five minutes later, four passes at the most, each reading only what the one before could not.
An error of the messenger's own (`internal_error`, `fatal_error`, `service_unavailable`, `request_timeout`) is such a failing and no refusal; a wait it names for longer than a minute holds the next pass back for as long, thirty minutes at the most; and a wake whose own read of what was said before fails for now is raised in a later pass, at the last with how many of those messages were said to the agent.
The read goes by the messenger's clock, read off its answers, and puts no upper moment on itself where it says none; where the two clocks are more than a day apart, a line of the runner's says that it goes by the machine's alone.
A place the messenger was not there for is asked after the others in the passes that follow, and the runner's last line says why in counts (`3 the messenger did not answer for (3 fatal_error)`).
Where the token is gone between passes, what was left stays, at the last pass too, such a pass being none of the four, and the runner's line says once what is owed; another member's token begins the read anew, with four passes of its own.
What was left stays too where Slack answers that it does not take the token (`invalid_auth`, `token_revoked` and the like) once a read has listed its conversations: nothing more is asked with that token, no place is counted as refused, and the read goes on once the account keeps another.
Such a pass raises what needs no token, the wake of a place it read and of a message heard since that the console did not take, and the read is let go once nothing of its gap lies within the seven days a read goes back for.
What it did not read is said in a line of the runner's, in counts, and so is a read the messenger refused whole, where the app lacks a scope that lists the member's conversations (`channels:read`, `groups:read`, `im:read`, `mpim:read`, which the manifest of the skill `running-an-agent` has).
Nothing is asked of an account: the first runner of this version reads nothing back, since none before it kept a moment.
Not found: a reply in a thread the account does not follow that was begun before the gap.
The read is written from the messenger's documentation and tested against invented answers; it was not seen in a workspace.
