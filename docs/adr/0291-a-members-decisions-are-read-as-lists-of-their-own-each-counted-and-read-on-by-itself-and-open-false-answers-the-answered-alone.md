# ADR-0291: A member's decisions are read as lists of their own, each counted and read on by itself, and `open=false` answers the answered alone

- Status: Accepted
- Date: 2026-12-19
- Builds on [ADR-0042](0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md), the page of a member's own decisions, on [ADR-0271](0271-a-projects-pages-hold-what-is-in-hand-and-what-grows-with-every-day-is-read-by-the-page-that-shows-it-a-page-at-a-time.md), by which a project's record is read apart from what waits, and on [ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md), by which a list a press grows says how many a press shows of how many are left. The route is in [specs/rest.md](../specs/rest.md).

## Context

The page of a member's own decisions shows three parts: what waits for their answer, what they asked of someone else that still waits, and the record, the answered ones of both kinds. It read two lists, the decisions addressed to the member and those they raised for someone else, each whole, the waiting first and the answered after, twenty at a time, and told the three parts apart on the page.

So a part's number was how many of it had been read, not how many there were, and the way to more stood under the two parts of what waits while it read on in the answered: a part that showed its two waiting decisions offered twenty more of seventy-seven, a part with nothing in it six more of six, and a press added to neither, only to the record across the page, whose number was whatever had been read so far.

`GET /api/v1/decisions` took `open=false` and answered as if nothing had been said, both kinds of state together, where a project's listing answers the answered alone for it ([ADR-0271](0271-a-projects-pages-hold-what-is-in-hand-and-what-grows-with-every-day-is-read-by-the-page-that-shows-it-a-page-at-a-time.md)).

## Decision

1. **`GET /api/v1/decisions?open=false` answers the answered ones alone**, as a project's listing does, with `total` the count of them; `open=true` answers those that wait, as before, and with no `open` the one list is as it was, what waits first and then the answered. The answered alone are read by when each was answered, the last first, which is the order their page shows them in.
2. **The page reads each part as a list of its own.** What waits for the member (`open=true`), what they asked of someone else that still waits (`raised=true&open=true`), and the record, which is the answered of the two kinds (`open=false` and `raised=true&open=false`), read as two lists and shown as one, the last answered first.
3. **A part's number is how many there are of it**: what is shown and what the console counts past it. **Its way to more stands under it, only while it has more, and reads on in it**: a press under what waits reads the next twenty that wait; a press under the record reads the next page of each kind that has more, and says how many that is of how many are left ([ADR-0275](0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md)). The record grows where it stands, with no pages to turn within what was read.
4. **The command reads as it did.** `console decisions --mine` and `--raised` ask for the one list, or with `--open` for what waits, and never for the answered alone; the oldest command a console takes asks the same.
5. **`MyDecisions` takes the record as a list of its own** (`record`), beside `addressed` and `raised`, which then hold what waits. Left out, it shows what it showed before from two lists that hold both, so that a console built on the package draws as it did until it hands the record over.

## Consequences

- A member who has two decisions waiting sees the number two and no way to more under them; the record says how many it holds from the first look, and reads on under itself.
- The page opens on four reads where it made two, each of twenty at most and all at once; the first page of each is remembered and asked for early as before. A press under the record may read two pages, one of each kind.
- The record is exact in its number, and in its order within each kind. Across the two kinds, a row read later may belong above one already shown, since the page holds each kind to the same depth and not to the same day; it is put where it belongs when it is read.
- A caller that sent `open=false` to this route, the client's `myDecisions({ open: false })` among them, was answered every decision and is now answered the record alone: a change to what exists, said in the changeset. Nothing in this repository sent it.
- The page of this release against a console of before it is answered both for `open=false`: it shows the answered among them in the record and what waits where it waits, each once, and its numbers are right once what waits has been read past, which is the first page for most members.
- Rejected: one listing of both kinds for the record, a third value of `raised` (one read fewer and an order exact across the kinds, but a query a console of before refuses, so the page would need both ways to read; proposed for a later line of versions); a count of what waits in the one list's answer (the way to more would still read on in whatever comes next, not in the part it stands under); turning the record's pages from the console as a project's page does (it needs the one listing above).
