---
"@skillcdn/console": patch
---

Breaking: `GET /api/v1/decisions?open=false` answers the answered decisions alone, the last answered first, as a project's listing does, where it answered every decision of the asker's as if `open` had not been said (ADR-0291). `client.myDecisions({ open: false })` reads the record alone from a console of this version on; with no `open` the one list is as it was, what waits first and then the answered, and `console decisions --mine` and `--raised` read as before.

The My decisions page counts each of its parts by itself and reads on in the part that has more. It reads what waits for the member, what they asked of others that still waits and the record as lists of their own: a part's number is how many there are of it, the way to more stands under a part only while it has more and adds to it, and the record, which showed only what had been read so far under a number of the same, says how many it holds and reads on under itself. Before, a part with two waiting decisions offered twenty more of seventy-seven, and a press added to the record alone.

For a console of one's own: `MyDecisions` takes `record`, the answered of both kinds, beside `addressed` and `raised`, which then hold what waits; left out, it draws from two lists that hold both, as before. `DecisionLog` takes `whole`, to show every row given with no pages to turn. A page of one's own that read the record with `myDecisions({ open: false })` and told the answered apart itself needs no change; one that relied on it answering what waits too asks without `open`.
