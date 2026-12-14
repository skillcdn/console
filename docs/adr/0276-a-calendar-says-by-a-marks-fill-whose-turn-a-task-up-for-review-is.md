# ADR-0276: A calendar says by a mark's fill whose turn a task up for review is

- Status: Accepted; points 2 and 4 are amended by [ADR-0282](0282-a-stamp-stands-in-its-dots-place-at-every-width-is-inked-whole-and-reads-alike-on-anyones-calendar-and-a-projects-mark-is-drawn-as-a-dot-is.md): the inked stamp is filled whole and says *To review now*, alike on anyone's calendar; a project's mark is drawn as a dot is and an open bar filled as the day is; the legend says the plain stamp only where one is drawn and draws what is open as the calendar does
- Date: 2026-12-14
- Amends [ADR-0274](0274-on-a-phone-a-task-shown-for-its-review-is-its-stamp-in-its-dots-place-and-a-goals-target-day-is-the-packs-flag.md), in its consequence that the `calendar` part draws no open dot and the `mark` part no open ring. Amends [ADR-0253](0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md), points 5 and 6, in how a task a member both works on and judges is shown while its verdict is theirs, and keeps the stamp it gives a task shown for its review.

## Context

A calendar drew a task one way through every state until it was over. A member who works on a task could not tell from the day whether it was still at work or handed to its review; a member who judges a task could not tell whether its verdict was theirs now or later. Both are what a member looks for on their calendar: what is on their hands on a day. The state was in the card under the pointer and in the lists under the month, not on the day. A task that is over was paler and struck through, except a bar's title, which the bar's own rule, taking a link's line away, had left unstruck.

## Decision

1. **A mark's shape says the reader's part, as before:** a dot, a project's mark standing for it, or a bar for the work, on a calendar narrowed to a member and on one that is not; the pack's stamp for a task shown for its review (ADR-0253).
2. **A mark's fill says whose turn it is:** filled while the turn is the reader's, open while it is someone else's, paler and struck through once the task is over.
   - A task up for review and not shown for its review is off its workers' hands: its dot is open, a ring in its own colour; a project's mark standing for the dot is open the same way; a bar is outlined in its colour and filled as the day is, and on a phone each of its days is a ring. A late one's ring on a phone is in the danger colour, as its dot was.
   - A task shown for its review and up for review is its judge's now: its stamp is inked, the stamp's body filled in the stamp's own colour, at every width, and the stamp's label says so to a reader who does not see it.
   - A task shown for its review before its review keeps the stamp as it was.
3. **A task the reader both works on and judges is shown for its review while its verdict is theirs,** on a calendar narrowed to them and on the week of their work: its stamp inked, where an open dot would say it is off their hands. Before its review and once judged it is their work, as ADR-0253 shows it, once.
4. **The legend has a line for each of these marks a calendar shows:** the open dot, *In review*; the stamp, *As reviewer*; the inked stamp, *Your turn to review*; each drawn by the rules its items are drawn by.
5. **A bar of a task that is over is struck through,** as a task on its day is.
6. **Idea, ready and at work stay one mark.** A calendar is read by the day; the state is in the card and in the lists.

## Consequences

- One rule reads both marks: filled is the reader's, open is someone else's, pale is over. A member who works on a task sees it at work, handed over and done; one who judges it, coming, theirs now and judged.
- The `calendar` part draws an open dot, and an open mark, again, for a task up for review: what ADR-0274 took away was a ring for a task shown for its review, which said the reader's part by fill.
- On a calendar narrowed to nobody, a task up for review is open too: there every dot is someone's work, and this work waits on a verdict.
- An owner who judges a task that names no reviewer and does not work on it sees it only while it is up for review (ADR-0253), so its stamp is always inked.
- Whether a narrowed calendar shows a task for its review is said once, `shownForReviewOf`, beside the other answers of who judges what.
- **Rejected:**
  - a word or a badge of the state on each item: a phone's day has no room for one, and on a wide day it takes the title's room;
  - a glyph of its own for a task that waits, an hourglass: another shape to learn, where the fill says it with the shapes the calendar has;
  - a mark for every state: a day's marks would need a key of six lines, and the card and the lists say the state already;
  - the ring of ADR-0253 for what is shown for its review: it said the reader's part by fill and read as a dot drawn wrong; here the shape says the part and the fill only whose turn it is.
