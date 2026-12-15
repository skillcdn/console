---
"@skillcdn/console": patch
---

On a calendar, a late task whose project has its own picture now reads as late on a phone, and a task up for review no longer looks cut into pieces between its days on a wide month (ADR-0286). On a phone a late task's mark turns the danger colour; a project's uploaded picture covered that colour, so a late task looked like one at work. The picture is now drawn in the danger colour, its light and dark kept, under the ring of an open mark too; on a wide day it stays as it is, since the title says the task is late. A bar of a task up for review is drawn as an outline over its days, and between two days it showed the page and both days' borders inside the outline. It is now filled there as each day is, a picked day with its tint, so the outline reads as one bar. A day's fill is the `calendar` part's `--sc-calendar-day-fill`.
