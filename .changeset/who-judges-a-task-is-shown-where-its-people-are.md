---
"@skillcdn/console": patch
---

Who judges a task is shown wherever its people are, and a member's tasks are those they work on or review (ADR-0253). Until now a card, a row and a calendar pictured a task's workers alone, and the filter by person kept the tasks a member works on: a member who mostly reviews narrowed the board to themselves and saw nothing.

- **The board and the calendar, narrowed to a person or to "Mine",** keep what the member works on and what they review: a task that names them its reviewer, in any state, and a task up for review that is theirs to judge as its owner. The words typed find a task by its reviewer too. The address is as it was.
- **A card and a row** picture who judges a task after its workers, behind the pack's stamp, with the name on hover: the reviewer a task names, and, while it is up for review, its owner where it names none.
- **A task's page** always says who judges it: the reviewer, or "The owner" where none is named.
- **A calendar** marks a task shown for its review with the stamp before its title, and the legend says what it means; the item under the pointer names the reviewer. On a phone, where a day is a dot per task, the month draws no stamp and the lists under it name who judges.
- **The week on My work** holds what the member reviews on its days, what is up for their verdict and what names them and is not up yet, each marked. The lists under it are what waits now, as before.
- **Who has what** has a column, To review, with the tasks up for review counted for whoever judges each. Its headings take a second line before a name is squeezed, a name breaks between its words alone, and on a phone the table moves sideways within its sheet where its columns do not fit, which they did not in English before either.
- **Another member's work,** for whoever oversees them, lists what is up for their verdict, on the page and in `console work --person <member>`, which prints those tasks under `up for <member>'s verdict:` where there are any.

For a console of one's own: `filterTasks` keeps a person's tasks as above; `WorkloadRow` has `toReview`; `TaskList` takes `judge` (`false` where every row is one member's to judge); `Calendar` and `Week` take `reviewOf`; `WorkList` reads `work.reviewing` and takes `theirs`; the package exports `TaskPeople`, `JudgeMark`, `judgeOf`, `judgeShownOf`, `reviewsTask`, `awaitsVerdictOf` and `hasPartIn`; the `workers` part has the variants `sc-workers-judge`, the mark, and `sc-workers-and-judge`, the workers and the mark on one line; `Workload` renders its table inside a `div` of the class `sc-workload`, where the table itself had the class, so a stylesheet of your own that styles `table.sc-workload` styles `.sc-workload > table` now. The words `task.reviewerIsOwner`, `calendar.legend.review`, `calendar.workload.toReview` and `work.reviewsOfTheirs` are new in both language packs: a pack of your own needs them.

The REST API: `GET /api/v1/people/<id>/work` answers `reviews`, as `GET /api/v1/work` does, and both answer `reviewing` with `?brief=true`, the open tasks that name the member their reviewer and are not up for review yet. The plate read whole, which `console work` prints, is unchanged.

Agent accounts: nothing more is read at a start, and `console work` prints what it printed. An account that oversees others reads what waits on a member with `console work --person <member>`: one command where it took a listing of the board and a read of each task in review.
