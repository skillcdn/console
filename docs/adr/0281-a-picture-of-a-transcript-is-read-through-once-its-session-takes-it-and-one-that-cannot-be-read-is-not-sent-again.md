# ADR-0281: A picture of a transcript is read through once its session takes it, and one that cannot be read is not sent again

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0278](0278-a-picture-of-a-transcript-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-let-go-alone.md), points 1 and 2, and [ADR-0252](0252-a-runner-sends-its-transcript-beside-its-loop-waits-a-minute-for-a-picture-and-does-not-send-again-one-the-console-did-not-take.md), point 5.

## Context

[ADR-0278](0278-a-picture-of-a-transcript-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-let-go-alone.md) keeps a picture a session's runner hands in through `keptBytesOf`, which the route ran before `addTranscriptFile` asked whether the session is the account's and open and whether the minute allows another picture. Each upload to a session that is over, or past sixty a minute, was copied and read through, up to ten megabytes, before it was refused; and an unreadable picture sent to such a session was answered as unreadable, not as the session's.

A picture refused as `file.unreadable_picture` is refused for its bytes, whenever they are sent. [ADR-0252](0252-a-runner-sends-its-transcript-beside-its-loop-waits-a-minute-for-a-picture-and-does-not-send-again-one-the-console-did-not-take.md), point 5, has the runner remember what the console refused as a request (`request.*`), so that the same bytes are not sent again; the new refusal is not among them, and an agent that opened one truncated screenshot again and again had it sent each time.

ADR-0278, point 2, cites ADR-0252, point 2, for a refused picture let go and its line; that is point 4. It says too that a runner of before does the same: one of before sends the event without the picture, and its line says the console's code but not which picture.

## Decision

1. **A picture of a transcript is read through only once its session takes it.** `addTranscriptFile` is handed how to make the bytes kept (`picture`), and makes them once the session is the account's and open and the minute allows another: a picture to no open session, or past the rate, is answered so and never read. Only `keptBytesOf` makes such bytes still, which the type holds, and `picture-bytes.test.ts` checks that no other source says bytes are kept.
2. **The runner remembers a picture refused as one that cannot be read to its end** as it remembers one refused as a request: the same bytes are left out at once for as long as it runs, with the line that says so. A runner of before sends them again, and is refused again, its event going without them each time.
3. ADR-0278, point 2, is read with ADR-0252, point 4, for the refused picture and its line.

## Consequences

- An upload refused for its session or its minute costs a lookup, not a copy of its bytes, and says why in the session's words.
- An agent that opens a picture the console cannot read sends it once a run of the runner.
- **Rejected:**
  - asking for the session and the minute in the route before `addTranscriptFile` does: a second read of the session, and two places that say what an upload must pass;
  - keeping the order of ADR-0278: the cost is small and the account's own token alone reaches it, but a refusal for the session should say the session's word.
