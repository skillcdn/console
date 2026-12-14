# ADR-0274: On a phone a task shown for its review is its stamp in its dot's place, and a goal's target day is the pack's flag

- Status: Accepted; its consequence that the `calendar` part draws no open dot and the `mark` part no open ring is amended by [ADR-0276](0276-a-calendar-says-by-a-marks-fill-whose-turn-a-task-up-for-review-is.md): a task up for review and not shown for its review is drawn open, its dot a ring and its mark the same; point 4, where the wider calendar was unchanged, is amended by [ADR-0282](0282-a-stamp-stands-in-its-dots-place-at-every-width-is-inked-whole-and-reads-alike-on-anyones-calendar-and-a-projects-mark-is-drawn-as-a-dot-is.md): a task shown for its review is its stamp in its dot's place at every width
- Date: 2026-12-14
- Amends [ADR-0253](0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md), point 5, in how a phone's month and week mark a task shown for its review. Draws the flag [ADR-0026](0026-a-goal-is-planned-in-days-and-sorted-into-a-category-and-the-roadmap-is-read-as-months.md), point 4, names as the pack's glyph.

## Context

On a phone a day of the month is a dot per task. ADR-0253 drew the dot of a task shown for its review open, a ring in its category's colour, and a project's mark open the same way where the mark stands for the dot. A goal's target day was a small square turned on its corner before the goal's title, and on a phone that square alone. Seen on a phone, neither said what it was: a ring read as a dot drawn wrong, and the square as a shape with no meaning until the legend was found. The wider calendar marks the same task with the pack's stamp, and ADR-0026 had always named a goal's mark a flag.

## Decision

1. **On a phone a task shown for its review is the pack's stamp in its dot's place,** in the colour its dot would have, a late one's the danger colour, on every day it covers. The stamp stands in a slot as tall as a line of dots and centred on it, no wider than the dot's own share of a day's row, so that three marks still stand on one row down to the narrowest phone. A task that wears its project's mark keeps the mark, and the stamp stands beside it.
2. **The legend's line for it shows the stamp alone,** at every width: the item and the legend draw the same thing.
3. **A goal's target day is the pack's `flag`,** before its title, with its cloth filled in its category's colour, and on a phone the flag alone. The legend's line for it shows the same flag.
4. **The wider calendar is unchanged:** the stamp stands before a task's title, once, on the first day the task's bar shows.

## Consequences

- A phone's month and week say what they mark by shape, the same shape as the wider calendar and the legend. Nothing is drawn only on a phone.
- The `calendar` part draws no open dot and the `mark` part no open ring. `sc-calendar-review` names an item shown for its review, as before, and no longer the legend's dot, which is gone.
- A bar carries the stamp on every day after its first too, hidden on the wider calendar, so that each of its days on a phone is the stamp.
- **Rejected:**
  - keeping the ring and the square and leaning on the legend: what a page marks should be read from the mark;
  - a target, rings within a ring, for a goal: at a dot's size it read as a dot, and the flag is what ADR-0026 names;
  - a stamp larger than a dot's share of the row: on a phone 320 wide the third mark of a day fell to a second line.
