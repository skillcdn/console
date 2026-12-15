# ADR-0284: A call on `ctx` carries its bytes as bytes, up to what an answer may be, and its host writes no frame over the bound

- Status: Accepted
- Date: 2026-12-15
- Amends [ADR-0266](0266-a-frame-holds-the-longest-answer-the-console-hands-a-plugin-whole-and-an-answer-over-it-is-refused-and-never-written.md) in what a frame holds and in who writes none over its bound, and the measure of a message that [specs/plugins.md](../specs/plugins.md), "The host", gave as JSON. The rest of ADR-0266 stands, and so does what a plugin may keep waiting ([ADR-0239](0239-a-plugin-runs-four-calls-on-ctx-at-once-and-the-plugins-of-a-process-hold-half-its-pool.md)).

## Context

A plugin's thread measured every call on `ctx` as JSON before handing it to its host, and refused one over the bound of a message, 4 MiB, as `plugin.too_many`. What crosses is not JSON: the thread posts to its host, and the host writes frames in V8's serialization, which carries a `Uint8Array` as its bytes ([ADR-0238](0238-each-plugin-runs-in-a-host-process-of-its-own-and-the-console-reads-what-it-says-in-frames-under-a-bound.md)). JSON spells a `Uint8Array` as an object of a key and a number a byte, up to twelve characters a byte, and a `Buffer` as a list of numbers. So a body of about 340 KB was refused as over 4 MiB. A plugin that uploads a picture to a messaging service, as `ctx.fetch` with a `Uint8Array` body, could send none over about 340 KB, most screenshots among them, and a payload of bytes to `ctx.secrets.sign` or `verify` met the same bound. A query's export, a file of bytes, was measured the same way on its way back.

The console's own side counted bytes as bytes already: the parent's walk of a value (`sizeOfValue`) and its gate, and an outbound answer of 10 MiB handed over whole (ADR-0266). The parent bounded no request's body itself.

Counting bytes as bytes lets a call grow past what the JSON bound kept it under, so where the frame's bound is met has to be said: a body of 10 MiB beside 4 MiB of JSON is longer than a frame of 11 MiB, and a host that writes a frame over the bound is ended by the parent as one that writes what is no frame.

## Decision

1. **A value is weighed as it crosses.** Its JSON is measured with each binary part (a view of an `ArrayBuffer`, a `Buffer` among them, or an `ArrayBuffer`) taken out of what holds it and counted by its bytes. A part is taken out before JSON asks it for `toJSON`, since a `Buffer`'s makes an array of its bytes, more than a thread's memory holds for ten mebibytes (`weigh` in the protocol's module).
2. **A call on `ctx` carries its bytes beside its JSON.** The thread refuses a call whose JSON, its bytes apart, is over the bound of a message (4 MiB), or whose bytes together are over what a request's body may be, which is what an outbound answer may be: `MAX_PLUGIN_OUTBOUND_BYTES`, 10 MiB. Either is `plugin.too_many`, in words that name the bound.
3. **An answer's bytes count with its JSON.** A plugin's answer, a query's export among it, is held within the bound of a message with its bytes counted as bytes, as the parent already measured one.
4. **The host writes no frame over the bound.** A call on `ctx` that no frame holds is refused to the plugin by its host as `plugin.too_many`, never written; an answer that none holds is replaced by that refusal. The host stays up. A frame's bound follows the bytes a call carries as it follows a file and an outbound answer: 11 MiB while each is 10 MiB, and a test holds the three to the package's.
5. **The console bounds a request's body itself.** `ctx.fetch` takes a body that is a string, sent as UTF-8, or a `Uint8Array`, sent as it is, at most `MAX_PLUGIN_OUTBOUND_BYTES` bytes. A longer one is `plugin.too_many` and anything else `plugin.invalid_args`, before anything is sent. The thread's measure is in the plugin's own thread, which a plugin may get around; this one is the parent's.

## Consequences

- A plugin sends a body of up to 10 MiB, a picture to a messaging service or a file to a store, signs or verifies a payload of bytes of the same, and answers an export of a file up to the bound of a message.
- A call with a 10 MiB body has about a mebibyte of a frame for the rest of it, its URL and its headers: a call that is longer is refused by its host with what to change, where before it was refused for its body.
- A plugin may keep several calls of 10 MiB waiting: the 64 MiB of arguments its waiting calls may come to (ADR-0239) is reached sooner, and the next is refused as before.
- A string body is held to 4 MiB as JSON in the thread, so a body longer than that is sent as bytes.
- **Rejected:** raising the bound of a message for every call (every call would make the parent hold more for nothing but bytes); measuring every call as V8 writes it in the thread (the thread would serialize each call twice to measure what its host measures as it writes); raising the frame's bound to hold 10 MiB of bytes and 4 MiB of JSON at once (a host would make the parent hold more for every frame, for a call no plugin makes); sending bytes in parts or by a handle (the shape to take should bodies grow past tens of mebibytes, as ADR-0266 said of answers).
