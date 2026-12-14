# ADR-0252: A runner sends its transcript beside its loop, waits a minute for a picture, and does not send again one the console did not take

- Status: Accepted; point 5 is amended by [ADR-0281](0281-a-picture-of-a-transcript-is-read-through-once-its-session-takes-it-and-one-that-cannot-be-read-is-not-sent-again.md): a picture refused as one that cannot be read to its end is remembered too
- Date: 2026-12-14
- Builds on [ADR-0086](0086-a-session-leaves-a-transcript-that-is-kept-for-good.md) (a session leaves a transcript, its pictures handed in before the event that names them) and [ADR-0132](0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md) (what waits for the console is kept, bounded, and said once).

## Context

A runner does everything in one loop, a message at a time: a signal, what the product did, the heartbeat, and every second the sending of the transcript, which hands in an event's pictures before the event. The loop waited for that sending. A picture of several megabytes on a slow path, or something before the console that answers only after minutes, held the loop as long: no heartbeat, nothing a supervisor sent handed over, and after five minutes the console said the runner was gone while its agent worked on. The runner's line said `was not kept (invalid_response)`, which names neither the picture nor why, and a picture that never arrived was sent again every second for as long as the session lasted, with everything behind it waiting.

## Decision

1. **The transcript is sent beside the loop.** The loop begins a sending every second where none is under way, and does not wait for it: the heartbeat, a signal and the product are handled while a picture or a batch is on its way. A session's end waits for the sending under way and sends what is left, as before, so nothing of a session is sent after its end.
2. **A picture is waited for a minute**, `PICTURE_MS`, and at a session's end all the pictures left of it for a minute together, counted from the end. One the console did not take by then is let go: its event goes without it, and what waits behind it is sent. The end of a session, which does hold the loop, holds it no longer than that for pictures.
3. **What came before a picture does not wait for it:** an event with pictures still to hand in begins a batch.
4. **The runner's line names the picture and says why**, in the console's words where it gave any: the name, the kind and the size, then the console's code, the status and its sentence; the status alone where what answered was not the console; that it was not taken within the wait, or that the session ended first.
5. **A picture the console did not take as it is, is not sent again while the runner runs.** The runner keeps a digest of its bytes, 256 of them at most, with why: refused as a request (`request.*`), too large for what stands before the console (HTTP 413), not taken within the wait, or not arrived in three tries. The same bytes are left out at once from then on, with a line that says so. What the console says of the session or of the minute, and an answer that says nothing of the picture, is not kept: the picture is sent when it comes again.
6. **A picture that did not reach the console waits only for a console that is away.** Where nothing answered, the runner asks the console for the session: if that is not answered either, the console is away, and the picture waits with the events, as before. If it is, the picture is sent three times in all and then let go. A picture the console took is not sent twice where one after it failed.

## Consequences

- An account's page shows a runner as there for as long as it is: a slow picture costs the record up to a minute of delay, and nothing else.
- A picture can be missing from an event the console has. The runner's log says which and why; the event itself says nothing of it.
- What is remembered is lost with the runner's process: a picture refused before a restart is tried once more after it.
- `ConsoleClient.uploadTranscriptFile` takes an `AbortSignal`.
- **Rejected:** handing pictures in on a queue of their own, apart from the events (an event names its pictures by the ids their upload answered, so the event would wait or go without them all the same, with two orders to keep); a longer wait (the record of the session waits behind the picture); sending a smaller picture in its place (the record holds what the product showed, not what the runner made of it); remembering across restarts (a state file of digests for a case a restart makes rare).
