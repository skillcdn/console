# ADR-0231: An open session holds its own month alone, and only while it is heard from

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0230](0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md), point 4, where no month is put away while a session of it or of one before it is open.

## Context

A session ends when its runner says so, or when the account's next session begins ([ADR-0086](0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)). A runner that is gone says nothing: a machine switched off for good, an account nobody runs any more, an account removed. Its last session stays open. Under ADR-0230, point 4, one such session holds its own month and every month after it with the console, for every account of the workspace: a single account left behind turns the worker's putting away off, and nothing says so.

The rule came from the operator's procedure in `deploy/README.md`, where months are put away by hand and in order. Nothing in the database needs that order: a session writes its events, pictures and bytes under the month it began in, and into no other.

## Decision

1. **A session holds its own month alone.** A session of an earlier month, open or not, holds none of a later one.
2. **An open session holds its month only while it is heard from.** It holds the month while the console received its last event, or began it where it has none, within `TRANSCRIPT_PUT_AWAY_AFTER_DAYS`. An ended session holds its month until that many days after it ended, as before.
3. **A runner that comes back to a session put away is told so.** The console answers its events `transcript.away`, as it does for any month put away. The runner logs it and sends no more of that session; the account's next session is recorded as any other.

## Consequences

- An account left behind delays the putting away of its own month by thirty days at the most, and of no other month.
- A session that goes on without one event for thirty days and then sends again loses what it sends after that. No product's session is that quiet while it works.
- The operator's procedure by hand stays as it was, since it is the safe order for whoever puts months away without the console's knowledge of what is heard.
- **Rejected:**
  - Ending a session the worker finds silent. That would add an end to the transcript's vocabulary for what the putting away needs to know only.
  - Keeping the earlier months' sessions in the rule. That guards against nothing the partitions do not already.
