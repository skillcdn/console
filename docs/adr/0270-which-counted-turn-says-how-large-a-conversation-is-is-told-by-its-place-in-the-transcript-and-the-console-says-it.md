# ADR-0270: Which counted turn says how large a conversation is is told by its place in the transcript, and the console says it

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0265](0265-an-agent-accounts-turns-are-said-in-tokens-what-they-read-wrote-and-held-and-the-bytes-of-its-conversation-are-no-longer-counted.md), point 3, in how it is told whether the last turn the product counted is of the conversation as it stands. The rest of it stands. The route is in [specs/rest.md](../specs/rest.md).

## Context

ADR-0265 has a conversation's size be the context of the last turn the product counted, "where that turn is of the conversation as it stands (`last.at` no earlier than `since`)", and the page and the command made that comparison. The two moments are of two clocks. `last.at` is the moment the runner gave the turn's last event, by the account's machine. `since`, for a conversation that began with a session, is the moment the console says the session began, by its own; only for a compaction is it the runner's moment too.

So the answer depended on how the machine's clock stood against the console's. A machine a few minutes ahead ended the last turn of the conversation before "after" the next one began, and the page said the context of the conversation before as this one's. A machine a few minutes behind ended the first counted turn of a new conversation "before" it began, and the page said there was no count where there was one.

The console needs no clock to know which. The `status` that counted a turn is an event of a session, and so are the compaction and the beginning of the session that began the conversation: the sessions in the order they began and the events of each by their number put them in one order.

## Decision

1. **The console answers `conversation.last.context` where the turn lies after the place the conversation as it stands is counted from**, the beginning of the session that began it or its last compaction, and `null` where the turn lies before it. It tells which by the order of the events, never by a moment. `last.at` and `last.read` are answered as before: what a turn read stands, whichever conversation it was of.
2. **The page and the command read `context` alone**, and set no moment of a turn beside `since`.

## Consequences

- **How large a conversation is is right whatever the machine's clock says.** Nothing kept changes and no field is added or taken out: `context` could be `null` already, where the product said none.
- **A console of one's own that compared the two moments**, as the package's `contextOf` did, reads `context` alone; `contextOf` does.
- **Rejected:**
  - Comparing `received`, the console's moment of a turn's first event, with `since`. Both are the console's clock, but a runner sends what it holds when it can: the last turn of a conversation may reach the console after the next session began.
  - Correcting a turn's moment by how far the machine's clock is off. Nothing measures that, and a place in the transcript needs no measure.
