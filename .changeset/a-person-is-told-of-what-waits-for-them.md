---
"@skillcdn/console": patch
---

Breaking: a person who chose nothing is told of a task up for their verdict or back from one, and of a decision addressed to them, beside their agent accounts ([ADR-0215](https://github.com/skillcdn/console/blob/main/docs/adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), point 8). They were told of their agent accounts alone, and what an agent account waited on a person for stood until that person found the settings.

- The kinds `review` and `decision` are on for a person where they chose nothing (`NOTIFICATION_DEFAULTS.person`). What they chose stays as they chose it, and `console notify --off review --off decision`, or the settings of what one is told of, turns them off.
- What is kept is what a person chose of each kind, and nothing of the kinds they left alone: one who turned other kinds on or off and never touched `review` or `decision` is told of both from this version on, as one who chose nothing is.
- `review` tells of every verdict on a task the person works on, or owns and another member judges: a task passed or dropped too, which asks nothing of them, and not only one sent back to them.
- A task that is a person's own has its bell on to begin with, since a kind they have on tells them of it: of its review, and of nothing else that happens on it.
- A plugin that carries notifications elsewhere is handed a person among whom the console told (`data.told`) for a review and a decision, and sends them on by its own setting: a messenger whose setting sends those kinds sends a person a review and a decision where they chose nothing in the console, or chose other kinds alone.
