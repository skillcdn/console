# ADR-0245: A supervisor reads an agent account's signals within the transcript's window, and what waits undelivered whatever its age

- Status: Accepted
- Date: 2026-12-14
- Builds on [ADR-0230](0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md) (a supervisor reads a week of a transcript, an administrator thirty days) and [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md) (the record of signals); amends ADR-0085 where its supervisors read the whole record.

## Context

An agent account's record of signals holds what it was sent: its supervisors' tells with their files, the board's wakes with the titles of tasks and the words of decisions, its briefings, what the messenger said. Its supervisors read the whole of it, however old, on the account's page, with `console agent signals` and through `GET /api/v1/agents/<handle>/signals`. ADR-0230 holds the transcript to a week for a supervisor and thirty days for an administrator, so that a manager named today does not read months of what the account did under another; every signal the agent took stands in that transcript too, so a record read whole is a way around it.

## Decision

1. **A supervisor reads the record within the transcript's window.** Whoever reads another account's record, its manager, anyone above in the line and an administrator, reads the signals the console received within the window ADR-0230 gives them: a week, and thirty days for an administrator, by the role alone and by the console's clock. The record, its paging and the files of a signal are held to it alike: a file of a signal the reader does not read is `file.not_found`, and `more` says nothing of what lies past the window.
2. **A signal not delivered yet is read whatever its age.** A signal whose number is past the one the account's runner last said was delivered ([ADR-0131](0131-a-signal-is-delivered-when-the-product-took-it-and-an-event-says-which-sub-agent-made-it.md)) is the account's work still: its supervisors see it waiting, with its files, until it is delivered, and from then on by point 1.
3. **The account reads the whole of what it was sent.** Its own record, the files of its signals and its runner's stream are not held to the window: the runner reads again from the stream what the product took and never answered when a usage limit stopped it, and the agent holds what it was sent in its conversation and its files in its desk already, so nothing is read there that it was not handed.
4. **The window is the policy's, `signalsReadFrom`**, the transcript's, and no setting.

## Consequences

- A manager named today reads the last week of what the account was told and everything that waits for it; an administrator the last thirty days. What is older is in the database, for whoever keeps it.
- The account's page shows what it read before: the waiting signals at the conversation's foot and the files of a signal in the week of the transcript it reads.
- **Rejected:** holding the account itself to the week as its transcript is (its runner reads delivered signals again after a usage limit, which a week could cut, and it reads nothing there it was not handed); reading a waiting signal by its age (a runner away for a week would leave its supervisors blind to what waits for it); a window of the record's own (two windows for one account's work would read around each other).
