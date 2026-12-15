# ADR-0286: A late project's picture takes the danger colour on a phone, and an open bar is filled as its day is across the gap

- Status: Accepted
- Date: 2026-12-15
- Amends [ADR-0282](0282-a-stamp-stands-in-its-dots-place-at-every-width-is-inked-whole-and-reads-alike-on-anyones-calendar-and-a-projects-mark-is-drawn-as-a-dot-is.md), point 4, for a project's mark that is its own picture, and its consequence that a bar crossing the gap between two days shows the page there.

## Context

ADR-0282 drew a project's mark as a dot is, and an open bar filled as its day is. Looked at again on a member's week and on a wide month, two places still said less than the rule:

- **A late picture on a phone.** On a phone a late mark takes the danger colour: its fill pale, its letters in the colour. A project's own picture covers the mark's fill, so a late task whose project has a picture read as one at work. The day has no title on a phone to say it is late.
- **An open bar at the gap.** An open bar is transparent, so that its day shows through. Between two days it crosses the gap and both days' borders, and there it showed the page and each border. The bar's outline went on unbroken, but inside it each border cut the bar, twice at every day, in the accent colour on today and on a picked day. A bar at work, filled with its colour, hides them.

## Decision

1. **On a phone, a late project's picture is drawn in the danger colour.**
   - The picture keeps its light and its dark and takes the danger colour's hue, as letters take it on a pale ground.
   - A late open mark is drawn the same way, under its ring of the same colour.
   - On a wide day the picture stays as it is, since the title says the task is late.
2. **Where an open bar crosses the gap to the next day, it is filled as its own day is.**
   - Each piece fills its half of the gap and its day's border with its day's fill, laid on the page's colour, so that what lies under it is hidden, as a bar at work hides it.
   - A day of another month is filled as it is, with the page; a picked day with its tint. Each day's fill is said once, on the day, and the bar reads it from there.
   - The end of a bar crosses no gap. On a phone a bar's day is a ring and crosses none.

## Consequences

- A late task on a phone reads as late whatever its project's mark is: a dot, letters or a picture.
- An open bar is one piece from its first day to its last, its inside each day's own; where two days differ, the change of fill stands in the middle of the gap between them.
- The `calendar` part says a day's fill as a property of the day (`--sc-calendar-day-fill`), read by the day and by the open bar.
- A late, open, wide dot keeps its category's colour on its ring, as a late dot at work keeps it: the title says the task is late there. On a phone both take the danger colour, since the day has no title.
- **Rejected:**
  - a ring in the danger colour round a late picture: a ring is what an open mark is, and it would have said the task was off its workers' hands;
  - the picture drawn smaller, with a band of the danger colour round it: it would read as a ring, for the same reason, and the picture would lose room on a mark of 18 pixels;
  - a wash of the danger colour laid over the picture: it changes how light the picture is, where the mixing kept here changes its hue and keeps its light and its dark;
  - filling the whole of an open bar with its day's fill: a day's fill is partly see-through, so the bar would have been the fill laid twice over its day, and hiding the borders would have needed the page's colour under the whole bar;
  - the ring of a late open dot in the danger colour on a wide day too: the dot would have said late where the title says it, and a late open dot would have differed from a late dot at work on the same day.
