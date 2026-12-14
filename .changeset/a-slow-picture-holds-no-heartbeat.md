---
"@skillcdn/console": patch
---

An agent account's runner is no longer taken for gone while the console is slow to take a picture of its transcript (ADR-0252). The transcript is sent beside the runner's loop: the heartbeat goes on, and what a supervisor sends is handed over, while a picture or a batch is on its way. The runner waits a minute for one picture, and at a session's end a minute for all that are left; a picture the console did not take is let go, and the runner's log names it and says why in the console's own words (`request.too_large, HTTP 413: ...`, or the status where what answered was not the console). The same picture is not sent again while the runner runs, and one that did not reach a console that answers everything else is sent three times, no longer every second. `ConsoleClient.uploadTranscriptFile` takes an `AbortSignal` as its third argument.
