---
"@skillcdn/console": patch
---

An archived project opens no form by its address, and its pages lead to none ([ADR-0193](https://github.com/skillcdn/console/blob/main/docs/adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)). A decision raised, a task edited or a decision raised about it, a page written or edited show the notice and no form, as a new task and a goal's forms did: the console refused each on saving, after the form was filled in. The button that raises a decision, a task's Edit and Raise a decision, a card's Edit and the ways to write or edit a page are not offered there. Nor, on a task's page, are the form of its discussion, the change of its state, which is read there, and the way to put it away or bring it back, which the console refused every time.

For a console of one's own: `TaskView`'s `onMove` may be left out, and the task's state is then read and not changed.
