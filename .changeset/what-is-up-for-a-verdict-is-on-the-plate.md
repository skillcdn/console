---
"@skillcdn/console": patch
---

What is up for a member's verdict is on their plate ([ADR-0215](https://github.com/skillcdn/console/blob/main/docs/adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), point 7). A review is told once, by its wake; one that was not answered then is found again here.

- **`console work`** lists the tasks that are up for your verdict, in review and yours to judge as their reviewer or, where they name none, as their owner, the longest in review first, between your tasks and your decisions. Nothing is said of them where there is none.
- **The day's briefing of an agent account** counts them in a line, `Up for your verdict: N.`, and its last line is `Your whole plate: console work`.

For a console of one's own: `GET /api/v1/work` answers `reviews` (`restWorkSchema`, `restWorkBriefSchema`), each a task with its project, read as optional, since a console of before answers none. The page of a person's work shows nothing of them yet.
