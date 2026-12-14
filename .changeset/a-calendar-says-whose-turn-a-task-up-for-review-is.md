---
"@skillcdn/console": patch
---

A calendar says whose turn a task up for review is, by its mark's fill.

- **A task you work on, handed to its review,** is drawn open: its dot a ring, its project's mark the same, and its bar outlined and filled as the day is, a picked day or a day of another month included. On a phone each of its days is a ring.
- **A task you judge, up for your verdict,** has its stamp inked at every width: the stamp's body filled, grip and plate, so it is told from a stamp drawn in lines on the narrowest phone too. Its label and the legend say *To review now*, which reads the same on your own calendar and on another member's. Before its review the stamp is as it was.
- **A task you both work on and judge** shows the inked stamp while its verdict is yours. Before and after, it is your work. This holds on a project's calendar narrowed to you and on the week of your work.
- **On a calendar narrowed to nobody,** a task up for review is open too.

A task shown for its review is its stamp in its dot's place at every width. On a wide screen its dot no longer stands beside the stamp, and the stamp takes the dot's colour: the danger colour when late, paler once over. A task across days keeps its bar. The stamp stands before who works on the task.

Where a task wears its project's mark, on the week of your work, the mark is drawn as a dot is:

- paler once the task is done or dropped;
- on a phone, in the danger colour when the task is late, and with a ring in the danger colour when it is late and up for review.

The legend has a line for each mark the calendar draws, and only for those:

- *In review*, drawn as what is open is drawn there: a dot, a project's mark or a bar;
- *As reviewer*, only where a plain stamp is drawn;
- *To review now*.

A task drawn open says *In review* to a screen reader. A bar of a task that is over is now struck through, as a task on its day was.

For a console of one's own:

- `shownForReviewOf(task, personId)` is exported beside `judgeOf` and the other helpers that say who judges what. It says whether a calendar narrowed to a member shows a task for its review; give it to `Calendar` and `Week` as `reviewOf`.
- A task's item on the calendar carries `sc-calendar-in-review` while the task is up for review.
- The legend's words have `inReview` and `verdict` beside `review`.
