# Decisions: what broke

What broke or is about to end: how the console finds it, since when it counts, who is told and how often, and what goes without a word.
What a plugin asks of a member once, and who carries a notification out of the console, is in [decisions-and-notifications.md](decisions-and-notifications.md); what may keep an account from running and how its product's sign-in is kept, is in [runner.md](runner.md) and [runner-service.md](runner-service.md).
How these pages are kept is in [README.md](README.md).

## ADR-0404: What broke stands on the front page of whoever can mend it, until it is mended

The console finds of itself what is broken or about to end, an agent account, a sign-in, a token, a messenger, a reading of who is in, a plugin, from what it keeps, each time it is asked, and writes down of none that it stands.
It is over by itself once the thing is mended, and silently where that is there no more, another's or stopped on purpose; what is not known now is neither.
It is for whoever can mend it and nobody else: the one who alone can link a sign-in again, the reporting line up to the first who is in and, an account, runs, or the administrators.
It stands at the top of their front page in one list with the plugins' notices (ADR-0337), and tells them once an occasion through the bell, and that it is mended.
Kept is how a member stands to it, told or closed, in the table of a plugin's notices under no plugin's key.
What tells is one kind of event, in no feed, that says by codes what stands; the words are the packs', and a plugin that carries them is handed them in every language, as it is what the feed tells of an account (ADR-0071).
What another event told of the same thing it tells no more.
Who came in is told the same way to the administrators, once, and stands nowhere.
Twenty accounts of one machine that is off are twenty notices: each may be another's to mend.
The day an account's secret ends is told to that account alone, which renews it or asks for it.
Why: each connection had a telling of its own, with its own rule for when, to whom and in which words, or none, and a carrier needed words for each; told once in a bell, what is broken a day later is seen by nobody.
Rejected: a row that says a notice stands, which somebody must take away in every way a thing can end; a notice for everyone who may read the thing, most of whom can do nothing about it; a banner on every page.
Spec: [rest/notices.md](../specs/rest/notices.md); [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities".

## ADR-0405: Since when a thing is broken, and mended, is counted by the console's own looks

What may mend itself is a notice (ADR-0404) once it lasted, ten minutes and longer for what is only out of reach, and nobody is told that a thing is mended before it has been well for ten.
Both are counted from the look that first saw it so, for the same reason or one after which the same is tried again, and kept with the thing in a table of its own (`own_notices`).
A silence is too, and not from the last word, which an outage of the console itself puts as far back for all; and a process tells of none before it has run for ten minutes itself.
What a notice is about this time, by which it was closed or told, is that reason, the day before an end, the version of a plugin, and never a moment.
Why: what the thing says of itself is a new moment each time something is tried or begun anew, a start each minute, a runner after an update, a process that has just come up: counted from there an account that never starts is told to nobody, and what was closed comes back; and a machine that wakes for a minute each hour of a night was broken and mended eight times.
Rejected: a moment kept by each of those that try again, a rule in each place and forgotten in the next; the feed read for when it began, which has no event of most of it.
Spec: [rest/notices.md](../specs/rest/notices.md), "What there is" and "How they are told".
