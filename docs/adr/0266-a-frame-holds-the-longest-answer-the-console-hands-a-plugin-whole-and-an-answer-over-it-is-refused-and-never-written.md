# ADR-0266: A frame holds the longest answer the console hands a plugin whole, and an answer over it is refused and never written

- Status: Accepted; where an outbound answer that its marks made longer is refused, which this left to the frame, is amended by [ADR-0267](0267-an-outbound-answer-is-no-longer-than-an-answer-may-be-with-its-marks-in-it-and-no-value-is-looked-for-in-a-mark.md): at the bound of an outbound answer, before it is built; what a frame holds, and who writes none over its bound, by [ADR-0284](0284-a-call-on-ctx-carries-its-bytes-as-bytes-up-to-what-an-answer-may-be-and-its-host-writes-no-frame-over-the-bound.md): the bytes a call on `ctx` carries, a request's body, and the host, which refuses a call or an answer that none holds
- Date: 2026-12-14
- Amends [ADR-0238](0238-each-plugin-runs-in-a-host-process-of-its-own-and-the-console-reads-what-it-says-in-frames-under-a-bound.md) in how long a frame may be, and in what the console does with a message of its own that is longer. The rest of it stands. The host is in [specs/plugins.md](../specs/plugins.md), "The host".

## Context

The console and a plugin's host speak in frames read under a bound (ADR-0238): twice the bound of a message and a mebibyte, 9 MiB. The bound was set for what a host may make the console hold, and a host reads the console's frames under the same one, ending itself on a longer frame as on any stream it can no longer read.

The console promises a plugin answers longer than that. A file put on a decision may be 10 MiB and is handed over with its bytes ([ADR-0259](0259-a-plugin-reads-a-file-put-on-a-decision-it-may-read-and-no-capability-is-added-for-it.md)), and an outbound answer is read to 10 MiB and handed over whole. The console wrote either as one frame without measuring it. An answer of between 9 and 10 MiB ended the host: the call failed as `plugin.unavailable`, and a hook that read such a file was tried again five times, the host ending at each. A plugin could do nothing about it, and nothing said why.

## Decision

1. **A frame holds what the console promises.** A frame's bound is the longer of twice the bound of a message and the longest answer the console hands a plugin whole, and a mebibyte for what stands around the bytes: 11 MiB while a file and an outbound answer are 10 MiB. A host's own process reads nothing of the package, so the number stands beside the bound of a message in the protocol's module, and a test holds both to the package's `MAX_FILE_BYTES`, `MAX_PLUGIN_OUTBOUND_BYTES` and `MAX_PLUGIN_MESSAGE_BYTES`: a bound raised in the package fails the check until the frame follows it.
2. **The console writes no frame over the bound.** Every message to a host is measured as the frame it would be. An answer to a call on `ctx` that no frame holds is refused to the plugin as `plugin.too_many`, the code an outbound answer over its own bound is refused with. A call into a plugin that no frame holds is not made, and fails as `plugin.unavailable`. The host stays up, and the line the console logs says the kind of message and the bound, never the value.
3. **What a value read from a host may come to follows the frame**, twice its bytes as before.

## Consequences

- A plugin reads a decision's file and an outbound answer of any size the console promises, and a hook that reads one is not tried again against a host that ends each time.
- A host may make the console hold 11 MiB a frame where it was 9. What a plugin keeps waiting is bounded as it was ([ADR-0239](0239-a-plugin-runs-four-calls-on-ctx-at-once-and-the-plugins-of-a-process-hold-half-its-pool.md)).
- An answer longer than a frame can still come about, an outbound answer that grows where a short value is taken out of it and `"[withheld]"` put in its place among them. It is refused with a code and costs no host.
- **Rejected:** measuring alone, with the bound left at 9 MiB (the console would refuse what its contract promises, a file of 10 MiB among it); lowering what a file or an outbound answer may be to fit a frame (what people may put on a decision changed for the sake of a pipe); a frame's bound computed in the host from the package (a host's own process would load the package it only carries messages for); answers of bytes passed in parts or by a handle (the shape to take should answers grow past tens of mebibytes, and more than this bound needs).
