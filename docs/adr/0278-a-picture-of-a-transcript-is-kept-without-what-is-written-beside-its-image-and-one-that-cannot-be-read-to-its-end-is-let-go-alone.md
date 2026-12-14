# ADR-0278: A picture of a transcript is kept without what is written beside its image, and one that cannot be read to its end is let go alone

- Status: Accepted; points 1 and 2 are amended by [ADR-0281](0281-a-picture-of-a-transcript-is-read-through-once-its-session-takes-it-and-one-that-cannot-be-read-is-not-sent-again.md): the picture is read through only once its session takes it, and the runner remembers one that cannot be read; point 2 cites ADR-0252, point 4
- Date: 2026-12-14
- Amends [ADR-0263](0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md), point 7.

## Context

[ADR-0263](0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md) keeps a picture handed in to the board's files without what its camera or its editor wrote beside the image, and left out one kind: a picture a session's runner hands in for the transcript, which point 7 kept as the runner sent it, as a record of what an agent's tools returned. A tool that opens a photograph a person gave the agent returns it with where it was taken, when and on what.

That record is kept for good ([ADR-0086](0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)) and read by the account's supervisors and, past a week, by the administrators ([ADR-0230](0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md)). It is the place where a picture's camera data would stay longest. What the agent saw of the picture was its pixels: a model is handed the image, never what a camera wrote beside it. A record without it still says what the agent saw.

## Decision

1. **A picture a session's runner hands in is kept as a picture handed in to the board is:** through `keptBytesOf`, the image byte for byte with its colours and how it is turned, and nothing written beside it ([ADR-0263](0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md), points 1 to 3; [ADR-0268](0268-what-is-kept-of-a-picture-is-the-parts-its-layout-names-none-longer-than-the-layout-gives-it-at-the-cost-of-one-copy-of-the-file.md)). The `size` answered, and the hash an event's digest folds in ([ADR-0090](0090-a-sessions-events-are-held-by-a-chain-whose-head-stays-with-the-session.md)), are of the bytes kept, so the chain holds over them. `addTranscriptFile` takes only the bytes `keptBytesOf` answered, which the type holds and `picture-bytes.test.ts` checks.
2. **One that cannot be read to its end is refused alone:** `file.unreadable_picture` (`400`) for that upload, and nothing of it kept. The runner lets a picture the console refused go, and sends its event without it ([ADR-0252](0252-a-runner-sends-its-transcript-beside-its-loop-waits-a-minute-for-a-picture-and-does-not-send-again-one-the-console-did-not-take.md), point 2), so the rest of the session is kept and its line says which picture went and why. A runner of before does the same.
3. **What was kept before stays as it was.** The transcript is not rewritten; a picture kept as it was sent before this keeps its bytes, its hash and its place in the chain.

## Consequences

- A photograph an agent opened no longer keeps where it was taken in the account's transcript, for anyone who reads it later.
- A truncated picture a tool returned leaves its event without it, where it was kept before. The event, its text and the rest of the session are kept.
- The record of a session is what the runner sent, less what is beside the pictures' images: an auditor who needs when and where a photograph was taken reads it from the photograph's own source.
- **Rejected:** keeping the transcript's pictures as sent (the place their camera data would stay longest, for what the agent never saw); refusing the event that names an unreadable picture (the record would lose what the agent did for a picture it may not have seen whole); taking the data out on the runner's machine (a runner of before would keep sending it, and the console is where the rule is held for every other way in).
