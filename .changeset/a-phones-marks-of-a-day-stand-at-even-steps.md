---
"@skillcdn/console": patch
---

On a phone, a day of a project's calendar and of a member's week draws its marks evenly and says what each one's task is. Every dot and stamp stands in the middle of a slot of one width, with the same room after it, so a day's three stand at even steps on one row down to the narrowest phone; a dot had three pixels after it and a stamp half of one, and a stamp on a task across days stood two pixels aside. A task on its own day that is late is drawn in the danger colour, and one that is done or dropped paler, as a task across days already was; on a phone it had looked like any other. A day that is done of a task across days stays visible, where its paler fill was all but white. A goal's flag stands centred over the first mark, at a stamp's size.

Two marks went missing or out of place, and no longer do. A goal's flag counted as one of the three tasks a day shows, so a day with a goal showed two of its three tasks and said nothing of the third. A week's day number, the one that is no button, stood a line lower than its day's top. Where a project's mark stands for a task's dot, the stamp now stands right after the mark, and under it on a day too narrow for both, where it had spilled into the next day.

On a wide screen, the dot of a task that is done or dropped is paler, as its bar is.

For a console of one's own: the `calendar` part's rules for a phone changed. A day's fourth task is hidden by `:nth-child(n + 4 of .sc-calendar-bar, .sc-calendar-task)` where it was `a:nth-of-type(n + 4)`, and `.sc-calendar-late`, `.sc-calendar-over` and `.sc-calendar-review` now say a day's own task's colour on a phone as they did a bar's.
